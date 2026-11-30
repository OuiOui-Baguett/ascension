// ============================================================
// Le décor fait avec les kits libres de droits (CC0) : maisons assemblées pièce
// par pièce (murs, coins, pignons, toits de tuiles), objets du village, arbres,
// buissons, fleurs, rochers. Les feuillages ondulent, brûlent en rouge, gèlent.
// ============================================================
import * as THREE from 'three';
import { terrainH, SOLIDS, isGrassy, shoreR, HILL, type Solid, type HouseMeta } from '../shared/island';
import { NATURE, VILLAGE, PROPS, type Kit } from './kit';
import type { Forest } from './decor';

export type LivingU = { uState: { value: THREE.Texture }; uG: { value: THREE.Vector4 }; uT: { value: number } };

const rnd = (() => { let s = 4242; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

/** Le feuillage et les matériaux « vivants » lisent l'état de l'île (feu, glace, herbe luxuriante) et ondulent au vent. */
export function living(mat: THREE.Material, u: LivingU, kind: 'leaf' | 'wood' | 'stone', tint = '') {
  const m = mat as THREE.MeshStandardMaterial;
  if (m.userData.living) return; m.userData.living = kind;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; varying vec3 vWpS;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        mat4 mS = modelMatrix;
        #ifdef USE_INSTANCING
          mS = modelMatrix * instanceMatrix;
        #endif
        vec4 wpS = mS * vec4(transformed, 1.); vWpS = wpS.xyz;
        ${kind === 'leaf' ? `{ // modèles quantifiés : y = -1 est le bas du modèle, l'échelle est dans la matrice
          float h = max(0., wpS.y - (mS * vec4(0., -1., 0., 1.)).y - 1.), sc = max(.001, length(mS[0].xyz));
          float sw = sin(uT * 1.6 + wpS.x * .35 + wpS.z * .27) * .5 + sin(uT * 2.7 + wpS.z * .6) * .25;
          transformed.x += sw * .025 * h / sc; transformed.z += sw * .018 * h / sc; }` : ''}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uState; uniform vec4 uG; uniform float uT; varying vec3 vWpS;
      float lvh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${tint ? `diffuseColor.rgb = ${tint} * diffuseColor.r;` : ''}
        vec2 suvS = (vWpS.xz - uG.xy) / uG.zw;
        vec4 stS = (suvS.x < 0. || suvS.y < 0. || suvS.x > 1. || suvS.y > 1.) ? vec4(0.) : texture2D(uState, suvS);
        float nS = lvh(floor(vWpS.xz * 3.) + floor(vWpS.y * 3.));
        ${kind === 'leaf' ? `
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.82, 1.12, .78), stS.a);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07, .055, .05) * (.7 + nS * .6), smoothstep(.4, .9, stS.g) * (1. - stS.r));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.62, .76, .86), vec3(.86, .93, .98), nS), stS.b * .9);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.7, .1, .03), vec3(1., .38, .06), nS), smoothstep(.2, .8, stS.r));` : `
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .25, smoothstep(.5, 1., stS.g) * ${kind === 'wood' ? '.9' : '.5'});
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .84, .92), stS.b * .6);`}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${kind === 'leaf' ? 'totalEmissiveRadiance += vec3(1.5, .3, .05) * smoothstep(.2, .8, stS.r) * (.55 + .45 * sin(uT * 8. + nS * 12.));' : ''}`);
  };
  m.customProgramCacheKey = () => 'living-' + kind + tint;
}

/** Pose une copie d'un modèle (avec ses matériaux partagés). */
/** Un bâtiment KayKit posé sur sa boîte de collision ; ailes de moulin, roues et scies tournent. */
export function kkFor(kit: Kit, s: Solid, anim: ((t: number, dt: number) => void)[]): THREE.Group | null {
  if (!s.mdl || s.k !== 'b') return null;
  const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
  const g0 = Math.min(terrainH(s.x0, s.z0), terrainH(s.x1, s.z0), terrainH(s.x0, s.z1), terrainH(s.x1, s.z1), terrainH(cx, cz)) - .05;
  const g = new THREE.Group(), o = place(kit, s.mdl, cx, g0, cz, s.rot ?? 0, s.sc ?? 5); g.add(o);
  o.traverse(n => {
    const m = n as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
    if (/fan|wheel|_saw/.test(n.name)) { const spin = /saw/.test(n.name) ? 6 : /wheel/.test(n.name) ? -1.2 : .9; anim.push((_t, dt) => { n.rotation.z += spin * dt; }); }
  });
  // un socle de pierre sous le bâtiment, pour qu'il ne flotte jamais sur une pente
  const w = s.x1 - s.x0, d = s.z1 - s.z0, top = Math.max(terrainH(s.x0, s.z0), terrainH(s.x1, s.z0), terrainH(s.x0, s.z1), terrainH(s.x1, s.z1));
  if (top - g0 > .25) { const b = new THREE.Mesh(new THREE.BoxGeometry(w * .82, top - g0 + .6, d * .82), new THREE.MeshStandardMaterial({ color: '#8d8478', roughness: .95 })); b.position.set(cx, g0 + (top - g0) / 2 - .3, cz); b.receiveShadow = true; g.add(b); }
  return g;
}

function place(kit: Kit, name: string, x: number, y: number, z: number, ry = 0, s = 1) {
  const o = kit.get(name); o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(s); return o;
}

// ---------- maisons ----------
const ROOF: Record<string, [string, string, boolean]> = {   // [toit, pignon, tourné de 90°]
  '4x4': ['Roof_RoundTiles_4x4', 'Roof_Front_Brick4', false], '4x6': ['Roof_RoundTiles_4x6', 'Roof_Front_Brick4', false], '6x4': ['Roof_RoundTiles_4x6', 'Roof_Front_Brick4', true],
  '6x6': ['Roof_RoundTiles_6x6', 'Roof_Front_Brick6', false], '6x8': ['Roof_RoundTiles_6x8', 'Roof_Front_Brick6', false], '8x6': ['Roof_RoundTiles_6x8', 'Roof_Front_Brick6', true],
};
/** Une maison du village, assemblée pièce par pièce. Le côté extérieur des murs du kit regarde vers -z. */
export function buildHouse(kit: Kit, s: Extract<Solid, { k: 'b' }>, stone: THREE.Material): THREE.Group {
  const meta = s.meta as HouseMeta, g = new THREE.Group();
  const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, w = meta.w, d = meta.d;
  // le sol de la maison : au plus haut du terrain sous elle, avec un socle de pierre
  let g0 = -1; for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) g0 = Math.max(g0, terrainH(cx + dx * w / 2, cz + dz * d / 2));
  g.position.set(cx, g0, cz);
  const base = new THREE.Mesh(new THREE.BoxGeometry(w + .5, 1.4, d + .5), stone); base.position.y = -.62; base.receiveShadow = true; base.castShadow = true; g.add(base);
  const brick = meta.style !== 'colombage', floors = meta.style === 'tour' ? 2 : 1;
  const plain = brick ? 'Wall_UnevenBrick_Straight' : 'Wall_Plaster_Straight', grid = brick ? 'Wall_UnevenBrick_Straight' : 'Wall_Plaster_WoodGrid';
  const win = brick ? 'Wall_UnevenBrick_Window_Wide_Round' : 'Wall_Plaster_Window_Wide_Round', door = brick ? 'Wall_UnevenBrick_Door_Round' : 'Wall_Plaster_Door_Round';
  const corner = brick ? 'Corner_Exterior_Brick' : 'Corner_Exterior_Wood';
  // côtés : position du milieu du côté, orientation (l'extérieur doit regarder dehors), longueur
  const sides: { k: HouseMeta['door']; ox: number; oz: number; ry: number; len: number; ax: 'x' | 'z' }[] = [
    { k: 's', ox: 0, oz: d / 2, ry: Math.PI, len: w, ax: 'x' }, { k: 'n', ox: 0, oz: -d / 2, ry: 0, len: w, ax: 'x' },
    { k: 'e', ox: w / 2, oz: 0, ry: -Math.PI / 2, len: d, ax: 'z' }, { k: 'w', ox: -w / 2, oz: 0, ry: Math.PI / 2, len: d, ax: 'z' },
  ];
  for (let f = 0; f < floors; f++) {
    const y = f * 3;
    for (const sd of sides) {
      const n = sd.len / 2;
      for (let i = 0; i < n; i++) {
        const u = -sd.len / 2 + 1 + i * 2, x = sd.ox + (sd.ax === 'x' ? u : 0), z = sd.oz + (sd.ax === 'z' ? u : 0);
        const isDoor = f === 0 && sd.k === meta.door && i === Math.floor((n - 1) / 2);
        const isWin = !isDoor && (i + f + (sd.ax === 'x' ? 0 : 1)) % 2 === 0;
        const name = isDoor ? door : isWin ? win : (f === 1 || i % 2 ? grid : plain);
        g.add(place(kit, name, x, y, z, sd.ry));
        if (isDoor) g.add(place(kit, 'Door_1_Round', x - Math.cos(sd.ry) * .53, y, z + Math.sin(sd.ry) * .53, sd.ry));
        if (isWin) g.add(place(kit, 'Window_Wide_Round1', x, y, z, sd.ry));
      }
    }
    for (const [x, z] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) g.add(place(kit, corner, x, y, z, 0));
  }
  const top = floors * 3;
  if (meta.style === 'tour') {
    g.add(place(kit, 'Roof_Tower_RoundTiles', 0, top, 0, 0, w / 4));
  } else {
    const r = ROOF[`${w}x${d}`] ?? ROOF['4x4'];
    g.add(place(kit, r[0], 0, top, 0, r[2] ? Math.PI / 2 : 0));
    // pignons aux deux bouts du faîte (leur face décorée regarde vers +z)
    const gx = r[2] ? w / 2 : 0, gz = r[2] ? 0 : d / 2;
    g.add(place(kit, r[1], gx, top, gz, r[2] ? Math.PI / 2 : 0), place(kit, r[1], -gx, top, -gz, r[2] ? -Math.PI / 2 : Math.PI));
    if (!brick) g.add(place(kit, 'Prop_Chimney', w * .25, top + .6, -d * .2));
    else g.add(place(kit, rnd() < .5 ? 'Prop_Vine2' : 'Prop_Vine5', -w / 2 - .05, 2.9, d * .15, Math.PI / 2));
  }
  g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return g;
}

/** Les petits obstacles du décor, dessinés avec les modèles du kit. null = garder le dessin maison. */
export function propFor(kit: Kit, s: Solid): THREE.Group | null {
  const g = new THREE.Group();
  if (s.k === 'b') {
    const w = s.x1 - s.x0, d = s.z1 - s.z0, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, g0 = terrainH(cx, cz) - .04;
    switch (s.tag) {
      case 'caisse': g.add(place(kit, 'Crate_Wooden', cx, g0, cz, rnd() * .5, Math.min(w, d) / .93)); break;
      case 'caisse2': g.add(place(kit, 'Crate_Wooden', cx, g0, cz, .1, Math.min(w, d) / .93), place(kit, 'Crate_Wooden', cx, g0 + .9, cz, .5, .9)); break;
      case 'chariot': g.add(place(kit, 'Prop_Wagon', cx, g0, cz + 1.14 * (d / 4), 0, d / 4)); break;
      case 'etal': g.add(place(kit, 'Stall_Empty', cx, g0, cz, w > d ? 0 : Math.PI / 2, Math.max(w, d) / 1.84), place(kit, 'FarmCrate_Apple', cx - .5, g0 + 1.05, cz, 0, .9), place(kit, 'FarmCrate_Carrot', cx + .5, g0 + 1.05, cz, .3, .9)); break;
      case 'coffre': g.add(place(kit, 'Chest_Wood', cx, g0 + .41, cz, w > d ? 0 : Math.PI / 2, 1.15)); break;
      case 'barriere': {
        const along = w > d, L = Math.max(w, d), n = Math.max(1, Math.round(L / 2.06));
        for (let i = 0; i < n; i++) { const u = -L / 2 + L / n * (i + .5); g.add(place(kit, 'Prop_WoodenFence_Single', cx + (along ? u : 0), g0, cz + (along ? 0 : u), along ? 0 : Math.PI / 2, L / n / 2.06)); }
        break;
      }
      default: return null;
    }
  } else {
    const g0 = terrainH(s.x, s.z);
    switch (s.tag) {
      case 'tonneau': g.add(place(kit, rnd() < .4 ? 'Barrel_Apples' : 'Barrel', s.x, g0 - .03, s.z, rnd() * 6, 1.05)); break;
      case 'rocher': { const n = ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'][Math.floor(rnd() * 3)]; const sc = s.r / 1.5; const o = place(kit, n, s.x, g0 - .2, s.z, rnd() * 6, sc); o.scale.y = Math.max(.5, (s.top - g0 + .3) / 1.95); g.add(o); break; }
      default: return null;
    }
  }
  g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return g;
}

/** Un arbre du kit pour un tronc de la carte (feuillu ou sapin). */
export function treeFor(kit: Kit, s: Extract<Solid, { k: 'c' }>, i: number): THREE.Group {
  const pine = s.tag === 'sapin', k = (i * 7 + Math.round(s.x * 3)) % 5;
  const name = pine ? `Pine_${k + 1}` : (i % 6 === 5 ? (k % 2 ? 'TwistedTree_1' : 'TwistedTree_3') : `CommonTree_${k + 1}`);
  const sc = name.startsWith('Twisted') ? .55 : .9 + ((i * 13) % 5) * .06;
  const g = place(kit, name, s.x, terrainH(s.x, s.z) - .1, s.z, (i * 2.4) % 6.28, sc); g.userData.name = name;
  g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return g;
}

/** Des centaines de petites plantes et cailloux : un appel de dessin par morceau de modèle. */
export function scatter(kit: Kit, scene: THREE.Scene, name: string, spots: THREE.Matrix4[]) {
  if (!spots.length) return;
  const root = kit.raw(name); root.updateMatrixWorld(true);
  root.traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const im = new THREE.InstancedMesh(m.geometry, m.material, spots.length);
    const local = m.matrixWorld.clone(), tmp = new THREE.Matrix4();
    spots.forEach((s, i) => im.setMatrixAt(i, tmp.multiplyMatrices(s, local)));
    im.castShadow = name.startsWith('Bush') || name.startsWith('Rock'); im.receiveShadow = true;
    im.computeBoundingSphere(); scene.add(im);
  });
}

/** Les emplacements de la végétation au sol, loin des obstacles et du centre de combat. */
export function scatterSpots(n: number, test: (x: number, z: number) => boolean, scale: [number, number], seed = 1): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [], q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  let s = seed * 9301 + 49297; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const blocked = (x: number, z: number) => SOLIDS.some(o => o.k === 'c' ? Math.hypot(x - o.x, z - o.z) < o.r + .5 : x > o.x0 - .5 && x < o.x1 + .5 && z > o.z0 - .5 && z < o.z1 + .5);
  for (let k = 0; k < n * 12 && out.length < n; k++) {
    const a = r() * 6.283, R = shoreR(a) * Math.sqrt(r()) * .95, x = Math.cos(a) * R, z = Math.sin(a) * R;
    if (!test(x, z) || blocked(x, z)) continue;
    const h = terrainH(x, z); if (h < .15) continue;
    const k2 = scale[0] + r() * (scale[1] - scale[0]);
    out.push(new THREE.Matrix4().compose(v.set(x, h - .03, z), q.setFromEuler(e.set(0, r() * 6.283, 0)), sc.set(k2, k2, k2)));
  }
  return out;
}

/** Le décor de vie du village : objets sans collision posés là où on ne se bat pas. */
export function villageClutter(kit: Kit, scene: THREE.Object3D) {
  const put = (name: string, x: number, z: number, ry = 0, s = 1, dy = 0) => { const o = place(kit, name, x, terrainH(x, z) + dy, z, ry, s); o.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } }); scene.add(o); };
  const K = 2.6 / 1.9;
  // la place du village
  put('Table_Large', -12 * K, 12.5 * K, .2); put('Stool', -12 * K - 1, 12.5 * K + .9); put('Stool', -12 * K + 1.1, 12.5 * K - .8, 1); put('Bench', -9.2 * K, 13.6 * K, Math.PI / 2);
  put('Barrel_Apples', -17 * K, 13.1 * K, .4); put('FarmCrate_Carrot', -16.4 * K, 13.6 * K, 1.2); put('Bucket_Wooden_1', -15.8 * K, 4.4 * K); put('Pot_1', -6.6 * K, 9.2 * K); put('Vase_2', -7.4 * K, 9.4 * K, 0, 1.1);
  put('Stall_Cart_Empty', -1.4 * K, 10.6 * K, -.4);
  // la cour d'entraînement au pied de la tour
  const tx = -14.2 * K, tz = -19.6 * K;
  put('Dummy', tx + 4.2, tz + 3.6, .6); put('Dummy', tx + 6, tz + 2, -.4); put('WeaponStand', tx - 3.4, tz + 3.2, .8); put('Anvil', tx + 3.2, tz - 2.4, .3); put('Cauldron', tx - 3.6, tz - 1.6);
  // bannières sur la place
  for (const [x, z, r] of [[-8 * K, 6 * K, .5], [-14 * K, 17.6 * K, 0], [-4 * K, 13 * K, 2.2]] as [number, number, number][]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, 3.4, 8), new THREE.MeshStandardMaterial({ color: '#5a3d22', roughness: .8 }));
    pole.position.set(x, terrainH(x, z) + 1.7, z); pole.castShadow = true; scene.add(pole);
    put('Banner_1_Cloth', x, z, r, 1, 3.2);
  }
}

/** Tous les matériaux du décor réagissent au feu et à la glace ; les feuillages ondulent. */
export function makeLiving(kit: Kit, u: LivingU) {
  for (const n of [...NATURE, ...VILLAGE, ...PROPS]) kit.raw(n).traverse(o => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const name = (m.material as THREE.Material).name;
    // feuillage rouge d'origine : vert pour les buissons, fleurs de cerisier pour les arbres tordus (pour ne pas confondre avec le feu)
    const tint = name === 'Leaves_TwistedTree' ? (n.startsWith('Bush') ? 'vec3(.34, .8, .14)' : 'vec3(2.1, .95, 1.25)') : '';
    living(m.material as THREE.Material, u, /Lea|Flower|Vine/i.test(name) ? 'leaf' : /Rock|Brick|Stone/i.test(name) ? 'stone' : 'wood', tint);
  });
}

/** Les arbres de la carte (cassables) : un dessin instancié par morceau de modèle. */
export function kitForest(kit: Kit, scene: THREE.Scene): Forest {
  const byName = new Map<string, { i: number; m: THREE.Matrix4 }[]>();
  SOLIDS.forEach((s, i) => {
    if (s.k !== 'c' || (s.tag !== 'arbre' && s.tag !== 'sapin')) return;
    const o = treeFor(kit, s, i); o.updateMatrix();
    const name = o.userData.name as string;
    if (!byName.has(name)) byName.set(name, []); byName.get(name)!.push({ i, m: o.matrix.clone() });
  });
  const parts = new Map<number, { mesh: THREE.InstancedMesh; k: number; m: THREE.Matrix4 }[]>();
  for (const [name, list] of byName) {
    const root = kit.raw(name); root.updateMatrixWorld(true);
    root.traverse(o => {
      const me = o as THREE.Mesh; if (!me.isMesh) return;
      const im = new THREE.InstancedMesh(me.geometry, me.material, list.length);
      list.forEach((t, k) => {
        const mm = t.m.clone().multiply(me.matrixWorld); im.setMatrixAt(k, mm);
        if (!parts.has(t.i)) parts.set(t.i, []); parts.get(t.i)!.push({ mesh: im, k, m: mm });
      });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
    });
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  return {
    hide(idx) { for (const x of parts.get(idx) ?? []) { x.mesh.setMatrixAt(x.k, zero); x.mesh.instanceMatrix.needsUpdate = true; } },
    showAll() { for (const p of parts.values()) for (const x of p) { x.mesh.setMatrixAt(x.k, x.m); x.mesh.instanceMatrix.needsUpdate = true; } },
    at(idx) { const s = SOLIDS[idx]; return s && s.k === 'c' ? new THREE.Vector3(s.x, terrainH(s.x, s.z) + 3.5, s.z) : null; },
  };
}

/** La végétation au sol et les cailloux, en quelques appels de dessin. */
export function kitGround(kit: Kit, scene: THREE.Scene, low: boolean) {
  const k = low ? .5 : 1, grass = (x: number, z: number) => isGrassy(x, z), any = () => true;
  const far = (x: number, z: number) => isGrassy(x, z) && Math.hypot(x - HILL.x, z - HILL.z) > 5;
  const list: [string, number, (x: number, z: number) => boolean, [number, number]][] = [
    ['Bush_Common', 40, far, [.7, 1.05]], ['Bush_Common_Flowers', 26, far, [.7, 1.05]], ['Fern_1', 50, grass, [.45, .75]],
    ['Plant_1_Big', 18, far, [.35, .55]], ['Plant_7_Big', 18, far, [.35, .6]], ['Flower_3_Group', 55, grass, [.3, .45]], ['Flower_4_Group', 55, grass, [.3, .45]],
    ['Clover_1', 70, grass, [.3, .45]], ['Mushroom_Common', 24, grass, [1, 1.6]], ['Pebble_Round_1', 45, any, [1, 2.4]], ['Pebble_Round_3', 45, any, [1, 2.4]],
  ];
  list.forEach(([n, c, t, s], i) => scatter(kit, scene, n, scatterSpots(Math.round(c * k), t, s, i + 3)));
}
