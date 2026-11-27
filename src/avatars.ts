// ============================================================
// Les mages : robe à capuche, visage dans l'ombre où brillent deux yeux de la
// couleur de l'élément en main, bâton torsadé surmonté d'un cristal flottant.
// Et le bâton vu à la première personne.
// ============================================================
import * as THREE from 'three';
import { ELEMS, type ElemId } from '../shared/elements';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const COLORS = ['#3d7be0', '#e0504a', '#3fb05e', '#e6a12c', '#9461e0', '#2bb8b3', '#e2659f', '#5d6f8a'];
export const colorOf = (i: number) => new THREE.Color(COLORS[i % COLORS.length]);
/** la limite de jauge de la manche en cours (0 = pas de limite) */
export const pctCfg = { max: 150 };
export const pctColor = (p: number) => { const r = pctCfg.max ? p / pctCfg.max * 150 : p; return r < 40 ? '#ffffff' : r < 80 ? '#ffe066' : r < 120 ? '#ff9f43' : '#ff4d4d'; };
const pctText = (p: number) => pctCfg.max ? `${p} / ${pctCfg.max}` : `${p} %`;
const std = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: .8, ...o });
const glowM = (e: ElemId, k = 4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(ELEMS[e].color).multiplyScalar(k), toneMapped: false });
const gemM = (e: ElemId) => { const c = new THREE.Color(ELEMS[e].color); return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.3, roughness: .15, metalness: .2, flatShading: true }); };
const GLOW_TEX = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const glowSprite = (s: number) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW_TEX, color: new THREE.Color(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); sp.scale.setScalar(s); return sp; };

function tag(name: string, line: string, color: string, ally: boolean) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160; const x = c.getContext('2d')!;
  x.textAlign = 'center'; x.lineJoin = 'round';
  x.font = '600 50px Cinzel, Georgia, serif'; x.lineWidth = 10; x.strokeStyle = 'rgba(10,8,20,.85)'; x.strokeText(name, 256, 56); x.fillStyle = ally ? '#9fe7ff' : '#fff'; x.fillText(name, 256, 56);
  x.font = '700 64px Cinzel, Georgia, serif'; x.lineWidth = 12; x.strokeText(line, 256, 132); x.fillStyle = color; x.fillText(line, 256, 132);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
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

export class Mage {
  root = new THREE.Group(); private body = new THREE.Group(); private label: THREE.Sprite;
  private armR = new THREE.Group(); private armL = new THREE.Group(); private staff = new THREE.Group();
  private crystal: THREE.Mesh; private halo: THREE.Mesh; private eyes: THREE.Mesh[] = []; private ice: THREE.Mesh; private shield: THREE.Mesh;
  private t = Math.random() * 10; private castT = 0; private slot = 0; private ally = false; private pct = 0; private tumble = 0;
  constructor(private scene: THREE.Scene, private name: string, color: number, public el: [ElemId, ElemId]) {
    const c = new THREE.Color(COLORS[color % COLORS.length]), robeM = std(c.clone().multiplyScalar(.8)), trimM = std('#e8c46a', { metalness: .6, roughness: .4 }), dark = std('#1a1424'), inner = std(c.clone().multiplyScalar(.45));
    // robe
    const prof = [[.0, 0], [.56, 0], [.5, .25], [.4, .7], [.33, .98], [.36, 1.2], [.42, 1.38], [.3, 1.5], [.16, 1.56], [0, 1.58]].map(([r, y]) => new THREE.Vector2(r, y));
    const robe = new THREE.Mesh(new THREE.LatheGeometry(prof, 20), robeM); this.body.add(robe);
    const hem = new THREE.Mesh(new THREE.TorusGeometry(.545, .035, 6, 24), trimM); hem.rotation.x = Math.PI / 2; hem.position.y = .04; this.body.add(hem);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(.34, .04, 6, 20), std('#4a3020')); belt.rotation.x = Math.PI / 2; belt.position.y = .97; this.body.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(.1, .09, .04), trimM); buckle.position.set(0, .97, -.35); this.body.add(buckle);
    // pan de robe ouvert devant (doublure sombre)
    const front = new THREE.Mesh(new THREE.PlaneGeometry(.22, .95), inner); front.position.set(0, .48, -.47); front.rotation.x = .12; this.body.add(front);
    // capuche pointue
    const hood = new THREE.Mesh(new THREE.SphereGeometry(.27, 18, 14), robeM); hood.scale.set(1, 1.08, 1.05); hood.position.y = 1.74; this.body.add(hood);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(.18, .42, 12), robeM); tip.position.set(0, 1.9, .2); tip.rotation.x = 1.15; this.body.add(tip);
    const face = new THREE.Mesh(new THREE.CircleGeometry(.2, 18), dark); face.position.set(0, 1.71, -.235); face.rotation.y = Math.PI; this.body.add(face);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(.21, .045, 6, 18), robeM); brim.position.set(0, 1.72, -.215); this.body.add(brim);
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.032, 8, 6), glowM(el[0], 5)); e.scale.set(1.3, .8, .5); e.position.set(sx * .075, 1.73, -.25); this.body.add(e); this.eyes.push(e); }
    // épaulières / col
    const col = new THREE.Mesh(new THREE.TorusGeometry(.3, .07, 8, 20), robeM); col.rotation.x = Math.PI / 2; col.position.y = 1.47; this.body.add(col);
    // bras (manches évasées)
    const sleeve = new THREE.CylinderGeometry(.08, .15, .62, 10); sleeve.translate(0, -.31, 0);
    for (const [arm, sx] of [[this.armR, 1], [this.armL, -1]] as const) {
      arm.position.set(sx * .38, 1.38, 0);
      const s = new THREE.Mesh(sleeve, robeM); arm.add(s);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(.15, .025, 6, 16), trimM); cuff.rotation.x = Math.PI / 2; cuff.position.y = -.6; arm.add(cuff);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(.07, 10, 8), std('#e7c1a0')); hand.position.y = -.66; arm.add(hand);
      this.body.add(arm);
    }
    // bâton dans la main droite
    const sg = new THREE.Mesh(staffGeo(1.7), std('#6b4a2b', { roughness: .7 })); this.staff.add(sg);
    this.crystal = new THREE.Mesh(crystalGeo, gemM(el[0])); this.crystal.position.set(.05, 1.92, 0); this.staff.add(this.crystal);
    this.halo = glowSprite(.7) as unknown as THREE.Mesh; (this.halo.material as THREE.SpriteMaterial).color.set(ELEMS[el[0]].color).multiplyScalar(.6);
    this.halo.position.copy(this.crystal.position); this.staff.add(this.halo);
    this.staff.position.set(0, -.66, 0); this.staff.rotation.x = -.1; this.staff.translateY(-.75);
    this.armR.add(this.staff);
    this.body.traverse(o => { if ((o as THREE.Mesh).isMesh && o !== this.halo) { o.castShadow = true; } });
    this.root.add(this.body);
    // états : bloc de glace, bulle de protection
    this.ice = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 1), new THREE.MeshStandardMaterial({ color: '#bfefff', roughness: .05, transparent: true, opacity: .55, emissive: new THREE.Color('#2a8cc0'), emissiveIntensity: .5, flatShading: true }));
    this.ice.scale.set(.75, 1.15, .75); this.ice.position.y = .95; this.ice.visible = false; this.root.add(this.ice);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(.7, .9, 1.2), transparent: true, opacity: .12, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shield.position.y = .95; this.shield.visible = false; this.root.add(this.shield);
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tag(name, '0 %', '#fff', false), depthTest: false, transparent: true }));
    this.label.scale.set(1.9, .6, 1); this.label.position.y = 2.55; this.label.renderOrder = 10; this.root.add(this.label);
    scene.add(this.root);
  }
  setAlly(a: boolean) { this.ally = a; this.setLabel(this.pct, true); }
  setLabel(pct: number, force = false) {
    if (pct === this.pct && !force) return; this.pct = pct;
    this.label.material.map?.dispose(); this.label.material.map = tag(this.name, pctText(pct), pctColor(pct), this.ally); this.label.material.needsUpdate = true;
  }
  setSlot(i: number) {
    if (i === this.slot) return; this.slot = i;
    const e = this.el[i], col = new THREE.Color(ELEMS[e].color);
    const gm = this.crystal.material as THREE.MeshStandardMaterial; gm.color.copy(col); gm.emissive.copy(col);
    (this.halo.material as THREE.SpriteMaterial).color.copy(col).multiplyScalar(.6);
    for (const m of this.eyes) (m.material as THREE.MeshBasicMaterial).color.copy(col).multiplyScalar(3);
  }
  get elem() { return this.el[this.slot]; }
  cast(k: 'bolt' | 'spell') { this.castT = k === 'spell' ? 1.2 : .7; }
  /** Bout du bâton (pour les souffles de flammes). */
  tip(out: THREE.Vector3) { return this.crystal.getWorldPosition(out); }
  update(dt: number, speed: number, ground: boolean, stun: boolean, shield: boolean, alive: boolean, rooted: boolean) {
    this.root.visible = alive; if (!alive) return;
    this.t += dt; this.castT = Math.max(0, this.castT - dt * 3);
    const walk = Math.min(1, speed / 6), sw = Math.sin(this.t * 10) * walk;
    this.body.position.y = ground ? Math.abs(Math.sin(this.t * 10)) * .05 * walk + Math.sin(this.t * 2) * .015 : .05;
    this.body.rotation.z = sw * .04;
    this.tumble = stun ? this.tumble + dt * 9 : this.tumble * Math.exp(-dt * 10);
    this.body.rotation.x = stun ? Math.sin(this.tumble) * .6 : (ground ? 0 : -.12) + walk * .1;
    this.armL.rotation.x = -sw * .5 + (ground ? 0 : -.6); this.armL.rotation.z = -.15 - (ground ? 0 : .5);
    const c = this.castT;
    this.armR.rotation.x = .35 * sw * .5 - .9 - c * 1.1; this.armR.rotation.z = .12;
    this.crystal.rotation.y += dt * 2.5; this.crystal.position.y = 1.92 + Math.sin(this.t * 3) * .03;
    this.halo.scale.setScalar(.7 * (1 + Math.sin(this.t * 6) * .1 + c * .8));
    this.ice.visible = rooted; if (rooted) this.ice.rotation.y += dt * .2;
    this.shield.visible = shield; if (shield) (this.shield.material as THREE.MeshBasicMaterial).opacity = .08 + Math.sin(this.t * 8) * .04;
  }
  dispose() { this.scene.remove(this.root); this.root.traverse(o => { (o as THREE.Mesh).geometry?.dispose?.(); }); }
}

/** Le bâton tenu à la première personne : crosse en bas à droite, cristal flottant à hauteur d'œil. */
export class Viewmodel {
  group = new THREE.Group(); private staff = new THREE.Group(); private crystal: THREE.Mesh; private core: THREE.Mesh; private halo: THREE.Mesh; private motes: THREE.Mesh[] = [];
  private t = 0; private kick = 0; private pop = 0; private col = new THREE.Color(); private target = new THREE.Color(); private bobX = 0; private bobY = 0;
  constructor(private camera: THREE.Camera, color: number, public el: [ElemId, ElemId]) {
    const sleeveC = new THREE.Color(COLORS[color % COLORS.length]).multiplyScalar(.8);
    const wood = std('#6e4b2c', { roughness: .6 });
    const g = new THREE.Mesh(staffGeo(1.25), wood); this.staff.add(g);
    // anneaux dorés et lanières de cuir
    for (const y of [.55, .62, 1.05]) { const r = new THREE.Mesh(new THREE.TorusGeometry(.036, .012, 6, 14), std('#d9b25a', { metalness: .7, roughness: .35 })); r.rotation.x = Math.PI / 2; r.position.y = y; this.staff.add(r); }
    this.crystal = new THREE.Mesh(crystalGeo, gemM(el[0])); this.crystal.position.set(.05, 1.43, 0); this.crystal.scale.setScalar(.85); this.staff.add(this.crystal);
    this.core = new THREE.Mesh(crystalGeo, glowM(el[0], 3)); this.core.scale.setScalar(.45); this.crystal.add(this.core);
    this.halo = glowSprite(.5) as unknown as THREE.Mesh;
    this.halo.position.copy(this.crystal.position); this.staff.add(this.halo);
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.012, 6, 4), glowM(el[0], 5)); this.staff.add(m); this.motes.push(m); }
    // main et manche
    const hand = new THREE.Mesh(new THREE.SphereGeometry(.06, 12, 10), std('#e2b994')); hand.scale.set(1, 1.3, 1); hand.position.set(.0, .5, .02); this.staff.add(hand);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(.075, .13, .6, 12), std(sleeveC)); sleeve.position.set(.12, .3, .2); sleeve.rotation.set(.9, 0, -.5); this.staff.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(.085, .015, 6, 14), std('#e8c46a', { metalness: .6, roughness: .4 })); cuff.position.set(.05, .43, .1); cuff.rotation.set(.9 + Math.PI / 2, 0, -.5); this.staff.add(cuff);
    this.staff.position.set(.52, -1.32, -.95); this.staff.rotation.set(-.1, .2, .1);
    this.group.add(this.staff);
    this.group.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.depthTest = true; } o.renderOrder = 5; o.frustumCulled = false; });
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
    this.crystal.rotation.y += dt * (1.8 + this.pop * 14); this.crystal.position.y = 1.43 + Math.sin(this.t * 2.6) * .015;
    this.motes.forEach((m, i) => {
      const a = this.t * (1.6 + i * .3) + i * 1.57, r = .11 + Math.sin(this.t * 2 + i) * .02;
      m.position.set(.05 + Math.cos(a) * r, 1.43 + Math.sin(a * 1.3) * .08, Math.sin(a) * r);
      (m.material as THREE.MeshBasicMaterial).color.copy(this.col).multiplyScalar(5);
    });
    const w = ground ? Math.min(1, speed / 6.6) : 0;
    this.bobX += (Math.sin(this.t * 9) * .018 * w - this.bobX) * Math.min(1, dt * 10);
    this.bobY += (Math.abs(Math.cos(this.t * 9)) * .02 * w - this.bobY) * Math.min(1, dt * 10);
    const k = this.kick > 1 ? 1 : this.kick, sp = this.kick > 1 ? (this.kick - 1) * 1.6 : 0;
    this.staff.position.set(.52 + this.bobX - k * .08, -1.32 + this.bobY + (ground ? 0 : .03) + sp * .14, -.95 - k * .16 - sp * .14);
    this.staff.rotation.set(-.1 - k * .22 - sp * .3, .2 + k * .06, .1 - k * .05);
  }
}

// ============================================================
// Le mage animé : le mannequin libre de droits (CC0) avec ses 14 animations,
// habillé d'une capuche, d'une tunique et d'une pèlerine à la couleur du joueur.
// ============================================================
let MODEL: GLTF | null = null;
let CLIPS: Record<string, THREE.AnimationClip> = {};
export function setMageModel(g: GLTF) {
  MODEL = g; CLIPS = {};
  const rest = g.scene.getObjectByName('DEF-hips')?.position.clone() ?? new THREE.Vector3();
  for (const c of g.animations) {
    const cc = c.clone();
    // pas de déplacement venu de l'animation : c'est le jeu qui déplace le mage
    cc.tracks = cc.tracks.filter(t => !(t.name.startsWith('root.') && t.name.endsWith('.position')));
    for (const t of cc.tracks) if (t.name === 'DEF-hips.position') for (let i = 0; i < t.values.length; i += 3) { t.values[i] = rest.x; t.values[i + 1] = rest.y; }
    CLIPS[c.name] = cc;
  }
  const up = /^DEF-(spine|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb)/;
  if (CLIPS.Spell_Simple_Shoot) { const u = CLIPS.Spell_Simple_Shoot.clone(); u.name = 'CastUp'; u.tracks = u.tracks.filter(t => up.test(t.name)); CLIPS.CastUp = u; }
}
export type AnyMage = Mage | KitMage;
export const makeMage = (scene: THREE.Scene, name: string, color: number, el: [ElemId, ElemId]): AnyMage => MODEL ? new KitMage(scene, name, color, el) : new Mage(scene, name, color, el);

export class KitMage {
  root = new THREE.Group(); private model: THREE.Object3D; private mixer: THREE.AnimationMixer; private label: THREE.Sprite;
  private acts = new Map<string, THREE.AnimationAction>(); private cur = ''; private castA: THREE.AnimationAction | null = null;
  private hand: THREE.Object3D; private staff = new THREE.Group(); private crystal: THREE.Mesh; private halo: THREE.Mesh; private eyes: THREE.Mesh[] = [];
  private ice: THREE.Mesh; private shield: THREE.Mesh; private t = Math.random() * 10; private castT = 0; private slot = 0; private ally = false; private pct = -1;
  private v = new THREE.Vector3();
  constructor(private scene: THREE.Scene, private name: string, color: number, public el: [ElemId, ElemId]) {
    const c = new THREE.Color(COLORS[color % COLORS.length]);
    const robeM = std(c.clone().multiplyScalar(.85), { roughness: .75 }), trimM = std('#f0cf7a', { metalness: .5, roughness: .4 }), inner = std(c.clone().multiplyScalar(.4));
    this.model = skClone(MODEL!.scene); this.model.rotation.y = Math.PI; this.root.add(this.model);
    this.model.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      m.castShadow = true; m.frustumCulled = false;
      const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.metalness = 0; mat.roughness = .7;
      mat.color.copy(/Joint/i.test(mat.name) ? new THREE.Color('#2b2335') : new THREE.Color('#efe6da').lerp(c, .25)); m.material = mat;
    });
    this.root.updateMatrixWorld(true);
    const bone = (n: string) => this.model.getObjectByName(n) ?? this.model;
    const head = bone('DEF-head'), hips = bone('DEF-hips'), chest = bone('DEF-spine003'); this.hand = bone('DEF-handR');
    /** construit une pièce dans le repère du mage puis l'accroche à un os (elle suit l'animation) */
    const wear = (b: THREE.Object3D, build: (g: THREE.Group) => void) => { const g = new THREE.Group(); build(g); this.root.add(g); this.root.updateMatrixWorld(true); b.attach(g); };
    const hp = head.getWorldPosition(new THREE.Vector3()), wp = hips.getWorldPosition(new THREE.Vector3()), cp = chest.getWorldPosition(new THREE.Vector3());
    wear(head, g => {
      g.position.copy(hp).add(new THREE.Vector3(0, .12, .01));
      const hood = new THREE.Mesh(new THREE.SphereGeometry(.17, 18, 14), robeM); hood.scale.set(1, 1.12, 1.08); g.add(hood);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(.11, .3, 12), robeM); tip.position.set(0, .1, .14); tip.rotation.x = 1.2; g.add(tip);
      const face = new THREE.Mesh(new THREE.CircleGeometry(.125, 18), std('#141019')); face.position.set(0, -.01, -.17); face.rotation.y = Math.PI; g.add(face);
      const brim = new THREE.Mesh(new THREE.TorusGeometry(.13, .03, 6, 18), robeM); brim.position.set(0, 0, -.16); g.add(brim);
      for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(.022, 8, 6), glowM(el[0], 5)); e.scale.set(1.3, .8, .5); e.position.set(sx * .05, .005, -.175); g.add(e); this.eyes.push(e); }
    });
    wear(chest, g => {
      g.position.copy(cp);
      const prof = [[.05, .3], [.16, .26], [.26, .12], [.31, -.06], [.3, -.12]].map(([r, y]) => new THREE.Vector2(r, y));
      const cape = new THREE.Mesh(new THREE.LatheGeometry(prof, 18), robeM); cape.material.side = THREE.DoubleSide; g.add(cape);
      const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(.045), trimM); clasp.position.set(0, .2, -.17); g.add(clasp);
    });
    wear(hips, g => {
      g.position.copy(wp);
      const prof = [[.19, .14], [.2, .02], [.25, -.2], [.31, -.42], [.33, -.5]].map(([r, y]) => new THREE.Vector2(r, y));
      const tunic = new THREE.Mesh(new THREE.LatheGeometry(prof, 20, 0, Math.PI * 2), robeM); tunic.material.side = THREE.DoubleSide; g.add(tunic);
      const hem = new THREE.Mesh(new THREE.TorusGeometry(.325, .02, 6, 24), trimM); hem.rotation.x = Math.PI / 2; hem.position.y = -.49; g.add(hem);
      const belt = new THREE.Mesh(new THREE.TorusGeometry(.2, .035, 6, 20), std('#4a3020')); belt.rotation.x = Math.PI / 2; belt.position.y = .08; g.add(belt);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(.08, .07, .03), trimM); buckle.position.set(0, .08, -.21); g.add(buckle);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(.16, .5), inner); panel.position.set(0, -.2, -.262); panel.rotation.set(-.2, Math.PI, 0); g.add(panel);
    });
    // le bâton suit la main mais reste droit
    const sg = new THREE.Mesh(staffGeo(1.6), std('#6b4a2b', { roughness: .7 })); this.staff.add(sg);
    this.crystal = new THREE.Mesh(crystalGeo, gemM(el[0])); this.crystal.position.set(.05, 1.8, 0); this.staff.add(this.crystal);
    this.halo = glowSprite(.7) as unknown as THREE.Mesh; (this.halo.material as THREE.SpriteMaterial).color.set(ELEMS[el[0]].color).multiplyScalar(.6);
    this.halo.position.copy(this.crystal.position); this.staff.add(this.halo);
    sg.castShadow = this.crystal.castShadow = true; this.root.add(this.staff);
    this.root.traverse(o => { if ((o as THREE.Mesh).isMesh && o !== this.halo) o.castShadow = true; });
    // animations
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const [n, clip] of Object.entries(CLIPS)) {
      const a = this.mixer.clipAction(clip); this.acts.set(n, a);
      if (/Hit|Jump_Start|Jump_Land|Shoot|CastUp/.test(n)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    }
    this.castA = this.acts.get('CastUp') ?? null;
    this.play('Idle_Loop', 0);
    // états : bloc de glace, bulle de protection, étiquette
    this.ice = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 1), new THREE.MeshStandardMaterial({ color: '#bfefff', roughness: .05, transparent: true, opacity: .55, emissive: new THREE.Color('#2a8cc0'), emissiveIntensity: .5, flatShading: true }));
    this.ice.scale.set(.75, 1.15, .75); this.ice.position.y = .95; this.ice.visible = false; this.root.add(this.ice);
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(.7, .9, 1.2), transparent: true, opacity: .12, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shield.position.y = .95; this.shield.visible = false; this.root.add(this.shield);
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tag(name, pctText(0), '#fff', false), depthTest: false, transparent: true }));
    this.label.scale.set(1.9, .6, 1); this.label.position.y = 2.5; this.label.renderOrder = 10; this.root.add(this.label);
    scene.add(this.root);
  }
  private play(n: string, fade = .18) {
    if (n === this.cur) return; const a = this.acts.get(n); if (!a) return;
    const prev = this.acts.get(this.cur); this.cur = n;
    a.reset().setEffectiveWeight(1).play(); if (prev && fade) prev.crossFadeTo(a, fade, false); else if (prev) prev.stop();
  }
  setAlly(a: boolean) { this.ally = a; this.setLabel(Math.max(0, this.pct), true); }
  setLabel(pct: number, force = false) {
    if (pct === this.pct && !force) return; this.pct = pct;
    this.label.material.map?.dispose(); this.label.material.map = tag(this.name, pctText(pct), pctColor(pct), this.ally); this.label.material.needsUpdate = true;
  }
  setSlot(i: number) {
    if (i === this.slot) return; this.slot = i;
    const col = new THREE.Color(ELEMS[this.el[i]].color);
    const gm = this.crystal.material as THREE.MeshStandardMaterial; gm.color.copy(col); gm.emissive.copy(col);
    (this.halo.material as THREE.SpriteMaterial).color.copy(col).multiplyScalar(.6);
    for (const m of this.eyes) (m.material as THREE.MeshBasicMaterial).color.copy(col).multiplyScalar(3);
  }
  get elem() { return this.el[this.slot]; }
  cast(k: 'bolt' | 'spell') { this.castT = k === 'spell' ? 1 : .6; if (this.castA) { this.castA.reset().setEffectiveWeight(4).play(); this.castA.timeScale = k === 'spell' ? 1.1 : 1.6; } }
  tip(out: THREE.Vector3) { return this.crystal.getWorldPosition(out); }
  update(dt: number, speed: number, ground: boolean, stun: boolean, shield: boolean, alive: boolean, rooted: boolean) {
    this.root.visible = alive; if (!alive) return;
    this.t += dt; this.castT = Math.max(0, this.castT - dt);
    const want = stun ? 'Hit_Chest' : !ground ? 'Jump_Loop' : speed < .7 ? (this.castT > 0 ? 'Spell_Simple_Idle_Loop' : 'Idle_Loop') : speed < 3.2 ? 'Walk_Loop' : speed < 7.5 ? 'Jog_Fwd_Loop' : 'Sprint_Loop';
    this.play(want, stun ? .08 : .2);
    const run = this.acts.get(this.cur); if (run && /Walk|Jog|Sprint/.test(this.cur)) run.timeScale = THREE.MathUtils.clamp(speed / (this.cur === 'Walk_Loop' ? 2.2 : this.cur === 'Jog_Fwd_Loop' ? 5.5 : 8.5), .7, 1.5);
    if (this.castA) this.castA.setEffectiveWeight(this.castT > 0 ? 4 * Math.min(1, this.castT * 4) : 0);
    this.mixer.update(rooted ? 0 : dt);
    // le bâton dans la main droite, le cristal qui tourne
    this.model.updateMatrixWorld(true);
    this.root.worldToLocal(this.hand.getWorldPosition(this.v));
    this.staff.position.set(this.v.x, this.v.y - .72, this.v.z); this.staff.rotation.x = -.08 - Math.min(1, this.castT * 2) * .45;
    this.crystal.rotation.y += dt * 2.5; this.crystal.position.y = 1.8 + Math.sin(this.t * 3) * .03;
    this.halo.scale.setScalar(.7 * (1 + Math.sin(this.t * 6) * .1 + this.castT * .8));
    this.ice.visible = rooted; if (rooted) this.ice.rotation.y += dt * .2;
    this.shield.visible = shield; if (shield) (this.shield.material as THREE.MeshBasicMaterial).opacity = .08 + Math.sin(this.t * 8) * .04;
  }
  dispose() { this.mixer.stopAllAction(); this.scene.remove(this.root); this.root.traverse(o => { if (!(o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.Mesh).geometry?.dispose?.(); }); }
}
