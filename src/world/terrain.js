// Génération du terrain : relief, rivière, parcelles, routes, ligne de front,
// tranchées et cratères. Tout est procédural et déterministe.
import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { rand, range, gauss, hash2 } from '../core/rng.js';
import { map } from './maps.js';
import { region } from './region.js';
import { makeWater } from './water.js';
import { FLAT, LEVEL, ROADS, ROAD_HALF, WALK, onApron, onPlaza, roadGap, trackGap, wayNear, wayPoint } from '../town/townPlan.js';

export const HALF = 800;              // demi-taille de la zone détaillée (m)
export const SEG = 640;               // subdivisions de la zone détaillée
export const CELL = (2 * HALF) / SEG; // 2.5 m entre deux sommets
export const PLAY_HALF = 760;         // limite de vol
export const WATER_Y = 0;
const OUTER_HALF = 3200;              // terrain lointain (basse résolution)
const OUTER_SEG = 256;
const DETAIL_FADE = 60;               // largeur du fondu vers le terrain lointain

const perlin = new ImprovedNoise();
export const noise2 = (x, z, s = 0.37) => perlin.noise(x, s, z);

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- Géographie

// Paramètres propres à chaque terrain : voir maps.js
const { river, front, relief } = map;

// Rivière orientée nord-sud (certains terrains n'en ont pas)
export const hasRiver = !!river;
export const riverX = (z) => river.x0 + river.a1 * Math.sin(z / river.l1 + river.p1) + river.a2 * Math.sin(z / river.l2 + river.p2);
export const riverDist = (x, z) => (river ? Math.abs(x - riverX(z)) : Infinity);

// Ligne de front orientée est-ouest
export const frontZ = (x) => front.z0 + front.a1 * Math.sin(x / front.l1 + front.p1) + front.a2 * Math.sin(x / front.l2 + front.p2);
const TRENCH_OFF = 135; // distance du front à la tranchée amie
// Base de lancement des drones : fosse creusée à côté d'un boyau de communication, ~40 m derrière la
// tranchée amie (au sud). Le centre tombe sur un sommet de la grille du terrain (pas de 2,5 m).
const baseZ = map.base.z ?? Math.round((frontZ(map.base.x) + TRENCH_OFF + 46) / CELL) * CELL;
export const BASE = { x: map.base.x, z: baseZ, rot: 0, radius: 14, pit: 2.6, depth: 1.4 };
// Vallée, ancien emplacement : gardé pour que les tirages aléatoires (cratères, arbres) et les cibles ne changent pas
export const OLD_BASE = map.key === 'valley' ? { x: -380, z: 420, radius: 24 } : { x: BASE.x, z: BASE.z, radius: 24 };

export function frontDensity(x, z) {
  const d = z - frontZ(x);
  return Math.exp(-(d * d) / (2 * 140 * 140));
}

export function baseHeight(x, z) {
  const h = natural(x, z);
  if (!map.peaceful) return h;
  const [u, v] = toUV(x, z), { d, s, way } = wayNear(u, v), k = wayBed(d);
  return k ? lerp(h, natural(...fromUV(...wayPoint(way, s))), k) : h; // assise de la route : plate en travers
}
const wayBed = (d) => 1 - smoothstep(5.5, 24, d);
function natural(x, z) {
  const [h0, a1, f1, a2, f2] = relief;
  let h = h0 + a1 * noise2(x * f1, z * f1, 0.3) + a2 * noise2(x * f2, z * f2, 1.7);
  const d = riverDist(x, z);
  h = lerp(Math.min(h, 3 + h * 0.25), h, smoothstep(40, 280, d)); // vallée
  h = lerp(WATER_Y - 2.6, h, smoothstep(9, 38, d));               // lit de la rivière
  return lerp(h, LEVEL, townFlat(x, z));
}
// bourg (carte paisible) : 1 sur le terrain aplani, 0 loin autour
export function townFlat(x, z) {
  if (!map.peaceful) return 0;
  const [u, v] = toUV(x, z);
  return 1 - smoothstep(FLAT.r0, FLAT.r1, Math.hypot(u - FLAT.u, v - FLAT.v));
}
const detailHeight = (x, z) => (1 - townFlat(x, z)) * (map.peaceful ? 1 - wayBed(wayNear(...toUV(x, z)).d) : 1) * reliefDetail(x, z);
const reliefDetail = (x, z) =>
  1.1 * noise2(x * 0.028, z * 0.028, 5.1) + 0.3 * noise2(x * 0.11, z * 0.11, 9.3);

// ---------------------------------------------------------------- Parcellaire
// Les champs forment une grille légèrement tournée, bordée de haies d'arbres.

export const FIELD_ANGLE = 0.21;
const ca = Math.cos(FIELD_ANGLE), sa = Math.sin(FIELD_ANGLE);
export const toUV = (x, z) => [x * ca + z * sa, -x * sa + z * ca];
export const fromUV = (u, v) => [u * ca - v * sa, u * sa + v * ca];

function makeLines() {
  const lines = [];
  for (let p = -4700; p < 4700; p += range(...map.grid)) lines.push(p);
  return lines;
}
export const uLines = makeLines();
export const vLines = makeLines();

function lineIndex(lines, p) {
  let lo = 0, hi = lines.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid] <= p) lo = mid; else hi = mid - 1;
  }
  return lo;
}
const nearest = (lines, p) => {
  let best = 0;
  for (let i = 1; i < lines.length; i++) if (Math.abs(lines[i] - p) < Math.abs(lines[best] - p)) best = i;
  return best;
};

// Routes de terre : indices de lignes de la grille
export const roadsU = [];
export const roadsV = [];

// Rues de ville, hors des lignes de la grille : { axis, val, a, b } (position, début et fin)
export const streets = [];

// Villages : une rue principale alignée sur une ligne de la grille, ou une rue libre (street)
export const villages = [];
function makeVillage({ x, z, axis, len, street, du = 0, dv = 0, ...opts }) {
  let [u, v] = toUV(x, z);
  u += du; v += dv;
  let cu = u, cv = v, dir, perp;
  if (axis === 'u') {
    if (street) streets.push({ axis, val: u, a: v - len / 2, b: v + len / 2 });
    else { const i = nearest(uLines, u); cu = uLines[i]; roadsU.push(i); }
    dir = [-sa, ca]; perp = [ca, sa];
  } else {
    if (street) streets.push({ axis, val: v, a: u - len / 2, b: u + len / 2 });
    else { const j = nearest(vLines, v); cv = vLines[j]; roadsV.push(j); }
    dir = [ca, sa]; perp = [-sa, ca];
  }
  const [cx, cz] = fromUV(cu, cv);
  villages.push({ cx, cz, dir, perp, len, ...opts });
}
map.villages.forEach(makeVillage);
if (map.peaceful) for (const r of ROADS) streets.push({ axis: r.axis === 'u' ? 'v' : 'u', val: r.at, a: r.a, b: r.b });
for (const [axis, p] of map.roads) {
  const list = axis === 'u' ? roadsU : roadsV, i = nearest(axis === 'u' ? uLines : vLines, p);
  if (!list.includes(i)) list.push(i);
}

export function villageFactor(x, z) {
  let f = 0;
  for (const v of villages) {
    const dx = x - v.cx, dz = z - v.cz;
    const a = Math.abs(dx * v.dir[0] + dz * v.dir[1]);
    const c = Math.abs(dx * v.perp[0] + dz * v.perp[1]);
    f = Math.max(f, (1 - smoothstep(v.len / 2, v.len / 2 + 30, a)) * (1 - smoothstep(45, 70, c)));
  }
  return f;
}

function roadDist(u, v) {
  let d = 1e9;
  for (const i of roadsU) d = Math.min(d, Math.abs(u - uLines[i]));
  for (const j of roadsV) d = Math.min(d, Math.abs(v - vLines[j]));
  for (const s of streets) {
    const [w, t] = s.axis === 'u' ? [u, v] : [v, u];
    d = Math.min(d, Math.hypot(w - s.val, Math.max(0, s.a - t, t - s.b)));
  }
  if (map.peaceful) d = Math.min(d, wayNear(u, v).d - 1, trackGap(u, v)); // - 1 : accotements
  return d;
}
export const roadDistAt = (x, z) => roadDist(...toUV(x, z));

// ---------------------------------------------------------------- Couleurs du sol

const C = (hex) => new THREE.Color(hex);
const COL = {
  grass: C(0x5f6b3c), road: C(0x8a7a62), mud: C(0x4e4336), burnt: C(0x2b2824),
  reed: C(0x56603a), bank: C(0x4a4134), garden: C(0x58673a),
  trench: C(0x3a3027), spoil: C(0x76624a), crater: C(0x3b322a), ejecta: C(0x6a5c4b),
};
for (const [k, hex] of Object.entries(region.colors)) COL[k].set(hex);
// Couches de texture (voir GROUND_LAYERS dans assets.js) :
// 0 herbe, 1 herbe sèche, 2 terre de culture, 3 boue, 4 sol brûlé, 5 gravier
export const LAYERS = 6;
const COL_LAYER = {
  grass: 0, road: 5, mud: 3, burnt: 4, reed: 0, bank: 3, garden: 0,
  trench: 3, spoil: 2, crater: 3, ejecta: 2,
};
// Mélange une couleur et la couche de texture correspondante
function mixL(out, w, key, t) {
  out.lerp(COL[key], t);
  for (let i = 0; i < LAYERS; i++) w[i] *= 1 - t;
  w[COL_LAYER[key]] += t;
}

const FIELDS = [
  { c: C(0xb39d63), rows: true, layer: 1 },  // chaume de blé
  { c: C(0xc2aa68), rows: true, layer: 1 },  // blé mûr
  { c: C(0x5c4938), rows: true, layer: 2 },  // labour
  { c: C(0x5e5832), rows: true, layer: 2 },  // tournesols secs
  { c: C(0x6a7743), rows: false, layer: 0 }, // friche
  { c: C(0x4e6637), rows: true, layer: 0 },  // culture verte
  { c: C(0x8d8352), rows: false, layer: 1 }, // herbes sèches
];
region.fields?.forEach((hex, i) => FIELDS[i].c.set(hex));

export function groundColor(x, z, out, w) {
  const u = x * ca + z * sa, v = -x * sa + z * ca;
  const iu = lineIndex(uLines, u), iv = lineIndex(vLines, v);
  const h = hash2(iu, iv);
  const f = FIELDS[map.fields[Math.floor(h * map.fields.length)]];
  out.copy(f.c);
  w.fill(0);
  w[f.layer] = 1;
  let k = 1 + 0.13 * noise2(x * 0.013, z * 0.013, 3.3) + 0.06 * noise2(x * 0.07, z * 0.07, 7.7);
  if (f.rows) k += 0.05 * Math.sin((h > 0.5 ? u : v) * 0.8); // sillons
  out.multiplyScalar(k);

  const de = Math.min(u - uLines[iu], uLines[iu + 1] - u, v - vLines[iv], vLines[iv + 1] - v);
  if (de < 8) mixL(out, w, 'grass', 1 - smoothstep(4, 8, de));

  const vf = villageFactor(x, z);
  if (vf > 0) mixL(out, w, 'garden', vf * 0.6);

  const far = map.peaceful && Math.max(Math.abs(x), Math.abs(z)) > HALF; // sommets trop espacés pour y peindre une route
  const rd = far ? Infinity : roadDist(u, v);
  if (map.peaceful && Math.hypot(u, v) < FLAT.r0) { // bourg : pelouse, sol nu sous la chaussée, les trottoirs et la place
    mixL(out, w, 'garden', 0.8);
    if (roadGap(u, v) < ROAD_HALF + WALK + 0.6 || onPlaza(u, v) || onApron(u, v)) mixL(out, w, 'road', 1);
  }
  if (rd < 4.5) mixL(out, w, 'road', 1 - smoothstep(2.4, 4.5, rd));

  const rv = riverDist(x, z);
  if (rv < 80) mixL(out, w, 'reed', (1 - smoothstep(25, 80, rv)) * 0.8);
  if (rv < 28) mixL(out, w, 'bank', 1 - smoothstep(14, 28, rv));

  const fd = frontDensity(x, z);
  if (fd > 0.02) {
    const n = noise2(x * 0.012, z * 0.012, 11.1);
    mixL(out, w, 'mud', Math.min(1, fd * (0.65 + 0.5 * n)));
    const b = noise2(x * 0.006, z * 0.006, 21.7);
    if (b > 0.18) mixL(out, w, 'burnt', Math.min(1, (b - 0.18) * 4) * fd * 0.85);
  }
}

// ---------------------------------------------------------------- Tranchées & cratères

export const craters = [];
export const trenchLines = [];

function genFeatures() {
  if (map.peaceful) return;
  const M = PLAY_HALF - 25;

  // Cratères : concentrés autour de la ligne de front
  for (let k = 0; k < 2600; k++) {
    const x = range(-M, M);
    const z = rand() < 0.75 ? frontZ(x) + gauss() * 115 : range(-M, M);
    if (Math.abs(z) > M) continue;
    if (Math.hypot(x - OLD_BASE.x, z - OLD_BASE.z) < OLD_BASE.radius + 20) continue; // (ancienne base)
    const r = 2.2 + Math.pow(rand(), 3) * 7.5;
    craters.push({ x, z, r, depth: r * 0.38 });
  }
  // Bombardement des villages de première ligne
  for (const va of villages) for (let k = 0; k < (va.shells ?? 0); k++) {
    const a = range(-va.len / 2, va.len / 2), c = range(-60, 60);
    const r = 2 + Math.pow(rand(), 2) * 5;
    craters.push({ x: va.cx + va.dir[0] * a + va.perp[0] * c, z: va.cz + va.dir[1] * a + va.perp[1] * c, r, depth: r * 0.38 });
  }

  const ok = (x, z) => Math.abs(z) < M && Math.abs(x) < M && riverDist(x, z) > 45 && villageFactor(x, z) < 0.05;

  // Deux lignes de tranchées en zigzag, de part et d'autre du front
  for (const def of [{ off: TRENCH_OFF, rear: 1, ph: 0.3 }, { off: -145, rear: -1, ph: 2.1 }]) {
    let cur = [];
    let k = 0;
    for (let x = -M; x <= M; x += 10, k++) {
      const z = frontZ(x) + def.off + 9 * Math.sin(x / 41 + def.ph) + (k % 2 ? 3.5 : -3.5);
      if (ok(x, z)) {
        cur.push([x, z]);
        // abri de tir : petite sape vers l'avant
        if (k % 4 === 0) trenchLines.push([[x, z], [x + range(-2, 2), z - def.rear * range(5, 8)]]);
      } else {
        if (cur.length > 1) trenchLines.push(cur);
        cur = [];
      }
    }
    if (cur.length > 1) trenchLines.push(cur);

    // Boyaux de communication vers l'arrière
    for (let x = -700; x <= 700; x += range(140, 220)) {
      let px = x, pz = frontZ(x) + def.off;
      if (!ok(px, pz)) continue;
      const pts = [[px, pz]];
      const len = range(70, 150);
      for (let s = 8; s < len; s += 8) {
        px += range(-3.5, 3.5); pz += def.rear * 8;
        if (!ok(px, pz)) break;
        pts.push([px, pz]);
      }
      if (pts.length > 2) trenchLines.push(pts);
    }
  }

  // Base : pas de cratère dessus, et une sape qui relie la fosse au boyau voisin (à l'ouest)
  for (let k = craters.length - 1; k >= 0; k--) {
    const c = craters[k];
    if (Math.hypot(c.x - BASE.x, c.z - BASE.z) < BASE.radius + c.r * 2.6 + 4) craters.splice(k, 1);
  }
  let best = null, bd = 1e9;
  for (const line of trenchLines) for (const [x, z] of line) {
    const d = Math.hypot(x - BASE.x, z - BASE.z);
    if (d < bd && x < BASE.x) { bd = d; best = [x, z]; }
  }
  if (best && bd < 40) trenchLines.push([best, [best[0] + 2, BASE.z], [BASE.x - BASE.pit - 1, BASE.z]]);
}

// ---------------------------------------------------------------- Construction

const W = SEG + 1;
export const heights = new Float32Array(W * W);
export const colors = new Float32Array(W * W * 3);
export const weights = new Float32Array(W * W * LAYERS); // poids des couches de texture par sommet

// Poids des couches au sommet le plus proche (0 herbe, 1 herbe sèche, 2 terre, 3 boue, 4 brûlé, 5 gravier)
export function groundWeightsAt(x, z, out) {
  const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL);
  if (i < 0 || j < 0 || i > SEG || j > SEG) { out.fill(0); return out; }
  const o = (j * W + i) * LAYERS;
  for (let k = 0; k < LAYERS; k++) out[k] = weights[o + k];
  return out;
}

// ---------------------------------------------------------------- Dégâts permanents

let terrainGeo = null;

// Cratère d'explosion : creuse le terrain (hauteurs + maillage), avec un bourrelet de terre projetée,
// et noircit le sol (couleur + couche de texture « sol brûlé »). Reste visible jusqu'au rechargement.
export function deformCrater(x, z, r, depth) {
  if (!terrainGeo || Math.abs(x) > HALF - r - 4 || Math.abs(z) > HALF - r - 4) return;
  const R = r * 2.2; // zone noircie et bourrelet
  const i0 = Math.max(1, Math.floor((x - R + HALF) / CELL)), i1 = Math.min(SEG - 1, Math.ceil((x + R + HALF) / CELL));
  const j0 = Math.max(1, Math.floor((z - R + HALF) / CELL)), j1 = Math.min(SEG - 1, Math.ceil((z + R + HALF) / CELL));
  const pos = terrainGeo.attributes.position, col = terrainGeo.attributes.color;
  const w0 = terrainGeo.attributes.w0, w1 = terrainGeo.attributes.w1, nrm = terrainGeo.attributes.normal;
  const burnt = COL.burnt ?? new THREE.Color(0x2b2622);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const idx = j * W + i;
      const vx = -HALF + i * CELL, vz = -HALF + j * CELL;
      const d = Math.hypot(vx - x, vz - z) / r;
      if (d > 2.2) continue;
      const n = noise2(vx * 0.9, vz * 0.9, 77) * 0.25;
      // cuvette + bourrelet
      const dh = -depth * Math.max(0, 1 - (d + n) * (d + n)) + depth * 0.35 * Math.exp(-((((d + n) - 1.15) / 0.35) ** 2));
      heights[idx] += dh;
      if (heights[idx] < WATER_Y + 0.05 && heights[idx] - dh >= WATER_Y + 0.05) heights[idx] = WATER_Y + 0.05; // pas de mare
      pos.setY(idx, heights[idx]);
      // noircissement, plus fort au centre, bords irréguliers
      const t = Math.max(0, Math.min(1, (2.0 - d - n * 2) / 1.2));
      if (t > 0) {
        col.setXYZ(idx, col.getX(idx) + (burnt.r - col.getX(idx)) * t, col.getY(idx) + (burnt.g - col.getY(idx)) * t, col.getZ(idx) + (burnt.b - col.getZ(idx)) * t);
        const keep = 1 - t;
        w0.setXYZW(idx, w0.getX(idx) * keep, w0.getY(idx) * keep, w0.getZ(idx) * keep, w0.getW(idx) * keep);
        w1.setXY(idx, w1.getX(idx) * keep + t, w1.getY(idx) * keep);
        for (let k = 0; k < LAYERS; k++) weights[idx * LAYERS + k] *= keep; // pour l'herbe (groundWeightsAt)
        weights[idx * LAYERS + COL_LAYER.burnt] += t;
      }
    }
  }
  // normales recalculées sur la zone (différences centrées)
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const idx = j * W + i;
      const nx = heights[idx - 1] - heights[idx + 1], nz = heights[idx - W] - heights[idx + W];
      const l = Math.hypot(nx, 2 * CELL, nz);
      nrm.setXYZ(idx, nx / l, (2 * CELL) / l, nz / l);
    }
  }
  for (const a of [pos, col, w0, w1, nrm]) {
    a.clearUpdateRanges();
    a.addUpdateRange(j0 * W * a.itemSize, ((j1 - j0) * W + W) * a.itemSize);
    a.needsUpdate = true;
  }
}

export function getHeight(x, z) {
  if (x <= -HALF || x >= HALF || z <= -HALF || z >= HALF) return baseHeight(x, z);
  const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
  const i = Math.min(SEG - 1, Math.floor(fx)), j = Math.min(SEG - 1, Math.floor(fz));
  const tx = fx - i, tz = fz - j;
  const a = j * W + i;
  const h0 = heights[a] + (heights[a + 1] - heights[a]) * tx;
  const h1 = heights[a + W] + (heights[a + W + 1] - heights[a + W]) * tx;
  return h0 + (h1 - h0) * tz;
}

// Hauteur affichée du sol, terrain lointain compris (mailles de 25 m) : pour y poser les routes
export function shownHeight(x, z) {
  if (Math.max(Math.abs(x), Math.abs(z)) <= HALF) return getHeight(x, z);
  const c = (2 * OUTER_HALF) / OUTER_SEG, fx = (x + OUTER_HALF) / c, fz = (z + OUTER_HALF) / c, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  const h = (a, b) => baseHeight((i + a) * c - OUTER_HALF, (j + b) * c - OUTER_HALF), hb = h(0, 1), hd = h(1, 0);
  return tx + tz < 1 ? h(0, 0) * (1 - tx - tz) + hd * tx + hb * tz : h(1, 1) * (tx + tz - 1) + hb * (1 - tx) + hd * (1 - tz);
}

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  const ex = ax + dx * t - px, ez = az + dz * t - pz;
  return Math.sqrt(ex * ex + ez * ez);
}

// Répartit les 6 poids de couche en deux attributs (vec4 + vec2) pour le shader du sol
function setWeightAttributes(geo, weights) {
  const n = weights.length / LAYERS;
  const a = new Float32Array(n * 4), b = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) a[i * 4 + k] = weights[i * LAYERS + k];
    b[i * 2] = weights[i * LAYERS + 4];
    b[i * 2 + 1] = weights[i * LAYERS + 5];
  }
  geo.setAttribute('w0', new THREE.BufferAttribute(a, 4));
  geo.setAttribute('w1', new THREE.BufferAttribute(b, 2));
}

const cellRange = (min, max) => [
  Math.max(0, Math.floor((min + HALF) / CELL)),
  Math.min(SEG, Math.ceil((max + HALF) / CELL)),
];

export function buildTerrain(scene, groundMat) {
  genFeatures();
  const tmp = new THREE.Color();
  const wt = new Float32Array(LAYERS);

  // 1. Relief de base + couleurs
  for (let j = 0; j < W; j++) {
    const z = -HALF + j * CELL;
    for (let i = 0; i < W; i++) {
      const x = -HALF + i * CELL;
      const fade = smoothstep(0, DETAIL_FADE, HALF - Math.max(Math.abs(x), Math.abs(z)));
      const idx = j * W + i;
      heights[idx] = baseHeight(x, z) + detailHeight(x, z) * fade;
      groundColor(x, z, tmp, wt);
      colors[idx * 3] = tmp.r; colors[idx * 3 + 1] = tmp.g; colors[idx * 3 + 2] = tmp.b;
      weights.set(wt, idx * LAYERS);
    }
  }

  const setCol = (idx, key, t) => {
    const c = COL[key];
    const wo = idx * LAYERS;
    for (let i = 0; i < LAYERS; i++) weights[wo + i] *= 1 - t;
    weights[wo + COL_LAYER[key]] += t;
    const o = idx * 3;
    colors[o] += (c.r - colors[o]) * t;
    colors[o + 1] += (c.g - colors[o + 1]) * t;
    colors[o + 2] += (c.b - colors[o + 2]) * t;
  };

  // 1b. Base : terrain aplani autour de la fosse (avant les tranchées, qui restent creusées)
  const baseLevel = baseHeight(BASE.x, BASE.z) + detailHeight(BASE.x, BASE.z);
  {
    const R = BASE.radius;
    const [i0, i1] = cellRange(BASE.x - R, BASE.x + R);
    const [j0, j1] = cellRange(BASE.z - R, BASE.z + R);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(-HALF + i * CELL - BASE.x, -HALF + j * CELL - BASE.z);
        if (d > R) continue;
        const idx = j * W + i;
        heights[idx] += (baseLevel - heights[idx]) * (1 - smoothstep(R * 0.5, R, d));
      }
    }
  }

  // 2. Tranchées : champ de distance puis creusement + parapets
  const tdist = new Float32Array(W * W).fill(1e9);
  for (const line of trenchLines) {
    for (let s = 0; s < line.length - 1; s++) {
      const [ax, az] = line[s], [bx, bz] = line[s + 1];
      const [i0, i1] = cellRange(Math.min(ax, bx) - 6, Math.max(ax, bx) + 6);
      const [j0, j1] = cellRange(Math.min(az, bz) - 6, Math.max(az, bz) + 6);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = segDist(-HALF + i * CELL, -HALF + j * CELL, ax, az, bx, bz);
          const idx = j * W + i;
          if (d < tdist[idx]) tdist[idx] = d;
        }
      }
    }
  }
  for (let idx = 0; idx < W * W; idx++) {
    const d = tdist[idx];
    if (d > 6) continue;
    heights[idx] += -2.3 * (1 - smoothstep(1.0, 1.9, d)) + 0.75 * Math.exp(-(((d - 3) / 1.1) ** 2));
    if (d < 2) setCol(idx, 'trench', 1 - smoothstep(1.4, 2, d));
    else setCol(idx, 'spoil', (1 - smoothstep(2, 5.5, d)) * 0.75);
  }

  // 3. Cratères
  for (const c of craters) {
    const R = c.r * 2.6;
    const [i0, i1] = cellRange(c.x - R, c.x + R);
    const [j0, j1] = cellRange(c.z - R, c.z + R);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = -HALF + i * CELL - c.x, dz = -HALF + j * CELL - c.z;
        const t = Math.sqrt(dx * dx + dz * dz) / c.r;
        if (t > 2.6) continue;
        const idx = j * W + i;
        let dh = c.depth * 0.32 * Math.exp(-(((t - 1.05) / 0.32) ** 2));
        if (t < 1) dh -= c.depth * (1 - t * t);
        heights[idx] += dh;
        if (t < 1.1) setCol(idx, 'crater', 0.85);
        else setCol(idx, 'ejecta', (1 - (t - 1.1) / 1.5) * 0.55);
      }
    }
  }

  // 3b. Base : fosse de décollage au fond plat, creusée dans le terrain aplani (au bourg : herbe foulée autour de la voiture)
  if (map.peaceful) {
    const [i0, i1] = cellRange(BASE.x - 8, BASE.x + 8), [j0, j1] = cellRange(BASE.z - 8, BASE.z + 8);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) setCol(j * W + i, 'road', 0.75 * (1 - smoothstep(2.5, 7, Math.hypot(-HALF + i * CELL - BASE.x, -HALF + j * CELL - BASE.z))));
  } else {
    const P = BASE.pit, R = P + 2.2;
    const [i0, i1] = cellRange(BASE.x - R, BASE.x + R);
    const [j0, j1] = cellRange(BASE.z - R, BASE.z + R);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.max(Math.abs(-HALF + i * CELL - BASE.x), Math.abs(-HALF + j * CELL - BASE.z));
        const idx = j * W + i;
        const floor = baseLevel - BASE.depth;
        heights[idx] = Math.min(heights[idx], floor + BASE.depth * smoothstep(P, R, d));
        if (d < R) setCol(idx, 'trench', 1 - smoothstep(P, R, d));
      }
    }
  }
  BASE.y = baseLevel;

  // 4. Maillage détaillé
  const pos = new Float32Array(W * W * 3);
  const uv = new Float32Array(W * W * 2);
  for (let j = 0; j < W; j++) {
    for (let i = 0; i < W; i++) {
      const idx = j * W + i;
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      pos[idx * 3] = x; pos[idx * 3 + 1] = heights[idx]; pos[idx * 3 + 2] = z;
      uv[idx * 2] = x / 4; uv[idx * 2 + 1] = z / 4;
    }
  }
  const index = new Uint32Array(SEG * SEG * 6);
  // triangles rangés par secteurs, dessinés séparément : ceux qui sont hors champ ne coûtent rien
  const SECT = 80, tiles = [];
  let k = 0;
  for (let j0 = 0; j0 < SEG; j0 += SECT) {
    for (let i0 = 0; i0 < SEG; i0 += SECT) {
      const start = k, box = new THREE.Box3();
      for (let j = j0; j < j0 + SECT; j++) {
        for (let i = i0; i < i0 + SECT; i++) {
          const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
          index[k++] = a; index[k++] = c; index[k++] = b;
          index[k++] = b; index[k++] = c; index[k++] = d;
          box.expandByPoint(new THREE.Vector3(pos[a * 3], heights[a], pos[a * 3 + 2])).expandByPoint(new THREE.Vector3(pos[d * 3], heights[d], pos[d * 3 + 2]));
        }
      }
      tiles.push({ index: index.subarray(start, k), box });
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  setWeightAttributes(geo, weights);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();

  for (const { index: part, box } of tiles) {
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(geo.attributes)) g.setAttribute(name, a); // sommets communs à tous les secteurs
    g.setIndex(new THREE.BufferAttribute(part, 1));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const tile = new THREE.Mesh(g, groundMat);
    tile.receiveShadow = true;
    scene.add(tile);
  }
  terrainGeo = geo;

  // 5. Terrain lointain (jusqu'à l'horizon, sous le brouillard)
  const og = new THREE.PlaneGeometry(OUTER_HALF * 2, OUTER_HALF * 2, OUTER_SEG, OUTER_SEG);
  og.rotateX(-Math.PI / 2);
  const op = og.attributes.position;
  const ouv = og.attributes.uv;
  const ocol = new Float32Array(op.count * 3);
  const ow = new Float32Array(op.count * LAYERS);
  for (let n = 0; n < op.count; n++) {
    const x = op.getX(n), z = op.getZ(n);
    op.setY(n, baseHeight(x, z));
    ouv.setXY(n, x / 4, z / 4);
    groundColor(x, z, tmp, wt);
    ocol[n * 3] = tmp.r; ocol[n * 3 + 1] = tmp.g; ocol[n * 3 + 2] = tmp.b;
    ow.set(wt, n * LAYERS);
  }
  og.computeVertexNormals();
  // on enfonce la partie recouverte par le terrain détaillé (après le calcul des normales)
  for (let n = 0; n < op.count; n++) {
    if (Math.abs(op.getX(n)) < HALF - 1 && Math.abs(op.getZ(n)) < HALF - 1) op.setY(n, op.getY(n) - 30);
  }
  og.setAttribute('color', new THREE.BufferAttribute(ocol, 3));
  setWeightAttributes(og, ow);
  const outer = new THREE.Mesh(og, groundMat);
  outer.receiveShadow = true;
  scene.add(outer);

  // 6. Eau
  scene.add(makeWater(OUTER_HALF * 2));
}
