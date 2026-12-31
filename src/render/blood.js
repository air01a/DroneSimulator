// Sang : gerbe de gouttes à l'impact, éclaboussures là où elles retombent, flaque qui s'étend sous le corps. Tout tient dans un
// petit nombre d'instances ; l'état peut être copié (save) et remis (load), ce dont le replay se sert.
import * as THREE from 'three';

const DROPS = 900, STAINS = 600;          // gouttes en l'air ; taches au sol, par forme (les plus anciennes disparaissent)
const POOL = 0, SPLASH = 1, STREAK = 2;   // formes de tache
const R = Math.random, rr = (a, b) => a + (b - a) * R();
const UP = new THREE.Vector3(0, 1, 0);

// une tache : bord irrégulier et gouttelettes autour ; streak : étirée vers le haut de l'image
function stainTexture(kind) {
  const N = 256, cv = document.createElement('canvas'), g = cv.getContext('2d');
  cv.width = cv.height = N;
  const dot = (x, y, r, a = 0.95) => { g.fillStyle = `rgba(${58 + R() * 14},2,3,${a})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const c = N / 2;
  if (kind === POOL) for (let i = 0; i < 46; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * N * 0.27; dot(c + Math.cos(a) * d, c + Math.sin(a) * d, N * rr(0.07, 0.16)); }
  if (kind === SPLASH) {
    for (let i = 0; i < 16; i++) { const a = R() * 6.28, d = R() * N * 0.11; dot(c + Math.cos(a) * d, c + Math.sin(a) * d, N * rr(0.04, 0.09)); }
    for (let i = 0; i < 9; i++) { // jets courts, qui s'affinent
      const a = R() * 6.28, far = N * rr(0.15, 0.27), w = rr(4, 8);
      for (let d = N * 0.08; d < far; d += 1.5) dot(c + Math.cos(a) * d, c + Math.sin(a) * d, w * (1 - d / far) + 0.8);
    }
    for (let i = 0; i < 70; i++) { // gouttelettes détachées, plus fines et plus rares loin du centre
      const a = R() * 6.28, d = N * (0.13 + 0.34 * R() ** 1.4);
      dot(c + Math.cos(a) * d, c + Math.sin(a) * d, rr(0.8, 6.5) * (1.15 - d / (N * 0.5)));
    }
  }
  if (kind === STREAK) for (let i = 0; i < 34; i++) {
    const y = R(), x = c + (R() - 0.5) * N * (0.15 + 0.5 * y), l = rr(6, 34) * (1 - y * 0.5), r = rr(1.5, 8) * (1.1 - y * 0.8);
    for (let k = 0; k < 8; k++) dot(x, N * (0.88 - 0.72 * y) - (l * k) / 8, r * (1 - k / 11));
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3();

export class Blood {
  // ground(x, z) : hauteur du sol visible ; slope(x, z) : hauteur du relief, pour incliner les taches ; hit : obstacle en un point
  constructor(scene, { ground, slope, hit }) {
    Object.assign(this, { ground, slope, hitAt: hit });
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); // haut de l'image vers -z
    this.mats = [POOL, SPLASH, STREAK].map((k) => new THREE.MeshStandardMaterial({
      map: stainTexture(k), transparent: true, depthWrite: false, roughness: 0.5, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
    }));
    const instanced = (geo, mat, n) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.count = 0; m.frustumCulled = false; m.userData.noAO = true;
      scene.add(m);
      return m;
    };
    this.meshes = this.mats.map((mat) => { const m = instanced(plane, mat, STAINS); m.receiveShadow = true; return m; });
    this.air = instanced(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x7c0709, roughness: 0.3 }), DROPS);
    this.stains = [[], [], []];
    this.drops = [];
    this.dirty = false;
  }

  clear() { this.load({ stains: [[], [], []] }); }
  save() { return { stains: this.stains.map((l) => l.map((s) => ({ ...s }))) }; }
  load({ stains }) { this.stains = stains.map((l) => l.map((s) => ({ ...s }))); this.drops = []; this.dirty = true; this.draw(); }

  // personne touchée en p, dans la direction dir ; feet : ses pieds ; force : 1 pour une balle, plus pour une explosion ;
  // torso : os du torse, sous lequel la flaque s'étend une fois le corps à terre
  hit(p, dir, feet, force = 1, torso = null) {
    const side = _x.crossVectors(dir, UP);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize();
    const up = _z.crossVectors(side, dir).normalize(), n = Math.round(150 * force);
    for (let i = 0; i < n; i++) {
      const back = i % 5 === 0;             // une goutte sur cinq repart vers le tireur
      const v = rr(1.2, back ? 2.6 : 7.5) * Math.sqrt(force), cone = back ? 0.9 : rr(0.05, 0.6), a = R() * 6.28;
      const vel = dir.clone().multiplyScalar(back ? -v : v).addScaledVector(side, Math.cos(a) * cone * v).addScaledVector(up, Math.sin(a) * cone * v);
      vel.y += rr(0, 1.8);
      this.drops.push({ p: p.clone(), v: vel, r: 0.005 + 0.017 * R() ** 2.5, t: 0 });
    }
    if (this.drops.length > DROPS) this.drops.splice(0, this.drops.length - DROPS);
    // au sol : traînée derrière la personne, puis flaque sous le corps
    const flat = Math.atan2(dir.x, dir.z), fx = Math.sin(flat), fz = Math.cos(flat);
    for (let i = 0; i < 3; i++) {
      const d = rr(0.7, 2.4), o = rr(-0.35, 0.35);
      this.stain(i ? STREAK : SPLASH, feet.x + fx * d + fz * o, feet.z + fz * d - fx * o, rr(0.6, 1.1) * Math.sqrt(force), { yaw: flat + Math.PI, wait: 0.12 + d * 0.12, grow: 0.12 });
    }
    this.stain(POOL, feet.x, feet.z, rr(1.3, 1.8), { yaw: R() * 6.28, wait: 2.3, grow: 14, torso });
  }

  // tache posée sur le sol ; elle apparaît après `wait` secondes et atteint sa taille en `grow` secondes
  stain(kind, x, z, size, { yaw = 0, wait = 0, grow = 0.1, long = 1, torso = null } = {}) {
    const list = this.stains[kind];
    list.push(this.lay({ x, z, yaw, size, long, t: -wait, grow, torso }));
    if (list.length > STAINS) list.shift();
    this.dirty = true;
  }

  // cale la tache sur le sol : hauteur et pente
  lay(s) {
    const { x, z } = s, e = 0.35, nx = this.slope(x - e, z) - this.slope(x + e, z), nz = this.slope(x, z - e) - this.slope(x, z + e);
    s.y = this.ground(x, z) + 0.02;
    s.q = new THREE.Quaternion().setFromUnitVectors(UP, _v.set(nx, 2 * e, nz).normalize()).multiply(_q.setFromAxisAngle(UP, s.yaw));
    return s;
  }

  update(dt) {
    if (this.drops.length) {
      this.drops = this.drops.filter((d) => {
        d.t += dt; d.v.y -= 9.81 * dt; d.v.multiplyScalar(Math.exp(-0.5 * dt));
        d.p.addScaledVector(d.v, dt);
        if (d.t > 4 || this.hitAt(d.p.x, d.p.y, d.p.z, 0.01)) return false;
        if (d.p.y > this.ground(d.p.x, d.p.z)) return true;
        if (d.r > 0.008) { const flat = Math.hypot(d.v.x, d.v.z); this.stain(SPLASH, d.p.x, d.p.z, d.r * rr(9, 16), { yaw: Math.atan2(-d.v.x, -d.v.z), long: 1 + Math.min(1.2, flat * 0.25) }); }
        return false;
      });
    }
    if (dt > 0) for (const l of this.stains) for (const s of l) {
      if (s.t >= s.grow) continue;
      s.t += dt; this.dirty = true;
      if (s.torso && s.t >= 0) { const p = s.torso.getWorldPosition(_v); s.x = p.x; s.z = p.z; s.torso = null; this.lay(s); }
    }
    this.draw();
  }

  draw() {
    this.drops.forEach((d, i) => {
      const v = d.v.length();
      _q.setFromUnitVectors(UP, _v.copy(d.v).divideScalar(v || 1));
      this.air.setMatrixAt(i, _m.compose(d.p, _q, _s.set(d.r, d.r * (1 + Math.min(4, v * 0.7)), d.r)));
    });
    this.air.count = this.drops.length;
    if (this.air.count) this.air.instanceMatrix.needsUpdate = true;
    if (!this.dirty) return;
    this.dirty = false;
    this.stains.forEach((list, k) => {
      let n = 0;
      for (const s of list) {
        if (s.t < 0) continue;
        const u = Math.min(1, s.t / s.grow), size = s.size * (s.grow > 1 ? 0.18 + 0.82 * Math.sqrt(u) : u);
        if (size < 1e-3) continue;
        this.meshes[k].setMatrixAt(n++, _m.compose(_v.set(s.x, s.y, s.z), s.q, _s.set(size, 1, size * s.long)));
      }
      this.meshes[k].count = n; this.meshes[k].instanceMatrix.needsUpdate = true;
    });
  }
}
