// Bâtiments du bourg de la mission civile (assets/models/buildings.glb) : une seule scène glTF, découpée par modèle.
// Tous les bâtiments posés sont fusionnés par matériau : le nombre d'appels de rendu ne dépend pas de leur nombre.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MODELS } from './townPlan.js';

// Emplacement dans le fichier : numéro de groupe, x du milieu de la façade (façade sur z = 0, tournée vers +z)
const SOURCE = {
  grey: { group: 0, x: 28.67 }, brick: { group: 1, x: -0.03 }, row: { group: 2, x: 14.72 }, inn: { group: 3, x: 36.96 },
  jugend: { group: 4, x: 71.39 }, cafe: { group: 5, x: 53.28 }, hall: { group: 6, x: -13.56 },
  market: { group: 7, x: -51.77, only: (b) => b.max.z < 0.5 && b.max.x < -30 }, // (le groupe 7 contient aussi un jardin)
};

// Remet les triangles à l'endroit : les pièces en miroir du fichier sont retournées, alors que leurs normales sont justes (elles
// seraient noires, avec des ombres rayées). Retire aussi ceux sans surface : leurs pixels invalides (NaN) deviennent, avec le halo,
// de grands carrés noirs à l'écran.
function cleanTriangles(g) {
  const p = g.attributes.position, m = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), keep = [];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    const l = Math.max(b.length(), c.length());
    b.cross(c);
    if (b.length() <= 1e-4 * l * l) continue;
    n.set(0, 0, 0);
    for (let k = 0; k < 3; k++) n.add(c.fromBufferAttribute(m, i + k));
    if (b.dot(n) < 0) keep.push(i, i + 2, i + 1); else keep.push(i, i + 1, i + 2);
  }
  g = g.setIndex(keep).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

// → { modèle: [{ geometry, material }] }, façade à z = d/2, centré en x, posé sur y = 0
export async function loadBuildings() {
  const { scene } = await new GLTFLoader().loadAsync('assets/models/buildings.glb');
  scene.updateMatrixWorld(true);
  const byGroup = new Map(), plain = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  scene.traverse((o) => {
    if (!o.isMesh) return;
    let q = o, n = null;
    while (q && !(n = /^group_(\d)/.exec(q.name))) q = q.parent;
    if (!n) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    g = cleanTriangles(g);
    const count = g.attributes.position.count, m = o.material, c = m.map ? new THREE.Color(1, 1, 1) : m.color;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    const col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(col, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingBox();
    if (m.map) {
      m.vertexColors = true; m.roughness = 0.88; m.metalness = 0; m.map.anisotropy = 8;
      if (m.transparent) { m.transparent = false; m.depthWrite = true; m.alphaTest = 0.5; }
    }
    if (!byGroup.has(+n[1])) byGroup.set(+n[1], []);
    byGroup.get(+n[1]).push({ geometry: g, material: m.map ? m : plain });
  });
  plain.vertexColors = true; plain.side = THREE.DoubleSide;
  return Object.fromEntries(Object.entries(SOURCE).map(([id, { group, x, only }]) => {
    const list = byGroup.get(group).filter((p) => !only || only(p.geometry.boundingBox));
    for (const { geometry } of list) geometry.translate(-x, 0, MODELS[id].d / 2);
    return [id, list];
  }));
}

// placed : [{ model, matrix, tint }] → un maillage par matériau
export function mergeBuildings(models, placed) {
  const byMat = new Map(), tint = new THREE.Color();
  for (const p of placed) {
    tint.set(p.tint ?? 0xffffff);
    for (const { geometry, material } of models[p.model]) {
      const g = geometry.clone().applyMatrix4(p.matrix), c = g.attributes.color;
      for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tint.r, c.getY(i) * tint.g, c.getZ(i) * tint.b);
      if (!byMat.has(material)) byMat.set(material, []);
      byMat.get(material).push(g);
    }
  }
  return [...byMat].map(([material, geos]) => {
    const mesh = new THREE.Mesh(mergeGeometries(geos), material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}
