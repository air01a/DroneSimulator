// Grenades larguées : chute balistique (gravité, traînée), impact au sol, sur un obstacle ou un véhicule.
import * as THREE from 'three';
import { WATER_Y } from './terrain.js';
import { vogMesh, rkgMesh } from './drone.js';

const G = 9.81;
const DRAG = 0.004; // traînée quadratique (1/m) : grenade empennée, quasi balistique

// point d'impact prévu (relief seul) pour un largage depuis p à la vitesse v ; renvoie { point, time } ou null.
// path (facultatif) : tableau rempli de points de la trajectoire [x, y, z, x, y, z…]
export function predictImpact(p, v, ground, out = new THREE.Vector3(), path = null) {
  if (path) path.length = 0;
  let k = 0;
  const pos = p.clone(), vel = v.clone();
  if (path) path.push(p.x, p.y, p.z);
  const h = 0.02;
  for (let t = 0; t < 20; t += h) {
    const sp = vel.length();
    vel.y -= G * h;
    vel.addScaledVector(vel, -DRAG * sp * h);
    pos.addScaledVector(vel, h);
    if (path && k++ % 4 === 0) path.push(pos.x, pos.y, pos.z);
    const g = Math.max(ground(pos.x, pos.z), WATER_Y);
    if (pos.y <= g) {
      out.set(pos.x, g, pos.z);
      if (path) path.push(pos.x, g, pos.z);
      return { point: out, time: t + h };
    }
  }
  return null;
}

export class Bombs {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
  }

  release({ pos, vel, weapon }) {
    const mesh = weapon === 'rkg' ? rkgMesh() : vogMesh();
    mesh.scale.setScalar(weapon === 'rkg' ? 1 : 1.25);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.list.push({ mesh, pos: pos.clone(), vel: vel.clone(), weapon, t: 0, spin: Math.random() * 6 });
  }

  clear() {
    for (const b of this.list) this.scene.remove(b.mesh);
    this.list = [];
  }

  // renvoie les impacts : [{ pos, obstacle, water, weapon }]
  update(dt, world, touches) {
    const out = [];
    this.list = this.list.filter((b) => {
      b.t += dt;
      const n = Math.max(1, Math.ceil((b.vel.length() * dt) / 0.2));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        const sp = b.vel.length();
        b.vel.y -= G * h;
        b.vel.addScaledVector(b.vel, -DRAG * sp * h);
        b.pos.addScaledVector(b.vel, h);
        const obstacle = world.hit(b.pos.x, b.pos.y, b.pos.z, 0.06);
        const terrain = world.terrain(b.pos.x, b.pos.z);
        const water = terrain < WATER_Y && b.pos.y < WATER_Y;
        if (obstacle || water || b.pos.y <= world.surface(b.pos.x, b.pos.z) || touches(b.pos, 0.1) || b.t > 30) {
          out.push({ pos: b.pos.clone(), obstacle, water, weapon: b.weapon });
          this.scene.remove(b.mesh);
          return false;
        }
      }
      // la grenade s'oriente dans le sens de la chute (empennage en haut) et tourne un peu sur elle-même
      b.mesh.position.copy(b.pos);
      b.spin += dt * 6;
      const dir = b.vel.clone().normalize().negate();
      b.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.spin));
      return true;
    });
    return out;
  }
}
