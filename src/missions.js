// Mode mission : objectifs à trouver et à détruire dans la profondeur du dispositif ennemi.
//  - radar de surveillance (type P-18 sur camion) caché dans une zone de recherche ;
//  - batterie antiaérienne (deux ZU-23-2) qui tire sur le drone ;
//  - batterie d'obusiers (trois D-30 sous filet) qui tire régulièrement vers les lignes amies.
// Radar et obusier : modèles téléchargés (voir assets/README.md) ; ZU-23-2 procédural.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getHeight, frontZ, trenchLines } from './terrain.js';
import { camoNet } from './base.js';
import { WEAPONS } from './weapons.js';
import { difficulty } from './difficulty.js';

const R = Math.random;
const rr = (a, b) => a + (b - a) * R();
const gauss = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(6.2832 * R());
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const MISSIONS = [
  {
    id: 'radar', name: 'Radar de surveillance',
    brief: 'Un radar de veille aérienne guide les tirs antiaériens ennemis. Sa position exacte est inconnue : '
      + 'fouillez la zone de recherche (cercle orange sur la carte), repérez-le — son antenne tourne — et détruisez-le.',
  },
  {
    id: 'aa', name: 'Batterie antiaérienne',
    brief: 'Deux canons ZU-23-2 protègent le secteur. Ils ouvrent le feu à plusieurs centaines de mètres : '
      + 'approchez à basse altitude, à couvert du relief, et attaquez vite. Détruisez les deux pièces.',
  },
  {
    id: 'arty', name: "Batterie d'artillerie",
    brief: "Trois obusiers D-30 camouflés pilonnent nos positions. Leurs départs de coup trahissent la batterie : "
      + 'trouvez-la dans la zone indiquée et détruisez les trois pièces (un impact direct par pièce).',
  },
];

// ---------------------------------------------------------------- Modèles procéduraux

let M = null;
function materials() {
  M ??= {
    olive: new THREE.MeshStandardMaterial({ color: 0x4a5034, roughness: 0.75, metalness: 0.25 }),
    green: new THREE.MeshStandardMaterial({ color: 0x3d4a33, roughness: 0.8, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x25271f, roughness: 0.5, metalness: 0.65 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x75776d, roughness: 0.45, metalness: 0.7 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x171717, roughness: 0.95, metalness: 0 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5f5138, roughness: 0.9, metalness: 0 }),
    earth: new THREE.MeshStandardMaterial({ color: 0x6b5a43, roughness: 1, metalness: 0 }),
    burnt: new THREE.MeshStandardMaterial({ color: 0x2a221b, roughness: 0.95, metalness: 0.15 }),
  };
  return M;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14);

function box(g, mat, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  g.add(m);
  return m;
}
// cylindre d'axe y (rx = π/2 : axe z, rz = π/2 : axe x)
function cyl(g, mat, r, h, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(CYL, mat);
  m.scale.set(r, h, r); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  g.add(m);
  return m;
}

// fusionne les maillages d'un groupe par matériau (quelques appels de rendu au lieu de dizaines)
function merged(g) {
  g.updateMatrixWorld(true);
  const by = new Map();
  g.traverse((m) => {
    if (!m.isMesh) return;
    if (!by.has(m.material)) by.set(m.material, []);
    by.get(m.material).push(m.geometry.clone().applyMatrix4(m.matrixWorld));
  });
  const out = new THREE.Group();
  for (const [mat, list] of by) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

// Radar de veille P-18 sur Oural-4320 (modèle téléchargé) : la tête d'antenne (nœud PK_spin_6) tourne
// autour du mât. Cabine vers +x local, mât en x = -1,76.
function makeRadar(src) {
  const m = materials();
  const root = new THREE.Group();
  const body = src.clone();
  body.rotation.y = -Math.PI / 2;
  root.add(body);
  const head = body.getObjectByName('PK_spin_6');
  const parts = new THREE.Group();
  // abri du groupe électrogène à côté du camion
  box(parts, m.green, 1.6, 1.3, 1.2, -1.0, 0.65, 3.0);
  cyl(parts, m.dark, 0.06, 0.6, -1.4, 1.5, 3.0);
  const st = merged(parts);
  root.add(st);
  // filet de camouflage sur la cabine et le shelter, l'antenne dépasse
  const net = camoNet(new THREE.Matrix4(), -0.4, 0, 8.0, 3.4, 3.85);
  root.add(net);
  return { root, body, head, net, st };
}

// Canon antiaérien bitube ZU-23-2 dans une alvéole de terre ; canons vers -z local
function makeZU() {
  const m = materials();
  const root = new THREE.Group();
  const base = new THREE.Group();
  box(base, m.green, 0.9, 0.35, 2.3, 0, 0.3, 0);
  box(base, m.green, 2.0, 0.2, 0.3, 0, 0.2, 0.7);
  box(base, m.green, 2.0, 0.2, 0.3, 0, 0.2, -0.7);
  cyl(base, m.green, 0.6, 0.12, 0, 0.53, 0);
  for (const sx of [-1, 1]) cyl(base, m.tire, 0.42, 0.24, sx * 2.6, 0.24, 1.8, 0, 0, Math.PI / 2 + 0.1 * sx); // roues démontées
  const st = merged(base);
  root.add(st);
  // alvéole : talus de terre circulaire, ouvert à l'arrière
  const bg = new THREE.TorusGeometry(3.4, 0.9, 8, 40, Math.PI * 1.7);
  const bp = bg.attributes.position;
  for (let i = 0; i < bp.count; i++) { // talus irrégulier : terre jetée à la pelle
    const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i);
    const n = 0.18 * Math.sin(x * 2.3 + y * 1.7) + 0.12 * Math.sin(y * 3.1 - x * 2.9 + z * 4) + 0.08 * Math.sin(x * 5.7 + y * 4.3);
    const a = Math.atan2(y, x), r = Math.hypot(x, y);
    const k = 1 + n * 0.35;
    bp.setXYZ(i, Math.cos(a) * (3.4 + (r - 3.4) * k), Math.sin(a) * (3.4 + (r - 3.4) * k), z * (0.9 + n));
  }
  bg.computeVertexNormals();
  const berm = new THREE.Mesh(bg, m.earth);
  berm.rotation.set(-Math.PI / 2, 0, Math.PI * 0.65);
  berm.scale.set(1, 1, 0.85);
  berm.position.y = -0.15;
  berm.castShadow = berm.receiveShadow = true;
  root.add(berm);
  const tg = new THREE.Group();
  box(tg, m.green, 1.5, 0.18, 1.7, 0, 0, 0.1);
  box(tg, m.green, 0.36, 0.5, 0.6, -0.62, 0.35, -0.1);        // caisses à munitions
  box(tg, m.green, 0.36, 0.5, 0.6, 0.62, 0.35, -0.1);
  box(tg, m.dark, 0.4, 0.08, 0.35, 0, 0.45, 0.8);              // siège du tireur
  box(tg, m.dark, 0.12, 0.5, 0.12, 0.15, 0.7, 0.35);           // viseur
  const turret = merged(tg);
  turret.position.y = 0.62;
  root.add(turret);
  const cg = new THREE.Group();
  for (const sx of [-0.17, 0.17]) {
    box(cg, m.green, 0.22, 0.3, 1.1, sx, 0, 0.15);             // culasses
    cyl(cg, m.dark, 0.045, 2.6, sx, 0, -1.6, Math.PI / 2);     // tubes
    cyl(cg, m.dark, 0.075, 0.32, sx, 0, -3.0, Math.PI / 2);    // cache-flammes
  }
  const cradle = merged(cg);
  cradle.position.set(0, 0.62, 0);
  turret.add(cradle);
  return { root, turret, cradle, st, berm };
}

// Obusier D-30 de 122 mm (modèle téléchargé) en batterie : trois flèches au sol, tourelle (bouclier et tube)
// tube vers -z local ; caisses d'obus et filet procéduraux
const D30_MUZZLE = new THREE.Vector3(0, 0.29, 4.05); // bouche du tube, repère de la tourelle (tube vers +z du fichier)
function makeD30(src) {
  const m = materials();
  const root = new THREE.Group();
  const body = src.clone();
  body.rotation.y = Math.PI;
  root.add(body);
  const turret = body.getObjectByName('Turret_1');
  turret.userData.z0 = turret.position.z;
  const base = new THREE.Group();
  for (let i = 0; i < 5; i++) box(base, m.wood, 1.1, 0.32, 0.45, 2.9 + (i % 2) * 0.15, 0.16 + Math.floor(i / 2) * 0.33, 1.6 + (i % 2) * 0.5, 0, 0.1 * i, 0);
  const st = merged(base);
  root.add(st);
  const net = camoNet(new THREE.Matrix4(), 0, 0.9, 6.6, 5.4, 2.7); // le tube dépasse du filet
  root.add(net);
  return { root, body, turret, st, net };
}

// assombrit toutes les pièces d'un objet détruit
const CHARRED = new WeakMap();
function charred(mat) {
  let b = CHARRED.get(mat);
  if (!b) {
    b = mat.clone();
    b.color = new THREE.Color(0.15, 0.11, 0.085); // calciné, la texture reste visible en très sombre
    b.roughness = 0.95; b.metalness = 0.15; b.roughnessMap = null; b.metalnessMap = null;
    b.emissive = new THREE.Color(0); b.emissiveMap = null;
    CHARRED.set(mat, b);
  }
  return b;
}
function burn(obj) {
  const b = materials().burnt;
  obj.traverse((o) => {
    if (o.isMesh && !o.userData.noAO && o.material !== materials().earth) o.material = o.material.map ? charred(o.material) : b;
  });
}

// ---------------------------------------------------------------- Objectifs

const ZU = { range: 900, rof: 0.032, mag: 100, aim: 0.006, lead: 0.22, size: 0.22, minPitch: -0.06, slew: 1.0 };

class Objective {
  constructor(kind, name, x, z, rot, scene, colliders) {
    this.kind = kind; this.name = name;
    this.x = x; this.z = z; this.rot = rot;
    this.y = getHeight(x, z) - 0.05;
    this.alive = true; this.found = false;
    this.cols = [];
    this.scene = scene; this.colliders = colliders;
  }

  // volume de collision (boîte verticale, propriétaire = cet objectif)
  addBox(hx, hz, y0, y1, ox = 0, oz = 0, rot = this.rot) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    const it = this.colliders.dynamicBox(this, hx, hz, y1 - y0);
    it.x = this.x + ox * c + oz * s; it.z = this.z - ox * s + oz * c;
    it.c = Math.cos(rot); it.s = Math.sin(rot);
    it.y0 = this.y + y0; it.y1 = this.y + y1;
    this.cols.push(it);
    return it;
  }

  distance(p) {
    let best = Infinity;
    for (const it of this.cols) {
      const dx = p.x - it.x, dz = p.z - it.z;
      const lx = dx * it.c - dz * it.s, lz = dx * it.s + dz * it.c;
      const ex = Math.max(0, Math.abs(lx) - it.hx), ez = Math.max(0, Math.abs(lz) - it.hz);
      const ey = Math.max(0, p.y - it.y1, it.y0 - p.y);
      best = Math.min(best, Math.hypot(ex, ey, ez));
    }
    return best;
  }

  place(root) {
    this.root = root;
    root.position.set(this.x, this.y, this.z);
    root.rotation.y = this.rot;
    this.scene.add(root);
  }

  dispose() {
    this.scene.remove(this.root);
    for (const it of this.cols) it.off = true;
    this.colliders.dynamic = this.colliders.dynamic.filter((it) => !this.cols.includes(it));
  }
}

// le point p est-il visible depuis (x, y, z) ? (relief seulement)
function sees(x, y, z, p, n = 20) {
  for (let i = 1; i < n; i++) {
    const t = i / n, px = x + (p.x - x) * t, py = y + (p.y - y) * t, pz = z + (p.z - z) * t;
    if (getHeight(px, pz) > py + 0.1) return false;
  }
  return true;
}

export class Missions {
  constructor(scene, { targets, effects, colliders, models }) {
    this.scene = scene;
    this.targets = targets;
    this.effects = effects;
    this.colliders = colliders;
    this.models = models;
    this.active = null;   // définition de la mission en cours (MISSIONS) ou null : vol libre
    this.objs = [];
    this.crew = [];
    this.done = false;
    this.time = 0;
    this.drones = 0;
    this.zone = null;     // { x, z, r } : zone de recherche affichée sur la carte
    this.events = [];     // messages à afficher (repérage…)
  }

  clear() {
    for (const o of this.objs) o.dispose();
    for (const s of this.crew) this.targets.soldiers.remove(s);
    this.objs = []; this.crew = [];
    this.active = null; this.zone = null; this.done = false;
  }

  start(id) {
    this.clear();
    const def = MISSIONS.find((m) => m.id === id);
    if (!def) return;
    this.active = def;
    this.time = 0;
    this.drones = 1;
    this[id]();
  }

  // emplacement dégagé, plat, côté ennemi, loin des tranchées et des autres cibles
  spot(minDepth, maxDepth, clear = 7) {
    for (let k = 0; k < 600; k++) {
      const x = rr(-620, 620);
      const z = frontZ(x) - rr(minDepth, maxDepth);
      if (!this.targets.okSpot(x, z, minDepth)) continue;
      const h = getHeight(x, z);
      const slope = Math.abs(getHeight(x + 5, z) - getHeight(x - 5, z)) + Math.abs(getHeight(x, z + 5) - getHeight(x, z - 5));
      if (slope > 1.2) continue;
      if (this.colliders.hit(x, h + 1.5, z, clear)) continue;
      if (this.targets.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 40)) continue;
      let nearTrench = false;
      for (const l of trenchLines) for (const [tx, tz] of l) if (Math.abs(tx - x) < 12 && Math.abs(tz - z) < 12) nearTrench = true;
      if (nearTrench) continue;
      return [x, z];
    }
    return null;
  }

  addCrew(x, z, n, r, brave) {
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28, d = rr(r * 0.6, r);
      this.crew.push(this.targets.soldiers.spawn(x + Math.cos(a) * d, z + Math.sin(a) * d, { brave }));
    }
  }

  // ---- Mission 1 : radar caché dans une zone de recherche
  radar() {
    const p = this.spot(220, 520, 9) ?? [-200, -300];
    const o = new Objective('radar', 'Radar P-18', p[0], p[1], rr(0, 6.28), this.scene, this.colliders);
    const parts = makeRadar(this.models.radar);
    o.parts = parts;
    o.place(parts.root);
    o.addBox(3.7, 1.35, -1, 3.5);
    o.addBox(0.35, 0.35, 3.5, 7.8, -1.76, 0);
    o.head = o.addBox(1.3, 6.4, 5.6, 9.75, -1.76, 0); // antenne : grand axe selon z local au repos
    o.spin = R() * 6;
    this.objs.push(o);
    this.addCrew(p[0], p[1], 3, 9, true);
    const a = R() * 6.28, d = rr(40, 110);
    this.zone = { x: p[0] + Math.cos(a) * d, z: p[1] + Math.sin(a) * d, r: 180 };
  }

  // ---- Mission 2 : deux canons ZU-23-2
  aa() {
    const p = this.spot(180, 420, 12) ?? [-150, -250];
    const face = Math.PI; // canons tournés vers le sud (lignes amies)
    for (let i = 0; i < 2; i++) {
      const a = R() * 6.28;
      const x = p[0] + (i ? Math.cos(a) * 32 : 0), z = p[1] + (i ? Math.sin(a) * 32 : 0);
      const o = new Objective('zu', `ZU-23-2 n°${i + 1}`, x, z, R() * 6.28, this.scene, this.colliders);
      const parts = makeZU();
      o.parts = parts;
      o.place(parts.root);
      o.addBox(1.1, 1.3, -1, 1.7);
      o.yaw = face - o.rot + rr(-0.5, 0.5); // orientation de la tourelle, relative à l'affût
      o.pitch = 0.3;
      Object.assign(o, { react: -1, burst: 0, cool: 0, rof: 0, mag: ZU.mag, reload: 0, losT: 0, los: false, shots: 0, barrel: 0 });
      this.objs.push(o);
      this.addCrew(x, z, 2, 5, false);
    }
    const a = R() * 6.28, d = rr(15, 50);
    this.zone = { x: p[0] + Math.cos(a) * d, z: p[1] + Math.sin(a) * d, r: 110 };
  }

  // ---- Mission 3 : trois obusiers D-30
  arty() {
    const p = this.spot(380, 600, 14) ?? [-100, -480];
    const dir = R() * 6.28;
    for (let i = 0; i < 3; i++) {
      const x = p[0] + Math.cos(dir) * (i - 1) * 28 + rr(-4, 4), z = p[1] + Math.sin(dir) * (i - 1) * 28 + rr(-4, 4);
      // tube vers le sud (-z local tourné de π)
      const o = new Objective('d30', `Obusier D-30 n°${i + 1}`, x, z, Math.PI + rr(-0.15, 0.15), this.scene, this.colliders);
      const parts = makeD30(this.models.d30);
      o.parts = parts;
      o.place(parts.root);
      o.addBox(1.25, 2.5, -1, 2.0, 0, -1.4);
      o.addBox(3.2, 2.8, -1, 0.6, 0, 0.75);
      o.next = 6 + i * 5 + R() * 10; // prochain départ de coup
      o.recoil = 0;
      this.objs.push(o);
      this.addCrew(x, z, 2, 6, false);
    }
    const a = R() * 6.28, d = rr(20, 70);
    this.zone = { x: p[0] + Math.cos(a) * d, z: p[1] + Math.sin(a) * d, r: 150 };
  }

  // ---------------------------------------------------------------- Mise à jour

  update(dt, drone) {
    const ev = { hits: 0 };
    if (!this.active) return ev;
    if (!this.done) this.time += dt;
    const gun = this.targets.gun;
    for (const o of this.objs) {
      if (o.kind === 'radar' && o.alive) {
        o.spin += dt * 0.65; // 6 tr/min
        o.parts.head.rotation.y = o.spin;
        const a = o.rot + o.spin;
        o.head.c = Math.cos(a); o.head.s = Math.sin(a);
      }
      if (o.kind === 'zu') this.zuUpdate(o, dt, drone, gun, ev);
      if (o.kind === 'd30') this.d30Update(o, dt);
      // repérage : objectif vu de près par la caméra du drone
      if (!o.found && o.alive && drone.alive) {
        o.seeT = (o.seeT ?? 0) - dt;
        if (o.seeT <= 0) {
          o.seeT = 0.3;
          const d = Math.hypot(drone.pos.x - o.x, drone.pos.z - o.z);
          if (d < (o.kind === 'radar' ? 230 : 260) && sees(o.x, o.y + 3, o.z, drone.pos)) this.spotted(o);
        }
      }
    }
    return ev;
  }

  spotted(o) {
    if (o.found) return;
    o.found = true;
    this.events.push(`${o.name.toUpperCase()} REPÉRÉ`);
  }

  zuUpdate(o, dt, drone, gun, ev) {
    if (!o.alive) return;
    const p = o.parts;
    const pivot = new THREE.Vector3(o.x, o.y + 1.24, o.z);
    const dx = drone.pos.x - o.x, dz = drone.pos.z - o.z, dy = drone.pos.y - pivot.y;
    const dh = Math.hypot(dx, dz), d = Math.hypot(dh, dy);
    let engage = drone.state === 'flying' && d < ZU.range * difficulty.range;
    if (engage) {
      o.losT -= dt;
      if (o.losT <= 0) { o.losT = 0.3; o.los = sees(pivot.x, pivot.y + 0.3, pivot.z, drone.pos, 30); }
      engage = o.los;
    }
    if (!engage) { o.react = -1; this.aim(o, dt, o.pitch, 0.3); return; }
    // le tireur vise : traverse et site limités en vitesse
    const yawT = Math.atan2(-dx, -dz) - o.rot;
    const pitchT = Math.atan2(dy, dh);
    this.aim(o, dt, yawT, Math.max(ZU.minPitch, pitchT));
    if (o.react < 0) o.react = rr(1.0, 2.6) * difficulty.react;
    if (o.react > 0) { o.react = Math.max(0, o.react - dt); return; }
    if (!o.found) this.spotted(o); // il se dévoile en ouvrant le feu
    if (o.reload > 0) { o.reload -= dt; if (o.reload <= 0) o.mag = ZU.mag; return; }
    if (o.cool > 0) { o.cool -= dt; return; }
    const off = Math.abs(angle(yawT - o.yaw)) + Math.abs(Math.max(ZU.minPitch, pitchT) - o.pitch);
    if (off > 0.06 || pitchT < ZU.minPitch - 0.03) return; // pas en ligne, ou drone trop bas (masqué par le talus)
    if (o.burst <= 0) { o.burst = Math.floor(rr(12, 30)); o.rof = 0; o.inBurst = 0; }
    o.rof -= dt;
    while (o.rof <= 0 && o.burst > 0 && o.mag > 0) {
      this.zuFire(o, drone, d, gun, ev);
      o.rof += ZU.rof; o.burst--; o.mag--; o.inBurst++;
      if (o.mag <= 0) { o.reload = rr(6, 9); o.burst = 0; }
      else if (o.burst <= 0) o.cool = rr(0.6, 1.8);
    }
  }

  aim(o, dt, yawT, pitchT) {
    const k = ZU.slew * dt;
    const dyaw = angle(yawT - o.yaw);
    o.yaw += Math.max(-k, Math.min(k, dyaw));
    o.pitch += Math.max(-k * 0.8, Math.min(k * 0.8, pitchT - o.pitch));
    o.parts.turret.rotation.y = o.yaw;
    o.parts.cradle.rotation.x = o.pitch;
  }

  zuFire(o, drone, d, gun, ev) {
    const p = o.parts;
    p.cradle.updateWorldMatrix(true, false);
    const side = (o.barrel ^= 1) ? 0.17 : -0.17;
    const muzzle = new THREE.Vector3(side, 0, -3.15).applyMatrix4(p.cradle.matrixWorld);
    const u = new THREE.Vector3().subVectors(drone.pos, muzzle).normalize();
    const vPerp = drone.vel.clone().addScaledVector(u, -drone.vel.dot(u)).length();
    const sigma = Math.hypot(ZU.aim, (vPerp / d) * ZU.lead) * (1 + 0.02 * o.inBurst) * difficulty.spread;
    const size = (drone.cfg?.size ?? 0.2) * 1.1;
    const pHit = 1 - Math.exp(-((size / d) ** 2) / (2 * sigma * sigma));
    const to = drone.pos.clone();
    if (R() < pHit) ev.hits += 2; // obus de 23 mm : dégâts doubles
    else {
      const off = new THREE.Vector3(gauss(), gauss(), gauss()).multiplyScalar(sigma * d);
      if (off.length() < 0.6) off.setLength(0.6 + R());
      to.add(off);
    }
    gun.shot(muzzle, to, o.shots++ % 2 === 0, 2.2);
  }

  d30Update(o, dt) {
    if (!o.alive) return;
    o.recoil = Math.max(0, o.recoil - dt * 1.4);
    o.parts.turret.position.z = o.parts.turret.userData.z0 - 0.12 * Math.min(1, o.recoil * 4) * o.recoil; // léger recul
    o.next -= dt;
    if (o.next > 0) return;
    o.next = rr(25, 45);
    o.recoil = 1;
    const t = o.parts.turret;
    t.updateWorldMatrix(true, false);
    const muzzle = D30_MUZZLE.clone().applyMatrix4(t.matrixWorld);
    this.effects.explode(muzzle, false, 0.65);
    this.effects.sparks.burst(muzzle, 30, 14);
    this.effects.shockwave(o.x, o.z, o.y, 9);
  }

  // ---------------------------------------------------------------- Explosion du drone

  // renvoie les noms des objectifs détruits par une explosion en p
  blast(p, obstacle, w = WEAPONS.charge) {
    const out = [];
    if (!this.active) return out;
    for (const o of this.objs) {
      if (!o.alive) continue;
      const contact = obstacle?.owner === o || o.distance(p) < 0.6;
      const reach = w.obj * (o.kind === 'd30' ? 0.72 : 1);
      if (!contact && o.distance(p) > reach) continue;
      this.destroy(o);
      out.push(o.name);
    }
    if (out.length && !this.done && this.objs.every((o) => !o.alive)) this.done = true;
    return out;
  }

  destroy(o) {
    o.alive = false;
    o.found = true;
    const p = o.parts;
    const fx = this.effects;
    if (o.kind === 'radar') {
      // le camion brûle, le mât plie et l'antenne s'écrase à côté
      p.root.remove(p.net);
      p.root.attach(p.head); // l'antenne arrachée s'écrase à côté du camion
      burn(p.root);
      p.head.position.set(-1.5, 0.5, 3.2);
      p.head.rotation.set(1.35, 0.2, 0.1);
      for (const it of o.cols.slice(1)) it.off = true;
      fx.vehicleBlast({ x: o.x, y: o.y, z: o.z, h: 3.5, hl: 3.7, hw: 1.35, rot: o.rot }, 'truck');
    } else if (o.kind === 'zu') {
      burn(p.root);
      p.cradle.rotation.x = -0.12;
      p.turret.rotation.z = 0.15;
      const c = new THREE.Vector3(o.x, o.y + 1, o.z);
      fx.explode(c, false, 1.6);
      fx.sparks.burst(c, 90, 16);
      // munitions de 23 mm qui détonent
      for (let i = 0; i < 6; i++) {
        fx.timers.push({ t: 0.5 + R() * 6, fn: () => {
          const q = c.clone().add(new THREE.Vector3(rr(-1, 1), rr(0, 0.8), rr(-1, 1)));
          fx.explode(q, false, 0.35);
          fx.sparks.burst(q, 40, 12);
        } });
      }
      fx.addFire({ x: o.x, y: o.y + 0.6, z: o.z, scale: 0.5, fire: false });
    } else if (o.kind === 'd30') {
      burn(p.root);
      p.root.remove(p.net);
      p.turret.rotation.set(-0.06, 0.2, 0.18);
      fx.vehicleBlast({ x: o.x, y: o.y, z: o.z, h: 1.6, hl: 2.2, hw: 1.6, rot: o.rot }, 'truck');
    }
  }

  // un nouveau drone est sorti de la base
  newDrone() { if (this.active && !this.done) this.drones++; }

  get progress() {
    return { n: this.objs.filter((o) => !o.alive).length, total: this.objs.length };
  }
}
