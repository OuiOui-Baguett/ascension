// ============================================================
// Particules : un seul nuage de points par mode de mélange (additif pour le feu
// et la magie, normal pour la fumée, la poussière, les feuilles). Des milliers de
// particules pour deux appels de dessin.
// ============================================================
import * as THREE from 'three';
import { shrinkTexture } from './texmem';

export interface PSpawn {
  x: number; y: number; z: number; vx?: number; vy?: number; vz?: number;
  life: number; s0: number; s1?: number; c0: THREE.Color; c1?: THREE.Color; a0?: number; a1?: number;
  drag?: number; grav?: number; /** forme : 0 disque doux, 1 étincelle (cœur dur), 2 flocon/éclat (carré tourné) */ shape?: number;
  /** case de l'atlas de textures (Kenney Particle Pack, CC0) ; sinon choisie d'après la forme et la couleur */ tex?: number; spin?: number;
}
/** Cases de l'atlas fx.png (4 × 4). */
export const TEX = { glow: 0, star: 1, flame: 2, tongue: 3, fire: 4, puff: 5, cloud: 6, ring: 7, spark: 8, bright: 9, cross: 10, twirl: 11, flare: 12, dirt: 13, blob: 14, streak: 15 } as const;
let ATLAS: THREE.Texture | null = null;
const atlas = () => { if (!ATLAS) { ATLAS = new THREE.TextureLoader().load(import.meta.env.BASE_URL + 'tex/fx.png', t => shrinkTexture(t)); ATLAS.colorSpace = THREE.NoColorSpace; } return ATLAS; };

export class Particles {
  points: THREE.Points; private n = 0;
  private p: Float32Array; private v: Float32Array; private c0: Float32Array; private c1: Float32Array;
  private age: Float32Array; private life: Float32Array; private s: Float32Array; private a: Float32Array; private k: Float32Array;
  private gPos: THREE.BufferAttribute; private gCol: THREE.BufferAttribute; private gSize: THREE.BufferAttribute; private gA: THREE.BufferAttribute; private gShape: THREE.BufferAttribute;
  private shape: Float32Array; private rot: Float32Array; private spin: Float32Array; private gRot: THREE.BufferAttribute;
  constructor(scene: THREE.Scene, public max: number, private additive: boolean) {
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.c0 = new Float32Array(max * 3); this.c1 = new Float32Array(max * 3);
    this.age = new Float32Array(max); this.life = new Float32Array(max); this.s = new Float32Array(max * 2); this.a = new Float32Array(max * 2); this.k = new Float32Array(max * 2);
    this.shape = new Float32Array(max); this.rot = new Float32Array(max); this.spin = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.gPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.gCol = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.gSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.gA = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.gShape = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.gRot = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.gPos); g.setAttribute('aCol', this.gCol); g.setAttribute('aSize', this.gSize); g.setAttribute('aA', this.gA); g.setAttribute('aShape', this.gShape); g.setAttribute('aRot', this.gRot);
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const m = new THREE.ShaderMaterial({
      uniforms: { uPx: { value: 600 }, uGain: { value: additive ? .6 : 1 }, uTex: { value: atlas() } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false,
      vertexShader: `attribute vec3 aCol; attribute float aSize; attribute float aA; attribute float aShape; attribute float aRot; uniform float uPx;
        varying vec3 vC; varying float vA; varying float vS; varying float vR;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uPx / max(.3, -mv.z), 1., 360.); vC = aCol; vS = aShape; vR = aRot;
          // tout près de la caméra : on efface (sinon l'écran se remplit de lumière)
          vA = aA * smoothstep(.8, 3.4, -mv.z); }`,
      fragmentShader: `uniform float uGain; uniform sampler2D uTex; varying vec3 vC; varying float vA; varying float vS; varying float vR;
        void main(){ vec2 q = gl_PointCoord * 2. - 1.; float r = length(q), f;
          if (vS > 9.5) {
            float c = cos(vR), s = sin(vR); vec2 w = vec2(c * q.x - s * q.y, s * q.x + c * q.y) * .5 + .5;
            if (w.x < 0. || w.y < 0. || w.x > 1. || w.y > 1.) discard;
            float tl = vS - 10.; vec2 uv = vec2((mod(tl, 4.) + w.x) / 4., 1. - (floor(tl / 4.) + w.y) / 4.);
            f = texture2D(uTex, uv).a;
          }
          else if (vS < .5) f = pow(max(0., 1. - r), 1.6);
          else if (vS < 1.5) f = smoothstep(1., .2, r) * .6 + smoothstep(.35, 0., r);
          else { vec2 d = abs(vec2(q.x + q.y, q.x - q.y)) * .7071; f = smoothstep(1., .75, d.x + d.y * .45) * (1. - r * .3); }
          if (f < .01) discard; gl_FragColor = vec4(vC * uGain, vA * f); }`,
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);
  }
  get count() { return this.n; }
  add(o: PSpawn) {
    if (this.n >= this.max) return;
    const i = this.n++, i3 = i * 3;
    this.p[i3] = o.x; this.p[i3 + 1] = o.y; this.p[i3 + 2] = o.z;
    this.v[i3] = o.vx ?? 0; this.v[i3 + 1] = o.vy ?? 0; this.v[i3 + 2] = o.vz ?? 0;
    const c1 = o.c1 ?? o.c0;
    this.c0[i3] = o.c0.r; this.c0[i3 + 1] = o.c0.g; this.c0[i3 + 2] = o.c0.b;
    this.c1[i3] = c1.r; this.c1[i3 + 1] = c1.g; this.c1[i3 + 2] = c1.b;
    this.age[i] = 0; this.life[i] = o.life;
    this.s[i * 2] = o.s0; this.s[i * 2 + 1] = o.s1 ?? o.s0;
    this.a[i * 2] = o.a0 ?? 1; this.a[i * 2 + 1] = o.a1 ?? 0;
    this.k[i * 2] = o.drag ?? 0; this.k[i * 2 + 1] = o.grav ?? 0;
    // texture choisie d'après l'usage : flammes pour les teintes chaudes, fumée en volutes, étoiles pour les étincelles
    let tx = o.tex;
    if (tx === undefined) {
      const sh = o.shape ?? 0, warm = o.c0.r > o.c0.b * 1.6 && o.c0.r > 1.2;
      if (this.additive) tx = sh === 0 ? (warm ? (Math.random() < .5 ? TEX.flame : TEX.fire) : TEX.blob) : sh === 1 ? (Math.random() < .5 ? TEX.star : TEX.flare) : TEX.star;
      else tx = sh === 0 ? (Math.random() < .7 ? TEX.puff : TEX.cloud) : -1;
    }
    this.shape[i] = tx >= 0 ? 10 + tx : (o.shape ?? 0);
    this.rot[i] = Math.random() * 6.283; this.spin[i] = o.spin ?? (Math.random() - .5) * (this.additive ? 3 : 1.2);
  }
  update(dt: number, camera: THREE.PerspectiveCamera, heightPx: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uPx.value = heightPx * .5 / Math.tan(camera.fov * Math.PI / 360);
    const P = this.gPos.array as Float32Array, C = this.gCol.array as Float32Array, S = this.gSize.array as Float32Array, A = this.gA.array as Float32Array, SH = this.gShape.array as Float32Array, R = this.gRot.array as Float32Array;
    let i = 0;
    while (i < this.n) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this.kill(i); continue; }
      const i3 = i * 3, u = this.age[i] / this.life[i], dr = Math.exp(-this.k[i * 2] * dt);
      this.v[i3] *= dr; this.v[i3 + 1] = this.v[i3 + 1] * dr - this.k[i * 2 + 1] * dt; this.v[i3 + 2] *= dr;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      P[i3] = this.p[i3]; P[i3 + 1] = this.p[i3 + 1]; P[i3 + 2] = this.p[i3 + 2];
      C[i3] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * u; C[i3 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * u; C[i3 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * u;
      S[i] = this.s[i * 2] + (this.s[i * 2 + 1] - this.s[i * 2]) * u;
      // apparition rapide puis fondu
      A[i] = (this.a[i * 2] + (this.a[i * 2 + 1] - this.a[i * 2]) * u) * Math.min(1, u * 12);
      SH[i] = this.shape[i]; this.rot[i] += this.spin[i] * dt; R[i] = this.rot[i];
      i++;
    }
    this.points.geometry.setDrawRange(0, this.n);
    for (const a of [this.gPos, this.gCol, this.gSize, this.gA, this.gShape, this.gRot]) { a.needsUpdate = true; (a as any).clearUpdateRanges?.(); (a as any).addUpdateRange?.(0, this.n * a.itemSize); }
  }
  /** Les particules vivantes, pour des forces externes (trou noir qui aspire). */
  each(f: (p: Float32Array, v: Float32Array, i3: number) => void) { for (let i = 0; i < this.n; i++) f(this.p, this.v, i * 3); }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
  private kill(i: number) {
    const j = --this.n; if (i === j) return;
    const i3 = i * 3, j3 = j * 3;
    for (let k = 0; k < 3; k++) { this.p[i3 + k] = this.p[j3 + k]; this.v[i3 + k] = this.v[j3 + k]; this.c0[i3 + k] = this.c0[j3 + k]; this.c1[i3 + k] = this.c1[j3 + k]; }
    this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.shape[i] = this.shape[j]; this.rot[i] = this.rot[j]; this.spin[i] = this.spin[j];
    for (let k = 0; k < 2; k++) { this.s[i * 2 + k] = this.s[j * 2 + k]; this.a[i * 2 + k] = this.a[j * 2 + k]; this.k[i * 2 + k] = this.k[j * 2 + k]; }
  }
}

export interface PSys { glow: Particles; soft: Particles }
export function makeParticles(scene: THREE.Scene, high: boolean): PSys {
  const touch = matchMedia('(pointer: coarse)').matches;
  return { glow: new Particles(scene, high ? 16000 : touch ? 5000 : 9000, true), soft: new Particles(scene, high ? 9000 : touch ? 2500 : 5000, false) };
}
