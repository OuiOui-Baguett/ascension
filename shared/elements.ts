// ============================================================
// Les 7 éléments. Chaque joueur en choisit 2 et bascule entre eux.
// Chaque élément a un sort de base (clic gauche, en rafale) et un grand sort
// (clic droit, temps de recharge), annoncé par un cercle de runes.
// ============================================================
export type ElemId = 'feu' | 'givre' | 'vent' | 'croissance' | 'explosion' | 'singularite' | 'tornade';
export const ELEM_IDS: ElemId[] = ['feu', 'givre', 'vent', 'croissance', 'explosion', 'singularite', 'tornade'];

export interface ElemDef {
  id: ElemId; name: string; color: string; desc: string;
  bolt: { name: string; cd: number; speed: number; life: number; radius: number; dmg: number; kb: number; scale: number; up: number };
  spell: { name: string; cd: number; range: number; desc: string };
}

export const ELEMS: Record<ElemId, ElemDef> = {
  feu: {
    id: 'feu', name: 'Feu', color: '#ff6a1f', desc: 'Met le feu à l\'herbe, qui se propage toute seule.',
    bolt: { name: 'Boule de feu', cd: .36, speed: 34, life: .9, radius: .35, dmg: 5, kb: 3.4, scale: .065, up: .45 },
    spell: { name: 'Souffle ardent', cd: 8, range: 9, desc: 'Un torrent de flammes devant toi : brûle, repousse, enflamme l\'herbe.' },
  },
  givre: {
    id: 'givre', name: 'Givre', color: '#7fe3ff', desc: 'Gèle le sol (on glisse) et même la mer (on marche dessus).',
    bolt: { name: 'Éclat de glace', cd: .44, speed: 42, life: .8, radius: .3, dmg: 4, kb: 2.4, scale: .055, up: .4 },
    spell: { name: 'Gel', cd: 9, range: 24, desc: 'Gèle une grande zone : glace glissante, mer gelée, ennemis pris dans la glace.' },
  },
  vent: {
    id: 'vent', name: 'Vent', color: '#dff7ee', desc: 'Peu de dégâts, énormément de recul. Attise le feu.',
    bolt: { name: 'Rafale', cd: .55, speed: 30, life: .5, radius: .5, dmg: 2, kb: 7, scale: .09, up: .35 },
    spell: { name: 'Bourrasque', cd: 7, range: 11, desc: 'Une vague de vent qui balaie tout devant toi. Vise le sol pour t\'envoler.' },
  },
  croissance: {
    id: 'croissance', name: 'Croissance', color: '#6dff6a', desc: 'Fait repousser l\'île, enracine, fait jaillir des arbres.',
    bolt: { name: 'Graine', cd: .5, speed: 26, life: 1, radius: .35, dmg: 4, kb: 2.6, scale: .05, up: .4 },
    spell: { name: 'Bosquet', cd: 10, range: 22, desc: 'Un arbre jaillit du sol et projette en l\'air. Éteint le feu, refait pousser l\'herbe.' },
  },
  explosion: {
    id: 'explosion', name: 'Explosion', color: '#ffb02e', desc: 'Lent mais dévastateur : détruit le décor.',
    bolt: { name: 'Charge', cd: .75, speed: 24, life: 1.1, radius: .35, dmg: 6, kb: 5, scale: .06, up: .5 },
    spell: { name: 'Explosion', cd: 12, range: 32, desc: 'Des runes s\'allument dans le ciel, puis tout saute : énorme souffle, décor détruit.' },
  },
  singularite: {
    id: 'singularite', name: 'Singularité', color: '#a46bff', desc: 'Attire. Les ennemis viennent à toi, puis tout s\'effondre.',
    bolt: { name: 'Orbe d\'attraction', cd: .65, speed: 28, life: 1, radius: .35, dmg: 5, kb: 0, scale: 0, up: 0 },
    spell: { name: 'Singularité', cd: 12, range: 26, desc: 'Un trou noir aspire tout autour de lui, puis explose.' },
  },
  tornade: {
    id: 'tornade', name: 'Tornade', color: '#5ce0c8', desc: 'Soulève et emporte. Sur le feu, devient une tornade de feu.',
    bolt: { name: 'Tourbillon', cd: .6, speed: 20, life: 1.2, radius: .45, dmg: 3, kb: 2, scale: .04, up: 1.6 },
    spell: { name: 'Tornade', cd: 11, range: 22, desc: 'Une tornade avance là où tu vises et emporte tout. Sur le feu, elle s\'enflamme.' },
  },
};

// ---------- réglages des grands sorts ----------
export const FLAME = { len: 9, cos: Math.cos(.5), life: 1400, tick: 200, dmg: 3, kb: 3.2, scale: .045 };
export const GEL = { radius: 6.5, delay: 650, dur: 10000, freeze: 1300, dmg: 6 };
export const GUST = { len: 11, cos: Math.cos(.55), dmg: 4, kb: 12, scale: .1, rocket: 13 };
export const GROVE = { delay: 450, radius: 1.8, lush: 5.5, up: 14, dmg: 8, life: 15000, treeR: 1.1, treeH: 6.5 };
export const BLAST = { delay: 1300, radius: 6.5, dmg: 20, kb: 12, scale: .14, fire: 4.5 };
export const HOLE = { delay: 500, life: 3400, pull: 11, accel: 26, crush: 5.5, dmg: 16, kb: 12, scale: .13, y: 2.6 };
export const TWISTER = { delay: 600, life: 7000, speed: 3.2, radius: 2.3, tick: 450, dmg: 4, fireDmg: 7 };
export const STATUS = { frozen: 1300, rooted: 750, slow: 1400, burn: 1500 };
/** Rayon d'éclaboussure des sorts de base à l'impact. */
export const SPLASH: Record<ElemId, number> = { feu: 1.6, givre: 1.3, vent: 1.4, croissance: 1.3, explosion: 2.8, singularite: 2.6, tornade: 1.5 };

import type { Solid } from './island';
/** Le tronc d'un arbre du Bosquet est un obstacle tant qu'il existe. */
export const treeSolid = (e: Ent): Solid => ({ k: 'c', x: e.x, z: e.z, r: .55, base: e.y - 1, top: e.y + GROVE.treeH, tag: 'arbre' });

/** Un « objet » persistant de sort : tornade, trou noir, arbre, souffle de flammes. */
export type EntKind = 'tornado' | 'hole' | 'tree' | 'flame';
export interface Ent {
  id: number; k: EntKind; owner: string; x: number; y: number; z: number; dx: number; dz: number;
  /** ms (horloge locale) où l'objet est apparu, et sa durée de vie */
  t0: number; life: number; fire?: boolean;
}
/** Position de l'objet à l'instant `now` (la tornade avance tout droit). */
export function entPos(e: Ent, now: number) {
  if (e.k !== 'tornado') return { x: e.x, y: e.y, z: e.z };
  const s = Math.max(0, now - e.t0) / 1000 * TWISTER.speed;
  return { x: e.x + e.dx * s, y: e.y, z: e.z + e.dz * s };
}
