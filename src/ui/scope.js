// Lunette du drone tireur : zoom, visée, réticule, télémètre. Le canon suit le cap du drone et se règle en hauteur ; il oscille
// avec la visée, la balle part donc là où pointe le réticule. Le point d'impact n'est jamais indiqué. Règles : ballistics.js.
import * as THREE from 'three';
import { GUN, MARKS, shotAt, sway } from '../combat/ballistics.js';
import { fovAt } from '../missions/manhunt.js';
import { weather } from '../world/weather.js';
import { station } from '../drones/station.js';

const MAX = 20;            // grossissement
const LEAN = 0.2;          // part de l'inclinaison du drone laissée visible
const RANGE = 400;         // m : portée du télémètre
const TICKS = [-20, -15, -10, -5, 5, 10, 15, 20]; // graduations latérales (mrad)
const DROPS = MARKS.map((d) => ({ d, a: Math.atan2(shotAt(d).drop, d) }));

export class Scope {
  constructor({ drone, colliders, terrain, people }) {
    Object.assign(this, { drone, colliders, terrain, people }); // people(p) : quelqu'un au point p ?
    this.el = document.getElementById('scope');
    this.canvas = this.el.querySelector('canvas');
    this.info = this.el.querySelector('p');
    this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.dir = new THREE.Vector3(); this.p = new THREE.Vector3();
    this.reset();
  }

  reset() { this.zoom = 1; this.want = 1; this.pitch = -0.1; this.cool = 0; this.kick = 0; this.hold = null; this.range = null; this.scan = 0; }
  get able() { return !!this.drone.cfg.gun; }
  get active() { return this.able && this.want > 1.01; }

  // vue FPV : la molette zoome, la souris vise d'autant plus finement que l'on grossit. Modifie inp
  control(dt, inp) {
    if (inp.wheel) {
      this.want = Math.min(MAX, Math.max(1, this.want * 1.25 ** -inp.wheel));
      if (this.want < 1.1) this.want = 1;
      inp.wheel = 0;
    }
    this.zoom += (this.want - this.zoom) * (1 - Math.exp(-9 * dt));
    if (Math.abs(this.want - this.zoom) < 0.005 * this.want) this.zoom = this.want;
    const fine = 1 / this.zoom ** 0.85;
    this.pitch -= inp.mdy * 0.0024 * fine;
    inp.mdx *= fine; inp.yaw *= fine;
    if (!this.active) { this.hold = null; return; }
    if (inp.pad) { // manette : le manche droit vise, le drone tient sa position
      this.pitch += inp.forward * dt * 1.1 * fine; inp.yaw += inp.right * 0.55 * fine;
      inp.right = inp.forward = 0;
    }
    this.hold = station(this.drone, inp, this.hold);
  }

  // à chaque image, même hors de la vue FPV : le canon garde sa position
  update(dt) {
    this.cool = Math.max(0, this.cool - dt);
    this.kick *= Math.exp(-4 * dt);
    this.pitch = Math.min(GUN.up, Math.max(GUN.down, this.pitch));
    const d = this.drone, [y, p] = sway(d.time, { speed: d.speed, wind: Math.hypot(weather.wind.x, weather.wind.z), shake: d.shake });
    this.q.setFromEuler(this.e.set(this.pitch + p + this.kick + d.pitch * LEAN, d.yaw + y, d.roll * LEAN, 'YXZ'));
  }

  look(camera) {
    camera.quaternion.copy(this.q);
    const fov = fovAt(this.zoom);
    if (Math.abs(camera.fov - fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  // position de la bouche (celle de la caméra, pour que le réticule soit juste) et direction du canon
  muzzle() {
    const d = this.drone, dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.q);
    return { dir, pos: new THREE.Vector3().fromArray(d.cfg.fpv).applyQuaternion(d.q).add(d.pos).addScaledVector(dir, 0.5) };
  }
  fired() { this.cool = GUN.cycle; this.kick = 0.02; }

  // distance du premier obstacle dans l'axe, ou null au-delà de la portée
  measure() {
    const { pos, dir } = this.muzzle();
    for (let s = 1; s < RANGE; s += 0.4) {
      const p = this.p.copy(pos).addScaledVector(dir, s);
      if (p.y <= this.terrain(p.x, p.z) || this.colliders.hit(p.x, p.y, p.z, 0.05) || this.people(p)) return s + 0.5;
    }
    return null;
  }

  draw(dt, on, fire) {
    const show = on && this.able;
    this.el.classList.toggle('hidden', !show);
    document.body.classList.toggle('scoped', show && this.active);
    if (!show) return;
    this.scan -= dt;
    if (this.scan <= 0) { this.scan = 0.15; this.range = this.measure(); }
    const { bombs, cfg } = this.drone;
    this.info.textContent = `×${this.zoom < 9.95 ? this.zoom.toFixed(1).replace('.', ',') : Math.round(this.zoom)} · DIST. ${this.range === null ? '—' : `${Math.round(this.range)} m`} · `
      + (!bombs ? 'VIDE — retour à la base' : this.cool > 0 ? 'réarmement…' : `${bombs}/${cfg.bombs} · ${fire} : tirer`);
    this.reticle();
  }

  reticle() {
    const W = innerWidth, H = innerHeight, c = this.canvas;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d'), x = W / 2, y = H / 2;
    g.clearRect(0, 0, W, H);
    if (!this.active) return;
    const R = Math.min(W, H) * 0.47, px = (a) => (Math.tan(a) * H) / 2 / Math.tan((fovAt(this.zoom) * Math.PI) / 360);
    g.fillStyle = 'rgba(0,0,0,.82)';
    g.beginPath(); g.rect(0, 0, W, H); g.moveTo(x + R, y); g.arc(x, y, R, 0, Math.PI * 2); g.fill('evenodd');
    const line = (a, b, d, e, w = 1.4) => { for (const [s, k] of [['rgba(255,255,255,.35)', w + 1.6], ['#101410', w]]) { g.strokeStyle = s; g.lineWidth = k; g.beginPath(); g.moveTo(a, b); g.lineTo(d, e); g.stroke(); } };
    for (const s of [-1, 1]) { line(x + s * R, y, x + s * R * 0.55, y, 4); line(x + s * R * 0.55, y, x + s * 6, y); }
    line(x, y - R, x, y - 6); line(x, y + 6, x, y + R * 0.75); line(x, y + R * 0.75, x, y + R, 4);
    if (px(0.005) > 9) for (const m of TICKS) { const o = px(m * 1e-3); if (Math.abs(o) < R * 0.55) line(x + o, y - 5, x + o, y + 5); }
    g.font = '700 12px ui-monospace, monospace'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.55)'; g.fillStyle = '#101410';
    let last = 0;
    for (const { d, a } of DROPS) {
      const o = px(a), w = 34 - d / 10;
      if (o - last < 9 || o > R * 0.75) continue; // trop serrés à ce grossissement
      last = o;
      line(x - w, y + o, x + w, y + o);
      g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.55)'; g.strokeText(d, x + w + 6, y + o); g.fillText(d, x + w + 6, y + o);
    }
    g.fillStyle = '#ff3b2a'; g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fill();
  }
}
