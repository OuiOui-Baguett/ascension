// ============================================================
// Le dessin de la Cité : chaque bâtiment est assemblé pièce par pièce avec le kit
// médiéval (murs, fenêtres, portes, angles, planchers, toits, pignons), puis toutes les
// pièces sont fusionnées en quelques grands maillages. Chaque sommet sait à quel bloc
// (2 × 2 m, un étage) il appartient : quand un bloc est détruit, une texture le signale
// et ses sommets disparaissent, sans rien reconstruire. Une dizaine d'appels de dessin
// pour toute la ville.
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILDINGS, FOUNTAIN, GATE, type Building } from '../shared/city';
import { SOLIDS } from '../shared/island';
import type { Kit } from './kit';

const GW = 64, GH = 32;   // jusqu'à 2048 éléments de décor
export interface CityView {
  /** marque des éléments comme détruits (ou tout remet en place avec full) */
  setGone(idx: number[], full?: boolean): void;
  /** matériaux pour les débris d'un bloc */
  debrisMats(i: number): THREE.Material[];
  /** objets à part qui peuvent casser (fontaine) */
  breakables: Map<number, THREE.Object3D>;
  update(t: number, dt: number): void;
}

const ROOFS = new Set(['4x4', '4x6', '4x8', '6x4', '6x6', '6x8', '6x10', '6x12', '8x8', '8x10', '8x12', '8x14']);

export function buildCity(scene: THREE.Scene, kit: Kit, tex: (n: string, rep?: number) => THREE.Texture): CityView {
  const goneData = new Uint8Array(GW * GH), goneTex = new THREE.DataTexture(goneData, GW, GH, THREE.RedFormat, THREE.UnsignedByteType);
  goneTex.needsUpdate = true;
  const uGone = { value: goneTex };
  // ---------- matériaux : ceux du kit, avec la disparition des blocs détruits ----------
  const patched = new Map<string, THREE.MeshStandardMaterial>();
  const patch = (m: THREE.MeshStandardMaterial) => {
    m.onBeforeCompile = sh => {
      sh.uniforms.uGone = uGone;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aChunk; uniform sampler2D uGone;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec2 guv = vec2((mod(aChunk, ${GW}.) + .5) / ${GW}., (floor(aChunk / ${GW}.) + .5) / ${GH}.);
            if (texture2D(uGone, guv).r > .5) transformed = vec3(0.); }`);
    };
    m.customProgramCacheKey = () => 'city-chunk';
    return m;
  };
  const matFor = (src: THREE.Material) => {
    const s = src as THREE.MeshStandardMaterial, key = s.name || s.uuid;
    let m = patched.get(key);
    if (!m) { m = patch(s.clone()); m.side = THREE.FrontSide; if (s.alphaTest > 0) { m.alphaTest = .45; m.side = THREE.DoubleSide; } patched.set(key, m); }
    return m;
  };
  // ombres : le même effacement dans le rendu des ombres
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.onBeforeCompile = sh => {
    sh.uniforms.uGone = uGone;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aChunk; uniform sampler2D uGone;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec2 guv = vec2((mod(aChunk, ${GW}.) + .5) / ${GW}., (floor(aChunk / ${GW}.) + .5) / ${GH}.);
          if (texture2D(uGone, guv).r > .5) transformed = vec3(0.); }`);
  };
  depthMat.customProgramCacheKey = () => 'city-depth';

  // ---------- les pièces posées, regroupées par matériau ----------
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const srcMats = new Map<number, Set<THREE.Material>>();
  const geoCache = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  /** géométrie du kit en nombres flottants (les modèles sont quantifiés) avec seulement position, normale, uv */
  const plain = (g: THREE.BufferGeometry) => {
    let p = geoCache.get(g); if (p) return p;
    p = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv'] as const) {
      const a = g.getAttribute(n) as THREE.BufferAttribute | undefined, size = n === 'uv' ? 2 : 3, cnt = g.getAttribute('position').count;
      const arr = new Float32Array(cnt * size);
      if (a) for (let i = 0; i < cnt; i++) { arr[i * size] = a.getX(i); arr[i * size + 1] = a.getY(i); if (size === 3) arr[i * size + 2] = a.getZ(i); }
      p.setAttribute(n, new THREE.BufferAttribute(arr, size));
    }
    if (g.index) p.setIndex(Array.from(g.index.array as ArrayLike<number>));
    geoCache.set(g, p); return p;
  };
  function put(name: string, x: number, y: number, z: number, ry: number, chunk: number, s: [number, number, number] = [1, 1, 1]) {
    const root = kit.raw(name); root.updateMatrixWorld(true);
    mtx.compose(v.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(...s));
    root.traverse(o => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      const g = plain(m.geometry).clone(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(mtx, m.matrixWorld));
      const n = g.getAttribute('position').count; g.setAttribute('aChunk', new THREE.BufferAttribute(new Float32Array(n).fill(chunk), 1));
      const mat = matFor(m.material as THREE.Material);
      if (!groups.has(mat)) groups.set(mat, []); groups.get(mat)!.push(g.index ? g.toNonIndexed() : g);
      if (!srcMats.has(chunk)) srcMats.set(chunk, new Set()); srcMats.get(chunk)!.add(m.material as THREE.Material);
    });
  }
  /** une face plane (cloisons intérieures, socles) */
  const flatMats = new Map<string, THREE.MeshStandardMaterial>();
  function quad(mat: string, w: number, h: number, x: number, y: number, z: number, ry: number, chunk: number, rep = 1) {
    let m = flatMats.get(mat);
    if (!m) {
      m = patch(new THREE.MeshStandardMaterial({ map: tex(mat === 'plaster' ? 'kit/village/T_Plaster_BaseColor.jpg' : 'tex/rock.jpg', 1), color: mat === 'plaster' ? '#e8dcc6' : '#9a948a', roughness: .9 }));
      flatMats.set(mat, m);
    }
    const g = new THREE.PlaneGeometry(w, h); const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2 * rep, uv.getY(i) * h / 2 * rep);
    g.applyMatrix4(mtx.compose(v.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), sc.set(1, 1, 1)));
    const n = g.getAttribute('position').count; g.setAttribute('aChunk', new THREE.BufferAttribute(new Float32Array(n).fill(chunk), 1));
    if (!groups.has(m)) groups.set(m, []); groups.get(m)!.push(g.toNonIndexed());
  }

  const rnd = (() => { let s = 99; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  // côtés d'un bâtiment : l'extérieur des murs du kit regarde vers -z
  const SIDES = [
    { k: 's', ry: Math.PI, nx: 0, nz: 1 }, { k: 'n', ry: 0, nx: 0, nz: -1 },
    { k: 'e', ry: -Math.PI / 2, nx: 1, nz: 0 }, { k: 'w', ry: Math.PI / 2, nx: -1, nz: 0 },
  ] as const;
  for (const b of BUILDINGS) buildOne(b);

  function buildOne(b: Building) {
    const x0 = b.x - b.w / 2, z0 = b.z - b.d / 2, cell = (f: number, i: number, j: number) => b.cells[(f * b.nx + i) * b.nz + j];
    const brick = b.style === 'brick', tower = b.roof === 'tower';
    for (let f = 0; f < b.f; f++) {
      const y = b.g + f * 3;
      for (const sd of SIDES) {
        const along = sd.nz !== 0, n = along ? b.nx : b.nz;
        for (let k = 0; k < n; k++) {
          const i = along ? k : (sd.nx > 0 ? b.nx - 1 : 0), j = along ? (sd.nz > 0 ? b.nz - 1 : 0) : k;
          const px = along ? x0 + k * 2 + 1 : (sd.nx > 0 ? x0 + b.w : x0), pz = along ? (sd.nz > 0 ? z0 + b.d : z0) : z0 + k * 2 + 1;
          const door = f === 0 && sd.k === b.door && k === Math.floor((n - 1) / 2);
          const pat = (k + f + (along ? 0 : 1)) % (tower ? 2 : 3);
          let name: string, win = '';
          if (door) name = brick || f === 0 ? 'Wall_UnevenBrick_Door_Round' : 'Wall_Plaster_Door_Round';
          else if (f === 0 && !tower) { name = pat === 1 ? 'Wall_UnevenBrick_Window_Thin_Round' : 'Wall_UnevenBrick_Straight'; if (pat === 1) win = 'Window_Thin_Round1'; }
          else if (brick) { name = pat === 0 ? (tower ? 'Wall_UnevenBrick_Window_Thin_Round' : 'Wall_UnevenBrick_Window_Wide_Round') : 'Wall_UnevenBrick_Straight'; if (pat === 0) win = tower ? 'Window_Thin_Round1' : 'Window_Wide_Round1'; }
          else { name = pat === 0 ? 'Wall_Plaster_Window_Wide_Round' : pat === 1 ? 'Wall_Plaster_WoodGrid' : 'Wall_Plaster_Window_Thin_Round'; if (pat === 0) win = 'Window_Wide_Round1'; if (pat === 2) win = 'Window_Thin_Round1'; }
          const c = cell(f, i, j);
          put(name, px, y, pz, sd.ry, c);
          if (win) put(win, px, y, pz, sd.ry, c);
          if (door) put('Door_1_Round', px - Math.cos(sd.ry) * .53, y, pz + Math.sin(sd.ry) * .53, sd.ry, c);
        }
      }
      // angles
      for (const [cx, cz, i, j] of [[x0, z0, 0, 0], [x0 + b.w, z0, b.nx - 1, 0], [x0, z0 + b.d, 0, b.nz - 1], [x0 + b.w, z0 + b.d, b.nx - 1, b.nz - 1]] as const)
        put(brick || f === 0 ? 'Corner_Exterior_Brick' : 'Corner_Exterior_Wood', cx, y, cz, 0, cell(f, i, j));
      // planchers (vus quand l'étage du dessus est détruit) et cloisons entre blocs (vues quand le voisin est détruit)
      for (let i = 0; i < b.nx; i++) for (let j = 0; j < b.nz; j++) {
        const c = cell(f, i, j), cx = x0 + i * 2 + 1, cz = z0 + j * 2 + 1;
        if (f < b.f - 1) put(brick ? 'Floor_Brick' : 'Floor_WoodDark', cx, y + 3 + .01, cz, 0, c);
        if (i < b.nx - 1) quad('plaster', 2, 3, cx + .94, y + 1.5, cz, Math.PI / 2, c);
        if (i > 0) quad('plaster', 2, 3, cx - .94, y + 1.5, cz, -Math.PI / 2, c);
        if (j < b.nz - 1) quad('plaster', 2, 3, cx, y + 1.5, cz + .94, 0, c);
        if (j > 0) quad('plaster', 2, 3, cx, y + 1.5, cz - .94, Math.PI, c);
      }
    }
    // socle de pierre sous le rez-de-chaussée là où le terrain descend
    if (b.g - b.low > .25) {
      const h = b.g - b.low + .4, yc = b.g - h / 2, sk = SOLIDS.findIndex(s => s.tag === 'socle' && s.k === 'b' && Math.abs((s.x0 + s.x1) / 2 - b.x) < .01 && Math.abs((s.z0 + s.z1) / 2 - b.z) < .01);
      const ch = Math.max(0, sk);
      quad('stone', b.w + .3, h, b.x, yc, z0 - .16, Math.PI, ch); quad('stone', b.w + .3, h, b.x, yc, z0 + b.d + .16, 0, ch);
      quad('stone', b.d + .3, h, x0 - .16, yc, b.z, -Math.PI / 2, ch); quad('stone', b.d + .3, h, x0 + b.w + .16, yc, b.z, Math.PI / 2, ch);
    }
    // le toit
    const top = b.g + b.f * 3, r = b.roofIdx;
    if (tower) {
      const s = b.w / 4; put('Roof_Tower_RoundTiles', b.x, top, b.z, 0, r, [s, Math.min(s, 1.45), s]);
    } else {
      const key = `${b.w}x${b.d}`, rot = !ROOFS.has(key);
      const rw = rot ? b.d : b.w;
      put(`Roof_RoundTiles_${rot ? `${b.d}x${b.w}` : key}`, b.x, top, b.z, rot ? Math.PI / 2 : 0, r);
      // pignons aux deux bouts du faîte (leur face décorée regarde vers +z)
      const gx = rot ? b.w / 2 : 0, gz = rot ? 0 : b.d / 2;
      put(`Roof_Front_Brick${rw}`, b.x + gx, top, b.z + gz, rot ? Math.PI / 2 : 0, r);
      put(`Roof_Front_Brick${rw}`, b.x - gx, top, b.z - gz, rot ? -Math.PI / 2 : Math.PI, r);
      if (!brick) put(rnd() < .5 ? 'Prop_Chimney' : 'Prop_Chimney2', b.x + b.w * .22, top + .7, b.z - b.d * .2, 0, r);
    }
  }
  // le linteau de la porte sud, avec ses créneaux
  {
    const li = SOLIDS.findIndex(s => s.tag === 'linteau');
    for (let k = 0; k < 3; k++) {
      put('Wall_UnevenBrick_Straight', GATE.x - 2 + k * 2, GATE.y0 - .1, GATE.z - 1, 0, li, [1, .55, 1]);
      put('Wall_UnevenBrick_Straight', GATE.x - 2 + k * 2, GATE.y0 - .1, GATE.z + 1, Math.PI, li, [1, .55, 1]);
      put('Floor_Brick', GATE.x - 2 + k * 2, GATE.y1 + .01, GATE.z, 0, li);
    }
  }

  // ---------- tout fusionner : un maillage par matériau ----------
  const meshes: THREE.Mesh[] = [];
  for (const [mat, list] of groups) {
    const g = mergeGeometries(list, false); if (!g) continue;
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = depthMat;
    scene.add(m); meshes.push(m);
  }
  for (const l of groups.values()) for (const g of l) g.dispose();

  // ---------- la fontaine de la grande place ----------
  const breakables = new Map<number, THREE.Object3D>();
  let fountainAnim: (t: number) => void = () => {};
  {
    const fi = SOLIDS.findIndex(s => s.tag === 'fontaine'), s = SOLIDS[fi];
    const fg = new THREE.Group(), y0 = s.top - .9;
    const stone = new THREE.MeshStandardMaterial({ map: tex('tex/rock.jpg', 2), color: '#cfc6b8', roughness: .85 });
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(FOUNTAIN.r, FOUNTAIN.r + .15, .75, 40, 1, true), stone); basin.position.y = y0 + .38;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(FOUNTAIN.r, .16, 10, 48), stone); rim.rotation.x = Math.PI / 2; rim.position.y = y0 + .76;
    const water = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN.r - .05, 40), new THREE.MeshStandardMaterial({ color: '#4fb8d8', roughness: .05, metalness: .1, transparent: true, opacity: .85 }));
    water.rotation.x = -Math.PI / 2; water.position.y = y0 + .62;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(.32, .45, 1.9, 16), stone); pillar.position.y = y0 + 1;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1, .35, .35, 28), stone); bowl.position.y = y0 + 1.95;
    const top = new THREE.Mesh(new THREE.SphereGeometry(.28, 16, 12), stone); top.position.y = y0 + 2.35;
    fg.add(basin, rim, water, pillar, bowl, top);
    fg.position.set(s.k === 'c' ? s.x : 0, 0, s.k === 'c' ? s.z : 0);
    fg.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(fg); breakables.set(fi, fg);
    const wm = water.material as THREE.MeshStandardMaterial;
    fountainAnim = t => { wm.color.setHSL(.53, .55, .55 + Math.sin(t * 2) * .03); };
  }

  return {
    breakables,
    setGone(idx, full) {
      if (full) goneData.fill(0);
      for (const i of idx) if (i >= 0 && i < GW * GH) goneData[i] = 255;
      goneTex.needsUpdate = true;
    },
    debrisMats(i) { return [...(srcMats.get(i) ?? [])]; },
    update(t) { fountainAnim(t); },
  };
}
