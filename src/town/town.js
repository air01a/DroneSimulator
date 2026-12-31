// Décor du bourg de la mission civile : rues, place, commerces, mobilier. Plan : townPlan.js.
// Mobilier et chaussée fusionnés, bâtiments fusionnés par matériau (townModels.js). Repère local d'un bâtiment : +z = façade.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIELD_ANGLE, HALF, fromUV, shownHeight } from '../world/terrain.js';
import { region } from '../world/region.js';
import { SIGNS, desertBuilding } from './desertTown.js';
import { mergeBuildings } from './townModels.js';
import {
  APRONS, BENCHES, BUILDINGS, FOUNTAIN, HOUSES, LAMPS, LEVEL, MODELS, PLAZA, ROADS, ROAD_HALF, SEATS, TABLES, TREES, WALK, WAYS, WAY_HALF, wayPoint,
} from './townPlan.js';

const YAW = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2 };

export function buildTown({ B, Builder, frame, T, colliders, scene, marks, house, addTree, models, material }) {
  const at = (u, v, yaw = 0, y = LEVEL) => { const [x, z] = fromUV(u, v); return frame(x, y, z, yaw - FIELD_ANGLE); };
  const road = new Builder(), glass = new Builder(), signs = [];

  // ---- Chaussée : léger relief ; le décalage de profondeur évite que le sol la traverse au loin
  const O = at(0, 0);
  const slab = (u0, u1, v0, v1, h, color) => road.box(O, u1 - u0, 0.3, v1 - v0, (u0 + u1) / 2, h - 0.15, (v0 + v1) / 2, color);
  road.use(T.clean);
  const strip = (r, a, b, off, half, h, color) => (r.axis === 'u' ? slab(a, b, r.at + off - half, r.at + off + half, h, color) : slab(r.at + off - half, r.at + off + half, a, b, h, color));
  for (const r of ROADS) {
    strip(r, r.a - (r.main ? 0 : ROAD_HALF), r.b + (r.main ? 0 : ROAD_HALF), 0, ROAD_HALF, r.axis === 'u' ? 0.05 : 0.045, 0x3b3c3e);
    // trottoirs, interrompus aux carrefours
    const cross = ROADS.filter((q) => q.axis !== r.axis).map((q) => q.at).sort((x, y) => x - y);
    for (const side of [-1, 1]) {
      const cuts = cross.filter((c) => { const q = ROADS.find((o) => o.axis !== r.axis && o.at === c); return r.at + side * ROAD_HALF > q.a - 0.1 && r.at + side * ROAD_HALF < q.b + 0.1; });
      let from = r.a;
      for (const c of [...cuts, Infinity]) {
        const to = Math.min(r.b, c - ROAD_HALF);
        if (to - from > 1) strip(r, from, to, side * (ROAD_HALF + WALK / 2), WALK / 2, 0.13, 0x7d7a73);
        from = c + ROAD_HALF;
      }
    }
    // ligne axiale discontinue
    road.use(T.none);
    for (let t = r.a + 3; t < r.b - 3; t += 6) if (cross.every((c) => Math.abs(t + 1.2 - c) > 7)) strip(r, t, t + 2.4, 0.95, 0.06, 0.062, 0xa5a399);
    // passages piétons aux carrefours
    for (const c of cross) {
      const q = ROADS.find((o) => o.axis !== r.axis && o.at === c);
      if (r.at < q.a - 5 || r.at > q.b + 5) continue;
      for (const s of [-1, 1]) for (let k = -3; k <= 3; k++) {
        const a = c + s * (ROAD_HALF + 1.7);
        if (a - 1.2 > r.a && a + 1.2 < r.b) strip(r, a - 1.2, a + 1.2, k * 1.2, 0.3, 0.063, 0xaeaca2);
      }
    }
    road.use(T.clean);
  }
  for (const w of WAYS) countryRoad(road, T, w);
  // place : dalles claires en damier de grands carreaux
  const pu = (PLAZA.u1 - PLAZA.u0) / 16, pv = (PLAZA.v1 - PLAZA.v0) / 12;
  for (let i = 0; i < 16; i++) for (let j = 0; j < 12; j++) {
    const edge = i === 0 || j === 0 || i === 15 || j === 11;
    slab(PLAZA.u0 + i * pu, PLAZA.u0 + (i + 1) * pu + 0.03, PLAZA.v0 + j * pv, PLAZA.v0 + (j + 1) * pv + 0.03, 0.13, // (léger recouvrement : pas de joint noir)
      edge ? 0x5f5a51 : (i + j) % 2 ? 0x857c6c : 0x746c5e);
  }

  for (const [u0, u1, v0, v1] of APRONS) slab(u0, u1, v0, v1, 0.126, 0x7d7a73);

  // ---- Bâtiments : modèles du pack, enseigne en drapeau, volumes de collision
  const placed = BUILDINGS.map((b) => {
    const F = at(b.u, b.v, YAW[b.face]), rot = YAW[b.face] - FIELD_ANGLE, m = MODELS[b.model], z = b.d / 2;
    const solid = (x0, x1, z0, z1, y0, y1) => {
      const p = new THREE.Vector3((x0 + x1) / 2, 0, z + (z0 + z1) / 2).applyMatrix4(F);
      colliders.box(p.x, p.z, rot, (x1 - x0) / 2, (z1 - z0) / 2, LEVEL + y0, LEVEL + y1);
    };
    for (const [x0, x1, z0, z1, h] of m.solids) solid(x0, x1, z0, z1, -1, h);
    if (m.awning) solid(-b.w / 2, b.w / 2, 0, m.awning, 2.75, 3.1);
    if (b.name) {
      const lx = b.model === 'market' ? 7.2 : b.model === 'hall' ? 1.6 : b.w / 2 - 0.35, lz = z + (b.model === 'market' ? -3 : 0), y = m.awning ? 4.5 : 3.9;
      B.use(T.none).box(F, 0.05, 0.05, 2.1, lx, y + 0.34, lz + 1.05, 0x2f3236); B.box(F, 0.06, 0.54, 1.84, lx, y, lz + 1.12, 0x2f3236);
      for (const s of [-1, 1]) signs.push({ F, text: region.arid ? SIGNS[b.name] : b.name, x: lx + s * 0.035, y, z: lz + 1.12, ry: (s * Math.PI) / 2, dark: b.model !== 'hall' });
    }
    if (region.arid) desertBuilding({ B, T, F, b, m, solid });
    const [x, zw] = fromUV(b.u, b.v);
    marks.push({ x, z: zw, type: 'house' });
    // photos sombres (mairie) ou façade toujours à l'ombre (nord) : éclaircies
    return { model: b.model, matrix: F, tint: new THREE.Color(b.tint).multiplyScalar(b.model === 'hall' ? 1.9 : b.face === 'N' ? 1.5 : 1) };
  });
  const walls = region.arid ? [] : mergeBuildings(models, placed);
  for (const h of HOUSES) {
    const [x, z] = fromUV(h.u, h.v);
    house(B, x, z, YAW[h.face] - FIELD_ANGLE, 'intact');
    marks.push({ x, z, type: 'house' });
  }

  // ---- Mobilier
  TABLES.forEach(({ u, v }, i) => {
    const F = at(u, v, 0, LEVEL + 0.13);
    B.use(T.none).cyl(F, 0.42, 0.05, 0, 0.74, 0, 0xe8e4da); B.cyl(F, 0.04, 0.74, 0, 0.37, 0, 0x33363a); B.cyl(F, 0.26, 0.03, 0, 0.02, 0, 0x33363a);
    B.cyl(F, 0.03, 2.5, 0, 1.25, 0, 0xd8d8d0);
    if (i % 2) { // un parasol sur deux : les autres tables restent visibles d'en haut
      const cone = new THREE.ConeGeometry(1, 1, 8);
      B.add(cone, F, 0, 2.55, 0, 1.45, 0.45, 1.45, i % 4 === 1 ? 0xa83232 : 0xe9e4d6);
    }
  });
  for (const { u, v, yaw } of SEATS) {
    const F = at(u, v, yaw, LEVEL + 0.13); // regard vers -z local : dossier en +z
    B.use(T.wood).box(F, 0.44, 0.05, 0.44, 0, 0.45, 0, 0x8a6a48); B.box(F, 0.44, 0.5, 0.05, 0, 0.72, 0.22, 0x8a6a48);
    B.use(T.none);
    for (const a of [-0.19, 0.19]) for (const c of [-0.19, 0.19]) B.box(F, 0.04, 0.45, 0.04, a, 0.22, c, 0x33363a);
  }
  for (const { u, v, yaw } of BENCHES) {
    const F = at(u, v, yaw, LEVEL + 0.13);
    B.use(T.wood).box(F, 1.9, 0.07, 0.5, 0, 0.45, 0, 0x7d5f3f); B.box(F, 1.9, 0.45, 0.06, 0, 0.75, 0.26, 0x7d5f3f, 0.12);
    B.use(T.none);
    for (const s of [-0.8, 0.8]) B.box(F, 0.08, 0.45, 0.45, s, 0.22, 0, 0x2f3236);
  }
  {
    const F = at(FOUNTAIN.u, FOUNTAIN.v), [x, z] = fromUV(FOUNTAIN.u, FOUNTAIN.v), ring = new THREE.CylinderGeometry(1, 1, 1, 20);
    B.use(T.concrete).add(ring, F, 0, 0.35, 0, FOUNTAIN.r, 0.7, FOUNTAIN.r, 0xb7b1a3);
    glass.add(ring, F, 0, 0.71, 0, FOUNTAIN.r - 0.4, 0.04, FOUNTAIN.r - 0.4, 0x4f7480);
    B.cyl(F, 0.4, 2.2, 0, 1.1, 0, 0xb7b1a3); B.add(ring, F, 0, 2.2, 0, 1.2, 0.22, 1.2, 0xb7b1a3);
    colliders.cylinder(x, z, FOUNTAIN.r, LEVEL - 1, LEVEL + 0.8); colliders.cylinder(x, z, 1.2, LEVEL, LEVEL + 2.4);
  }
  for (const { u, v } of LAMPS) {
    const F = at(u, v), [x, z] = fromUV(u, v);
    B.use(T.none).cyl(F, 0.07, 5, 0, 2.5, 0, 0x2f3a36); B.box(F, 0.36, 0.5, 0.36, 0, 5.2, 0, 0xf2ead0); B.box(F, 0.46, 0.08, 0.46, 0, 5.48, 0, 0x2f3a36);
    colliders.cylinder(x, z, 0.12, LEVEL - 1, LEVEL + 5.5);
  }
  for (const [u, v] of TREES) { const [x, z] = fromUV(u, v); addTree(x, z, 0.75, region.arid ? 'palm' : 'fruit', true); }

  // ---- Maillages
  const pave = road.build(material({ polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -16 }));
  pave.castShadow = false;
  const panes = glass.build(material({ roughness: 0.14, metalness: 0.35 }));
  scene.add(pave, panes, signMesh(signs), ...walls);
  return [pave, panes, ...walls];
}

// Route de campagne : ruban posé sur le relief, de la largeur de la rue à celle d'une petite route, jusqu'au bout du terrain
const IDENTITY = new THREE.Matrix4();
function countryRoad(B, T, w) {
  const far = (s) => { const [x, z] = fromUV(...wayPoint(w, s)); return Math.max(Math.abs(x), Math.abs(z)); };
  // point à `side` mètres de l'axe, perpendiculairement à la route
  const at = (s, side, lift) => {
    const [x0, z0] = fromUV(...wayPoint(w, s - 0.5)), [x1, z1] = fromUV(...wayPoint(w, s + 0.5)), l = Math.hypot(x1 - x0, z1 - z0);
    const x = (x0 + x1) / 2 - ((z1 - z0) / l) * side, z = (z0 + z1) / 2 + ((x1 - x0) / l) * side;
    return [x, shownHeight(x, z) + lift + (far(s) > HALF ? 0.15 : 0), z];
  };
  const add = (rows, color) => {
    const p = [];
    for (let i = 1; i < rows.length; i++) for (let k = 1; k < rows[i].length; k++) {
      const a = rows[i - 1][k - 1], b = rows[i][k - 1], c = rows[i][k], d = rows[i - 1][k];
      p.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    B.add(g, IDENTITY, 0, 0, 0, 1, 1, 1, color);
  };
  const rows = [];
  for (let s = 0; far(s) < 3180; s += far(s) < HALF ? 2.5 : 6) {
    const half = ROAD_HALF + (WAY_HALF - ROAD_HALF) * Math.min(1, s / 30);
    rows.push([-1, -0.5, 0, 0.5, 1].map((k) => at(s, k * half, 0.06)));
  }
  B.use(T.clean); add(rows, 0x3b3c3e);
  B.use(T.none);
  for (let s = 5; far(s) < HALF; s += 9) add([0, 1.5, 3].map((t) => [at(s + t, -0.06, 0.075), at(s + t, 0.06, 0.075)]), 0xa5a399);
  B.use(T.clean);
}

// Enseignes : une seule texture, une case par texte
function signMesh(signs) {
  const W = 384, H = 104, cv = document.createElement('canvas');
  cv.width = W; cv.height = H * signs.length;
  const g = cv.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const geos = signs.map((s, i) => {
    g.fillStyle = s.dark ? '#25332c' : '#e9e2cf'; g.fillRect(0, i * H, W, H);
    g.fillStyle = s.dark ? '#f3e7c4' : '#3a3a34'; g.font = '700 56px Georgia, "Noto Naskh Arabic", "Geeza Pro", "Segoe UI", serif';
    g.fillText(s.text, W / 2, (i + 0.54) * H, W * 0.92);
    const p = new THREE.PlaneGeometry(1.8, 0.49), uv = p.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / signs.length);
    return p.applyMatrix4(new THREE.Matrix4().makeRotationY(s.ry).setPosition(s.x, s.y, s.z).premultiply(s.F));
  });
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map, roughness: 0.8 }));
  mesh.receiveShadow = true;
  return mesh;
}
