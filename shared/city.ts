// ============================================================
// La Cité : une ville fortifiée sur un plateau au-dessus de la mer (mode élimination).
// Grande place et sa fontaine au centre, cathédrale et clocher au nord sur une terrasse,
// donjon sur sa butte à l'est, porte fortifiée au sud, maisons de 2 à 3 étages autour.
// Chaque bâtiment est découpé en blocs de 2 × 2 m par étage : chaque bloc peut être
// détruit, et ce qu'il porte s'effondre avec lui (étages au-dessus, toit, linteau).
// ============================================================
import type { Solid } from './island';

export const CITY_C = { x: 0, z: 12 };
/** Bord du plateau selon l'angle (au-delà : falaise puis la mer). */
export function cityR(a: number) { return 44 + 3 * Math.sin(3 * a + .5) + 2 * Math.sin(5 * a + 1.3) + .8 * Math.sin(11 * a + .7); }
export const PLAZA = { x: 0, z: 9, r: 10.5 };
export const KEEP_HILL = { x: 31, z: 8, h: 2.4 };
const ss = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** Relief : rues à 1 m, terrasse de la cathédrale au nord, butte du donjon, falaises tout autour. */
export function cityH(x: number, z: number) {
  const dx = x - CITY_C.x, dz = z - CITY_C.z, r = Math.hypot(dx, dz), R = cityR(Math.atan2(dz, dx));
  let h = 1;
  h += 2.2 * ss(26, 31, z) * ss(23, 17, Math.abs(x));
  h += KEEP_HILL.h * ss(13, 7, Math.hypot(x - KEEP_HILL.x, z - KEEP_HILL.z));
  if (r > R - 1.2) h += .25 * ss(R - 1.2, R - .3, r);                 // petit rebord de pierre
  if (r > R) h = Math.max(-9, 1.25 - (r - R) * 4.5);                    // la falaise
  return h;
}
export function cityLand(x: number, z: number) {
  const dx = x - CITY_C.x, dz = z - CITY_C.z;
  return { x: CITY_C.x, z: CITY_C.z, edge: Math.hypot(dx, dz) / cityR(Math.atan2(dz, dx)) };
}
/** Jardins et parcs (l'herbe peut y brûler, geler, repousser). */
export const PARKS = [{ x: -21, z: -19, r: 8.5 }, { x: 19, z: -21, r: 7.5 }, { x: -30, z: 34, r: 6 }, { x: 26, z: 40, r: 6.5 }];
export function cityGrassy(x: number, z: number) {
  const e = cityLand(x, z).edge;
  if (e > 1) return false;
  if (e > .9) return true;
  return PARKS.some(p => Math.hypot(x - p.x, z - p.z) < p.r);
}

/** Un bâtiment : centre, largeur (x) et profondeur (z) en multiples de 2 m, étages de 3 m, style, côté de la porte, toit. */
export interface BDef { x: number; z: number; w: number; d: number; f: number; style: 'plaster' | 'brick'; door: 'n' | 's' | 'e' | 'w'; roof: 'gable' | 'tower' }
export interface Building extends BDef {
  /** hauteur du plancher du rez-de-chaussée, et le point le plus bas du terrain sous le bâtiment */
  g: number; low: number; nx: number; nz: number;
  /** indice dans SOLIDS du bloc (étage f, colonne i selon x, j selon z) : cells[(f * nx + i) * nz + j] */
  cells: number[]; roofIdx: number;
}
const BDEFS: BDef[] = [
  // la cathédrale et son clocher, sur la terrasse nord
  { x: 0, z: 44, w: 8, d: 14, f: 4, style: 'brick', door: 's', roof: 'gable' },
  { x: 0, z: 34, w: 6, d: 6, f: 6, style: 'brick', door: 's', roof: 'tower' },
  // le donjon sur sa butte
  { x: 31, z: 8, w: 8, d: 8, f: 5, style: 'brick', door: 'w', roof: 'tower' },
  // les tours de la porte sud
  { x: -5, z: -26, w: 4, d: 4, f: 4, style: 'brick', door: 'e', roof: 'tower' },
  { x: 5, z: -26, w: 4, d: 4, f: 4, style: 'brick', door: 'w', roof: 'tower' },
  // les maisons autour de la place
  { x: -16, z: 23, w: 6, d: 8, f: 3, style: 'plaster', door: 'e', roof: 'gable' },
  { x: -24, z: 23, w: 6, d: 8, f: 2, style: 'brick', door: 's', roof: 'gable' },
  { x: 15, z: 24, w: 8, d: 6, f: 3, style: 'plaster', door: 's', roof: 'gable' },
  { x: 24, z: 25, w: 6, d: 6, f: 2, style: 'brick', door: 's', roof: 'gable' },
  { x: -27, z: 5, w: 6, d: 12, f: 3, style: 'plaster', door: 'e', roof: 'gable' },
  { x: -19, z: -7, w: 8, d: 6, f: 2, style: 'brick', door: 'n', roof: 'gable' },
  { x: -8, z: -15, w: 6, d: 6, f: 3, style: 'plaster', door: 'n', roof: 'gable' },
  { x: 12, z: -11, w: 8, d: 6, f: 3, style: 'plaster', door: 'n', roof: 'gable' },
  { x: 23, z: -6, w: 6, d: 8, f: 2, style: 'brick', door: 'w', roof: 'gable' },
  { x: -13, z: 36, w: 6, d: 6, f: 2, style: 'plaster', door: 'e', roof: 'gable' },
  { x: 14, z: 38, w: 6, d: 8, f: 2, style: 'brick', door: 'w', roof: 'gable' },
  { x: 36, z: 25, w: 6, d: 6, f: 2, style: 'plaster', door: 'w', roof: 'gable' },
  { x: -36, z: 18, w: 6, d: 6, f: 2, style: 'brick', door: 'e', roof: 'gable' },
];
/** Hauteur d'un toit à deux pans (faîte) selon sa largeur ; d'une flèche de tour. */
export const roofH = (b: BDef) => b.roof === 'tower' ? 3.4 + b.w * .55 : 1.6 + Math.min(b.w, b.d) * .45;

export const CITY_SOLIDS: Solid[] = [];
export const BUILDINGS: Building[] = [];
const push = (s: Solid) => { CITY_SOLIDS.push(s); return CITY_SOLIDS.length - 1; };
for (const d of BDEFS) {
  const x0 = d.x - d.w / 2, z0 = d.z - d.d / 2, nx = d.w / 2, nz = d.d / 2;
  const hs = [[0, 0], [d.w, 0], [0, d.d], [d.w, d.d], [d.w / 2, d.d / 2], [0, d.d / 2], [d.w, d.d / 2], [d.w / 2, 0], [d.w / 2, d.d]].map(([a, b]) => cityH(x0 + a, z0 + b));
  const g = Math.max(...hs) + .05, low = Math.min(...hs);
  const b: Building = { ...d, g, low, nx, nz, cells: [], roofIdx: -1 };
  // socle de pierre là où le terrain descend
  if (g - low > .3) push({ k: 'b', x0: x0 - .15, x1: x0 + d.w + .15, z0: z0 - .15, z1: z0 + d.d + .15, base: low - 2, top: g, tag: 'socle' });
  for (let f = 0; f < d.f; f++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const below = f ? b.cells[((f - 1) * nx + i) * nz + j] : -1;
    b.cells.push(push({
      k: 'b', x0: x0 + i * 2, x1: x0 + i * 2 + 2, z0: z0 + j * 2, z1: z0 + j * 2 + 2,
      base: f ? g + f * 3 : g - 1.6, top: g + (f + 1) * 3, tag: 'mur', dep: below >= 0 ? { on: [below], need: 1 } : undefined,
    }));
  }
  const top = b.cells.slice(-nx * nz);
  b.roofIdx = push({ k: 'b', x0, x1: x0 + d.w, z0, z1: z0 + d.d, base: g + d.f * 3, top: g + d.f * 3 + roofH(d) * .5, tag: 'toit', dep: { on: top, need: Math.max(1, Math.ceil(top.length * .3)) } });
  BUILDINGS.push(b);
}
// le linteau de la porte sud : il tombe dès qu'une des deux tours est touchée à son niveau
{
  const [a, c] = [BUILDINGS[3], BUILDINGS[4]], f = 2;
  const on = [a, c].flatMap(t => t.cells.slice(0, (f + 1) * t.nx * t.nz));
  push({ k: 'b', x0: a.x + a.w / 2, x1: c.x - c.w / 2, z0: a.z - 1.2, z1: a.z + 1.2, base: a.g + 5.6, top: a.g + 7.2, tag: 'linteau', dep: { on, need: 1 } });
}
export const GATE = { x: 0, z: -26, w: 6, y0: BUILDINGS[3].g + 5.6, y1: BUILDINGS[3].g + 7.2 };

// ---------- le mobilier de la ville ----------
const cyl = (x: number, z: number, r: number, h: number, tag: string): Solid => { const g = cityH(x, z); return { k: 'c', x, z, r, base: g - 1, top: g + h, tag }; };
const box = (cx: number, cz: number, w: number, d: number, h: number, tag: string): Solid => {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const pts = [cityH(x0, z0), cityH(x1, z0), cityH(x0, z1), cityH(x1, z1), cityH(cx, cz)];
  return { k: 'b', x0, z0, x1, z1, base: Math.min(...pts) - 1, top: Math.max(...pts) + h, tag };
};
export const FOUNTAIN = { x: PLAZA.x, z: PLAZA.z, r: 2.6 };
[
  cyl(FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.r, .9, 'fontaine'),
  // le marché sur la place
  box(-6.5, 2.5, 3, 1.1, 1.05, 'etal'), box(6.8, 3, 3, 1.1, 1.05, 'etal'), box(-7, 16, 1.1, 3, 1.05, 'etal'),
  box(-4.6, .6, 1, 1, .95, 'caisse'), box(-3.6, .9, 1, 1, 1.75, 'caisse2'), box(8.6, 4.7, 1, 1, .95, 'caisse'),
  cyl(5, 1.2, .4, .95, 'tonneau'), cyl(5.9, .6, .4, .95, 'tonneau'), cyl(-8.6, 15, .4, .95, 'tonneau'),
  box(9, 15.5, 1.9, 4, 1.5, 'chariot'), box(-10.5, -3, 4, 1.9, 1.5, 'chariot'),
  // murets à couvert dans les rues
  box(-3, 21.5, 4, .7, 1.2, 'muret'), box(4, -4.5, .7, 3.6, 1.2, 'muret'), box(19, 10, 3.6, .7, 1.2, 'muret'), box(-17, 10, .7, 3.6, 1.2, 'muret'),
  box(0, -18.5, 3.2, .7, 1.2, 'muret'), box(-27, -16, 3, .7, 1.2, 'muret'), box(27, 34, .7, 3.4, 1.2, 'muret'),
  // caisses près des maisons
  box(-12.2, 19.5, 1, 1, .95, 'caisse'), box(-12.4, 20.5, 1, 1, 1.75, 'caisse2'), box(20.2, 20.6, 1, 1, .95, 'caisse'), box(17.5, -15.6, 1, 1, 1.75, 'caisse2'),
  cyl(-22.6, 18.4, .4, .95, 'tonneau'), cyl(26.9, -1.4, .4, .95, 'tonneau'), cyl(-4.6, -11.2, .4, .95, 'tonneau'), box(-30.5, 12.2, 1.3, .8, .7, 'coffre'),
  // les arbres des parcs
  ...[[-24, -22], [-17, -15], [-20, -26], [16, -24], [22, -17], [-31, 36], [27, 43], [24, 37], [-15, -22]].map(([x, z]) => cyl(x, z, .42, 6.5, 'arbre')),
  // rochers au bord de la falaise
  cyl(-38, -4, 1.4, 1, 'rocher'), cyl(40, 0, 1.2, .9, 'rocher'), cyl(-8, 51, 1.3, 1, 'rocher'), cyl(33, -20, 1.5, 1.1, 'rocher'),
].forEach(push);
// garde-fous aux belvédères (cassables : on peut y être éjecté)
for (const a of [-2.2, -1.2, .2, 1.1, 2.5, 3.6]) {
  const R = cityR(a) - 1.4, x = CITY_C.x + Math.cos(a) * R, z = CITY_C.z + Math.sin(a) * R, along = Math.abs(Math.cos(a)) < .7;
  push(box(x, z, along ? 4 : .18, along ? .18 : 4, 1.05, 'barriere'));
}
