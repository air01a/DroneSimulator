// Cibles destructibles côté ennemi (au nord du front) : véhicules à l'arrêt, convois sur les routes,
// soldats dans les tranchées et autour des véhicules. Une explosion détruit ce qui est assez proche.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mulberry32 } from '../core/rng.js';
import {
  getHeight, frontZ, riverDist, villageFactor, fromUV, uLines, vLines, roadsU, roadsV, trenchLines, WATER_Y, OLD_BASE,
} from '../world/terrain.js';
import { VEHICLE_SIZE } from '../world/props.js';
import { Gunfire } from './gunfire.js';
import { nearestTarget } from '../drones/relay.js';

const R = mulberry32(4242); // générateur propre : n'altère pas le reste du monde
const rr = (a, b) => a + (b - a) * R();
const enemyDepth = (x, z) => frontZ(x) - z; // > 0 : côté ennemi

import { WEAPONS } from './weapons.js';
import { difficulty } from '../core/difficulty.js';
import { enemySight, cooled } from '../world/night.js';
import { HEAT, makeHeat, ownHeat } from '../render/sensors.js';
// solidité : nombre d'impacts directs de drone (un impact sur le toit / le compartiment moteur compte double)
export const ARMOR = { tank: 3, apc: 2, truck: 1 };

// tir sur le drone
const FIRE = {
  range: 150,        // portée d'engagement (m)
  rof: 0.1,          // 600 coups/min
  mag: 30,
  aim: 0.03,         // dispersion de visée (rad) : tir à main levée, cible minuscule, stress
  lead: 0.15,        // retard de visée (s) : erreur proportionnelle à la vitesse angulaire de la cible
  size: 0.2,         // rayon utile du drone (m)
};
const gauss = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(6.2832 * R());

// ---------------------------------------------------------------- Soldats

class Soldiers {
  constructor(scene) {
    this.list = [];
    this.scene = scene;
  }

  add(x, z, opts = {}) {
    this.list.push({
      x, z, yaw: opts.yaw ?? R() * 6.28, alive: true, phase: R() * 6.28,
      path: opts.path ?? null, s: opts.s ?? 0, dir: R() < 0.5 ? 1 : -1, wait: R() * 6,
      speed: 0, flee: 0, fx: 0, fz: 0, look: R() * 4,
    });
  }

  // chaque soldat : clone du modèle animé (squelette propre) et son mélangeur d'animations
  build(model, list = this.list) {
    this.model = model;
    for (const s of list) {
      const o = cloneSkinned(model.object);
      o.traverse((m) => {
        if (!m.isSkinnedMesh) return;
        // sphère de la pose de liaison, élargie pour couvrir les poses (course, chute)
        o.updateMatrixWorld(true);
        m.skeleton.update();
        m.computeBoundingSphere();
        m.boundingSphere.radius *= 1.6;
      });
      this.scene.add(o);
      s.obj = o;
      s.heat = ownHeat(o, makeHeat(HEAT.soldier));
      s.mixer = new THREE.AnimationMixer(o);
      s.actions = {};
      for (const [k, clip] of Object.entries(model.clips)) s.actions[k] = s.mixer.clipAction(clip);
      s.actions.death.setLoop(THREE.LoopOnce, 1);
      s.actions.death.clampWhenFinished = true;
      s.anim = 'idle';
      s.actions.idle.play();
      // un peu plus de la moitié des soldats ouvre le feu sur le drone ; les autres se mettent à couvert
      s.brave = ((this.list.indexOf(s) * 2654435761) >>> 0) % 100 < 55;
      s.mag = FIRE.mag; s.reload = 0; s.burst = 0; s.cool = 0; s.rof = 0; s.react = -1; s.losT = 0; s.los = false; s.shots = 0;
      s.spine = o.getObjectByName('mixamorigSpine1');
      s.spine2 = o.getObjectByName('mixamorigSpine2');
      s.mixer.setTime(s.phase); // désynchronise les soldats
      s.acc = 0;
    }
  }

  // soldat ajouté en cours de partie (équipage d'un objectif de mission)
  spawn(x, z, opts = {}) {
    this.add(x, z, opts);
    const s = this.list[this.list.length - 1];
    this.build(this.model, [s]);
    if (opts.brave !== undefined) s.brave = opts.brave;
    return s;
  }

  remove(s) {
    s.mixer.stopAllAction();
    this.scene.remove(s.obj);
    const i = this.list.indexOf(s);
    if (i >= 0) this.list.splice(i, 1);
  }

  setAnim(s, name, fade = 0.3) {
    if (s.anim === name) return;
    const from = s.actions[s.anim], to = s.actions[name];
    to.reset().play();
    from.crossFadeTo(to, fade, false);
    s.anim = name;
  }

  update(dt, drone, camPos, gun, relays = []) {
    const ev = { hits: 0 };
    for (const s of this.list) {
      s.engaged = false;
      if (!s.alive) s.heat.base.value = cooled(HEAT.soldier, HEAT.corpse, s.deadT += dt, 60); // le corps refroidit
      if (s.alive) {
        const aim = relays.length ? nearestTarget(s.x, s.z, drone, relays) : drone;
        const out = aim === drone ? ev : aim.fire;
        // brain : comportement propre à une cible de mission (hvt.js), vrai s'il choisit lui-même son animation
        if (this.combat(s, dt, aim, gun, out) || s.brain?.(dt, aim, gun, out)) s.engaged = true;
        else {
          if (!s.brain) this.behave(s, dt, drone);
          this.setAnim(s, s.speed < 0.35 ? 'idle' : s.speed < 2.6 ? 'walk' : 'run');
          if (s.anim === 'walk') s.actions.walk.timeScale = Math.max(0.5, s.speed / 1.4);
          if (s.anim === 'run') s.actions.run.timeScale = Math.max(0.7, s.speed / 4.5);
        }
      }
      s.obj.position.set(s.x, getHeight(s.x, s.z), s.z);
      s.obj.rotation.y = s.yaw;
      // animation : pleine cadence près de la caméra, ralentie au loin, arrêtée une fois mort et tombé
      const far = camPos ? Math.hypot(camPos.x - s.x, camPos.z - s.z) : 0;
      s.acc += dt;
      const step = far > 400 ? 0.25 : far > 150 ? 0.06 : 0;
      if (s.acc >= step && !(s.dead && s.acc > 0 && s.actions.death.time >= s.actions.death.getClip().duration)) {
        s.mixer.update(s.acc);
        s.acc = 0;
        // le tireur lève son arme vers le drone : on fléchit le haut du dos (l'animation vise à l'horizontale)
        if (s.engaged && s.spine) {
          const k = Math.max(-0.3, Math.min(1.1, s.pitch)) * 0.5;
          s.spine.rotateX(-k);
          s.spine2.rotateX(-k);
        }
      }
    }
    return ev;
  }

  // le drone est-il visible depuis les yeux du soldat ? (relief seulement)
  sees(x, y, z, p) {
    for (let i = 1; i < 10; i++) {
      const t = i / 10, px = x + (p.x - x) * t, py = y + (p.y - y) * t, pz = z + (p.z - z) * t;
      if (getHeight(px, pz) > py + 0.1) return false;
    }
    return true;
  }

  // tir sur le drone : renvoie true si le soldat est occupé à viser / tirer / recharger
  combat(s, dt, drone, gun, ev) {
    if (!s.brave || drone.state !== 'flying' || s.flee > 0) { s.react = -1; return false; }
    const eye = getHeight(s.x, s.z) + 1.45;
    const dx = drone.pos.x - s.x, dz = drone.pos.z - s.z, dy = drone.pos.y - eye;
    const dh = Math.hypot(dx, dz), d = Math.hypot(dh, dy);
    if (d > FIRE.range * difficulty.range * enemySight() * (drone.notice ?? 1) || dh < 7) { s.react = -1; return false; } // trop près : il se jette à couvert (behave)
    s.losT -= dt;
    if (s.losT <= 0) { s.losT = 0.25 + R() * 0.2; s.los = this.sees(s.x, eye, s.z, drone.pos); }
    if (!s.los) { s.react = -1; return false; }
    // il se tourne vers le drone, épaule, puis tire par rafales
    const yawT = Math.atan2(-dx, -dz);
    let dyaw = yawT - s.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    s.yaw += dyaw * Math.min(1, dt * 6);
    s.pitch = Math.atan2(dy, dh);
    s.speed = 0;
    if (s.react < 0) s.react = rr(0.6, 2.2) * difficulty.react; // temps de réaction
    if (s.react > 0) { s.react = Math.max(0, s.react - dt); this.setAnim(s, 'idle', 0.2); return true; } // 0 : prêt à tirer
    if (s.reload > 0) {
      s.reload -= dt;
      this.setAnim(s, 'reload', 0.2);
      if (s.reload <= 0) s.mag = FIRE.mag;
      return true;
    }
    this.setAnim(s, 'shoot', 0.15);
    if (s.cool > 0) { s.cool -= dt; return true; }
    if (s.burst <= 0) { s.burst = Math.floor(rr(3, 8)); s.rof = 0; s.inBurst = 0; }
    if (Math.abs(dyaw) > 0.3) return true; // pas encore en ligne
    s.rof -= dt;
    while (s.rof <= 0 && s.burst > 0 && s.mag > 0) {
      this.fireAt(s, eye, drone, d, gun, ev);
      s.rof += FIRE.rof; s.burst--; s.mag--; s.inBurst++;
      if (s.mag <= 0) { s.reload = 2.6; s.burst = 0; }
      else if (s.burst <= 0) s.cool = rr(0.4, 1.6);
    }
    return true;
  }

  fireAt(s, eye, drone, d, gun, ev) {
    const muzzle = new THREE.Vector3(s.x - Math.sin(s.yaw) * 0.55, eye - 0.05, s.z - Math.cos(s.yaw) * 0.55);
    const u = new THREE.Vector3().subVectors(drone.pos, muzzle).normalize();
    const vPerp = drone.vel.clone().addScaledVector(u, -drone.vel.dot(u)).length();
    // dispersion : visée + retard sur une cible qui se déplace + recul en rafale
    const sigma = Math.hypot(FIRE.aim, (vPerp / d) * FIRE.lead) * (1 + 0.15 * s.inBurst) * difficulty.spread;
    const pHit = 1 - Math.exp(-(((drone.cfg?.size ?? FIRE.size) / d) ** 2) / (2 * sigma * sigma));
    const hit = R() < pHit;
    const to = drone.pos.clone();
    if (!hit) {
      const off = new THREE.Vector3(gauss(), gauss(), gauss()).multiplyScalar(sigma * d);
      if (off.length() < 0.4) off.setLength(0.4 + R() * 0.5);
      to.add(off);
    } else ev.hits++;
    gun.shot(muzzle, to, s.shots++ % 3 === 0);
  }

  behave(s, dt, drone) {
    // réaction au drone : quand il approche à basse altitude, les soldats s'enfuient
    if (drone.alive) {
      const dx = s.x - drone.pos.x, dz = s.z - drone.pos.z, dy = drone.pos.y - getHeight(s.x, s.z);
      const d = Math.hypot(dx, dz);
      if (d < (s.brave ? 7 : 28) && dy < 35 && s.flee <= 0 && R() < dt * 3) {
        s.flee = rr(3, 6);
        const a = Math.atan2(dx, dz) + rr(-0.6, 0.6); // s'éloigner du drone
        s.fx = Math.sin(a); s.fz = Math.cos(a);
      }
    }
    let vx = 0, vz = 0, target = 0;
    if (s.flee > 0) {
      s.flee -= dt;
      vx = s.fx; vz = s.fz; target = 4.2;
      if (s.flee <= 0) { s.path = null; s.wait = rr(2, 8); }
    } else if (s.path) {
      // patrouille le long de la tranchée
      if (s.wait > 0) { s.wait -= dt; target = 0; } else {
        const p = s.path, seg = Math.min(p.length - 2, Math.floor(s.s));
        const [ax, az] = p[seg], [bx, bz] = p[seg + 1];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        vx = ((bx - ax) / len) * s.dir; vz = ((bz - az) / len) * s.dir; target = 1.3;
        s.s += (s.dir * 1.3 * dt) / len;
        if (s.s <= s.s0 || s.s >= s.s1) { s.dir *= -1; s.s = Math.min(s.s1, Math.max(s.s0, s.s)); s.wait = rr(3, 12); }
        const t = s.s - seg;
        s.x = ax + (bx - ax) * Math.min(1, Math.max(0, t)); s.z = az + (bz - az) * Math.min(1, Math.max(0, t));
        vx = vz = 0; // position imposée par le chemin
        s.yaw = Math.atan2(-(bx - ax) * s.dir, -(bz - az) * s.dir);
        s.speed += (target - s.speed) * Math.min(1, dt * 4);
        s.phase += dt * s.speed * 5.5;
        return;
      }
    } else {
      // à l'arrêt : regarde autour de lui
      s.look -= dt;
      if (s.look < 0) { s.look = rr(2, 7); s.yawT = s.yaw + rr(-1.2, 1.2); }
      if (s.yawT !== undefined) s.yaw += (s.yawT - s.yaw) * Math.min(1, dt * 2);
    }
    s.speed += (target - s.speed) * Math.min(1, dt * 4);
    if (target > 0) {
      const nx = s.x + vx * s.speed * dt, nz = s.z + vz * s.speed * dt;
      if (getHeight(nx, nz) > WATER_Y + 0.2) { s.x = nx; s.z = nz; }
      s.yaw = Math.atan2(-vx, -vz);
    }
    s.phase += dt * s.speed * 5.5;
  }

  // at : point touché par une balle (null : explosion) ; bleed : affichage du sang, posé par main.js
  kill(s, from, at = null) {
    this.bleed?.({ x: s.x, y: getHeight(s.x, s.z), z: s.z, obj: s.obj }, from, at);
    s.alive = false;
    // face à l'explosion, il tombe en arrière, donc à l'opposé du souffle
    s.yaw = Math.atan2(s.x - from.x, s.z - from.z);
    s.dead = true;
    s.deadT = 0;
    s.speed = 0;
    this.setAnim(s, 'death', 0.15);
  }
}

// ---------------------------------------------------------------- Véhicules

class Vehicle {
  constructor(scene, colliders, models, type, x, z, rot) {
    this.type = type;
    this.model = models[type];
    this.wrecks = models.wrecks;
    this.maxHp = this.hp = ARMOR[type];
    this.x = x; this.z = z; this.rot = rot;
    this.alive = true;
    this.mesh = this.model.object.clone();
    this.mesh.rotation.order = 'YZX';
    this.heat = ownHeat(this.mesh, makeHeat(HEAT.parked));
    this.heat.spotT.value = HEAT.engineParked;
    scene.add(this.mesh);
    this.scene = scene;
    const [hl, hw] = VEHICLE_SIZE[type];
    this.size = { hl, hw, h: this.model.size.y };
    this.collider = colliders.dynamicBox(this, hl, hw, this.size.h);
    this.place();
  }

  // pose sur le terrain : hauteur et inclinaison suivant le relief
  place() {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    const { hl, hw } = this.size;
    const fx = c * hl * 0.8, fz = -s * hl * 0.8, sx = s * hw, sz = c * hw;
    const hf = getHeight(this.x + fx, this.z + fz), hb = getHeight(this.x - fx, this.z - fz);
    const hp = getHeight(this.x + sx, this.z + sz), hm = getHeight(this.x - sx, this.z - sz);
    const y = Math.max((hf + hb + hp + hm) / 4, getHeight(this.x, this.z)) - 0.08;
    this.y = y;
    this.mesh.position.set(this.x, y, this.z);
    const cl = (v) => Math.max(-0.22, Math.min(0.22, v)); // les chenilles « enjambent » tranchées et cratères
    this.mesh.rotation.set(cl(Math.atan2(hm - hp, 2 * hw)), this.rot, cl(Math.atan2(hf - hb, 1.6 * hl)));
    // moteur : à l'avant sur le camion, à l'arrière sur les blindés
    const e = this.type === 'truck' ? 0.7 : -0.65;
    this.heat.spot.value.set(this.x + c * hl * e, y + this.size.h * 0.5, this.z - s * hl * e, 1.5);
    const col = this.collider;
    col.x = this.x; col.z = this.z; col.c = c; col.s = s; col.y0 = y - 1; col.y1 = y + this.size.h;
  }

  // température : moteur en marche, ou épave qui refroidit
  updateHeat(dt) {
    const h = this.heat;
    if (!this.alive) { h.base.value = cooled(HEAT.wreckHot, HEAT.wreckCold, this.deadT += dt, 90); return; }
    const k = Math.min(1, dt / 40); // chauffe et refroidit lentement
    h.base.value += ((this.running ? HEAT.running : HEAT.parked) - h.base.value) * k;
    h.spotT.value += ((this.running ? HEAT.engine : HEAT.engineParked) - h.spotT.value) * k;
  }

  // distance de p à la caisse du véhicule
  distance(p) {
    const dx = p.x - this.x, dz = p.z - this.z;
    const c = this.collider.c, s = this.collider.s;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const ex = Math.max(0, Math.abs(lx) - this.size.hl), ez = Math.max(0, Math.abs(lz) - this.size.hw);
    const ey = Math.max(0, p.y - (this.y + this.size.h), this.y - p.y);
    return Math.hypot(ex, ey, ez);
  }

  destroy() {
    this.alive = false;
    // char : une des épaves scannées (tourelle arrachée…) ; autres véhicules : le modèle calciné
    const wrecks = this.wrecks;
    const burnt = this.type === 'tank' && wrecks?.length ? wrecks[Math.floor(Math.random() * wrecks.length)].object.clone() : this.model.burnt.clone();
    burnt.position.copy(this.mesh.position);
    burnt.rotation.copy(this.mesh.rotation);
    this.scene.remove(this.mesh);
    this.mesh = burnt;
    this.heat = ownHeat(burnt, makeHeat(HEAT.wreckHot));
    this.deadT = 0;
    this.scene.add(burnt);
  }
}

// Convoi : véhicules en file sur une route droite, aller-retour entre deux bornes
class Convoy {
  constructor(vehicles, road) {
    this.vehicles = vehicles;
    for (const v of vehicles) { v.running = true; v.heat.base.value = HEAT.running; v.heat.spotT.value = HEAT.engine; }
    this.road = road;         // { p0: [x, z], dir: [dx, dz], t0, t1 }
    this.s = (road.t0 + road.t1) / 2;
    this.dir = 1;
    this.speed = 7.5;
    this.pause = 0;
    this.spacing = 22;
    this.halted = false;
    this.offsets = vehicles.map((_, i) => (i - (vehicles.length - 1) / 2) * this.spacing);
    this.baseYaw = Math.atan2(-road.dir[1], road.dir[0]); // rot tel que l'avant (+x local) suit la route
    this.yaw = this.baseYaw;
    this.update(0);
  }

  update(dt) {
    if (this.halted) return;
    if (this.vehicles.some((v) => !v.alive || v.hp < v.maxHp)) {
      this.halted = true;
      for (const v of this.vehicles) v.running = false;
      return; // attaqué : le convoi s'arrête
    }
    const r = this.road;
    const half = ((this.vehicles.length - 1) / 2) * this.spacing;
    const target = this.baseYaw + (this.dir < 0 ? Math.PI : 0);
    if (this.pause > 0) {
      this.pause -= dt; // demi-tour sur place
      let d = target - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 1.5);
    } else {
      this.yaw = target;
      this.s += this.dir * this.speed * dt;
      if (this.s + half > r.t1 || this.s - half < r.t0) {
        this.s = Math.min(r.t1 - half, Math.max(r.t0 + half, this.s));
        this.dir *= -1;
        this.pause = 3;
      }
    }
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const t = this.s + this.offsets[i];
      v.x = r.p0[0] + r.dir[0] * t; v.z = r.p0[1] + r.dir[1] * t;
      v.rot = this.yaw;
      v.place();
    }
  }
}

// ---------------------------------------------------------------- Ensemble

export class Targets {
  constructor(scene, { colliders, effects, models }) {
    this.scene = scene;
    this.gun = new Gunfire(scene);
    this.models = models;
    this.colliders = colliders;
    this.effects = effects;
    this.vehicles = [];
    this.convoys = [];
    this.soldiers = new Soldiers(scene);
    this.score = { vehicles: 0, soldiers: 0 };
    this.fires = 0;
    this.pending = []; // explosions secondaires (munitions qui détonent)
    this.populate();
    this.soldiers.build(models.soldier);
  }

  // emplacement valable : côté ennemi, à portée de la liaison radio depuis la base
  okSpot(x, z, minDepth = 150) {
    return Math.hypot(x - OLD_BASE.x, z - OLD_BASE.z) < 1000 && Math.abs(x) < 700 && Math.abs(z) < 700 && enemyDepth(x, z) > minDepth && riverDist(x, z) > 30
      && villageFactor(x, z) < 0.1 && getHeight(x, z) > WATER_Y + 0.5;
  }

  populate() {
    const types = ['tank', 'tank', 'apc', 'apc', 'truck'];
    // 1. Véhicules à l'arrêt dans la profondeur du dispositif ennemi, avec quelques soldats autour
    let n = 0;
    for (let k = 0; k < 200 && n < 16; k++) {
      const x = rr(-650, 650), z = frontZ(x) - rr(175, 430);
      if (!this.okSpot(x, z)) continue;
      if (this.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 40)) continue;
      if (this.colliders.hit(x, getHeight(x, z) + 1.5, z, 4)) continue; // pas dans un tronc
      const v = new Vehicle(this.scene, this.colliders, { ...this.models.vehicles, wrecks: this.models.wrecks }, types[Math.floor(R() * types.length)], x, z, R() * 6.28);
      this.vehicles.push(v);
      n++;
      const crew = Math.floor(rr(0, 4));
      for (let c = 0; c < crew; c++) {
        const a = R() * 6.28, d = rr(5, 10);
        this.soldiers.add(x + Math.cos(a) * d, z + Math.sin(a) * d);
      }
    }

    // 2. Convois sur les routes, côté ennemi
    const roads = [
      ...roadsU.map((i) => ({ at: (t) => fromUV(uLines[i], t) })),
      ...roadsV.map((j) => ({ at: (t) => fromUV(t, vLines[j]) })),
    ];
    for (const road of roads) {
      if (this.convoys.length >= 3) break;
      // plus long tronçon praticable de la route
      let best = null, start = null;
      for (let t = -800; t <= 800; t += 5) {
        const [x, z] = road.at(t);
        const ok = this.okSpot(x, z, 190);
        if (ok && start === null) start = t;
        if ((!ok || t === 800) && start !== null) {
          if (!best || t - start > best[1] - best[0]) best = [start, t - 5];
          start = null;
        }
      }
      if (!best || best[1] - best[0] < 160) continue;
      const p0 = road.at(0), p1 = road.at(1);
      const dir = [p1[0] - p0[0], p1[1] - p0[1]];
      const kinds = this.convoys.length % 2 ? ['apc', 'tank', 'apc'] : ['truck', 'apc', 'truck', 'truck'];
      const vs = kinds.map((k) => new Vehicle(this.scene, this.colliders, { ...this.models.vehicles, wrecks: this.models.wrecks }, k, 0, 0, 0));
      this.vehicles.push(...vs);
      this.convoys.push(new Convoy(vs, { p0, dir, t0: best[0], t1: best[1] }));
    }

    // 3. Soldats dans la tranchée ennemie : groupes qui patrouillent ou attendent
    const enemyLines = trenchLines.filter((l) => l.length > 4 && enemyDepth(l[0][0], l[0][1]) > 100)
      .map((l) => l.filter(([x, z]) => Math.hypot(x - OLD_BASE.x, z - OLD_BASE.z) < 950)) // partie à portée radio
      .filter((l) => l.length > 4);
    for (let g = 0; g < 14 && enemyLines.length; g++) {
      const line = enemyLines[Math.floor(R() * enemyLines.length)];
      const at = rr(1, line.length - 3);
      const count = Math.floor(rr(2, 6));
      for (let c = 0; c < count; c++) {
        const s0 = Math.max(0, at - 1.5), s1 = Math.min(line.length - 1.001, at + 1.5);
        const s = rr(s0, s1);
        const seg = Math.floor(s), t = s - seg;
        const x = line[seg][0] + (line[seg + 1][0] - line[seg][0]) * t, z = line[seg][1] + (line[seg + 1][1] - line[seg][1]) * t;
        const patrol = R() < 0.55;
        this.soldiers.add(x, z, patrol ? { path: line, s } : {});
        const sd = this.soldiers.list[this.soldiers.list.length - 1];
        sd.s0 = s0; sd.s1 = s1;
      }
    }
  }

  // véhicule ajouté en cours de partie (objectif de mission), retiré par remove()
  addVehicle(type, x, z, rot) {
    const v = new Vehicle(this.scene, this.colliders, { ...this.models.vehicles, wrecks: this.models.wrecks }, type, x, z, rot);
    this.vehicles.push(v);
    return v;
  }

  remove(v) {
    this.scene.remove(v.mesh);
    v.collider.off = true;
    this.colliders.dynamic = this.colliders.dynamic.filter((it) => it !== v.collider);
    this.vehicles = this.vehicles.filter((o) => o !== v);
  }

  update(dt, drone, camPos, relays = []) {
    for (const c of this.convoys) c.update(dt);
    for (const v of this.vehicles) v.updateHeat(dt);
    const ev = this.soldiers.update(dt, drone, camPos, this.gun, relays);
    this.pending = this.pending.filter((p) => {
      p.t -= dt;
      if (p.t > 0) return true;
      p.fn();
      return false;
    });
    this.gun.update(dt);
    ev.nearMiss = drone.alive && this.gun.nearMiss(drone.pos, 2.5);
    return ev; // { hits : balles au but sur le drone, nearMiss : balles qui frôlent le drone }
  }

  // le drone touche-t-il un soldat ? (le drone kamikaze explose au contact)
  touches(p, r) {
    for (const s of this.soldiers.list) {
      if (!s.alive) continue;
      const g = getHeight(s.x, s.z);
      if (p.y < g - r || p.y > g + 1.85 + r) continue;
      if (Math.hypot(p.x - s.x, p.z - s.z) < 0.3 + r) return true;
    }
    return false;
  }

  // soldat touché par une balle en p (skip : déjà traversés)
  struck(p, skip) {
    return this.soldiers.list.find((s) => {
      if (!s.alive || Math.hypot(p.x - s.x, p.z - s.z) > 0.24 || skip.includes(s)) return false;
      const g = getHeight(s.x, s.z);
      return p.y > g && p.y < g + 1.8;
    });
  }

  // explosion en p (munition w, voir weapons.js) : dégâts aux véhicules, soldats neutralisés. Renvoie le bilan.
  blast(p, obstacle = null, w = WEAPONS.charge) {
    const res = { vehicles: [], damaged: [], soldiers: 0 };
    for (const v of this.vehicles) {
      if (!v.alive) continue;
      const dist = v.distance(p);
      const contact = (obstacle && obstacle.owner === v) || dist < 0.6;
      if (!contact && dist >= w.vehicle) continue;
      // impact direct (plus fort sur le toit, blindage le plus mince), explosion proche ; un camion ne résiste pas
      const top = p.y > v.y + v.size.h * 0.72;
      let dmg = contact ? (top ? w.top : w.contact) : w.near;
      if (v.type === 'truck' && dmg > 0) dmg = v.hp;
      if (dmg <= 0) continue;
      v.hp -= dmg;
      if (v.hp <= 0.01) {
        this.destroyVehicle(v);
        res.vehicles.push(v.type);
      } else {
        res.damaged.push({ type: v.type, left: v.hp / v.maxHp, top });
        // endommagé : fumée sans flammes, équipage qui s'agite (le convoi s'arrête)
        if (!v.smoking) {
          v.smoking = true;
          this.effects.addFire({ x: v.x, y: v.y + v.size.h * 0.8, z: v.z, scale: 0.55, fire: false });
        }
      }
    }
    for (const s of this.soldiers.list) {
      if (!s.alive) continue;
      const d = Math.hypot(p.x - s.x, p.y - (getHeight(s.x, s.z) + 1), p.z - s.z);
      if (d < w.soldier) { this.soldiers.kill(s, p); res.soldiers++; }
    }
    this.score.vehicles += res.vehicles.length;
    this.score.soldiers += res.soldiers;
    return res;
  }

  destroyVehicle(v) {
    v.destroy();
    const c = new THREE.Vector3(v.x, v.y + v.size.h * 0.6, v.z);
    // les munitions et le carburant prennent feu : seconde explosion, puis incendie durable
    this.pending.push({ t: 0.5 + R() * 0.6, fn: () => {
      // explosion du véhicule, munitions qui détonent, incendie (au-delà de 10 feux : explosion seule)
      const box = { x: v.x, y: v.y, z: v.z, h: v.size.h, hl: v.size.hl, hw: v.size.hw, rot: v.rot };
      if (this.fires < 10) { this.effects.vehicleBlast(box, v.type); this.fires++; } else this.effects.explode(c, false, 2.4);
      // soldats tout proches pris dans l'explosion du véhicule
      for (const s of this.soldiers.list) {
        if (s.alive && Math.hypot(s.x - v.x, s.z - v.z) < 9) { this.soldiers.kill(s, c); this.score.soldiers++; }
      }
    } });
  }

  // pour la mini-carte : épaves créées en jeu
  get destroyed() { return this.vehicles.filter((v) => !v.alive); }
}
