// VTOL de reconnaissance laissé en vol stationnaire pendant qu'on pilote un autre drone. Il continue de transmettre ce qu'il voit,
// sa batterie se vide, l'ennemi peut l'abattre, et on le reprend en main depuis la base.
import { vtolModel } from '../drones/drone.js';
import { Hover } from '../drones/relay.js';
import { hoverDrain } from '../drones/battery.js';

const NOTICE = 0.4;   // haut, immobile et discret : l'ennemi ne le remarque qu'à 40 % de la distance habituelle
const SINK = 4;       // m/s : descente, batterie vide

export class Post {
  constructor(scene, models) { this.scene = scene; this.models = models; this.list = []; }

  deploy(drone, sensor) {
    this.clear();
    const p = new Hover(this.scene, 'vtol', vtolModel(this.models.drones.wing), drone.pos, drone.yaw, drone.hp);
    // away : voir Missions.watch() ; linked : il transmet encore
    Object.assign(p, { charge: drone.charge, sensor, notice: NOTICE, away: true, linked: true, linkT: 0, quiet: 0 });
    this.list = [p];
  }

  // en vol, que l'on puisse ou non recevoir ses images
  get active() { return this.list.find((p) => p.alive) ?? null; }
  // en vol et relié à la base
  get watching() { const p = this.active; return p?.linked ? p : null; }

  // rend le VTOL au pilote
  take() { const p = this.active; this.clear(); return p; }
  clear() { for (const p of this.list) this.scene.remove(p.root); this.list = []; }

  // battery : autonomie selon la difficulté ; surface(x, z) : hauteur du sol ; reaches(p) : liaison avec la base ?
  // évènements : [{ type, pos }], type : low (10 %), empty, landed, hit, down, crash, cut, back
  update(dt, { battery = 1, surface, reaches }) {
    const out = [];
    for (const p of [...this.list]) {
      const say = (type) => out.push({ type, pos: p.pos.clone() });
      if (p.alive) {
        const b = hoverDrain('vtol', p.charge, dt, battery);
        p.charge = b.charge;
        if (b.event) say(b.event);
        if (p.charge <= 0) p.pos.y -= SINK * dt;
        if ((p.linkT -= dt) <= 0) {
          p.linkT = 0.5;
          const ok = reaches(p);
          if (ok !== p.linked) { p.linked = ok; say(ok ? 'back' : 'cut'); }
        }
        p.quiet -= dt;
        if (p.fire.hits && p.quiet <= 0) { p.quiet = 5; say('hit'); } // une annonce toutes les 5 s au plus
      }
      if (p.alive && p.charge <= 0 && p.pos.y <= surface(p.pos.x, p.pos.z) + p.cfg.landed) { say('landed'); this.scene.remove(p.root); this.list = this.list.filter((o) => o !== p); continue; }
      const type = p.update(dt);
      if (type) say(type);
      if (type === 'crash') { this.scene.remove(p.root); this.list = this.list.filter((o) => o !== p); }
    }
    return out;
  }
}
