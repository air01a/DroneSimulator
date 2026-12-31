// Habitants et voitures du bourg : chargement, et squelette pour les personnages. Les modèles téléchargés sont figés (bras
// écartés) : ils reçoivent le squelette du soldat, ajusté à leur morphologie ; leurs postures et leur foulée sont calculées (stride.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CAR } from './townPlan.js';
import { dress } from './garments.js';
import { PEOPLE } from '../missions/manhunt.js';
import { gaitAt, strideAt } from './stride.js';

const DIR = new URL('../../assets/models/', import.meta.url).href;
const HEIGHT = 1.78; // taille du soldat, donc du squelette (m)
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const bone = (n) => `mixamorig${n}`;

// maillages d'un nœud, fusionnés par matériau : [{ geometry, material }], dans le repère du fichier
function parts(node) {
  const by = new Map();
  node.updateWorldMatrix(true, true);
  node.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g = g.applyMatrix4(o.matrixWorld);
    if (!by.has(o.material)) by.set(o.material, []);
    by.get(o.material).push(g);
  });
  return [...by].map(([material, list]) => ({ geometry: list.length > 1 ? mergeGeometries(list) : list[0], material }));
}
const boxOf = (list) => list.reduce((b, p) => { p.geometry.computeBoundingBox(); return b.union(p.geometry.boundingBox); }, new THREE.Box3());

export async function loadPeople(soldier) {
  const loader = new GLTFLoader();
  const [people, cars] = await Promise.all(['citizens', 'cars'].map((n) => loader.loadAsync(`${DIR}${n}.glb`)));
  const find = (root, re) => { const out = []; root.traverse((o) => { if (re.test(o.name) && !out.some((p) => { let q = o; while ((q = q.parent)) if (q === p) return true; return false; })) out.push(o); }); return out.sort((a, b) => (a.name < b.name ? -1 : 1)); };
  const rest = restPose(soldier);
  return {
    people: find(people.scene, /^Citizen_00amza_\d+/).map((n, i) => rig(n, rest, PEOPLE[i].wear)),
    cars: find(cars.scene, /^zhiguli_/).map(bakeCar),
  };
}

// voiture : avant vers +x, roues au sol, dimensions du plan
function bakeCar(node) {
  const list = parts(node), b = boxOf(list), c = b.getCenter(V()), k = CAR.l / (b.max.z - b.min.z);
  const object = new THREE.Group();
  for (const { geometry, material } of list) {
    geometry.translate(-c.x, -b.min.y, -c.z).rotateY(Math.PI / 2).scale(k, k, k);
    material.envMapIntensity = 0.9;
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = m.receiveShadow = true;
    object.add(m);
  }
  return object;
}

// ---------------------------------------------------------------- Squelette

// pose de référence du soldat (bras en croix) : position, orientation, échelle de chaque os dans le monde
function restPose(soldier) {
  const o = cloneSkinned(soldier.object);
  o.updateMatrixWorld(true);
  const rest = {};
  o.traverse((b) => {
    if (!b.isBone) return;
    const p = V(), q = new THREE.Quaternion(), s = V();
    b.matrixWorld.decompose(p, q, s);
    rest[b.name] = { p, q, s };
  });
  return { soldier, rest };
}

// distance d'un point à un segment
const _ab = V(), _ap = V();
function segDist(p, a, b) {
  _ab.subVectors(b, a); _ap.subVectors(p, a);
  const t = Math.min(1, Math.max(0, _ap.dot(_ab) / (_ab.lengthSq() || 1)));
  return _ap.addScaledVector(_ab, -t).length();
}

function rig(node, { soldier, rest }, wear) {
  const list = parts(node), b = boxOf(list), H = b.max.y - b.min.y, k = HEIGHT / H;
  // repère du jeu : pieds au sol, centré, avant vers -z, à la taille du squelette
  const cx = (b.max.x + b.min.x) / 2;
  const chest = [];
  for (const { geometry: g } of list) for (let i = 0; i < g.attributes.position.count; i++) {
    const y = (g.attributes.position.getY(i) - b.min.y) * k;
    if (y > 1 && y < 1.3 && Math.abs(g.attributes.position.getX(i) - cx) * k < 0.12) chest.push(g.attributes.position.getZ(i));
  }
  const cz = chest.length ? (Math.min(...chest) + Math.max(...chest)) / 2 : (b.max.z + b.min.z) / 2;
  const spineZ = rest[bone('Spine2')].p.z;
  const pts = [];
  for (const { geometry: g } of list) {
    g.translate(-cx, -b.min.y, -cz).rotateY(Math.PI).scale(k, k, k).translate(0, 0, spineZ);
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) pts.push(V(a.getX(i), a.getY(i), a.getZ(i)));
  }
  // articulations : tronc et tête comme le soldat ; bras et jambes mesurés sur le modèle
  const J = Object.fromEntries(Object.entries(rest).map(([n, r]) => [n, r.p.clone()]));
  const dirs = {}; // os → [direction au repos, direction sur le modèle]
  const limb = (n, a0, b0, a1, b1) => { dirs[n] = [b0.clone().sub(a0).normalize(), b1.clone().sub(a1).normalize()]; };
  for (const side of ['Left', 'Right']) {
    const n = (s) => bone(side + s), sx = Math.sign(rest[n('Arm')].p.x);
    const tip = pts.reduce((m, p) => (p.x * sx > m.x * sx ? p : m)).clone();
    const S = rest[n('Arm')].p.clone(); S.x *= 0.94; S.y -= 0.015;
    J[n('Arm')] = S;
    J[n('ForeArm')] = S.clone().lerp(tip, 0.46);
    J[n('Hand')] = S.clone().lerp(tip, 0.79);
    limb(n('Arm'), rest[n('Arm')].p, rest[n('ForeArm')].p, S, tip);
    limb(n('ForeArm'), rest[n('ForeArm')].p, rest[n('Hand')].p, S, tip);
    limb(n('Hand'), rest[n('ForeArm')].p, rest[n('Hand')].p, S, tip);
    J[`${side}Tip`] = tip;
    const foot = pts.filter((p) => p.y < 0.12 && p.x * sx > 0), z0 = Math.max(...foot.map((p) => p.z)), z1 = Math.min(...foot.map((p) => p.z));
    const ankle = V(foot.reduce((a, p) => a + p.x, 0) / foot.length, rest[n('Foot')].p.y, z0 + (z1 - z0) * 0.27);
    const hip = rest[n('UpLeg')].p.clone(), knee = hip.clone().lerp(ankle, (rest[n('UpLeg')].p.y - rest[n('Leg')].p.y) / (hip.y - ankle.y));
    J[n('Leg')] = knee; J[n('Foot')] = ankle;
    J[n('ToeBase')] = V(ankle.x, rest[n('ToeBase')].p.y, z0 + (z1 - z0) * 0.7);
    J[`${side}Toe`] = V(ankle.x, 0.03, z1);
    limb(n('UpLeg'), rest[n('UpLeg')].p, rest[n('Leg')].p, hip, knee);
    limb(n('Leg'), rest[n('Leg')].p, rest[n('Foot')].p, knee, ankle);
  }
  if (wear) list.push(...dress(wear, pts, (n) => J[bone(n)]));
  // capsules : os, extrémités, rayon ; une distance de 1 est à la surface du membre
  const top = V(0, HEIGHT, J[bone('Head')].z), caps = [
    ['Hips', V(-0.05, J[bone('Hips')].y - 0.03, spineZ), V(0.05, J[bone('Hips')].y - 0.03, spineZ), 0.15],
    ['Spine', J[bone('Spine')], J[bone('Spine1')], 0.15], ['Spine1', J[bone('Spine1')], J[bone('Spine2')], 0.16],
    ['Spine2', J[bone('Spine2')], J[bone('Neck')], 0.17], ['Neck', J[bone('Neck')], J[bone('Head')], 0.075], ['Head', J[bone('Head')], top, 0.12],
  ].map(([n, a, z, r]) => ({ n: bone(n), a, z, r, side: 0 }));
  for (const side of ['Left', 'Right']) {
    const n = (s) => J[bone(side + s)], sx = Math.sign(n('Arm').x);
    for (const [s, a, z, r] of [['Arm', n('Arm').clone().lerp(n('ForeArm'), 0.14), n('ForeArm'), 0.06], ['ForeArm', n('ForeArm'), n('Hand'), 0.05], ['Hand', n('Hand'), J[`${side}Tip`], 0.05],
      ['UpLeg', n('UpLeg').clone().lerp(n('Leg'), 0.12), n('Leg'), 0.095], ['Leg', n('Leg'), n('Foot'), 0.065], ['Foot', n('Foot'), n('ToeBase'), 0.05], ['ToeBase', n('ToeBase'), J[`${side}Toe`], 0.045]]) {
      caps.push({ n: bone(side + s), a, z, r, side: sx, arm: /Arm|Hand/.test(s) });
    }
  }
  const names = [];
  cloneSkinned(soldier.object).traverse((o) => { if (o.isBone) names.push(o.name); });
  const p = V();
  for (const { geometry: g } of list) {
    const a = g.attributes.position, idx = new Uint16Array(a.count * 4), w = new Float32Array(a.count * 4);
    for (let i = 0; i < a.count; i++) {
      p.fromBufferAttribute(a, i);
      const best = [];
      for (const c of caps) {
        if (c.arm && p.x * c.side < 0.05) continue;                                             // pas le bras de l'autre côté
        if (c.side && !c.arm && (p.y > J[bone('Hips')].y || (p.y < 0.45 && p.x * c.side < 0))) continue; // jambes : sous les hanches, sans se mélanger
        const d = segDist(p, c.a, c.z) / c.r;
        best.push([names.indexOf(c.n), 1 / (Math.max(0.35, d) ** 5)]);
      }
      best.sort((x, y) => y[1] - x[1]);
      const sum = best.slice(0, 4).reduce((s, x) => s + x[1], 0);
      best.slice(0, 4).forEach(([n, q], j) => { idx[i * 4 + j] = n; w[i * 4 + j] = q / sum; });
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
  }
  // pose de liaison : l'os au repos, tourné pour s'aligner sur le membre du modèle
  const bind = {}, axes = {}; // orientation des os et direction des membres sur le modèle
  const inverses = names.map((n) => {
    const { q, s } = rest[n], Q = q.clone();
    if (dirs[n]) Q.premultiply(new THREE.Quaternion().setFromUnitVectors(...dirs[n]));
    bind[n] = Q;
    if (dirs[n]) axes[n] = dirs[n][1];
    return new THREE.Matrix4().compose(J[n], Q, s).invert();
  });
  for (const { material } of list) { material.envMapIntensity = 0.9; material.side = THREE.DoubleSide; }
  return { list, names, inverses, scale: H / HEIGHT, height: H, soldier, bind, axes, rest };
}

// Personnage prêt à animer : { object, mixer, actions, body } ; tint : variante de couleur (0 : modèle d'origine)
const TINTS = [null, 0xd8c8b4, 0xb4c4dc, 0xc4d4b8, 0x9c9c9c];
export function makePerson(model, tint = 0) {
  const object = cloneSkinned(model.soldier.object), bones = {}, all = [];
  let old = null;
  object.traverse((o) => { if (o.isBone) { bones[o.name.replace('mixamorig', '')] = o; all.push(o); } if (o.isSkinnedMesh) old = o; });
  old.removeFromParent();
  const skeleton = new THREE.Skeleton(model.names.map((n) => all.find((b) => b.name === n)), model.inverses);
  for (const { geometry, material } of model.list) {
    const clothed = geometry.boundingBox === null || geometry.boundingBox.min.y < 0.5;
    const mat = material.clone();
    if (tint && clothed) mat.color.multiply(new THREE.Color(TINTS[1 + ((tint - 1) % (TINTS.length - 1))]));
    const m = new THREE.SkinnedMesh(geometry, mat);
    m.bind(skeleton, new THREE.Matrix4());
    m.boundingSphere = new THREE.Sphere(V(0, 0.9, 0), 1.6);
    m.castShadow = m.receiveShadow = true;
    object.add(m);
  }
  object.scale.setScalar(model.scale);
  const body = new Body(object, bones, model), mixer = new THREE.AnimationMixer(object);
  body.stand();
  const death = mixer.clipAction(model.soldier.clips.death); // seule animation reprise du soldat
  death.setLoop(THREE.LoopOnce, 1);
  death.clampWhenFinished = true;
  return { object, mixer, actions: { death }, body };
}

// ---------------------------------------------------------------- Postures

const X = V(1, 0, 0), Y = V(0, 1, 0), FWD = V(0, 0, -1), SIDES = ['Left', 'Right'];
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v1 = V(), v2 = V(), v3 = V(), v4 = V();

// Pose des os calculée (debout, marche, course, assis), à partir de la posture du modèle : rien ne vient du soldat, dont les
// animations sont celles d'un homme accroupi derrière son arme. Repère : celui du personnage, avant vers -z, taille HEIGHT.
class Body {
  constructor(object, bones, model) {
    const { rest, bind, axes } = model;
    this.phase = Math.random(); this.time = Math.random() * 20;
    this.bones = bones; this.axes = axes; this.scale = model.scale;
    const at = (n) => rest[bone(n)].p;
    this.hips = at('Hips').clone();
    // du plus proche du bassin au plus éloigné : os, parent, orientation fixe par rapport au parent, orientation dans le personnage
    this.list = [];
    const byBone = new Map();
    object.updateMatrixWorld(true);
    const inv = object.matrixWorld.clone().invert();
    const root = bones.Hips.parent, m = inv.multiply(root.matrixWorld);
    this.toRoot = m.clone().invert();
    const rootQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m));
    object.traverse((o) => {
      if (!o.isBone) return;
      const n = o.name.replace('mixamorig', ''), parent = byBone.get(o.parent) ?? { q: rootQ };
      const e = { n, o, parent, q: bind[o.name].clone(), base: bind[o.name].clone() };
      e.local = parent.base ? parent.base.clone().invert().multiply(e.base) : null;
      byBone.set(o, e); this.list.push(e); this[n] = e;
    });
    this.set = new Set();
    this.leg = SIDES.map((s) => ({
      s, up: this[`${s}UpLeg`], low: this[`${s}Leg`], foot: this[`${s}Foot`], toe: this[`${s}ToeBase`],
      hip: at(`${s}UpLeg`).clone().sub(this.hips), l1: at(`${s}UpLeg`).distanceTo(at(`${s}Leg`)), l2: at(`${s}Leg`).distanceTo(at(`${s}Foot`)), x: at(`${s}Foot`).x,
    }));
  }

  // oriente un os (repère du personnage)
  put(e, q) { e.q.copy(q); this.set.add(e); }
  // aligne un membre sur la direction d, sans vrille
  aim(e, d) { this.put(e, q1.setFromUnitVectors(this.axes[bone(e.n)], d).multiply(e.base)); }

  // jambe : la cheville va en (x, y, z), le genou plie vers l'avant
  reach(leg, hip, x, y, z, pitch, toe) {
    const D = v1.set(x, y, z).sub(hip), d = Math.min(D.length(), (leg.l1 + leg.l2) * 0.9995);
    D.normalize();
    const c = Math.min(1, (leg.l1 ** 2 + d * d - leg.l2 ** 2) / (2 * leg.l1 * d));
    const f = v2.copy(FWD).addScaledVector(D, -FWD.dot(D)).normalize();
    const thigh = v3.copy(D).multiplyScalar(c).addScaledVector(f, Math.sqrt(1 - c * c));
    const shin = v4.copy(D).multiplyScalar(d).addScaledVector(thigh, -leg.l1).normalize();
    this.aim(leg.up, thigh); this.aim(leg.low, shin);
    this.put(leg.foot, q1.setFromAxisAngle(X, pitch).multiply(leg.foot.base));
    this.put(leg.toe, q1.setFromAxisAngle(X, pitch + toe).multiply(leg.toe.base));
  }

  // bras : swing (vers l'avant) à l'épaule, elbow au coude, out : écart du corps
  arm(i, swing, elbow, out = 0.13) {
    const s = SIDES[i], sx = i ? 1 : -1;
    const hang = (e, o, a) => { v1.set(sx * o, -1, 0).normalize(); q2.setFromAxisAngle(X, a); this.aim(e, v1); e.q.premultiply(q2); };
    hang(this[`${s}Arm`], out, swing); hang(this[`${s}ForeArm`], out * 0.3, swing + elbow); hang(this[`${s}Hand`], out * 0.1, swing + elbow);
  }

  trunk(pelvis, chest, lean, up = 0) {
    this.put(this.Hips, q1.setFromAxisAngle(Y, pelvis).multiply(q2.setFromAxisAngle(X, lean * 0.3)).multiply(this.Hips.base));
    this.put(this.Spine, q1.setFromAxisAngle(Y, chest * 0.4).multiply(q2.setFromAxisAngle(X, lean * 0.7)).multiply(this.Spine.base));
    this.put(this.Spine2, q1.setFromAxisAngle(Y, chest).multiply(q2.setFromAxisAngle(X, lean)).multiply(this.Spine2.base));
    this.put(this.Neck, q1.setFromAxisAngle(X, lean * 0.4 + up * 0.45).multiply(this.Neck.base));
    this.put(this.Head, q1.setFromAxisAngle(X, up * 0.9).multiply(this.Head.base));
  }

  // hanches en (x, y, z), puis orientations transmises aux os
  apply(x, y, z) {
    this.bones.Hips.position.set(x, y, z).applyMatrix4(this.toRoot);
    for (const e of this.list) {
      if (!this.set.has(e)) e.q.copy(e.parent.q).multiply(e.local);
      e.o.quaternion.copy(e.parent.q).invert().multiply(e.q);
    }
    this.set.clear();
  }

  // debout, en marche ou en course : speed (m/s), up : regard levé (rad)
  move(dt, speed, up = 0) {
    const g = gaitAt(speed / this.scale);
    this.time += dt; this.phase = (this.phase + (speed / this.scale) * dt / g.length) % 1; // la distance parcourue règle le pas : le pied ne glisse pas
    const s = strideAt(this.phase, g), still = 1 - g.amount, breath = Math.sin(this.time * 1.7) * 0.012 * still, sway = Math.sin(this.time * 0.55) * 0.012 * still;
    const { hips } = this, x = hips.x + s.shift + sway, y = hips.y - s.drop - 0.004 * still;
    this.trunk(s.pelvis, s.chest, s.lean + breath, up);
    q2.setFromAxisAngle(Y, s.pelvis);
    for (let i = 0; i < 2; i++) {
      const leg = this.leg[i], f = s.feet[i], hip = leg.at ??= V();
      hip.copy(leg.hip).applyQuaternion(q2.setFromAxisAngle(Y, s.pelvis)); hip.x += x; hip.y += y; hip.z += hips.z;
      this.reach(leg, hip, leg.x * (1 - 0.3 * g.amount), f.y, hips.z + leg.hip.z + 0.012 - f.a, f.pitch, f.toe);
      this.arm(i, s.arms[i].swing + breath * 2, s.arms[i].elbow, 0.13 + 0.05 * g.run);
    }
    this.apply(x, y, hips.z);
  }
  stand() { this.move(0, 0); }

  // assis : cuisses à l'horizontale, avant-bras vers la table
  sit(k = [0, 0]) {
    const { hips } = this;
    this.trunk(0, 0, -0.04);
    k.forEach((r, i) => {
      const leg = this.leg[i], sx = i ? 1 : -1;
      this.aim(leg.up, v1.set(sx * 0.12, -0.08 + r, -1).normalize());
      this.aim(leg.low, v1.set(0, -1, -0.12 + r).normalize());
      this.put(leg.foot, leg.foot.base);
      this.arm(i, 0.4 + r, 0.95 + r * 2);
    });
    this.apply(hips.x, hips.y, hips.z);
  }
}
