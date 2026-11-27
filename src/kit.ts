// ============================================================
// Les modèles 3D libres de droits (kits CC0 de Quaternius : nature, village,
// objets, et le mannequin animé des mages), chargés une fois au démarrage.
// ============================================================
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const NATURE = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5', 'Pine_1', 'Pine_2', 'Pine_3', 'Pine_4', 'Pine_5', 'TwistedTree_1', 'TwistedTree_3',
  'Bush_Common', 'Bush_Common_Flowers', 'Fern_1', 'Plant_1_Big', 'Plant_7_Big', 'Flower_3_Group', 'Flower_4_Group', 'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3',
  'Pebble_Round_1', 'Pebble_Round_3', 'Mushroom_Common', 'Clover_1', 'RockPath_Round_Wide', 'RockPath_Round_Small_1'];
export const VILLAGE = ['Wall_Plaster_Straight', 'Wall_Plaster_Window_Wide_Round', 'Wall_Plaster_Door_Round', 'Wall_Plaster_WoodGrid', 'Wall_UnevenBrick_Straight',
  'Wall_UnevenBrick_Window_Wide_Round', 'Wall_UnevenBrick_Door_Round', 'Corner_Exterior_Wood', 'Corner_Exterior_Brick', 'Roof_RoundTiles_4x6', 'Roof_RoundTiles_6x8', 'Roof_RoundTiles_4x4',
  'Roof_RoundTiles_6x6', 'Roof_Tower_RoundTiles', 'Prop_Chimney', 'Prop_Wagon', 'Prop_WoodenFence_Single', 'Prop_WoodenFence_Extension1', 'Prop_Vine2', 'Prop_Vine5',
  'Prop_ExteriorBorder_Straight1', 'Prop_ExteriorBorder_Corner', 'Window_Wide_Round1', 'Door_1_Round', 'Prop_Support', 'Prop_Crate', 'Balcony_Simple_Straight', 'Roof_Front_Brick4', 'Roof_Front_Brick6'];
export const PROPS = ['Stall_Empty', 'Stall_Cart_Empty', 'Barrel', 'Barrel_Apples', 'Crate_Wooden', 'Chest_Wood', 'Bench', 'Cauldron', 'Anvil', 'FarmCrate_Apple', 'FarmCrate_Carrot',
  'WeaponStand', 'Dummy', 'Lantern_Wall', 'Bucket_Wooden_1', 'Pot_1', 'Vase_2', 'Table_Large', 'Stool', 'Banner_1_Cloth', 'Torch_Metal'];

export interface Kit {
  /** une copie prête à poser (géométries et matériaux partagés) */
  get(name: string): THREE.Group;
  /** le modèle d'origine (pour l'instanciation) */
  raw(name: string): THREE.Group;
  mage: GLTF;
}

export async function loadKit(progress: (k: number) => void): Promise<Kit> {
  const base = import.meta.env.BASE_URL + 'kit/';
  const loader = new GLTFLoader();
  const jobs: [string, string][] = [...NATURE.map(n => ['nature', n]), ...VILLAGE.map(n => ['village', n]), ...PROPS.map(n => ['props', n])] as [string, string][];
  const out = new Map<string, THREE.Group>();
  let done = 0; const total = jobs.length + 1;
  const tick = () => progress(++done / total);
  const load = (url: string) => new Promise<GLTF>((res, rej) => loader.load(url, res, undefined, rej));
  // modèles emballés en un seul JSON glTF chacun (tampons en base64) : servis partout tels quels
  const mageP = load(base + 'char/mage.json').then(g => { tick(); return g; });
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
      } catch (e) { console.warn('modèle manquant', name, e); out.set(name, new THREE.Group()); }
      tick();
    }
  }));
  const mage = await mageP;
  return {
    get: n => (out.get(n) ?? new THREE.Group()).clone(),
    raw: n => out.get(n) ?? new THREE.Group(),
    mage,
  };
}
