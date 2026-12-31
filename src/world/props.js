// Éléments du décor : arbres, maisons, épaves, poteaux, obstacles antichars.
// Les objets statiques sont fusionnés en un seul maillage (couleurs par sommet)
// pour limiter les appels de rendu ; les arbres utilisent l'instanciation.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  getHeight, villages, uLines, vLines, roadsU, roadsV, fromUV, toUV, frontZ, frontDensity,
  riverDist, riverX, hasRiver, villageFactor, streets, roadDistAt, noise2, WATER_Y, PLAY_HALF,
} from './terrain.js';
import { map } from './maps.js';
import { rand, range, pick, hash2, gauss } from '../core/rng.js';
import { makePropMaterial, setLayer, NO_TEXTURE } from '../render/propMaterial.js';
import { PROP_LAYERS } from '../core/assets.js';
import { Forest } from './trees.js';
import { Colliders } from '../core/collisions.js';
import { buildBase } from './base.js';
import { InstancedLod } from '../render/lod.js';
import { BASE, OLD_BASE } from './terrain.js';
import { baseInfo } from './base.js';
import { FLAT, trackGap, wayNear } from '../town/townPlan.js';
import { buildCarBase } from './carBase.js';
import { buildTown } from '../town/town.js';

// Indices des matériaux texturés (voir PROP_LAYERS dans assets.js)
const T = { plaster: 0, brick: 1, sheet: 2, concrete: 3, wood: 4, olive: 5, rust: 6, bark: 7, iron: 8, clean: 9, none: NO_TEXTURE };
let propTextures = null;
let colliders = null; // volumes de collision (voir collisions.js)

// ---------------------------------------------------------------- Géométries de base

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const ICO = new THREE.IcosahedronGeometry(1, 0);
const ROOF = makeRoof(); // toit à deux pans unitaire : x,z ∈ [-0.5, 0.5], y ∈ [0, 1]

function makeRoof() {
  const p = [];
  const tri = (a, b, c) => p.push(...a, ...b, ...c);
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  const x0 = -0.5, x1 = 0.5, z0 = -0.5, z1 = 0.5;
  quad([x0, 0, z0], [x1, 0, z0], [x1, 1, 0], [x0, 1, 0]); // pan avant
  quad([x0, 0, z1], [x1, 0, z1], [x1, 1, 0], [x0, 1, 0]); // pan arrière
  tri([x0, 0, z0], [x0, 0, z1], [x0, 1, 0]);              // pignons
  tri([x1, 0, z1], [x1, 0, z0], [x1, 1, 0]);
  quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]); // dessous
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

function frame(x, y, z, ry = 0, rx = 0, rz = 0) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(1, 1, 1)
  );
}

class Builder {
  constructor() { this.parts = []; this.layer = T.none; }
  use(layer) { this.layer = layer; return this; }

  add(geo, F, lx, ly, lz, sx, sy, sz, color, rx = 0, ry = 0, rz = 0) {
    _e.set(rx, ry, rz);
    _m.compose(_p.set(lx, ly, lz), _q.setFromEuler(_e), _s.set(sx, sy, sz)).premultiply(F);
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    g.applyMatrix4(_m);
    g.computeVertexNormals();
    const col = color instanceof THREE.Color ? color : _c.set(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    setLayer(g, this.layer);
    this.parts.push(g);
  }
  box(F, w, h, d, lx, ly, lz, color, rx = 0, ry = 0, rz = 0) {
    this.add(BOX, F, lx, ly, lz, w, h, d, color, rx, ry, rz);
  }
  cyl(F, r, h, lx, ly, lz, color, rx = 0, ry = 0, rz = 0, geo = CYL) {
    this.add(geo, F, lx, ly, lz, r, h, r, color, rx, ry, rz);
  }
  build(material = makePropMaterial(propTextures, PROP_LAYERS, { vertexColors: true })) {
    const geo = mergeGeometries(this.parts, false);
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

// ---------------------------------------------------------------- Arbres

const trees = []; // {x, y, z, s, kind, state}

const onWay = (x, z, m) => { const [u, v] = toUV(x, z); return wayNear(u, v).d < m || trackGap(u, v) < m - 2; };
function addTree(x, z, s, kind = 'field', planned = false) {
  if (map.peaceful && !planned && Math.hypot(...toUV(x, z)) < FLAT.r0) return; // bourg : seulement les arbres du plan
  if (map.peaceful && onWay(x, z, 6.5)) return; // la chaussée et le chemin restent libres
  if (Math.abs(x) > 1350 || Math.abs(z) > 1350) return;
  if (riverDist(x, z) < 20) return;
  if (Math.hypot(x - OLD_BASE.x, z - OLD_BASE.z) < OLD_BASE.radius + 4) return; // (ancienne base : garde les tirages)
  const y = getHeight(x, z);
  if (y < WATER_Y + 0.4) return;
  const inner = Math.abs(x) < 780 && Math.abs(z) < 780;
  const fd = frontDensity(x, z) * (inner ? 1 : 0.6);
  const r = rand();
  if (Math.hypot(x - BASE.x, z - BASE.z) < 9) return; // fosse et abri dégagés
  const state = r < fd * 0.75 ? 'broken' : r < fd * 0.95 ? 'dead' : 'ok';
  trees.push({ x, y, z, s, kind, state });
}

function treeRows() {
  const row = (val, a, b, axis, road, seed) => {
    const off = road ? (rand() < 0.5 ? 9 : -9) : 0;
    for (let t = a + 7; t < b - 7; t += range(3.6, 5.4)) {
      if (noise2(t * 0.045, val * 0.013, 2.37) < -0.32) continue; // trouées
      const w = val + off + range(-1.8, 1.8);
      let [x, z] = axis === 'u' ? fromUV(w, t) : fromUV(t, w);
      if (villageFactor(x, z) > 0.2) continue;
      addTree(x, z, range(0.75, 1.2));
      if (rand() < 0.4) {
        const w2 = w + (rand() < 0.5 ? -1 : 1) * range(2.5, 4);
        [x, z] = axis === 'u' ? fromUV(w2, t + range(-1.5, 1.5)) : fromUV(t + range(-1.5, 1.5), w2);
        addTree(x, z, range(0.6, 1));
      }
    }
  };
  // haies le long des lignes de la grille (une haie par segment entre deux intersections)
  for (const [lines, cross, roads, axis] of [[uLines, vLines, roadsU, 'u'], [vLines, uLines, roadsV, 'v']]) {
    for (let i = 0; i < lines.length; i++) {
      if (Math.abs(lines[i]) > 1400) continue;
      const road = roads.includes(i);
      for (let j = 0; j < cross.length - 1; j++) {
        if (cross[j + 1] < -1400 || cross[j] > 1400) continue;
        if (hash2(i * 31 + (axis === 'u' ? 7 : 101), j * 17 + 3) > (road ? 0.55 : 0.7) * map.hedges) continue;
        row(lines[i], cross[j], cross[j + 1], axis, road);
      }
    }
  }
  // saules le long de la rivière
  if (hasRiver) for (let z = -1350; z < 1350; z += range(5, 9)) {
    for (const side of [-1, 1]) {
      if (rand() < 0.55) addTree(riverX(z) + side * range(22, 48), z, range(0.9, 1.4), 'willow');
    }
  }
  // petits bois
  const { woods } = map;
  for (let g = 0; g < woods.n; g++) {
    const cx = range(-woods.spread, woods.spread), cz = range(-woods.spread, woods.spread);
    if (frontDensity(cx, cz) > woods.front || villageFactor(cx, cz) > 0) continue;
    const r = range(...woods.r);
    const n = Math.floor(r * r * woods.density);
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (map.clearRoads && (roadDistAt(x, z) < 6 || villageFactor(x, z) > 0.2)) continue;
      addTree(x, z, range(0.8, 1.3));
    }
  }
}

// Les arbres sur pied sont gérés par Forest (trees.js) ; ici, les troncs brisés par les obus
function buildBrokenTrunks(scene) {
  const broken = trees.filter((t) => t.state === 'broken');
  const geo = new THREE.CylinderGeometry(0.65, 1, 1, 6).translate(0, 0.5, 0);
  setLayer(geo, T.bark);
  const mesh = new THREE.InstancedMesh(geo, makePropMaterial(propTextures, PROP_LAYERS), broken.length);
  const o = new THREE.Object3D();
  const col = new THREE.Color(0x2a2420);
  broken.forEach((t, k) => {
    o.position.set(t.x, t.y - 0.3, t.z);
    o.rotation.set(range(-0.25, 0.25), rand() * 6.28, range(-0.25, 0.25));
    const r = 0.2 * t.s;
    const th = range(1.2, 4.5);
    o.scale.set(r, th + 0.3, r);
    colliders.cylinder(t.x, t.z, r * 1.3, t.y - 1, t.y + th);
    o.updateMatrix();
    mesh.setMatrixAt(k, o.matrix);
    mesh.setColorAt(k, col);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

// ---------------------------------------------------------------- Maisons

const WALLS = [0xe3ddcc, 0xd6d0bb, 0xc4cfd2, 0xdccd9f, 0xbcc6b0, 0xd5c2a8, 0xa9b8c4];
const ROOFS = [0x7b827f, 0x8b8d86, 0x6a4a3c, 0x4c665a, 0x586270, 0x7d6250];
const SOOT = new THREE.Color(0x2a2623);

function windows(B, F, w, d, fl, color) {
  B.use(T.none);
  const n = Math.max(2, Math.floor(w / 2.8));
  for (let k = 0; k < n; k++) {
    const lx = -w / 2 + (k + 0.5) * (w / n);
    for (const sz of [-1, 1]) B.box(F, 1.05, 1.15, 0.12, lx, fl + 1.55, sz * (d / 2 + 0.02), color);
  }
  for (const sx of [-1, 1]) B.box(F, 0.12, 1.15, 1.0, sx * (w / 2 + 0.02), fl + 1.55, 0, color);
}

// Maisons : modèles 3D (models.houses) dessinés en instances. La maison procédurale est encore construite
// « à blanc » pour consommer les mêmes tirages aléatoires (le reste du monde ne change pas).
let houseModels = null;
const housePlaced = new Map(); // gabarit → matrices
function house(B, x, z, rot, state) {
  if (!houseModels) return houseProc(B, x, z, rot, state);
  const dummy = new Builder();
  const r = houseProc(dummy, x, z, rot, state, false);
  const kind = state === 'intact' ? 'intact' : state === 'burnt' ? 'damaged' : 'ruin';
  const list = houseModels[kind];
  const hv = hash2(x * 0.37, z * 0.37);
  const tpl = list[Math.floor(hv * list.length) % list.length];
  const yaw = rot + (hash2(z, x) < 0.5 ? 0 : Math.PI);
  const { x: L, y: H, z: D } = tpl.size;
  // sol : plus haut point sous l'emprise ; soubassement en béton jusqu'au plus bas (pente)
  const c = Math.cos(rot), s = Math.sin(rot);
  let g0 = Infinity, g1 = -Infinity;
  for (const [lx, lz] of [[-L / 2, -D / 2], [L / 2, -D / 2], [-L / 2, D / 2], [L / 2, D / 2], [0, 0]]) {
    const h = getHeight(x + lx * c + lz * s, z - lx * s + lz * c);
    g0 = Math.min(g0, h); g1 = Math.max(g1, h);
  }
  let base = g0 - 0.05;
  if (kind !== 'ruin') {
    base = g1 + 0.05;
    const fh = base - (g0 - 0.6);
    B.use(T.concrete).box(frame(x, 0, z, rot), L * 0.96, fh, D * 0.96, 0, g0 - 0.6 + fh / 2, 0, 0x77746d);
  }
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, base, z);
  if (!housePlaced.has(tpl)) housePlaced.set(tpl, []);
  housePlaced.get(tpl).push(m);
  colliders.box(x, z, rot, L / 2, D / 2, g0 - 1, base + H * (kind === 'ruin' ? 0.6 : 0.95));
  return { fl: base, wh: Math.min(3, H * 0.5) };
}

function buildHouseInstances(scene) {
  const meshes = [];
  for (const [tpl, mats] of housePlaced) {
    tpl.object.traverse((o) => {
      if (!o.isMesh) return;
      const im = new THREE.InstancedMesh(o.geometry, o.material, mats.length);
      mats.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = im.receiveShadow = true;
      im.computeBoundingSphere();
      scene.add(im);
      meshes.push(im);
    });
  }
  return meshes;
}

function houseProc(B, x, z, rot, state, collide = true) {
  const w = range(7, 10), d = range(6, 7.6), wh = range(2.6, 3.1), rh = range(1.8, 2.7);
  const c = Math.cos(rot), s = Math.sin(rot);
  let g0 = Infinity, g1 = -Infinity;
  for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]]) {
    const h = getHeight(x + lx * c + lz * s, z - lx * s + lz * c);
    g0 = Math.min(g0, h); g1 = Math.max(g1, h);
  }
  const F = frame(x, 0, z, rot);
  const fl = g1 + 0.35;
  const fh = fl - (g0 - 0.6);
  B.use(T.concrete).box(F, w + 0.3, fh, d + 0.3, 0, g0 - 0.6 + fh / 2, 0, 0x77746d); // soubassement

  const wall = new THREE.Color(pick(WALLS)).multiplyScalar(range(0.9, 1.05));
  const roof = pick(ROOFS);

  if (state === 'intact') {
    B.use(T.plaster).box(F, w, wh, d, 0, fl + wh / 2, 0, wall);
    B.use(rand() < 0.7 ? T.sheet : T.iron).add(ROOF, F, 0, fl + wh, 0, w + 0.8, rh, d + 0.9, roof);
    windows(B, F, w, d, fl, 0x1c2023);
    B.use(T.brick).box(F, 0.5, 1.3, 0.5, w * 0.22, fl + wh + rh * 0.55, d * 0.12, 0x8a6f5d);
  } else if (state === 'burnt') {
    const soot = wall.clone().lerp(SOOT, 0.62);
    const t = 0.3;
    B.use(T.plaster);
    B.box(F, w, wh, t, 0, fl + wh / 2, -d / 2 + t / 2, soot);
    B.box(F, w, wh, t, 0, fl + wh / 2, d / 2 - t / 2, soot);
    B.box(F, t, wh, d - 2 * t, -w / 2 + t / 2, fl + wh / 2, 0, soot);
    B.box(F, t, wh, d - 2 * t, w / 2 - t / 2, fl + wh / 2, 0, soot);
    if (rand() < 0.6) B.add(ROOF, F, -w / 2 + 0.15, fl + wh, 0, 0.3, rh, d, soot); // pignon resté debout
    windows(B, F, w, d, fl, 0x0e0e0e);
    B.use(T.concrete).box(F, w - 0.7, 0.7, d - 0.7, 0, fl + 0.35, 0, 0x34302b); // gravats calcinés
    B.use(T.wood);
    for (let k = 0; k < 3; k++) {
      B.box(F, 0.16, 0.16, d * range(0.5, 0.9), range(-w / 2 + 1, w / 2 - 1), fl + wh - range(0, 1.4), range(-0.5, 0.5),
        0x231e1a, range(-0.5, 0.5), 0, range(-0.3, 0.3));
    }
  } else {
    // ruine : pans de murs, monticule de gravats, débris
    for (const [L, cx, cz, alongZ] of [[w, 0, -d / 2, false], [w, 0, d / 2, false], [d, -w / 2, 0, true], [d, w / 2, 0, true]]) {
      if (rand() > 0.55) continue;
      B.use(rand() < 0.5 ? T.brick : T.plaster);
      const len = L * range(0.25, 0.75), off = range(-(L - len) / 2, (L - len) / 2), hh = range(0.8, wh);
      if (alongZ) B.box(F, 0.3, hh, len, cx, fl + hh / 2, cz + off, wall);
      else B.box(F, len, hh, 0.3, cx + off, fl + hh / 2, cz, wall);
    }
    B.use(T.brick).add(ICO, F, range(-1, 1), fl - 0.2, range(-1, 1), w * 0.55, range(1, 1.8), d * 0.55,
      wall.clone().lerp(new THREE.Color(0x5e5850), 0.6), 0, rand() * 6, 0);
    for (let k = 0; k < 9; k++) {
      B.use(pick([T.brick, T.concrete, T.plaster, T.wood])).box(F, range(0.3, 1.6), range(0.15, 0.5), range(0.3, 1.2), range(-w * 0.7, w * 0.7), fl + range(0, 0.9),
        range(-d * 0.7, d * 0.7), pick([wall, roof, 0x3a342e, 0x6d665c]), rand() * 0.6, rand() * 6, rand() * 0.6);
    }
    B.use(T.sheet).box(F, w * 0.5, 0.08, d * 0.4, range(-2, 2), fl + 0.7, range(-2, 2), roof, 0.3, rand() * 6, 0.2); // tôle de toit
  }
  const top = state === 'intact' ? fl + wh + rh : state === 'burnt' ? fl + wh + rh * 0.6 : fl + 1.6;
  if (collide) colliders.box(x, z, rot, w / 2 + 0.3, d / 2 + 0.3, g0 - 1, top);
  return { fl, wh };
}

function buildVillages(B, burning, marks) {
  for (const vil of villages) {
    if (vil.houses === false) continue;
    const fires = vil.fires ?? 0;
    const rot = Math.atan2(-vil.dir[1], vil.dir[0]);
    // axe z local de la maison, pour savoir de quel côté est la rue
    const lzx = -vil.dir[1], lzz = vil.dir[0];
    const sideSign = Math.sign(lzx * vil.perp[0] + lzz * vil.perp[1]);
    let burningCount = 0;
    for (let a = -vil.len / 2; a <= vil.len / 2; a += vil.dense ? range(15, 19) : range(20, 28)) {
      for (const side of [-1, 1]) {
        if (rand() < 0.12) continue;
        const off = range(15, 19);
        const x = vil.cx + vil.dir[0] * a + vil.perp[0] * side * off;
        const z = vil.cz + vil.dir[1] * a + vil.perp[1] * side * off;
        if (riverDist(x, z) < 40) continue;
        if (vil.dense && roadDistAt(x, z) < 12) continue; // carrefour
        const fd = frontDensity(x, z);
        const r = rand();
        const state = r < fd * 0.55 ? 'ruin' : r < fd * 0.95 + 0.06 ? 'burnt' : 'intact';
        const { fl, wh } = house(B, x, z, rot, state);
        marks.push({ x, z, type: 'house' });
        if (state === 'burnt' && burningCount < fires && rand() < 0.3) {
          burning.push({ x, y: fl + wh * 0.5, z, scale: 1.1 });
          burningCount++;
        }

        const c = Math.cos(rot), s = Math.sin(rot);
        const toWorld = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
        const streetZ = -side * sideSign; // signe du z local côté rue

        // clôture côté rue
        if (rand() > fd * 0.8) {
          const [fx, fz] = toWorld(0, streetZ * (off - 6));
          const flen = range(14, 20), fy = getHeight(fx, fz);
          B.use(T.wood).box(frame(fx, fy, fz, rot), flen, 1.1, 0.06, 0, 0.5, 0, 0x6b5c49);
          colliders.box(fx, fz, rot, flen / 2, 0.1, fy - 1, fy + 1.1);
        }
        // remise au fond du jardin
        if (rand() < 0.6) {
          const lx = range(-3, 3), lz = -streetZ * range(7.5, 9);
          const [sx, sz] = toWorld(lx, lz);
          const sy = getHeight(sx, sz);
          const S = frame(sx, sy, sz, rot);
          colliders.box(sx, sz, rot, 1.6, 1.4, sy - 1, sy + 2.3);
          B.use(T.wood);
          if (fd > 0.5 && rand() < 0.6) {
            B.box(S, 3, 0.6, 2.5, 0, 0.2, 0, 0x4a3f33, 0.1, 0, 0.15);
          } else {
            B.box(S, 3, 2.2, 2.5, 0, 1.0, 0, 0x6a5a48);
            B.use(T.iron).box(S, 3.4, 0.1, 2.9, 0, 2.15, 0, 0x6f7270, 0.08, 0, 0);
          }
        }
        // arbres fruitiers
        const nt = 1 + Math.floor(rand() * 3);
        for (let k = 0; k < nt; k++) {
          const [tx, tz] = toWorld(range(-9, 9), -streetZ * (vil.dense ? range(12, 15) : range(12, 26)));
          addTree(tx, tz, range(0.8, 1.2), 'fruit');
        }
      }
    }
  }
}

// ---------------------------------------------------------------- Épaves

const CHAR = [0x2a2825, 0x332f2a, 0x3b3a33];
const OLIVE = [0x45482f, 0x4d4f36, 0x3f4430];
const RUST = [0x5a3a28, 0x6b4630];

// localMode : véhicule construit à l'origine (objet indépendant, voir vehicleMesh)
let localMode = false;
function vehicleFrame(x, z, rot) {
  if (localMode) return frame(0, 0, 0, 0);
  return frame(x, getHeight(x, z) - 0.15, z, rot, range(-0.05, 0.05), range(-0.05, 0.05));
}

function turret(B, F, x, y, z, yaw, col) {
  B.add(CYL, F, x, y + 0.35, z, 1.5, 0.7, 1.5, col);
  B.box(F, 0.9, 0.4, 0.9, x - 0.3, y + 0.85, z + 0.4, col);
  B.cyl(F, 0.09, 4.8, x + Math.cos(yaw) * 2.9, y + 0.45, z - Math.sin(yaw) * 2.9, 0x262422, 0, yaw, -Math.PI / 2, CYL6);
}

function tank(B, x, z, rot, burnt) {
  const F = vehicleFrame(x, z, rot);
  B.use(burnt ? T.rust : T.olive);
  const hull = burnt ? pick(CHAR) : pick(OLIVE);
  const dark = 0x1f1e1c;
  for (const sz of [-1, 1]) {
    B.box(F, 6.8, 0.85, 0.65, 0, 0.45, sz * 1.45, dark);
    for (let k = 0; k < 6; k++) B.cyl(F, 0.38, 0.4, -2.6 + k * 1.05, 0.42, sz * 1.5, burnt ? pick(RUST) : dark, Math.PI / 2);
  }
  B.box(F, 6.6, 0.9, 2.3, 0, 0.95, 0, hull);
  B.box(F, 6.9, 0.12, 3.5, 0, 1.4, 0, hull);
  B.box(F, 1.4, 0.5, 3.1, 3.0, 1.0, 0, hull, 0, 0, -0.45);
  const blown = rand() < 0.35; // (tirage conservé : la génération du monde reste identique)
  if (blown && (burnt || !localMode)) {
    // tourelle projetée par l'explosion
    const a = rand() * 6.28, dist = range(4, 10);
    const tx = x + Math.cos(a) * dist, tz = z + Math.sin(a) * dist;
    const F2 = frame(tx, (localMode ? 0 : getHeight(tx, tz)) + 0.5, tz, rand() * 6.28, Math.PI * range(0.65, 1) * (rand() < 0.5 ? 1 : -1), range(-0.3, 0.3));
    turret(B, F2, 0, -0.35, 0, rand() * 6.28, hull);
    B.use(T.none).cyl(F, 1.1, 0.06, -0.4, 1.47, 0, 0x111111);
  } else {
    turret(B, F, -0.4, 1.4, 0, range(-0.8, 0.8), hull);
  }
}

function apc(B, x, z, rot, burnt) {
  const F = vehicleFrame(x, z, rot);
  B.use(burnt ? T.rust : T.olive);
  const col = burnt ? pick(CHAR) : pick(OLIVE);
  B.box(F, 7.2, 1.3, 2.7, 0, 1.45, 0, col);
  B.box(F, 1.6, 0.9, 2.6, 3.4, 1.35, 0, col, 0, 0, -0.6);
  B.box(F, 5, 0.4, 2.3, -0.4, 2.25, 0, col);
  B.cyl(F, 0.5, 0.45, 1.0, 2.65, 0, col);
  B.cyl(F, 0.05, 1.8, 1.9, 2.7, 0, 0x262422, 0, 0, -Math.PI / 2, CYL6);
  for (const sz of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      if (burnt && rand() < 0.5) B.cyl(F, 0.34, 0.3, -2.6 + k * 1.7, 0.45, sz * 1.3, pick(RUST), Math.PI / 2);
      else B.cyl(F, 0.55, 0.42, -2.6 + k * 1.7, 0.55, sz * 1.35, 0x1a1a1a, Math.PI / 2);
    }
  }
}

function truck(B, x, z, rot, burnt) {
  const F = vehicleFrame(x, z, rot);
  B.use(burnt ? T.rust : T.olive);
  const col = burnt ? pick(CHAR) : pick(OLIVE);
  B.box(F, 7.2, 0.3, 1.2, 0, 0.95, 0, 0x1d1c1a);
  B.box(F, 2.0, 1.9, 2.4, 2.4, 1.95, 0, col);
  B.box(F, 1.2, 1.0, 2.2, 3.85, 1.5, 0, col);
  B.box(F, 4.6, 0.15, 2.5, -1.2, 1.25, 0, burnt ? pick(RUST) : col);
  if (!burnt) {
    for (const sz of [-1, 1]) B.box(F, 4.6, 0.7, 0.08, -1.2, 1.65, sz * 1.22, col);
  } else {
    for (let k = 0; k < 4; k++) B.box(F, 0.08, 1.6, 2.5, -3.2 + k * 1.3, 2.1, 0, pick(RUST), 0, 0, range(-0.25, 0.25));
  }
  for (const sz of [-1, 1]) {
    for (const ax of [3.0, -0.6, -2.0]) B.cyl(F, 0.55, 0.4, ax, 0.55, sz * 1.15, burnt ? pick(RUST) : 0x1a1a1a, Math.PI / 2);
  }
}

// Épaves du décor : modèles 3D (épave scannée de T-72B, BTR-80 et Oural calcinés), dessinés en instances.
// Les anciennes fonctions procédurales sont encore appelées « à blanc » : elles consomment les mêmes tirages
// aléatoires, donc le reste du monde (arbres, poteaux…) ne change pas.
function buildWrecks(B, burning, marks, scene, models) {
  const dummy = new Builder();
  const placed = { tank: [], apc: [], truck: [] };
  const spots = [];
  // le long des routes, dans la zone des combats
  const roadSpots = (val, axis, a = -700, b = 700) => {
    const ang = axis === 'u' ? Math.atan2(-Math.cos(0.21), -Math.sin(0.21)) : Math.atan2(-Math.sin(0.21), Math.cos(0.21));
    for (let t = a; t < b; t += range(25, 90)) {
      const w = val + range(-4, 4);
      const [x, z] = axis === 'u' ? fromUV(w, t) : fromUV(t, w);
      if (Math.abs(x) > 720 || Math.abs(z) > 720 || riverDist(x, z) < 30) continue;
      if (rand() < frontDensity(x, z) * 0.5) spots.push({ x, z, rot: ang + range(-0.4, 0.4) + (rand() < 0.5 ? Math.PI : 0) });
    }
  };
  roadsU.forEach((i) => roadSpots(uLines[i], 'u'));
  roadsV.forEach((j) => roadSpots(vLines[j], 'v'));
  streets.forEach((s) => roadSpots(s.val, s.axis, s.a, s.b));
  // dans les champs du no man's land
  for (let k = 0; k < 16; k++) {
    const x = range(-680, 680), z = frontZ(x) + gauss() * 60;
    if (riverDist(x, z) < 40 || villageFactor(x, z) > 0.2) continue;
    spots.push({ x, z, rot: rand() * 6.28 });
  }

  for (const s of spots) {
    const burnt = rand() < 0.75;
    const type = pick(['tank', 'tank', 'apc', 'truck']);
    if (type === 'tank') tank(dummy, s.x, s.z, s.rot, burnt);
    else if (type === 'apc') apc(dummy, s.x, s.z, s.rot, burnt);
    else truck(dummy, s.x, s.z, s.rot, burnt);
    dummy.parts.length = 0;
    placed[type].push(s);
    marks.push({ x: s.x, z: s.z, type: 'wreck' });
    const gy = getHeight(s.x, s.z);
    colliders.box(s.x, s.z, s.rot, 3.7, 1.8, gy - 1, gy + (type === 'truck' ? 3.0 : 2.5));
    if (burnt && burning.length < 8 && rand() < 0.25) {
      burning.push({ x: s.x, y: getHeight(s.x, s.z) + 1.5, z: s.z, scale: 0.8 });
    }
  }

  // instances : posées sur le relief (inclinaison d'après la pente), un peu enfoncées
  const h = (x, z) => { const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return v - Math.floor(v); };
  const templates = { tank: models.wrecks[0].object, apc: models.vehicles.apc.burnt, truck: models.vehicles.truck.burnt };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YZX'), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);
  for (const [type, list] of Object.entries(placed)) {
    if (!list.length) continue;
    const mats = list.map((s) => {
      const c = Math.cos(s.rot), si = Math.sin(s.rot);
      const hf = getHeight(s.x + c * 3, s.z - si * 3), hb = getHeight(s.x - c * 3, s.z + si * 3);
      const hl = getHeight(s.x + si * 1.5, s.z + c * 1.5), hr = getHeight(s.x - si * 1.5, s.z - c * 1.5);
      const cl = (v) => Math.max(-0.2, Math.min(0.2, v));
      E.set(cl(Math.atan2(hr - hl, 3) + (h(s.x, s.z) - 0.5) * 0.08), s.rot, cl(Math.atan2(hf - hb, 6) + (h(s.z, s.x) - 0.5) * 0.08));
      P.set(s.x, Math.min(hf, hb, hl, hr, getHeight(s.x, s.z)) - 0.12, s.z);
      return M.compose(P, Q.setFromEuler(E), S).clone();
    });
    // objets séparés (géométrie partagée) plutôt qu'instances : chaque épave est écartée si elle est hors champ
    for (const m of mats) {
      const o = templates[type].clone();
      o.matrixAutoUpdate = false;
      o.matrix.copy(m);
      o.updateMatrixWorld(true);
      scene.add(o);
    }
  }
}

// Véhicule seul, construit à l'origine, avant vers +x : cibles mobiles ou destructibles (targets.js)
let vehicleMat = null;
export const VEHICLE_SIZE = { tank: [3.6, 1.8, 2.6], apc: [3.8, 1.45, 3.0], truck: [3.7, 1.5, 3.1] }; // demi-longueur, demi-largeur, hauteur
export function vehicleMesh(type, burnt) {
  localMode = true;
  const B = new Builder();
  ({ tank, apc, truck })[type](B, 0, 0, 0, burnt);
  localMode = false;
  vehicleMat ??= makePropMaterial(propTextures, PROP_LAYERS, { vertexColors: true, objectSpace: true });
  return B.build(vehicleMat);
}

// ---------------------------------------------------------------- Poteaux électriques

function buildPoles(B) {
  const line = (val, axis) => {
    const ang = axis === 'u' ? Math.atan2(-Math.cos(0.21), -Math.sin(0.21)) : Math.atan2(-Math.sin(0.21), Math.cos(0.21));
    for (let t = -780; t < 780; t += 42) {
      const [x, z] = axis === 'u' ? fromUV(val + 6.5, t) : fromUV(t, val + 6.5);
      if (Math.abs(x) > 770 || Math.abs(z) > 770 || riverDist(x, z) < 30 || (map.peaceful && onWay(x, z, 5))) continue;
      const fd = frontDensity(x, z);
      if (rand() < fd * 0.35) continue; // poteau arraché
      const tilt = rand() < fd * 0.5 ? range(0.2, 1.45) : range(0, 0.04);
      const F = frame(x, getHeight(x, z) - 0.3, z, ang + range(-0.1, 0.1), tilt * (rand() < 0.5 ? 1 : -1));
      B.use(T.wood).cyl(F, 0.13, 7.5, 0, 3.75, 0, 0x5b4c3d, 0, 0, 0, CYL6);
      if (tilt < 0.1) colliders.cylinder(x, z, 0.2, getHeight(x, z) - 1, getHeight(x, z) + 7.3);
      B.box(F, 0.12, 0.12, 1.6, 0, 7.0, 0, 0x4f4234);
    }
  };
  roadsU.forEach((i) => line(uLines[i], 'u'));
  roadsV.forEach((j) => line(vLines[j], 'v'));
}

// ---------------------------------------------------------------- Dents de dragon

// emprise de la base (fosse, abri, parapets) : aucun obstacle antichar
const inBase = (x, z) => Math.hypot(x - BASE.x, z - BASE.z) < BASE.radius + 2;

function buildTeeth(scene) {
  const pts = [];
  for (const off of [178, -190]) {
    for (let x = -PLAY_HALF + 30; x < PLAY_HALF - 30; x += 2.6) {
      if (hash2(Math.floor((x + 1000) / 70), off) > 0.6) continue;
      const zc = frontZ(x) + off + 6 * Math.sin(x / 53);
      for (let r = 0; r < 2; r++) {
        const xx = x + r * 1.3, zz = zc + r * 2.2;
        if (riverDist(xx, zz) < 40 || villageFactor(xx, zz) > 0.1 || inBase(xx, zz)) continue;
        const ty = getHeight(xx, zz);
        pts.push([xx, ty, zz]);
        colliders.cylinder(xx, zz, 0.7, ty - 1, ty + 1.1);
      }
    }
  }
  const geo = new THREE.ConeGeometry(0.85, 1.25, 4).translate(0, 0.55, 0).toNonIndexed();
  geo.computeVertexNormals(); // faces nettes
  setLayer(geo, T.concrete);
  const mesh = new THREE.InstancedMesh(geo, makePropMaterial(propTextures, PROP_LAYERS), pts.length);
  const o = new THREE.Object3D();
  pts.forEach(([x, y, z], k) => {
    o.position.set(x, y - 0.1, z);
    o.rotation.set(range(-0.08, 0.08), rand() * 6.28, range(-0.08, 0.08));
    o.scale.setScalar(range(0.9, 1.1));
    o.updateMatrix();
    mesh.setMatrixAt(k, o.matrix);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}

// ---------------------------------------------------------------- Point d'entrée

// Hérissons tchèques (modèle 3D) : par petits groupes devant les lignes de dents de dragon,
// placés par hachage (sans rand() : n'altère pas le reste du monde généré)
function buildHedgehogs(scene, model) {
  const mats = [];
  const o = new THREE.Object3D();
  for (const off of [150, -162]) {
    for (let x = -PLAY_HALF + 40; x < PLAY_HALF - 40; x += 3.4) {
      const cell = Math.floor((x + 1000) / 45);
      if (hash2(cell, off + 7) > 0.45) continue;
      const k = Math.round(x / 3.4);
      const j = hash2(k, off), j2 = hash2(k, off + 3);
      const xx = x + (j - 0.5) * 1.5;
      const zz = frontZ(xx) + off + 6 * Math.sin(xx / 53) + (j2 - 0.5) * 3 + (k % 2) * 2.4;
      if (riverDist(xx, zz) < 40 || villageFactor(xx, zz) > 0.1 || inBase(xx, zz)) continue;
      const ty = getHeight(xx, zz);
      o.position.set(xx, ty - 0.05, zz);
      o.rotation.set((j2 - 0.5) * 0.12, j * 6.28, (j - 0.5) * 0.1);
      o.scale.setScalar(0.9 + j2 * 0.25);
      o.updateMatrix();
      mats.push(o.matrix.clone());
      colliders.cylinder(xx, zz, 0.75, ty - 1, ty + 1.5);
    }
  }
  return new InstancedLod(scene, model, mats);
}

export function buildProps(scene, textures, foliage, models) {
  propTextures = textures;
  const burning = [];
  const marks = [];
  colliders = new Colliders();
  const B = new Builder();
  houseModels = models.houses ?? null;
  housePlaced.clear();
  buildVillages(B, burning, marks);
  const town = map.peaceful ? buildTown({ B, Builder, frame, T, colliders, scene, marks, house, addTree, models: models.town, material: (o) => makePropMaterial(propTextures, PROP_LAYERS, { vertexColors: true, ...o }) }) : null;
  const houseMeshes = buildHouseInstances(scene);
  if (!map.peaceful) buildWrecks(B, burning, marks, scene, models);
  buildPoles(B);
  const bags = [], crates = [], objects = [];
  if (map.peaceful) buildCarBase(B, { frame, T, colliders, car: models.car, objects });
  else buildBase(B, { frame, T, colliders, truck, bags, crates, objects });
  scene.add(...objects);
  const lods = map.peaceful ? [] : [new InstancedLod(scene, models.bag, bags), new InstancedLod(scene, models.crate, crates)];
  const staticMesh = B.build();
  scene.add(staticMesh);
  treeRows();
  // quelques arbres autour de la base pour la masquer (après les autres : ne change pas les tirages)
  for (const [x, z, k] of baseInfo.trees ?? []) trees.push({ x, y: getHeight(x, z), z, s: k, kind: 'broad', state: 'ok' });
  if (!map.peaceful) buildBrokenTrunks(scene);
  const forest = new Forest(scene, trees.filter((t) => t.state !== 'broken'), foliage, propTextures, colliders);
  if (!map.peaceful) {
    buildTeeth(scene);
    lods.push(buildHedgehogs(scene, models.hedgehog));
  }
  return { burning, marks, forest, colliders, staticMesh, houseMeshes: town ? [...houseMeshes, ...town] : houseMeshes, lods };
}
