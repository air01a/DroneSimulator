// Touffes d'herbe autour de la caméra : un ensemble fixe d'instances replacées quand la caméra
// se déplace. Densité selon le type de sol (herbe et herbe sèche, pas sur la boue ni les routes),
// ondulation au vent, disparition progressive en bordure.
import * as THREE from 'three';
import { HEAT, patchSensor, setHeat } from '../render/sensors.js';
import { getHeight, groundWeightsAt, WATER_Y } from './terrain.js';
import { weather } from './weather.js';
import { region } from './region.js';
import { hash2 } from '../core/rng.js';
import { BLADES_RADIUS, Blades } from './blades.js';

// rayon couvert autour de la caméra et pas de la grille de placement (m), par niveau
const LEVELS = [{ radius: 20, step: 0.75 }, { radius: 42, step: 0.58 }, { radius: 70, step: 0.58 }, { radius: 100, step: 0.58 }];
const BUDGET = 1.5;     // ms par image consacrées à replacer l'herbe
const TUFT_V = 0.56;    // part de la hauteur de l'atlas occupée par les touffes

function tuftGeometry() {
  // deux plans croisés, base au sol
  const pos = [], uv = [], nrm = [];
  for (const a of [0, Math.PI / 2]) {
    const c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5;
    const quad = [[-c, 0, -s, 0, 0], [c, 0, s, 1, 0], [c, 1, s, 1, 1], [-c, 0, -s, 0, 0], [c, 1, s, 1, 1], [-c, 1, -s, 0, 1]];
    for (const [x, y, z, u, v] of quad) { pos.push(x, y, z); uv.push(u, v); nrm.push(0, 1, 0); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); // éclairée comme le sol
  return g;
}

export class Grass {
  constructor(scene, texture) {
    this.uniforms = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uRadius: { value: 1 }, uFade: { value: 1 }, uSway: { value: 1 }, uNear: { value: 0 } }; // uNear : distance (m) où les brins en volume remplacent les touffes plates
    const mat = new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float aTuft;
          uniform float uTime; uniform vec3 uCam; uniform float uRadius; uniform float uFade; uniform float uSway; uniform float uNear;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec3 origin = (modelMatrix * instanceMatrix[3]).xyz;
            float d = distance(origin.xz, uCam.xz);
            transformed *= (1.0 - smoothstep(uRadius * 0.65, uRadius, d)) * uFade;
            if (uNear > 0.0) transformed *= smoothstep(uNear * 0.6, uNear * 0.85, distance(origin, uCam));
            float sway = sin(uTime * 1.6 + origin.x * 0.35 + origin.z * 0.21) + 0.4 * sin(uTime * 3.1 + origin.z * 0.9);
            sway *= uSway;
            transformed.x += (sway + max(0.0, uSway - 1.0) * 2.0) * 0.07 * position.y; // couchée par vent fort
            transformed.z += sway * 0.04 * position.y;
          }`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vMapUv = vec2((vMapUv.x + aTuft) * 0.25, vMapUv.y * ${TUFT_V.toFixed(2)});`)
      ;
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        'float faceDirection = gl_FrontFacing ? 1.0 : -1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
      patchSensor(mat, shader);
    };
    setHeat(mat, HEAT.foliage * 1.3); // proche de la température du sol
    mat.customProgramCacheKey = () => 'grass-v2';

    this.scene = scene; this.mat = mat;
    this.center = new THREE.Vector2(1e9, 1e9);
    this.w = new Float32Array(6);
    this.setLevel(1);
  }

  setLevel(level) {
    const { radius, step } = LEVELS[level];
    this.radius = radius; this.step = step;
    this.uniforms.uRadius.value = radius;
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.dispose(); }
    const max = this.max = Math.ceil(Math.PI * (radius / step) ** 2 * 1.02);
    const geo = tuftGeometry();
    this.tuft = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    geo.setAttribute('aTuft', this.tuft);
    this.mesh = new THREE.InstancedMesh(geo, this.mat, max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData.noAO = true;
    this.scene.add(this.mesh);
    this.next = { m: new Float32Array(max * 16), tuft: new Float32Array(max), col: new Float32Array(max * 3) }; // herbe en préparation
    this.job = null;
    this.center.set(1e9, 1e9);
  }

  // brins en volume près de la caméra
  setBlades(on) {
    if (!!this.blades === !!on) return;
    if (on) this.blades = new Blades(this.scene, LEVELS[3].step, this.uniforms);
    else { this.blades.dispose(); this.blades = null; }
    this.uniforms.uNear.value = on ? BLADES_RADIUS : 0;
  }

  // herbe à ne pas dessiner dans le reflet de l'eau
  get meshes() { return this.blades ? [this.mesh, ...this.blades.meshes] : [this.mesh]; }

  update(dt, camPos) {
    this.uniforms.uTime.value += dt * Math.sqrt(weather.wind.x / 2.2);
    this.uniforms.uSway.value = Math.min(2.2, 0.4 + 0.6 * weather.wind.x / 2.2);
    this.uniforms.uCam.value.copy(camPos);
    // vue d'en haut, les plans croisés se voient : l'herbe s'efface entre 6 et 14 m d'altitude
    const agl = camPos.y - getHeight(camPos.x, camPos.z);
    const t = Math.min(1, Math.max(0, (agl - 6) / 8));
    this.uniforms.uFade.value = 1 - t * t * (3 - 2 * t);
    this.blades?.update(camPos, agl);
    const high = agl > 14;
    this.mesh.visible = !high;
    if (high) return;
    const moved = Math.hypot(this.center.x - camPos.x, this.center.y - camPos.z);
    if (!this.job && moved < 4) return;
    if (!this.job || Math.hypot(this.job.x - camPos.x, this.job.z - camPos.z) > this.radius * 0.5) this.start(camPos.x, camPos.z);
    this.work(moved > this.radius * 0.5 ? Infinity : BUDGET); // apparition ou saut de caméra : tout de suite
  }

  start(x, z) {
    this.job = { x, z, n: 0, j: Math.floor((z - this.radius) / this.step) };
  }

  // Le terrain a changé (cratère) : tout est replacé au même endroit, en quelques images.
  // Sans herbe encore posée, update() s'en charge.
  rebuild() {
    this.blades?.rebuild();
    if (this.job) this.start(this.job.x, this.job.z);
    else if (this.center.x < 1e9) this.start(this.center.x, this.center.y);
  }

  // Replace l'herbe rangée par rangée, dans un tampon à part, sans dépasser `ms` par image ; affichée une fois complète
  work(ms) {
    const { x: cx, z: cz } = this.job, { radius: RADIUS, step: STEP, max: MAX } = this;
    const { m, tuft, col } = this.next;
    const w = this.w, t0 = performance.now();
    let { n, j } = this.job;
    const i0 = Math.floor((cx - RADIUS) / STEP), i1 = Math.ceil((cx + RADIUS) / STEP);
    const j1 = Math.ceil((cz + RADIUS) / STEP);
    for (; j <= j1 && n < MAX; j++) {
      if (performance.now() - t0 > ms) { this.job.n = n; this.job.j = j; return; }
      for (let i = i0; i <= i1 && n < MAX; i++) {
        // position et tirages déterministes par case : l'herbe ne « saute » pas quand on bouge
        const h1 = hash2(i, j), h2 = hash2(i + 7919, j - 104729), h3 = hash2(j * 3 + 1, i * 5 - 2);
        const x = (i + h1) * STEP, z = (j + h2) * STEP;
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz > RADIUS * RADIUS) continue;
        groundWeightsAt(x, z, w);
        const density = Math.min(1, w[0] * 1.1 + w[1] * 0.95 + w[2] * 0.12 + w[3] * 0.08) * region.grass;
        if (h3 > density * 0.9) continue;
        const y = getHeight(x, z);
        if (y < WATER_Y + 0.05) continue;

        const rot = h1 * 6.283, c = Math.cos(rot), s = Math.sin(rot);
        const sw = 0.6 + h2 * 0.75;               // largeur
        const sh = sw * (0.55 + h3 * 0.45);         // hauteur
        const o = n * 16;
        m[o] = c * sw; m[o + 1] = 0; m[o + 2] = -s * sw; m[o + 3] = 0;
        m[o + 4] = 0; m[o + 5] = sh; m[o + 6] = 0; m[o + 7] = 0;
        m[o + 8] = s * sw; m[o + 9] = 0; m[o + 10] = c * sw; m[o + 11] = 0;
        m[o + 12] = x; m[o + 13] = y - 0.03; m[o + 14] = z; m[o + 15] = 1;

        // touffe verte là où l'herbe verte domine, sinon herbe sèche
        tuft[n] = region.lush && w[0] > w[1] && h2 > 0.45 ? 3 : Math.floor(h3 * 2.999);
        const b = 0.78 + h1 * 0.3;
        col[n * 3] = b; col[n * 3 + 1] = b * (0.97 + w[0] * 0.05); col[n * 3 + 2] = b * 0.92;
        n++;
      }
    }
    this.job = null;
    this.center.set(cx, cz);
    this.mesh.instanceMatrix.array.set(m.subarray(0, n * 16));
    this.tuft.array.set(tuft.subarray(0, n));
    this.mesh.instanceColor.array.set(col.subarray(0, n * 3));
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.tuft.needsUpdate = true;
  }
}
