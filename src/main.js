import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildTerrain, getHeight, deformCrater } from './terrain.js';
import { buildProps } from './props.js';
import { Effects } from './effects.js';
import { Drone } from './drone.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { loadGroundTextures, loadPropTextures, loadSky } from './assets.js';
import { makeGroundMaterial } from './groundMaterial.js';
import { loadFoliageTextures } from './trees.js';
import { Grass } from './grass.js';
import { loadModels } from './models.js';
import { Targets } from './targets.js';
import { Damage } from './damage.js';
import { Link } from './link.js';
import { baseInfo } from './base.js';

// Occlusion ambiante : on exclut aussi les sprites (fumée) et le ciel du calcul
// calculée en demi-résolution pour diviser son coût
class AOPass extends GTAOPass {
  setSize(w, h) { super.setSize(Math.round(w / 2), Math.round(h / 2)); }
  overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine || o.isSprite || o.userData.noAO) o.visible = false;
    });
  }
}

const SUN_DIR = new THREE.Vector3(-0.55, 0.62, 0.35).normalize();
const SKY_INTENSITY = 1.0;

// Ciel : l'image HDRI, fondue vers la couleur du brouillard à l'horizon.
// Rendu en linéaire : la tonalité est appliquée ensuite par OutputPass, comme pour le reste de la scène.
function makeSky(tex, fogColor) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { tSky: { value: tex }, fogColor: { value: fogColor }, intensity: { value: SKY_INTENSITY } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tSky; uniform vec3 fogColor; uniform float intensity;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 sky = texture2D(tSky, uv).rgb * intensity;
        gl_FragColor = vec4(mix(fogColor, sky, smoothstep(0.0, 0.09, d.y)), 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  sky.userData.noAO = true;
  return sky;
}

// Étalonnage final (espace sRGB) : désaturation, contraste, teinte, vignette, grain
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 },
    grain: { value: 0.025 }, vignette: { value: 0.35 }, saturation: { value: 0.82 },
    interf: { value: 0 },    // interférences vidéo FPV (0..1)
    snow: { value: 0 },      // neige plein écran : plus d'image (0..1)
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float time, grain, vignette, saturation, interf, snow;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      float tf = floor(time * 30.0);               // une nouvelle « trame » vidéo à 30 i/s
      // déchirures : des bandes de lignes décalées horizontalement
      float band = floor(vUv.y * 36.0);
      float torn = step(1.0 - interf * 0.45, hash(vec2(band, tf)));
      float tear = (hash(vec2(floor(vUv.y * 260.0), tf)) - 0.5) * torn * interf * 0.08;
      // barre qui défile verticalement (synchro perdue)
      float roll = fract(vUv.y * 0.8 + time * 0.23);
      float bar = smoothstep(0.0, 0.05, roll) * smoothstep(0.14, 0.05, roll) * interf;
      uv.x += tear + bar * 0.012 * sin(vUv.y * 420.0 + time * 40.0);
      // décalage chromatique
      float ca = interf * 0.005 + abs(tear) * 0.4;
      vec3 c = vec3(texture2D(tDiffuse, uv + vec2(ca, 0.0)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - vec2(ca, 0.0)).b);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c += vec3(-0.012, 0.0, 0.016) * (1.0 - l) + vec3(0.016, 0.008, -0.012) * l;
      c = (c - 0.5) * 1.06 + 0.5;
      vec2 d = vUv - 0.5;
      c *= 1.0 - vignette * dot(d, d) * 1.6;
      c += (hash(vUv * 1000.0 + fract(time) * 100.0) - 0.5) * grain;
      // neige analogique (pixels grossiers + lignes plus ou moins claires)
      vec2 px = floor(vUv * vec2(400.0, 240.0));
      float sn = hash(px + tf * 1.7);
      sn = mix(sn, hash(vec2(px.y, tf)), 0.35);
      float amount = clamp(interf * interf * 0.55 * (0.6 + torn) + bar * 1.5 + snow, 0.0, 1.0);
      c = mix(c, vec3(sn * 0.85 + 0.08), amount);
      // pertes de luminance : l'image saute
      c *= 1.0 - interf * 0.45 * step(0.82, hash(vec2(tf, 7.0)));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

async function init() {
  const loading = document.getElementById('loading');
  const start = document.getElementById('start');
  const status = (t) => { loading.firstElementChild.textContent = t; return new Promise((r) => setTimeout(r, 20)); };

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const pr = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  document.getElementById('app').appendChild(renderer.domElement);

  await status('Chargement des textures…');
  const [ground, propTex, skyData, foliage, models] = await Promise.all([loadGroundTextures(), loadPropTextures(), loadSky(), loadFoliageTextures(renderer), loadModels()]);

  const scene = new THREE.Scene();
  const fogColor = skyData.horizon.clone().multiplyScalar(SKY_INTENSITY);
  scene.fog = new THREE.FogExp2(fogColor.clone(), 0.0011);
  scene.background = fogColor.clone();

  // Éclairage : l'HDRI éclaire toute la scène (lumière diffuse de ciel couvert),
  // un soleil voilé donne les ombres portées.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(skyData.tex).texture;
  scene.environmentIntensity = 1.0;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.2, 7000);
  camera.rotation.order = 'YXZ';

  const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 900 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.4;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  const sky = makeSky(skyData.tex, fogColor);
  scene.add(sky);

  await status('Génération du champ de bataille…');
  const t0 = performance.now();
  buildTerrain(scene, makeGroundMaterial(ground));
  const { burning, marks, forest, colliders, staticMesh } = buildProps(scene, propTex, foliage, models);
  console.log(`Monde généré en ${Math.round(performance.now() - t0)} ms`);

  const effects = new Effects(scene, burning, getHeight);
  const grass = new Grass(scene, foliage.grass);
  const drone = new Drone(scene, models.drone);
  drone.spawn(baseInfo.pad, baseInfo.yaw);
  const link = new Link(baseInfo.antenna);
  const targets = new Targets(scene, { colliders, effects, models });
  const damage = new Damage(scene, [staticMesh]);
  const world = {
    surface: (x, z) => colliders.surface(x, z),
    hit: (x, y, z, r) => colliders.hit(x, y, z, r),
    terrain: getHeight,
  };

  console.log(`Caisse : ${models.crate.height.toFixed(2)} m de haut`);
  window.game = { drone, scene, renderer, marks, link, colliders, effects, targets, damage }; // accès depuis la console, pour le débogage
  const input = new Input(renderer.domElement);
  const hud = new Hud(marks, baseInfo);

  // ---- Messages d'état (crash, perte de liaison, décollage)
  const msg = document.getElementById('status');
  const msgTitle = msg.querySelector('.title'), msgSub = msg.querySelector('.sub');
  function showStatus(title, sub = '', kind = '') {
    if (!title) { msg.className = 'hidden'; return; }
    msg.className = kind;
    msgTitle.textContent = title;
    msgSub.textContent = sub;
  }
  const warn = document.getElementById('warn');
  let deadTime = -1;      // temps écoulé depuis la destruction / perte du drone (-1 : en vol)
  let wreck = new THREE.Vector3();
  let shake = 0;
  let videoLost = false;  // plus d'image FPV (liaison perdue ou drone détruit)
  let statusHold = '';    // bilan de l'impact, gardé à l'écran

  function respawn() {
    drone.spawn(baseInfo.pad, baseInfo.yaw);
    link.reset();
    deadTime = -1;
    videoLost = false;
    camPos.copy(drone.pos).addScaledVector(drone.forward, -4).add(new THREE.Vector3(0, 2, 0));
    setView(view);
  }

  const NAMES = { tank: 'char', apc: 'blindé', truck: 'camion' };
  function onCrash(ev) {
    effects.explode(ev.pos, ev.water);
    let res = { vehicles: [], soldiers: 0 };
    if (!ev.water) {
      res = targets.blast(ev.pos, ev.obstacle);
      // dégâts permanents : trace sur l'obstacle percuté, cratère si l'explosion a lieu près du sol
      const ob = ev.obstacle;
      if (ob && !ob.owner && ob.t === 1) {
        const { normal } = colliders.surfacePoint(ob, ev.pos);
        damage.markAt(ev.pos, normal, 2.4 + Math.random() * 0.8);
      }
      const g = getHeight(ev.pos.x, ev.pos.z);
      if (ev.pos.y - g < 3 && !(ob && ob.owner)) {
        const k = 1 - Math.max(0, ev.pos.y - g) / 3; // plus faible si la charge explose en l'air
        deformCrater(ev.pos.x, ev.pos.z, 1.2 + 0.4 * k, 0.5 * k);
        grass.rebuild();
      }
    }
    wreck.copy(ev.pos);
    deadTime = 0;
    videoLost = true;
    // caméra poursuite : on recule pour voir l'explosion
    tmp.copy(camPos).sub(ev.pos).setY(0);
    if (tmp.lengthSq() < 1) tmp.copy(drone.forward).negate();
    camPos.copy(ev.pos).addScaledVector(tmp.normalize(), 11).add(new THREE.Vector3(0, 4, 0));
    camPos.y = Math.max(camPos.y, getHeight(camPos.x, camPos.z) + 1.5);
    shake = 0.8;
    drone.root.visible = false;
    const hits = res.vehicles.map((t) => `${NAMES[t]} détruit`);
    for (const d of res.damaged ?? []) {
      hits.push(`${NAMES[d.type]} endommagé${d.top ? ' (toit)' : ''} — blindage ${Math.round(d.left * 100)} %`);
    }
    if (res.soldiers) hits.push(`${res.soldiers} soldat${res.soldiers > 1 ? 's' : ''} neutralisé${res.soldiers > 1 ? 's' : ''}`);
    if (hits.length) showStatus(res.vehicles.length || res.soldiers ? 'CIBLE ATTEINTE' : 'CIBLE TOUCHÉE', hits.join(' · '), 'hit');
    else showStatus(ev.shot ? 'DRONE ABATTU' : link.lost ? 'SIGNAL PERDU' : 'DRONE DÉTRUIT',
      ev.water ? 'Le drone est tombé dans la rivière' : ev.shot ? 'Touché par des tirs d\'infanterie'
        : link.lost ? 'Le drone s\'est écrasé sans liaison'
        : ev.detonated ? 'Charge déclenchée — aucune cible à portée' : 'Collision',
      'dead');
    statusHold = hits.length ? hits.join(' · ') : '';
  }

  // ---- Post-traitement
  const target = new THREE.WebGLRenderTarget(innerWidth * pr, innerHeight * pr, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new AOPass(scene, camera, innerWidth, innerHeight);
  gtao.updateGtaoMaterial({ radius: 2.0, distanceExponent: 1.5, thickness: 3, scale: 1.0, samples: 8 });
  gtao.blendIntensity = 0.9;
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.setSize(innerWidth, innerHeight);

  // ---- Caméra
  let view = 'chase';
  let hitFlash = 0, underFire = 0; // impact de balle sur le drone (parasites), balles qui frôlent
  let camElev = 0.3;   // élévation de la caméra poursuite (rad)
  let fpvTilt = 0.17;  // inclinaison de la caméra FPV vers le haut (rad), comme sur un vrai drone FPV
  const camTiltQ = new THREE.Quaternion(), xAxis = new THREE.Vector3(1, 0, 0);
  const camPos = new THREE.Vector3().copy(drone.pos).add(new THREE.Vector3(0, 2, 5));
  const tmp = new THREE.Vector3();

  function updateCamera(dt, inp) {
    // outil de développement : game.debugCam = { pos: Vector3, at: Vector3 } fige la caméra
    const dbg = window.game?.debugCam;
    if (dbg) { camera.position.copy(dbg.pos); camera.lookAt(dbg.at); return; }
    const f = drone.forward;
    if (deadTime >= 0 && view === 'chase') {
      // le drone est détruit : la caméra reste en place et regarde l'épave
      camera.position.copy(camPos);
      if (shake > 0) {
        camera.position.x += (Math.random() - 0.5) * shake * 0.6;
        camera.position.y += (Math.random() - 0.5) * shake * 0.6;
        shake = Math.max(0, shake - dt * 1.2);
      }
      camera.lookAt(wreck);
    } else if (view === 'chase') {
      camElev = THREE.MathUtils.clamp(camElev + inp.mdy * 0.002, -0.25, 1.35);
      const dist = 3.4 + drone.vel.length() * 0.05;
      tmp.copy(drone.pos)
        .addScaledVector(f, -Math.cos(camElev) * dist)
        .add(new THREE.Vector3(0, Math.sin(camElev) * dist + 0.4, 0));
      camPos.lerp(tmp, 1 - Math.exp(-8 * dt));
      camPos.y = Math.max(camPos.y, getHeight(camPos.x, camPos.z) + 0.5);
      camera.position.copy(camPos);
      camera.lookAt(tmp.copy(drone.pos).addScaledVector(f, 1.5).add(new THREE.Vector3(0, 0.3, 0)));
    } else {
      // caméra fixée au châssis : elle suit exactement l'assiette du drone
      fpvTilt = THREE.MathUtils.clamp(fpvTilt - inp.mdy * 0.002, -0.6, 0.8);
      camera.quaternion.copy(drone.q).multiply(camTiltQ.setFromAxisAngle(xAxis, fpvTilt));
      camera.position.copy(drone.root.position).add(tmp.set(0, 0.06, -0.25).applyQuaternion(drone.q));
      camPos.copy(camera.position);
    }
  }

  function setView(v) {
    view = v;
    drone.root.visible = v !== 'fpv' && drone.alive;
    camera.fov = v === 'fpv' ? 95 : 72;
    camera.updateProjectionMatrix();
    document.body.classList.toggle('fpv', v === 'fpv');
    grade.uniforms.grain.value = v === 'fpv' ? 0.09 : 0.025;
    grade.uniforms.saturation.value = v === 'fpv' ? 0.65 : 0.82;
  }

  // ---- Démarrage / capture de la souris
  loading.classList.add('hidden');
  start.classList.remove('hidden');
  start.addEventListener('click', () => {
    start.classList.add('hidden');
    renderer.domElement.requestPointerLock?.();
  });
  renderer.domElement.addEventListener('click', () => {
    if (!input.locked) renderer.domElement.requestPointerLock?.();
  });

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
  });

  // ---- Boucle
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const inp = input.read();
    if (input.consume('KeyV') || input.consume('KeyC') || inp.toggleView) setView(view === 'fpv' ? 'chase' : 'fpv');
    if (input.consume('KeyH')) document.getElementById('help').classList.toggle('hidden');
    if (input.consume('KeyG')) gtao.enabled = !gtao.enabled; // occlusion ambiante (coûteuse)
    if (input.consume('KeyM') || inp.toggleMode) drone.setMode(drone.mode === 'stab' ? 'acro' : 'stab');

    // ---- Vol, liaison radio, crash
    if (deadTime >= 0) {
      deadTime += dt;
      const want = [input.consume('Enter'), input.consume('KeyR'), inp.respawn].some(Boolean);
      if (deadTime > 0.8 && want) respawn();
      else if (deadTime > 0.8) msgSub.textContent = (statusHold ? statusHold + ' — ' : '') + 'Entrée / R : nouveau drone depuis la base';
    } else {
      if (drone.state === 'flying' || drone.state === 'landed') link.update(dt, drone.pos);
      if (link.lost && drone.state === 'flying') {
        drone.cutLink();
        videoLost = true;
        showStatus('SIGNAL PERDU', 'Le drone ne répond plus', 'dead');
      } else if (link.lost && drone.state === 'landed') {
        // posé hors de portée : le drone est perdu, mais pas d'explosion
        drone.destroy();
        wreck.copy(drone.pos);
        deadTime = 0; videoLost = true;
        showStatus('SIGNAL PERDU', 'Drone posé hors de portée', 'dead');
      }
      let ev = drone.update(dt, link.lost ? { forward: 0, right: 0, up: 0, yaw: 0, mdx: 0, mdy: 0, wheel: 0 } : inp, world);
      // mise à feu volontaire (F, clic gauche, manette B), ou contact avec un soldat
      const fire = [input.consume('KeyF'), input.consume('Mouse0'), inp.detonate].some(Boolean);
      if (!ev && ((fire && !link.lost) || (drone.alive && targets.touches(drone.pos, 0.3)))) {
        ev = drone.detonate();
        if (ev) ev.detonated = true;
      }
      if (ev?.type === 'crash') onCrash(ev);
      input.consume('Enter'); input.consume('KeyR');
    }
    if (deadTime < 0 && drone.state === 'landed') {
      const atBase = drone.pos.distanceTo(baseInfo.pad) < 3;
      showStatus(atBase ? 'PRÊT AU DÉCOLLAGE' : 'POSÉ', 'Espace / ↑ pour décoller', 'info');
    } else if (deadTime < 0 && drone.state === 'flying') showStatus('');

    // alertes liaison
    let w = '';
    if (deadTime < 0 && !link.lost && drone.state === 'flying') {
      if (hitFlash > 0) w = 'DRONE TOUCHÉ';
      else if (underFire > 0) w = 'SOUS LE FEU';
      else if (link.quality < 0.3) w = 'SIGNAL CRITIQUE';
      else if (link.jam > 0.25) w = 'BROUILLAGE';
      else if (link.quality < 0.55) w = 'SIGNAL FAIBLE';
    }
    warn.textContent = w;
    warn.classList.toggle('hidden', !w);

    // interférences : en vue FPV seulement (c'est le retour vidéo qui est brouillé)
    const fpv = view === 'fpv';
    grade.uniforms.interf.value = fpv ? (videoLost ? 1 : Math.min(1, link.noise + hitFlash * 0.7)) : 0;
    grade.uniforms.snow.value = fpv && videoLost ? 1 : 0;

    updateCamera(dt, inp);
    effects.update(dt);
    // l'infanterie tire sur le drone
    const fireEv = targets.update(dt, drone, camera.position);
    for (let i = 0; i < fireEv.hits && deadTime < 0; i++) {
      const r = drone.hit();
      if (!r) break;
      hitFlash = 1;
      shake = Math.max(shake, 0.25);
      if (r === 'down') showStatus('DRONE TOUCHÉ', 'Moteurs hors service — le drone tombe', 'dead');
    }
    hitFlash = Math.max(0, hitFlash - dt * 2.5);
    underFire = fireEv.nearMiss || fireEv.hits ? 1.5 : Math.max(0, underFire - dt);
    forest.update(dt, camera.position);
    grass.update(dt, camera.position);

    // l'ombre portée suit le drone
    sun.target.position.set(drone.pos.x, drone.ground, drone.pos.z);
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 400);
    sky.position.copy(camera.position);
    grade.uniforms.time.value += dt;

    hud.update(dt, drone, view, link, targets);
    composer.render(dt);
  });
}

init().catch((err) => {
  console.error(err);
  document.getElementById('loading').textContent = 'Erreur : ' + err.message;
});
