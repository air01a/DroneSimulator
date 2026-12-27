// Colonnes de fumée et feux sur les épaves et maisons en flammes.
import * as THREE from 'three';

const WIND = new THREE.Vector3(2.2, 0, 0.7); // m/s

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

class SmokeColumn {
  constructor(scene, spot, smokeTex, fireTex) {
    this.base = new THREE.Vector3(spot.x, spot.y, spot.z);
    this.k = spot.scale ?? 1;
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
    this.fires.forEach((f, i) => {
      const s = (1.8 + Math.sin(time * 17 + i * 2) * 0.35 + Math.random() * 0.3) * k;
      f.scale.set(s, s * 1.3, 1);
      f.material.opacity = 0.7 + Math.random() * 0.3;
    });
  }
}

// Explosion (ou gerbe d'eau) : flash, boules de feu, fumée, débris qui retombent
class Burst {
  constructor(scene, pos, tex, light, getHeight, water, k = 1) {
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
      for (let i = 0; i < 16; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.scale.set(0.03 + R() * 0.08, 0.01 + R() * 0.03, 0.03 + R() * 0.1);
        m.position.copy(pos);
        m.castShadow = true;
        scene.add(m);
        this.debris.push({ m, vel: rnd(4 + R() * 9).add(new THREE.Vector3(0, 4, 0)), spin: rnd(15), rest: false });
      }
      light.position.copy(pos).add(new THREE.Vector3(0, 1, 0));
      light.intensity = 4000 * k;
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
    if (this.light.intensity > 0) this.light.intensity = Math.max(0, 4000 * this.k * (1 - this.t / 0.5));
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
    this.tex = { smoke, fire };
    this.scene = scene;
    this.getHeight = getHeight;
    this.columns = spots.map((s) => new SmokeColumn(scene, s, smoke, fire));
    this.bursts = [];
    // lumière du flash : ajoutée une fois pour toutes (en ajouter une en cours de jeu recompilerait les shaders)
    this.flash = new THREE.PointLight(0xff9a50, 0, 80, 2);
    scene.add(this.flash);
    this.time = 0;
  }

  // k : taille de l'explosion (1 = charge du drone)
  explode(pos, water = false, k = 1) {
    this.bursts.push(new Burst(this.scene, pos, this.tex, this.flash, this.getHeight, water, k));
  }

  // incendie durable (véhicule détruit)
  addFire(spot) {
    this.columns.push(new SmokeColumn(this.scene, spot, this.tex.smoke, this.tex.fire));
  }

  update(dt) {
    this.time += dt;
    for (const c of this.columns) c.update(dt, this.time);
    this.bursts = this.bursts.filter((b) => b.update(dt));
  }
}
