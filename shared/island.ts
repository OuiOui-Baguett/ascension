// ============================================================
// L'île : relief, obstacles, points d'apparition. Partagé entre le serveur
// (physique, chute dans l'eau) et la page (dessin) : les deux voient la même île.
// Zones : camp au centre, colline au nord-est, ruines à l'est, palmeraie à l'ouest,
// docks et ponton au sud, et l'îlot du phare au nord, relié par un pont de corde.
// ============================================================

import { CITY_SOLIDS, cityH, cityGrassy, cityLand, PLAZA } from './city';

/** Sous cette hauteur des pieds, on est dans l'eau profonde : éjecté. */
export const DROWN_Y = -0.9;

/** Taille de l'île principale (1 = première version). */
export const ISLE = 3.3;
const S = ISLE;
/** Les positions du décor sont écrites pour l'île d'origine (1,9) puis agrandies d'autant. */
export const K = ISLE / 1.9;
/** Rayon du rivage selon l'angle (côte découpée). La mer à l'écran utilise la même formule. */
export function shoreR(a: number) {
  return S * (15.5 + 2.0 * Math.sin(3 * a + 1.2) + 1.1 * Math.sin(5 * a + 0.4) + 0.6 * Math.sin(9 * a + 2));
}
/** L'îlot du phare, au nord. */
export const ISLET = { x: 0, z: 46 * K, r: 12 };
export function isletR(a: number) { return ISLET.r + .9 * Math.sin(4 * a) + .45 * Math.sin(7 * a + 1); }
const ss = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** La colline rocheuse (point haut de l'île). */
export const HILL = { x: 6 * S, z: -5.5 * S, h: 4.2 };

function beach(r: number, R: number) {
  const d = r / R;
  if (d < 0.8) return 0.55;
  if (d < 1) return 0.55 - (d - 0.8) / 0.2 * 0.75;            // la plage descend jusqu'à l'eau
  return Math.max(-6, -0.2 - (r - R) * 0.95);                 // puis ça plonge vite
}
/** Relief de l'île principale seule. */
export function mainH(x: number, z: number) {
  const r = Math.hypot(x, z), R = shoreR(Math.atan2(z, x)), d = r / R;
  let h = beach(r, R);
  h += 0.45 * ss(0.62, 0.15, d) * (1 + 0.4 * Math.sin(x * .45) * Math.cos(z * .4));  // dune herbeuse au centre
  h += ss(0.7, 0.35, d) * (0.32 * Math.sin(x * .19 + 1.3) * Math.cos(z * .23 - .4) + 0.16 * Math.sin(x * .41 - z * .37));  // prés vallonnés
  h += HILL.h * ss(9.5, 3, Math.hypot(x - HILL.x, z - HILL.z));                    // colline
  return h;
}
/** Relief de l'îlot seul. */
export function isletH(x: number, z: number) {
  const ix = x - ISLET.x, iz = z - ISLET.z, ir = Math.hypot(ix, iz);
  return beach(ir, isletR(Math.atan2(iz, ix))) + .5 * ss(7, 1, ir);
}
/** Hauteur du sol de l'île (sable, dune, colline ; sous l'eau au-delà du rivage). */
export function islandH(x: number, z: number) {
  const h = mainH(x, z);
  return Math.hypot(x - ISLET.x, z - ISLET.z) < ISLET.r + 9 ? Math.max(h, isletH(x, z)) : h;
}
/** Le centre de la terre la plus proche (île ou îlot) et à quel point on est près du bord (1 = rivage). */
function islandLand(x: number, z: number) {
  const dm = Math.hypot(x, z) / shoreR(Math.atan2(z, x));
  const di = Math.hypot(x - ISLET.x, z - ISLET.z) / isletR(Math.atan2(z - ISLET.z, x - ISLET.x));
  return di < dm ? { x: ISLET.x, z: ISLET.z, edge: di } : { x: 0, z: 0, edge: dm };
}

/** Obstacles : cylindres (palmiers, rochers, colonnes) et boîtes (cabane, caisses, ponton, pont). top = hauteur absolue. */
export type Solid =
  | ({ k: 'c'; x: number; z: number; r: number } & SolidCommon)
  | ({ k: 'b'; x0: number; z0: number; x1: number; z1: number } & SolidCommon);
interface SolidCommon {
  base: number; top: number; tag: string; brk?: boolean; gone?: boolean; grp?: string; rot?: number; meta?: HouseMeta;
  /** modèle KayKit à poser (bâtiments de l'île) et son échelle */
  mdl?: string; sc?: number;
  /** s'effondre quand au moins `need` des obstacles `on` (indices) sont détruits : étage du dessus, toit, linteau */
  dep?: { on: number[]; need: number };
  /** position dans la liste des obstacles de sa carte */
  idx?: number;
}
/** Une maison du village : largeur w (selon x) et profondeur d en mètres (multiples de 2), style, côté de la porte. */
export interface HouseMeta { w: number; d: number; style: 'colombage' | 'brique' | 'tour'; door: 'n' | 's' | 'e' | 'w' }
/** Ce qui peut voler en éclats (Explosion, tornade). */
export const BREAKABLE = new Set(['bat', 'mur', 'toit', 'linteau', 'fontaine', 'cabane', 'maison', 'cabanon', 'chariot', 'caisse', 'caisse2', 'muret', 'colonne', 'arche', 'coffre', 'tonneau', 'barriere', 'etal', 'tour', 'moulin', 'arbre', 'sapin', 'tente', 'puits', 'epave']);
/** L'herbe pousse ici (le reste est du sable) : sert à la fois au dessin et au feu. */
function islandGrassy(x: number, z: number) {
  const di = Math.hypot(x - ISLET.x, z - ISLET.z) / isletR(Math.atan2(z - ISLET.z, x - ISLET.x));
  if (di < .5) return true;
  const d = Math.hypot(x, z) / shoreR(Math.atan2(z, x));
  if (d > .9) return false;
  if (d < .64 + Math.sin(x * .33 + 1) * Math.cos(z * .3) * .08) return true;
  return Math.hypot(x - HILL.x, z - HILL.z) < 8.5 && islandH(x, z) > 1.6;
}
/** Branchements vers l'état vivant de l'île (mer gelée, sol glissant), fournis par la grille. */
export const SURF = { ice: (_x: number, _z: number) => false, slip: (_x: number, _z: number) => false };
export const ICE_Y = .1;

const cyl = (x: number, z: number, r: number, h: number, tag: string): Solid => {
  x *= K; z *= K; const g = islandH(x, z); return { k: 'c', x, z, r, base: g - 1, top: g + h, tag };
};
/** Une maison du kit : boîte de collision jusqu'au faîte (on ne monte pas sur les toits en pente). */
const house = (cx: number, cz: number, w: number, d: number, style: HouseMeta['style'], door: HouseMeta['door']): Solid => {
  const s = box(cx, cz, w, d, style === 'tour' ? 9.5 : 6.6, style === 'tour' ? 'tour' : 'maison'); s.meta = { w, d, style, door }; return s;
};
const box = (cx: number, cz: number, w: number, d: number, h: number, tag: string, top?: number): Solid => {
  cx *= K; cz *= K; const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const pts = [islandH(x0, z0), islandH(x1, z0), islandH(x0, z1), islandH(x1, z1), islandH(cx, cz)];
  return { k: 'b', x0, z0, x1, z1, base: Math.min(...pts) - 1, top: top ?? Math.max(...pts) + h, tag };
};

const PALMS0: [number, number, number][] = [
  // palmeraie à l'ouest
  [-19, -5, .2], [-22.5, -1, 1.7], [-17, 1.5, 3.1], [-21, 5, 4.4], [-24.5, -6.5, 5.2], [-18.5, -10, .7],
  // ailleurs
  [6.5, 16, 2.1], [-4.8, -21, 4.1], [21.8, 6.6, 1.2], [-11.5, -24, .9], [25, -6.8, 2.6], [-1.9, 25.2, 4.6], [14, 20, 3.4],
  // îlot
  [ISLET.x / K - 4.5, ISLET.z / K + 1.5, 1.4], [ISLET.x / K + 5, ISLET.z / K - 2.5, 3.9],
];
export const PALMS = PALMS0.map(([x, z, s]) => [x * K, z * K, s] as [number, number, number]);
const PIER_A = -Math.PI / 2;
const pierR = shoreR(PIER_A);
export const PIER = { a: PIER_A, r0: pierR - 2.5, r1: pierR + 8, w: 2.4, top: 0.8 };
/** Le pont de corde vers l'îlot (axe z, x = 0). */
export const BRIDGE = { x: 0, z0: shoreR(Math.PI / 2) - 2.5, z1: ISLET.z - isletR(-Math.PI / 2) + 2.2, w: 2.2, top: .9 };
export const LIGHTHOUSE = { x: ISLET.x + 2, z: ISLET.z + 3.4, r: 1.8, h: 10 };
export const CABIN = { x: -11.4, z: 8 };
/** Le moulin, au sommet de la colline. */
export const MILL = { x: HILL.x, z: HILL.z };
/** Grands arbres feuillus et sapins : [x, z, graine]. */
export const TREES: [number, number, number][] = [
  [-3.5, -11, 1], [4.5, -18, 2], [-14.5, -4.5, 3], [10, 5.5, 4], [2.5, 11, 5], [-9, -7.5, 6], [14.5, 1, 7],
  [-6.5, 19.5, 9], [8.5, 17.5, 10], [-13, 18.5, 11], [17.5, -16.5, 12], [-9, -19.5, 13], [21, 13, 15], [-1, 21.5, 16],
  [ISLET.x / K + 4.8, ISLET.z / K + 4.6, 17], [ISLET.x / K - 3.8, ISLET.z / K + 5.2, 18],
  // l'île agrandie : un bosquet au nord-est, des arbres le long des prés
  [12, 15, 19], [15.5, 17, 20], [10.5, 20, 21], [-17.5, -8, 22], [24, 4, 23], [-2, -20.5, 24], [6.5, 23, 25], [-15, 21.5, 26],
];
export const PINES: [number, number, number][] = [[6.6, -15.2, 1], [16.2, -12.8, 2], [16.8, -6.8, 3], [6.2, -6, 4], [12.5, -16.4, 5], [9.2, -16.8, 6], [18.2, -10, 7], [18.5, -16, 8], [3.8, -11.5, 9]];

const ISLE_SOLIDS: Solid[] = [
  // le village : maisons à colombages et en pierre, caisses
  house(CABIN.x, CABIN.z, 4, 6, 'colombage', 'e'),
  box(CABIN.x + 2.6, CABIN.z + 3.2, 1, 1, .95, 'caisse'), box(CABIN.x + 2.6, CABIN.z + 4.1, 1, 1, 1.75, 'caisse2'),
  box(CABIN.x - .6, CABIN.z - 3.6, 1, 1, .95, 'caisse'),
  cyl(-1.2, 1.4, .75, .35, 'feu'),
  // docks au sud
  box(2.2, -pierR / K + 4.5, 1, 1, .95, 'caisse'), box(3.3, -pierR / K + 4.2, 1, 1, .95, 'caisse'), box(2.7, -pierR / K + 5.4, 1, 1, 1.75, 'caisse2'),
  box(-3.2, -pierR / K + 4, 1, 1, .95, 'caisse'),
  // ruines du temple, à l'est
  box(17.5, 3.4, .7, 3.6, 1.25, 'muret'), box(21.5, -1.2, 3.6, .7, 1.25, 'muret'), box(22.8, 6.2, 2.6, .7, 1.05, 'muret'),
  cyl(19.4, -3.4, .55, 3.2, 'colonne'), cyl(24.2, 1.8, .55, 3.2, 'colonne'), cyl(19.6, 8.4, .55, 1.3, 'colonne'), cyl(24.6, -3.6, .55, .9, 'colonne'),
  // murets épars
  box(-7.6, -14.4, 3.4, .7, 1.25, 'muret'), box(-20.8, -2.8, .7, 2.6, 1.05, 'muret'), box(4, 13.5, 3, .7, 1.1, 'muret'),
  // le village : seconde maison, cabanon, étal du marché, puits, tonneaux, barrières
  house(-18.6, 15.6, 6, 4, 'brique', 's'),
  house(-5.6, 15.8, 4, 4, 'colombage', 's'),
  house(-21, 9.5, 4, 4, 'brique', 'e'),
  box(-6.3, 10.8, 2.4, 1.1, 1.05, 'etal'),
  cyl(-15.6, 3.2, .85, .9, 'puits'),
  cyl(-9.3, 12.1, .4, .95, 'tonneau'), cyl(-8.5, 12.6, .4, .95, 'tonneau'), cyl(-13.6, 11.1, .4, .95, 'tonneau'), cyl(-17.4, 12.3, .4, .95, 'tonneau'),
  box(-15.6, 17.6, 3, .18, .85, 'barriere'), box(-10.4, 17.6, 3, .18, .85, 'barriere'), box(-24.2, 11.4, .18, 3, .85, 'barriere'),
  // les arches de pierre, au bord des ruines
  cyl(18.2, 9.6, .5, 3.4, 'arche'), cyl(20.8, 10.6, .5, 3.4, 'arche'),
  cyl(19.6, -6.4, .5, 3.4, 'arche'), cyl(21.9, -7.6, .5, 3.4, 'arche'),
  // la tour de guet, au sud-ouest ; le camp de la palmeraie ; l'épave échouée
  house(-14.2, -19.6, 4, 4, 'tour', 'n'),
  box(-21.5, -8.6, 2.6, 2.2, 1.7, 'tente'),
  box(Math.cos(-2.5) * shoreR(-2.5) * .84 / K, Math.sin(-2.5) * shoreR(-2.5) * .84 / K, 4.2, 1.8, 1.5, 'epave'),
  box(5.6, -26.1, 1, 1, .95, 'caisse'), cyl(-2.8, -26.2, .4, .95, 'tonneau'), cyl(4.4, -24.4, .4, .95, 'tonneau'),
  // le moulin
  cyl(MILL.x / K, MILL.z / K, 1.5, 6.2, 'moulin'),
  // le chariot et l'étal ambulant
  box(-15.6, 12.2, 1.9, 4, 1.5, 'chariot'), box(-2.8, 12.4, 3, 1.1, 1.05, 'etal'),
  // rochers
  cyl(15.6, 12.2, 1.6, 1.25, 'rocher'), cyl(-11, -16.8, 1.3, 1, 'rocher'), cyl(3, 21.3, 1.1, .8, 'rocher'),
  cyl(8, -3.4, .9, .65, 'rocher'), cyl(-9.5, 20.1, 1.4, 1.05, 'rocher'), cyl(24, -14.8, 1.2, .9, 'rocher'),
  cyl(-26.3, 10.5, 1.2, .9, 'rocher'), cyl(9.6, -21.5, 1.5, 1.1, 'rocher'), cyl(-4, 7.5, .8, .55, 'rocher'),
  // îlot : phare et coffre
  cyl(LIGHTHOUSE.x / K, LIGHTHOUSE.z / K, LIGHTHOUSE.r, LIGHTHOUSE.h, 'phare'),
  box(ISLET.x / K - 3, ISLET.z / K - 3.5, 1.3, .8, .7, 'coffre'),
  // palmiers, arbres, sapins
  ...PALMS0.map(([x, z]) => cyl(x, z, .3, 6, 'palmier')),
  ...TREES.map(([x, z]) => cyl(x, z, .42, 6.5, 'arbre')),
  ...PINES.map(([x, z]) => cyl(x, z, .32, 7, 'sapin')),
];
// ---- Bâtiments KayKit (Medieval Hexagon Pack, CC0) posés dans les espaces libres de l'île agrandie ----
// [modèle, échelle, largeur, profondeur, hauteur (m), tag] — les plus gros d'abord ; « fort » = indestructible
const KK: [string, number, number, number, number, string][] = [
  ['kk_castle', 5.5, 10.4, 11.8, 21, 'fort'], ['kk_tower_B', 5, 5.6, 6.4, 12, 'fort'], ['kk_barracks', 5.5, 7.6, 8.2, 8.5, 'bat'],
  ['kk_church', 6, 6, 6.6, 9.5, 'bat'], ['kk_archeryrange', 5, 8, 7.4, 8.5, 'bat'], ['kk_tavern', 5.5, 6.1, 7, 7.4, 'bat'],
  ['kk_market', 5, 8.6, 6.3, 4.6, 'bat'], ['kk_lumbermill', 5, 6.6, 6.4, 6.2, 'bat'], ['kk_tower_A', 5, 4.7, 5.5, 10.5, 'fort'],
  ['kk_blacksmith', 5, 6.2, 6, 4.8, 'bat'], ['kk_home_B', 6, 5, 6.3, 7.4, 'bat'], ['kk_windmill', 6, 6.4, 4.4, 6.8, 'bat'],
  ['kk_home_A', 6, 4.5, 4.9, 5.4, 'bat'], ['kk_home_B', 6, 5, 6.3, 7.4, 'bat'], ['kk_well', 4, 2.4, 2.8, 3.2, 'bat'],
  ['kk_tent', 6, 3, 3, 3, 'bat'], ['kk_tent', 6, 3, 3, 3, 'bat'],
];
{
  let seed = 7; const rr = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const free = (x0: number, z0: number, x1: number, z1: number) => !ISLE_SOLIDS.some(o => o.k === 'c'
    ? o.x > x0 - o.r && o.x < x1 + o.r && o.z > z0 - o.r && o.z < z1 + o.r
    : o.x0 < x1 && o.x1 > x0 && o.z0 < z1 && o.z1 > z0);
  for (const [mdl, sc, w0, d0, h, tag] of KK) {
    for (let tries = 0; tries < 400; tries++) {
      const a = rr() * Math.PI * 2, R = shoreR(a), r = R * (.25 + rr() * .45), cx = Math.cos(a) * r, cz = Math.sin(a) * r;
      const rot = Math.round(rr() * 4) * Math.PI / 2, turned = Math.abs(Math.sin(rot)) > .5, w = turned ? d0 : w0, d = turned ? w0 : d0, m = 2.4;
      if (Math.hypot(cx - HILL.x, cz - HILL.z) < 11 + Math.max(w, d) / 2) continue;                     // pas sur la colline
      if (Math.abs(cx - BRIDGE.x) < 6 && cz > 0) continue;                                              // dégager l'accès au pont
      const hs = [islandH(cx - w / 2, cz - d / 2), islandH(cx + w / 2, cz - d / 2), islandH(cx - w / 2, cz + d / 2), islandH(cx + w / 2, cz + d / 2), islandH(cx, cz)];
      if (Math.min(...hs) < .45 || Math.max(...hs) - Math.min(...hs) > 1.1) continue;                  // sur la terre et assez plat
      if (!free(cx - w / 2 - m, cz - d / 2 - m, cx + w / 2 + m, cz + d / 2 + m)) continue;
      const sol = box(cx / K, cz / K, w, d, h, tag); sol.mdl = mdl; sol.sc = sc; sol.rot = rot; ISLE_SOLIDS.push(sol);
      break;
    }
  }
}
for (const s of ISLE_SOLIDS) if (BREAKABLE.has(s.tag)) s.brk = true;
// les deux piliers d'une arche tombent ensemble
ISLE_SOLIDS.filter(s => s.tag === 'arche').forEach((s, i) => { s.grp = 'arche' + (i >> 1); });
{ // le ponton qui avance au-dessus de l'eau, plein sud
  const mid = (PIER.r0 + PIER.r1) / 2, len = PIER.r1 - PIER.r0;
  ISLE_SOLIDS.push({ k: 'b', x0: -PIER.w / 2, x1: PIER.w / 2, z0: -mid - len / 2, z1: -mid + len / 2, base: -3, top: PIER.top, tag: 'ponton' });
  ISLE_SOLIDS.push({ k: 'b', x0: BRIDGE.x - BRIDGE.w / 2, x1: BRIDGE.x + BRIDGE.w / 2, z0: BRIDGE.z0, z1: BRIDGE.z1, base: -3, top: BRIDGE.top, tag: 'pont' });
}

/** Obstacles temporaires (arbres du Bosquet) : ajoutés et retirés pendant la manche. */
export const DYN: Solid[] = [];

// Index spatial : chaque case de 4 m connaît les obstacles qui la touchent (le serveur teste des milliers de points par seconde).
const CELL = 4, IX0 = -60, IZ0 = -60, IW = 30, IH = 38;
function buckets(list: Solid[]) {
  const B: Solid[][] = Array.from({ length: IW * IH }, () => []);
  for (const s of list) {
    const [x0, x1, z0, z1] = s.k === 'c' ? [s.x - s.r, s.x + s.r, s.z - s.r, s.z + s.r] : [s.x0, s.x1, s.z0, s.z1];
    for (let j = Math.max(0, Math.floor((z0 - 1 - IZ0) / CELL)); j <= Math.min(IH - 1, Math.floor((z1 + 1 - IZ0) / CELL)); j++)
      for (let i = Math.max(0, Math.floor((x0 - 1 - IX0) / CELL)); i <= Math.min(IW - 1, Math.floor((x1 + 1 - IX0) / CELL)); i++) B[j * IW + i].push(s);
  }
  return B;
}
const NONE: Solid[] = [];
function near(x: number, z: number) {
  const i = Math.floor((x - IX0) / CELL), j = Math.floor((z - IZ0) / CELL);
  return i < 0 || j < 0 || i >= IW || j >= IH ? NONE : CUR.buckets[j * IW + i];
}
/** Points d'apparition sur un cercle, décalés s'ils tombent dans un obstacle. */
function spawnsFor(list: Solid[], cx: number, cz: number, r0: number, avoid: (x: number, z: number) => boolean) {
  return Array.from({ length: 8 }, (_, i) => {
    for (let k = 0; k < 90; k++) {
      const a = i / 8 * Math.PI * 2 + .3 + k * .05 * (k % 2 ? 1 : -1), r = r0 - (k % 5) * .8, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      const free = list.every(s => s.k === 'c' ? Math.hypot(x - s.x, z - s.z) > s.r + 1.4 : x < s.x0 - 1.4 || x > s.x1 + 1.4 || z < s.z0 - 1.4 || z > s.z1 + 1.4);
      if (free && !avoid(x, z)) return { x, z };
    }
    return { x: cx, z: cz };
  });
}

// ---------- les cartes : l'île (éjection) et la cité (élimination) ----------
export type MapId = 'ile' | 'cite';
interface MapDef { id: MapId; h: (x: number, z: number) => number; grassy: (x: number, z: number) => boolean; land: (x: number, z: number) => { x: number; z: number; edge: number }; solids: Solid[]; spawns: { x: number; z: number }[]; buckets: Solid[][]; deps: number[][] }
function mapDef(id: MapId, h: MapDef['h'], grassy: MapDef['grassy'], land: MapDef['land'], solids: Solid[], spawns: MapDef['spawns']): MapDef {
  solids.forEach((s, i) => { if (BREAKABLE.has(s.tag)) s.brk = true; s.idx = i; });
  const deps: number[][] = solids.map(() => []);
  solids.forEach((s, i) => s.dep?.on.forEach(j => deps[j].push(i)));
  return { id, h, grassy, land, solids, spawns, buckets: buckets(solids), deps };
}
const MAPS: Record<MapId, MapDef> = {
  ile: mapDef('ile', islandH, islandGrassy, islandLand, ISLE_SOLIDS, spawnsFor(ISLE_SOLIDS, 0, 0, 17.5 * ISLE / 2.6, (x, z) => Math.hypot(x - HILL.x, z - HILL.z) < 8.5)),
  cite: mapDef('cite', cityH, cityGrassy, cityLand, CITY_SOLIDS, spawnsFor(CITY_SOLIDS, PLAZA.x, PLAZA.z, 16, (x, z) => cityLand(x, z).edge > .85)),
};
let CUR = MAPS.ile;
/** La carte en cours (le serveur la change avant de traiter chaque salon ; la page au début de chaque manche). */
export let MAP: MapId = 'ile';
export let SOLIDS: Solid[] = CUR.solids;
export let SPAWNS = CUR.spawns;
/** DEPS[i] : les obstacles qui reposent sur l'obstacle i. */
export let DEPS: number[][] = CUR.deps;
export function setMap(id: MapId) {
  if (id === MAP || !MAPS[id]) return;
  CUR = MAPS[id]; MAP = id; SOLIDS = CUR.solids; SPAWNS = CUR.spawns; DEPS = CUR.deps;
}
/** Hauteur du sol sur la carte en cours (sous l'eau au-delà du rivage ou de la falaise). */
export function terrainH(x: number, z: number) { return CUR.h(x, z); }
/** L'herbe pousse ici (le reste est du sable ou des pavés) : sert à la fois au dessin et au feu. */
export function isGrassy(x: number, z: number) { return CUR.grassy(x, z); }
/** Le centre de la terre la plus proche et à quel point on est près du bord (1 = rivage ou falaise). */
export function nearestLand(x: number, z: number) { return CUR.land(x, z); }
/** L'obstacle (indice dans SOLIDS) qui contient ce point, ou -1. */
export function solidIndexAt(x: number, y: number, z: number) {
  for (const s of near(x, z)) if (!s.gone && y <= s.top + .05 && y >= s.base && inside(s, x, z)) return s.idx ?? -1;
  return -1;
}

const inBox = (s: Extract<Solid, { k: 'b' }>, x: number, z: number, m = 0) => x >= s.x0 - m && x <= s.x1 + m && z >= s.z0 - m && z <= s.z1 + m;
const inside = (s: Solid, x: number, z: number) => s.k === 'c' ? (x - s.x) ** 2 + (z - s.z) ** 2 <= s.r * s.r : inBox(s, x, z);

/** Hauteur du sol sous (x, z) pour quelqu'un dont les pieds sont à y (on monte une marche de `step`). */
export function groundAt(x: number, z: number, y: number, step = 0.45) {
  let g = terrainH(x, z);
  if (g < ICE_Y && y > ICE_Y - .6 && SURF.ice(x, z)) g = ICE_Y;     // la mer gelée porte
  for (const L of [near(x, z), DYN]) for (const s of L) {
    if (s.gone || s.top > y + step || s.top <= g) continue;
    if (inside(s, x, z)) g = s.top;
  }
  return g;
}

/** Repousse un corps (rayon r, pieds y, taille h) hors des obstacles plus hauts qu'une marche. */
export function pushOut(p: { x: number; z: number }, y: number, r: number, h: number, step = 0.45) {
  let hit = false;
  for (const L of [near(p.x, p.z), DYN]) for (const s of L) {
    if (s.gone || s.top <= y + step || s.base >= y + h) continue;
    if (s.k === 'c') {
      const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz), m = s.r + r;
      if (d < m && d > 1e-4) { p.x = s.x + dx / d * m; p.z = s.z + dz / d * m; hit = true; }
    } else if (inBox(s, p.x, p.z, r)) {
      const l = p.x - (s.x0 - r), ri = (s.x1 + r) - p.x, f = p.z - (s.z0 - r), b = (s.z1 + r) - p.z, m = Math.min(l, ri, f, b);
      if (m === l) p.x = s.x0 - r; else if (m === ri) p.x = s.x1 + r; else if (m === f) p.z = s.z0 - r; else p.z = s.z1 + r;
      hit = true;
    }
  }
  return hit;
}

/** Un point est-il dans le relief ou un obstacle ? */
export function solidAt(x: number, y: number, z: number) {
  if (y < terrainH(x, z)) return true;
  for (const L of [near(x, z), DYN]) for (const s of L) if (!s.gone && y <= s.top && y >= s.base && inside(s, x, z)) return true;
  return false;
}
/** Un segment touche-t-il un obstacle ou le relief ? (projectiles, lignes de tir des bots) */
export function segBlocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const n = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / .3);
  for (let i = 1; i <= n; i++) { const t = i / n; if (solidAt(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) return true; }
  return false;
}
/** Le point visé : là où la ligne de visée touche le sol ou un obstacle (au plus loin `max`), posé au sol. */
export function aimPoint(ex: number, ey: number, ez: number, dx: number, dy: number, dz: number, max: number) {
  let x = ex, y = ey, z = ez;
  for (let t = .3; t <= max; t += .3) {
    x = ex + dx * t; y = ey + dy * t; z = ez + dz * t;
    if (solidAt(x, y, z)) break;
  }
  const g = groundAt(x, z, y + .5, 1);
  return { x, y: g, z };
}
