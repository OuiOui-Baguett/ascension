// ============================================================
// Les modèles 3D libres de droits (kits CC0 de Quaternius : nature, village,
// objets) et les cinq héros KayKit (CC0) avec leurs animations, chargés une fois au démarrage.
// ============================================================
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { shrinkTexture } from './texmem';

/** Une seule texture par image, partagée par tous les modèles (avant : jusqu'à 17 copies de la même image en mémoire graphique). */
const TEXS = new Map<string, THREE.Texture>();
const TEX_KEYS = ['map', 'normalMap', 'emissiveMap', 'alphaMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const;
function shareTextures(g: GLTF, base: string) {
  const parser = g.parser as unknown as { json: { textures?: { source?: number }[]; images?: { uri?: string }[] }; associations: Map<unknown, { textures?: number }> };
  const keyOf = (t: THREE.Texture) => {
    const a = parser.associations.get(t), td = a?.textures != null ? parser.json.textures?.[a.textures] : undefined;
    const im = td?.source != null ? parser.json.images?.[td.source] : undefined;
    return im?.uri && !im.uri.startsWith('data:') ? base + im.uri : null;
  };
  g.scene.traverse(o => {
    const mm = (o as THREE.Mesh).material; if (!mm) return;
    for (const mat of ([] as THREE.Material[]).concat(mm)) for (const k of TEX_KEYS) {
      const m = mat as unknown as Record<string, THREE.Texture | null>, t = m[k];
      if (!t || !t.isTexture) continue;
      const key = keyOf(t);
      if (!key) { shrinkTexture(t); continue; }
      const have = TEXS.get(key);
      if (have && have !== t) { m[k] = have; (t.image as { close?: () => void } | undefined)?.close?.(); t.dispose(); }
      else if (!have) TEXS.set(key, shrinkTexture(t));
    }
  });
  return g;
}

export const NATURE = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5', 'Pine_1', 'Pine_2', 'Pine_3', 'Pine_4', 'Pine_5', 'TwistedTree_1', 'TwistedTree_3',
  'Bush_Common', 'Bush_Common_Flowers', 'Fern_1', 'Plant_1_Big', 'Plant_7_Big', 'Flower_3_Group', 'Flower_4_Group', 'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3',
  'Pebble_Round_1', 'Pebble_Round_3', 'Mushroom_Common', 'Clover_1', 'RockPath_Round_Wide', 'RockPath_Round_Small_1'];
export const VILLAGE = ['Wall_Plaster_Straight', 'Wall_Plaster_Window_Wide_Round', 'Wall_Plaster_Door_Round', 'Wall_Plaster_WoodGrid', 'Wall_UnevenBrick_Straight',
  'Wall_UnevenBrick_Window_Wide_Round', 'Wall_UnevenBrick_Door_Round', 'Corner_Exterior_Wood', 'Corner_Exterior_Brick', 'Roof_RoundTiles_4x6', 'Roof_RoundTiles_6x8', 'Roof_RoundTiles_4x4',
  'Roof_RoundTiles_6x6', 'Roof_Tower_RoundTiles', 'Prop_Chimney', 'Prop_Wagon', 'Prop_WoodenFence_Single', 'Prop_WoodenFence_Extension1', 'Prop_Vine2', 'Prop_Vine5',
  'Prop_ExteriorBorder_Straight1', 'Prop_ExteriorBorder_Corner', 'Window_Wide_Round1', 'Door_1_Round', 'Prop_Support', 'Prop_Crate', 'Balcony_Simple_Straight', 'Roof_Front_Brick4', 'Roof_Front_Brick6',
  'Wall_Plaster_Window_Thin_Round', 'Wall_UnevenBrick_Window_Thin_Round', 'Wall_Plaster_Window_Wide_Flat', 'Wall_Arch', 'Roof_RoundTiles_4x8', 'Roof_RoundTiles_6x10', 'Roof_RoundTiles_6x12',
  'Roof_RoundTiles_8x8', 'Roof_RoundTiles_8x10', 'Roof_RoundTiles_8x12', 'Roof_RoundTiles_8x14', 'Roof_Front_Brick8', 'Floor_WoodDark', 'Floor_Brick', 'WindowShutters_Wide_Round_Open',
  'WindowShutters_Thin_Round_Open', 'Window_Thin_Round1', 'Prop_MetalFence_Ornament', 'Prop_Chimney2', 'Balcony_Cross_Straight', 'Corner_ExteriorWide_Brick', 'Wall_Plaster_Straight_Base'];
export const HERO_MODELS = ['Knight', 'Barbarian', 'Mage', 'Rogue', 'Rogue_Hooded', 'Anime_F'];
export const WEAPONS = ['w_staff', 'w_sword', 'w_axe', 'w_dagger', 'w_crossbow'];
/** Bâtiments et décor KayKit Medieval Hexagon (CC0), convertis par tools/kk2json.py */
export const HEX = ['kk_castle', 'kk_tower_B', 'kk_tower_A', 'kk_barracks', 'kk_church', 'kk_archeryrange', 'kk_tavern', 'kk_market', 'kk_lumbermill', 'kk_blacksmith', 'kk_home_A', 'kk_home_B', 'kk_windmill', 'kk_well', 'kk_tent',
  'kk_flag_red', 'kk_target', 'kk_weaponrack', 'kk_wheelbarrow', 'kk_resource_lumber', 'kk_crate_A_big', 'kk_barrel', 'kk_sack',
  'kk_mountain_A_grass_trees', 'kk_mountain_B_grass_trees', 'kk_mountain_C_grass_trees'];
export const PROPS = ['Stall_Empty', 'Stall_Cart_Empty', 'Barrel', 'Barrel_Apples', 'Crate_Wooden', 'Chest_Wood', 'Bench', 'Cauldron', 'Anvil', 'FarmCrate_Apple', 'FarmCrate_Carrot',
  'WeaponStand', 'Dummy', 'Lantern_Wall', 'Bucket_Wooden_1', 'Pot_1', 'Vase_2', 'Table_Large', 'Stool', 'Banner_1_Cloth', 'Torch_Metal'];

export interface Kit {
  /** une copie prête à poser (géométries et matériaux partagés) */
  get(name: string): THREE.Group;
  /** le modèle d'origine (pour l'instanciation) */
  raw(name: string): THREE.Group;
  heroes: Record<string, GLTF>; anims: THREE.AnimationClip[];
  /** armes vues en main à la 1re personne */
  weapons: Record<string, THREE.Object3D>;
  /** fichiers qui n'ont pas pu être chargés (affichés à l'écran pour comprendre) */
  failed: string[];
}

/**
 * Charge un modèle sans passer par des adresses data: ou blob: (souvent bloquées par
 * l'hébergeur) : on lit le JSON, on décode nous-mêmes le tampon en base64 et on
 * reconstruit un .glb en mémoire, que GLTFLoader lit directement. Les textures sont
 * des fichiers à côté.
 */
async function fetchModel(loader: GLTFLoader, url: string): Promise<GLTF> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { cache: attempt ? 'reload' : 'default' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      let bin = new Uint8Array(0);
      const b = j.buffers?.[0];
      if (b?.uri?.startsWith('data:')) {
        const s = atob(b.uri.slice(b.uri.indexOf(',') + 1)); bin = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) bin[i] = s.charCodeAt(i);
        delete b.uri;
      }
      const enc = new TextEncoder().encode(JSON.stringify(j));
      const jl = (enc.length + 3) & ~3, bl = (bin.length + 3) & ~3, total = 12 + 8 + jl + (bl ? 8 + bl : 0);
      const out = new Uint8Array(total), dv = new DataView(out.buffer);
      dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
      dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.fill(0x20, 20, 20 + jl); out.set(enc, 20);
      if (bl) { dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004e4942, true); out.set(bin, 28 + jl); }
      const base = url.slice(0, url.lastIndexOf('/') + 1);
      return shareTextures(await new Promise<GLTF>((ok, ko) => loader.parse(out.buffer, base, ok, ko)), base);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

export async function loadKit(progress: (k: number) => void): Promise<Kit> {
  const base = new URL(import.meta.env.BASE_URL + 'kit/', document.baseURI).href;
  const failed: string[] = [];
  const loader = new GLTFLoader();
  const jobs: [string, string][] = [...NATURE.map(n => ['nature', n]), ...VILLAGE.map(n => ['village', n]), ...PROPS.map(n => ['props', n]), ...HEX.map(n => ['hex', n])] as [string, string][];
  const out = new Map<string, THREE.Group>();
  let done = 0; const total = jobs.length + HERO_MODELS.length + WEAPONS.length + 1;
  const tick = () => progress(++done / total);
  const load = (url: string) => fetchModel(loader, url);
  // modèles emballés en un seul JSON glTF chacun (tampons en base64) : servis partout tels quels
  // un héros qui manque ne bloque pas les autres (ni le décor)
  const safe = <T,>(p: Promise<T>, name: string) => p.catch(e => { console.warn('modèle manquant', name, e); failed.push(`${name} (${(e as Error)?.message ?? e})`); return null; }).finally(tick);
  const weapP = Promise.all(WEAPONS.map(n => safe(load(`${base}heroes/${n}.json`), n).then(g => [n, g] as const)));
  const heroP = Promise.all([...HERO_MODELS.map(n => safe(load(`${base}heroes/${n}.json`), n).then(g => [n, g] as const)), safe(load(base + 'heroes/anims.json'), 'animations')]);
  // 6 téléchargements à la fois
  const queue = [...jobs];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const [dir, name] = queue.shift()!;
      try {
        const g = await load(`${base}${dir}/${name}.json`);
        g.scene.traverse(o => {
          const m = o as THREE.Mesh; if (!m.isMesh) return;
          m.castShadow = true; m.receiveShadow = true;
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat.map) { mat.map.anisotropy = 8; mat.map.colorSpace = THREE.SRGBColorSpace; }
          mat.metalness = 0; mat.roughness = .9;
          if (mat.alphaTest > 0 || mat.transparent) { mat.alphaTest = .45; mat.transparent = false; mat.side = THREE.DoubleSide; }
        });
        out.set(name, g.scene);
      } catch (e) { console.warn('modèle manquant', name, e); failed.push(`${name} (${(e as Error)?.message ?? e})`); out.set(name, new THREE.Group()); }
      tick();
    }
  }));
  const hs = await heroP, animG = hs.pop() as GLTF | null, anims = animG?.animations ?? [];
  const heroes = Object.fromEntries((hs as (readonly [string, GLTF | null])[]).filter(([, g]) => g) as [string, GLTF][]);
  const weapons = Object.fromEntries((await weapP).filter(([, g]) => g).map(([n, g]) => [n, g!.scene]));
  return {
    get: n => (out.get(n) ?? new THREE.Group()).clone(),
    raw: n => out.get(n) ?? new THREE.Group(),
    heroes, anims, failed, weapons,
  };
}
