// ============================================================
// Le serveur de jeu : salons par code, manches, éléments, sorts, île vivante, bots.
// Tourne sur Node (en ligne) ou dans la page (version d'aperçu, avec des bots).
// Chaque joueur fait sa propre physique ; le serveur décide des touches, des vies,
// de la propagation du feu, de la glace et du décor détruit.
// ============================================================
import type { ClientMsg, ServerMsg, PlayerInfo, Settings, SnapRow, Cast } from './protocol';
import { MAX_PLAYERS, TICK_MS, teamsFor, S, MAX_PCT_CHOICES, isKill } from './protocol';
import { SPAWNS, SOLIDS, DYN, DEPS, SURF, segBlocked, terrainH, groundAt, DROWN_Y, nearestLand, solidAt, solidIndexAt, setMap, type Solid } from './island';
import { HEROES, HERO_IDS, isHero, type HeroId } from './heroes';
import { MOVE, RESPAWN_MS, SHIELD_MS, newBody, stepBody, applyFields, knock, stunFor, type Body } from './fight';
import { ELEMS, ELEM_IDS, FLAME, GEL, GUST, GROVE, BLAST, HOLE, TWISTER, STATUS, SPLASH, entPos, treeSolid, type ElemId, type Ent } from './elements';
import { Grid } from './grid';

export interface Conn { send(m: ServerMsg): void }
interface Bot { body: Body; think: number; strafe: number; spellAt: number; err: number; stuck: number }
interface Player {
  id: string; token: string; name: string; conn: Conn | null; bot: Bot | null; color: number; team: number; el: [ElemId, ElemId]; hero: HeroId; room: Room | null; goneAt: number;
  x: number; y: number; z: number; yaw: number; pitch: number; st: number; vx: number; vz: number; t: number; slot: number;
  pct: number; lives: number; alive: boolean; out: boolean; respawnAt: number; shield: number;
  lastBy: string | null; lastAt: number; cd: Record<string, number>; rootUntil: number; burnUntil: number; koPct?: boolean;
}
interface Proj { pid: number; owner: string; e: ElemId; s: number; x: number; y: number; z: number; dx: number; dy: number; dz: number; until: number; si?: number }
interface Pending { at: number; e: ElemId; owner: string; x: number; y: number; z: number }
interface Room {
  code: string; players: Player[]; phase: 'lobby' | 'play'; settings: Settings; startAt: number; out: string[];
  projs: Proj[]; pid: number; pending: Pending[];
  grid: Grid; ents: Map<number, Ent>; tickAt: Map<number, number>; trees: Map<number, Solid>; broken: Set<number>; burnAcc: number;
  /** dégâts encaissés par le décor (indice dans SOLIDS) */
  dmg: Map<number, number>;
}
interface HitOpt { up?: number; iy?: number; add?: boolean; st?: 'root' | 'slow'; dur?: number; burn?: number }

const BOT_NAMES = ['Coco', 'Mangue', 'Tiki', 'Corail', 'Moussaillon', 'Bernique', 'Requin', 'Pagaie'];
/** Solidité du décor : un bloc de mur encaisse quelques sorts avant de céder. */
const SOLID_HP: Record<string, number> = { bat: 95, mur: 42, toit: 55, linteau: 50, fontaine: 40, maison: 80, tour: 110, moulin: 80, cabane: 50, arbre: 30, sapin: 30, caisse: 6, caisse2: 10, tonneau: 6, etal: 14, chariot: 18, barriere: 8, muret: 28, colonne: 26, arche: 30, coffre: 10, tente: 12, puits: 26, epave: 30 };
/** Dégâts d'un sort de base au décor qu'il touche. */
const STRUCT: Record<ElemId, number> = { explosion: 60, feu: 12, givre: 8, vent: 6, croissance: 8, singularite: 12, tornade: 8 };
/** Les bots « faciles » : visent moins bien, tirent moins, réagissent plus lentement. */
const LEVEL = { normal: { think: 1, err: 1, lead: .8, fire: .3, spell: 1, recover: -.06, want: 9 }, facile: { think: 1.6, err: 2.6, lead: .3, fire: .13, spell: 1.8, recover: .06, want: 11 } };
const rid = () => Math.random().toString(36).slice(2, 10);
const fwd = (yaw: number, pitch: number) => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });
const r2 = (v: number) => Math.round(v * 100) / 100;
const solidCenter = (s: Solid) => s.k === 'c' ? { x: s.x, z: s.z, r: s.r } : { x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2, r: Math.hypot(s.x1 - s.x0, s.z1 - s.z0) / 2 };
const isElem = (e: unknown): e is ElemId => ELEM_IDS.includes(e as ElemId);

/** Le point visé : là où la visée touche le sol, un obstacle ou la surface de la mer (au plus loin `max`). */
function target(ex: number, ey: number, ez: number, dx: number, dy: number, dz: number, max: number) {
  let x = ex, y = ey, z = ez;
  for (let t = .3; t <= max; t += .3) {
    x = ex + dx * t; y = ey + dy * t; z = ez + dz * t;
    if (y < .05 || solidAt(x, y, z)) break;
  }
  return { x, y: Math.max(0, groundAt(x, z, y + .5, 1)), z };
}

export class Core {
  rooms = new Map<string, Room>();
  private byToken = new Map<string, Player>();
  private timer: ReturnType<typeof setInterval>;
  constructor() { this.timer = setInterval(() => this.tick(), TICK_MS); }
  stop() { clearInterval(this.timer); }

  open(conn: Conn) {
    let me: Player | null = null;
    return {
      message: (m: ClientMsg) => {
        if (m.t === 'hello') { me = this.hello(conn, m.token, m.name); return; }
        if (m.t === 'ping') { conn.send({ t: 'pong', c: m.c }); return; }
        if (me) this.handle(me, m);
      },
      close: () => { if (me && me.conn === conn) { me.conn = null; me.goneAt = Date.now(); } },
    };
  }

  private hello(conn: Conn, token: string | undefined, name: string) {
    let p = token ? this.byToken.get(token) : undefined;
    if (!p) { p = this.mk(String(name || 'Anonyme').slice(0, 16), null); this.byToken.set(p.token, p); }
    p.conn = conn; p.goneAt = 0;
    conn.send({ t: 'welcome', id: p.id, token: p.token });
    const r = p.room;
    if (r) {
      this.lobby(r);
      if (r.phase === 'play') {
        const now = Date.now();
        conn.send({ t: 'start', players: this.infos(r), lives: r.settings.lives, map: r.settings.map, maxPct: r.settings.maxPct, spawn: { x: p.x, y: p.y + .1, z: p.z, yaw: p.yaw }, at: Math.max(0, r.startAt - now) });
        conn.send({ t: 'grid', c: r.grid.all(), full: true });
        conn.send({ t: 'brk', i: [...r.broken], full: true });
        for (const e of r.ents.values()) conn.send({ t: 'ent', e, age: now - e.t0 });
        this.stats(r);
      }
    }
    return p;
  }
  private mk(name: string, bot: Bot | null): Player {
    return {
      id: rid(), token: rid() + rid(), name, conn: null, bot, color: 0, team: 0, el: ['feu', 'givre'], hero: 'bastion', room: null, goneAt: 0,
      x: 0, y: 1, z: 0, yaw: 0, pitch: 0, st: 0, vx: 0, vz: 0, t: 0, slot: 0, pct: 0, lives: 3, alive: true, out: false, respawnAt: 0, shield: 0,
      lastBy: null, lastAt: 0, cd: {}, rootUntil: 0, burnUntil: 0,
    };
  }

  private handle(me: Player, m: ClientMsg) {
    const r = me.room, now = Date.now();
    switch (m.t) {
      case 'name': me.name = String(m.name || '').slice(0, 16) || me.name; if (r) this.lobby(r); return;
      case 'create': {
        this.leave(me);
        let code = '';
        do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join(''); while (this.rooms.has(code));
        const room: Room = {
          code, players: [], phase: 'lobby', settings: { lives: 3, mode: 'ffa', maxPct: 150, map: 'ile', bots: 'normal' }, startAt: 0, out: [], projs: [], pid: 0, pending: [],
          grid: new Grid(), ents: new Map(), tickAt: new Map(), trees: new Map(), broken: new Set(), burnAcc: 0, dmg: new Map(),
        };
        this.rooms.set(code, room); this.addTo(room, me); return;
      }
      case 'join': {
        const room = this.rooms.get(String(m.code || '').toUpperCase().trim());
        if (!room) return this.err(me, 'Aucune partie avec ce code.');
        if (room === r) return;
        if (room.phase !== 'lobby') return this.err(me, 'La manche a déjà commencé : attends la suivante.');
        if (room.players.length >= MAX_PLAYERS) return this.err(me, 'La partie est pleine (8 joueurs).');
        this.leave(me); this.addTo(room, me); return;
      }
      case 'leave': this.leave(me); return;
      case 'elems':
        if (Array.isArray(m.e) && m.e.length === 2 && isElem(m.e[0]) && isElem(m.e[1]) && m.e[0] !== m.e[1] && (!r || r.phase === 'lobby')) {
          me.el = [m.e[0], m.e[1]]; if (r) this.lobby(r);
        }
        return;
      case 'hero':
        if (isHero(m.h) && (!r || r.phase === 'lobby')) { me.hero = m.h; if (r) this.lobby(r); }
        return;
    }
    if (!r) return;
    const host = r.players.find(p => !p.bot) === me;
    switch (m.t) {
      case 'bot':
        if (!host || r.phase !== 'lobby') return;
        if (m.add) {
          if (r.players.length < MAX_PLAYERS) {
            const b = this.mk(BOT_NAMES.find(n => !r.players.some(p => p.name === n)) ?? 'Bot', { body: newBody(0, 1, 0), think: 0, strafe: 1, spellAt: 0, err: 0, stuck: 0 });
            const k = r.players.filter(p => p.bot).length;
            b.el = [ELEM_IDS[(k * 2) % 7], ELEM_IDS[(k * 2 + 3) % 7]];
            b.hero = HERO_IDS[(k * 3 + 1 + Math.floor(Math.random() * 2)) % HERO_IDS.length];
            this.addTo(r, b);
          }
        } else { const b = [...r.players].reverse().find(p => p.bot); if (b) { r.players.splice(r.players.indexOf(b), 1); this.lobby(r); } }
        return;
      case 'settings':
        if (!host || r.phase !== 'lobby') return;
        if (m.lives !== undefined) r.settings.lives = Math.max(1, Math.min(5, Math.round(m.lives) || 3));
        if (m.mode === 'ffa' || m.mode === 'duo' || m.mode === 'coop') r.settings.mode = m.mode;
        if (m.maxPct !== undefined && MAX_PCT_CHOICES.includes(m.maxPct)) r.settings.maxPct = m.maxPct;
        if (m.map === 'ile' || m.map === 'cite') r.settings.map = m.map;
        if (m.bots === 'normal' || m.bots === 'facile') r.settings.bots = m.bots;
        this.lobby(r); return;
      case 'start': if (host && r.phase === 'lobby') this.start(r); return;
      case 'in':
        if (r.phase !== 'play' || !me.alive || me.out) return;
        if (![m.x, m.y, m.z, m.yaw, m.pitch].every(Number.isFinite)) return;
        if (me.t) { const dt = Math.max(.02, (now - me.t) / 1000); me.vx = me.vx * .6 + (m.x - me.x) / dt * .4; me.vz = me.vz * .6 + (m.z - me.z) / dt * .4; }
        me.x = m.x; me.y = m.y; me.z = m.z; me.yaw = m.yaw; me.pitch = m.pitch; me.st = m.st | 0; me.t = now; me.slot = m.st & S.slot ? 1 : 0;
        if (me.y < DROWN_Y - .3) this.ko(r, me, now);
        return;
      case 'atk': if (r.phase === 'play' && (m.k === 'bolt' || m.k === 'spell') && isElem(m.e)) { this.use(r); this.cast(r, me, m.k, m.e, m.x, m.y, m.z, m.yaw, m.pitch, m.s, now); } return;
      case 'fell': if (r.phase === 'play' && me.alive) this.ko(r, me, now); return;
    }
  }

  private addTo(r: Room, p: Player) {
    const used = new Set(r.players.map(q => q.color));
    p.color = [0, 1, 2, 3, 4, 5, 6, 7].find(c => !used.has(c)) ?? 0;
    p.room = r; r.players.push(p); this.lobby(r);
  }
  private leave(p: Player) {
    const r = p.room; if (!r) return;
    r.players.splice(r.players.indexOf(p), 1); p.room = null;
    if (!r.players.some(q => !q.bot)) { this.clearRoom(r); this.rooms.delete(r.code); return; }
    if (r.phase === 'play') this.checkEnd(r);
    this.lobby(r);
  }
  private infos(r: Room): PlayerInfo[] {
    const host = r.players.find(p => !p.bot), teams = r.phase === 'play' ? r.players.map(p => p.team) : teamsFor(r.players, r.settings.mode);
    return r.players.map((p, i) => ({ id: p.id, name: p.name, color: p.color, bot: !!p.bot, host: p === host, team: teams[i], el: p.el, hero: p.hero }));
  }
  private lobby(r: Room) { this.all(r, { t: 'lobby', code: r.code, players: this.infos(r), settings: r.settings, phase: r.phase }); }
  private stats(r: Room) { this.all(r, { t: 'stats', s: r.players.map(p => [p.id, Math.round(p.pct), p.lives]) }); }
  private all(r: Room, m: ServerMsg) { for (const p of r.players) p.conn?.send(m); }
  private err(p: Player, msg: string) { p.conn?.send({ t: 'error', msg }); }
  private clearRoom(r: Room) {
    r.projs = []; r.pending = []; r.ents.clear(); r.tickAt.clear(); r.trees.clear(); r.broken.clear(); r.dmg.clear(); r.grid.reset(); r.grid.changed.clear();
  }
  /** L'île est partagée par tous les salons dans le code : avant de toucher à la physique, on charge la carte et l'état du salon traité. */
  private use(r: Room) {
    setMap(r.settings.map);
    DYN.splice(0, DYN.length, ...r.trees.values());
    SOLIDS.forEach((s, i) => { if (s.brk) s.gone = r.broken.has(i); });
    SURF.ice = (x, z) => r.grid.iceAt(x, z);
    SURF.slip = (x, z) => r.grid.slipAt(x, z);
  }

  // ---------- la manche ----------
  private start(r: Room) {
    if (r.players.length < 2) return this.err(r.players.find(p => !p.bot)!, 'Il faut au moins 2 mages : ajoute un bot ou invite un pote.');
    const now = Date.now();
    const teams = teamsFor(r.players, r.settings.mode);
    if (new Set(teams).size < 2) return this.err(r.players.find(p => !p.bot)!, r.settings.mode === 'coop' ? 'En « potes contre bots », ajoute au moins un bot.' : 'Il faut au moins 2 équipes.');
    r.players.forEach((p, i) => { p.team = teams[i]; });
    this.clearRoom(r); this.use(r); r.grid.rebase();
    r.phase = 'play'; r.out = []; r.startAt = now + 3500;
    // les coéquipiers apparaissent côte à côte
    const order = [...SPAWNS].sort(() => Math.random() - .5), byTeam = [...r.players].sort((a, b) => a.team - b.team);
    r.players.forEach(p => {
      const s = order[byTeam.indexOf(p) % order.length];
      p.x = s.x; p.z = s.z; p.y = terrainH(s.x, s.z) + .05; p.yaw = Math.atan2(s.x, s.z); p.pitch = 0; p.t = 0; p.slot = 0;
      p.pct = 0; p.lives = r.settings.lives; p.alive = true; p.out = false; p.shield = 0; p.lastBy = null; p.cd = {}; p.rootUntil = 0; p.burnUntil = 0;
      for (const e of p.el) p.cd[e + ':spell'] = now + 3500 + 2500;
      if (p.bot) { p.bot.body = newBody(p.x, p.y, p.z); p.bot.spellAt = now + (5000 + Math.random() * 3000) * LEVEL[r.settings.bots].spell; p.bot.stuck = 0; }
    });
    const players = this.infos(r);
    for (const p of r.players) p.conn?.send({ t: 'start', players, lives: r.settings.lives, map: r.settings.map, maxPct: r.settings.maxPct, spawn: { x: p.x, y: p.y, z: p.z, yaw: p.yaw }, at: r.startAt - now });
    this.lobby(r); this.stats(r);
  }

  private enemies(r: Room, me: Player) { return r.players.filter(t => t !== me && t.team !== me.team && t.alive && !t.out); }
  private grounded(t: Player) { return t.bot ? t.bot.body.ground : !!(t.st & S.ground) || t.y - Math.max(0, terrainH(t.x, t.z)) < .4; }

  /** Lancer un sort : `bolt` (clic gauche) ou `spell` (clic droit), avec l'un de ses deux éléments. */
  private cast(r: Room, me: Player, k: Cast, e: ElemId, x: number, y: number, z: number, yaw: number, pitch: number, s: number, now: number) {
    if (!me.alive || me.out || now < r.startAt || !me.el.includes(e)) return;
    if (![x, y, z, yaw, pitch].every(Number.isFinite)) return;
    if (now < me.rootUntil) return;
    if (!me.bot && Math.hypot(x - me.x, z - me.z) < 3) { me.x = x; me.y = y; me.z = z; }
    me.yaw = yaw; me.pitch = pitch; me.slot = me.el.indexOf(e);
    const key = e + ':' + k, D = ELEMS[e];
    if (now < (me.cd[key] ?? 0)) return;
    me.cd[key] = now + (k === 'bolt' ? D.bolt.cd : D.spell.cd * HEROES[me.hero].cd) * 1000 - 60;
    const f = fwd(yaw, pitch), ex = me.x, ey = me.y + MOVE.eye, ez = me.z;
    const hl = Math.hypot(f.x, f.z) || 1, hx = f.x / hl, hz = f.z / hl;
    this.all(r, { t: 'atk', id: me.id, k, e });

    if (k === 'bolt') {
      const p: Proj = { pid: ++r.pid, owner: me.id, e, s, x: ex + f.x * .7, y: ey - .15 + f.y * .7, z: ez + f.z * .7, dx: f.x, dy: f.y, dz: f.z, until: now + D.bolt.life * 1000 };
      r.projs.push(p);
      this.all(r, { t: 'proj', pid: p.pid, owner: me.id, e, s, x: r2(p.x), y: r2(p.y), z: r2(p.z), dx: r2(p.dx), dy: r2(p.dy), dz: r2(p.dz) });
      return;
    }
    switch (e) {
      case 'feu': {   // souffle de flammes qui suit le lanceur
        this.addEnt(r, { id: ++r.pid, k: 'flame', owner: me.id, x: ex, y: ey, z: ez, dx: hx, dz: hz, t0: now, life: FLAME.life }, now);
        return;
      }
      case 'givre': {
        const t = target(ex, ey, ez, f.x, f.y, f.z, D.spell.range), near = Math.hypot(t.x - ex, t.y - ey, t.z - ez) < 4.5;
        const ms = near ? 120 : GEL.delay;    // geler la mer sous ses pieds quand on est éjecté : presque immédiat
        r.pending.push({ at: now + ms, e, owner: me.id, ...t });
        this.all(r, { t: 'cast', e, id: me.id, x: r2(t.x), y: r2(t.y), z: r2(t.z), r: GEL.radius, ms, a: r2(yaw) });
        return;
      }
      case 'vent': {
        this.all(r, { t: 'fx', e, k: 'gust', id: me.id, x: r2(ex), y: r2(ey), z: r2(ez), r: GUST.len, a: r2(yaw) });
        for (const t of this.enemies(r, me)) {
          if (now < t.shield) continue;
          const dx = t.x - ex, dy = (t.y + .9) - ey, dz = t.z - ez, d = Math.hypot(dx, dy, dz);
          if (d > GUST.len || (d > 1 && (dx * f.x + dy * f.y + dz * f.z) / d < GUST.cos)) continue;
          if (segBlocked(ex, ey, ez, t.x, t.y + .9, t.z)) continue;
          const l = Math.hypot(dx, dz) || 1;
          this.hit(r, t, me, e, GUST.dmg, GUST.kb * (1 - d / GUST.len * .4), GUST.scale, dx / l, dz / l, now, t.x, t.y + 1, t.z, { up: .45 });
        }
        // le vent attise le feu dans sa direction
        r.grid.wind = { x: hx, z: hz, until: now + 5000 };
        for (let d = 1; d <= GUST.len; d += 1) for (let w = -d * .5; w <= d * .5; w += 1) {
          const px = ex + hx * d - hz * w, pz = ez + hz * d + hx * w;
          if (r.grid.burningAt(px, pz)) r.grid.ignite(px + hx * 2.2, pz + hz * 2.2, .9);
        }
        // viser le sol : on s'envole (utile pour revenir sur l'île)
        if (pitch < -.55) this.push(r, me, -f.x * 8, GUST.rocket * Math.min(1, -f.y * 1.1), -f.z * 8, e);
        return;
      }
      case 'croissance': case 'explosion': {
        const t = target(ex, ey, ez, f.x, f.y, f.z, D.spell.range);
        const ms = e === 'croissance' ? GROVE.delay : BLAST.delay, rad = e === 'croissance' ? GROVE.radius : BLAST.radius;
        r.pending.push({ at: now + ms, e, owner: me.id, ...t });
        this.all(r, { t: 'cast', e, id: me.id, x: r2(t.x), y: r2(t.y), z: r2(t.z), r: rad, ms, a: r2(yaw) });
        return;
      }
      case 'singularite': {
        const t = target(ex, ey, ez, f.x, f.y, f.z, D.spell.range);
        const en: Ent = { id: ++r.pid, k: 'hole', owner: me.id, x: t.x, y: t.y + HOLE.y, z: t.z, dx: 0, dz: 0, t0: now + HOLE.delay, life: HOLE.life };
        this.all(r, { t: 'cast', e, id: me.id, x: r2(t.x), y: r2(t.y), z: r2(t.z), r: 2, ms: HOLE.delay, a: r2(yaw) });
        this.addEnt(r, en, now);
        return;
      }
      case 'tornade': {
        const t = target(ex, ey, ez, f.x, Math.min(f.y, -.25), f.z, 8);
        const en: Ent = { id: ++r.pid, k: 'tornado', owner: me.id, x: t.x, y: t.y, z: t.z, dx: hx, dz: hz, t0: now + TWISTER.delay, life: TWISTER.life };
        this.all(r, { t: 'cast', e, id: me.id, x: r2(t.x), y: r2(t.y), z: r2(t.z), r: TWISTER.radius, ms: TWISTER.delay, a: r2(yaw) });
        this.addEnt(r, en, now);
        return;
      }
    }
  }

  private addEnt(r: Room, e: Ent, now: number) {
    r.ents.set(e.id, e); r.tickAt.set(e.id, Math.max(now, e.t0));
    if (e.k === 'tree') { r.trees.set(e.id, treeSolid(e)); this.use(r); }
    this.all(r, { t: 'ent', e, age: now - e.t0 });
  }
  private endEnt(r: Room, id: number) {
    if (!r.ents.delete(id)) return;
    r.tickAt.delete(id);
    if (r.trees.delete(id)) this.use(r);
    this.all(r, { t: 'entEnd', id });
  }
  /** Le décor proche encaisse des dégâts (dmg) ou vole en éclats d'un coup (sans dmg). */
  private breakAt(r: Room, x: number, y: number, z: number, rad: number, dmg = Infinity) {
    const hitList: number[] = [];
    SOLIDS.forEach((s, i) => {
      if (!s.brk || r.broken.has(i) || y < s.base - rad || y > s.top + rad) return;
      const c = solidCenter(s);
      if (Math.hypot(c.x - x, c.z - z) < rad + c.r * .6) hitList.push(i);
    });
    if (dmg === Infinity) this.breakSolids(r, hitList);
    else this.breakSolids(r, hitList.filter(i => this.wear(r, i, dmg)));
  }
  /** Un sort touche un élément du décor : il s'abîme, puis cède. */
  private damageSolid(r: Room, i: number, dmg: number) { if (SOLIDS[i]?.brk && !r.broken.has(i) && this.wear(r, i, dmg)) this.breakSolids(r, [i]); }
  private wear(r: Room, i: number, dmg: number) {
    const d = (r.dmg.get(i) ?? 0) + dmg; r.dmg.set(i, d);
    return d >= (SOLID_HP[SOLIDS[i].tag] ?? 30);
  }
  /** Détruit des éléments du décor, et tout ce qui reposait dessus (étages, toits, linteaux, arches). */
  private breakSolids(r: Room, list: number[]) {
    const out: number[] = [], queue = [...list];
    const kill = (i: number) => { if (r.broken.has(i)) return; r.broken.add(i); SOLIDS[i].gone = true; out.push(i); queue.push(...DEPS[i]); };
    while (queue.length) {
      const i = queue.shift()!, s = SOLIDS[i];
      if (!s || r.broken.has(i)) continue;
      if (list.includes(i)) { kill(i); continue; }
      // un élément porté tombe quand assez de ses appuis ont cédé
      if (s.dep && s.dep.on.filter(j => r.broken.has(j)).length >= s.dep.need) kill(i);
    }
    // une arche tombe d'un bloc
    for (const i of [...out]) { const g = SOLIDS[i].grp; if (g) SOLIDS.forEach((o, j) => { if (o.grp === g && !r.broken.has(j)) { r.broken.add(j); o.gone = true; out.push(j); } }); }
    if (out.length) this.all(r, { t: 'brk', i: out });
  }

  /** Un coup qui porte : la jauge monte, puis on part en vol (d'autant plus loin que la jauge est haute). */
  private hit(r: Room, t: Player, by: Player, e: ElemId, dmg: number, base: number, scale: number, hx: number, hz: number, now: number, x: number, y: number, z: number, o: HitOpt = {}) {
    const kill = isKill(r.settings.map), H = HEROES[t.hero];
    t.pct = Math.min(999, t.pct + Math.round(dmg * HEROES[by.hero].dmg));
    // en élimination le recul ne grandit presque pas avec les dégâts : on se bat, on ne s'éjecte pas
    const kb = base > 0 ? (kill ? knock(base * .72, scale * .18, t.pct) : knock(base, scale, t.pct)) * H.kb : 0, stun = kb > 0 ? stunFor(kb) : 0;
    const ix = hx * kb, iz = hz * kb, iy = o.iy ?? (kb > 0 ? 2.5 + kb * (o.up ?? .45) : 0);
    t.lastBy = by.id; t.lastAt = now;
    if (o.burn) t.burnUntil = Math.max(t.burnUntil, now + o.burn);
    if (o.st === 'root') t.rootUntil = Math.max(t.rootUntil, now + (o.dur ?? 0));
    if (t.bot) {
      const b = t.bot.body;
      if (o.add) { b.vx += ix; b.vz += iz; } else if (kb > 0) { b.vx = ix; b.vz = iz; }
      if (iy) { b.vy = Math.max(b.vy, iy); b.ground = false; }
      if (stun) { b.stun = Math.max(b.stun, stun); b.dashT = 0; }
      if (o.st === 'root') b.root = Math.max(b.root, (o.dur ?? 0) / 1000);
      if (o.st === 'slow') b.slow = Math.max(b.slow, (o.dur ?? 0) / 1000);
    }
    this.overload(r, t, now);
    this.all(r, { t: 'hit', id: t.id, by: by.id, e, pct: Math.round(t.pct), ix: r2(ix), iy: r2(iy), iz: r2(iz), stun: r2(stun), x: r2(x), y: r2(y), z: r2(z), big: kb > 14, add: o.add, st: o.st, dur: o.dur });
    this.stats(r);
  }
  /** Impulsion sans dégâts (envol avec la Bourrasque). */
  private push(r: Room, t: Player, ix: number, iy: number, iz: number, e: ElemId) {
    if (t.bot) { const b = t.bot.body; b.vx += ix; b.vz += iz; b.vy = Math.max(b.vy, iy); b.ground = false; b.stun = Math.max(b.stun, .15); }
    else t.conn?.send({ t: 'hit', id: t.id, by: t.id, e, pct: Math.round(t.pct), ix: r2(ix), iy: r2(iy), iz: r2(iz), stun: .15, x: r2(t.x), y: r2(t.y), z: r2(t.z), big: false, add: true });
  }
  /** Dégâts continus (brûlure, tornade) : la jauge monte sans recul. */
  private hurt(t: Player, by: Player | null, dmg: number, now: number) {
    if (now < t.shield) return false;
    t.pct = Math.min(999, t.pct + dmg);
    if (by) { t.lastBy = by.id; t.lastAt = now; }
    if (t.room) this.overload(t.room, t, now);
    return true;
  }
  /** Jauge pleine : K.O. sur place, même sans tomber à l'eau. */
  private overload(r: Room, t: Player, now: number) {
    const max = isKill(r.settings.map) ? HEROES[t.hero].hp : r.settings.maxPct;
    if (max > 0 && t.pct >= max && t.alive && !t.out) t.koPct = true;
    void r; void now;
  }

  private ko(r: Room, p: Player, now: number, why?: 'pct' | 'hp') {
    if (!p.alive || p.out) return;
    p.alive = false; p.lives--;
    const by = p.lastBy && p.lastBy !== p.id && now - p.lastAt < 8000 ? p.lastBy : null;
    this.all(r, { t: 'ko', id: p.id, by, lives: p.lives, x: p.x, z: p.z, why });
    if (p.lives <= 0) { p.out = true; r.out.push(p.id); } else p.respawnAt = now + RESPAWN_MS;
    this.stats(r);
    this.checkEnd(r);
  }
  private checkEnd(r: Room) {
    const left = r.players.filter(p => !p.out);
    if (new Set(left.map(p => p.team)).size > 1) return;
    const winners = left.length ? r.players.filter(p => p.team === left[0].team).map(p => p.id) : [];
    const winner = left[0]?.id ?? null;
    const ranking = [...winners, ...[...r.out].reverse().filter(id => !winners.includes(id))].filter(id => r.players.some(p => p.id === id));
    r.phase = 'lobby'; this.clearRoom(r); this.use(r);
    this.all(r, { t: 'end', winner, winners, ranking });
    this.lobby(r);
  }
  private respawn(r: Room, p: Player, now: number) {
    let best = SPAWNS[0], bd = -1;
    for (const s of SPAWNS) {
      if (r.grid.burningAt(s.x, s.z)) continue;
      const d = Math.min(...r.players.filter(q => q !== p && q.alive && q.team !== p.team).map(q => Math.hypot(q.x - s.x, q.z - s.z)), 99);
      if (d > bd) { bd = d; best = s; }
    }
    p.alive = true; p.pct = 0; p.shield = now + SHIELD_MS; p.lastBy = null; p.rootUntil = 0; p.burnUntil = 0; p.koPct = false;
    p.x = best.x; p.z = best.z; p.y = terrainH(best.x, best.z) + 9; p.yaw = Math.atan2(best.x, best.z); p.t = 0;
    if (p.bot) p.bot.body = newBody(p.x, p.y, p.z);
    this.all(r, { t: 'spawn', id: p.id, x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(p.yaw) });
    this.stats(r);
  }

  // ---------- grands sorts à retardement (gel, bosquet, explosion) ----------
  private stepPending(r: Room, now: number) {
    for (const s of [...r.pending]) {
      if (now < s.at) continue;
      r.pending.splice(r.pending.indexOf(s), 1);
      const owner = r.players.find(p => p.id === s.owner);
      if (s.e === 'givre') {
        r.grid.freeze(s.x, s.z, GEL.radius, GEL.dur / 1000);
        this.all(r, { t: 'fx', e: s.e, k: 'gel', id: s.owner, x: r2(s.x), y: r2(s.y), z: r2(s.z), r: GEL.radius, a: 0 });
        if (owner) for (const t of this.enemies(r, owner)) {
          if (now < t.shield) continue;
          const d = Math.hypot(t.x - s.x, t.z - s.z), dy = t.y - s.y;
          if (d > GEL.radius || dy > 3 || dy < -2) continue;
          this.hit(r, t, owner, s.e, GEL.dmg, 0, 0, 0, 0, now, t.x, t.y + 1, t.z, { st: 'root', dur: GEL.freeze, iy: 0 });
        }
      } else if (s.e === 'croissance') {
        r.grid.grow(s.x, s.z, GROVE.lush);
        this.all(r, { t: 'fx', e: s.e, k: 'grove', id: s.owner, x: r2(s.x), y: r2(s.y), z: r2(s.z), r: GROVE.lush, a: 0 });
        if (owner) for (const t of this.enemies(r, owner)) {
          if (now < t.shield) continue;
          const dx = t.x - s.x, dz = t.z - s.z, d = Math.hypot(dx, dz), dy = t.y - s.y;
          if (d > GROVE.radius + .5 || dy > 2.5 || dy < -1) continue;
          this.hit(r, t, owner, s.e, GROVE.dmg, 2.5, .03, dx / (d || 1), dz / (d || 1), now, t.x, t.y + .4, t.z, { iy: GROVE.up + t.pct * .05 });
        }
        // l'arbre ne pousse que sur la terre ferme
        if (terrainH(s.x, s.z) > -.05) {
          const trees = [...r.ents.values()].filter(e => e.k === 'tree');
          if (trees.length >= 10) this.endEnt(r, trees[0].id);
          this.addEnt(r, { id: ++r.pid, k: 'tree', owner: s.owner, x: s.x, y: terrainH(s.x, s.z), z: s.z, dx: 0, dz: 0, t0: now, life: GROVE.life }, now);
        }
      } else if (s.e === 'explosion') {
        this.all(r, { t: 'fx', e: s.e, k: 'blast', id: s.owner, x: r2(s.x), y: r2(s.y), z: r2(s.z), r: BLAST.radius, a: 0 });
        this.breakAt(r, s.x, s.y + 1, s.z, BLAST.radius * .85);
        for (const en of [...r.ents.values()]) if (en.k === 'tree' && Math.hypot(en.x - s.x, en.z - s.z) < BLAST.radius) this.endEnt(r, en.id);
        r.grid.ignite(s.x, s.z, BLAST.fire);
        if (owner) for (const t of this.enemies(r, owner)) {
          if (now < t.shield) continue;
          const dx = t.x - s.x, dy = t.y + .9 - s.y, dz = t.z - s.z, d = Math.hypot(dx, dy, dz);
          if (d > BLAST.radius) continue;
          const k = 1 - d / BLAST.radius * .55, l = Math.hypot(dx, dz) || 1;
          this.hit(r, t, owner, s.e, Math.round(BLAST.dmg * k), BLAST.kb * k, BLAST.scale, dx / l, dz / l, now, t.x, t.y + .5, t.z, { up: .65 });
        }
      }
    }
  }

  // ---------- objets persistants : souffle de flammes, tornade, trou noir, arbres ----------
  private stepEnts(r: Room, now: number) {
    for (const e of [...r.ents.values()]) {
      if (now > e.t0 + e.life) {
        if (e.k === 'hole') this.collapse(r, e, now);
        this.endEnt(r, e.id); continue;
      }
      if (now < e.t0) continue;
      const owner = r.players.find(p => p.id === e.owner);
      if (e.k === 'flame') {
        if (!owner || !owner.alive) { this.endEnt(r, e.id); continue; }
        if (now < (r.tickAt.get(e.id) ?? 0)) continue;
        r.tickAt.set(e.id, now + FLAME.tick);
        const f = fwd(owner.yaw, owner.pitch), ex = owner.x, ey = owner.y + MOVE.eye - .2, ez = owner.z;
        const hl = Math.hypot(f.x, f.z) || 1;
        for (const t of this.enemies(r, owner)) {
          if (now < t.shield) continue;
          const dx = t.x - ex, dy = (t.y + .9) - ey, dz = t.z - ez, d = Math.hypot(dx, dy, dz);
          if (d > FLAME.len || (d > .8 && (dx * f.x + dy * f.y + dz * f.z) / d < FLAME.cos)) continue;
          if (segBlocked(ex, ey, ez, t.x, t.y + .9, t.z)) continue;
          this.hit(r, t, owner, 'feu', FLAME.dmg, FLAME.kb, FLAME.scale, f.x / hl, f.z / hl, now, t.x, t.y + 1, t.z, { up: .25, burn: STATUS.burn });
        }
        // les flammes lèchent le sol devant soi
        for (let d = 1.5; d <= FLAME.len; d += 1.5) {
          const px = ex + f.x * d, py = ey + f.y * d, pz = ez + f.z * d;
          if (py - Math.max(0, terrainH(px, pz)) < 2.2) r.grid.ignite(px, pz, .9);
        }
        for (const o of r.ents.values()) if (o.k === 'tornado' && !o.fire) {
          const p = entPos(o, now), dx = p.x - ex, dz = p.z - ez, d = Math.hypot(dx, dz);
          if (d < FLAME.len + 1 && (dx * f.x + dz * f.z) / (d || 1) > .7) this.ignite(r, o, now);
        }
      } else if (e.k === 'tornado') {
        const p = entPos(e, now);
        if (Math.hypot(p.x, p.z - 10) > 75) { this.endEnt(r, e.id); continue; }
        // sur l'herbe en feu, la tornade s'embrase ; enflammée, elle met le feu partout où elle passe
        if (!e.fire && (r.grid.burningAt(p.x, p.z) || r.grid.burningAt(p.x + 1, p.z) || r.grid.burningAt(p.x - 1, p.z) || r.grid.burningAt(p.x, p.z + 1) || r.grid.burningAt(p.x, p.z - 1))) this.ignite(r, e, now);
        if (e.fire) r.grid.ignite(p.x, p.z, 1.6);
        this.breakAt(r, p.x, p.y + 1.5, p.z, TWISTER.radius * .9, 1.4);
        if (now >= (r.tickAt.get(e.id) ?? 0)) {
          r.tickAt.set(e.id, now + TWISTER.tick);
          let dirty = false;
          for (const t of r.players) {
            if (!t.alive || t.out || (owner && t.team === owner.team && t !== owner) || t === owner) continue;
            if (Math.hypot(t.x - p.x, t.z - p.z) > TWISTER.radius * 1.4 || t.y > p.y + 20) continue;
            if (this.hurt(t, owner ?? null, e.fire ? TWISTER.fireDmg : TWISTER.dmg, now)) { dirty = true; if (e.fire) t.burnUntil = now + STATUS.burn; }
          }
          if (dirty) this.stats(r);
        }
      } else if (e.k === 'hole') {
        if (now >= (r.tickAt.get(e.id) ?? 0)) {
          r.tickAt.set(e.id, now + 300);
          this.breakAt(r, e.x, e.y, e.z, 3.5, 20);
          for (const o of [...r.ents.values()]) if (o.k === 'tree' && Math.hypot(o.x - e.x, o.z - e.z) < 4) this.endEnt(r, o.id);
        }
      }
    }
  }
  private ignite(r: Room, e: Ent, now: number) { e.fire = true; this.all(r, { t: 'ent', e, age: now - e.t0 }); }
  /** Fin du trou noir : tout ce qu'il a aspiré est violemment projeté. */
  private collapse(r: Room, e: Ent, now: number) {
    this.all(r, { t: 'fx', e: 'singularite', k: 'crush', id: e.owner, x: r2(e.x), y: r2(e.y), z: r2(e.z), r: HOLE.crush, a: 0 });
    const owner = r.players.find(p => p.id === e.owner); if (!owner) return;
    for (const t of this.enemies(r, owner)) {
      if (now < t.shield) continue;
      const dx = t.x - e.x, dy = t.y + .9 - e.y, dz = t.z - e.z, d = Math.hypot(dx, dy, dz);
      if (d > HOLE.crush) continue;
      let l = Math.hypot(dx, dz); let hx = dx / (l || 1), hz = dz / (l || 1);
      if (l < .3) { const a = Math.random() * 6.28; hx = Math.cos(a); hz = Math.sin(a); l = 1; }
      this.hit(r, t, owner, 'singularite', HOLE.dmg, HOLE.kb, HOLE.scale, hx, hz, now, t.x, t.y + .9, t.z, { up: .6 });
    }
  }

  // ---------- sorts de base (projectiles) ----------
  private stepProjs(r: Room, now: number, dt: number) {
    for (const p of [...r.projs]) {
      let boom = now > p.until, hitT: Player | null = null;
      const owner = r.players.find(q => q.id === p.owner), B = ELEMS[p.e].bolt;
      const n = 4, step = B.speed * dt / n;
      for (let i = 0; i < n && !boom; i++) {
        p.x += p.dx * step; p.y += p.dy * step; p.z += p.dz * step;
        if (p.y < .02 || solidAt(p.x, p.y, p.z)) { p.si = solidIndexAt(p.x, p.y, p.z); p.y = Math.max(p.y, .02); boom = true; break; }
        for (const t of r.players) {
          if (t.id === p.owner || (owner && t.team === owner.team) || !t.alive || t.out) continue;
          const cy = Math.max(t.y + .3, Math.min(t.y + 1.5, p.y));
          if (Math.hypot(p.x - t.x, p.y - cy, p.z - t.z) < B.radius + MOVE.radius) { boom = true; hitT = t; break; }
        }
      }
      if (!boom) continue;
      r.projs.splice(r.projs.indexOf(p), 1);
      this.all(r, { t: 'boom', pid: p.pid, e: p.e, x: r2(p.x), y: r2(p.y), z: r2(p.z) });
      this.impact(r, p, owner, hitT, now);
    }
  }
  private impact(r: Room, p: Proj, owner: Player | undefined, hitT: Player | null, now: number) {
    const e = p.e, B = ELEMS[e].bolt, rad = SPLASH[e];
    // l'île réagit au point d'impact
    const nearGround = p.y - Math.max(0, terrainH(p.x, p.z)) < 1.6;
    if (nearGround) {
      if (e === 'feu') r.grid.ignite(p.x, p.z, 1.1);
      else if (e === 'givre') r.grid.freeze(p.x, p.z, 1.5, 6);
      else if (e === 'croissance') r.grid.grow(p.x, p.z, 1.6);
      else if (e === 'explosion') r.grid.ignite(p.x, p.z, .8);
      else if (e === 'vent' && r.grid.burningAt(p.x, p.z)) r.grid.ignite(p.x + p.dx * 2, p.z + p.dz * 2, 1.2);
    }
    if (e === 'explosion') this.breakAt(r, p.x, p.y, p.z, 1.8, 40 * (owner ? HEROES[owner.hero].demo : 1));
    if (p.si !== undefined && p.si >= 0) this.damageSolid(r, p.si, STRUCT[e] * (owner ? HEROES[owner.hero].demo : 1));
    if (e === 'feu') for (const o of r.ents.values()) if (o.k === 'tornado' && !o.fire && now >= o.t0) {
      const q = entPos(o, now); if (Math.hypot(q.x - p.x, q.z - p.z) < TWISTER.radius * 1.5) this.ignite(r, o, now);
    }
    if (!owner) return;
    for (const t of this.enemies(r, owner)) {
      if (now < t.shield) continue;
      const d = t === hitT ? 0 : Math.hypot(t.x - p.x, (t.y + .9) - p.y, t.z - p.z);
      if (d > rad) continue;
      let hx = t.x - p.x, hz = t.z - p.z, hl = Math.hypot(hx, hz);
      if (hl < .2 || t === hitT) { hx = p.dx; hz = p.dz; hl = Math.hypot(hx, hz) || 1; }
      hx /= hl; hz /= hl;
      const fall = e === 'explosion' ? 1 - d / rad * .5 : 1;
      if (e === 'singularite') {
        // l'orbe ramène vers le lanceur
        const ax = owner.x - t.x, az = owner.z - t.z, al = Math.hypot(ax, az) || 1;
        this.hit(r, t, owner, e, B.dmg, 6, .035, ax / al, az / al, now, p.x, p.y, p.z, { up: .3 });
        continue;
      }
      const o: HitOpt = { up: B.up };
      if (e === 'feu') o.burn = STATUS.burn;
      if (e === 'givre') { o.st = 'slow'; o.dur = STATUS.slow; }
      if (e === 'croissance') { o.st = 'root'; o.dur = STATUS.rooted; }
      this.hit(r, t, owner, e, Math.round(B.dmg * fall), B.kb * fall, B.scale, hx, hz, now, p.x, p.y, p.z, o);
    }
  }

  // ---------- les bots ----------
  private brain(r: Room, p: Player, now: number, dt: number) {
    const B = p.bot!, b = B.body, L = LEVEL[r.settings.bots], H = HEROES[p.hero];
    let tgt: Player | null = null, td = 1e9;
    for (const q of this.enemies(r, p)) { const d = Math.hypot(q.x - b.x, q.z - b.z); if (d < td) { td = d; tgt = q; } }
    let mx = 0, mz = 0, jump = false, dash = false;
    const go = now >= r.startAt;
    const ready = (e: ElemId, k: Cast) => now >= (p.cd[e + ':' + k] ?? 0);
    const eye = b.y + MOVE.eye;
    const shoot = (k: Cast, e: ElemId, yaw: number, pitch: number) => { p.x = b.x; p.y = b.y; p.z = b.z; this.cast(r, p, k, e, b.x, b.y, b.z, yaw, pitch, 0, now); };
    if (tgt && go) {
      const dx = tgt.x - b.x, dz = tgt.z - b.z, l = Math.hypot(dx, dz) || 1;
      if (now > B.think) { B.think = now + (600 + Math.random() * 900) * L.think; B.strafe = Math.random() < .5 ? -1 : 1; B.err = (Math.random() - .5) * .25 * L.err; }
      const want = L.want;
      if (td > want + 3) { mx = dx / l; mz = dz / l; }
      else if (td < want - 4) { mx = -dx / l * .8 - dz / l * B.strafe * .5; mz = -dz / l * .8 + dx / l * B.strafe * .5; }
      else { mx = -dz / l * B.strafe * .7; mz = dx / l * B.strafe * .7; }
      const clear = !segBlocked(b.x, eye, b.z, tgt.x, tgt.y + 1, tgt.z);
      // un des deux éléments, au hasard selon ce qui est prêt
      const e = p.el[(now / 4000 | 0) % 2 ? 1 : 0], D = ELEMS[e];
      const lead = td / D.bolt.speed;
      const ax = tgt.x + tgt.vx * lead * L.lead - b.x, az = tgt.z + tgt.vz * lead * L.lead - b.z, al = Math.hypot(ax, az) || 1;
      const yaw = Math.atan2(-ax, -az) + B.err * .25;
      p.yaw = yaw; p.pitch = Math.atan2((tgt.y + .9) - eye, al);
      p.slot = p.el.indexOf(e);
      if (tgt.y > b.y + .8 && td < 5 && b.ground) jump = true;
      if (b.ground && Math.random() < .006) jump = true;
      if (td < 26 && clear && ready(e, 'bolt') && Math.random() < L.fire) shoot('bolt', e, p.yaw, p.pitch);
      // grand sort : selon l'élément et la distance
      if (now > B.spellAt) for (const s of p.el) {
        if (!ready(s, 'spell')) continue;
        const feet = Math.atan2(tgt.y - eye, td), y0 = Math.atan2(-dx, -dz);
        let ok = false, pitch = feet;
        switch (s) {
          case 'feu': ok = td < 7 && clear; pitch = Math.atan2(tgt.y + .6 - eye, td); break;
          case 'givre': ok = td < 17 && clear; break;
          case 'vent': ok = td < 7.5 && clear; pitch = Math.atan2(tgt.y + .9 - eye, td); break;
          case 'croissance': ok = td < 15 && clear && this.grounded(tgt); break;
          case 'explosion': ok = td < 22; break;
          case 'singularite': ok = td < 17 && clear; break;
          case 'tornade': ok = td < 14 && clear; pitch = -.4; break;
        }
        if (ok) { shoot('spell', s, y0 + B.err * .2, pitch); B.spellAt = now + (2500 + Math.random() * 3500) * L.spell; break; }
      }
    }
    // ne pas se jeter à l'eau ni rester dans le feu ; et si on a été éjecté, essayer de revenir
    const land = nearestLand(b.x, b.z);
    const ax2 = b.x + mx * 2.2, az2 = b.z + mz * 2.2;
    const ahead = terrainH(ax2, az2), onBridge = solidAt(ax2, .7, az2) || r.grid.iceAt(ax2, az2);
    if (land.edge > .72 || (ahead < .2 && !onBridge)) {
      const cx = land.x - b.x, cz = land.z - b.z, cl = Math.hypot(cx, cz) || 1, w = Math.min(1, Math.max(.4, (land.edge - .72) * 6));
      mx = mx * (1 - w) + cx / cl * w; mz = mz * (1 - w) + cz / cl * w;
    }
    if (r.grid.burningAt(b.x, b.z)) {
      let best = 0, bs = -1;
      for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283, px = b.x + Math.cos(a) * 2.5, pz = b.z + Math.sin(a) * 2.5, sc = (r.grid.burningAt(px, pz) ? 0 : 2) + (terrainH(px, pz) > .2 ? 1 : 0) + Math.random() * .5; if (sc > bs) { bs = sc; best = a; } }
      mx = Math.cos(best); mz = Math.sin(best);
    }
    if (!b.ground && b.stun < .1 && land.edge > .95 && go) {
      const cx = land.x - b.x, cz = land.z - b.z, back = Math.atan2(cx, cz);   // yaw tourné dos à la terre
      if (p.el.includes('givre') && ready('givre', 'spell') && b.vy < 0 && b.y < 2.5 && b.y > -.3) shoot('spell', 'givre', 0, -1.55);
      else if (p.el.includes('vent') && ready('vent', 'spell') && b.vy < 0) shoot('spell', 'vent', back, -1);
      else if (B.err > L.recover) { if (b.airJumps > 0 && b.vy < 0) jump = true; else if (b.dashCd <= 0 && b.vy < -2) dash = true; }
    }
    // contourner les murs et sauter par-dessus ce qui est bas ; si on reste coincé, changer de côté
    const ml = Math.hypot(mx, mz);
    if (ml > .3 && b.stun <= 0) {
      const px = b.x + mx / ml * 1.1, pz = b.z + mz / ml * 1.1;
      if (solidAt(px, b.y + 1.1, pz)) {
        if (b.ground && !solidAt(px, b.y + 2.1, pz)) jump = true;
        else { const s = B.strafe; const nx = -mz / ml * s, nz = mx / ml * s; mx = nx * .9 + mx / ml * .1; mz = nz * .9 + mz / ml * .1; }
      }
      if (Math.hypot(b.vx, b.vz) < 1.2 && b.ground) { B.stuck += dt; if (B.stuck > .7) { B.stuck = 0; B.strafe = -B.strafe; jump = true; } } else B.stuck = 0;
    }
    applyFields(b, r.ents.values(), now, dt);
    if (stepBody(b, { mx, mz, jump, dash }, dt, { speed: H.speed, air: H.air, dash: H.dash })) { p.x = b.x; p.y = b.y; p.z = b.z; this.ko(r, p, now); return; }
    p.vx = b.vx; p.vz = b.vz;
    p.x = b.x; p.y = b.y; p.z = b.z;
    p.st = (b.ground ? S.ground : 0) | (b.dashT > 0 ? S.dash : 0) | (b.stun > 0 ? S.stun : 0);
  }

  private tick() {
    const now = Date.now(), dt = TICK_MS / 1000;
    for (const [code, r] of this.rooms) {
      if (!r.players.some(p => !p.bot && (p.conn || now - p.goneAt < 120000))) { this.clearRoom(r); this.rooms.delete(code); continue; }
      if (r.phase !== 'play') continue;
      this.use(r);
      r.grid.step(dt, now);
      // brûlure : debout dans les flammes, ou touché par le feu
      r.burnAcc += dt;
      let statsDirty = false;
      if (r.burnAcc >= .25) {
        r.burnAcc -= .25;
        for (const p of r.players) {
          if (!p.alive || p.out) continue;
          if (r.grid.burningAt(p.x, p.z) && p.y - Math.max(0, terrainH(p.x, p.z)) < .8) p.burnUntil = Math.max(p.burnUntil, now + 600);
          if (now < p.burnUntil && this.hurt(p, null, 1, now)) statsDirty = true;
        }
      }
      for (const p of r.players) {
        if (p.out) continue;
        if (!p.alive) { if (now >= p.respawnAt) this.respawn(r, p, now); continue; }
        if (p.bot) this.brain(r, p, now, dt);
      }
      if (r.phase !== 'play') continue;
      this.stepProjs(r, now, dt);
      this.stepPending(r, now);
      this.stepEnts(r, now);
      for (const p of r.players) if (p.koPct) { p.koPct = false; if (p.alive && !p.out && r.phase === 'play') this.ko(r, p, now, isKill(r.settings.map) ? 'hp' : 'pct'); }
      if (r.phase !== 'play') continue;
      if (statsDirty) this.stats(r);
      if (r.grid.changed.size) this.all(r, { t: 'grid', c: r.grid.diff() });
      const rows: SnapRow[] = r.players.map(p => [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch),
        (p.st & 7) | (now < p.shield ? S.shield : 0) | (!p.alive || p.out ? S.out : 0) | (now < p.burnUntil ? S.burn : 0) | (now < p.rootUntil ? S.root : 0) | (p.slot ? S.slot : 0)]);
      this.all(r, { t: 'snap', p: rows });
    }
  }
}
