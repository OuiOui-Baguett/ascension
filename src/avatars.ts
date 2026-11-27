// ============================================================
// Les mages : robe à capuche, visage dans l'ombre où brillent deux yeux de la
// couleur de l'élément en main, bâton torsadé surmonté d'un cristal flottant.
// Et le bâton vu à la première personne.
// ============================================================
import * as THREE from 'three';
import { ELEMS, type ElemId } from '../shared/elements';

export const COLORS = ['#3d7be0', '#e0504a', '#3fb05e', '#e6a12c', '#9461e0', '#2bb8b3', '#e2659f', '#5d6f8a'];
export const colorOf = (i: number) => new THREE.Color(COLORS[i % COLORS.length]);
export const pctColor = (p: number) => p < 40 ? '#ffffff' : p < 80 ? '#ffe066' : p < 120 ? '#ff9f43' : '#ff4d4d';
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
    this.label.material.map?.dispose(); this.label.material.map = tag(this.name, `${pct} %`, pctColor(pct), this.ally); this.label.material.needsUpdate = true;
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
