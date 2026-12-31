import * as THREE from 'three';
// Volumes de collision des objets du décor, rangés dans une grille spatiale.
// Formes : cylindre vertical (troncs, couronnes, poteaux), boîte orientée (maisons, épaves),
// sphère (débris). Les plateformes (aire de décollage) servent de sol surélevé.
import { getHeight } from '../world/terrain.js';

const CELL = 12;

export class Colliders {
  constructor() {
    this.grid = new Map();
    this.platforms = [];
    this.dynamic = [];
    this.count = 0;
  }

  key(i, j) { return i * 65536 + j; }

  insert(item, radius) {
    const i0 = Math.floor((item.x - radius) / CELL), i1 = Math.floor((item.x + radius) / CELL);
    const j0 = Math.floor((item.z - radius) / CELL), j1 = Math.floor((item.z + radius) / CELL);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = this.key(i, j);
        let list = this.grid.get(k);
        if (!list) this.grid.set(k, (list = []));
        list.push(item);
      }
    }
    this.count++;
  }

  // cylindre vertical de rayon r entre les altitudes y0 et y1
  cylinder(x, z, r, y0, y1) {
    this.insert({ t: 0, x, z, r, y0, y1 }, r);
  }

  // boîte orientée : demi-dimensions hx (axe local x), hz (axe local z), rotation autour de y
  box(x, z, rot, hx, hz, y0, y1) {
    this.insert({ t: 1, x, z, c: Math.cos(rot), s: Math.sin(rot), hx, hz, y0, y1 }, Math.hypot(hx, hz));
  }

  sphere(x, y, z, r) {
    this.insert({ t: 2, x, y, z, r }, r);
  }

  // surface plane sur laquelle on peut se poser
  platform(x, z, rot, hx, hz, top) {
    this.platforms.push({ x, z, c: Math.cos(rot), s: Math.sin(rot), hx, hz, top });
  }

  // hauteur du « sol » : terrain ou plateforme
  surface(x, z) {
    let h = getHeight(x, z);
    for (const p of this.platforms) {
      const dx = x - p.x, dz = z - p.z;
      const lx = dx * p.c - dz * p.s, lz = dx * p.s + dz * p.c;
      if (Math.abs(lx) <= p.hx && Math.abs(lz) <= p.hz) h = Math.max(h, p.top);
    }
    return h;
  }

  // volume mobile (véhicule qui roule) : testé à chaque appel, hors grille. Mettre à jour x, z, c, s, y0, y1.
  dynamicBox(owner, hx, hz, h) {
    const it = { t: 1, x: 0, z: 0, c: 1, s: 0, hx, hz, y0: 0, y1: h, h, owner, off: false };
    this.dynamic.push(it);
    return it;
  }

  // l'objet `it` touche-t-il la sphère (x, y, z, r) ? down : étendue vers le bas (patins d'un drone), r par défaut
  test(it, x, y, z, r, down = r) {
    if (it.t === 2) {
      const dx = x - it.x, dy = y - it.y, dz = z - it.z, R = it.r + r;
      return dx * dx + dy * dy + dz * dz < R * R;
    }
    if (y + r < it.y0 || y - down > it.y1) return false;
    const dx = x - it.x, dz = z - it.z;
    if (it.t === 0) {
      const R = it.r + r;
      return dx * dx + dz * dz < R * R;
    }
    // repère local de la boîte (rotation inverse)
    const lx = dx * it.c - dz * it.s, lz = dx * it.s + dz * it.c;
    const ex = Math.max(0, Math.abs(lx) - it.hx), ez = Math.max(0, Math.abs(lz) - it.hz);
    return ex * ex + ez * ez < r * r;
  }

  // renvoie l'objet touché par la sphère (x, y, z, r), ou null. `down` ne vaut que pour le décor fixe :
  // sans lui, la sphère d'un drone dépasse sous ses patins et heurte ce qu'il survole ou ce sur quoi il se pose
  hit(x, y, z, r, down = r) {
    for (const it of this.dynamic) if (!it.off && this.test(it, x, y, z, r)) return it;
    const list = this.grid.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return null;
    for (const it of list) if (this.test(it, x, y, z, r, down)) return it;
    return null;
  }

  // part (0 à 1) du trajet a → b libre de tout mur ; les poteaux et les arbres ne comptent pas (caméra de poursuite)
  clearTo(a, b, r) {
    const n = Math.max(1, Math.ceil(a.distanceTo(b) / 0.15));
    for (let i = 1; i <= n; i++) {
      const u = i / n, x = a.x + (b.x - a.x) * u, y = a.y + (b.y - a.y) * u, z = a.z + (b.z - a.z) * u;
      const list = this.grid.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (list?.some((it) => it.t === 1 && this.test(it, x, y, z, r))) return (i - 1) / n;
    }
    return 1;
  }

  // point de la surface de l'objet le plus proche de p, et normale sortante (pour les traces d'impact)
  surfacePoint(it, p) {
    const n = new THREE.Vector3(), q = p.clone();
    if (it.t === 0) {
      n.set(p.x - it.x, 0, p.z - it.z);
      if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
      n.normalize();
      q.set(it.x + n.x * it.r, p.y, it.z + n.z * it.r);
    } else if (it.t === 1) {
      const dx = p.x - it.x, dz = p.z - it.z;
      let lx = dx * it.c - dz * it.s, lz = dx * it.s + dz * it.c;
      // face la plus proche
      let nx = 0, nz = 0;
      if (it.hx - Math.abs(lx) < it.hz - Math.abs(lz)) { nx = Math.sign(lx) || 1; lx = nx * it.hx; } else { nz = Math.sign(lz) || 1; lz = nz * it.hz; }
      // retour en coordonnées monde
      q.set(it.x + lx * it.c + lz * it.s, p.y, it.z - lx * it.s + lz * it.c);
      n.set(nx * it.c + nz * it.s, 0, -nx * it.s + nz * it.c);
    } else {
      n.subVectors(p, new THREE.Vector3(it.x, it.y, it.z)).normalize();
      q.set(it.x, it.y, it.z).addScaledVector(n, it.r);
    }
    return { point: q, normal: n };
  }
}
