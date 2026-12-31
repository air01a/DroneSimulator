// Vêtements ajoutés aux habitants (région Moyen-Orient) : robes, gilets, jupes, coiffes. Chaque pièce est taillée sur les points
// du modèle, puis reçoit le squelette comme le reste du corps (peopleRig.js). Repère : pieds sur y = 0, avant vers -z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const RINGS = 48;              // secteurs autour du corps
const ARM_X = 0.235;           // au-delà, les points de la poitrine sont ceux des bras

// Contour du corps : rayon par secteur à la hauteur y, autour de l'axe (0, cz), bras exclus
function outline(pts, y, band, cz, maxX) {
  const r = new Float32Array(RINGS);
  for (const p of pts) {
    if (Math.abs(p.y - y) > band || Math.abs(p.x) > maxX) continue;
    const i = Math.round(((Math.atan2(p.x, -(p.z - cz)) / (2 * Math.PI)) + 1) * RINGS) % RINGS;
    r[i] = Math.max(r[i], Math.hypot(p.x, p.z - cz));
  }
  // secteurs vides : prolongés depuis leurs voisins ; puis lissage, sans jamais rentrer dans le corps
  for (let k = 0; k < RINGS / 2; k++) { const c = r.slice(); for (let i = 0; i < RINGS; i++) if (!c[i]) r[i] = Math.max(c[(i + 1) % RINGS], c[(i + RINGS - 1) % RINGS]) * 0.97; }
  for (let k = 0; k < 3; k++) { const s = r.slice(); for (let i = 0; i < RINGS; i++) r[i] = Math.max(s[i], (s[(i + 1) % RINGS] + s[i] + s[(i + RINGS - 1) % RINGS]) / 3); }
  return r;
}

// Surface en anneaux : rows = [{ y, r: rayons, z: centre }] ; open(i, k) : secteur i de la bande k laissé vide
function skinOf(rows, open = () => false) {
  const pos = [], uv = [], at = (row, i) => { const a = (i / RINGS) * 2 * Math.PI, r = row.r[i % RINGS]; return [Math.sin(a) * r, row.y, row.z - Math.cos(a) * r]; };
  for (let k = 1; k < rows.length; k++) for (let i = 0; i < RINGS; i++) {
    if (open(i, k - 1)) continue;
    const q = [[k - 1, i], [k, i], [k, i + 1], [k - 1, i + 1]];
    for (const j of [0, 1, 2, 0, 2, 3]) { const [a, b] = q[j]; pos.push(...at(rows[a], b)); uv.push(b / RINGS, rows[a].y); }
  }
  return finish(pos, uv);
}
function finish(pos, uv) {
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  // normales adoucies entre facettes voisines
  const n = g.attributes.normal, p = g.attributes.position, sum = new Map(), key = (i) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  for (let i = 0; i < p.count; i++) { const k = key(i), s = sum.get(k) ?? sum.set(k, new THREE.Vector3()).get(k); s.x += n.getX(i); s.y += n.getY(i); s.z += n.getZ(i); }
  for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)), l = s.length() || 1; n.setXYZ(i, s.x / l, s.y / l, s.z / l); }
  g.computeBoundingBox();
  return g;
}

const cloth = (color, map = null) => new THREE.MeshStandardMaterial({ color, map, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
// tissu à carreaux
function checks(hex) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#ece8de'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = `#${hex.toString(16).padStart(6, '0')}`;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) g.fillRect(i * 16 + 1, j * 16 + 1, 14, 14); else g.fillRect(i * 16 + 6, j * 16 + 6, 4, 4);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 9); t.anisotropy = 4;
  return t;
}
const fabric = (s) => (s.check !== undefined ? cloth(0xffffff, checks(s.check)) : cloth(s.plain));

export function dress(wear, pts, joint) {
  const out = [], add = (geometry, material) => out.push({ geometry, material });
  const spine = joint('Spine2'), chestZ = spine.z, shoulderY = joint('LeftArm').y;
  const grow = (r, m) => Array.from(r, (x) => x + m);
  // corps habillé de y0 à y1 : épouse le modèle, à `m` mètres ; sous les hanches, tombe droit en s'évasant
  const body = (y0, y1, m, flare = 0) => {
    const rows = [], hipY = 0.95, N = Math.ceil((y1 - y0) / 0.06);
    let hang = null;
    for (let k = N; k >= 0; k--) {
      const y = y0 + ((y1 - y0) * k) / N;
      let r = grow(outline(pts, y, 0.04, chestZ, y > 0.75 ? ARM_X : 0.3), m);
      if (y > shoulderY - 0.02) { const t = Math.min(1, (y - shoulderY + 0.02) / 0.1); r = r.map((x) => Math.min(x, 0.22 + m - 0.14 * t)); }
      if (y < hipY) { hang ??= r.slice(); r = r.map((x, i) => Math.max(x, hang[i] + flare * (hipY - y))); hang = hang.map((h, i) => Math.max(h, r[i] - flare * (hipY - y))); }
      rows.push({ y, r, z: chestZ });
    }
    return rows;
  };
  const neckY = shoulderY + 0.07;
  // manche : de l'épaule au poignet
  const sleeves = (w0, w1) => mergeGeometries(['Left', 'Right'].map((side) => {
    const a = joint(`${side}Arm`), b = joint(`${side}ForeArm`), c = joint(`${side}Hand`), d = c.clone().sub(a).normalize();
    const u = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3().crossVectors(d, u).normalize(), pos = [], uv = [], S = 12;
    const at = (t, i) => { // t : 0 à 1 de l'épaule au poignet
      const o = t < 0.5 ? a.clone().lerp(b, t * 2) : b.clone().lerp(c, t * 2 - 1), k = (i / S) * 2 * Math.PI, w = Math.min(w0 + (w1 - w0) * t, 0.04 + t * 0.5);
      return o.addScaledVector(u, Math.cos(k) * w).addScaledVector(v, Math.sin(k) * w).toArray();
    };
    for (let k = 0; k < 8; k++) for (let i = 0; i < S; i++) for (const [e, f] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { pos.push(...at((k + e) / 8, i + f)); uv.push((i + f) / S, (k + e) / 8); }
    return finish(pos, uv);
  }));

  // vêtement du dessus : les pièces suivantes se posent `m` mètres par-dessus, sans le traverser
  let over = null;
  const onto = (y0, y1, m) => { const rows = []; for (let y = y1; y > y0 - 1e-6; y -= 0.03) rows.push({ y, z: chestZ, r: edge(over, y).map((x) => x + m) }); return rows; };
  if (wear.robe !== undefined) add(mergeGeometries([skinOf(over = body(0.1, neckY, 0.016, 0.05)), sleeves(0.08, 0.066)]), cloth(wear.robe));
  const skirt = wear.skirt !== undefined && body(0.09, 0.82, 0.014, 0.09); // s'arrête sous la tunique
  if (skirt) add(skinOf(skirt), cloth(wear.skirt));
  if (wear.hem !== undefined) add(skinOf([0.17, 0.13, 0.085].map((y) => ({ y, z: chestZ, r: edge(skirt, y).map((x) => x + 0.007) }))), cloth(wear.hem));
  if (wear.tunic !== undefined) add(mergeGeometries([skinOf(over = body(0.72, neckY, 0.034, 0.1).map((row) => (row.y < 0.84 ? { ...row, r: edge(skirt, row.y).map((x, i) => Math.max(x + 0.02, row.r[i])) } : row))), sleeves(0.076, 0.06)]), cloth(wear.tunic));
  if (wear.belt !== undefined) add(skinOf(onto(1.0, 1.06, 0.007)), cloth(wear.belt));
  if (wear.vest !== undefined) { // sans manches, ouvert devant
    add(skinOf(over = onto(0.86, neckY - 0.01, 0.022), (i) => i < 3 || i >= RINGS - 3), cloth(wear.vest));
  }

  // ---- Coiffes : contour de la tête, cheveux compris
  const top = pts.reduce((m, p) => Math.max(m, p.y), 0), headY = top - 0.14, headZ = joint('Head').z;
  const skull = (y, m) => grow(outline(pts, y, 0.022, headZ, 0.16), m);
  const dome = (y0, m) => { // calotte fermée au sommet
    const rows = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8, y = y0 + (top + m - y0) * Math.sin((t * Math.PI) / 2); rows.push({ y, z: headZ, r: k === 8 ? new Array(RINGS).fill(0.002) : skull(Math.min(y, top - 0.022), m).map((x) => x * Math.sqrt(1 - ((y - y0) / (top + m - y0)) ** 4)) }); }
    return rows;
  };
  if (wear.cap !== undefined) add(skinOf(dome(top - 0.085, 0.012)), cloth(wear.cap));
  const hood = wear.veil !== undefined ? 'veil' : wear.scarf ? 'scarf' : null;
  if (hood) {
    const veil = hood === 'veil', low = veil ? shoulderY - 0.06 : shoulderY - 0.13, rows = [];
    const brow = top - 0.075, chin = top - (veil ? 0.235 : 0.27), round = (over ??= body(low, neckY, 0.02), onto(low, neckY, 0.03));
    for (let y = low; y < brow - 0.003; y += 0.012) {
      const t = Math.min(1, Math.max(0, (y - shoulderY) / (chin - shoulderY))); // des épaules au menton
      const a = edge(round, Math.min(y, neckY)), h = skull(Math.max(y, chin), veil ? 0.007 : 0.015);
      rows.push({ y, z: chestZ + (headZ - chestZ) * t, r: a.map((x, i) => (y >= chin ? h[i] : x + (h[i] * (veil ? 0.92 : 1.12) - x) * t)) });
    }
    const cover = dome(brow, veil ? 0.008 : 0.015), all = [...rows, ...cover];
    // ouverture du visage : ovale pour le voile, plus large et ouverte jusqu'au cou pour le keffieh
    const mid = (brow + chin) / 2, tall = (brow - chin) / 2 + 0.012;
    const bare = (y, a) => (veil ? (a / 0.92) ** 2 + ((y - mid) / tall) ** 2 < 1 : a < (y > chin ? 0.95 : 0.55));
    const g = skinOf(all, (i, k) => { const y = (all[k].y + (all[k + 1]?.y ?? all[k].y)) / 2; return y < brow && bare(y, (Math.min(i + 0.5, RINGS - i - 0.5) / RINGS) * 2 * Math.PI); });
    add(g, veil ? cloth(wear.veil) : fabric(wear.scarf));
    if (wear.cord !== undefined) {
      const ring = (y) => skinOf([0, 1, 2].map((k) => ({ y: y + k * 0.009, z: headZ, r: edge(cover, y).map((x) => x + (k === 1 ? 0.014 : 0.004)) })));
      add(mergeGeometries([ring(top - 0.062), ring(top - 0.04)]), cloth(wear.cord));
    }
  }
  if (wear.shawl) { // écharpe autour du cou
    const y0 = shoulderY - 0.02, a = edge(body(y0, neckY, 0.02), y0);
    add(skinOf([[0.02, 0.86], [0.05, 0.84], [0.08, 0.66], [0.11, 0.58], [0.125, 0.5]].map(([dy, k]) => ({ y: y0 + dy, z: chestZ, r: a.map((x) => Math.max(0.085, x * k)) }))), fabric(wear.shawl));
  }
  return out;
}
// rayons d'une surface en anneaux à la hauteur y
function edge(rows, y) {
  const s = [...rows].sort((a, b) => a.y - b.y);
  let k = s.findIndex((r) => r.y >= y);
  if (k < 0) k = s.length - 1;
  if (k === 0) return Array.from(s[0].r);
  const t = Math.min(1, Math.max(0, (y - s[k - 1].y) / (s[k].y - s[k - 1].y || 1)));
  return Array.from(s[k].r, (x, i) => s[k - 1].r[i] * (1 - t) + x * t);
}
