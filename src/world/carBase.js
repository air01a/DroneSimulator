// Point de départ de la mission civile : une voiture garée au bout d'un chemin, à l'écart des routes. À l'arrière,
// tapis de décollage pliable, table de camping, caisses de transport et petit mât d'antenne. Remplace base.js sur la carte du bourg.
import * as THREE from 'three';
import { baseInfo } from './base.js';
import { BASE, getHeight } from './terrain.js';
import { CAR } from '../town/townPlan.js';
import { HEAT, makeHeat, ownHeat } from '../render/sensors.js';

const MAT = 0.04; // épaisseur du tapis

export function buildCarBase(B, { frame, T, colliders, car, objects }) {
  const { x: bx, z: bz, y: g } = BASE, F = frame(bx, g, bz);
  const solid = (lx, lz, ry, hx, hz, h) => colliders.box(bx + lx, bz + lz, ry, hx, hz, g - 1, g + h);

  // --- Tapis de décollage, l'axe avant et arrière reste dégagé
  const disc = new THREE.CylinderGeometry(1, 1, 1, 28);
  B.use(T.none).add(disc, F, 0, MAT / 2, 0, 1.35, MAT, 1.35, 0x23262a);
  B.add(disc, F, 0, MAT / 2 + 0.004, 0, 1.2, MAT, 1.2, 0xb8571c);
  B.add(disc, F, 0, MAT / 2 + 0.008, 0, 0.62, MAT, 0.62, 0x23262a);
  for (const s of [-1, 1]) B.box(F, 0.09, 0.01, 0.62, s * 0.2, MAT + 0.008, 0, 0xe6e2d8);
  B.box(F, 0.4, 0.01, 0.09, 0, MAT + 0.008, 0, 0xe6e2d8);
  colliders.platform(bx, bz, 0, 1.35, 1.35, g + MAT);
  baseInfo.pad.set(bx, g + MAT, bz);
  baseInfo.yaw = 0; // face au bourg, au nord

  // --- Voiture, arrivée par le chemin
  const cx = -5.6, cz = 3.4, rot = 0.22, mesh = car.clone();
  ownHeat(mesh, makeHeat(HEAT.parked));
  mesh.position.set(bx + cx, getHeight(bx + cx, bz + cz), bz + cz); mesh.rotation.y = rot;
  objects.push(mesh);
  solid(cx, cz, rot, CAR.l / 2, CAR.w / 2, CAR.h);

  // --- Table de camping : ordinateur, écran de retour vidéo ; deux chaises pliantes
  const tx = 3.7, tz = 3.3, metal = 0x8d9195;
  B.use(T.none).box(F, 1.3, 0.03, 0.65, tx, 0.7, tz, 0xb9bcbc);
  for (const a of [-0.58, 0.58]) for (const s of [-1, 1]) B.box(F, 0.03, 0.8, 0.03, tx + a, 0.36, tz, metal, s * 0.6);
  B.box(F, 0.36, 0.02, 0.25, tx - 0.25, 0.725, tz, 0x2b2e32); B.box(F, 0.36, 0.24, 0.015, tx - 0.25, 0.84, tz - 0.15, 0x15181b, -0.25);
  B.box(F, 0.24, 0.17, 0.03, tx + 0.35, 0.81, tz - 0.05, 0x15181b, -0.3); B.box(F, 0.19, 0.05, 0.13, tx + 0.32, 0.74, tz + 0.18, 0x3a3d40);
  solid(tx, tz, 0, 0.65, 0.33, 0.95);
  for (const [lx, lz, ry] of [[tx - 0.4, tz + 0.85, 0.15], [tx + 0.6, tz + 0.95, -0.3]]) {
    const C = frame(bx + lx, g, bz + lz, ry), cloth = 0x3f5a6b;
    B.box(C, 0.5, 0.03, 0.42, 0, 0.42, 0, cloth); B.box(C, 0.5, 0.45, 0.03, 0, 0.68, 0.24, cloth, 0.2);
    for (const s of [-0.25, 0.25]) for (const a of [-1, 1]) B.box(C, 0.025, 0.58, 0.025, s, 0.22, 0, metal, a * 0.75);
    solid(lx, lz, ry, 0.25, 0.25, 0.9);
  }

  // --- Caisses de transport des drones, glacière
  for (const [lx, lz, ry, y, w, h, d, c] of [[3.3, 0.7, 0.2, 0, 0.8, 0.32, 0.55, 0x202326], [3.35, 0.72, 0.05, 0.32, 0.8, 0.32, 0.55, 0x2a2d2f],
    [4.35, 0.95, -0.3, 0, 0.62, 0.26, 0.45, 0x202326], [5.2, 3.5, 0.4, 0, 0.5, 0.34, 0.32, 0x2f5f88]]) {
    B.box(F, w, h, d, lx, y + h / 2, lz, c, 0, ry); B.box(F, w + 0.02, 0.025, d + 0.02, lx, y + h * 0.7, lz, 0x101214, 0, ry);
    solid(lx, lz, ry, w / 2, d / 2, y + h);
  }

  // --- Mât télescopique sur trépied, antenne plate tournée vers le bourg
  const mx = -9.2, mz = 1;
  B.cyl(F, 0.03, 2.6, mx, 1.3, mz, metal); B.cyl(F, 0.02, 2.8, mx, 3.9, mz, metal);
  for (let k = 0; k < 3; k++) { const a = k * 2.094; B.cyl(F, 0.015, 1.25, mx + Math.sin(a) * 0.36, 0.5, mz + Math.cos(a) * 0.36, metal, -Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62); }
  B.box(F, 0.26, 0.26, 0.04, mx, 5.2, mz - 0.05, 0xe2e2dc); B.cyl(F, 0.012, 0.6, mx, 5.6, mz, 0x15181b);
  colliders.cylinder(bx + mx, bz + mz, 0.12, g - 1, g + 5.8);
  baseInfo.antenna.set(bx + mx, g + 5.4, bz + mz);

  // quelques arbres en lisière, sur les côtés et derrière : le ciel reste libre au-dessus du tapis et vers le bourg
  baseInfo.trees = [[-9, 9, 1.05], [-3.5, 12.5, 0.95], [3, 13.5, 1.1], [9.5, 10.5, 1], [13, 5, 0.9], [15, 13, 1.1], [-15, 14, 1], [-1, 20, 1.15]].map(([lx, lz, k]) => [bx + lx, bz + lz, k]);
}
