// Rayons de soleil : l'air éclairé entre la caméra et le décor, d'après les cartes d'ombre du soleil.
// Calculé en demi-résolution, lissé sans déborder sur ce qui est à une autre distance, puis ajouté à l'image.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { airUniforms } from './atmosphere.js';

const RANGE = 220;  // m parcourus au plus
const VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const flat = (uniforms, fragmentShader, more) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, ...more });

export class SunRays extends Pass {
  // depth : profondeur de la scène ; shadows : SunShadows
  constructor(camera, depth, shadows) {
    super();
    this.needsSwap = false;
    this.camera = camera; this.shadows = shadows;
    this.strength = 0;
    const o = { type: THREE.HalfFloatType, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(1, 1, o); this.b = new THREE.WebGLRenderTarget(1, 1, o);
    this.quad = new FullScreenQuad();
    this.march = flat({
      tDepth: { value: depth }, tNear: { value: null }, tFar: { value: null }, uFar: { value: 0 },
      uNearMat: { value: new THREE.Matrix4() }, uFarMat: { value: new THREE.Matrix4() },
      uInvProj: { value: new THREE.Matrix4() }, uCamMat: { value: new THREE.Matrix4() }, uSunW: airUniforms.uSunW,
    }, /* glsl */`
      #include <packing>
      varying vec2 vUv;
      uniform sampler2D tDepth, tNear, tFar; uniform float uFar; uniform mat4 uNearMat, uFarMat, uInvProj, uCamMat; uniform vec3 uSunW;
      float lit(sampler2D map, vec3 c) { return step(c.z - 0.0006, unpackRGBAToDepth(texture2D(map, c.xy))); }
      bool inside(vec3 c) { return all(greaterThan(c, vec3(0.01))) && all(lessThan(c, vec3(0.99))); }
      void main() {
        vec4 v = uInvProj * vec4(vec3(vUv, texture2D(tDepth, vUv).r) * 2.0 - 1.0, 1.0);
        v.xyz /= v.w;
        float len = min(length(v.xyz), ${RANGE.toFixed(1)});
        vec3 dir = normalize(mat3(uCamMat) * v.xyz), eye = uCamMat[3].xyz;
        float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float sum = 0.0;
        for (int i = 0; i < 28; i++) {
          // pas plus serrés près de la caméra
          float u0 = float(i) / 28.0, u1 = float(i + 1) / 28.0, t = mix(u0, u1, jit);
          vec3 p = eye + dir * len * t * t;
          vec3 c = (uNearMat * vec4(p, 1.0)).xyz, f = (uFarMat * vec4(p, 1.0)).xyz;
          float l = inside(c) ? lit(tNear, c) : uFar > 0.5 && inside(f) ? lit(tFar, f) : 1.0;
          sum += l * len * (u1 * u1 - u0 * u0);
        }
        float s = max(dot(dir, uSunW), 0.0);
        float phase = 0.04 + 0.25 * s * s + 0.71 * pow(s, 10.0); // l'air éclaire surtout vers le soleil
        // air entièrement au soleil : presque rien, pour ne voiler ni le ciel ni le lointain ; ce sont les faisceaux entre les obstacles qui comptent
        float f = sum / max(len, 0.01);
        float open = -v.z > 4000.0 ? 0.25 : 1.0; // l'image du ciel contient déjà sa lumière
        gl_FragColor = vec4(f * (1.3 - f) * len / ${RANGE.toFixed(1)} * phase * open, -v.z, 0.0, 1.0);
      }`);
    this.blur = flat({ tRays: { value: null }, uStep: { value: new THREE.Vector2() } }, /* glsl */`
      varying vec2 vUv; uniform sampler2D tRays; uniform vec2 uStep;
      void main() {
        vec2 c = texture2D(tRays, vUv).rg; float sum = 0.0, w = 0.0;
        for (int i = -4; i <= 4; i++) {
          vec2 s = texture2D(tRays, vUv + uStep * float(i)).rg;
          float k = exp(-float(i * i) / 10.0) * max(0.02, 1.0 - 8.0 * abs(min(s.g, ${RANGE.toFixed(1)}) - min(c.g, ${RANGE.toFixed(1)})) / max(min(c.g, ${RANGE.toFixed(1)}), 1.0));
          sum += s.r * k; w += k;
        }
        gl_FragColor = vec4(sum / w, c.g, 0.0, 1.0);
      }`);
    this.add = flat({ tRays: { value: this.a.texture }, uColor: { value: new THREE.Color() } }, /* glsl */`
      varying vec2 vUv; uniform sampler2D tRays; uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor * texture2D(tRays, vUv).r, 0.0); }`,
    { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  }

  setSize(w, h) {
    this.w = Math.max(1, Math.round(w / 2)); this.h = Math.max(1, Math.round(h / 2));
    this.a.setSize(this.w, this.h); this.b.setSize(this.w, this.h);
  }

  draw(renderer, mat, target) { this.quad.material = mat; renderer.setRenderTarget(target); this.quad.render(renderer); }

  render(renderer, writeBuffer, readBuffer) {
    const { sun, far, cfg } = this.shadows, near = sun.shadow.map;
    if (!near || !this.strength) return;
    const u = this.march.uniforms, auto = renderer.autoClear;
    renderer.autoClear = false;
    u.tNear.value = near.texture; u.uNearMat.value = sun.shadow.matrix;
    u.uFar.value = cfg.far && far.shadow.map ? 1 : 0;
    u.tFar.value = u.uFar.value ? far.shadow.map.texture : near.texture; u.uFarMat.value = far.shadow.matrix;
    u.uInvProj.value = this.camera.projectionMatrixInverse; u.uCamMat.value = this.camera.matrixWorld;
    this.draw(renderer, this.march, this.a);
    const b = this.blur.uniforms;
    b.tRays.value = this.a.texture; b.uStep.value.set(1 / this.w, 0); this.draw(renderer, this.blur, this.b);
    b.tRays.value = this.b.texture; b.uStep.value.set(0, 1 / this.h); this.draw(renderer, this.blur, this.a);
    this.add.uniforms.uColor.value.copy(sun.color).multiplyScalar(sun.intensity * this.strength);
    this.draw(renderer, this.add, this.renderToScreen ? null : readBuffer);
    renderer.autoClear = auto;
  }

  dispose() { for (const o of [this.a, this.b, this.march, this.blur, this.add, this.quad]) o.dispose(); }
}
