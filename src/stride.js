// Foulée d'une personne : marche, puis course quand la vitesse augmente. Calculs purs (testés dans tests/stride.test.mjs).
// phase : 0 à 1, un cycle complet ; le pied gauche se pose à 0, le droit à 0,5. Longueurs en mètres, angles en radians.
// Repère de profil : a = distance vers l'avant depuis les hanches, y = hauteur au-dessus du sol.

export const ANKLE = 0.12, BALL = 0.13, HEEL = 0.05; // cheville au-dessus du sol ; avant du pied et talon depuis la cheville
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

// allure à la vitesse v (m/s) : run = part de course, length = distance d'un cycle, stance = part du cycle pied au sol
export function gaitAt(v) {
  const run = ease((v - 1.9) / 1.3);
  return { run, amount: ease(v / 0.6), length: Math.max(0.3, 1.3 * Math.sqrt(v / 1.3)), stance: mix(0.61, 0.34, run) };
}

// cheville quand le pied, incliné de `pitch` (> 0 : pointe levée), pivote sur le talon ou sur l'avant ; a0 : cheville à plat
function pivot(a0, pitch) {
  const p = pitch > 0 ? -HEEL : BALL, c = Math.cos(pitch), s = Math.sin(pitch);
  return { a: a0 + p - p * c - ANKLE * s, y: ANKLE * c - p * s, pitch };
}

// un pied, p : phase depuis son contact avec le sol
export function footAt(p, g) {
  p -= Math.floor(p);
  const travel = g.stance * g.length, front = travel * mix(0.46, 0.4, g.run), strike = mix(0.32, 0.05, g.run), push = mix(-0.75, -0.9, g.run);
  if (p < g.stance) {
    const s = p / g.stance, from = mix(0.5, 0.4, g.run);
    const pitch = s < 0.18 ? strike * (1 - ease(s / 0.18)) : s > from ? push * ((s - from) / (1 - from)) ** 1.6 : 0;
    return { ...pivot(front - s * travel, pitch), toe: Math.max(0, -pitch), down: true };
  }
  // retour : raccordé en position et en vitesse à l'appui
  const q = (p - g.stance) / (1 - g.stance), A = pivot(front - travel, push), Z = pivot(front, strike), m = -g.length * (1 - g.stance);
  const q2 = q * q, q3 = q2 * q;
  const a = (2 * q3 - 3 * q2 + 1) * A.a + (q3 - 2 * q2 + q) * m * 0.7 + (3 * q2 - 2 * q3) * Z.a + (q3 - q2) * m * 0.35;
  const y = mix(A.y, Z.y, ease(q)) + mix(0.035, 0.3, g.run) * Math.sin(Math.PI * q ** 0.75) ** 1.5;
  const pitch = q < 0.65 ? mix(push, 0.1, ease(q / 0.65)) : mix(0.1, strike, ease((q - 0.65) / 0.35));
  return { a, y, pitch, toe: Math.max(0, -push) * (1 - ease(q / 0.3)), down: false };
}

// tout le corps : pieds, hanches, buste et bras
export function strideAt(phase, g) {
  const w = 2 * Math.PI * phase, k = g.amount, feet = [footAt(phase, g), footAt(phase + 0.5, g)];
  for (const f of feet) { f.a *= k; f.y = mix(ANKLE, f.y, k); f.pitch *= k; f.toe *= k; }
  const arm = mix(0.33, 0.62, g.run) * k;
  return {
    feet,
    drop: k * (mix(0.004 + 0.064 * (0.5 + 0.5 * Math.cos(2 * w - 0.05)) ** 1.8, 0.075 + 0.035 * Math.cos(2 * w - 2.1), g.run) + 0.12 * g.run * (1 - g.run)), // hanches sous leur hauteur debout
    shift: -0.018 * Math.sin(w) * k * (1 - g.run * 0.6),    // vers la jambe d'appui (> 0 : à droite)
    pelvis: -0.1 * Math.cos(w) * k,                       // rotation du bassin, épaules à l'opposé
    chest: 0.09 * Math.cos(w) * k,
    lean: -mix(0.03, 0.3, g.run) * k,
    arms: [-1, 1].map((s) => ({ swing: s * arm * Math.cos(w) + mix(0.02, -0.22, g.run) * k, elbow: mix(0.16, 0.2 + s * 0.12 * Math.cos(w), k) * (1 - g.run) + 1.55 * g.run })),
  };
}
