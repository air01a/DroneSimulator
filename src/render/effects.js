// Colonnes de fumée et feux sur les épaves et maisons en flammes.
import * as THREE from 'three';
import { weather } from '../world/weather.js';
import { sensorUniforms } from './sensors.js';
import { SmokeShadow } from './smokeLight.js';

const WIND = weather.wind; // m/s, tenu à jour par la météo

function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 14; i++) {
    const x = 64 + (Math.random() - 0.5) * 50, y = 64 + (Math.random() - 0.5) * 50, r = 20 + Math.random() * 30;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalCompositeOperation = 'destination-in';
  const m = g.createRadialGradient(64, 64, 28, 64, 64, 64);
  m.addColorStop(0, 'rgba(0,0,0,1)');
  m.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = m;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function fireTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,240,200,1)');
  gr.addColorStop(0.3, 'rgba(255,150,40,0.8)');
  gr.addColorStop(1, 'rgba(255,60,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// langue de flamme : goutte étirée vers le haut, cœur blanc (teinte donnée par la couleur du sprite)
function flameTexture() {
  // carré (rendu en points) : langue étroite qui s'effile vers le haut, plusieurs pointes
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const y = 104 - i * 10, r = 24 - i * 2.4, x = 64 + Math.sin(i * 1.7) * (3 + i);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.5)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.18)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(x, y, r * 0.7, r, 0, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

// couleur d'une flamme selon son âge (0 → 1) : blanc-jaune, orange, rouge sombre (mélange additif)
const _fc = new THREE.Color();
function flameColor(u, k = 1) {
  // dégradé continu : jaune vif → orange → rouge sombre
  if (u < 0.35) { const t = u / 0.35; _fc.setRGB(2.1 - 0.3 * t, 1.25 - 0.55 * t, 0.4 - 0.25 * t); }
  else { const t = Math.min(1, (u - 0.35) / 0.65); _fc.setRGB(1.8 - 1.0 * t, 0.7 - 0.5 * t, 0.15 - 0.11 * t); }
  return _fc.multiplyScalar(k);
}

// Rendu des flammes : un nuage de points par émetteur (un seul appel de dessin), taille et couleur par particule
const flameUniforms = { halfH: { value: 400 } };
function flamePointsMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, halfH: flameUniforms.halfH, uHaze: sensorUniforms.uHaze },
    vertexShader: `
      attribute float size; attribute vec4 tint;
      varying vec4 vTint;
      uniform float halfH;
      void main() {
        vTint = tint;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = size * projectionMatrix[1][1] * halfH / max(0.1, -mv.z);
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform float uHaze;
      varying vec4 vTint;
      void main() {
        vec4 t = texture2D(map, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y));
        float hz = uHaze / gl_FragCoord.w;
        gl_FragColor = vec4(vTint.rgb, t.a * vTint.a * exp(-hz * hz));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// Émetteur de flammes : particules recyclées, émises en continu (taux par seconde)
class FlameEmitter {
  constructor(scene, tex, opts) {
    this.o = opts;
    this.rate = opts.rate;
    this.acc = 0;
    const n = opts.max;
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.tint = new Float32Array(n * 4);
    this.vel = Array.from({ length: n }, () => new THREE.Vector3());
    this.age = new Float32Array(n);
    this.life = new Float32Array(n);
    this.s = new Float32Array(n);
    this.live = new Uint8Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 4).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, flamePointsMaterial(tex));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.scene = scene;
    this.next = 0;
  }

  spawn() {
    const i = this.next++ % this.n, o = this.o, R = Math.random;
    o.origin(_v2);
    this.pos[i * 3] = _v2.x; this.pos[i * 3 + 1] = _v2.y; this.pos[i * 3 + 2] = _v2.z;
    o.velocity(this.vel[i]);
    this.age[i] = 0;
    this.life[i] = o.life[0] + R() * (o.life[1] - o.life[0]);
    this.s[i] = o.size[0] + R() * (o.size[1] - o.size[0]);
    this.live[i] = 1;
  }

  update(dt, intensity = 1) {
    this.acc += this.rate * intensity * dt;
    while (this.acc >= 1) { this.acc -= 1; this.spawn(); }
    const buoy = this.o.buoy ?? 2;
    for (let i = 0; i < this.n; i++) {
      if (!this.live[i]) { this.size[i] = 0; continue; }
      this.age[i] += dt;
      const u = this.age[i] / this.life[i];
      if (u >= 1) { this.live[i] = 0; this.size[i] = 0; continue; }
      const v = this.vel[i];
      v.x += WIND.x * 0.6 * dt; v.z += WIND.z * 0.6 * dt; v.y += buoy * dt;
      this.pos[i * 3] += v.x * dt; this.pos[i * 3 + 1] += v.y * dt; this.pos[i * 3 + 2] += v.z * dt;
      // grandit puis se resserre en montant ; scintille
      this.size[i] = this.s[i] * 1.3 * Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.08)) * (0.85 + Math.random() * 0.3);
      const c = flameColor(u, Math.min(1, intensity));
      this.tint.set([c.r, c.g, c.b, (1 - u) * (this.o.alpha ?? 0.9)], i * 4);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.size.needsUpdate = a.tint.needsUpdate = true;
  }

  get active() { return this.live.some((x) => x); }

  dispose() {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
const _v2 = new THREE.Vector3();

// Braises / étincelles : nuage de points additifs qui montent en tourbillonnant
class Embers {
  constructor(scene, tex, n, spawnFn) {
    this.n = n;
    this.spawnFn = spawnFn;
    this.pos = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.vel = Array.from({ length: n }, () => new THREE.Vector3());
    this.age = new Float32Array(n).fill(1e9);
    this.life = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      map: tex, size: 0.16, sizeAttenuation: true, vertexColors: true, transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.scene = scene;
    this.rate = 0;
    this.acc = 0;
    this.next = 0;
  }

  // gerbe instantanée (explosion de munitions) : n braises lancées depuis p, vitesse v
  burst(p, count, speed) {
    for (let i = 0; i < count; i++) {
      const j = this.next++ % this.n;
      this.pos.set([p.x, p.y, p.z], j * 3);
      this.vel[j].set(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.age[j] = 0; this.life[j] = 1 + Math.random() * 1.5;
    }
  }

  update(dt, time) {
    this.acc += this.rate * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      const j = this.next++ % this.n;
      const o = this.spawnFn(_v1, this.vel[j]);
      this.pos.set([o.x, o.y, o.z], j * 3);
      this.age[j] = 0; this.life[j] = 1.5 + Math.random() * 2;
    }
    for (let j = 0; j < this.n; j++) {
      const u = this.age[j] / this.life[j];
      if (u >= 1) { this.col[j * 3] = this.col[j * 3 + 1] = this.col[j * 3 + 2] = 0; continue; }
      this.age[j] += dt;
      const v = this.vel[j];
      v.y += (1.5 - 9.81 * 0.25) * dt; // les braises légères montent, les étincelles retombent un peu
      v.x += (WIND.x + Math.sin(time * 3 + j) * 1.5) * dt * 0.8;
      v.z += (WIND.z + Math.cos(time * 2.6 + j * 1.7) * 1.5) * dt * 0.8;
      v.multiplyScalar(Math.exp(-0.6 * dt));
      this.pos[j * 3] += v.x * dt; this.pos[j * 3 + 1] += v.y * dt; this.pos[j * 3 + 2] += v.z * dt;
      const f = (1 - u) * (0.7 + Math.random() * 0.6);
      this.col[j * 3] = 2.2 * f; this.col[j * 3 + 1] = 0.9 * f * (1 - u * 0.6); this.col[j * 3 + 2] = 0.25 * f * (1 - u);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
}
const _v1 = new THREE.Vector3();

// Incendie de véhicule : flammes sur toute la caisse, lueur à la base, braises, épaisse fumée noire, lumière vacillante.
// Très violent au début (carburant, munitions), il se calme ensuite mais ne s'éteint pas.
class VehicleFire {
  constructor(scene, tex, v) {
    const R = Math.random;
    this.v = v; // { x, y, z, h, hl, hw, rot }
    this.t = 0;
    const c = Math.cos(v.rot ?? 0), s = Math.sin(v.rot ?? 0);
    const onHull = (o, spread = 1) => {
      const lx = (R() - 0.5) * 2 * v.hl * 0.8 * spread, lz = (R() - 0.5) * 2 * v.hw * 0.8 * spread;
      return o.set(v.x + lx * c + lz * s, v.y + v.h * (0.78 + R() * 0.3), v.z - lx * s + lz * c); // au-dessus de la caisse
    };
    this.flames = new FlameEmitter(scene, tex.flame, {
      max: 60, rate: 46, life: [0.55, 1.2], size: [1.0, 2.6], buoy: 2.5, alpha: 0.55,
      origin: (o) => onHull(o),
      velocity: (vel) => vel.set((R() - 0.5) * 0.8, 1.6 + R() * 1.8, (R() - 0.5) * 0.8),
    });
    // lueur à la base (sprites larges, pulsants)
    this.glow = [0, 1].map(() => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.fire, color: 0xff7a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      sp.position.set(v.x + (R() - 0.5) * v.hl, v.y + v.h * 0.55, v.z + (R() - 0.5) * v.hw);
      scene.add(sp);
      return sp;
    });
    this.embers = new Embers(scene, tex.dot, 120, (o, vel) => {
      vel.set((R() - 0.5) * 2, 2.5 + R() * 3.5, (R() - 0.5) * 2);
      return onHull(o, 0.6);
    });
    this.embers.rate = 30;
    this.smoke = new SmokeColumn(scene, { x: v.x, y: v.y + v.h * 0.9, z: v.z, scale: 1.25, fire: false }, tex.smoke, tex.fire);
    this.heat = 1.6; // intensité : 1,6 au début, puis ~0,7
    this.light = null; // lumière prêtée par Effects (les plus proches de la caméra)
  }

  get pos() { return _v1.set(this.v.x, this.v.y + this.v.h, this.v.z); }

  update(dt, time) {
    this.t += dt;
    this.heat = 0.7 + 0.9 * Math.exp(-this.t / 25);
    const flick = 0.8 + 0.2 * Math.sin(time * 13.1) * Math.sin(time * 7.7 + 1) + Math.random() * 0.15;
    this.flames.update(dt, this.heat);
    this.embers.rate = 30 * this.heat;
    this.embers.update(dt, time);
    this.smoke.update(dt, time);
    this.glow.forEach((g, i) => {
      const sz = (2.4 + Math.sin(time * (5 + i) + i) * 0.3) * Math.min(1.2, this.heat) * (this.v.hl / 3);
      g.scale.set(sz * 1.4, sz * 0.8, 1);
      g.material.opacity = 0.28 * flick;
    });
    if (this.light) {
      this.light.position.set(this.v.x, this.v.y + this.v.h + 1.2, this.v.z);
      this.light.intensity = 900 * this.heat * flick;
    }
  }
}

class SmokeColumn {
  constructor(scene, spot, smokeTex, fireTex) {
    this.base = new THREE.Vector3(spot.x, spot.y, spot.z);
    this.k = spot.scale ?? 1;
    this.light = null; // lumière prêtée par Effects la nuit
    this.parts = [];
    const N = 36;
    for (let i = 0; i < N; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex, color: 0x222222, transparent: true, depthWrite: false, opacity: 0,
        rotation: Math.random() * Math.PI * 2,
      });
      const sp = new THREE.Sprite(mat);
      scene.add(sp);
      const life = 10 + Math.random() * 6;
      const p = { sp, life, age: (i / N) * life, ox: 0, oz: 0, spin: (Math.random() - 0.5) * 0.3 };
      this.respawn(p);
      this.parts.push(p);
    }
    this.fires = [];
    for (let i = 0; i < (spot.fire === false ? 0 : 2); i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: fireTex, color: 0xffb070, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: false,
      }));
      sp.position.copy(this.base).add(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.3, (Math.random() - 0.5) * 1.5));
      scene.add(sp);
      this.fires.push(sp);
    }
  }

  get pos() { return this.base; }

  respawn(p) {
    p.ox = (Math.random() - 0.5) * 1.6 * this.k;
    p.oz = (Math.random() - 0.5) * 1.6 * this.k;
  }

  update(dt, time) {
    const k = this.k;
    for (const p of this.parts) {
      p.age += dt;
      if (p.age > p.life) { p.age -= p.life; this.respawn(p); }
      const a = p.age, u = a / p.life;
      const drift = a * (0.3 + u);
      p.sp.position.set(
        this.base.x + p.ox + WIND.x * drift,
        this.base.y + (2.6 * a - 0.035 * a * a) * k,
        this.base.z + p.oz + WIND.z * drift
      );
      const size = (1.5 + a * 1.3) * k;
      p.sp.scale.set(size, size, 1);
      const m = p.sp.material;
      m.opacity = Math.min(1, a / 0.8) * Math.pow(1 - u, 1.6) * 0.6;
      const g = 0.04 + 0.2 * u;
      m.color.setRGB(g, g, g * 0.97);
      m.rotation += p.spin * dt;
    }
    if (this.light) {
      this.light.position.copy(this.base).y += 1.5 * k;
      this.light.intensity = 260 * k * (0.85 + 0.15 * Math.sin(time * 11.3) + Math.random() * 0.1);
    }
    this.fires.forEach((f, i) => {
      const s = (1.8 + Math.sin(time * 17 + i * 2) * 0.35 + Math.random() * 0.3) * k;
      f.scale.set(s, s * 1.3, 1);
      f.material.opacity = 0.7 + Math.random() * 0.3;
    });
  }
}

// Explosion (ou gerbe d'eau) : flash, boules de feu, fumée, débris qui retombent
class Burst {
  constructor(scene, pos, tex, light, getHeight, water, k = 1, shell = false) {
    this.k = k;
    this.scene = scene;
    this.parts = [];
    this.debris = [];
    this.light = light;
    this.getHeight = getHeight;
    this.t = 0;
    const R = Math.random;
    const sprite = (map, color, additive) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map, color, transparent: true, depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !additive,
      }));
      sp.position.copy(pos);
      scene.add(sp);
      return sp;
    };
    const rnd = (k) => new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(k);

    if (water) {
      for (let i = 0; i < 16; i++) {
        this.parts.push({ sp: sprite(tex.smoke, 0xdfe6e8, false), vel: rnd(2).add(new THREE.Vector3(0, 5 + R() * 6, 0)),
          life: 1.2 + R(), s0: 0.6, s1: 3.5, a0: 0.8, grav: 9 });
      }
    } else {
      this.parts.push({ sp: sprite(tex.fire, 0xffffff, true), vel: new THREE.Vector3(), life: 0.25, s0: 4, s1: 14, a0: 1 });
      for (let i = 0; i < 12; i++) {
        this.parts.push({ sp: sprite(tex.fire, 0xff9040, true), vel: rnd(3 + R() * 6).add(new THREE.Vector3(0, 2, 0)),
          life: 0.5 + R() * 0.6, s0: 1.5, s1: 4.5, a0: 1, drag: 3 });
      }
      for (let i = 0; i < 10; i++) {
        const grey = 0x3a3632 + (i % 3) * 0x0c0b0a;
        this.parts.push({ sp: sprite(tex.smoke, grey, false), vel: rnd(2).add(new THREE.Vector3(0, 2 + R() * 2.5, 0)),
          life: 4 + R() * 4, s0: 1.2, s1: 8, a0: 0.42, delay: 0.1 + R() * 0.3, drag: 0.6 });
      }
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6, metalness: 0.4 });
      for (let i = 0; i < (k < 1 || shell ? 0 : 16); i++) {
        const m = new THREE.Mesh(geo, mat);
        m.scale.set(0.03 + R() * 0.08, 0.01 + R() * 0.03, 0.03 + R() * 0.1);
        m.position.copy(pos);
        m.castShadow = true;
        scene.add(m);
        this.debris.push({ m, vel: rnd(4 + R() * 9).add(new THREE.Vector3(0, 4, 0)), spin: rnd(15), rest: false });
      }
      // obus : gerbe de terre projetée vers le haut
      for (let i = 0; i < (shell ? 9 : 0); i++) {
        this.parts.push({ sp: sprite(tex.smoke, i % 2 ? 0x4a3d2e : 0x342b21, false), vel: rnd(2.5).add(new THREE.Vector3(0, 8 + R() * 8, 0)),
          life: 1.6 + R() * 1.2, s0: 1, s1: 5, a0: 0.85, grav: 8 });
      }
      // une seule lumière pour toutes les explosions : un obus lointain ne la prend pas à une frappe en cours
      if (!shell || light.intensity <= 0) {
        light.userData.owner = this;
        light.position.copy(pos).add(new THREE.Vector3(0, 1, 0));
        light.intensity = 4000 * k;
      }
    }
    for (const p of this.parts) {
      p.s0 *= k; p.s1 *= k; p.vel.multiplyScalar(Math.sqrt(k));
      p.age = -(p.delay ?? 0);
      p.sp.material.opacity = 0;
      p.sp.material.rotation = R() * 6.28;
    }
  }

  update(dt) {
    this.t += dt;
    let alive = false;
    for (const p of this.parts) {
      p.age += dt;
      if (p.age < 0) { alive = true; continue; }
      const u = p.age / p.life;
      if (u >= 1) { p.sp.visible = false; continue; }
      alive = true;
      if (p.grav) p.vel.y -= p.grav * dt;
      if (p.drag) p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.sp.position.addScaledVector(p.vel, dt);
      const sc = p.s0 + (p.s1 - p.s0) * Math.sqrt(u);
      p.sp.scale.set(sc, sc, 1);
      p.sp.material.opacity = p.a0 * Math.min(1, p.age * 10) * (1 - u) ** 1.4;
    }
    for (const d of this.debris) {
      if (d.rest) continue;
      d.vel.y -= 9.81 * dt;
      d.m.position.addScaledVector(d.vel, dt);
      d.m.rotation.x += d.spin.x * dt; d.m.rotation.y += d.spin.y * dt; d.m.rotation.z += d.spin.z * dt;
      const g = this.getHeight(d.m.position.x, d.m.position.z);
      if (d.m.position.y < g + 0.02) {
        d.m.position.y = g + 0.02;
        if (Math.abs(d.vel.y) < 1.5) d.rest = true;
        d.vel.y *= -0.3; d.vel.x *= 0.5; d.vel.z *= 0.5; d.spin.multiplyScalar(0.5);
      }
      alive = true;
    }
    if (this.light.userData.owner === this) this.light.intensity = Math.max(0, 4000 * this.k * (1 - this.t / 0.5));
    if (!alive) this.dispose();
    return alive;
  }

  dispose() {
    for (const p of this.parts) { this.scene.remove(p.sp); p.sp.material.dispose(); }
    this.parts = [];
    // les débris restent au sol : c'est l'épave du drone
  }
}

export class Effects {
  constructor(scene, spots, getHeight) {
    const smoke = smokeTexture(), fire = fireTexture();
    this.tex = { smoke, fire, flame: flameTexture(), dot: dotTexture() };
    this.vfires = [];
    this.timers = [];
    this.waves = [];
    this.jets = [];
    // lumières des incendies : un petit nombre fixe, prêté aux feux les plus proches de la caméra
    this.fireLights = [0, 1, 2].map(() => {
      const l = new THREE.PointLight(0xff7a30, 0, 45, 2);
      scene.add(l);
      return l;
    });
    // étincelles des explosions de munitions (un seul nuage partagé)
    this.sparks = new Embers(scene, this.tex.dot, 400, (o, vel) => o);
    this.scene = scene;
    this.getHeight = getHeight;
    this.columns = spots.map((s) => new SmokeColumn(scene, s, smoke, fire));
    this.smokeShadow = new SmokeShadow(scene);
    this.bursts = [];
    // lumière du flash : ajoutée une fois pour toutes (en ajouter une en cours de jeu recompilerait les shaders)
    this.flash = new THREE.PointLight(0xff9a50, 0, 80, 2);
    scene.add(this.flash);
    this.time = 0;
  }

  // k : taille de l'explosion (1 = charge du drone)
  // onBlast(pos, k) : prévenu de chaque explosion (son)
  // shell : obus d'ambiance, avec gerbe de terre et sans débris durables
  explode(pos, water = false, k = 1, shell = false) {
    this.onBlast?.(pos, k);
    this.bursts.push(new Burst(this.scene, pos, this.tex, this.flash, this.getHeight, water, k, shell));
  }

  // action différée (munitions qui détonent l'une après l'autre)
  later(t, fn) { this.timers.push({ t, fn }); }

  // incendie durable (véhicule détruit)
  addFire(spot) {
    this.columns.push(new SmokeColumn(this.scene, spot, this.tex.smoke, this.tex.fire));
  }

  // Destruction d'un véhicule : explosion, onde de choc, jet de flammes (munitions), détonations en chaîne,
  // puis incendie durable. v : { x, y, z, h, hl, hw, rot }, type : tank | apc | truck
  vehicleBlast(v, type) {
    const R = Math.random;
    const c = new THREE.Vector3(v.x, v.y + v.h * 0.6, v.z);
    const k = type === 'truck' ? 1.8 : 2.6;
    this.explode(c, false, k);
    this.sparks.burst(c, 120, 22);
    this.shockwave(v.x, v.z, v.y, type === 'truck' ? 16 : 22);
    this.timers.push({ t: 0.25, fn: () => this.vfires.push(new VehicleFire(this.scene, this.tex, v)) });
    // munitions : jet de flammes vertical par les trappes (char, blindé)
    if (type !== 'truck') {
      const dur = type === 'tank' ? 5 + R() * 3 : 2.5 + R() * 1.5;
      this.timers.push({ t: 0.6, fn: () => this.jet(new THREE.Vector3(v.x, v.y + v.h, v.z), dur, type === 'tank' ? 1 : 0.7) });
    }
    // détonations en chaîne (obus, roquettes, carburant)
    const n = type === 'tank' ? 8 : type === 'apc' ? 5 : 4;
    for (let i = 0; i < n; i++) {
      this.timers.push({ t: 1 + R() * (type === 'tank' ? 14 : 8), fn: () => {
        const p = new THREE.Vector3(v.x + (R() - 0.5) * v.hl, v.y + v.h * (0.5 + R() * 0.5), v.z + (R() - 0.5) * v.hw);
        this.explode(p, false, 0.5 + R() * 0.6);
        this.sparks.burst(p, 40 + Math.floor(R() * 40), 10 + R() * 10);
      } });
    }
  }

  // jet de flammes vertical (« chalumeau » d'un char dont les charges brûlent)
  jet(p, dur, k) {
    const R = Math.random;
    const em = new FlameEmitter(this.scene, this.tex.flame, {
      max: 70, rate: 90 * k, life: [0.35, 0.7], size: [1.2 * k, 2.6 * k], buoy: 4,
      origin: (o) => o.copy(p).add(_v1.set((R() - 0.5) * 0.5, 0, (R() - 0.5) * 0.5)),
      velocity: (vel) => vel.set((R() - 0.5) * 2.5, (13 + R() * 9) * k, (R() - 0.5) * 2.5),
    });
    this.jets.push({ em, t: 0, dur, p: p.clone() });
  }

  // onde de choc : anneau qui s'élargit au ras du sol + nuage de poussière soulevé tout autour
  shockwave(x, z, y, radius) {
    const mat = new THREE.MeshBasicMaterial({ map: this.tex.fire, color: 0xffd0a0, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y + 0.3, z);
    this.scene.add(ring);
    const dust = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.smoke, color: 0x8a7b66, transparent: true, depthWrite: false, opacity: 0 }));
      sp.position.set(x, this.getHeight(x, z) + 0.6, z);
      this.scene.add(sp);
      dust.push({ sp, dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)) });
    }
    this.waves.push({ ring, dust, t: 0, radius, x, z });
  }

  // night : la nuit, les feux d'épaves et de maisons éclairent aussi les alentours
  update(dt, camPos, night = false) {
    this.time += dt;
    flameUniforms.halfH.value = innerHeight * 0.5 * Math.min(devicePixelRatio, 1.5); // taille des flammes à l'écran (points, même rapport de pixels que main.js)
    for (const c of this.columns) c.update(dt, this.time);
    this.bursts = this.bursts.filter((b) => b.update(dt));
    this.timers = this.timers.filter((tm) => { tm.t -= dt; if (tm.t > 0) return true; tm.fn(); return false; });
    this.sparks.update(dt, this.time);
    // jets : puissance qui faiblit vers la fin, puis on libère les sprites
    this.jets = this.jets.filter((j) => {
      j.t += dt;
      const on = j.t < j.dur ? Math.min(1, (j.dur - j.t) / 1.2) * (0.8 + Math.random() * 0.4) : 0;
      j.em.update(dt, on);
      if (j.t > j.dur && !j.em.active) { j.em.dispose(); return false; }
      return true;
    });
    // ondes de choc
    this.waves = this.waves.filter((w) => {
      w.t += dt;
      const u = w.t / 0.55;
      if (u < 1) {
        const r = w.radius * Math.sqrt(u);
        w.ring.scale.set(r, r, r);
        w.ring.material.opacity = 0.6 * (1 - u);
      } else w.ring.visible = false;
      const ud = Math.min(1, w.t / 4);
      for (const d of w.dust) {
        const r = w.radius * 0.8 * Math.sqrt(Math.min(1, w.t / 1.2));
        d.sp.position.x = w.x + d.dir.x * r; d.sp.position.z = w.z + d.dir.z * r;
        d.sp.position.y = this.getHeight(d.sp.position.x, d.sp.position.z) + 0.8 + ud * 2;
        const sz = 2.5 + ud * 6;
        d.sp.scale.set(sz, sz, 1);
        d.sp.material.opacity = 0.5 * Math.min(1, w.t * 6) * (1 - ud);
      }
      if (w.t > 4) {
        this.scene.remove(w.ring); w.ring.geometry.dispose(); w.ring.material.dispose();
        for (const d of w.dust) { this.scene.remove(d.sp); d.sp.material.dispose(); }
        return false;
      }
      return true;
    });
    // incendies de véhicules ; les lumières vont aux plus proches de la caméra
    for (const f of this.vfires) { f.light = null; f.update(dt, this.time); }
    for (const c of this.columns) c.light = null;
    this.smokeShadow.update([...this.vfires.map((f) => f.smoke), ...this.columns]);
    const lit = night ? [...this.vfires, ...this.columns.filter((c) => c.fires.length)] : [...this.vfires];
    if (!lit.length) for (const l of this.fireLights) l.intensity = 0;
    if (camPos && lit.length) {
      const near = lit.sort((a, b) => a.pos.distanceToSquared(camPos) - b.pos.distanceToSquared(camPos));
      this.fireLights.forEach((l, i) => {
        const f = near[i];
        if (f && f.pos.distanceTo(camPos) < 400) { f.light = l; f.update(0, this.time); } else l.intensity = 0;
      });
    }
  }
}
