// Caméra zoom du drone de reconnaissance : nacelle stabilisée, analyse progressive d'une personne, marquage transmis à
// tous les drones. Au combat, on marque une cible reconnue (recognition.js), suivie tant qu'un VTOL la voit. L'analyse décrit ce que l'on voit, jamais si c'est la bonne personne. Règles : manhunt.js.
import * as THREE from 'three';
import { READ, ZOOM, apparent, fovAt, readable } from './manhunt.js';
import { weather } from '../world/weather.js';
import { station } from '../drones/station.js';
import { getHeight } from '../world/terrain.js';
import { KINDS } from './contacts.js';

const GONE = 6;                         // s : repère gardé sur une cible détruite
const NEED = 0.8;                       // s d'image assez grande pour lire un trait
const V = () => new THREE.Vector3();
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export class Spotter {
  constructor({ crowd, drone, recog, missions }) {
    Object.assign(this, { crowd, drone, recog, missions });
    this.el = document.getElementById('spot');
    this.eye = V(); this.dir = V(); this.q = V(); this.e = new THREE.Euler();
    this.reset(); this.clear();
  }

  // nouveau drone : plus de zoom, le marquage reste
  reset() { this.zoom = 1; this.want = 1; this.yaw = 0; this.pitch = 0; this.locked = false; this.aim = null; this.seen = 0; }
  clear() { this.tag = null; this.up = false; this.cut = false; this.html = ''; this.scan = 0; this.next = 0; }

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
    this.hold = station(this.drone, inp, this.hold);
    if (this.locked && Math.hypot(x, y) > 0.004 / this.zoom ** 0.5) this.locked = false; // un geste franc reprend la main
    if (this.locked && this.tag?.live) {
      const p = this.tag, d = this.q.set(p.x - this.eye.x, p.y + (p.h ?? 2.2) / 2 - this.eye.y, p.z - this.eye.z), s = 1 - Math.exp(-10 * dt);
      const yaw = Math.atan2(-d.x, -d.z), dy = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
      this.yaw += dy * s; this.pitch += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - this.pitch) * s;
    } else { this.yaw -= x; this.pitch -= y; }
    this.pitch = Math.min(0.6, Math.max(-1.5, this.pitch));
  }

  // applique la nacelle à la caméra (position déjà placée au nez du drone)
  look(camera) {
    if (this.active) camera.quaternion.setFromEuler(this.e.set(this.pitch, this.yaw, 0, 'YXZ'));
    if (Math.abs(camera.fov - this.fov) > 1e-4) { camera.fov = this.fov; camera.updateProjectionMatrix(); }
  }

  // personne, ou cible reconnue au combat, la plus proche du centre de l'image
  pick(camera) {
    camera.getWorldDirection(this.dir);
    if (!this.crowd) {
      let best = null, cost = 1;
      for (const c of this.recog.contacts) {
        if (!this.recog.live(c)) continue;
        this.q.set(c.o.x, this.height(c.o) + c.h / 2, c.o.z).sub(camera.position);
        const d = this.q.length(), k = this.q.angleTo(this.dir) / Math.max((c.r + 1) / d, (this.fov * Math.PI) / 180 * 0.06);
        if (k < cost) { cost = k; best = { p: c.o, c, d }; }
      }
      return best;
    }
    let best = null, cost = 1;
    for (const p of this.crowd?.people ?? []) {
      if (!p.outside) continue;
      this.q.set(p.x, p.y + (p.state === 'seat' ? 0.8 : 1), p.z).sub(camera.position);
      const d = this.q.length(), a = this.q.angleTo(this.dir), lim = Math.max(1.3 / d, (this.fov * Math.PI) / 180 * 0.045);
      if (a / lim < cost && d < 900) { cost = a / lim; best = { p, d }; }
    }
    if (best && !this.recog.sees(camera.position, best.p.x, best.p.y + 1.3, best.p.z)) best = null;
    return best;
  }

  // post : VTOL en poste ; sans cible marquée, il suit la première qu'il identifie
  // on : le retour vidéo de ce drone est affiché ; up : un drone de reconnaissance vole, piloté ou en poste
  update(dt, camera, { on, up, sensor, linked, mark, post = null }) {
    this.eye.copy(camera.position);
    const show = on && this.able && this.drone.state === 'flying' && linked && (!this.crowd || !!this.crowd.target);
    this.scan -= dt;
    if (show) {
      if (this.scan <= 0) { this.scan = 0.12; const a = this.pick(camera); if (a?.p !== this.aim?.p) this.seen = 0; this.aim = a; }
      if (this.aim && this.crowd) this.read(dt, sensor);
    } else this.aim = null;
    if (this.tag && this.up && !up) this.cut = true;
    this.up = up;
    if (post && !this.tag && !this.crowd && (this.next -= dt) <= 0) { this.next = 0.5; this.choose(post.pos); }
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
    if (!this.aim) return this.crowd ? 'PERSONNE AU CENTRE DE L\'IMAGE' : 'AUCUNE CIBLE RECONNUE AU CENTRE DE L\'IMAGE';
    const { p, c } = this.aim;
    if (c) {
      if (this.tag && this.object(this.tag) === p) { this.tag = null; this.locked = false; return 'MARQUAGE RETIRÉ'; }
      this.follow(c);
      return `${this.name(this.tag).toUpperCase()} : MARQUAGE TRANSMIS À TOUS LES DRONES`;
    }
    if (this.tag?.p === p) { this.tag = null; this.locked = false; return 'MARQUAGE RETIRÉ'; }
    this.tag = { p, x: p.x, y: p.y, z: p.z, age: 0, live: true };
    return 'PERSONNE MARQUÉE — position transmise à tous les drones';
  }

  toggleLock() {
    if (this.locked) { this.locked = false; return 'SUIVI COUPÉ'; }
    const what = this.crowd ? 'PERSONNE' : 'CIBLE';
    if (!this.tag?.live) return `MARQUEZ D'ABORD UNE ${what}`;
    if (!this.active) return `ZOOMEZ POUR SUIVRE LA ${what} MARQUÉE`;
    this.locked = true;
    return `LA CAMÉRA SUIT LA ${what} MARQUÉE`;
  }

  // ---- Cibles de combat. c : contact de la reconnaissance ; vip : personnage identifié (hvt.js), suivi même s'il change de véhicule
  height(o) { return o.y ?? getHeight(o.x, o.z); }
  follow(c) {
    const { o } = c;
    this.tag = { o, h: c.h, kind: c.kind, vip: null, x: c.x, y: this.height(o), z: c.z, age: 0, live: true };
  }
  object({ o, vip }) { return !vip ? o : vip.ride ? vip.ride.v : vip.s; }
  name(t) { return t.vip?.name ?? KINDS[t.kind].one; }

  // VTOL laissé en poste sans rien de marqué : il suit l'objectif de la mission le plus proche parmi ceux qu'il voit. Vrai s'il suit quelque chose
  choose(from) {
    if (this.tag || this.crowd) return !!this.tag;
    const goals = this.missions.goals.filter((o) => o.found).map((o) => (o.kind === 'hvt' ? (o.ride ? o.ride.v : o.s) : o.kind === 'vehicle' ? o.v : o));
    let best = null, d = Infinity;
    for (const c of this.recog.contacts) {
      if (!this.recog.live(c) || !goals.includes(c.o)) continue;
      const q = Math.hypot(c.x - from.x, c.z - from.z);
      if (q < d) { d = q; best = c; }
    }
    if (best) this.follow(best);
    return !!best;
  }

  watchTarget(dt) {
    const t = this.tag;
    t.vip ??= this.missions.hvt.find((v) => v.found && this.object({ vip: v }) === t.o) ?? null;
    const o = this.object(t), c = this.recog.list.get(o);
    t.dead = t.vip ? !t.vip.alive : !t.o.alive;
    t.live = !t.dead && this.up && !!c && this.recog.live(c);
    if (t.live) { t.x = o.x; t.y = this.height(o); t.z = o.z; t.h = c.h; t.age = 0; } else t.age += dt;
    if (t.dead && t.age > GONE) { this.tag = null; this.locked = false; }
  }

  // une personne marquée est suivie tant qu'elle est dehors, à pied ou en voiture ; à l'abri, la marque reste sur la porte
  // et reprend dès la sortie, même si un mur la cache. Sans drone de reconnaissance en vol, la marque est gardée en mémoire
  // sans être tenue à jour ; elle reprend au vol suivant
  watch(dt) {
    const t = this.tag;
    if (!t) return;
    if (!this.crowd) { this.watchTarget(dt); return; }
    t.live = this.up && t.p.state !== 'inside';
    if (!this.up) t.missed = true;
    if (t.live) { t.x = t.p.x; t.y = t.p.y; t.z = t.p.z; t.age = 0; t.missed = false; } else t.age += dt;
  }

  // texte du repère, distance comprise
  label(from) {
    const t = this.tag, d = Math.round(Math.hypot(t.x - from.x, t.y - from.y, t.z - from.z));
    if (!t.p) return `${this.name(t).toUpperCase()}${t.dead ? ' · hors de combat' : ''} · ${d} m${t.live || t.dead ? '' : `\nperdu de vue, il y a ${Math.round(t.age)} s`}`;
    const who = !t.p.alive ? 'MARQUÉ · à terre' : t.p.state === 'incar' && t.live ? 'MARQUÉ · en voiture' : 'MARQUÉ';
    return `${who} · ${d} m${t.live ? '' : `\n${t.missed ? 'dernière position connue' : 'entré dans un bâtiment'}, il y a ${Math.round(t.age)} s`}`;
  }

  panel(show, sensor, mark) {
    let html = '';
    if (show) {
      const a = this.aim, head = `<b>ZOOM ×${this.zoom < 9.95 ? this.zoom.toFixed(1).replace('.', ',') : Math.round(this.zoom)}</b>${this.locked ? ' <i>SUIVI</i>' : ''}`;
      if (!a) html = `${head}<p>Molette : zoom · placez une ${this.crowd ? 'personne' : 'cible reconnue'} au centre de l'image${this.crowd ? '' : mark.replace(/^.*?(?= · )/, '')}</p>`;
      else if (a.c) html = `${head} <span>à ${Math.round(a.d)} m${this.tag && this.object(this.tag) === a.p ? ' · marqué' : ''}</span><div><u>Cible</u>${cap(KINDS[a.c.kind].one)} (${a.c.sure} %)</div><p>${mark}</p>`;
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
