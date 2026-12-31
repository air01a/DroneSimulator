// Munitions des drones : charge des drones kamikazes, grenades larguées.
//  k       : taille de l'explosion (1 = charge du FPV)
//  vehicle : rayon (m) dans lequel un véhicule subit des dégâts sans contact
//  soldier : rayon (m) dans lequel un soldat est neutralisé
//  contact / top / near : dégâts sur un véhicule (impact direct, impact sur le toit, explosion proche)
//  obj     : rayon (m) dans lequel un objectif de mission (radar, canon, obusier) est détruit
//  crater  : taille du cratère creusé
export const WEAPONS = {
  charge: { name: 'charge creuse PG-7', k: 1, vehicle: 2.2, soldier: 7.5, contact: 1, top: 2, near: 0.5, obj: 2.8, crater: 1 },
  wing: { name: 'charge de 3 kg', k: 1.6, vehicle: 3.2, soldier: 10, contact: 2, top: 3, near: 1, obj: 3.6, crater: 1.4 },
  // charge à éclats de l'intercepteur : air = rayon (m) mortel pour un drone (autres munitions : obj)
  frag: { name: 'charge à éclats', k: 0.5, vehicle: 0.8, soldier: 5, contact: 0.25, top: 0.5, near: 0, obj: 1.0, crater: 0.4, air: 6.5 },
  // balle : aucune explosion, elle ne sert qu'à l'affichage (voir bullets.js)
  bullet: { name: 'balle subsonique', k: 0, vehicle: 0, soldier: 0, contact: 0, top: 0, near: 0, obj: 0, crater: 0 },
  vog: { name: 'grenade VOG-17', k: 0.35, vehicle: 0.9, soldier: 5, contact: 0.25, top: 0.5, near: 0, obj: 1.0, crater: 0.35 },
  rkg: { name: 'grenade antichar RKG-3', k: 0.7, vehicle: 1.4, soldier: 6.5, contact: 1, top: 2, near: 0.25, obj: 1.8, crater: 0.7 },
};
