// Le drone : modèle 3D (quadricoptère) et modèle de vol arcade.
import * as THREE from 'three';
import { PLAY_HALF, WATER_Y } from './terrain.js';

const clamp = THREE.MathUtils.clamp;

function buildModel() {
  const g = new THREE.Group();
  const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2, ...o });
  const carbon = M(0x151617, { metalness: 0.4, roughness: 0.45 });
  const body = M(0x343a2e, { roughness: 0.75 });
  const motor = M(0x3c3f42, { metalness: 0.85, roughness: 0.3 });
  const prop = M(0x1a1a1a);
  const batt = M(0x3f4a5a);
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  add(box(0.12, 0.012, 0.22), carbon, 0, 0, 0);          // plaque inférieure
  add(box(0.1, 0.04, 0.14), body, 0, 0.026, 0);          // électronique
  add(box(0.075, 0.045, 0.13), batt, 0, 0.07, 0.01);     // batterie
  add(box(0.08, 0.05, 0.016), M(0xb03a2e), 0, 0.07, 0.01); // sangle
  add(box(0.045, 0.04, 0.035), body, 0, 0.022, -0.105);  // caméra
  add(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 14), M(0x050505, { metalness: 0.9, roughness: 0.1 }), 0, 0.024, -0.128, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.003, 0.003, 0.08), carbon, 0, 0.07, 0.1, -0.6);   // antenne

  const props = [];
  const corners = [[1, -1], [-1, -1], [1, 1], [-1, 1]];
  corners.forEach(([sx, sz], i) => {
    const dx = sx * Math.SQRT1_2, dz = sz * Math.SQRT1_2;
    add(box(0.022, 0.009, 0.21), carbon, dx * 0.1, 0, dz * 0.1, 0, Math.atan2(dx, dz));
    add(new THREE.CylinderGeometry(0.016, 0.018, 0.024, 14), motor, dx * 0.2, 0.016, dz * 0.2);
    const p = new THREE.Group();
    p.position.set(dx * 0.2, 0.032, dz * 0.2);
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI * 2;
      add(box(0.085, 0.003, 0.016), prop, Math.cos(a) * 0.045, 0, Math.sin(a) * 0.045, 0, -a, 0, p);
    }
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.092, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })
    );
    p.add(disc);
    g.add(p);
    props.push(p);
    // feux de navigation à l'arrière
    if (sz > 0) add(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: sx > 0 ? 0x30ff60 : 0xff3030 }), dx * 0.2, -0.006, dz * 0.2);
  });

  g.scale.setScalar(1.8);
  return { group: g, props };
}

// Modèle téléchargé (une seule pièce) : on ajoute des disques flous tournants pour les hélices
function fromModel({ object, size }) {
  const g = new THREE.Group();
  g.add(object.clone());
  g.position.y = -0.07; // dessous du drone posé au sol (voir LANDED_OFFSET)
  const props = [];
  const discMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  const r = size.x * 0.2, ox = size.x * 0.27, oz = size.z * 0.27;
  for (const [sx, sz] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
    const p = new THREE.Group();
    p.position.set(sx * ox, size.y * 0.62, sz * oz);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2), discMat);
    disc.userData.noAO = true;
    p.add(disc);
    g.add(p);
    props.push(p);
  }
  return { group: g, props };
}

const LANDED_OFFSET = 0.07;  // hauteur du centre du drone au-dessus du sol quand il est posé
const RADIUS = 0.32;         // rayon de collision
const CRASH_VSPEED = 4;      // m/s : vitesse verticale d'impact au-delà de laquelle le drone se brise
const CRASH_HSPEED = 6;      // m/s : idem à l'horizontale
const OBSTACLE_SPEED = 1.5;  // m/s : en dessous, un contact avec un obstacle n'est qu'un frôlement

// ---- Physique du quadricoptère (FPV 7 pouces avec sa charge)
const G = 9.81;
const MASS = 2.1;                 // kg
const TMAX = MASS * G * 2.4;      // poussée maximale des 4 moteurs (rapport poussée/poids 2,4)
const HOVER = (MASS * G) / TMAX;  // gaz nécessaires au vol stationnaire (~42 %)
const DRAG_LIN = 0.06;            // traînée linéaire (1/s)
const DRAG_QUAD = 0.011;          // traînée quadratique (1/m) → ~110 km/h en palier à 55° d'inclinaison
const MOTOR_TAU = 0.045;          // s : temps de réponse des moteurs
const RATE_TAU = 0.06;            // s : réponse du contrôleur de vitesse angulaire
const MAX_ANG_ACC = 60;           // rad/s²
const ANGLE_KP = 7;               // mode STAB : rappel de l'assiette (1/s)
const ACRO_RATE = 4.0, ACRO_YAW = 3.0; // rad/s au manche plein (mode ACRO)
const CLIMB = 8, DESCENT = 6;     // m/s : vitesses verticales commandées en mode STAB
const WIND = new THREE.Vector3(2.2, 0, 0.7); // même vent que la fumée (effects.js)
const STEP = 1 / 240;             // pas d'intégration de la physique

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _up = new THREE.Vector3();

export class Drone {
  constructor(scene, model = null) {
    const { group, props } = model ? fromModel(model) : buildModel();
    this.root = new THREE.Group();
    this.root.add(group);
    this.model = group;
    this.props = props;
    scene.add(this.root);

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();   // orientation (repère du drone : x droite, y haut, -z avant)
    this.w = new THREE.Vector3();      // vitesse angulaire, repère du drone (rad/s)
    this.thrust = 0;                   // N
    this.mode = 'stab';                // stab : assiette et altitude assistées ; acro : vitesses angulaires, gaz directs
    this.maxTilt = THREE.MathUtils.degToRad(40); // inclinaison maximale en STAB (molette)
    this.heading = 0;                  // cap visé en STAB
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.ground = 0;
    this.time = 0;
    this.state = 'landed'; // landed | flying | falling | destroyed
    this.repair();
  }

  // dégâts dus aux tirs : points de vie, perte de poussée, déséquilibre (moteur ou hélice touchés)
  repair() {
    this.hp = 3;
    this.thrustK = 1;
    this.shake = 0;
    this.bias = new THREE.Vector3();
    this.shotDown = false;
  }

  // une balle touche le drone : 'hit' (endommagé) ou 'down' (abattu : moteurs coupés, chute)
  hit() {
    if (this.state !== 'flying') return null;
    this.hp -= Math.random() < 0.25 ? 3 : 1; // batterie, contrôleur ou caméra : coup fatal
    this.w.add(new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6));
    if (this.hp <= 0) {
      this.shotDown = true;
      this.state = 'falling';
      return 'down';
    }
    this.thrustK *= 0.84;
    this.shake += 0.6;
    this.bias.add(new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 1.6));
    return 'hit';
  }

  // direction avant à l'horizontale (pour la caméra poursuite)
  get forward() {
    const f = _v.set(0, 0, -1).applyQuaternion(this.q).setY(0);
    if (f.lengthSq() < 1e-4) f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return f.normalize().clone();
  }
  get alive() { return this.state !== 'destroyed'; }
  get throttle() { return this.thrust / TMAX; }
  get speed() { return this.vel.length(); }

  setMode(m) {
    this.mode = m;
    this.heading = this.yaw;
  }

  // nouveau drone posé sur la plateforme
  spawn(padPos, yaw) {
    this.pos.copy(padPos);
    this.pos.y += LANDED_OFFSET;
    this.vel.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.q.setFromEuler(_e.set(0, yaw, 0));
    this.heading = yaw;
    this.thrust = 0;
    this.state = 'landed';
    this.repair();
    this.model.visible = true;
    this.syncAngles();
    this.syncMesh();
  }

  // perte de liaison : sécurité « failsafe », les moteurs se coupent et le drone tombe
  cutLink() {
    if (this.state === 'flying') {
      this.state = 'falling';
      this.w.add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3));
    }
  }

  destroy() {
    this.state = 'destroyed';
    this.vel.set(0, 0, 0);
    this.model.visible = false;
  }

  syncAngles() {
    _e.setFromQuaternion(this.q, 'YXZ');
    this.yaw = _e.y; this.pitch = _e.x; this.roll = _e.z;
  }

  // gaz demandés en mode ACRO : manche au neutre = vol stationnaire (à plat)
  acroThrottle(up) {
    return up >= 0 ? HOVER + up * (1 - HOVER) : HOVER * (1 + up);
  }

  /**
   * @param world { surface(x, z), hit(x, y, z, r), terrain(x, z) }
   * @returns null ou un évènement { type: 'crash', water, pos, obstacle } | { type: 'landed' } | { type: 'takeoff' }
   */
  update(dt, inp, world) {
    this.time += dt;
    let event = null;
    if (this.state === 'destroyed') return null;
    if (inp.wheel) this.maxTilt = clamp(this.maxTilt - inp.wheel * 0.05, 0.26, 1.05);

    if (this.state === 'landed') {
      this.ground = world.surface(this.pos.x, this.pos.z);
      const go = this.mode === 'stab' ? inp.up > 0.3 : this.acroThrottle(inp.up) > HOVER * 1.15;
      if (!go) {
        this.thrust = 0;
        this.spinProps(dt, 18);
        this.syncMesh();
        return null;
      }
      this.state = 'flying';
      this.thrust = MASS * G * 1.05;
      this.heading = this.yaw;
      event = { type: 'takeoff' };
    }

    // la souris tourne le drone (lacet) directement
    if (this.state === 'flying' && inp.mdx) {
      if (this.mode === 'stab') this.heading -= inp.mdx * 0.0025;
      else this.q.multiply(_q.setFromAxisAngle(_up.set(0, 1, 0), -inp.mdx * 0.0025));
    }

    // ---- Intégration de la physique (pas fixes)
    const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n;
    const alt = this.pos.y - world.surface(this.pos.x, this.pos.z);
    for (let k = 0; k < n; k++) this.physics(h, inp, alt);

    // ---- Déplacement par petits pas, avec collisions : on ne traverse pas un tronc même à pleine vitesse
    const step = this.vel.clone().multiplyScalar(dt);
    const steps = Math.max(1, Math.ceil(step.length() / 0.25));
    step.divideScalar(steps);
    for (let k = 0; k < steps; k++) {
      this.pos.add(step);
      for (const a of ['x', 'z']) {
        if (Math.abs(this.pos[a]) > PLAY_HALF) { this.pos[a] = Math.sign(this.pos[a]) * PLAY_HALF; this.vel[a] = 0; step[a] = 0; }
      }
      if (this.pos.y > 650) { this.pos.y = 650; this.vel.y = Math.min(0, this.vel.y); }

      const speed = this.vel.length();
      // obstacles
      const obstacle = world.hit(this.pos.x, this.pos.y, this.pos.z, RADIUS);
      if (obstacle) {
        if (this.state === 'falling' || speed > OBSTACLE_SPEED) return this.crash(false, obstacle);
        this.pos.sub(step);
        this.vel.multiplyScalar(-0.3);
        break;
      }
      // eau
      const terrain = world.terrain(this.pos.x, this.pos.z);
      if (terrain < WATER_Y && this.pos.y - RADIUS * 0.5 < WATER_Y) return this.crash(true);
      // sol ou plateforme
      const surf = world.surface(this.pos.x, this.pos.z);
      this.ground = Math.max(surf, WATER_Y);
      if (this.pos.y < surf + LANDED_OFFSET) {
        const vs = -this.vel.y, hs = Math.hypot(this.vel.x, this.vel.z);
        const level = _up.set(0, 1, 0).applyQuaternion(this.q).y;
        // impact trop rapide, ou drone trop penché : les hélices touchent le sol
        if (this.state === 'falling' || vs > CRASH_VSPEED || hs > CRASH_HSPEED || level < 0.75) return this.crash(false);
        this.pos.y = surf + LANDED_OFFSET;
        const wantsUp = this.mode === 'stab' ? inp.up > 0 : this.acroThrottle(inp.up) > HOVER * 1.1;
        if (!wantsUp && vs > -0.5) {
          // posé : remise à plat, moteurs au ralenti
          this.vel.set(0, 0, 0);
          this.w.set(0, 0, 0);
          this.syncAngles();
          this.q.setFromEuler(_e.set(0, this.yaw, 0));
          this.thrust = 0;
          this.state = 'landed';
          event = { type: 'landed' };
          break;
        }
        this.vel.y = Math.max(0, this.vel.y);
        this.vel.x *= 0.9; this.vel.z *= 0.9; // frottement des patins
      }
    }
    this.ground = Math.max(world.surface(this.pos.x, this.pos.z), WATER_Y);

    this.syncAngles();
    this.spinProps(dt, 15 + (this.thrust / TMAX) * 120);
    this.syncMesh();
    return event;
  }

  // un pas de physique : contrôleur de vol, moteurs, forces
  physics(h, inp, alt) {
    const up = _up.set(0, 1, 0).applyQuaternion(this.q);
    const wT = _v;
    let tCmd = 0;

    if (this.state === 'flying') {
      if (this.mode === 'stab') {
        // manches → assiette visée (tangage, roulis) et cap ; altitude : vitesse verticale visée
        const len = Math.hypot(inp.forward, inp.right), nrm = len > 1 ? 1 / len : 1;
        this.heading -= inp.yaw * 2.0 * h;
        _q2.setFromEuler(_e.set(-inp.forward * nrm * this.maxTilt, this.heading, -inp.right * nrm * this.maxTilt));
        // erreur d'orientation dans le repère du drone → vitesse angulaire visée
        _q.copy(this.q).invert().multiply(_q2);
        if (_q.w < 0) { _q.x = -_q.x; _q.y = -_q.y; _q.z = -_q.z; _q.w = -_q.w; }
        const sinHalf = Math.hypot(_q.x, _q.y, _q.z);
        const ang = 2 * Math.atan2(sinHalf, _q.w);
        if (sinHalf > 1e-6) wT.set(_q.x, _q.y, _q.z).multiplyScalar((ang / sinHalf) * ANGLE_KP); else wT.set(0, 0, 0);
        if (wT.length() > 9) wT.setLength(9);
        // vitesse verticale visée (descente freinée près du sol), poussée compensant l'inclinaison
        let vzT = inp.up >= 0 ? inp.up * CLIMB : inp.up * DESCENT;
        vzT = Math.max(vzT, -(1.2 + Math.max(0, alt - 0.5) * 1.1));
        const az = G + 3.5 * (vzT - this.vel.y);
        tCmd = clamp((MASS * az) / Math.max(0.35, up.y), 0, TMAX * this.thrustK);
      } else {
        // ACRO : les manches commandent les vitesses de rotation, les gaz sont directs
        wT.set(-inp.forward * ACRO_RATE, -inp.yaw * ACRO_YAW, -inp.right * ACRO_RATE);
        tCmd = this.acroThrottle(inp.up) * TMAX * this.thrustK;
      }
      // turbulences et souffle des hélices : petites perturbations de l'assiette
      // un drone touché vibre et tire d'un côté (hélice ébréchée, moteur affaibli)
      const t = this.time, gust = (0.6 + this.vel.length() * 0.05) * (1 + this.shake * 3);
      this.w.x += (Math.sin(t * 11.3) + Math.sin(t * 17.9 + 1.3)) * gust * h + this.bias.x * h;
      this.w.y += this.bias.y * h;
      this.w.z += (Math.sin(t * 13.7 + 2.1) + Math.sin(t * 7.1)) * gust * h + this.bias.z * h;
    } else {
      // chute libre : plus de contrôle, la rotation continue (légèrement amortie par l'air)
      wT.copy(this.w).multiplyScalar(0.995);
    }

    // contrôleur de vitesse angulaire (accélération limitée)
    _a.subVectors(wT, this.w).divideScalar(RATE_TAU);
    if (_a.length() > MAX_ANG_ACC) _a.setLength(MAX_ANG_ACC);
    this.w.addScaledVector(_a, h);
    // intégration de l'orientation (rotation dans le repère du drone)
    const wl = this.w.length();
    if (wl > 1e-6) this.q.multiply(_q.setFromAxisAngle(_a.copy(this.w).divideScalar(wl), wl * h)).normalize();

    // moteurs : la poussée suit la commande avec un léger retard
    this.thrust += (tCmd - this.thrust) * (1 - Math.exp(-h / MOTOR_TAU));
    // effet de sol : un peu plus de portance tout près du sol
    const ge = alt < 1.2 ? 1 + 0.12 * (1 - alt / 1.2) : 1;

    // forces : poussée selon l'axe du drone, gravité, traînée par rapport à l'air (vent en rafales)
    up.set(0, 1, 0).applyQuaternion(this.q);
    const gustK = 1 + 0.45 * Math.sin(this.time * 0.37) * Math.sin(this.time * 1.13 + 0.5);
    _a.copy(this.vel).addScaledVector(WIND, -gustK); // vitesse par rapport à l'air
    const air = _a.length();
    const acc = up.multiplyScalar((this.thrust * ge) / MASS);
    acc.y -= G;
    acc.addScaledVector(_a, -(DRAG_LIN + DRAG_QUAD * air));
    this.vel.addScaledVector(acc, h);
  }

  // obstacle : objet percuté (collisions.js), pour placer la trace d'impact
  crash(water, obstacle = null) {
    const pos = this.pos.clone();
    this.destroy();
    return { type: 'crash', water, pos, obstacle, shot: this.shotDown };
  }

  // mise à feu volontaire de la charge (drone kamikaze)
  detonate() {
    if (this.state !== 'flying' && this.state !== 'falling') return null;
    return this.crash(false);
  }

  spinProps(dt, speed) {
    this.props.forEach((p, i) => { p.rotation.y += speed * dt * (i % 3 === 0 ? 1 : -1); });
  }

  syncMesh() {
    this.root.position.copy(this.pos);
    this.model.quaternion.copy(this.q);
  }
}
