// Météo : règles du jeu et réglages d'ambiance, sans dépendance au rendu (testées dans tests/weather.test.mjs).
//  wind   facteur sur le vent (drones, grenades, fumée) ; gust : ampleur des rafales
//  sight  facteur sur la portée de tir de l'ennemi ; spot : sur la portée de repérage de la caméra ; thermal : idem en thermique
//  fog    densité du brouillard (1/m) ; clear : ciel dégagé (autre image de ciel) ; sun, env : lumière directe et ambiante
//  sky    clarté du ciel ; haze : hauteur (0 à 1) jusqu'où le brouillard mange le ciel ; rain : pluie (0 à 1)
export const WEATHERS = {
  clear: { name: 'Beau', hint: 'Ciel bleu, vent faible : vol facile, mais on vous voit bien', wind: 0.5, gust: 0.35, sight: 1.1, spot: 1.15, thermal: 1, fog: 0.00055, clear: true, sun: 1.35, env: 1.5, sky: 1.5, haze: 0.07, rain: 0 },
  overcast: { name: 'Couvert', hint: 'Vent modéré, visibilité moyenne', wind: 1, gust: 0.45, sight: 1, spot: 1, thermal: 1, fog: 0.0011, sun: 1, env: 1, sky: 1, haze: 0.09, rain: 0 },
  rain: { name: 'Pluie', hint: 'Tout le monde voit moins loin, vent plus fort', wind: 1.5, gust: 0.5, sight: 0.75, spot: 0.7, thermal: 0.85, fog: 0.0024, sun: 0.25, env: 0.85, sky: 0.6, haze: 0.4, rain: 1 },
  fog: { name: 'Brouillard', hint: 'Visibilité de 200 à 300 m, pour vous comme pour l\'ennemi ; la thermique perce mieux', wind: 0.3, gust: 0.3, sight: 0.4, spot: 0.45, thermal: 0.8, fog: 0.0072, sun: 0.12, env: 1.05, sky: 0.8, haze: 1.6, rain: 0 },
  wind: { name: 'Vent fort', hint: 'Dérive, rafales et grenades déportées', wind: 2.4, gust: 0.5, sight: 1, spot: 1, thermal: 1, fog: 0.0009, sun: 1, env: 1, sky: 0.9, haze: 0.08, rain: 0 },
};
export const RANDOM = 'random'; // tirée à chaque mission

const KEY = 'drone.weather', BASE = { x: 2.2, z: 0.7 }; // m/s, vent de référence
const valid = (m) => m === RANDOM || Object.hasOwn(WEATHERS, m ?? '');
const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();

// mode : choix du joueur ; key : temps qu'il fait ; wind : vecteur vent moyen (m/s), partagé par la physique et les effets
export const weather = { mode: valid(saved) ? saved : 'overcast', key: 'overcast', wind: { x: 0, y: 0, z: 0 } };
export const draw = (random = Math.random) => Object.keys(WEATHERS)[Math.floor(random() * Object.keys(WEATHERS).length)];

export function apply(key) {
  const { wind } = Object.assign(weather, { key, clear: false }, WEATHERS[key], { wind: weather.wind }), k = WEATHERS[key].wind;
  wind.x = BASE.x * k; wind.z = BASE.z * k;
}
apply(weather.mode === RANDOM ? draw() : weather.mode);

export function setWeather(mode) {
  if (!valid(mode)) return;
  weather.mode = mode;
  apply(mode === RANDOM ? draw() : mode);
  try { localStorage.setItem(KEY, mode); } catch { /* stockage indisponible */ }
}

// facteur du vent à l'instant t (s) : rafales lentes et irrégulières
export const gustAt = (t) => 1 + weather.gust * Math.sin(t * 0.37) * Math.sin(t * 1.13 + 0.5);
export const windSpeed = () => Math.hypot(weather.wind.x, weather.wind.z);
