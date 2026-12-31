// Modèles simplifiés avec la distance : les hérissons, sacs et blindés téléchargés comptent des milliers de triangles,
// invisibles au-delà de quelques dizaines de mètres.
import * as THREE from 'three';
import { instanced } from '../core/models.js';

// distance (m) où le modèle simplifié prend le relais, pour un objet de 1 m de rayon, selon le niveau de détail du décor
const PER_METER = [14, 30, 60];
const MIN_TRIS = 3000;

const cache = new WeakMap();

// Géométrie allégée : les sommets d'une même case (rayon / res) et de même orientation sont confondus.
// Mêmes attributs que l'original, seul l'index change.
export function decimate(geometry, res = 14) {
  if (cache.has(geometry)) return cache.get(geometry);
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const { center: c, radius } = geometry.boundingSphere;
  const cell = radius / res, pos = geometry.attributes.position, nrm = geometry.attributes.normal, src = geometry.index;
  const first = new Map(), rep = new Uint32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    let o = 0;
    if (nrm) {
      const x = nrm.getX(i), y = nrm.getY(i), z = nrm.getZ(i), ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
      o = ax > ay && ax > az ? (x > 0 ? 0 : 1) : ay > az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
    }
    const key = (((Math.round((pos.getX(i) - c.x) / cell) + 64) * 128 + Math.round((pos.getY(i) - c.y) / cell) + 64) * 128
      + Math.round((pos.getZ(i) - c.z) / cell) + 64) * 6 + o;
    if (!first.has(key)) first.set(key, i);
    rep[i] = first.get(key);
  }
  const index = [], n = src ? src.count : pos.count, seen = new Set();
  for (let t = 0; t < n; t += 3) {
    const [a, b, d] = [0, 1, 2].map((k) => rep[src ? src.getX(t + k) : t + k]);
    if (a === b || b === d || a === d) continue;
    const key = [a, b, d].sort((x, y) => x - y).join();
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(a, b, d);
  }
  const out = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geometry.attributes)) out.setAttribute(k, a);
  out.setIndex(index);
  out.boundingSphere = geometry.boundingSphere.clone();
  out.boundingBox = geometry.boundingBox?.clone() ?? null;
  cache.set(geometry, out);
  return out;
}

// Instances : modèle complet de près, simplifié au loin et dans les ombres
export class InstancedLod {
  constructor(scene, model, matrices) {
    this.matrices = matrices;
    this.pos = matrices.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
    this.full = instanced(model, matrices, { shadows: false });
    this.simple = instanced({ geometry: decimate(model.geometry), material: model.material }, matrices);
    this.radius = model.geometry.boundingSphere?.radius ?? 1;
    // les lointaines sont rangées en premier : toutes projettent une ombre, seules elles sont affichées simplifiées
    this.simple.onBeforeShadow = () => { this.simple.count = matrices.length; };
    this.simple.onAfterShadow = () => { this.simple.count = this.far; };
    this.far = 0;
    this.last = new THREE.Vector3(1e9, 0, 0);
    this.setDetail(2);
    scene.add(this.full, this.simple);
  }

  setDetail(level) { this.dist = PER_METER[level] * this.radius; this.last.x = 1e9; }

  update(camPos) {
    if (this.last.distanceToSquared(camPos) < 4) return;
    this.last.copy(camPos);
    const d2 = this.dist * this.dist, near = [];
    let far = 0;
    this.pos.forEach((p, i) => {
      if (p.distanceToSquared(camPos) < d2) near.push(i); else this.simple.setMatrixAt(far++, this.matrices[i]);
    });
    near.forEach((i, k) => { this.full.setMatrixAt(k, this.matrices[i]); this.simple.setMatrixAt(far + k, this.matrices[i]); });
    this.far = this.simple.count = far;
    this.full.count = near.length;
    this.full.visible = near.length > 0;
    this.full.instanceMatrix.needsUpdate = this.simple.instanceMatrix.needsUpdate = true;
  }
}

// Objets isolés (véhicules, radars…) : la géométrie est échangée selon la distance. Ceux qui apparaissent en cours de partie
// sont trouvés au passage suivant.
export class MeshLods {
  constructor(scene) {
    this.scene = scene;
    this.t = 0;
    this.full = new WeakMap(); // mesh → géométrie complète, null si à laisser telle quelle
    this.setDetail(2);
  }

  setDetail(level) { this.k = PER_METER[level]; this.t = 0; }

  update(dt, camPos) {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.3;
    const p = new THREE.Vector3(), s = new THREE.Vector3();
    this.scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      let g = this.full.get(o);
      if (g === undefined) {
        const tris = (o.geometry.index ?? o.geometry.attributes.position)?.count / 3;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        g = tris > MIN_TRIS && o.geometry.boundingSphere.radius * o.getWorldScale(s).x < 15 && !Array.isArray(o.material) ? o.geometry : null;
        this.full.set(o, g);
      }
      if (!g) return;
      const r = g.boundingSphere.radius * o.getWorldScale(s).x;
      p.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
      const limit = this.k * Math.max(1, r), d = p.distanceTo(camPos), simple = o.geometry !== g;
      const want = d > limit * (simple ? 0.92 : 1); // marge : pas d'aller-retour à la limite
      if (want !== simple) o.geometry = want ? decimate(g) : g;
    });
  }
}
