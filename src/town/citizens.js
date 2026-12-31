// Habitants du bourg (mission civile) : la cible, les passants et les voitures. Chacun vaque à ses occupations, lève la tête
// quand il entend un drone, puis court s'abriter dans le bâtiment le plus proche. Règles de l'ouïe et de la peur : manhunt.js.
import * as THREE from 'three';
import { FIELD_ANGLE, fromUV, getHeight, toUV } from '../world/terrain.js';
import { FEAR, PEOPLE, fearAfter, hearing } from '../missions/manhunt.js';
import {
  BENCHES, BUILDINGS, CAR, DOORS, EXIT, LEVEL, LOOP, PARKED, ROAD_HALF, SEATS, SPOTS, WALK, WAY_HALF, blocked, doorOf, field, follow, onApron, onPlaza, refugeFrom, roadGap, wayNear,
} from './townPlan.js';
import { makePerson } from './peopleRig.js';
import { HEAT, makeHeat, ownHeat } from '../render/sensors.js';
import { cooled } from '../world/night.js';
import { difficulty } from '../core/difficulty.js';
import { weather } from '../world/weather.js';

const R = Math.random;
const rr = (a, b) => a + (b - a) * R();
const pick = (list) => list[Math.floor(R() * list.length)];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const heading = (du, dv) => Math.atan2(-du, -dv);   // cap d'un personnage (0 : vers le nord, -v)
const SIT = { hip: 0.56 };                           // hauteur des hanches d'une personne assise (m)
const HIDE = [15, 25], HIDE_MAX = 90;                // s de calme avant de ressortir ; au-delà de HIDE_MAX, la cible tente sa chance
const TRAFFIC = 4;
export const BLAST = 5;                              // m : rayon mortel de la charge pour une personne à découvert

export const groundAt = (u, v, x, z) => {
  const d = roadGap(u, v), y = getHeight(x, z);
  return y + (onPlaza(u, v) || onApron(u, v) ? 0.13 : d < ROAD_HALF ? 0.05 : d < ROAD_HALF + WALK ? 0.13 : wayNear(u, v).d < WAY_HALF ? 0.06 : 0);
};

// ---------------------------------------------------------------- Une personne

export class Person {
  static bleed = null; // (personne, origine du coup, point touché) : affichage du sang, posé par main.js

  constructor(scene, kit, { model, tint = 0, target = false }) {
    Object.assign(this, { model, target, traits: PEOPLE[model], ...makePerson(kit.people[model], tint) });
    this.obj = this.object;            // nom attendu par le replay
    this.scale = this.obj.scale.x;
    this.heat = ownHeat(this.obj, makeHeat(HEAT.soldier));
    this.alive = true; this.dead = false;
    this.fear = 0; this.state = 'idle'; this.wait = rr(2, 12); this.speed = 0;
    this.known = 0;                    // traits révélés par la caméra (spotter.js)
    this.u = 0; this.v = 0; this.yaw = R() * 6.28; this.x = 0; this.z = 0; this.y = LEVEL;
    this.acc = 1; this.far = 1; this.gait = rr(0.92, 1.1);
    this.hipY = this.body.hips.y * this.scale;
    this.anim = 'idle';
    scene.add(this.obj);
  }

  get outside() { return this.state !== 'inside' && this.state !== 'incar'; }

  // idle (debout, marche ou course selon la vitesse), sit, death
  setAnim(name) {
    if (this.anim === name) return;
    this.anim = name;
    if (name === 'sit') this.body.sit([rr(-0.06, 0.06), rr(-0.06, 0.06)]);
    if (name === 'death') this.actions.death.reset().fadeIn(0.15).play();
  }

  // angle vers un point du ciel
  lookUp(p) { return Math.min(0.9, Math.atan2(p.y - this.y - 1.6, Math.hypot(p.x - this.x, p.z - this.z))); }

  place() {
    [this.x, this.z] = fromUV(this.u, this.v);
    this.y = groundAt(this.u, this.v, this.x, this.z);
    this.obj.position.set(this.x, this.anim === 'sit' ? this.y + SIT.hip - this.hipY : this.y, this.z);
    this.obj.rotation.y = this.yaw - FIELD_ANGLE;
    this.obj.visible = this.outside;
  }

  animate(dt, dist) {
    if (this.dead) {
      this.heat.base.value = cooled(HEAT.soldier, HEAT.corpse, this.deadT += dt, 60);
      if (this.actions.death.time < this.actions.death.getClip().duration) this.mixer.update(dt);
      return;
    }
    if (!this.outside || this.anim === 'sit') return;
    this.acc += dt;
    if (this.acc < (dist > 400 ? 0.2 : dist > 150 ? 0.05 : 0)) return;
    const up = this.state === 'alert' && this.source ? this.lookUp(this.source) : 0;
    this.gaze = (this.gaze ?? 0) + (up - (this.gaze ?? 0)) * Math.min(1, this.acc * 5);
    this.body.move(this.acc, this.speed, this.gaze);
    this.acc = 0;
  }

  // at : point touché par une balle (null : explosion)
  kill(from, at = null) {
    this.alive = false; this.dead = true; this.deadT = 0; this.speed = 0;
    if (this.state === 'inside' || this.state === 'incar') { this.state = 'dead'; this.obj.visible = false; return; }
    Person.bleed?.(this, from, at);
    this.state = 'dead';
    this.yaw = wrap(Math.atan2(this.x - from.x, this.z - from.z) + FIELD_ANGLE);
    this.setAnim('death');
  }

  dispose(scene) {
    this.mixer.stopAllAction();
    scene.remove(this.obj);
    this.obj.traverse((o) => { if (o.isMesh) { o.material.dispose(); o.skeleton.dispose(); } });
  }
}
// ---------------------------------------------------------------- Une voiture

class Car {
  constructor(scene, colliders, kit, model, { u, v, yaw }, path = null) {
    this.mesh = kit.cars[model % kit.cars.length].clone();
    this.heat = ownHeat(this.mesh, makeHeat(path ? HEAT.running : HEAT.parked));
    this.col = colliders.dynamicBox(this, CAR.l / 2, CAR.w / 2, CAR.h);
    this.speed = 0; this.max = 8; this.alive = true;
    Object.assign(this, { u, v, yaw, path, next: 0 });
    scene.add(this.mesh);
    this.place();
  }

  get running() { return !!this.path && this.alive; }

  place() {
    [this.x, this.z] = fromUV(this.u, this.v);
    this.y = groundAt(this.u, this.v, this.x, this.z);
    const rot = this.yaw - FIELD_ANGLE, c = this.col;
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y = rot;
    c.x = this.x; c.z = this.z; c.c = Math.cos(rot); c.s = Math.sin(rot); c.y0 = this.y; c.y1 = this.y + CAR.h;
  }

  // distance de p à la carrosserie
  distance(p) {
    const { c, s } = this.col, dx = p.x - this.x, dz = p.z - this.z;
    return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - CAR.l / 2), Math.max(0, p.y - this.y - CAR.h, this.y - p.y), Math.max(0, Math.abs(dx * s + dz * c) - CAR.w / 2));
  }

  // obstacle devant ? things : [{ u, v, r }]
  blockedBy(things) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), reach = 4 + this.speed * 0.7;
    return things.some((t) => {
      const du = t.u - this.u, dv = t.v - this.v, a = du * c - dv * s, b = du * s + dv * c;
      return a > 0.5 && a < reach + t.r && Math.abs(b) < 0.7 + t.r;
    });
  }

  drive(dt, things) {
    const [gu, gv] = this.path[this.next], du = gu - this.u, dv = gv - this.v, d = Math.hypot(du, dv);
    if (d < Math.max(1.2, this.speed * 0.5)) {
      this.next++;
      if (this.next >= this.path.length) { if (!this.loop) { this.path = null; return; } this.next = 0; }
    }
    const turnBy = wrap(Math.atan2(-dv, du) - this.yaw), corner = this.next < this.path.length && d < 14 && this.loop ? 4 : this.max;
    const want = this.blockedBy(things) ? 0 : Math.min(corner, Math.abs(turnBy) > 0.5 ? 4 : this.max);
    this.speed += Math.max(-9 * dt, Math.min(3 * dt, want - this.speed));
    this.yaw += Math.max(-1, Math.min(1, turnBy * 2.2)) * Math.min(1, this.speed / 3) * dt * 1.6;
    this.u += Math.cos(this.yaw) * this.speed * dt; this.v -= Math.sin(this.yaw) * this.speed * dt;
    this.place();
  }

  burn(fx) {
    this.alive = false; this.speed = 0;
    this.mesh.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.set(0x1d1916); o.material.metalness = 0.1; o.material.roughness = 1; } });
    const p = new THREE.Vector3(this.x, this.y + 0.8, this.z);
    fx.later(0.25, () => fx.explode(p, false, 1.3));
    fx.addFire({ x: this.x, y: this.y + 0.8, z: this.z, scale: 0.6, fire: true });
  }

  dispose(scene, colliders) {
    scene.remove(this.mesh);
    this.col.off = true;
    colliders.dynamic = colliders.dynamic.filter((c) => c !== this.col);
  }
}

// ---------------------------------------------------------------- La foule

export class Crowd {
  constructor({ scene, kit, effects, colliders }) {
    Object.assign(this, { scene, kit, effects, colliders });
    this.people = []; this.cars = []; this.target = null; this.escape = null;
    this.fields = new Map();
    this.sources = [];
  }

  // champ de distance vers une destination, calculé une fois
  way(key, goals) {
    if (!this.fields.has(key)) this.fields.set(key, field(goals));
    return this.fields.get(key);
  }
  toDoor(p) { return follow(this.way('doors', DOORS), p.u, p.v); }

  clear() {
    for (const p of this.people) p.dispose(this.scene);
    for (const c of this.cars) c.dispose(this.scene, this.colliders);
    this.people = []; this.cars = []; this.target = null; this.escape = null;
  }

  // plan : distribution de manhunt.js (cast)
  setup(plan) {
    this.clear();
    Object.assign(this, { plan, escaped: false, alerted: false, panicT: 0 });
    PARKED.forEach((c, i) => {
      const car = new Car(this.scene, this.colliders, this.kit, i, c);
      if (c.escape) this.escape = car;
      this.cars.push(car);
    });
    for (let i = 0; i < TRAFFIC; i++) {
      const [u, v] = LOOP[i], [nu, nv] = LOOP[(i + 1) % 4], k = rr(0.25, 0.7);
      const car = new Car(this.scene, this.colliders, this.kit, i, { u: u + (nu - u) * k, v: v + (nv - v) * k, yaw: Math.atan2(-(nv - v), nu - u) }, LOOP);
      car.loop = true; car.next = (i + 1) % 4; car.max = rr(6.5, 9);
      this.cars.push(car);
    }
    const seats = [...SEATS.map((s) => ({ ...s })), ...BENCHES.flatMap((b) => [-0.5, 0.5].map((k) => ({ u: b.u + k, v: b.v, yaw: b.yaw, bench: true })))].sort(() => R() - 0.5);
    const seat = (p, s) => { p.u = s.u; p.v = s.v; p.yaw = s.yaw; p.state = 'seat'; p.setAnim('sit'); seats.splice(seats.indexOf(s), 1); };
    const t = this.target = new Person(this.scene, this.kit, { model: plan.target, target: true });
    const hall = BUILDINGS.find((b) => b.model === 'hall'), front = doorOf(hall, 4);
    if (plan.habit.id === 'terrace') seat(t, seats.find((s) => !s.bench));
    else if (plan.habit.id === 'bench') seat(t, seats.find((s) => s.bench));
    else if (plan.habit.id === 'stand') { t.u = front.u; t.v = front.v; t.state = 'talk'; t.yaw = heading(0.2, 1); }
    else { const b = BUILDINGS.find((o) => o.name === 'ÉPICERIE'); Object.assign(t, doorOf(b, 2.2)); t.state = 'idle'; t.wait = 4; t.shops = BUILDINGS.filter((o) => o.street && o.name); }
    this.people.push(t);
    plan.crowd.forEach((c, i) => {
      const p = new Person(this.scene, this.kit, c);
      if (i < 9) seat(p, seats[0]);
      else if (plan.habit.id === 'stand' && i < 11) { p.u = front.u + (i - 10) * 0.9 + 0.5; p.v = front.v + 1.1 - (i - 9) * 0.25; p.state = 'talk'; p.yaw = heading(t.u - p.u, t.v - p.v); }
      else {
        const s = pick(SPOTS);
        do { p.u = s.u + rr(-7, 7); p.v = s.v + rr(-4, 4); } while (blocked(p.u, p.v, 0.6) || roadGap(p.u, p.v) < ROAD_HALF);
        p.wait = rr(0, 10);
      }
      this.people.push(p);
    });
    this.people.sort(() => R() - 0.5); // l'ordre ne trahit rien
    for (const p of this.people) p.place();
  }

  // sources : drones en vol [{ pos, type, throttle }] ; eye : caméra, zoom : son grossissement
  update(dt, sources, eye, zoom = 1) {
    if (!this.target) return;
    this.sources = sources;
    const wind = Math.hypot(weather.wind.x, weather.wind.z);
    const ears = sources.map((s) => ({ s, r: hearing(s.type, s.throttle, wind, weather.rain) }));
    const runners = this.people.filter((p) => p.state === 'panic');
    this.panicT = runners.length ? 3 : Math.max(0, this.panicT - dt);
    for (const p of this.people) {
      if (p.alive) this.live(p, dt, ears, runners);
      p.place();
      p.animate(dt, eye ? eye.distanceTo(p.obj.position) / zoom : 0);
    }
    const things = [...this.people.filter((p) => p.alive && p.outside).map((p) => ({ u: p.u, v: p.v, r: 0.4 }))];
    for (const c of this.cars) if (c.running) c.drive(dt, [...things, ...this.cars.filter((o) => o !== c && (o.running || !o.alive)).map((o) => ({ u: o.u, v: o.v, r: 1.6 }))]);
    const e = this.escape, t = this.target;
    if (t.state === 'incar' && t.alive) { t.u = e.u; t.v = e.v; if (!e.path || Math.abs(e.u) > 415) this.escaped = true; }
  }

  // oreille, humeur, puis déplacement d'une personne
  live(p, dt, ears, runners) {
    if (p.state === 'incar') return;
    const hidden = p.state === 'inside';
    let worst = null, best = Infinity;
    for (const { s, r } of ears) {
      const d = Math.hypot(s.pos.x - p.x, s.pos.y - p.y - 1.6, s.pos.z - p.z);
      if (d / r < best) { best = d / r; worst = { s, d, r }; }
    }
    const near = runners.some((o) => o !== p && Math.hypot(o.u - p.u, o.v - p.v) < FEAR.spread);
    p.fear = fearAfter(p.fear, dt, worst?.d ?? 1e9, worst?.r ?? 1, near && !hidden);
    p.source = worst && worst.d < worst.r ? worst.s.pos : null;
    if (hidden) {
      p.hidden += dt; p.calm = p.source ? 0 : p.calm + dt;
      if (p.calm > p.hide || (p.target && p.hidden > HIDE_MAX)) { p.state = p.target ? 'tocar' : 'idle'; p.wait = rr(1, 5); p.fear = 0; }
      return;
    }
    if (p.fear >= 1 && p.state !== 'panic' && p.state !== 'tocar') {
      p.state = 'panic'; p.pace = rr(3.7, 5) * (p.traits.f && /jupe/.test(p.traits.bottom) ? 0.9 : 1);
      if (p.target) { this.alerted = true; p.pace = rr(3.7, 4.3); p.refuge = refugeFrom(p.u, p.v, difficulty.refuge); }
    } else if (p.fear > FEAR.alert && ['idle', 'walk', 'talk'].includes(p.state)) { p.before = p.state; p.state = 'alert'; p.stare = 0; }
    else if (p.state === 'alert' && p.fear < 0.08) p.state = p.before;
    if (p.state === 'panic' || p.state === 'tocar') this.flee(p, dt);
    else if (p.state === 'walk') this.walk(p, dt);
    else {
      this.pace(p, dt, 0);
      if (p.state === 'alert' && p.source) { const [u, v] = toUV(p.source.x, p.source.z); p.yaw += wrap(heading(u - p.u, v - p.v) - p.yaw) * Math.min(1, dt * 3); }
      if (p.state === 'idle' && (p.wait -= dt) < 0) this.leave(p);
    }
  }

  // nouvelle destination de promenade
  leave(p) {
    if (p.shops) { const b = pick(p.shops); p.way = this.way(b.name, [doorOf(b, 2.2)]); p.goal = doorOf(b, 2.2); } else {
      const i = Math.floor(R() * SPOTS.length);
      p.way = this.way(i, [SPOTS[i]]); p.goal = SPOTS[i];
    }
    p.stop = rr(0.6, 3.2); p.state = 'walk';
  }

  walk(p, dt) {
    const dir = Math.hypot(p.goal.u - p.u, p.goal.v - p.v) < p.stop ? null : follow(p.way, p.u, p.v);
    if (!dir) { p.state = 'idle'; p.wait = rr(4, 18); return; }
    this.move(p, dt, dir, 1.35 * p.gait);
  }

  flee(p, dt) {
    if (p.state === 'tocar') {
      const e = this.escape, d = Math.hypot(e.u - p.u, e.v - p.v);
      if (!e.alive) { p.state = 'panic'; p.pace = 4.5; return; }
      const dir = d < 6 ? [(e.u - p.u) / d, (e.v - p.v) / d] : follow(this.way('car', [{ u: e.u, v: e.v + 1.9 }]), p.u, p.v);
      if (d < 1.7 || !dir) { p.state = 'incar'; e.path = EXIT; e.next = 0; e.max = 13; return; }
      this.move(p, dt, dir, p.fear > 0.6 ? 4.8 : 2.4);
      return;
    }
    // la cible gagne un bâtiment sûr, assez loin pour laisser une chance de l'intercepter ; les autres, la porte la plus proche
    const door = p.refuge ?? DOORS.reduce((a, b) => (Math.hypot(b.u - p.u, b.v - p.v) < Math.hypot(a.u - p.u, a.v - p.v) ? b : a));
    const dir = Math.hypot(door.u - p.u, door.v - p.v) < 1.3 ? null : p.refuge ? follow(this.way(`refuge ${p.refuge.name}`, [p.refuge]), p.u, p.v) : this.toDoor(p);
    if (!dir) { Object.assign(p, { state: 'inside', hidden: 0, calm: 0, hide: rr(...HIDE), u: door.u, v: door.v }); return; }
    this.move(p, dt, dir, p.pace);
  }

  move(p, dt, [du, dv], speed) {
    this.pace(p, dt, speed);
    p.yaw += wrap(heading(du, dv) - p.yaw) * Math.min(1, dt * 7);
    p.u += du * p.speed * dt; p.v += dv * p.speed * dt;
  }

  pace(p, dt, want) {
    p.speed += (want - p.speed) * Math.min(1, dt * 5);
    if (p.state === 'seat') return;
    p.setAnim('idle');
  }

  // ---- Frappes
  touches(p, r) {
    return this.people.some((q) => q.alive && q.outside && p.y > q.y - r && p.y < q.y + (q.state === 'seat' ? 1.35 : 1.8) + r && Math.hypot(p.x - q.x, p.z - q.z) < 0.3 + r);
  }

  // personne touchée par une balle en p (skip : déjà traversées)
  struck(p, skip) {
    return this.people.find((q) => q.alive && q.outside && p.y > q.y && p.y < q.y + (q.state === 'seat' ? 1.35 : 1.75) && Math.hypot(p.x - q.x, p.z - q.z) < 0.24 && !skip.includes(q));
  }

  // tout le monde dehors, à moins de r mètres de p, prend peur
  startle(p, r) {
    for (const q of this.people) if (q.alive && q.outside && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < r) q.fear = 1;
  }

  // un mur, une voiture entre l'explosion et la personne ?
  covered(p, q) {
    const y = q.y + 1.1, n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.4);
    for (let i = 2; i < n; i++) { const t = i / n; if (this.colliders.hit(p.x + (q.x - p.x) * t, p.y + (y - p.y) * t, p.z + (q.z - p.z) * t, 0.05)) return true; }
    return false;
  }

  // explosion en p, k : taille de la charge. Renvoie { target : la cible est touchée, hit : passants touchés, cars }
  blast(p, k = 1) {
    const out = { target: false, hit: 0, cars: 0 };
    if (!this.target) return out;
    for (const q of this.people) {
      if (!q.alive || !q.outside) continue;
      const d = Math.hypot(p.x - q.x, p.y - q.y - 1, p.z - q.z);
      if (d < BLAST * Math.sqrt(k) && (d < 1 || !this.covered(p, q))) { q.kill(p); if (q.target) out.target = true; else out.hit++; }
      else if (d < 260) q.fear = 1;                       // tout le monde a entendu
    }
    for (const c of this.cars) {
      if (!c.alive || c.distance(p) > 1.4 * Math.sqrt(k)) continue;
      if (c === this.escape && this.target.state === 'incar' && this.target.alive) { this.target.kill(p); out.target = true; }
      else if (c.running) out.hit++;                      // au volant
      c.burn(this.effects); out.cars++;
    }
    return out;
  }
}
