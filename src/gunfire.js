// Tirs d'armes légères : balles traçantes (une sur trois) et éclairs de bouche.
// Purement visuel : le calcul du coup au but est fait par le tireur (targets.js).
import * as THREE from 'three';

const TRACERS = 96;      // traçantes simultanées au maximum
const FLASHES = 24;
const SPEED = 720;       // m/s (7,62 × 39)
const LEN = 9;           // longueur visible de la traînée (m)

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,250,220,1)');
  gr.addColorStop(0.25, 'rgba(255,200,90,0.9)');
  gr.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Gunfire {
  constructor(scene) {
    // traçantes : segments dont la couleur s'éteint (mélange additif : noir = invisible)
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(TRACERS * 6);
    this.col = new Float32Array(TRACERS * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    this.lines.frustumCulled = false;
    scene.add(this.lines);
    this.tracers = Array.from({ length: TRACERS }, () => ({ live: false, o: new THREE.Vector3(), d: new THREE.Vector3(), t: 0, range: 0 }));
    this.next = 0;

    const tex = flashTexture();
    this.flashes = Array.from({ length: FLASHES }, () => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      sp.visible = false;
      scene.add(sp);
      return { sp, t: 0 };
    });
    this.nextFlash = 0;
  }

  // un coup de feu de `from` vers `to` ; tracer : balle traçante visible ; k : taille de l'éclair (canon : > 1)
  // onShot(from, k) : prévenu de chaque coup (son)
  shot(from, to, tracer, k = 1) {
    this.onShot?.(from, k);
    const f = this.flashes[this.nextFlash++ % FLASHES];
    f.sp.position.copy(from);
    f.sp.material.rotation = Math.random() * 6.28;
    const s = (0.35 + Math.random() * 0.25) * k;
    f.sp.scale.set(s, s, 1);
    f.sp.visible = true;
    f.t = 0.045;
    if (!tracer) return;
    const tr = this.tracers[this.next++ % TRACERS];
    tr.live = true;
    tr.o.copy(from);
    tr.d.subVectors(to, from);
    tr.range = Math.min(600 * k, tr.d.length() * 2.5); // la balle continue au-delà de la cible
    tr.d.normalize();
    tr.t = 0;
  }

  update(dt) {
    for (const f of this.flashes) {
      if (!f.sp.visible) continue;
      f.t -= dt;
      if (f.t <= 0) f.sp.visible = false;
    }
    const P = this.pos, C = this.col;
    this.tracers.forEach((tr, i) => {
      const k = i * 6;
      if (!tr.live) { C.fill(0, k, k + 6); return; }
      tr.t += dt;
      const head = tr.t * SPEED;
      if (head - LEN > tr.range) { tr.live = false; C.fill(0, k, k + 6); return; }
      const a = Math.max(0, head - LEN), b = Math.min(head, tr.range);
      P[k] = tr.o.x + tr.d.x * a; P[k + 1] = tr.o.y + tr.d.y * a; P[k + 2] = tr.o.z + tr.d.z * a;
      P[k + 3] = tr.o.x + tr.d.x * b; P[k + 4] = tr.o.y + tr.d.y * b; P[k + 5] = tr.o.z + tr.d.z * b;
      // queue sombre, tête lumineuse (orangé, un peu plus faible au loin)
      const fade = 1 - (head / (tr.range + LEN)) * 0.5;
      C[k] = 0.25 * fade; C[k + 1] = 0.08 * fade; C[k + 2] = 0.02 * fade;
      C[k + 3] = 3.0 * fade; C[k + 4] = 1.6 * fade; C[k + 5] = 0.5 * fade;
    });
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }

  // une balle passe-t-elle près de p (pour l'alerte « sous le feu ») ? distance au segment de chaque traçante vivante
  nearMiss(p, r) {
    const v = new THREE.Vector3();
    for (const tr of this.tracers) {
      if (!tr.live) continue;
      const head = tr.t * SPEED;
      const s = Math.max(0, Math.min(head, v.subVectors(p, tr.o).dot(tr.d)));
      if (v.copy(tr.o).addScaledVector(tr.d, s).distanceTo(p) < r) return true;
    }
    return false;
  }
}
