// ============================================================
// Les héros (modèles KayKit Adventurers, CC0) animés : course, sauts, sorts, coups reçus.
// Une cape à la couleur du joueur, un anneau au sol, une étiquette avec la vie ou la jauge.
// Et, en vue à la première personne, le bâton tenu en main.
// ============================================================
import * as THREE from 'three';
import { ELEMS, type ElemId } from '../shared/elements';
import { HEROES, type HeroId } from '../shared/heroes';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { QUALITY } from './engine';

export const COLORS = ['#3f86ff', '#ff4f5e', '#2fc46b', '#ffb020', '#a066ff', '#16c2c9', '#ff6fb5', '#8a9bb8'];
export const colorOf = (i: number) => new THREE.Color(COLORS[i % COLORS.length]);
/** Règle de la manche : élimination aux points de vie (kill) ou jauge d'éjection avec une limite (max, 0 = aucune). */
export const pctCfg = { max: 150, kill: false };
/** Couleur de la jauge / de la vie restante selon le danger. */
export const pctColor = (p: number, hp = 100) => {
  const r = pctCfg.kill ? p / hp : pctCfg.max ? p / pctCfg.max : p / 150;
  return r < .3 ? '#ffffff' : r < .55 ? '#ffe066' : r < .8 ? '#ff9f43' : '#ff4d4d';
};
const std = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: .8, ...o });
const glowM = (e: ElemId, k = 4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(ELEMS[e].color).multiplyScalar(k), toneMapped: false });
const gemM = (e: ElemId) => { const c = new THREE.Color(ELEMS[e].color); return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.3, roughness: .45, metalness: .2, flatShading: true }); };
const GLOW_TEX = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const glowSprite = (s: number) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW_TEX, color: new THREE.Color(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); sp.scale.setScalar(s); return sp; };


/** Étiquette au-dessus d'un héros : pastille du nom, puis barre de vie (élimination) ou jauge (éjection). */
function tag(name: string, pct: number, hp: number, color: string, ally: boolean, stats = true) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 176; const x = c.getContext('2d')!;
  const rr = (X: number, Y: number, W: number, H: number, R: number) => { x.beginPath(); x.roundRect(X, Y, W, H, R); };
  x.font = '800 54px Rubik, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const w = Math.min(500, x.measureText(name).width + 70);
  rr(256 - w / 2, 6, w, 76, 38); x.fillStyle = 'rgba(14,16,28,.78)'; x.fill();
  rr(256 - w / 2 + 10, 20, 14, 48, 7); x.fillStyle = color; x.fill();
  x.fillStyle = ally ? '#8fe3ff' : '#ffffff'; x.fillText(name, 256 + 8, 46);
  if (!stats) { /* nom seul (menus) */ }
  else if (pctCfg.kill) {
    const left = Math.max(0, 1 - pct / hp);
    rr(96, 100, 320, 40, 20); x.fillStyle = 'rgba(14,16,28,.78)'; x.fill();
    rr(104, 108, 304 * left, 24, 12); x.fillStyle = left > .5 ? '#5ee07a' : left > .25 ? '#ffc23d' : '#ff4d4d'; x.fill();
  } else {
    x.font = '900 62px Rubik, system-ui, sans-serif'; x.lineWidth = 12; x.strokeStyle = 'rgba(14,16,28,.85)'; x.lineJoin = 'round';
    const txt = `${pct}%`; x.strokeText(txt, 256, 130); x.fillStyle = pctColor(pct); x.fillText(txt, 256, 130);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/** Bâton torsadé : un tube le long d'une courbe, avec une crosse qui enserre le cristal. */
function staffGeo(len: number) {
  const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(.02, len * .35, .01), new THREE.Vector3(-.03, len * .7, 0), new THREE.Vector3(.04, len * .92, .02), new THREE.Vector3(.13, len * 1.02, 0), new THREE.Vector3(.1, len * 1.1, 0), new THREE.Vector3(-.02, len * 1.08, 0)];
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, .03, 7);
  const p = g.attributes.position as THREE.BufferAttribute;
  // épaissir en bas, affiner en haut
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / len; void y; }
  return g;
}
const crystalGeo = (() => { const g = new THREE.OctahedronGeometry(.1, 0); g.scale(.8, 1.6, .8); return g; })();


/** L'arme en main est à 50 cm de l'œil : quelle que soit la lumière (feu au sol, explosion, torche),
 *  elle ne doit jamais devenir plus claire que ce plafond, sinon elle « brûle » l'image (écran blanc). */
function capLight(m: THREE.Material, lim: number) {
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(${lim.toFixed(2)}));`); };
  m.customProgramCacheKey = () => 'cap' + lim;
}
export class Viewmodel {
  group = new THREE.Group(); private staff = new THREE.Group(); private crystal: THREE.Mesh; private core: THREE.Mesh; private halo: THREE.Mesh; private motes: THREE.Mesh[] = [];
  private t = 0; private kick = 0; private pop = 0; private col = new THREE.Color(); private target = new THREE.Color(); private bobX = 0; private bobY = 0;
  private tipY = 1.43; private baseY = -1.32;
  constructor(private camera: THREE.Camera, color: number, public el: [ElemId, ElemId], weapon?: THREE.Object3D, wname = '') {
    const sleeveC = new THREE.Color(COLORS[color % COLORS.length]).multiplyScalar(.8);
    let grip = .5;
    if (weapon) {
      // l'arme du skin (KayKit), redressée et mise à l'échelle, poignée en bas
      const w = weapon.clone(true), box = new THREE.Box3().setFromObject(w), sz = box.getSize(new THREE.Vector3());
      if (sz.z > sz.y && sz.z > sz.x) w.rotation.x = -Math.PI / 2;
      const len = ({ w_staff: 1.45, w_sword: 1.08, w_axe: 1.02, w_dagger: .64, w_crossbow: .78 } as Record<string, number>)[wname] ?? 1;
      const holder = new THREE.Group(); holder.add(w); holder.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(holder), s2 = b2.getSize(new THREE.Vector3()), k = len / Math.max(.01, s2.y);
      holder.scale.setScalar(k); holder.position.y = -b2.min.y * k; holder.position.x = -(b2.min.x + b2.max.x) / 2 * k; holder.position.z = -(b2.min.z + b2.max.z) / 2 * k;
      w.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { const mt = (m.material as THREE.MeshStandardMaterial).clone(); mt.metalness = 0; mt.roughness = .55; if (mt.map) mt.map.colorSpace = THREE.SRGBColorSpace; m.material = mt; } });
      this.staff.add(holder);
      this.tipY = len + .14; grip = len * .2; this.baseY = -.12 - len;
    } else {
      const wood = std('#6e4b2c', { roughness: .6 });
      const g = new THREE.Mesh(staffGeo(1.25), wood); this.staff.add(g);
      for (const y of [.55, .62, 1.05]) { const r = new THREE.Mesh(new THREE.TorusGeometry(.036, .012, 6, 14), std('#d9b25a', { metalness: .7, roughness: .35 })); r.rotation.x = Math.PI / 2; r.position.y = y; this.staff.add(r); }
    }
    this.crystal = new THREE.Mesh(crystalGeo, gemM(el[0])); this.crystal.position.set(.05, this.tipY, 0); this.crystal.scale.setScalar(.85); this.staff.add(this.crystal);
    this.core = new THREE.Mesh(crystalGeo, glowM(el[0], 3)); this.core.scale.setScalar(.45); this.crystal.add(this.core);
    this.halo = glowSprite(.5) as unknown as THREE.Mesh;
    this.halo.position.copy(this.crystal.position); this.staff.add(this.halo);
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.012, 6, 4), glowM(el[0], 5)); this.staff.add(m); this.motes.push(m); }
    // main et manche
    const dy = grip - .5;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(.06, 12, 10), std('#e2b994')); hand.scale.set(1, 1.3, 1); hand.position.set(.0, .5 + dy, .02); this.staff.add(hand);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(.075, .13, .6, 12), std(sleeveC)); sleeve.position.set(.12, .3 + dy, .2); sleeve.rotation.set(.9, 0, -.5); this.staff.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(.085, .015, 6, 14), std('#e8c46a', { metalness: .6, roughness: .4 })); cuff.position.set(.05, .43 + dy, .1); cuff.rotation.set(.9 + Math.PI / 2, 0, -.5); this.staff.add(cuff);
    this.staff.position.set(.52, this.baseY, -.95); this.staff.rotation.set(-.1, .2, .1);
    this.group.add(this.staff);
    this.group.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.depthTest = true; if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) capLight(m, o === this.crystal ? 2.2 : 1); } o.renderOrder = 5; o.frustumCulled = false; });
    camera.add(this.group);
    this.setSlot(0, true);
  }
  setSlot(i: number, now = false) {
    const e = this.el[i]; this.target.set(ELEMS[e].color); if (now) this.col.copy(this.target); else this.pop = 1;
  }
  cast(k: 'bolt' | 'spell') { this.kick = k === 'spell' ? 1.6 : 1; }
  tip(out: THREE.Vector3) { return this.crystal.getWorldPosition(out); }
  update(dt: number, speed: number, ground: boolean, ready: number) {
    this.t += dt;
    this.kick = Math.max(0, this.kick - dt * 6); this.pop = Math.max(0, this.pop - dt * 3);
    this.col.lerp(this.target, Math.min(1, dt * 10));
    const gm = this.crystal.material as THREE.MeshStandardMaterial; gm.color.copy(this.col); gm.emissive.copy(this.col); gm.emissiveIntensity = .9 + this.pop * 1.5 + ready * .5;
    (this.core.material as THREE.MeshBasicMaterial).color.copy(this.col).multiplyScalar(2.2 + this.pop * 2 + ready);
    (this.halo.material as THREE.SpriteMaterial).color.copy(this.col).multiplyScalar(.5 + this.pop + ready * .25);
    this.halo.scale.setScalar(.5 * (1 + Math.sin(this.t * 5) * .1 + this.pop * .8 + this.kick * .4 + ready * .2));
    this.crystal.rotation.y += dt * (1.8 + this.pop * 14); this.crystal.position.y = this.tipY + Math.sin(this.t * 2.6) * .015;
    this.motes.forEach((m, i) => {
      const a = this.t * (1.6 + i * .3) + i * 1.57, r = .11 + Math.sin(this.t * 2 + i) * .02;
      m.position.set(.05 + Math.cos(a) * r, this.tipY + Math.sin(a * 1.3) * .08, Math.sin(a) * r);
      (m.material as THREE.MeshBasicMaterial).color.copy(this.col).multiplyScalar(5);
    });
    const w = ground ? Math.min(1, speed / 6.6) : 0;
    this.bobX += (Math.sin(this.t * 9) * .018 * w - this.bobX) * Math.min(1, dt * 10);
    this.bobY += (Math.abs(Math.cos(this.t * 9)) * .02 * w - this.bobY) * Math.min(1, dt * 10);
    const k = this.kick > 1 ? 1 : this.kick, sp = this.kick > 1 ? (this.kick - 1) * 1.6 : 0;
    this.staff.position.set(.52 + this.bobX - k * .08, this.baseY + this.bobY + (ground ? 0 : .03) + sp * .14, -.95 - k * .16 - sp * .14);
    this.staff.rotation.set(-.1 - k * .22 - sp * .3, .2 + k * .06, .1 - k * .05);
  }
}


// ---------- les héros animés ----------
let MODELS: Record<string, GLTF> = {};
let CLIPS: Record<string, THREE.AnimationClip> = {};
/** Animations propres à un modèle (ex. le perso VRoid, dont le squelette n'a pas les mêmes noms d'os). */
let MODEL_CLIPS: Record<string, Record<string, THREE.AnimationClip>> = {};
/** Os du haut du corps : les animations de sort s'y superposent pendant qu'on court. */
const UPPER = /^(spine|chest|head|upperarm|lowerarm|wrist|hand|handslot|elbowIK|handIK|J_Bip_C_(Spine|Chest|UpperChest|Neck|Head)|J_Bip_[LR]_(Shoulder|UpperArm|LowerArm|Hand))/;
function buildClips(clips: THREE.AnimationClip[]) {
  const out: Record<string, THREE.AnimationClip> = {};
  for (const c of clips) {
    const cc = c.clone(); cc.tracks = cc.tracks.filter(t => !t.name.startsWith('root.') || !t.name.endsWith('.position'));
    out[c.name] = cc;
    if (/Shoot|Chop|Throw|Spellcast_Raise/.test(c.name)) { const u = cc.clone(); u.name = c.name + '@up'; u.tracks = u.tracks.filter(t => UPPER.test(t.name)); out[u.name] = u; }
  }
  return out;
}
export function setHeroModels(models: Record<string, GLTF>, clips: THREE.AnimationClip[]) {
  MODELS = models; CLIPS = buildClips(clips); MODEL_CLIPS = {};
  for (const [n, g] of Object.entries(models)) if (g.animations?.length) MODEL_CLIPS[n] = buildClips(g.animations);
}
// ---------- rendu « anime » (perso VRoid) : aplats d'ombre + contour ----------
let GRAD: THREE.DataTexture | null = null;
const toonGrad = () => {
  if (GRAD) return GRAD;
  GRAD = new THREE.DataTexture(new Uint8Array([168, 160, 178, 255, 255, 255, 255, 255]), 2, 1);
  GRAD.minFilter = GRAD.magFilter = THREE.NearestFilter; GRAD.generateMipmaps = false; GRAD.needsUpdate = true; return GRAD;
};
let OUTLINE: THREE.MeshBasicMaterial | null = null;
/** Contour par coque inversée : épaisseur qui grandit avec la distance (lisible de loin, fin de près). */
const outlineMat = () => {
  if (OUTLINE) return OUTLINE;
  OUTLINE = new THREE.MeshBasicMaterial({ color: '#2a2333', side: THREE.BackSide });
  OUTLINE.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float dd = length((modelViewMatrix * vec4(0., 1., 0., 1.)).xyz); transformed += normal * clamp(dd * .0011, .0025, .03); }`);
  };
  return OUTLINE;
};
function toonify(m: THREE.Mesh) {
  const src = m.material as THREE.MeshBasicMaterial, kind = src.name;
  // en qualité « Fluide », pas de contour (13 000 triangles de moins par perso)
  if (kind === 'outline') { m.material = outlineMat(); m.castShadow = false; m.receiveShadow = false; m.visible = QUALITY !== 'low'; return; }
  if (kind === 'face' || kind === 'face_blend') {
    const mat = src.clone(); mat.color.setScalar(.93);
    if (kind === 'face_blend') { mat.transparent = true; mat.depthWrite = false; } else { mat.alphaTest = .5; mat.transparent = false; }
    m.material = mat; m.castShadow = false; m.receiveShadow = false; return;
  }
  m.material = new THREE.MeshToonMaterial({ name: kind, map: src.map, gradientMap: toonGrad(), alphaTest: .5, side: THREE.DoubleSide });
  m.castShadow = true; m.receiveShadow = true;
}
export const heroesReady = () => Object.keys(MODELS).length > 0;
const ringGeo = new THREE.RingGeometry(.52, .66, 40).rotateX(-Math.PI / 2);

export class HeroAvatar {
  root = new THREE.Group(); private model: THREE.Object3D; private mixer: THREE.AnimationMixer; private label: THREE.Sprite | null = null;
  private acts = new Map<string, THREE.AnimationAction>(); private cur = ''; private over: THREE.AnimationAction | null = null; private overT = 0;
  private hand: THREE.Object3D; private orb: THREE.Mesh; private halo: THREE.Mesh; private ring: THREE.Mesh;
  private ice: THREE.Mesh; private shield: THREE.Mesh; private t = Math.random() * 10; private slot = 0; private ally = false; private pct = -1;
  private wasAlive = true; private hitT = 0;
  readonly hp: number;
  private stats: boolean;
  constructor(private scene: THREE.Scene, private name: string, color: number, public el: [ElemId, ElemId], public hero: HeroId, opts: { label?: boolean; stats?: boolean } = {}) {
    const H = HEROES[hero], key = MODELS[H.model] ? H.model : Object.keys(MODELS)[0], g = MODELS[key]; this.hp = H.hp; this.stats = opts.stats !== false;
    const col = new THREE.Color(COLORS[color % COLORS.length]);
    // si le modèle n'a pas pu être chargé : une silhouette simple plutôt que rien
    this.model = g ? skClone(g.scene) : new THREE.Mesh(new THREE.CapsuleGeometry(.35, 1, 6, 12), new THREE.MeshStandardMaterial({ color: col })); this.model.rotation.y = Math.PI; this.root.add(this.model);
    // garder l'équipement du héros, cacher le reste ; la cape prend la couleur du joueur
    const keep = new Set(H.gear);
    this.model.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const skinned = (m as THREE.SkinnedMesh).isSkinnedMesh;
      if (!skinned && !keep.has(m.name)) { m.visible = false; return; }
      m.frustumCulled = false;
      if (H.toon) { toonify(m); return; }
      m.castShadow = true; m.receiveShadow = true;
      const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.metalness = 0; mat.roughness = .62;
      if (mat.map) { mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.anisotropy = 4; }
      if (/Cape/.test(m.name)) mat.color.copy(col).lerp(new THREE.Color('#ffffff'), .25).multiplyScalar(1.6);
      m.material = mat;
    });
    // taille : environ 1,75 m comme la boîte de collision
    const box = new THREE.Box3().setFromObject(this.model), h = box.max.y - box.min.y || 1;
    this.model.scale.setScalar(1.78 / h); this.model.position.y = -box.min.y * 1.78 / h;
    this.root.updateMatrixWorld(true);
    this.hand = this.model.getObjectByName('handslotr') ?? this.model.getObjectByName('handr') ?? this.model;
    // l'orbe de l'élément en main
    const c0 = new THREE.Color(ELEMS[el[0]].color);
    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(.09, 1), new THREE.MeshBasicMaterial({ color: c0.clone().multiplyScalar(3), toneMapped: false }));
    this.halo = glowSprite(.55) as unknown as THREE.Mesh; (this.halo.material as THREE.SpriteMaterial).color.copy(c0).multiplyScalar(.7);
    this.root.add(this.orb, this.halo);
    // anneau de couleur au sol
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.4), transparent: true, opacity: .85, depthWrite: false, toneMapped: false }));
    this.ring.position.y = .04; this.ring.renderOrder = 2; this.root.add(this.ring);
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const [n, clip] of Object.entries((key && MODEL_CLIPS[key]) || CLIPS)) {
      const a = this.mixer.clipAction(clip); this.acts.set(n, a);
      if (/Hit|Jump_Start|Jump_Land|Shoot|Chop|Throw|Spellcast_Raise|Cheer|Death|Dodge/.test(n)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    }
    this.play('Idle', 0);
    this.ice = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 1), new THREE.MeshStandardMaterial({ color: '#bfefff', roughness: .4, transparent: true, opacity: .55, emissive: new THREE.Color('#2a8cc0'), emissiveIntensity: .5, flatShading: true }));
    this.ice.scale.set(.75, 1.15, .75); this.ice.position.y = .95; this.ice.visible = false; this.root.add(this.ice);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(.7, .9, 1.2), transparent: true, opacity: .12, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shield.position.y = .95; this.shield.visible = false; this.root.add(this.shield);
    if (opts.label !== false) {
      this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tag(name, 0, this.hp, COLORS[color % COLORS.length], false, this.stats), depthTest: false, transparent: true }));
      this.label.scale.set(1.7, .58, 1); this.label.position.y = 2.45; this.label.renderOrder = 10; this.root.add(this.label);
    }
    this.colorHex = COLORS[color % COLORS.length];
    scene.add(this.root);
  }
  private colorHex: string;
  /** Joue une animation de tout le corps (fondu enchaîné). */
  play(n: string, fade = .18) {
    if (n === this.cur) return; const a = this.acts.get(n); if (!a) return;
    const prev = this.acts.get(this.cur); this.cur = n;
    a.reset().setEffectiveWeight(1).play(); if (prev && fade) prev.crossFadeTo(a, fade, false); else if (prev) prev.stop();
  }
  setAlly(a: boolean) { this.ally = a; this.setLabel(Math.max(0, this.pct), true); }
  setLabel(pct: number, force = false) {
    if (!this.label || (pct === this.pct && !force)) return; this.pct = pct;
    this.label.material.map?.dispose(); this.label.material.map = tag(this.name, pct, this.hp, this.colorHex, this.ally, this.stats); this.label.material.needsUpdate = true;
  }
  setSlot(i: number) {
    if (i === this.slot) return; this.slot = i;
    const c = new THREE.Color(ELEMS[this.el[i]].color);
    (this.orb.material as THREE.MeshBasicMaterial).color.copy(c).multiplyScalar(3); (this.halo.material as THREE.SpriteMaterial).color.copy(c).multiplyScalar(.7);
  }
  get elem() { return this.el[this.slot]; }
  /** Un sort : l'animation de tir du héros se superpose au haut du corps. */
  cast(k: 'bolt' | 'spell') {
    const n = (k === 'spell' ? 'Spellcast_Raise' : HEROES[this.hero].shoot) + '@up', a = this.acts.get(n); if (!a) return;
    if (this.over && this.over !== a) this.over.stop();
    this.over = a; a.reset(); a.timeScale = k === 'spell' ? 1.5 : 1.9; a.setEffectiveWeight(4).play(); this.overT = k === 'spell' ? .75 : .45;
  }
  /** Point de départ des sorts (la main). */
  tip(out: THREE.Vector3) { return this.orb.getWorldPosition(out); }
  /** Une pose de vitrine (menus). */
  pose(n: 'Cheer' | 'Idle' | 'Spellcast_Long') { this.play(n, .25); }
  update(dt: number, vx: number, vz: number, ground: boolean, stun: boolean, shield: boolean, alive: boolean, rooted: boolean) {
    this.root.visible = alive; if (!alive) { this.wasAlive = false; return; }
    this.t += dt; this.overT = Math.max(0, this.overT - dt);
    // la course selon la direction par rapport au regard : avant, arrière, de côté
    const yaw = this.root.rotation.y, f = -vx * Math.sin(yaw) - vz * Math.cos(yaw), s = vx * Math.cos(yaw) - vz * Math.sin(yaw), sp = Math.hypot(vx, vz);
    if (stun && this.hitT <= 0) this.hitT = .5; this.hitT -= dt;
    let want = 'Idle';
    if (stun) want = 'Hit_A';
    else if (!ground) want = 'Jump_Idle';
    else if (sp > .8) want = Math.abs(s) > Math.abs(f) * 1.3 ? (s > 0 ? 'Running_Strafe_Right' : 'Running_Strafe_Left') : f < -.5 ? 'Walking_Backwards' : sp < 3.2 ? 'Walking_A' : 'Running_A';
    this.play(want, stun ? .06 : .16);
    const run = this.acts.get(this.cur);
    if (run && /Running|Walking/.test(this.cur)) run.timeScale = THREE.MathUtils.clamp(sp / (this.cur === 'Walking_A' || this.cur === 'Walking_Backwards' ? 2.4 : 6.2), .7, 1.6);
    if (this.over) { this.over.setEffectiveWeight(this.overT > 0 ? 4 * Math.min(1, this.overT * 6) : 0); if (this.overT <= 0) { this.over.stop(); this.over = null; } }
    this.mixer.update(rooted ? 0 : dt);
    // l'orbe flotte devant la main
    this.model.updateMatrixWorld(true);
    this.root.worldToLocal(this.hand.getWorldPosition(this.orb.position));
    this.orb.position.y += .12 + Math.sin(this.t * 4) * .02; this.orb.rotation.y += dt * 3;
    this.halo.position.copy(this.orb.position); this.halo.scale.setScalar(.55 * (1 + Math.sin(this.t * 6) * .1 + this.overT));
    this.ring.visible = ground; (this.ring.material as THREE.MeshBasicMaterial).opacity = .6 + Math.sin(this.t * 3) * .15;
    this.ice.visible = rooted; if (rooted) this.ice.rotation.y += dt * .2;
    this.shield.visible = shield; if (shield) (this.shield.material as THREE.MeshBasicMaterial).opacity = .08 + Math.sin(this.t * 8) * .04;
    this.wasAlive = true;
  }
  dispose() { this.mixer.stopAllAction(); this.scene.remove(this.root); this.label?.material.map?.dispose(); }
}
