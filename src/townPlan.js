// Plan du bourg de la mission civile, dans le repère (u, v) des parcelles : u vers l'est, v vers le sud. Calculs purs
// (testés dans tests/town.test.mjs) ; le décor est construit dans town.js, la foule dans citizens.js.

export const LEVEL = 10;                       // altitude du bourg, parfaitement plat (m)
export const FLAT = { u: 0, v: 0, r0: 215, r1: 330 }; // aplani jusqu'à r0, relief normal au-delà de r1

// Rues : axis = direction, at = position sur l'autre axe, [a, b] = extrémités ; half = demi-chaussée
export const ROAD_HALF = 4.5, WALK = 2.4;      // trottoirs de WALK mètres de part et d'autre
export const ROADS = [
  { axis: 'u', at: 0, a: -190, b: 190, main: true },
  { axis: 'u', at: 86, a: -88.5, b: 88.5 },
  { axis: 'u', at: -98, a: -88.5, b: 88.5 },
  { axis: 'v', at: -84, a: -98, b: 130 },
  { axis: 'v', at: 84, a: -140, b: 86 },
];
// Routes de campagne : prolongent les rues jusqu'à l'horizon, en courbes douces. Elles partent de `from` (position le long de
// l'axe) dans le sens `sign` ; s = distance parcourue le long de l'axe ; amp et len règlent les courbes (rayon d'environ len² / amp)
export const WAY_HALF = 3.3;
export const WAYS = [
  { axis: 'u', at: 0, from: 190, sign: 1, amp: -34, len: 130 },
  { axis: 'u', at: 0, from: -190, sign: -1, amp: 42, len: 170 },
  { axis: 'v', at: -84, from: 134.5, sign: 1, amp: 30, len: 150 },
  { axis: 'v', at: 84, from: -144.5, sign: -1, amp: 40, len: 160 },
];
const wayShift = (w, s) => { const t = Math.min(1, Math.max(0, s / 200)); return w.amp * t * t * (3 - 2 * t) * Math.sin(s / w.len); };
// point de l'axe à la distance s, décalé de `side` mètres vers les u (ou v) croissants
export function wayPoint(w, s, side = 0) {
  const along = w.from + w.sign * s, across = w.at + wayShift(w, s) + side;
  return w.axis === 'u' ? [along, across] : [across, along];
}
// route de campagne la plus proche : { d : distance à l'axe, s, way }
export function wayNear(u, v) {
  let best = { d: Infinity, s: 0, way: null };
  for (const way of WAYS) {
    const [along, across] = way.axis === 'u' ? [u, v] : [v, u], s = way.sign * (along - way.from), off = across - way.at;
    if (Math.abs(off) > Math.abs(way.amp) + 60) continue;
    const slope = s > 0 ? (wayShift(way, s + 0.5) - wayShift(way, s - 0.5)) : 0;
    const d = s < 0 ? Math.hypot(s, off) : Math.abs(off - wayShift(way, s)) / Math.hypot(1, slope);
    if (d < best.d) best = { d, s: Math.max(0, s), way };
  }
  return best;
}
// Chemin de terre qui quitte la route du sud vers la voiture de l'équipe (point de départ des drones, carBase.js)
export const TRACK = [wayPoint(WAYS[2], 150), [-32, 291], [-10, 304], [8, 325], [22, 335.5], [27, 335.8]];
export function trackGap(u, v) {
  let d = Infinity;
  for (let i = 1; i < TRACK.length; i++) {
    const [a, b] = TRACK[i - 1], [c, e] = TRACK[i], x = c - a, y = e - b;
    const t = Math.min(1, Math.max(0, ((u - a) * x + (v - b) * y) / (x * x + y * y)));
    d = Math.min(d, Math.hypot(a + x * t - u, b + y * t - v));
  }
  return d;
}
export const PLAZA = { u0: -32, u1: 32, v0: 6.9, v1: 54.4 };

// Modèles de bâtiments (chargés dans townModels.js) : w = façade, d = profondeur, awning = avancée du store ou de l'auvent,
// solids = volumes pour les collisions [x0, x1, z0, z1, hauteur], x depuis le milieu de la façade, z depuis la façade (négatif : derrière)
const whole = (w, d, h) => ({ w, d, solids: [[-w / 2, w / 2, -d, 0, h]] });
export const MODELS = {
  grey: whole(5.3, 14.96, 7.65),
  brick: whole(5.58, 11.57, 10),
  row: whole(17.04, 14.51, 11),
  inn: { ...whole(7.96, 10.16, 13.3), awning: 3.64 },
  jugend: whole(8.4, 15.37, 13),
  cafe: { ...whole(17.46, 15.86, 11.1), awning: 3.64 },
  hall: { w: 7.8, d: 18.49, solids: [[-3.9, 3.9, -18.49, -1.1, 12], [-2.4, 1.9, -4, 0, 19.5]] },
  market: { w: 41, d: 10.41, solids: [[-7.8, 7.8, -10.25, -3, 6.3], [-20.5, -7.8, -9.3, -0.2, 4.5], [7.8, 20.5, -9.3, -0.2, 4.5]] },
};
// Fronts bâtis : façades mitoyennes alignées sur `front`, de `from` vers l'est ou le sud ; un nombre = passage (m).
// Teinte : distingue deux exemplaires du même modèle.
const WARM = 0xe2cdb0, COOL = 0xc4d0d8, DIM = 0xc9c4ba;
const FRONTS = [
  // rue principale, côté nord
  { face: 'S', front: -9.4, from: -74, list: [
    ['jugend', 'PHARMACIE', COOL], ['grey', null, WARM], ['row', 'BOULANGERIE'], 5,
    ['brick', 'TABAC'], ['inn', 'AUBERGE', WARM], ['jugend', 'BRASSERIE'], 5,
    ['row', 'ÉPICERIE', COOL], ['grey', 'BANQUE'], ['inn', null, DIM], 5,
    ['brick', 'COIFFEUR', WARM], ['cafe', 'CAFÉ', WARM], 5,
    ['jugend', 'BIJOUTIER', DIM], ['brick', null, COOL], ['inn', 'PÂTISSERIE']] },
  // place : sud, ouest, est
  { face: 'N', front: 57, from: -19.6, list: [['grey', null, DIM], ['brick', null], ['cafe', 'RESTAURANT'], ['jugend', null, WARM]] },
  { face: 'E', front: -35, from: 11.2, list: [['inn', null], 5, ['hall', 'MAIRIE'], 5, ['row', 'LIBRAIRIE', WARM]] },
  { face: 'W', front: 35.5, from: 10, list: [['market', 'MARCHÉ']] },
  // rues extérieures
  { face: 'W', front: -71.5, from: 20, list: [['jugend', null], ['brick', 'FLEURISTE', DIM], 7, ['inn', null, COOL]] },
  { face: 'E', front: 71.5, from: 20, list: [['cafe', 'HÔTEL', COOL], 5, ['brick', null], ['grey', null, WARM]] },
  { face: 'S', front: 76, from: -61, list: [['row', 'CORDONNIER', DIM], ['brick', null, WARM]] },
  { face: 'S', front: 76, from: 39, list: [['jugend', 'IMPRIMERIE', WARM], ['grey', null], ['inn', null, WARM]] },
];
// Bâtiments : centre (u, v), face = côté de l'entrée, street = donne sur la rue principale, name = enseigne
export const BUILDINGS = FRONTS.flatMap(({ face, front, from, list }) => {
  const out = [], ns = face === 'N' || face === 'S', back = face === 'S' || face === 'E' ? -1 : 1;
  let t = from;
  for (const e of list) {
    if (typeof e === 'number') { t += e; continue; }
    const [model, name, tint = 0xffffff] = e, { w, d } = MODELS[model];
    const along = t + w / 2, across = front + (back * d) / 2;
    out.push({ u: ns ? along : across, v: ns ? across : along, w, d, face, model, name, tint, street: front === -9.4 });
    t += w;
  }
  return out;
});
// Parvis dallés entre trottoir ou place et façades : [u0, u1, v0, v1]
export const APRONS = [[-75, 75, -9.6, -6.9], [-20.5, 18, 54.4, 57.2], [-35.2, -32, 6.9, 54.4], [32, 39, 6.9, 54.4],
  [-77.1, -71.3, 18, 50], [71.3, 77.1, 18, 54], [-62, -37, 75.8, 79.1], [38, 62, 75.8, 79.1]];
// Pavillons autour du centre : modèles de maisons du jeu
export const HOUSES = [
  ...[-64, -40, -14, 12, 38, 64].map((u) => ({ u, v: -82, face: 'N' })),
  ...[-170, -145, -120].flatMap((u) => [{ u, v: -17, face: 'S' }, { u, v: 17, face: 'N' }]),
  ...[170, 145, 120].flatMap((u) => [{ u, v: -17, face: 'S' }, { u, v: 17, face: 'N' }]),
  ...[-70, -45, 42, 66].flatMap((v) => [{ u: -101, v, face: 'E' }, { u: 101, v, face: 'W' }]),
  ...[-56, -28, 0, 28, 56].map((u) => ({ u, v: 103, face: 'N' })),
].map((h) => ({ ...h, w: 13, d: 11 }));

const DIR = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
export const facing = (face) => DIR[face];
// seuil de la porte, à `out` mètres de la façade
export function doorOf(b, out = 1.2) {
  const [a, c] = DIR[b.face];
  return { u: b.u + a * (b.d / 2 + out), v: b.v + c * (b.d / 2 + out) };
}
export const DOORS = [...BUILDINGS, ...HOUSES].map((b) => doorOf(b));

// Mobilier. yaw : orientation (rad) dans le repère du bourg, 0 = regard vers le nord (-v)
export const TABLES = [[-10.5, 50.2], [-6.3, 47.4], [-2.1, 50.2], [2.1, 47.4], [6.3, 50.2], [10.5, 47.4]].map(([u, v]) => ({ u, v }));
export const SEATS = TABLES.flatMap(({ u, v }) => [{ u: u - 0.95, v, yaw: -Math.PI / 2 }, { u: u + 0.95, v, yaw: Math.PI / 2 }]);
export const BENCHES = [[-18, 18, 0], [18, 18, 0], [-18, 36, Math.PI], [18, 36, Math.PI]].map(([u, v, yaw]) => ({ u, v, yaw }));
export const FOUNTAIN = { u: 0, v: 27, r: 3.4 };
export const TREES = [[-26, 12], [-13, 12], [13, 12], [26, 12], [-26, 43], [-19, 48.5], [19, 48.5], [26, 43],
  [-150, 30], [-128, -32], [150, 30], [132, -32], [-60, -50], [-30, -46], [0, -52], [28, -45], [58, -50], [-24, 78], [24, 78], [-112, 90], [112, 92]];
export const LAMPS = [-150, -115, -70, -46, -22, 24, 48, 72, 115, 150].map((u, i) => ({ u, v: i % 2 ? 5.6 : -5.6 }))
  .concat([[-30, 9], [30, 9], [-30, 52], [30, 52]].map(([u, v]) => ({ u, v })));

// Voitures en stationnement : model = couleur (0 à 3) ; escape = celle de la cible
const PARK = 3.35;
export const PARKED = [
  { u: -16, v: PARK, yaw: 0, escape: true },
  ...[-56, -49, -28, 22, 34, 55, 118, -125].map((u) => ({ u, v: PARK, yaw: 0 })),
  ...[-48, 44, 52].map((u) => ({ u, v: 86 + PARK, yaw: 0 })),
  ...[-60, 20, 52].map((v) => ({ u: -84 - PARK, v, yaw: Math.PI / 2 })),
  ...[-40, 34].map((v) => ({ u: 84 + PARK, v, yaw: -Math.PI / 2 })),
];
export const CAR = { l: 4.15, w: 1.8, h: 1.45 };

// Circulation : boucle à sens unique (rue principale vers l'est, puis retour par le sud), et sortie du bourg
const LANE = 1.5;
export const LOOP = [[-84 + LANE, -LANE], [84 - LANE, -LANE], [84 - LANE, 86 - LANE], [-84 + LANE, 86 - LANE]];
export const EXIT = [[-9, -LANE], ...Array.from({ length: 18 }, (_, i) => wayPoint(WAYS[0], i * 15, -LANE))];

// ---------------------------------------------------------------- Déplacements à pied : grille et champs de distance

export const GRID = { u0: -200, v0: -125, c: 1.5, nu: 267, nv: 167 };
const inRect = (u, v, r, m) => Math.abs(u - r.u) < r.hu + m && Math.abs(v - r.v) < r.hv + m;
const rectOf = (b) => (b.face === 'N' || b.face === 'S' ? { u: b.u, v: b.v, hu: b.w / 2, hv: b.d / 2 } : { u: b.u, v: b.v, hu: b.d / 2, hv: b.w / 2 });
const SOLID = [...BUILDINGS, ...HOUSES].map(rectOf);
const CARS = PARKED.map((p) => (Math.abs(Math.sin(p.yaw)) > 0.5 ? { u: p.u, v: p.v, hu: CAR.w / 2, hv: CAR.l / 2 } : { u: p.u, v: p.v, hu: CAR.l / 2, hv: CAR.w / 2 }));

// un mur, une voiture garée, la fontaine ou une table occupent-ils ce point ? m : marge (m)
export function blocked(u, v, m = 0.35) {
  return SOLID.some((r) => inRect(u, v, r, m)) || CARS.some((r) => inRect(u, v, r, m)) || Math.hypot(u - FOUNTAIN.u, v - FOUNTAIN.v) < FOUNTAIN.r + m
    || TABLES.some((t) => Math.hypot(u - t.u, v - t.v) < 0.6 + m);
}
export function roadGap(u, v) { // distance à l'axe de la rue la plus proche
  let d = Infinity;
  for (const r of ROADS) {
    const [along, across] = r.axis === 'u' ? [u, v] : [v, u];
    d = Math.min(d, Math.hypot(across - r.at, Math.max(0, r.a - along, along - r.b)));
  }
  return d;
}
export const onPlaza = (u, v) => u > PLAZA.u0 && u < PLAZA.u1 && v > PLAZA.v0 && v < PLAZA.v1;
export const onApron = (u, v) => APRONS.some(([u0, u1, v0, v1]) => u > u0 - 1.2 && u < u1 + 1.2 && v > v0 - 1.2 && v < v1 + 1.2);
// coût d'un mètre à pied : trottoirs et place, puis herbe, puis chaussée
function footCost(u, v) {
  if (blocked(u, v)) return 0;
  const d = roadGap(u, v);
  if (d < ROAD_HALF) return 4;
  return d < ROAD_HALF + WALK || onPlaza(u, v) || onApron(u, v) ? 1 : 2;
}

let costs = null;
const cellOf = (u, v) => {
  const i = Math.round((u - GRID.u0) / GRID.c), j = Math.round((v - GRID.v0) / GRID.c);
  return i < 0 || j < 0 || i >= GRID.nu || j >= GRID.nv ? -1 : j * GRID.nu + i;
};
const NEAR = [[1, 0, 2], [-1, 0, 2], [0, 1, 2], [0, -1, 2], [1, 1, 3], [1, -1, 3], [-1, 1, 3], [-1, -1, 3]];

// Champ de distance vers les points `goals` : suivre sa pente mène au plus proche (Dijkstra, files par distance entière)
export function field(goals) {
  if (!costs) {
    costs = new Uint8Array(GRID.nu * GRID.nv);
    for (let j = 0; j < GRID.nv; j++) for (let i = 0; i < GRID.nu; i++) costs[j * GRID.nu + i] = footCost(GRID.u0 + i * GRID.c, GRID.v0 + j * GRID.c);
  }
  const dist = new Uint16Array(costs.length).fill(65535), buckets = [[]];
  for (const g of goals) { const k = cellOf(g.u, g.v); if (k >= 0) { dist[k] = 0; buckets[0].push(k); } }
  for (let d = 0; d < buckets.length; d++) {
    for (const k of buckets[d] ?? []) {
      if (dist[k] !== d) continue;
      const i = k % GRID.nu, j = (k - i) / GRID.nu;
      for (const [a, b, w] of NEAR) {
        const x = i + a, y = j + b;
        if (x < 0 || y < 0 || x >= GRID.nu || y >= GRID.nv) continue;
        const q = y * GRID.nu + x;
        if (!costs[q] || (a && b && (!costs[j * GRID.nu + x] || !costs[y * GRID.nu + i]))) continue; // pas en coupant un angle de mur
        const n = d + w * costs[q];
        if (n < dist[q]) { dist[q] = n; (buckets[n] ??= []).push(q); }
      }
    }
  }
  return dist;
}

// Direction à suivre depuis (u, v) : [du, dv] unitaire, ou null une fois arrivé. Vise trois cases plus loin, pour lisser.
export function follow(dist, u, v) {
  let k = cellOf(u, v);
  if (k < 0) return null;
  for (let s = 0; s < 3; s++) {
    const i = k % GRID.nu, j = (k - i) / GRID.nu;
    let best = k;
    for (const [a, b] of NEAR) {
      const x = i + a, y = j + b;
      if (x < 0 || y < 0 || x >= GRID.nu || y >= GRID.nv) continue;
      const q = y * GRID.nu + x;
      if (dist[q] < dist[best] && (s === 0 || !(a && b) || (costs[j * GRID.nu + x] && costs[y * GRID.nu + i]))) best = q;
    }
    if (best === k) break;
    k = best;
  }
  const i = k % GRID.nu, j = (k - i) / GRID.nu;
  const du = GRID.u0 + i * GRID.c - u, dv = GRID.v0 + j * GRID.c - v, l = Math.hypot(du, dv);
  return l < 0.4 ? null : [du / l, dv / l];
}

// Point de repli de la cible : une porte connue à une distance comprise entre near et far, sinon celle qui s'en approche le plus
export function refugeFrom(u, v, [near, far], random = Math.random) {
  const doors = BUILDINGS.filter((b) => b.name).map((b) => ({ ...doorOf(b), name: b.name })), dist = (o) => Math.hypot(o.u - u, o.v - v);
  const ok = doors.filter((o) => dist(o) >= near && dist(o) <= far), off = (o) => Math.max(near - dist(o), dist(o) - far);
  return ok.length ? ok[Math.floor(random() * ok.length)] : doors.reduce((a, b) => (off(b) < off(a) ? b : a));
}

// Lieux où l'on se promène : devant les commerces, sur la place
export const SPOTS = [...BUILDINGS.filter((b) => b.name).map((b) => doorOf(b, 2.2)), { u: -8, v: 20 }, { u: 9, v: 34 }, { u: -22, v: 28 }, { u: 23, v: 24 }, { u: -76, v: -40 }, { u: 76, v: 50 }];
