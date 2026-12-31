// Pluie : traits qui tombent dans un cube suivi par la caméra (tout le calcul est fait par la carte graphique).
import * as THREE from 'three';
import { sensorUniforms } from '../render/sensors.js';
import { weather } from './weather.js';

const BOX = 36;                               // m : côté du cube
const DROPS = [1500, 3500, 6000];             // gouttes, par niveau de décor
const FALL = 9;                               // m/s

export class Rain {
  constructor(scene) {
    const n = DROPS[2], pos = new Float32Array(n * 6), end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const p = [Math.random() * BOX, Math.random() * BOX, Math.random() * BOX];
      pos.set([...p, ...p], i * 6);
      end[i * 2 + 1] = 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('end', new THREE.BufferAttribute(end, 1));
    this.u = { uCam: { value: new THREE.Vector3() }, uShift: { value: new THREE.Vector3() }, uStreak: { value: new THREE.Vector3() }, uAmbient: sensorUniforms.uAmbient, uSensor: sensorUniforms.uSensor };
    this.mesh = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute float end; uniform vec3 uCam, uShift, uStreak; varying float vA;
        void main() {
          vec3 p = mod(position + uShift - uCam, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
          float d = length(p);
          vA = (1.0 - smoothstep(8.0, ${(BOX / 2).toFixed(1)}, d)) * smoothstep(0.6, 2.0, d) * (1.0 - 0.8 * end);
          gl_Position = projectionMatrix * viewMatrix * vec4(p + uCam - uStreak * end, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uAmbient, uSensor; varying float vA;
        void main() {
          if (uSensor > 1.5) discard; // invisible en thermique
          gl_FragColor = vec4(vec3(0.62, 0.66, 0.7) * max(uAmbient, 0.05), vA * 0.34);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.userData.noAO = true;
    this.mesh.visible = false;
    this.last = new THREE.Vector3();
    scene.add(this.mesh);
  }

  setDetail(level) { this.mesh.geometry.setDrawRange(0, DROPS[Math.min(2, level)] * 2); }

  update(dt, cam) {
    this.mesh.visible = weather.rain > 0;
    if (!this.mesh.visible || dt <= 0) return;
    const { uCam, uShift, uStreak } = this.u, w = weather.wind;
    const s = uShift.value;
    s.x = (s.x + w.x * dt) % BOX; s.z = (s.z + w.z * dt) % BOX; s.y = (s.y - FALL * dt) % BOX;
    // trait : chemin parcouru pendant la pose, vu de la caméra en mouvement
    const v = uStreak.value.copy(cam).sub(this.last).divideScalar(dt);
    if (v.length() > 80) v.set(0, 0, 0); // changement de vue
    v.set(w.x - v.x, -FALL - v.y, w.z - v.z).multiplyScalar(0.035);
    this.last.copy(cam); uCam.value.copy(cam);
  }
}
