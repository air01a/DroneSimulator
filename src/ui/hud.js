// Affichage tête haute : télémétrie, compas, mini-carte.
import { HALF, SEG, WATER_Y, heights, colors, fromUV } from '../world/terrain.js';
import { ROADS, TRACK, WAYS, wayPoint } from '../town/townPlan.js';
import { map } from '../world/maps.js';
import { WEAPONS } from '../combat/weapons.js';
import { RELAY } from '../missions/missionRules.js';
import { CRITICAL, batteryAlert, hoverLeft } from '../drones/battery.js';
import { weather, gustAt } from '../world/weather.js';
import { difficulty } from '../core/difficulty.js';
import { group, layout } from '../missions/contacts.js';

const $ = (id) => document.getElementById(id);
const MAP = 200, BIG = 900; // px, mini-carte et grande carte
const LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const toSRGB = (c) => Math.round(255 * Math.min(1, Math.pow(Math.max(0, c), 1 / 2.2)));

export class Hud {
  constructor(marks, baseInfo, input) {
    this.input = input;
    this.baseInfo = baseInfo;
    this.el = {
      alt: $('h-alt'), asl: $('h-asl'), spd: $('h-spd'), vs: $('h-vs'),
      vmax: $('h-vmax'), thr: $('h-thr'), mode: $('h-mode'), pos: $('h-pos'), view: $('h-view'), fps: $('h-fps'),
      lq: $('h-lq'), type: $('h-type'), ammo: $('h-ammo'), lqbar: $('h-lqbar'), home: $('h-home'), score: $('h-score'), wind: $('h-wind'), hp: $('h-hp'), bat: $('h-bat'), batbar: $('h-batbar'), post: $('h-post'),
    };
    this.map = $('minimap').getContext('2d');
    this.compass = $('compass').getContext('2d');
    this.marks = marks;
    this.base = this.buildBase(marks);
    this.bigCanvas = $('bigmap').querySelector('canvas');
    this.bigCanvas.width = this.bigCanvas.height = BIG;
    this.big = this.bigCanvas.getContext('2d');
    this.acc = 1;
    this.frames = 0;
    this.fpsAcc = 0;
  }

  // Carte vue de dessus, calculée une fois à partir des couleurs du terrain + ombrage du relief
  buildBase(marks, MAP = 200) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = MAP;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(MAP, MAP);
    const W = SEG + 1;
    for (let py = 0; py < MAP; py++) {
      for (let px = 0; px < MAP; px++) {
        const i = Math.min(SEG - 1, Math.max(1, Math.round(((px + 0.5) / MAP) * SEG)));
        const j = Math.min(SEG - 1, Math.max(1, Math.round(((py + 0.5) / MAP) * SEG)));
        const idx = j * W + i;
        const o = (py * MAP + px) * 4;
        if (heights[idx] < WATER_Y) {
          img.data[o] = 70; img.data[o + 1] = 92; img.data[o + 2] = 98;
        } else {
          const shade = 1 + ((heights[idx - 1] - heights[idx + 1]) + (heights[idx - W] - heights[idx + W])) * 0.12;
          img.data[o] = toSRGB(colors[idx * 3] * shade);
          img.data[o + 1] = toSRGB(colors[idx * 3 + 1] * shade);
          img.data[o + 2] = toSRGB(colors[idx * 3 + 2] * shade);
        }
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    if (map.peaceful) { // rues et routes, trop fines pour les couleurs du sol
      ctx.strokeStyle = '#3c3d40'; ctx.lineWidth = Math.max(1, MAP / 160); ctx.lineJoin = 'round';
      const line = (pts) => { ctx.beginPath(); for (const [u, v] of pts) ctx.lineTo(...this.toMap(...fromUV(u, v), MAP)); ctx.stroke(); };
      for (const r of ROADS) line(r.axis === 'u' ? [[r.a, r.at], [r.b, r.at]] : [[r.at, r.a], [r.at, r.b]]);
      for (const w of WAYS) line(Array.from({ length: 80 }, (_, i) => wayPoint(w, i * 12)));
      ctx.strokeStyle = '#a08c6c'; line(TRACK);
    }
    for (const m of marks) {
      const [x, y] = this.toMap(m.x, m.z, MAP), k = (m.type === 'house' ? 3 : 2) * Math.sqrt(MAP / 200);
      ctx.fillStyle = m.type === 'house' ? '#e8e2d2' : '#1b1b1b';
      ctx.fillRect(x - k / 2, y - k / 2, k, k);
    }
    return cv;
  }

  toMap(x, z, size = MAP) {
    return [((x + HALF) / (2 * HALF)) * size, ((z + HALF) / (2 * HALF)) * size];
  }

  // carte de `size` pixels de côté ; la grande porte le nom des cibles
  drawMap(m, base, size, { drone, link, targets, missions, relays, contacts, tag, posts }) {
    const b = this.baseInfo.pad, k = size > MAP ? 1.7 : 1; // k : taille des symboles
    m.drawImage(base, 0, 0);
    // base : carré bleu + portée radio
    const [bx, by] = this.toMap(b.x, b.z, size);
    m.strokeStyle = 'rgba(120,190,255,0.35)'; m.setLineDash([3, 3]);
    m.beginPath(); m.arc(bx, by, ((1050 * link.rangeK) / (2 * HALF)) * size, 0, Math.PI * 2); m.stroke();
    m.setLineDash([]);
    m.fillStyle = '#4aa8ff'; m.strokeStyle = '#000';
    m.fillRect(bx - 3 * k, by - 3 * k, 6 * k, 6 * k); m.strokeRect(bx - 3 * k, by - 3 * k, 6 * k, 6 * k);
    // relais radio en poste : point cyan et portée utile sous brouillage
    for (const r of relays) {
      const [rx, ry] = this.toMap(r.pos.x, r.pos.z, size);
      m.strokeStyle = '#5af0e6'; m.setLineDash([4, 3]);
      m.beginPath(); m.arc(rx, ry, (RELAY.radius / (2 * HALF)) * size, 0, Math.PI * 2); m.stroke();
      m.setLineDash([]);
      m.fillStyle = '#5af0e6'; m.strokeStyle = '#000';
      m.beginPath(); m.arc(rx, ry, 3.5, 0, Math.PI * 2); m.fill(); m.stroke();
    }
    // cibles reconnues par le drone de reconnaissance, à leur dernière position connue
    m.strokeStyle = '#000';
    for (const c of contacts) {
      const small = c.kind === 'soldier' || c.kind === 'person';
      const [vx, vy] = this.toMap(c.x, c.z, size), q = (small ? 1.3 : 2.4) * k;
      m.fillStyle = c.kind === 'person' ? '#eef4f2' : '#ff3b30'; m.globalAlpha = c.live ? 1 : 0.45; // pâle : plus suivie, dernière position connue
      m.beginPath(); m.arc(vx, vy, q, 0, Math.PI * 2); m.fill(); if (!small) m.stroke();
    }
    m.globalAlpha = 1;
    // véhicules détruits en jeu : croix rouges
    m.strokeStyle = '#ff5a4a'; m.lineWidth = 1.5;
    for (const v of targets.destroyed) {
      const [vx, vy] = this.toMap(v.x, v.z, size);
      m.beginPath(); m.moveTo(vx - 3, vy - 3); m.lineTo(vx + 3, vy + 3); m.moveTo(vx + 3, vy - 3); m.lineTo(vx - 3, vy + 3); m.stroke();
    }
    m.lineWidth = 1;
    // mission : zone de recherche (orange) et objectifs repérés (losanges ; barrés une fois détruits)
    if (missions?.active) {
      for (const zone of missions.done ? [] : missions.zones) {
        const [zx, zy] = this.toMap(zone.x, zone.z, size);
        m.fillStyle = 'rgba(255,160,60,0.16)'; m.strokeStyle = 'rgba(255,170,70,0.9)';
        m.setLineDash([4, 3]);
        m.beginPath(); m.arc(zx, zy, (zone.r / (2 * HALF)) * size, 0, Math.PI * 2); m.fill(); m.stroke();
        m.setLineDash([]);
      }
      for (const o of missions.objs) {
        if (!o.found || (o.kind === 'air' && !o.airborne)) continue;
        const at = o.alive ? o.seen ?? o : o, lim = HALF - 25; // drone encore hors de la carte : au bord
        const [ox, oy] = this.toMap(Math.max(-lim, Math.min(lim, at.x)), Math.max(-lim, Math.min(lim, at.z)), size);
        m.globalAlpha = o.alive && at !== o && !o.inSight ? 0.45 : 1; // pâle : dernière position connue
        m.fillStyle = o.alive ? '#ff8a3d' : '#5a5a5a'; m.strokeStyle = '#000';
        m.beginPath(); m.moveTo(ox, oy - 5); m.lineTo(ox + 4, oy); m.lineTo(ox, oy + 5); m.lineTo(ox - 4, oy); m.closePath(); m.fill(); m.stroke();
      }
      m.globalAlpha = 1;
    }
    // VTOL resté en poste, puis personne marquée : anneau jaune, pointillé quand plus personne ne la voit
    for (const p of posts) {
      const [px, py] = this.toMap(p.pos.x, p.pos.z, size);
      m.fillStyle = '#5af0e6'; m.strokeStyle = '#000'; m.beginPath(); m.arc(px, py, 3.2 * k, 0, Math.PI * 2); m.fill(); m.stroke();
    }
    if (tag) {
      const [tx, ty] = this.toMap(tag.x, tag.z, size);
      m.strokeStyle = '#ffd23d'; m.lineWidth = 2; if (!tag.live) m.setLineDash([3, 3]);
      m.beginPath(); m.arc(tx, ty, 5 * k, 0, Math.PI * 2); m.stroke(); m.setLineDash([]); m.lineWidth = 1;
    }
    const [mx, my] = this.toMap(drone.pos.x, drone.pos.z, size);
    m.save();
    m.translate(mx, my);
    m.rotate(-drone.yaw); m.scale(k, k);
    m.fillStyle = 'rgba(255,255,255,0.15)';
    m.beginPath(); m.moveTo(0, 0); m.arc(0, 0, 40, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6); m.closePath(); m.fill();
    m.fillStyle = '#ffdd33'; m.strokeStyle = '#000'; m.lineWidth = 1;
    m.beginPath(); m.moveTo(0, -7); m.lineTo(5, 5); m.lineTo(0, 2); m.lineTo(-5, 5); m.closePath(); m.fill(); m.stroke();
    m.restore();
    if (size > MAP) this.labels(m, size, contacts, relays, tag, posts);
  }

  labels(m, size, contacts, relays, tag, posts) {
    m.font = '600 14px system-ui, sans-serif'; m.textBaseline = 'top'; m.lineJoin = 'round';
    const at = (x, z, text, color) => { const [px, py] = this.toMap(x, z, size); return { x: px, y: py, w: m.measureText(text).width, text, color }; };
    const { pad } = this.baseInfo, groups = group(contacts);
    const list = [...(tag ? [at(tag.x, tag.z, tag.live ? 'marqué' : 'marqué (dernière position)', '#ffd23d')] : []), ...posts.map((p) => at(p.pos.x, p.pos.z, `VTOL en poste, ${Math.ceil(p.charge * 100)} %`, p.charge <= CRITICAL ? '#ff8a80' : '#5af0e6')), at(pad.x, pad.z, 'BASE', '#9fd0ff'), ...relays.map((q) => at(q.pos.x, q.pos.z, 'relais', '#5af0e6')),
      ...groups.filter((g) => g.kind !== 'soldier').map((g) => at(g.x, g.z, g.text, g.kind === 'person' ? '#eef4f2' : '#ffd2cc')),
      ...groups.filter((g) => g.kind === 'soldier').sort((a, b) => b.n - a.n).map((g) => at(g.x, g.z, g.text, '#ffb0a6'))];
    m.strokeStyle = 'rgba(0,0,0,.85)'; m.lineWidth = 3.5;
    layout(list, 17, 9, size).forEach((p, i) => {
      if (!p) return;
      m.strokeText(list[i].text, p.x, p.y); m.fillStyle = list[i].color; m.fillText(list[i].text, p.x, p.y);
    });
    m.lineWidth = 1;
  }

  update(dt, drone, view, link, targets, missions = null, sensor = '', relays = [], contacts = [], big = false, tag = null, posts = []) {
    this.frames++;
    this.fpsAcc += dt;
    this.acc += dt;
    if (this.acc < 0.1) return;
    this.acc = 0;

    const heading = (((-drone.yaw * 180) / Math.PI) % 360 + 360) % 360;
    const e = this.el;
    e.alt.textContent = (drone.pos.y - drone.ground).toFixed(1);
    e.asl.textContent = drone.pos.y.toFixed(0);
    e.spd.textContent = (Math.hypot(drone.vel.x, drone.vel.z) * 3.6).toFixed(0);
    e.vs.textContent = (drone.vel.y >= 0 ? '+' : '') + drone.vel.y.toFixed(1);
    const wing = drone.fixedWing, vtol = drone.cfg.kind === 'vtol';
    e.vmax.textContent = drone.mode === 'stab' && !wing ? `${Math.round((drone.maxTilt * 180) / Math.PI)}°` : '—';
    e.type.textContent = drone.cfg.name.toUpperCase();
    e.ammo.textContent = !drone.cfg.weapon ? (vtol ? 'aucune (caméra zoom)' : `aucune (${this.input.name('fire')} : activer)`) : drone.kamikaze ? `charge (${WEAPONS[drone.cfg.weapon].name})`
      : `${'●'.repeat(drone.bombs)}${'○'.repeat(drone.cfg.bombs - drone.bombs)} ${WEAPONS[drone.cfg.weapon].name}`;
    e.ammo.className = drone.cfg.bombs > 0 && drone.bombs === 0 ? 'warn' : '';
    e.thr.textContent = `${Math.round(drone.throttle * 100)} %`;
    const stall = wing && drone.state === 'flying' && drone.stalled > 0.3;
    e.mode.textContent = stall ? 'DÉCROCHAGE' : vtol ? (drone.cruise ? 'CROISIÈRE' : drone.trans ? 'TRANSITION' : 'STATIONNAIRE') : wing ? (drone.mode === 'acro' ? 'AILE MANUEL' : 'AILE ASSISTÉ') : drone.mode === 'stab' ? 'STAB' : 'ACRO';
    e.mode.className = stall ? 'stall' : drone.mode === 'acro' ? 'acro' : '';
    e.pos.textContent = `${drone.pos.x.toFixed(0)} / ${(-drone.pos.z).toFixed(0)}`;
    // liaison : qualité en % + barres, couleur selon le niveau
    const q = link.lost ? 0 : link.quality;
    e.lq.textContent = link.lost ? 'PERDU' : `${Math.round(q * 100)} %${link.via ? ' relais' : ''}`;
    const bars = Math.round(q * 5);
    e.lqbar.textContent = '▮'.repeat(bars) + '▯'.repeat(5 - bars);
    e.lq.parentElement.className = q < 0.3 ? 'crit' : q < 0.55 ? 'warn' : '';
    // retour base : distance et cap
    const b = this.baseInfo.pad;
    const dx = b.x - drone.pos.x, dz = b.z - drone.pos.z;
    const dist = Math.hypot(dx, dz);
    const brg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    e.home.textContent = dist < 5 ? '—' : `${dist < 1000 ? dist.toFixed(0) + ' m' : (dist / 1000).toFixed(2) + ' km'} ${Math.round(brg).toString().padStart(3, '0')}°`;
    e.score.textContent = `${targets.score.vehicles} vhc · ${targets.score.soldiers} sld`;
    // vent ressenti, et sa direction par rapport au drone (↑ : il pousse vers l'avant)
    const wv = Math.hypot(weather.wind.x, weather.wind.z) * gustAt(drone.time), to = Math.atan2(weather.wind.x, -weather.wind.z) + drone.yaw;
    e.wind.textContent = `${Math.round(wv * 3.6)} km/h ${'↑↗→↘↓↙←↖'[((Math.round(to / (Math.PI / 4)) % 8) + 8) % 8]}`;
    e.wind.parentElement.className = weather.key === 'wind' ? 'warn' : '';
    // état du drone : un carré par point de vie restant
    const hp = Math.max(0, drone.hp);
    const maxHp = drone.cfg.hp;
    e.hp.textContent = '■'.repeat(hp) + '□'.repeat(Math.max(0, maxHp - hp));
    e.hp.className = hp >= maxHp ? '' : hp > maxHp / 2 ? 'warn' : 'crit';
    // batterie : jaune dès qu'il faut songer à rentrer, rouge quand elle devient critique
    const lvl = batteryAlert(drone.type, drone.charge, dist, drone.kamikaze, difficulty.battery), cells = Math.ceil(drone.charge * 5);
    e.bat.textContent = `${Math.ceil(drone.charge * 100)} %`;
    e.batbar.textContent = '▮'.repeat(cells) + '▯'.repeat(5 - cells);
    e.bat.parentElement.className = lvl >= 3 ? 'crit' : lvl ? 'warn' : '';
    // VTOL laissé en poste : charge et temps qu'il lui reste
    const [post] = posts, secs = post ? hoverLeft('vtol', post.charge, difficulty.battery) : 0;
    e.post.parentElement.classList.toggle('hidden', !post);
    if (post) {
      e.post.textContent = `en poste · ${Math.ceil(post.charge * 100)} % · ${post.charge <= 0 ? 'descend' : `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`}${post.linked ? '' : ' · sans liaison'}`;
      e.post.parentElement.className = post.charge <= CRITICAL ? 'crit blink' : post.linked ? '' : 'warn';
    }
    e.view.textContent = view === 'chase' ? 'VUE POURSUITE' : view === 'base' ? 'VUE DE LA BASE' : `${view === 'fpv' ? 'VUE FPV' : 'CAMÉRA DE LARGAGE'} · ${sensor}`;
    if (this.fpsAcc > 1) {
      e.fps.textContent = `${Math.round(this.frames / this.fpsAcc)} i/s`;
      this.frames = 0; this.fpsAcc = 0;
    }

    const scene = { drone, link, targets, missions, relays, contacts, tag, posts };
    this.drawMap(this.map, this.base, MAP, scene);
    if (big) this.drawMap(this.big, this.bigBase ??= this.buildBase(this.marks, BIG), BIG, scene);

    // Compas
    const c = this.compass, CW = 360, CH = 34;
    c.clearRect(0, 0, CW, CH);
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.fillRect(0, 0, CW, CH);
    c.fillStyle = '#e8f2e0';
    c.font = '600 12px ui-monospace, monospace';
    c.textAlign = 'center';
    for (let d = Math.floor((heading - 60) / 5) * 5; d <= heading + 60; d += 5) {
      const x = CW / 2 + (d - heading) * 3;
      const dd = ((d % 360) + 360) % 360;
      const major = dd % 45 === 0;
      c.fillRect(x, CH - (major ? 12 : dd % 15 === 0 ? 8 : 4), 1, 12);
      if (major) c.fillText(LABELS[dd / 45], x, 14);
      else if (dd % 15 === 0) { c.globalAlpha = 0.6; c.fillText(String(dd), x, 14); c.globalAlpha = 1; }
    }
    // repère « base » sur le compas
    let rel = ((brg - heading + 540) % 360) - 180;
    if (dist > 5) {
      const x = CW / 2 + Math.max(-58, Math.min(58, rel)) * 3;
      c.fillStyle = '#4aa8ff';
      c.fillRect(x - 4, 18, 8, 8);
      c.fillStyle = '#e8f2e0';
    }
    c.fillStyle = '#ffdd33';
    c.beginPath(); c.moveTo(CW / 2 - 5, CH); c.lineTo(CW / 2 + 5, CH); c.lineTo(CW / 2, CH - 7); c.fill();
    c.fillText(`${Math.round(heading).toString().padStart(3, '0')}°`, CW / 2 + 28, CH - 2);
  }
}
