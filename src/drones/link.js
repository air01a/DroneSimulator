// Liaison radio drone ↔ base : qualité du signal selon la distance à l'antenne, le relief qui
// masque le drone et le brouillage ennemi (au nord de la ligne de front, et autour des stations de brouillage).
// Un relais radio en vol offre un second chemin.
import * as THREE from 'three';
import { getHeight, frontZ, smoothstep, noise2 } from '../world/terrain.js';
import { relayJam } from '../missions/missionRules.js';

const RANGE_START = 650;  // m : début de dégradation
const RANGE_END = 1450;   // m : signal perdu
const LOST_DELAY = 1.2;   // s sous le seuil avant la perte de liaison
const LOST_LEVEL = 0.12;

export class Link {
  constructor(antenna) {
    this.antenna = antenna;  // Vector3
    this.quality = 1;        // 0..1 (affiché en %)
    this.jam = 0;            // part due au brouillage
    this.via = null;         // relais utilisé, null : liaison directe
    this.masked = 0;         // part du trajet masquée par le relief
    this.low = 0;            // temps passé sous le seuil
    this.time = 0;
    this.lost = false;
    this.distance = 0;
    this.rangeK = 1;         // portée relative selon le type de drone
  }

  reset() { this.low = 0; this.lost = false; this.quality = 1; this.via = null; }

  // qualité (0..1) d'un tronçon émetteur a → récepteur pos : portée, puis relief qui masque le trajet
  hop(a, pos, rangeK) {
    const distance = a.distanceTo(pos);
    const q = 1 - smoothstep(RANGE_START * rangeK, RANGE_END * rangeK, distance);

    // visibilité directe : le relief (et les haies, ~6 m) coupe-t-il la ligne antenne → drone ?
    const N = 24;
    let blocked = 0;
    for (let i = 1; i < N; i++) {
      const t = i / N;
      const x = a.x + (pos.x - a.x) * t, z = a.z + (pos.z - a.z) * t;
      const lineY = a.y + (pos.y - a.y) * t;
      // haies / maisons : ~3 m, sauf tout près des extrémités (le drone posé voit l'antenne)
      const ends = Math.min(t, 1 - t) * distance;
      const ground = getHeight(x, z) + 3 * smoothstep(6, 40, ends);
      if (ground > lineY) blocked++;
    }
    const masked = blocked / (N - 1);
    return { q: q * (1 - 0.85 * Math.min(1, masked * 2.5)), masked, distance };
  }

  // jamAt(p) : brouillage des stations de la mission au point p ; relays : relais radio en vol.
  // Le drone utilise la meilleure liaison : directe, ou par un relais (limitée par le plus faible des deux tronçons).
  update(dt, pos, jamAt = () => 0, relays = []) {
    this.time += dt;
    const best = this.path(pos, this.rangeK, jamAt, relays);
    Object.assign(this, { distance: best.distance, masked: best.masked, jam: best.jam, via: best.via });
    // petites fluctuations
    const q = best.q + 0.06 * noise2(this.time * 0.7, 0.3, 4.2) - 0.02;

    this.quality = THREE.MathUtils.clamp(q, 0, 1);
    this.low = this.quality < LOST_LEVEL ? this.low + dt : 0;
    if (this.low > LOST_DELAY) this.lost = true;
    return this.quality;
  }

  // un drone resté au point pos est-il encore relié à la base ?
  reaches(pos, rangeK, jamAt, relays) { return this.path(pos, rangeK, jamAt, relays).q >= LOST_LEVEL; }

  // meilleur chemin jusqu'à la base : { q : qualité, distance (directe), masked, jam, via }
  path(pos, rangeK, jamAt, relays) {
    // brouillage ennemi au-delà de la ligne de front (les cibles sont 175 à 430 m plus loin), plus les stations
    const jamOf = (p) => smoothstep(-40, 480, frontZ(p.x) - p.z) * 0.62 + jamAt(p);
    const jam = jamOf(pos);
    const direct = this.hop(this.antenna, pos, rangeK), best = { q: direct.q - jam, distance: direct.distance, masked: direct.masked, jam, via: null };
    for (const r of relays) {
      const up = this.hop(this.antenna, r.pos, r.cfg.range), down = this.hop(r.pos, pos, rangeK);
      r.quality = Math.max(0, up.q - relayJam(jamOf(r.pos), up.distance));
      const j = relayJam(jam, down.distance);
      const qr = Math.min(r.quality, down.q - j);
      if (qr > best.q) Object.assign(best, { q: qr, via: r, jam: j, masked: down.masked });
    }
    return best;
  }

  // intensité des interférences vidéo (0..1)
  get noise() {
    if (this.lost) return 1;
    const n = 1 - this.quality;
    return Math.min(1, Math.pow(Math.max(0, n - 0.15) / 0.85, 1.3));
  }
}
