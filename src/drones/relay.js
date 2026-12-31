// Relais radio : une fois activé, le drone relais reste en vol stationnaire et prolonge la liaison (link.js).
// Il présente aux tireurs la même interface qu'un drone (state, pos, vel, cfg) et peut être abattu.
import * as THREE from 'three';
import { DRONE_TYPES, relayModel } from './drone.js';
import { getHeight, WATER_Y } from '../world/terrain.js';

const MAX = 2; // relais en vol en même temps ; au-delà, le plus ancien est retiré

// drone laissé seul en vol stationnaire ; model : { group, props } (relais ici, VTOL dans post.js)
export class Hover {
  constructor(scene, type, model, pos, yaw, hp) {
    this.type = type; this.cfg = DRONE_TYPES[type];
    this.throttle = 0.5; this.yaw = yaw; // ce qu'entend et voit l'ennemi
    this.pos = pos.clone();
    this.vel = new THREE.Vector3();
    this.hp = hp;
    this.state = 'flying';
    this.quality = 1;          // liaison base → relais, tenue à jour par link.js
    this.fire = { hits: 0 };   // coups au but reçus pendant l'image en cours
    this.t = Math.random() * 6;
    const { group, props } = model;
    this.props = props.filter((p) => !p.userData.pusher); // hélice propulsive du VTOL : à l'arrêt
    this.root = new THREE.Group();
    this.root.add(group);
    this.root.rotation.y = yaw;
    this.root.position.copy(pos);
    scene.add(this.root);
  }

  get alive() { return this.state === 'flying'; }

  // renvoie 'down' quand il est abattu, 'crash' quand il touche le sol
  update(dt) {
    this.t += dt;
    let out = null;
    for (; this.fire.hits > 0; this.fire.hits--) {
      if (this.state !== 'flying') continue;
      this.hp -= Math.random() < 0.25 ? 3 : 1;
      if (this.hp <= 0) { this.state = 'falling'; out = 'down'; }
    }
    if (this.state === 'falling') {
      this.vel.y -= 9.81 * dt;
      this.pos.addScaledVector(this.vel, dt);
      this.root.rotation.x += dt * 2.5; this.root.rotation.z += dt * 1.7;
      if (this.pos.y <= Math.max(getHeight(this.pos.x, this.pos.z), WATER_Y)) { this.state = 'destroyed'; out = 'crash'; }
    }
    this.root.position.copy(this.pos);
    if (this.alive) this.root.position.y += Math.sin(this.t * 0.9) * 0.15;
    this.props.forEach((p, i) => { (p.userData.blades ?? p).rotation.y += dt * 60 * (i % 2 ? -1 : 1); });
    return out;
  }
}

export class Relays {
  constructor(scene, models) { this.scene = scene; this.models = models; this.list = []; }

  get active() { return this.list.filter((r) => r.alive); }

  deploy(drone) {
    if (this.active.length >= MAX) this.remove(this.active[0]);
    const r = new Hover(this.scene, 'relay', relayModel(this.models.drones.bomber), drone.pos, drone.yaw, drone.hp);
    this.list.push(r);
    return r;
  }

  remove(r) {
    this.scene.remove(r.root);
    this.list = this.list.filter((o) => o !== r);
  }

  clear() { for (const r of [...this.list]) this.remove(r); }

  // évènements : [{ type: 'down' | 'crash', pos }]
  update(dt) {
    const out = [];
    for (const r of [...this.list]) {
      const type = r.update(dt);
      if (type) out.push({ type, pos: r.pos.clone() });
      if (type === 'crash') this.remove(r);
    }
    return out;
  }
}

// cible aérienne la plus proche d'un tireur : le drone du joueur, un relais ou le VTOL en poste. Hauteur comprise : un
// drone posté très haut ne détourne pas les tirs. notice : part de la distance habituelle à laquelle il se remarque
export function nearestTarget(x, z, drone, relays) {
  const y = getHeight(x, z), far = (o) => Math.hypot(o.pos.x - x, o.pos.y - y, o.pos.z - z) / (o.notice ?? 1);
  let best = drone, d = drone.state === 'flying' ? far(drone) : Infinity;
  for (const r of relays) {
    const dr = far(r);
    if (dr < d) { best = r; d = dr; }
  }
  return best;
}
