// Les drones : huit types (FPV kamikaze, Mavic largueur de grenade, hexacoptère bombardier lourd,
// aile volante kamikaze, VTOL de reconnaissance, relais radio, intercepteur, tireur), leurs modèles 3D et leurs modèles de vol.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PLAY_HALF, WATER_Y } from '../world/terrain.js';
import { BATTERY, rotorDrain, wingDrain } from './battery.js';
import { weather, gustAt } from '../world/weather.js';
import { difficulty } from '../core/difficulty.js';
import { recoil } from '../combat/ballistics.js';

const clamp = THREE.MathUtils.clamp;

// ---------------------------------------------------------------- Types de drones
//  mass (kg), twr : rapport poussée/poids, dragQ : traînée quadratique (vitesse max), climb/descent (m/s),
//  kp : raideur de l'assiette (STAB), angAcc : accélération angulaire max, tilt : inclinaison par défaut (°),
//  hp : résistance aux tirs, size : rayon « utile » pour les tireurs, radius : rayon de collision,
//  landed : hauteur du centre posé au sol, weapon : munition (weapons.js), bombs : grenades emportées
//  (0 : drone kamikaze), range : portée radio relative, cam : distance de la caméra poursuite,
//  fpv : position de la caméra embarquée, weapon null : non armé
//  camUp : inclinaison de la caméra embarquée vers le haut (rad), speed : vitesse visée par le guidage (m/s)
//  recon : { spot : facteur sur la distance de repérage, photo : distance pour filmer un site (m) }
export const DRONE_TYPES = {
  fpv: {
    key: 'fpv', name: 'FPV kamikaze', desc: 'Quadri 7 pouces, rapide et nerveux. Charge creuse PG-7 : explose à l\'impact.',
    kind: 'quad', mass: 2.1, twr: 2.4, dragQ: 0.011, climb: 8, descent: 6, kp: 7, angAcc: 60, tilt: 40,
    hp: 3, size: 0.2, radius: 0.32, landed: 0.07, weapon: 'charge', bombs: 0, range: 1, cam: 3.4, fpv: [0, 0.06, -0.25],
  },
  mavic: {
    key: 'mavic', name: 'Mavic + grenade', desc: 'Petit quadri stable et discret, caméra de largage. Une grenade VOG-17 ; revient se réarmer à la base.',
    kind: 'quad', mass: 0.95, twr: 2.0, dragQ: 0.02, climb: 6, descent: 5, kp: 5, angAcc: 40, tilt: 30,
    hp: 2, size: 0.12, radius: 0.24, landed: 0.07, weapon: 'vog', bombs: 1, range: 1.25, cam: 2.4, fpv: [0, -0.02, -0.14],
  },
  bomber: {
    key: 'bomber', name: 'Bombardier lourd', desc: 'Hexacoptère de 10 kg (type « Vampire »), lent et bruyant, grande portée. Trois grenades antichar RKG-3.',
    kind: 'quad', mass: 9.5, twr: 1.9, dragQ: 0.02, climb: 4, descent: 4, kp: 3.5, angAcc: 22, tilt: 25,
    hp: 5, size: 0.45, radius: 0.72, landed: 0.36, weapon: 'rkg', bombs: 3, range: 1.5, cam: 6, fpv: [0, -0.12, -0.36],
  },
  wing: {
    key: 'wing', name: 'Aile volante kamikaze', desc: 'Lancée à la main, 160 km/h, très longue portée, pas de vol stationnaire. Charge de 3 kg.',
    kind: 'wing', mass: 3.5, hp: 2, size: 0.3, radius: 0.55, landed: 0.08, weapon: 'wing', bombs: 0, range: 1.8, cam: 5, fpv: [0, 0.07, -0.42],
    thrust: 6, propV: 55, drag: (6 * (1 - 45 / 55)) / (45 * 45), stall: 13, // poussée statique/poids ≈ 0,6, qui baisse avec la vitesse
  },
  // décollage et vol stationnaire en multicoptère, croisière en aile (M) ; les réglages des deux modèles de vol
  vtol: {
    key: 'vtol', name: 'VTOL de reconnaissance', desc: 'Décolle à la verticale, puis {mode} : vol d\'avion à 130 km/h. Sans arme : repère et filme de loin, thermique.',
    kind: 'vtol', mass: 5, twr: 1.8, dragQ: 0.012, climb: 5, descent: 4, kp: 4, angAcc: 25, tilt: 20,
    hp: 3, size: 0.35, radius: 0.6, landed: 0.17, weapon: null, bombs: 0, range: 1.8, cam: 5, fpv: [0, 0.07, -0.45],
    thrust: 5.5, propV: 50, drag: (5.5 * (1 - 37 / 50)) / (37 * 37), stall: 13, push: 6.5, recon: { spot: 1.6, photo: 250 },
  },
  relay: {
    key: 'relay', name: 'Relais radio', desc: 'Sans arme. En hauteur, {fire} l\'active : il reste en poste, prolonge le signal, et vous reprenez un autre drone.',
    kind: 'quad', mass: 6, twr: 1.9, dragQ: 0.02, climb: 5, descent: 4, kp: 4, angAcc: 26, tilt: 25,
    hp: 6, size: 0.2, radius: 0.6, landed: 0.3, weapon: null, bombs: 0, range: 1.8, cam: 5, fpv: [0, -0.1, -0.32],
  },
  interceptor: {
    key: 'interceptor', name: 'Intercepteur', desc: '215 km/h, contre les drones ennemis. {guide} à portée : guidage automatique. Explose seul au passage.',
    kind: 'quad', mass: 1.9, twr: 4, dragQ: 0.0037, climb: 20, descent: 14, kp: 8, angAcc: 70, tilt: 58,
    hp: 2, size: 0.16, radius: 0.28, landed: 0.2, weapon: 'frag', bombs: 0, range: 1.5, cam: 3.4, fpv: [0, 0.3, -0.05], camUp: 0.85, speed: 58,
  },
  // gun : canon et lunette (scope.js) ; ses « bombes » sont des balles
  gunner: {
    key: 'gunner', name: 'Drone tireur', desc: 'Deux balles silencieuses, sans explosion. {view} : lunette, molette : zoom. À vous d\'estimer chute, vent et avance.',
    kind: 'quad', mass: 2.6, twr: 2.1, dragQ: 0.015, climb: 6, descent: 5, kp: 5.5, angAcc: 45, tilt: 30, gun: true,
    hp: 3, size: 0.2, radius: 0.36, landed: 0.16, weapon: 'bullet', bombs: 2, range: 1.25, cam: 3.2, fpv: [0, -0.03, -0.3],
  },
};
export const TYPE_ORDER = ['fpv', 'mavic', 'bomber', 'wing', 'vtol', 'relay', 'interceptor', 'gunner'];

// ---------------------------------------------------------------- Modèles 3D

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2, ...o });
const discMat = () => new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide });

function adder(g) {
  return (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cylZ = (r, l, seg = 12) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2);

// ---- Textures et matériaux partagés (générés une fois)
let TX = null;
function textures() {
  if (TX) return TX;
  const canvas = (n, draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    draw(c.getContext('2d'), n);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  // fibre de carbone : tissage sergé (bandes alternées claires / sombres)
  const carbon = canvas(64, (g, n) => {
    const k = 8;
    for (let i = 0; i < n / k; i++) {
      for (let j = 0; j < n / k; j++) {
        const hor = (i + j) % 2 === 0;
        const gr = hor ? g.createLinearGradient(i * k, 0, i * k + k, 0) : g.createLinearGradient(0, j * k, 0, j * k + k);
        gr.addColorStop(0, '#16181a'); gr.addColorStop(0.5, '#34383c'); gr.addColorStop(1, '#16181a');
        g.fillStyle = gr;
        g.fillRect(i * k, j * k, k, k);
      }
    }
  });
  carbon.repeat.set(6, 6);
  // camouflage de l'aile : taches olive, brunes et noires sur fond vert-gris, gouvernes marquées
  let seed = 11;
  const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const camo = canvas(512, (g, n) => {
    g.fillStyle = '#5d6650'; g.fillRect(0, 0, n, n);
    for (const [col, count, size] of [['#6f6c50', 26, 70], ['#3f4735', 30, 60], ['#2b2e25', 22, 34]]) {
      g.fillStyle = col;
      for (let i = 0; i < count; i++) {
        const x = R() * n, y = R() * n, r = size * (0.5 + R());
        g.beginPath();
        for (let a = 0; a < 6.3; a += 0.5) {
          const rr = r * (0.6 + R() * 0.5);
          g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.6);
        }
        g.fill();
      }
    }
    // usure : petits points clairs
    g.fillStyle = 'rgba(200,200,180,0.12)';
    for (let i = 0; i < 900; i++) g.fillRect(R() * n, R() * n, 1.5, 1.5);
  });
  TX = { carbon, camo };
  return TX;
}

let MT = null;
function mats() {
  if (MT) return MT;
  const t = textures();
  MT = {
    carbon: new THREE.MeshStandardMaterial({ map: t.carbon, roughness: 0.35, metalness: 0.3 }),
    grey: new THREE.MeshStandardMaterial({ color: 0x6b6e72, roughness: 0.42, metalness: 0.05 }),
    darkGrey: new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.5, metalness: 0.05 }),
    black: new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.55, metalness: 0.1 }),
    prop: new THREE.MeshStandardMaterial({ color: 0x161718, roughness: 0.4, metalness: 0.05, side: THREE.DoubleSide }),
    bell: new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.28, metalness: 0.9 }),
    stator: new THREE.MeshStandardMaterial({ color: 0x8a4a22, roughness: 0.45, metalness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.05, metalness: 0.9 }),
    olive: new THREE.MeshStandardMaterial({ color: 0x4b5340, roughness: 0.7, metalness: 0.1 }),
    battery: new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.6, metalness: 0.1 }),
    label: new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.6 }),
    strap: new THREE.MeshStandardMaterial({ color: 0x8e2b22, roughness: 0.9 }),
    camo: new THREE.MeshStandardMaterial({ map: t.camo, roughness: 0.8, metalness: 0 }),
    ledR: new THREE.MeshBasicMaterial({ color: 0xff3020 }),
    ledG: new THREE.MeshBasicMaterial({ color: 0x30ff60 }),
    ledW: new THREE.MeshBasicMaterial({ color: 0xfff4dc }),
  };
  return MT;
}

// pale d'hélice effilée (le long de +x), profil à plat, épaisseur th
function bladeGeo(len, chord, th) {
  const s = new THREE.Shape();
  s.moveTo(0, -chord * 0.3);
  s.bezierCurveTo(len * 0.3, -chord * 0.62, len * 0.75, -chord * 0.48, len * 0.97, -chord * 0.16);
  s.quadraticCurveTo(len * 1.01, chord * 0.05, len * 0.93, chord * 0.2);
  s.bezierCurveTo(len * 0.7, chord * 0.42, len * 0.3, chord * 0.45, 0, chord * 0.3);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -th / 2).rotateX(-Math.PI / 2);
  return g;
}

// FPV : modèle téléchargé (une seule pièce) + disques flous pour les hélices
function fpvModel({ object, size }) {
  const g = new THREE.Group();
  g.add(object.clone());
  g.position.y = -0.07;
  const props = [];
  const r = size.x * 0.2, ox = size.x * 0.27, oz = size.z * 0.27;
  for (const [sx, sz] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
    const p = new THREE.Group();
    p.position.set(sx * ox, size.y * 0.62, sz * oz);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2), discMat());
    disc.userData.noAO = true;
    p.add(disc);
    g.add(p);
    props.push(p);
  }
  return { group: g, props, bombs: [] };
}

// grenade VOG-17 (corps, ogive, empennage imprimé) ; axe vertical, pointe en bas
export function vogMesh() {
  const g = new THREE.Group(), add = adder(g);
  const body = M(0x5d6448, { metalness: 0.5 }), fin = M(0xd8d2c0, { roughness: 0.8 });
  add(new THREE.CylinderGeometry(0.015, 0.015, 0.07, 12), body, 0, 0, 0);
  add(new THREE.ConeGeometry(0.015, 0.03, 12), body, 0, -0.05, 0, Math.PI);
  add(box(0.04, 0.035, 0.004), fin, 0, 0.05, 0);
  add(box(0.004, 0.035, 0.04), fin, 0, 0.05, 0);
  return g;
}
// grenade antichar RKG-3 : corps cylindrique, poignée et stabilisateur
export function rkgMesh() {
  const g = new THREE.Group(), add = adder(g);
  const body = M(0x3f4a35, { metalness: 0.4 }), dark = M(0x1e1f1b);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.13, 14), body, 0, 0, 0);
  add(new THREE.SphereGeometry(0.035, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), body, 0, -0.065, 0);
  add(new THREE.CylinderGeometry(0.022, 0.026, 0.16, 12), dark, 0, 0.14, 0);
  add(new THREE.CylinderGeometry(0.04, 0.03, 0.03, 12), M(0x6a6c60), 0, 0.23, 0);
  return g;
}

// hélice d'un modèle téléchargé : pales (géométrie centrée sur le moyeu) + disque flou
function modelRotor(g, src, mat) {
  const p = new THREE.Group();
  p.position.copy(src.pos);
  const bl = new THREE.Group();
  const blades = new THREE.Mesh(src.geometry, mat);
  blades.castShadow = true;
  bl.add(blades);
  p.add(bl);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(src.r, 32).rotateX(-Math.PI / 2), discMat());
  disc.userData.noAO = true;
  p.add(disc);
  p.userData = { blades: bl, disc };
  g.add(p);
  return p;
}

// pose le modèle : point le plus bas à `landed` sous le centre du drone
function seat(g, landed) {
  g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g);
  g.position.y = -landed - b.min.y;
}

// Mavic 3 (modèle téléchargé) + largueur imprimé en 3D sous le ventre avec une grenade VOG-17
function mavicModel(src) {
  const g = new THREE.Group(), add = adder(g), m = mats();
  const body = add(src.geometry, m.grey, 0, 0, 0);
  body.receiveShadow = true;
  const props = src.props.map((p) => modelRotor(g, p, m.prop));
  const b = src.geometry.boundingBox;
  // largueur : boîtier, servo, mâchoire qui tient la grenade (sous le ventre, entre les bras)
  const y = b.min.y + 0.035, z = (b.min.z + b.max.z) / 2 + 0.03;
  add(new RoundedBoxGeometry(0.045, 0.025, 0.055, 2, 0.006), m.olive, 0, y - 0.012, z);
  add(box(0.012, 0.03, 0.012), m.olive, 0, y - 0.036, z);
  const bomb = vogMesh();
  bomb.position.set(0, y - 0.095, z);
  g.add(bomb);
  seat(g, DRONE_TYPES.mavic.landed); // posé sur la grenade, comme les vrais (pieds rallongés)
  return { group: g, props, bombs: [bomb] };
}

// Hexacoptère lourd (modèle téléchargé, repeint en olive) + rail de largage à trois grenades RKG-3
function bomberModel(src) {
  const g = new THREE.Group(), add = adder(g), m = mats();
  const body = add(src.geometry, src.material, 0, 0, 0);
  body.receiveShadow = true;
  const props = src.props.map((p) => modelRotor(g, p, m.prop));
  seat(g, DRONE_TYPES.bomber.landed);
  const b = src.geometry.boundingBox;
  const y = b.min.y + (b.max.y - b.min.y) * 0.45; // sous le moyeu, entre les jambes du train
  add(box(0.06, 0.02, 0.36), m.black, 0, y, 0);
  const bombs = [];
  for (let i = 0; i < 3; i++) {
    const z = -0.12 + i * 0.12;
    add(box(0.04, 0.03, 0.035), m.darkGrey, 0, y - 0.025, z);
    const r = rkgMesh();
    r.position.set(0, y - 0.16, z);
    g.add(r);
    bombs.push(r);
  }
  return { group: g, props, bombs };
}

// Aile volante (modèle téléchargé) : peinture camouflée, nacelle grise, hélice propulsive ; charge sous la nacelle
function wingModel(src, type = 'wing') {
  const g = new THREE.Group(), add = adder(g), m = mats();
  const mat = m.camo.clone();
  if (type === 'vtol') { mat.map = null; mat.color.set(0x9aa3a8); }
  mat.vertexColors = true;
  mat.side = THREE.DoubleSide;
  const wing = add(src.geometry, mat, 0, 0, 0);
  wing.receiveShadow = true;
  // hélice propulsive bipale derrière la bague du moteur
  const p = new THREE.Group();
  p.position.copy(src.hub).add(new THREE.Vector3(0, 0, 0.012));
  p.rotation.x = Math.PI / 2;
  const bl = new THREE.Group();
  const geo = bladeGeo(0.17, 0.035, 0.004);
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Mesh(geo, m.prop);
    blade.rotation.set(0.22, i * Math.PI, 0, 'YXZ');
    blade.castShadow = true;
    bl.add(blade);
  }
  add(new THREE.ConeGeometry(src.ringR * 0.8, 0.05, 14), m.darkGrey, 0, 0.02, 0, 0, 0, 0, bl); // cône d'hélice
  p.add(bl);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.17, 32).rotateX(-Math.PI / 2), discMat());
  disc.userData.noAO = true;
  p.add(disc);
  p.userData = { blades: bl, disc };
  g.add(p);
  const b = src.geometry.boundingBox;
  if (type === 'wing') add(cylZ(0.035, 0.2), m.olive, 0, b.min.y + 0.01, -0.12);
  seat(g, DRONE_TYPES[type].landed);
  return { group: g, props: [p], bombs: [] };
}

// VTOL : la même cellule en livrée grise, quatre rotors de sustentation sur deux poutres, patins
export function vtolModel(src) {
  const { group: g, props } = wingModel(src, 'vtol');
  const add = adder(g), m = mats();
  const pusher = props[0];
  pusher.userData.pusher = true;
  const b = src.geometry.boundingBox;
  const y = (b.min.y + b.max.y) / 2, x = (b.max.x - b.min.x) * 0.24;
  const blade = bladeGeo(0.15, 0.026, 0.003);
  for (const sx of [-1, 1]) {
    add(cylZ(0.014, 0.86), m.carbon, sx * x, y, 0.02);
    for (const z of [-0.4, 0.44]) {
      add(new THREE.CylinderGeometry(0.022, 0.024, 0.05, 14), m.bell, sx * x, y + 0.03, z);
      const p = new THREE.Group(), bl = new THREE.Group();
      p.position.set(sx * x, y + 0.062, z);
      for (let i = 0; i < 2; i++) {
        const q = new THREE.Mesh(blade, m.prop);
        q.rotation.y = i * Math.PI;
        q.castShadow = true;
        bl.add(q);
      }
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.15, 28).rotateX(-Math.PI / 2), discMat());
      disc.userData.noAO = true;
      p.add(bl, disc);
      p.userData = { blades: bl, disc };
      g.add(p);
      props.push(p);
      add(new THREE.CylinderGeometry(0.007, 0.007, 0.17, 6), m.carbon, sx * x, y - 0.09, z * 0.6); // patins
    }
  }
  add(new THREE.SphereGeometry(0.045, 18, 12), m.glass, 0, b.min.y - 0.01, -0.2); // boule optronique
  seat(g, DRONE_TYPES.vtol.landed);
  return { group: g, props, bombs: [] };
}

// Relais radio : cellule d'hexacoptère réduite, mât d'antenne et panneaux orientés vers le sol
export function relayModel(src) {
  const g = new THREE.Group(), add = adder(g), m = mats();
  g.scale.setScalar(0.8);
  const body = add(src.geometry, m.grey, 0, 0, 0);
  body.receiveShadow = true;
  const props = src.props.map((p) => modelRotor(g, p, m.prop));
  const b = src.geometry.boundingBox;
  const y = b.min.y + (b.max.y - b.min.y) * 0.45;
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 8), m.black, 0, b.max.y + 0.25, 0);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 12), m.label, 0, b.max.y + 0.6, 0);
  add(new RoundedBoxGeometry(0.2, 0.11, 0.28, 2, 0.02), m.darkGrey, 0, y - 0.03, 0);
  for (const sx of [-1, 1]) add(box(0.015, 0.2, 0.26), m.grey, sx * 0.16, y - 0.12, 0, 0, 0, sx * 0.5);
  seat(g, DRONE_TYPES.relay.landed);
  return { group: g, props, bombs: [] };
}

// Tireur : cellule du Mavic agrandie, canon à silencieux et lunette sous le ventre
function gunnerModel(src) {
  const g = new THREE.Group(), add = adder(g), m = mats(), k = 1.55, frame = new THREE.Group();
  frame.scale.setScalar(k);
  g.add(frame);
  add(src.geometry, m.darkGrey, 0, 0, 0, 0, 0, 0, frame).receiveShadow = true;
  const props = src.props.map((p) => modelRotor(frame, p, m.prop));
  const b = src.geometry.boundingBox, y = b.min.y * k + 0.02;
  add(new RoundedBoxGeometry(0.06, 0.06, 0.3, 2, 0.012), m.olive, 0, y - 0.03, 0.02);  // boîte de culasse
  add(cylZ(0.009, 0.34), m.black, 0, y - 0.03, -0.28);                                  // canon
  add(cylZ(0.02, 0.18, 16), m.black, 0, y - 0.03, -0.5);                                // silencieux
  add(cylZ(0.019, 0.16, 16), m.black, 0.055, y - 0.02, -0.06);                          // lunette
  add(cylZ(0.024, 0.03, 16), m.glass, 0.055, y - 0.02, -0.145);
  for (const sx of [-1, 1]) for (const sz of [-0.12, 0.14]) add(new THREE.CylinderGeometry(0.006, 0.006, 0.13, 6), m.carbon, sx * 0.1, y - 0.05, sz, 0, 0, sx * 0.35);
  seat(g, DRONE_TYPES.gunner.landed);
  return { group: g, props, bombs: [] };
}

// Intercepteur : corps en obus dressé à la verticale (il se couche en vol rapide), quatre ailettes portant les moteurs
function interceptorModel() {
  const g = new THREE.Group(), add = adder(g), m = mats();
  const pts = [[0, 0.24], [0.022, 0.225], [0.045, 0.18], [0.058, 0.1], [0.06, -0.06], [0.045, -0.15], [0, -0.16]].map(([x, y]) => new THREE.Vector2(x, y)).reverse();
  add(new THREE.LatheGeometry(pts, 24), m.olive, 0, 0, 0);
  add(new THREE.SphereGeometry(0.026, 14, 10), m.glass, 0, 0.222, 0);
  add(new THREE.CylinderGeometry(0.0605, 0.0605, 0.02, 24), m.label, 0, 0.06, 0);
  const props = [], blade = bladeGeo(0.1, 0.022, 0.003);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    const fin = add(box(0.15, 0.09, 0.008), m.carbon, c * 0.11, -0.07, -s * 0.11);
    fin.rotation.y = a;
    add(new THREE.CylinderGeometry(0.017, 0.019, 0.05, 14), m.bell, c * 0.18, -0.05, -s * 0.18);
    add(new THREE.CylinderGeometry(0.006, 0.004, 0.09, 6), m.black, c * 0.18, -0.14, -s * 0.18);
    const p = new THREE.Group(), bl = new THREE.Group();
    p.position.set(c * 0.18, -0.018, -s * 0.18);
    for (let k = 0; k < 3; k++) { const q = new THREE.Mesh(blade, m.prop); q.rotation.y = (k * Math.PI * 2) / 3; q.castShadow = true; bl.add(q); }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.1, 24).rotateX(-Math.PI / 2), discMat());
    disc.userData.noAO = true;
    p.add(bl, disc);
    p.userData = { blades: bl, disc };
    g.add(p);
    props.push(p);
  }
  g.scale.setScalar(1.2);
  seat(g, DRONE_TYPES.interceptor.landed);
  return { group: g, props, bombs: [] };
}

// ---------------------------------------------------------------- Physique

const CRASH_VSPEED = 4;      // m/s : vitesse verticale d'impact au-delà de laquelle le drone se brise
const CRASH_HSPEED = 6;      // m/s : idem à l'horizontale
const DEAD_PROP = 0.6;       // m/s² : frein de l'hélice arrêtée de l'aile, batterie vide (finesse ≈ 14)
const EMPTY_SINK = 4;        // m/s : descente imposée, batterie vide
const OBSTACLE_SPEED = 1.5;  // m/s : en dessous, un contact avec un obstacle n'est qu'un frôlement
// Maintien près du sol (STAB, manche relâché) : le contrôleur s'incline pour annuler la dérive due au vent, comme avec
// le capteur optique des vrais drones. Total sous `low` (m), nul au-delà de `high` ; seulement à faible vitesse (m/s).
const HOLD = { low: 7, high: 11, slow: 3, fast: 5, gain: 1.5, tilt: 0.2 };
const G = 9.81;
const DRAG_LIN = 0.06;
const MOTOR_TAU = 0.045;
const RATE_TAU = 0.06;
const ACRO_RATE = 4.0, ACRO_YAW = 3.0;
const WING_ROLL_RATE = 4.5, WING_PITCH_RATE = 1.4; // aile en mode manuel : ~260 °/s en roulis
const STEP = 1 / 240;

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _up = new THREE.Vector3();

export class Drone {
  constructor(scene, models) {
    this.root = new THREE.Group();
    scene.add(this.root);
    const d = models.drones;
    this.bodies = {
      fpv: fpvModel(models.drone),
      mavic: mavicModel(d.mavic),
      bomber: bomberModel(d.bomber),
      wing: wingModel(d.wing),
      vtol: vtolModel(d.wing),
      relay: relayModel(d.bomber),
      interceptor: interceptorModel(),
      gunner: gunnerModel(d.mavic),
    };
    for (const b of Object.values(this.bodies)) { b.group.visible = false; this.root.add(b.group); }

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.q = new THREE.Quaternion();   // orientation (repère du drone : x droite, y haut, -z avant)
    this.w = new THREE.Vector3();      // vitesse angulaire, repère du drone (rad/s)
    this.thrust = 0;                   // N
    this.mode = 'stab';
    this.heading = 0;
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.ground = 0;
    this.time = 0;
    this.stalled = 0; this.dropDir = 1; // décrochage de l'aile (0 à 1) et côté de l'aile qui tombe
    this.cruise = false;               // VTOL : vol d'avion
    this.trans = 0;                    // VTOL : durée (s) de la transition en cours vers la croisière
    this.state = 'landed'; // landed | flying | falling | destroyed
    this.setType('fpv');
  }

  setType(key) {
    this.type = key;
    this.cfg = DRONE_TYPES[key];
    const c = this.cfg;
    for (const [k, b] of Object.entries(this.bodies)) b.group.visible = k === key;
    const b = this.bodies[key];
    this.model = b.group;
    this.props = b.props;
    this.bombMeshes = b.bombs;
    this.maxTilt = THREE.MathUtils.degToRad(c.tilt ?? 40);
    this.cruise = false; this.trans = 0;
    if (c.kind === 'vtol') this.mode = 'stab'; // pas de vol manuel
    if (c.kind !== 'wing') {
      this.tmax = c.mass * G * c.twr;
      this.hover = (c.mass * G) / this.tmax;
    }
    this.rearm();
    this.repair();
    this.recharge();
  }

  recharge() { this.charge = 1; }

  rearm() {
    this.bombs = this.cfg.bombs;
    this.bombMeshes.forEach((m) => { m.visible = true; });
  }

  repair() {
    this.hp = this.cfg.hp;
    this.thrustK = 1;
    this.shake = 0;
    this.bias = new THREE.Vector3();
    this.shotDown = false;
  }

  // une balle touche le drone : 'hit' (endommagé) ou 'down' (abattu : moteurs coupés, chute)
  hit() {
    if (this.state !== 'flying') return null;
    this.hp -= Math.random() < 0.25 ? 3 : 1; // batterie, contrôleur ou caméra : coup fatal
    const k = this.fixedWing ? 0.6 : 1;
    this.w.add(new THREE.Vector3((Math.random() - 0.5) * 6 * k, (Math.random() - 0.5) * 3 * k, (Math.random() - 0.5) * 6 * k));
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

  get forward() {
    const f = _v.set(0, 0, -1).applyQuaternion(this.q).setY(0);
    if (f.lengthSq() < 1e-4) f.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return f.normalize().clone();
  }
  get alive() { return this.state !== 'destroyed'; }
  get fixedWing() { return this.cfg.kind === 'wing' || this.cruise; } // porté par ses ailes
  get throttle() { return this.fixedWing ? (this.state === 'landed' || this.empty ? 0 : this.thr) : this.thrust / this.tmax; }
  get speed() { return this.vel.length(); }
  get kamikaze() { return !!this.cfg.weapon && this.cfg.bombs === 0; }
  get empty() { return this.charge <= 0; }
  get dropper() { return this.cfg.bombs > 0 && !this.cfg.gun; }

  // VTOL : passe du vol stationnaire à la croisière, ou l'inverse. Renvoie le mode visé, null si impossible.
  transition() {
    if (this.cfg.kind !== 'vtol' || this.state !== 'flying') return null;
    if (this.cruise || this.trans > 0) { this.toHover(); return 'hover'; }
    if (this.empty) return null;
    this.trans = 1e-3;
    return 'cruise';
  }

  toCruise() {
    const v = this.vel, V = Math.max(1, v.length());
    this.cruise = true; this.trans = 0;
    this.heading = Math.atan2(-v.x, -v.z);
    this.air = V; this.climbA = Math.asin(clamp(v.y / V, -0.5, 0.5)); this.bank = clamp(-this.roll, -0.5, 0.5);
    this.thr = 1; this.launchT = 0; this.stalled = 0; this.stallLatch = false;
  }

  // les rotors reprennent la portance ; l'élan restant est freiné par l'air
  toHover() {
    this.cruise = false; this.trans = 0; this.stalled = 0;
    this.heading = this.yaw;
    this.w.set(0, 0, 0);
    this.thrust = this.cfg.mass * G;
  }

  setMode(m) {
    if (this.cfg.kind === 'vtol' || (this.empty && m === 'acro')) return;
    this.mode = m;
    this.heading = this.yaw;
    if (this.cfg.kind !== 'wing') return;
    this.w.set(0, 0, 0);
    if (m === 'stab' && this.state === 'flying') {
      // retour au vol assisté : le stabilisateur repart de la trajectoire actuelle et remet l'aile à plat
      const V = Math.max(1, this.vel.length());
      this.air = this.vel.length();
      this.heading = Math.atan2(-this.vel.x, -this.vel.z);
      this.climbA = Math.asin(clamp(this.vel.y / V, -1, 1));
      this.bank = clamp(-this.roll, -1.1, 1.1);
    }
  }

  spawn(padPos, yaw) {
    this.pos.copy(padPos);
    this.pos.y += this.cfg.landed;
    this.vel.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.q.setFromEuler(_e.set(0, yaw, 0));
    this.heading = yaw;
    this.thrust = 0;
    this.cruise = false; this.trans = 0;
    this.thr = 0.6; this.air = 0; this.bank = 0; this.climbA = 0;
    this.state = 'landed';
    this.rearm();
    this.repair();
    this.recharge();
    this.model.visible = true;
    this.syncAngles();
    this.syncMesh();
  }

  cutLink() {
    if (this.state === 'flying') {
      this.state = 'falling';
      this.w.add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3));
    }
  }

  // décharge pendant le vol. Vide, le drone ne tombe pas : un multicoptère descend sans pouvoir remonter, stabilisé et
  // dirigeable ; le VTOL repasse sur ses rotors ; l'aile, moteur coupé, plane.
  drain(dt) {
    if (this.state !== 'flying' || this.empty) return;
    const k = this.fixedWing ? wingDrain(this.thr) : rotorDrain(this.thrust / (this.cfg.mass * G));
    this.charge = Math.max(0, this.charge - (k * dt) / (BATTERY[this.type].time * difficulty.battery));
    if (!this.empty) return;
    if (this.cruise || this.trans > 0) this.toHover();
    if (this.cfg.kind === 'quad' && this.mode === 'acro') this.setMode('stab');
  }

  // posé, batterie vide, loin de la base : il ne sert plus, mais reste visible sur place
  abandon() {
    this.state = 'destroyed';
    this.vel.set(0, 0, 0);
  }

  destroy() {
    this.state = 'destroyed';
    this.vel.set(0, 0, 0);
    this.model.visible = false;
  }

  // reprend en main un drone déjà en vol stationnaire (VTOL resté en poste)
  takeOver(pos, yaw, charge) {
    this.spawn(pos, yaw);
    this.pos.copy(pos);
    this.charge = charge;
    this.thrust = this.cfg.mass * G;
    this.state = 'flying';
  }

  syncAngles() {
    _e.setFromQuaternion(this.q, 'YXZ');
    this.yaw = _e.y; this.pitch = _e.x; this.roll = _e.z;
  }

  acroThrottle(up) {
    return up >= 0 ? this.hover + up * (1 - this.hover) : this.hover * (1 + up);
  }

  // largage d'une grenade : renvoie { pos, vel, weapon } ou null
  drop() {
    if (this.state !== 'flying' || this.bombs <= 0) return null;
    this.bombs--;
    const m = this.bombMeshes[this.bombs];
    if (m) m.visible = false;
    const pos = this.pos.clone().add(_v.set(0, -0.25, 0).applyQuaternion(this.q));
    return { pos, vel: this.vel.clone(), weapon: this.cfg.weapon };
  }

  // tir dans la direction dir : une balle de moins, et le recul. Faux si le drone ne peut pas tirer
  shoot(dir) {
    if (this.state !== 'flying' || !this.cfg.gun || this.bombs <= 0) return false;
    this.bombs--;
    this.vel.addScaledVector(dir, -recoil(this.cfg.mass));
    this.w.x += 1.2; // le nez se lève
    return true;
  }

  /**
   * @param world { surface(x, z), hit(x, y, z, r, down), terrain(x, z) }
   * @returns null ou un évènement { type: 'crash', ... } | { type: 'landed' } | { type: 'takeoff' }
   */
  update(dt, inp, world) {
    this.time += dt;
    let event = null;
    if (this.state === 'destroyed') return null;
    this.drain(dt);
    const wing = this.fixedWing;
    if (inp.wheel && !wing) this.maxTilt = clamp(this.maxTilt - inp.wheel * 0.05, 0.26, 1.05);

    if (this.state === 'landed') {
      this.ground = world.surface(this.pos.x, this.pos.z);
      const go = wing || this.mode === 'stab' ? inp.up > 0.3 : this.acroThrottle(inp.up) > this.hover * 1.15;
      if (!go) {
        this.thrust = 0;
        this.spinProps(dt, wing ? 0 : 18);
        this.syncMesh();
        return null;
      }
      this.state = 'flying';
      this.heading = this.yaw;
      event = { type: 'takeoff' };
      if (wing) {
        // lancer à la main par l'opérateur, debout au bord de la fosse : un peu de hauteur et de vitesse
        this.pos.y += 1.7;
        this.air = 19; this.climbA = 0.32; this.bank = 0; this.thr = 1; this.launchT = 2.5; this.stalled = 0;
        if (this.mode === 'acro') { // lancer en mode manuel : l'aile part sur sa lancée, au pilote de la tenir
          this.launchT = 0;
          this.q.setFromEuler(_e.set(this.climbA, this.heading, 0));
          this.vel.set(0, 0, -this.air).applyQuaternion(this.q);
          this.w.set(0, 0, 0);
        }
      } else this.thrust = this.cfg.mass * G * 1.05;
    }

    if (wing) {
      this.wingPhysics(dt, inp);
      if (this.cruise && this.state === 'flying' && this.air < this.cfg.stall) this.toHover(); // trop lent : les rotors reprennent
    } else {
      if (this.state === 'flying' && inp.mdx) {
        if (this.mode === 'stab') this.heading -= inp.mdx * 0.0025;
        else this.q.multiply(_q.setFromAxisAngle(_up.set(0, 1, 0), -inp.mdx * 0.0025));
      }
      const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n;
      const alt = this.pos.y - world.surface(this.pos.x, this.pos.z);
      if (this.trans > 0 && this.state === 'flying') {
        // vers la croisière : à plat, l'hélice propulsive accélère le drone jusqu'à une vitesse qui porte l'aile
        this.trans += dt;
        inp = { ...inp, forward: 0, right: 0 };
        const f = this.forward, along = this.vel.dot(f);
        const side = this.vel.clone().addScaledVector(f, -along).setY(0);
        this.vel.addScaledVector(f, this.cfg.push * this.thrustK * dt).addScaledVector(side, -Math.min(1, dt * 1.5));
      }
      for (let k = 0; k < n; k++) this.physics(h, inp, alt);
      if (this.trans > 0) {
        if (this.vel.dot(this.forward) > this.cfg.stall * 1.25) this.toCruise();
        else if (this.trans > 9) this.trans = 0; // moteurs abîmés : pas assez de vitesse
      }
    }

    // ---- Déplacement par petits pas, avec collisions
    const R = this.cfg.radius, LO = this.cfg.landed;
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
      const obstacle = world.hit(this.pos.x, this.pos.y, this.pos.z, R, LO);
      if (obstacle) {
        if (wing || this.state === 'falling' || speed > OBSTACLE_SPEED) return this.crash(false, obstacle);
        this.pos.sub(step);
        this.vel.multiplyScalar(-0.3);
        break;
      }
      const terrain = world.terrain(this.pos.x, this.pos.z);
      if (terrain < WATER_Y && this.pos.y - R * 0.5 < WATER_Y) return this.crash(true);
      const surf = world.surface(this.pos.x, this.pos.z);
      this.ground = Math.max(surf, WATER_Y);
      if (this.pos.y < surf + LO) {
        if (wing) return this.crash(false); // une aile ne se pose pas : la charge explose au sol
        const vs = -this.vel.y, hs = Math.hypot(this.vel.x, this.vel.z);
        const level = _up.set(0, 1, 0).applyQuaternion(this.q).y;
        if (this.state === 'falling' || vs > CRASH_VSPEED || hs > CRASH_HSPEED || level < 0.75) return this.crash(false);
        this.pos.y = surf + LO;
        const wantsUp = this.empty ? false : this.mode === 'stab' ? inp.up > 0 : this.acroThrottle(inp.up) > this.hover * 1.1;
        if (!wantsUp && vs > -0.5) {
          this.vel.set(0, 0, 0);
          this.w.set(0, 0, 0);
          this.syncAngles();
          this.q.setFromEuler(_e.set(0, this.yaw, 0));
          this.thrust = 0;
          this.trans = 0;
          this.state = 'landed';
          event = { type: 'landed' };
          break;
        }
        this.vel.y = Math.max(0, this.vel.y);
        this.vel.x *= 0.9; this.vel.z *= 0.9;
      }
    }
    this.ground = Math.max(world.surface(this.pos.x, this.pos.z), WATER_Y);

    this.syncAngles();
    this.spinProps(dt, wing ? 20 + this.throttle * 160 : 15 + this.throttle * 120);
    this.syncMesh();
    return event;
  }

  // Aile volante (modèle arcade) : le manche commande l'inclinaison latérale et la pente, l'aile revient
  // à plat quand on lâche ; le virage découle de l'inclinaison ; gaz persistants (Espace / Maj).
  wingPhysics(dt, inp) {
    const c = this.cfg;
    if (this.state === 'flying' && this.mode === 'acro') {
      if (inp.mdx) this.q.multiply(_q.setFromAxisAngle(_up.set(0, 1, 0), -inp.mdx * 0.002));
      const n = Math.max(1, Math.ceil(dt / STEP)), h = dt / n;
      for (let k = 0; k < n; k++) this.wingAcro(h, inp);
    } else if (this.state === 'flying') {
      this.thr = clamp(this.thr + inp.up * dt * 0.7, 0, 1);
      // décrochage sous la vitesse minimale : le nez tombe, une aile s'enfonce, les commandes deviennent molles
      // une fois décrochée, l'aile ne raccroche qu'après avoir repris de la vitesse (nez bas)
      if (this.air < c.stall && !this.stalled) { this.stallLatch = true; this.dropDir = Math.random() < 0.5 ? -1 : 1; }
      else if (this.air > c.stall * 1.3) this.stallLatch = false;
      const st = this.stallLatch ? Math.max(0.6, clamp((c.stall * 1.3 - this.air) / (c.stall * 0.5), 0, 1)) : 0;
      this.stalled = st;
      const ctl = 1 - 0.7 * st;
      const bankT = clamp(inp.right * 1.05 * ctl + this.bias.z * 0.1 + st * this.dropDir * 0.9, -1.1, 1.1);
      let climbT = -inp.forward * 0.6 * ctl;
      if (this.launchT > 0) { this.launchT -= dt; climbT = Math.max(climbT, 0.3); } // montée initiale après le lancer
      if (st > 0) climbT = Math.min(climbT, -0.25 - 0.8 * st); // le nez tombe
      this.bank += (bankT - this.bank) * Math.min(1, dt * 3.5);
      this.climbA += (climbT - this.climbA) * Math.min(1, dt * (2.5 + st * 2));
      this.heading += (-(G * Math.tan(this.bank)) / Math.max(8, this.air) - inp.yaw * 0.5) * dt - inp.mdx * 0.002;
      // vitesse air : poussée, traînée, gravité le long de la trajectoire
      const acc = this.thr * this.propThrust(this.air) - c.drag * this.air * this.air * (1 + Math.abs(this.bank) * 0.35) - (this.empty ? DEAD_PROP : 0) - G * Math.sin(this.climbA);
      this.air = Math.max(0, this.air + acc * dt);
      const t = this.time, gust = 0.015 * (1 + this.shake * 4);
      const yaw = this.heading + Math.sin(t * 1.7) * gust, pitch = this.climbA + Math.sin(t * 2.3 + 1) * gust;
      this.q.setFromEuler(_e.set(pitch, yaw, -this.bank + Math.sin(t * 3.1) * gust * 2));
      const dir = _v.set(0, 0, -1).applyQuaternion(_q.setFromEuler(_e.set(this.climbA, this.heading, 0)));
      const sink = this.air < c.stall ? (c.stall - this.air) * 1.4 : 0;
      this.vel.copy(dir).multiplyScalar(this.air).addScaledVector(weather.wind, gustAt(t)); // l'air l'emporte avec lui
      this.vel.y -= sink;
    } else {
      // chute : plus de portance, l'aile part en vrille
      this.vel.y -= G * dt;
      this.vel.multiplyScalar(1 - 0.15 * dt);
      const wl = this.w.length() + 2;
      this.q.multiply(_q.setFromAxisAngle(_a.set(0.3, 1, 0.6).normalize(), wl * dt)).normalize();
      this.thr = 0;
    }
  }

  // poussée de l'hélice (accélération, m/s²) : maximale à l'arrêt, nulle quand l'air arrive à la vitesse du pas
  propThrust(v) {
    if (this.empty) return 0;
    return this.cfg.thrust * this.thrustK * clamp(1 - v / this.cfg.propV, 0, 1);
  }

  // Aile volante en mode manuel (ACRO) : modèle aérodynamique. Le manche commande les vitesses de roulis et de
  // tangage (élevons) et rien ne ramène l'aile à plat : loopings, tonneaux et vol sur le dos sont possibles.
  // Portance perpendiculaire à la trajectoire (incidence, décrochage), traînée induite, poussée, gravité ;
  // l'aile s'aligne d'elle-même sur sa trajectoire (stabilité de girouette) ; gouvernes molles à basse vitesse.
  wingAcro(h, inp) {
    const c = this.cfg;
    this.thr = clamp(this.thr + inp.up * h * 0.7, 0, 1);
    const rel = this.vel.clone().addScaledVector(weather.wind, -gustAt(this.time)); // vitesse par rapport à l'air
    const V = rel.length();
    const vb = _v.copy(rel).applyQuaternion(_q.copy(this.q).invert()); // vitesse dans le repère de l'aile
    const alpha = V > 1 ? Math.atan2(-vb.y, -vb.z) : 0;                       // incidence
    const beta = V > 1 ? Math.atan2(vb.x, -vb.z) : 0;                         // dérapage
    // vitesses de rotation demandées (rad/s, repère de l'aile : x tangage, y lacet, z roulis)
    // décrochage : incidence au-delà de l'angle critique, ou vitesse trop faible pour porter l'aile
    const st = Math.max(clamp((Math.abs(alpha) - 0.2) / 0.12, 0, 1), clamp((c.stall * 0.9 - V) / (c.stall * 0.4), 0, 1));
    if (st > 0.2 && this.stalled <= 0.2) this.dropDir = Math.random() < 0.5 ? -1 : 1;
    this.stalled = st;
    // gouvernes : efficacité proportionnelle à la vitesse, presque nulle aile décrochée ;
    // stabilité de girouette : le nez revient dans le vent relatif, même lentement (centre de gravité en avant)
    const auth = clamp(V / 22, 0.1, 1.15) * (1 - 0.75 * st);
    const vane = clamp(V / 22, 0.6, 1.15);
    const t = this.time, gust = 0.25 * (1 + this.shake * 4);
    const wT = _a.set(
      -inp.forward * WING_PITCH_RATE * auth - alpha * 1.5 * vane + Math.sin(t * 2.3 + 1) * gust,
      -inp.yaw * 0.8 * auth - beta * 3 * vane,
      -inp.right * WING_ROLL_RATE * auth + Math.sin(t * 3.1) * gust * 2 + st * this.dropDir * 2.8, // une aile tombe
    );
    wT.add(this.bias.clone().multiplyScalar(0.3));
    this.w.lerp(wT, 1 - Math.exp(-h / 0.08));
    const wl = this.w.length();
    if (wl > 1e-6) this.q.multiply(_q.setFromAxisAngle(_up.copy(this.w).divideScalar(wl), wl * h)).normalize();
    // forces (en accélérations)
    let CL = 0.12 + 4.5 * alpha;                                            // coefficient de portance
    if (alpha > 0.2) CL = Math.max(0.25, 1.02 - (alpha - 0.2) * 5);         // décrochage : la portance s'effondre
    else if (alpha < -0.22) CL = Math.min(-0.2, -0.87 - (alpha + 0.22) * 5);
    const KL = G / (1.02 * c.stall * c.stall);                              // 1 g de portance au décrochage
    const fwd = _up.set(0, 0, -1).applyQuaternion(this.q);
    const acc = new THREE.Vector3(0, -G, 0).addScaledVector(fwd, this.thr * this.propThrust(-vb.z));
    if (V > 0.5) {
      const vDir = rel.clone().divideScalar(V);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.q);
      const liftDir = new THREE.Vector3().crossVectors(right, vDir).normalize();
      acc.addScaledVector(liftDir, KL * CL * V * V);
      acc.addScaledVector(right, -KL * 0.4 * beta * V * V);                  // dérapage
      const deep = Math.abs(alpha) > 0.2 ? Math.min(1, Math.abs(alpha) - 0.2) * 4 : 0; // traînée de l'aile décrochée
      acc.addScaledVector(vDir, -c.drag * V * V * (1 + 0.8 * CL * CL + deep) - (this.empty ? DEAD_PROP : 0));
    }
    this.vel.addScaledVector(acc, h);
    this.air = V;
  }

  // un pas de physique du multicoptère : contrôleur de vol, moteurs, forces
  physics(h, inp, alt) {
    const c = this.cfg;
    const up = _up.set(0, 1, 0).applyQuaternion(this.q);
    const wT = _v;
    let tCmd = 0;

    if (this.state === 'flying') {
      if (this.mode === 'stab') {
        const len = Math.hypot(inp.forward, inp.right), nrm = len > 1 ? 1 / len : 1;
        this.heading -= inp.yaw * 2.0 * h;
        let pitchT = -inp.forward * nrm * this.maxTilt, rollT = -inp.right * nrm * this.maxTilt;
        if (len < 0.05 && this.trans === 0) {
          const vx = this.vel.x, vz = this.vel.z, sh = Math.sin(this.heading), ch = Math.cos(this.heading);
          const k = HOLD.gain / G * clamp((HOLD.high - alt) / (HOLD.high - HOLD.low), 0, 1)
            * clamp((HOLD.fast - Math.hypot(vx, vz)) / (HOLD.fast - HOLD.slow), 0, 1);
          // vitesse à annuler, augmentée de la poussée du vent : sans cela, il dériverait encore par vent fort
          const wx = weather.wind.x, wz = weather.wind.z, push = (DRAG_LIN + c.dragQ * Math.hypot(wx, wz)) / HOLD.gain;
          const ex = vx + wx * push, ez = vz + wz * push;
          pitchT += clamp((-ex * sh - ez * ch) * k, -HOLD.tilt, HOLD.tilt); // dérive vers l'avant : nez levé
          rollT += clamp((ex * ch - ez * sh) * k, -HOLD.tilt, HOLD.tilt);   // dérive vers la droite : penché à gauche
        }
        _q2.setFromEuler(_e.set(pitchT, this.heading, rollT));
        _q.copy(this.q).invert().multiply(_q2);
        if (_q.w < 0) { _q.x = -_q.x; _q.y = -_q.y; _q.z = -_q.z; _q.w = -_q.w; }
        const sinHalf = Math.hypot(_q.x, _q.y, _q.z);
        const ang = 2 * Math.atan2(sinHalf, _q.w);
        if (sinHalf > 1e-6) wT.set(_q.x, _q.y, _q.z).multiplyScalar((ang / sinHalf) * c.kp); else wT.set(0, 0, 0);
        if (wT.length() > 9) wT.setLength(9);
        let vzT = inp.up >= 0 ? inp.up * c.climb : inp.up * c.descent;
        if (this.empty) vzT = Math.min(vzT, -EMPTY_SINK);
        vzT = Math.max(vzT, -(1.2 + Math.max(0, alt - 0.5) * 1.1));
        const az = G + 3.5 * (vzT - this.vel.y);
        tCmd = clamp((c.mass * az) / Math.max(0.35, up.y), 0, this.tmax * this.thrustK);
      } else {
        wT.set(-inp.forward * ACRO_RATE, -inp.yaw * ACRO_YAW, -inp.right * ACRO_RATE);
        tCmd = this.acroThrottle(inp.up) * this.tmax * this.thrustK;
      }
      const t = this.time, gust = (0.6 + this.vel.length() * 0.05) * (1 + this.shake * 3) * (c.mass > 5 ? 0.5 : 1);
      this.w.x += (Math.sin(t * 11.3) + Math.sin(t * 17.9 + 1.3)) * gust * h + this.bias.x * h;
      this.w.y += this.bias.y * h;
      this.w.z += (Math.sin(t * 13.7 + 2.1) + Math.sin(t * 7.1)) * gust * h + this.bias.z * h;
    } else {
      wT.copy(this.w).multiplyScalar(0.995);
    }

    _a.subVectors(wT, this.w).divideScalar(RATE_TAU);
    if (_a.length() > c.angAcc) _a.setLength(c.angAcc);
    this.w.addScaledVector(_a, h);
    const wl = this.w.length();
    if (wl > 1e-6) this.q.multiply(_q.setFromAxisAngle(_a.copy(this.w).divideScalar(wl), wl * h)).normalize();

    this.thrust += (tCmd - this.thrust) * (1 - Math.exp(-h / MOTOR_TAU));
    const ge = alt < 1.2 ? 1 + 0.12 * (1 - alt / 1.2) : 1;

    up.set(0, 1, 0).applyQuaternion(this.q);
    _a.copy(this.vel).addScaledVector(weather.wind, -gustAt(this.time));
    const air = _a.length();
    const acc = up.multiplyScalar((this.thrust * ge) / c.mass);
    acc.y -= G;
    acc.addScaledVector(_a, -(DRAG_LIN + c.dragQ * air));
    this.vel.addScaledVector(acc, h);
  }

  // weapon : munition qui explose (drone kamikaze), null pour un largueur qui s'écrase
  crash(water, obstacle = null) {
    const pos = this.pos.clone();
    this.destroy();
    return { type: 'crash', water, pos, obstacle, shot: this.shotDown, weapon: this.kamikaze ? this.cfg.weapon : null };
  }

  detonate() {
    if (!this.kamikaze || (this.state !== 'flying' && this.state !== 'falling')) return null;
    return this.crash(false);
  }

  // hélices : pales nettes à bas régime, disque flou quand elles tournent vite
  spinProps(dt, speed) {
    const blur = Math.min(1, Math.max(0, (speed - 25) / 45));
    this.props.forEach((p, i) => {
      const u = p.userData;
      // VTOL : l'hélice propulsive tourne en croisière, les rotors de sustentation en vol stationnaire
      const on = this.cfg.kind !== 'vtol' || (u.pusher ? this.cruise || this.trans > 0 : !this.cruise);
      (u.blades ?? p).rotation.y += (on ? speed * dt : 0) * (i % 2 === 0 ? 1 : -1);
      if (u.disc) {
        u.disc.material.opacity = on ? 0.04 + blur * 0.16 : 0;
        u.blades.visible = !on || blur < 0.85;
      }
    });
  }

  syncMesh() {
    this.root.position.copy(this.pos);
    this.model.quaternion.copy(this.q);
  }
}
