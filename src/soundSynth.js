// Fabrication des sons, sans fichier audio : échantillons calculés une fois (bruit filtré + graves), et règles de
// propagation. Sans dépendance au navigateur (testé dans tests/sound.test.mjs).

export const SOUND_SPEED = 343; // m/s

// générateur aléatoire propre au son, pour ne pas décaler les tirages du monde
function noise(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

// amplitude maximale ramenée à 0,9 ; fin adoucie pour éviter un clic
function finish(out, rate) {
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  const fade = Math.min(out.length, Math.floor(rate * 0.03));
  for (let i = 0; i < out.length; i++) out[i] *= (0.9 / max) * Math.min(1, (out.length - 1 - i) / fade);
  return out;
}

// bruit passé dans un filtre passe-bas (deux étages) dont la coupure (Hz) et l'enveloppe varient avec le temps
function filtered(out, rate, seed, cutoff, env) {
  const R = noise(seed);
  let a = 0, b = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate, k = 1 - Math.exp((-2 * Math.PI * cutoff(t)) / rate);
    a += (R() - a) * k; b += (a - b) * k;
    out[i] += (b / Math.sqrt(k)) * env(t);
  }
}

// explosion proche : claquement, corps qui s'assourdit, grave qui descend
export function blastNear(rate, seed = 1) {
  const out = new Float32Array(Math.floor(rate * 2.8));
  filtered(out, rate, seed, (t) => 120 + 5500 * Math.exp(-t * 9), (t) => Math.min(1, t / 0.003) * Math.exp(-t * 2.6));
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    ph += (2 * Math.PI * (32 + 45 * Math.exp(-t * 6))) / rate;
    out[i] += 0.9 * Math.sin(ph) * Math.min(1, t / 0.006) * Math.exp(-t * 3.2);
  }
  return finish(out, rate);
}

// explosion lointaine : le grondement monte, roule (échos du relief) et s'éteint
export function blastFar(rate, seed = 2) {
  const out = new Float32Array(Math.floor(rate * 5.5));
  const R = noise(seed + 77);
  const rolls = [[0, 1]];
  for (let i = 1; i < 6; i++) rolls.push([i * 0.45 + R() * 0.2, 0.55 * 0.72 ** i]);
  const env = (t) => rolls.reduce((s, [t0, g]) => s + (t < t0 ? 0 : g * Math.min(1, (t - t0) / 0.05) * Math.exp(-(t - t0) * 2.1)), 0);
  filtered(out, rate, seed, (t) => 70 + 260 * Math.exp(-t * 1.6), env);
  return finish(out, rate);
}

// coup de feu : claquement bref et courte traîne
export function rifle(rate, seed = 3) {
  const out = new Float32Array(Math.floor(rate * 0.4));
  filtered(out, rate, seed, (t) => 500 + 6500 * Math.exp(-t * 45), (t) => Math.min(1, t / 0.0008) * (Math.exp(-t * 60) + 0.12 * Math.exp(-t * 11)));
  return finish(out, rate);
}

// canon de 23 mm : coup plus sourd et plus lourd
export function cannon(rate, seed = 4) {
  const out = new Float32Array(Math.floor(rate * 0.55));
  filtered(out, rate, seed, (t) => 200 + 2400 * Math.exp(-t * 30), (t) => Math.min(1, t / 0.0015) * (Math.exp(-t * 28) + 0.15 * Math.exp(-t * 8)));
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    out[i] += 0.7 * Math.sin(2 * Math.PI * 95 * t) * Math.min(1, t / 0.002) * Math.exp(-t * 22);
  }
  return finish(out, rate);
}

// bruit continu en boucle (vent, souffle des hélices) : début et fin fondus pour un raccord inaudible
export function hiss(rate, seconds, cutoff, seed = 5) {
  const n = Math.floor(rate * seconds), x = Math.floor(rate * 0.5), raw = new Float32Array(n + x);
  filtered(raw, rate, seed, () => cutoff, () => 1);
  const out = raw.slice(0, n);
  for (let i = 0; i < x; i++) { const k = i / x; out[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k); }
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] *= 0.9 / max;
  return out;
}

// Ce qui parvient à l'oreille du pilote, à la distance d (m) : retard (s), volume relatif et coupure des aigus (Hz).
// ref : distance où le son commence à faiblir ; pow : vitesse à laquelle il faiblit (1 : loi physique)
export const heard = (d, ref = 60, pow = 0.6) => ({
  delay: d / SOUND_SPEED, gain: (ref / (ref + d)) ** pow, cutoff: Math.max(180, 14000 / (1 + (d / 90) ** 1.3)),
});

// position gauche / droite (-1 à 1) d'un son en (dx, dz) par rapport au pilote orienté selon yaw (0 : nord, -z)
export function panOf(dx, dz, yaw = 0) {
  const d = Math.hypot(dx, dz);
  if (d < 1) return 0;
  return Math.max(-0.85, Math.min(0.85, ((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d) * 0.85));
}

// Moteurs : fréquence de passage des pales en vol stationnaire (Hz), volume, part de souffle, écarts entre groupes d'hélices
export const ENGINES = {
  fpv: { f: 400, vol: 1, air: 0.35, spread: [1, 1.013, 0.985] },
  mavic: { f: 210, vol: 0.5, air: 0.45, spread: [1, 1.01, 0.988] },
  bomber: { f: 92, vol: 1.3, air: 0.7, spread: [1, 1.03, 0.965] },
  wing: { f: 250, vol: 0.9, air: 0.3, spread: [1, 1.004, 2.002] },
  vtol: { f: 150, vol: 0.9, air: 0.55, spread: [1, 1.02, 0.98] },
  relay: { f: 110, vol: 1, air: 0.6, spread: [1, 1.025, 0.97] },
  interceptor: { f: 520, vol: 1.1, air: 0.35, spread: [1, 1.016, 0.98] },
};

// Drones ennemis : l'observateur ronronne, le drone d'attaque pétarade comme un cyclomoteur et s'entend de loin
export const ENEMY_ENGINES = {
  scout: { f: 145, vol: 1.5, air: 0.35, spread: [1, 1.006, 2.01] },
  attack: { f: 82, vol: 2.8, air: 0.25, spread: [1, 1.5, 2.02] },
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
