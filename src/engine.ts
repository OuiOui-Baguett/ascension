// ============================================================
// Rendu : WebGL + post-process (halo lumineux pour les sorts, anticrénelage, vignette).
// Résolution adaptative : on vise 60 images/s en ajustant finement la résolution,
// sans jamais descendre sous un plancher net (avant : on tombait à une image pixelisée).
// ============================================================
import * as THREE from 'three';
import { BlendFunction, Effect, EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect, HueSaturationEffect, BrightnessContrastEffect } from 'postprocessing';

export type Quality = 'high' | 'medium' | 'low';
export const TOUCH = matchMedia('(pointer: coarse)').matches;
const qp = new URLSearchParams(location.search).get('quality');
let saved: string | null = null; try { saved = localStorage.getItem('nfg.gfx'); } catch { /* */ }
const pick = (v: string | null) => (v === 'low' || v === 'medium' || v === 'high' ? v : null);
/** Qualité graphique : URL > choix du joueur (Réglages) > automatique (équilibré sur téléphone, beau sur PC). */
export const QUALITY: Quality = pick(qp) ?? pick(saved) ?? (TOUCH ? 'medium' : 'high');

/** Garde-fou anti écran blanc : un reflet de soleil sur une facette lisse ou un empilement d'effets
 *  peut dépasser la limite du tampon (65504) ou produire un pixel invalide (NaN/Inf) ; le halo du
 *  post-process l'étale alors sur tout l'écran. On remet chaque pixel dans une plage saine AVANT le halo. */
class ClampHDR extends Effect {
  constructor() {
    super('ClampHDR', `void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
      vec3 c = inputColor.rgb;
      // test au niveau des bits : les GPU Apple (Metal) compilent en « fast math » et suppriment isnan()/isinf()
      uvec3 u = floatBitsToUint(c) & 0x7f800000u;
      if (u.x == 0x7f800000u || u.y == 0x7f800000u || u.z == 0x7f800000u) c = vec3(0.);
      c = max(c, vec3(0.)); float m = max(c.r, max(c.g, c.b)); if (m > 8.) c *= 8. / m;
      outputColor = vec4(c, 1.);
    }`, { blendFunction: BlendFunction.SRC });   // SRC : sinon le mélange par défaut remet le pixel invalide (NaN × 0 = NaN)
  }
}
export class Engine {
  renderer: THREE.WebGLRenderer; composer!: EffectComposer; quality: Quality; ao: any = null;
  ratio: number; private maxRatio: number; private minRatio: number;
  private acc = 0; private frames = 0; private warm = 0; private good = 0;
  onShadows: (on: boolean) => void = () => {};
  lost: (() => void) | null = null;
  constructor(canvas: HTMLCanvasElement, public scene: THREE.Scene, public camera: THREE.PerspectiveCamera) {
    this.quality = QUALITY;
    const dpr = devicePixelRatio || 1;
    // téléphone : image nette par défaut (1,5 pixel par point en « équilibré »), et on ne descend que si ça rame vraiment
    const q = this.quality;
    this.maxRatio = Math.min(dpr, q === 'high' ? 2 : q === 'medium' ? (TOUCH ? 1.75 : 1.75) : 1.25);
    this.minRatio = Math.min(this.maxRatio, TOUCH ? (q === 'low' ? .75 : 1) : 1);
    this.ratio = Math.min(this.maxRatio, TOUCH ? (q === 'high' ? 2 : q === 'medium' ? 1.5 : 1) : this.maxRatio);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: true, powerPreference: 'high-performance' });
    // iPhone : si la mémoire graphique déborde, on prévient au lieu de figer l'écran
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost?.(); });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = this.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(this.ratio);
    // anticrénelage matériel (MSAA x4) sur PC : bords des feuillages et des toits plus propres que le SMAA seul
    const msaa = this.quality !== 'low' ? Math.min(4, this.renderer.capabilities.maxSamples || 0) : 0;
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: msaa });
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(new EffectPass(camera, new ClampHDR()));

    // seul ce qui dépasse 1 (sorts, flammes, éclats) s'illumine : le décor reste net et coloré
    const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.15, luminanceSmoothing: .3, intensity: .85, radius: .65, resolutionScale: TOUCH ? .5 : 1 } as any);
    this.composer.addPass(new EffectPass(camera, bloom, new HueSaturationEffect({ saturation: .24 }), new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }), new BrightnessContrastEffect({ contrast: .07 }),
      new VignetteEffect({ darkness: .32, offset: .3 }), ...(msaa ? [] : [new SMAAEffect({ preset: TOUCH ? SMAAPreset.LOW : SMAAPreset.HIGH })])));
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  render(dt: number) {
    this.composer.render(dt);
    if (qp) return;
    // mesure sur 1 seconde, après 3 s de chauffe (compilation des shaders)
    this.warm += dt; if (this.warm < 3) return;
    this.acc += dt; this.frames++;
    if (this.acc < 1) return;
    const fps = this.frames / this.acc; this.acc = 0; this.frames = 0;
    if (fps < 45 && this.ao?.enabled) { this.ao.enabled = false; this.good = 0; }
    else if (fps < (TOUCH ? 52 : 50) && this.ratio > this.minRatio) { this.ratio = Math.max(this.minRatio, this.ratio - (fps < 35 ? .2 : .1)); this.good = 0; this.resize(); }
    else if (fps < 40 && this.renderer.shadowMap.enabled) { this.renderer.shadowMap.enabled = false; this.onShadows(false); }
    else if (fps > 58) { if (++this.good >= (TOUCH ? 6 : 4) && this.ratio < this.maxRatio) { this.ratio = Math.min(this.maxRatio, this.ratio + .1); this.good = 0; this.resize(); } }
    else this.good = 0;
  }
}
