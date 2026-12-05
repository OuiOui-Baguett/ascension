// ============================================================
// Naufragés — arène de héros : accueil, choix du héros et des éléments, salon,
// combat (vue à la 3e personne par défaut, 1re personne au choix), HUD.
// ============================================================
import '@fontsource/lilita-one/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/600.css';
import '@fontsource/rubik/700.css';
import '@fontsource/rubik/800.css';
import './style.css';
import * as THREE from 'three';
import { Engine, TOUCH } from './engine';
import { LabFX } from './labfx/lab';
import { shrinkTexture } from './texmem';
import { buildWorld, type World } from './world';
import { FX, glowOf, colOf } from './fx';
import { makeParticles } from './particles';
import { HeroAvatar, setHeroModels, Viewmodel, colorOf, COLORS, pctColor, pctCfg } from './avatars';
import { loadKit, type Kit } from './kit';
import { installToon } from './toon';
import { Input, keyLabel as keyLabelOf } from './input';
import { Net, LOCAL } from './net';
import { audioUnlock, sfx, setMuted, isMuted } from './audio';
import { ICONS } from './icons';
import { prefs, initSettings, openSettings, settingsOpen, savePrefs } from './settings';
import type { Action } from './input';
import { MOVE, newBody, stepBody, applyFields } from '../shared/fight';
import { ELEMS, ELEM_IDS, treeSolid, type ElemId } from '../shared/elements';
import { terrainH, segBlocked, solidAt, DYN, SOLIDS, SURF, setMap, MAP, type Solid, type MapId } from '../shared/island';
import { HEROES, HERO_IDS, isHero, type HeroId } from '../shared/heroes';
import { S, MAX_PCT_CHOICES, isKill, type PlayerInfo, type ServerMsg, type Mode, type Cast, type BotLevel } from '../shared/protocol';

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const $$ = (s: string) => document.querySelectorAll<HTMLElement>(s);
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const params = new URLSearchParams(location.search);
if (TOUCH) document.documentElement.classList.add('touch');

// ---------- scène ----------
const canvas = $('#c') as HTMLCanvasElement;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, .08, 1000);
scene.add(camera);
const engine = new Engine(canvas, scene, camera);
document.documentElement.dataset.gfx = engine.quality;
// le ciel (HDRI CC0, Poly Haven) éclaire aussi le décor : reflets et lumière ambiante teintés par le ciel
new THREE.TextureLoader().load(import.meta.env.BASE_URL + 'tex/sky.jpg', t => {
  shrinkTexture(t, TOUCH ? 512 : 4096);
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(engine.renderer); scene.environment = pm.fromEquirectangular(t).texture; scene.environmentIntensity = .75; pm.dispose();
});
// jeu à la première personne
prefs.fps = true;
const P = makeParticles(scene, engine.quality === 'high');
// l'éclairage « animé » est en place avant le premier rendu ; les modèles (kits CC0) se chargent avant de construire la carte
if (!params.has('notoon')) installToon();
// un bandeau qui montre les erreurs à l'écran (pour pouvoir me les envoyer en capture)
function diag(msg: string) {
  let d = document.getElementById('diag');
  if (!d) { d = document.createElement('div'); d.id = 'diag'; document.body.appendChild(d); d.onclick = () => d!.remove(); }
  if (d.childElementCount < 6) { const l = document.createElement('div'); l.textContent = msg; d.appendChild(l); }
}
addEventListener('error', e => diag(`Erreur : ${e.message}`));
addEventListener('unhandledrejection', e => diag(`Erreur : ${(e.reason as Error)?.message ?? e.reason}`));
let kit: Kit | undefined;
try {
  const bar = $('#loading i');
  kit = await loadKit(k => { if (bar) bar.style.width = `${Math.round(k * 100)}%`; });
  setHeroModels(kit.heroes, kit.anims);
  if (kit.failed.length) diag(`Modèles non chargés : ${kit.failed.slice(0, 4).join(', ')}${kit.failed.length > 4 ? ` et ${kit.failed.length - 4} autres` : ''}`);
} catch (e) { diag(`Modèles indisponibles : ${(e as Error)?.message ?? e}`); }
// la carte : construite au démarrage (l'île), reconstruite si une manche se joue sur l'autre
let world: World = null as unknown as World;
let worldObjs: THREE.Object3D[] = [], worldMap: MapId | '' = '';
function useMap(map: MapId) {
  if (map === worldMap) return;
  for (const o of worldObjs) {
    scene.remove(o);
    o.traverse(x => { const m = x as THREE.Mesh; m.geometry?.dispose?.(); const mt = m.material as THREE.Material | THREE.Material[] | undefined; if (Array.isArray(mt)) mt.forEach(q => q.dispose()); else mt?.dispose?.(); });
  }
  setMap(map);
  const before = new Set(scene.children);
  world = buildWorld(scene, engine.quality, P, kit);
  worldObjs = scene.children.filter(o => !before.has(o));
  worldMap = map;
  placeShowcase();
}
const fx = new FX(scene, P); fx.cam = camera; LabFX.lite = engine.quality === 'low'; setTimeout(() => fx.prewarmLab(), 1500);
const input = new Input(canvas, $('#joy'), $('#joy i'));
for (const [id, a] of [['#b-bolt', 'bolt'], ['#b-spell', 'spell'], ['#b-jump', 'jump'], ['#b-dash', 'dash'], ['#b-swap', 'swap']]) input.bindButton($(id), a);
const net = new Net();
engine.lost = () => diag('Ton téléphone a manqué de mémoire graphique. Ferme les autres onglets puis recharge la page.');
if (TOUCH) {
  // iOS ignore « user-scalable=no » : on bloque nous-mêmes le zoom à deux doigts, le double-tap et le défilement en jeu
  for (const ev of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (document.documentElement.classList.contains('playing')) e.preventDefault(); }, { passive: false });
}
engine.onShadows = () => { world.sun.castShadow = false; scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; }); };
// la physique de sa propre page voit la même carte vivante que le serveur
SURF.ice = (x, z) => world.grid.iceAt(x, z);
SURF.slip = (x, z) => world.grid.slipAt(x, z);
const treeSolids = new Map<number, Solid>();
fx.onTree = (e, age, on) => {
  if (on) { world.addTree(e.id, e.x, e.y, e.z, age); const s = treeSolid(e); treeSolids.set(e.id, s); DYN.push(s); }
  else { world.removeTree(e.id); const s = treeSolids.get(e.id); if (s) { DYN.splice(DYN.indexOf(s), 1); treeSolids.delete(e.id); } }
};
const TEAMC = ['#3f86ff', '#ff5a5f', '#2fc46b', '#ffb020'];

// ---------- portraits des héros (rendus une fois) ----------
const PORTRAIT: Partial<Record<HeroId, HTMLCanvasElement>> = {};
if (kit) {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(180, 210, false); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NeutralToneMapping;
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight('#ffffff', '#7f8fa8', 2.4));
  const dl = new THREE.DirectionalLight('#fff4e0', 2.6); dl.position.set(2, 3, 4); sc.add(dl);
  const cam = new THREE.PerspectiveCamera(26, 180 / 210, .1, 50); cam.position.set(0, 1.42, 3.4); cam.lookAt(0, 1.18, 0);
  for (const h of HERO_IDS) {
    // les persos anime sont élancés : on cadre le buste plutôt que tout le corps
    if (HEROES[h].toon) { cam.position.set(0, 1.62, 1.3); cam.lookAt(0, 1.5, 0); } else { cam.position.set(0, 1.42, 3.4); cam.lookAt(0, 1.18, 0); }
    const a = new HeroAvatar(sc, '', 7, ['feu', 'givre'], h, { label: false });
    a.root.rotation.y = Math.PI - .4; a.update(.4, 0, 0, true, false, false, true, false);
    r.render(sc, cam); const c = document.createElement('canvas'); c.width = 180; c.height = 210; c.getContext('2d')!.drawImage(r.domElement, 0, 0); PORTRAIT[h] = c; a.dispose();
  }
  r.dispose(); r.forceContextLoss();
}

// ---------- héros et éléments choisis ----------
let myHero: HeroId = 'bastion';
try { const v = localStorage.getItem('nfg.hero'); if (isHero(v)) myHero = v; } catch { /* */ }
let myEl: [ElemId, ElemId] = ['feu', 'givre'];
try { const v = JSON.parse(localStorage.getItem('nfg.el') ?? 'null'); if (Array.isArray(v) && v.length === 2 && ELEM_IDS.includes(v[0]) && ELEM_IDS.includes(v[1]) && v[0] !== v[1]) myEl = v as [ElemId, ElemId]; } catch { /* */ }
function pickHero(h: HeroId) {
  if (h === myHero) return;
  myHero = h; try { localStorage.setItem('nfg.hero', h); } catch { /* */ }
  net.send({ t: 'hero', h }); renderHeroes(); sfx.select(); refreshShowcase();
  showcase.avs[showcase.avs.length === 1 ? 0 : -1]?.pose('Cheer');
}
function pickElem(e: ElemId) {
  if (myEl.includes(e)) return;
  myEl = [myEl[1], e];
  try { localStorage.setItem('nfg.el', JSON.stringify(myEl)); } catch { /* */ }
  net.send({ t: 'elems', e: myEl }); renderPicker(); sfx.select(); refreshShowcase();
}
const icon = (e: ElemId) => `<span class="ico" style="--k:${ELEMS[e].color}">${ICONS[e]}</span>`;
const mini = (e: ElemId) => `<span class="mini" style="--k:${ELEMS[e].color}" title="${ELEMS[e].name}">${ICONS[e]}</span>`;
function renderHeroes() {
  $$('.heroes').forEach(box => {
    box.innerHTML = HERO_IDS.map(h => `<button data-hero="${h}" class="${h === myHero ? 'on' : ''}" title="${HEROES[h].name}, ${HEROES[h].role.toLowerCase()}"><canvas width="180" height="210"></canvas><b>${HEROES[h].name}</b></button>`).join('');
    box.querySelectorAll<HTMLElement>('[data-hero]').forEach(b => { b.onclick = () => pickHero(b.dataset.hero as HeroId); drawPortrait(b.querySelector('canvas')!, b.dataset.hero as HeroId); });
  });
  const H = HEROES[myHero];
  $('.hero-card').innerHTML = `<span class="role">${H.role}</span><h2>${H.name}</h2><p>${H.pitch}</p><span class="perk">Skin : ne change rien au combat</span>`;
}
/** Les portraits sont copiés de canvas en canvas (aucune image en data: dans la page). */
function drawPortrait(c: HTMLCanvasElement, h: HeroId) { const p = PORTRAIT[h]; const x = c.getContext('2d'); if (p && x) { x.clearRect(0, 0, c.width, c.height); x.drawImage(p, 0, 0, c.width, c.height); } }
function renderPicker() {
  $$('.elems').forEach(box => {
    box.innerHTML = ELEM_IDS.map(id => {
      const D = ELEMS[id], i = myEl.indexOf(id);
      return `<button data-el="${id}" class="${i >= 0 ? 'on' : ''}" style="--k:${D.color}" title="${D.name}">${icon(id)}<b>${D.name}</b>${i >= 0 ? `<em>${i + 1}</em>` : ''}</button>`;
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
  $$('.el-desc').forEach(d => {
    d.style.setProperty('--k', D.color);
    d.innerHTML = `<h4>${icon(e)}${D.name}</h4><p>${D.desc}</p><dl><dt>Clic gauche</dt><dd>${D.bolt.name}</dd><dt>Clic droit</dt><dd>${D.spell.name} : ${D.spell.desc} (${D.spell.cd} s)</dd></dl>`;
  });
}

// ---------- vitrine : les héros posés devant la caméra dans les menus ----------
const showcase = { avs: [] as HeroAvatar[], key: '' };
const spot = () => MAP === 'cite' ? { x: 0, z: -2.5 } : { x: 4, z: 3 };
function setShowcase(list: { hero: HeroId; color: number; name: string; el: [ElemId, ElemId] }[]) {
  if (!kit) return;
  const key = list.map(p => p.hero + p.color + p.name + p.el.join()).join('|'); if (key === showcase.key) return; showcase.key = key;
  for (const a of showcase.avs) a.dispose();
  showcase.avs = list.slice(0, 8).map(p => new HeroAvatar(scene, p.name, p.color, p.el, p.hero, { label: list.length > 1, stats: false }));
  placeShowcase();
}
function placeShowcase() {
  const s = spot(), n = showcase.avs.length;
  showcase.avs.forEach((a, i) => {
    const x = s.x + (i - (n - 1) / 2) * 1.5, z = s.z + Math.abs(i - (n - 1) / 2) * .35;
    a.root.position.set(x, terrainH(x, z), z); a.root.rotation.y = (i - (n - 1) / 2) * -.12;
  });
}
function refreshShowcase() {
  if (screen === 'lobby' && lobby) setShowcase(lobby.players.map(p => p.id === net.id ? { ...p, hero: myHero, el: myEl } : p));
  else setShowcase([{ hero: myHero, color: lobby?.players.find(p => p.id === net.id)?.color ?? 0, name: net.name, el: myEl }]);
}

// ---------- état ----------
useMap((params.get('map') as MapId) === 'cite' ? 'cite' : 'ile');
type Screen = 'title' | 'lobby' | 'play';
let screen: Screen = 'title';
let lobby: Extract<ServerMsg, { t: 'lobby' }> | null = null;
let training = 0;
interface Other { info: PlayerInfo; m: HeroAvatar | null; buf: { t: number; x: number; y: number; z: number; yaw: number; pitch: number; st: number }[]; pct: number; lives: number; last: THREE.Vector3; st: number }
const others = new Map<string, Other>();
const me = {
  body: newBody(0, 1, 0), yaw: 0, pitch: 0, alive: false, out: false, seq: 0, color: 0, el: ['feu', 'givre'] as [ElemId, ElemId], slot: 0, hero: 'bastion' as HeroId,
  cd: {} as Record<string, number>, startAt: 0, sendT: 0, deadT: 0, deadX: 0, deadZ: 0, pct: 0, lives: 3, maxLives: 3, count: -1, team: -1, st: 0,
};
let vm: Viewmodel | null = null, meAv: HeroAvatar | null = null;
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
/** Téléphone : plein écran et paysage dès qu'on lance une partie (Android ; sur iPhone, l'écran d'accueil fait pareil). */
function phoneFullscreen() {
  if (!TOUCH || document.fullscreenElement) return;
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    const pr = el.requestFullscreen?.({ navigationUI: 'hide' } as FullscreenOptions);
    pr?.then(() => (window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {})).catch(() => {});
    if (!pr) el.webkitRequestFullscreen?.();
  } catch { /* refusé : on joue dans la page */ }
}
// aides tactiles : « Bouge » et « Glisse pour viser » s'effacent dès qu'on a utilisé chaque côté
if (TOUCH) $('#c').addEventListener('pointerdown', e => { $(e.clientX < innerWidth * .45 ? '#joyhint' : '#lookhint').classList.add('gone'); });
function show(s: 'title' | 'lobby' | 'end' | 'play') {
  if (s === 'play') { $('#joyhint').classList.remove('gone'); $('#lookhint').classList.remove('gone'); }
  document.documentElement.classList.toggle('playing', s === 'play');
  for (const id of ['#title', '#lobby', '#end']) $(id).classList.add('hidden');
  $('#hud').classList.toggle('hidden', s !== 'play' && s !== 'end');
  if (s !== 'play') $('#' + s).classList.remove('hidden');
  for (const a of showcase.avs) a.root.visible = s === 'title' || s === 'lobby';
  if (s === 'title' || s === 'lobby') refreshShowcase();
}
const nameOf = (id: string | null) => (id && others.get(id)?.info.name) || '?';
const colorHex = (id: string) => COLORS[(others.get(id)?.info.color ?? 0) % COLORS.length];
const nearMe = (x: number, z: number) => Math.max(.12, 1 - Math.hypot(x - me.body.x, z - me.body.z) / 32);
const fwd = (yaw: number, pitch: number) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const hpOf = (id: string) => HEROES[others.get(id)?.info.hero ?? 'bastion'].hp;

// ---------- menus ----------
const nameIn = $('#name') as HTMLInputElement;
nameIn.value = net.name;
nameIn.addEventListener('change', () => { net.setName(nameIn.value.trim() || 'Héros'); refreshShowcase(); });
function begin() {
  audioUnlock();
  if (nameIn.value.trim() && nameIn.value.trim() !== net.name) net.setName(nameIn.value.trim());
  if (input.touch) { document.documentElement.requestFullscreen?.().catch(() => {}); (window.screen as any).orientation?.lock?.('landscape')?.catch?.(() => {}); }
}
$('#train').onclick = () => { phoneFullscreen(); begin(); training = 3; net.send({ t: 'create' }); };
$('#create').onclick = () => { phoneFullscreen(); begin(); training = 0; net.send({ t: 'create' }); };
$('#join').onclick = () => { phoneFullscreen(); begin(); const c = ($('#code') as HTMLInputElement).value.trim().toUpperCase(); if (c.length === 4) net.send({ t: 'join', code: c }); else toast('Le code fait 4 lettres.'); };
$('#snd').onclick = () => { setMuted(!isMuted()); $('#snd').textContent = isMuted() ? 'Son coupé' : 'Son activé'; };
function renderKeys() {
  const k = (a: Action) => input.binds[a].map(c => `<kbd>${esc(keyLabelOf(c))}</kbd>`).join(' ') || '<kbd>—</kbd>';
  $('#l-keys').innerHTML = `<b>Commandes · <button id="l-set" class="link">modifier</button></b><span>${k('forward')}${k('left')}${k('back')}${k('right')}</span><span>bouger</span><span>${k('bolt')}</span><span>sort de base</span><span>${k('spell')}</span><span>grand sort</span><span>${k('swap')}</span><span>changer d'élément</span><span>${k('jump')}</span><span>sauter</span><span>${k('dash')}</span><span>esquive</span>`;
  $('#l-set').onclick = () => openSettings();
}
initSettings(input, renderKeys);
renderKeys();
$('#open-set').onclick = () => openSettings();
$('#p-set').onclick = () => openSettings();
$('#p-resume').onclick = () => canvas.requestPointerLock?.();
$('#p-quit').onclick = () => $('#quit').click();
$$('[data-mode]').forEach(b => b.onclick = () => net.send({ t: 'settings', mode: b.dataset.mode as Mode }));
$$('[data-map]').forEach(b => b.onclick = () => { net.send({ t: 'settings', map: b.dataset.map as MapId }); sfx.select(); });
$$('[data-bots]').forEach(b => b.onclick = () => net.send({ t: 'settings', bots: b.dataset.bots as BotLevel }));
$('#addbot').onclick = () => net.send({ t: 'bot', add: true });
$('#rmbot').onclick = () => net.send({ t: 'bot', add: false });
$('#leave').onclick = () => { net.send({ t: 'leave' }); lobby = null; screen = 'title'; show('title'); };
$('#start').onclick = () => { phoneFullscreen(); audioUnlock(); net.send({ t: 'start' }); };
$$('[data-l]').forEach(b => b.onclick = () => { if (lobby) net.send({ t: 'settings', lives: lobby.settings.lives + +b.dataset.l! }); });
$$('[data-mx]').forEach(b => b.onclick = () => {
  if (!lobby) return; const i = MAX_PCT_CHOICES.indexOf(lobby.settings.maxPct ?? 150);
  net.send({ t: 'settings', maxPct: MAX_PCT_CHOICES[(i + +b.dataset.mx! + MAX_PCT_CHOICES.length) % MAX_PCT_CHOICES.length] });
});
$('#again').onclick = () => { audioUnlock(); net.send({ t: 'start' }); };
$('#toLobby').onclick = () => { endMatch(); screen = 'lobby'; show('lobby'); renderLobby(); };
$('#quit').onclick = () => { endMatch(); net.send({ t: 'leave' }); lobby = null; screen = 'title'; show('title'); };
renderHeroes(); renderPicker();

function renderLobby() {
  if (!lobby) return;
  const host = lobby.players.find(p => p.host)?.id === net.id, st = lobby.settings;
  $('#l-label').textContent = LOCAL ? 'Partie solo' : 'Code de la partie';
  $('#l-code').textContent = LOCAL ? 'Solo' : lobby.code;
  $('#l-share').textContent = LOCAL ? 'Toi contre les bots' : 'Donne ce code à tes potes';
  const mode = st.mode, teamName = (t: number) => mode === 'coop' ? (t ? 'Bots' : 'Potes') : `Équipe ${'ABCD'[t] ?? t + 1}`;
  const list = mode === 'ffa' ? lobby.players : [...lobby.players].sort((a, b) => a.team - b.team);
  $('#l-count').textContent = `${lobby.players.length} / 8`;
  $('#l-players').innerHTML = list.map(p => `<li style="--c:${COLORS[p.color % 8]};--t:${TEAMC[p.team % 4]}"><i></i><span>${esc(p.name)}</span><small>${HEROES[p.hero]?.name ?? ''}</small>${p.el.map(mini).join('')}${mode !== 'ffa' ? `<em>${teamName(p.team)}</em>` : ''}${p.id === net.id ? '<small>toi</small>' : p.bot ? '<small>bot</small>' : p.host ? '<small>hôte</small>' : ''}</li>`).join('');
  $$('[data-mode]').forEach(b => { b.classList.toggle('on', b.dataset.mode === mode); (b as HTMLButtonElement).disabled = !host; });
  $$('[data-map]').forEach(b => { b.classList.toggle('on', b.dataset.map === st.map); (b as HTMLButtonElement).disabled = !host; });
  $$('[data-bots]').forEach(b => { b.classList.toggle('on', b.dataset.bots === st.bots); (b as HTMLButtonElement).disabled = !host; });
  $('#l-lives').textContent = String(st.lives);
  $('#o-max').classList.toggle('hidden', isKill(st.map));
  const mx = st.maxPct ?? 150; $('#l-max').textContent = mx ? `${mx} %` : 'Aucune';
  $$('[data-mx]').forEach(b => (b as HTMLButtonElement).disabled = !host);
  for (const id of ['#addbot', '#rmbot', '#start']) ($(id) as HTMLButtonElement).disabled = !host;
  $$('[data-l]').forEach(b => (b as HTMLButtonElement).disabled = !host);
  const tip = mode === 'duo' ? 'Duos : les potes ensemble, puis les bots par deux. Pas de dégâts entre coéquipiers.' : mode === 'coop' ? 'Tous les potes contre tous les bots.' : '';
  $('#l-note').textContent = host ? (lobby.players.length < 2 ? 'Il faut au moins 2 joueurs : invite un pote ou ajoute un bot.' : tip) : 'L\'hôte lance la manche.';
  ($('#again') as HTMLButtonElement).classList.toggle('hidden', !host);
  if (screen === 'lobby') refreshShowcase();
}

// ---------- la manche ----------
function setupMatch(m: Extract<ServerMsg, { t: 'start' }>) {
  endMatch();
  useMap(m.map);
  screen = 'play'; show('play'); $('#end').classList.add('hidden');
  world.reset(); for (const s of SOLIDS) s.gone = false;
  pctCfg.kill = isKill(m.map); pctCfg.max = m.maxPct;
  $('#hud').classList.toggle('kill', pctCfg.kill);
  for (const p of m.players) others.set(p.id, { info: p, m: p.id === net.id || !kit ? null : new HeroAvatar(scene, p.name, p.color, p.el, p.hero), buf: [], pct: 0, lives: m.lives, last: new THREE.Vector3(), st: 0 });
  const mine = m.players.find(p => p.id === net.id);
  me.color = mine?.color ?? 0; me.team = mine?.team ?? -1; me.el = mine?.el ?? myEl; me.slot = 0; me.hero = mine?.hero ?? myHero;
  for (const o of others.values()) o.m?.setAlly(o.info.team === me.team);
  vm = new Viewmodel(camera, me.color, me.el, kit?.weapons[HEROES[me.hero].weapon], HEROES[me.hero].weapon);
  meAv = null;
  me.body = newBody(m.spawn.x, m.spawn.y, m.spawn.z); me.yaw = m.spawn.yaw; me.pitch = -.12;
  me.alive = true; me.out = false; me.pct = 0; me.lives = m.lives; me.maxLives = m.lives; me.cd = {};
  me.startAt = performance.now() + m.at; me.count = -1;
  for (const e of me.el) me.cd[e + ':spell'] = performance.now() + m.at + 2500;
  input.clear(); input.enabled = true;
  drawPortrait($('#me canvas') as HTMLCanvasElement, me.hero);
  ($('#me .me-name') as HTMLElement).textContent = `${net.name} · ${HEROES[me.hero].name}`;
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
  meAv?.dispose(); meAv = null;
  input.enabled = false;
  if (document.pointerLockElement) document.exitPointerLock();
  $('#center').classList.remove('on');
}
function renderSpells() {
  $('#spells').innerHTML = me.el.map((e, i) => {
    const D = ELEMS[e];
    return `<div class="slot${i === me.slot ? ' on' : ''}" style="--k:${D.color}"><kbd>${i + 1}</kbd>${icon(e)}<span class="nm">${D.name}</span><i class="cd"></i></div>`;
  }).join('');
  $('#b-spell').style.setProperty('--k', ELEMS[me.el[me.slot]].color);
  ($('#b-spell span') as HTMLElement).innerHTML = ICONS[me.el[me.slot]];
  ($('#b-bolt span') as HTMLElement).innerHTML = ICONS[me.el[me.slot]];
  $('#b-bolt').style.setProperty('--k', ELEMS[me.el[me.slot]].color);
}
function swapTo(i: number) {
  if (i === me.slot || !vm) return;
  me.slot = i; vm.setSlot(i); meAv?.setSlot(i); sfx.swap(); renderSpells();
}
const hpColor = (left: number) => left > .5 ? '#5ee07a' : left > .25 ? '#ffc23d' : '#ff4d4d';
function renderCards() {
  const teamGame = [...others.values()].some(o => o.info.team === me.team && o.info.id !== net.id);
  $('#team').innerHTML = [...others.values()].sort((a, b) => a.info.team - b.info.team).map(o => {
    const out = o.lives <= 0, hp = HEROES[o.info.hero].hp, left = Math.max(0, 1 - o.pct / hp);
    const val = pctCfg.kill ? `<span class="hb" style="--w:${left * 100}%;--hc:${hpColor(left)}"><span></span></span>` : `<b style="color:${pctColor(o.pct)}">${out ? 'K.O.' : o.pct + '%'}</b>`;
    return `<div class="pp${o.info.id === net.id ? ' me' : ''}${out ? ' out' : ''}${teamGame && o.info.team === me.team ? ' ally' : ''}" style="--c:${COLORS[o.info.color % 8]}"><i></i>${esc(o.info.id === net.id ? 'Toi' : o.info.name)}${val}<em>${'●'.repeat(Math.max(0, o.lives))}</em></div>`;
  }).join('');
  const hp = HEROES[me.hero].hp, left = Math.max(0, 1 - me.pct / hp);
  const bar = $('#me .me-bar'); bar.style.setProperty('--w', `${left * 100}%`); bar.style.setProperty('--hc', hpColor(left));
  ($('#me .me-bar em') as HTMLElement).textContent = me.out ? 'Éliminé' : `${Math.max(0, Math.round(hp - me.pct))} / ${hp}`;
  const pc = $('#me .me-pct'); pc.innerHTML = me.out ? 'K.O.' : `${me.pct}<small>%${pctCfg.max ? ` / ${pctCfg.max}` : ''}</small>`; pc.style.color = pctColor(me.pct);
  $('#me .me-lives').innerHTML = Array.from({ length: me.maxLives }, (_, i) => `<i class="${i < me.lives ? '' : 'lost'}"></i>`).join('');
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
/** Point de départ et direction d'un souffle de flammes. */
const tmpO = new THREE.Vector3();
fx.flameSource = owner => {
  if (owner === net.id) {
    if (!me.alive) return null;
    if (prefs.fps && vm) vm.tip(tmpO); else if (meAv) meAv.tip(tmpO); else return null;
    return { o: tmpO.clone(), d: fwd(me.yaw, me.pitch) };
  }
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
      // partie contre les bots : on ajoute trois bots, puis on laisse choisir la carte et le niveau
      if (training > 0 && host && m.phase === 'lobby') {
        if (m.players.length < 1 + training) { net.send({ t: 'bot', add: true }); return; }
        training = 0;
      }
      renderLobby();
      if (screen !== 'play') { screen = 'lobby'; show('lobby'); }
      break;
    }
    case 'start': setupMatch(m); break;
    case 'welcome': net.send({ t: 'elems', e: myEl }); net.send({ t: 'hero', h: myHero }); break;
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
        if (id === net.id) { const pc = $('#me .me-pct'); if (pct > me.pct) { pc.classList.remove('bump'); void pc.offsetWidth; pc.classList.add('bump'); } me.pct = pct; me.lives = lives; }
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
      // celui des autres part de la main de leur héros, avec un éclair
      const om = others.get(m.owner)?.m;
      if (om && om.root.visible) {
        om.tip(tmpO); const far = new THREE.Vector3(m.x, m.y, m.z).addScaledVector(new THREE.Vector3(m.dx, m.dy, m.dz), 40), vd = far.sub(tmpO).normalize();
        addProj(k, m.e, tmpO.x, tmpO.y, tmpO.z, vd.x, vd.y, vd.z); fx.muzzle(m.e, tmpO.x, tmpO.y, tmpO.z, vd);
      } else addProj(k, m.e, m.x, m.y, m.z, m.dx, m.dy, m.dz);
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
      const o = others.get(m.id), prev = o?.pct ?? 0; if (o) { o.pct = m.pct; o.m?.setLabel(m.pct); }
      const self = m.by === m.id;
      if (!self) fx.hitSpark(m.e, m.x, m.y, m.z, m.big);
      if (m.by === net.id && m.id !== net.id) {
        const c = $('#cross'); c.classList.remove('hit', 'kill'); void c.offsetWidth; c.classList.add('hit');
        const p = o?.buf.at(-1);
        const el = document.createElement('div'); el.textContent = pctCfg.kill ? `−${Math.max(1, m.pct - prev)}` : m.big ? 'Boum !' : `${m.pct}%`; if (m.big) el.className = 'big';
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
          shake = Math.max(shake, m.big ? .9 : .35); hurt = m.big ? 1 : .55; sfx.hurt(); if (TOUCH) navigator.vibrate?.(m.big ? 40 : 15);
          if (m.st === 'root') sfx.freeze(1);
          if (m.big && !pctCfg.kill) center('Aïe !', '', 600);
        }
      }
      break;
    }
    case 'ko': {
      const boom = m.why === 'pct' || m.why === 'hp', slain = m.why === 'hp';
      if (boom) { const o2 = others.get(m.id); fx.beam(m.x, terrainH(m.x, m.z), m.z, colorOf(o2?.info.color ?? 0)); fx.lab('Thunder Strike', m.x, Math.max(0, terrainH(m.x, m.z)), m.z, 1.15); sfx.ko(); } else { fx.splash(m.x, m.z); sfx.splash(nearMe(m.x, m.z)); }
      const o = others.get(m.id); if (o) o.lives = m.lives;
      const who = `<b style="--c:${colorHex(m.id)}">${esc(m.id === net.id ? 'Toi' : nameOf(m.id))}</b>`;
      const byw = m.by ? `<b style="--c:${colorHex(m.by)}">${esc(m.by === net.id ? 'Toi' : nameOf(m.by))}</b>` : '';
      feed(slain ? (byw ? `${byw} a éliminé ${who}` : `${who} est tombé au combat`) : boom ? `${who} a explosé, jauge pleine${byw ? ` (${byw})` : ''}` : byw ? `${byw} a jeté ${who} à l'eau` : `${who} est tombé à l'eau`);
      if (m.id === net.id) {
        me.alive = false; me.deadT = performance.now(); me.deadX = m.x; me.deadZ = m.z; me.lives = m.lives;
        if (m.lives <= 0) { me.out = true; center('Éliminé', 'Tu regardes la fin de la manche', 2500); }
        else center(slain ? 'K.O.' : boom ? 'Surcharge !' : 'Plouf !', `${slain && m.by ? `Par ${nameOf(m.by)}. ` : boom && !slain ? 'Ta jauge a lâché. ' : ''}Encore ${m.lives} vie${m.lives > 1 ? 's' : ''}, retour dans un instant`, 2200);
        sfx.ko();
      } else if (m.by === net.id) { center(slain ? 'Éliminé !' : boom ? 'Surcharge !' : 'À l\'eau !', `${nameOf(m.id)} ${slain ? 'est à terre' : boom ? 'a explosé' : 'est éjecté'}`, 1200); const c = $('#cross'); c.classList.remove('hit', 'kill'); void c.offsetWidth; c.classList.add('kill'); }
      renderCards(); break;
    }
    case 'spawn': {
      const o = others.get(m.id);
      fx.beam(m.x, terrainH(m.x, m.z), m.z, colorOf(o?.info.color ?? 0));
      if (m.id !== net.id) fx.lab('Rift Portal', m.x, Math.max(0, terrainH(m.x, m.z)), m.z, .7, { speed: 1.7, yaw: m.yaw ?? 0 });
      if (m.id === net.id) { world.follow(m.x, m.z); me.body = newBody(m.x, m.y, m.z); me.yaw = m.yaw; me.pitch = -.3; me.alive = true; }
      else if (o) o.buf = [];
      break;
    }
    case 'end': {
      const won = (m.winners ?? [m.winner]).includes(net.id), team = (m.winners ?? []).length > 1;
      if (won) sfx.win();
      $('#e-title').textContent = !m.winner ? 'Match nul' : won ? (team ? 'Ton équipe gagne' : 'Victoire') : team ? `L'équipe de ${nameOf(m.winner)} gagne` : `${nameOf(m.winner)} gagne`;
      $('#e-rank').innerHTML = m.ranking.map((id, i) => `<li style="--c:${colorHex(id)}"><i></i>${esc(id === net.id ? 'Toi' : nameOf(id))}<span>${i + 1}${i ? 'e' : 'er'}</span></li>`).join('');
      center(won ? 'Victoire !' : 'Fin de la manche', '', 1800);
      input.enabled = false; if (document.pointerLockElement) document.exitPointerLock();
      setTimeout(() => { if (screen === 'play') { screen = 'lobby'; $('#end').classList.remove('hidden'); renderLobby(); } }, 1800);
      break;
    }
    case 'error': toast(m.msg); training = 0; break;
  }
};
net.onStatus = s => { if (s === 'offline') toast('Connexion perdue, nouvelle tentative…'); };
addEventListener('visibilitychange', () => { if (!document.hidden) net.wake(); });
net.connect();

// ---------- chaque image ----------
const clock = new THREE.Clock();
let t = 0;
const ctx = { camera, players: [] as THREE.Vector4[], holes: [] as THREE.Vector3[] };
const look = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 1 / 20); t += dt;
  const now = performance.now();
  if (screen === 'play' && others.size) play(dt, now);
  else menuCamera(dt);
  // les héros couchent l'herbe ; le trou noir aspire les débris
  ctx.players.length = 0; ctx.holes.length = 0;
  if (me.alive && screen === 'play') ctx.players.push(new THREE.Vector4(me.body.x, me.body.y, me.body.z, 1));
  for (const o of others.values()) if (o.m?.root.visible) { const p = o.m.root.position; ctx.players.push(new THREE.Vector4(p.x, p.y, p.z, 1)); }
  for (const x of fx.entList()) if (x.e.k === 'hole' && x.now >= x.e.t0) ctx.holes.push(new THREE.Vector3(x.e.x, x.e.y, x.e.z));
  world.update(t, dt, ctx);
  fx.update(dt);
  P.glow.update(dt, camera, engine.renderer.domElement.height); P.soft.update(dt, camera, engine.renderer.domElement.height);
  engine.render(dt);
}
/** Dans les menus : la caméra cadre les héros posés sur la carte et respire doucement. */
function menuCamera(dt: number) {
  for (const a of showcase.avs) if (a.root.visible) a.update(dt, 0, 0, true, false, false, true, false);
  const s = spot(), n = Math.max(1, showcase.avs.length), y = terrainH(s.x, s.z);
  const dist = n > 1 ? 5.2 + n * .6 : 5.2, sway = Math.sin(t * .25) * .35;
  camera.fov = n > 1 ? 50 : 40; camera.updateProjectionMatrix();
  camera.position.lerp(new THREE.Vector3(s.x + sway, y + 2.05 + (n > 1 ? .4 : 0), s.z - dist), Math.min(1, dt * 3));
  look.set(s.x + sway * .2, y + (n > 1 ? .75 : .7), s.z);
  camera.lookAt(look);
  world.follow(s.x, s.z);
}

/** Le point visé par le réticule (3e personne) : le long du regard de la caméra, jusqu'au décor ou à un adversaire. */
const aimV = new THREE.Vector3();
function aimTarget(from: THREE.Vector3, d: THREE.Vector3) {
  for (let k = 1.5; k < 90; k += .5) {
    aimV.copy(from).addScaledVector(d, k);
    if (solidAt(aimV.x, aimV.y, aimV.z) || aimV.y < .02) return aimV;
    for (const o of others.values()) {
      if (!o.m || !o.m.root.visible || o.info.team === me.team) continue;
      const p = o.m.root.position; if (Math.hypot(aimV.x - p.x, aimV.z - p.z) < .55 && aimV.y > p.y && aimV.y < p.y + 1.9) return aimV;
    }
  }
  return aimV;
}
const tmpEye = new THREE.Vector3(), tmpCam = new THREE.Vector3(), tmpR = new THREE.Vector3();
function play(dt: number, now: number) {
  // tactile : la visée ralentit quand le réticule passe sur un adversaire (aide à la visée des FPS mobiles)
  const onTarget = TOUCH && started0() ? nearTarget(.13) : false;
  const sens = (input.touch ? .0036 : .0021) * prefs.sens * (onTarget ? .55 : 1);
  pendX += input.lookX * sens; pendY += input.lookY * sens * (prefs.invY ? -1 : 1); input.lookX = input.lookY = 0;
  const k = input.touch ? 1 - Math.exp(-dt * 26) : 1;
  me.yaw -= pendX * k; me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - pendY * k));
  pendX *= 1 - k; pendY *= 1 - k;
  const started = now >= me.startAt;
  const left = Math.ceil((me.startAt - now) / 1000);
  if (left !== me.count && left >= 0) {
    me.count = left;
    if (left > 0) { center(String(left), pctCfg.kill ? 'Élimine les autres héros' : 'Fais tomber les autres à la mer', 900); sfx.beep(); }
    else { center('Go !', '', 900); sfx.beep(true); }
  }
  $('#pause').classList.toggle('hidden', input.touch || !!document.pointerLockElement || !me.alive || settingsOpen());

  const b = me.body, H = HEROES[me.hero];
  if (me.alive) {
    const mv = started ? input.move() : { x: 0, y: 0 };
    const f = { x: -Math.sin(me.yaw), z: -Math.cos(me.yaw) }, r = { x: Math.cos(me.yaw), z: -Math.sin(me.yaw) };
    const jump = input.take('jump') && started, dash = input.take('dash') && started;
    const wasGround = b.ground, dcd = b.dashCd;
    for (const x of fx.entList()) applyFields(b, [x.e], x.now, dt);
    const fell = stepBody(b, { mx: f.x * mv.y + r.x * mv.x, mz: f.z * mv.y + r.z * mv.x, jump, dash }, dt, { speed: H.speed, air: H.air, dash: H.dash });
    if (jump && b.vy > 6 && (wasGround || b.airJumps === 0)) sfx.jump();
    if (dash && b.dashCd > dcd) { sfx.dash(); fov = prefs.fov + 14; }
    if (fell) { net.send({ t: 'fell' }); me.alive = false; me.deadT = now; me.deadX = b.x; me.deadZ = b.z; }
    const sw = input.take('swap'), s1 = input.take('slot1'), s2 = input.take('slot2');
    if (sw) swapTo(1 - me.slot); if (s1) swapTo(0); if (s2) swapTo(1);
    // la caméra : à la 1re personne dans les yeux, à la 3e personne derrière l'épaule (sans traverser les murs)
    const sp = Math.hypot(b.vx, b.vz);
    tmpEye.set(b.x, b.y + MOVE.eye, b.z);
    const look3 = fwd(me.yaw, me.pitch);
    if (prefs.fps) {
      const bob = b.ground ? Math.sin(t * 11) * .03 * Math.min(1, sp / MOVE.speed) : 0;
      camera.position.set(b.x, b.y + MOVE.eye + bob, b.z);
    } else {
      tmpR.set(Math.cos(me.yaw), 0, -Math.sin(me.yaw));
      tmpCam.copy(tmpEye).addScaledVector(look3, -3.7).addScaledVector(tmpR, .75); tmpCam.y += .5 - me.pitch * .4;
      let u = 1;
      for (let i = 1; i <= 14; i++) { const q = i / 14, x = tmpEye.x + (tmpCam.x - tmpEye.x) * q, y = tmpEye.y + (tmpCam.y - tmpEye.y) * q, z = tmpEye.z + (tmpCam.z - tmpEye.z) * q; if (solidAt(x, y, z) || y < terrainH(x, z) + .25) { u = Math.max(.12, (i - 1.5) / 14); break; } }
      camera.position.lerpVectors(tmpEye, tmpCam, u);
    }
    camera.rotation.set(me.pitch, me.yaw, 0, 'YXZ');
    // viser : la direction depuis les yeux du héros vers ce que montre le réticule
    let ay = me.yaw, ap = me.pitch;
    if (!prefs.fps) { const tg = aimTarget(camera.position, look3); const d = tg.clone().sub(tmpEye).normalize(); ay = Math.atan2(-d.x, -d.z); ap = Math.asin(Math.max(-1, Math.min(1, d.y))); }
    const e = me.el[me.slot], D = ELEMS[e], ex = b.x, ey = b.y + MOVE.eye, ez = b.z, frozen = b.root > 0;
    // tir automatique (tactile) : le sort de base part tout seul quand un adversaire est dans le viseur
    const autoFire = TOUCH && prefs.auto && nearTarget(.075, 26);
    if ((input.take('bolt') || input.held.has('bolt') || autoFire) && started && !frozen && now >= (me.cd[e + ':bolt'] ?? 0)) {
      me.cd[e + ':bolt'] = now + D.bolt.cd * 1000; vm?.cast('bolt'); meAv?.cast('bolt');
      if (TOUCH) { const a = assist(ex, ey, ez, 1, D.bolt.speed); if (a) { ay = a.yaw; ap = a.pitch; } }
      const d = fwd(ay, ap);
      // le projectile part de la main (3e personne) ou du bâton (1re) et file vers le réticule
      if (prefs.fps && vm) vm.tip(tmpO); else if (meAv) meAv.tip(tmpO); else tmpO.set(ex + d.x * .7, ey - .15 + d.y * .7, ez + d.z * .7);
      const far = new THREE.Vector3(ex, ey, ez).addScaledVector(d, 40), vd = far.sub(tmpO).normalize();
      addProj(`m${me.seq + 1}`, e, tmpO.x, tmpO.y, tmpO.z, vd.x, vd.y, vd.z); fx.muzzle(e, tmpO.x, tmpO.y, tmpO.z, vd, true); sfx.bolt(e, 1);
      net.send({ t: 'atk', k: 'bolt', e, x: b.x, y: b.y, z: b.z, yaw: ay, pitch: ap, s: ++me.seq });
    }
    if (input.take('spell') && started) {
      if (frozen) { /* pris dans la glace */ }
      else if (now < (me.cd[e + ':spell'] ?? 0)) { sfx.denied(); pulse('#spells .slot.on'); }
      else {
        me.cd[e + ':spell'] = now + D.spell.cd * H.cd * 1000; vm?.cast('spell'); meAv?.cast('spell'); sfx.spell(e, 1);
        if (e !== 'feu') { if (prefs.fps && vm) vm.tip(tmpO); else if (meAv) meAv.tip(tmpO); { const dd = fwd(ay, ap); fx.rune(tmpO.x + dd.x * 3, tmpO.y + dd.y * 3, tmpO.z + dd.z * 3, .8, glowOf(e, 1.3), 200, { small: true, normal: dd }); } }
        net.send({ t: 'atk', k: 'spell', e, x: b.x, y: b.y, z: b.z, yaw: ay, pitch: ap, s: ++me.seq });
      }
    }
    if (now - me.sendT > 33) {
      me.sendT = now;
      net.send({ t: 'in', x: +b.x.toFixed(3), y: +b.y.toFixed(3), z: +b.z.toFixed(3), yaw: +me.yaw.toFixed(3), pitch: +ap.toFixed(3), st: (b.ground ? S.ground : 0) | (b.dashT > 0 ? S.dash : 0) | (b.stun > 0 ? S.stun : 0) | (me.slot ? S.slot : 0) });
    }
    const want = prefs.fov + (b.stun > 0 ? 10 : 0) + Math.max(0, sp - MOVE.speed) * .6 - (prefs.fps ? 0 : 6);
    fov += (Math.max(want, prefs.fov - 6) - fov) * Math.min(1, dt * 6);
    const ready = now >= (me.cd[e + ':spell'] ?? 0) ? 1 : 0;
    if (vm) { vm.group.visible = prefs.fps; vm.update(dt, sp, b.ground, ready); }
    if (meAv) { meAv.root.position.set(b.x, b.y, b.z); meAv.root.rotation.y = me.yaw; meAv.update(dt, b.vx, b.vz, b.ground, b.stun > 0, !!(me.st & S.shield), !prefs.fps, b.root > 0); }
    if (dash && b.dashT > 0) fx.dash(b.x, b.y, b.z, colorOf(me.color));
  } else {
    if (vm) vm.group.visible = false;
    if (meAv) meAv.root.visible = false;
    const k2 = Math.min(1, (now - me.deadT) / 1500);
    const mate = [...others.values()].find(o => o.m && o.info.team === me.team && o.buf.length && !(o.buf.at(-1)!.st & S.out));
    if (mate && now - me.deadT > 1500) {
      const p = mate.m!.root.position, yaw = mate.buf.at(-1)!.yaw;
      camera.position.lerp(new THREE.Vector3(p.x + Math.sin(yaw) * 4.5, p.y + 2.6, p.z + Math.cos(yaw) * 4.5), Math.min(1, dt * 4));
      camera.lookAt(p.x, p.y + 1.2, p.z);
    } else {
      const cx0 = MAP === 'cite' ? 0 : 0, cz0 = MAP === 'cite' ? 12 : 4;
      const cx = me.out ? cx0 + Math.cos(t * .1) * 40 : me.deadX * (1 + k2 * .4), cz = me.out ? cz0 + Math.sin(t * .1) * 40 : me.deadZ * (1 + k2 * .4);
      camera.position.lerp(new THREE.Vector3(cx, 8 + k2 * 13, cz), Math.min(1, dt * 3));
      camera.lookAt(me.out ? cx0 : me.deadX * .5, 2, me.out ? cz0 : me.deadZ * .5);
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
    const B = o.buf; if (!B.length) { o.m.update(dt, 0, 0, true, false, false, false, false); continue; }
    let s = B[B.length - 1], x = s.x, y = s.y, z = s.z, yaw = s.yaw;
    for (let i = B.length - 2; i >= 0; i--) if (B[i].t <= rt) {
      const A = B[i], Cc = B[i + 1], u = Math.min(1, (rt - A.t) / Math.max(1, Cc.t - A.t));
      x = A.x + (Cc.x - A.x) * u; y = A.y + (Cc.y - A.y) * u; z = A.z + (Cc.z - A.z) * u;
      yaw = A.yaw + Math.atan2(Math.sin(Cc.yaw - A.yaw), Math.cos(Cc.yaw - A.yaw)) * u; s = A; break;
    }
    const vx = dt > 0 ? (x - o.last.x) / dt : 0, vz = dt > 0 ? (z - o.last.z) / dt : 0; o.last.set(x, y, z);
    o.m.root.position.set(x, y, z); o.m.root.rotation.y = yaw;
    const st = s.st, alive = !(st & S.out);
    o.m.setSlot(st & S.slot ? 1 : 0);
    const cl = Math.min(1, 12 / (Math.hypot(vx, vz) || 1));
    o.m.update(dt, vx * cl, vz * cl, !!(st & S.ground), !!(st & S.stun), !!(st & S.shield), alive, !!(st & S.root));
    if (alive && st & S.dash) fx.dash(x, y, z, colorOf(o.info.color));
    if (alive && st & S.burn) for (let i = 0; i < 2; i++) P.glow.add({ x: x + (Math.random() - .5) * .7, y: y + .2 + Math.random() * 1.6, z: z + (Math.random() - .5) * .7, vy: 1.6, life: .45, s0: .5, s1: .1, c0: new THREE.Color(4, 2, .5), c1: new THREE.Color(1.2, .2, .03), drag: 1 });
  }

  // projectiles (vol simulé dans la page en attendant l'impact décidé par le serveur)
  for (const [k, p] of projs) {
    if (now > p.until) { p.b.dispose(); projs.delete(k); continue; }
    const st = ELEMS[p.e].bolt.speed * dt;
    p.x += p.dx * st; p.y += p.dy * st; p.z += p.dz * st;
    if (p.y < Math.max(0, terrainH(p.x, p.z)) || solidAt(p.x, p.y, p.z)) { p.x -= p.dx * st; p.y -= p.dy * st; p.z -= p.dz * st; p.dx = p.dy = p.dz = 0; }
    p.b.update(p.x, p.y, p.z, dt);
  }
  // barre de sorts : temps de recharge
  const slots = $$('#spells .slot');
  me.el.forEach((e, i) => {
    const left = Math.max(0, (me.cd[e + ':spell'] ?? 0) - now), cdm = ELEMS[e].spell.cd * H.cd * 1000;
    const el = slots[i]; if (!el) return;
    (el.querySelector('.cd') as HTMLElement).style.setProperty('--p', `${Math.min(1, left / cdm) * 100}%`);
    el.classList.toggle('ready', left <= 0);
    if (i === me.slot) { ($('#b-spell .cd') as HTMLElement).style.setProperty('--p', `${Math.min(1, left / cdm) * 100}%`); $('#b-spell').classList.toggle('wait', left > 0); }
  });
  const dashP = `${b.dashCd / (MOVE.dashCd * H.dash) * 100}%`;
  ($('#b-dash .cd') as HTMLElement).style.setProperty('--p', dashP); ($('#dash .cd') as HTMLElement).style.setProperty('--p', dashP);
}
function pulse(sel: string) { const e = document.querySelector(sel) as HTMLElement | null; if (!e) return; e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake'); }

/** Visée assistée (tactile). */
const started0 = () => !!me.body && performance.now() >= me.startAt;
/** Un adversaire visible près du centre de l'écran (angle en radians, distance max) ? */
function nearTarget(ang: number, maxD = 34) {
  if (!me.body) return false;
  const f = fwd(me.yaw, me.pitch), ex = me.body.x, ey = me.body.y + MOVE.eye, ez = me.body.z;
  for (const o of others.values()) {
    const B = o.buf; if (!o.m || o.info.team === me.team || !B.length || B.at(-1)!.st & S.out) continue;
    const p = o.m.root.position, dx = p.x - ex, dy = p.y + 1 - ey, dz = p.z - ez, d = Math.hypot(dx, dy, dz);
    if (d > maxD || d < 1) continue;
    const c = (dx * f.x + dy * f.y + dz * f.z) / d;
    if (c > Math.cos(ang + .5 / d) && !segBlocked(ex, ey, ez, p.x, p.y + 1, p.z)) return true;
  }
  return false;
}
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
show('title');
requestAnimationFrame(() => { $('#loading').style.opacity = '0'; setTimeout(() => $('#loading').remove(), 600); });
frame();
if (params.has('train')) $('#train').click();
void colOf; void (null as unknown as Cast);

// pour les tests automatiques
(window as any).__game = { me, others, net, camera, get screen() { return screen; }, input, engine, get world() { return world; }, fx, P, swapTo, useMap, prefs };
