// Ombres douces : nettes au contact, plus floues quand l'objet s'éloigne de son ombre (méthode PCSS).
// On cherche d'abord à quelle distance se trouvent les obstacles, puis on en déduit la largeur du flou.
import * as THREE from 'three';

export const shadowUniforms = {
  uSoft: { value: 0 },
  uSunSize: { value: 0.02 },                    // m de pénombre par m entre l'obstacle et l'ombre
  uSunMap: { value: new THREE.Vector3(1, 1, 1) }, // carte proche : largeur (m), profondeur (m), taille d'un pixel (0 à 1)
  uSunRight: { value: new THREE.Vector3(1, 0, 0) }, uSunUp: { value: new THREE.Vector3(0, 1, 0) },
};

// à ajouter après les déclarations des cartes d'ombre
export const SOFT_PARS = /* glsl */`
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform float uSoft, uSunSize; uniform vec3 uSunMap, uSunRight, uSunUp;
    vec2 sunDisk(int i, float n, float turn) {
      float a = float(i) * 2.39996323 + turn;
      return sqrt((float(i) + 0.5) / n) * vec2(cos(a), sin(a));
    }
    float softShadow(sampler2D map, vec3 c, float bias, vec3 normalV) {
      if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
      float z = c.z + bias;
      // pente de la surface vue du soleil : sans elle, un flou large ferait de l'ombre sur un sol incliné
      vec3 n = inverseTransformDirection(normalV, viewMatrix);
      float nz = max(dot(n, cross(uSunRight, uSunUp)), 0.2);
      vec2 slope = clamp(vec2(dot(n, uSunRight), dot(n, uSunUp)) / nz, -3.0, 3.0) * uSunMap.x / uSunMap.y;
      float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float reach = 0.8 / uSunMap.x, sum = 0.0, count = 0.0;
      for (int i = 0; i < 10; i++) {
        vec2 o = sunDisk(i, 10.0, turn) * reach;
        float d = unpackRGBAToDepth(texture2D(map, c.xy + o));
        if (d < z + min(dot(o, slope), 0.0) - 0.05 / uSunMap.y) { sum += d; count += 1.0; }
      }
      float wide = count > 0.0 ? (z - sum / count) * uSunMap.y * uSunSize * 0.5 / uSunMap.x : 0.0;
      float r = clamp(wide, uSunMap.z * 1.5, reach), lit = 0.0;
      for (int i = 0; i < 16; i++) {
        vec2 o = sunDisk(i, 16.0, turn) * r;
        lit += step(z + min(dot(o, slope), 0.0), unpackRGBAToDepth(texture2D(map, c.xy + o)));
      }
      return lit / 16.0;
    }
  #endif`;
