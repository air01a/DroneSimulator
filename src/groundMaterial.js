// Matériau du sol : mélange de 6 textures photo selon des poids par sommet,
// teinté par la couleur des parcelles, avec cartes de normales et anti-répétition.
import * as THREE from 'three';
import { patchSensor } from './sensors.js';

// sol simplifié (niveau Bas) : une seule échelle de texture, sans relief
export const groundUniforms = { uSimple: { value: 0 }, uWet: { value: 0 } } // uWet : sol mouillé par la pluie (0 à 1);

export function makeGroundMaterial({ albedo, normal, means }) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, groundUniforms);
    shader.uniforms.tAlbedo = { value: albedo };
    shader.uniforms.tNormal = { value: normal };
    shader.uniforms.layerMean = { value: means };
    shader.uniforms.tintAmount = { value: 0.55 };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 w0;
        attribute vec2 w1;
        varying vec4 vW0;
        varying vec2 vW1;
        varying vec3 vWPos;
        varying vec3 vWNormal;`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vW0 = w0; vW1 = w1;
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNormal = normalize(mat3(modelMatrix) * objectNormal);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray tAlbedo;
        uniform sampler2DArray tNormal;
        uniform vec3 layerMean[6];
        uniform float tintAmount, uSimple, uWet;
        varying vec4 vW0;
        varying vec2 vW1;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        vec2 groundN;`)
      .replace('#include <map_fragment>', /* glsl */`
        {
          float wts[6] = float[6](vW0.x, vW0.y, vW0.z, vW0.w, vW1.x, vW1.y);
          // poids accentués : transitions plus franches entre les couches
          float sum = 0.0;
          for (int i = 0; i < 6; i++) { wts[i] = pow(max(wts[i], 0.0), 1.6); sum += wts[i]; }
          sum = max(sum, 1e-4);

          vec2 uvA = vWPos.xz / 3.0;
          vec2 uvB = vWPos.xz / 11.0 + vec2(0.37, 0.71);
          vec2 dxA = dFdx(uvA), dyA = dFdy(uvA), dxB = dFdx(uvB), dyB = dFdy(uvB);
          float dist = length(vWPos - cameraPosition);
          float far = smoothstep(15.0, 140.0, dist);

          vec3 alb = vec3(0.0), mean = vec3(0.0);
          groundN = vec2(0.0);
          for (int i = 0; i < 6; i++) {
            float w = wts[i] / sum;
            if (w < 0.01) continue;
            float l = float(i);
            vec3 a = textureGrad(tAlbedo, vec3(uvA, l), dxA, dyA).rgb;
            mean += w * layerMean[i];
            if (uSimple > 0.5) { alb += w * mix(a, layerMean[i], 0.9 * far); continue; }
            vec3 b = textureGrad(tAlbedo, vec3(uvB, l), dxB, dyB).rgb;
            alb += w * mix(a, b, 0.3 + 0.4 * far);
            groundN += w * (textureGrad(tNormal, vec3(uvA, l), dxA, dyA).xy * 2.0 - 1.0);
          }
          groundN *= 1.0 - 0.75 * far;
          vec3 ratio = clamp(vColor.rgb / max(mean, vec3(0.01)), 0.35, 2.2);
          diffuseColor.rgb = mix(alb, alb * ratio, tintAmount) * (1.0 - 0.4 * uWet);
        }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness - uWet * (0.42 + 0.12 * vW0.w);') // la boue brille plus
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 nW = normalize(vWNormal);
          vec3 T = normalize(vec3(1.0, 0.0, 0.0) - nW * nW.x);
          vec3 B = -cross(T, nW);
          nW = normalize(nW + (T * groundN.x + B * groundN.y) * 0.9);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`);
    patchSensor(mat, shader);
  };
  mat.customProgramCacheKey = () => 'ground-v1';
  return mat;
}
