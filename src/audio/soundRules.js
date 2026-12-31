// Règles du son : propagation, direction, régime des moteurs. Sans dépendance au navigateur (testé dans tests/sound.test.mjs).

export const SOUND_SPEED = 343; // m/s

// Ce qui parvient à l'oreille, à la distance d (m) : retard (s), volume relatif et coupure des aigus (Hz).
// ref : distance où le son commence à faiblir ; pow : vitesse à laquelle il faiblit (1 : loi physique)
export const heard = (d, ref = 60, pow = 0.6) => ({
  delay: d / SOUND_SPEED, gain: (ref / (ref + d)) ** pow, cutoff: Math.max(180, 16000 / (1 + (d / 200) ** 1.3)),
});

// position gauche / droite (-1 à 1) d'un son en (dx, dz) par rapport à l'auditeur orienté selon yaw (0 : nord, -z)
export function panOf(dx, dz, yaw = 0) {
  const d = Math.hypot(dx, dz);
  if (d < 1) return 0;
  return Math.max(-0.85, Math.min(0.85, ((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d) * 0.85));
}

// Moteurs : enregistrement (assets/sounds/drone_*.ogg), vitesse de lecture en vol stationnaire, volume
export const ENGINES = {
  fpv: { loop: 'fpv', rate: 0.7, vol: 0.9 },
  mavic: { loop: 'camera', rate: 1, vol: 0.6 },
  bomber: { loop: 'heavy', rate: 0.85, vol: 1.2 },
  wing: { loop: 'plane', rate: 1.5, vol: 0.9 },
  vtol: { loop: 'camera', rate: 0.8, vol: 0.9 },
  relay: { loop: 'heavy', rate: 0.95, vol: 1 },
  interceptor: { loop: 'fpv', rate: 0.9, vol: 1 },
  gunner: { loop: 'camera', rate: 0.85, vol: 0.75 },
};

// Drones ennemis : l'observateur ronronne, le drone d'attaque pétarade comme un cyclomoteur et s'entend de loin
export const ENEMY_ENGINES = {
  scout: { loop: 'plane', rate: 1.25, vol: 1.2 },
  attack: { loop: 'scooter', rate: 1, vol: 2 },
};

// effet Doppler : rapport de fréquence entendu en ear pour une source en p animée de la vitesse v
export function doppler(p, v, ear) {
  const dx = p.x - ear.x, dy = p.y - ear.y, dz = p.z - ear.z, d = Math.hypot(dx, dy, dz) || 1;
  return SOUND_SPEED / (SOUND_SPEED + (dx * v.x + dy * v.y + dz * v.z) / d);
}

// régime (1 : vol stationnaire) d'après les gaz : la poussée varie comme le carré du régime
export function engineRate({ state, throttle, hover = 0.5, fixedWing = false }) {
  if (state === 'landed') return fixedWing ? 0 : 0.35;
  if (state !== 'flying') return 0;
  return fixedWing ? 0.55 + 0.75 * throttle : Math.min(1.8, Math.max(0.35, Math.sqrt(Math.max(0, throttle) / hover)));
}

// vitesse de lecture d'un enregistrement de moteur au régime r : moins que proportionnelle, car ralentir la lecture étouffe
// les aigus et l'accélérer rend le souffle granuleux
export const playRate = (r) => r ** 0.5;
