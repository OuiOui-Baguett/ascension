// ============================================================
// Les cinq héros jouables (modèles KayKit Adventurers, CC0). Chacun a son style :
// plus ou moins rapide, résistant, puissant. Les éléments restent au choix.
// ============================================================
export type HeroId = 'bastion' | 'grondin' | 'astrelle' | 'filou' | 'corbeau';
export interface Hero {
  id: HeroId; name: string; role: string; model: string; pitch: string; perk: string;
  /** vitesse de course ×, points de vie (élimination), recul subi ×, dégâts infligés ×, recharge des sorts ×, sauts en l'air, recharge de l'esquive ×, dégâts aux bâtiments × */
  speed: number; hp: number; kb: number; dmg: number; cd: number; air: number; dash: number; demo: number;
  /** maillages visibles (armes), animation de tir */
  gear: string[]; shoot: string;
  /** barres de la fiche (0 à 5) */
  bars: { vit: number; res: number; pui: number; agi: number };
}
export const HEROES: Record<HeroId, Hero> = {
  bastion: {
    id: 'bastion', name: 'Bastion', role: 'Rempart', model: 'Knight', gear: ['1H_Sword', 'Round_Shield', 'Knight_Helmet', 'Knight_Cape'], shoot: '1H_Melee_Attack_Chop',
    pitch: 'Chevalier lourd. Encaisse tout, recule à peine.', perk: 'Recul subi −25 %, 130 PV',
    speed: .92, hp: 130, kb: .75, dmg: 1, cd: 1, air: 1, dash: 1.1, demo: 1, bars: { vit: 2, res: 5, pui: 3, agi: 2 },
  },
  grondin: {
    id: 'grondin', name: 'Grondin', role: 'Démolisseur', model: 'Barbarian', gear: ['2H_Axe', 'Barbarian_Hat', 'Barbarian_Cape'], shoot: '2H_Melee_Attack_Chop',
    pitch: 'Barbare à la hache. Chaque coup fait mal, et les murs aussi.', perk: 'Dégâts +20 %, bâtiments ×2',
    speed: .96, hp: 115, kb: .9, dmg: 1.2, cd: 1.05, air: 1, dash: 1, demo: 2, bars: { vit: 3, res: 4, pui: 5, agi: 2 },
  },
  astrelle: {
    id: 'astrelle', name: 'Astrelle', role: 'Arcaniste', model: 'Mage', gear: ['2H_Staff', 'Mage_Hat', 'Mage_Cape'], shoot: 'Spellcast_Shoot',
    pitch: 'Mage des étoiles. Ses grands sorts reviennent bien plus vite.', perk: 'Recharges −25 %',
    speed: 1, hp: 95, kb: 1.05, dmg: 1.05, cd: .75, air: 1, dash: 1, demo: 1.2, bars: { vit: 3, res: 2, pui: 4, agi: 3 },
  },
  filou: {
    id: 'filou', name: 'Filou', role: 'Voltigeuse', model: 'Rogue', gear: ['Knife', 'Knife_Offhand', 'Rogue_Cape'], shoot: 'Throw',
    pitch: 'Voleuse acrobate. Court vite et saute trois fois.', perk: 'Vitesse +15 %, triple saut',
    speed: 1.15, hp: 90, kb: 1.1, dmg: .95, cd: 1, air: 2, dash: .85, demo: 1, bars: { vit: 5, res: 2, pui: 2, agi: 5 },
  },
  corbeau: {
    id: 'corbeau', name: 'Corbeau', role: 'Traqueur', model: 'Rogue_Hooded', gear: ['1H_Crossbow', 'Knife_Offhand', 'Rogue_Cape'], shoot: '1H_Ranged_Shoot',
    pitch: 'Arbalétrier encapuchonné. Esquive sans arrêt et frappe juste.', perk: 'Esquive 2× plus souvent, dégâts +10 %',
    speed: 1.06, hp: 100, kb: 1, dmg: 1.1, cd: 1, air: 1, dash: .5, demo: 1, bars: { vit: 4, res: 3, pui: 4, agi: 4 },
  },
};
export const HERO_IDS = Object.keys(HEROES) as HeroId[];
export const isHero = (h: unknown): h is HeroId => HERO_IDS.includes(h as HeroId);
