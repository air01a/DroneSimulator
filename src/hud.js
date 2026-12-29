// Affichage tête haute : télémétrie, compas, mini-carte.
import { HALF, SEG, WATER_Y, heights, colors } from './terrain.js';
import { WEAPONS } from './weapons.js';
import { RELAY } from './missionRules.js';
import { batteryAlert } from './battery.js';
import { difficulty } from './difficulty.js';

const $ = (id) => document.getElementById(id);
const MAP = 200;
const LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const toSRGB = (c) => Math.round(255 * Math.min(1, Math.pow(Math.max(0, c), 1 / 2.2)));

export class Hud {
  constructor(marks, baseInfo) {
    this.baseInfo = baseInfo;
    this.el = {
      alt: $('h-alt'), asl: $('h-asl'), spd: $('h-spd'), vs: $('h-vs'),
      vmax: $('h-vmax'), thr: $('h-thr'), mode: $('h-mode'), pos: $('h-pos'), view: $('h-view'), fps: $('h-fps'),
      lq: $('h-lq'), type: $('h-type'), ammo: $('h-ammo'), lqbar: $('h-lqbar'), home: $('h-home'), score: $('h-score'), hp: $('h-hp'), bat: $('h-bat'), batbar: $('h-batbar'),
    };
    this.map = $('minimap').getContext('2d');
    this.compass = $('compass').getContext('2d');
    this.base = this.buildBase(marks);
    this.acc = 1;
    this.frames = 0;
    this.fpsAcc = 0;
  }

  // Carte vue de dessus, calculée une fois à partir des couleurs du terrain + ombrage du relief
  buildBase(marks) {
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
    for (const m of marks) {
      const [x, y] = this.toMap(m.x, m.z);
      ctx.fillStyle = m.type === 'house' ? '#e8e2d2' : '#1b1b1b';
      ctx.fillRect(x - 1, y - 1, m.type === 'house' ? 3 : 2, m.type === 'house' ? 3 : 2);
    }
    return cv;
  }

  toMap(x, z) {
    return [((x + HALF) / (2 * HALF)) * MAP, ((z + HALF) / (2 * HALF)) * MAP];
  }

  update(dt, drone, view, link, targets, missions = null, sensor = '', relays = []) {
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
    e.ammo.textContent = !drone.cfg.weapon ? (vtol ? 'aucune (caméra)' : 'aucune (F : activer)') : drone.kamikaze ? `charge (${WEAPONS[drone.cfg.weapon].name})`
      : `${'●'.repeat(drone.bombs)}${'○'.repeat(drone.cfg.bombs - drone.bombs)} ${WEAPONS[drone.cfg.weapon].name}`;
    e.ammo.className = drone.dropper && drone.bombs === 0 ? 'warn' : '';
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
    e.view.textContent = view === 'chase' ? 'VUE POURSUITE' : `${view === 'fpv' ? 'VUE FPV' : 'CAMÉRA DE LARGAGE'} · ${sensor}`;
    if (this.fpsAcc > 1) {
      e.fps.textContent = `${Math.round(this.frames / this.fpsAcc)} i/s`;
      this.frames = 0; this.fpsAcc = 0;
    }

    // Mini-carte
    const m = this.map;
    m.drawImage(this.base, 0, 0);
    // base : carré bleu + portée radio
    const [bx, by] = this.toMap(b.x, b.z);
    m.strokeStyle = 'rgba(120,190,255,0.35)'; m.setLineDash([3, 3]);
    m.beginPath(); m.arc(bx, by, ((1050 * link.rangeK) / (2 * HALF)) * MAP, 0, Math.PI * 2); m.stroke();
    m.setLineDash([]);
    m.fillStyle = '#4aa8ff'; m.strokeStyle = '#000';
    m.fillRect(bx - 3, by - 3, 6, 6); m.strokeRect(bx - 3, by - 3, 6, 6);
    // relais radio en poste : point cyan et portée utile sous brouillage
    for (const r of relays) {
      const [rx, ry] = this.toMap(r.pos.x, r.pos.z);
      m.strokeStyle = '#5af0e6'; m.setLineDash([4, 3]);
      m.beginPath(); m.arc(rx, ry, (RELAY.radius / (2 * HALF)) * MAP, 0, Math.PI * 2); m.stroke();
      m.setLineDash([]);
      m.fillStyle = '#5af0e6'; m.strokeStyle = '#000';
      m.beginPath(); m.arc(rx, ry, 3.5, 0, Math.PI * 2); m.fill(); m.stroke();
    }
    // véhicules repérés par le drone de reconnaissance, à leur dernière position connue
    for (const v of targets.vehicles) {
      if (!v.alive || !v.seen || v.objective) continue;
      const [vx, vy] = this.toMap(v.seen.x, v.seen.z);
      m.fillStyle = '#ff5a4a'; m.strokeStyle = '#000';
      m.fillRect(vx - 2, vy - 2, 4, 4); m.strokeRect(vx - 2, vy - 2, 4, 4);
    }
    // véhicules détruits en jeu : croix rouges
    m.strokeStyle = '#ff5a4a'; m.lineWidth = 1.5;
    for (const v of targets.destroyed) {
      const [vx, vy] = this.toMap(v.x, v.z);
      m.beginPath(); m.moveTo(vx - 3, vy - 3); m.lineTo(vx + 3, vy + 3); m.moveTo(vx + 3, vy - 3); m.lineTo(vx - 3, vy + 3); m.stroke();
    }
    m.lineWidth = 1;
    // mission : zone de recherche (orange) et objectifs repérés (losanges ; barrés une fois détruits)
    if (missions?.active) {
      const k = MAP / (2 * HALF);
      for (const zone of missions.done ? [] : missions.zones) {
        const [zx, zy] = this.toMap(zone.x, zone.z);
        m.fillStyle = 'rgba(255,160,60,0.16)'; m.strokeStyle = 'rgba(255,170,70,0.9)';
        m.setLineDash([4, 3]);
        m.beginPath(); m.arc(zx, zy, zone.r * k, 0, Math.PI * 2); m.fill(); m.stroke();
        m.setLineDash([]);
      }
      for (const o of missions.objs) {
        if (!o.found || (o.kind === 'air' && !o.airborne)) continue;
        const lim = HALF - 25; // drone encore hors de la carte : au bord
        const [ox, oy] = this.toMap(Math.max(-lim, Math.min(lim, o.x)), Math.max(-lim, Math.min(lim, o.z)));
        m.fillStyle = o.alive ? '#ff8a3d' : '#5a5a5a'; m.strokeStyle = '#000';
        m.beginPath(); m.moveTo(ox, oy - 5); m.lineTo(ox + 4, oy); m.lineTo(ox, oy + 5); m.lineTo(ox - 4, oy); m.closePath(); m.fill(); m.stroke();
      }
    }
    const [mx, my] = this.toMap(drone.pos.x, drone.pos.z);
    m.save();
    m.translate(mx, my);
    m.rotate(-drone.yaw);
    m.fillStyle = 'rgba(255,255,255,0.15)';
    m.beginPath(); m.moveTo(0, 0); m.arc(0, 0, 40, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6); m.closePath(); m.fill();
    m.fillStyle = '#ffdd33'; m.strokeStyle = '#000'; m.lineWidth = 1;
    m.beginPath(); m.moveTo(0, -7); m.lineTo(5, 5); m.lineTo(0, 2); m.lineTo(-5, 5); m.closePath(); m.fill(); m.stroke();
    m.restore();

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
