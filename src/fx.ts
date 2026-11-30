// ============================================================
// Effets des sorts, en grand : traînées lumineuses, éclairs de lancement, impacts qui
// éclairent la scène, et grands sorts démesurés (tornade géante, météore, éruption de glace,
// vague de vent, racines géantes, trou noir). Tout ce qui brille dépasse 1 → halo du post-process.
// ============================================================
import * as THREE from 'three';
import { terrainH } from '../shared/island';
import { ELEMS, TWISTER, HOLE, entPos, type ElemId, type Ent } from '../shared/elements';
import type { PSys } from './particles';
import { LabFX, type LabName, type LabOpts } from './labfx/lab';

const rnd = Math.random;
const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const UP = new THREE.Vector3(0, 1, 0);
/** Couleur d'un élément, poussée au-delà de 1 pour briller. */
export function glowOf(e: ElemId, k = 3) { return new THREE.Color(ELEMS[e].color).multiplyScalar(k * .65); }
export const colOf = (e: ElemId) => new THREE.Color(ELEMS[e].color);
/** Teintes vives par élément (cœur, bord). */
const HUE: Record<ElemId, [THREE.Color, THREE.Color]> = {
  feu: [C(5, 3, 1), C(2.6, .5, .06)], givre: [C(3, 4.2, 5), C(.7, 1.8, 3)], vent: [C(3.4, 4, 3.6), C(1, 2.2, 1.6)],
  croissance: [C(2.6, 4.2, 1.2), C(.6, 2, .3)], explosion: [C(5, 3.6, 1.4), C(2.6, .9, .1)], singularite: [C(3.6, 2, 5), C(1.2, .3, 2.6)], tornade: [C(2.4, 4.4, 3.8), C(.4, 1.8, 1.6)],
};

// ---------- textures dessinées une fois ----------
function runeTexture(seed: number, kind: 'big' | 'small') {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d')!; let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  x.translate(S / 2, S / 2); x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  x.shadowColor = '#fff'; x.shadowBlur = 12;
  const ring = (R: number, w: number) => { x.lineWidth = w; x.beginPath(); x.arc(0, 0, R, 0, Math.PI * 2); x.stroke(); };
  ring(500, 12); ring(468, 4);
  const N = kind === 'big' ? 30 : 18;
  for (let i = 0; i < N; i++) {
    x.save(); x.rotate(i / N * Math.PI * 2); x.translate(0, -420); x.lineWidth = 6; x.beginPath();
    const k = 3 + Math.floor(r() * 3); let px = (r() - .5) * 30, py = (r() - .5) * 30; x.moveTo(px, py);
    for (let j = 0; j < k; j++) { px = Math.max(-22, Math.min(22, px + (r() - .5) * 40)); py = Math.max(-26, Math.min(26, py + (r() - .5) * 44)); r() < .3 ? x.arc(px, py, 6, 0, Math.PI * 2) : x.lineTo(px, py); }
    x.stroke(); if (r() < .5) { x.beginPath(); x.arc((r() - .5) * 24, -30, 4, 0, Math.PI * 2); x.fill(); }
    x.restore();
  }
  ring(370, 6); ring(350, 2);
  const pts = kind === 'big' ? 7 : 5, step = kind === 'big' ? 3 : 2;
  x.lineWidth = 7; x.beginPath();
  for (let i = 0; i <= pts; i++) { const a = (i * step) / pts * Math.PI * 2 - Math.PI / 2; const px = Math.cos(a) * 350, py = Math.sin(a) * 350; i ? x.lineTo(px, py) : x.moveTo(px, py); }
  x.stroke(); ring(200, 7);
  for (let i = 0; i < pts; i++) { const a = i / pts * Math.PI * 2; x.beginPath(); x.arc(Math.cos(a) * 275, Math.sin(a) * 275, 30, 0, Math.PI * 2); x.lineWidth = 5; x.stroke(); }
  for (let i = 0; i < 12; i++) { x.save(); x.rotate(i / 12 * Math.PI * 2); x.fillRect(-3, -200, 6, 40); x.restore(); }
  ring(90, 8); x.beginPath(); x.arc(0, 0, 36, 0, Math.PI * 2); x.fill();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}
let RUNE_BIG: THREE.Texture, RUNE_SMALL: THREE.Texture;
const canvasTex = (w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); return new THREE.CanvasTexture(c); };
const ringTex = canvasTex(256, 256, x => { const g = x.createRadialGradient(128, 128, 77, 128, 128, 128); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.75, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); });
const glowTex = canvasTex(128, 128, x => { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.2, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); });
const streakTex = canvasTex(256, 16, x => { const g = x.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.7, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 4, 256, 8); });
/** Trace de brûlure / de givre au sol. */
const scorchTex = canvasTex(256, 256, x => { const g = x.createRadialGradient(128, 128, 10, 128, 128, 128); g.addColorStop(0, 'rgba(20,14,10,.95)'); g.addColorStop(.55, 'rgba(30,22,16,.7)'); g.addColorStop(1, 'rgba(30,22,16,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); });

/** Anti écran blanc : tout effet lumineux s'éteint quand il passe tout près de l'œil
 *  (au pixel près, donc même un grand anneau ou un halo qui traverse la caméra). */
export function nearFade<M extends THREE.Material>(m: M, n0 = .7, n1 = 3, alphaOnly = false): M {
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'varying float vNZ;\n' + sh.vertexShader.replace('#include <logdepthbuf_vertex>', '#include <logdepthbuf_vertex>\n vNZ = -mvPosition.z;');
    sh.fragmentShader = 'varying float vNZ;\n' + sh.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>\n gl_FragColor${alphaOnly ? '.a' : ''} *= smoothstep(${n0.toFixed(2)}, ${n1.toFixed(2)}, vNZ);`);
  };
  m.customProgramCacheKey = () => `nf${n0}_${n1}_${alphaOnly}`;
  return m;
}
const NEARGL = 'smoothstep(.7, 3., vZ)';
const add = (color: THREE.Color, map?: THREE.Texture, o: THREE.MeshBasicMaterialParameters = {}) =>
  nearFade(new THREE.MeshBasicMaterial({ color, map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false, ...o }));
const sprite = (color: THREE.Color, s: number, fade = true) => { const mat = new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }); const m = new THREE.Sprite(fade ? nearFade(mat) : mat); m.scale.setScalar(s); return m; };

// ---------- planches animées : vraies explosions, boules de feu, flammes et fumées
// (flipbooks CC0 de Unity Labs Paris, simulés sous Houdini par Thomas Iché) ----------
type FBK = 'boom' | 'ball' | 'flame' | 'smoke';
const FBDEF: Record<FBK, { file: string; c: number; r: number; n: number; add: boolean }> = {
  boom: { file: 'fb_boom.webp', c: 5, r: 5, n: 25, add: false },
  ball: { file: 'fb_ball.jpg', c: 8, r: 8, n: 64, add: true },
  flame: { file: 'fb_flame.webp', c: 16, r: 4, n: 64, add: false },
  smoke: { file: 'fb_smoke.webp', c: 8, r: 8, n: 64, add: false },
};
const FBTEX: Partial<Record<FBK, THREE.Texture>> = {}, FBCLONES: Record<string, Set<THREE.Texture>> = {};
function fbTex(k: FBK) {
  let t = FBTEX[k];
  if (!t) { const set = FBCLONES[k] = new Set(); t = new THREE.TextureLoader().load(import.meta.env.BASE_URL + 'tex/' + FBDEF[k].file, () => { for (const c of set) c.needsUpdate = true; }); t.colorSpace = THREE.SRGBColorSpace; FBTEX[k] = t; }
  return t;
}
class Flip {
  sprite: THREE.Sprite; private tex: THREE.Texture; private d: typeof FBDEF[FBK];
  constructor(private k: FBK, color: THREE.Color, size: number) {
    this.d = FBDEF[k]; const base = fbTex(k); this.tex = base.clone(); this.tex.repeat.set(1 / this.d.c, 1 / this.d.r);
    if (base.image) this.tex.needsUpdate = true; else FBCLONES[k].add(this.tex);
    const mat = new THREE.SpriteMaterial({ map: this.tex, color, transparent: true, depthWrite: false, blending: this.d.add ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false, fog: false });
    this.sprite = new THREE.Sprite(nearFade(mat, .8, 3.2, !this.d.add)); this.sprite.scale.setScalar(size); this.frame(0);
  }
  frame(f: number) { const n = this.d.n, i = ((Math.floor(f) % n) + n) % n; this.tex.offset.set((i % this.d.c) / this.d.c, 1 - (Math.floor(i / this.d.c) + 1) / this.d.r); }
  dispose() { FBCLONES[this.k].delete(this.tex); this.sprite.material.dispose(); }
}

const NOISE = `float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ return n3(p) * .55 + n3(p * 2.1) * .3 + n3(p * 4.3) * .15; }`;
/** Boule de feu / d'énergie : bruit qui bout, cœur blanc, bord coloré qui s'estompe. */
function energyMat(core: THREE.Color, edge: THREE.Color) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { t: { value: 0 }, a: { value: 1 }, c0: { value: core }, c1: { value: edge } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vZ; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vZ = -mv.z; vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform float t; uniform float a; uniform vec3 c0; uniform vec3 c1; varying vec3 vN; varying vec3 vV; varying vec3 vP; varying float vZ; ${NOISE}
      void main(){ float f = abs(dot(vN, vV)); float n = fbm(vP * 2.2 + vec3(0., -t * 2.5, t));
        float k = smoothstep(.15, .95, f * .8 + n * .5);
        vec3 col = mix(c1, c0, k); float al = (pow(clamp(f, 0., 1.), 1.4) * .85 + n * .35) * a * ${NEARGL};
        gl_FragColor = vec4(col * al, al); }`,
  });
}
/** Coque de choc : un bord lumineux (Fresnel). */
function shellMat(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { a: { value: 1 }, c: { value: color } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vZ; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vZ = -mv.z; vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform float a; uniform vec3 c; varying vec3 vN; varying vec3 vV; varying float vZ; void main(){ float f = pow(clamp(1. - abs(dot(vN, vV)), 0., 1.), 2.5) * ${NEARGL}; gl_FragColor = vec4(c * f * a, f * a); }`,
  });
}

// ---------- traînée lumineuse derrière un projectile ----------
class Trail {
  mesh: THREE.Mesh; private pts: THREE.Vector3[] = []; private pos: Float32Array; private attr: THREE.BufferAttribute;
  private tmp = new THREE.Vector3(); private side = new THREE.Vector3(); private view = new THREE.Vector3();
  constructor(scene: THREE.Scene, color: THREE.Color, private width: number, private n = 18) {
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(n * 2 * 3);
    const tt = new Float32Array(n * 2), ss = new Float32Array(n * 2), idx: number[] = [];
    for (let i = 0; i < n; i++) { tt[i * 2] = tt[i * 2 + 1] = i / (n - 1); ss[i * 2] = -1; ss[i * 2 + 1] = 1; if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    this.attr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attr); g.setAttribute('aT', new THREE.BufferAttribute(tt, 1)); g.setAttribute('aS', new THREE.BufferAttribute(ss, 1)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { c: { value: color }, a: { value: 1 } },
      vertexShader: 'attribute float aT; attribute float aS; varying float vT; varying float vS; varying float vZ; void main(){ vT = aT; vS = aS; vec4 mv = modelViewMatrix * vec4(position, 1.); vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 c; uniform float a; varying float vT; varying float vS; varying float vZ; void main(){ float k = pow(clamp(1. - vT, 0., 1.), 1.6) * pow(clamp(1. - abs(vS), 0., 1.), .7) * a * smoothstep(.9, 3.5, vZ); gl_FragColor = vec4(mix(c, vec3(3.), (1. - abs(vS)) * (1. - vT) * .35) * k, k); }',
    }));
    this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  push(p: THREE.Vector3, cam: THREE.Vector3) {
    this.pts.unshift(p.clone()); if (this.pts.length > this.n) this.pts.pop();
    const P = this.pts, L = P.length;
    for (let i = 0; i < this.n; i++) {
      const a = P[Math.min(i, L - 1)], b = P[Math.max(0, Math.min(i, L - 1) - 1)], c = P[Math.min(L - 1, i + 1)];
      this.tmp.subVectors(b, c); if (this.tmp.lengthSq() < 1e-8) this.tmp.set(0, 0, 1);
      this.view.subVectors(cam, a); this.side.crossVectors(this.tmp, this.view).normalize().multiplyScalar(this.width * (1 - i / this.n * .55));
      this.pos.set([a.x - this.side.x, a.y - this.side.y, a.z - this.side.z, a.x + this.side.x, a.y + this.side.y, a.z + this.side.z], i * 6);
    }
    this.attr.needsUpdate = true;
  }
  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

interface Live { update(dt: number): boolean }
export interface Bolt { update(x: number, y: number, z: number, dt: number): void; dispose(): void }

export class FX {
  private live: Live[] = [];
  private bolts = new Map<THREE.Group, number>();
  private ents = new Map<number, { e: Ent; obj: THREE.Object3D; off: number; upd: (now: number, dt: number) => void; end?: () => void }>();
  /** lumières réutilisées pour les flashs (nombre fixe : pas de recompilation des shaders) */
  private lights: { l: THREE.PointLight; t: number; life: number; i0: number; tag: string }[] = [];
  /** caméra (pour orienter les traînées) */
  cam: THREE.Camera | null = null;
  private camP = new THREE.Vector3();
  flameSource: (owner: string) => { o: THREE.Vector3; d: THREE.Vector3 } | null = () => null;
  onTree: (e: Ent, age: number, add: boolean) => void = () => {};
  constructor(private scene: THREE.Scene, private P: PSys) {
    RUNE_BIG = runeTexture(7, 'big'); RUNE_SMALL = runeTexture(31, 'small');
    (['boom', 'ball', 'flame', 'smoke'] as FBK[]).forEach(fbTex);
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight('#ffffff', 0, 30, 1.7); scene.add(l); this.lights.push({ l, t: 1, life: 1, i0: 0, tag: '' }); }
  }
  private labFx: LabFX | null = null;
  /** Effet stylisé VFX.LAB (voir src/labfx). */
  lab(name: LabName, x: number, y: number, z: number, scale = 1, o: LabOpts = {}) {
    if (!this.cam) return;
    if (!this.labFx) this.labFx = new LabFX(this.scene, this.cam);
    this.labFx.play(name, x, y, z, scale, o);
  }
  /** Compile d'avance les shaders des effets VFX.LAB (sinon petit à-coup au premier sort de chaque type). */
  prewarmLab() {
    for (const n of ['Meteor Strike', 'Black Hole', 'Frost Nova', 'Petal Storm', 'Holy Smite'] as LabName[]) this.lab(n, 0, -400, 0, .01, { from: 1 });
  }
  update(dt: number) {
    this.labFx?.update(dt);
    if (this.cam) this.cam.getWorldPosition(this.camP);
    for (let i = this.live.length - 1; i >= 0; i--) if (!this.live[i].update(dt)) this.live.splice(i, 1);
    const now = Date.now();
    for (const [g, last] of this.bolts) if (now - last > 2500) { this.scene.remove(g); this.bolts.delete(g); }
    for (const x of this.ents.values()) x.upd(now - x.off, dt);
    for (const s of this.lights) { s.t += dt; const u = Math.min(1, s.t / s.life); s.l.intensity = s.i0 * (1 - u) * (1 - u) * THREE.MathUtils.smoothstep(this.camP.distanceTo(s.l.position), 2, 7); }
  }
  clear() {
    for (const id of [...this.ents.keys()]) this.entEnd(id, true);
    for (const l of this.live) l.update(1e3);
    this.live = []; this.P.glow.clear(); this.P.soft.clear();
    for (const g of this.bolts.keys()) this.scene.remove(g); this.bolts.clear();
    for (const s of this.lights) s.l.intensity = 0;
  }
  private timed(obj: THREE.Object3D | null, life: number, f: (u: number, dt: number, t: number) => void, end?: () => void) {
    let t = 0; if (obj) this.scene.add(obj);
    this.live.push({ update: dt => { t += dt; const u = Math.min(1, t / life); f(u, dt, t); if (u >= 1) { if (obj) { this.scene.remove(obj); obj.traverse(o => { (o as THREE.Mesh).geometry?.dispose?.(); }); } end?.(); return false; } return true; } });
  }
  /** Un éclair de lumière qui illumine le décor autour. */
  light(x: number, y: number, z: number, color: THREE.Color, intensity: number, dist: number, life: number, tag = '') {
    let s = tag ? this.lights.find(q => q.tag === tag) : undefined;
    if (!s) s = this.lights.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    s.l.position.set(x, y, z); s.l.color.copy(color).multiplyScalar(1 / Math.max(color.r, color.g, color.b, 1)); s.l.distance = dist;
    // intensités volontairement modérées : un flash trop fort sature l'écran (écran blanc)
    s.i0 = Math.min(14, intensity * .3); s.t = 0; s.life = life; s.tag = tag;
  }

  // ---------- briques ----------
  rune(x: number, y: number, z: number, r: number, color: THREE.Color, ms: number, o: { small?: boolean; normal?: THREE.Vector3; spin?: number; hold?: number } = {}) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), add(color.clone(), o.small ? RUNE_SMALL : RUNE_BIG, { opacity: 0 }));
    m.position.set(x, y, z);
    if (o.normal) m.lookAt(m.position.clone().add(o.normal)); else m.rotation.x = -Math.PI / 2;
    const life = ms / 1000 + (o.hold ?? .35), spin = o.spin ?? .9, base = color.clone().multiplyScalar(.6);
    this.timed(m, life, (_u, dt, t) => {
      const grow = Math.min(1, t / .25), out = Math.max(0, (t - ms / 1000) / (o.hold ?? .35));
      m.scale.setScalar(r * (grow < 1 ? 1 - Math.pow(1 - grow, 3) : 1) * (1 + out * .3));
      m.rotateZ(spin * dt);
      (m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, grow * 1.5) * (1 - out);
      (m.material as THREE.MeshBasicMaterial).color.copy(base).multiplyScalar(1 + Math.sin(t * 12) * .1 + Math.min(1, t / (ms / 1000 + .01)) * .6);
    });
    return m;
  }
  ring(x: number, y: number, z: number, r: number, color: THREE.Color, life = .5, normal?: THREE.Vector3) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), add(color.clone().multiplyScalar(.5), ringTex));
    m.position.set(x, y, z); if (normal) m.lookAt(m.position.clone().add(normal)); else m.rotation.x = -Math.PI / 2;
    this.timed(m, life, u => { m.scale.setScalar(.2 + r * (1 - Math.pow(1 - u, 2.5))); (m.material as THREE.MeshBasicMaterial).opacity = 1 - u; });
  }
  flash(x: number, y: number, z: number, r: number, color: THREE.Color, life = .25, fade = true) {
    const m = sprite(color.clone().multiplyScalar(.6), r * 2, fade); m.position.set(x, y, z);
    this.timed(m, life, u => { m.scale.setScalar(r * 2.4 * (.4 + u * .8)); const dc = this.camP.distanceTo(m.position); m.material.opacity = (1 - u) * (1 - u) * (fade ? THREE.MathUtils.clamp((dc - r * .8) / (r * 2), 0, 1) : 1); });
  }
  /** Sphère de choc qui grandit (souffle visible). */
  shock(x: number, y: number, z: number, r: number, color: THREE.Color, life = .6) {
    const mat = shellMat(color.clone()), m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), mat); m.position.set(x, y, z);
    this.timed(m, life, u => { m.scale.setScalar(.3 + r * (1 - Math.pow(1 - u, 3))); const k = this.camP.distanceTo(m.position) / m.scale.x; mat.uniforms.a.value = (1 - u) * .9 * THREE.MathUtils.smoothstep(k, .85, 1.4); }, () => mat.dispose());
  }
  /** Une planche animée jouée une fois (explosion, fumée) ou en boucle (flammes). */
  flip(k: FBK, x: number, y: number, z: number, size: number, life: number, o: { color?: THREE.Color; glow?: number; loop?: boolean; fps?: number; rise?: number; grow?: number; delay?: number } = {}) {
    if (o.delay) { this.timed(null, o.delay, () => {}, () => this.flip(k, x, y, z, size, life, { ...o, delay: 0 })); return; }
    const f = new Flip(k, (o.color ?? C(1, 1, 1)).clone(), size), s = f.sprite, base = (o.color ?? C(1, 1, 1)).clone(), n = FBDEF[k].n;
    s.position.set(x, y, z); s.material.rotation = k === 'flame' ? 0 : rnd() * 6.28;
    this.timed(s, life, (u, _dt, t) => {
      f.frame(o.loop ? t * (o.fps ?? 30) : Math.min(n - 1, u * n));
      s.scale.setScalar(size * (1 + u * (o.grow ?? 0))); s.position.y = y + (o.rise ?? 0) * t;
      s.material.color.copy(base).multiplyScalar(1 + (o.glow ?? 0) * Math.pow(1 - u, 3));
      s.material.opacity = o.loop ? Math.min(1, t * 6, (1 - u) * 4) : Math.min(1, (1 - u) * 6);
    }, () => f.dispose());
  }
  /** Marque au sol qui s'efface lentement. */
  scorch(x: number, z: number, r: number, frost = false) {
    const y = Math.max(.02, terrainH(x, z)) + .04;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: scorchTex, color: frost ? C(.6, .9, 1.4) : C(1, 1, 1), transparent: true, depthWrite: false, opacity: .8, blending: frost ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = rnd() * 6; m.position.set(x, y, z); m.scale.setScalar(r);
    this.timed(m, 9, u => { (m.material as THREE.MeshBasicMaterial).opacity = (frost ? .35 : .8) * Math.min(1, (1 - u) * 3); });
  }
  burst(x: number, y: number, z: number, n: number, o: { c0: THREE.Color; c1?: THREE.Color; speed?: number; up?: number; life?: number; s0?: number; s1?: number; grav?: number; drag?: number; shape?: number; soft?: boolean; a0?: number; spread?: number }) {
    const sys = o.soft ? this.P.soft : this.P.glow, sp = o.speed ?? 6;
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u), k = sp * (.35 + rnd() * .65);
      sys.add({ x: x + (rnd() - .5) * (o.spread ?? 0), y, z: z + (rnd() - .5) * (o.spread ?? 0), vx: Math.cos(a) * s * k, vy: Math.abs(u) * k * (o.up ?? 1) + (o.up ?? 0), vz: Math.sin(a) * s * k,
        life: (o.life ?? .6) * (.6 + rnd() * .6), s0: o.s0 ?? .3, s1: o.s1 ?? .05, c0: o.c0, c1: o.c1, grav: o.grav ?? 6, drag: o.drag ?? 2, shape: o.shape ?? 1, a0: o.a0, a1: 0 });
    }
  }
  /** Des morceaux de roche/bois projetés (avec gravité). */
  debris(x: number, y: number, z: number, n: number, speed: number, color = '#8a7a66') {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: .9, flatShading: true }), g = new THREE.IcosahedronGeometry(.22, 0);
    const parts: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3 }[] = [], grp = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(g, mat); m.scale.setScalar(.6 + rnd() * 1.6); m.position.set(x, y, z); m.castShadow = true; grp.add(m);
      const a = rnd() * 6.28, up = .5 + rnd(); parts.push({ m, v: new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize().multiplyScalar(speed * (.4 + rnd() * .7)), w: new THREE.Vector3(rnd(), rnd(), rnd()).multiplyScalar(12) });
    }
    this.timed(grp, 2.2, (_u, dt) => {
      for (const p of parts) {
        p.v.y -= 22 * dt; p.m.position.addScaledVector(p.v, dt); p.m.rotation.x += p.w.x * dt; p.m.rotation.y += p.w.y * dt;
        const gy = Math.max(0, terrainH(p.m.position.x, p.m.position.z)); if (p.m.position.y < gy) { p.m.position.y = gy; p.v.multiplyScalar(.35); p.v.y = Math.abs(p.v.y) * .4; }
      }
    }, () => mat.dispose());
  }

  // ---------- lancer un sort de base : éclair au bout de la main ----------
  muzzle(e: ElemId, x: number, y: number, z: number, d: THREE.Vector3, own = false) {
    const [c0, c1] = HUE[e];
    if (own) {
      // tout près de l'œil : petite lueur plafonnée (pas de halo), le cercle magique part 3 m devant
      const soft = c0.clone().multiplyScalar(.85 / Math.max(c0.r, c0.g, c0.b));
      this.flash(x, y, z, .18, soft, .1, false);
      const f = 3.2; this.ring(x + d.x * f, y + d.y * f, z + d.z * f, .55, c1.clone().multiplyScalar(.35), .2, d);
      for (let i = 0; i < 10; i++) {
        const sp = 9 + rnd() * 6, j = () => (rnd() - .5) * 1.6, o = 1.6 + rnd();
        this.P.glow.add({ x: x + d.x * o, y: y + d.y * o, z: z + d.z * o, vx: d.x * sp + j(), vy: d.y * sp + j(), vz: d.z * sp + j(), life: .2 + rnd() * .12, s0: .12, s1: .02, c0, c1, shape: 1, drag: 4 });
      }
      return;
    }
    this.flash(x, y, z, .5, c0.clone().multiplyScalar(.4), .14);
    this.ring(x + d.x * .3, y + d.y * .3, z + d.z * .3, 1.1, c1, .22, d);
    this.rune(x + d.x * .25, y + d.y * .25, z + d.z * .25, .55, c1.clone().multiplyScalar(1.2), 60, { small: true, normal: d, spin: 8, hold: .14 });
    for (let i = 0; i < 12; i++) {
      const sp = 4 + rnd() * 5, j = () => (rnd() - .5) * 2.2;
      this.P.glow.add({ x, y, z, vx: d.x * sp + j(), vy: d.y * sp + j(), vz: d.z * sp + j(), life: .22 + rnd() * .15, s0: .16, s1: .02, c0, c1, shape: 1, drag: 4 });
    }
    this.light(x, y, z, c0, 6, 8, .18);
  }

  // ---------- sorts de base ----------
  bolt(e: ElemId): Bolt {
    const g = new THREE.Group(), [c0, c1] = HUE[e], P = this.P;
    const parts: THREE.Object3D[] = [];
    const halo = sprite(c1.clone().multiplyScalar(.9), 1.5); g.add(halo);
    let spin: THREE.Object3D | null = null;
    let energy: THREE.ShaderMaterial | null = null;
    let ball: Flip | null = null;
    if (e === 'feu' || e === 'explosion') {
      ball = new Flip('ball', e === 'explosion' ? C(2.1, 1.7, 1.2) : C(1.9, 1.3, 1), e === 'explosion' ? 1.9 : 1.5); g.add(ball.sprite); parts.push(ball.sprite);
      halo.scale.setScalar(1); (halo.material as THREE.SpriteMaterial).color.multiplyScalar(.5);
    } else if (e === 'givre') {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(.22, 0), new THREE.MeshBasicMaterial({ color: C(2.4, 3.6, 4.4), toneMapped: false })); shard.scale.set(.75, .75, 2.6); g.add(shard); spin = shard;
      for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(.09, 0), add(C(1.6, 2.6, 3.4))); s.position.set(Math.cos(i * 2.1) * .3, Math.sin(i * 2.1) * .3, -.25); s.scale.set(.6, .6, 2); shard.add(s); }
    } else if (e === 'vent') {
      const grp = new THREE.Group();
      for (let i = 0; i < 2; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(.42 - i * .12, .045, 6, 28, Math.PI * 1.3), add(C(2.6, 3.2, 2.9), undefined, { opacity: .85 })); t.rotation.z = i * Math.PI; grp.add(t); }
      g.add(grp); spin = grp;
    } else if (e === 'croissance') {
      const seed = new THREE.Mesh(new THREE.SphereGeometry(.17, 12, 10), new THREE.MeshBasicMaterial({ color: C(2.2, 4, 1.2), toneMapped: false })); seed.scale.set(1, 1, 1.5); g.add(seed);
      const orb = new THREE.Group();
      for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(new THREE.CircleGeometry(.14, 6), new THREE.MeshBasicMaterial({ color: C(.5, 1.6, .3), side: THREE.DoubleSide, toneMapped: false })); l.scale.set(.6, 1.4, 1); l.position.set(Math.cos(i * 1.57) * .38, Math.sin(i * 1.57) * .38, 0); l.rotation.z = i * 1.57; orb.add(l); }
      g.add(orb); spin = orb;
    } else if (e === 'singularite') {
      const core = new THREE.Mesh(new THREE.SphereGeometry(.26, 16, 12), new THREE.MeshBasicMaterial({ color: '#040008' })); g.add(core);
      const rim = new THREE.Mesh(new THREE.SphereGeometry(.42, 20, 14), shellMat(C(3.2, 1.4, 5))); g.add(rim);
      const disk = new THREE.Mesh(new THREE.RingGeometry(.45, .8, 32), add(C(2.2, 1, 3.6), ringTex, { opacity: .9 })); g.add(disk); spin = disk; parts.push(rim);
    } else {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(.42, 1.1, 14, 1, true), add(C(1.8, 3.6, 3.1), undefined, { opacity: .7 })); cone.rotation.x = Math.PI / 2; g.add(cone); spin = cone;
    }
    this.scene.add(g); g.visible = false; this.bolts.set(g, Date.now());
    const trail = new Trail(this.scene, c1.clone().multiplyScalar(e === 'vent' ? .7 : 1.1), e === 'vent' ? .5 : e === 'feu' || e === 'explosion' ? .38 : .26, e === 'vent' ? 12 : 20);
    trail.mesh.visible = false;
    let t = 0; const prev = new THREE.Vector3(NaN, 0, 0), dir = new THREE.Vector3(0, 0, 1), cur = new THREE.Vector3();
    return {
      update: (x, y, z, dt) => {
        t += dt; cur.set(x, y, z);
        if (!isNaN(prev.x)) { dir.set(x - prev.x, y - prev.y, z - prev.z); if (dir.lengthSq() > 1e-6) { dir.normalize(); g.lookAt(x + dir.x, y + dir.y, z + dir.z); } }
        prev.copy(cur); g.position.copy(cur);
        // collé à l'œil (le sien au départ, ou celui qu'on reçoit en pleine tête) : on ne dessine pas le projectile,
        // sinon un éclat de glace ou une graine opaque remplit tout l'écran (écran blanc / vert / noir)
        const dc = this.camP.distanceTo(cur); g.visible = dc > 1.3;
        g.scale.setScalar(Math.min(1, .3 + t * 7) * THREE.MathUtils.clamp((dc - 1.3) / 2, .25, 1)); this.bolts.set(g, Date.now());
        trail.mesh.visible = true; trail.push(cur, this.camP);
        halo.scale.setScalar((ball ? .9 : 1.5) * (1 + Math.sin(t * 25) * .12));
        if (energy) energy.uniforms.t.value = t;
        if (ball) ball.frame(t * 40);
        if (spin) spin.rotation.z += dt * (e === 'givre' ? 8 : 16);
        const n = Math.ceil(dt * 120);
        for (let i = 0; i < n; i++) {
          const j = () => (rnd() - .5) * .3;
          if (e === 'feu') { P.glow.add({ x: x + j(), y: y + j(), z: z + j(), vx: -dir.x * 2, vy: .8, vz: -dir.z * 2, life: .35 + rnd() * .25, s0: .55, s1: .08, c0: C(4, 2.2, .5), c1: C(1.3, .2, .03), drag: 2 }); if (rnd() < .35) P.soft.add({ x, y, z, vy: .9, life: .9, s0: .35, s1: 1.1, c0: C(.22, .18, .16), a0: .3, a1: 0 }); if (rnd() < .2) P.glow.add({ x, y, z, vx: (rnd() - .5) * 4, vy: rnd() * 3, vz: (rnd() - .5) * 4, life: .7, s0: .07, s1: .02, c0: C(5, 2.6, .6), grav: 5, shape: 1 }); }
          else if (e === 'givre') { P.glow.add({ x: x + j(), y: y + j(), z: z + j(), vx: (rnd() - .5) * .8, vy: (rnd() - .5) * .8, vz: (rnd() - .5) * .8, life: .5, s0: .16, s1: .02, c0: C(2.2, 3.4, 4), shape: 2 }); if (rnd() < .3) P.soft.add({ x, y, z, life: .7, s0: .3, s1: .9, c0: C(.85, .95, 1), a0: .3, a1: 0 }); }
          else if (e === 'vent') P.soft.add({ x: x + j() * 3, y: y + j() * 3, z: z + j() * 3, life: .4, s0: .4, s1: 1, c0: C(.95, 1, .98), a0: .28, a1: 0 });
          else if (e === 'croissance') { if (rnd() < .5) P.soft.add({ x: x + j(), y: y + j(), z: z + j(), vy: -.5, life: .9, s0: .14, s1: .12, c0: C(.3, .75, .2), a0: 1, a1: 0, grav: 2, shape: 2 }); P.glow.add({ x, y, z, life: .3, s0: .35, s1: .05, c0: C(1.2, 3.4, .8) }); }
          else if (e === 'explosion') { P.glow.add({ x: x + j(), y: y + j(), z: z + j(), vx: (rnd() - .5) * 5, vy: (rnd() - .5) * 5, vz: (rnd() - .5) * 5, life: .35, s0: .12, s1: .02, c0: C(5, 3.4, 1.4), shape: 1, drag: 3 }); if (rnd() < .3) P.soft.add({ x, y, z, vy: .6, life: .8, s0: .3, s1: 1, c0: C(.25, .22, .2), a0: .35, a1: 0 }); }
          else if (e === 'singularite') { const a = rnd() * 6.28, r = 1.2; P.glow.add({ x: x + Math.cos(a) * r, y: y + (rnd() - .5) * r, z: z + Math.sin(a) * r, vx: -Math.cos(a) * 4, vz: -Math.sin(a) * 4, life: .28, s0: .14, s1: .02, c0: C(2.4, 1, 4), shape: 1 }); }
          else { const a = t * 22 + i, r = .6; P.glow.add({ x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r, vy: .8, life: .35, s0: .17, s1: .03, c0: C(1.6, 3.4, 3), shape: 1 }); }
        }
      },
      dispose: () => { ball?.dispose(); this.scene.remove(g); this.bolts.delete(g); g.traverse(o => (o as THREE.Mesh).geometry?.dispose?.()); trail.dispose(); void parts; },
    };
  }
  impact(e: ElemId, x: number, y: number, z: number) {
    const [c0, c1] = HUE[e], big = e === 'explosion';
    // touché en pleine tête : pas de fumée ni de grosse boule devant les yeux, on garde la lisibilité
    const near = this.camP.distanceTo(new THREE.Vector3(x, y, z)) < 4.5, ks = near ? .55 : 1;
    this.flash(x, y, z, big ? 3.2 : 1.5, c0, big ? .4 : .25);
    this.light(x, y + .5, z, c0, big ? 30 : 10, big ? 18 : 9, big ? .45 : .25);
    this.ring(x, y + .05, z, big ? 5 : 2.4, c1, big ? .5 : .32);
    switch (e) {
      case 'feu': {
        this.flip('boom', x, y + .3, z, 3.4 * ks, .85, { glow: .9, grow: .25 });
        if (!near) this.flip('smoke', x, y + .8, z, 3, 1.8, { color: C(.42, .38, .35), rise: 1.1, grow: .5, delay: .25 });
        const gy = Math.max(.02, terrainH(x, z));
        for (let i = 0; i < 3; i++) { const a = rnd() * 6.28, d = .5 + rnd() * .9; this.flip('flame', x + Math.cos(a) * d, gy + .55, z + Math.sin(a) * d, 1.3 + rnd() * .5, 1.4 + rnd() * .8, { loop: true, fps: 34 + rnd() * 10, color: C(1.5, 1.3, 1.2) }); }
        this.burst(x, y, z, 12, { c0: C(4, 2.2, .5), c1: C(1.3, .2, .02), speed: 6, life: .5, s0: .5, s1: .1, shape: 0, grav: -1.5 }); this.burst(x, y, z, 24, { c0: C(5, 2, .4), speed: 10, life: .9, s0: .09, grav: 8 }); break; }
      case 'givre': this.burst(x, y, z, 34, { c0: C(2.2, 3.4, 4), speed: 7, life: .7, s0: .22, s1: .03, shape: 2, grav: 10 }); this.burst(x, y, z, 10, { c0: C(.85, .95, 1), soft: true, speed: 2, life: 1, s0: .6, s1: 1.6, shape: 0, a0: .5, grav: 0 }); if (!near) this.shards(x, y, z, 7, 1.1); break;
      case 'vent': this.ring(x, y, z, 3.4, C(1.4, 1.6, 1.5), .4, UP); this.burst(x, y, z, 20, { c0: C(.95, 1, .97), soft: true, speed: 6, life: .6, s0: .6, s1: 1.5, shape: 0, a0: .35, grav: 0 }); break;
      case 'croissance': this.burst(x, y, z, 34, { c0: C(.35, .8, .2), soft: true, speed: 5, life: 1.1, s0: .2, s1: .14, shape: 2, a0: 1, grav: 6 }); this.burst(x, y, z, 14, { c0: C(1.4, 3.6, 1), speed: 4, life: .6 }); break;
      case 'explosion':
        this.shock(x, y, z, 3.6, C(3.6, 2, .7), .45);
        this.flip('boom', x, y + .6, z, 7 * ks, 1.05, { glow: 1.1, grow: .2 });
        for (let i = 0; i < 3; i++) { const a = rnd() * 6.28; this.flip('boom', x + Math.cos(a) * 1.6, y + .4 + rnd(), z + Math.sin(a) * 1.6, (3.6 + rnd() * 1.5) * ks, .8, { glow: .8, delay: .05 + i * .06 }); }
        if (!near) this.flip('smoke', x, y + 1.5, z, 6.5, 2.4, { color: C(.36, .32, .3), rise: 1.6, grow: .6, delay: .3 });
        this.burst(x, y, z, 36, { c0: C(5, 3.4, 1.4), speed: 15, life: 1, s0: .11, grav: 10 });
        this.debris(x, y + .2, z, 6, 9); this.scorch(x, z, 2.2); break;
      case 'singularite': this.ring(x, y, z, 3.4, C(2.4, 1, 4), .4, UP); this.burst(x, y, z, 34, { c0: C(2.4, 1.1, 4), speed: -7, life: .4, s0: .16, spread: 5 }); this.shock(x, y, z, 1.8, C(2.4, 1, 4), .3); break;
      case 'tornade': this.burst(x, y, z, 30, { c0: C(1.6, 3.4, 3), speed: 5, up: 2.4, life: .7, s0: .16 }); this.ring(x, y, z, 2.6, C(1.4, 3, 2.6), .4); break;
    }
  }
  /** Éclats de glace qui jaillissent puis fondent. */
  private shards(x: number, y: number, z: number, n: number, s: number) {
    const mat = new THREE.MeshStandardMaterial({ color: '#cff4ff', roughness: .4, emissive: new THREE.Color('#5bc8f0'), emissiveIntensity: .9, transparent: true, opacity: .9 });
    const g = new THREE.OctahedronGeometry(.16, 0), grp = new THREE.Group(), parts: { m: THREE.Mesh; v: THREE.Vector3 }[] = [];
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(g, mat); m.scale.set(.6, 2.2, .6).multiplyScalar(s * (.6 + rnd() * .6)); m.position.set(x, y, z); grp.add(m); parts.push({ m, v: new THREE.Vector3(rnd() - .5, rnd() * .9, rnd() - .5).normalize().multiplyScalar(5 + rnd() * 4) }); }
    this.timed(grp, .8, (u, dt) => { for (const p of parts) { p.v.y -= 18 * dt; p.m.position.addScaledVector(p.v, dt); p.m.lookAt(p.m.position.clone().add(p.v)); p.m.rotateX(Math.PI / 2); } mat.opacity = .9 * (1 - u); }, () => mat.dispose());
  }
  /** Le souffle ardent : un torrent de flammes depuis la main. */
  flameJet(o: THREE.Vector3, d: THREE.Vector3, dt: number, power = 1) {
    const n = Math.ceil(dt * 420 * power), P = this.P;
    for (let i = 0; i < n; i++) {
      const sp = 13 + rnd() * 6, sx = (rnd() - .5) * 4, sy = (rnd() - .5) * 4, sz = (rnd() - .5) * 4;
      P.glow.add({ x: o.x + d.x * .5, y: o.y + d.y * .5, z: o.z + d.z * .5, vx: d.x * sp + sx, vy: d.y * sp + sy + .8, vz: d.z * sp + sz, life: .55 + rnd() * .3, s0: .2, s1: 2.2 + rnd() * 1.2, c0: C(3, 1.7, .5), c1: C(1, .14, .02), a0: .55, drag: 2.1, grav: -3 });
      if (rnd() < .25) P.glow.add({ x: o.x + d.x, y: o.y + d.y, z: o.z + d.z, vx: d.x * sp * 1.2 + sx * 2, vy: d.y * sp + sy + 2, vz: d.z * sp * 1.2 + sz * 2, life: .9, s0: .08, s1: .02, c0: C(5, 2.4, .5), grav: 4, shape: 1, drag: 1 });
      if (rnd() < .12) P.soft.add({ x: o.x + d.x * 6, y: o.y + d.y * 6 + .5, z: o.z + d.z * 6, vx: d.x * 4, vy: 1.8, vz: d.z * 4, life: 1.8, s0: 1, s1: 3.2, c0: C(.2, .17, .15), a0: .3, a1: 0, drag: 1 });
    }
    this.light(o.x + d.x * 4, o.y + d.y * 4, o.z + d.z * 4, C(4, 1.8, .4), 22, 16, .12, 'flame');
  }

  // ---------- grands sorts ----------
  /** Annonce : cercles de runes au point visé (et dans le ciel pour l'Explosion). */
  cast(e: ElemId, x: number, y: number, z: number, r: number, ms: number) {
    const g = glowOf(e, 2.6), [c0, c1] = HUE[e];
    // effets VFX.LAB calés pour tomber pile au moment où le sort frappe
    const gy = Math.max(0, terrainH(x, z));
    if (e === 'explosion') this.lab('Meteor Strike', x, gy, z, Math.max(2.2, r / 2.6), { from: 1 - ms / 1000, yaw: rnd() * 6.28 });
    if (e === 'singularite') this.lab('Black Hole', x, gy + .2, z, 2.4, { from: -ms / 1000 + .15, hue: 272 });
    if (e === 'explosion') {
      // runes géantes dans le ciel, puis un météore tombe en diagonale
      this.rune(x, y + 22, z, r * 1.8, g, ms, { spin: 1.2, hold: .25 });
      this.rune(x, y + 22, z, r * 1.1, g.clone().multiplyScalar(1.2), ms, { small: true, spin: -2.4, hold: .25 });
      this.rune(x, y + .08, z, r * 1.2, g.clone().multiplyScalar(.75), ms, { spin: -.6, hold: .15 });
      this.rune(x, y + .1, z, r * .6, g, ms, { small: true, spin: 2, hold: .15 });
      const a = rnd() * 6.28, sx = x + Math.cos(a) * 14, sz = z + Math.sin(a) * 14, sy = y + 34;
      const mat = energyMat(C(6, 4.4, 2), C(3, .8, .1)), met = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 3), mat);
      const mh = sprite(C(3, 1.4, .3), 7); met.add(mh);
      const trail = new Trail(this.scene, C(3, 1, .15), 1.4, 26); const pos = new THREE.Vector3();
      met.position.set(sx, sy, sz); met.visible = false;
      const fall = Math.min(.75, ms / 1000 * .65);
      this.timed(met, ms / 1000, (_u, _dt, t) => {
        const k = (t - (ms / 1000 - fall)) / fall; mat.uniforms.t.value = t;
        if (k < 0) return;
        met.visible = true; const kk = k * k;
        pos.set(sx + (x - sx) * kk, sy + (y - sy) * kk, sz + (z - sz) * kk); met.position.copy(pos); met.scale.setScalar(.8 + k * .6);
        trail.push(pos, this.camP);
        for (let i = 0; i < 6; i++) this.P.glow.add({ x: pos.x + (rnd() - .5), y: pos.y + (rnd() - .5), z: pos.z + (rnd() - .5), vx: (rnd() - .5) * 3, vy: 2, vz: (rnd() - .5) * 3, life: .6, s0: 1.2, s1: .2, c0: C(4.5, 2.4, .7), c1: C(1.5, .3, .05) });
        if (rnd() < .5) this.P.soft.add({ x: pos.x, y: pos.y, z: pos.z, vy: 1, life: 2, s0: 1.4, s1: 3.5, c0: C(.22, .19, .17), a0: .45, a1: 0 });
      }, () => { trail.dispose(); mat.dispose(); });
      // l'air se charge : étincelles qui montent vers les runes
      this.timed(null, ms / 1000, () => { for (let k = 0; k < 5; k++) { const aa = rnd() * 6.28, rr = rnd() * r; this.P.glow.add({ x: x + Math.cos(aa) * rr, y: y + .2, z: z + Math.sin(aa) * rr, vy: 9 + rnd() * 9, life: 1.2, s0: .14, s1: .03, c0: g, shape: 1 }); } });
    } else if (e === 'singularite') {
      this.rune(x, y + HOLE.y, z, 3.6, g, ms, { normal: new THREE.Vector3(0, 0, 1).applyAxisAngle(UP, rnd() * 6), spin: 3, small: true });
      this.rune(x, y + .08, z, 4.4, g.clone().multiplyScalar(.6), ms, { spin: -1 });
    } else if (e === 'tornade') {
      this.rune(x, y + .08, z, r * 2.2, g, ms, { spin: 3 }); this.rune(x, y + .1, z, r * 1.2, c1, ms, { small: true, spin: -5 });
      this.timed(null, ms / 1000, () => { for (let k = 0; k < 6; k++) { const aa = rnd() * 6.28, rr = r * 2.2; this.P.soft.add({ x: x + Math.cos(aa) * rr, y: y + .3, z: z + Math.sin(aa) * rr, vx: -Math.sin(aa) * 8 - Math.cos(aa) * 3, vy: 1 + rnd() * 2, vz: Math.cos(aa) * 8 - Math.sin(aa) * 3, life: .8, s0: .6, s1: 1.4, c0: C(.85, .82, .74), a0: .35, a1: 0, drag: 2 }); } });
    } else {
      this.rune(x, y + .08, z, r * (e === 'givre' ? 1.15 : 1.4), g, ms, { spin: 1, small: e === 'croissance' });
      this.rune(x, y + .1, z, r * .6, c0.clone().multiplyScalar(.7), ms, { spin: -2.5, small: true });
    }
  }
  gel(x: number, y: number, z: number, r: number) {
    this.lab('Frost Nova', x, Math.max(0, terrainH(x, z)), z, Math.max(1.6, r / 3));
    this.ring(x, y + .1, z, r * 1.3, C(2.2, 3.4, 4), .6);
    this.shock(x, y + .5, z, r * .9, C(1.6, 2.6, 3.4), .45);
    this.flash(x, y + 1, z, r * .6, C(1.6, 2.4, 3), .3);
    this.light(x, y + 2, z, C(2, 3, 4), 40, r * 3, .7);
    this.scorch(x, z, r * 1.1, true);
    // une éruption de cristaux de glace, plus hauts au centre
    const grp = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: '#d8f6ff', roughness: .4, metalness: .1, transparent: true, opacity: .9, emissive: new THREE.Color('#47b4e6'), emissiveIntensity: .8, flatShading: true });
    const geo = new THREE.CylinderGeometry(0, .5, 1, 6, 1); geo.translate(0, .5, 0);
    const spikes: { m: THREE.Mesh; h: number; d: number }[] = [];
    for (let i = 0; i < 70; i++) {
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * r, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, gy = Math.max(.1, terrainH(px, pz));
      const m = new THREE.Mesh(geo, mat); m.position.set(px, gy - .1, pz);
      const tilt = (d / r) * .9; m.rotation.set(Math.sin(a) * tilt + (rnd() - .5) * .3, rnd() * 6, -Math.cos(a) * tilt + (rnd() - .5) * .3);
      const h = (1 + rnd() * 1.8) * (1.7 - d / r) * 1.4; m.scale.set(.7 + rnd() * .9, .01, .7 + rnd() * .9); m.castShadow = true; grp.add(m); spikes.push({ m, h, d });
    }
    this.timed(grp, 2.8, (_u, _dt, t) => {
      for (const s of spikes) { const k = Math.min(1, Math.max(0, (t - s.d * .025) / .14)); s.m.scale.y = s.h * (1 - Math.pow(1 - k, 3)) * (t > 2.1 ? Math.max(0, 1 - (t - 2.1) / .7) : 1); }
    }, () => mat.dispose());
    this.burst(x, y + .3, z, 110, { c0: C(2.2, 3.4, 4), speed: 9, up: 1.4, life: 1.1, s0: .2, s1: .02, shape: 2, grav: 4, spread: r });
    this.burst(x, y + .3, z, 24, { c0: C(.85, .95, 1), soft: true, speed: 3.5, life: 1.8, s0: 1.2, s1: 3.5, shape: 0, a0: .22, grav: -.3, spread: r * 1.3 });
  }
  /** La bourrasque : une immense vague de vent en croissant qui balaie tout. */
  gust(x: number, y: number, z: number, yaw: number, len: number) {
    const d = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), side = new THREE.Vector3(d.z, 0, -d.x);
    for (let w = 0; w < 3; w++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
        uniforms: { a: { value: 0 }, t: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform float a; uniform float t; varying vec2 vUv; ${NOISE}
          void main(){ float s = sin(vUv.x * 3.1416); float n = fbm(vec3(vUv.x * 9. - t * 5., vUv.y * 3., t));
            float k = s * smoothstep(0., .35, vUv.y) * smoothstep(1., .55, vUv.y) * (.45 + n * .8) * a;
            gl_FragColor = vec4(vec3(1.6, 2., 1.85) * k, k); }`,
      });
      const arc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true, -1.1, 2.2), mat);
      const delay = w * .08, start = new THREE.Vector3(x, y - .6 + w * .5, z);
      arc.rotation.y = yaw + Math.PI;
      this.timed(arc, .75 + delay, (_u, _dt, t) => {
        const k = Math.max(0, t - delay) / .75, dist = k * len * 1.15, R = 1.5 + dist;
        arc.position.copy(start).addScaledVector(d, -R + dist + 1.2);
        arc.scale.set(R, 1.6 + k * 1.8, R); mat.uniforms.t.value = t; mat.uniforms.a.value = Math.min(1, k * 6) * (1 - k);
      }, () => mat.dispose());
    }
    const smat = add(C(1.6, 1.7, 1.65), streakTex, { opacity: .8 });
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4, .12), smat.clone());
      const off = side.clone().multiplyScalar((rnd() - .5) * 4), up = (rnd() - .5) * 2.4;
      m.position.set(x + off.x, y + up, z + off.z);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), side, UP)); m.rotateX(rnd() * Math.PI);
      const sp = 26 + rnd() * 16, delay = rnd() * .15, spread = (rnd() - .5) * 1.1, start = m.position.clone();
      this.timed(m, .6 + delay, (_u, _dt, t) => {
        const k = Math.max(0, t - delay), dist = k * sp;
        m.position.copy(start).addScaledVector(d, dist).addScaledVector(side, spread * dist * .45);
        (m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, k * 8) * (1 - dist / (len * 1.3)));
      });
    }
    for (let i = 0; i < 60; i++) {
      const a = (rnd() - .5) * 1.3, dir = d.clone().applyAxisAngle(UP, a), sp = 12 + rnd() * 12;
      this.P.soft.add({ x: x + dir.x, y: y - .5 + (rnd() - .5) * 2, z: z + dir.z, vx: dir.x * sp, vy: (rnd() - .3) * 2.5, vz: dir.z * sp, life: 1 + rnd() * .5, s0: .6, s1: 2.4, c0: C(.92, .95, .9), a0: .3, a1: 0, drag: 2 });
      if (i % 3 === 0) this.P.soft.add({ x: x + dir.x * 2, y: y - 1, z: z + dir.z * 2, vx: dir.x * sp, vy: 2 + rnd() * 4, vz: dir.z * sp, life: 1.4, s0: .16, s1: .14, c0: C(.4, .7, .25), a0: 1, a1: 0, drag: 1.5, grav: 4, shape: 2 });
    }
  }
  /** Le bosquet : des racines géantes jaillissent, une pluie de pétales. */
  grove(x: number, y: number, z: number, r: number) {
    this.lab('Petal Storm', x, Math.max(0, terrainH(x, z)), z, Math.max(1.4, r / 2.6), { hue: 135, speed: 1.3 });
    this.ring(x, y + .1, z, r * 1.5, C(1.4, 3.6, .9), .8);
    this.flash(x, y + 1, z, 2.6, C(1.2, 3, .7), .35);
    this.light(x, y + 2, z, C(1.4, 3.6, .8), 30, 16, .8);
    const mat = new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: .8 }), vine = new THREE.MeshStandardMaterial({ color: '#4c9a2e', roughness: .7, emissive: new THREE.Color('#2a6a14'), emissiveIntensity: .4 });
    const grp = new THREE.Group(), roots: { m: THREE.Mesh; n: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * 6.28 + rnd() * .4, d0 = .3 + rnd() * .6, len = 3 + rnd() * 3.5, gy = Math.max(.05, terrainH(x, z));
      const pts = [new THREE.Vector3(x + Math.cos(a) * d0, gy - .5, z + Math.sin(a) * d0)];
      for (let k = 1; k <= 4; k++) { const q = k / 4; pts.push(new THREE.Vector3(x + Math.cos(a + q * .6) * (d0 + q * len * .55), gy + Math.sin(q * 2.6) * len * .55, z + Math.sin(a + q * .6) * (d0 + q * len * .55))); }
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, .26 * (1 - rnd() * .3), 6), m = new THREE.Mesh(geo, i % 3 ? mat : vine);
      m.castShadow = true; geo.setDrawRange(0, 0); grp.add(m); roots.push({ m, n: geo.index!.count });
    }
    this.timed(grp, 2.6, (_u, _dt, t) => {
      const k = t < .35 ? t / .35 : t > 2 ? Math.max(0, 1 - (t - 2) / .6) : 1;
      for (const q of roots) q.m.geometry.setDrawRange(0, Math.floor(q.n * (1 - Math.pow(1 - k, 2)) / 6) * 6);
    }, () => { mat.dispose(); vine.dispose(); });
    this.burst(x, y + .5, z, 110, { c0: C(.35, .8, .2), soft: true, speed: 11, up: 1.6, life: 1.8, s0: .24, s1: .16, shape: 2, a0: 1, grav: 7, drag: 1.2 });
    this.burst(x, y + .2, z, 50, { c0: C(1.6, 3.8, 1.2), speed: 6, up: 1.2, life: 1.2, s0: .12, spread: r * 2 });
    for (let i = 0; i < 40; i++) { const a = rnd() * 6.28, dd = rnd() * r * 2.5; this.P.soft.add({ x: x + Math.cos(a) * dd, y: y + 4 + rnd() * 4, z: z + Math.sin(a) * dd, vx: (rnd() - .5) * 2, vy: -.4, vz: (rnd() - .5) * 2, life: 3, s0: .16, s1: .12, c0: [C(1, .98, .92), C(1, .7, .85), C(1, .55, .75)][i % 3], a0: 1, a1: 0, grav: .4, drag: 1.5, shape: 2 }); }
  }
  /** L'Explosion : boule de feu géante, onde de choc, champignon de fumée, débris. */
  blast(x: number, y: number, z: number, r: number) {
    this.flash(x, y + 1.5, z, r * 1.3, C(4, 3, 1.6), .4);
    this.light(x, y + 3, z, C(5, 3, 1.2), 120, r * 5, 1.1);
    this.ring(x, y + .2, z, r * 3, C(4, 2.2, .7), .9);
    this.ring(x, y + .3, z, r * 1.8, C(5, 3.5, 1.6), .45);
    this.shock(x, y + 1, z, r * 1.9, C(2.2, 1.2, .4), .6);
    this.scorch(x, z, r * 1.3);
    // la boule de feu : une énorme explosion au centre, une couronne d'explosions autour, puis le champignon
    this.flip('boom', x, y + r * .7, z, r * 2.6, 1.5, { glow: 1.2, grow: .3 });
    for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28 + rnd() * .5, d = r * (.5 + rnd() * .35); this.flip('boom', x + Math.cos(a) * d, y + 1 + rnd() * r * .4, z + Math.sin(a) * d, r * (1 + rnd() * .5), 1.1, { glow: .9, delay: .04 + rnd() * .3 }); }
    for (let i = 0; i < 5; i++) this.flip('smoke', x + (rnd() - .5) * r * .6, y + r * (.6 + i * .35), z + (rnd() - .5) * r * .6, r * (1.6 + i * .25), 3.4, { color: C(.34, .3, .28), rise: 2.2 + i * .5, grow: .7, delay: .35 + i * .12 });
    for (let i = 0; i < 6; i++) { const a = rnd() * 6.28, d = r * (.3 + rnd() * .8), gy = Math.max(.02, terrainH(x + Math.cos(a) * d, z + Math.sin(a) * d)); this.flip('flame', x + Math.cos(a) * d, gy + 1.1, z + Math.sin(a) * d, 2.4 + rnd() * 1.2, 2.5 + rnd() * 1.5, { loop: true, fps: 32, color: C(1.5, 1.3, 1.2), delay: .3 }); }
    // colonne et chapeau de fumée
    for (let i = 0; i < 30; i++) {
      const h = rnd(), a = rnd() * 6.28, rr = (h > .7 ? r * 1.1 : r * .35) * Math.sqrt(rnd());
      this.P.soft.add({ x: x + Math.cos(a) * rr * .4, y: y + 1, z: z + Math.sin(a) * rr * .4, vx: Math.cos(a) * rr * .5, vy: 4 + h * 9, vz: Math.sin(a) * rr * .5, life: 3 + rnd() * 2, s0: 2, s1: 6.5, c0: C(.32, .26, .22), c1: C(.55, .53, .52), a0: .55, a1: 0, drag: 1.1, grav: -.4 });
    }
    this.burst(x, y + 1, z, 70, { c0: C(5, 3.2, 1.2), c1: C(1.8, .35, .05), speed: r * 3.4, up: .9, life: .9, s0: 1.6, s1: .25, shape: 0, grav: 2, drag: 2.4 });
    this.burst(x, y + 1, z, 90, { c0: C(5, 3.4, 1.4), speed: r * 5.5, up: 1.4, life: 1.6, s0: .14, s1: .03, grav: 12, drag: 1 });
    this.burst(x, y + .3, z, 50, { c0: C(.5, .4, .3), soft: true, speed: r * 2.4, up: 2, life: 1.8, s0: .22, s1: .18, shape: 2, a0: 1, grav: 14, drag: .6 });
    this.debris(x, y + .5, z, 22, 16);
  }
  /** Fin du trou noir : implosion, puis déflagration violette. */
  crush(x: number, y: number, z: number, r: number) {
    this.lab('Holy Smite', x, Math.max(0, terrainH(x, z)), z, Math.max(1.6, r / 3), { hue: 280, from: .3 });
    this.flash(x, y, z, r * 1.3, C(3.4, 1.6, 5), .45);
    this.light(x, y, z, C(2.4, 1, 4), 70, r * 4, .8);
    this.shock(x, y, z, r * 2, C(2.6, 1.1, 4.4), .7);
    this.ring(x, y, z, r * 3, C(2.6, 1.1, 4.4), .7, UP);
    this.ring(x, Math.max(.1, terrainH(x, z)) + .1, z, r * 2.6, C(1.8, .8, 3.2), .8);
    this.burst(x, y, z, 180, { c0: C(2.6, 1.2, 4.4), c1: C(.6, .1, 1.2), speed: 20, life: .9, s0: .3, s1: .05, grav: 0, drag: 2.5 });
    this.debris(x, y, z, 12, 14, '#5a4a6a');
  }
  hitSpark(e: ElemId, x: number, y: number, z: number, big: boolean) {
    const [c0] = HUE[e];
    this.burst(x, y, z, big ? 40 : 16, { c0, speed: big ? 12 : 7, life: .45, s0: .16, grav: 4 });
    this.flash(x, y, z, big ? 1.6 : .8, c0, .18);
    if (big) { this.ring(x, y, z, 3.2, c0.clone().multiplyScalar(.8), .35, UP); this.light(x, y, z, c0, 14, 10, .25); }
  }

  // ---------- objets persistants ----------
  entAdd(e: Ent, age: number) {
    const off = Date.now() - (e.t0 + age);
    const old = this.ents.get(e.id);
    if (old) { old.e.fire = e.fire; return; }
    if (e.k === 'tree') { this.onTree(e, age, true); this.ents.set(e.id, { e, obj: new THREE.Object3D(), off, upd: () => {} }); return; }
    if (e.k === 'flame') {
      const obj = new THREE.Object3D();
      this.ents.set(e.id, { e, obj, off, upd: (now, dt) => { if (now > e.t0 + e.life) return; const s = this.flameSource(e.owner); if (s) this.flameJet(s.o, s.d, dt); } });
      return;
    }
    if (e.k === 'tornado') { this.tornado(e, off); return; }
    if (e.k === 'hole') { this.hole(e, off); }
  }
  /** La tornade géante : trois entonnoirs qui tournent, un tapis de poussière, des débris en orbite. */
  private tornado(e: Ent, off: number) {
    const H = 26, R = TWISTER.radius, grp = new THREE.Group();
    const mk = (k: number, bright: number) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { t: { value: 0 }, fire: { value: 0 }, k: { value: k }, a: { value: 0 }, b: { value: bright } },
      vertexShader: `uniform float t; varying vec2 vUv; void main(){ vUv = uv; vec3 p = position;
        float h = uv.y; p.x += sin(t * 1.3 + h * 4.) * h * 1.6; p.z += cos(t * 1.1 + h * 3.5) * h * 1.6;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: `uniform float t; uniform float fire; uniform float k; uniform float a; uniform float b; varying vec2 vUv; ${NOISE}
        void main(){
          vec3 q = vec3(vUv.x * 8. + vUv.y * 5. * k - t * 2.6 * k, vUv.y * 6. - t * 2., t * .3);
          float v = fbm(q), s = smoothstep(.42, .85, fbm(q * vec3(1.6, .35, 1.) + 3.));
          float lines = smoothstep(.55, .95, n3(vec3(vUv.x * 40. + vUv.y * 18. * k - t * 9. * k, vUv.y * 2., t)));
          float band = (.22 + smoothstep(.3, .8, v) * .6 + s * .45 + lines * .35) * smoothstep(0., .06, vUv.y) * smoothstep(1., .8, vUv.y);
          // en bas la poussière soulevée, au-dessus le vent magique (turquoise strié de blanc)
          float low = smoothstep(.32, .02, vUv.y);
          vec3 magic = mix(vec3(.16, .7, .62), vec3(1.5, 2.6, 2.3), s * .7 + lines * .6) * (.55 + v * .7) * b;
          vec3 dust = mix(vec3(.34, .32, .29), vec3(.82, .79, .72), v);
          vec3 fl = mix(vec3(2.2, .45, .06), vec3(3.4, 1.8, .55), v) + vec3(3., 2., .8) * (s + lines * .5);
          gl_FragColor = vec4(mix(mix(magic, dust, low * .85), fl, fire), band * a * mix(.82, .95, fire));
        }`,
    });
    const funnel = (r0: number, r1: number, h: number, segs: number) => {
      const pts: THREE.Vector2[] = []; for (let i = 0; i <= 16; i++) { const q = i / 16; pts.push(new THREE.Vector2(r0 + (r1 - r0) * Math.pow(q, 1.7), q * h)); }
      return new THREE.LatheGeometry(pts, segs);
    };
    const layers = [
      new THREE.Mesh(funnel(R * .55, R * 3.6, H, 40), mk(1, 1)),
      new THREE.Mesh(funnel(R * .4, R * 2.6, H * .95, 32), mk(-1.5, 1.15)),
      new THREE.Mesh(funnel(R * .25, R * 1.6, H * .85, 24), mk(2.2, 1.35)),
    ];
    for (const m of layers) grp.add(m);
    // le tapis de poussière qui tourne au sol
    const skirtMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, a: { value: 0 }, fire: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float t; uniform float a; uniform float fire; varying vec2 vP; ${NOISE}
        void main(){ float r = length(vP), an = atan(vP.y, vP.x); float n = fbm(vec3(an * 3. + t * 3. - r * .6, r * .8, t * .5));
          float k = smoothstep(${(R * 4.2).toFixed(2)}, ${(R * .8).toFixed(2)}, r) * (.25 + n * .75) * a;
          gl_FragColor = vec4(mix(vec3(.72, .68, .6), vec3(1.6, .5, .1), fire), k * .75); }`,
    });
    const skirt = new THREE.Mesh(new THREE.CircleGeometry(R * 4.2, 48), skirtMat); skirt.rotation.x = -Math.PI / 2; skirt.position.y = .15; grp.add(skirt);
    // débris en orbite
    const debM = new THREE.MeshStandardMaterial({ color: '#7a6450', roughness: .9, flatShading: true });
    const deb = new THREE.InstancedMesh(new THREE.BoxGeometry(.5, .25, .9), debM, 46); deb.castShadow = true; grp.add(deb);
    const orbit = Array.from({ length: 46 }, () => ({ h: rnd() * H * .8, a: rnd() * 6.28, sp: 1.6 + rnd() * 2.4, s: .5 + rnd() * 1.4, w: rnd() * 6 }));
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), ev = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    this.scene.add(grp);
    const mats = [...layers.map(m => m.material as THREE.ShaderMaterial)];
    let fireK = 0, born = 0;
    this.ents.set(e.id, { e, obj: grp, off, end: () => { debM.dispose(); skirtMat.dispose(); mats.forEach(m => m.dispose()); }, upd: (now, dt) => {
      const p = entPos(e, now), alive = now >= e.t0;
      grp.visible = alive; if (!alive) return;
      born = Math.min(1, born + dt * 1.6);
      const end = Math.min(1, (e.t0 + e.life - now) / 600);
      const gy = Math.max(0, terrainH(p.x, p.z));
      grp.position.set(p.x, gy, p.z);
      fireK += ((e.fire ? 1 : 0) - fireK) * Math.min(1, dt * 3);
      const tt = now / 1000;
      // caméra dans l'entonnoir : on l'estompe pour ne pas aveugler
      const near = THREE.MathUtils.smoothstep(Math.hypot(this.camP.x - p.x, this.camP.z - p.z), R * .9, R * 2.6);
      for (const m of mats) { m.uniforms.t.value = tt; m.uniforms.fire.value = fireK; m.uniforms.a.value = born * Math.max(0, end) * (.15 + near * .85); }
      skirtMat.uniforms.t.value = tt; skirtMat.uniforms.a.value = born * Math.max(0, end); skirtMat.uniforms.fire.value = fireK;
      grp.scale.set(.6 + born * .4, born, .6 + born * .4);
      layers.forEach((m, i) => { m.rotation.y += dt * (3 + i * 1.6); });
      for (let i = 0; i < orbit.length; i++) {
        const o = orbit[i]; o.a += dt * o.sp * (1.6 - o.h / H); o.h = (o.h + dt * 3.5) % (H * .85);
        const rr = R * .7 + (R * 3.2 - R * .7) * Math.pow(o.h / H, 1.7) * .85;
        ev.set(tt * o.w, tt * o.w * .7, 0); q.setFromEuler(ev);
        mtx.compose(pv.set(Math.cos(o.a) * rr, o.h + Math.sin(tt * 2 + i) * .4, Math.sin(o.a) * rr), q, sv.setScalar(o.s * Math.max(.01, end) * born));
        deb.setMatrixAt(i, mtx);
      }
      deb.instanceMatrix.needsUpdate = true;
      // poussière, feuilles et flammes qui tournoient
      for (let i = 0; i < 9; i++) {
        const a = rnd() * 6.28, h = rnd() * H * .9, rr = (R * .6 + Math.pow(h / H, 1.7) * R * 3) * (.85 + rnd() * .3);
        const tx = -Math.sin(a) * 14, tz = Math.cos(a) * 14;
        if (e.fire) this.P.glow.add({ x: p.x + Math.cos(a) * rr, y: gy + h, z: p.z + Math.sin(a) * rr, vx: tx, vy: 5, vz: tz, life: .45, s0: 1.4, s1: .3, c0: C(4.5, 2.2, .5), c1: C(1.4, .2, .02), drag: 3 });
        else this.P.soft.add({ x: p.x + Math.cos(a) * rr, y: gy + h, z: p.z + Math.sin(a) * rr, vx: tx, vy: 4, vz: tz, life: .6, s0: 1.1, s1: 2.6, c0: C(.86, .84, .76), a0: .3, a1: 0, drag: 3 });
      }
      for (let i = 0; i < 3; i++) { const a = rnd() * 6.28, rr = R * (1 + rnd() * 2.5); this.P.soft.add({ x: p.x + Math.cos(a) * rr, y: gy + .3, z: p.z + Math.sin(a) * rr, vx: -Math.sin(a) * 10 - Math.cos(a) * 4, vy: 1 + rnd() * 3, vz: Math.cos(a) * 10 - Math.sin(a) * 4, life: 1, s0: 1.2, s1: 3, c0: C(.78, .74, .66), a0: .4, a1: 0, drag: 2 }); }
      if (rnd() < .7) this.P.soft.add({ x: p.x + (rnd() - .5) * 4, y: gy + .2, z: p.z + (rnd() - .5) * 4, vx: (rnd() - .5) * 5, vy: 6 + rnd() * 5, vz: (rnd() - .5) * 5, life: 2, s0: .16, s1: .14, c0: C(.35, .6, .2), a0: 1, a1: 0, grav: 2, shape: 2 });
      if (e.fire) this.light(p.x, gy + 6, p.z, C(4, 1.8, .4), 45, 26, .1, 'tornado' + e.id);
    } });
  }
  /** Le trou noir : sphère noire, anneau de lumière déformée, disque d'accrétion, matière aspirée. */
  private hole(e: Ent, off: number) {
    const grp = new THREE.Group(); grp.position.set(e.x, e.y, e.z);
    const core = new THREE.Mesh(new THREE.SphereGeometry(1.3, 32, 20), new THREE.MeshBasicMaterial({ color: '#000000' }));
    const rim = new THREE.Mesh(new THREE.SphereGeometry(1.7, 32, 20), shellMat(C(2.6, 1.1, 4.6)));
    const halo = sprite(C(1.4, .6, 2.6), 9);
    const diskMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } }, toneMapped: false,
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float t; varying vec2 vP; ${NOISE}
        void main(){ float r = length(vP), a = atan(vP.y, vP.x);
          float s = fbm(vec3(a * 2.5 + r * 1.2 - t * 4., r * 1.4, t * .4)); s = pow(clamp(s, 0., 1.), 1.5) * 1.6;
          float f = smoothstep(5.6, 2.2, r) * smoothstep(1.7, 2.1, r);
          vec3 c = mix(vec3(.9, .35, 2.), vec3(3.2, 2.2, 3.6), smoothstep(3.2, 1.8, r));
          gl_FragColor = vec4(c * (.25 + s), f * (.35 + s * .65)); }`,
    });
    const disk = new THREE.Mesh(new THREE.RingGeometry(1.8, 5.6, 96, 1), diskMat); disk.rotation.x = -Math.PI / 2 + .35;
    const disk2 = new THREE.Mesh(new THREE.RingGeometry(1.8, 4.2, 96, 1), diskMat); disk2.rotation.x = .25; disk2.rotation.y = .6;
    grp.add(halo, core, rim, disk, disk2); this.scene.add(grp);
    let born = 0;
    this.ents.set(e.id, { e, obj: grp, off, end: () => diskMat.dispose(), upd: (now, dt) => {
      const alive = now >= e.t0; grp.visible = alive; if (!alive) return;
      born = Math.min(1, born + dt * 3);
      const end = e.t0 + e.life - now, sc = born * (1 + Math.sin(now / 90) * .04) * (end < 300 ? Math.max(.1, end / 300) : 1) * (1 + Math.min(1, (now - e.t0) / e.life) * .4);
      grp.scale.setScalar(sc); grp.visible = this.camP.distanceTo(grp.position) > 2.2 * sc;
      diskMat.uniforms.t.value = now / 1000; disk.rotation.z += dt * 2; disk2.rotation.z -= dt * 1.4;
      for (let i = 0; i < 6; i++) {
        const a = rnd() * 6.28, rr = 7 + rnd() * 8, y = (rnd() - .5) * 4;
        const px = e.x + Math.cos(a) * rr, pz = e.z + Math.sin(a) * rr, sp = rr / .7;
        this.P.glow.add({ x: px, y: e.y + y, z: pz, vx: (-Math.cos(a) - Math.sin(a) * .6) * sp, vy: -y / .7, vz: (-Math.sin(a) + Math.cos(a) * .6) * sp, life: .52, s0: .16, s1: .03, c0: C(1.8, .8, 3.2), c1: C(.6, .15, 1.2), shape: 1 });
      }
      const gy = Math.max(0, terrainH(e.x, e.z));
      if (e.y - gy < 7) for (let i = 0; i < 3; i++) { const a = rnd() * 6.28, rr = 2 + rnd() * 7; this.P.soft.add({ x: e.x + Math.cos(a) * rr, y: gy + .2, z: e.z + Math.sin(a) * rr, vx: -Math.cos(a) * rr * 1.4, vy: (e.y - gy) * 1.3, vz: -Math.sin(a) * rr * 1.4, life: .7, s0: .6, s1: .25, c0: C(.75, .65, .5), a0: .5, a1: 0 }); }
      this.light(e.x, e.y, e.z, C(2.2, .9, 4), 18, 18, .1, 'hole' + e.id);
    } });
  }
  entEnd(id: number, silent = false) {
    const x = this.ents.get(id); if (!x) return;
    this.ents.delete(id);
    if (x.e.k === 'tree') { this.onTree(x.e, 0, false); return; }
    this.scene.remove(x.obj);
    x.obj.traverse(o => { (o as THREE.Mesh).geometry?.dispose?.(); });
    x.end?.();
    if (!silent && x.e.k === 'tornado') { const p = entPos(x.e, Date.now() - x.off); this.burst(p.x, Math.max(0, terrainH(p.x, p.z)) + 3, p.z, 60, { c0: C(.8, .8, .75), soft: true, speed: 7, life: 1.6, s0: 1.4, s1: 3.5, shape: 0, a0: .3, grav: 0, spread: 5 }); }
  }
  entList() { const now = Date.now(); return [...this.ents.values()].map(x => ({ e: x.e, now: now - x.off })); }

  // ---------- divers ----------
  splash(x: number, z: number) {
    this.burst(x, .2, z, 80, { c0: C(.9, .97, 1), soft: true, speed: 8, up: 2.4, life: 1.2, s0: .4, s1: .25, shape: 0, a0: .9, grav: 16, drag: .5 });
    this.ring(x, .12, z, 5, C(1.2, 1.4, 1.5), 1);
  }
  beam(x: number, y: number, z: number, color: THREE.Color) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(.9, .9, 40, 20, 1, true), add(color.clone().multiplyScalar(1.8), undefined, { opacity: .55 }));
    m.position.set(x, y + 20, z);
    this.timed(m, 1, u => { m.scale.set(1 - u, 1, 1 - u); (m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * .55; });
    this.rune(x, y + .06, z, 2.6, color.clone().multiplyScalar(2), 600, { small: true });
    this.light(x, y + 2, z, color.clone().multiplyScalar(3), 12, 10, .8);
  }
  dash(x: number, y: number, z: number, color: THREE.Color) {
    for (let i = 0; i < 4; i++) this.P.soft.add({ x: x + (rnd() - .5) * .6, y: y + .2 + rnd() * 1.4, z: z + (rnd() - .5) * .6, life: .45, s0: .6, s1: 1, c0: color, a0: .35, a1: 0 });
  }
}
