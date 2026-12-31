// Balles du drone tireur : vol, chute, oscillation de la visée. Calculs purs (testés dans tests/ballistics.test.mjs).

export const BULLET = { speed: 300, mass: 0.008, drag: 0.002, pierce: 0.6, bodies: 2 }; // drag (1/m) : plus forte que la réalité, pour que le vent compte
export const GUN = { up: 0.35, down: -1.22, cycle: 1.6, near: 90, impact: 25 };   // débattement (rad), s entre deux coups, m où le tir et l'impact font peur
export const MARKS = [50, 100, 150, 200];                                         // repères de chute de la lunette (m)
const G = 9.81;

// un pas de vol de h secondes : p et v sont modifiés ; la traînée dépend de l'air, donc du vent
export function fly(p, v, wind, h) {
  const rx = v.x - wind.x, ry = v.y - (wind.y ?? 0), rz = v.z - wind.z, k = BULLET.drag * Math.hypot(rx, ry, rz) * h;
  v.x -= rx * k; v.y -= ry * k + G * h; v.z -= rz * k;
  p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;
}

// tir à l'horizontale vers -z : { drop, drift, time } à la distance d (m)
const CALM = { x: 0, y: 0, z: 0 };
export function shotAt(d, wind = CALM) {
  const p = { x: 0, y: 0, z: 0 }, v = { x: 0, y: 0, z: -BULLET.speed }, h = 1 / 2000;
  let time = 0;
  while (-p.z < d && time < 10) { fly(p, v, wind, h); time += h; }
  return { drop: -p.y, drift: p.x, time };
}

// Oscillation de la ligne de visée à l'instant t : [cap, hauteur] en radians.
// speed et wind en m/s ; shake : dégâts subis par le drone
export function sway(t, { speed = 0, wind = 0, shake = 0 } = {}) {
  const a = 1e-3 * Math.min(14, 0.9 + 0.5 * speed + 0.12 * wind + 2 * shake);
  return [a * (Math.sin(t * 1.9) + 0.45 * Math.sin(t * 4.7 + 1.1)), a * (Math.sin(t * 2.3 + 0.7) + 0.45 * Math.sin(t * 5.3))];
}

// vitesse (m/s) que le recul donne à un drone de `mass` kg
export const recoil = (mass) => (BULLET.mass * BULLET.speed) / mass;
