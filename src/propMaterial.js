// Matériau des objets (bâtiments, épaves, poteaux, troncs) : textures photo en projection
// triplanaire (pas besoin de coordonnées UV), choisies par un attribut "layer" par sommet.
// La couleur par sommet (ou d'instance) sert de teinte. layer >= nombre de couches : couleur unie.
import * as THREE from 'three';
import { patchSensor } from './sensors.js';

export const NO_TEXTURE = 99;

// objectSpace : projection dans le repère de l'objet (objets mobiles : la texture ne « glisse » pas)
export function makePropMaterial({ albedo, normal, means }, layers, { objectSpace = false, ...options } = {}) {
  const n = layers.length;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05, ...options });
  mat.onBeforeCompile = function (shader) {
    shader.uniforms.tAlbedo = { value: albedo };
    shader.uniforms.tNormal = { value: normal };
    shader.uniforms.layerMean = { value: means };
    shader.uniforms.layerScale = { value: layers.map((l) => l.scale) };
    shader.uniforms.layerTint = { value: layers.map((l) => l.tint) };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float layer;
        varying float vLayer;
        varying vec3 vPWPos;
        varying vec3 vPWNrm;
        ${objectSpace ? 'varying vec3 vM0, vM1, vM2;' : ''}`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          vec3 wn = objectNormal;
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
            wn = mat3(instanceMatrix) * wn;
          #endif
          ${objectSpace ? 'vPWPos = wp.xyz; vPWNrm = normalize(wn); vM0 = modelMatrix[0].xyz; vM1 = modelMatrix[1].xyz; vM2 = modelMatrix[2].xyz;' : 'vPWPos = (modelMatrix * wp).xyz; vPWNrm = normalize(mat3(modelMatrix) * wn);'}
          vLayer = layer;
        }`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        #define NUM_LAYERS ${n}
        precision highp sampler2DArray;
        uniform sampler2DArray tAlbedo;
        uniform sampler2DArray tNormal;
        uniform vec3 layerMean[NUM_LAYERS];
        uniform float layerScale[NUM_LAYERS];
        uniform float layerTint[NUM_LAYERS];
        varying float vLayer;
        varying vec3 vPWPos;
        varying vec3 vPWNrm;
        ${objectSpace ? 'varying vec3 vM0, vM1, vM2;' : ''}
        vec3 propN;`)
      .replace('#include <map_fragment>', /* glsl */`
        {
          int L = int(vLayer + 0.5);
          float has = L < NUM_LAYERS ? 1.0 : 0.0;
          int Lc = min(L, NUM_LAYERS - 1);
          #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
            vec3 tintC = vColor.rgb;
          #else
            vec3 tintC = layerMean[Lc]; // pas de couleur : texture telle quelle
          #endif
          float l = float(Lc);
          float sc = 1.0 / layerScale[Lc];
          vec3 nw = normalize(vPWNrm);
          vec3 bw = pow(abs(nw), vec3(4.0));
          bw /= (bw.x + bw.y + bw.z);
          vec2 uvX = vPWPos.zy * sc, uvY = vPWPos.xz * sc, uvZ = vPWPos.xy * sc;
          vec3 a = texture(tAlbedo, vec3(uvX, l)).rgb * bw.x
                 + texture(tAlbedo, vec3(uvY, l)).rgb * bw.y
                 + texture(tAlbedo, vec3(uvZ, l)).rgb * bw.z;
          vec2 nX = texture(tNormal, vec3(uvX, l)).xy * 2.0 - 1.0;
          vec2 nY = texture(tNormal, vec3(uvY, l)).xy * 2.0 - 1.0;
          vec2 nZ = texture(tNormal, vec3(uvZ, l)).xy * 2.0 - 1.0;
          propN = (vec3(0.0, nX.y, nX.x) * bw.x + vec3(nY.x, 0.0, nY.y) * bw.y + vec3(nZ.x, nZ.y, 0.0) * bw.z) * has;
          vec3 ratio = clamp(tintC / max(layerMean[Lc], vec3(0.01)), 0.05, 2.5);
          vec3 tex = mix(a, a * ratio, layerTint[Lc]);
          diffuseColor.rgb *= mix(tintC, tex, has);
        }`)
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 nW = normalize(normalize(vPWNrm) + propN * 0.8);
          ${objectSpace ? 'nW = normalize(mat3(vM0, vM1, vM2) * nW);' : ''}
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
          #ifdef DOUBLE_SIDED
            normal *= faceDirection;
          #endif
        }`);
    patchSensor(this, shader); // this : le matériau ou l'un de ses clones
  };
  mat.customProgramCacheKey = () => (objectSpace ? 'prop-v1-obj' : 'prop-v1');
  return mat;
}

// Ajoute un attribut "layer" constant à une géométrie
export function setLayer(geo, layer) {
  geo.setAttribute('layer', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(layer), 1));
  return geo;
}
