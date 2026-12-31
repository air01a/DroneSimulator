// Batterie des drones : autonomie, consommation et alertes. Calculs purs (testés dans tests/battery.test.mjs).

//  time : autonomie (s) en vol stationnaire, ou gaz à fond pour l'aile (difficulté normale ; voir difficulty.js),
//  pace : vitesse de retour prudente (m/s), pour savoir quand conseiller de rentrer
export const BATTERY = {
  fpv: { time: 300, pace: 15 },
  mavic: { time: 540, pace: 11 },
  bomber: { time: 420, pace: 10 },
  wing: { time: 420, pace: 30 },
  vtol: { time: 720, pace: 11 },
  relay: { time: 480, pace: 10 },
  interceptor: { time: 210, pace: 30 },
  gunner: { time: 420, pace: 12 },
};
export const LOW = 0.2, CRITICAL = 0.1;

// consommation relative (1 : autonomie nominale).
// Multicoptère : load = poussée / poids. Volontairement adoucie : voler vite ou grimper coûte un peu plus, sans ruiner l'autonomie.
export const rotorDrain = (load) => 0.5 + 0.5 * Math.min(2.5, Math.max(0.4, load));
// Vol porté par les ailes : selon les gaz (0 à 1)
export const wingDrain = (thr) => 0.35 + 0.65 * thr;

// Drone laissé en vol stationnaire : charge après dt secondes, et niveau franchi ('low' à 10 %, 'empty' à 0, sinon null)
export function hoverDrain(type, charge, dt, k = 1) {
  const left = Math.max(0, charge - (rotorDrain(1) * dt) / (BATTERY[type].time * k));
  return { charge: left, event: charge > 0 && left <= 0 ? 'empty' : charge > CRITICAL && left <= CRITICAL ? 'low' : null };
}
// temps de vol restant (s), sur place
export const hoverLeft = (type, charge, k = 1) => charge * BATTERY[type].time * k;

// niveau d'alerte : 0 rien, 1 il est temps de rentrer, 2 faible, 3 critique, 4 vide.
// home : distance de la base (m) ; oneWay : drone kamikaze, qui n'a pas à revenir ; k : autonomie selon la difficulté
export function batteryAlert(type, charge, home, oneWay, k = 1) {
  if (charge <= 0) return 4;
  if (charge <= CRITICAL) return 3;
  if (charge <= LOW) return 2;
  const b = BATTERY[type];
  // trajet du retour, avec la moitié en plus pour le vent et les détours, et 20 s pour se poser
  return !oneWay && charge * b.time * k < (home / b.pace) * 1.5 + 20 ? 1 : 0;
}
