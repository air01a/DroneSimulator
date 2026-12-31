// Replay : déroulement du temps et trajectoires. Calculs purs (testés dans tests/replay.test.mjs).

export const BEFORE = 2.5, AFTER = 3.2; // s rejouées avant et après l'impact
const mix = (a, b, u) => a + (b - a) * Math.min(1, Math.max(0, u));

// vitesse de défilement à l'instant t (0 : impact) : normale, puis ralenti autour de l'impact
export function speedAt(t) {
  if (t < -1) return 1;
  if (t < -0.4) return mix(1, 0.2, (t + 1) / 0.6);
  if (t < 0.35) return 0.2;
  return mix(0.2, 0.8, (t - 0.35) / 1);
}

// Enregistrements [{ t, … }] classés par temps : les deux qui encadrent t, et la part du second (0 à 1)
export function around(list, t) {
  if (!list.length) return null;
  let b = list.findIndex((s) => s.t >= t);
  if (b < 0) b = list.length - 1; // après la fin : dernier état
  const a = Math.max(0, b - 1), span = list[b].t - list[a].t;
  return { a: list[a], b: list[b], u: span > 0 ? Math.min(1, Math.max(0, (t - list[a].t) / span)) : 1 };
}
