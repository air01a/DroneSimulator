// Lumière et atmosphère du niveau Ultra : force des effets selon la météo et l'heure.
// Sans dépendance au rendu (testé dans tests/atmosphere.test.mjs) ; les shaders sont dans atmosphere.js, sunShadows.js et sunRays.js.

// Équité : ces effets ne doivent cacher ni montrer personne
export const MIST_MAX = 0.10;  // opacité ajoutée au plus par la brume basse
export const CLOUD_MAX = 0.7; // part du soleil retirée au plus par l'ombre d'un nuage

//  tint   éclaircissement du brouillard vers le soleil ; mist : densité de la brume basse (1/m au ras de l'eau)
//  rays   force des rayons ; cloud : ombre des nuages ; sunSize : flou des ombres (m de pénombre par m de distance)
const AIR = {
  clear: { tint: 0.5, mist: 0.004, rays: 1, cloud: 0.7, sunSize: 0.02 },
  wind: { tint: 0.4, mist: 0.002, rays: 0.7, cloud: 0.6, sunSize: 0.03 },
  overcast: { tint: 0.3, mist: 0.006, rays: 0.5, cloud: 0.25, sunSize: 0.045 },
  rain: { tint: 0, mist: 0.008, rays: 0, cloud: 0, sunSize: 0.06 },
  fog: { tint: 0.15, mist: 0, rays: 0, cloud: 0, sunSize: 0.06 },
};

export function airFor(weather, night) {
  const a = AIR[weather] ?? AIR.overcast;
  return night ? { ...a, tint: 0, rays: 0, cloud: 0 } : a;
}
