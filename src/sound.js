// Sons du jeu, entendus par le PILOTE dans sa tranchée, quelle que soit la vue : le retour vidéo du drone est muet.
// Le drone s'éloigne donc en silence, et ses frappes s'entendent avec le retard du son. Échantillons : soundSynth.js.
import { blastNear, blastFar, rifle, cannon, hiss, heard, panOf, ENGINES, ENEMY_ENGINES, doppler, engineRate } from './soundSynth.js';

export const VOLUMES = { off: 0, low: 0.35, normal: 0.8 };
const ENEMIES = 3; // drones ennemis audibles en même temps
const MAX_VOICES = 110, MAX_SHOTS = 80; // sons simultanés ; les tirs laissent de la place aux explosions
const rr = (a, b) => a + (b - a) * Math.random();

const saved = (() => { try { return localStorage.getItem('drone.sound'); } catch { return null; } })();

export class Sound {
  constructor(base) {
    this.base = base;   // { pad, yaw } : position et orientation du pilote
    this.level = Object.hasOwn(VOLUMES, saved ?? '') ? saved : 'normal';
    this.ctx = null;    // créé au premier clic : le navigateur interdit le son avant
    this.voices = 0;
    this.beepT = 0; this.wasLost = false;
    this.rumbleT = 10;
  }

  start(ctx = new AudioContext()) {
    if (this.ctx) { if (!document.hidden) this.ctx.resume?.(); return; }
    this.ctx = ctx;
    const rate = ctx.sampleRate;
    const buf = (data) => { const b = ctx.createBuffer(1, data.length, rate); b.copyToChannel(data, 0); return b; };
    this.buf = {
      near: [1, 11].map((s) => buf(blastNear(rate, s))), far: [2, 12, 22].map((s) => buf(blastFar(rate, s))),
      rifle: [3, 13].map((s) => buf(rifle(rate, s))), cannon: [4, 14].map((s) => buf(cannon(rate, s))),
    };
    this.master = ctx.createGain();
    this.master.gain.value = VOLUMES[this.level];
    const comp = ctx.createDynamicsCompressor(); // évite la saturation quand tout explose
    this.master.connect(comp).connect(ctx.destination);

    const loop = (data) => { const s = ctx.createBufferSource(); s.buffer = buf(data); s.loop = true; s.start(); return s; };
    // vent
    this.wind = ctx.createGain();
    this.wind.gain.value = 0.05;
    loop(hiss(rate, 7, 320, 5)).connect(this.wind).connect(this.master);
    // moteurs : trois notes désaccordées et le souffle des hélices
    const air = hiss(rate, 3, 1400, 6);
    const makeMotor = () => {
      const m = { gain: ctx.createGain(), filter: ctx.createBiquadFilter(), pan: ctx.createStereoPanner(), osc: [], air: ctx.createGain() };
      m.gain.gain.value = 0;
      m.filter.type = 'lowpass';
      for (let i = 0; i < 3; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sawtooth'; g.gain.value = 0.16;
        o.connect(g).connect(m.filter); o.start();
        m.osc.push(o);
      }
      loop(air).connect(m.air).connect(m.filter);
      m.filter.connect(m.gain).connect(m.pan).connect(this.master);
      return m;
    };
    this.motor = makeMotor();
    this.enemies = Array.from({ length: ENEMIES }, makeMotor);
    // jeu en arrière-plan : la boucle s'arrête, le son aussi
    document.addEventListener('visibilitychange', () => (document.hidden ? ctx.suspend() : ctx.resume()));
  }

  setLevel(level) {
    this.level = level;
    if (this.ctx) this.master.gain.setTargetAtTime(VOLUMES[level], this.ctx.currentTime, 0.03);
    try { localStorage.setItem('drone.sound', level); } catch { /* stockage indisponible */ }
  }

  // joue un échantillon émis en p, avec le retard, l'affaiblissement et la direction dus à la distance
  emit(buffers, p, vol, rate, ref, pow) {
    const { pad, yaw } = this.base, ctx = this.ctx;
    const dx = p.x - pad.x, dz = p.z - pad.z;
    const h = heard(Math.hypot(dx, p.y - pad.y, dz), ref, pow);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    s.buffer = buffers[Math.floor(Math.random() * buffers.length)];
    s.playbackRate.value = rate;
    f.type = 'lowpass'; f.frequency.value = h.cutoff;
    g.gain.value = vol * h.gain;
    pan.pan.value = panOf(dx, dz, yaw);
    s.connect(f).connect(g).connect(pan).connect(this.master);
    this.voices++;
    s.onended = () => { this.voices--; pan.disconnect(); };
    s.start(ctx.currentTime + h.delay);
  }

  get silent() { return !this.ctx || this.level === 'off' || this.ctx.state === 'suspended'; }

  // explosion de taille k (1 : charge du FPV) ; plus elle est grosse, plus elle est grave et forte
  blast(p, k = 1) {
    if (this.silent || this.voices >= MAX_VOICES) return;
    const d = Math.hypot(p.x - this.base.pad.x, p.z - this.base.pad.z);
    const near = Math.exp(-d / 180), vol = 0.9 * Math.min(1.7, k ** 0.6), rate = rr(0.9, 1.1) / Math.max(0.6, k) ** 0.25;
    if (near > 0.05) this.emit(this.buf.near, p, vol * Math.sqrt(near), rate, 60, 0.6);
    this.emit(this.buf.far, p, vol * Math.sqrt(1 - near), rate, 60, 0.6);
  }

  // coup de feu ; heavy : canon de 23 mm
  shot(p, heavy) {
    if (this.silent || this.voices >= MAX_SHOTS) return;
    if (heavy) this.emit(this.buf.cannon, p, 0.7, rr(0.94, 1.06), 60, 0.75);
    else this.emit(this.buf.rifle, p, 0.35, rr(0.88, 1.12), 45, 0.85);
  }

  // bip de la radiocommande
  beep(freq, at = 0, len = 0.07) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.07, t + 0.005);
    g.gain.setValueAtTime(0.07, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.015);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + len + 0.03);
  }

  // batterie faible : deux bips graves
  battery() { if (!this.silent) [620, 620].forEach((f, i) => this.beep(f, i * 0.22, 0.14)); }

  // moteurs des drones ennemis en vol, les plus proches du pilote d'abord ; chacun garde son canal d'une image à l'autre
  updateEnemies(list) {
    const t = this.ctx.currentTime, { pad, yaw } = this.base;
    const near = list.map((o) => ({ o, d: Math.hypot(o.x - pad.x, o.y - pad.y, o.z - pad.z) })).sort((a, b) => a.d - b.d).slice(0, ENEMIES);
    for (const m of this.enemies) if (m.o && !near.some((n) => n.o === m.o)) { m.o = null; m.gain.gain.setTargetAtTime(0, t, 0.08); }
    for (const { o, d } of near) {
      let m = this.enemies.find((c) => c.o === o);
      const fresh = !m;
      if (fresh) { m = this.enemies.find((c) => !c.o); m.o = o; }
      const e = ENEMY_ENGINES[o.plan.orbit ? 'scout' : 'attack'], h = heard(d, 90, 1.05), k = doppler(o.pos, o.vel, pad);
      const set = (param, v, tau) => (fresh ? param.setValueAtTime(v, t) : param.setTargetAtTime(v, t, tau));
      m.osc.forEach((osc, i) => set(osc.frequency, e.f * k * e.spread[i], 0.08));
      set(m.filter.frequency, Math.min(h.cutoff, e.f * 12), 0.1);
      set(m.pan.pan, panOf(o.x - pad.x, o.z - pad.z, yaw), 0.1);
      m.air.gain.setTargetAtTime(e.air, t, 0.1);
      m.gain.gain.setTargetAtTime(0.5 * e.vol * h.gain, t, 0.12);
    }
  }

  update(dt, drone, link, enemies = []) {
    if (this.silent) return;
    const t = this.ctx.currentTime, { pad, yaw } = this.base, m = this.motor;
    // moteur du drone, entendu depuis la base
    const e = ENGINES[drone.type], r = engineRate(drone);
    const dx = drone.pos.x - pad.x, dz = drone.pos.z - pad.z, h = heard(Math.hypot(dx, drone.pos.y - pad.y, dz), 18, 1.15);
    const pusher = drone.type === 'vtol' && drone.cruise ? 1.6 : 1; // VTOL en croisière : une seule hélice, plus aiguë
    m.gain.gain.setTargetAtTime(r ? 0.5 * e.vol * h.gain * Math.min(1.3, 0.3 + 0.7 * r) : 0, t, 0.06);
    m.filter.frequency.setTargetAtTime(Math.min(h.cutoff, e.f * 9), t, 0.1);
    m.pan.pan.setTargetAtTime(panOf(dx, dz, yaw) * Math.min(1, Math.hypot(dx, dz) / 15), t, 0.1);
    m.air.gain.setTargetAtTime(e.air * r, t, 0.08);
    if (r) m.osc.forEach((o, i) => o.frequency.setTargetAtTime(e.f * pusher * r * e.spread[i], t, 0.05));
    this.updateEnemies(enemies);
    // vent qui respire
    this.wind.gain.setTargetAtTime(0.05 + 0.025 * Math.sin(t * 0.21) + 0.015 * Math.sin(t * 0.57 + 1), t, 0.5);
    // la guerre au loin : grondements au nord, à plusieurs kilomètres
    this.rumbleT -= dt;
    if (this.rumbleT <= 0 && this.voices < MAX_SHOTS) {
      this.rumbleT = rr(9, 32);
      const d = rr(2000, 4500), a = rr(-1.3, 1.3);
      const p = { x: pad.x + Math.sin(a) * d, y: pad.y, z: pad.z - Math.cos(a) * d };
      for (let i = 0, n = Math.random() < 0.4 ? 3 : 1; i < n; i++) setTimeout(() => { if (!this.silent) this.emit(this.buf.far, p, rr(0.6, 1), rr(0.7, 0.95), 60, 0.6); }, i * rr(500, 1100));
    }
    // radiocommande : deux bips par seconde quand le signal est critique, trois notes quand il est perdu
    if (link.lost && !this.wasLost) [880, 660, 440].forEach((f, i) => this.beep(f, i * 0.16, 0.11));
    this.wasLost = link.lost;
    this.beepT -= dt;
    if (drone.state === 'flying' && !link.lost && link.quality < 0.3 && this.beepT <= 0) { this.beepT = 0.5; this.beep(1900); }
  }
}
