// Base de lancement des drones : plateforme de décollage, abri en sacs de sable sous filet
// de camouflage, mât d'antenne de la liaison vidéo, caisses, groupe électrogène, véhicule.
import * as THREE from 'three';
import { BASE, getHeight } from './terrain.js';
import { hash2 } from './rng.js';

// matrice monde d'un objet placé dans le repère F de la base (même convention que Builder.add)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function place(list, F, lx, ly, lz, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  _m.compose(new THREE.Vector3(lx, ly, lz), _q.setFromEuler(_e.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)).premultiply(F);
  list.push(_m.clone());
}

export const CRATE_H = 0.40; // hauteur de la caisse de munitions (voir models.js)
export const PAD_TOP_OFFSET = 0.42; // hauteur du dessus de la plateforme au-dessus du sol aplani

// Position de l'antenne (origine du signal) et de la plateforme, en coordonnées monde
export const baseInfo = { pad: new THREE.Vector3(), antenna: new THREE.Vector3(), yaw: 0 };

// ---- Filet de camouflage : toile ajourée (texture générée) tendue sur 4 perches et une perche centrale,
// qui s'affaisse entre les appuis et retombe en jupe sur les côtés
let netTexture = null;
function makeNetTexture() {
  const N = 512, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const ctx = cv.getContext('2d');
  let seed = 7;
  const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // mailles du filet
  ctx.strokeStyle = 'rgba(40,40,30,1)';
  ctx.lineWidth = 1.5;
  for (let k = 0; k <= N; k += 21) {
    ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k, N); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(N, k); ctx.stroke();
  }
  // lanières découpées en forme de feuilles, couleurs « woodland » délavées
  const cols = ['#454a30', '#55573a', '#625b40', '#383e2a', '#4e4f35', '#6e6347', '#5a4e38'];
  for (let i = 0; i < 3200; i++) {
    const x = R() * N, y = R() * N, len = 14 + R() * 30, w = 6 + R() * 10, a = R() * Math.PI;
    ctx.fillStyle = cols[Math.floor(R() * cols.length)];
    for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) { // motif raccordable
      ctx.save();
      ctx.translate(x + ox, y + oy); ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-len / 2, 0);
      ctx.lineTo(-len / 4, -w / 2); ctx.lineTo(0, -w * 0.3); ctx.lineTo(len / 4, -w / 2);
      ctx.lineTo(len / 2, 0);
      ctx.lineTo(len / 4, w / 2); ctx.lineTo(0, w * 0.3); ctx.lineTo(-len / 4, w / 2);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function camoNet(F, cx, cz, W, D) {
  netTexture ??= makeNetTexture();
  const skirt = 1.4; // retombée au-delà des perches (m)
  const geo = new THREE.PlaneGeometry(W + skirt * 2, D + skirt * 2, 36, 30).rotateX(-Math.PI / 2);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const u = x / W + 0.5, v = z / D + 0.5; // 0..1 entre les perches
    const cu = Math.min(1, Math.max(0, u)), cv = Math.min(1, Math.max(0, v));
    let h = 2.6 - 0.32 * (Math.sin(Math.PI * cu) + Math.sin(Math.PI * cv)); // affaissement entre perches
    h += 0.55 * Math.exp(-((x * x) / 4 + (z * z) / 3));                     // perche centrale
    const out = Math.max(Math.max(0, -u, u - 1) * W, Math.max(0, -v, v - 1) * D); // distance hors du cadre
    h -= out * 1.1 + out * out * 0.25;                                          // la jupe retombe
    h += Math.sin(x * 2.1 + z * 0.7) * 0.04 + Math.sin(z * 2.7 - x * 1.3) * 0.035;
    p.setY(i, Math.max(0.15, h));
    uv.setXY(i, x / 3.2, z / 3.2);
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    map: netTexture, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.applyMatrix4(new THREE.Matrix4().makeTranslation(cx, 0, cz).premultiply(F));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.noAO = true;
  return mesh;
}

// bags, crates : listes de matrices remplies ici, dessinées en instances des modèles 3D (voir models.js)
export function buildBase(B, { frame, T, colliders, truck, bags, crates, objects }) {
  const { x: bx, z: bz, rot } = BASE;
  const c = Math.cos(rot), s = Math.sin(rot);
  const toWorld = (lx, lz) => [bx + lx * c + lz * s, bz - lx * s + lz * c];
  const g = getHeight(bx, bz);
  const F = frame(bx, g, bz, rot);

  // --- Plateforme : palettes et plateau de planches
  B.use(T.wood);
  for (const [px, pz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) B.box(F, 1.15, 0.14, 1.15, px, 0.1, pz, 0x8a7a62);
  B.box(F, 2.6, 0.12, 2.6, 0, 0.36, 0, 0x9a8a70);
  B.use(T.none);
  B.box(F, 0.9, 0.01, 0.12, 0, 0.425, 0, 0xd8d0b8); // marquage en croix
  B.box(F, 0.12, 0.01, 0.9, 0, 0.425, 0, 0xd8d0b8);
  colliders.platform(bx, bz, rot, 1.3, 1.3, g + PAD_TOP_OFFSET);
  baseInfo.pad.set(bx, g + PAD_TOP_OFFSET, bz);
  // le drone part face au nord (vers le front)
  baseInfo.yaw = 0;

  // --- Muret de sacs de sable en U autour de la plateforme (ouvert vers le nord)
  let nb = 0;
  const sandbag = (lx, lz, ry, row) => {
    const h1 = hash2(nb, 11), h2 = hash2(nb++, 23);
    const k = 0.92 + h1 * 0.16;
    place(bags, F, lx, row * 0.14, lz, k, 0.9 + h2 * 0.2, k, (h2 - 0.5) * 0.08, ry + (row % 2) * 0.05 + (h1 - 0.5) * 0.25 + (h2 > 0.5 ? Math.PI : 0), (h1 - 0.5) * 0.06);
  };
  const wall = (x0, z0, x1, z1, rows) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 0.58)); // sacs un peu serrés
    const ry = -Math.atan2(z1 - z0, x1 - x0);
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5 + (r % 2) * 0.5) / n;
        if (t > 1) continue;
        sandbag(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, ry, r);
      }
    }
    const [wx, wz] = toWorld((x0 + x1) / 2, (z0 + z1) / 2);
    colliders.box(wx, wz, rot + ry, len / 2, 0.25, g - 1, g + rows * 0.15 + 0.1);
  };
  wall(-3, 3, 3, 3, 5);
  wall(-3, -1.5, -3, 3, 5);
  wall(3, -1.5, 3, 3, 5);

  // --- Abri enterré : sacs de sable, toit de rondins, filet de camouflage
  const ax = -8, az = 4;
  wall(ax - 3, az - 2, ax + 3, az - 2, 6);
  wall(ax - 3, az + 2, ax + 3, az + 2, 6);
  wall(ax + 3, az - 2, ax + 3, az + 2, 6);
  B.use(T.wood);
  for (let k = 0; k < 9; k++) B.cyl(F, 0.13, 6.6, ax - 3 + k * 0.7 + 0.2, 1.0, az, 0x5a4b3a, Math.PI / 2, 0, 0);
  B.use(T.none);
  B.box(F, 1.2, 1.6, 0.1, ax - 3.05, 0.8, az, 0x161616); // entrée sombre
  // filet tendu sur perches, au-dessus de l'abri et du coin matériel
  B.use(T.wood);
  B.cyl(F, 0.05, 2.5, ax, 1.25, az, 0x4f4234); // perche centrale (traverse le toit de l'abri)
  for (const [px, pz] of [[ax - 5, az - 4], [ax + 5, az - 4], [ax - 5, az + 4], [ax + 5, az + 4]]) {
    B.cyl(F, 0.05, 2.6, px, 1.3, pz, 0x4f4234);
    const [wx, wz] = toWorld(px, pz);
    colliders.cylinder(wx, wz, 0.15, g - 1, g + 2.7);
  }
  objects.push(camoNet(F, ax, az, 10, 8));
  {
    const [wx, wz] = toWorld(ax, az);
    colliders.box(wx, wz, rot, 5.2, 4.2, g + 1.0, g + 2.7);
    colliders.box(wx, wz, rot, 3.2, 2.2, g - 1, g + 1.2);
  }

  // --- Caisses, batteries, groupe électrogène, table de pilotage
  // caisses de munitions (modèle de 0,95 m de long) : [x, z, rotation, étage]
  const crateList = [[-5.5, -1.6, 0, 0], [-5.5, -1.1, 0.04, 0], [-5.5, -0.6, -0.03, 0], [-5.5, -1.35, 0.1, 1], [-5.45, -0.85, -0.06, 1],
    [-6.7, -1.1, 1.57, 0], [-7.2, -1.15, 1.62, 0], [-6.95, -1.1, 1.5, 1], [3.9, -2.2, 0.5, 0]];
  for (const [lx, lz, ry, lvl] of crateList) {
    place(crates, F, lx, lvl * CRATE_H, lz, 1, 1, 1, 0, ry, 0);
    const [wx, wz] = toWorld(lx, lz);
    colliders.box(wx, wz, rot + ry, 0.5, 0.22, g - 1, g + (lvl + 1) * CRATE_H);
  }
  B.use(T.rust);
  B.box(F, 1.3, 0.8, 0.8, -10.5, 0.4, -1.2, 0x7a3b2a); // groupe électrogène
  B.cyl(F, 0.1, 0.4, -10.0, 0.95, -1.2, 0x222222);
  B.use(T.wood);
  B.box(F, 1.6, 0.06, 0.8, -6.5, 0.9, 4.2, 0x7a6a52); // table sous le filet
  for (const [lx, lz] of [[-7.2, 3.9], [-5.8, 3.9], [-7.2, 4.5], [-5.8, 4.5]]) B.box(F, 0.06, 0.88, 0.06, lx, 0.44, lz, 0x5a4b3a);
  B.use(T.none);
  B.box(F, 0.42, 0.03, 0.3, -6.6, 0.95, 4.2, 0x202326); // écrans / radiocommande
  B.box(F, 0.42, 0.28, 0.03, -6.6, 1.1, 4.06, 0x15181b, -0.2, 0, 0);
  {
    const [wx, wz] = toWorld(-10.5, -1.2);
    colliders.box(wx, wz, rot, 0.7, 0.45, g - 1, g + 1.2);
  }

  // --- Mât d'antenne (origine de la liaison vidéo)
  const mx = 6, mz = 5;
  B.use(T.olive);
  B.cyl(F, 0.06, 9, mx, 4.5, mz, 0x50553e);
  B.box(F, 0.9, 0.05, 0.05, mx, 8.6, mz, 0x30332a);
  B.use(T.none);
  B.box(F, 0.35, 0.5, 0.06, mx + 0.4, 8.9, mz, 0xd0d0c8, 0, 0.4, 0); // antennes panneau
  B.box(F, 0.35, 0.5, 0.06, mx - 0.4, 8.9, mz, 0xd0d0c8, 0, -0.4, 0);
  B.cyl(F, 0.02, 1.0, mx, 9.5, mz, 0x111111);
  for (const a of [0, 2.1, 4.2]) { // haubans
    const hx = Math.cos(a) * 3.5, hz = Math.sin(a) * 3.5;
    const len = Math.hypot(3.5, 7);
    B.cyl(F, 0.01, len, mx + hx / 2, 3.5, mz + hz / 2, 0x222222, 0, -a, Math.atan2(3.5, 7));
  }
  const [awx, awz] = toWorld(mx, mz);
  colliders.cylinder(awx, awz, 0.2, g - 1, g + 10);
  baseInfo.antenna.set(awx, g + 9.3, awz);

  // --- Véhicule de l'équipe, garé sous les arbres
  const [tx, tz] = toWorld(-14, -7);
  truck(B, tx, tz, rot + 0.3, false);
  colliders.box(tx, tz, rot + 0.3, 3.9, 1.4, g - 1, g + 3.2);
}
