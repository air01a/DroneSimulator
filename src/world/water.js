// Eau de la rivière : vagues (normales animées) et, au niveau le plus haut, reflet du décor rendu par une caméra miroir.
import * as THREE from 'three';
import { HEAT, patchSensor, setHeat } from '../render/sensors.js';
import { WATER_Y, hasRiver, riverDist } from './terrain.js';

const REFLECT_SIZE = 1024;   // largeur du reflet (pixels)
const REFLECT_RANGE = 350;   // m : au-delà de cette distance à la rivière, reflet du ciel seulement

const uniforms = {
  uWaves: { value: 0 }, uWaterTime: { value: 0 }, uReflect: { value: 0 },
  tReflect: { value: null }, uReflectMat: { value: new THREE.Matrix4() },
};

export function makeWater(size) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x46544f, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.9 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vWPos;
        uniform float uWaves, uWaterTime, uReflect;
        uniform sampler2D tReflect; uniform mat4 uReflectMat;
        vec2 waterN;
        // pente d'une onde de direction d, de longueur 6,28 / k
        vec2 wave(vec2 p, vec2 d, float k, float a, float s) { return d * a * cos(dot(p, d) * k + uWaterTime * s); }`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        waterN = vec2(0.0);
        if (uWaves > 0.5) {
          float wd = length(vWPos - cameraPosition);
          vec2 p = vWPos.xz;
          p += 0.5 * vec2(sin(p.y * 0.31 + uWaterTime * 0.4), sin(p.x * 0.27 - uWaterTime * 0.3)); // casse la régularité
          waterN = wave(p, vec2(0.95, 0.30), 1.1, 0.030, 1.3) + wave(p, vec2(0.60, -0.80), 1.9, 0.026, 1.8);
          waterN += wave(p, vec2(-0.35, 0.94), 3.1, 0.022, 2.3);
          if (uWaves > 1.5) {
            float fine = 1.0 - smoothstep(20.0, 90.0, wd);
            waterN += fine * (wave(p, vec2(0.99, -0.12), 6.3, 0.022, 3.4) + wave(p, vec2(0.45, 0.89), 9.7, 0.018, 4.3) + wave(p, vec2(-0.78, 0.62), 14.0, 0.014, 5.2));
          }
          waterN *= 1.0 - 0.85 * smoothstep(60.0, 400.0, wd); // de loin, les vagues scintilleraient
          normal = normalize((viewMatrix * vec4(-waterN.x, 1.0, -waterN.y, 0.0)).xyz);
        }`)
      .replace('#include <opaque_fragment>', /* glsl */`
        if (uReflect > 0.5) {
          vec4 rp = uReflectMat * vec4(vWPos, 1.0);
          vec3 refl = texture2D(tReflect, rp.xy / rp.w + waterN * 0.35).rgb;
          float fr = 0.03 + 0.97 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 5.0);
          outgoingLight = (totalDiffuse + reflectedLight.directSpecular) * (1.0 - fr) + refl * fr;
        }
        #include <opaque_fragment>`);
    patchSensor(mat, shader);
  };
  mat.customProgramCacheKey = () => 'water-v1';
  setHeat(mat, HEAT.water);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat);
  mesh.position.y = WATER_Y;
  mesh.receiveShadow = true;
  mesh.name = 'water';
  return mesh;
}

export class WaterFx {
  constructor(scene) {
    this.scene = scene;
    this.mesh = scene.getObjectByName('water');
    this.cam = new THREE.PerspectiveCamera();
    this.target = null;
    this.level = 0;
  }

  setLevel(level) {
    this.level = level;
    uniforms.uWaves.value = Math.min(2, level);
    if (level < 3) { this.target?.dispose(); this.target = null; uniforms.uReflect.value = 0; uniforms.tReflect.value = null; }
  }

  // hidden : objets à ne pas refléter (herbe)
  update(dt, renderer, camera, hidden) {
    uniforms.uWaterTime.value = (uniforms.uWaterTime.value + dt) % 3600;
    if (this.level < 3) return;
    const p = camera.position, h = p.y - WATER_Y;
    const on = hasRiver && h > 0.1 && h < 300 && riverDist(p.x, p.z) < REFLECT_RANGE;
    uniforms.uReflect.value = on ? 1 : 0;
    if (!on) return;
    const H = Math.round(REFLECT_SIZE / camera.aspect);
    if (this.target?.height !== H) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(REFLECT_SIZE, H, { type: THREE.HalfFloatType });
      uniforms.tReflect.value = this.target.texture;
    }
    // caméra symétrique par rapport à la surface
    const c = this.cam;
    camera.updateMatrixWorld();
    const dir = camera.getWorldDirection(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    c.position.set(p.x, 2 * WATER_Y - p.y, p.z);
    c.up.set(up.x, -up.y, up.z);
    c.lookAt(p.x + dir.x, c.position.y - dir.y, p.z + dir.z);
    c.far = camera.far;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(camera.projectionMatrix);
    uniforms.uReflectMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // plan proche oblique : rien de ce qui est sous l'eau (Lengyel, « Oblique view frustum »)
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y + 0.05).applyMatrix4(c.matrixWorldInverse), e = c.projectionMatrix.elements;
    const k = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const q = new THREE.Vector4((Math.sign(k.x) + e[8]) / e[0], (Math.sign(k.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    k.multiplyScalar(2 / k.dot(q));
    e[2] = k.x; e[6] = k.y; e[10] = k.z + 1; e[14] = k.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();

    const seen = hidden.map((o) => o.visible), auto = renderer.shadowMap.autoUpdate;
    hidden.forEach((o) => { o.visible = false; });
    this.mesh.visible = false;
    renderer.shadowMap.autoUpdate = false; // cartes de l'image précédente
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, c);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    this.mesh.visible = true;
    hidden.forEach((o, i) => { o.visible = seen[i]; });
  }
}
