// ============================================================
// Effets des sorts : cercles de runes, projectiles des 7 éléments, souffle de
// flammes, gel, bourrasque, bosquet, explosion, trou noir, tornade (de feu).
// Tout brille (couleurs > 1 → halo du post-process).
// ============================================================
import * as THREE from 'three';
import { terrainH } from '../shared/island';
import { ELEMS, TWISTER, HOLE, entPos, type ElemId, type Ent } from '../shared/elements';
import type { PSys } from './particles';

const rnd = Math.random;
const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
/** Couleur d'un élément, poussée au-delà de 1 pour briller. */
export function glowOf(e: ElemId, k = 3) { return new THREE.Color(ELEMS[e].color).multiplyScalar(k * .65); }
export const colOf = (e: ElemId) => new THREE.Color(ELEMS[e].color);

// ---------- cercles de runes (dessinés une fois dans un canvas, glyphes inventés) ----------
function runeTexture(seed: number, kind: 'big' | 'small') {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d')!; let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  x.translate(S / 2, S / 2); x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  x.shadowColor = '#fff'; x.shadowBlur = 10;
  const ring = (R: number, w: number) => { x.lineWidth = w; x.beginPath(); x.arc(0, 0, R, 0, Math.PI * 2); x.stroke(); };
  ring(500, 10); ring(470, 4);
  // bande de glyphes
  const N = kind === 'big' ? 28 : 18;
  for (let i = 0; i < N; i++) {
    x.save(); x.rotate(i / N * Math.PI * 2); x.translate(0, -420); x.lineWidth = 6;
    x.beginPath();
    const k = 3 + Math.floor(r() * 3);
    let px = (r() - .5) * 30, py = (r() - .5) * 30; x.moveTo(px, py);
    for (let j = 0; j < k; j++) { px = Math.max(-22, Math.min(22, px + (r() - .5) * 40)); py = Math.max(-26, Math.min(26, py + (r() - .5) * 44)); r() < .3 ? x.arc(px, py, 6, 0, Math.PI * 2) : x.lineTo(px, py); }
    x.stroke(); if (r() < .5) { x.beginPath(); x.arc((r() - .5) * 24, -30, 4, 0, Math.PI * 2); x.fill(); }
    x.restore();
  }
  ring(370, 5); ring(352, 2);
  // étoile / polygones entrelacés
  const pts = kind === 'big' ? 7 : 5, step = kind === 'big' ? 3 : 2;
  x.lineWidth = 6; x.beginPath();
  for (let i = 0; i <= pts; i++) { const a = (i * step) / pts * Math.PI * 2 - Math.PI / 2; const px = Math.cos(a) * 350, py = Math.sin(a) * 350; i ? x.lineTo(px, py) : x.moveTo(px, py); }
  x.stroke();
  ring(200, 6);
  for (let i = 0; i < pts; i++) { const a = i / pts * Math.PI * 2; x.beginPath(); x.arc(Math.cos(a) * 275, Math.sin(a) * 275, 30, 0, Math.PI * 2); x.lineWidth = 5; x.stroke(); }
  for (let i = 0; i < 12; i++) { x.save(); x.rotate(i / 12 * Math.PI * 2); x.fillRect(-3, -200, 6, 40); x.restore(); }
  ring(90, 8); x.beginPath(); x.arc(0, 0, 36, 0, Math.PI * 2); x.fill();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}
let RUNE_BIG: THREE.Texture, RUNE_SMALL: THREE.Texture;
const ringTex = (() => { const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d')!; const g = x.createRadialGradient(S / 2, S / 2, S * .3, S / 2, S / 2, S / 2); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.75, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, S, S); return new THREE.CanvasTexture(c); })();
const streakTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 16; const x = c.getContext('2d')!; const g = x.createLinearGradient(0, 0, 256, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(.7, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 4, 256, 8); return new THREE.CanvasTexture(c); })();

const add = (color: THREE.Color, map?: THREE.Texture, o: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color, map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, ...o });

interface Live { update(dt: number): boolean }
export interface Bolt { update(x: number, y: number, z: number, dt: number): void; dispose(): void }

export class FX {
  private live: Live[] = [];
  /** sorts de base affichés : retirés d'office s'ils ne bougent plus (sécurité contre les fuites) */
  private bolts = new Map<THREE.Group, number>();
  private ents = new Map<number, { e: Ent; obj: THREE.Object3D; off: number; upd: (now: number, dt: number) => void }>();
  /** pour la position des souffles de flammes : fournie par la page (le lanceur bouge) */
  flameSource: (owner: string) => { o: THREE.Vector3; d: THREE.Vector3 } | null = () => null;
  onTree: (e: Ent, age: number, add: boolean) => void = () => {};
  constructor(private scene: THREE.Scene, private P: PSys) {
    RUNE_BIG = runeTexture(7, 'big'); RUNE_SMALL = runeTexture(31, 'small');
  }
  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) if (!this.live[i].update(dt)) this.live.splice(i, 1);
    const now = Date.now();
    for (const [g, last] of this.bolts) if (now - last > 2500) { this.scene.remove(g); this.bolts.delete(g); }
    for (const x of this.ents.values()) x.upd(now - x.off, dt);
  }
  clear() {
    for (const id of [...this.ents.keys()]) this.entEnd(id, true);
    for (const l of this.live) l.update(1e3);
    this.live = []; this.P.glow.clear(); this.P.soft.clear();
    for (const g of this.bolts.keys()) this.scene.remove(g); this.bolts.clear();
  }
  private timed(obj: THREE.Object3D | null, life: number, f: (u: number, dt: number, t: number) => void) {
    let t = 0; if (obj) this.scene.add(obj);
    this.live.push({ update: dt => { t += dt; const u = Math.min(1, t / life); f(u, dt, t); if (u >= 1) { if (obj) { this.scene.remove(obj); obj.traverse(o => { (o as THREE.Mesh).geometry?.dispose?.(); }); } return false; } return true; } });
  }

  // ---------- briques ----------
  /** Cercle de runes posé (au sol, ou à la verticale avec `normal`). */
  rune(x: number, y: number, z: number, r: number, color: THREE.Color, ms: number, o: { small?: boolean; normal?: THREE.Vector3; spin?: number; hold?: number } = {}) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), add(color.clone(), o.small ? RUNE_SMALL : RUNE_BIG, { opacity: 0 }));
    m.position.set(x, y, z);
    if (o.normal) m.lookAt(m.position.clone().add(o.normal)); else m.rotation.x = -Math.PI / 2;
    const life = ms / 1000 + (o.hold ?? .35), spin = o.spin ?? .9, base = color.clone().multiplyScalar(.55);
    this.timed(m, life, (u, _dt, t) => {
      const grow = Math.min(1, t / .22), out = Math.max(0, (t - ms / 1000) / (o.hold ?? .35));
      m.scale.setScalar(r * (grow < 1 ? 1 - Math.pow(1 - grow, 3) : 1) * (1 + out * .25));
      m.rotateZ(spin * .016);
      (m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, grow * 1.5) * (1 - out);
      (m.material as THREE.MeshBasicMaterial).color.copy(base).multiplyScalar(1 + Math.sin(t * 12) * .1 + Math.min(1, t / (ms / 1000 + .01)) * .45);
      void u;
    });
    return m;
  }
  /** Anneau de choc qui s'élargit. */
  ring(x: number, y: number, z: number, r: number, color: THREE.Color, life = .5, normal?: THREE.Vector3) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), add(color.clone().multiplyScalar(.45), ringTex));
    m.position.set(x, y, z); if (normal) m.lookAt(m.position.clone().add(normal)); else m.rotation.x = -Math.PI / 2;
    this.timed(m, life, u => { m.scale.setScalar(.2 + r * (1 - Math.pow(1 - u, 2.5))); (m.material as THREE.MeshBasicMaterial).opacity = 1 - u; });
  }
  /** Boule lumineuse qui gonfle puis s'efface (flash). */
  flash(x: number, y: number, z: number, r: number, color: THREE.Color, life = .25) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), add(color.clone().multiplyScalar(.4)));
    m.position.set(x, y, z);
    this.timed(m, life, u => { m.scale.setScalar(r * (.3 + u * .9)); (m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * (1 - u) * .7; });
  }
  burst(x: number, y: number, z: number, n: number, o: { c0: THREE.Color; c1?: THREE.Color; speed?: number; up?: number; life?: number; s0?: number; s1?: number; grav?: number; drag?: number; shape?: number; soft?: boolean; a0?: number; spread?: number }) {
    const sys = o.soft ? this.P.soft : this.P.glow, sp = o.speed ?? 6;
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u), k = sp * (.35 + rnd() * .65);
      sys.add({ x: x + (rnd() - .5) * (o.spread ?? 0), y, z: z + (rnd() - .5) * (o.spread ?? 0), vx: Math.cos(a) * s * k, vy: Math.abs(u) * k * (o.up ?? 1) + (o.up ?? 0), vz: Math.sin(a) * s * k,
        life: (o.life ?? .6) * (.6 + rnd() * .6), s0: o.s0 ?? .3, s1: o.s1 ?? .05, c0: o.c0, c1: o.c1, grav: o.grav ?? 6, drag: o.drag ?? 2, shape: o.shape ?? 1, a0: o.a0, a1: 0 });
    }
  }

  // ---------- sorts de base ----------
  bolt(e: ElemId): Bolt {
    const g = new THREE.Group(), col = colOf(e), glow = glowOf(e, 4), P = this.P;
    let core: THREE.Mesh;
    if (e === 'givre') { core = new THREE.Mesh(new THREE.OctahedronGeometry(.22, 0), add(glow, undefined, { blending: THREE.NormalBlending, transparent: false })); core.scale.set(.7, .7, 2.2); }
    else if (e === 'singularite') { core = new THREE.Mesh(new THREE.SphereGeometry(.24, 16, 12), new THREE.MeshBasicMaterial({ color: '#050008' })); const rim = new THREE.Mesh(new THREE.SphereGeometry(.34, 16, 12), add(glow, undefined, { opacity: .55 })); g.add(rim); }
    else if (e === 'vent') { core = new THREE.Mesh(new THREE.TorusGeometry(.32, .05, 6, 24), add(C(2, 2.2, 2.1), undefined, { opacity: .7 })); }
    else if (e === 'tornade') { core = new THREE.Mesh(new THREE.ConeGeometry(.35, .8, 12, 1, true), add(glow, undefined, { opacity: .6 })); core.rotation.x = Math.PI; }
    else if (e === 'croissance') { core = new THREE.Mesh(new THREE.SphereGeometry(.17, 12, 8), add(glow, undefined, { blending: THREE.NormalBlending, transparent: false })); core.scale.set(1, 1, 1.5); }
    else core = new THREE.Mesh(new THREE.SphereGeometry(e === 'explosion' ? .3 : .26, 16, 12), add(glow.clone().multiplyScalar(1.4), undefined, { blending: THREE.NormalBlending, transparent: false }));
    g.add(core);
    const halo = new THREE.Mesh(new THREE.SphereGeometry(.42, 16, 12), add(glow.clone().multiplyScalar(.3), undefined, { opacity: .45 })); g.add(halo);
    this.scene.add(g); g.visible = false; this.bolts.set(g, Date.now());
    let t = 0; const prev = new THREE.Vector3(NaN, 0, 0), dir = new THREE.Vector3(0, 0, 1);
    return {
      update: (x, y, z, dt) => {
        t += dt;
        if (!isNaN(prev.x)) { dir.set(x - prev.x, y - prev.y, z - prev.z); if (dir.lengthSq() > 1e-6) { dir.normalize(); g.lookAt(x + dir.x, y + dir.y, z + dir.z); } }
        prev.set(x, y, z); g.position.set(x, y, z); g.scale.setScalar(Math.min(1, .25 + t * 6)); g.visible = true; this.bolts.set(g, Date.now());
        halo.scale.setScalar(1 + Math.sin(t * 25) * .12);
        if (e === 'vent' || e === 'tornade') core.rotation.z += dt * 18;
        if (e === 'givre') core.rotation.z += dt * 6;
        const n = Math.ceil(dt * 90);
        for (let i = 0; i < n; i++) {
          const j = () => (rnd() - .5) * .25;
          if (e === 'feu') { P.glow.add({ x: x + j(), y: y + j(), z: z + j(), vy: .6, life: .3 + rnd() * .25, s0: .45, s1: .08, c0: C(4, 2, .5), c1: C(1.2, .2, .03), drag: 2 }); if (rnd() < .3) P.soft.add({ x, y, z, vy: .8, life: .8, s0: .3, s1: .9, c0: C(.2, .17, .15), a0: .25, a1: 0 }); }
          else if (e === 'givre') P.glow.add({ x: x + j(), y: y + j(), z: z + j(), vx: (rnd() - .5) * .6, vy: (rnd() - .5) * .6, vz: (rnd() - .5) * .6, life: .4, s0: .14, s1: .02, c0: C(2, 3, 3.6), shape: 2 });
          else if (e === 'vent') P.soft.add({ x: x + j() * 3, y: y + j() * 3, z: z + j() * 3, life: .35, s0: .35, s1: .8, c0: C(.95, 1, .98), a0: .25, a1: 0 });
          else if (e === 'croissance') { if (rnd() < .4) P.soft.add({ x: x + j(), y: y + j(), z: z + j(), vy: -.5, life: .7, s0: .12, s1: .1, c0: C(.3, .75, .2), a0: 1, a1: 0, grav: 2, shape: 2 }); P.glow.add({ x, y, z, life: .25, s0: .3, s1: .05, c0: C(1, 3, .8) }); }
          else if (e === 'explosion') { P.glow.add({ x: x + j(), y: y + j(), z: z + j(), vx: (rnd() - .5) * 3, vy: (rnd() - .5) * 3, vz: (rnd() - .5) * 3, life: .3, s0: .1, s1: .02, c0: C(4, 3, 1.2), shape: 1, drag: 3 }); }
          else if (e === 'singularite') { const a = rnd() * 6.28, r = .9; P.glow.add({ x: x + Math.cos(a) * r, y: y + (rnd() - .5) * r, z: z + Math.sin(a) * r, vx: -Math.cos(a) * 3, vz: -Math.sin(a) * 3, life: .28, s0: .12, s1: .02, c0: C(2, .9, 3.5), shape: 1 }); }
          else if (e === 'tornade') { const a = t * 20 + i, r = .5; P.glow.add({ x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r, vy: .5, life: .3, s0: .15, s1: .03, c0: C(1.4, 3, 2.6), shape: 1 }); }
        }
      },
      dispose: () => { this.scene.remove(g); this.bolts.delete(g); g.traverse(o => (o as THREE.Mesh).geometry?.dispose?.()); void col; },
    };
  }
  impact(e: ElemId, x: number, y: number, z: number) {
    const g = glowOf(e, 3);
    this.flash(x, y, z, e === 'explosion' ? 2.6 : 1.1, g, e === 'explosion' ? .35 : .2);
    switch (e) {
      case 'feu': this.burst(x, y, z, 30, { c0: C(4, 2, .5), c1: C(1.2, .2, .02), speed: 5, life: .5, s0: .5, s1: .1, shape: 0, grav: -1 }); this.burst(x, y, z, 14, { c0: C(4, 1.5, .3), speed: 8, life: .8, s0: .08 }); break;
      case 'givre': this.burst(x, y, z, 22, { c0: C(2.2, 3.2, 3.8), speed: 6, life: .6, s0: .18, s1: .03, shape: 2, grav: 10 }); this.burst(x, y, z, 8, { c0: C(.85, .95, 1), soft: true, speed: 2, life: .9, s0: .5, s1: 1.4, shape: 0, a0: .5, grav: 0 }); break;
      case 'vent': this.ring(x, y, z, 2.4, C(1.2, 1.3, 1.25), .35, new THREE.Vector3(0, 1, 0)); this.burst(x, y, z, 14, { c0: C(.95, 1, .97), soft: true, speed: 5, life: .5, s0: .5, s1: 1.2, shape: 0, a0: .35, grav: 0 }); break;
      case 'croissance': this.burst(x, y, z, 24, { c0: C(.35, .8, .2), soft: true, speed: 4, life: 1, s0: .16, s1: .12, shape: 2, a0: 1, grav: 6 }); this.burst(x, y, z, 10, { c0: C(1.4, 3.4, .9), speed: 3, life: .5 }); break;
      case 'explosion': this.burst(x, y, z, 50, { c0: C(4, 2.6, .9), c1: C(1.5, .3, .05), speed: 9, life: .5, s0: .55, s1: .1, shape: 0, grav: 0 }); this.burst(x, y, z, 26, { c0: C(4, 3, 1.4), speed: 13, life: .9, s0: .1 }); this.burst(x, y, z, 10, { c0: C(.3, .27, .25), soft: true, speed: 2.5, life: 1.6, s0: 1, s1: 2.6, shape: 0, a0: .5, grav: -1 }); this.ring(x, y + .1, z, 3.6, C(3, 1.8, .6), .4); break;
      case 'singularite': this.ring(x, y, z, 2.6, C(2, .8, 3.5), .35, new THREE.Vector3(0, 1, 0)); this.burst(x, y, z, 24, { c0: C(2.2, 1, 3.8), speed: -6, life: .35, s0: .14, spread: 4 }); break;
      case 'tornade': this.burst(x, y, z, 20, { c0: C(1.4, 3, 2.6), speed: 4, up: 2, life: .6, s0: .14 }); this.ring(x, y, z, 1.8, C(1.2, 2.6, 2.2), .35); break;
    }
  }
  /** Le souffle ardent : un jet de flammes depuis le bâton. */
  flameJet(o: THREE.Vector3, d: THREE.Vector3, dt: number, power = 1) {
    const n = Math.ceil(dt * 260 * power), P = this.P;
    for (let i = 0; i < n; i++) {
      const sp = 11 + rnd() * 5, sx = (rnd() - .5) * 3.2, sy = (rnd() - .5) * 3.2, sz = (rnd() - .5) * 3.2;
      P.glow.add({ x: o.x + d.x * .5, y: o.y + d.y * .5, z: o.z + d.z * .5, vx: d.x * sp + sx, vy: d.y * sp + sy + .8, vz: d.z * sp + sz, life: .5 + rnd() * .3, s0: .15, s1: 1.4 + rnd(), c0: C(2.6, 1.5, .5), c1: C(.9, .12, .02), a0: .5, drag: 2.2, grav: -2.5 });
      if (rnd() < .12) P.soft.add({ x: o.x + d.x * 5, y: o.y + d.y * 5 + .5, z: o.z + d.z * 5, vx: d.x * 4, vy: 1.5, vz: d.z * 4, life: 1.5, s0: .8, s1: 2.5, c0: C(.2, .17, .15), a0: .3, a1: 0, drag: 1 });
    }
  }

  // ---------- grands sorts ----------
  /** Annonce : cercle de runes au point visé. */
  cast(e: ElemId, x: number, y: number, z: number, r: number, ms: number) {
    const g = glowOf(e, 2.4);
    if (e === 'explosion') {
      // les runes s'allument dans le ciel au-dessus de la cible, puis la charge descend
      this.rune(x, y + 15, z, r * 1.3, g, ms, { spin: 1.4, hold: .2 });
      this.rune(x, y + 15, z, r * .7, g.clone().multiplyScalar(1.2), ms, { small: true, spin: -2.2, hold: .2 });
      this.rune(x, y + .06, z, r, g.clone().multiplyScalar(.7), ms, { spin: -.6, hold: .15 });
      const orb = new THREE.Mesh(new THREE.SphereGeometry(.6, 16, 12), add(C(4, 3, 1.4), undefined, { blending: THREE.NormalBlending, transparent: false }));
      orb.position.set(x, y + 15, z);
      this.timed(orb, ms / 1000, (u) => {
        const k = Math.max(0, (u - .55) / .45); orb.position.y = y + 15 - 15 * k * k; orb.scale.setScalar(.3 + u * 1.2);
        if (rnd() < .6) this.P.glow.add({ x, y: orb.position.y, z, vx: (rnd() - .5) * 2, vy: 2, vz: (rnd() - .5) * 2, life: .5, s0: .5, s1: .1, c0: C(4, 2.4, .8), c1: C(1.4, .3, .05) });
      });
      // particules qui montent vers les runes
      this.timed(null, ms / 1000, () => { for (let k = 0; k < 3; k++) { const a = rnd() * 6.28, rr = rnd() * r; this.P.glow.add({ x: x + Math.cos(a) * rr, y: y + .2, z: z + Math.sin(a) * rr, vy: 6 + rnd() * 6, life: .9, s0: .12, s1: .03, c0: g, shape: 1 }); } });
    } else if (e === 'singularite') {
      this.rune(x, y + HOLE.y, z, 2.6, g, ms, { normal: new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6), spin: 3, small: true });
      this.rune(x, y + .06, z, 3.2, g.clone().multiplyScalar(.6), ms, { spin: -1 });
    } else {
      this.rune(x, y + .06, z, r * (e === 'givre' ? 1 : 1.25), g, ms, { spin: e === 'tornade' ? 3 : 1, small: e === 'croissance' });
    }
  }
  gel(x: number, y: number, z: number, r: number) {
    this.ring(x, y + .1, z, r * 1.15, C(2, 3, 3.6), .5);
    this.flash(x, y + .5, z, r * .5, C(1.2, 1.8, 2.2), .25);
    // pics de glace qui jaillissent puis fondent
    const grp = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: '#bfefff', roughness: .1, metalness: .1, transparent: true, opacity: .85, emissive: new THREE.Color('#3aa8d8'), emissiveIntensity: .6 });
    const cone = new THREE.ConeGeometry(.28, 1, 5);
    const spikes: { m: THREE.Mesh; h: number; d: number }[] = [];
    for (let i = 0; i < 34; i++) {
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * r, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, gy = Math.max(.1, terrainH(px, pz));
      const m = new THREE.Mesh(cone, mat); m.position.set(px, gy, pz); m.rotation.set((rnd() - .5) * .7, rnd() * 6, (rnd() - .5) * .7);
      const h = .6 + rnd() * 1.6 * (1 - d / r * .6); m.scale.set(.6 + rnd() * .8, .01, .6 + rnd() * .8); grp.add(m); spikes.push({ m, h, d });
    }
    this.timed(grp, 2.4, (_u, _dt, t) => {
      for (const s of spikes) { const k = Math.min(1, Math.max(0, (t - s.d * .03) / .15)); s.m.scale.y = s.h * (1 - Math.pow(1 - k, 3)) * (t > 1.8 ? Math.max(0, 1 - (t - 1.8) / .6) : 1); s.m.position.y += 0; }
    });
    this.burst(x, y + .3, z, 60, { c0: C(2, 3, 3.6), speed: 7, up: 1.2, life: .9, s0: .16, s1: .02, shape: 2, grav: 4, spread: r });
    this.burst(x, y + .3, z, 10, { c0: C(.85, .95, 1), soft: true, speed: 3, life: 1.4, s0: .8, s1: 2.2, shape: 0, a0: .18, grav: -.3, spread: r });
  }
  gust(x: number, y: number, z: number, yaw: number, len: number) {
    const d = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), side = new THREE.Vector3(d.z, 0, -d.x);
    const mat = add(C(1.4, 1.5, 1.45), streakTex, { opacity: .8 });
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, .1), mat.clone());
      const off = side.clone().multiplyScalar((rnd() - .5) * 2.2), up = (rnd() - .5) * 1.8 - .2;
      m.position.set(x + off.x, y + up, z + off.z);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), side, new THREE.Vector3(0, 1, 0))); m.rotateX(rnd() * Math.PI);
      const sp = 22 + rnd() * 14, delay = rnd() * .15, spread = (rnd() - .5) * .9, start = m.position.clone();
      this.timed(m, .55 + delay, (_u, _dt, t) => {
        const k = Math.max(0, t - delay), dist = k * sp;
        m.position.copy(start).addScaledVector(d, dist).addScaledVector(side, spread * dist * .45);
        (m.material as THREE.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, k * 8) * (1 - dist / (len * 1.3)));
      });
    }
    for (let i = 0; i < 40; i++) {
      const a = (rnd() - .5) * 1.1, dir = d.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a), sp = 10 + rnd() * 10;
      this.P.soft.add({ x: x + dir.x, y: y - .5 + (rnd() - .5) * 1.5, z: z + dir.z, vx: dir.x * sp, vy: (rnd() - .3) * 2, vz: dir.z * sp, life: .8 + rnd() * .4, s0: .5, s1: 1.8, c0: C(.92, .95, .9), a0: .3, a1: 0, drag: 2 });
      if (i % 3 === 0) this.P.soft.add({ x: x + dir.x * 2, y: y - 1, z: z + dir.z * 2, vx: dir.x * sp, vy: 2 + rnd() * 3, vz: dir.z * sp, life: 1.2, s0: .14, s1: .12, c0: C(.4, .7, .25), a0: 1, a1: 0, drag: 1.5, grav: 4, shape: 2 });
    }
  }
  grove(x: number, y: number, z: number, r: number) {
    this.ring(x, y + .1, z, r * 1.1, C(1.2, 3.2, .8), .7);
    this.flash(x, y + 1, z, 2, C(1, 2.6, .6), .3);
    this.burst(x, y + .5, z, 70, { c0: C(.35, .8, .2), soft: true, speed: 9, up: 1.5, life: 1.6, s0: .2, s1: .14, shape: 2, a0: 1, grav: 7, drag: 1.2 });
    this.burst(x, y + .2, z, 30, { c0: C(1.6, 3.6, 1.2), speed: 5, up: 1, life: 1, s0: .1, spread: r });
    for (let i = 0; i < 18; i++) { const a = rnd() * 6.28, d = rnd() * r; this.P.soft.add({ x: x + Math.cos(a) * d, y: y + .2, z: z + Math.sin(a) * d, vy: 1 + rnd() * 2, life: 1.8, s0: .12, s1: .1, c0: [C(1, .98, .92), C(1, .85, .3), C(1, .55, .75)][i % 3], a0: 1, a1: 0, grav: 1, drag: 1, shape: 2 }); }
  }
  blast(x: number, y: number, z: number, r: number) {
    this.flash(x, y + 1, z, r * 1.2, C(5, 4, 2.4), .3);
    this.ring(x, y + .2, z, r * 2.2, C(3.5, 2, .7), .7);
    this.ring(x, y + 1.5, z, r * 1.6, C(2.5, 1.5, .5), .5, new THREE.Vector3(0, 1, 0));
    // boule de feu qui gonfle
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), add(C(1.5, .7, .18), undefined, { opacity: 1 }));
    ball.position.set(x, y + 1, z);
    this.timed(ball, .9, u => { ball.scale.setScalar(r * (.4 + Math.pow(u, .4) * .9)); (ball.material as THREE.MeshBasicMaterial).opacity = (1 - u) * (1 - u); ball.position.y = y + 1 + u * 2; });
    this.burst(x, y + 1, z, 160, { c0: C(4.5, 2.8, 1), c1: C(1.6, .3, .04), speed: r * 3, up: .9, life: .8, s0: 1.2, s1: .2, shape: 0, grav: 2, drag: 2.5 });
    this.burst(x, y + 1, z, 60, { c0: C(4, 3, 1.4), speed: r * 5, up: 1.3, life: 1.4, s0: .12, s1: .03, grav: 12, drag: 1 });
    this.burst(x, y + 1, z, 50, { c0: C(.28, .25, .23), c1: C(.5, .48, .47), soft: true, speed: r * 1.2, up: 1.6, life: 3.5, s0: 1.8, s1: 5, shape: 0, a0: .55, grav: -1.2, drag: 1.4, spread: r * .5 });
    this.burst(x, y + .3, z, 40, { c0: C(.5, .4, .3), soft: true, speed: r * 2, up: 2, life: 1.6, s0: .18, s1: .15, shape: 2, a0: 1, grav: 14, drag: .6 });
  }
  crush(x: number, y: number, z: number, r: number) {
    this.flash(x, y, z, r, C(2.5, 1.2, 4), .35);
    this.ring(x, y, z, r * 2.4, C(2.4, 1, 4), .6, new THREE.Vector3(0, 1, 0));
    this.ring(x, Math.max(.1, terrainH(x, z)) + .1, z, r * 2, C(1.6, .7, 2.8), .7);
    this.burst(x, y, z, 120, { c0: C(2.4, 1.1, 4), c1: C(.5, .1, 1), speed: 16, life: .8, s0: .25, s1: .04, grav: 0, drag: 2.5 });
  }
  hitSpark(e: ElemId, x: number, y: number, z: number, big: boolean) {
    this.burst(x, y, z, big ? 30 : 12, { c0: glowOf(e, 3.2), speed: big ? 10 : 6, life: .4, s0: .14, grav: 4 });
    if (big) this.ring(x, y, z, 2.4, glowOf(e, 2.5), .3, new THREE.Vector3(0, 1, 0));
  }

  // ---------- objets persistants ----------
  entAdd(e: Ent, age: number) {
    const off = Date.now() - (e.t0 + age);   // horloge locale → horloge du serveur
    const old = this.ents.get(e.id);
    if (old) { old.e.fire = e.fire; return; }
    if (e.k === 'tree') { this.onTree(e, age, true); this.ents.set(e.id, { e, obj: new THREE.Object3D(), off, upd: () => {} }); return; }
    if (e.k === 'flame') {
      const obj = new THREE.Object3D();
      this.ents.set(e.id, { e, obj, off, upd: (now, dt) => { if (now > e.t0 + e.life) return; const s = this.flameSource(e.owner); if (s) this.flameJet(s.o, s.d, dt); } });
      return;
    }
    if (e.k === 'tornado') {
      const grp = new THREE.Group(), mk = (k: number) => new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { t: { value: 0 }, fire: { value: 0 }, k: { value: k }, a: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform float t; uniform float fire; uniform float k; uniform float a; varying vec2 vUv;
          float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
          void main(){
            vec2 p = vec2(vUv.x * 6. + vUv.y * 3. * k - t * 2.2 * k, vUv.y * 4. - t * 1.5);
            float v = n(p) * .6 + n(p * 2.3 + 4.) * .4;
            float band = (.25 + smoothstep(.35, .75, v) * .75) * smoothstep(0., .1, vUv.y) * smoothstep(1., .7, vUv.y);
            vec3 dust = mix(vec3(.5, .48, .43), vec3(.88, .86, .8), v);
            vec3 fl = mix(vec3(1.9, .4, .06), vec3(2.5, 1.4, .45), v);
            gl_FragColor = vec4(mix(dust, fl, fire), band * a * mix(.75, .9, fire));
          }`,
      });
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(TWISTER.radius * 1.35, .45, 10, 32, 16, true), mk(1)); outer.position.y = 5;
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(TWISTER.radius * .9, .25, 9.5, 24, 12, true), mk(-1.4)); inner.position.y = 4.75;
      grp.add(outer, inner); this.scene.add(grp);
      const mats = [outer.material, inner.material] as THREE.ShaderMaterial[];
      let fireK = 0, born = 0;
      this.ents.set(e.id, { e, obj: grp, off, upd: (now, dt) => {
        const p = entPos(e, now), alive = now >= e.t0;
        grp.visible = alive; if (!alive) return;
        born = Math.min(1, born + dt * 2.5);
        const end = Math.min(1, (e.t0 + e.life - now) / 400);
        grp.position.set(p.x, Math.max(0, terrainH(p.x, p.z)), p.z);
        fireK += ((e.fire ? 1 : 0) - fireK) * Math.min(1, dt * 3);
        for (const m of mats) { m.uniforms.t.value = now / 1000; m.uniforms.fire.value = fireK; m.uniforms.a.value = born * Math.max(0, end); }
        grp.scale.set(1, born, 1); grp.rotation.y += dt * 4;
        // poussière, feuilles et flammes qui tournoient
        for (let i = 0; i < 4; i++) {
          const a = rnd() * 6.28, h = rnd() * 9, rr = (.5 + h / 10 * TWISTER.radius * 1.3) * (.8 + rnd() * .3);
          const tx = -Math.sin(a) * 9, tz = Math.cos(a) * 9;
          if (e.fire) this.P.glow.add({ x: p.x + Math.cos(a) * rr, y: grp.position.y + h, z: p.z + Math.sin(a) * rr, vx: tx, vy: 3, vz: tz, life: .35, s0: .7, s1: .15, c0: C(4, 2, .5), c1: C(1.3, .2, .02), drag: 3 });
          else this.P.soft.add({ x: p.x + Math.cos(a) * rr, y: grp.position.y + h, z: p.z + Math.sin(a) * rr, vx: tx, vy: 3, vz: tz, life: .5, s0: .6, s1: 1.4, c0: C(.85, .82, .72), a0: .35, a1: 0, drag: 3 });
        }
        if (rnd() < .5) this.P.soft.add({ x: p.x + (rnd() - .5) * 3, y: grp.position.y + .2, z: p.z + (rnd() - .5) * 3, vx: (rnd() - .5) * 4, vy: 4 + rnd() * 3, vz: (rnd() - .5) * 4, life: 1.2, s0: .14, s1: .12, c0: C(.35, .6, .2), a0: 1, a1: 0, grav: 3, shape: 2 });
      } });
      return;
    }
    if (e.k === 'hole') {
      const grp = new THREE.Group(); grp.position.set(e.x, e.y, e.z);
      const core = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.MeshBasicMaterial({ color: '#000000' }));
      const rim = new THREE.Mesh(new THREE.SphereGeometry(1.25, 32, 20), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1. - abs(dot(vN, vV)), 3.); gl_FragColor = vec4(vec3(1.3, .55, 2.4) * f, f); }',
      }));
      const disk = new THREE.Mesh(new THREE.RingGeometry(1.3, 3.6, 64, 1), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
        vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform float t; varying vec2 vP;
          void main(){ float r = length(vP), a = atan(vP.y, vP.x);
            float s = sin(a * 3. + r * 2.5 - t * 7.) * .5 + .5; s = pow(s, 2.);
            float f = smoothstep(3.6, 1.6, r) * smoothstep(1.25, 1.5, r);
            vec3 c = mix(vec3(.8, .3, 1.7), vec3(2., 1.5, 2.4), smoothstep(2.2, 1.3, r));
            gl_FragColor = vec4(c * (.35 + s), f * (.4 + s * .6)); }`,
      }));
      disk.rotation.x = -Math.PI / 2 + .35;
      grp.add(core, rim, disk); this.scene.add(grp);
      let born = 0;
      this.ents.set(e.id, { e, obj: grp, off, upd: (now, dt) => {
        const alive = now >= e.t0; grp.visible = alive; if (!alive) return;
        born = Math.min(1, born + dt * 3);
        const end = e.t0 + e.life - now, sc = born * (1 + Math.sin(now / 90) * .04) * (end < 300 ? Math.max(.1, end / 300) : 1) * (1 + Math.min(1, (now - e.t0) / e.life) * .35);
        grp.scale.setScalar(sc);
        (disk.material as THREE.ShaderMaterial).uniforms.t.value = now / 1000; disk.rotation.z += dt * 2;
        // matière aspirée en spirale
        for (let i = 0; i < 3; i++) {
          const a = rnd() * 6.28, rr = 5 + rnd() * 6, y = (rnd() - .5) * 3;
          const px = e.x + Math.cos(a) * rr, pz = e.z + Math.sin(a) * rr, sp = rr / .7;
          this.P.glow.add({ x: px, y: e.y + y, z: pz, vx: (-Math.cos(a) - Math.sin(a) * .6) * sp, vy: -y / .7, vz: (-Math.sin(a) + Math.cos(a) * .6) * sp, life: .52, s0: .11, s1: .03, c0: C(1.6, .7, 2.8), c1: C(.5, .15, 1.1), shape: 1 });
        }
        const gy = Math.max(0, terrainH(e.x, e.z));
        if (e.y - gy < 6) for (let i = 0; i < 2; i++) { const a = rnd() * 6.28, rr = 2 + rnd() * 5; this.P.soft.add({ x: e.x + Math.cos(a) * rr, y: gy + .2, z: e.z + Math.sin(a) * rr, vx: -Math.cos(a) * rr * 1.4, vy: (e.y - gy) * 1.3, vz: -Math.sin(a) * rr * 1.4, life: .7, s0: .5, s1: .2, c0: C(.75, .65, .5), a0: .5, a1: 0 }); }
      } });
    }
  }
  entEnd(id: number, silent = false) {
    const x = this.ents.get(id); if (!x) return;
    this.ents.delete(id);
    if (x.e.k === 'tree') { this.onTree(x.e, 0, false); return; }
    this.scene.remove(x.obj);
    x.obj.traverse(o => { (o as THREE.Mesh).geometry?.dispose?.(); });
    if (!silent && x.e.k === 'tornado') { const p = entPos(x.e, Date.now() - x.off); this.burst(p.x, Math.max(0, terrainH(p.x, p.z)) + 2, p.z, 30, { c0: C(.8, .8, .75), soft: true, speed: 5, life: 1.2, s0: .8, s1: 2, shape: 0, a0: .3, grav: 0, spread: 2 }); }
  }
  /** Les objets en cours, à l'heure du serveur (pour la physique de sa propre page). */
  entList() { const now = Date.now(); return [...this.ents.values()].map(x => ({ e: x.e, now: now - x.off })); }

  // ---------- divers ----------
  splash(x: number, z: number) {
    this.burst(x, .2, z, 60, { c0: C(.9, .97, 1), soft: true, speed: 7, up: 2.2, life: 1.1, s0: .35, s1: .2, shape: 0, a0: .9, grav: 16, drag: .5 });
    this.ring(x, .12, z, 4, C(1.2, 1.4, 1.5), .9);
  }
  beam(x: number, y: number, z: number, color: THREE.Color) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(.9, .9, 30, 20, 1, true), add(color.clone().multiplyScalar(1.6), undefined, { opacity: .5 }));
    m.position.set(x, y + 15, z);
    this.timed(m, 1, u => { m.scale.set(1 - u, 1, 1 - u); (m.material as THREE.MeshBasicMaterial).opacity = (1 - u) * .5; });
    this.rune(x, y + .06, z, 2.2, color.clone().multiplyScalar(2), 600, { small: true });
  }
  dash(x: number, y: number, z: number, color: THREE.Color) {
    for (let i = 0; i < 3; i++) this.P.soft.add({ x: x + (rnd() - .5) * .6, y: y + .2 + rnd() * 1.4, z: z + (rnd() - .5) * .6, life: .4, s0: .5, s1: .9, c0: color, a0: .35, a1: 0 });
  }
}
