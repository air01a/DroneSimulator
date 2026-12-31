// Ombres du soleil : une carte précise autour du drone et, aux niveaux élevés, une seconde carte plus large pour le lointain.
// Three.js additionne les lumières : le second « soleil » est donc noir, seule sa carte d'ombre sert (voir le shader ci-dessous).
import * as THREE from 'three';
import { CLOUD_LIGHT, CLOUD_PARS, airUniforms } from './atmosphere.js';
import { SOFT_PARS, shadowUniforms } from './softShadows.js';

const TWO = /* glsl */`
    #if UNROLLED_LOOP_INDEX == 0
      ${CLOUD_LIGHT}
      if (directLight.visible && receiveShadow) {
        vec3 sunC = abs(vDirectionalShadowCoord[0].xyz * 2.0 - 1.0);
        float sunFar = smoothstep(0.82, 0.98, max(sunC.x, sunC.y)); // fondu au bord de la carte précise
        float sunLit = 1.0;
        if (sunFar < 1.0) sunLit = uSoft > 0.5 ? softShadow(directionalShadowMap[0], vDirectionalShadowCoord[0].xyz, directionalLightShadow.shadowBias, nonPerturbedNormal) : getShadow(directionalShadowMap[0], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity,
          directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[0]);
        float sunLit2 = 1.0;
        #if NUM_DIR_LIGHT_SHADOWS > 1
          if (sunFar > 0.0) {
            vec3 sunD = abs(vDirectionalShadowCoord[1].xyz * 2.0 - 1.0);
            sunLit2 = getShadow(directionalShadowMap[1], directionalLightShadows[1].shadowMapSize, directionalLightShadows[1].shadowIntensity,
              directionalLightShadows[1].shadowBias, directionalLightShadows[1].shadowRadius, vDirectionalShadowCoord[1]);
            sunLit2 = mix(sunLit2, 1.0, smoothstep(0.85, 0.98, max(sunD.x, sunD.y)));
          }
        #endif
        directLight.color *= mix(sunLit, sunLit2, sunFar);
      }
    #endif`;

// À faire avant la première compilation d'un matériau
{
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const out = src.replace(/directLight\.color \*= [^;]*directionalShadowMap\[ i \][^;]*;/, TWO);
  if (out === src) console.warn('Ombres lointaines indisponibles : shader de Three.js inattendu');
  THREE.ShaderChunk.lights_fragment_begin = out;
  THREE.ShaderChunk.shadowmap_pars_fragment += CLOUD_PARS + SOFT_PARS;
}

// rayon (m) et taille (pixels) des cartes proche et lointaine, par niveau
const LEVELS = [
  { near: 40, size: 1024 },
  { near: 110, size: 2048 },
  { near: 90, size: 2048, far: 400, farSize: 2048 },
  { near: 80, size: 4096, far: 800, farSize: 4096 },
];
const FAR_EVERY = 1; // s : la carte lointaine ne bouge presque pas, inutile de la refaire à chaque image

export class SunShadows {
  constructor(scene, dir) {
    this.scene = scene;
    this.dir = new THREE.Vector3(); this.right = new THREE.Vector3(); this.up = new THREE.Vector3();
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.far = new THREE.DirectionalLight(0x000000, 0);
    this.far.shadow.autoUpdate = false;
    for (const l of [this.sun, this.far]) { l.castShadow = true; scene.add(l, l.target); }
    this.center = new THREE.Vector3(1e9, 0, 0);
    this.t = 0;
    this.setDir(dir);
    this.setLevel(1);
  }

  // direction du soleil, et repère de la lumière pour caler les cartes sur leur grille : sinon les bords des ombres
  // scintillent quand le drone avance
  setDir(dir) {
    this.dir.copy(dir);
    airUniforms.uSunW.value.copy(dir);
    this.right.set(0, 1, 0).cross(dir).normalize();
    this.up.copy(dir).cross(this.right);
    shadowUniforms.uSunRight.value.copy(this.right); shadowUniforms.uSunUp.value.copy(this.up);
    this.center.set(1e9, 0, 0);
  }

  setLevel(i) {
    const c = this.cfg = LEVELS[i];
    this.setup(this.sun, c.near, c.size, 400, 900);
    shadowUniforms.uSunMap.value.set(2 * c.near, 900 - 1, 1 / c.size);
    this.far.visible = !!c.far;
    if (c.far) this.setup(this.far, c.far, c.farSize, 1200, 2600);
    this.center.set(1e9, 0, 0);
  }

  setup(light, r, size, dist, far) {
    const s = light.shadow, texel = (2 * r) / size;
    s.map?.dispose(); s.map = null;
    s.mapSize.set(size, size);
    Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far });
    s.camera.updateProjectionMatrix();
    // marges contre l'auto-ombrage, proportionnelles à la finesse de la carte : trop grandes, elles effacent les petites ombres
    s.bias = -(texel * 0.4 + 0.03) / far;
    s.normalBias = texel * 1.3 + 0.04;
    s.radius = 3;
    light.userData = { texel, dist };
  }

  place(light, p) {
    const { texel, dist } = light.userData;
    const x = p.dot(this.right), y = p.dot(this.up);
    light.target.position.copy(p).addScaledVector(this.right, Math.round(x / texel) * texel - x).addScaledVector(this.up, Math.round(y / texel) * texel - y);
    light.position.copy(light.target.position).addScaledVector(this.dir, dist);
  }

  update(dt, p) {
    this.place(this.sun, p);
    if (!this.cfg.far) return;
    this.t += dt;
    if (this.t < FAR_EVERY && this.center.distanceTo(p) < this.cfg.far * 0.08) return;
    this.t = 0;
    this.center.copy(p);
    this.place(this.far, p);
    this.far.shadow.needsUpdate = true;
  }
}

// Ne dessine `mesh` (instances) dans une carte d'ombre que si test(rayon de la carte) est vrai
export function shadowOnlyIf(mesh, test) {
  let n = 0;
  mesh.onBeforeShadow = (r, o, cam, shadowCam) => { n = mesh.count; if (!test(shadowCam.right)) mesh.count = 0; };
  mesh.onAfterShadow = () => { mesh.count = n; };
}
