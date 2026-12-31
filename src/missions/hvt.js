// Cibles désignées sur le champ de bataille, suivies comme objectifs (missions.js) : un soldat de targets.js, reconnaissable à
// sa tenue, avec son propre comportement. Règles et réglages : hvtRules.js.
import * as THREE from 'three';
import { getHeight, WATER_Y } from '../world/terrain.js';
import { camoNet } from '../world/base.js';
import { region } from '../world/region.js';
import { enemySight, spotSight } from '../world/night.js';
import { weather, windSpeed } from '../world/weather.js';
import { difficulty } from '../core/difficulty.js';
import { FEAR, fearAfter, hearing } from './manhunt.js';
import { boundProgress } from './missionRules.js';
import { GENERAL, IDENTIFY, OFFICER, SNIPER, bearing, nearestRide, sniperHit } from './hvtRules.js';

const R = Math.random;
const rr = (a, b) => a + (b - a) * R();
const pick = (list) => list[Math.floor(R() * list.length)];

// ---------------------------------------------------------------- Tenues

const mat = (color, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide });
// attache à un os un objet placé dans le repère du soldat (pieds à l'origine, face vers -z)
function wear(s, bone, item) {
  s.obj.add(item);
  s.obj.updateMatrixWorld(true);
  s.obj.getObjectByName(`mixamorig${bone}`).attach(item);
}
const headOf = (s) => { s.obj.updateMatrixWorld(true); return s.obj.worldToLocal(s.obj.getObjectByName('mixamorigHead').getWorldPosition(new THREE.Vector3())); };

// casquette à large plateau et bandeau rouge : se reconnaît d'en haut, au milieu des casques
function peakedCap(s) {
  const g = new THREE.Group(), h = headOf(s), cloth = mat(0x6d6a48);
  const add = (geo, m, y, z = 0, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(0, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); };
  add(new THREE.CylinderGeometry(0.145, 0.14, 0.07, 20), mat(0xa3140f), 0.0);
  add(new THREE.CylinderGeometry(0.2, 0.15, 0.06, 20), cloth, 0.06);
  add(new THREE.CylinderGeometry(0.185, 0.2, 0.02, 20), cloth, 0.1);
  add(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 20, 1, false, Math.PI / 2, Math.PI), mat(0x121212, 0.3), -0.03, -0.07, -0.2);
  g.position.set(h.x, h.y + 0.17, h.z);
  wear(s, 'Head', g);
}
// tenue de camouflage à lanières : silhouette sans contours, de la couleur du sol
function ghillie(s) {
  const colors = (region.arid ? [0x9a8156, 0x80693f, 0xb09a6c] : [0x4d5430, 0x5f5a34, 0x3c4427]).map((c) => mat(c, 1)), h = headOf(s);
  const strips = (bone, x, y, z, r, len, n) => {
    const g = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28, d = r * rr(0.75, 1.1), l = len * rr(0.6, 1.2), o = new THREE.Mesh(new THREE.PlaneGeometry(0.07, l), pick(colors));
      o.position.set(Math.cos(a) * d, -l / 2 + rr(-0.12, 0.12), Math.sin(a) * d);
      o.rotation.set(rr(-0.25, 0.25), -a + Math.PI / 2, rr(-0.35, 0.35));
      g.add(o);
    }
    g.position.set(x, y, z);
    wear(s, bone, g);
  };
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8, 0, 6.28, 0, 1.7), colors[0]);
  hood.position.set(h.x, h.y + 0.1, h.z + 0.02);
  wear(s, 'Head', hood);
  strips('Head', h.x, h.y + 0.2, h.z + 0.03, 0.15, 0.25, 26);
  strips('Spine2', h.x, h.y - 0.12, h.z + 0.02, 0.24, 0.5, 60);
}

// ---------------------------------------------------------------- Cibles

// host : l'instance de Missions
class Hvt {
  constructor(host, name) {
    Object.assign(this, { host, name, kind: 'hvt', found: false, hp: 1, maxHp: 1, watched: 0, seeT: 0 });
  }

  soldier(x, z, dress) {
    const s = this.host.targets.soldiers.spawn(x, z, { brave: false });
    s.vip = this;
    s.brain = (dt, drone, gun, ev) => this.act(dt, drone, gun, ev);
    dress(s);
    this.host.crew.push(s);
    return s;
  }

  get alive() { return this.s.alive; }
  get x() { return this.s.x; }
  get z() { return this.s.z; }
  get y() { return getHeight(this.x, this.z); }
  get onFoot() { return !this.ride && !this.buried; } // compté parmi les soldats touchés
  updateHeat() { /* géré par targets.js */ }
  dispose() { /* le soldat fait partie de host.crew */ }
  startle() {}
  update() {}

  // cible gardée en vue d'assez près, par le drone piloté ou le VTOL en poste (eyes) : elle est identifiée, et suivie sur la carte
  identify(dt, eyes, sensor) {
    if (this.found || !this.alive) return;
    this.seeT -= dt;
    if (this.seeT <= 0) {
      this.seeT = 0.2;
      const { x, y, z } = this;
      this.inView = !this.hidden && eyes.some((e) => e.state === 'flying'
        && Math.hypot(e.pos.x - x, e.pos.y - y, e.pos.z - z) < IDENTIFY.range * (e.cfg.recon?.spot ?? 1) * spotSight(e.sensor ?? sensor) && this.host.visible(x, y + 1.6, z, e.pos));
    }
    this.watched = this.inView ? this.watched + dt : 0;
    if (this.watched >= IDENTIFY.time) this.host.spotted(this);
  }

  // avance vers (x, z) ; vrai une fois arrivé
  go(s, x, z, speed, dt) {
    const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
    if (d < 0.5) { s.speed = 0; return true; }
    s.speed += (speed - s.speed) * Math.min(1, dt * 4);
    const k = Math.min(1, (s.speed * dt) / d), nx = s.x + dx * k, nz = s.z + dz * k;
    if (getHeight(nx, nz) > WATER_Y + 0.2) { s.x = nx; s.z = nz; }
    s.yaw = Math.atan2(-dx, -dz);
    return false;
  }
}

// Officier qui inspecte des postes à pied, avec son escorte. S'il entend un drone ou une explosion, il court à son abri.
export class Officer extends Hvt {
  constructor(host, posts, shelter) {
    super(host, 'Commandant de secteur');
    this.posts = posts; this.shelter = shelter;
    this.i = 1; this.wait = OFFICER.stay; this.state = 'tour'; this.fear = 0;
    this.s = this.soldier(posts[0][0], posts[0][1], peakedCap);
    const c = Math.cos(shelter.rot), n = Math.sin(shelter.rot);
    this.door = [shelter.x + 5 * n, shelter.z + 5 * c]; // entrée : +z local
    for (const [a, b] of [[-1.8, 1.6], [1.8, 1.8], [0.3, 3.2]]) {
      const e = host.targets.soldiers.spawn(posts[0][0] + a, posts[0][1] + b, { brave: a < 1 });
      e.brain = (dt) => { this.escort(e, a, b, dt); return false; };
      host.crew.push(e);
    }
  }

  get alive() { return this.s.alive && !this.buried; }
  get hidden() { return this.state === 'inside'; }

  escort(e, a, b, dt) {
    if (!this.alive) { e.speed = 0; return; }
    const { s } = this, c = Math.cos(s.yaw), n = Math.sin(s.yaw), k = this.hidden ? 1.6 : 1;
    const x = s.x + (a * c + b * n) * k, z = s.z + (b * c - a * n) * k, d = Math.hypot(x - e.x, z - e.z);
    if (d > 1.2 || (e.speed > 0.4 && d > 0.5)) this.go(e, x, z, d > 5 || this.state === 'run' ? 4.6 : 1.7, dt);
    else e.speed = 0;
  }

  startle(p, r) { if (Math.hypot(p.x - this.x, p.z - this.z) < r) this.fear = 2; } // au-delà de 1 : il réagit même si la peur retombe aussitôt

  act(dt) {
    const { s } = this;
    this.listen(dt, this.host.flown);
    if (this.state === 'tour' && this.fear >= 1 && this.shelter.alive) { this.state = 'run'; this.host.events.push('LE COMMANDANT COURT À SON ABRI'); }
    if (this.state === 'run') { if (this.shelter.alive && this.go(s, ...this.door, OFFICER.run, dt)) this.enter(); else if (!this.shelter.alive) this.state = 'tour'; return false; }
    if (this.wait > 0) { this.wait -= dt; s.speed = 0; s.yaw += Math.sin(this.wait * 0.7) * dt * 0.5; return false; }
    if (this.go(s, ...this.posts[this.i], this.fear > FEAR.alert ? OFFICER.run : OFFICER.walk, dt)) { this.i = (this.i + 1) % this.posts.length; this.wait = OFFICER.stay; }
    return false;
  }

  // il entend tout ce qui vole : on retient le drone le plus audible
  listen(dt, drone) {
    let near = Infinity; this.r = 1;
    for (const o of [drone, ...this.host.posted]) {
      if (o.state !== 'flying') continue;
      const d = Math.hypot(o.pos.x - this.x, o.pos.y - this.y, o.pos.z - this.z), r = hearing(o.type, o.throttle, windSpeed(), weather.rain) * OFFICER.ear;
      if (d / r < near / this.r) { near = d; this.r = r; }
    }
    this.fear = fearAfter(this.fear, dt, near, this.r);
    return near < this.r;
  }

  // à l'intérieur, il n'est plus parmi les soldats : ni balle ni éclat ne l'atteint, il faut détruire l'abri
  enter() {
    const { list } = this.host.targets.soldiers;
    this.state = 'inside'; this.calm = 0; this.stay = 0;
    list.splice(list.indexOf(this.s), 1);
    this.s.obj.visible = false;
    this.host.events.push('LE COMMANDANT EST À L\'ABRI');
  }

  update(dt, drone) {
    if (!this.alive || !this.hidden) return;
    if (!this.shelter.alive) { this.buried = true; return; }
    if (!drone) return; // simple contrôle après une explosion
    this.stay += dt;
    this.calm = this.listen(dt, drone) ? 0 : this.calm + dt;
    if (this.calm < OFFICER.calm && this.stay < OFFICER.hide) return;
    this.state = 'tour'; this.fear = 0; this.wait = 0;
    this.s.obj.visible = true; this.s.speed = 0;
    this.host.targets.soldiers.list.push(this.s);
    this.host.events.push('LE COMMANDANT RESSORT');
  }

  get status() { return !this.alive ? 'neutralisé' : this.hidden ? 'à l\'abri' : this.state === 'run' ? 'court à son abri' : this.found ? 'identifié' : 'à identifier'; }
}

// Tireur d'élite antidrone : un coup toutes les quelques secondes, très précis sur un drone lent. Il change de poste après quelques tirs.
export class Sniper extends Hvt {
  constructor(host, posts) {
    super(host, "Tireur d'élite");
    this.posts = posts; this.at = posts[0]; this.state = 'watch';
    this.aimT = 3; this.fired = 0; this.losT = 0; this.los = false;
    this.nets = posts.map(([x, z]) => {
      const net = camoNet(new THREE.Matrix4(), 0, 0.4, 3.4, 3.2, 2.25);
      const g = new THREE.Group();
      g.add(net); g.position.set(x, getHeight(x, z) - 0.05, z); g.rotation.y = rr(-0.5, 0.5);
      host.scene.add(g);
      return g;
    });
    this.s = this.soldier(posts[0][0], posts[0][1], ghillie);
  }

  // sous son filet, aucune caméra ne le voit : seul un tir le trahit
  get covered() { return this.state === 'watch' && !this.found; }
  get hidden() { return this.covered; }
  dispose() { for (const g of this.nets) this.host.scene.remove(g); }
  startle(p, r) { if (this.state === 'watch' && Math.hypot(p.x - this.x, p.z - this.z) < Math.min(r, SNIPER.blast)) this.relocate(); }
  relocate() {
    this.at = pick(this.posts.filter((p) => p !== this.at));
    this.state = 'move'; this.fired = 0;
  }

  act(dt, drone, gun, ev) {
    const { s } = this;
    if (this.state === 'move') {
      if (this.go(s, ...this.at, SNIPER.run, dt)) { this.state = 'watch'; this.found = false; this.watched = 0; this.aimT = rr(3, 5) * difficulty.react; }
      return false;
    }
    s.speed = 0;
    const eye = getHeight(s.x, s.z) + 1.5, dx = drone.pos.x - s.x, dy = drone.pos.y - eye, dz = drone.pos.z - s.z, dh = Math.hypot(dx, dz), d = Math.hypot(dh, dy);
    if (drone.state === 'flying' && d < SNIPER.near) { this.relocate(); return false; }
    this.losT -= dt;
    if (this.losT <= 0) { this.losT = 0.3; this.los = drone.state === 'flying' && d < SNIPER.range * difficulty.range * enemySight() * (drone.notice ?? 1) && this.host.visible(s.x, eye, s.z, drone.pos); }
    if (!this.los) { this.aimT = Math.max(this.aimT, 1.5 * difficulty.react); return false; }
    const turn = Math.atan2(-dx, -dz) - s.yaw;
    s.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 5);
    s.pitch = Math.atan2(dy, dh);
    this.host.targets.soldiers.setAnim(s, 'shoot', 0.2);
    this.aimT -= dt;
    if (this.aimT <= 0) this.fire(eye, drone, d, gun, ev);
    return true;
  }

  fire(eye, drone, d, gun, ev) {
    const { s } = this;
    const muzzle = new THREE.Vector3(s.x - Math.sin(s.yaw) * 0.8, eye, s.z - Math.cos(s.yaw) * 0.8), u = drone.pos.clone().sub(muzzle).normalize();
    const across = drone.vel.clone().addScaledVector(u, -drone.vel.dot(u)).length(), to = drone.pos.clone();
    if (R() < sniperHit(d, across, drone.cfg?.size, difficulty.spread)) ev.hits += 2; // gros calibre
    else to.add(new THREE.Vector3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).setLength(rr(0.5, 1.5)));
    gun.shot(muzzle, to, true, 1.45);
    this.host.events.push(`TIR DE PRÉCISION ${bearing(s.x - drone.pos.x, s.z - drone.pos.z)}`);
    if (d < IDENTIFY.range * 2 || this.host.posted.some((p) => p.away && p.linked && p.pos.distanceTo(muzzle) < IDENTIFY.range * 2)) this.host.spotted(this); // la lueur du coup le trahit
    this.aimT = rr(3.5, 5.5) * Math.sqrt(difficulty.react);
    if (++this.fired >= SNIPER.shots) this.relocate();
  }

  get status() { return !this.alive ? 'neutralisé' : this.state === 'move' ? 'change de poste' : this.found ? 'repéré' : 'position inconnue'; }
}

// Général dans un convoi de trois blindés. Son véhicule porte deux grandes antennes. Immobilisé, il en descend et rejoint un autre
// blindé en état de rouler, ou s'enfuit à pied.
export class General extends Hvt {
  constructor(host, cars) {
    super(host, 'Général');
    this.cars = cars; this.march = 0;
    this.ride = pick(cars);
    const { mesh, size } = this.ride.v, metal = mat(0x2c2f28, 0.5), top = new THREE.Group();
    const add = (geo, m, x, y, z, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.z = rz; o.castShadow = true; top.add(o); };
    for (const z of [-0.9, 0.9]) add(new THREE.CylinderGeometry(0.02, 0.05, 4.2, 6), metal, -2.4, size.h + 1.7, z, 0.1);
    add(new THREE.BoxGeometry(1.3, 0.4, 1.2), mat(0x4a5034), -1.7, size.h, 0);
    add(new THREE.PlaneGeometry(0.8, 0.5), mat(0xb01810), -2.98, size.h + 3.3, 0.9);
    mesh.add(top);
  }

  get alive() { return this.ride ? this.ride.alive : this.s.alive; }
  get x() { return (this.ride ?? this.s).x; }
  get z() { return (this.ride ?? this.s).z; }

  update(dt) {
    const { host, cars, alive } = this, on = alive && !host.failed && !!this.ride?.mobile;
    if (on) {
      this.march += dt * (cars.some((c) => !c.mobile) ? GENERAL.hurry : 1);
      if (this.march >= GENERAL.travel) host.fail(host.active.late);
    }
    for (const c of cars) {
      const go = on && c.mobile;
      if (go) c.moveTo(boundProgress(this.march, GENERAL.travel, c.order));
      c.v.running = go;
    }
    if (alive && this.ride && !this.ride.mobile && !host.failed) this.dismount();
  }

  dismount() {
    const { ride, host } = this, { v } = ride, c = Math.cos(v.rot), n = Math.sin(v.rot), side = R() < 0.5 ? -1 : 1;
    const at = (a, b) => [v.x + a * c + b * n, v.z - a * n + b * c];
    this.end = ride.path[ride.path.length - 1];
    this.s = this.soldier(...at(0, side * 2.6), peakedCap);
    this.ride = null; this.dazed = GENERAL.dazed;
    for (const a of [-2.5, 2.5]) host.crew.push(host.targets.soldiers.spawn(...at(a, side * 3.2), { brave: true }));
    host.events.push('LE GÉNÉRAL DESCEND DU BLINDÉ');
    this.found = true; this.seen = null; // le coup qui l'arrête donne sa position
  }

  act(dt) {
    const { s, host } = this;
    if (host.failed) { s.speed = 0; return false; }
    if ((this.dazed -= dt) > 0) { s.speed = 0; return false; }
    const car = nearestRide(s, this.cars);
    if (car && Math.hypot(car.x - s.x, car.z - s.z) < GENERAL.board) {
      this.ride = car;
      host.targets.soldiers.remove(s);
      host.crew.splice(host.crew.indexOf(s), 1);
      host.events.push('LE GÉNÉRAL REPART DANS UN AUTRE BLINDÉ');
    } else if (this.go(s, ...(car ? [car.x, car.z] : this.end), GENERAL.run, dt)) host.fail(host.active.late);
    return false;
  }

  // temps avant l'arrivée du convoi, null quand il est arrêté
  get remaining() { return this.ride?.mobile ? GENERAL.travel - this.march : null; }
  get status() { return !this.alive ? 'neutralisé' : !this.ride ? 'à pied' : this.found ? 'en blindé, identifié' : 'dans l\'un des trois blindés'; }
}
