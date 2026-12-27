// Modèles 3D téléchargés (Sketchfab, CC BY — voir assets/README.md).
// Chaque modèle est ramené à une géométrie unique, centrée, posée sur y = 0 et mise à l'échelle réelle,
// pour être dessiné en instances (InstancedMesh) : sacs de sable, caisses, hérissons tchèques.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const DIR = 'assets/models/';

// Fusionne tous les maillages d'une scène glTF (même matériau) en une géométrie en coordonnées locales
function flatten(root) {
  root.updateMatrixWorld(true);
  const geos = [];
  let material = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    geos.push(g);
    material ??= o.material;
  });
  const indexed = geos.every((g) => g.index);
  const geometry = mergeGeometries(indexed ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g)));
  return { geometry, material };
}

// Centre en x/z, pose sur y = 0 ; met à l'échelle pour que la plus grande dimension horizontale vaille `size`
// (ou toutes les dimensions si `dims` [x, y, z] est donné)
function normalize(geo, { size, height, dims }) {
  geo.computeBoundingBox();
  const b = geo.boundingBox, s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  geo.translate(-c.x, -b.min.y, -c.z);
  if (dims) geo.scale(dims[0] / s.x, dims[1] / s.y, dims[2] / s.z);
  else {
    const k = height ? height / s.y : size / Math.max(s.x, s.z);
    geo.scale(k, k, k);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// Le fichier « Sandbags » contient des murets déjà montés et un sac isolé : on découpe le maillage en
// sacs (composantes connexes, sommets soudés par position) et on garde un sac complet bien formé.
function extractBag(geometry) {
  const welded = mergeVertices(geometry.clone().deleteAttribute('normal').deleteAttribute('uv'), 1e-4);
  const idx = welded.index.array, nTri = idx.length / 3;
  const parent = new Int32Array(welded.attributes.position.count).map((_, i) => i);
  const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (let t = 0; t < nTri; t++) {
    const a = find(idx[t * 3]), b = find(idx[t * 3 + 1]), c = find(idx[t * 3 + 2]);
    parent[b] = a; parent[find(c)] = a;
  }
  // triangles par composante — sur la géométrie d'origine (mêmes triangles, même ordre)
  const comps = new Map();
  for (let t = 0; t < nTri; t++) {
    const r = find(idx[t * 3]);
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r).push(t);
  }
  const src = geometry.index ? geometry : null;
  const pos = geometry.attributes.position;
  const triVert = (t, k) => (src ? src.index.array[t * 3 + k] : t * 3 + k);
  // un sac : la composante la plus fournie parmi celles de taille « normale » (les plus grandes sont des murets soudés)
  const list = [...comps.values()].map((tris) => {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const t of tris) for (let k = 0; k < 3; k++) box.expandByPoint(v.fromBufferAttribute(pos, triVert(t, k)));
    return { tris, box, len: box.getSize(new THREE.Vector3()).length() };
  }).sort((a, b) => a.len - b.len);
  const median = list[Math.floor(list.length / 2)].len;
  const bag = list.filter((c) => c.len < median * 1.3 && c.len > median * 0.8).sort((a, b) => b.tris.length - a.tris.length)[0];
  // reconstruit une géométrie non indexée pour ce sac
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = geometry.attributes[name];
    if (!a) continue;
    const arr = new Float32Array(bag.tris.length * 3 * a.itemSize);
    let o = 0;
    for (const t of bag.tris) for (let k = 0; k < 3; k++) { const i = triVert(t, k); for (let d = 0; d < a.itemSize; d++) arr[o++] = a.getComponent(i, d); }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  // axe le plus long du sac → x ; plus petite dimension → y (sac couché)
  out.computeBoundingBox();
  const s = out.boundingBox.getSize(new THREE.Vector3());
  const axes = [['x', s.x], ['y', s.y], ['z', s.z]].sort((a, b) => b[1] - a[1]).map((a) => a[0]);
  const m = new THREE.Matrix4();
  const e = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  // lignes de la matrice : nouvel x = ancien axe long, nouvel y = ancien axe court, nouvel z = axe moyen
  const X = e[axes[0]], Y = e[axes[2]], Z = new THREE.Vector3().crossVectors(X, Y);
  m.set(X.x, X.y, X.z, 0, Y.x, Y.y, Y.z, 0, Z.x, Z.y, Z.z, 0, 0, 0, 0, 1);
  out.applyMatrix4(m);
  return out;
}

async function load(loader, name) {
  return (await loader.loadAsync(DIR + name + '.glb')).scene;
}

function prepMaterial(m) {
  m.envMapIntensity = 0.9;
  if (m.emissiveMap) m.emissiveIntensity = 0.6;
  return m;
}

export async function loadModels() {
  const loader = new GLTFLoader();
  const [bags, crate, hedgehog, drone, t72, btr, ural, wT72, soldierGltf] = await Promise.all([
    ...['sandbags', 'ammo_crate', 'hedgehog', 'fpv_drone', 't72b3', 'btr80', 'ural', 'wreck_t72b'].map((n) => load(loader, n)),
    loader.loadAsync(DIR + 'soldier.glb'),
  ]);

  const sb = flatten(bags);
  const bag = { geometry: normalize(extractBag(sb.geometry), { dims: [0.62, 0.17, 0.36] }), material: prepMaterial(sb.material) };

  const cr = flatten(crate);
  const crateM = { geometry: normalize(cr.geometry, { size: 0.95 }), material: prepMaterial(cr.material) };
  crateM.height = crateM.geometry.boundingBox.max.y;

  const hh = flatten(hedgehog);
  const hedgehogM = { geometry: normalize(hh.geometry, { height: 1.5 }), material: prepMaterial(hh.material) };

  // drone : l'ogive pointe vers +z dans le fichier → demi-tour pour la mettre vers -z, l'avant du jeu
  drone.traverse((o) => { if (o.isMesh) { o.castShadow = true; prepMaterial(o.material); } });
  const droneRoot = new THREE.Group();
  droneRoot.add(drone);
  const box = new THREE.Box3().setFromObject(drone), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  drone.position.set(-c.x, -box.min.y, -c.z);
  const k = 0.55 / Math.max(size.x, size.z); // ~ 2 × la taille réelle (lisibilité en vue poursuite, comme l'ancien modèle)
  droneRoot.scale.setScalar(k);
  droneRoot.rotation.y = Math.PI;

  const droneM = { object: droneRoot, size: size.clone().multiplyScalar(k) };

  // véhicules : l'avant est ramené vers +x (convention des véhicules du jeu), dimensions réelles
  const vehicles = {
    tank: bakeVehicle(t72, -Math.PI / 2, { width: 3.6, scrub: ['bronya.1'] }), // T-72B3 : canon vers -z ; croix blanches effacées
    apc: bakeVehicle(btr, Math.PI, { width: 2.9, tint: new THREE.Color(0.42, 0.46, 0.34) }), // BTR-80 : nez vers -x ; livrée sable → olive
    truck: bakeVehicle(ural, Math.PI / 2, { length: 7.4 }), // Oural-4320 : cabine vers +z
  };

  // épaves de chars (photogrammétrie) : on découpe le socle / le sol scanné autour du char
  const wrecks = [
    bakeWreck(wT72, { ground: (x, y, z) => Math.abs(z - 0.08) > 2.2 && y > -0.3, keep: () => true, tint: 0.45 }),
  ];

  return { bag, crate: crateM, hedgehog: hedgehogM, drone: droneM, vehicles, wrecks, soldier: bakeSoldier(soldierGltf) };
}

// Véhicule : maillages fusionnés par matériau (peu d'appels de dessin), avant vers +x, posé sur y = 0.
// Renvoie un gabarit { object, burnt, size } ; chaque véhicule en jeu en fait un clone (géométries partagées).
// Efface les marquages blancs d'une texture (croix tactiques) : pixels blancs + 2 px autour,
// remplis de proche en proche par la moyenne des pixels voisins intacts.
function scrubWhite(tex, threshold = 140) {
  const img = tex.image, w = img.width, h = img.height;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h), d = data.data;
  let mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) > threshold) mask[i] = 1;
  for (let pass = 0; pass < 2; pass++) { // dilatation : bords anticrénelés du marquage
    const m2 = mask.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!mask[i] && (mask[i - 1] || mask[i + 1] || mask[i - w] || mask[i + w])) m2[i] = 1;
    }
    mask = m2;
  }
  let todo = [];
  for (let i = 0; i < w * h; i++) if (mask[i]) todo.push(i);
  while (todo.length) {
    const next = [], fill = [];
    for (const i of todo) {
      const x = i % w, y = (i / w) | 0;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (mask[j]) continue;
        r += d[j * 4]; g += d[j * 4 + 1]; b += d[j * 4 + 2]; n++;
      }
      if (n) fill.push([i, r / n, g / n, b / n]); else next.push(i);
    }
    if (!fill.length) break;
    for (const [i, r, g, b] of fill) { d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; mask[i] = 0; }
    todo = next;
  }
  ctx.putImageData(data, 0, 0);
  const out = new THREE.CanvasTexture(cv);
  for (const k of ['colorSpace', 'flipY', 'wrapS', 'wrapT', 'anisotropy']) out[k] = tex[k];
  return out;
}

function bakeVehicle(root, rotY, { width, length, tint, scrub = [] }) {
  const turn = new THREE.Matrix4().makeRotationY(rotY);
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(turn, o.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(g.index ? g.toNonIndexed() : g);
  });
  const parts = [...groups].map(([material, geos]) => {
    if (!geos.every((g) => g.attributes.uv)) geos.forEach((g) => g.deleteAttribute('uv'));
    if (tint) material.color.multiply(tint);
    if (scrub.includes(material.name) && material.map) material.map = scrubWhite(material.map);
    return { geometry: mergeGeometries(geos), material: prepMaterial(material) };
  });
  // échelle et centrage communs à toutes les parties
  const box = new THREE.Box3();
  parts.forEach((p) => { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); });
  const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const k = width ? width / s.z : length / s.x;
  const object = new THREE.Group(), burnt = new THREE.Group();
  for (const p of parts) {
    p.geometry.translate(-c.x, -box.min.y, -c.z).scale(k, k, k);
    p.geometry.computeBoundingSphere();
    const m = new THREE.Mesh(p.geometry, p.material);
    m.castShadow = m.receiveShadow = true;
    object.add(m);
    // épave : même forme, matériau calciné (la texture reste visible en très sombre)
    const bm = p.material.clone();
    bm.color = new THREE.Color(0.15, 0.11, 0.085); // calciné, un peu rouillé
    bm.roughness = 0.95; bm.metalness = 0.15; bm.roughnessMap = null; bm.metalnessMap = null;
    bm.emissive = new THREE.Color(0); bm.emissiveMap = null;
    const b = new THREE.Mesh(p.geometry, bm);
    b.castShadow = b.receiveShadow = true;
    burnt.add(b);
  }
  return { object, burnt, size: s.multiplyScalar(k) };
}

// Épave scannée : le fichier contient aussi un morceau de sol (socle, terrain). On ajuste un plan sur des points
// de sol choisis (`ground`), on retire les triangles posés sur ce plan et ceux hors de la zone `keep`,
// puis on remet le plan à l'horizontale (y = 0) et l'axe long du char selon x.
function bakeWreck(root, { ground, keep, cut = 0.12, scale = 1, tint = 1 }) {
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && o.geometry.attributes.position.count > 100) meshes.push(o); }); // sans les petits panneaux
  const geos = meshes.map((o) => {
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    return g;
  });
  const material = prepMaterial(meshes[0].material);
  material.color.multiplyScalar(tint);
  // plan de sol y = a·x + b·z + c, moindres carrés robustes (on écarte ce qui dépasse : débris, herbe)
  const pts = [];
  for (const g of geos) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (ground(x, y, z)) pts.push([x, y, z]); }
  }
  let a = 0, b = 0, c = 0;
  for (let it = 0; it < 4; it++) {
    const M = new THREE.Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0), r = new THREE.Vector3();
    const m = M.elements; let n = 0;
    for (const [x, y, z] of pts) {
      if (it > 0 && Math.abs(y - (a * x + b * z + c)) > 0.25) continue;
      m[0] += x * x; m[3] += x * z; m[6] += x; m[4] += z * z; m[7] += z; m[8] += 1;
      r.x += x * y; r.y += z * y; r.z += y; n++;
    }
    m[1] = m[3]; m[2] = m[6]; m[5] = m[7];
    r.applyMatrix3(M.invert());
    [a, b, c] = [r.x, r.y, r.z];
  }
  const above = (x, y, z) => y - (a * x + b * z + c);
  // tri des triangles
  const kept = geos.map((g) => {
    const p = g.attributes.position, keepTri = [];
    for (let t = 0; t < p.count / 3; t++) {
      let hMax = -1e9, inside = true;
      for (let k = 0; k < 3; k++) {
        const i = t * 3 + k, x = p.getX(i), z = p.getZ(i);
        hMax = Math.max(hMax, above(x, p.getY(i), z));
        if (!keep(x, z)) inside = false;
      }
      if (inside && hMax > cut) keepTri.push(t);
    }
    const out = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) {
      const arr = new Float32Array(keepTri.length * 3 * attr.itemSize);
      let o = 0;
      for (const t of keepTri) for (let k = 0; k < 3; k++) for (let d = 0; d < attr.itemSize; d++) arr[o++] = attr.getComponent(t * 3 + k, d);
      out.setAttribute(name, new THREE.BufferAttribute(arr, attr.itemSize));
    }
    return out;
  });
  if (!kept.every((g) => g.attributes.uv)) kept.forEach((g) => g.deleteAttribute('uv'));
  const geometry = mergeGeometries(kept);
  // plan → horizontal, passant par l'origine
  const nrm = new THREE.Vector3(-a, 1, -b).normalize();
  const level = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(nrm, new THREE.Vector3(0, 1, 0)));
  geometry.translate(0, -c, 0).applyMatrix4(level);
  // axe long (analyse en composantes principales dans le plan horizontal) → x
  const pos = geometry.attributes.position;
  let mx = 0, mz = 0;
  for (let i = 0; i < pos.count; i++) { mx += pos.getX(i); mz += pos.getZ(i); }
  mx /= pos.count; mz /= pos.count;
  let sxx = 0, szz = 0, sxz = 0;
  for (let i = 0; i < pos.count; i++) { const dx = pos.getX(i) - mx, dz = pos.getZ(i) - mz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  geometry.translate(-mx, 0, -mz).rotateY(ang).scale(scale, scale, scale);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  console.log(`Épave : ${size.x.toFixed(1)} × ${size.z.toFixed(1)} m, ${size.y.toFixed(1)} m de haut, ${pos.count / 3} triangles`);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  const object = new THREE.Group();
  object.add(mesh);
  return { object, size };
}

// Soldat animé : les 21 petits maillages texturés du fichier sont fusionnés en un seul maillage skinné,
// leurs textures (minuscules) regroupées dans un atlas → un seul appel de dessin par soldat.
function bakeSoldier(gltf) {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const skinned = [];
  root.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  const CELL = 128, COLS = 8, ROWS = Math.ceil(skinned.length / COLS);
  const atlas = document.createElement('canvas');
  atlas.width = CELL * COLS; atlas.height = CELL * ROWS;
  const ctx = atlas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const inset = 1 / CELL;
  const geos = skinned.map((m, i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const map = m.material.map;
    if (map) ctx.drawImage(map.image, col * CELL, row * CELL, CELL, CELL);
    else { ctx.fillStyle = '#' + m.material.color.getHexString(); ctx.fillRect(col * CELL, row * CELL, CELL, CELL); }
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
    // UV de la texture d'origine → case de l'atlas (glTF : v = 0 en haut de l'image, comme le canevas)
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      const u = Math.min(1, Math.max(0, uv.getX(k))), v = Math.min(1, Math.max(0, uv.getY(k)));
      uv.setXY(k, (col + inset + u * (1 - 2 * inset)) / COLS, (row + inset + v * (1 - 2 * inset)) / ROWS);
    }
    return g;
  });
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 4;
  const first = skinned[0];
  // textures d'origine très sombres : on les éclaircit
  const material = new THREE.MeshStandardMaterial({ map: tex, color: new THREE.Color(3, 3, 3), roughness: 0.85, metalness: 0 });
  const mesh = new THREE.SkinnedMesh(mergeGeometries(geos), material);
  mesh.name = 'soldier';
  mesh.castShadow = mesh.receiveShadow = true;
  first.parent.add(mesh);
  mesh.bind(first.skeleton, first.bindMatrix);
  skinned.forEach((m) => m.parent.remove(m));
  // hauteur réelle 1,78 m ; le personnage regarde vers +z → demi-tour pour regarder vers -z (avant du jeu)
  // taille réelle de la pose : la boîte d'un SkinnedMesh dépend des matrices des os, à calculer d'abord
  root.updateMatrixWorld(true);
  mesh.skeleton.update();
  mesh.computeBoundingBox();
  const hPose = mesh.boundingBox.clone().applyMatrix4(mesh.matrixWorld).getSize(new THREE.Vector3()).y;
  const k = 1.78 / hPose;
  root.scale.setScalar(k);
  root.rotation.y = Math.PI;
  const object = new THREE.Group();
  object.add(root);
  const want = { idle: 'idle simple', walk: 'simple walk', run: 'run', death: 'simple death', shoot: 'simple shoot', reload: 'reload idle' };
  const clips = {};
  for (const [key, name] of Object.entries(want)) clips[key] = gltf.animations.find((a) => a.name === name);
  return { object, clips };
}

// InstancedMesh à partir d'une liste de matrices
export function instanced(model, matrices, { shadows = true } = {}) {
  const mesh = new THREE.InstancedMesh(model.geometry, model.material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
