// Drone de reconnaissance (VTOL) : son calculateur reconnaît les cibles ennemies visibles, les suit à l'image par des
// cadres rouges avec leur type, et retient leur dernière position pour la carte.
import * as THREE from 'three';
import { getHeight } from './terrain.js';
import { spotSight } from './night.js';
import { KINDS } from './contacts.js';

const RANGE = { vehicle: 260, soldier: 190, air: 300, person: 230 }; // m, à multiplier par cfg.recon.spot et par la visibilité
const SCAN = 0.35;  // s pour passer en revue toutes les cibles
const HOLD = 0.9;   // s : cadre gardé après la dernière détection
const LOCK = 0.5;   // s d'analyse avant d'afficher le type

export class Recognition {
  constructor({ targets, missions, colliders, crowd = null }) {
    Object.assign(this, { targets, missions, colliders, crowd });
    this.canvas = document.getElementById('recog');
    this.ctx = this.canvas.getContext('2d');
    this.v = new THREE.Vector3();
    this.clear();
  }

  // launched : un drone de reconnaissance a volé pendant cette mission (condition d'accès à la grande carte)
  clear() { this.list = new Map(); this.launched = false; this.time = 0; this.next = 0; this.drawn = true; }

  // cibles ennemies présentes : { o, kind, x, y, z, h, r }
  entities() {
    const out = [];
    for (const v of this.targets.vehicles) if (v.alive) out.push({ o: v, kind: v.type, h: v.size.h, r: v.size.hl });
    for (const o of this.missions.objs) {
      if (!o.alive || o.kind === 'vehicle' || (o.kind === 'air' && !o.airborne) || o.kind === 'person') continue;
      out.push({ o, kind: o.kind, h: KINDS[o.kind].h, r: KINDS[o.kind].r });
    }
    for (const s of this.targets.soldiers.list) if (s.alive) out.push({ o: s, kind: 'soldier', h: 1.8, r: 0.35 });
    // habitants : signalés comme de simples personnes, la cible comprise
    for (const p of this.crowd?.people ?? []) if (p.alive && p.outside) out.push({ o: p, kind: 'person', h: p.state === 'seat' ? 1.35 : 1.75, r: 0.35 });
    return out;
  }

  // rien entre la caméra du drone et la cible ? (relief, maisons, arbres)
  sees(p, x, y, z) {
    const n = Math.ceil(Math.hypot(x - p.x, y - p.y, z - p.z) / 2);
    for (let i = 1; i < n - 2; i++) {
      const t = i / n, a = p.x + (x - p.x) * t, b = p.y + (y - p.y) * t, c = p.z + (z - p.z) * t;
      if (getHeight(a, c) > b || this.colliders.hit(a, b, c, 0.1)) return false;
    }
    return true;
  }

  update(dt, drone, sensor, linked) {
    this.time += dt;
    this.on = !!drone.cfg.recon && drone.state === 'flying' && linked;
    if (!this.on) return;
    this.launched = true;
    // une partie des cibles à chaque image, pour étaler le calcul
    if (!this.todo?.length) this.todo = this.entities();
    const k = drone.cfg.recon.spot * spotSight(sensor), p = drone.pos;
    this.next += (this.todo.total ??= this.todo.length) * dt / SCAN;
    for (; this.next >= 1 && this.todo.length; this.next--) {
      const e = this.todo.pop(), { o } = e;
      if (!o.alive) continue;
      const y = o.y ?? getHeight(o.x, o.z), range = (RANGE[e.kind] ?? RANGE.vehicle) * k;
      const d = Math.hypot(o.x - p.x, y - p.y, o.z - p.z);
      if (d > range || !this.sees(p, o.x, y + e.h * 0.8, o.z)) continue;
      const c = this.list.get(o) ?? { ...e, since: this.time, last: -9 };
      if (this.time - c.last > HOLD) c.since = this.time; // perdue de vue : nouvelle analyse
      Object.assign(c, { last: this.time, x: o.x, z: o.z, sure: Math.round(99 - 28 * (d / range) ** 2) });
      this.list.set(o, c);
      if (c.kind !== 'soldier' && c.kind !== 'person' && 'found' in o) this.missions.spotted(o);
    }
    if (!this.todo.length) this.next = 0;
  }

  // cibles encore en état, à leur dernière position connue (carte)
  get contacts() { return [...this.list.values()].filter((c) => c.o.alive && (c.kind !== 'person' || this.time - c.last < 20)); }

  // cadres à l'écran, vus par `camera`
  draw(camera, show) {
    const { ctx, canvas } = this, W = innerWidth, H = innerHeight;
    if (!show || !this.on) {
      if (this.drawn) { ctx.clearRect(0, 0, canvas.width, canvas.height); this.drawn = false; }
      return;
    }
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    this.drawn = true;
    ctx.clearRect(0, 0, W, H);
    camera.updateMatrixWorld();
    const f = H / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), seen = [];
    for (const c of this.list.values()) {
      if (!c.o.alive || this.time - c.last > HOLD || (c.kind === 'person' && !c.o.outside)) continue;
      const { o } = c, y = o.y ?? getHeight(o.x, o.z), p = this.v.set(o.x, y + (c.kind === 'air' ? 0 : c.h / 2), o.z);
      const d = p.distanceTo(camera.position);
      p.applyMatrix4(camera.matrixWorldInverse);
      const depth = -p.z;
      if (depth < 1) continue;
      p.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05) continue;
      // vue plongeante : la hauteur apparente se rapproche de l'emprise au sol
      const down = Math.min(1, Math.abs(camera.position.y - y) / d);
      const w = Math.max(9, (c.r * f * 1.15) / depth), h = Math.max(9, ((c.h / 2 + (c.r - c.h / 2) * down * (c.r > c.h / 2 ? 1 : 0)) * f * 1.15) / depth);
      seen.push({ c, d, x: (p.x * 0.5 + 0.5) * W, y: (-p.y * 0.5 + 0.5) * H, w, h });
    }
    seen.sort((a, b) => a.d - b.d);
    ctx.font = '700 12px ui-monospace, monospace'; ctx.textBaseline = 'top';
    ctx.lineWidth = 2;
    const labels = [];
    for (const s of seen) {
      const { c, x, y, w, h } = s, locked = this.time - c.since > LOCK, { civil } = KINDS[c.kind];
      ctx.strokeStyle = civil ? 'rgba(225, 236, 240, .75)' : '#ff3b30';
      ctx.setLineDash(locked ? [] : [4, 4]);
      const k = locked ? Math.min(w, h, 14) * 0.7 : 0;
      ctx.beginPath();
      if (!locked) ctx.rect(x - w, y - h, 2 * w, 2 * h);
      else for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { // quatre coins
        ctx.moveTo(x + a * (w - k), y + b * h); ctx.lineTo(x + a * w, y + b * h); ctx.lineTo(x + a * w, y + b * (h - k));
      }
      ctx.stroke();
      if (!locked) continue;
      if (civil && h < 16) continue; // foule vue de loin : le cadre suffit
      const text = `${KINDS[c.kind].one.toUpperCase()} ${c.sure} %`, tw = ctx.measureText(text).width + 8, tx = x - w, ty = y - h - 19;
      if (labels.some((l) => tx < l.x + l.w && tx + tw > l.x && Math.abs(ty - l.y) < 17)) continue; // déjà une étiquette ici : la plus proche gagne
      labels.push({ x: tx, y: ty, w: tw });
      ctx.fillStyle = civil ? 'rgba(52, 66, 72, .8)' : 'rgba(190, 24, 16, .88)'; ctx.fillRect(tx, ty, tw, 16);
      ctx.fillStyle = '#fff'; ctx.fillText(text, tx + 4, ty + 2);
    }
    ctx.setLineDash([]);
    const n = seen.length, what = seen.length && seen.every((s) => KINDS[s.c.kind].civil) ? 'PERSONNE' : 'CIBLE';
    const text = n ? `RECONNAISSANCE AUTO · ${n} ${what}${n > 1 ? 'S' : ''} À L'IMAGE` : 'RECONNAISSANCE AUTO · RECHERCHE', tw = ctx.measureText(text).width;
    ctx.fillStyle = 'rgba(15, 18, 14, .6)'; ctx.fillRect((W - tw) / 2 - 8, H - 34, tw + 16, 20);
    ctx.fillStyle = '#ff8a80'; ctx.fillText(text, (W - tw) / 2, H - 30);
  }
}
