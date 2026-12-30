// Caméra zoom du drone de reconnaissance : nacelle stabilisée, analyse progressive d'une personne, marquage transmis à
// tous les drones. L'analyse décrit ce que l'on voit, jamais si c'est la bonne personne. Règles : manhunt.js.
import * as THREE from 'three';
import { READ, ZOOM, apparent, fovAt, readable } from './manhunt.js';
import { weather } from './weather.js';

const NEED = 0.8;                       // s d'image assez grande pour lire un trait
const V = () => new THREE.Vector3();
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export class Spotter {
  constructor({ crowd, drone, sees }) {
    Object.assign(this, { crowd, drone, sees });
    this.el = document.getElementById('spot');
    this.eye = V(); this.dir = V(); this.q = V(); this.e = new THREE.Euler();
    this.reset(); this.clear();
  }

  // nouveau drone : plus de zoom, le marquage reste
  reset() { this.zoom = 1; this.want = 1; this.yaw = 0; this.pitch = 0; this.locked = false; this.aim = null; this.seen = 0; }
  clear() { this.tag = null; this.up = false; this.cut = false; this.html = ''; this.scan = 0; }

  // marque transmise : seulement tant qu'un drone de reconnaissance vole
  get shown() { return this.up ? this.tag : null; }
  get able() { return !!this.drone.cfg.recon; }
  get active() { return this.able && this.want > 1.01; }
  get fov() { return fovAt(this.zoom); }

  // molette : zoom ; souris : nacelle, d'autant plus fine que l'on grossit. Modifie inp : le drone ne reçoit plus la souris
  control(dt, inp, tilt) {
    if (inp.wheel) {
      const before = this.active;
      this.want = Math.min(ZOOM.max, Math.max(1, this.want * 1.25 ** -inp.wheel));
      if (this.want < 1.1) this.want = 1;
      if (!before && this.active) { this.yaw = this.drone.yaw; this.pitch = this.drone.pitch + tilt; }
      inp.wheel = 0;
    }
    this.zoom += (this.want - this.zoom) * (1 - Math.exp(-9 * dt));
    if (Math.abs(this.want - this.zoom) < 0.005 * this.want) this.zoom = this.want;
    if (!this.active) { this.locked = false; this.hold = null; return; }
    const k = 0.0024 / this.zoom ** 0.85;
    let x = inp.mdx * k, y = inp.mdy * k;
    if (inp.pad) { // manette : le manche droit oriente la caméra, le drone tient sa position
      x += inp.right * dt * 1.1 / this.zoom ** 0.85; y -= inp.forward * dt * 1.1 / this.zoom ** 0.85;
      inp.right = inp.forward = 0;
    }
    inp.mdx = inp.mdy = 0;
    this.station(inp);
    if (this.locked && Math.hypot(x, y) > 0.004 / this.zoom ** 0.5) this.locked = false; // un geste franc reprend la main
    if (this.locked && this.tag?.live) {
      const p = this.tag.p, d = this.q.set(p.x - this.eye.x, p.y + 1.1 - this.eye.y, p.z - this.eye.z), s = 1 - Math.exp(-10 * dt);
      const yaw = Math.atan2(-d.x, -d.z), dy = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
      this.yaw += dy * s; this.pitch += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - this.pitch) * s;
    } else { this.yaw -= x; this.pitch -= y; }
    this.pitch = Math.min(0.6, Math.max(-1.5, this.pitch));
  }

  // manches au neutre : le VTOL tient sa position malgré le vent, pour une image qui ne glisse pas
  station(inp) {
    const d = this.drone;
    if (d.fixedWing || d.trans > 0 || inp.forward || inp.right) { this.hold = null; return; }
    if (!this.hold) { if (Math.hypot(d.vel.x, d.vel.z) < 1.5) this.hold = d.pos.clone(); return; }
    const f = d.forward, ex = this.hold.x - d.pos.x, ez = this.hold.z - d.pos.z, lim = (v) => Math.max(-0.6, Math.min(0.6, v));
    const u = (ax, az) => lim((ex * ax + ez * az) * 0.12 - (d.vel.x * ax + d.vel.z * az) * 0.22);
    inp.forward = u(f.x, f.z); inp.right = u(-f.z, f.x);
  }

  // applique la nacelle à la caméra (position déjà placée au nez du drone)
  look(camera) {
    if (this.active) camera.quaternion.setFromEuler(this.e.set(this.pitch, this.yaw, 0, 'YXZ'));
    if (Math.abs(camera.fov - this.fov) > 1e-4) { camera.fov = this.fov; camera.updateProjectionMatrix(); }
  }

  // personne la plus proche du centre de l'image
  pick(camera) {
    camera.getWorldDirection(this.dir);
    let best = null, cost = 1;
    for (const p of this.crowd?.people ?? []) {
      if (!p.outside) continue;
      this.q.set(p.x, p.y + (p.state === 'seat' ? 0.8 : 1), p.z).sub(camera.position);
      const d = this.q.length(), a = this.q.angleTo(this.dir), lim = Math.max(1.3 / d, (this.fov * Math.PI) / 180 * 0.045);
      if (a / lim < cost && d < 900) { cost = a / lim; best = { p, d }; }
    }
    if (best && !this.sees(camera.position, best.p.x, best.p.y + 1.3, best.p.z)) best = null;
    return best;
  }

  // on : le retour vidéo de ce drone est affiché ; up : un drone de reconnaissance vole, piloté ou en poste
  update(dt, camera, { on, up, sensor, linked, mark }) {
    this.eye.copy(camera.position);
    const show = on && this.able && this.drone.state === 'flying' && linked && !!this.crowd?.target;
    this.scan -= dt;
    if (show) {
      if (this.scan <= 0) { this.scan = 0.12; const a = this.pick(camera); if (a?.p !== this.aim?.p) this.seen = 0; this.aim = a; }
      if (this.aim) this.read(dt, sensor);
    } else this.aim = null;
    if (this.tag && this.up && !up) this.cut = true;
    this.up = up;
    this.watch(dt);
    this.panel(show, sensor, mark);
  }

  // traits que l'image permet de lire, l'un après l'autre
  read(dt, sensor) {
    const { p, d } = this.aim, frac = apparent(d, this.fov), haze = Math.exp(-((weather.fog * d) ** 2));
    this.frac = frac;
    this.why = sensor === 'thermal' ? 'thermique : passez en caméra de jour ou IR' : haze < 0.12 ? 'trop de brume : approchez' : p.known < READ.length && readable(frac) <= p.known ? 'image trop petite : zoomez ou approchez' : '';
    if (this.why || p.known >= READ.length) return;
    this.seen += dt;
    if (this.seen > NEED) { this.seen = 0; p.known++; }
  }

  // F : marque la personne visée, ou retire son marquage. Renvoie le message à afficher
  mark() {
    if (!this.aim) return 'PERSONNE AU CENTRE DE L\'IMAGE';
    const { p } = this.aim;
    if (this.tag?.p === p) { this.tag = null; this.locked = false; return 'MARQUAGE RETIRÉ'; }
    this.tag = { p, x: p.x, y: p.y, z: p.z, age: 0, live: true };
    return 'PERSONNE MARQUÉE — position transmise à tous les drones';
  }

  toggleLock() {
    if (this.locked) { this.locked = false; return 'SUIVI COUPÉ'; }
    if (!this.tag?.live) return 'MARQUEZ D\'ABORD UNE PERSONNE';
    if (!this.active) return 'ZOOMEZ POUR SUIVRE LA PERSONNE MARQUÉE';
    this.locked = true;
    return 'LA CAMÉRA SUIT LA PERSONNE MARQUÉE';
  }

  // une personne marquée est suivie tant qu'elle est dehors, à pied ou en voiture ; à l'abri, la marque reste sur la porte
  // et reprend dès la sortie, même si un mur la cache. Sans drone de reconnaissance en vol, la marque est gardée en mémoire
  // sans être tenue à jour ; elle reprend au vol suivant
  watch(dt) {
    const t = this.tag;
    if (!t) return;
    t.live = this.up && t.p.state !== 'inside';
    if (!this.up) t.missed = true;
    if (t.live) { t.x = t.p.x; t.y = t.p.y; t.z = t.p.z; t.age = 0; t.missed = false; } else t.age += dt;
  }

  // texte du repère, distance comprise
  label(from) {
    const t = this.tag, d = Math.round(Math.hypot(t.x - from.x, t.y - from.y, t.z - from.z));
    const who = !t.p.alive ? 'MARQUÉ · à terre' : t.p.state === 'incar' && t.live ? 'MARQUÉ · en voiture' : 'MARQUÉ';
    return `${who} · ${d} m${t.live ? '' : `\n${t.missed ? 'dernière position connue' : 'entré dans un bâtiment'}, il y a ${Math.round(t.age)} s`}`;
  }

  panel(show, sensor, mark) {
    let html = '';
    if (show) {
      const a = this.aim, head = `<b>ZOOM ×${this.zoom < 9.95 ? this.zoom.toFixed(1).replace('.', ',') : Math.round(this.zoom)}</b>${this.locked ? ' <i>SUIVI</i>' : ''}`;
      if (!a) html = `${head}<p>Molette : zoom · placez une personne au centre de l'image</p>`;
      else {
        const t = a.p.traits;
        html = `${head} <span>personne à ${Math.round(a.d)} m${this.tag?.p === a.p ? ' · marquée' : ''}</span>`
          + READ.map((r, i) => `<div class="${i < a.p.known ? '' : 'no'}"><u>${r.label}</u>${i < a.p.known ? r.keys.map((k) => cap(t[k])).join(', ') : i === a.p.known && !this.why ? 'analyse…' : '—'}</div>`).join('')
          + (this.why && a.p.known < READ.length ? `<p>${cap(this.why)}</p>` : `<p>${mark}</p>`);
      }
    }
    if (html === this.html) return;
    this.html = html;
    this.el.innerHTML = html;
    this.el.classList.toggle('hidden', !html);
    document.body.classList.toggle('spotting', !!html);
  }
}
