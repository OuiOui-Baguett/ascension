// Messages échangés entre la page et le serveur.
import type { ElemId, Ent } from './elements';
import type { HeroId } from './heroes';
import type { MapId } from './island';
export type { MapId };
export const MAX_PLAYERS = 8;
export const TICK_MS = 33;

/** ffa : chacun pour soi · duo : équipes de 2 · coop : tous les humains contre les bots */
export type Mode = 'ffa' | 'duo' | 'coop';
/** maxPct : au-delà de cette jauge, le mage est K.O. sur place (0 = jamais) — sur l'île.
 *  map : l'île (éjection) ou la cité (élimination, points de vie) ; bots : niveau des bots */
export interface Settings { lives: number; mode: Mode; maxPct: number; map: MapId; bots: BotLevel }
export type BotLevel = 'normal' | 'facile';
/** Sur la cité on s'élimine aux points de vie ; sur l'île on s'éjecte. */
export const isKill = (map: MapId) => map === 'cite';
export const MAX_PCT_CHOICES = [0, 100, 150, 200, 300];
export type Cast = 'bolt' | 'spell';
export interface PlayerInfo { id: string; name: string; color: number; bot: boolean; host: boolean; team: number; el: [ElemId, ElemId]; hero: HeroId }
/** Répartition des équipes : les humains d'abord, pour que les potes jouent ensemble. */
export function teamsFor(players: { bot: unknown }[], mode: Mode): number[] {
  if (mode === 'ffa') return players.map((_, i) => i);
  if (mode === 'coop') return players.map(p => p.bot ? 1 : 0);
  const order = players.map((p, i) => ({ p, i })).sort((a, b) => (a.p.bot ? 1 : 0) - (b.p.bot ? 1 : 0) || a.i - b.i);
  const t: number[] = []; order.forEach(({ i }, k) => { t[i] = Math.floor(k / 2); }); return t;
}

export type ClientMsg =
  | { t: 'hello'; token?: string; name: string }
  | { t: 'name'; name: string }
  | { t: 'create' }
  | { t: 'join'; code: string }
  | { t: 'leave' }
  | { t: 'bot'; add: boolean }
  | { t: 'settings'; lives?: number; mode?: Mode; maxPct?: number; map?: MapId; bots?: BotLevel }
  | { t: 'hero'; h: HeroId }
  | { t: 'start' }
  | { t: 'elems'; e: ElemId[] }
  /** position de son propre corps (la page fait sa physique) ; st : bits d'état (voir SnapRow) */
  | { t: 'in'; x: number; y: number; z: number; yaw: number; pitch: number; st: number }
  /** un sort : élément, origine, direction de visée, numéro (pour relier le projectile prévu dans la page) */
  | { t: 'atk'; k: Cast; e: ElemId; x: number; y: number; z: number; yaw: number; pitch: number; s: number }
  | { t: 'fell' }
  | { t: 'ping'; c: number };

/** [id, x, y, z, yaw, pitch, état] — bits : 1 au sol, 2 ruée, 4 vol, 8 bouclier, 16 hors jeu, 32 en feu, 64 gelé/enraciné, 128 2e élément en main */
export type SnapRow = [string, number, number, number, number, number, number];
export const S = { ground: 1, dash: 2, stun: 4, shield: 8, out: 16, burn: 32, root: 64, slot: 128 } as const;

export type ServerMsg =
  | { t: 'welcome'; id: string; token: string }
  | { t: 'lobby'; code: string; players: PlayerInfo[]; settings: Settings; phase: 'lobby' | 'play' }
  | { t: 'start'; players: PlayerInfo[]; lives: number; map: MapId; maxPct: number; spawn: { x: number; y: number; z: number; yaw: number }; /** ms avant le top départ */ at: number }
  | { t: 'snap'; p: SnapRow[] }
  | { t: 'stats'; s: [string, number, number][] }    // [id, jauge % (ou dégâts reçus en élimination), vies]
  | { t: 'atk'; id: string; k: Cast; e: ElemId }       // pour animer les autres
  | { t: 'proj'; pid: number; owner: string; e: ElemId; s: number; x: number; y: number; z: number; dx: number; dy: number; dz: number }
  | { t: 'boom'; pid: number; e: ElemId; x: number; y: number; z: number }
  /** annonce d'un grand sort : cercle de runes au point visé, ms avant l'effet */
  | { t: 'cast'; e: ElemId; id: string; x: number; y: number; z: number; r: number; ms: number; a: number }
  /** effet instantané d'un grand sort (gel, souffle, explosion, bosquet, effondrement du trou noir…) */
  | { t: 'fx'; e: ElemId; k: string; id: string; x: number; y: number; z: number; r: number; a: number }
  /** objet persistant ; age = ms écoulées depuis son apparition (négatif s'il n'est pas encore né) */
  | { t: 'ent'; e: Ent; age: number }
  | { t: 'entEnd'; id: number }
  /** l'île vivante : [case, état, …] ; full = repartir de zéro */
  | { t: 'grid'; c: number[]; full?: boolean }
  /** décor détruit : indices dans SOLIDS ; full = liste complète */
  | { t: 'brk'; i: number[]; full?: boolean }
  | { t: 'hit'; id: string; by: string; e: ElemId; pct: number; ix: number; iy: number; iz: number; stun: number; x: number; y: number; z: number; big: boolean;
      /** add : s'ajoute à la vitesse au lieu de la remplacer ; st/dur : effet (root, slow) */ add?: boolean; st?: 'root' | 'slow'; dur?: number }
  | { t: 'ko'; id: string; by: string | null; lives: number; x: number; z: number; why?: 'pct' | 'hp' }
  | { t: 'spawn'; id: string; x: number; y: number; z: number; yaw: number }
  | { t: 'end'; winner: string | null; winners: string[]; ranking: string[] }
  | { t: 'error'; msg: string }
  | { t: 'pong'; c: number };
