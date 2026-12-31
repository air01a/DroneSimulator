// Arbres procéduraux : tronc et branches (cylindres texturés écorce) + plans de feuillage
// (texture de rameau avec transparence). Quelques modèles par essence, instanciés en masse,
// avec deux niveaux de détail : détaillé près de la caméra, simplifié au loin. Le modèle simplifié est
// tiré du détaillé (mêmes branches principales, feuillages moins nombreux mais plus grands), et le
// passage de l'un à l'autre est un fondu tramé calculé par pixel selon la distance.
import * as THREE from 'three';
import { HEAT, patchSensor, setHeat } from '../render/sensors.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { makePropMaterial, setLayer } from '../render/propMaterial.js';
import { PROP_LAYERS } from '../core/assets.js';
import { region } from './region.js';
import { map } from './maps.js';
import { hash2 } from '../core/rng.js';
import { frondTexture, palmTree } from './palms.js';
import { shadowOnlyIf } from '../render/sunShadows.js';

const BARK = 7;           // indice de l'écorce dans PROP_LAYERS
// fondu (m) entre le modèle détaillé et le modèle simplifié, selon le niveau de détail du décor
const SWAP = [[45, 60], [90, 120], [150, 190]];
const uSwap = { value: new THREE.Vector2(...SWAP[2]) };
const FAR = [950, 1150];  // disparition progressive au loin (brouillard) ; au-delà, rien n'est dessiné
const RESORT = 12;        // déplacement de la caméra (m) qui déclenche un nouveau tri des instances
const MARGIN = RESORT + 4; // les listes débordent des zones de fondu, pour rester justes entre deux tris
const FAR_COVER = 0.9;    // surface de feuillage du modèle simplifié (1 : même surface totale que le détaillé)
const UP = new THREE.Vector3(0, 1, 0);

export async function loadFoliageTextures(renderer) {
  const loader = new THREE.TextureLoader();
  const [leaf, grass] = await Promise.all([
    loader.loadAsync('assets/foliage/leaf_cluster.png'),
    loader.loadAsync('assets/foliage/grass_tufts.png'),
  ]);
  for (const t of [leaf, grass]) {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  return { leaf, grass };
}

// ---------------------------------------------------------------- Construction d'un modèle

class TreeBuilder {
  constructor(seed) {
    this.r = mulberry32(seed);
    this.wood = [];
    this.farWood = [];    // branches principales seulement, en moins de segments
    this.cards = [];      // {base, up, right, size}
  }
  rnd(a, b) { return a + (b - a) * this.r(); }

  // segment de branche entre a et b
  limb(a, b, r0, r1, far = false) {
    const dir = b.clone().sub(a);
    const len = dir.length();
    const segs = far ? 4 : r0 > 0.1 ? 7 : 5;
    const g = new THREE.CylinderGeometry(r1, r0, len, segs, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
    g.translate(a.x, a.y, a.z);
    g.deleteAttribute('uv');
    (far ? this.farWood : this.wood).push(g);
  }

  // branche courbe découpée en quelques segments ; renvoie les points.
  // main : branche visible de loin, reprise (en deux segments au plus) dans le modèle simplifié
  branch(start, dir, length, r0, r1, bend = 0.15, n = 3, main = true) {
    const pts = [start.clone()];
    const d = dir.clone().normalize();
    let p = start.clone();
    for (let i = 0; i < n; i++) {
      d.add(new THREE.Vector3(this.rnd(-bend, bend), this.rnd(-bend, bend) * 0.5, this.rnd(-bend, bend))).normalize();
      const q = p.clone().addScaledVector(d, length / n);
      const ra = r0 + (r1 - r0) * (i / n), rb = r0 + (r1 - r0) * ((i + 1) / n);
      this.limb(p, q, ra, rb);
      if (main && i === 0) this.limb(p, q, ra, rb, true);
      else if (main && i === n - 1) this.limb(pts[1], q, r0 + (r1 - r0) / n, r1, true);
      pts.push(q);
      p = q;
    }
    return { pts, dir: d };
  }

  // touffe de feuillage autour d'un point : plans orientés vers l'extérieur de la couronne
  foliage(at, outward, count, size, droop = 0) {
    for (let i = 0; i < count; i++) {
      const up = outward.clone()
        .add(new THREE.Vector3(this.rnd(-0.7, 0.7), this.rnd(-0.4, 0.7) - droop, this.rnd(-0.7, 0.7)))
        .normalize();
      const side = new THREE.Vector3(this.rnd(-1, 1), this.rnd(-1, 1), this.rnd(-1, 1));
      const right = side.cross(up).normalize();
      if (right.lengthSq() < 0.01) continue;
      const base = at.clone().add(new THREE.Vector3(this.rnd(-0.4, 0.4), this.rnd(-0.3, 0.3), this.rnd(-0.4, 0.4)).multiplyScalar(size));
      this.cards.push({ base: base.addScaledVector(up, -size * 0.15), up, right, size: size * this.rnd(0.8, 1.15) });
    }
  }

  // renvoie les deux modèles : [détaillé, simplifié]
  build(crownCenter, every) {
    return [
      this.geometries(this.wood, this.cards, crownCenter),
      this.geometries(this.farWood, this.farCards(crownCenter, every), crownCenter),
    ];
  }

  // un plan de feuillage sur `every`, agrandi pour couvrir à peu près la même surface, et rapproché
  // du centre d'autant : la couronne garde son contour
  farCards(crownCenter, every) {
    const k = Math.sqrt(every) * FAR_COVER;
    return this.cards.filter((_, i) => i % every === 0).map((c) => {
      const size = c.size * k;
      const mid = c.base.clone().addScaledVector(c.up, c.size / 2);
      const out = mid.clone().sub(crownCenter);
      const d = out.length();
      if (d > 0.01) mid.addScaledVector(out, -Math.min(d, (size - c.size) / 2) / d);
      return { base: mid.addScaledVector(c.up, -size / 2), up: c.up, right: c.right, size };
    });
  }

  geometries(limbs, cards, crownCenter) {
    const wood = mergeGeometries(limbs, false); // normales lisses des cylindres conservées
    setLayer(wood, BARK);
    let leaves = null;
    if (cards.length) {
      const pos = [], nrm = [], uv = [];
      const n = new THREE.Vector3();
      for (const c of cards) {
        const h = c.size, w = c.size;
        const p0 = c.base.clone().addScaledVector(c.right, -w / 2);
        const p1 = c.base.clone().addScaledVector(c.right, w / 2);
        const p2 = p1.clone().addScaledVector(c.up, h);
        const p3 = p0.clone().addScaledVector(c.up, h);
        const quad = [[p0, 0, 0], [p1, 1, 0], [p2, 1, 1], [p0, 0, 0], [p2, 1, 1], [p3, 0, 1]];
        for (const [p, u, v] of quad) {
          pos.push(p.x, p.y, p.z);
          uv.push(u, v);
          // normales « sphériques » depuis le centre de la couronne : éclairage doux et volumique
          n.copy(p).sub(crownCenter).normalize();
          nrm.push(n.x, n.y, n.z);
        }
      }
      leaves = new THREE.BufferGeometry();
      leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    return { wood, leaves };
  }
}

// Feuillu à couronne large (orme, chêne, robinier…)
function broadTree(seed, bare = false) {
  const b = new TreeBuilder(seed);
  const h1 = b.rnd(2.4, 3.4);
  const top = b.branch(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(b.rnd(-0.1, 0.1), 1, b.rnd(-0.1, 0.1)), h1 + 0.4, 0.26, 0.19, 0.06, 2).pts.at(-1);
  const leader = b.branch(top, new THREE.Vector3(0, 1, 0), b.rnd(3.5, 4.5), 0.18, 0.05, 0.12);
  const crown = new THREE.Vector3(0, h1 + 3.2, 0);
  const nScaff = 4 + Math.floor(b.r() * 2);
  const a0 = b.r() * Math.PI * 2;
  for (let i = 0; i < nScaff; i++) {
    const az = a0 + (i / nScaff) * Math.PI * 2 + b.rnd(-0.3, 0.3);
    const tilt = b.rnd(0.55, 0.95);
    const dir = new THREE.Vector3(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az));
    const start = top.clone().add(new THREE.Vector3(0, b.rnd(-0.3, 1.2), 0));
    const sc = b.branch(start, dir, b.rnd(3.2, 4.6), 0.13, 0.04);
    if (!bare) b.foliage(sc.pts.at(-1), sc.dir, 6, 2.5);
    for (const k of [1, 2]) {
      const p = sc.pts[k];
      const sdir = sc.dir.clone().add(new THREE.Vector3(b.rnd(-0.8, 0.8), b.rnd(0, 0.6), b.rnd(-0.8, 0.8))).normalize();
      const sub = b.branch(p, sdir, b.rnd(1.6, 2.6), 0.05, 0.015, 0.2, 2, bare); // rameaux visibles de loin si l'arbre est nu
      if (!bare) b.foliage(sub.pts.at(-1), sub.dir.clone().add(dir).normalize(), 3, 2.2);
    }
  }
  if (!bare) {
    b.foliage(leader.pts.at(-1), UP, 4, 2.4);
    b.foliage(crown, UP, 3, 2.6);
  }
  return { models: b.build(crown, 4), height: h1 + 8, crown: bare ? { r: 2.6, y0: h1 + 0.8 } : { r: 4.4, y0: h1 + 0.4 } };
}

// Peuplier : tronc élancé, couronne en colonne
function poplarTree(seed) {
  const b = new TreeBuilder(seed);
  const H = b.rnd(13, 16);
  const trunk = b.branch(new THREE.Vector3(0, -0.4, 0), UP, H + 0.4, 0.3, 0.05, 0.03, 4);
  const crown = new THREE.Vector3(0, H * 0.6, 0);
  const n = 22;
  for (let i = 0; i < n; i++) {
    const t = 0.25 + 0.75 * (i / n);
    const y = H * t;
    const az = b.r() * Math.PI * 2;
    const reach = (1 - Math.abs(t - 0.55) * 1.4) * 1.8 + 0.4;
    const start = new THREE.Vector3(0, y, 0);
    const dir = new THREE.Vector3(Math.cos(az) * 0.45, 1, Math.sin(az) * 0.45);
    const br = b.branch(start, dir, reach * 1.6, 0.06, 0.02, 0.1, 2, i % 4 === 0);
    b.foliage(br.pts.at(-1), new THREE.Vector3(Math.cos(az), 0.6, Math.sin(az)).normalize(), 3, 2.6);
  }
  b.foliage(trunk.pts.at(-1), UP, 2, 2.2);
  return { models: b.build(crown, 4), height: H + 2, crown: { r: 2.4, y0: H * 0.22 } };
}

// Saule : tronc court, longues branches étalées, feuillage retombant
function willowTree(seed) {
  const b = new TreeBuilder(seed);
  const h1 = b.rnd(1.6, 2.4);
  const top = b.branch(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(b.rnd(-0.2, 0.2), 1, b.rnd(-0.2, 0.2)), h1 + 0.4, 0.38, 0.28, 0.1, 2).pts.at(-1);
  const crown = new THREE.Vector3(0, h1 + 3.5, 0);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const az = (i / n) * Math.PI * 2 + b.rnd(-0.3, 0.3);
    const tilt = b.rnd(0.5, 0.85);
    const dir = new THREE.Vector3(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az));
    const sc = b.branch(top, dir, b.rnd(4, 5.5), 0.16, 0.05, 0.15);
    const out = new THREE.Vector3(Math.cos(az), 0.2, Math.sin(az)).normalize();
    for (const k of [2, 3]) b.foliage(sc.pts[k], out, 4, 2.6, 0.9);
  }
  return { models: b.build(crown, 3), height: h1 + 7, crown: { r: 5.5, y0: h1 + 0.3 } };
}

// Arbre fruitier : petit, couronne basse et arrondie
function fruitTree(seed) {
  const b = new TreeBuilder(seed);
  const h1 = b.rnd(1.0, 1.5);
  const top = b.branch(new THREE.Vector3(0, -0.3, 0), UP, h1 + 0.3, 0.14, 0.1, 0.1, 1).pts.at(-1);
  const crown = new THREE.Vector3(0, h1 + 1.8, 0);
  for (let i = 0; i < 4; i++) {
    const az = (i / 4) * Math.PI * 2 + b.rnd(-0.4, 0.4);
    const dir = new THREE.Vector3(Math.cos(az) * 0.8, 1, Math.sin(az) * 0.8);
    const sc = b.branch(top, dir, b.rnd(2.2, 3), 0.08, 0.025, 0.25);
    b.foliage(sc.pts.at(-1), sc.dir, 4, 1.7);
  }
  return { models: b.build(crown, 2), height: h1 + 4, crown: { r: 2.8, y0: h1 + 0.2 } };
}

// ---------------------------------------------------------------- Forêt (toutes les instances)

// Fondu tramé : chaque pixel est gardé ou non selon la distance horizontale de l'arbre à la caméra.
// Les deux modèles utilisent la même trame, l'un complétant l'autre : pas de trou ni de transparence à trier.
function withFade(mat, lod) {
  const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  const f = (x) => x.toFixed(1);
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms.uSwap = uSwap;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vTreeDist;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTreeDist = distance((modelMatrix * instanceMatrix[3]).xz, cameraPosition.xz);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTreeDist; uniform vec2 uSwap;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        {
          float dith = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
          float swap = smoothstep(uSwap.x, uSwap.y, vTreeDist);
          ${lod === 0 ? 'if (dith < swap) discard;'
    : `if (dith >= swap || dith < smoothstep(${f(FAR[0])}, ${f(FAR[1])}, vTreeDist)) discard;`}
        }`);
  };
  mat.customProgramCacheKey = () => `${key}-fade${lod}`;
  return mat;
}

function leafMaterial(tex) {
  const m = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0,
  });
  // pas d'inversion de la normale sur la face arrière : les deux faces s'éclairent pareil
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      'float faceDirection = gl_FrontFacing ? 1.0 : -1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
    patchSensor(m, shader);
  };
  setHeat(m, HEAT.foliage);
  m.customProgramCacheKey = () => 'leaves-v1';
  return m;
}

const LEAF_COLORS = {
  field: [0x9aa070, 0x8f9a66, 0xa6a46e, 0x8b9560, 0xb0a670],
  willow: [0xb2bf8c, 0xa8b884],
  fruit: [0x98a46c, 0xa0a874],
  palm: [0xb3a882, 0xbdb08a, 0xa8a07a],
  olive: [0xe0e2d2, 0xeceadb, 0xd2d8c4],
};
const BARK_COLORS = { ok: 0x6b5d4f, dead: 0x2e2925 };

export class Forest {
  /**
   * @param trees liste {x, y, z, s, kind, state} (state 'broken' exclu)
   */
  constructor(scene, trees, textures, propTextures, colliders) {
    const leafMats = [0, 1].map((lod) => withFade(leafMaterial(textures.leaf), lod));
    const frondMats = region.arid && [0, 1].map((lod) => withFade(leafMaterial(frondTexture()), lod));
    const woodMats = [0, 1].map((lod) => withFade(makePropMaterial(propTextures, PROP_LAYERS), lod));

    // Modèles, par variante (chacun contient sa version détaillée et sa version simplifiée)
    const kinds = {
      broad: [11, 23, 37].map((s) => broadTree(s)),
      poplar: [5, 9].map((s) => poplarTree(s)),
      willow: [3, 4].map((s) => willowTree(s)),
      fruit: [7, 8].map((s) => fruitTree(s)),
      bare: [13, 29].map((s) => broadTree(s, true)),
    };
    if (region.arid) { kinds.palm = [2, 6, 17].map((s) => palmTree(s, BARK)); kinds.olive = [21, 34, 55].map((s) => fruitTree(s)); }

    // Répartition des arbres dans les modèles
    this.groups = [];
    const byKey = new Map();
    const o = new THREE.Object3D();
    const col = new THREE.Color();
    const keep = map.key === 'forest' ? region.groves : region.trees;
    let k = 0;
    for (const t of trees) {
      k++;
      if (hash2(t.x * 1.7, t.z * 1.3) >= keep && t.kind !== 'fruit' && t.kind !== 'palm') continue; // région sèche : arbres plus rares
      let kind;
      if (t.state === 'dead') kind = 'bare';
      else if (region.flora) { const l = region.flora[t.kind] ?? [t.kind]; kind = l[(k * 7919) % l.length]; }
      else if (t.kind === 'field') kind = (k * 7919) % 100 < 22 ? 'poplar' : 'broad';
      else kind = t.kind;
      const variants = kinds[kind];
      const vi = (k * 104729) % variants.length;
      const key = `${kind}-${vi}`;
      if (!byKey.has(key)) byKey.set(key, { ...variants[vi], items: [] });
      const tpl = variants[vi];
      const scale = t.s * (kind === 'poplar' ? 0.9 : 1) * (0.85 + ((k * 31) % 30) / 100);
      o.position.set(t.x, t.y, t.z);
      o.rotation.set(((k % 7) - 3) * 0.012, (k * 2.399) % (Math.PI * 2), ((k % 5) - 2) * 0.012);
      o.scale.setScalar(scale);
      o.updateMatrix();
      const leaves = LEAF_COLORS[region.flora ? kind : t.kind] ?? LEAF_COLORS.field;
      const leafHex = kind === 'bare' ? 0 : leaves[k % 5 % leaves.length];
      // volumes de collision : tronc, puis couronne
      colliders.cylinder(t.x, t.z, 0.3 * scale, t.y - 1, t.y + tpl.crown.y0 * scale);
      colliders.cylinder(t.x, t.z, tpl.crown.r * scale * 0.8, t.y + tpl.crown.y0 * scale, t.y + tpl.height * scale);
      byKey.get(key).items.push({
        x: t.x, z: t.z,
        matrix: o.matrix.clone(),
        leaf: new THREE.Color(leafHex).multiplyScalar(0.92 + ((k * 13) % 17) / 100),
        bark: new THREE.Color(kind === 'bare' ? BARK_COLORS.dead : BARK_COLORS.ok),
        height: tpl.height * scale,
      });
    }

    for (const { models, items, frond } of byKey.values()) {
      const g = { items, meshes: [] };
      models.forEach(({ wood, leaves }, lod) => {
        const w = new THREE.InstancedMesh(wood, woodMats[lod], items.length);
        const l = leaves ? new THREE.InstancedMesh(leaves, (frond ? frondMats : leafMats)[lod], items.length) : null;
        for (const m of [w, l]) {
          if (!m) continue;
          m.frustumCulled = false;
          m.castShadow = true;
          // modèle simplifié : seulement dans les cartes d'ombre plus larges que la zone détaillée
          if (lod === 1) shadowOnlyIf(m, (radius) => radius > uSwap.value.x);
          m.receiveShadow = true;
          m.setColorAt(0, col.set(0xffffff)); // crée le tampon de couleurs d'instance dès le départ
          m.count = 0;
          scene.add(m);
        }
        if (l) l.userData.noAO = true; // l'occlusion ambiante ignore la transparence des feuilles
        if (lod === 1) w.userData.noAO = true; // … et le fondu : elle ombrerait des troncs déjà effacés au loin
        g.meshes.push({ w, l });
      });
      // couleurs fixées une fois pour toutes dans l'ordre des items ; on les recopie à chaque tri
      this.groups.push(g);
    }
    this.last = new THREE.Vector3(1e9, 0, 1e9);
    this.timer = 0;
  }

  // niveau : 0 à 2, distance à laquelle le modèle simplifié prend le relais
  setDetail(level) {
    uSwap.value.set(...SWAP[level]);
    this.timer = 0; this.last.x = 1e9;
  }

  // Répartit les instances entre modèle détaillé et simplifié selon la distance à la caméra. Dans la zone
  // de fondu, l'arbre est dans les deux listes ; c'est le shader qui dose (voir withFade).
  update(dt, camPos) {
    this.timer -= dt;
    if (this.timer > 0 && this.last.distanceToSquared(camPos) < RESORT * RESORT) return;
    this.timer = 0.5;
    this.last.copy(camPos);
    const { x: near, y: far } = uSwap.value;
    const from2 = [0, (near - MARGIN) ** 2], to2 = [(far + MARGIN) ** 2, (FAR[1] + MARGIN) ** 2];
    for (const g of this.groups) {
      const counts = [0, 0];
      for (const it of g.items) {
        const dx = it.x - camPos.x, dz = it.z - camPos.z;
        const d2 = dx * dx + dz * dz;
        for (let lod = 0; lod < 2; lod++) {
          if (d2 < from2[lod] || d2 > to2[lod]) continue;
          const { w, l } = g.meshes[lod];
          const i = counts[lod]++;
          w.setMatrixAt(i, it.matrix);
          w.setColorAt(i, it.bark);
          if (l) { l.setMatrixAt(i, it.matrix); l.setColorAt(i, it.leaf); }
        }
      }
      g.meshes.forEach(({ w, l }, lod) => {
        for (const m of [w, l]) {
          if (!m) continue;
          m.count = counts[lod];
          m.instanceMatrix.needsUpdate = true;
          if (m.instanceColor) m.instanceColor.needsUpdate = true;
        }
      });
    }
  }
}
