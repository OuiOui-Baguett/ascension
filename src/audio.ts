// ============================================================
// Sons fabriqués à la volée (aucun fichier) : coups, orbe, explosion, plouf,
// saut, ruée, compte à rebours, et le ressac en fond.
// ============================================================
let ctx: AudioContext | null = null, master: GainNode | null = null, noiseBuf: AudioBuffer | null = null;
let muted = false;

export function audioUnlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new AudioContext(); } catch { return; }
  master = ctx.createGain(); master.gain.value = muted ? 0 : .8; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // ressac : bruit filtré qui respire
  const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
  const g = ctx.createGain(); g.gain.value = .05;
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = .12; lg.gain.value = .035; lfo.connect(lg); lg.connect(g.gain); lfo.start();
  n.connect(f); f.connect(g); g.connect(master); n.start();
}
export function setMuted(m: boolean) { muted = m; if (master) master.gain.value = m ? 0 : .8; }
export const isMuted = () => muted;

function env(g: GainNode, t: number, a: number, peak: number, d: number) {
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}
function noise(dur: number, type: BiquadFilterType, f0: number, f1: number, vol: number, q = 1, at = 0) {
  if (!ctx || !master || !noiseBuf) return;
  const t = ctx.currentTime + at, s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, .005, vol, dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + .05);
}
function tone(dur: number, type: OscillatorType, f0: number, f1: number, vol: number, at = 0) {
  if (!ctx || !master) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, .006, vol, dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .05);
}

const base = {
  swing: () => noise(.12, 'bandpass', 900, 2400, .18, 1.2),
  punch: (big: boolean, near = 1) => { tone(big ? .25 : .14, 'sine', big ? 150 : 190, 45, .7 * near); noise(.1, 'lowpass', 2500, 300, .45 * near); if (big) noise(.35, 'bandpass', 3000, 600, .25 * near, 2); },
  cast: () => { tone(.28, 'sawtooth', 220, 880, .08); tone(.3, 'sine', 440, 1600, .12); noise(.25, 'highpass', 2000, 6000, .06); },
  boom: (near = 1) => { tone(.6, 'sine', 120, 30, .9 * near); noise(.7, 'lowpass', 3000, 120, .7 * near); noise(.25, 'highpass', 4000, 1500, .15 * near); },
  splash: (near = 1) => { noise(.9, 'lowpass', 2600, 250, .55 * near, .8); noise(.4, 'bandpass', 900, 3000, .2 * near, 2, .05); tone(.18, 'sine', 300, 900, .12 * near, .02); },
  jump: () => tone(.12, 'sine', 330, 620, .12),
  dash: () => noise(.22, 'bandpass', 600, 3000, .25, 1.5),
  hurt: () => tone(.2, 'square', 240, 120, .08),
  beep: (hi = false) => tone(hi ? .4 : .15, 'square', hi ? 880 : 520, hi ? 880 : 520, .09),
  ko: () => { tone(.5, 'triangle', 600, 150, .2); tone(.5, 'triangle', 450, 110, .15, .08); },
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(.3, 'triangle', f, f, .15, i * .12)),
  fire: () => { noise(.18, 'bandpass', 1800, 500, .16, 1.4); tone(.12, 'sawtooth', 300, 140, .05); },
  pop: (near = 1) => { noise(.2, 'lowpass', 2200, 300, .3 * near); tone(.15, 'sine', 160, 60, .25 * near); },
  geyser: (near = 1) => { noise(.9, 'bandpass', 400, 1600, .5 * near, .8); tone(.6, 'sawtooth', 70, 140, .12 * near); },
  incoming: (n = 1) => { tone(1.2, 'sine', 1400, 300, .1 * n); noise(1.2, 'bandpass', 3000, 600, .08 * n, 3); },
  rumble: (near = 1) => { noise(.6, 'lowpass', 500, 80, .6 * near); tone(.5, 'sine', 60, 35, .4 * near); },
};

// ---------- sons des éléments ----------
import type { ElemId } from '../shared/elements';
const BOLT: Record<ElemId, (n: number) => void> = {
  feu: n => { noise(.22, 'bandpass', 1600, 400, .2 * n, 1.2); tone(.14, 'sawtooth', 260, 110, .05 * n); },
  givre: n => { tone(.16, 'triangle', 2400, 1200, .07 * n); noise(.12, 'highpass', 5000, 3000, .1 * n); },
  vent: n => noise(.3, 'bandpass', 500, 2200, .22 * n, .8),
  croissance: n => { tone(.15, 'sine', 500, 900, .1 * n); noise(.1, 'bandpass', 2500, 1500, .06 * n, 2); },
  explosion: n => { tone(.2, 'square', 140, 70, .07 * n); noise(.18, 'lowpass', 1800, 300, .15 * n); },
  singularite: n => { tone(.3, 'sine', 700, 120, .12 * n); tone(.3, 'sawtooth', 90, 60, .04 * n); },
  tornade: n => noise(.35, 'bandpass', 300, 1400, .2 * n, 3),
};
const SPELL: Record<ElemId, (n: number) => void> = {
  feu: n => { noise(1.3, 'bandpass', 900, 300, .45 * n, .7); noise(1.2, 'lowpass', 600, 200, .3 * n); },
  givre: n => { tone(.5, 'triangle', 1800, 600, .1 * n); tone(.5, 'sine', 2600, 900, .06 * n, .05); },
  vent: n => { noise(.6, 'bandpass', 300, 1800, .4 * n, .6); },
  croissance: n => { tone(.4, 'sine', 300, 700, .14 * n); tone(.4, 'triangle', 450, 1050, .08 * n, .06); },
  explosion: n => { tone(1.2, 'sawtooth', 110, 440, .06 * n); tone(1.2, 'sine', 220, 880, .08 * n); },
  singularite: n => { tone(.6, 'sine', 900, 80, .2 * n); noise(.6, 'lowpass', 900, 100, .25 * n); },
  tornade: n => { noise(1.2, 'bandpass', 200, 900, .35 * n, 2); },
};
const IMPACT: Record<ElemId, (n: number) => void> = {
  feu: n => { noise(.3, 'lowpass', 2400, 300, .35 * n); tone(.18, 'sine', 140, 50, .25 * n); },
  givre: n => { noise(.25, 'highpass', 6000, 2500, .25 * n); tone(.12, 'triangle', 3000, 1800, .08 * n); },
  vent: n => noise(.25, 'bandpass', 1500, 400, .2 * n),
  croissance: n => { noise(.2, 'bandpass', 900, 300, .2 * n, 2); tone(.1, 'sine', 300, 200, .1 * n); },
  explosion: n => { tone(.45, 'sine', 120, 35, .6 * n); noise(.5, 'lowpass', 3000, 150, .5 * n); },
  singularite: n => { tone(.25, 'sine', 200, 600, .15 * n); },
  tornade: n => noise(.3, 'bandpass', 600, 200, .25 * n, 2),
};
export const sfx = { ...base,
  bolt: (e: ElemId, n = 1) => BOLT[e](n), spell: (e: ElemId, n = 1) => SPELL[e](n), impact: (e: ElemId, n = 1) => IMPACT[e](n),
  freeze: (n = 1) => { noise(.6, 'highpass', 7000, 2000, .3 * n); tone(.4, 'triangle', 2200, 900, .08 * n); },
  gust: (n = 1) => noise(.8, 'bandpass', 250, 1500, .45 * n, .5),
  grove: (n = 1) => { noise(.5, 'lowpass', 900, 120, .45 * n); tone(.3, 'sine', 90, 50, .3 * n); noise(.4, 'bandpass', 3000, 1200, .12 * n, 2, .1); },
  crush: (n = 1) => { tone(.9, 'sine', 70, 30, .8 * n); noise(.9, 'lowpass', 2200, 80, .6 * n); },
  crumble: (n = 1) => { noise(.6, 'lowpass', 1400, 120, .5 * n); for (let i = 0; i < 4; i++) noise(.08, 'bandpass', 1800, 900, .2 * n, 2, i * .07); },
  ignite: (n = 1) => { noise(.8, 'bandpass', 600, 2000, .35 * n, .8); tone(.6, 'sawtooth', 80, 160, .1 * n); },
  swap: () => { tone(.12, 'sine', 660, 990, .08); tone(.12, 'triangle', 990, 1320, .05, .04); },
  select: () => tone(.1, 'triangle', 880, 1320, .08),
  denied: () => tone(.12, 'square', 200, 160, .05),
  hitmark: (big = false) => tone(big ? .12 : .06, 'triangle', big ? 1500 : 2200, big ? 900 : 2000, .07),
};
