// ============================================================
// Naufragés — duel de mages sur l'île : menus, choix des éléments,
// combat à la première personne, HUD.
// ============================================================
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-800.css';
import './style.css';
import * as THREE from 'three';
import { Engine, TOUCH } from './engine';
import { buildWorld } from './world';
import { FX, glowOf, colOf } from './fx';
import { makeParticles } from './particles';
import { makeMage, setMageModel, Viewmodel, colorOf, COLORS, pctColor, pctCfg, type AnyMage } from './avatars';
import { loadKit, type Kit } from './kit';
import { installToon } from './toon';
import { Input, keyLabel as keyLabelOf } from './input';
import { Net, LOCAL } from './net';
import { audioUnlock, sfx, setMuted, isMuted } from './audio';
import { ICONS } from './icons';
import { prefs, initSettings, openSettings, settingsOpen } from './settings';
import type { Action } from './input';
import { MOVE, newBody, stepBody, applyFields } from '../shared/fight';
import { ELEMS, ELEM_IDS, treeSolid, type ElemId } from '../shared/elements';
import { terrainH, segBlocked, DYN, SOLIDS, SURF, type Solid } from '../shared/island';
import { S, MAX_PCT_CHOICES, type PlayerInfo, type ServerMsg, type Mode, type Cast } from '../shared/protocol';

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const params = new URLSearchParams(location.search);

// ---------- scène ----------
const canvas = $('#c') as HTMLCanvasElement;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, .08, 1000);
scene.add(camera);
const engine = new Engine(canvas, scene, camera);
const P = makeParticles(scene, engine.quality === 'high');
// les modèles 3D (kits CC0) se chargent avant de construire l'île ; l'éclairage « animé » est en place avant le premier rendu
if (!params.has('notoon')) installToon();
let kit: Kit | undefined;
try {
  const bar = $('#loading i');
  kit = await loadKit(k => { if (bar) bar.style.width = `${Math.round(k * 100)}%`; });
  setMageModel(kit.mage);
} catch (e) { console.warn('kits indisponibles, décor simplifié', e); }
const world = buildWorld(scene, engine.quality, P, kit);
const fx = new FX(scene, P);
const input = new Input(canvas, $('#joy'), $('#joy i'));
for (const [id, a] of [['#b-bolt', 'bolt'], ['#b-spell', 'spell'], ['#b-jump', 'jump'], ['#b-dash', 'dash'], ['#b-swap', 'swap']]) input.bindButton($(id), a);
const net = new Net();
engine.onShadows = () => { world.sun.castShadow = false; scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; }); };
// la physique de sa propre page voit la même île vivante que le serveur
SURF.ice = (x, z) => world.grid.iceAt(x, z);
SURF.slip = (x, z) => world.grid.slipAt(x, z);
const treeSolids = new Map<number, Solid>();
fx.onTree = (e, age, on) => {
  if (on) { world.addTree(e.id, e.x, e.y, e.z, age); const s = treeSolid(e); treeSolids.set(e.id, s); DYN.push(s); }
  else { world.removeTree(e.id); const s = treeSolids.get(e.id); if (s) { DYN.splice(DYN.indexOf(s), 1); treeSolids.delete(e.id); } }
};
const TEAMC = ['#5aa9ff', '#ff6b6b', '#7bd63a', '#ffd23f'];

// ---------- choix des deux éléments ----------
let myEl: [ElemId, ElemId] = ['feu', 'givre'];
try { const v = JSON.parse(localStorage.getItem('nfg.el') ?? 'null'); if (Array.isArray(v) && v.length === 2 && ELEM_IDS.includes(v[0]) && ELEM_IDS.includes(v[1]) && v[0] !== v[1]) myEl = v as [ElemId, ElemId]; } catch { /* */ }
function pickElem(e: ElemId) {
  if (myEl.includes(e)) return;
  myEl = [myEl[1], e];
  try { localStorage.setItem('nfg.el', JSON.stringify(myEl)); } catch { /* */ }
  net.send({ t: 'elems', e: myEl }); renderPicker(); sfx.select();
}
const icon = (e: ElemId) => `<span class="ico" style="--k:${ELEMS[e].color}">${ICONS[e]}</span>`;
function renderPicker() {
  document.querySelectorAll<HTMLElement>('.elems').forEach(box => {
    box.innerHTML = ELEM_IDS.map(id => {
      const D = ELEMS[id], i = myEl.indexOf(id);
      return `<button data-el="${id}" class="${i >= 0 ? 'on' : ''}" style="--k:${D.color}">${icon(id)}<b>${D.name}</b>${i >= 0 ? `<em>${i + 1}</em>` : ''}</button>`;
    }).join('');
    box.querySelectorAll<HTMLElement>('[data-el]').forEach(b => {
      b.onclick = () => pickElem(b.dataset.el as ElemId);
      b.onmouseenter = () => descr(b.dataset.el as ElemId);
    });
  });
  descr(myEl[1]);
}
function descr(e: ElemId) {
  const D = ELEMS[e];
  document.querySelectorAll<HTMLElement>('.el-desc').forEach(d => {
    d.style.setProperty('--k', D.color);
    d.innerHTML = `<h4>${icon(e)}${D.name}</h4><p>${D.desc}</p><dl><dt>Clic gauche</dt><dd><b>${D.bolt.name}</b></dd><dt>Clic droit</dt><dd><b>${D.spell.name}</b> — ${D.spell.desc} <i>(${D.spell.cd} s)</i></dd></dl>`;
  });
}

// ---------- état ----------
type Screen = 'title' | 'lobby' | 'play';
let screen: Screen = 'title';
let lobby: Extract<ServerMsg, { t: 'lobby' }> | null = null;
let training = 0;
interface Other { info: PlayerInfo; m: AnyMage | null; buf: { t: number; x: number; y: number; z: number; yaw: number; pitch: number; st: number }[]; pct: number; lives: number; last: THREE.Vector3; st: number }
const others = new Map<string, Other>();
const me = {
  body: newBody(0, 1, 0), yaw: 0, pitch: 0, alive: false, out: false, seq: 0, color: 0, el: ['feu', 'givre'] as [ElemId, ElemId], slot: 0,
  cd: {} as Record<string, number>, startAt: 0, sendT: 0, deadT: 0, deadX: 0, deadZ: 0, pct: 0, lives: 3, count: -1, team: -1, st: 0,
};
let vm: Viewmodel | null = null;
let shake = 0, hurt = 0, fov = 80, pendX = 0, pendY = 0, hitDirT = 0;
interface Proj { b: ReturnType<FX['bolt']>; e: ElemId; x: number; y: number; z: number; dx: number; dy: number; dz: number; until: number }
const projs = new Map<string, Proj>();
const pidKey = new Map<number, string>();
interface Pop { el: HTMLElement; x: number; y: number; z: number; t: number }
const pops: Pop[] = [];

// ---------- petits outils d'interface ----------
let toastT = 0;
function toast(msg: string) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.remove('on'), 2600); }
let centerT = 0;
function center(big: string, small = '', ms = 1400) {
  const c = $('#center'); (c.querySelector('b') as HTMLElement).textContent = big; (c.querySelector('span') as HTMLElement).textContent = small;
  c.classList.remove('pop'); void c.offsetWidth; c.classList.add('on', 'pop');
  clearTimeout(centerT); if (ms > 0) centerT = window.setTimeout(() => c.classList.remove('on'), ms);
}
function show(s: 'title' | 'lobby' | 'end' | 'play') {
  for (const id of ['#title', '#lobby', '#end']) $(id).classList.add('hidden');
  $('#hud').classList.toggle('hidden', s !== 'play' && s !== 'end');
  if (s !== 'play') $('#' + s).classList.remove('hidden');
}
const nameOf = (id: string | null) => (id && others.get(id)?.info.name) || '?';
const colorHex = (id: string) => COLORS[(others.get(id)?.info.color ?? 0) % COLORS.length];
const nearMe = (x: number, z: number) => Math.max(.12, 1 - Math.hypot(x - me.body.x, z - me.body.z) / 32);
const fwd = (yaw: number, pitch: number) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

// ---------- menus ----------
const nameIn = $('#name') as HTMLInputElement;
nameIn.value = net.name;
nameIn.addEventListener('change', () => net.setName(nameIn.value.trim() || 'Mage'));
function begin() {
  audioUnlock();
  if (nameIn.value.trim() && nameIn.value.trim() !== net.name) net.setName(nameIn.value.trim());
  if (input.touch) { document.documentElement.requestFullscreen?.().catch(() => {}); (window.screen as any).orientation?.lock?.('landscape')?.catch?.(() => {}); }
}
$('#train').onclick = () => { begin(); training = 3; net.send({ t: 'create' }); };
$('#create').onclick = () => { begin(); training = 0; net.send({ t: 'create' }); };
$('#join').onclick = () => { begin(); const c = ($('#code') as HTMLInputElement).value.trim().toUpperCase(); if (c.length === 4) net.send({ t: 'join', code: c }); else toast('Le code fait 4 lettres.'); };
$('#snd').onclick = () => { setMuted(!isMuted()); $('#snd').textContent = `Son : ${isMuted() ? 'non' : 'oui'}`; };
// les commandes affichées dans le salon suivent les réglages
function renderKeys() {
  const k = (a: Action) => input.binds[a].map(c => `<kbd>${esc(keyLabelOf(c))}</kbd>`).join(' ') || '<kbd>—</kbd>';
  $('#l-keys').innerHTML = `<b>Commandes <button id="l-set" class="link">modifier</button></b><span>${k('forward')}${k('left')}${k('back')}${k('right')} bouger</span><span>${k('bolt')} sort de base</span><span>${k('spell')} grand sort</span><span>${k('swap')} ${k('slot1')} ${k('slot2')} changer d'élément</span><span>${k('jump')} saut (double)</span><span>${k('dash')} esquive</span>`;
  $('#l-set').onclick = () => openSettings();
}
initSettings(input, renderKeys);
renderKeys();
$('#open-set').onclick = () => openSettings();
$('#p-set').onclick = () => openSettings();
$('#p-resume').onclick = () => canvas.requestPointerLock?.();
$('#p-quit').onclick = () => $('#quit').click();
document.querySelectorAll<HTMLElement>('[data-mode]').forEach(b => b.onclick = () => net.send({ t: 'settings', mode: b.dataset.mode as Mode }));
$('#addbot').onclick = () => net.send({ t: 'bot', add: true });
$('#rmbot').onclick = () => net.send({ t: 'bot', add: false });
$('#leave').onclick = () => { net.send({ t: 'leave' }); lobby = null; show('title'); screen = 'title'; };
$('#start').onclick = () => { audioUnlock(); net.send({ t: 'start' }); };
document.querySelectorAll<HTMLElement>('[data-l]').forEach(b => b.onclick = () => { if (lobby) net.send({ t: 'settings', lives: lobby.settings.lives + +b.dataset.l! }); });
document.querySelectorAll<HTMLElement>('[data-mx]').forEach(b => b.onclick = () => {
  if (!lobby) return; const i = MAX_PCT_CHOICES.indexOf(lobby.settings.maxPct ?? 150);
  net.send({ t: 'settings', maxPct: MAX_PCT_CHOICES[(i + +b.dataset.mx! + MAX_PCT_CHOICES.length) % MAX_PCT_CHOICES.length] });
});
$('#again').onclick = () => { audioUnlock(); net.send({ t: 'start' }); };
$('#toLobby').onclick = () => { endMatch(); show('lobby'); };
$('#quit').onclick = () => { endMatch(); net.send({ t: 'leave' }); lobby = null; show('title'); screen = 'title'; };
renderPicker();

function renderLobby() {
  if (!lobby) return;
  const host = lobby.players.find(p => p.host)?.id === net.id;
  $('#l-code').textContent = LOCAL ? 'SOLO' : lobby.code;
  const mode = lobby.settings.mode, teamName = (t: number) => mode === 'coop' ? (t ? 'Bots' : 'Potes') : `Éq. ${'ABCD'[t] ?? t + 1}`;
  const list = mode === 'ffa' ? lobby.players : [...lobby.players].sort((a, b) => a.team - b.team);
  $('#l-players').innerHTML = list.map(p => `<li style="--c:${COLORS[p.color % 8]};--t:${TEAMC[p.team % 4]}"><i></i><span>${esc(p.name)}</span>${p.el.map(icon).join('')}${mode !== 'ffa' ? ` <em>${teamName(p.team)}</em>` : ''}${p.id === net.id ? ' <small>toi</small>' : p.bot ? ' <small>bot</small>' : p.host ? ' <small>hôte</small>' : ''}</li>`).join('');
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b => { b.classList.toggle('on', b.dataset.mode === mode); b.disabled = !host; });
  $('#l-lives').textContent = String(lobby.settings.lives);
  const mx = lobby.settings.maxPct ?? 150; $('#l-max').textContent = mx ? `${mx} %` : 'Aucune';
  document.querySelectorAll<HTMLButtonElement>('[data-mx]').forEach(b => b.disabled = !host);
  for (const id of ['#addbot', '#rmbot', '#start']) ($(id) as HTMLButtonElement).disabled = !host;
  document.querySelectorAll<HTMLButtonElement>('[data-l]').forEach(b => b.disabled = !host);
  const tip = mode === 'duo' ? 'Duos : les potes ensemble, puis les bots par deux. Pas de dégâts entre coéquipiers.' : mode === 'coop' ? 'Tous les potes contre tous les bots.' : '';
  $('#l-note').textContent = host ? (lobby.players.length < 2 ? 'Il faut au moins 2 mages : invite un pote ou ajoute un bot.' : tip || 'Tout le monde est prêt ? Lance le duel.') : 'En attente de l\'hôte…';
  ($('#again') as HTMLButtonElement).classList.toggle('hidden', !host);
}

// ---------- la manche ----------
function setupMatch(m: Extract<ServerMsg, { t: 'start' }>) {
  endMatch();
  screen = 'play'; show('play'); $('#end').classList.add('hidden');
  world.reset(); for (const s of SOLIDS) s.gone = false;
  pctCfg.max = lobby?.settings.maxPct ?? 150;
  for (const p of m.players) others.set(p.id, { info: p, m: p.id === net.id ? null : makeMage(scene, p.name, p.color, p.el), buf: [], pct: 0, lives: m.lives, last: new THREE.Vector3(), st: 0 });
  const mine = m.players.find(p => p.id === net.id);
  me.color = mine?.color ?? 0; me.team = mine?.team ?? -1; me.el = mine?.el ?? myEl; me.slot = 0;
  for (const o of others.values()) o.m?.setAlly(o.info.team === me.team);
  vm = new Viewmodel(camera, me.color, me.el);
  me.body = newBody(m.spawn.x, m.spawn.y, m.spawn.z); me.yaw = m.spawn.yaw; me.pitch = -.05;
  me.alive = true; me.out = false; me.pct = 0; me.lives = m.lives; me.cd = {};
  me.startAt = performance.now() + m.at; me.count = -1;
  for (const e of me.el) me.cd[e + ':spell'] = performance.now() + m.at + 2500;
  input.clear(); input.enabled = true;
  renderSpells(); renderCards();
}
function endMatch() {
  fx.clear();
  for (const id of [...treeSolids.keys()]) { const s = treeSolids.get(id)!; const i = DYN.indexOf(s); if (i >= 0) DYN.splice(i, 1); }
  treeSolids.clear();
  for (const p of pops) p.el.remove(); pops.length = 0;
  for (const o of others.values()) o.m?.dispose();
  others.clear();
  for (const p of projs.values()) p.b.dispose();
  projs.clear(); pidKey.clear();
  if (vm) { camera.remove(vm.group); vm = null; }
  input.enabled = false;
  if (document.pointerLockElement) document.exitPointerLock();
  $('#center').classList.remove('on');
}
function renderSpells() {
  $('#spells').innerHTML = me.el.map((e, i) => {
    const D = ELEMS[e];
    return `<div class="slot${i === me.slot ? ' on' : ''}" style="--k:${D.color}"><kbd>${i + 1}</kbd>${icon(e)}<div class="nm"><b>${D.name}</b><small><span>${D.bolt.name}</span> · <span class="sp">${D.spell.name}</span></small></div><i class="cd"></i></div>`;
  }).join('');
  $('#b-spell').style.setProperty('--k', ELEMS[me.el[me.slot]].color);
  ($('#b-spell span') as HTMLElement).innerHTML = ICONS[me.el[me.slot]];
  ($('#b-bolt span') as HTMLElement).innerHTML = ICONS[me.el[me.slot]];
  $('#b-bolt').style.setProperty('--k', ELEMS[me.el[me.slot]].color);
}
function swapTo(i: number) {
  if (i === me.slot || !vm) return;
  me.slot = i; vm.setSlot(i); sfx.swap(); renderSpells();
}
function renderCards() {
  const teamGame = [...others.values()].some(o => o.info.team === me.team && o.info.id !== net.id);
  $('#cards').innerHTML = [...others.values()].sort((a, b) => a.info.team - b.info.team).map(o => {
    const out = o.lives <= 0;
    return `<div class="pcard${o.info.id === net.id ? ' me' : ''}${out ? ' out' : ''}${teamGame && o.info.team === me.team ? ' ally' : ''}" style="--c:${COLORS[o.info.color % 8]}"><small>${esc(o.info.id === net.id ? 'Toi' : o.info.name)}</small><b style="color:${pctColor(o.pct)}">${out ? 'K.O.' : o.pct + '%'}</b><em>${'◆'.repeat(Math.max(0, o.lives))}</em></div>`;
  }).join('');
  const b = $('#mypct');
  (b.querySelector('b') as HTMLElement).textContent = me.out ? 'Éliminé' : pctCfg.max ? `${me.pct} / ${pctCfg.max} %` : `${me.pct} %`;
  (b.querySelector('b') as HTMLElement).style.color = pctColor(me.pct);
  (b.querySelector('span') as HTMLElement).textContent = '◆'.repeat(Math.max(0, me.lives));
}
function feed(html: string) {
  const d = document.createElement('div'); d.innerHTML = html; $('#feed').prepend(d);
  setTimeout(() => d.remove(), 4600);
  while ($('#feed').children.length > 4) $('#feed').lastElementChild!.remove();
}
function addProj(key: string, e: ElemId, x: number, y: number, z: number, dx: number, dy: number, dz: number) {
  projs.get(key)?.b.dispose();
  projs.set(key, { b: fx.bolt(e), e, x, y, z, dx, dy, dz, until: performance.now() + ELEMS[e].bolt.life * 1000 + 250 });
}
/** Point de départ et direction d'un souffle de flammes (le sien : depuis le cristal du bâton). */
const tmpO = new THREE.Vector3();
fx.flameSource = owner => {
  if (owner === net.id) { if (!vm || !me.alive) return null; vm.tip(tmpO); return { o: tmpO.clone(), d: fwd(me.yaw, me.pitch) }; }
  const o = others.get(owner); if (!o?.m || !o.m.root.visible) return null;
  const s = o.buf.at(-1); if (!s) return null;
  o.m.tip(tmpO); return { o: tmpO.clone(), d: fwd(o.m.root.rotation.y, s.pitch) };
};

// ---------- réseau ----------
net.onMsg = m => {
  switch (m.t) {
    case 'lobby': {
      lobby = m;
      const host = m.players.find(p => p.host)?.id === net.id;
      if (training > 0 && host && m.phase === 'lobby') {
        if (m.players.length < 1 + training) { net.send({ t: 'bot', add: true }); return; }
        training = 0; net.send({ t: 'start' }); return;
      }
      renderLobby();
      if (screen !== 'play') { screen = 'lobby'; show('lobby'); }
      break;
    }
    case 'start': setupMatch(m); break;
    case 'welcome': net.send({ t: 'elems', e: myEl }); break;
    case 'snap': {
      const t = performance.now();
      for (const [id, x, y, z, yaw, pitch, st] of m.p) {
        if (id === net.id) { me.st = st; continue; }
        const o = others.get(id); if (!o) continue;
        o.buf.push({ t, x, y, z, yaw, pitch, st }); if (o.buf.length > 30) o.buf.shift();
      }
      break;
    }
    case 'stats': {
      for (const [id, pct, lives] of m.s) {
        const o = others.get(id); if (!o) continue;
        o.pct = pct; o.lives = lives; o.m?.setLabel(pct);
        if (id === net.id) { if (pct > me.pct) { $('#mypct').classList.remove('bump'); void $('#mypct').offsetWidth; $('#mypct').classList.add('bump'); } me.pct = pct; me.lives = lives; }
      }
      renderCards(); break;
    }
    case 'atk': {
      if (m.id === net.id) break;
      const o = others.get(m.id); if (!o?.m) break;
      o.m.setSlot(o.m.el.indexOf(m.e)); o.m.cast(m.k);
      const p = o.buf.at(-1);
      if (p && m.k === 'spell') { const n = nearMe(p.x, p.z); sfx.spell(m.e, n); if (m.e !== 'feu') { o.m.tip(tmpO); fx.rune(tmpO.x, tmpO.y, tmpO.z, .9, glowOf(m.e, 2.5), 250, { small: true, normal: fwd(o.m.root.rotation.y, p.pitch) }); } }
      break;
    }
    case 'proj': {
      const mineKey = `m${m.s}`;
      if (m.owner === net.id && projs.has(mineKey)) { pidKey.set(m.pid, mineKey); break; }
      const k = `p${m.pid}`; pidKey.set(m.pid, k);
      addProj(k, m.e, m.x, m.y, m.z, m.dx, m.dy, m.dz);
      if (m.owner !== net.id) sfx.bolt(m.e, nearMe(m.x, m.z) * .7);
      break;
    }
    case 'boom': {
      const k = pidKey.get(m.pid) ?? `p${m.pid}`, p = projs.get(k);
      p?.b.dispose(); projs.delete(k); pidKey.delete(m.pid);
      fx.impact(m.e, m.x, m.y, m.z); sfx.impact(m.e, nearMe(m.x, m.z));
      if (m.e === 'explosion') { const d = Math.hypot(m.x - me.body.x, m.z - me.body.z); if (d < 8) shake = Math.max(shake, .4 - d / 20); }
      break;
    }
    case 'cast': {
      fx.cast(m.e, m.x, m.y, m.z, m.r, m.ms);
      if (m.e === 'explosion' && m.id !== net.id) sfx.incoming(nearMe(m.x, m.z));
      break;
    }
    case 'fx': {
      const n = nearMe(m.x, m.z), d = Math.hypot(m.x - me.body.x, m.z - me.body.z);
      if (m.k === 'gel') { fx.gel(m.x, m.y, m.z, m.r); sfx.freeze(n); }
      else if (m.k === 'gust') { fx.gust(m.x, m.y, m.z, m.a, m.r); sfx.gust(n); }
      else if (m.k === 'grove') { fx.grove(m.x, m.y, m.z, m.r); sfx.grove(n); }
      else if (m.k === 'blast') { fx.blast(m.x, m.y, m.z, m.r); sfx.boom(n); if (d < 30) shake = Math.max(shake, 1.3 - d / 26); }
      else if (m.k === 'crush') { fx.crush(m.x, m.y, m.z, m.r); sfx.crush(n); if (d < 16) shake = Math.max(shake, .9 - d / 20); }
      break;
    }
    case 'ent': fx.entAdd(m.e, m.age); if (m.e.k === 'tornado' && m.e.fire && m.age > 0) sfx.ignite(nearMe(m.e.x, m.e.z)); break;
    case 'entEnd': fx.entEnd(m.id); break;
    case 'grid': world.applyGrid(m.c, m.full); break;
    case 'brk': {
      if (m.full) for (const s of SOLIDS) s.gone = false;
      for (const i of m.i) if (SOLIDS[i]) SOLIDS[i].gone = true;
      world.broken(m.i, m.full);
      if (!m.full) for (const i of m.i) { const s = SOLIDS[i]; const x = s.k === 'c' ? s.x : (s.x0 + s.x1) / 2, z = s.k === 'c' ? s.z : (s.z0 + s.z1) / 2; sfx.crumble(nearMe(x, z)); }
      break;
    }
    case 'hit': {
      const o = others.get(m.id); if (o) { o.pct = m.pct; o.m?.setLabel(m.pct); }
      const self = m.by === m.id;
      if (!self) fx.hitSpark(m.e, m.x, m.y, m.z, m.big);
      if (m.by === net.id && m.id !== net.id) {
        const c = $('#cross'); c.classList.remove('hit', 'kill'); void c.offsetWidth; c.classList.add('hit');
        const p = o?.buf.at(-1);
        const el = document.createElement('div'); el.textContent = m.big ? 'BOUM !' : `${m.pct}%`; if (m.big) el.className = 'big';
        el.style.setProperty('--k', ELEMS[m.e].color);
        $('#pops').appendChild(el); pops.push({ el, x: p?.x ?? m.x, y: (p?.y ?? m.y) + 2.3, z: p?.z ?? m.z, t: 0 });
        sfx.hitmark(m.big);
      }
      if (m.id === net.id) {
        const b = me.body;
        if (m.add) { b.vx += m.ix; b.vz += m.iz; b.vy = Math.max(b.vy, m.iy); b.stun = Math.max(b.stun, m.stun); b.ground = false; }
        else if (m.ix || m.iz || m.iy) { b.vx = m.ix; b.vz = m.iz; b.vy = Math.max(b.vy, m.iy); b.stun = m.stun; b.ground = false; b.dashT = 0; }
        if (m.st === 'root') b.root = Math.max(b.root, (m.dur ?? 0) / 1000);
        if (m.st === 'slow') b.slow = Math.max(b.slow, (m.dur ?? 0) / 1000);
        if (!self) {
          const a = others.get(m.by)?.buf.at(-1);
          if (a) { const rel = Math.atan2(-(a.x - b.x), -(a.z - b.z)) - me.yaw; ($('#hitdir i') as HTMLElement).style.transform = `rotate(${-rel}rad)`; hitDirT = 1; }
          shake = Math.max(shake, m.big ? .9 : .35); hurt = m.big ? 1 : .55; sfx.hurt();
          if (m.st === 'root') sfx.freeze(1);
          if (m.big) center('AÏE !', '', 600);
        }
      }
      break;
    }
    case 'ko': {
      const boom = m.why === 'pct';
      if (boom) { const o2 = others.get(m.id); fx.beam(m.x, terrainH(m.x, m.z), m.z, colorOf(o2?.info.color ?? 0)); sfx.ko(); } else { fx.splash(m.x, m.z); sfx.splash(nearMe(m.x, m.z)); }
      const o = others.get(m.id); if (o) o.lives = m.lives;
      const who = `<b style="--c:${colorHex(m.id)}">${esc(m.id === net.id ? 'Toi' : nameOf(m.id))}</b>`;
      feed(boom ? `${who} a explosé, jauge pleine${m.by ? ` (<b style="--c:${colorHex(m.by)}">${esc(m.by === net.id ? 'Toi' : nameOf(m.by))}</b>)` : ''}` : m.by ? `<b style="--c:${colorHex(m.by)}">${esc(m.by === net.id ? 'Toi' : nameOf(m.by))}</b> ✦ ${who} à l'eau` : `${who} est tombé à l'eau`);
      if (m.id === net.id) {
        me.alive = false; me.deadT = performance.now(); me.deadX = m.x; me.deadZ = m.z; me.lives = m.lives;
        if (m.lives <= 0) { me.out = true; center('ÉLIMINÉ', 'Tu regardes la fin de la manche', 2500); }
        else center(boom ? 'SURCHARGE !' : 'PLOUF !', `${boom ? 'Ta jauge a lâché. ' : ''}Encore ${m.lives} vie${m.lives > 1 ? 's' : ''}… retour dans un instant`, 2200);
        sfx.ko();
      } else if (m.by === net.id) { center(boom ? 'SURCHARGE !' : 'À L\'EAU !', `${nameOf(m.id)} ${boom ? 'a explosé' : 'est éjecté'}`, 1200); const c = $('#cross'); c.classList.remove('hit', 'kill'); void c.offsetWidth; c.classList.add('kill'); }
      renderCards(); break;
    }
    case 'spawn': {
      const o = others.get(m.id);
      fx.beam(m.x, terrainH(m.x, m.z), m.z, colorOf(o?.info.color ?? 0));
      if (m.id === net.id) { world.follow(m.x, m.z); me.body = newBody(m.x, m.y, m.z); me.yaw = m.yaw; me.pitch = -.3; me.alive = true; }
      else if (o) o.buf = [];
      break;
    }
    case 'end': {
      const won = (m.winners ?? [m.winner]).includes(net.id), team = (m.winners ?? []).length > 1;
      if (won) sfx.win();
      $('#e-title').textContent = !m.winner ? 'Match nul' : won ? (team ? 'Victoire de ton équipe !' : 'Victoire !') : team ? `L'équipe de ${nameOf(m.winner)} gagne` : `${nameOf(m.winner)} gagne`;
      $('#e-rank').innerHTML = m.ranking.map((id, i) => `<li style="--c:${colorHex(id)}"><i></i>${esc(id === net.id ? 'Toi' : nameOf(id))}<span>${i + 1}${i ? 'e' : 'er'}</span></li>`).join('');
      center(won ? 'VICTOIRE !' : 'FIN', '', 1800);
      input.enabled = false; if (document.pointerLockElement) document.exitPointerLock();
      setTimeout(() => { if (screen === 'play') { screen = 'lobby'; $('#end').classList.remove('hidden'); renderLobby(); } }, 1800);
      break;
    }
    case 'error': toast(m.msg); training = 0; break;
  }
};
net.onStatus = s => { if (s === 'offline') toast('Connexion perdue… on réessaie.'); };
addEventListener('visibilitychange', () => { if (!document.hidden) net.wake(); });
net.connect();

// ---------- chaque image ----------
const clock = new THREE.Clock();
let t = 0, orbit = 0;
const ctx = { camera, players: [] as THREE.Vector4[], holes: [] as THREE.Vector3[] };
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 1 / 20); t += dt;
  const now = performance.now();
  if (screen === 'play' && others.size) play(dt, now);
  else {
    orbit += dt * .04;
    camera.fov = 55; camera.updateProjectionMatrix();
    camera.position.set(Math.cos(orbit) * 36, 11 + Math.sin(orbit * 2) * 2, Math.sin(orbit) * 36 + 6);
    camera.lookAt(0, 1.5, 4);
  }
  // les mages couchent l'herbe ; le trou noir aspire les débris
  ctx.players.length = 0; ctx.holes.length = 0;
  if (me.alive && screen === 'play') ctx.players.push(new THREE.Vector4(me.body.x, me.body.y, me.body.z, 1));
  for (const o of others.values()) if (o.m?.root.visible) { const p = o.m.root.position; ctx.players.push(new THREE.Vector4(p.x, p.y, p.z, 1)); }
  for (const x of fx.entList()) if (x.e.k === 'hole' && x.now >= x.e.t0) ctx.holes.push(new THREE.Vector3(x.e.x, x.e.y, x.e.z));
  world.update(t, dt, ctx);
  fx.update(dt);
  P.glow.update(dt, camera, engine.renderer.domElement.height); P.soft.update(dt, camera, engine.renderer.domElement.height);
  engine.render(dt);
}

function play(dt: number, now: number) {
  const sens = (input.touch ? .0036 : .0021) * prefs.sens;
  pendX += input.lookX * sens; pendY += input.lookY * sens * (prefs.invY ? -1 : 1); input.lookX = input.lookY = 0;
  const k = input.touch ? 1 - Math.exp(-dt * 26) : 1;
  me.yaw -= pendX * k; me.pitch = Math.max(-1.5, Math.min(1.5, me.pitch - pendY * k));
  pendX *= 1 - k; pendY *= 1 - k;
  const started = now >= me.startAt;
  const left = Math.ceil((me.startAt - now) / 1000);
  if (left !== me.count && left >= 0) {
    me.count = left;
    if (left > 0) { center(String(left), 'Éjecte les autres mages dans la mer !', 900); sfx.beep(); }
    else { center('DUEL !', '', 900); sfx.beep(true); }
  }
  $('#pause').classList.toggle('hidden', input.touch || !!document.pointerLockElement || !me.alive || settingsOpen());

  const b = me.body;
  if (me.alive) {
    const mv = started ? input.move() : { x: 0, y: 0 };
    const f = { x: -Math.sin(me.yaw), z: -Math.cos(me.yaw) }, r = { x: Math.cos(me.yaw), z: -Math.sin(me.yaw) };
    const jump = input.take('jump') && started, dash = input.take('dash') && started;
    const wasGround = b.ground, dcd = b.dashCd;
    for (const x of fx.entList()) applyFields(b, [x.e], x.now, dt);
    const fell = stepBody(b, { mx: f.x * mv.y + r.x * mv.x, mz: f.z * mv.y + r.z * mv.x, jump, dash }, dt);
    if (jump && b.vy > 6 && (wasGround || b.airJumps === 0)) sfx.jump();
    if (dash && b.dashCd > dcd) { sfx.dash(); fov = prefs.fov + 16; }
    if (fell) { net.send({ t: 'fell' }); me.alive = false; me.deadT = now; me.deadX = b.x; me.deadZ = b.z; }
    // changer d'élément
    const sw = input.take('swap'), s1 = input.take('slot1'), s2 = input.take('slot2');
    if (sw) swapTo(1 - me.slot); if (s1) swapTo(0); if (s2) swapTo(1);
    // lancer
    const e = me.el[me.slot], D = ELEMS[e], ex = b.x, ey = b.y + MOVE.eye, ez = b.z, frozen = b.root > 0;
    if ((input.take('bolt') || input.held.has('bolt')) && started && !frozen && now >= (me.cd[e + ':bolt'] ?? 0)) {
      me.cd[e + ':bolt'] = now + D.bolt.cd * 1000; vm?.cast('bolt');
      let ay = me.yaw, ap = me.pitch;
      if (TOUCH) { const a = assist(ex, ey, ez, 1, D.bolt.speed); if (a) { ay = a.yaw; ap = a.pitch; } }
      const d = fwd(ay, ap); addProj(`m${me.seq + 1}`, e, ex + d.x * .7, ey - .15 + d.y * .7, ez + d.z * .7, d.x, d.y, d.z); sfx.bolt(e, 1);
      net.send({ t: 'atk', k: 'bolt', e, x: b.x, y: b.y, z: b.z, yaw: ay, pitch: ap, s: ++me.seq });
    }
    if (input.take('spell') && started) {
      if (frozen) { /* pris dans la glace */ }
      else if (now < (me.cd[e + ':spell'] ?? 0)) { sfx.denied(); pulse('#spells .slot.on'); }
      else {
        me.cd[e + ':spell'] = now + D.spell.cd * 1000; vm?.cast('spell'); sfx.spell(e, 1);
        if (vm && e !== 'feu') { vm.tip(tmpO); fx.rune(tmpO.x, tmpO.y, tmpO.z, .55, glowOf(e, 2.5), 200, { small: true, normal: fwd(me.yaw, me.pitch) }); }
        net.send({ t: 'atk', k: 'spell', e, x: b.x, y: b.y, z: b.z, yaw: me.yaw, pitch: me.pitch, s: ++me.seq });
      }
    }
    if (now - me.sendT > 33) {
      me.sendT = now;
      net.send({ t: 'in', x: +b.x.toFixed(3), y: +b.y.toFixed(3), z: +b.z.toFixed(3), yaw: +me.yaw.toFixed(3), pitch: +me.pitch.toFixed(3), st: (b.ground ? S.ground : 0) | (b.dashT > 0 ? S.dash : 0) | (b.stun > 0 ? S.stun : 0) | (me.slot ? S.slot : 0) });
    }
    const sp = Math.hypot(b.vx, b.vz);
    const bob = b.ground ? Math.sin(t * 11) * .03 * Math.min(1, sp / MOVE.speed) : 0;
    camera.position.set(b.x, b.y + MOVE.eye + bob, b.z);
    camera.rotation.set(me.pitch, me.yaw, 0, 'YXZ');
    const want = prefs.fov + (b.stun > 0 ? 10 : 0) + Math.max(0, sp - MOVE.speed) * .6;
    fov += (Math.max(want, prefs.fov) - fov) * Math.min(1, dt * 6);
    const ready = now >= (me.cd[e + ':spell'] ?? 0) ? 1 : 0;
    if (vm) { vm.group.visible = true; vm.update(dt, sp, b.ground, ready); }
    if (dash && b.dashT > 0) fx.dash(b.x, b.y, b.z, colorOf(me.color));
  } else {
    if (vm) vm.group.visible = false;
    const k2 = Math.min(1, (now - me.deadT) / 1500);
    const mate = [...others.values()].find(o => o.m && o.info.team === me.team && o.buf.length && !(o.buf.at(-1)!.st & S.out));
    if (mate && now - me.deadT > 1500) {
      const p = mate.m!.root.position, yaw = mate.buf.at(-1)!.yaw;
      camera.position.lerp(new THREE.Vector3(p.x + Math.sin(yaw) * 4.5, p.y + 2.6, p.z + Math.cos(yaw) * 4.5), Math.min(1, dt * 4));
      camera.lookAt(p.x, p.y + 1.2, p.z);
    } else {
      const cx = me.out ? Math.cos(t * .1) * 40 : me.deadX * (1 + k2 * .4), cz = me.out ? Math.sin(t * .1) * 40 + 6 : me.deadZ * (1 + k2 * .4);
      camera.position.lerp(new THREE.Vector3(cx, 6 + k2 * 11, cz), Math.min(1, dt * 3));
      camera.lookAt(me.out ? 0 : me.deadX * .5, 1, me.out ? 4 : me.deadZ * .5);
    }
    fov += (70 - fov) * Math.min(1, dt * 3);
  }
  if (shake > 0) { camera.rotation.x += (Math.random() - .5) * shake * .05; camera.rotation.y += (Math.random() - .5) * shake * .05; shake = Math.max(0, shake - dt * 2.2); }
  hurt = Math.max(0, hurt - dt * 2.5); $('#hurt').style.opacity = String(hurt * .8);
  $('#burnfx').style.opacity = String(me.alive && me.st & S.burn ? .9 : 0);
  $('#frostfx').style.opacity = String(me.alive && (b.root > 0 || b.slow > 0) ? (b.root > 0 ? 1 : .45) : 0);
  hitDirT = Math.max(0, hitDirT - dt * 1.4); ($('#hitdir i') as HTMLElement).style.opacity = String(hitDirT);
  hud(dt, now);
  if (Math.abs(camera.fov - fov) > .05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  world.follow(camera.position.x, camera.position.z);

  // les autres (affichés avec 100 ms de retard pour lisser)
  const rt = now - 100;
  for (const o of others.values()) {
    if (!o.m) continue;
    const B = o.buf; if (!B.length) { o.m.update(dt, 0, true, false, false, false, false); continue; }
    let s = B[B.length - 1], x = s.x, y = s.y, z = s.z, yaw = s.yaw;
    for (let i = B.length - 2; i >= 0; i--) if (B[i].t <= rt) {
      const A = B[i], Cc = B[i + 1], u = Math.min(1, (rt - A.t) / Math.max(1, Cc.t - A.t));
      x = A.x + (Cc.x - A.x) * u; y = A.y + (Cc.y - A.y) * u; z = A.z + (Cc.z - A.z) * u;
      yaw = A.yaw + Math.atan2(Math.sin(Cc.yaw - A.yaw), Math.cos(Cc.yaw - A.yaw)) * u; s = A; break;
    }
    const sp = dt > 0 ? Math.hypot(x - o.last.x, z - o.last.z) / dt : 0; o.last.set(x, y, z);
    o.m.root.position.set(x, y, z); o.m.root.rotation.y = yaw;
    const st = s.st, alive = !(st & S.out);
    o.m.setSlot(st & S.slot ? 1 : 0);
    o.m.update(dt, Math.min(sp, 12), !!(st & S.ground), !!(st & S.stun), !!(st & S.shield), alive, !!(st & S.root));
    if (alive && st & S.dash) fx.dash(x, y, z, colorOf(o.info.color));
    if (alive && st & S.burn) for (let i = 0; i < 2; i++) P.glow.add({ x: x + (Math.random() - .5) * .7, y: y + .2 + Math.random() * 1.6, z: z + (Math.random() - .5) * .7, vy: 1.6, life: .45, s0: .5, s1: .1, c0: new THREE.Color(4, 2, .5), c1: new THREE.Color(1.2, .2, .03), drag: 1 });
  }

  // projectiles (vol simulé dans la page en attendant l'impact décidé par le serveur)
  for (const [k, p] of projs) {
    if (now > p.until) { p.b.dispose(); projs.delete(k); continue; }
    const st = ELEMS[p.e].bolt.speed * dt;
    p.x += p.dx * st; p.y += p.dy * st; p.z += p.dz * st;
    if (p.y < Math.max(0, terrainH(p.x, p.z))) { p.x -= p.dx * st; p.y -= p.dy * st; p.z -= p.dz * st; p.dx = p.dy = p.dz = 0; }
    p.b.update(p.x, p.y, p.z, dt);
  }
  // barre de sorts : temps de recharge
  const slots = document.querySelectorAll<HTMLElement>('#spells .slot');
  me.el.forEach((e, i) => {
    const left = Math.max(0, (me.cd[e + ':spell'] ?? 0) - now), cdm = ELEMS[e].spell.cd * 1000;
    const el = slots[i]; if (!el) return;
    (el.querySelector('.cd') as HTMLElement).style.setProperty('--p', `${Math.min(1, left / cdm) * 100}%`);
    el.classList.toggle('ready', left <= 0);
    if (i === me.slot) { ($('#b-spell .cd') as HTMLElement).style.setProperty('--p', `${Math.min(1, left / cdm) * 100}%`); $('#b-spell').classList.toggle('wait', left > 0); }
  });
  ($('#b-dash .cd') as HTMLElement).style.setProperty('--p', `${b.dashCd / MOVE.dashCd * 100}%`);
}
function pulse(sel: string) { const e = document.querySelector(sel) as HTMLElement | null; if (!e) return; e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake'); }

/** Visée assistée (tactile). */
function assist(ex: number, ey: number, ez: number, hy = 1, speed = 0) {
  const f = fwd(me.yaw, me.pitch); let best: { yaw: number; pitch: number } | null = null, ba = .16;
  for (const o of others.values()) {
    const B = o.buf; if (!o.m || o.info.team === me.team || !B.length || B.at(-1)!.st & S.out) continue;
    const p = o.m.root.position, d = Math.hypot(p.x - ex, p.y + 1 - ey, p.z - ez);
    if (d > 30 || d < 1) continue;
    const last = B.at(-1)!, prev = B[Math.max(0, B.length - 4)], span = Math.max(.05, (last.t - prev.t) / 1000), lead = speed ? d / speed : .45;
    const tx = p.x + (last.x - prev.x) / span * lead, ty = p.y + hy, tz = p.z + (last.z - prev.z) / span * lead;
    const v = new THREE.Vector3(tx - ex, ty - ey, tz - ez).normalize(), a = Math.acos(Math.min(1, v.dot(f)));
    if (a < ba && !segBlocked(ex, ey, ez, p.x, p.y + 1, p.z)) { ba = a; best = { yaw: Math.atan2(-v.x, -v.z), pitch: Math.asin(v.y) }; }
  }
  return best;
}
/** HUD qui suit le monde : chiffres qui s'envolent, flèches vers les adversaires hors de l'écran. */
const arrows: HTMLElement[] = [];
const tmpV = new THREE.Vector3();
function hud(dt: number, _now: number) {
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i]; p.t += dt; p.y += dt * 1.2;
    tmpV.set(p.x, p.y, p.z).project(camera);
    if (p.t > .9 || tmpV.z > 1) { p.el.remove(); pops.splice(i, 1); continue; }
    p.el.style.transform = `translate(${(tmpV.x * .5 + .5) * innerWidth}px, ${(-tmpV.y * .5 + .5) * innerHeight}px) translate(-50%,-50%) scale(${1 + Math.max(0, .15 - p.t) * 3})`;
    p.el.style.opacity = String(Math.min(1, (.9 - p.t) * 4));
  }
  let n = 0;
  if (me.alive) for (const o of others.values()) {
    const B = o.buf; if (!o.m || o.info.team === me.team || !B.length || B.at(-1)!.st & S.out) continue;
    const p = o.m.root.position;
    tmpV.set(p.x, p.y + 1, p.z).project(camera);
    if (tmpV.z < 1 && Math.abs(tmpV.x) < .92 && Math.abs(tmpV.y) < .92) continue;
    const dx = p.x - me.body.x, dz = p.z - me.body.z;
    const fwdC = -dx * Math.sin(me.yaw) - dz * Math.cos(me.yaw), rightC = dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw), rel = Math.atan2(rightC, fwdC);
    let el = arrows[n]; if (!el) { el = document.createElement('i'); $('#arrows').appendChild(el); arrows.push(el); }
    const R = Math.min(innerWidth, innerHeight) * .36;
    el.style.display = ''; el.style.setProperty('--c', COLORS[o.info.color % 8]);
    el.style.transform = `translate(${Math.sin(rel) * R}px, ${-Math.cos(rel) * R}px) rotate(${rel}rad)`;
    n++;
  }
  for (let i = n; i < arrows.length; i++) arrows[i].style.display = 'none';
}

// ---------- démarrage ----------
requestAnimationFrame(() => { $('#loading').style.opacity = '0'; setTimeout(() => $('#loading').remove(), 600); });
frame();
if (params.has('train')) $('#train').click();
void colOf; void (null as unknown as Cast);

// pour les tests automatiques
(window as any).__game = { me, others, net, camera, get screen() { return screen; }, input, engine, world, fx, P, swapTo };
