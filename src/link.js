// Liaison radio drone ↔ base : qualité du signal selon la distance à l'antenne, le relief qui
// masque le drone et le brouillage ennemi (au nord de la ligne de front).
import * as THREE from 'three';
import { getHeight, frontZ, smoothstep, noise2 } from './terrain.js';

const RANGE_START = 650;  // m : début de dégradation
const RANGE_END = 1450;   // m : signal perdu
const LOST_DELAY = 1.2;   // s sous le seuil avant la perte de liaison
const LOST_LEVEL = 0.12;

export class Link {
  constructor(antenna) {
    this.antenna = antenna;  // Vector3
    this.quality = 1;        // 0..1 (affiché en %)
    this.jam = 0;            // part due au brouillage
    this.masked = 0;         // part du trajet masquée par le relief
    this.low = 0;            // temps passé sous le seuil
    this.time = 0;
    this.lost = false;
    this.distance = 0;
    this.rangeK = 1;         // portée relative selon le type de drone
  }

  reset() { this.low = 0; this.lost = false; this.quality = 1; }

  update(dt, pos) {
    this.time += dt;
    const a = this.antenna;
    this.distance = a.distanceTo(pos);

    // 1. portée
    let q = 1 - smoothstep(RANGE_START * this.rangeK, RANGE_END * this.rangeK, this.distance);

    // 2. visibilité directe : le relief (et les haies, ~6 m) coupe-t-il la ligne antenne → drone ?
    const N = 24;
    let blocked = 0;
    for (let i = 1; i < N; i++) {
      const t = i / N;
      const x = a.x + (pos.x - a.x) * t, z = a.z + (pos.z - a.z) * t;
      const lineY = a.y + (pos.y - a.y) * t;
      // haies / maisons : ~3 m, sauf tout près des extrémités (le drone posé voit l'antenne)
      const ends = Math.min(t, 1 - t) * this.distance;
      const ground = getHeight(x, z) + 3 * smoothstep(6, 40, ends);
      if (ground > lineY) blocked++;
    }
    this.masked = blocked / (N - 1);
    q *= 1 - 0.85 * Math.min(1, this.masked * 2.5);

    // 3. brouillage ennemi au-delà de la ligne de front
    const north = frontZ(pos.x) - pos.z; // > 0 : côté ennemi
    this.jam = smoothstep(-40, 480, north) * 0.62; // les cibles sont 175 à 430 m au-delà du front
    q -= this.jam;

    // 4. petites fluctuations
    q += 0.06 * noise2(this.time * 0.7, 0.3, 4.2) - 0.02;

    this.quality = THREE.MathUtils.clamp(q, 0, 1);
    this.low = this.quality < LOST_LEVEL ? this.low + dt : 0;
    if (this.low > LOST_DELAY) this.lost = true;
    return this.quality;
  }

  // intensité des interférences vidéo (0..1)
  get noise() {
    if (this.lost) return 1;
    const n = 1 - this.quality;
    return Math.min(1, Math.pow(Math.max(0, n - 0.15) / 0.85, 1.3));
  }
}
