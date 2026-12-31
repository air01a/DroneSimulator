// Modèles 3D téléchargés (Sketchfab, CC BY — voir assets/README.md).
// Chaque modèle est ramené à une géométrie unique, centrée, posée sur y = 0 et mise à l'échelle réelle,
// pour être dessiné en instances (InstancedMesh) : sacs de sable, caisses, hérissons tchèques.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { region } from '../world/region.js';
import { map } from '../world/maps.js';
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
  // quatre fichiers de maisons intactes selon la région, puis les ruines
  const HOUSES = [...(region.arid ? ['me_house_large', 'me_house_brick', 'me_house_small', 'me_house_arch'] : ['house_ua', 'house_brick', 'house_veranda', 'house_farm']), 'house_damaged', 'house_ruin', 'house_burnt'];
  const [bags, crate, hedgehog, drone, t72, btr, ural, wT72, hUa, hBrick, hVeranda, hFarm, hDamaged, hRuin, hBurnt,
    mavic, hexa, wing, radar, d30, soldierGltf] = await Promise.all([
    ...['sandbags', 'ammo_crate', 'hedgehog', 'fpv_drone', 't72b3', 'btr80', 'ural', 'wreck_t72b', ...HOUSES,
      'mavic', 'hexacopter', 'wing', 'radar_p18', 'd30'].map((n) => load(loader, n)),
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

  // maisons de village (longueur réelle du grand côté, en m) ; maison endommagée : aussi en version calcinée
  const damaged = bakeVehicle(hDamaged, 0, { span: 13, tint: region.arid ? OCHRE : undefined });
  const houses = region.arid ? await desertHouses(loader, [hUa, hBrick, hVeranda, hFarm], [hRuin, hBurnt], damaged) : {
    intact: [bakeVehicle(hUa, 0, { span: 11 }), bakeVehicle(hBrick, 0, { span: 9 }), bakeVehicle(hVeranda, 0, { span: 11.5 }), bakeVehicle(hFarm, 0, { span: 12 })],
    damaged: [damaged, { object: damaged.burnt, size: damaged.size }],
    ruin: [bakeVehicle(hRuin, 0, { span: 13 }), bakeVehicle(hBurnt, 0, { span: 10 })],
  };

  // objectifs des missions : scènes entières (pièces animées : antenne du radar, tourelle de l'obusier)
  for (const root of [radar, d30]) root.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; prepMaterial(o.material); } });
  // livrée sable → vert armée ; le drapeau ukrainien peint sur le bouclier est effacé (pièce ennemie)
  const flag = (r, g, b) => (b > r + 50 && b > g + 15) || (r > 150 && g > 120 && b < g * 0.4);
  d30.traverse((o) => {
    if (!o.isMesh) return;
    o.material.color.setRGB(0.62, 0.7, 0.5);
    if (o.material.map && !o.material.map.userData.scrubbed) { o.material.map = scrubWhite(o.material.map, 0, flag); o.material.map.userData.scrubbed = true; }
  });

  const drones = { mavic: bakeMavic(mavic), bomber: bakeHexa(hexa), wing: bakeWing(wing) };

  return { bag, crate: crateM, hedgehog: hedgehogM, drone: droneM, drones, radar, d30, vehicles, wrecks, houses, soldier: bakeSoldier(soldierGltf) };
}

// Maisons du Moyen-Orient : quatre fichiers, et trois maisons d'un même pack ; ruines du jeu en ocre
const OCHRE = new THREE.Color(1, 0.84, 0.62);
async function desertHouses(loader, [large, brick, small, arch], ruins, damaged) {
  const pack = await load(loader, 'me_houses_pack');
  pack.updateMatrixWorld(true);
  const intact = [ // le grand immeuble dépasse des parcelles du bourg : campagne et ville seulement
    ...(map.peaceful ? [] : [bakeVehicle(large, 0, { span: 17 })]), bakeVehicle(brick, 0, { span: 9 }), bakeVehicle(small, 0, { span: 11 }), bakeVehicle(arch, 0, { span: 9 }),
    ...['House_01', 'House_02', 'House_03'].map((n, i) => bakeVehicle(pack.getObjectByName(n), 0, { span: [9, 9.5, 9.5][i] })),
  ];
  const charred = intact.slice(-6, -2).map((t) => ({ object: t.burnt, size: t.size }));
  return { intact, damaged: [damaged, ...charred], ruin: ruins.map((r, i) => bakeVehicle(r, 0, { span: [13, 10][i], tint: OCHRE })) };
}

// ---------------------------------------------------------------- Drones téléchargés
// Chaque drone est rendu en géométries (le corps, et une géométrie par hélice, centrée sur son moyeu) dans le
// repère du jeu : avant vers -z, mètres. Les matériaux sont posés par drone.js.

// composantes connexes d'une géométrie non indexée (sommets soudés par position) : [{ tris, box }]
function components(geometry, tol = 1e-3) {
  const welded = mergeVertices(new THREE.BufferGeometry().setAttribute('position', geometry.attributes.position), tol);
  const idx = welded.index.array, nTri = idx.length / 3;
  const parent = new Int32Array(welded.attributes.position.count).map((_, i) => i);
  const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  for (let t = 0; t < nTri; t++) {
    const a = find(idx[t * 3]);
    parent[find(idx[t * 3 + 1])] = a; parent[find(idx[t * 3 + 2])] = a;
  }
  const comps = new Map(), pos = geometry.attributes.position, v = new THREE.Vector3();
  for (let t = 0; t < nTri; t++) {
    const r = find(idx[t * 3]);
    if (!comps.has(r)) comps.set(r, { tris: [], box: new THREE.Box3() });
    const c = comps.get(r);
    c.tris.push(t);
    for (let k = 0; k < 3; k++) c.box.expandByPoint(v.fromBufferAttribute(pos, t * 3 + k));
  }
  return [...comps.values()];
}

// sous-géométrie (non indexée) faite des triangles `tris`
function subGeometry(geometry, tris) {
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geometry.attributes)) {
    const arr = new Float32Array(tris.length * 3 * a.itemSize);
    let o = 0;
    for (const t of tris) for (let k = 0; k < 3; k++) for (let d = 0; d < a.itemSize; d++) arr[o++] = a.getComponent(t * 3 + k, d);
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return out;
}

// géométrie d'hélice ramenée sur son moyeu `hub` ; renvoie { pos, geometry, r }
function propAt(geometry, hub) {
  geometry.translate(-hub.x, -hub.y, -hub.z);
  const p = geometry.attributes.position;
  let r = 0;
  for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
  geometry.computeBoundingSphere();
  return { pos: hub.clone(), geometry, r };
}

function meshesOf(root) {
  root.updateMatrixWorld(true);
  const list = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    list.push({ o, g });
  });
  return list;
}

// Mavic 3 (un seul maillage, issu d'un STL) : les pales sont des pièces séparées près des 4 moteurs, au-dessus
// des cloches ; avant vers -z dans le fichier. Mis à l'échelle ~1,25 × le vrai (lisibilité en vue poursuite).
function bakeMavic(root) {
  const { g } = meshesOf(root)[0];
  const MOT = [[20.1, 1.5], [-30.3, 1.5], [18.1, 47], [-28.2, 47]]; // moteurs (unités du fichier)
  const C = new THREE.Vector3(-5.1, 4.5, 24.3), k = 0.48 / 68;
  const blades = MOT.map(() => []), body = [];
  const m = new THREE.Vector3(), sz = new THREE.Vector3();
  for (const c of components(g)) {
    c.box.getCenter(m); c.box.getSize(sz);
    const i = MOT.findIndex(([x, z]) => Math.hypot(m.x - x, m.z - z) < 15);
    if (i >= 0 && m.y > 4 && Math.max(sz.x, sz.z) < 13) blades[i].push(...c.tris);
    else body.push(...c.tris);
  }
  const fix = (geo) => geo.translate(-C.x, -C.y, -C.z).scale(k, k, k);
  const props = MOT.map(([x, z], i) => {
    const geo = fix(subGeometry(g, blades[i]));
    geo.computeBoundingBox();
    const b = geo.boundingBox;
    return propAt(geo, new THREE.Vector3((x - C.x) * k, (b.min.y + b.max.y) / 2, (z - C.z) * k));
  });
  const geometry = fix(subGeometry(g, body));
  geometry.computeBoundingBox();
  return { geometry, props };
}

// recolore une texture (livrée jaune et blanche de drone agricole → vert olive ; le noir reste noir)
function oliveTexture(tex) {
  const img = tex.image, cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, cv.width, cv.height), d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const l = 0.3 * r + 0.59 * g + 0.11 * b, sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat < 40 && l < 90) continue;
    d[i] = l * 0.42; d[i + 1] = l * 0.47; d[i + 2] = l * 0.33;
  }
  ctx.putImageData(data, 0, 0);
  const out = new THREE.CanvasTexture(cv);
  for (const key of ['colorSpace', 'flipY', 'wrapS', 'wrapT']) out[key] = tex[key];
  out.anisotropy = 4;
  return out;
}

// Hexacoptère (drone agricole) : pièces séparées ; les hélices sont les fines pièces au bout des 6 bras.
// Mis à l'échelle d'un gros hexacoptère de bombardement (moteurs à 0,76 m du centre).
function bakeHexa(root) {
  const list = meshesOf(root);
  const material = list[0].o.material;
  if (material.map) material.map = oliveTexture(material.map);
  material.roughness = 0.75; material.metalness = 0.15;
  const k = 0.76 / 0.099;
  const body = [], groups = [];
  const m = new THREE.Vector3(), sz = new THREE.Vector3();
  for (const { g } of list) {
    if (!g.attributes.uv) continue;
    g.computeBoundingBox(); g.boundingBox.getCenter(m); g.boundingBox.getSize(sz);
    if (Math.hypot(m.x, m.z) > 0.08 && sz.y < 0.012 && Math.max(sz.x, sz.z) > 0.06) {
      let grp = groups.find((q) => Math.hypot(q.x - m.x, q.z - m.z) < 0.03);
      if (!grp) groups.push(grp = { x: m.x, z: m.z, y: m.y, geos: [] });
      grp.geos.push(g);
    } else body.push(g);
  }
  if (groups.length !== 6) console.warn(`Hexacoptère : ${groups.length} hélices trouvées`);
  const geometry = mergeGeometries(body).scale(k, k, k);
  geometry.computeBoundingBox();
  const props = groups.map((q) => propAt(mergeGeometries(q.geos).scale(k, k, k), new THREE.Vector3(q.x * k, q.y * k, q.z * k)));
  // centre : moyenne des moyeux ; posé plus tard par drone.js
  const c = props.reduce((a, p) => a.add(p.pos), new THREE.Vector3()).divideScalar(props.length);
  geometry.translate(-c.x, 0, -c.z);
  props.forEach((p) => { p.pos.x -= c.x; p.pos.z -= c.z; });
  geometry.computeBoundingBox();
  return { geometry, material, props };
}

// Aile volante : couleurs par sommet (extrados jaune / rouge, intrados gris, nacelle noire), pas d'UV.
// Nez vers -x dans le fichier ; à l'arrière, une bague de moteur sans hélice (ajoutée par drone.js).
// L'extrados prend le camouflage (UV projetées du dessus), l'intrados reste gris clair.
function bakeWing(root) {
  const { g } = meshesOf(root)[0];
  const col = g.attributes.color, pos = g.attributes.position;
  // bague du moteur : sommets gris à l'arrière, sur l'axe
  const ring = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.x > 505 && Math.abs(v.z) < 45 && Math.abs(col.getX(i) - 0.61) < 0.02) ring.expandByPoint(v);
  }
  const hub = ring.getCenter(new THREE.Vector3());
  hub.x = ring.max.x;
  for (let i = 0; i < pos.count; i++) {
    const r = col.getX(i), gg = col.getY(i), bb = col.getZ(i);
    if (Math.max(r, gg, bb) - Math.min(r, gg, bb) > 0.2) col.setXYZ(i, 1, 1, 1); // peinture → camouflage
    else if (r > 0.5) col.setXYZ(i, 0.75, 0.76, 0.72);                            // intrados
  }
  const rot = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
  g.applyMatrix4(rot); hub.applyMatrix4(rot);
  g.computeBoundingBox();
  const b = g.boundingBox, c = b.getCenter(new THREE.Vector3());
  const k = 1.64 / (b.max.x - b.min.x);
  g.translate(-c.x, -c.y, -c.z).scale(k, k, k);
  hub.sub(c).multiplyScalar(k);
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) * 0.9 + 0.5; uv[i * 2 + 1] = pos.getZ(i) * 0.9 + 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeBoundingBox();
  return { geometry: g, hub, ringR: (ring.max.y - ring.min.y) * 0.5 * k };
}

// Véhicule : maillages fusionnés par matériau (peu d'appels de dessin), avant vers +x, posé sur y = 0.
// Renvoie un gabarit { object, burnt, size } ; chaque véhicule en jeu en fait un clone (géométries partagées).
// Efface les marquages blancs d'une texture (croix tactiques) : pixels blancs + 2 px autour,
// remplis de proche en proche par la moyenne des pixels voisins intacts.
function scrubWhite(tex, threshold = 140, hit = (r, g, b) => Math.min(r, g, b) > threshold) {
  const img = tex.image, w = img.width, h = img.height;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h), d = data.data;
  let mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (hit(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])) mask[i] = 1;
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

function bakeVehicle(root, rotY, { width, length, span, tint, scrub = [] }) {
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
  // span : plus grande dimension horizontale ; le grand côté est ramené selon x
  if (span && s.z > s.x) {
    for (const p of parts) p.geometry.translate(-c.x, 0, -c.z).rotateY(Math.PI / 2).translate(c.x, 0, c.z);
    [s.x, s.z] = [s.z, s.x];
  }
  const k = span ? span / s.x : width ? width / s.z : length / s.x;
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
