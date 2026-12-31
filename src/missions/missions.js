// Mode mission : objectifs à trouver et à détruire dans la profondeur du dispositif ennemi.
//  - radar de surveillance (type P-18 sur camion) caché dans une zone de recherche ;
//  - batterie antiaérienne (deux ZU-23-2) qui tire sur le drone ;
//  - batterie d'obusiers (trois D-30 sous filet) qui tire régulièrement vers les lignes amies.
//  - dépôt de munitions, station de brouillage, poste de commandement enterré ;
//  - officier, tireur d'élite, général : personnages de hvt.js ;
//  - colonne blindée qui avance vers nos lignes (véhicules de targets.js).
// Ordres de mission, nombre de drones et règles : missionRules.js.
// Radar et obusier : modèles téléchargés (voir assets/README.md) ; les autres objectifs sont procéduraux.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getHeight, frontZ, trenchLines, WATER_Y } from '../world/terrain.js';
import { baseInfo, camoNet } from '../world/base.js';
import { MISSIONS, SPECIAL, PHOTO, BUNKER_HP, boundProgress, fleetFor, fleetSize, jamming, usable } from './missionRules.js';
import { WEAPONS } from '../combat/weapons.js';
import { difficulty } from '../core/difficulty.js';
import { nearestTarget } from '../drones/relay.js';
import { AirTarget } from '../combat/airTargets.js';
import { fuze, sub } from '../drones/intercept.js';
import { cooled, enemySight, spotSight } from '../world/night.js';
import { HEAT, makeHeat, ownHeat } from '../render/sensors.js';
import { cast, describePerson, score } from './manhunt.js';
import { General, Officer, Sniper } from './hvt.js';
import { OFFICER } from './hvtRules.js';
import { FLAT } from '../town/townPlan.js';

const R = Math.random;
const rr = (a, b) => a + (b - a) * R();
const gauss = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(6.2832 * R());
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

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
    concrete: new THREE.MeshStandardMaterial({ color: 0x85837a, roughness: 0.95, metalness: 0 }),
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

// Pile de munitions : caisses (modèle téléchargé) et obus debout, sous un filet
function makeDepot(crate) {
  const m = materials();
  const root = new THREE.Group(), g = new THREE.Group();
  for (let lvl = 0; lvl < 3; lvl++) {
    for (let i = 0; i < 3; i++) {
      for (let k = 0; k < 4 - lvl; k++) {
        const c = new THREE.Mesh(crate.geometry, crate.material);
        c.position.set((i - 1) * 1.05 + rr(-0.04, 0.04), lvl * crate.height, (k - (3 - lvl) / 2) * 0.55 - 0.6);
        c.rotation.y = rr(-0.05, 0.05);
        g.add(c);
      }
    }
  }
  for (let i = 0; i < 8; i++) {
    for (let k = 0; k < 2; k++) {
      cyl(g, m.olive, 0.075, 0.55, (i - 3.5) * 0.26, 0.28, 1.3 + k * 0.26);
      cyl(g, m.metal, 0.045, 0.2, (i - 3.5) * 0.26, 0.65, 1.3 + k * 0.26);
    }
  }
  const st = merged(g);
  root.add(st);
  const net = camoNet(new THREE.Matrix4(), 0, 0, 5.4, 4.8, 2.4);
  root.add(net);
  return { root, st, net };
}

// Station de brouillage : camion Oural (avant vers +x), abri technique et deux mâts d'antennes
function makeJammer(truck) {
  const m = materials();
  const root = new THREE.Group(), body = truck.object.clone();
  root.add(body);
  const g = new THREE.Group();
  box(g, m.green, 1.7, 1.3, 1.2, -1.2, 0.65, 3.2);   // groupe électrogène
  cyl(g, m.dark, 0.06, 0.6, -1.7, 1.5, 3.2);
  const st = merged(g);
  root.add(st);
  const mg = new THREE.Group();
  for (const [x, z, h] of [[-4.6, 0.9, 8.5], [-4.6, -2.2, 7]]) {
    cyl(mg, m.metal, 0.09, h, x, h / 2, z);
    for (const a of [0, 2.09, 4.19]) { // panneaux rayonnants, en couronne
      box(mg, m.olive, 0.12, 1.5, 0.55, x + Math.cos(a) * 0.4, h - 0.9, z - Math.sin(a) * 0.4, 0, a, 0);
    }
    for (let i = 0; i < 5; i++) box(mg, m.dark, 0.05, 0.05, 1.5 - i * 0.22, x, h + 0.1 + i * 0.22, z); // antenne log-périodique
    cyl(mg, m.dark, 0.03, 1.2, x, h + 0.5, z);
  }
  const masts = merged(mg);
  root.add(masts);
  return { root, body, st, masts };
}

// Poste de commandement : abri bétonné sous une butte de terre, entrée vers +z local, antennes fouets
function makeBunker() {
  const m = materials();
  const root = new THREE.Group();
  const geo = new THREE.SphereGeometry(1, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 1 + 0.05 * Math.sin(x * 7 + z * 5) + 0.04 * Math.sin(z * 11 - x * 6 + y * 4);
    p.setXYZ(i, x * 5.6 * n, Math.pow(y, 0.8) * 2.3 * n - 0.1, Math.min(z * 4.6 * n, 3.1));
  }
  geo.computeVertexNormals();
  const mound = new THREE.Mesh(geo, m.earth);
  mound.castShadow = mound.receiveShadow = true;
  root.add(mound);
  const g = new THREE.Group();
  box(g, m.concrete, 3.6, 0.35, 1.5, 0, 1.95, 3.5);          // dalle au-dessus de l'entrée
  for (const x of [-1.6, 1.6]) box(g, m.concrete, 0.4, 1.8, 1.5, x, 0.9, 3.5);
  box(g, m.dark, 2.8, 1.75, 0.1, 0, 0.9, 3.15);              // porte
  for (let i = 0; i < 6; i++) cyl(g, m.wood, 0.14, 4.4, -1.5 + i * 0.6, 2.2, 0.4, Math.PI / 2); // rondins qui affleurent
  const st = merged(g);
  root.add(st);
  const ag = new THREE.Group();
  for (const [x, z, h] of [[-3.4, -1.2, 6.5], [3.2, -1.6, 5.2], [1.2, -2.6, 4.6]]) cyl(ag, m.metal, 0.05, h, x, h / 2, z);
  box(ag, m.olive, 0.9, 0.06, 0.06, -3.4, 6.2, -1.2);
  box(ag, m.olive, 0.06, 0.06, 0.9, -3.4, 5.8, -1.2);
  const masts = merged(ag);
  root.add(masts);
  return { root, mound, st, masts };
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

// accord : « pile détruite », « canon détruit »
export const agree = (name, word) => word + (/^(Pile|Station)/.test(name) ? 'e' : '');

const ROUTE = { start: [400, 480], end: 170, cell: 6, max: 550 }; // distances au front (m), pas de la grille, longueur maximale

// adoucit les angles d'une ligne brisée (coins coupés au quart), extrémités gardées
function smooth(pts) {
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

const ZU = { range: 900, rof: 0.032, mag: 100, aim: 0.006, lead: 0.22, size: 0.22, minPitch: -0.06, slew: 1.0 };

class Objective {
  constructor(kind, name, x, z, rot, scene, colliders) {
    this.kind = kind; this.name = name;
    this.x = x; this.z = z; this.rot = rot;
    this.y = getHeight(x, z) - 0.05;
    this.alive = true; this.found = false;
    this.hp = this.maxHp = 1;
    this.steady = false; // point chaud permanent (groupe électrogène en marche)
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
    this.setHeat(HEAT.parked);
  }

  // matériel tiède ; le filet et le talus restent à la température du sol
  setHeat(base) {
    this.heat = ownHeat(this.root, makeHeat(base), (m) => m.userData.noAO || m.material === materials().earth);
  }

  // point chaud (groupe électrogène, tubes), en coordonnées locales
  hotSpot(lx, ly, lz, radius, temp) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    this.heat.spot.value.set(this.x + lx * c + lz * s, this.y + ly, this.z - lx * s + lz * c, radius);
    this.heat.spotT.value = temp;
  }

  updateHeat(dt) {
    if (!this.alive) this.heat.base.value = cooled(HEAT.wreckHot, HEAT.wreckCold, this.deadT += dt, 90);
    else if (!this.steady) this.heat.spotT.value *= Math.exp(-dt / 25); // les tubes refroidissent après le tir
  }

  dispose() {
    this.scene.remove(this.root);
    for (const it of this.cols) it.off = true;
    this.colliders.dynamic = this.colliders.dynamic.filter((it) => !this.cols.includes(it));
  }
}

// Véhicule de targets.js suivi comme objectif : il avance par bonds le long de `path`, jusqu'à être endommagé.
class VehicleObjective {
  constructor(v, name, path, order) {
    this.kind = 'vehicle'; this.name = name;
    v.objective = true;
    this.v = v; this.path = path; this.order = order;
    this.found = false;
    this.len = [0];
    for (let i = 1; i < path.length; i++) this.len.push(this.len[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    this.moveTo(0);
  }

  get alive() { return this.v.alive; }
  get x() { return this.v.x; }
  get y() { return this.v.y; }
  get z() { return this.v.z; }
  get mobile() { return this.v.alive && this.v.hp >= this.v.maxHp; }

  at(s) {
    const { len, path } = this;
    let i = 1;
    while (i < len.length - 1 && len[i] < s) i++;
    const t = Math.min(1, Math.max(0, (s - len[i - 1]) / (len[i] - len[i - 1] || 1)));
    return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t];
  }

  // k : part du trajet parcourue (0 à 1)
  moveTo(k) {
    if (k === this.k) return;
    this.k = k;
    const total = this.len[this.len.length - 1], s = k * total, v = this.v;
    const [ax, az] = this.at(Math.max(0, s - 4)), [bx, bz] = this.at(Math.min(total, s + 4));
    [v.x, v.z] = this.at(s);
    v.rot = Math.atan2(-(bz - az), bx - ax); // avant du véhicule : +x local
    v.place();
  }

  updateHeat() { /* géré par targets.js */ }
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
  constructor(scene, { targets, effects, colliders, models, crowd = null }) {
    this.scene = scene;
    this.crowd = crowd;   // habitants du bourg (citizens.js), seulement sur sa carte
    this.targets = targets;
    this.effects = effects;
    this.colliders = colliders;
    this.models = models;
    this.active = null;   // définition de la mission en cours (MISSIONS) ou null : vol libre
    this.objs = [];
    this.crew = [];
    this.done = false;
    this.time = 0;
    this.stock = null;    // appareils disponibles par type, celui en service compris (null : illimité)
    this.jamAll = 0;      // signal perdu partout (campagne)
    this.out = {};        // drones en poste par type (relais, VTOL), ni en stock, ni perdus
    this.flown = { state: 'landed' }; this.posted = []; // drone piloté, et drones en poste, tenus à jour par update()
    this.total = 0;       // dotation de départ, tous types confondus
    this.failed = '';     // raison de l'échec, vide tant que la mission continue
    this.zones = [];      // { x, z, r } : zones de recherche affichées sur la carte
    this.sensor = 'day';  // capteur par lequel le joueur regarde (portée de repérage la nuit)
    this.events = [];     // messages à afficher (repérage…)
  }

  clear() {
    for (const o of this.objs) if (o.kind === 'vehicle') this.targets.remove(o.v); else o.dispose();
    for (const s of this.crew) this.targets.soldiers.remove(s);
    this.crowd?.clear();
    this.hits = 0; this.plan = null; this.brief = '';
    this.objs = []; this.crew = [];
    this.active = null; this.stock = null; this.zones = []; this.done = false; this.failed = ''; this.events = []; this.justDone = false; this.jamAll = 0; this.out = {}; this.posted = [];
  }

  // fleet : appareils engagés (campagne) ; par défaut, la dotation de la mission
  // threat : conséquence de la campagne (campaign.js), facultative
  start(id, fleet = null, threat = null) {
    this.clear();
    const def = [...MISSIONS, ...SPECIAL].find((m) => m.id === id);
    if (!def || (def.special && !this.crowd)) return;
    this.active = def;
    this.time = 0;
    this.fleet = fleet ?? fleetFor(def, difficulty.key); // figée pour toute la mission
    this.stock = { ...this.fleet };
    this.total = fleetSize(this.stock);
    this.out = {};
    this[id]();
    this.jamAll = threat?.jam ?? 0;
    for (const z of this.zones) z.r *= threat?.zone ?? 1;
    if (threat?.guards) for (const o of this.objs.filter((q) => q.kind !== 'vehicle').slice(0, 2)) this.addCrew(o.x, o.z, Math.ceil(threat.guards / 2), 13, true);
  }

  // cible en ville : une personne tirée au sort parmi les habitants ; rien ne dit au joueur laquelle
  manhunt() {
    const { crowd } = this, plan = this.plan = cast();
    crowd.setup(plan);
    this.brief = `Signalement : ${describePerson(crowd.target.traits)} D'après nos sources, la cible ${plan.habit.text}. Chaque passant touché coûte des points.`;
    this.zones = [{ x: 0, z: 0, r: FLAT.r0 * 0.62 }];
    this.objs.push({
      kind: 'person', name: `Cible « ${plan.name} »`, found: false, hp: 1, maxHp: 1,
      get alive() { return crowd.target.alive; }, get x() { return crowd.target.x; }, get y() { return crowd.target.y; }, get z() { return crowd.target.z; },
      updateHeat() {}, dispose() {},
    });
    this.stage = '';
  }

  // la cible s'est-elle enfuie ? annonces au fil de sa fuite
  followTarget() {
    const { crowd } = this, { state, alive } = crowd.target, before = this.stage;
    if (!alive || this.done || this.failed) return;
    if (crowd.alerted) this.stage = state;
    if (crowd.escaped) this.fail('la cible a quitté le bourg en voiture');
    if (this.stage === before) return;
    const text = { panic: 'LA CIBLE FUIT', inside: 'LA CIBLE S\'EST MISE À L\'ABRI', tocar: 'LA CIBLE RESSORT, ELLE VA VERS SA VOITURE', incar: 'LA CIBLE S\'ENFUIT EN VOITURE' }[this.stage];
    if (text) this.events.push(text);
  }

  // bilan sur 100 de la mission « cible en ville »
  get rating() {
    const lost = (t) => (this.fleet[t] ?? 0) - (this.stock[t] ?? 0);
    return score({ time: this.time, hit: this.hits, kamikazes: lost('fpv') + lost('gunner'), alerted: this.crowd.alerted });
  }

  // rien dans un rayon r ? La grille des obstacles se lit case par case : on sonde aussi autour du point.
  isClear(x, z, r) {
    const y = getHeight(x, z) + 1.5, d = r * 0.7;
    return ![[0, 0], [d, d], [d, -d], [-d, d], [-d, -d]].some(([a, b]) => this.colliders.hit(x + a, y, z + b, r * 0.6));
  }

  // emplacement dégagé, plat, côté ennemi, loin des tranchées et des autres cibles.
  // near { x, z, min, max } : à cette distance d'un point ; base : distance maximale à la base ; apart : aux autres objectifs
  spot(minDepth, maxDepth, clear = 7, { near = null, base = Infinity, apart = 25 } = {}) {
    for (let k = 0; k < 1500; k++) {
      let x, z;
      if (near) {
        const a = R() * 6.28, d = rr(near.min, near.max);
        x = near.x + Math.cos(a) * d; z = near.z + Math.sin(a) * d;
      } else {
        x = rr(-620, 620);
        z = frontZ(x) - rr(minDepth, maxDepth);
      }
      if (!this.targets.okSpot(x, z, minDepth)) continue;
      if (Math.hypot(x - baseInfo.pad.x, z - baseInfo.pad.z) > base) continue;
      if (this.objs.some((o) => Math.hypot(o.x - x, o.z - z) < apart)) continue;
      const slope = Math.abs(getHeight(x + 5, z) - getHeight(x - 5, z)) + Math.abs(getHeight(x, z + 5) - getHeight(x, z - 5));
      if (slope > 1.2) continue;
      if (!this.isClear(x, z, clear)) continue;
      if (this.targets.vehicles.some((v) => Math.hypot(v.x - x, v.z - z) < 40)) continue;
      let nearTrench = false;
      for (const l of trenchLines) for (const [tx, tz] of l) if (Math.abs(tx - x) < 12 && Math.abs(tz - z) < 12) nearTrench = true;
      if (nearTrench) continue;
      return [x, z];
    }
    return null;
  }

  // zone de recherche de rayon r, décalée de dmin à dmax par rapport au point p
  addZone(p, dmin, dmax, r) {
    const a = R() * 6.28, d = rr(dmin, dmax);
    this.zones.push({ x: p[0] + Math.cos(a) * d, z: p[1] + Math.sin(a) * d, r });
  }

  addCrew(x, z, n, r, brave) {
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28, d = rr(r * 0.6, r);
      this.crew.push(this.targets.soldiers.spawn(x + Math.cos(a) * d, z + Math.sin(a) * d, { brave }));
    }
  }

  // ---------------------------------------------------------------- Pose des objectifs

  addRadar(p) {
    const o = new Objective('radar', 'Radar P-18', p[0], p[1], rr(0, 6.28), this.scene, this.colliders);
    o.parts = makeRadar(this.models.radar);
    o.place(o.parts.root);
    o.steady = true;
    o.hotSpot(-1.0, 0.8, 3.0, 1.3, HEAT.engine); // groupe électrogène en marche
    o.addBox(3.7, 1.35, -1, 3.5);
    o.addBox(0.35, 0.35, 3.5, 7.8, -1.76, 0);
    o.head = o.addBox(1.3, 6.4, 5.6, 9.75, -1.76, 0); // antenne : grand axe selon z local au repos
    o.spin = R() * 6;
    this.objs.push(o);
    this.addCrew(p[0], p[1], 3, 9, true);
  }

  addZU(x, z, name) {
    const o = new Objective('zu', name, x, z, R() * 6.28, this.scene, this.colliders);
    o.parts = makeZU();
    o.place(o.parts.root);
    o.addBox(1.1, 1.3, -1, 1.7);
    o.yaw = Math.PI - o.rot + rr(-0.5, 0.5); // tourelle vers le sud (lignes amies), relative à l'affût
    o.pitch = 0.3;
    Object.assign(o, { react: -1, burst: 0, cool: 0, rof: 0, mag: ZU.mag, reload: 0, losT: 0, los: false, shots: 0, barrel: 0 });
    this.objs.push(o);
    this.addCrew(x, z, 2, 5, false);
  }

  addD30(x, z, name, i = 0) {
    // tube vers le sud (-z local tourné de π)
    const o = new Objective('d30', name, x, z, Math.PI + rr(-0.15, 0.15), this.scene, this.colliders);
    o.parts = makeD30(this.models.d30);
    o.place(o.parts.root);
    o.addBox(1.25, 2.5, -1, 2.0, 0, -1.4);
    o.addBox(3.2, 2.8, -1, 0.6, 0, 0.75);
    o.next = 6 + i * 5 + R() * 10; // prochain départ de coup
    o.recoil = 0;
    this.objs.push(o);
    this.addCrew(x, z, 2, 6, false);
  }

  addDepot(p, name, guards) {
    const o = new Objective('depot', name, p[0], p[1], R() * 6.28, this.scene, this.colliders);
    o.parts = makeDepot(this.models.crate);
    o.place(o.parts.root);
    o.addBox(1.6, 1.8, -1, 1.3);
    this.objs.push(o);
    this.addCrew(p[0], p[1], guards, 9, true);
  }

  // ---------------------------------------------------------------- Mises en place (une méthode par mission)

  recon() {
    const opts = { base: 850, apart: 150 };
    const p1 = this.spot(200, 450, 9, opts) ?? [-200, -300];
    this.addRadar(p1); this.addZone(p1, 20, 60, 110);
    const p2 = this.spot(200, 450, 9, opts) ?? [0, -350];
    this.addD30(p2[0], p2[1], 'Obusier D-30'); this.addZone(p2, 20, 60, 110);
    const p3 = this.spot(200, 450, 7, opts) ?? [-350, -250];
    this.addDepot(p3, 'Dépôt de munitions', 2); this.addZone(p3, 20, 60, 110);
  }

  radar() {
    const p = this.spot(220, 520, 9) ?? [-200, -300];
    this.addRadar(p);
    this.addZone(p, 40, 110, 180);
  }

  depot() {
    const p = this.spot(200, 420, 9) ?? [-150, -280];
    this.addDepot(p, 'Pile de munitions n°1', 3);
    for (const i of [2, 3]) {
      const q = this.spot(170, 480, 6, { near: { x: p[0], z: p[1], min: 25, max: 60 }, apart: 22 }) ?? [p[0] + (i - 1) * 25, p[1]];
      this.addDepot(q, `Pile de munitions n°${i}`, 2);
    }
    this.addZone(p, 15, 50, 120);
  }

  jammer() {
    const p = this.spot(180, 300, 9, { base: 750 }) ?? [-250, -220];
    this.addJammer(p, 'Station de brouillage');
    this.addZone(p, 30, 90, 160);
  }

  blackout() {
    const p = this.spot(230, 330, 9, { base: 800 }) ?? [-250, -250];
    this.addJammer(p, 'Station de brouillage lourde', true);
    const q = this.spot(200, 420, 9, { near: { x: p[0], z: p[1], min: 45, max: 110 }, apart: 40 }) ?? [p[0] + 50, p[1]];
    this.addZU(q[0], q[1], 'Canon ZU-23-2');
    this.addZone(p, 15, 50, 150);
  }

  addJammer(p, name, heavy = false) {
    const o = new Objective('jammer', name, p[0], p[1], R() * 6.28, this.scene, this.colliders);
    o.parts = makeJammer(this.models.vehicles.truck);
    o.place(o.parts.root);
    o.steady = true;
    o.hotSpot(-1.2, 0.8, 3.2, 1.3, HEAT.engine);
    o.addBox(3.9, 1.35, -1, 3);
    o.addBox(0.9, 0.7, -1, 1.4, -1.2, 3.2);
    o.addBox(0.4, 0.4, -1, 9, -4.6, 0.9);
    o.addBox(0.4, 0.4, -1, 7.5, -4.6, -2.2);
    o.heavy = heavy;
    this.objs.push(o);
    this.addCrew(p[0], p[1], 3, 9, true);
  }

  aa() {
    const p = this.spot(180, 420, 12) ?? [-150, -250];
    for (let i = 0; i < 2; i++) {
      const a = R() * 6.28;
      this.addZU(p[0] + (i ? Math.cos(a) * 32 : 0), p[1] + (i ? Math.sin(a) * 32 : 0), `ZU-23-2 n°${i + 1}`);
    }
    this.addZone(p, 15, 50, 110);
  }

  arty() {
    const p = this.spot(380, 600, 14) ?? [-100, -480];
    const dir = R() * 6.28;
    for (let i = 0; i < 3; i++) {
      const x = p[0] + Math.cos(dir) * (i - 1) * 28 + rr(-4, 4), z = p[1] + Math.sin(dir) * (i - 1) * 28 + rr(-4, 4);
      this.addD30(x, z, `Obusier D-30 n°${i + 1}`, i);
    }
    this.addZone(p, 20, 70, 150);
  }

  bunker() {
    const p = this.spot(220, 450, 9) ?? [-200, -300];
    this.addBunker(p, 'Poste de commandement', BUNKER_HP);
    this.addCrew(p[0], p[1], 5, 11, true);
    this.addZone(p, 30, 90, 160);
  }

  addBunker(p, name, hp) {
    const o = new Objective('bunker', name, p[0], p[1], rr(-0.6, 0.6) + Math.PI, this.scene, this.colliders);
    o.parts = makeBunker();
    o.place(o.parts.root);
    o.hp = o.maxHp = hp;
    o.steady = true;
    o.hotSpot(0, 1, 3.4, 1.2, 0.45); // air chaud qui sort par l'entrée
    o.addBox(5.0, 3.0, -1, 1.1);
    o.addBox(3.4, 2.4, 1.1, 2.1);
    o.addBox(1.8, 0.75, -1, 2.15, 0, 3.5);
    this.objs.push(o);
    return o;
  }

  // à pied, peut-on aller tout droit d'un point à l'autre ?
  walkable([ax, az], [bx, bz]) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
    for (let i = 1; i < n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
      if (getHeight(x, z) < WATER_Y + 0.3 || !this.isClear(x, z, 0.8)) return false;
    }
    return true;
  }

  // n emplacements autour d'un premier ; linked : reliés deux à deux par un chemin dégagé
  posts(n, clear, [min, max], linked, apart) {
    let best = [];
    for (let k = 0; k < 30 && best.length < n; k++) {
      const p = this.spot(200, 420, clear, { base: 850 });
      if (!p) break;
      const out = [p];
      for (let i = 0; i < 25 && out.length < n; i++) {
        const q = this.spot(170, 480, clear, { near: { x: p[0], z: p[1], min, max } });
        if (q && out.every((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) > apart && (!linked || this.walkable(o, q)))) out.push(q);
      }
      if (out.length > best.length) best = out;
    }
    if (!best.length) best.push([-200, -300]);
    while (best.length < n) best.push([best[0][0] + best.length * 22, best[0][1]]); // terrain encombré : plutôt cela que pas de mission
    return best;
  }

  officer() {
    const posts = this.posts(3, 5, [45, 85], true, 40), [p] = posts;
    // abri au plus près des postes, accessible sans obstacle
    let at = null;
    for (let i = 0; i < 40 && !at; i++) {
      const q = this.spot(170, 480, 9, { near: { x: p[0], z: p[1], min: 20, max: 50 } });
      if (q && posts.every((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) > 16)) at = q;
    }
    const shelter = this.addBunker(at ?? [p[0] - 18, p[1] - 12], 'Abri du commandant', 2);
    shelter.optional = true;
    this.objs.unshift(new Officer(this, posts, shelter));
    for (const [x, z] of posts) this.addCrew(x, z, 2, 6, true);
    this.addZone(p, 10, 50, 150);
  }

  sniper() {
    const posts = this.posts(5, 4, [40, 100], false, 32);
    this.objs.push(new Sniper(this, posts));
    for (const [x, z] of posts.slice(1, 3)) this.addCrew(x, z, 2, 9, false); // simples fantassins, qui font douter
    this.addZone(posts[0], 10, 40, 160);
  }

  general() {
    const paths = this.routes(3).map((p) => [...p].reverse()); // des abords du front vers l'arrière
    const cars = paths.map((path, i) => {
      const v = this.targets.addVehicle('apc', path[0][0], path[0][1], 0);
      v.running = true; v.heat.base.value = HEAT.running; v.heat.spotT.value = HEAT.engine;
      return Object.assign(new VehicleObjective(v, `Blindé BTR-80 n°${i + 1}`, path, i), { optional: true });
    });
    this.objs.push(new General(this, cars), ...cars);
    this.zones.push({ x: 0, z: 0, r: 130 }); // suit le convoi (update)
  }

  get goals() { return this.objs.filter((o) => !o.optional); }  // objectifs qui comptent pour la victoire
  get hvt() { return this.objs.filter((o) => o.kind === 'hvt'); } // officier, tireur d'élite, général
  visible(x, y, z, p) { return sees(x, y, z, p); }

  // explosion, tir ou impact en p, entendu à r mètres : les cibles désignées réagissent
  startle(p, r = OFFICER.blast) { for (const o of this.hvt) if (o.alive) o.startle(p, r); }

  // cibles désignées tombées depuis le dernier appel. La mission est gagnée s'il n'en reste pas.
  fallen() {
    const list = this.hvt.filter((o) => !o.alive && !o.counted);
    for (const o of list) { o.counted = o.found = true; o.seen = null; }
    if (list.length && !this.failed && this.goals.every((o) => !o.alive)) this.done = true;
    return list;
  }

  assault() {
    const names = { tank: 'Char T-72B3', apc: 'Blindé BTR-80' };
    const paths = this.routes(3);
    ['tank', 'apc', 'apc'].forEach((type, i) => {
      const [x, z] = paths[i][0];
      const v = this.targets.addVehicle(type, x, z, 0);
      v.running = true; v.heat.base.value = HEAT.running; v.heat.spotT.value = HEAT.engine;
      this.objs.push(new VehicleObjective(v, names[type] + (i ? ` n°${i}` : ''), paths[i], i));
    });
    this.zones.push({ x: 0, z: 0, r: 130 }); // suit la colonne (update)
  }

  raid() {
    const p = this.spot(230, 430, 12, { base: 850 }) ?? [-200, -300];
    this.addZU(p[0], p[1], 'Canon ZU-23-2');
    const near = { x: p[0], z: p[1], min: 45, max: 110 };
    this.addRadar(this.spot(200, 520, 9, { near, apart: 40 }) ?? [p[0] + 50, p[1]]);
    this.addDepot(this.spot(200, 520, 7, { near, apart: 40 }) ?? [p[0] - 50, p[1]], 'Pile de munitions', 2);
    this.addZone(p, 15, 50, 150);
  }

  // drones d'observation en orbite au-dessus du front, à portée de la base
  hunt() {
    const { pad } = baseInfo;
    for (let i = 0; i < 2; i++) {
      // assez loin pour qu'il faille d'abord les rejoindre, et loin l'un de l'autre
      let x, z, k = 0;
      do { x = rr(-560, 560); z = frontZ(x) + rr(-120, 40); }
      while (k++ < 200 && (Math.hypot(x - pad.x, z - pad.z) < 480 || Math.hypot(x - pad.x, z - pad.z) > 800 || this.objs.some((o) => Math.hypot(o.plan.orbit.x - x, o.plan.orbit.z - z) < 180)));
      const orbit = { x, z, r: rr(110, 170), y: getHeight(x, z) + rr(110, 170), a: rr(0, 6.28), dir: R() < 0.5 ? 1 : -1 };
      this.objs.push(new AirTarget(this.scene, `Observateur n°${i + 1}`, 27, { orbit }));
    }
  }

  // drones d'attaque, l'un après l'autre, vers la tranchée amie de part et d'autre de la base
  swarm() {
    const { pad } = baseInfo;
    for (let i = 0; i < 5; i++) {
      const x = Math.max(-620, Math.min(620, pad.x + rr(-330, 330))), to = { x, z: frontZ(x) + rr(50, 90) };
      const from = new THREE.Vector3(x + rr(-500, 500), Math.max(getHeight(x, to.z), 15) + rr(100, 150), to.z - 1500);
      this.objs.push(new AirTarget(this.scene, `Drone d'attaque n°${i + 1}`, 36, { from, to, delay: 5 + i * 36 }));
    }
  }

  // drones ennemis en vol
  get air() { return this.objs.filter((o) => o.kind === 'air' && o.airborne); }

  updateAir(dt) {
    for (const o of this.objs) {
      if (o.kind !== 'air') continue;
      const e = o.update(this.done || this.failed ? (o.alive ? 0 : dt) : dt);
      if (!e) continue;
      this.effects.explode(o.pos.clone(), false, e === 'impact' ? 1.8 : 0.5);
      if (e === 'impact') this.effects.shockwave(o.x, o.z, getHeight(o.x, o.z), 14);
      if (e === 'impact') this.events.push("DRONE D'ATTAQUE PASSÉ");
    }
    const { leaks } = this.active;
    if (leaks === undefined || this.done || this.failed) return;
    if (this.objs.filter((o) => o.leaked).length > leaks) this.fail("trop de drones d'attaque sont passés");
    else if (this.objs.every((o) => !o.alive)) { this.done = true; this.justDone = true; } // le dernier est passé, mais c'est assez
  }

  // fusée de proximité ou collision : drone ennemi au plus près de `drone` pendant dt ; renvoie le point d'explosion
  proximity(drone, dt, r) {
    for (const o of this.air) {
      const m = fuze(sub(drone.pos, o.pos), sub(drone.vel, o.vel), dt, r);
      if (m) return o.pos.clone().add(m);
    }
    return null;
  }

  // ---- Itinéraires de la colonne blindée : du fond du dispositif jusqu'à ROUTE.end mètres du front, en contournant
  // les obstacles (plus court chemin sur une grille), un par véhicule
  routes(n) {
    let best = [];
    for (let k = 0; k < 40 && best.length < n; k++) {
      const p = this.spot(ROUTE.start[0], ROUTE.start[1], 6);
      if (!p) break;
      const out = [];
      for (let i = 0; i < n + 2 && out.length < n; i++) {
        const from = i ? this.spot(ROUTE.start[0] - 40, ROUTE.start[1] + 60, 6, { near: { x: p[0], z: p[1], min: 20, max: 70 } }) : p;
        if (!from || out.some((r) => Math.hypot(r[0][0] - from[0], r[0][1] - from[1]) < 18)) continue;
        const r = this.route(from, out);
        if (r) out.push(r);
        else if (!i) break; // zone enclavée : on cherche ailleurs
      }
      if (out.length > best.length) best = out;
    }
    this.routesFound = best.length; // mise au point
    // aucun passage : lignes droites, plutôt que pas de mission
    while (best.length < n) {
      const x = -150 + best.length * 35;
      best.push([[x, frontZ(x) - ROUTE.start[0]], [x, frontZ(x) - ROUTE.end]]);
    }
    return best;
  }

  route([x0, z0], others) {
    const C = ROUTE.cell, id = (i, j) => (i + 200) * 1000 + j + 200;
    const roads = this.targets.convoys.map((c) => c.road);
    const cells = new Map(); // coût d'une case, 0 : infranchissable
    const costAt = (i, j) => {
      const key = id(i, j);
      if (cells.has(key)) return cells.get(key);
      const x = x0 + i * C, z = z0 + j * C;
      let c = this.targets.okSpot(x, z, ROUTE.end - C) && this.isClear(x, z, 3.5) ? 1 : 0;
      if (c && others.some((r) => r.some(([a, b]) => Math.hypot(a - x, b - z) < 16))) c += 5;    // pas sur l'itinéraire d'un autre
      if (c && roads.some((r) => Math.abs((x - r.p0[0]) * r.dir[1] - (z - r.p0[1]) * r.dir[0]) < 9)) c += 2; // traverser les routes de convoi, sans les suivre
      cells.set(key, c);
      return c;
    };
    const open = [{ i: 0, j: 0, g: 0, len: 0, from: null }], seen = new Set();
    while (open.length) {
      let m = 0;
      for (let k = 1; k < open.length; k++) if (open[k].g < open[m].g) m = k;
      const n = open[m];
      open[m] = open[open.length - 1]; open.pop();
      if (seen.has(id(n.i, n.j))) continue;
      seen.add(id(n.i, n.j));
      const x = x0 + n.i * C, z = z0 + n.j * C, h = getHeight(x, z);
      if (frontZ(x) - z <= ROUTE.end) {
        const pts = [];
        for (let q = n; q; q = q.from) pts.unshift([x0 + q.i * C, z0 + q.j * C]);
        return smooth(smooth(pts));
      }
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const i = n.i + di, j = n.j + dj;
          if (seen.has(id(i, j))) continue;
          const c = costAt(i, j);
          if (!c) continue;
          const d = Math.hypot(di, dj) * C, slope = Math.abs(getHeight(x0 + i * C, z0 + j * C) - h) / d;
          if (slope > 0.3) continue;
          if (n.len + d < ROUTE.max) open.push({ i, j, g: n.g + d * (c + slope * 3), len: n.len + d, from: n });
        }
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- Mise à jour

  // relays : drones en poste que l'ennemi peut viser ; watch : VTOL en poste, s'il transmet encore
  update(dt, drone, relays = [], watch = null) {
    const ev = { hits: 0 }, eyes = watch ? [drone, watch] : [drone];
    this.flown = drone; this.posted = relays;
    if (!this.active) return ev;
    if (!this.done && !this.failed) this.time += dt;
    if (this.active.id === 'assault') this.advance();
    if (this.crowd && this.plan) { this.followTarget(); return ev; }
    for (const o of this.hvt) { o.update(dt, drone); o.identify(dt, eyes, this.sensor); }
    if (this.hvt.length) this.track(dt, eyes);
    // tombée sans frappe directe : explosion d'un véhicule voisin, par exemple
    const wasDone = this.done, late = this.fallen();
    for (const o of late) this.events.push(`${o.name} neutralisé`.toUpperCase());
    if (this.done && !wasDone) this.justDone = true;
    if (this.active.id === 'general') this.follow(this.hvt[0].found ? this.hvt : this.objs.filter((o) => o.kind === 'vehicle' && o.alive)); // identifié : autour de sa dernière position connue
    this.updateAir(dt);
    if (this.active.limit && this.time >= this.active.limit && this.objs.some((o) => (o.kind === 'vehicle' ? o.mobile : o.alive))) this.fail(this.active.late);
    const gun = this.targets.gun;
    for (const o of this.objs) {
      o.updateHeat(dt);
      if (o.kind === 'hvt') continue;
      if (o.kind === 'radar' && o.alive) {
        o.spin += dt * 0.65; // 6 tr/min
        o.parts.head.rotation.y = o.spin;
        const a = o.rot + o.spin;
        o.head.c = Math.cos(a); o.head.s = Math.sin(a);
      }
      if (o.kind === 'zu') {
        const aim = nearestTarget(o.x, o.z, drone, relays);
        this.zuUpdate(o, dt, aim, gun, aim === drone ? ev : aim.fire);
      }
      if (o.kind === 'd30') this.d30Update(o, dt);
      // repérage : objectif vu de près par la caméra du drone
      if (this.active.recon) this.watch(o, dt, eyes);
      else if (!o.found && o.alive) {
        o.seeT = (o.seeT ?? 0) - dt;
        if (o.seeT <= 0) {
          o.seeT = 0.3;
          if (eyes.some((e) => e.alive && Math.hypot(e.pos.x - o.x, e.pos.z - o.z) < (o.kind === 'radar' ? 230 : 260) * (e.cfg.recon?.spot ?? 1) * spotSight(e.sensor ?? this.sensor)
            && sees(o.x, o.y + 3, o.z, e.pos))) this.spotted(o);
        }
      }
    }
    return ev;
  }

  // assaut : la colonne progresse avec le temps ; un véhicule endommagé reste sur place
  advance() {
    const { limit } = this.active;
    const alive = this.objs.filter((o) => o.alive);
    for (const o of this.objs) {
      const go = o.mobile && !this.failed;
      if (go) o.moveTo(boundProgress(this.time, limit, o.order));
      o.v.running = go;
    }
    this.follow(alive);
  }

  // missions à cible désignée : personnages et véhicules repérés ne sont suivis sur la carte que si un drone les voit.
  // seen : dernière position connue ; inSight : vu en ce moment
  track(dt, eyes) {
    for (const o of this.objs) {
      if (!o.found || (o.kind !== 'hvt' && o.kind !== 'vehicle')) continue;
      o.sightT = (o.sightT ?? 0) - dt;
      if (o.sightT <= 0) {
        o.sightT = 0.3;
        const range = o.kind === 'hvt' && !o.ride ? 190 : 260, y = o.y + 1.6;
        o.inSight = o.alive && !o.hidden && eyes.some((e) => e.state === 'flying'
          && Math.hypot(e.pos.x - o.x, e.pos.y - y, e.pos.z - o.z) < range * (e.cfg.recon?.spot ?? 1) * spotSight(e.sensor ?? this.sensor) && sees(o.x, y, o.z, e.pos));
      }
      if (o.inSight || !o.seen) o.seen = { x: o.x, z: o.z };
    }
  }

  // la zone de recherche suit une colonne
  follow(list) {
    if (!list.length) return;
    const at = list.map((o) => o.seen ?? o);
    this.zones[0].x = at.reduce((a, o) => a + o.x, 0) / list.length;
    this.zones[0].z = at.reduce((a, o) => a + o.z, 0) / list.length;
  }

  // temps restant avant l'assaut (s), null si la mission n'est pas chronométrée ou la colonne arrêtée
  get remaining() {
    if (this.active?.id === 'general' && !this.done && !this.failed) return this.hvt[0].remaining;
    if (!this.active?.limit || this.done || this.failed || !this.objs.some((o) => (o.kind === 'vehicle' ? o.mobile : o.alive))) return null;
    return Math.max(0, this.active.limit - this.time);
  }

  // reconnaissance : un site observé assez longtemps et d'assez près est « filmé »
  // o.away : les images sont dans le VTOL en poste, à rapporter à la base avec lui
  watch(o, dt, eyes) {
    if (o.filmed || o.sent || !o.alive || this.failed) return;
    o.seeT = (o.seeT ?? 0) - dt;
    if (o.seeT <= 0) {
      o.seeT = 0.2;
      o.inView = eyes.find((e) => e.state === 'flying' && Math.hypot(e.pos.x - o.x, e.pos.y - o.y, e.pos.z - o.z) < (e.cfg.recon?.photo ?? PHOTO.range) * spotSight(e.sensor ?? this.sensor)
        && sees(o.x, o.y + 3, o.z, e.pos)) ?? null;
      if (o.inView && !o.found) this.spotted(o);
    }
    if (!o.inView) { o.watched = 0; return; }
    o.watched = (o.watched ?? 0) + dt;
    if (o.watched >= PHOTO.time) {
      o.filmed = true; o.away = !!o.inView.away;
      this.events.push(this.objs.every((q) => q.filmed || q.sent) ? 'SITES FILMÉS — RETOUR À LA BASE' : `${o.name.toUpperCase()} FILMÉ`);
    }
  }

  // drone posé à la base : les images sont transmises. Vrai si cela vient de terminer la mission.
  deliver() {
    if (!this.active?.recon || this.done || this.failed) return false;
    for (const o of this.objs) if (o.filmed && !o.away) { o.filmed = false; o.sent = true; }
    this.done = this.objs.every((o) => o.sent);
    return this.done;
  }

  // drone perdu : retiré de la dotation, avec les images qu'il transportait. À appeler avant le bilan de l'explosion.
  droneLost(type) {
    if (this.active && !this.done && !this.failed) this.stock[type] = Math.max(0, this.stock[type] - 1);
    for (const o of this.objs) { if (!o.away) o.filmed = false; o.watched = 0; }
  }

  fail(reason) {
    if (this.active && !this.done && !this.failed) this.failed = reason;
  }

  // brouillage supplémentaire de la liaison radio au point p
  jam(p) {
    let j = this.jamAll;
    for (const o of this.objs) if (o.kind === 'jammer' && o.alive) j = Math.max(j, jamming(Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z), o.heavy));
    return j;
  }

  spotted(o) {
    if (o.found) return;
    o.found = true; o.seen = null; // position du moment : voir track()
    this.events.push(`${o.name} ${agree(o.name, 'repéré')}`.toUpperCase());
  }

  zuUpdate(o, dt, drone, gun, ev) {
    if (!o.alive) return;
    const p = o.parts;
    const pivot = new THREE.Vector3(o.x, o.y + 1.24, o.z);
    const dx = drone.pos.x - o.x, dz = drone.pos.z - o.z, dy = drone.pos.y - pivot.y;
    const dh = Math.hypot(dx, dz), d = Math.hypot(dh, dy);
    let engage = drone.state === 'flying' && d < ZU.range * difficulty.range * enemySight() * (drone.notice ?? 1);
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
    o.heat.spot.value.set(muzzle.x, muzzle.y, muzzle.z, 1.6);
    o.heat.spotT.value = Math.min(1.2, o.heat.spotT.value + 0.04);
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
    o.heat.spot.value.set(muzzle.x, muzzle.y, muzzle.z, 2.2);
    o.heat.spotT.value = 1;
    this.effects.explode(muzzle, false, 0.65);
    this.effects.sparks.burst(muzzle, 30, 14);
    this.effects.shockwave(o.x, o.z, o.y, 9);
  }

  // ---------------------------------------------------------------- Explosion du drone

  // renvoie { destroyed, damaged } : objectifs détruits (noms) et endommagés ({ name, left }) par une explosion en p.
  // À appeler après targets.blast(), qui traite les véhicules.
  blast(p, obstacle, w = WEAPONS.charge) {
    const out = { destroyed: [], damaged: [], people: [] };
    if (!this.active) return out;
    for (const o of this.objs) {
      if (!o.alive || o.kind === 'vehicle' || o.kind === 'person' || o.kind === 'hvt') continue; // habitants : voir Crowd.blast()
      const d = o.distance(p);
      if (o.kind === 'air') {
        if (d > (w.air ?? w.obj)) continue;
        o.shootDown();
        this.effects.sparks.burst(o.pos, 60, 16);
        out.destroyed.push(o.name);
        continue;
      }
      const contact = obstacle?.owner === o || d < 0.6;
      if (o.kind === 'bunker') {
        if (!contact) continue;
        o.hp -= w.contact;
        o.found = true;
        if (o.hp > 0.01) { out.damaged.push({ name: o.name, left: o.hp / o.maxHp }); continue; }
      } else if (!contact && d > w.obj * (o.kind === 'd30' ? 0.72 : 1)) continue;
      this.destroy(o);
      out.destroyed.push(o.name);
    }
    for (const o of this.hvt) o.update(0, null); // abri détruit, véhicule immobilisé
    out.people = this.fallen();
    if (this.active.recon) {
      if (out.destroyed.length) this.fail('un site à observer a été détruit');
    } else if (!this.failed && this.goals.every((o) => !o.alive)) this.done = true; // les drones passés sont comptés par updateAir
    return out;
  }

  // après une balle : la personne recherchée est-elle tombée ? Renvoie les cibles désignées atteintes
  settle() {
    const list = this.fallen();
    if (this.plan && !this.failed && this.objs.every((o) => !o.alive)) this.done = true;
    return list;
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
        fx.later(0.5 + R() * 6, () => {
          const q = c.clone().add(new THREE.Vector3(rr(-1, 1), rr(0, 0.8), rr(-1, 1)));
          fx.explode(q, false, 0.35);
          fx.sparks.burst(q, 40, 12);
        });
      }
      fx.addFire({ x: o.x, y: o.y + 0.6, z: o.z, scale: 0.5, fire: false });
    } else if (o.kind === 'd30') {
      burn(p.root);
      p.root.remove(p.net);
      p.turret.rotation.set(-0.06, 0.2, 0.18);
      fx.vehicleBlast({ x: o.x, y: o.y, z: o.z, h: 1.6, hl: 2.2, hw: 1.6, rot: o.rot }, 'truck');
    } else if (o.kind === 'depot') {
      // toute la pile saute, puis des munitions détonent pendant une quinzaine de secondes
      p.root.remove(p.net);
      burn(p.root);
      p.st.scale.set(1.25, 0.3, 1.25);
      o.cols[0].y1 = o.y + 0.4;
      const c = new THREE.Vector3(o.x, o.y + 0.8, o.z);
      fx.explode(c, false, 2.8);
      fx.sparks.burst(c, 160, 26);
      fx.shockwave(o.x, o.z, o.y, 26);
      for (let i = 0; i < 12; i++) {
        fx.later(0.4 + R() * R() * 15, () => {
          const q = c.clone().add(new THREE.Vector3(rr(-2.5, 2.5), rr(0, 1), rr(-2.5, 2.5)));
          fx.explode(q, false, rr(0.4, 1));
          fx.sparks.burst(q, 50, 18);
        });
      }
      fx.addFire({ x: o.x, y: o.y + 0.3, z: o.z, scale: 1, fire: true });
    } else if (o.kind === 'jammer') {
      burn(p.root);
      p.masts.rotation.z = 1.2; // les mâts s'abattent
      p.masts.position.set(-2.5, 4.4, 0);
      for (const it of o.cols.slice(2)) it.off = true;
      fx.vehicleBlast({ x: o.x, y: o.y, z: o.z, h: 3, hl: 3.7, hw: 1.35, rot: o.rot }, 'truck');
    } else if (o.kind === 'bunker') {
      burn(p.root);
      p.root.remove(p.masts);
      p.mound.scale.y = 0.6; // le toit s'effondre
      p.st.position.y = -0.7;
      o.cols[1].off = true;
      const c = new THREE.Vector3(o.x, o.y + 1.5, o.z);
      fx.explode(c, false, 2.4);
      fx.sparks.burst(c, 100, 18);
      fx.shockwave(o.x, o.z, o.y, 20);
      fx.addFire({ x: o.x, y: o.y + 1, z: o.z, scale: 0.8, fire: true });
    }
    o.setHeat(HEAT.wreckHot); // après burn(), qui remplace les matériaux
    o.deadT = 0;
  }

  // appareils limités ? (ni en vol libre, ni après une victoire)
  get limited() { return !!this.active && !this.done; }
  available(type) { return this.limited ? this.stock[type] : Infinity; }
  get left() { return this.limited ? fleetSize(this.stock) : Infinity; }
  get lost() { return this.total - fleetSize(this.out) - fleetSize(this.stock); }
  // plus rien pour finir la mission (un VTOL en poste peut encore finir une reconnaissance)
  get stuck() { return this.limited && usable(this.active, this.stock) + usable(this.active, this.out) === 0; }

  // drone mis en poste (relais, VTOL), puis repris ou perdu. Avec un VTOL, ses images de reconnaissance suivent
  leave(type) {
    if (this.limited) { this.stock[type]--; this.out[type] = (this.out[type] ?? 0) + 1; }
    if (type === 'vtol') for (const o of this.objs) if (o.filmed) o.away = true;
  }
  regain(type) { // compte tenu aussi après la victoire, où `limited` est faux
    if (this.out[type]) { this.out[type]--; this.stock[type]++; }
    if (type === 'vtol') for (const o of this.objs) o.away = false;
  }
  leftLost(type) {
    if (this.out[type]) this.out[type]--;
    if (type === 'vtol') for (const o of this.objs) if (o.away) { o.filmed = o.away = false; o.watched = 0; }
  }

  // état d'un objectif, pour l'ordre de mission
  describe(o) {
    if (o.kind === 'air') {
      if (o.leaked) return 'passé';
      if (!o.alive) return 'abattu';
      return o.delay > 0 ? 'attendu' : o.plan.to ? `impact dans ${Math.ceil(o.left / o.speed / 5) * 5} s` : 'en vol';
    }
    if (o.kind === 'hvt') return !this.failed || !o.alive ? o.status : 'hors d\'atteinte';
    if (o.kind === 'person') return !o.alive ? 'neutralisée' : this.failed ? 'en fuite' : { panic: 'en fuite', inside: 'à l\'abri dans un bâtiment', tocar: 'va vers sa voiture', incar: 'en fuite, en voiture' }[this.stage] ?? 'à identifier';
    if (this.active.recon) return !o.alive ? agree(o.name, 'détruit') : o.sent ? 'images transmises' : o.filmed ? 'filmé, à rapporter' : o.found ? 'repéré' : 'à filmer';
    if (!o.alive) return agree(o.name, 'détruit');
    if (!o.found) return 'position inconnue';
    if (o.kind === 'vehicle' && !o.mobile) return 'immobilisé';
    return o.hp < o.maxHp ? `repéré, structure ${Math.round((o.hp / o.maxHp) * 100)} %` : agree(o.name, 'repéré');
  }

  complete(o) { return this.active.recon ? !!o.sent : !o.alive && !o.leaked; }

  get progress() {
    return { n: this.goals.filter((o) => this.complete(o)).length, total: this.goals.length };
  }
}
