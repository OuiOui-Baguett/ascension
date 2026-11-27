// ============================================================
// Le décor « bordel bien rangé » : village à colombages, tour de guet, moulin,
// arches de pierre, étal, puits, tonneaux, épave, tente… et les grands arbres
// feuillus et les sapins (dessinés en une fois, qui brûlent, gèlent et tombent).
// ============================================================
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { terrainH, SOLIDS, type Solid } from '../shared/island';

const rnd = (() => { let s = 77; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const std = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, metalness: 0, ...o });
function tex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, rx = 1, ry = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(rx, ry); return t;
}

// ---------- matières ----------
/** Mur à colombages : enduit crème, poutres sombres en croix. */
const timberTex = tex(256, 256, x => {
  x.fillStyle = '#efe3c8'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(120,90,50,${Math.random() * .06})`; x.fillRect(Math.random() * 256, Math.random() * 256, 6, 4); }
  x.strokeStyle = '#5a3a22'; x.lineCap = 'square';
  x.lineWidth = 18; x.strokeRect(9, 9, 238, 238);
  x.lineWidth = 14; x.beginPath(); x.moveTo(128, 0); x.lineTo(128, 256); x.moveTo(0, 128); x.lineTo(256, 128); x.stroke();
  x.lineWidth = 11; x.beginPath(); x.moveTo(12, 12); x.lineTo(124, 124); x.moveTo(244, 12); x.lineTo(132, 124); x.stroke();
});
const roofTex = (base: string, dark: string) => tex(256, 256, x => {
  x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 10; r++) for (let k = 0; k < 9; k++) {
    const w = 32, ox = (r % 2) * 16 + k * w - 16, y = r * 26;
    x.fillStyle = `rgba(0,0,0,${.05 + ((r * 3 + k * 7) % 5) * .03})`; x.beginPath(); x.roundRect(ox + 2, y + 2, w - 4, 26, [0, 0, 8, 8]); x.fill();
    x.fillStyle = dark; x.fillRect(ox, y + 24, w, 3);
  }
});
const stoneBlockTex = tex(256, 256, x => {
  x.fillStyle = '#7e766d'; x.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) for (let k = 0; k < 5; k++) {
    const w = 64, h = 32, ox = (r % 2) * 32 + k * w - 32;
    x.fillStyle = `hsl(30, ${6 + (r * k) % 5}%, ${56 + ((r * 7 + k * 13) % 6) * 4}%)`; x.beginPath(); x.roundRect(ox + 2, r * h + 2, w - 4, h - 4, 4); x.fill();
    x.fillStyle = 'rgba(0,0,0,.14)'; x.fillRect(ox + 3, r * h + h - 7, w - 6, 4);
    if ((r + k) % 4 === 0) { x.fillStyle = 'rgba(90,140,60,.35)'; x.beginPath(); x.ellipse(ox + 20, r * h + 6, 14, 5, 0, 0, 7); x.fill(); }
  }
});
const plankTex = tex(256, 256, x => {
  x.fillStyle = '#a7743f'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) { x.fillStyle = `rgba(0,0,0,${.05 + (i % 3) * .05})`; x.fillRect(i * 32, 0, 32, 256); x.fillStyle = '#5e3d1e'; x.fillRect(i * 32, 0, 3, 256); }
});
const clothTex = tex(128, 128, x => { for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#e9dcc0' : '#c8423a'; x.fillRect(i * 16, 0, 16, 128); } });
const tentTex = tex(128, 128, x => { x.fillStyle = '#d9c8a2'; x.fillRect(0, 0, 128, 128); x.fillStyle = 'rgba(80,60,30,.15)'; for (let i = 0; i < 6; i++) x.fillRect(0, i * 22, 128, 3); });

export const M = {
  timber: std('#ffffff', { map: timberTex }), roofRed: std('#ffffff', { map: roofTex('#a8503a', '#6e2e20'), side: THREE.DoubleSide }), roofBlue: std('#ffffff', { map: roofTex('#5d6f86', '#36414f'), side: THREE.DoubleSide }),
  stone: std('#ffffff', { map: stoneBlockTex }), stoneMoss: std('#ffffff', { map: stoneBlockTex.clone() }), plank: std('#ffffff', { map: plankTex }),
  wood: std('#6f4a2a'), woodDark: std('#4a2f1a'), iron: std('#3b3a3f', { metalness: .6, roughness: .45 }), gold: std('#d9ae52', { metalness: .7, roughness: .35 }),
  cloth: std('#ffffff', { map: clothTex, side: THREE.DoubleSide }), tent: std('#ffffff', { map: tentTex, side: THREE.DoubleSide }),
  glass: std('#8fc6e6', { roughness: .15, metalness: .2, emissive: new THREE.Color('#2a4a66'), emissiveIntensity: .3 }), sail: std('#f1ead8', { side: THREE.DoubleSide }),
};

const PALE = [std('#cdbfab'), std('#b9a994'), std('#dccfbc')];
const box = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
const cylM = (rt: number, rb: number, h: number, m: THREE.Material, seg = 12) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
/** Toit à deux pans (prisme) posé sur un rectangle w × d, faîte selon x. */
function gable(w: number, d: number, h: number, m: THREE.Material) {
  const g = new THREE.BufferGeometry(), hw = w / 2, hd = d / 2;
  const v = [
    -hw, 0, -hd, hw, 0, -hd, hw, h, 0, -hw, 0, -hd, hw, h, 0, -hw, h, 0,     // pan avant
    -hw, 0, hd, -hw, h, 0, hw, h, 0, -hw, 0, hd, hw, h, 0, hw, 0, hd,        // pan arrière
    -hw, 0, -hd, -hw, h, 0, -hw, 0, hd, hw, 0, -hd, hw, 0, hd, hw, h, 0,     // pignons
  ];
  const sl = Math.hypot(hd, h) / 2.2, uw = w / 2.2;
  const uv = [0, 0, uw, 0, uw, sl, 0, 0, uw, sl, 0, sl, 0, 0, 0, sl, uw, sl, 0, 0, uw, sl, uw, 0, 0, 0, .5, .5, 1, 0, 0, 0, 1, 0, .5, .5];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return new THREE.Mesh(g, m);
}
function walls(w: number, h: number, d: number, m: THREE.MeshStandardMaterial) {
  const mm = m.clone(); mm.map = m.map!.clone(); mm.map.repeat.set(Math.max(w, d) / 1.4, h / 1.4); mm.map.needsUpdate = true;
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mm);
}
function windowAt(x: number, y: number, z: number, ry: number) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry;
  g.add(box(.62, .62, .06, M.woodDark), box(.5, .5, .08, M.glass), box(.06, .5, .1, M.woodDark), box(.5, .06, .1, M.woodDark), box(.7, .07, .2, M.woodDark, 0, -.34, .05));
  return g;
}
/** Maison à colombages : murs, toit à deux pans, cheminée, porte, fenêtres. */
function house(cx: number, cz: number, w: number, d: number, wallH: number, roofH: number, roof: THREE.Material, g0: number) {
  const g = new THREE.Group();
  const wl = walls(w, wallH + .3, d, M.timber); wl.position.set(cx, g0 + (wallH + .3) / 2 - .3, cz); g.add(wl);
  const base = box(w + .14, .35, d + .14, M.stone, cx, g0, cz); g.add(base);
  const r = gable(w + .5, d + .6, roofH, roof); r.position.set(cx, g0 + wallH, cz); g.add(r);
  g.add(box(.55, roofH + .9, .55, M.stone, cx + w * .28, g0 + wallH + roofH * .55, cz + d * .18));
  g.add(box(.9, 1.6, .08, M.woodDark, cx + .3, g0 + .8, cz - d / 2 - .03));
  g.add(box(.08, .08, .1, M.gold, cx + .62, g0 + .85, cz - d / 2 - .09));
  g.add(windowAt(cx - w * .27, g0 + 1.45, cz - d / 2 - .05, 0), windowAt(cx + w / 2 + .05, g0 + 1.45, cz, Math.PI / 2), windowAt(cx - w / 2 - .05, g0 + 1.45, cz - d * .15, -Math.PI / 2));
  return g;
}

/** Le dessin d'un obstacle cassable (ou d'une arche entière, ses deux piliers ensemble). */
export function structure(s: Solid, anim: ((t: number, dt: number) => void)[]): THREE.Group | null {
  const g = new THREE.Group();
  if (s.k === 'b') {
    const w = s.x1 - s.x0, d = s.z1 - s.z0, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, g0 = terrainH(cx, cz);
    switch (s.tag) {
      case 'maison': g.add(house(cx, cz, w, d, 2.3, s.top - g0 - 2.3, M.roofRed, g0)); break;
      case 'cabanon': {
        const wl = walls(w, 1.7, d, M.plank as THREE.MeshStandardMaterial); wl.position.set(cx, g0 + .8, cz); g.add(wl);
        const r = gable(w + .4, d + .4, s.top - g0 - 1.65, M.roofBlue); r.position.set(cx, g0 + 1.65, cz); g.add(r);
        g.add(box(.8, 1.3, .06, M.woodDark, cx, g0 + .65, cz - d / 2 - .02));
        for (let i = 0; i < 3; i++) { const l = cylM(.13, .13, .9, M.wood, 8); l.rotation.z = Math.PI / 2; l.position.set(cx + w / 2 + .3, g0 + .14 + i * .24 - (i === 2 ? .1 : 0), cz - .4 + (i % 2) * .26 + (i === 2 ? .13 : 0)); g.add(l); }
        break;
      }
      case 'etal': {
        g.add(box(w, .9, d, M.plank, cx, g0 + .45, cz), box(w + .1, .08, d + .1, M.wood, cx, g0 + .93, cz));
        for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = cylM(.05, .05, 2.3, M.wood, 6); p.position.set(cx + ox * (w / 2 - .06), g0 + 1.15, cz + oz * (d / 2 - .06)); g.add(p); }
        const aw = new THREE.Mesh(new THREE.PlaneGeometry(w + .5, d + .9), M.cloth); aw.rotation.x = -Math.PI / 2 + .25; aw.position.set(cx, g0 + 2.25, cz); g.add(aw);
        const fr = [[.8, .2, .1], [1, .7, .1], [.4, .7, .2], [.9, .35, .5]];
        for (let i = 0; i < 9; i++) { const c = fr[i % 4]; const f = new THREE.Mesh(new THREE.SphereGeometry(.09, 8, 6), std(new THREE.Color(c[0], c[1], c[2]))); f.position.set(cx - w / 2 + .3 + (i % 5) * .45, g0 + 1.03, cz - .15 + Math.floor(i / 5) * .3); g.add(f); }
        g.add(box(.5, .3, .35, M.plank, cx - .7, g0 + 1.12, cz + .2), box(.45, .28, .35, M.plank, cx + .75, g0 + 1.11, cz + .25));
        break;
      }
      case 'barriere': {
        const along = w > d, L = Math.max(w, d), n = Math.round(L / 1);
        for (let i = 0; i <= n; i++) { const p = cylM(.06, .07, 1, M.wood, 6); const u = -L / 2 + i * L / n; p.position.set(cx + (along ? u : 0), g0 + .45, cz + (along ? 0 : u)); g.add(p); }
        for (const y of [.4, .75]) { const r = box(along ? L : .06, .08, along ? .06 : L, M.wood, cx, g0 + y, cz); r.rotation.y = (rnd() - .5) * .04; g.add(r); }
        break;
      }
      case 'tente': {
        const t = gable(d + .2, w, s.top - g0, M.tent); t.rotation.y = Math.PI / 2; t.position.set(cx, g0, cz); g.add(t);
        g.add(box(.08, s.top - g0 + .3, .08, M.wood, cx, g0 + (s.top - g0) / 2, cz - d / 2 - .1));
        const crate = box(.6, .5, .6, M.plank, cx + w / 2 + .5, g0 + .25, cz + .3); crate.rotation.y = .4; g.add(crate);
        break;
      }
      case 'epave': {
        const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), std('#ffffff', { map: plankTex, side: THREE.DoubleSide }));
        hull.scale.set(w / 2, 1.5, d / 2); hull.position.set(cx, g0 + 1.2, cz); hull.rotation.z = .22; g.add(hull);
        const deck = box(w * .85, .08, d * .7, M.plank, cx, g0 + 1.12, cz); deck.rotation.z = .22; g.add(deck);
        const mast = cylM(.09, .11, 3.6, M.wood, 8); mast.position.set(cx - .4, g0 + 2.6, cz); mast.rotation.z = .6; g.add(mast);
        const sail = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.2, 4, 4), M.sail); sail.position.set(cx - 1.1, g0 + 3, cz + .1); sail.rotation.set(.1, .3, .7); g.add(sail);
        break;
      }
      default: return null;
    }
  } else {
    const g0 = terrainH(s.x, s.z);
    switch (s.tag) {
      case 'tonneau': {
        const pr = [[0, 0], [.34, 0], [.4, .25], [.42, .48], [.4, .71], [.34, .95], [0, .95]].map(([r, y]) => new THREE.Vector2(r, y));
        const b = new THREE.Mesh(new THREE.LatheGeometry(pr, 14), std('#ffffff', { map: plankTex })); b.position.set(s.x, g0, s.z); g.add(b);
        for (const y of [.15, .8]) { const r = new THREE.Mesh(new THREE.TorusGeometry(.39, .025, 5, 16), M.iron); r.rotation.x = Math.PI / 2; r.position.set(s.x, g0 + y, s.z); g.add(r); }
        break;
      }
      case 'puits': {
        const pr = [[.85, 0], [.85, .9], [.62, .9], [.62, 0]].map(([r, y]) => new THREE.Vector2(r, y));
        const w = new THREE.Mesh(new THREE.LatheGeometry(pr, 18), M.stone); w.position.set(s.x, g0 - .05, s.z); g.add(w);
        const water = new THREE.Mesh(new THREE.CircleGeometry(.62, 16), std('#2f6f8a', { roughness: .1 })); water.rotation.x = -Math.PI / 2; water.position.set(s.x, g0 + .45, s.z); g.add(water);
        for (const ox of [-.7, .7]) { const p = box(.12, 1.9, .12, M.wood, s.x + ox, g0 + .95, s.z); g.add(p); }
        const r = gable(1.9, 1.4, .6, M.roofRed); r.position.set(s.x, g0 + 1.85, s.z); g.add(r);
        const crank = cylM(.05, .05, 1.5, M.wood, 6); crank.rotation.z = Math.PI / 2; crank.position.set(s.x, g0 + 1.45, s.z); g.add(crank);
        const bucket = cylM(.15, .12, .25, M.plank, 10); bucket.position.set(s.x, g0 + 1.05, s.z); g.add(bucket);
        break;
      }
      case 'tour': {
        const H = s.top - g0;
        const t = new THREE.Mesh(new THREE.CylinderGeometry(s.r * .92, s.r, H, 18), M.stone.clone()); (t.material as THREE.MeshStandardMaterial).map = stoneBlockTex.clone(); (t.material as THREE.MeshStandardMaterial).map!.repeat.set(4, H / 1.5);
        t.position.set(s.x, g0 + H / 2, s.z); g.add(t);
        for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, m = box(.55, .55, .45, M.stone, s.x + Math.cos(a) * s.r * .92, g0 + H + .27, s.z + Math.sin(a) * s.r * .92); m.rotation.y = -a; g.add(m); }
        const roof = new THREE.Mesh(new THREE.ConeGeometry(s.r * 1.05, 2.2, 18), M.roofBlue); roof.position.set(s.x, g0 + H + 1.6, s.z); g.add(roof);
        g.add(box(.9, 1.7, .1, M.woodDark, s.x, g0 + .85, s.z - s.r + .02));
        for (const [a, y] of [[0.4, 2.6], [2.5, 4.2], [4.4, 3.4]]) { const w = box(.3, .7, .12, std('#1d1720'), s.x + Math.cos(a) * s.r * .93, g0 + y, s.z + Math.sin(a) * s.r * .93); w.rotation.y = -a + Math.PI / 2; g.add(w); }
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(.9, .5, 6, 2), std('#c8423a', { side: THREE.DoubleSide })); flag.position.set(s.x + .45, g0 + H + 3.4, s.z); g.add(flag, (() => { const p = cylM(.03, .03, 1.6, M.wood, 5); p.position.set(s.x, g0 + H + 3, s.z); return p; })());
        flag.userData.dyn = true;
        anim.push(t => { const p = flag.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const x = p.getX(i) + .45; p.setZ(i, Math.sin(t * 6 + x * 5) * .08 * x); } p.needsUpdate = true; });
        break;
      }
      case 'moulin': {
        const H = s.top - g0;
        const t = new THREE.Mesh(new THREE.CylinderGeometry(s.r * .72, s.r, H, 16), std('#e8dcc4')); t.position.set(s.x, g0 + H / 2, s.z); g.add(t);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 1.01, s.r * 1.01, .6, 16), M.stone); band.position.set(s.x, g0 + .3, s.z); g.add(band);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(s.r * .95, 1.7, 16), M.roofRed); cap.position.set(s.x, g0 + H + .8, s.z); g.add(cap);
        g.add(box(.8, 1.5, .1, M.woodDark, s.x, g0 + .75, s.z + s.r * .97));
        const hub = new THREE.Group(); hub.position.set(s.x, g0 + H - .4, s.z + s.r * .85); hub.userData.dyn = true;
        hub.add(cylM(.18, .18, .4, M.wood, 10).rotateX(Math.PI / 2));
        for (let k = 0; k < 4; k++) {
          const arm = new THREE.Group(); arm.rotation.z = k * Math.PI / 2;
          arm.add(box(.12, 3.6, .08, M.wood, 0, 1.9, 0));
          const sail = new THREE.Mesh(new THREE.PlaneGeometry(.75, 2.8), M.sail); sail.position.set(.45, 2.2, -.04); arm.add(sail);
          for (let i = 0; i < 5; i++) arm.add(box(.8, .04, .04, M.wood, .45, 1 + i * .6, -.06));
          hub.add(arm);
        }
        g.add(hub);
        anim.push((_t, dt) => { hub.rotation.z -= dt * .7; });
        break;
      }
      case 'arche': {
        // les deux piliers de la même arche et le linteau, en blocs de pierre empilés
        const pair = SOLIDS.filter(o => o.grp === s.grp && o.k === 'c') as Extract<Solid, { k: 'c' }>[];
        if (pair[0] !== s) return null;
        const H = s.top - g0;
        for (const p of pair) {
          const pg = terrainH(p.x, p.z);
          for (let i = 0; i * .55 < H - .2; i++) { const b = box(p.r * 1.7 - (i % 2) * .08, .53, p.r * 1.7 - (i % 2) * .08, PALE[i % 3], p.x, pg + .27 + i * .55, p.z); b.rotation.y = (rnd() - .5) * .15; g.add(b); }
        }
        const [a, b] = pair, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, L = Math.hypot(b.x - a.x, b.z - a.z) + 1.3;
        const lin = box(L, .55, a.r * 1.9, PALE[1], mx, g0 + H + .2, mz); lin.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x); g.add(lin);
        const top = box(L * .55, .45, a.r * 1.7, PALE[2], mx + .3, g0 + H + .7, mz); top.rotation.y = lin.rotation.y + .05; g.add(top);
        break;
      }
      default: return null;
    }
  }
  return g;
}

// ---------- arbres feuillus et sapins : des centaines de morceaux en 4 appels de dessin ----------
export interface Forest { hide(idx: number): void; showAll(): void; at(idx: number): THREE.Vector3 | null }
export function buildForest(scene: THREE.Scene, stateTex: THREE.Texture, GU: THREE.Vector4, uT: { value: number }): Forest {
  const trees = SOLIDS.map((s, i) => ({ s, i })).filter(o => o.s.tag === 'arbre' || o.s.tag === 'sapin') as { s: Extract<Solid, { k: 'c' }>; i: number }[];
  const leafy = trees.filter(o => o.s.tag === 'arbre'), pines = trees.filter(o => o.s.tag === 'sapin');
  // feuillage : boule cabossée aux normales douces
  const blob = mergeVertices(new THREE.IcosahedronGeometry(1, 3));
  { const p = blob.attributes.position as THREE.BufferAttribute, n = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { n.set(p.getX(i), p.getY(i), p.getZ(i)).normalize(); const k = 1 + .09 * Math.sin(n.x * 7 + n.y * 3) + .07 * Math.sin(n.z * 9 - n.y * 6) + .05 * Math.cos(n.x * 13 + n.z * 11); p.setXYZ(i, n.x * k, n.y * k * .85, n.z * k); }
    blob.computeVertexNormals(); const nr = blob.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { n.set(p.getX(i), p.getY(i) / .85, p.getZ(i)).normalize(); const o = new THREE.Vector3(nr.getX(i), nr.getY(i), nr.getZ(i)).lerp(n, .45).normalize(); nr.setXYZ(i, o.x, o.y, o.z); } }
  const cone = mergeVertices(new THREE.ConeGeometry(1, 1, 11, 2, false));
  { const p = cone.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < .45) { const a = Math.atan2(p.getZ(i), p.getX(i)); const k = 1 + .12 * Math.sin(a * 5); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); p.setY(i, y - .1 * Math.abs(Math.sin(a * 5))); } } cone.computeVertexNormals(); }
  const trunk = new THREE.CylinderGeometry(.6, 1, 1, 8); trunk.translate(0, .5, 0);
  const leafMat = (base: string, top: string) => {
    const m = std('#ffffff', { roughness: .8 });
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uState: { value: stateTex }, uG: { value: GU }, uT });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        uniform sampler2D uState; uniform vec4 uG; uniform float uT; varying vec4 vSt; varying float vLy; varying vec3 vLp;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 io = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz;
          vec2 suv = (io.xz - uG.xy) / uG.zw; vSt = (suv.x < 0. || suv.y < 0. || suv.x > 1. || suv.y > 1.) ? vec4(0.) : texture2D(uState, suv);
          vLy = position.y; vLp = position;
          float sway = (sin(uT * 1.4 + io.x * .4 + io.z * .3) * .5 + sin(uT * 2.3 + io.z * .7) * .25) * (1. - vSt.b);
          transformed.x += sway * .07 * (position.y + 1.); transformed.z += sway * .05 * (position.y + 1.);`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform float uT; varying vec4 vSt; varying float vLy; varying vec3 vLp;
        float lh(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float ln(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(mix(lh(i), lh(i + vec3(1,0,0)), f.x), mix(lh(i + vec3(0,1,0)), lh(i + vec3(1,1,0)), f.x), f.y), mix(mix(lh(i + vec3(0,0,1)), lh(i + vec3(1,0,1)), f.x), mix(lh(i + vec3(0,1,1)), lh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float leaf = ln(vLp * 5.5) * .6 + ln(vLp * 11.) * .4;
          vec3 lc = mix(${base}, ${top}, smoothstep(-.8, .9, vLy)) * (.72 + leaf * .5);
          lc = mix(lc, lc * vec3(.85, 1.08, .8), vSt.a);
          lc = mix(lc, vec3(.08, .065, .055) * (.6 + leaf), smoothstep(.4, .9, vSt.g) * (1. - vSt.r));
          lc = mix(lc, mix(vec3(.62, .76, .84), vec3(.82, .9, .95), leaf), vSt.b * .92);
          float fire = smoothstep(.2, .8, vSt.r);
          lc = mix(lc, mix(vec3(.65, .12, .04), vec3(.95, .35, .08), leaf), fire);
          diffuseColor.rgb = lc;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += vec3(1.8, .38, .06) * fire * (.55 + .45 * sin(uT * 8. + leaf * 12.)) * smoothstep(.45, .8, leaf);`);
    };
    return m;
  };
  const leafM = leafMat('vec3(.16, .36, .1)', 'vec3(.52, .78, .26)'), pineM = leafMat('vec3(.07, .2, .1)', 'vec3(.2, .42, .2)');
  const barkM = std('#6b4a2e', { roughness: .9 });
  const nBlob = leafy.length * 6, nCone = pines.length * 4;
  const blobI = new THREE.InstancedMesh(blob, leafM, nBlob), coneI = new THREE.InstancedMesh(cone, pineM, nCone), trunkI = new THREE.InstancedMesh(trunk, barkM, trees.length + leafy.length * 3);
  for (const m of [blobI, coneI, trunkI]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const parts = new Map<number, { mesh: THREE.InstancedMesh; k: number; m: THREE.Matrix4 }[]>();
  const put = (idx: number, mesh: THREE.InstancedMesh, k: number, p: THREE.Vector3, s: THREE.Vector3, rx = 0, ry = 0, rz = 0) => {
    q.setFromEuler(e.set(rx, ry, rz)); mat.compose(p, q, s); mesh.setMatrixAt(k, mat);
    if (!parts.has(idx)) parts.set(idx, []); parts.get(idx)!.push({ mesh, k, m: mat.clone() });
  };
  let bi = 0, ci = 0, ti = 0;
  for (const { s, i } of leafy) {
    const g0 = terrainH(s.x, s.z), seed = s.x * 3.1 + s.z * 1.7, H = 3.6 + Math.sin(seed) * .5, R = 1.9 + Math.cos(seed * 1.3) * .3;
    put(i, trunkI, ti++, pos.set(s.x, g0 - .2, s.z), sc.set(.28, H + .6, .28), 0, seed);
    for (let k = 0; k < 3; k++) { const a = seed + k * 2.1; put(i, trunkI, ti++, pos.set(s.x + Math.cos(a) * .15, g0 + H * .55, s.z + Math.sin(a) * .15), sc.set(.1, 1.7, .1), Math.sin(a) * .8, 0, -Math.cos(a) * .8); }
    const blobs = [[0, H + .9, 0, R], [R * .7, H + .35, .3, R * .72], [-R * .65, H + .45, -.35, R * .75], [.2, H + .3, -R * .7, R * .68], [-.3, H + .4, R * .68, R * .7], [.1, H + 1.7, .2, R * .62]];
    for (const [ox, oy, oz, r] of blobs) { const a = seed * .7; const c = Math.cos(a), sn = Math.sin(a); put(i, blobI, bi++, pos.set(s.x + ox * c - oz * sn, g0 + oy, s.z + ox * sn + oz * c), sc.set(r, r, r), 0, a); }
  }
  for (const { s, i } of pines) {
    const g0 = terrainH(s.x, s.z), seed = s.x + s.z, H = 6 + Math.sin(seed) * .8;
    put(i, trunkI, ti++, pos.set(s.x, g0 - .2, s.z), sc.set(.22, H * .5, .22), 0, seed);
    for (let k = 0; k < 4; k++) { const u = k / 4, r = 1.9 * (1 - u * .72), h = 2.1 * (1 - u * .4); put(i, coneI, ci++, pos.set(s.x, g0 + 1.4 + u * (H - 1.8) + h / 2, s.z), sc.set(r, h, r), 0, seed + k); }
  }
  for (const m of [blobI, coneI, trunkI]) m.instanceMatrix.needsUpdate = true;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    hide(idx) { const p = parts.get(idx); if (!p) return; for (const x of p) { x.mesh.setMatrixAt(x.k, zero); x.mesh.instanceMatrix.needsUpdate = true; } },
    showAll() { for (const p of parts.values()) for (const x of p) { x.mesh.setMatrixAt(x.k, x.m); x.mesh.instanceMatrix.needsUpdate = true; } },
    at(idx) { const s = SOLIDS[idx]; return s && s.k === 'c' ? new THREE.Vector3(s.x, terrainH(s.x, s.z) + 3.5, s.z) : null; },
  };
}

// ---------- la vie autour : papillons et mouettes ----------
export function buildLife(scene: THREE.Scene, spots: THREE.Vector3[]) {
  const wingG = new THREE.PlaneGeometry(.16, .12); wingG.translate(.08, 0, 0); wingG.rotateX(-Math.PI / 2);
  const cols = ['#ffd84a', '#ffffff', '#6fb7ff', '#ff8fc4', '#ff9a3d'];
  const flies = Array.from({ length: 16 }, (_, i) => {
    const g = new THREE.Group(), m = std(cols[i % cols.length], { side: THREE.DoubleSide, emissive: new THREE.Color(cols[i % cols.length]), emissiveIntensity: .25 });
    const l = new THREE.Mesh(wingG, m), r = new THREE.Mesh(wingG, m); r.scale.x = -1; g.add(l, r); scene.add(g);
    const home = spots[i % spots.length].clone();
    return { g, l, r, home, ph: rnd() * 10, sp: .6 + rnd() * .6 };
  });
  const gullG = new THREE.BufferGeometry();
  gullG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -.9, .2, -.15, -.35, .05, .1, 0, 0, 0, .35, .05, .1, .9, .2, -.15, 0, 0, 0, -.35, .05, .1, .35, .05, .1], 3)); gullG.computeVertexNormals();
  const gullM = std('#f4f4f2', { side: THREE.DoubleSide });
  const gulls = Array.from({ length: 5 }, (_, i) => { const m = new THREE.Mesh(gullG, gullM); scene.add(m); return { m, r: 26 + i * 9, h: 16 + i * 3, sp: .12 + i * .02, ph: i * 1.3, cx: (i % 2 ? 1 : -1) * 6, cz: i * 4 }; });
  return (t: number) => {
    for (const f of flies) {
      const a = t * f.sp + f.ph;
      f.g.position.set(f.home.x + Math.sin(a) * 2.5 + Math.sin(a * 2.7) * .6, f.home.y + .6 + Math.sin(a * 1.9) * .35, f.home.z + Math.cos(a * .8) * 2.2);
      f.g.rotation.y = -a * .8 + Math.PI / 2;
      const fl = Math.sin(t * 22 + f.ph) * 1.1; f.l.rotation.z = fl; f.r.rotation.z = -fl;
    }
    for (const g of gulls) {
      const a = t * g.sp + g.ph;
      g.m.position.set(g.cx + Math.cos(a) * g.r, g.h + Math.sin(a * 3) * .8, g.cz + Math.sin(a) * g.r);
      g.m.rotation.set(0, -a, .25); g.m.scale.set(1, 1 + Math.sin(t * 5 + g.ph) * .35, 1);
    }
  };
}
