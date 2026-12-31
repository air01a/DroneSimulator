// Herbe en volume du niveau Ultra : près de la caméra, chaque touffe devient un bouquet de brins courbés, au même endroit et
// de la même hauteur que la touffe plate de grass.js (qui prend le relais au loin) ; du gazon ras remplit les intervalles.
import * as THREE from 'three';
import { HEAT, patchSensor, setHeat } from '../render/sensors.js';
import { getHeight, groundWeightsAt, WATER_Y } from './terrain.js';
import { region } from './region.js';
import { hash2, mulberry32 } from '../core/rng.js';

export const BLADES_RADIUS = 20; // m
const FILL = 3;        // touffes rases ajoutées par case
const TALL = 46, SHORT = 14, SEGMENTS = 3; // brins par touffe haute, par touffe rase
const BUDGET = 1;      // ms par image consacrées au placement
// couleurs moyennes des touffes photographiées (assets/foliage/grass_tufts.png), pour un passage discret de l'une à l'autre
const DRY = [0x7d673e, 0x7b653e, 0x816e4a].map((c) => new THREE.Color(c)), GREEN = new THREE.Color(0x5b5c36);

// bouquet de rayon ~0,5 et de hauteur ~1 : brins effilés, penchés vers l'extérieur
function tuftGeometry(blades) {
  const r = mulberry32(91), pos = [], nrm = [], blade = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 0.34, x0 = Math.cos(a) * d, z0 = Math.sin(a) * d;
    const dir = a + (r() - 0.5) * 1.8, lean = 0.12 + r() * 0.4, h = 0.5 + r() * 0.42, turn = r() * 6.283;
    const sx = Math.cos(turn), sz = Math.sin(turn), base = pos.length / 3, tone = 0.75 + r() * 0.5;
    for (let s = 0; s <= SEGMENTS; s++) {
      const t = s / SEGMENTS, bend = lean * t * t, y = h * (t - 0.25 * lean * t * t);
      for (const side of s < SEGMENTS ? [-1, 1] : [0]) {
        pos.push(x0 + Math.cos(dir) * bend, y, z0 + Math.sin(dir) * bend);
        // éclairée surtout comme le sol, un peu selon l'orientation du brin
        nrm.push(...new THREE.Vector3(-sz * 0.35 + Math.cos(dir) * 0.25, 1, sx * 0.35 + Math.sin(dir) * 0.25).normalize().toArray());
        blade.push(side * sx * (1 - t * 0.7), side * sz * (1 - t * 0.7), t, tone);
      }
      if (s < SEGMENTS) { const i = base + s * 2; if (s < SEGMENTS - 1) idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); else idx.push(i, i + 1, i + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('blade', new THREE.Float32BufferAttribute(blade, 4)); // côté (x, z), hauteur 0 à 1, clarté
  g.setIndex(idx);
  return g;
}

export class Blades {
  // step : pas de la grille des touffes plates ; uniforms : ceux de Grass (vent, caméra, effacement en altitude)
  constructor(scene, step, uniforms) {
    this.scene = scene; this.step = step;
    const mat = this.mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', /* glsl */`#include <common>
          attribute vec4 blade; 
          varying float vShade;
          uniform float uTime, uFade, uSway; uniform vec3 uCam;`)
        .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
          {
            vec3 origin = (modelMatrix * instanceMatrix[3]).xyz;
            float d = distance(origin, uCam), aShort = 1.0 - step(0.28, length(instanceMatrix[1].xyz)); // touffe rase : moins de 28 cm
            // les hautes herbes s'effacent en altitude comme les touffes plates ; le gazon ras ne cache personne
            transformed *= (1.0 - smoothstep(${(BLADES_RADIUS * 0.7).toFixed(1)}, ${BLADES_RADIUS.toFixed(1)}, d)) * mix(uFade, 1.0, aShort);
            float t = blade.z, w = 0.007 * (1.0 + d * 0.13); // élargis au loin, sinon ils scintillent
            transformed.xz += blade.xy * w / max(length(instanceMatrix[0].xyz), 0.05);
            float sway = sin(uTime * 1.6 + origin.x * 0.35 + origin.z * 0.21) + 0.4 * sin(uTime * 3.1 + origin.z * 0.9 + blade.w * 9.0);
            sway *= uSway;
            transformed.x += (sway + max(0.0, uSway - 1.0) * 2.0) * 0.09 * t * t * (1.0 - 0.6 * aShort);
            transformed.z += sway * 0.05 * t * t * (1.0 - 0.6 * aShort);
            vShade = mix(0.6, 1.65, t) * blade.w; // sombre au pied, clair à la pointe
          }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vShade;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vShade;')
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
      patchSensor(mat, shader);
    };
    setHeat(mat, HEAT.foliage * 1.3);
    mat.customProgramCacheKey = () => 'blades-v1';

    // une case donne au plus une touffe haute et FILL touffes rases
    const cells = Math.ceil(Math.PI * (BLADES_RADIUS / step + 1) ** 2);
    this.tall = this.part(mat, TALL, cells);
    this.low = this.part(mat, SHORT, cells * FILL);
    this.w = new Float32Array(6);
    this.center = new THREE.Vector2(1e9, 1e9);
    this.job = null;
  }

  part(mat, blades, max) {
    const mesh = new THREE.InstancedMesh(tuftGeometry(blades), mat, max);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.userData.noAO = true;
    this.scene.add(mesh);
    return { mesh, max, n: 0, m: new Float32Array(max * 16), col: new Float32Array(max * 3) }; // m, col : herbe en préparation
  }

  get meshes() { return [this.tall.mesh, this.low.mesh]; }

  rebuild() {
    if (this.job) this.start(this.job.x, this.job.z);
    else if (this.center.x < 1e9) this.start(this.center.x, this.center.y);
  }

  start(x, z) { this.tall.n = this.low.n = 0; this.job = { x, z, j: Math.floor((z - BLADES_RADIUS) / this.step) }; }

  update(camPos, agl) {
    this.tall.mesh.visible = agl < 14; // comme les touffes plates
    this.low.mesh.visible = agl < BLADES_RADIUS;
    if (!this.low.mesh.visible) return;
    const moved = Math.hypot(this.center.x - camPos.x, this.center.y - camPos.z);
    if (!this.job && moved < 2) return;
    if (!this.job || Math.hypot(this.job.x - camPos.x, this.job.z - camPos.z) > BLADES_RADIUS * 0.4) this.start(camPos.x, camPos.z);
    this.work(moved > BLADES_RADIUS * 0.6 ? Infinity : BUDGET);
  }

  put(part, x, z, rot, sw, sh, color, bright) {
    if (part.n >= part.max) return;
    const { m, col } = part, n = part.n++, c = Math.cos(rot), s = Math.sin(rot), o = n * 16;
    m[o] = c * sw; m[o + 1] = 0; m[o + 2] = -s * sw; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sh; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s * sw; m[o + 9] = 0; m[o + 10] = c * sw; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = getHeight(x, z) - 0.02; m[o + 14] = z; m[o + 15] = 1;
    col[n * 3] = color.r * bright; col[n * 3 + 1] = color.g * bright; col[n * 3 + 2] = color.b * bright;
  }

  work(ms) {
    const { x: cx, z: cz } = this.job, { step, w, tall, low } = this, t0 = performance.now(), R = BLADES_RADIUS;
    const i0 = Math.floor((cx - R) / step), i1 = Math.ceil((cx + R) / step), j1 = Math.ceil((cz + R) / step);
    let { j } = this.job;
    for (; j <= j1; j++) {
      if (performance.now() - t0 > ms) { this.job.j = j; return; }
      for (let i = i0; i <= i1; i++) {
        // mêmes tirages que grass.js : mêmes touffes
        const h1 = hash2(i, j), h2 = hash2(i + 7919, j - 104729), h3 = hash2(j * 3 + 1, i * 5 - 2);
        const x = (i + h1) * step, z = (j + h2) * step;
        if ((x - cx) ** 2 + (z - cz) ** 2 > R * R) continue;
        groundWeightsAt(x, z, w);
        const density = Math.min(1, w[0] * 1.1 + w[1] * 0.95 + w[2] * 0.12 + w[3] * 0.08) * region.grass;
        if (density < 0.02 || getHeight(x, z) < WATER_Y + 0.05) continue;
        const green = region.lush && w[0] > w[1];
        if (h3 <= density * 0.9) {
          const sw = 0.6 + h2 * 0.75;
          this.put(tall, x, z, h1 * 6.283, sw, sw * (0.55 + h3 * 0.45), green && h2 > 0.45 ? GREEN : DRY[Math.floor(h3 * 2.999)], 0.78 + h1 * 0.3);
        }
        for (let k = 0; k < FILL; k++) {
          const a = hash2(i * 3 + k, j + 50021), b = hash2(i - 30011, j * 3 + k), c = hash2(i * 7 + k, j * 11 - k);
          if (c > density * 0.85) continue;
          this.put(low, (i + a) * step, (j + b) * step, c * 40, 0.45 + a * 0.35, 0.1 + b * 0.14, green && a > 0.3 ? GREEN : DRY[k % 3], 0.75 + b * 0.35);
        }
      }
    }
    this.job = null;
    this.center.set(cx, cz);
    for (const { mesh, n, m, col } of [tall, low]) {
      mesh.instanceMatrix.array.set(m.subarray(0, n * 16));
      mesh.instanceColor.array.set(col.subarray(0, n * 3));
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const mesh of this.meshes) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.dispose(); }
    this.mat.dispose();
  }
}
