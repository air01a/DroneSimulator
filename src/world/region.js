// Région du monde : l'aspect du décor (sols, végétation, maisons, lumière, habitants), indépendant du terrain (maps.js) et des
// règles du jeu. Données pures (testées dans tests/region.test.mjs). Comme le terrain, elle se choisit avant le chargement.
//
//  ground   textures des six couches du sol (assets/textures), dans l'ordre de terrain.js
//  colors   couleurs du sol remplacées ; fields : couleurs des sept cultures, dans l'ordre de FIELDS
//  grass    densité de l'herbe ; lush : touffes vertes possibles
//  trees    part des arbres gardés (les tirages du monde ne changent pas), groves : idem sur le terrain Forêt, où ils servent de couvert ; flora : essence → [essences dessinées]
//  sun, dust : teinte du soleil et de l'air ; fog : brume en plus
//  arid     maisons à toit plat, bourg et habitants du Moyen-Orient
export const REGIONS = {
  west: {
    name: 'Occident',
    ground: ['sparse_grass', 'withered_grass', 'farm_soil', 'brown_mud_02', 'burned_ground_01', 'gravel_road'],
    colors: {}, fields: null, grass: 1, lush: true, trees: 1, groves: 1, flora: null, sun: [1, 1, 1], dust: [1, 1, 1], fog: 1, arid: false,
  },
  mideast: {
    name: 'Moyen-Orient',
    ground: ['sand_01', 'gravelly_sand', 'dry_ground_rocks', 'mud_cracked_dry_03', 'burned_ground_01', 'sandy_gravel_02'],
    colors: {
      grass: 0xa08a5e, road: 0xb59a72, mud: 0x8a7150, burnt: 0x3a332b, reed: 0x74753f, bank: 0x7d6a4a, garden: 0xa58f66,
      trench: 0x6d583d, spoil: 0xa88d64, crater: 0x6b573d, ejecta: 0x9c835c,
    },
    // sable, sable clair, terre labourée, terre rouge, caillasse, culture irriguée, herbes sèches
    fields: [0xb09160, 0xc4a571, 0x7e6140, 0x94694a, 0xa08759, 0x6c7440, 0xa8905c],
    grass: 0.22, lush: false, trees: 0.45, groves: 0.85,
    flora: { field: ['palm', 'olive', 'olive'], willow: ['palm'], fruit: ['olive'] },
    sun: [1.06, 0.98, 0.84], dust: [1.12, 1, 0.79], fog: 1.3, arid: true,
  },
};

const KEY = 'drone.region';
export const regionKey = (saved) => (Object.hasOwn(REGIONS, saved ?? '') ? saved : 'west');
const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
export const region = { key: regionKey(saved), ...REGIONS[regionKey(saved)] };

// mémorise la région du prochain chargement ; faux si le stockage est indisponible
export function setRegion(key) {
  try { localStorage.setItem(KEY, regionKey(key)); return true; } catch { return false; }
}
