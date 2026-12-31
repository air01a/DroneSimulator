// Atmosphère du niveau Ultra : brouillard plus clair vers le soleil, brume basse, ombres de nuages.
// Uniformes partagées par tous les matériaux (posées par patchSensor) : changer de réglage ne recompile rien.
import * as THREE from 'three';
import { MIST_MAX, airFor } from './atmosphereRules.js';
import { mulberry32 } from '../core/rng.js';

const CLOUD_TILE = 1100;  // m couverts par la texture de nuages avant répétition
const CLOUD_DRIFT = 3;    // les nuages vont plus vite que le vent au sol

export const airUniforms = {
  uAir: { value: 0 },                        // 0 : brouillard uniforme, 1 : teinte et brume
  uSunW: { value: new THREE.Vector3(0, 1, 0) }, // direction du soleil (monde)
  uSunTint: { value: new THREE.Vector3() },  // éclaircissement ajouté en regardant vers le soleil
  uMist: { value: 0 },
  uCloud: { value: 0 }, uCloudOff: { value: new THREE.Vector2() }, tCloud: { value: null },
};

// couleur du brouillard dans la direction d
export const TINT = /* glsl */`
  vec3 airTint(vec3 fogC, vec3 d) {
    float s = max(dot(d, uSunW), 0.0);
    return fogC * (1.0 + uSunTint * (0.35 * s * s + 0.65 * pow(s, 12.0)));
  }`;

// position relative à la caméra, dans les axes du monde : valable aussi pour la caméra du reflet
export const AIR_VERTEX_PARS = /* glsl */`#include <fog_pars_vertex>
  #ifdef USE_FOG
    varying vec3 vAir;
  #endif`;
export const AIR_VERTEX = /* glsl */`#include <fog_vertex>
  #ifdef USE_FOG
    vAir = mvPosition.xyz * mat3(viewMatrix);
  #endif`;
export const AIR_PARS = /* glsl */`#include <fog_pars_fragment>
  #ifdef USE_FOG
    varying vec3 vAir;
    uniform float uAir, uMist;
    uniform vec3 uSunW, uSunTint;
    ${TINT}
  #endif`;
// remplace fog_fragment ; l'opacité du brouillard d'origine est conservée
export const AIR_FOG = /* glsl */`
  if (uAir < 0.5) {
    #include <fog_fragment>
  } else {
    float aL = length(vAir);
    vec3 aC = airTint(fogColor, vAir / max(aL, 1e-3));
    float aF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, aC, aF);
    // brume qui s'éclaircit avec l'altitude (moitié moins tous les 3 m) : quantité traversée entre l'œil et le point
    float a0 = max(cameraPosition.y, 0.0) / 4.3, a1 = max(cameraPosition.y + vAir.y, 0.0) / 4.3, aD = a1 - a0;
    float aM = abs(aD) < 1e-3 ? exp(-a0) : (exp(-a0) - exp(-a1)) / aD;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, aC, ${MIST_MAX.toFixed(3)} * (1.0 - exp(-uMist * aL * aM * 4.0)));
  }`;

// part du soleil qui traverse les nuages au-dessus du point
export const CLOUD_PARS = /* glsl */`
  uniform float uCloud; uniform vec2 uCloudOff; uniform sampler2D tCloud;`;
export const CLOUD_LIGHT = /* glsl */`
  #ifdef USE_FOG
    if (uCloud > 0.0) {
      vec3 cP = cameraPosition + vAir;
      vec2 cUv = (cP.xz - uSunW.xz / max(uSunW.y, 0.2) * cP.y) / ${CLOUD_TILE.toFixed(1)} - uCloudOff;
      directLight.color *= 1.0 - uCloud * smoothstep(0.50, 0.57, textureLod(tCloud, cUv, 0.0).r);
    }
  #endif`;

// bruit doux qui se répète sans raccord
function cloudTexture(size = 256) {
  const r = mulberry32(77), data = new Uint8Array(size * size), sum = new Float32Array(size * size);
  let total = 0;
  for (let n = 4, a = 1; n <= 64; n *= 2, a *= 0.5) {
    const g = Float32Array.from({ length: n * n }, () => r()), s = (t) => t * t * (3 - 2 * t);
    total += a;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = (x / size) * n, v = (y / size) * n, i = Math.floor(u), j = Math.floor(v), fu = s(u - i), fv = s(v - j);
      const at = (p, q) => g[(q % n) * n + (p % n)];
      sum[y * size + x] += a * ((at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv);
    }
  }
  for (let i = 0; i < data.length; i++) data[i] = Math.round((sum[i] / total) * 255);
  const t = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
airUniforms.tCloud.value = cloudTexture();

// options choisies, météo et heure ; à rappeler quand l'une d'elles change. Renvoie les règles en vigueur.
export function setAir(o, weather, night) {
  const a = airFor(weather, night);
  airUniforms.uAir.value = o.air ? 1 : 0;
  airUniforms.uSunTint.value.set(1, 0.78, 0.5).multiplyScalar(a.tint);
  airUniforms.uMist.value = a.mist;
  airUniforms.uCloud.value = o.clouds ? a.cloud : 0;
  return a;
}

export function driftClouds(dt, wind) {
  const o = airUniforms.uCloudOff.value, k = (dt * CLOUD_DRIFT) / CLOUD_TILE;
  o.set((o.x + wind.x * k) % 1, (o.y + wind.z * k) % 1);
}
