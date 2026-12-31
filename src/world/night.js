import { weather } from './weather.js';

// Jour / nuit et capteurs du drone : règles du jeu, sans dépendance au rendu (testées dans tests/night.test.mjs).

const NIGHT_SIGHT = 0.5; // la nuit, l'ennemi voit deux fois moins loin

export const SENSORS = { day: 'JOUR', ir: 'NUIT IR', thermal: 'THERMIQUE' };
const THERMAL_DRONES = new Set(['mavic', 'bomber', 'vtol', 'gunner']);

const saved = (() => { try { return localStorage.getItem('drone.night') === '1'; } catch { return false; } })();
export const night = { on: saved };

export function setNight(on) {
  night.on = on;
  try { localStorage.setItem('drone.night', on ? '1' : '0'); } catch { /* stockage indisponible */ }
}

// facteur sur la portée d'engagement des tireurs ennemis
export const enemySight = () => (night.on ? NIGHT_SIGHT : 1) * weather.sight;
// facteur sur la distance de repérage d'un objectif par la caméra du drone
export const spotSight = (sensor) => (sensor === 'thermal' ? weather.thermal : (night.on ? NIGHT_SIGHT : 1) * weather.spot);

export const sensorsFor = (type) => (THERMAL_DRONES.has(type) ? ['day', 'ir', 'thermal'] : ['day', 'ir']);
export function nextSensor(sensor, type) {
  const list = sensorsFor(type);
  return list[(list.indexOf(sensor) + 1) % list.length];
}
// capteur gardé s'il existe sur ce drone, sinon celui qui convient à l'heure
export const pickSensor = (sensor, type) => (sensorsFor(type).includes(sensor) ? sensor : night.on ? 'ir' : 'day');

// température après t secondes de refroidissement (constante de temps tau)
export const cooled = (hot, cold, t, tau) => cold + (hot - cold) * Math.exp(-t / tau);
