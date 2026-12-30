// Capteurs du drone, côté rendu : caméra de jour, vision nocturne (IR + projecteur), thermique.
// Tous les matériaux reçoivent le même complément de shader, piloté par des uniformes partagés : changer de
// capteur ou passer à la nuit ne recompile rien. En thermique, la couleur est remplacée par la température.
import * as THREE from 'three';
import { AIR_FOG, AIR_PARS, AIR_VERTEX, AIR_VERTEX_PARS, airUniforms } from './atmosphere.js';
import { shadowUniforms } from './softShadows.js';
import { PUFF_LIGHT, PUFF_PARS, PUFF_VERTEX, PUFF_VERTEX_PARS, smokeUniforms } from './smokeLight.js';

export const sensorUniforms = {
  uSensor: { value: 0 },   // 0 : caméra de jour, 1 : IR, 2 : thermique
  uAmbient: { value: 1 },  // lumière ambiante reçue par la fumée (sprites non éclairés)
  uHaze: { value: 0 },     // brouillard subi par les flammes et les tirs, qui percent mieux que le décor (1/m)
  uThermalFog: { value: 0.0007 },
  uSunHeat: { value: 1 },  // surfaces chauffées par le soleil (0 la nuit)
};
export const SENSOR_ID = { day: 0, ir: 1, thermal: 2 };

// Températures apparentes (0 : noir, ~1 : blanc, plus : éblouissant)
export const HEAT = {
  ground: 0.075, foliage: 0.05, water: 0.03,
  soldier: 0.95, corpse: 0.13,
  parked: 0.14, running: 0.3, engineParked: 0.12, engine: 1.1,
  wreckHot: 1.4, wreckCold: 0.35,
};

const HANDLES = new WeakMap(); // matériau → { base, spot, spotT }

export function makeHeat(base) {
  // spot : zone chaude locale (moteur) — centre dans le monde, rayon ; spotT : température ajoutée
  return { base: { value: base }, spot: { value: new THREE.Vector4(0, 0, 0, 1) }, spotT: { value: 0 } };
}

// température d'un matériau (à fixer avant son premier affichage)
export function setHeat(mat, heat) {
  HANDLES.set(mat, typeof heat === 'number' ? makeHeat(heat) : heat);
  return mat;
}

// donne à un objet ses propres matériaux, reliés à une même température modifiable en jeu.
// skip(mesh) : parties à laisser telles quelles (filet, talus…)
export function ownHeat(root, heat, skip = null) {
  const clones = new Map();
  root.traverse((o) => {
    if (!o.isMesh || skip?.(o)) return;
    if (!clones.has(o.material)) {
      const m = o.material.clone();
      // clone() ne recopie pas ces deux crochets
      if (Object.hasOwn(o.material, 'onBeforeCompile')) m.onBeforeCompile = o.material.onBeforeCompile;
      if (Object.hasOwn(o.material, 'customProgramCacheKey')) m.customProgramCacheKey = o.material.customProgramCacheKey;
      clones.set(o.material, setHeat(m, heat));
    }
    o.material = clones.get(o.material);
  });
  return heat;
}

const PARS = /* glsl */`#include <common>
  uniform float uSensor, uAmbient, uSunHeat, uHeat, uSpotT, uHaze, uThermalFog;
  uniform vec4 uSpot;`;

// surfaces éclairées
const LIT = /* glsl */`#include <opaque_fragment>
  if (uSensor > 0.5) {
    float sDist = length(vViewPosition);
    float sFace = abs(dot(normal, vViewPosition / sDist));
    float sLum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    if (uSensor > 1.5) {
      float up = clamp(dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.0, 1.0);
      float T = uHeat * (0.75 + 0.25 * sFace) * (1.0 + 0.35 * uSunHeat * up) * mix(0.75, 1.3, smoothstep(0.0, 0.4, sLum));
      vec3 c = -vViewPosition - (viewMatrix * vec4(uSpot.xyz, 1.0)).xyz;
      T += uSpotT * exp(-dot(c, c) / (uSpot.w * uSpot.w));
      gl_FragColor.rgb = vec3(T);
    } else {
      // projecteur infrarouge du drone : faisceau étroit, courte portée
      float beam = smoothstep(0.78, 0.97, vViewPosition.z / sDist);
      gl_FragColor.rgb += sLum * 0.13 * beam * sFace / (1.0 + sDist * sDist / 900.0) * (1.0 - uSunHeat);
    }
  }`;

// sprites et traits non éclairés : uHeat < 0 = fumée, > 0 = source chaude (flammes, traçantes, éclairs)
const UNLIT = /* glsl */`#include <opaque_fragment>
  if (uHeat < 0.0) {
    gl_FragColor.rgb *= uAmbient;
    if (uSensor > 1.5) { gl_FragColor.rgb = vec3(0.1); gl_FragColor.a *= 0.15; }
  } else if (uHeat > 0.0) {
    float lz = uHaze / gl_FragCoord.w; // gl_FragCoord.w : inverse de la distance
    gl_FragColor.a *= exp(-lz * lz);
    if (uSensor > 1.5) gl_FragColor.rgb = vec3(max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)) * uHeat);
  }`;

// l'infrarouge thermique traverse mieux la brume
const FOG = /* glsl */`
  #ifdef USE_FOG
  if (uSensor > 1.5) {
    float hz = uThermalFog * vFogDepth;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.045), 1.0 - exp(-hz * hz));
  } else {
    ${AIR_FOG}
  }
  #endif`;

// À appeler dans onBeforeCompile
export function patchSensor(mat, shader) {
  const lit = !!mat.isMeshStandardMaterial;
  let h = HANDLES.get(mat);
  if (!h) {
    const smoke = mat.isSpriteMaterial && mat.blending === THREE.NormalBlending;
    h = makeHeat(lit ? HEAT.ground : smoke ? -1 : mat.blending === THREE.AdditiveBlending ? 2.5 : 0);
    if (smoke) h.spotT.value = Math.random(); // forme des volutes (smokeLight.js)
    HANDLES.set(mat, h);
  }
  Object.assign(shader.uniforms, sensorUniforms, airUniforms, shadowUniforms, mat.isSpriteMaterial ? smokeUniforms : null, { uHeat: h.base, uSpot: h.spot, uSpotT: h.spotT });
  shader.vertexShader = shader.vertexShader
    .replace('#include <fog_pars_vertex>', AIR_VERTEX_PARS + (mat.isSpriteMaterial ? PUFF_VERTEX_PARS : ''))
    .replace('#include <fog_vertex>', AIR_VERTEX + (mat.isSpriteMaterial ? PUFF_VERTEX : ''));
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', PARS)
    .replace('#include <fog_pars_fragment>', AIR_PARS + (mat.isSpriteMaterial ? PUFF_PARS : ''))
    .replace('#include <opaque_fragment>', lit ? LIT : UNLIT + (mat.isSpriteMaterial ? PUFF_LIGHT : ''))
    .replace('#include <fog_fragment>', FOG);
}

// Matériaux sans onBeforeCompile propre (modèles téléchargés, sprites…) : complément posé par défaut.
// Ceux qui en ont un (sol, objets, feuilles, herbe) appellent patchSensor eux-mêmes.
THREE.Material.prototype.onBeforeCompile = function sensorDefault(shader) {
  if (this.isShaderMaterial || this.isMeshDepthMaterial || this.isMeshDistanceMaterial || this.isMeshNormalMaterial) return;
  patchSensor(this, shader);
};
