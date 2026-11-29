// ============================================================
// Physique des combattants et règles des coups. Le même code fait bouger
// son propre personnage dans la page (réactivité immédiate) et les bots sur le serveur.
// ============================================================
import { groundAt, pushOut, DROWN_Y, SURF } from './island';
import { TWISTER, HOLE, entPos, type Ent } from './elements';

export const MOVE = {
  speed: 6.6, accel: 48, airAccel: 16, iceAccel: 5, gravity: 25, jump: 9, airJump: 7.8,
  dash: 16, dashTime: .17, dashCd: 1.1, radius: .45, height: 1.75, eye: 1.55,
};

export interface Body {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  ground: boolean; airJumps: number; dashT: number; dashCd: number;
  /** temps restant pendant lequel on vole sous l'effet d'un coup (contrôle réduit) */
  stun: number;
  /** pris dans la glace / enraciné (immobile), ralenti */
  root: number; slow: number;
}
export interface MoveInput { mx: number; mz: number; jump: boolean; dash: boolean }

export const newBody = (x: number, y: number, z: number): Body =>
  ({ x, y, z, vx: 0, vy: 0, vz: 0, ground: false, airJumps: 1, dashT: 0, dashCd: 0, stun: 0, root: 0, slow: 0 });

/** Forces des sorts persistants sur un corps (tornade, trou noir). */
export function applyFields(b: Body, ents: Iterable<Ent>, now: number, dt: number) {
  for (const e of ents) {
    if (now < e.t0) continue;
    const p = entPos(e, now);
    if (e.k === 'tornado') {
      const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz) || .01, R = TWISTER.radius * 1.5;
      if (d > R || b.y > p.y + 20) continue;
      const k = 1 - d / R;
      // aspiré vers le cœur, soulevé et entraîné en rond
      b.vx += (-dx / d * 10 - dz / d * 14 * k) * dt * 3 + (e.dx * TWISTER.speed - b.vx) * dt * 2;
      b.vz += (-dz / d * 10 + dx / d * 14 * k) * dt * 3 + (e.dz * TWISTER.speed - b.vz) * dt * 2;
      b.vy = Math.min(15, b.vy + 48 * k * dt);
      b.stun = Math.max(b.stun, .25); b.ground = false;
    } else if (e.k === 'hole') {
      const dx = p.x - b.x, dy = p.y - (b.y + 1), dz = p.z - b.z, d = Math.hypot(dx, dy, dz);
      if (d > HOLE.pull || d < .3) continue;
      const a = HOLE.accel * (.35 + .65 * (1 - d / HOLE.pull));
      b.vx += dx / d * a * dt; b.vy += dy / d * a * dt + 25 * .55 * dt; b.vz += dz / d * a * dt;
      const sp = Math.hypot(b.vx, b.vz); if (sp > 13) { b.vx *= 13 / sp; b.vz *= 13 / sp; }
      b.stun = Math.max(b.stun, .2); b.ground = false;
    }
  }
}

/** Avance un corps de dt secondes. Renvoie true s'il vient de tomber dans l'eau profonde. */
/** Bonus du héros : vitesse ×, sauts en l'air, recharge de l'esquive ×. */
export interface BodyMods { speed?: number; air?: number; dash?: number }
export function stepBody(b: Body, inp: MoveInput, dt: number, mods: BodyMods = {}): boolean {
  const speedMul = mods.speed ?? 1, airMax = mods.air ?? 1;
  const n = Math.max(1, Math.ceil(dt / (1 / 90))), h = dt / n;
  let jump = inp.jump, dash = inp.dash;
  for (let i = 0; i < n; i++) {
    b.dashCd = Math.max(0, b.dashCd - h); b.stun = Math.max(0, b.stun - h);
    b.root = Math.max(0, b.root - h); b.slow = Math.max(0, b.slow - h);
    const rooted = b.root > 0;
    let ml = Math.hypot(inp.mx, inp.mz), mx = ml > 1 ? inp.mx / ml : inp.mx, mz = ml > 1 ? inp.mz / ml : inp.mz;
    if (rooted) { mx = mz = ml = 0; jump = false; dash = false; }
    // esquive : petite ruée dans la direction voulue (ou devant soi)
    if (dash && b.dashCd <= 0 && b.stun < .15) {
      const l = Math.hypot(mx, mz) || 1;
      b.vx = mx / l * MOVE.dash; b.vz = mz / l * MOVE.dash; if (!b.ground) b.vy = Math.max(b.vy, 2);
      b.dashT = MOVE.dashTime; b.dashCd = MOVE.dashCd * (mods.dash ?? 1); b.stun = 0;
    }
    dash = false;
    const ice = b.ground && SURF.slip(b.x, b.z);
    if (b.dashT > 0) b.dashT -= h;
    else if (rooted && b.ground) { const k = Math.exp(-h * 12); b.vx *= k; b.vz *= k; }
    else if (b.stun > 0) { const k = Math.exp(-h * .9); b.vx *= k; b.vz *= k; }          // on vole : presque pas de freinage
    else {
      const sp = MOVE.speed * speedMul * (b.slow > 0 ? .5 : 1);
      if (ice && ml < .1) { const k = Math.exp(-h * .3); b.vx *= k; b.vz *= k; }   // sur la glace on continue de glisser
      else {
        const a = (b.ground ? (ice ? MOVE.iceAccel : MOVE.accel) : MOVE.airAccel) * h, tx = mx * sp, tz = mz * sp;
        const dx = tx - b.vx, dz = tz - b.vz, dl = Math.hypot(dx, dz);
        if (dl <= a) { b.vx = tx; b.vz = tz; } else { b.vx += dx / dl * a; b.vz += dz / dl * a; }
      }
    }
    if (jump) {
      if (b.ground) { b.vy = MOVE.jump; b.ground = false; }
      else if (b.airJumps > 0 && b.stun < .2) { b.vy = MOVE.airJump; b.airJumps--; }
      jump = false;
    }
    b.vy -= MOVE.gravity * h;
    const py = b.y;
    b.x += b.vx * h; b.z += b.vz * h; b.y += b.vy * h;
    if (pushOut(b, b.y, MOVE.radius, MOVE.height) && b.stun > 0) { b.vx *= .5; b.vz *= .5; }
    const g = groundAt(b.x, b.z, Math.max(py, b.y));
    if (b.y <= g && b.vy <= 0) {
      // gros choc au sol pendant un vol : petit rebond
      if (b.stun > 0 && b.vy < -9) { b.y = g; b.vy = -b.vy * .3; }
      else { b.y = g; b.vy = 0; b.ground = true; b.airJumps = airMax; }
    } else if (b.y > g + .05) b.ground = false;
    if (b.y < DROWN_Y) return true;
  }
  return false;
}

// ---------- les coups ----------
export const RESPAWN_MS = 2600, SHIELD_MS = 2000;

/** Vitesse d'éjection : plus la jauge est haute, plus on vole loin. */
export function knock(base: number, scale: number, pct: number) { return base + pct * scale * 1.8; }
/** Durée du vol incontrôlé après un coup. */
export const stunFor = (kb: number) => Math.min(1.1, .12 + kb * .035);
