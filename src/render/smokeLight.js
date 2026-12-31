// Fumée du niveau Ultra : volume éclairé par le soleil, fondu au contact du terrain, ombre portée des colonnes.
// Le shader est ajouté à tous les sprites par patchSensor ; il n'agit que sur la fumée, et seulement si uLitSmoke vaut 1.
import * as THREE from 'three';

export const smokeUniforms = {
  uLitSmoke: { value: 0 },
  uSunSmoke: { value: new THREE.Vector3() },   // lumière directe reçue
  tGround: { value: null }, uGroundHalf: { value: 1 }, // hauteurs du terrain, pour la disparition au ras du sol
};

export const PUFF_VERTEX_PARS = /* glsl */`
  varying vec2 vPuff; varying vec2 vTurn;`;
// place du point dans la bouffée (−1 à 1, axes de l'écran), et rotation de la texture
export const PUFF_VERTEX = /* glsl */`
  vPuff = rotatedPosition / max(scale, vec2(1e-4)) * 2.0;
  vTurn = vec2(cos(rotation), sin(rotation));`;
export const PUFF_PARS = /* glsl */`
  varying vec2 vPuff; varying vec2 vTurn;
  uniform float uLitSmoke, uGroundHalf; uniform vec3 uSunSmoke; uniform sampler2D tGround, tCloud;
  // volutes : bruit propre à chaque bouffée (uSpotT, inutilisé ici, porte un nombre au hasard)
  float puffNoise(vec2 p) { return 0.65 * texture2D(tCloud, p * 0.3 + uSpotT * 7.0).r + 0.35 * texture2D(tCloud, p * 0.85 + uSpotT * 23.0).r; }`;
export const PUFF_LIGHT = /* glsl */`
  #if defined(USE_FOG) && defined(USE_MAP)
  if (uHeat < 0.0 && uLitSmoke > 0.5) {
    if (uSensor < 1.5) {
      // la bouffée est traitée comme une boule, bosselée par sa texture
      float a0 = texture2D(map, vMapUv).a, n0 = puffNoise(vMapUv);
      vec2 g = vec2(puffNoise(vMapUv + vec2(0.03, 0.0)), puffNoise(vMapUv + vec2(0.0, 0.03))) - n0;
      g = vec2(vTurn.x * g.x - vTurn.y * g.y, vTurn.y * g.x + vTurn.x * g.y);
      vec3 pn = normalize(vec3(vPuff * 0.8 - g * 9.0, sqrt(max(0.0, 1.0 - dot(vPuff, vPuff))) + 0.2));
      float pw = clamp(dot(pn, normalize((viewMatrix * vec4(uSunW, 0.0)).xyz)) * 0.6 + 0.4, 0.0, 1.0);
      float ps = max(dot(normalize(vAir), uSunW), 0.0);
      // face au soleil, les bords minces laissent passer la lumière
      gl_FragColor.rgb *= 0.7 + uSunSmoke * (1.0 * pw * pw + 2.0 * pow(ps, 6.0) * (1.0 - a0));
      gl_FragColor.a = min(1.0, gl_FragColor.a * 1.65 * smoothstep(0.35, 0.55, n0)); // en moyenne, aussi opaque que la fumée simple
    }
    vec3 pp = cameraPosition + vAir;
    if (max(abs(pp.x), abs(pp.z)) < uGroundHalf) {
      float ph = texture2D(tGround, pp.xz / (2.0 * uGroundHalf) + 0.5).r;
      gl_FragColor.a *= smoothstep(0.0, 1.2, pp.y - ph);
    }
  }
  #endif`;

export function bindGround(heights, half) {
  const n = Math.sqrt(heights.length), t = new THREE.DataTexture(heights, n, n, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  smokeUniforms.tGround.value = t;
  smokeUniforms.uGroundHalf.value = half;
}

export function setSmokeLight(on, sun) {
  smokeUniforms.uLitSmoke.value = on ? 1 : 0;
  smokeUniforms.uSunSmoke.value.set(1, 0.92, 0.78).multiplyScalar(sun);
}

const MAX = 1024;
// Ombre des colonnes : un disque par bouffée, face au soleil, visible dans les cartes d'ombre seulement (donc aussi
// par les rayons). La transparence y est rendue par un tramage, que le flou des ombres fait disparaître.
export class SmokeShadow {
  constructor(scene) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.puff = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);   // centre, rayon
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('puff', this.puff); geo.setAttribute('dense', this.alpha);
    geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, fog: false }));
    this.mesh.customDepthMaterial = new THREE.ShaderMaterial({
      vertexShader: /* glsl */`
        attribute vec4 puff; attribute float dense; varying vec2 vP; varying float vD;
        void main() {
          vP = position.xy; vD = dense;
          vec4 mv = viewMatrix * vec4(puff.xyz, 1.0);
          mv.xy += position.xy * puff.w;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        #include <packing>
        varying vec2 vP; varying float vD;
        void main() {
          float a = vD * (1.0 - smoothstep(0.35, 1.0, length(vP)));
          // décalé d'une bouffée à l'autre : leurs opacités se cumulent
          if (a <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + vD * 7.31)) discard;
          gl_FragColor = packDepthToRGBA(gl_FragCoord.z);
        }`,
    });
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.userData.noAO = true;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(columns) {
    this.mesh.visible = smokeUniforms.uLitSmoke.value > 0;
    if (!this.mesh.visible) return;
    let n = 0;
    for (const c of columns) {
      for (const { sp } of c.parts) {
        if (n >= MAX) break;
        const { x, y, z } = sp.position;
        this.puff.setXYZW(n, x, y, z, sp.scale.x * 0.45);
        this.alpha.setX(n++, sp.material.opacity);
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.puff.needsUpdate = this.alpha.needsUpdate = true;
  }
}
