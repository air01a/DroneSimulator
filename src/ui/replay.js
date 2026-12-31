// Replay de la dernière frappe : les secondes autour de l'impact, au ralenti et vues de l'extérieur, jeu en pause.
//  - sample() enregistre en continu les objets mobiles (drone, grenades, convois, drones ennemis) ;
//  - mark(), appelé juste avant les dégâts, garde l'aspect intact des cibles proches ;
//  - start() remet la scène comme avant l'impact, update() la rejoue, stop() rend la scène telle qu'elle était.
// Seul le cratère, creusé dans le terrain, est déjà visible avant l'impact.
import * as THREE from 'three';
import { getHeight } from '../world/terrain.js';
import { AFTER, BEFORE, around, speedAt } from './replayTime.js';

const NEAR = 45;        // m : cibles dont l'aspect est gardé
const READY = 1.3;      // s après l'impact : le temps que les explosions secondaires soient connues
const EVERY = 1 / 40;   // s entre deux enregistrements
const LOGGED = ['explode', 'vehicleBlast', 'shockwave', 'jet', 'addFire', 'later'];
const FX = ['columns', 'vfires', 'bursts', 'timers', 'waves', 'jets'];

const snap = (nodes) => nodes.map((o) => ({ o, parent: o.parent, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(), v: o.visible, m: o.material }));
function restore(list) {
  for (const r of list) {
    if (r.o.parent !== r.parent) { if (r.parent) r.parent.add(r.o); else r.o.removeFromParent(); }
    r.o.position.copy(r.p); r.o.quaternion.copy(r.q); r.o.scale.copy(r.s); r.o.visible = r.v;
    if (r.m) r.o.material = r.m;
  }
}
const nodesOf = (root) => { const out = []; root.traverse((o) => out.push(o)); return out; };

export class Replay {
  constructor(game) {
    Object.assign(this, game); // scene, camera, drone, targets, missions, damage, effects, colliders, bombs, bullets, blood
    this.time = 0; this.next = 0;
    this.past = [];      // enregistrements récents
    this.last = null;    // dernière frappe
    this.on = null;      // replay en cours
    this.watchEffects();
  }

  // note les effets demandés par le jeu (pas ceux qu'un effet déclenche lui-même) pour les rejouer
  watchEffects() {
    const fx = this.effects;
    let depth = 0;
    const wrap = (obj, name, log) => {
      const f = obj[name];
      obj[name] = (...args) => {
        const age = this.last ? this.time - this.last.at : Infinity;
        if (log && !depth && !this.on && age < AFTER) this.last.fx.push({ t: age, f, obj, args: args.map((a) => (a?.isVector3 ? a.clone() : a)) });
        depth++;
        try { return f.apply(obj, args); } finally { depth--; }
      };
    };
    for (const n of LOGGED) wrap(fx, n, true);
    wrap(fx.sparks, 'burst', true);
    wrap(this.blood, 'hit', true);
    wrap(fx, 'update', false);
  }

  clear() { this.last = null; this.past = []; }

  record() {
    const d = this.drone, movers = [];
    const add = (o) => movers.push({ o, p: o.position.clone(), q: o.quaternion.clone(), v: o.visible });
    for (const v of this.targets.vehicles) if (v.running) add(v.mesh);
    for (const o of this.missions.objs) if (o.kind === 'air' && !(o.delay > 0)) add(o.root);
    for (const c of this.crowd?.cars ?? []) if (c.running) add(c.mesh);
    for (const b of [...this.bombs.list, ...this.bullets.list]) add(b.mesh);
    return { t: this.time, type: d.type, p: d.root.position.clone(), q: d.model.quaternion.clone(), v: d.alive, movers };
  }

  // à appeler à chaque image du jeu
  sample(dt) {
    this.time += dt;
    if (this.time < this.next) return;
    this.next = this.time + EVERY;
    const s = this.record(), { last } = this;
    this.past.push(s);
    while (this.past[0].t < this.time - BEFORE - 0.5) this.past.shift();
    if (last && this.time - last.at < AFTER) last.path.push(s);
  }

  // frappe en pos, avant les dégâts. actor : grenade larguée (null : le drone lui-même explose)
  mark(pos, actor = null) {
    const near = (o, d = NEAR) => Math.hypot(o.x - pos.x, o.z - pos.z) < d, roots = [];
    for (const v of this.targets.vehicles) if (v.alive && near(v)) roots.push(v.mesh);
    for (const o of this.missions.objs) if (o.root && o.kind !== 'vehicle' && o.kind !== 'air' && o.alive && near(o)) roots.push(o.root);
    for (const c of this.crowd?.cars ?? []) if (c.alive && near(c)) roots.push(c.mesh);
    const soldiers = [...this.targets.soldiers.list, ...(this.crowd?.people ?? [])].filter((s) => s.alive && near(s, 20));
    const end = this.record(); // position exacte de l'impact
    if (actor) end.movers.push({ o: actor, p: pos.clone(), q: actor.quaternion.clone(), v: true }); else { end.p.copy(pos); end.v = true; }
    const fx = this.effects;
    this.last = {
      at: this.time, pos: pos.clone(), actor, soldiers, fx: [], path: [...this.past, end],
      before: snap([...roots.flatMap(nodesOf), ...soldiers.flatMap((s) => nodesOf(s.obj))]),
      blood: this.blood.save(), scene: new Set(this.scene.children), lists: Object.fromEntries(FX.map((k) => [k, [...fx[k]]])),
    };
  }

  get ready() { return !!this.last && !this.on && this.time - this.last.at > READY; }

  // ---- Lecture
  start() {
    if (!this.ready) return false;
    const { last: L, scene, effects: fx, drone } = this;
    // état présent, à rendre à la fin
    const movers = new Set(L.path.flatMap((s) => s.movers.map((m) => m.o)));
    const nodes = [...new Set([...L.before.map((r) => r.o), ...movers])];
    const now = {
      nodes: snap(nodes), lists: Object.fromEntries(FX.map((k) => [k, fx[k]])),
      drone: { p: drone.root.position.clone(), v: drone.root.visible, bodies: Object.values(drone.bodies).map((b) => ({ b, v: b.group.visible, q: b.group.quaternion.clone() })) },
      deaths: L.soldiers.filter((s) => s.dead).map((s) => ({ s, t: s.actions.death.time, paused: s.actions.death.paused })),
      cam: { p: this.camera.position.clone(), q: this.camera.quaternion.clone(), fov: this.camera.fov },
      children: new Set(scene.children), blood: this.blood.save(),
    };
    this.blood.load(L.blood);
    // ce qui est apparu depuis l'impact est caché ; épaves et traces reviendront à l'impact
    const lasting = new Set([...this.targets.vehicles.map((v) => v.mesh), ...this.damage.marks]);
    now.hidden = scene.children.filter((o) => !L.scene.has(o) && !movers.has(o) && !o.isLight).map((o) => ({ o, v: o.visible, lasting: lasting.has(o) }));
    now.hidden.push(...[...this.bombs.list, ...this.bullets.list].filter((b) => !movers.has(b.mesh)).map(({ mesh }) => ({ o: mesh, v: mesh.visible })));
    for (const h of now.hidden) h.o.visible = false;
    restore(L.before);
    for (const k of FX) fx[k] = k === 'columns' || k === 'vfires' ? [...L.lists[k]] : [];
    fx.sparks.age.fill(1e9); fx.flash.intensity = 0;
    const t0 = Math.max(-BEFORE, L.path[0].t - L.at);
    this.on = { t: t0, now, movers, hit: false, fx: 0, fov: 0, shake: 0, eye: this.viewpoint(L), look: null };
    this.pose(0);
    return true;
  }

  // point de vue : de côté, à l'écart de l'explosion, sans obstacle jusqu'à l'impact ni jusqu'à l'approche
  viewpoint(L) {
    const at = (t) => this.where(around(L.path, L.at + t));
    const p = L.pos, from = at(-0.8), wide = L.before.length > 0 || p.y - getHeight(p.x, p.z) > 8;
    const back = Math.hypot(from.x - p.x, from.z - p.z) > 1 ? Math.atan2(from.z - p.z, from.x - p.x) : 0.8;
    const aim = p.clone().setY(p.y + 1), early = at(-0.4);
    for (const dist of wide ? [20, 15, 28] : [14, 10, 22]) {
      for (const h of [4, 8, 14]) {
        for (const a of [1.1, -1.1, 1.6, -1.6, 0.7, -0.7, 2.2, -2.2, 0, 3.1]) {
          const eye = new THREE.Vector3(p.x + Math.cos(back + a) * dist, 0, p.z + Math.sin(back + a) * dist);
          eye.y = Math.max(getHeight(eye.x, eye.z) + 1.6, p.y + h);
          if (!this.colliders.hit(eye.x, eye.y, eye.z, 1) && this.clear2(eye, aim, 5) && this.clear2(eye, early, 2)) return eye;
        }
      }
    }
    return new THREE.Vector3(p.x + 9, Math.max(p.y, getHeight(p.x, p.z)) + 28, p.z + 9);
  }

  // rien entre a et b, jusqu'à `stop` mètres de b ?
  clear2(a, b, stop) {
    const n = Math.ceil(a.distanceTo(b)), q = new THREE.Vector3();
    for (let i = 1; i < n - stop; i++) {
      q.lerpVectors(a, b, i / n);
      if (q.y < getHeight(q.x, q.z) + 0.2 || this.colliders.hit(q.x, q.y, q.z, 0.3)) return false;
    }
    return true;
  }

  // position de l'objet qui frappe : la grenade, sinon le drone
  where({ a, b, u }) {
    const { actor } = this.last, get = (s) => (actor ? s.movers.find((m) => m.o === actor)?.p : s.p);
    const pb = get(b) ?? get(a) ?? b.p, pa = get(a) ?? pb;
    return pa.clone().lerp(pb, u);
  }

  // place les objets mobiles à l'instant courant
  pose(dt) {
    const { last: L, on, drone, scene } = this, w = around(L.path, L.at + on.t), body = drone.bodies[w.b.type];
    const seen = new Map(w.a.movers.map((m) => [m.o, m]));
    for (const o of on.movers) {
      const m = w.b.movers.find((x) => x.o === o), prev = seen.get(o);
      const gone = on.hit && (o === L.actor || on.now.nodes.some((r) => r.o === o && !r.parent)); // explosé ou devenu épave
      if ((!m && !prev) || gone) { if (this.bombLike(o) || gone) o.visible = false; continue; }
      const z = m ?? prev, a = prev ?? z;
      if (!o.parent) scene.add(o);
      o.position.lerpVectors(a.p, z.p, w.u); o.quaternion.slerpQuaternions(a.q, z.q, w.u); o.visible = z.v;
    }
    drone.root.position.lerpVectors(w.a.p, w.b.p, w.u);
    for (const b of Object.values(drone.bodies)) b.group.visible = b === body;
    body.group.quaternion.slerpQuaternions(w.a.q, w.b.q, w.u);
    drone.root.visible = w.b.v && !(on.hit && !L.actor);
    for (const p of body.props) (p.userData.blades ?? p).rotation.y += dt * 90;
  }
  bombLike(o) { return o === this.last.actor || !this.on.now.children.has(o); }

  // avance d'une image ; renvoie false quand le replay est terminé
  update(real) {
    const { on, last: L, camera, effects: fx } = this;
    if (!on) return false;
    const dt = real * speedAt(on.t);
    on.t += dt;
    if (on.t >= 0 && !on.hit) this.impact();
    this.pose(dt);
    while (on.fx < L.fx.length && L.fx[on.fx].t <= on.t) { const e = L.fx[on.fx++]; e.f.apply(e.obj, e.args.map((a) => (a?.isVector3 ? a.clone() : a))); }
    for (const { s } of on.now.deaths) if (on.hit) s.mixer.update(dt);
    fx.update(dt, camera.position, this.night());
    this.blood.update(dt);
    // caméra fixe : elle garde ensemble la cible et ce qui arrive dessus, et resserre à mesure de l'approche
    const goal = L.pos.clone().setY(L.pos.y + 0.8).sub(on.eye), d = goal.length();
    const come = (on.hit ? L.pos.clone() : this.where(around(L.path, L.at + on.t))).sub(on.eye);
    const apart = on.hit ? 0 : Math.min(goal.angleTo(come), 0.75); // rad, au-delà le drone entrera dans le champ
    const look = goal.clone().normalize().lerp(come.normalize(), apart > 0 ? 0.5 * apart / goal.angleTo(come) : 0).multiplyScalar(d).add(on.eye);
    on.look = on.look ? on.look.lerp(look, 1 - Math.exp(-9 * real)) : look;
    const fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(apart * 1.15 + 2 * Math.atan(4.5 / d)), 14, 65);
    on.fov = on.fov ? on.fov + (fov - on.fov) * (1 - Math.exp(-6 * real)) : fov;
    on.shake = Math.max(0, on.shake - real * 0.35);
    const j = () => (Math.random() - 0.5) * on.shake * 0.4;
    camera.position.set(on.eye.x + j(), on.eye.y + j(), on.eye.z + j());
    camera.fov = on.fov; camera.updateProjectionMatrix();
    camera.lookAt(on.look);
    return on.t < AFTER;
  }

  impact() {
    const { on } = this;
    on.hit = true; on.shake = 0.7;
    const men = new Set(on.now.deaths.flatMap(({ s }) => nodesOf(s.obj).slice(1))); // squelettes : animés par la chute
    restore(on.now.nodes.filter((r) => !men.has(r.o) && !on.movers.has(r.o)));
    for (const r of on.now.nodes) if (on.movers.has(r.o) && !r.parent) r.o.removeFromParent();
    for (const h of on.now.hidden) if (h.lasting) h.o.visible = h.v;
    for (const { s } of on.now.deaths) { const a = s.actions.death; a.time = 0; a.paused = false; a.enabled = true; }
  }

  // fin, ou interruption : la scène redevient exactement celle du jeu
  stop() {
    const { on, scene, effects: fx, drone, camera } = this;
    if (!on) return;
    const { now } = on;
    for (const o of [...scene.children]) if (!now.children.has(o)) { scene.remove(o); if (o.isSprite || o.isPoints) o.material.dispose(); }
    this.blood.load(now.blood);
    for (const k of FX) fx[k] = now.lists[k];
    fx.sparks.age.fill(1e9); fx.flash.intensity = 0;
    for (const { s, t, paused } of now.deaths) { const a = s.actions.death; a.time = t; a.paused = paused; }
    restore(now.nodes);
    for (const h of now.hidden) h.o.visible = h.v;
    drone.root.position.copy(now.drone.p); drone.root.visible = now.drone.v;
    for (const { b, v, q } of now.drone.bodies) { b.group.visible = v; b.group.quaternion.copy(q); }
    camera.position.copy(now.cam.p); camera.quaternion.copy(now.cam.q); camera.fov = now.cam.fov; camera.updateProjectionMatrix();
    this.on = null;
  }
}
