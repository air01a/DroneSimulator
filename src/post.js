// VTOL laissé en vol stationnaire pendant qu'on pilote un autre drone : il continue de voir la personne marquée.
import * as THREE from 'three';
import { vtolModel } from './drone.js';

export class Post {
  constructor(scene, models) { this.scene = scene; this.models = models; this.list = []; }

  deploy(drone) {
    this.clear();
    const { group, props } = vtolModel(this.models.drones.wing), root = new THREE.Group();
    root.add(group);
    root.position.copy(drone.pos); root.rotation.y = drone.yaw;
    this.scene.add(root);
    this.list = [{ root, props, type: 'vtol', pos: drone.pos.clone(), yaw: drone.yaw, charge: drone.charge, throttle: 0.5, t: 0 }];
  }

  get active() { return this.list[0] ?? null; }

  // rend le VTOL au pilote
  take() { const p = this.active; this.clear(); return p; }
  clear() { for (const p of this.list) this.scene.remove(p.root); this.list = []; }

  update(dt) {
    for (const p of this.list) {
      p.t += dt;
      p.root.position.y = p.pos.y + Math.sin(p.t * 0.9) * 0.1;
      for (const q of p.props) if (!q.userData.pusher) (q.userData.blades ?? q).rotation.y += dt * 60;
    }
  }
}
