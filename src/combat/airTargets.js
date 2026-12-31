// Drones ennemis à intercepter, suivis comme objectifs de mission (missions.js) :
//  - observateur : tourne en rond au-dessus du front ;
//  - drone d'attaque (aile delta) : fonce vers nos lignes, puis pique.
import * as THREE from 'three';
import { getHeight } from '../world/terrain.js';
import { makeHeat, ownHeat } from '../render/sensors.js';

const DIVE = 230; // distance horizontale (m) à laquelle un drone d'attaque pique
let M = null;
const mats = () => (M ??= {
  grey: new THREE.MeshStandardMaterial({ color: 0x8d9499, roughness: 0.6, metalness: 0.1 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x33373a, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide }),
  glass: new THREE.MeshStandardMaterial({ color: 0x07090c, roughness: 0.1, metalness: 0.8 }),
});

// avant vers -z
function build(scout) {
  const m = mats(), g = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true;
    g.add(o);
    return o;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  if (scout) {
    add(new THREE.CapsuleGeometry(0.13, 1.3, 4, 12), m.grey, 0, 0, 0, Math.PI / 2);
    add(box(3.1, 0.04, 0.32), m.grey, 0, 0.12, -0.15);
    add(box(0.9, 0.03, 0.2), m.grey, 0, 0.05, 0.8);
    add(box(0.03, 0.35, 0.22), m.grey, 0, 0.2, 0.8);
    add(new THREE.SphereGeometry(0.1, 12, 8), m.glass, 0, -0.15, -0.3);
  } else {
    const s = new THREE.Shape([[0, -1.5], [1.25, 0.9], [1.25, 1.15], [-1.25, 1.15], [-1.25, 0.9]].map(([x, y]) => new THREE.Vector2(x, y)));
    const wing = add(new THREE.ExtrudeGeometry(s, { depth: 0.09, bevelEnabled: false }), m.dark, 0, 0.04, 0, Math.PI / 2);
    wing.position.y = 0.045;
    add(new THREE.CapsuleGeometry(0.2, 1.9, 4, 12), m.dark, 0, 0, -0.2, Math.PI / 2);
    for (const x of [-1.2, 1.2]) add(box(0.03, 0.5, 0.35), m.dark, x, 0.05, 1);
  }
  const prop = add(box(0.7, 0.05, 0.03), m.dark, 0, 0, scout ? -0.85 : 1.25);
  return { root: g, prop };
}

export class AirTarget {
  // plan : { orbit: { x, z, r, y, a, dir } } ou { from: Vector3, to: { x, z }, delay }
  constructor(scene, name, speed, plan) {
    Object.assign(this, { kind: 'air', name, speed, plan, scene });
    this.alive = true; this.found = true; this.leaked = false; // suivis par le radar : toujours connus
    this.hp = this.maxHp = 1;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    Object.assign(this, build(!!plan.orbit));
    ownHeat(this.root, makeHeat(0.7));
    scene.add(this.root);
    this.delay = plan.delay ?? 0;
    if (plan.orbit) this.a = plan.orbit.a; else this.pos.copy(plan.from);
    this.fly(1e-3);
  }

  get x() { return this.pos.x; }
  get y() { return this.pos.y; }
  get z() { return this.pos.z; }
  get airborne() { return this.alive && this.delay <= 0; }
  distance(p) { return this.airborne ? this.pos.distanceTo(p) : Infinity; }

  // distance restante avant l'impact (m), pour un drone d'attaque
  get left() { return this.plan.to ? Math.hypot(this.plan.to.x - this.pos.x, this.plan.to.z - this.pos.z) : null; }

  fly(dt) {
    const { orbit, to } = this.plan, p = this.pos;
    let bank = 0;
    if (orbit) {
      this.a += (orbit.dir * this.speed * dt) / orbit.r;
      p.set(orbit.x + Math.cos(this.a) * orbit.r, orbit.y, orbit.z + Math.sin(this.a) * orbit.r);
      this.vel.set(-Math.sin(this.a), 0, Math.cos(this.a)).multiplyScalar(orbit.dir * this.speed);
      bank = -orbit.dir * Math.atan(this.speed ** 2 / (orbit.r * 9.81));
    } else {
      const g = getHeight(to.x, to.z), d = this.left;
      this.vel.set(to.x - p.x, d < DIVE ? g - p.y : 0, to.z - p.z).setLength(this.speed);
      p.addScaledVector(this.vel, dt);
    }
    const v = this.vel;
    this.root.position.copy(p);
    this.root.rotation.set(Math.atan2(v.y, Math.hypot(v.x, v.z)), Math.atan2(-v.x, -v.z), bank, 'YXZ');
    this.prop.rotation.z += dt * 70;
    this.root.visible = this.delay <= 0;
  }

  // renvoie 'impact' (il a atteint nos lignes) ou 'crash' (l'épave touche le sol)
  update(dt) {
    if (this.gone) return null;
    if (this.alive) {
      if (this.delay > 0) { this.delay -= dt; return null; }
      this.fly(dt);
      if (this.plan.to && (this.left < 4 || this.pos.y < getHeight(this.pos.x, this.pos.z) + 1)) {
        this.alive = false; this.leaked = true; this.hide();
        return 'impact';
      }
      return null;
    }
    this.vel.y -= 9.81 * dt;
    this.pos.addScaledVector(this.vel, dt);
    this.root.position.copy(this.pos);
    this.root.rotation.x += dt * 2; this.root.rotation.z += dt * 5;
    if (this.pos.y > getHeight(this.pos.x, this.pos.z)) return null;
    this.hide();
    return 'crash';
  }

  shootDown() { this.alive = false; this.vel.multiplyScalar(0.5); }
  hide() { this.gone = true; this.root.visible = false; }
  updateHeat() { /* température constante */ }
  dispose() { this.scene.remove(this.root); }
}
