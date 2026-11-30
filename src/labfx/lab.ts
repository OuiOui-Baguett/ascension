// Effets de sorts stylisés tirés de VFX.LAB (Spellbound Labs, licence MIT) :
// on rejoue ses effets prêts à l'emploi (calques particules / rubans / maillages) directement dans la scène du jeu.
import './globals';
import './engine.js';
import './presets.js';
import * as THREE from 'three';

/* eslint-disable @typescript-eslint/no-explicit-any */
const V = (window as any).VFX;

export type LabName = 'Speed Rush' | 'Dash Trail' | 'Level Up' | 'Frost Nova' | 'Black Hole' | 'Toon Blast' | 'Petal Storm' | 'Flame Pillar' | 'Meteor Strike' | 'Thunder Strike'
  | 'Arcane Comet' | 'Spiral Ward' | 'Holy Smite' | 'Tidal Geyser' | 'Rift Portal' | 'Nova Beam' | 'Mending Aura';

export interface LabOpts {
  hue?: number;              // recoloration (teinte cible en degrés), comme le bouton « palette » de VFX.LAB
  sat?: number;
  speed?: number;            // vitesse de lecture
  from?: number;             // démarrer l'effet à ce temps (s) — pour ne garder que l'impact d'un effet
  only?: (l: any) => boolean; // ne garder que certains calques
  yaw?: number;
}

interface Inst { g: THREE.Group; layers: { l: any; f: any }[]; paths: string[]; t: number; end: number; speed: number }

// --- recoloration : on tourne toutes les teintes autour de la teinte dominante (même logique que l'éditeur)
const hex2hsl = (h: string): [number, number, number] => { const c = new THREE.Color(h); const o = { h: 0, s: 0, l: 0 }; c.getHSL(o, THREE.SRGBColorSpace); return [o.h * 360, o.s, o.l]; };
const hsl2hex = (h: number, s: number, l: number) => '#' + new THREE.Color().setHSL(h / 360, s, l, THREE.SRGBColorSpace).getHexString(THREE.SRGBColorSpace);
function eachColour(p: any, fn: (c: string) => string) {
  for (const l of p.layers) {
    if (Array.isArray(l.grad)) for (const g of l.grad) if (typeof g.c === 'string') g.c = fn(g.c);
    for (const k of Object.keys(l)) if (typeof l[k] === 'string' && /^#[0-9a-f]{6}$/i.test(l[k])) l[k] = fn(l[k]);
  }
}
function recolor(p: any, hue: number, sat: number) {
  let sx = 0, sy = 0, sw = 0;
  eachColour(p, c => { const [h, s, l] = hex2hsl(c), w = s * (1 - Math.abs(2 * l - 1)); sx += Math.cos(h * Math.PI / 180) * w; sy += Math.sin(h * Math.PI / 180) * w; sw += w; return c; });
  const dom = sw > 1e-3 ? Math.atan2(sy, sx) * 180 / Math.PI : hue, d = hue - dom;
  eachColour(p, c => { const [h, s, l] = hex2hsl(c); return hsl2hex(((h + d) % 360 + 360) % 360, Math.min(1, s * sat), l); });
}

// --- anti écran blanc : chaque calque s'efface quand il passe tout près de l'œil (comme nos propres effets)
function nearFade(m: THREE.Material) {
  m.onBeforeCompile = sh => {
    const vi = sh.vertexShader.lastIndexOf('}'), fi = sh.fragmentShader.lastIndexOf('}');
    if (vi < 0 || fi < 0) return;
    sh.vertexShader = 'varying float vLabW;\n' + sh.vertexShader.slice(0, vi) + ' vLabW = gl_Position.w;\n}' + sh.vertexShader.slice(vi + 1);
    sh.fragmentShader = 'varying float vLabW;\n' + sh.fragmentShader.slice(0, fi) + ' gl_FragColor *= smoothstep(.9, 3.2, vLabW);\n}' + sh.fragmentShader.slice(fi + 1);
  };
  m.customProgramCacheKey = () => 'labNear';
}

export class LabFX {
  /** téléphone / qualité basse : moitié moins de particules */
  static lite = false;
  private eng: any; private live: Inst[] = [];
  readonly ok: boolean;
  constructor(private scene: THREE.Scene, camera: THREE.Camera) {
    this.ok = !!(V && V.fx && V.data);
    if (!this.ok) return;
    const nullPath = new V.fx.PathData(); nullPath.update({ points: [[0, 0, 0], [0, 1, 0]] });
    const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); blank.needsUpdate = true;
    this.eng = {
      paths: new Map(), nullPath, camera, UP: new THREE.Vector3(0, 1, 0), QX90: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
      media: new Map(), helpers: new THREE.Scene(), texFor: () => blank,
      fFlash: [0, 0, 0], fShake: [0, 0], fBack: { on: false }, fFront: { on: false }, fManga: [], fImpact: null,
    };
  }
  /** Joue un effet VFX.LAB à cet endroit (l'effet a été conçu pour une scène d'environ 7 m de large, `scale` l'adapte). */
  play(name: LabName, x: number, y: number, z: number, scale = 1, o: LabOpts = {}) {
    if (!this.ok) return;
    const P = V.data.PRESETS.find((p: any) => p.name === name); if (!P) return;
    let proj: any; try { proj = P.build(); } catch { return; }
    if (o.hue != null) recolor(proj, o.hue, o.sat ?? 1);
    const g = new THREE.Group(); g.position.set(x, y, z); g.scale.setScalar(scale); if (o.yaw) g.rotation.y = o.yaw;
    const inst: Inst = { g, layers: [], paths: [], t: o.from ?? 0, end: proj.duration, speed: o.speed ?? 1 };
    for (const p of proj.paths) { const pd = new V.fx.PathData(); pd.update(p); this.eng.paths.set(p.id, pd); inst.paths.push(p.id); }
    for (const l of proj.layers) {
      if (l.visible === false || !(l.type === 'particles' || l.type === 'ribbon' || l.type === 'mesh')) continue;
      if (o.only && !o.only(l)) continue;
      if (LabFX.lite && l.type === 'particles' && typeof l.count === 'number') l.count = Math.max(4, Math.ceil(l.count * .45));
      const f = l.type === 'particles' ? new V.fx.ParticleFX(this.eng) : l.type === 'ribbon' ? new V.fx.RibbonFX(this.eng) : new V.fx.MeshFX(this.eng);
      try { f.sync(l); } catch { continue; }
      if (f.mat) nearFade(f.mat);
      f.obj.frustumCulled = false; g.add(f.obj); inst.layers.push({ l, f });
    }
    if (!inst.layers.length) return;
    g.visible = false; // montré après sa première mise à jour (sinon une image d'état non initialisé)
    this.scene.add(g); this.live.push(inst);
  }
  /** Un seul calque d'un effet, utilisable comme pièce détachée (ex. la boule de feu dessinée d'un projectile). */
  part(name: LabName, layer: string, over: Record<string, unknown> = {}, hue?: number) {
    if (!this.ok) return null;
    const P = V.data.PRESETS.find((p: any) => p.name === name); if (!P) return null;
    let proj: any; try { proj = P.build(); } catch { return null; }
    if (hue != null) recolor(proj, hue, 1);
    const l = proj.layers.find((x: any) => x.name === layer); if (!l || !(l.type === 'mesh' || l.type === 'particles' || l.type === 'ribbon')) return null;
    Object.assign(l, over);
    const f = l.type === 'particles' ? new V.fx.ParticleFX(this.eng) : l.type === 'ribbon' ? new V.fx.RibbonFX(this.eng) : new V.fx.MeshFX(this.eng);
    try { f.sync(l); } catch { return null; }
    if (f.mat) nearFade(f.mat); f.obj.frustumCulled = false;
    return { obj: f.obj as THREE.Object3D, update: (t: number) => { try { f.update(l, t, this.eng); } catch { /* */ } }, dispose: () => { try { f.dispose(); } catch { /* */ } } };
  }
  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i]; s.t += dt * s.speed;
      if (s.t > s.end) { this.drop(s); this.live.splice(i, 1); continue; }
      for (const { l, f } of s.layers) { try { f.update(l, s.t, this.eng); } catch { /* un calque cassé ne doit pas bloquer la partie */ } }
      s.g.visible = true;
    }
  }
  clear() { for (const s of this.live) this.drop(s); this.live.length = 0; }
  private drop(s: Inst) {
    this.scene.remove(s.g);
    for (const { f } of s.layers) { try { f.dispose(); } catch { /* */ } }
    for (const id of s.paths) { const pd = this.eng.paths.get(id); if (pd) { pd.tex.dispose(); this.eng.paths.delete(id); } }
  }
}
