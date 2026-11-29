// ============================================================
// L'île vivante : une grille d'un mètre sur toute la zone de jeu.
// Chaque case est de l'eau, du sable ou de l'herbe, et peut brûler, être brûlée,
// gelée ou luxuriante. Le serveur la fait évoluer (le feu se propage) et envoie
// les changements ; la page s'en sert pour l'herbe, le sol, la mer gelée.
// ============================================================
import { terrainH, isGrassy } from './island';

export const G = { x0: -52, z0: -52, w: 104, h: 134 };
export const N_CELLS = G.w * G.h;
export const ST = { normal: 0, burning: 1, burnt: 2, frozen: 3, lush: 4 } as const;
export const BASE = { water: 0, sand: 1, grass: 2 } as const;

const DUR = { grass: 4, lush: 6.5, sand: 1.2, burnt: 45, frozen: 10, lush0: 40 };
const SPREAD = .02, SPREAD_LUSH = .035, STEP = .25;

export class Grid {
  base = new Uint8Array(N_CELLS);
  st = new Uint8Array(N_CELLS);
  t = new Float32Array(N_CELLS);
  changed = new Set<number>();
  /** vent qui attise le feu dans une direction (Bourrasque) */
  wind = { x: 0, z: 0, until: 0 };
  private acc = 0;
  constructor() { this.rebase(); }
  /** Eau, sable ou herbe sous chaque case, pour la carte en cours. */
  rebase() {
    for (let j = 0; j < G.h; j++) for (let i = 0; i < G.w; i++) {
      const x = G.x0 + i + .5, z = G.z0 + j + .5, h = terrainH(x, z);
      this.base[j * G.w + i] = h < -.05 ? BASE.water : isGrassy(x, z) ? BASE.grass : BASE.sand;
    }
  }
  idx(x: number, z: number) {
    const i = Math.floor(x - G.x0), j = Math.floor(z - G.z0);
    return i < 0 || j < 0 || i >= G.w || j >= G.h ? -1 : j * G.w + i;
  }
  at(x: number, z: number) { const i = this.idx(x, z); return i < 0 ? 0 : this.st[i]; }
  iceAt(x: number, z: number) { const i = this.idx(x, z); return i >= 0 && this.base[i] === BASE.water && this.st[i] === ST.frozen; }
  slipAt(x: number, z: number) { const i = this.idx(x, z); return i >= 0 && this.st[i] === ST.frozen; }
  burningAt(x: number, z: number) { return this.at(x, z) === ST.burning; }
  private set(i: number, s: number, t: number) { if (this.st[i] !== s) this.changed.add(i); this.st[i] = s; this.t[i] = t; }
  /** Cases dans un disque autour de (x, z). */
  private disc(x: number, z: number, r: number, f: (i: number, d: number) => void) {
    const r2 = r * r;
    for (let j = Math.floor(z - r - G.z0); j <= Math.floor(z + r - G.z0); j++) for (let i = Math.floor(x - r - G.x0); i <= Math.floor(x + r - G.x0); i++) {
      if (i < 0 || j < 0 || i >= G.w || j >= G.h) continue;
      const cx = G.x0 + i + .5 - x, cz = G.z0 + j + .5 - z, d2 = cx * cx + cz * cz;
      if (d2 <= r2) f(j * G.w + i, Math.sqrt(d2));
    }
  }
  /** Le feu prend (et fait fondre la glace). Renvoie le nombre de cases enflammées. */
  ignite(x: number, z: number, r: number) {
    let n = 0;
    this.disc(x, z, r, i => {
      const b = this.base[i], s = this.st[i];
      if (b === BASE.water) { if (s === ST.frozen) this.set(i, ST.normal, 0); return; }
      if (s === ST.frozen) { this.set(i, ST.normal, 0); return; }
      if (s === ST.burning || s === ST.burnt) return;
      this.set(i, ST.burning, b === BASE.sand ? DUR.sand : s === ST.lush ? DUR.lush : DUR.grass); n++;
    });
    return n;
  }
  /** Le gel : la glace recouvre tout, éteint le feu, et la mer devient praticable. */
  freeze(x: number, z: number, r: number, dur = DUR.frozen) {
    this.disc(x, z, r, (i, d) => this.set(i, ST.frozen, dur * (1 - d / r * .25)));
  }
  /** La croissance : l'herbe repousse, plus haute, et le feu s'éteint. */
  grow(x: number, z: number, r: number) {
    this.disc(x, z, r, i => {
      const b = this.base[i], s = this.st[i];
      if (b === BASE.water || s === ST.frozen) return;
      if (b === BASE.sand && s !== ST.burning) return;
      this.set(i, b === BASE.sand ? ST.normal : ST.lush, b === BASE.sand ? 0 : DUR.lush0);
    });
  }
  step(dt: number, now: number, rand = Math.random) {
    this.acc += dt;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      const windOn = now < this.wind.until;
      for (let i = 0; i < N_CELLS; i++) {
        const s = this.st[i]; if (s === ST.normal) continue;
        this.t[i] -= STEP;
        if (s === ST.burning) {
          if (this.base[i] === BASE.grass) {
            const x = i % G.w, z = (i / G.w) | 0;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nx = x + dx, nz = z + dz;
              if (nx < 0 || nz < 0 || nx >= G.w || nz >= G.h) continue;
              const k = nz * G.w + nx, ks = this.st[k];
              if (this.base[k] !== BASE.grass || (ks !== ST.normal && ks !== ST.lush)) continue;
              let p = ks === ST.lush ? SPREAD_LUSH : SPREAD;
              if (windOn) p += Math.max(0, dx * this.wind.x + dz * this.wind.z) * .35;
              if (rand() < p) this.set(k, ST.burning, ks === ST.lush ? DUR.lush : DUR.grass);
            }
          }
          if (this.t[i] <= 0) this.set(i, this.base[i] === BASE.grass ? ST.burnt : ST.normal, DUR.burnt);
        } else if (this.t[i] <= 0) this.set(i, ST.normal, 0);
      }
    }
  }
  reset() { for (let i = 0; i < N_CELLS; i++) if (this.st[i]) { this.st[i] = 0; this.t[i] = 0; this.changed.add(i); } }
  /** Changements depuis le dernier appel : [case, état, case, état…] */
  diff() { const out: number[] = []; for (const i of this.changed) out.push(i, this.st[i]); this.changed.clear(); return out; }
  all() { const out: number[] = []; for (let i = 0; i < N_CELLS; i++) if (this.st[i]) out.push(i, this.st[i]); return out; }
  /** Côté page : applique ce que le serveur envoie. */
  apply(c: number[], full = false) {
    if (full) this.st.fill(0);
    for (let k = 0; k < c.length; k += 2) { this.st[c[k]] = c[k + 1]; this.changed.add(c[k]); }
  }
}
