// Base de lancement des drones, dissimulée à côté d'un boyau, juste derrière la tranchée amie :
// fosse de décollage revêtue de planches, parapet de sacs de sable, abri enterré de l'équipe sous filet
// de camouflage, mât d'antenne bas camouflé, caisses de munitions, véhicule caché plus en arrière.
import * as THREE from 'three';
import { BASE, getHeight } from './terrain.js';
import { hash2 } from '../core/rng.js';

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

export function camoNet(F, cx, cz, W, D, top = 2.6) {
  netTexture ??= makeNetTexture();
  const skirt = 1.4; // retombée au-delà des perches (m)
  const geo = new THREE.PlaneGeometry(W + skirt * 2, D + skirt * 2, 36, 30).rotateX(-Math.PI / 2);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const u = x / W + 0.5, v = z / D + 0.5; // 0..1 entre les perches
    const cu = Math.min(1, Math.max(0, u)), cv = Math.min(1, Math.max(0, v));
    let h = top - 0.32 * (Math.sin(Math.PI * cu) + Math.sin(Math.PI * cv)); // affaissement entre perches
    h += 0.55 * Math.exp(-((x * x) / 4 + (z * z) / 3));                     // perche centrale
    const out = Math.max(Math.max(0, -u, u - 1) * W, Math.max(0, -v, v - 1) * D); // distance hors du cadre
    h -= out * 1.1 + out * out * 0.25;                                          // la jupe retombe
    h += Math.sin(x * 2.1 + z * 0.7) * 0.04 + Math.sin(z * 2.7 - x * 1.3) * 0.035;
    p.setY(i, Math.max(0.12, h));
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
  const { x: bx, z: bz, rot, pit: P, depth } = BASE;
  const c = Math.cos(rot), s = Math.sin(rot);
  const toWorld = (lx, lz) => [bx + lx * c + lz * s, bz - lx * s + lz * c];
  const g = BASE.y;          // niveau du sol autour de la fosse
  const f = g - depth;       // fond de la fosse
  const F = frame(bx, g, bz, rot);
  const EARTH = 0x3d3a2a, PLANK = 0x6e5f4a;

  // --- Plateforme au fond de la fosse : palettes et plateau de planches
  B.use(T.wood);
  for (const [px, pz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) B.box(F, 1.15, 0.14, 1.15, px, -depth + 0.1, pz, 0x7a6a52);
  B.box(F, 2.6, 0.12, 2.6, 0, -depth + 0.36, 0, 0x8a7a60);
  B.use(T.none);
  B.box(F, 0.9, 0.01, 0.12, 0, -depth + 0.425, 0, 0xb8b09a); // marquage en croix (discret)
  B.box(F, 0.12, 0.01, 0.9, 0, -depth + 0.425, 0, 0xb8b09a);
  colliders.platform(bx, bz, rot, 1.3, 1.3, f + PAD_TOP_OFFSET);
  baseInfo.pad.set(bx, f + PAD_TOP_OFFSET, bz);
  baseInfo.yaw = 0; // le drone part face au nord (vers le front)

  // --- Parois de la fosse : planches et piquets, terre tassée derrière (masque la pente du terrain)
  const W = P + 0.1;
  // panneau de planches de longueur L centré en (lx, lz), tourné de ry
  const side = (lx, lz, ry, L) => {
    B.use(T.wood);
    for (let k = 0; k < 6; k++) B.box(F, L, 0.24, 0.06, lx, -depth + 0.14 + k * 0.25, lz, k % 2 ? PLANK : 0x625440, 0, ry, 0);
    for (const t of [-0.45, 0.45]) B.cyl(F, 0.06, depth + 0.4, lx + Math.cos(ry) * t * L, -depth / 2 + 0.15, lz - Math.sin(ry) * t * L, 0x4f4234);
  };
  const G = 1.4; // demi-largeur du passage vers la sape (côté ouest)
  side(0, -W, 0, 2 * W); side(0, W, 0, 2 * W); side(W, 0, Math.PI / 2, 2 * W);
  side(-W, -(G + W) / 2, Math.PI / 2, W - G); side(-W, (G + W) / 2, Math.PI / 2, W - G);
  B.use(T.none);
  // plateaux de terre autour de la fosse, au niveau du sol
  const slab = (lx, lz, sx, sz) => {
    B.box(F, sx, 1.6, sz, lx, -1.0, lz, EARTH); // dessus 20 cm sous le sol : l'herbe du terrain mord sur les bords
    const [wx, wz] = toWorld(lx, lz);
    // on peut s'y poser ; le volume qui arrête les drones venant de la fosse s'arrête 30 cm plus bas,
    // plus que le pas de déplacement (25 cm), pour ne pas être touché avant le sol
    colliders.platform(wx, wz, rot, sx / 2, sz / 2, g - 0.2);
    colliders.box(wx, wz, rot, sx / 2, sz / 2, g - 2, g - 0.5);
  };
  const O = 2.3; // largeur des plateaux (jusqu'à P + 2,2 où le terrain reprend)
  slab(0, -(W + O / 2), 2 * (W + O), O);
  slab(0, W + O / 2, 2 * (W + O), O);
  slab(W + O / 2, 0, O, 2 * W);
  slab(-(W + O / 2), -(G + W) / 2, O, W - G); // côté ouest : ouvert sur la sape
  slab(-(W + O / 2), (G + W) / 2, O, W - G);

  // --- Parapet de sacs de sable sur le bord nord (côté ennemi) et en retour sur les côtés
  let nb = 0;
  const sandbag = (lx, ly, lz, ry, row) => {
    const h1 = hash2(nb, 11), h2 = hash2(nb++, 23);
    const k = 0.92 + h1 * 0.16;
    place(bags, F, lx, ly + row * 0.14, lz, k, 0.9 + h2 * 0.2, k, (h2 - 0.5) * 0.08, ry + (row % 2) * 0.05 + (h1 - 0.5) * 0.25 + (h2 > 0.5 ? Math.PI : 0), (h1 - 0.5) * 0.06);
  };
  const wall = (x0, z0, x1, z1, rows, y0 = 0, collide = true) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 0.58));
    const ry = -Math.atan2(z1 - z0, x1 - x0);
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5 + (r % 2) * 0.5) / n;
        if (t > 1) continue;
        sandbag(x0 + (x1 - x0) * t, y0, z0 + (z1 - z0) * t, ry, r);
      }
    }
    if (!collide) return;
    const [wx, wz] = toWorld((x0 + x1) / 2, (z0 + z1) / 2);
    colliders.box(wx, wz, rot + ry, len / 2, 0.25, g + y0 - 1, g + y0 + rows * 0.15 + 0.1);
  };
  wall(-W - 0.4, -W - 0.45, W + 0.4, -W - 0.45, 3);
  wall(W + 0.45, -W - 0.4, W + 0.45, 0.5, 2);
  wall(-W - 0.45, -W - 0.4, -W - 0.45, -1.2, 2);

  // --- Abri enterré de l'équipe (au sud-ouest) : toit de rondins à ras du sol couvert de terre,
  // entrée côté sape, filet de camouflage bas au-dessus
  const ax = -6.5, az = 4.2;
  B.use(T.wood);
  for (let k = 0; k < 7; k++) B.cyl(F, 0.14, 4.4, ax - 2.1 + k * 0.7, 0.12, az, 0x4f4234, Math.PI / 2, 0, 0);
  B.use(T.none);
  B.box(F, 5.0, 0.35, 4.8, ax, 0.32, az, EARTH);       // couche de terre sur les rondins
  B.box(F, 4.0, 0.2, 3.8, ax, 0.55, az, 0x564733);
  B.box(F, 1.0, 1.6, 0.1, ax + 0.6, -0.8, az - 2.45, 0x141414); // entrée sombre, dans la paroi de la sape
  {
    const [wx, wz] = toWorld(ax, az);
    colliders.box(wx, wz, rot, 2.5, 2.4, g - 2, g + 0.7);
  }
  // filet tendu bas sur des piquets, qui couvre l'abri et le coin matériel
  B.use(T.wood);
  for (const [px, pz] of [[ax - 3.8, az - 2.8], [ax + 3.8, az - 2.8], [ax - 3.8, az + 3.2], [ax + 3.8, az + 3.2]]) {
    B.cyl(F, 0.05, 1.8, px, 0.9, pz, 0x4f4234);
    const [wx, wz] = toWorld(px, pz);
    colliders.cylinder(wx, wz, 0.15, g - 1, g + 1.8);
  }
  objects.push(camoNet(F, ax, az + 0.2, 7.6, 6, 1.75));
  {
    const [wx, wz] = toWorld(ax, az + 0.2);
    colliders.box(wx, wz, rot, 4.4, 3.6, g + 0.8, g + 2.3);
  }

  // --- Caisses de munitions : au fond de la fosse (contre la paroi est, hors de la plateforme) et sous le filet
  const crateList = [[2.4, -1.4, 1.57, 0, -depth], [2.4, -0.45, 1.6, 0, -depth], [2.4, -0.95, 1.54, 1, -depth],
    [-10.0, 2.4, 0.05, 0, 0.0], [-10.0, 2.9, -0.04, 0, 0.0], [-9.95, 2.65, 0.08, 1, 0.0], [-3.2, 7.2, 1.5, 0, 0.0]];
  for (const [lx, lz, ry, lvl, y0] of crateList) {
    place(crates, F, lx, y0 + lvl * CRATE_H, lz, 1, 1, 1, 0, ry, 0);
    const [wx, wz] = toWorld(lx, lz);
    colliders.box(wx, wz, rot + ry, 0.5, 0.22, g + y0 - 1, g + y0 + (lvl + 1) * CRATE_H);
  }
  B.use(T.rust);
  B.box(F, 1.1, 0.7, 0.7, -10.0, 0.35, 5.6, 0x4a3b2a); // groupe électrogène, sous le filet
  B.use(T.none);
  B.box(F, 0.42, 0.28, 0.03, -9.95, CRATE_H * 2 + 0.16, 2.65, 0x15181b, -0.2, 0, 0); // écran de contrôle

  // --- Mât d'antenne bas, enveloppé de lambeaux de filet, au pied de la haie
  const mx = 7.5, mz = 6.5;
  B.use(T.olive);
  B.cyl(F, 0.05, 5.4, mx, 2.7, mz, 0x50553e);
  B.box(F, 0.7, 0.05, 0.05, mx, 5.2, mz, 0x30332a);
  B.use(T.none);
  B.box(F, 0.3, 0.42, 0.05, mx + 0.32, 5.45, mz, 0x5a5e48, 0, 0.4, 0); // antennes panneau peintes
  B.box(F, 0.3, 0.42, 0.05, mx - 0.32, 5.45, mz, 0x5a5e48, 0, -0.4, 0);
  B.cyl(F, 0.02, 0.8, mx, 5.9, mz, 0x111111);
  for (let k = 0; k < 6; k++) { // lambeaux de filet le long du mât
    const a = k * 2.4;
    B.box(F, 0.28, 0.45, 0.03, mx + Math.cos(a) * 0.07, 0.8 + k * 0.7, mz + Math.sin(a) * 0.07, k % 2 ? 0x454a30 : 0x55573a, 0.15, a, 0.1);
  }
  const [awx, awz] = toWorld(mx, mz);
  colliders.cylinder(awx, awz, 0.2, g - 1, g + 6);
  baseInfo.antenna.set(awx, g + 5.6, awz);

  // --- Véhicule de l'équipe, caché sous un filet le long du boyau, 45 m en arrière
  const [tx, tz] = toWorld(-6, 45);
  truck(B, tx, tz, rot + Math.PI / 2 + 0.1, false);
  colliders.box(tx, tz, rot + Math.PI / 2 + 0.1, 3.9, 1.4, getHeight(tx, tz) - 1, getHeight(tx, tz) + 3.2);
  objects.push(camoNet(frame(tx, getHeight(tx, tz), tz, rot + 0.1), 0, 0, 3.4, 7.6, 3.4));
  baseInfo.trees = [[-2, 10, 1.1], [3.5, 11.5, 0.9], [9.5, 9, 1.0], [10.5, 3.5, 0.85], [-12, 9, 1.05], [-14, 2, 0.95],
    [-9, 42, 1.1], [-3, 49, 1.0], [-10, 50, 0.9]].map(([lx, lz, k]) => [...toWorld(lx, lz), k]);
}
