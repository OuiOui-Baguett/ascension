// ============================================================
// Les skins (modèles KayKit Adventurers, CC0) : purement esthétiques, tous les
// joueurs ont exactement les mêmes capacités. Chaque skin a son arme, vue en main.
// ============================================================
export type HeroId = 'bastion' | 'grondin' | 'astrelle' | 'filou' | 'corbeau' | 'opale';
export interface Hero {
  id: HeroId; name: string; role: string; model: string; pitch: string;
  /** maillages visibles sur le modèle, arme tenue en vue à la 1re personne, animation de tir */
  gear: string[]; weapon: string; shoot: string;
  /** rendu « anime » : ombrage en aplats et contour (modèle VRoid) */
  toon?: boolean;
  /** valeurs de jeu : identiques pour tous (les skins ne changent rien au combat) */
  speed: number; hp: number; kb: number; dmg: number; cd: number; air: number; dash: number; demo: number;
}
const SAME = { speed: 1, hp: 100, kb: 1, dmg: 1, cd: 1, air: 1, dash: 1, demo: 1 };
export const HEROES: Record<HeroId, Hero> = {
  bastion: { id: 'bastion', name: 'Bastion', role: 'Chevalier', model: 'Knight', gear: ['1H_Sword', 'Round_Shield', 'Knight_Helmet', 'Knight_Cape'], weapon: 'w_sword', shoot: '1H_Melee_Attack_Chop', pitch: 'Armure lourde, épée et bouclier rond.', ...SAME },
  grondin: { id: 'grondin', name: 'Grondin', role: 'Barbare', model: 'Barbarian', gear: ['2H_Axe', 'Barbarian_Hat', 'Barbarian_Cape'], weapon: 'w_axe', shoot: '2H_Melee_Attack_Chop', pitch: 'Hache à deux mains et casque à cornes.', ...SAME },
  astrelle: { id: 'astrelle', name: 'Astrelle', role: 'Mage', model: 'Mage', gear: ['2H_Staff', 'Mage_Hat', 'Mage_Cape'], weapon: 'w_staff', shoot: 'Spellcast_Shoot', pitch: 'Chapeau pointu et bâton de mage.', ...SAME },
  filou: { id: 'filou', name: 'Filou', role: 'Voleuse', model: 'Rogue', gear: ['Knife', 'Knife_Offhand', 'Rogue_Cape'], weapon: 'w_dagger', shoot: 'Throw', pitch: 'Deux dagues et une cape légère.', ...SAME },
  corbeau: { id: 'corbeau', name: 'Corbeau', role: 'Arbalétrier', model: 'Rogue_Hooded', gear: ['1H_Crossbow', 'Knife_Offhand', 'Rogue_Cape'], weapon: 'w_crossbow', shoot: '1H_Ranged_Shoot', pitch: 'Capuche, arbalète et dague.', ...SAME },
  // test du style anime : modèle VRoid AvatarSample F (CC0), animations KayKit retargetées
  opale: { id: 'opale', name: 'Opale', role: 'Arcaniste', model: 'Anime_F', gear: [], weapon: 'w_staff', shoot: 'Spellcast_Shoot', pitch: 'Style anime (perso test) : cheveux blancs, tenue futuriste.', toon: true, ...SAME },
};
export const HERO_IDS = Object.keys(HEROES) as HeroId[];
export const isHero = (h: unknown): h is HeroId => HERO_IDS.includes(h as HeroId);
