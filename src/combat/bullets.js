// Balles du drone tireur, en vol : une petite traînée lumineuse. Vol calculé pas à pas (ballistics.js) ; les murs, les arbres
// et les véhicules arrêtent la balle, une personne la ralentit sans l'arrêter.
import * as THREE from 'three';
import { weather } from '../world/weather.js';
import { WATER_Y } from '../world/terrain.js';
import { BULLET, fly } from './ballistics.js';

const STEP = 0.15;      // m entre deux tests de contact
const LIFE = 4;         // s
const Z = new THREE.Vector3(0, 0, 1);

export class Bullets {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.geo = new THREE.CylinderGeometry(0.012, 0.012, 1.6, 5).rotateX(Math.PI / 2).translate(0, 0, -0.8);
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 1), transparent: true, opacity: 0.55, depthWrite: false });
  }

  fire(pos, dir, carried) {
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.position.copy(pos); mesh.quaternion.setFromUnitVectors(Z, dir);
    mesh.userData.noAO = true;
    this.scene.add(mesh);
    this.list.push({ mesh, pos: pos.clone(), from: pos.clone(), vel: dir.clone().multiplyScalar(BULLET.speed).add(carried), t: 0, victims: [] });
  }

  clear() {
    for (const b of this.list) this.scene.remove(b.mesh);
    this.list = [];
  }

  // find(p, victims) : personne touchée au point p, hors celles déjà traversées ; hit(person, balle) : à chaque personne touchée.
  // Renvoie les balles arrêtées, avec `obstacle` et `water`
  update(dt, world, { find, hit }) {
    const done = [];
    this.list = this.list.filter((b) => {
      const n = Math.max(1, Math.ceil((b.vel.length() * dt) / STEP)), h = dt / n;
      let stop = false;
      for (let i = 0; i < n && !stop; i++) {
        fly(b.pos, b.vel, weather.wind, h);
        b.t += h;
        const { x, y, z } = b.pos;
        b.obstacle = world.hit(x, y, z, 0.03);
        b.water = world.terrain(x, z) < WATER_Y && y < WATER_Y;
        if (b.obstacle || b.water || y <= world.surface(x, z) || b.t > LIFE) { stop = true; break; }
        const who = find(b.pos, b.victims);
        if (!who) continue;
        hit(who, b);
        b.victims.push(who);
        b.vel.multiplyScalar(BULLET.pierce);
        if (b.victims.length >= BULLET.bodies) stop = true;
      }
      if (stop) { this.scene.remove(b.mesh); done.push(b); return false; }
      b.mesh.position.copy(b.pos);
      b.mesh.quaternion.setFromUnitVectors(Z, b.vel.clone().normalize());
      return true;
    });
    return done;
  }
}
