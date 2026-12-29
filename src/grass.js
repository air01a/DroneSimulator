// Touffes d'herbe autour de la caméra : un ensemble fixe d'instances replacées quand la caméra
// se déplace. Densité selon le type de sol (herbe et herbe sèche, pas sur la boue ni les routes),
// ondulation au vent, disparition progressive en bordure.
import * as THREE from 'three';
import { HEAT, patchSensor, setHeat } from './sensors.js';
import { getHeight, groundWeightsAt, WATER_Y } from './terrain.js';
import { hash2 } from './rng.js';

const RADIUS = 42;      // rayon couvert autour de la caméra (m)
const STEP = 0.58;      // pas de la grille de placement (m)
const MAX = Math.ceil(Math.PI * (RADIUS / STEP) ** 2);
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
    this.uniforms = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uRadius: { value: RADIUS }, uFade: { value: 1 } };
    const mat = new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float aTuft;
          uniform float uTime; uniform vec3 uCam; uniform float uRadius; uniform float uFade;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec3 origin = (modelMatrix * instanceMatrix[3]).xyz;
            float d = distance(origin.xz, uCam.xz);
            transformed *= (1.0 - smoothstep(uRadius * 0.65, uRadius, d)) * uFade;
            float sway = sin(uTime * 1.6 + origin.x * 0.35 + origin.z * 0.21) + 0.4 * sin(uTime * 3.1 + origin.z * 0.9);
            transformed.x += sway * 0.07 * position.y;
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
    mat.customProgramCacheKey = () => 'grass-v1';

    const geo = tuftGeometry();
    this.tuft = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    geo.setAttribute('aTuft', this.tuft);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData.noAO = true;
    scene.add(this.mesh);

    this.center = new THREE.Vector2(1e9, 1e9);
    this.w = new Float32Array(6);
    this.col = new THREE.Color();
  }

  update(dt, camPos) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uCam.value.copy(camPos);
    // vue d'en haut, les plans croisés se voient : l'herbe s'efface entre 6 et 14 m d'altitude
    const agl = camPos.y - getHeight(camPos.x, camPos.z);
    const t = Math.min(1, Math.max(0, (agl - 6) / 8));
    this.uniforms.uFade.value = 1 - t * t * (3 - 2 * t);
    const high = agl > 14;
    this.mesh.visible = !high;
    if (high) return;
    if (this.center.distanceTo(new THREE.Vector2(camPos.x, camPos.z)) < 4) return;
    this.center.set(camPos.x, camPos.z);
    this.rebuild();
  }

  rebuild() {
    const { x: cx, y: cz } = this.center;
    const m = this.mesh.instanceMatrix.array;
    const tuft = this.tuft.array;
    const w = this.w;
    let n = 0;
    const i0 = Math.floor((cx - RADIUS) / STEP), i1 = Math.ceil((cx + RADIUS) / STEP);
    const j0 = Math.floor((cz - RADIUS) / STEP), j1 = Math.ceil((cz + RADIUS) / STEP);
    for (let j = j0; j <= j1 && n < MAX; j++) {
      for (let i = i0; i <= i1 && n < MAX; i++) {
        // position et tirages déterministes par case : l'herbe ne « saute » pas quand on bouge
        const h1 = hash2(i, j), h2 = hash2(i + 7919, j - 104729), h3 = hash2(j * 3 + 1, i * 5 - 2);
        const x = (i + h1) * STEP, z = (j + h2) * STEP;
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz > RADIUS * RADIUS) continue;
        groundWeightsAt(x, z, w);
        const density = Math.min(1, w[0] * 1.1 + w[1] * 0.95 + w[2] * 0.12 + w[3] * 0.08);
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
        tuft[n] = w[0] > w[1] && h2 > 0.45 ? 3 : Math.floor(h3 * 2.999);
        const b = 0.78 + h1 * 0.3;
        this.col.setRGB(b, b * (0.97 + w[0] * 0.05), b * 0.92);
        this.mesh.setColorAt(n, this.col);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.tuft.needsUpdate = true;
  }
}
