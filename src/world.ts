// ============================================================
// L'île à l'écran, version « peinte » : ciel nuageux, mer turquoise qui gèle,
// herbe dense qui ondule, brûle, repousse et se couche sous les pas, feu qui
// court dans les prés, décor qui vole en éclats, arbres du Bosquet.
// ============================================================
import * as THREE from 'three';
import { shrinkTexture, TEX_MAX } from './texmem';
import { TOUCH } from './engine';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { shoreR, terrainH, isGrassy, SOLIDS, PALMS, HILL, LIGHTHOUSE, MAP, type Solid } from '../shared/island';
import { PLAZA } from '../shared/city';
import { buildCity } from './cityview';
import { Grid, G, ST, BASE } from '../shared/grid';
import { GROVE } from '../shared/elements';
import type { PSys } from './particles';
import { structure, buildForest, buildLife, M as DM } from './decor';
import type { Kit } from './kit';
import { buildHouse, propFor, kkFor, kitForest, kitGround, makeLiving, villageClutter } from './village';

const rnd = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
export const std = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, metalness: 0, ...o });
const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

/** Bruit de valeur, partagé par plusieurs shaders. */
const CHUNK = new Set(['mur', 'toit', 'linteau', 'socle']);
const GLSL_NOISE = `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vnoise(p); p*=2.03; a*=.5; } return s; }`;

function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
const planks = (base: string, dark: string, n: number, vertical = true) => canvasTex(256, 256, x => {
  x.fillStyle = base; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < n; i++) {
    const p = i * 256 / n, w = 256 / n;
    const g = vertical ? x.createLinearGradient(p, 0, p + w, 0) : x.createLinearGradient(0, p, 0, p + w);
    g.addColorStop(0, 'rgba(255,255,255,.08)'); g.addColorStop(1, `rgba(0,0,0,${.08 + (i % 3) * .05})`);
    x.fillStyle = g; vertical ? x.fillRect(p, 0, w, 256) : x.fillRect(0, p, 256, w);
    x.fillStyle = dark; vertical ? x.fillRect(p, 0, 3, 256) : x.fillRect(0, p, 256, 3);
    x.strokeStyle = 'rgba(0,0,0,.12)'; x.lineWidth = 1;
    for (let k = 0; k < 5; k++) { x.beginPath(); const o = p + 4 + ((i * 37 + k * 23) % (w - 8)); vertical ? (x.moveTo(o, 0), x.bezierCurveTo(o + 3, 90, o - 3, 170, o, 256)) : (x.moveTo(0, o), x.bezierCurveTo(90, o + 3, 170, o - 3, 256, o)); x.stroke(); }
  }
});
function merge(root: THREE.Object3D, into: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const inv = into.matrixWorld.clone().invert(), groups = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>(), done: THREE.Mesh[] = [];
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || o.userData.dyn || Array.isArray(m.material)) return;
    for (let p = o.parent; p; p = p.parent) if (p.userData.dyn) return;
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    const mat = m.material as THREE.MeshStandardMaterial;
    for (const k of Object.keys(g.attributes)) if (!(k === 'position' || k === 'normal' || (k === 'uv' && mat.map) || (k === 'color' && mat.vertexColors))) g.deleteAttribute(k);
    if (mat.map && !g.attributes.uv) return;
    g.applyMatrix4(inv.clone().multiply(m.matrixWorld));
    if (!groups.has(mat)) groups.set(mat, { geos: [], cast: m.castShadow });
    groups.get(mat)!.geos.push(g); done.push(m); void g;
  });
  for (const m of done) m.parent?.remove(m);
  for (const [mat, { geos, cast }] of groups) {
    const g = mergeGeometries(geos, false); if (!g) continue;
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = cast; mesh.receiveShadow = true; into.add(mesh);
  }
}
const shade = (m: THREE.Object3D) => { m.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return m; };

export interface WorldCtx { camera: THREE.PerspectiveCamera; players: THREE.Vector4[]; holes: THREE.Vector3[] }
export interface World {
  sun: THREE.DirectionalLight; grid: Grid;
  update(t: number, dt: number, ctx: WorldCtx): void;
  follow(x: number, z: number): void;
  applyGrid(c: number[], full?: boolean): void;
  broken(idx: number[], full?: boolean): void;
  addTree(id: number, x: number, y: number, z: number, age: number): void;
  removeTree(id: number): void;
  reset(): void;
}

export function buildWorld(scene: THREE.Scene, quality: string, P: PSys, kit?: Kit): World {
  const high = quality === 'high', city = MAP === 'cite';
  /** textures du sol et des bâtiments (CC0), répétées */
  const texCache = new Map<string, THREE.Texture>();
  const tex = (path: string, rep = 1, srgb = true) => {
    const k = path + rep; let t = texCache.get(k);
    if (!t) { t = new THREE.TextureLoader().load(import.meta.env.BASE_URL + path, tt => shrinkTexture(tt, path.includes('sky') ? (TOUCH ? 1024 : 4096) : TEX_MAX)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; texCache.set(k, t); }
    return t;
  };
  const anim: ((t: number, dt: number) => void)[] = [];
  const HORIZON = new THREE.Color('#bfc4d2');
  scene.background = HORIZON.clone();
  scene.fog = new THREE.Fog(HORIZON, 90, 520);
  const SUN = new THREE.Vector3(.553, .743, .376).normalize();

  // ---------- ciel : une vraie photo de ciel (HDRI CC0, Poly Haven), soleil aligné sur la lumière ----------
  const skyTex = tex('tex/sky.jpg'); skyTex.mapping = THREE.EquirectangularReflectionMapping; skyTex.wrapS = THREE.ClampToEdgeWrapping; skyTex.repeat.set(1, 1);
  scene.background = skyTex; scene.backgroundIntensity = 1;

  // ---------- lumières ----------
  scene.add(new THREE.HemisphereLight('#cfe6ff', '#8a7a52', .7));
  const sun = new THREE.DirectionalLight('#fff0d8', 2.7);
  sun.castShadow = quality !== 'low';
  const sm = high ? (TOUCH ? 2048 : 4096) : TOUCH ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 5, far: 160 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .035; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const fireLight = new THREE.PointLight('#ff7a2a', 0, 22, 1.6); scene.add(fireLight);
  const statics = new THREE.Group(); scene.add(statics);

  // ---------- état vivant de l'île : une texture que lisent le sol, l'herbe et la mer ----------
  const grid = new Grid();
  const stData = new Uint8Array(G.w * G.h * 4);
  const stateTex = new THREE.DataTexture(stData, G.w, G.h, THREE.RGBAFormat);
  stateTex.magFilter = stateTex.minFilter = THREE.LinearFilter; stateTex.needsUpdate = true;
  const GU = new THREE.Vector4(G.x0, G.z0, G.w, G.h);
  // profondeur de l'eau (pour les couleurs de la mer)
  const DR = 2, dW = G.w * DR, dH = G.h * DR, dData = new Uint8Array(dW * dH * 4);
  for (let j = 0; j < dH; j++) for (let i = 0; i < dW; i++) {
    const h = terrainH(G.x0 + (i + .5) / DR, G.z0 + (j + .5) / DR), k = (j * dW + i) * 4;
    dData[k] = Math.round(Math.max(0, Math.min(1, -h / 5)) * 255); dData[k + 3] = 255;
  }
  const depthTex = new THREE.DataTexture(dData, dW, dH, THREE.RGBAFormat);
  depthTex.magFilter = depthTex.minFilter = THREE.LinearFilter; depthTex.needsUpdate = true;
  const burning = new Set<number>(), frozen = new Set<number>();
  function writeCell(i: number) {
    const s = grid.st[i], k = i * 4;
    stData[k] = s === ST.burning ? 255 : 0; stData[k + 1] = s === ST.burnt || s === ST.burning ? 255 : 0;
    stData[k + 2] = s === ST.frozen ? 255 : 0; stData[k + 3] = s === ST.lush ? 255 : 0;
    if (s === ST.burning) burning.add(i); else burning.delete(i);
    if (s === ST.frozen) frozen.add(i); else frozen.delete(i);
  }
  function applyGrid(c: number[], full = false) {
    grid.apply(c, full);
    if (full) for (let i = 0; i < grid.st.length; i++) writeCell(i);
    else for (const i of grid.changed) writeCell(i);
    grid.changed.clear(); stateTex.needsUpdate = true;
  }
  const stateGLSL = `uniform sampler2D uState; uniform vec4 uG;
    vec4 stateAt(vec2 p){ vec2 uv = (p - uG.xy) / uG.zw; if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return vec4(0.); return texture2D(uState, uv); }`;

  // ---------- le sol : herbe, sable, roche, pavés (textures CC0), teintés et vivants ----------
  {
    const RES = 2, geo = new THREE.PlaneGeometry(G.w, G.h, G.w * RES, G.h * RES);
    geo.rotateX(-Math.PI / 2); geo.translate(G.x0 + G.w / 2, 0, G.z0 + G.h / 2);
    const p = geo.attributes.position as THREE.BufferAttribute, col: number[] = [], wts: number[] = [], plz: number[] = [], uvs: number[] = [];
    const hn = (x: number, z: number) => Math.sin(x * 1.3 + z * .4) * Math.cos(z * 1.1 - x * .5) * .5 + Math.sin(x * 3.1 - z * 2.7) * .25;
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = terrainH(x, z); p.setY(i, h);
      const n = hn(x, z);
      let gr = 0; for (const [dx, dz] of [[0, 0], [.6, 0], [-.6, 0], [0, .6], [0, -.6]]) gr += isGrassy(x + dx, z + dz) ? .2 : 0;
      const e = .3, sl = Math.hypot(terrainH(x + e, z) - terrainH(x - e, z), terrainH(x, z + e) - terrainH(x, z - e)) / (2 * e);
      let wg = 0, ws = 0, wr = 0, wp = 0, pl = 0;
      if (city) {
        const inside = h > .6 && sl < 1.2;
        wp = inside ? 1 - gr : 0; wg = inside ? gr : 0; wr = inside ? 0 : 1;
        if (!inside && h < -.2) { ws = .6; wr = .4; }
        const dp = Math.hypot(x - PLAZA.x, z - PLAZA.z); pl = inside ? 1 - THREE.MathUtils.smoothstep(dp, PLAZA.r - .6, PLAZA.r + .4) : 0;
        if (sl > .45 && h > .4) { const k = Math.min(1, (sl - .45) * 3); wr = Math.max(wr, k); wp *= 1 - k; wg *= 1 - k; pl *= 1 - k; }
      } else {
        wg = h > .05 ? gr : 0; ws = 1 - wg;
        if (sl > .5 && h > .5) { const k = Math.min(1, (sl - .5) * 5); wr = k; wg *= 1 - k; ws *= 1 - k; }
      }
      const tot = wg + ws + wr + wp || 1; wts.push(wg / tot, ws / tot, wr / tot, wp / tot); plz.push(pl);
      // teinte : variations douces, sable mouillé au bord de l'eau, fond marin
      c.setRGB(1, 1, 1).multiplyScalar(.9 + n * .12);
      if (!city && h < .35) c.multiply(new THREE.Color(1, .9, .78).lerp(new THREE.Color(1, 1, 1), Math.max(0, h / .35)));
      if (h < -.05) c.multiply(new THREE.Color(.85, .82, .7));
      col.push(c.r, c.g, c.b); uvs.push(x / 3, z / 3);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('aW', new THREE.Float32BufferAttribute(wts, 4));
    geo.setAttribute('aPlz', new THREE.Float32BufferAttribute(plz, 1));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    const mat = std('#ffffff', { vertexColors: true, roughness: .92, normalMap: tex('tex/pave_n.jpg', 1, false), normalScale: new THREE.Vector2(.9, .9) });
    const fu = { uState: { value: stateTex }, uG: { value: GU }, uT: { value: 0 }, tGrass: { value: tex('tex/grass.jpg') }, tSand: { value: tex('tex/sand.jpg') }, tRock: { value: tex('tex/rock.jpg') }, tPave: { value: tex('tex/pave.jpg') }, tPlaza: { value: tex('tex/plaza.jpg') } };
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, fu);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn; varying vec4 vW; varying float vPlz; attribute vec4 aW; attribute float aPlz;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.)).xyz; vWn = normalize(mat3(modelMatrix) * objectNormal); vW = aW; vPlz = aPlz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vWp; varying vec3 vWn; varying vec4 vW; varying float vPlz; uniform float uT; uniform sampler2D tGrass, tSand, tRock, tPave, tPlaza; ${stateGLSL} ${GLSL_NOISE}
        vec3 tri(sampler2D t, vec3 p, vec3 n, float s){ vec3 b = pow(abs(n), vec3(4.)); b /= max(1e-4, b.x + b.y + b.z); return texture2D(t, p.zy / s).rgb * b.x + texture2D(t, p.xz / s).rgb * b.y + texture2D(t, p.xy / s).rgb * b.z; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 wuv = vWp.xz;
          // deux échelles mélangées pour casser la répétition
          vec3 tg = texture2D(tGrass, wuv / 4.).rgb * .6 + texture2D(tGrass, wuv / 15. + .37).rgb * .4;
          // prairies façon peinture : grandes taches jaune-vert et vert-bleu, comme les prés de Genshin
          float mdw = vnoise(wuv * .028 + 3.1), mdw2 = vnoise(wuv * .061 - 1.7);
          tg *= mix(vec3(1.), vec3(1.16, 1.08, .62), smoothstep(.5, .82, mdw)) * mix(vec3(1.), vec3(.84, 1.02, 1.1), smoothstep(.55, .85, mdw2));
          vec3 ts = texture2D(tSand, wuv / 4.).rgb * .6 + texture2D(tSand, wuv / 15. + .21).rgb * .4;
          vec3 tr = tri(tRock, vWp, vWn, 5.);
          vec3 tp = texture2D(tPave, wuv / 3.).rgb;
          vec3 tq = texture2D(tPlaza, wuv / 3.2).rgb;
          vec3 alb = tg * vec3(.95, 1.05, .8) * vW.x + ts * vec3(1.08, 1.02, .95) * vW.y + tr * vW.z + tp * vec3(1.05, 1., .95) * vW.w;
          alb = mix(alb, tq * vec3(1.06, 1.02, .96), vPlz);
          diffuseColor.rgb *= alb * 1.12;
          vec4 st = stateAt(vWp.xz); float nn = vnoise(vWp.xz * 1.9), nn2 = vnoise(vWp.xz * 7.);
          float sBurnt = smoothstep(.3, .62, st.g + (nn - .5) * .45);
          float sFire = smoothstep(.3, .7, st.r + (nn2 - .5) * .5);
          float sIce = smoothstep(.32, .6, st.b + (nn - .5) * .35);
          float sLush = smoothstep(.3, .7, st.a);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.75, 1.08, .7), sLush);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09, .075, .065) * (.6 + nn2 * .7), sBurnt);
          float crack = smoothstep(.04, .0, abs(vnoise(vWp.xz * 2.3) - .5)) * .5;
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.66, .78, .84), vec3(.45, .65, .8), crack + nn2 * .25), sIce * .92);`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(nonPerturbedNormal, normal, clamp(vW.w * (1. - vPlz * .6), 0., 1.)));')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .18, sIce);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float fl = .65 + .35 * sin(uT * 9. + nn2 * 20.);
          totalEmissiveRadiance += vec3(1.7, .5, .1) * (.3 + .7 * smoothstep(3., 11., length(vViewPosition))) * sFire * fl * smoothstep(.45, .8, nn2 + .25) + vec3(.9, .2, .03) * sBurnt * smoothstep(.75, .95, nn2) * st.r * 2.;`);
    };
    anim.push(t => { fu.uT.value = t; });
    const ground = new THREE.Mesh(geo, mat); ground.receiveShadow = true; ground.userData.dyn = true; scene.add(ground);
  }

  // ---------- la mer (gèle sous le Givre) ----------
  {
    const wu = { uT: { value: 0 }, uSun: { value: SUN }, uState: { value: stateTex }, uDepth: { value: depthTex }, uG: { value: GU } };
    const mat = new THREE.ShaderMaterial({
      fog: true, lights: false,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...wu },
      vertexShader: `uniform float uT; ${stateGLSL} varying vec3 vW; varying float vIce;
        #include <fog_pars_vertex>
        void main(){
          vec3 p = (modelMatrix * vec4(position, 1.)).xyz;
          vIce = smoothstep(.25, .6, stateAt(p.xz).b);
          float w = sin(p.x * .35 + uT * 1.2) * .07 + sin(p.z * .43 - uT) * .07 + sin((p.x + p.z) * .9 + uT * 2.1) * .03;
          p.y += mix(w, .1, vIce);
          vW = p; vec4 mvPosition = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform float uT; uniform vec3 uSun; uniform sampler2D uDepth; ${stateGLSL} varying vec3 vW; varying float vIce; ${GLSL_NOISE}
        #include <fog_pars_fragment>
        void main(){
          vec2 uv = (vW.xz - uG.xy) / uG.zw;
          float dep = (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) ? 1. : texture2D(uDepth, uv).r;
          float r = length(vW.xz);
          vec3 c = mix(vec3(.3, .93, .85), vec3(.05, .68, .82), smoothstep(.0, .16, dep));
          c = mix(c, vec3(.03, .42, .74), smoothstep(.15, .7, dep));
          c = mix(c, vec3(.02, .3, .6), smoothstep(60., 200., r));
          // lumière qui danse au fond, près des plages
          float ca = vnoise(vW.xz * 1.4 + vec2(uT * .5, uT * .3)) * vnoise(vW.xz * 1.9 - vec2(uT * .35, -uT * .25));
          c += vec3(.7, 1., .9) * smoothstep(.3, .5, ca) * .28 * (1. - smoothstep(.03, .25, dep));
          // reflets du soleil et du ciel
          vec3 n = normalize(vec3((vnoise(vW.xz * 1.6 + uT * .6) - .5) * .5, 1., (vnoise(vW.zx * 1.6 - uT * .5) - .5) * .5));
          vec3 v = normalize(cameraPosition - vW);
          float fr = pow(1. - max(dot(n, v), 0.), 4.);
          c = mix(c, vec3(.75, .88, 1.), fr * .55);
          c += vec3(1.5, 1.35, 1.1) * pow(max(dot(reflect(-uSun, n), v), 0.), 160.) * 1.4;
          // écume qui lèche le rivage
          float br = vnoise(vW.xz * 2.4 + uT * .7);
          float foam = smoothstep(.055, .0, dep - .02 + br * .035 + sin(uT * 1.8 + r * 1.3) * .012);
          float band = smoothstep(.9, 1., sin(dep * 70. - uT * 2.2 + br * 2.)) * (1. - smoothstep(.0, .12, dep));
          c = mix(c, vec3(1.), clamp(foam + band * .5, 0., 1.));
          // glace : blanc-bleu, craquelée, brillante
          float cr = smoothstep(.035, .0, abs(vnoise(vW.xz * 1.7) - .5)) + smoothstep(.025, .0, abs(vnoise(vW.xz * 4.1 + 3.) - .5)) * .6;
          vec3 ice = mix(vec3(.66, .8, .88), vec3(.4, .64, .84), cr * .6 + vnoise(vW.xz * 6.) * .2);
          ice += vec3(1.) * pow(max(dot(reflect(-uSun, vec3(0., 1., 0.)), v), 0.), 40.) * .6;
          c = mix(c, ice, vIce);
          gl_FragColor = vec4(c, 1.);
          #include <fog_fragment>
        }`,
    });
    const inner = new THREE.PlaneGeometry(G.w, G.h, G.w * 2, G.h * 2); inner.rotateX(-Math.PI / 2); inner.translate(G.x0 + G.w / 2, 0, G.z0 + G.h / 2);
    const wIn = new THREE.Mesh(inner, mat); wIn.userData.dyn = true; scene.add(wIn);
    const outer = new THREE.PlaneGeometry(900, 900, 90, 90); outer.rotateX(-Math.PI / 2); outer.translate(0, -.04, 0);
    const wOut = new THREE.Mesh(outer, mat); wOut.userData.dyn = true; wOut.renderOrder = -1; scene.add(wOut);
    anim.push(t => { wu.uT.value = t; });
  }

  // ---------- herbe dense : des brins par dizaines de milliers ----------
  const players = Array.from({ length: 8 }, () => new THREE.Vector4(0, -99, 0, 0));
  const grassU = { uT: { value: 0 }, uState: { value: stateTex }, uG: { value: GU }, uP: { value: players }, uSun: { value: SUN } };
  const grassTiles: THREE.Mesh[] = [];
  {
    const blade = new THREE.BufferGeometry(), segs = 3, bp: number[] = [], bi: number[] = [];
    for (let i = 0; i <= segs; i++) { const h = i / segs, w = (1 - Math.pow(h, 1.6)) * .64; if (i < segs) bp.push(-w, h, 0, w, h, 0); else bp.push(0, 1, 0); }
    for (let i = 0; i < segs; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; if (i < segs - 1) bi.push(a, b, c, b, d, c); else bi.push(a, b, c); }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); blade.setIndex(bi);
    const flower = new THREE.PlaneGeometry(1, 1); flower.rotateX(-Math.PI / 2);
    const mk = (isFlower: boolean) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide, fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...grassU },
      vertexShader: `uniform float uT; uniform vec4 uP[8]; ${stateGLSL}
        attribute vec4 iOff; attribute vec4 iDat; varying float vH; varying vec4 vSt; varying float vR; varying vec2 vUv; varying float vFar;
        #include <fog_pars_vertex>
        void main(){
          vec4 st = stateAt(iOff.xz); vSt = st; vR = iDat.z;
          vec3 p = position; float h = ${isFlower ? '1.' : 'p.y'};
          float hg = iDat.x * (1. + st.a * .7) * mix(1., .1, st.g) * mix(1., .6, st.r);
          ${isFlower ? `vUv = position.xz + .5; p *= iDat.y * (1. - st.g) * (1. - st.b * .3); p.y = hg;` : `vUv = vec2(p.x + .5, h); p.x *= iDat.y; p.y *= hg;`}
          float c = cos(iOff.w), s = sin(iOff.w); p.xz = mat2(c, -s, s, c) * p.xz;
          // vent (les brins gelés ne bougent plus) et pas des joueurs qui couchent l'herbe
          float gust = sin(uT * .9 + iOff.x * .08 + iOff.z * .05) * .5 + .5;
          float w = sin(uT * 2.1 + iOff.x * .45 + iOff.z * .3) * .55 + sin(uT * 3.7 + iOff.x * 1.3 - iOff.z * .9) * .2;
          vec2 bend = vec2(.7, .45) * (w * .35 + gust * .45) * (1. - st.b * .95) + vec2(cos(iOff.w * 2.3), sin(iOff.w * 2.3)) * .22;
          for (int i = 0; i < 8; i++) {
            vec3 d = iOff.xyz - uP[i].xyz; float dl = length(d.xz);
            if (uP[i].w > 0. && dl < 1.3 && d.y > -.5 && d.y < 1.8) bend += d.xz / max(dl, .05) * (1.3 - dl) * 1.4;
          }
          float k = h * h; p.xz += bend * k * hg; p.y -= min(dot(bend, bend), 1.5) * k * hg * .35;
          vec3 wp = iOff.xyz + p; vH = h;
          vec4 mvPosition = viewMatrix * vec4(wp, 1.); gl_Position = projectionMatrix * mvPosition; vFar = -mvPosition.z;
          #include <fog_vertex>
        }`,
      fragmentShader: `uniform float uT; varying float vH; varying vec4 vSt; varying float vR; varying vec2 vUv; varying float vFar;
        #include <fog_pars_fragment>
        void main(){
          ${isFlower ? `
          vec2 q = vUv * 2. - 1.; float a = atan(q.y, q.x), r = length(q);
          float pet = .55 + .45 * abs(cos(a * 2.5 + vR * 6.)); if (r > pet) discard;
          vec3 pc = vR < .45 ? mix(vec3(.2, .3, 1.), vec3(.35, .45, 1.), vR * 2.) : vR < .62 ? vec3(1., .5, .74) : vR < .8 ? vec3(1., .98, .93) : vR < .92 ? vec3(1., .84, .25) : vec3(.72, .5, 1.);
          vec3 col = mix(pc, vec3(1., .78, .15), smoothstep(.3, .15, r));
          col = mix(col, vec3(.85, .95, 1.), vSt.b * .8);
          if (vSt.g > .5) discard;` : `
          vec3 base = vec3(.11, .3, .07), tip = mix(vec3(.5, .82, .24), vec3(.66, .9, .3), vR);
          tip = mix(tip, vec3(.3, .72, .2), vSt.a * .7);
          vec3 col = mix(base, tip, smoothstep(0., 1., vH)) * (.55 + .45 * vH);
          col += vec3(.95, .85, .45) * pow(clamp(vH, 0., 1.), 3.) * .18;
          // brûlé : chaume noir ; en feu : pointes incandescentes ; gelé : givre blanc
          col = mix(col, vec3(.05, .04, .035), vSt.g);
          col = mix(col, vec3(4., 1.2, .25) * (.7 + .3 * sin(uT * 14. + vR * 30.)), vSt.r * smoothstep(.2, 1., vH));
          col = mix(col, mix(vec3(.42, .6, .72), vec3(.7, .8, .86), vH), vSt.b * .9);`}
          gl_FragColor = vec4(col, 1.);
          #include <fog_fragment>
        }`,
    });
    const bladeM = mk(false), flowerM = mk(true);
    // herbe allégée : moins de brins, un peu plus larges, sur un sol texturé qui fait le reste
    const dens = quality === 'high' ? 10 : quality === 'medium' ? (TOUCH ? 4 : 5) : TOUCH ? 2 : 3, TILE = 8;   // île agrandie : même nombre de brins au total
    const blocked = (x: number, z: number) => SOLIDS.some(s => s.k === 'c' ? Math.hypot(x - s.x, z - s.z) < s.r + .1 : x > s.x0 - .1 && x < s.x1 + .1 && z > s.z0 - .1 && z < s.z1 + .1);
    for (let tz = G.z0; tz < G.z0 + G.h; tz += TILE) for (let tx = G.x0; tx < G.x0 + G.w; tx += TILE) {
      const off: number[] = [], dat: number[] = [], fOff: number[] = [], fDat: number[] = [];
      let any = false;
      for (let k = 0; k < 6 && !any; k++) for (let m = 0; m < 6 && !any; m++) if (isGrassy(tx + k * 1.6, tz + m * 1.6)) any = true;
      if (!any) continue;
      const n = TILE * TILE * dens;
      for (let i = 0; i < n; i++) {
        const x = tx + rnd() * TILE, z = tz + rnd() * TILE;
        if (!isGrassy(x, z)) continue;
        const h = terrainH(x, z); if (h < .1 || blocked(x, z)) continue;
        const patch = Math.sin(x * .7) * Math.cos(z * .6) * .5 + .5;
        off.push(x, h - .02, z, rnd() * Math.PI * 2);
        dat.push(.32 + rnd() * .3 + patch * .28, .07 + rnd() * .05, rnd(), 0);
        const meadow = Math.max(0, Math.sin(x * .23 + 2) * Math.cos(z * .19 - 1) * .5 + Math.sin(x * .07 - z * .09) * .5 + .15);
        if (rnd() < .03 + meadow * .2) { fOff.push(x, h, z, rnd() * 6.28); fDat.push(.36 + rnd() * .28, .13 + rnd() * .07, meadow > .45 && rnd() < .75 ? rnd() * .45 : .45 + rnd() * .55, 0); }
      }
      if (!off.length) continue;
      for (const [g0, o, d, mat] of [[blade, off, dat, bladeM], [flower, fOff, fDat, flowerM]] as const) {
        if (!o.length) continue;
        const g = new THREE.InstancedBufferGeometry();
        g.index = g0.index; g.setAttribute('position', g0.attributes.position);
        g.setAttribute('iOff', new THREE.InstancedBufferAttribute(new Float32Array(o), 4));
        g.setAttribute('iDat', new THREE.InstancedBufferAttribute(new Float32Array(d), 4));
        g.instanceCount = o.length / 4;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(tx + TILE / 2, terrainH(tx + TILE / 2, tz + TILE / 2), tz + TILE / 2), TILE * .8 + 1.5);
        const mesh = new THREE.Mesh(g, mat); mesh.userData.dyn = true; mesh.userData.full = g.instanceCount; mesh.userData.c = g.boundingSphere.center;
        scene.add(mesh); grassTiles.push(mesh);
      }
    }
    anim.push(t => { grassU.uT.value = t; });
  }

  // ---------- palmiers ----------
  const bark = std('#9a6a3a', { flatShading: true }), bark2 = std('#83582f', { flatShading: true });
  const leafM = std('#ffffff', { vertexColors: true, side: THREE.DoubleSide, roughness: .7 });
  function frond(len: number) {
    const N = 10, pos: number[] = [], col: number[] = [], dark = new THREE.Color('#2f7d24'), light = new THREE.Color('#7ccc45');
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= N; i++) { const u = i / N; pts.push(new THREE.Vector3(u * len, Math.sin(u * 2.2) * .5 - u * u * 1.6, 0)); }
    for (let i = 0; i < N; i++) {
      const u0 = i / N, u1 = (i + 1) / N, w0 = Math.sin(Math.PI * Math.min(1, u0 * 1.1)) * .55, w1 = Math.sin(Math.PI * Math.min(1, u1 * 1.1)) * .55;
      const a = pts[i], b = pts[i + 1], c = dark.clone().lerp(light, u0);
      const quad = (side: number, cc: THREE.Color) => {
        const a2 = a.clone().add(new THREE.Vector3(0, -.12 * w0, side * w0)), b2 = b.clone().add(new THREE.Vector3(0, -.12 * w1, side * w1));
        for (const v of [a, a2, b, b, a2, b2]) { pos.push(v.x, v.y, v.z); col.push(cc.r, cc.g, cc.b); }
      };
      quad(1, c); quad(-1, c.clone().multiplyScalar(.82));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals(); return g;
  }
  const frondG = [frond(2.8), frond(3.3), frond(2.4)];
  for (const [x, z, seed] of (city ? [] : PALMS)) {
    const g = terrainH(x, z), group = new THREE.Group(); group.position.set(x, g, z);
    const lean = new THREE.Vector3(Math.cos(seed), 0, Math.sin(seed)), H = 5.8, S = 10;
    let prev = new THREE.Vector3();
    for (let i = 1; i <= S; i++) {
      const u = i / S, p = new THREE.Vector3(lean.x * u * u * 1.7, u * H, lean.z * u * u * 1.7);
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(.22 - u * .07, .29 - u * .07, p.distanceTo(prev) * 1.04, 8), i % 2 ? bark : bark2);
      seg.position.copy(prev).add(p).multiplyScalar(.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().sub(prev).normalize());
      group.add(seg); prev = p;
    }
    const crown = new THREE.Group(); crown.position.copy(prev); crown.userData.dyn = true; group.add(crown);
    for (let k = 0; k < 9; k++) { const f = new THREE.Mesh(frondG[k % 3], leafM); f.rotation.set(0, k / 9 * Math.PI * 2 + seed, (rnd() - .5) * .35); crown.add(f); }
    for (let k = 0; k < 3; k++) { const n = new THREE.Mesh(new THREE.SphereGeometry(.17, 8, 6), std('#5d3d20')); n.position.set(Math.cos(k * 2.1) * .22, -.2, Math.sin(k * 2.1) * .22); crown.add(n); }
    shade(group); statics.add(group); merge(crown, crown);
    anim.push(t => { crown.rotation.z = Math.sin(t * .8 + seed) * .05; crown.rotation.x = Math.cos(t * .65 + seed) * .04; });
  }

  // ---------- rochers ----------
  const rockM = std('#ffffff', { vertexColors: true, flatShading: true, roughness: .9 });
  function rockGeo(seed: number) {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position as THREE.BufferAttribute, cols: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), s = .8 + .25 * Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 + y * 1.9 + seed) + .1 * Math.sin(y * 7 + seed);
      p.setXYZ(i, x * s, Math.max(-.3, y) * s, z * s);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal as THREE.BufferAttribute, gray = new THREE.Color('#a0978c'), dark = new THREE.Color('#7f776d'), moss = new THREE.Color('#6f9e3c');
    for (let i = 0; i < p.count; i++) { const c = n.getY(i) > .7 ? moss : gray.clone().lerp(dark, (Math.sin(i * 1.7) * .5 + .5) * .6); cols.push(c.r, c.g, c.b); }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    return g;
  }
  // le décor fait avec les kits : ni fusionné ni mélangé au reste (formats de sommets différents)
  const kitG = new THREE.Group(); scene.add(kitG);
  const livingT = { value: 0 };
  if (kit && !location.search.includes('nolive')) { makeLiving(kit, { uState: { value: stateTex }, uG: { value: GU }, uT: livingT }); anim.push(t => { livingT.value = t; }); }
  for (const s of SOLIDS) {
    if (s.tag !== 'rocher' || s.k !== 'c') continue;
    if (kit) { const o = propFor(kit, s); if (o) { kitG.add(o); continue; } }
    const g = terrainH(s.x, s.z), m = new THREE.Mesh(rockGeo(s.x * 3 + s.z), rockM);
    m.scale.set(s.r * 1.08, s.top - g + .2, s.r * 1.08); m.position.set(s.x, g - .1, s.z); m.rotation.y = s.x;
    shade(m); statics.add(m);
  }
  for (let i = 0; i < (city ? 0 : 12); i++) {
    const a = rnd() * 6.28, r = 4.4 + rnd() * 1.6, x = HILL.x + Math.cos(a) * r, z = HILL.z + Math.sin(a) * r;
    const m = new THREE.Mesh(rockGeo(i), rockM), s = .25 + rnd() * .4; m.scale.set(s, s * .7, s); m.position.set(x, terrainH(x, z) - .05, z); shade(m); statics.add(m);
  }

  // ---------- constructions (celles qui peuvent exploser restent à part) ----------
  const woodTex = planks('#b98048', '#6e4220', 7), deckTex = planks('#cf9a62', '#7d5029', 9, false);
  const crateTex = canvasTex(128, 128, x => {
    x.fillStyle = '#c99354'; x.fillRect(0, 0, 128, 128); x.fillStyle = 'rgba(0,0,0,.1)'; for (let i = 0; i < 5; i++) x.fillRect(0, i * 26 + 10, 128, 2);
    x.strokeStyle = '#6f4420'; x.lineWidth = 12; x.strokeRect(6, 6, 116, 116); x.lineWidth = 9; x.beginPath(); x.moveTo(12, 12); x.lineTo(116, 116); x.stroke();
  });
  const stoneTex = canvasTex(256, 256, x => {
    x.fillStyle = '#8f857a'; x.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 6; row++) for (let k = 0; k < 5; k++) {
      const w = 64, h = 256 / 6, ox = (row % 2) * 32 + k * w - 32;
      x.fillStyle = `hsl(32, 10%, ${58 + ((row * 7 + k * 13) % 5) * 4}%)`; x.beginPath(); x.roundRect(ox + 3, row * h + 3, w - 6, h - 6, 6); x.fill();
      x.fillStyle = 'rgba(0,0,0,.12)'; x.fillRect(ox + 5, row * h + h - 9, w - 10, 5);
    }
  });
  const woodM = std('#ffffff', { map: woodTex }), deckM = std('#ffffff', { map: deckTex }), crateM = std('#ffffff', { map: crateTex });
  const stoneM = std('#ffffff', { map: stoneTex }), marble = std('#e3d8c5'), marble2 = std('#c9bca6'), thatch = std('#d9b366', { flatShading: true });
  const breakables = new Map<number, THREE.Group>(), byGrp = new Map<string, THREE.Group>();
  SOLIDS.forEach((s, idx) => {
    if (s.tag === 'arbre' || s.tag === 'sapin' || s.tag === 'mur' || s.tag === 'toit' || s.tag === 'socle' || s.tag === 'linteau' || s.tag === 'fontaine') return;
    if (s.grp && byGrp.has(s.grp)) { breakables.set(idx, byGrp.get(s.grp)!); return; }
    if (kit && s.tag !== 'rocher') {
      const k = s.mdl ? kkFor(kit, s, anim) : (s.tag === 'maison' || s.tag === 'tour') && s.k === 'b' && s.meta ? buildHouse(kit, s, DM.stone) : propFor(kit, s);
      if (k) { if (s.brk) { scene.add(k); breakables.set(idx, k); if (s.grp) byGrp.set(s.grp, k); } else kitG.add(k); return; }
    }
    const deco = structure(s, anim);
    if (deco) { shade(deco); if (s.brk) { scene.add(deco); breakables.set(idx, deco); if (s.grp) byGrp.set(s.grp, deco); merge(deco, deco); } else statics.add(deco); return; }
    const grp = new THREE.Group();
    if (s.k === 'b') {
      const w = s.x1 - s.x0, d = s.z1 - s.z0, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
      if (s.tag === 'cabane') {
        const g = terrainH(cx, cz) - .3, h = s.top - g;
        const tm = DM.timber.clone(); tm.map = DM.timber.map!.clone(); tm.map.repeat.set(2.2, 1.6); tm.map.needsUpdate = true;
        const walls = new THREE.Mesh(new THREE.BoxGeometry(w - .2, h - .15, d - .2), tm); walls.position.set(cx, g + (h - .15) / 2, cz); grp.add(walls);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(w - .05, .45, d - .05), DM.stone); plinth.position.set(cx, g + .3, cz); grp.add(plinth);
        for (const ox of [-1, 1]) for (const oz of [-1, 1]) { const pot = new THREE.Mesh(new THREE.CylinderGeometry(.16, .12, .3, 8), std('#b8653a')); pot.position.set(cx + ox * (w / 2 + .05), s.top + .15, cz + oz * (d / 2 + .05)); grp.add(pot); const fl = new THREE.Mesh(new THREE.IcosahedronGeometry(.2, 1), std(ox > 0 ? '#e5487a' : '#5b8cff')); fl.position.set(pot.position.x, s.top + .4, pot.position.z); grp.add(fl); }
        const roof = new THREE.Mesh(new THREE.BoxGeometry(w + .3, .18, d + .3), deckM); roof.position.set(cx, s.top - .09, cz); grp.add(roof);
        const rim = new THREE.Mesh(new THREE.BoxGeometry(w + .6, .3, d + .6), thatch); rim.position.set(cx, s.top - .35, cz); grp.add(rim);
        const door = new THREE.Mesh(new THREE.PlaneGeometry(.9, 1.6), std('#3b2414')); door.position.set(cx + w / 2 - .09, g + .95, cz + .4); door.rotation.y = Math.PI / 2; grp.add(door);
        const win = new THREE.Mesh(new THREE.PlaneGeometry(.7, .55), std('#2a1a10')); win.position.set(cx + w / 2 - .09, g + 1.55, cz - .8); win.rotation.y = Math.PI / 2; grp.add(win);
        for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, h + .2, 6), bark2); post.position.set(cx + ox * (w / 2 - .05), g + h / 2, cz + oz * (d / 2 - .05)); grp.add(post); }
      } else if (s.tag.startsWith('caisse')) {
        const g = terrainH(cx, cz) - .2, h = s.top - g, n = s.tag === 'caisse2' ? 2 : 1;
        for (let i = 0; i < n; i++) { const hh = h / n, m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), crateM); m.position.set(cx, g + hh * (i + .5), cz); m.rotation.y = i * .14; grp.add(m); }
      } else if (s.tag === 'muret') {
        const g = terrainH(cx, cz) - .3, h = s.top - g;
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), stoneM.clone()); (m.material as THREE.MeshStandardMaterial).map = stoneTex.clone(); (m.material as THREE.MeshStandardMaterial).map!.repeat.set(Math.max(w, d) / 1.6, h / 1.2);
        m.position.set(cx, g + h / 2, cz); grp.add(m);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(w + .1, .12, d + .1), marble2); cap.position.set(cx, s.top + .02, cz); grp.add(cap);
      } else if (s.tag === 'coffre') {
        const g = terrainH(cx, cz);
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, .5, d), std('#7c4723')); body.position.set(cx, g + .25, cz); grp.add(body);
        const lid = new THREE.Mesh(new THREE.CylinderGeometry(d / 2, d / 2, w, 14, 1, false, 0, Math.PI), std('#8f552b')); lid.rotation.set(0, 0, Math.PI / 2); lid.position.set(cx, g + .5, cz); grp.add(lid);
        for (const ox of [-.35, .35]) { const band = new THREE.Mesh(new THREE.BoxGeometry(.08, .56, d + .04), std('#e8b730', { metalness: .7, roughness: .35 })); band.position.set(cx + ox * w, g + .28, cz); grp.add(band); }
      } else if (s.tag === 'ponton' || s.tag === 'pont') {
        const N = Math.round(d / .44), bridge = s.tag === 'pont';
        for (let i = 0; i < N; i++) {
          const p = new THREE.Mesh(new THREE.BoxGeometry(w, .11, .38), std(i % 2 ? '#bb8450' : '#a87445'));
          p.position.set(cx + (rnd() - .5) * .05, s.top - .055 - (bridge ? Math.sin(i / N * Math.PI) * .12 : 0), s.z0 + (i + .5) * d / N); p.rotation.y = (rnd() - .5) * .05; grp.add(p);
        }
        const step = bridge ? 3 : 2.2;
        for (let i = 0; i <= Math.floor(d / step); i++) for (const ox of [-1, 1]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(.1, .12, 4, 7), bark2); post.position.set(cx + ox * (w / 2 - .02), s.top - 1.6 + (bridge ? .5 : 0), s.z0 + .25 + i * (d - .5) / Math.floor(d / step)); grp.add(post);
        }
        if (bridge) for (const ox of [-1, 1]) for (const hy of [.5, .95]) {
          const rope = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, d, 5), std('#dcc58e')); rope.rotation.x = Math.PI / 2; rope.position.set(cx + ox * (w / 2 - .02), s.top + hy - .1, cz); grp.add(rope);
        }
      }
    } else if (s.tag === 'colonne') {
      const g = terrainH(s.x, s.z), h = s.top - g;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(s.r * .8, s.r * .88, h - .25, 16), marble); shaft.position.set(s.x, g + (h - .25) / 2, s.z); grp.add(shaft);
      const base = new THREE.Mesh(new THREE.BoxGeometry(s.r * 2.2, .25, s.r * 2.2), marble2); base.position.set(s.x, g + .12, s.z); grp.add(base);
      if (h > 2) { const cap = new THREE.Mesh(new THREE.BoxGeometry(s.r * 2.3, .28, s.r * 2.3), marble2); cap.position.set(s.x, g + h - .14, s.z); grp.add(cap); }
      else { const top = new THREE.Mesh(new THREE.DodecahedronGeometry(s.r * .9), marble); top.scale.y = .4; top.position.set(s.x, g + h - .25, s.z); grp.add(top); }
    } else if (s.tag === 'phare') {
      const g = terrainH(s.x, s.z), H = LIGHTHOUSE.h;
      const stripes = canvasTex(64, 256, x => { for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#d9443a' : '#f6efe2'; x.fillRect(0, i * 32, 64, 32); } });
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(s.r * .7, s.r, H, 24), std('#ffffff', { map: stripes })); tower.position.set(s.x, g + H / 2, s.z); grp.add(tower);
      const balcony = new THREE.Mesh(new THREE.CylinderGeometry(s.r * 1.05, s.r * 1.05, .2, 24), std('#2d3047')); balcony.position.set(s.x, g + H + .1, s.z); grp.add(balcony);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(s.r * .5, s.r * .5, 1.2, 12), new THREE.MeshBasicMaterial({ color: C(4, 3.4, 1.6) })); lamp.position.set(s.x, g + H + .8, s.z); grp.add(lamp);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(s.r * .75, 1.1, 16), std('#c93d33')); roof.position.set(s.x, g + H + 1.95, s.z); grp.add(roof);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(2.2, 26, 16, 1, true), new THREE.MeshBasicMaterial({ color: C(1, .95, .7), transparent: true, opacity: .045, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      beam.geometry.translate(0, -13, 0); beam.geometry.rotateZ(Math.PI / 2);
      const pivot = new THREE.Group(); pivot.position.set(s.x, g + H + .8, s.z); pivot.add(beam); pivot.userData.dyn = true; scene.add(pivot);
      anim.push(t => { pivot.rotation.y = t * .6; });
    } else if (s.tag === 'feu') {
      const g = terrainH(s.x, s.z);
      for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, st = new THREE.Mesh(new THREE.DodecahedronGeometry(.17), std('#7d766f', { flatShading: true })); st.position.set(s.x + Math.cos(a) * .62, g + .08, s.z + Math.sin(a) * .62); st.rotation.set(rnd(), rnd(), rnd()); grp.add(st); }
      for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, .9, 6), bark2); l.rotation.set(Math.PI / 2 - .25, i * 2.1, 0); l.position.set(s.x, g + .15, s.z); grp.add(l); }
      const light = new THREE.PointLight('#ff8a3c', 4, 9, 1.6); light.position.set(s.x, g + .9, s.z); scene.add(light);
      anim.push((t, dt) => {
        light.intensity = (4 + Math.sin(t * 23) * .7 + Math.sin(t * 7) * .4) * THREE.MathUtils.smoothstep(camP.distanceTo(light.position), 1.5, 5);
        for (let k = 0; k < (high ? 3 : 1); k++) if (rnd() < dt * 40) P.glow.add({ x: s.x + (rnd() - .5) * .45, y: g + .25, z: s.z + (rnd() - .5) * .45, vx: (rnd() - .5) * .3, vy: 1.2 + rnd() * 1.2, vz: (rnd() - .5) * .3, life: .45 + rnd() * .35, s0: .5, s1: .12, c0: C(4, 2.2, .6), c1: C(1.4, .25, .04), drag: 1.5 });
      });
    } else return;
    shade(grp);
    if (s.brk) { scene.add(grp); breakables.set(idx, grp); merge(grp, grp); }
    else statics.add(grp);
  });

  // ---------- buissons, fleurs hautes, coquillages ----------
  const bushM = std('#356f24', { roughness: .95 }), bush2 = std('#4a8f2e', { roughness: .95 });
  if (kit) { kitGround(kit, scene, quality === 'low' || city); if (!city && quality !== 'low') villageClutter(kit, kitG); }
  // d'autres îles à l'horizon : montagnes boisées KayKit posées au large (décor seulement, noyées dans la brume)
  if (kit && !city && quality !== 'low') {
    const far = ['kk_mountain_B_grass_trees', 'kk_mountain_A_grass_trees', 'kk_mountain_C_grass_trees', 'kk_mountain_B_grass_trees', 'kk_mountain_A_grass_trees', 'kk_mountain_C_grass_trees'];
    far.forEach((n, i) => {
      // loin et à moitié noyées : on ne voit que les sommets boisés, pas le socle hexagonal du modèle
      const a = i / far.length * Math.PI * 2 + .5 + Math.sin(i * 7.1) * .3, r = 300 + (i % 3) * 55, sc = 22 + (i % 3) * 5;
      const o = kit.get(n); o.position.set(Math.cos(a) * r, -sc * .55, Math.sin(a) * r); o.rotation.y = i * 1.7; o.scale.setScalar(sc);
      o.traverse(m => { const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = false; mm.receiveShadow = false; } });
      kitG.add(o);
    });
  }
  // la Cité : les bâtiments fusionnés et destructibles bloc par bloc
  const cv = city && kit ? buildCity(scene, kit, tex) : null;
  if (cv) for (const [i, g] of cv.breakables) breakables.set(i, g as THREE.Group);
  for (let i = 0; i < (kit ? 0 : 70); i++) {
    const a = rnd() * 6.28, r = 2 + rnd() * 26, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x + 1.2, z - 1.4) < 7) continue;
    if (SOLIDS.some(s => s.k === 'c' ? Math.hypot(s.x - x, s.z - z) < s.r + 1.2 : x > s.x0 - 1.2 && x < s.x1 + 1.2 && z > s.z0 - 1.2 && z < s.z1 + 1.2)) continue;
    if (Math.hypot(x - HILL.x, z - HILL.z) < 5 || terrainH(x, z) < .3) continue;
    const grp = new THREE.Group(); grp.position.set(x, terrainH(x, z), z);
    const big = rnd() < .35 ? 1.3 : 1;
    for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry((.32 + rnd() * .22) * big, 3), k % 2 ? bushM : bush2); b.position.set((rnd() - .5) * .7 * big, (.22 + rnd() * .15) * big, (rnd() - .5) * .7 * big); grp.add(b); }
    if (rnd() < .4) for (let k = 0; k < 5; k++) { const f = new THREE.Mesh(new THREE.IcosahedronGeometry(.07, 0), std(['#ff5d8f', '#ffffff', '#ffd23f'][i % 3])); f.position.set((rnd() - .5) * .9 * big, (.42 + rnd() * .2) * big, (rnd() - .5) * .9 * big); grp.add(f); }
    shade(grp); statics.add(grp);
  }
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, r = i % 2 ? .07 : .18; i ? starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : starShape.moveTo(r, 0); }
  const starG = new THREE.ShapeGeometry(starShape); starG.rotateX(-Math.PI / 2);
  for (let i = 0; i < (city ? 0 : 12); i++) {
    const a = rnd() * 6.28, R = shoreR(a) * (.86 + rnd() * .08), x = Math.cos(a) * R, z = Math.sin(a) * R;
    const m = new THREE.Mesh(starG, std(i % 2 ? '#ff7a59' : '#ffb347', { side: THREE.DoubleSide })); m.position.set(x, terrainH(x, z) + .02, z); m.rotation.y = rnd() * 6; m.scale.setScalar(.8 + rnd() * .6); statics.add(m);
  }
  // galets et cailloux
  for (let i = 0; i < (kit ? 0 : 90); i++) {
    const a = rnd() * 6.28, R = shoreR(a) * (.55 + rnd() * .4), x = Math.cos(a) * R, z = Math.sin(a) * R;
    if (terrainH(x, z) < .05) continue;
    const m = new THREE.Mesh(rockGeo(i + 50), rockM), s = .08 + rnd() * .2; m.scale.set(s, s * .6, s); m.position.set(x, terrainH(x, z) - .02, z); m.rotation.y = rnd() * 6; m.receiveShadow = true; statics.add(m);
  }
  // une chaîne de montagnes boisées dans la brume (sans ombres : trop loin)
  const far = new THREE.Group(); scene.add(far);
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2 + rnd() * .2, r = 300 + rnd() * 70, hgt = 40 + rnd() * 70;
    const R0 = 50 + rnd() * 45, cg = new THREE.SphereGeometry(R0, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    { const p = cg.attributes.position as THREE.BufferAttribute; for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k), ax = Math.atan2(z, x); const s2 = 1 + .1 * Math.sin(ax * 4 + i) + .05 * Math.sin(ax * 9 + i * 2); p.setXYZ(k, x * s2, y * (hgt / R0) * (1 + .12 * Math.sin(ax * 6 + i)), z * s2); } cg.computeVertexNormals(); }
    const m = new THREE.Mesh(cg, std(new THREE.Color().setHSL(.36 + rnd() * .06, .32, .27 + rnd() * .05), { roughness: 1 }));
    m.position.set(Math.cos(a) * r, -4, Math.sin(a) * r); m.rotation.y = rnd() * 3; far.add(m);
  }
  // îlots lointains
  for (let i = 0; i < 7; i++) {
    const a = 1.2 + i * 1.3 + rnd(), r = 140 + rnd() * 80, grp = new THREE.Group(); grp.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    const R = 9 + rnd() * 10, hill = new THREE.Mesh(new THREE.SphereGeometry(R, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), std('#4f8f3a', { flatShading: true })); hill.scale.y = .35 + rnd() * .35; grp.add(hill);
    const beach = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.12, R * 1.18, .5, 18), std('#e9d29c')); grp.add(beach);
    for (let k = 0; k < 9; k++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(2 + rnd() * 2, 1), std('#3f7f34', { flatShading: true })); const aa = rnd() * 6.28, rr = rnd() * R * .7; b.position.set(Math.cos(aa) * rr, R * hill.scale.y * (1 - rr / R) + 1.5, Math.sin(aa) * rr); grp.add(b); }
    far.add(grp);
  }
  merge(statics, statics);
  merge(far, far); far.traverse(o => { o.castShadow = false; o.receiveShadow = false; });

  // ---------- grands arbres et sapins, papillons et mouettes ----------
  const forestT = { value: 0 };
  const forest = kit ? kitForest(kit, scene) : buildForest(scene, stateTex, GU, forestT);
  anim.push(t => { forestT.value = t; });
  const felled = new Set<number>();
  const spots: THREE.Vector3[] = [];
  for (let k = 0; k < 400 && spots.length < 10; k++) { const a = rnd() * 6.28, r = rnd() * 22, x = Math.cos(a) * r, z = Math.sin(a) * r; if (isGrassy(x, z) && terrainH(x, z) > .2) spots.push(new THREE.Vector3(x, terrainH(x, z), z)); }
  const life = buildLife(scene, spots);
  anim.push(t => life(t));

  // ---------- arbres du Bosquet ----------
  const trees = new Map<number, { g: THREE.Group; t: number; dying: number }>();
  const treeBark = std('#6b4a2b'), canopyM = [std('#3c9a2c', { roughness: .75 }), std('#4fb53a', { roughness: .75 }), std('#2f8526', { roughness: .75 })];
  const blobG = (() => { const g = new THREE.IcosahedronGeometry(1, 4), p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = .9 + .08 * Math.sin(x * 6 + z * 4) + .06 * Math.sin(y * 9 + x * 3) + .05 * Math.cos(z * 11 - y * 5); p.setXYZ(i, x * k, y * k * .85, z * k); } g.computeVertexNormals(); return g; })();
  function addTree(id: number, x: number, y: number, z: number, age: number) {
    if (trees.has(id)) return;
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = rnd() * 6;
    const H = GROVE.treeH;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.32, .62, H * .62, 9), treeBark); trunk.position.y = H * .31; g.add(trunk);
    for (let k = 0; k < 3; k++) { const br = new THREE.Mesh(new THREE.CylinderGeometry(.1, .2, 2, 6), treeBark); br.position.set(Math.cos(k * 2.1) * .6, H * .55, Math.sin(k * 2.1) * .6); br.rotation.set(Math.sin(k * 2.1) * .7, 0, -Math.cos(k * 2.1) * .7); g.add(br); }
    const blobs = [[0, H * .82, 0, 2.2], [1.3, H * .7, .4, 1.5], [-1.1, H * .72, -.6, 1.6], [.2, H * .68, -1.3, 1.4], [-.4, H * 1.02, .5, 1.3]];
    blobs.forEach(([bx, by, bz, r], k) => { const m = new THREE.Mesh(blobG, canopyM[k % 3]); m.position.set(bx, by, bz); m.scale.setScalar(r); g.add(m); });
    shade(g); g.scale.setScalar(.01); scene.add(g);
    trees.set(id, { g, t: Math.max(0, age / 1000), dying: 0 });
  }
  function removeTree(id: number) {
    const tr = trees.get(id); if (!tr || tr.dying) return; tr.dying = .001;
    const p = tr.g.position;
    for (let i = 0; i < 40; i++) P.soft.add({ x: p.x + (rnd() - .5) * 4, y: p.y + 3 + rnd() * 4, z: p.z + (rnd() - .5) * 4, vx: (rnd() - .5) * 4, vy: rnd() * 3, vz: (rnd() - .5) * 4, life: 1.6 + rnd(), s0: .25, s1: .18, c0: C(.25, .6, .15), a0: 1, a1: 0, grav: 5, drag: 1.5, shape: 2 });
  }
  anim.push((_t, dt) => {
    for (const [id, tr] of trees) {
      if (tr.dying) {
        tr.dying += dt; tr.g.scale.setScalar(Math.max(.01, 1 - tr.dying * 2.5)); tr.g.position.y -= dt * 1.5;
        if (tr.dying > .4) { scene.remove(tr.g); trees.delete(id); }
        continue;
      }
      tr.t += dt; const u = Math.min(1, tr.t / .45);
      tr.g.scale.setScalar(Math.max(.01, u < 1 ? 1 - Math.pow(1 - u, 3) * Math.cos(u * 9) : 1));
    }
  });

  // ---------- débris du décor détruit ----------
  interface Chunk { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3; t: number; rest: boolean }
  const chunks: Chunk[] = [], chunkG = new THREE.BoxGeometry(1, 1, 1);
  const woodChunk = std('#6b4a2e'), leafChunk = std('#3f8a2a');
  function fell(i: number) {
    if (felled.has(i)) return; felled.add(i); forest.hide(i);
    const s = SOLIDS[i]; if (s.k !== 'c') return;
    const g0 = terrainH(s.x, s.z), pine = s.tag === 'sapin';
    for (let k = 0; k < 14; k++) {
      const m = new THREE.Mesh(chunkG, k < 6 ? woodChunk : leafChunk); const sz = k < 6 ? .35 + rnd() * .3 : .5 + rnd() * .5;
      m.scale.set(sz * (k < 6 ? .5 : 1), sz * (k < 6 ? 1.6 : 1), sz * (k < 6 ? .5 : 1)); m.position.set(s.x + (rnd() - .5), g0 + 1 + rnd() * 4, s.z + (rnd() - .5)); m.castShadow = true; scene.add(m);
      const v = new THREE.Vector3(rnd() - .5, .6 + rnd(), rnd() - .5).normalize().multiplyScalar(4 + rnd() * 6);
      chunks.push({ m, v, w: new THREE.Vector3(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(10), t: 0, rest: false });
    }
    for (let k = 0; k < 60; k++) P.soft.add({ x: s.x + (rnd() - .5) * 3, y: g0 + 3 + rnd() * 3, z: s.z + (rnd() - .5) * 3, vx: (rnd() - .5) * 6, vy: rnd() * 4, vz: (rnd() - .5) * 6, life: 1.5 + rnd() * 1.5, s0: .22, s1: .16, c0: pine ? C(.12, .3, .14) : C(.3, .62, .18), a0: 1, a1: 0, grav: 4, drag: 1.4, shape: 2 });
  }
  function broken(idx: number[], full = false) {
    if (cv) { cv.setGone(idx.filter(i => CHUNK.has(SOLIDS[i]?.tag)), full); if (!full) for (const i of idx) if (CHUNK.has(SOLIDS[i]?.tag)) cityDebris(i); }
    if (full) { for (const [i, g] of breakables) g.visible = !idx.includes(i); forest.showAll(); felled.clear(); for (const i of idx) if (SOLIDS[i]?.tag === 'arbre' || SOLIDS[i]?.tag === 'sapin') { felled.add(i); forest.hide(i); } }
    if (full) return;
    for (const i of idx) {
      if (SOLIDS[i]?.tag === 'arbre' || SOLIDS[i]?.tag === 'sapin') { fell(i); continue; }
      const g = breakables.get(i); if (!g || !g.visible) continue;
      g.visible = false;
      const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      const mats: THREE.Material[] = []; g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) mats.push(m.material as THREE.Material); });
      const n = Math.min(26, 8 + Math.round(sz.x * sz.y * sz.z * 2.5));
      for (let k = 0; k < n; k++) {
        const m = new THREE.Mesh(chunkG, mats[k % mats.length]); const s = .18 + rnd() * Math.min(.55, Math.max(sz.x, sz.z) * .22);
        m.scale.set(s * (.6 + rnd()), s * (.5 + rnd() * .6), s * (.6 + rnd()));
        m.position.set(box.min.x + rnd() * sz.x, box.min.y + rnd() * sz.y, box.min.z + rnd() * sz.z); m.castShadow = true; scene.add(m);
        const d = m.position.clone().sub(c); d.y = Math.abs(d.y) + .5; d.normalize().multiplyScalar(4 + rnd() * 7);
        chunks.push({ m, v: d, w: new THREE.Vector3(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(12), t: 0, rest: false });
      }
      for (let k = 0; k < 24; k++) P.soft.add({ x: c.x + (rnd() - .5) * sz.x, y: c.y + (rnd() - .5) * sz.y, z: c.z + (rnd() - .5) * sz.z, vx: (rnd() - .5) * 3, vy: rnd() * 2, vz: (rnd() - .5) * 3, life: 1.5 + rnd() * 1.5, s0: 1, s1: 2.6, c0: C(.75, .68, .58), a0: .45, a1: 0, drag: 1.2 });
    }
  }

  /** Un bloc de la Cité s'effondre : gravats et poussière (sans dépasser un nombre raisonnable de morceaux). */
  function cityDebris(i: number) {
    const s = SOLIDS[i]; if (!s || s.k !== 'b' || !cv) return;
    const mats = cv.debrisMats(i).filter(m => (m as THREE.MeshStandardMaterial).map); if (!mats.length) mats.push(DM.stone);
    const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, y0 = Math.max(s.base, s.top - 3), y1 = s.top, n = s.tag === 'toit' ? 12 : 5;
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(chunkG, mats[k % mats.length]); const sz = .3 + rnd() * .45;
      m.scale.set(sz * (.8 + rnd()), sz * (.5 + rnd() * .5), sz * (.8 + rnd())); m.position.set(s.x0 + rnd() * (s.x1 - s.x0), y0 + rnd() * (y1 - y0), s.z0 + rnd() * (s.z1 - s.z0)); m.castShadow = true; scene.add(m);
      const d = new THREE.Vector3(m.position.x - cx + (rnd() - .5), 1 + rnd(), m.position.z - cz + (rnd() - .5)).normalize().multiplyScalar(2 + rnd() * 5);
      chunks.push({ m, v: d, w: new THREE.Vector3(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(10), t: 0, rest: false });
    }
    while (chunks.length > 320) scene.remove(chunks.shift()!.m);
    for (let k = 0; k < (s.tag === 'toit' ? 40 : 14); k++) P.soft.add({ x: s.x0 + rnd() * (s.x1 - s.x0), y: y0 + rnd() * (y1 - y0), z: s.z0 + rnd() * (s.z1 - s.z0), vx: (rnd() - .5) * 3, vy: rnd() * 1.5, vz: (rnd() - .5) * 3, life: 1.6 + rnd() * 1.6, s0: 1.2, s1: 3.2, c0: C(.78, .72, .64), a0: .5, a1: 0, drag: 1.2 });
  }

  // ---------- tout remettre en place (nouvelle manche) ----------
  function reset() {
    cv?.setGone([], true);
    for (const g of breakables.values()) g.visible = true;
    forest.showAll(); felled.clear();
    for (const tr of trees.values()) scene.remove(tr.g); trees.clear();
    for (const c of chunks) scene.remove(c.m); chunks.length = 0;
    applyGrid([], true);
  }

  // ---------- chaque image : herbe, feu, givre, débris ----------
  const fireC0 = C(2.4, 1.15, .28), fireC1 = C(1, .14, .02), smokeC0 = C(.16, .14, .13), smokeC1 = C(.42, .42, .44), ember = C(4, 1.4, .25), spark = C(2.2, 2.8, 3.2);
  const camP = new THREE.Vector3();
  let fireAcc = 0;
  function update(t: number, dt: number, ctx: WorldCtx) {
    for (const f of anim) f(t, dt);
    cv?.update(t, dt);
    ctx.camera.getWorldPosition(camP);
    // joueurs qui couchent l'herbe
    for (let i = 0; i < 8; i++) { const p = ctx.players[i]; if (p) players[i].copy(p); else players[i].w = 0; }
    // herbe : moins de brins au loin
    for (const m of grassTiles) {
      const d = camP.distanceTo(m.userData.c), g = m.geometry as THREE.InstancedBufferGeometry;
      g.instanceCount = Math.max(1, Math.floor(m.userData.full * Math.max(.18, Math.min(1, 1 - (d - 18) / 50))));
    }
    // feu : flammes, fumée, braises sur les cases qui brûlent
    fireAcc += dt;
    let lx = 0, lz = 0, lw = 0;
    const budget = P.glow.max * .8;
    for (const i of burning) {
      const x = G.x0 + (i % G.w) + .5, z = G.z0 + Math.floor(i / G.w) + .5, dx = x - camP.x, dz = z - camP.z, d2 = dx * dx + dz * dz;
      if (d2 > 3600) continue;
      const near = d2 < 625 ? 1 : .4, y = Math.max(0, terrainH(x, z)), sand = grid.base[i] === BASE.sand;
      if (d2 < 400) { const w = 1 / (1 + d2 * .05); lx += x * w; lz += z * w; lw += w; }
      const nf = dt * (sand ? 5 : 12) * near * (high ? 1 : .55);
      for (let k = 0; k < 3; k++) if (rnd() < nf && P.glow.count < budget) {
        P.glow.add({ x: x + (rnd() - .5), y: y + .05 + rnd() * .2, z: z + (rnd() - .5), vx: (rnd() - .5) * .4, vy: 1.4 + rnd() * 1.8, vz: (rnd() - .5) * .4, life: .45 + rnd() * .45, s0: .45 + rnd() * .3, s1: .08, c0: fireC0, c1: fireC1, drag: 1.2 });
      }
      if (rnd() < dt * 1.3 * near && P.soft.count < P.soft.max * .7) P.soft.add({ x: x + (rnd() - .5), y: y + 1, z: z + (rnd() - .5), vx: .3 + (rnd() - .5) * .5, vy: 1 + rnd(), vz: .2 + (rnd() - .5) * .5, life: 2.5 + rnd() * 1.5, s0: .7, s1: 2.6, c0: smokeC0, c1: smokeC1, a0: .38, a1: 0, drag: .4 });
      if (rnd() < dt * 1.8 * near) P.glow.add({ x: x + (rnd() - .5), y: y + .3, z: z + (rnd() - .5), vx: (rnd() - .5) * 1.5, vy: 2 + rnd() * 2.5, vz: (rnd() - .5) * 1.5, life: 1 + rnd(), s0: .09, s1: .04, c0: ember, c1: fireC1, drag: .8, grav: -.3, shape: 1 });
    }
    // lumière des flammes au sol : jamais collée au joueur (sinon le sol à ses pieds et son arme
    // dépassent largement le seuil du halo et tout l'écran vire au blanc-orangé)
    if (lw > 0) { fireLight.position.set(lx / lw, 1.5, lz / lw); const kc = THREE.MathUtils.smoothstep(Math.hypot(lx / lw - camP.x, lz / lw - camP.z), 3, 10); fireLight.intensity += (Math.min(6, lw * 3) * kc * (.85 + Math.sin(t * 19) * .15) - fireLight.intensity) * Math.min(1, dt * 6); }
    else fireLight.intensity *= Math.exp(-dt * 4);
    fireLight.position.y = Math.max(0, terrainH(fireLight.position.x, fireLight.position.z)) + 3;
    // éclats de givre
    let fz = 0;
    for (const i of frozen) {
      if (++fz > 400) break;
      if (rnd() > dt * .6) continue;
      const x = G.x0 + (i % G.w) + rnd(), z = G.z0 + Math.floor(i / G.w) + rnd();
      if ((x - camP.x) ** 2 + (z - camP.z) ** 2 > 900) continue;
      P.glow.add({ x, y: Math.max(.1, terrainH(x, z)) + .1 + rnd() * .3, z, vy: .2, life: .6 + rnd() * .5, s0: .12, s1: .02, c0: spark, shape: 2 });
    }
    // débris : tombent, rebondissent, et le trou noir les aspire
    for (let k = chunks.length - 1; k >= 0; k--) {
      const c = chunks[k]; c.t += dt;
      let pulled = false;
      for (const h of ctx.holes) {
        const d = h.clone().sub(c.m.position), l = d.length();
        if (l < 14) { pulled = true; c.rest = false; c.v.addScaledVector(d.normalize(), (34 / Math.max(1.5, l)) * dt * 6); c.v.multiplyScalar(Math.exp(-dt * .8)); if (l < 1.2) c.t = 99; }
      }
      if (!c.rest) {
        if (!pulled) c.v.y -= 22 * dt;
        c.m.position.addScaledVector(c.v, dt);
        c.m.rotation.x += c.w.x * dt; c.m.rotation.y += c.w.y * dt; c.m.rotation.z += c.w.z * dt;
        const g = Math.max(terrainH(c.m.position.x, c.m.position.z), -3) + c.m.scale.y * .4;
        if (c.m.position.y < g && !pulled) { c.m.position.y = g; c.v.y *= -.3; c.v.x *= .6; c.v.z *= .6; c.w.multiplyScalar(.6); if (Math.abs(c.v.y) < .8) c.rest = true; }
      }
      const life = 6;
      if (c.t > life) { const s = 1 - (c.t - life) * 2; if (s <= 0 || c.t > 50) { scene.remove(c.m); chunks.splice(k, 1); } else c.m.scale.multiplyScalar(.9); }
    }
  }

  const texel = 80 / sm;
  const follow = (x: number, z: number) => {
    const cx = Math.round(x / texel) * texel, cz = Math.round(z / texel) * texel;
    sun.target.position.set(cx, 0, cz); sun.position.set(cx + SUN.x * 80, SUN.y * 80, cz + SUN.z * 80);
  };
  follow(0, 0);
  void ST;
  return { sun, grid, update, follow, applyGrid, broken, addTree, removeTree, reset };
}
