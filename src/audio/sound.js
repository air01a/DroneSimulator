// Sons du jeu, entendus depuis la caméra dans les vues du drone, et depuis le poste du pilote en vue base.
// Les frappes s'entendent avec le retard du son. Enregistrements : assets/sounds (tools/make_sounds.py) ; règles : soundRules.js.
import { weather } from '../world/weather.js';
import { map } from '../world/maps.js';
import { heard, panOf, ENGINES, ENEMY_ENGINES, doppler, engineRate, playRate } from './soundRules.js';

export const VOLUMES = { off: 0, low: 0.35, normal: 0.8 };
const ENEMIES = 3; // drones ennemis audibles en même temps
const MAX_VOICES = 110, MAX_SHOTS = 80; // sons simultanés ; les tirs laissent de la place aux explosions
const SHOTS = {
  near: ['blast_near_1', 'blast_near_2', 'blast_near_3'], far: ['blast_far_1', 'blast_far_2', 'blast_far_3'],
  rifle: ['rifle_1', 'rifle_2', 'rifle_3'], cannon: ['cannon_1', 'cannon_2'],
};
const LOOPS = ['wind', 'rain', 'drone_fpv', 'drone_camera', 'drone_heavy', 'drone_plane', 'drone_scooter'];
const rr = (a, b) => a + (b - a) * Math.random();

const saved = (() => { try { return localStorage.getItem('drone.sound'); } catch { return null; } })();

export class Sound {
  constructor(base) {
    this.base = base;   // { pad, yaw } : position et orientation du pilote
    this.ear = { x: 0, y: 0, z: 0, yaw: 0 }; // point d'écoute, voir listen()
    this.listen(null);
    this.level = Object.hasOwn(VOLUMES, saved ?? '') ? saved : 'normal';
    this.ctx = null;    // créé au premier clic : le navigateur interdit le son avant
    this.voices = 0;
    this.beepT = 0; this.wasLost = false;
    this.rumbleT = 10;
    // fichiers demandés dès maintenant, décodés au premier clic ; un son introuvable reste muet, le jeu continue
    this.files = new Map([...Object.values(SHOTS).flat(), ...LOOPS].map((n) => [n, fetch(`assets/sounds/${n}.ogg`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .catch((e) => { console.warn(`Son introuvable : ${n}`, e); return null; })]));
  }

  // place l'oreille sur la caméra, ou au poste du pilote si camera est absente
  listen(camera) {
    const e = this.ear;
    if (!camera) { const { pad, yaw } = this.base; e.x = pad.x; e.y = pad.y; e.z = pad.z; e.yaw = yaw; return; }
    const { x, y, z, w } = camera.quaternion;
    e.x = camera.position.x; e.y = camera.position.y; e.z = camera.position.z;
    // cap tiré de l'axe droite de la caméra : reste défini quand elle regarde à la verticale
    e.yaw = Math.atan2(-2 * (x * z - w * y), 1 - 2 * (y * y + z * z));
  }

  // tampon audio large : une image de jeu trop longue ne doit pas trouer le son (grésillement)
  start(ctx = new AudioContext({ latencyHint: 0.08 })) {
    if (this.ctx) { if (!document.hidden) this.ctx.resume?.(); return; }
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = VOLUMES[this.level];
    const comp = ctx.createDynamicsCompressor(); // évite la saturation quand tout explose, sans toucher aux sons ordinaires
    comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 10; comp.attack.value = 0.002; comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);

    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    this.wind = gain(0); this.wind.connect(this.master);
    this.rain = gain(0); this.rain.connect(this.master);
    const makeMotor = () => {
      const m = { gain: gain(0), filter: ctx.createBiquadFilter(), pan: ctx.createStereoPanner(), src: null, loop: '' };
      m.filter.type = 'lowpass';
      m.filter.connect(m.gain).connect(m.pan).connect(this.master);
      return m;
    };
    this.motor = makeMotor();
    this.enemies = Array.from({ length: ENEMIES }, makeMotor);
    this.buf = {};
    this.ready = this.load();
    // jeu en arrière-plan : la boucle s'arrête, le son aussi
    document.addEventListener('visibilitychange', () => (document.hidden ? ctx.suspend() : ctx.resume()));
  }

  async load() {
    await Promise.all([...this.files].map(async ([name, file]) => {
      const data = await file;
      if (data) this.buf[name] = await this.ctx.decodeAudioData(data).catch((e) => { console.warn(`Son illisible : ${name}`, e); });
    }));
    this.files.clear();
    this.loop('wind', this.wind);
    this.loop('rain', this.rain);
  }

  loop(name, out) {
    if (!this.buf[name]) return null;
    const s = this.ctx.createBufferSource();
    s.buffer = this.buf[name]; s.loop = true;
    s.connect(out); s.start(0, Math.random() * s.buffer.duration);
    return s;
  }

  // met l'enregistrement du moteur e sur le canal m
  engine(m, e) {
    if (m.src && m.loop === e.loop) return;
    m.src?.stop(); m.src?.disconnect();
    m.loop = e.loop;
    m.src = this.loop(`drone_${e.loop}`, m.filter);
  }

  setLevel(level) {
    this.level = level;
    if (this.ctx) this.master.gain.setTargetAtTime(VOLUMES[level], this.ctx.currentTime, 0.03);
    try { localStorage.setItem('drone.sound', level); } catch { /* stockage indisponible */ }
  }

  // joue un échantillon émis en p, avec le retard, l'affaiblissement et la direction dus à la distance
  emit(kind, p, vol, rate, ref, pow) {
    const names = SHOTS[kind], buffer = this.buf[names[Math.floor(Math.random() * names.length)]];
    if (!buffer) return;
    const { ear, ctx } = this;
    const dx = p.x - ear.x, dz = p.z - ear.z;
    const h = heard(Math.hypot(dx, p.y - ear.y, dz), ref, pow);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    s.buffer = buffer;
    s.playbackRate.value = rate;
    f.type = 'lowpass'; f.frequency.value = h.cutoff;
    g.gain.value = vol * h.gain;
    pan.pan.value = panOf(dx, dz, ear.yaw);
    s.connect(f).connect(g).connect(pan).connect(this.master);
    this.voices++;
    s.onended = () => { this.voices--; pan.disconnect(); };
    s.start(ctx.currentTime + h.delay);
  }

  get silent() { return !this.ctx || this.level === 'off' || this.ctx.state === 'suspended'; }

  // explosion de taille k (1 : charge du FPV) ; plus elle est grosse, plus elle est grave et forte
  blast(p, k = 1) {
    if (this.silent || this.voices >= MAX_VOICES) return;
    const d = Math.hypot(p.x - this.ear.x, p.y - this.ear.y, p.z - this.ear.z);
    const near = Math.exp(-d / 180), vol = 0.9 * Math.min(1.7, k ** 0.6), rate = rr(0.9, 1.1) / Math.max(0.6, k) ** 0.25;
    if (near > 0.05) this.emit('near', p, vol * Math.sqrt(near), rate, 60, 0.6);
    this.emit('far', p, vol * Math.sqrt(1 - near), rate, 60, 0.6);
  }

  // coup de feu ; heavy : canon de 23 mm
  shot(p, heavy) {
    if (this.silent || this.voices >= MAX_SHOTS) return;
    if (heavy) this.emit('cannon', p, 0.7, rr(0.94, 1.06), 60, 0.75);
    else this.emit('rifle', p, 0.35, rr(0.88, 1.12), 45, 0.85);
  }

  // coup étouffé du drone tireur
  muffled(p) { if (!this.silent) this.emit('rifle', p, 0.22, rr(0.6, 0.66), 14, 1.1); }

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

  // moteurs des drones ennemis en vol, les plus proches de l'oreille d'abord ; chacun garde son canal d'une image à l'autre
  updateEnemies(list) {
    const t = this.ctx.currentTime, { ear } = this;
    const near = list.map((o) => ({ o, d: Math.hypot(o.x - ear.x, o.y - ear.y, o.z - ear.z) })).sort((a, b) => a.d - b.d).slice(0, ENEMIES);
    for (const m of this.enemies) if (m.o && !near.some((n) => n.o === m.o)) { m.o = null; m.gain.gain.setTargetAtTime(0, t, 0.08); }
    for (const { o, d } of near) {
      let m = this.enemies.find((c) => c.o === o);
      const fresh = !m;
      if (fresh) { m = this.enemies.find((c) => !c.o); m.o = o; }
      const e = ENEMY_ENGINES[o.plan.orbit ? 'scout' : 'attack'], h = heard(d, 90, 1.05), k = doppler(o.pos, o.vel, ear);
      this.engine(m, e);
      const set = (param, v, tau) => (fresh ? param.setValueAtTime(v, t) : param.setTargetAtTime(v, t, tau));
      if (m.src) set(m.src.playbackRate, e.rate * k, 0.08);
      set(m.filter.frequency, h.cutoff, 0.1);
      set(m.pan.pan, panOf(o.x - ear.x, o.z - ear.z, ear.yaw), 0.1);
      m.gain.gain.setTargetAtTime(0.5 * e.vol * h.gain, t, 0.12);
    }
  }

  update(dt, drone, link, enemies = []) {
    if (this.silent) return;
    const t = this.ctx.currentTime, { ear } = this, m = this.motor;
    // moteur du drone
    const e = ENGINES[drone.type], r = engineRate(drone);
    const dx = drone.pos.x - ear.x, dz = drone.pos.z - ear.z, h = heard(Math.hypot(dx, drone.pos.y - ear.y, dz), 30, 1);
    this.engine(m, e);
    const pusher = drone.type === 'vtol' && drone.cruise ? 1.15 : 1; // VTOL en croisière : une seule hélice, plus aiguë
    m.gain.gain.setTargetAtTime(r ? 0.5 * e.vol * h.gain * Math.min(1.3, 0.3 + 0.7 * r) : 0, t, 0.06);
    m.filter.frequency.setTargetAtTime(h.cutoff, t, 0.1);
    m.pan.pan.setTargetAtTime(panOf(dx, dz, ear.yaw) * Math.min(1, Math.hypot(dx, dz) / 15), t, 0.1);
    if (r) m.src?.playbackRate.setTargetAtTime(e.rate * pusher * playRate(r), t, 0.05);
    this.updateEnemies(enemies);
    // vent qui respire
    const k = Math.hypot(weather.wind.x, weather.wind.z) / 2.3;
    this.wind.gain.setTargetAtTime((0.14 + 0.06 * Math.sin(t * 0.21) + 0.035 * Math.sin(t * 0.57 + 1)) * (0.4 + 0.6 * k * k ** 0.4), t, 0.5);
    this.rain.gain.setTargetAtTime(0.35 * weather.rain, t, 0.5);
    // la guerre au loin : grondements au nord, à plusieurs kilomètres
    this.rumbleT -= dt;
    if (!map.peaceful && this.rumbleT <= 0 && this.voices < MAX_SHOTS) {
      this.rumbleT = rr(9, 32);
      const d = rr(2000, 4500), a = rr(-1.3, 1.3);
      const p = { x: ear.x + Math.sin(a) * d, y: ear.y, z: ear.z - Math.cos(a) * d };
      for (let i = 0, n = Math.random() < 0.4 ? 3 : 1; i < n; i++) setTimeout(() => { if (!this.silent) this.emit('far', p, rr(0.6, 1), rr(0.7, 0.95), 60, 0.6); }, i * rr(500, 1100));
    }
    // radiocommande : deux bips par seconde quand le signal est critique, trois notes quand il est perdu
    if (link.lost && !this.wasLost) [880, 660, 440].forEach((f, i) => this.beep(f, i * 0.16, 0.11));
    this.wasLost = link.lost;
    this.beepT -= dt;
    if (drone.state === 'flying' && !link.lost && link.quality < 0.3 && this.beepT <= 0) { this.beepT = 0.5; this.beep(1900); }
  }
}
