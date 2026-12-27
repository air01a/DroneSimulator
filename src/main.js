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
import { difficulty, setDifficulty } from './difficulty.js';
import { Targets } from './targets.js';
import { Damage } from './damage.js';
import { Link } from './link.js';
import { baseInfo } from './base.js';
import { Missions } from './missions.js';
import { WEAPONS } from './weapons.js';
import { Bombs, predictImpact } from './bombs.js';
import { DRONE_TYPES, TYPE_ORDER } from './drone.js';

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
  const { burning, marks, forest, colliders, staticMesh, houseMeshes } = buildProps(scene, propTex, foliage, models);
  console.log(`Monde généré en ${Math.round(performance.now() - t0)} ms`);

  const effects = new Effects(scene, burning, getHeight);
  const grass = new Grass(scene, foliage.grass);
  const drone = new Drone(scene, models);
  drone.spawn(baseInfo.pad, baseInfo.yaw);
  const link = new Link(baseInfo.antenna);
  const targets = new Targets(scene, { colliders, effects, models });
  const damage = new Damage(scene, [staticMesh, ...houseMeshes]);
  const missions = new Missions(scene, { targets, effects, colliders, models });
  const bombs = new Bombs(scene);
  const world = {
    surface: (x, z) => colliders.surface(x, z),
    hit: (x, y, z, r) => colliders.hit(x, y, z, r),
    terrain: getHeight,
  };

  console.log(`Caisse : ${models.crate.height.toFixed(2)} m de haut`);
  window.game = { drone, scene, renderer, marks, link, colliders, effects, targets, damage, missions, camera, bombs }; // accès depuis la console, pour le débogage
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

  function respawn(count = true) {
    if (count) missions.newDrone();
    drone.spawn(baseInfo.pad, baseInfo.yaw);
    link.reset();
    link.rangeK = drone.cfg.range;
    deadTime = -1;
    videoLost = false;
    camPos.copy(drone.pos).addScaledVector(drone.forward, -4).add(new THREE.Vector3(0, 2, 0));
    setView(view);
  }

  const NAMES = { tank: 'char', apc: 'blindé', truck: 'camion' };
  // explosion d'une munition (charge du drone kamikaze ou grenade larguée) : dégâts, traces, bilan
  function strike(pos, obstacle, water, w) {
    effects.explode(pos, water, w.k);
    let res = { vehicles: [], damaged: [], soldiers: 0 };
    let objs = [];
    const wasDone = missions.done;
    if (!water) {
      objs = missions.blast(pos, obstacle, w);
      res = targets.blast(pos, obstacle, w);
      // dégâts permanents : trace sur l'obstacle percuté, cratère si l'explosion a lieu près du sol
      if (obstacle && !obstacle.owner && obstacle.t === 1) {
        const { normal } = colliders.surfacePoint(obstacle, pos);
        damage.markAt(pos, normal, (2.4 + Math.random() * 0.8) * Math.sqrt(w.k));
      }
      const g = getHeight(pos.x, pos.z);
      if (pos.y - g < 3 && !(obstacle && obstacle.owner)) {
        const k = (1 - Math.max(0, pos.y - g) / 3) * w.crater; // plus faible si la charge explose en l'air
        deformCrater(pos.x, pos.z, (1.2 + 0.4 * k) * Math.max(0.5, w.crater), 0.5 * k);
        grass.rebuild();
      }
    }
    const hits = objs.map((n) => `${n} détruit`).concat(res.vehicles.map((t) => `${NAMES[t]} détruit`));
    for (const d of res.damaged ?? []) {
      hits.push(`${NAMES[d.type]} endommagé${d.top ? ' (toit)' : ''} — blindage ${Math.round(d.left * 100)} %`);
    }
    if (res.soldiers) hits.push(`${res.soldiers} soldat${res.soldiers > 1 ? 's' : ''} neutralisé${res.soldiers > 1 ? 's' : ''}`);
    const won = missions.done && !wasDone;
    if (won) {
      const { drones } = missions;
      hits.push(`${drones} drone${drones > 1 ? 's' : ''} engagé${drones > 1 ? 's' : ''} · ${clock2(missions.time)}`);
    }
    return { hits, won, kill: objs.length || res.vehicles.length || res.soldiers };
  }

  // impact d'une grenade larguée : bilan affiché sous le compas, le drone continue de voler
  let reportT = 0;
  const report = document.getElementById('report');
  function onBomb(b) {
    const r = strike(b.pos, b.obstacle, b.water, WEAPONS[b.weapon]);
    const text = r.won ? 'MISSION ACCOMPLIE — ' + r.hits.join(' · ')
      : r.hits.length ? 'IMPACT — ' + r.hits.join(' · ') : 'IMPACT — aucune cible touchée';
    report.textContent = text;
    report.className = r.won ? 'win' : '';
    reportT = r.won ? 8 : 4;
  }

  function onCrash(ev) {
    const w = ev.weapon ? WEAPONS[ev.weapon] : null;
    let r = { hits: [], won: false, kill: 0 };
    if (w) r = strike(ev.pos, ev.obstacle, ev.water, w);
    else effects.explode(ev.pos, ev.water, 0.3); // largueur qui s'écrase : batterie qui brûle, pas de charge
    const hits = r.hits;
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
    if (r.won) showStatus('MISSION ACCOMPLIE', hits.join(' · '), 'win');
    else if (hits.length) showStatus(r.kill ? 'CIBLE ATTEINTE' : 'CIBLE TOUCHÉE', hits.join(' · '), 'hit');
    else showStatus(ev.shot ? 'DRONE ABATTU' : link.lost ? 'SIGNAL PERDU' : 'DRONE DÉTRUIT',
      ev.water ? 'Le drone est tombé dans la rivière' : ev.shot ? 'Touché par des tirs ennemis'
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

  const acroUp = new THREE.Vector3(), camUpVec = new THREE.Vector3(0, 1, 0);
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
    } else if (view === 'chase' && drone.cfg.kind === 'wing' && drone.mode === 'acro' && drone.state === 'flying') {
      // aile en vol manuel : caméra derrière la trajectoire, qui suit aussi le roulis (loopings, tonneaux)
      const v = drone.vel.length();
      const dir = v > 3 ? tmp.copy(drone.vel).divideScalar(v) : tmp.set(0, 0, -1).applyQuaternion(drone.q);
      const up = acroUp.set(0, 1, 0).applyQuaternion(drone.q);
      const dist = drone.cfg.cam + v * 0.05;
      const want = dir.clone().multiplyScalar(-dist).addScaledVector(up, dist * 0.22).add(drone.pos);
      camPos.lerp(want, 1 - Math.exp(-6 * dt));
      camPos.y = Math.max(camPos.y, getHeight(camPos.x, camPos.z) + 0.5);
      camUpVec.lerp(up, 1 - Math.exp(-5 * dt)).normalize();
      camera.up.copy(camUpVec);
      camera.position.copy(camPos);
      camera.lookAt(dir.multiplyScalar(4).add(drone.pos));
      camera.up.set(0, 1, 0); // les autres vues gardent la verticale
    } else if (view === 'chase') {
      camUpVec.set(0, 1, 0);
      camElev = THREE.MathUtils.clamp(camElev + inp.mdy * 0.002, -0.25, 1.35);
      const dist = drone.cfg.cam + drone.vel.length() * 0.05;
      tmp.copy(drone.pos)
        .addScaledVector(f, -Math.cos(camElev) * dist)
        .add(new THREE.Vector3(0, Math.sin(camElev) * dist + 0.4, 0));
      camPos.lerp(tmp, 1 - Math.exp(-8 * dt));
      camPos.y = Math.max(camPos.y, getHeight(camPos.x, camPos.z) + 0.5);
      camera.position.copy(camPos);
      camera.lookAt(tmp.copy(drone.pos).addScaledVector(f, 1.5).add(new THREE.Vector3(0, 0.3, 0)));
    } else if (view === 'drop') {
      // caméra de largage : nacelle stabilisée, verticale, le haut de l'image vers l'avant du drone
      camera.quaternion.setFromEuler(dropEuler.set(-Math.PI / 2, drone.yaw, 0, 'YXZ'));
      camera.position.copy(drone.root.position).add(tmp.set(0, -0.12, 0));
      camPos.copy(camera.position);
    } else {
      // caméra fixée au châssis : elle suit exactement l'assiette du drone
      fpvTilt = THREE.MathUtils.clamp(fpvTilt - inp.mdy * 0.002, -0.6, 0.8);
      camera.quaternion.copy(drone.q).multiply(camTiltQ.setFromAxisAngle(xAxis, fpvTilt));
      camera.position.copy(drone.root.position).add(tmp.fromArray(drone.cfg.fpv).applyQuaternion(drone.q));
      camPos.copy(camera.position);
    }
  }

  function setView(v) {
    if (v === 'drop' && drone.kamikaze) v = 'chase'; // pas de caméra de largage sur un drone kamikaze
    view = v;
    const video = v !== 'chase';
    drone.root.visible = !video && drone.alive;
    camera.fov = v === 'fpv' ? 95 : v === 'drop' ? dropFov : 72;
    camera.updateProjectionMatrix();
    document.body.classList.toggle('fpv', v === 'fpv');
    document.body.classList.toggle('drop', v === 'drop');
    grade.uniforms.grain.value = video ? 0.09 : 0.025;
    grade.uniforms.saturation.value = video ? 0.65 : 0.82;
  }
  let dropFov = 55;
  const dropEuler = new THREE.Euler();
  const dropMark = document.getElementById('drop-mark'), dropInfo = document.getElementById('drop-info');
  const impact = new THREE.Vector3();
  // réticule du point d'impact prévu (chute balistique depuis la position et la vitesse actuelles)
  // Aide au largage dans la scène (toutes les vues) : trajectoire prévue de la grenade et zone d'impact au sol
  // (anneau extérieur : rayon où les soldats sont neutralisés, disque intérieur : rayon d'effet sur un véhicule)
  const aid = new THREE.Group();
  const aidMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const aidRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), aidMat(0xff4a3a, 0.85));
  const aidDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), aidMat(0xff4a3a, 0.28));
  const aidCross = new THREE.Mesh(new THREE.RingGeometry(0, 0.25, 4).rotateX(-Math.PI / 2), aidMat(0xffe0d0, 0.9));
  const aidPathGeo = new THREE.BufferGeometry();
  aidPathGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 600), 3).setUsage(THREE.DynamicDrawUsage));
  const aidPath = new THREE.Line(aidPathGeo, new THREE.LineDashedMaterial({ color: 0xffb0a0, dashSize: 0.6, gapSize: 0.4, transparent: true, opacity: 0.8, depthTest: false, fog: false }));
  aidPath.frustumCulled = false;
  for (const m of [aidRing, aidDisc, aidCross, aidPath]) { m.renderOrder = 10; aid.add(m); }
  aid.visible = false;
  scene.add(aid);
  const path = [];
  let aidPred = null;
  function updateDropAid() {
    aidPred = null;
    const show = !drone.kamikaze && drone.state === 'flying' && !link.lost;
    if (show) aidPred = predictImpact(tmp.copy(drone.pos).add(new THREE.Vector3(0, -0.25, 0)), drone.vel, getHeight, impact, path);
    aid.visible = !!aidPred;
    if (!aidPred) return;
    const w = WEAPONS[drone.cfg.weapon];
    const ok = drone.bombs > 0;
    for (const m of [aidRing, aidDisc]) m.material.color.set(ok ? 0xff4a3a : 0x9a9a9a);
    const p = aidPred.point;
    aidRing.position.set(p.x, p.y + 0.15, p.z); aidRing.scale.setScalar(w.soldier);
    aidDisc.position.copy(aidRing.position); aidDisc.scale.setScalar(Math.max(0.6, w.vehicle));
    aidCross.position.copy(aidRing.position); aidCross.rotation.y = drone.yaw + Math.PI / 4;
    aidCross.scale.setScalar(Math.max(1, w.vehicle));
    // trajectoire : seulement en vue poursuite / FPV (en caméra de largage, elle se réduit à un point)
    const n = Math.min(path.length / 3, 600);
    aidPathGeo.attributes.position.array.set(path.slice(0, n * 3));
    aidPathGeo.setDrawRange(0, n);
    aidPathGeo.attributes.position.needsUpdate = true;
    aidPath.computeLineDistances();
    aidPath.visible = view !== 'drop';
    // caméra de largage : le réticule de l'écran suffit, on ne garde au sol que le disque central, discret
    aidRing.visible = view !== 'drop';
    aidDisc.material.opacity = view === 'drop' ? 0.16 : 0.28;
  }

  function updateDropOverlay() {
    if (view !== 'drop') return;
    const alt = drone.pos.y - drone.ground;
    const w = WEAPONS[drone.cfg.weapon];
    const pr = aidPred;
    if (pr) {
      const p = pr.point.clone().project(camera);
      const x = THREE.MathUtils.clamp((p.x * 0.5 + 0.5) * innerWidth, 10, innerWidth - 10);
      const y = THREE.MathUtils.clamp((-p.y * 0.5 + 0.5) * innerHeight, 10, innerHeight - 10);
      // taille du réticule = zone dangereuse pour les soldats, à l'échelle de l'image
      const dist = camera.position.distanceTo(pr.point);
      const px = (w.soldier / dist) * (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const size = THREE.MathUtils.clamp(px * 2, 26, innerHeight * 0.8);
      dropMark.style.display = '';
      dropMark.style.left = `${x}px`; dropMark.style.top = `${y}px`;
      dropMark.style.width = dropMark.style.height = `${size}px`;
      dropMark.style.margin = `${-size / 2}px 0 0 ${-size / 2}px`;
      dropMark.firstElementChild.style.left = `${size + 6}px`;
      dropMark.firstElementChild.textContent = `impact ${pr.time.toFixed(1)} s`;
    } else dropMark.style.display = 'none';
    dropMark.classList.toggle('empty', drone.bombs === 0);
    dropInfo.textContent = `HAUT. ${alt.toFixed(0)} m · ${drone.bombs}/${drone.cfg.bombs} ${w.name} · F : larguer · molette : zoom ×${(55 / dropFov).toFixed(1)}`;
  }

  // ---- Choix du drone (à la base)
  const hangar = document.getElementById('hangar');
  const hangarList = hangar.querySelector('.h-list');
  TYPE_ORDER.forEach((k, i) => {
    const t = DRONE_TYPES[k];
    const d = document.createElement('div');
    d.className = 'h-item';
    d.dataset.type = k;
    d.innerHTML = `<kbd>${i + 1}</kbd><b></b><small></small>`;
    d.querySelector('b').textContent = t.name;
    d.querySelector('small').textContent = t.desc;
    hangarList.appendChild(d);
  });
  function selectType(k) {
    if (k === drone.type) return;
    drone.setType(k);
    drone.spawn(baseInfo.pad, baseInfo.yaw);
    link.rangeK = drone.cfg.range;
    setView(view);
  }

  // ---- Démarrage / capture de la souris
  loading.classList.add('hidden');
  start.classList.remove('hidden');
  const resumeHint = document.getElementById('resume-hint');
  resumeHint.classList.add('hidden');
  let started = false;
  function openMenu() {
    document.exitPointerLock?.();
    resumeHint.classList.remove('hidden');
    for (const b of start.querySelectorAll('button[data-mission]')) b.classList.toggle('current', b.dataset.mission === (missions.active?.id ?? 'free'));
    start.classList.remove('hidden');
  }
  const levelButtons = start.querySelectorAll('button[data-level]');
  const showLevel = () => levelButtons.forEach((b) => b.classList.toggle('current', b.dataset.level === difficulty.key));
  showLevel();
  start.addEventListener('click', (e) => {
    const lv = e.target.closest('button[data-level]');
    if (lv) { setDifficulty(lv.dataset.level); showLevel(); return; } // le menu reste ouvert
    const b = e.target.closest('button[data-mission]');
    if (b) {
      // nouvelle mission (ou vol libre) : objectifs remis en place, drone neuf sur la base
      if (b.dataset.mission === 'free') missions.clear(); else missions.start(b.dataset.mission);
      respawn(false);
      showStatus('');
      missionPanel.classList.remove('compact');
    } else if (!started && e.target.closest('.panel')) return; // premier lancement : choisir dans le menu
    started = true;
    start.classList.add('hidden');
    renderer.domElement.requestPointerLock?.();
  });

  // ---- Ordre de mission et objectifs (coin supérieur droit)
  const missionPanel = document.getElementById('mission');
  const mp = { title: missionPanel.querySelector('.m-title'), brief: missionPanel.querySelector('.m-brief'), obj: missionPanel.querySelector('.m-obj'), foot: missionPanel.querySelector('.m-foot') };
  const clock2 = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  let panelAcc = 0, panelKey = '';
  function updateMissionPanel(dt) {
    panelAcc += dt;
    if (panelAcc < 0.25) return;
    panelAcc = 0;
    const m = missions.active;
    missionPanel.classList.toggle('hidden', !m);
    if (!m) return;
    missionPanel.classList.toggle('win', missions.done);
    const { n, total } = missions.progress;
    const key = m.id + missions.objs.map((o) => `${o.alive}${o.found}`).join('') + missions.done;
    if (key !== panelKey) {
      panelKey = key;
      mp.title.textContent = missions.done ? `MISSION ACCOMPLIE — ${m.name.toUpperCase()}` : `MISSION — ${m.name.toUpperCase()}`;
      mp.brief.textContent = m.brief;
      mp.obj.innerHTML = '';
      for (const o of missions.objs) {
        const d = document.createElement('div');
        d.className = !o.alive ? 'done' : o.found ? 'found' : '';
        d.textContent = `${!o.alive ? '■' : '□'} ${o.name}${o.alive ? (o.found ? ' — repéré' : ' — position inconnue') : ' — détruit'}`;
        mp.obj.appendChild(d);
      }
    }
    mp.foot.textContent = `${n}/${total} détruits · drones : ${missions.drones} · ${clock2(missions.time)}${missions.done ? ' · Tab : menu' : ''}`;
  }
  let notice = '', noticeT = 0;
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
    if (input.consume('KeyV')) setView(view === 'chase' ? 'fpv' : 'chase');
    if (input.consume('KeyC')) setView(view === 'drop' ? 'chase' : 'drop');
    if (inp.toggleView) setView(view === 'chase' ? 'fpv' : view === 'fpv' && !drone.kamikaze ? 'drop' : 'chase');
    if (view === 'drop' && inp.wheel) { // zoom de la caméra de largage
      dropFov = THREE.MathUtils.clamp(dropFov * (1 + inp.wheel * 0.12), 12, 75);
      camera.fov = dropFov; camera.updateProjectionMatrix();
      inp.wheel = 0;
    }
    if (input.consume('KeyH')) document.getElementById('help').classList.toggle('hidden');
    if (input.consume('Tab')) openMenu();
    if (input.consume('KeyB')) missionPanel.classList.toggle('compact');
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
      // F, clic gauche, manette B : mise à feu (kamikaze) ou largage d'une grenade
      const fire = [input.consume('KeyF'), input.consume('Mouse0'), inp.detonate].some(Boolean);
      if (drone.kamikaze) {
        if (!ev && ((fire && !link.lost) || (drone.alive && targets.touches(drone.pos, 0.3)))) {
          ev = drone.detonate();
          if (ev) ev.detonated = true;
        }
      } else if (fire && !link.lost && drone.state === 'flying') {
        const b = drone.drop();
        if (b) bombs.release(b);
        else { report.textContent = 'PLUS DE GRENADES — retour à la base pour réarmer'; report.className = ''; reportT = 2.5; }
      }
      if (ev?.type === 'crash') onCrash(ev);
      if (ev?.type === 'takeoff' && !drone.kamikaze && view !== 'drop') { // rappel : caméra verticale pour viser
        report.textContent = 'C : caméra de largage (vue vers le sol)'; report.className = ''; reportT = 4;
      }
      input.consume('Enter'); input.consume('KeyR');
    }
    // à la base : choix du drone (1 à 4), réarmement et remise en état des largueurs
    const atBase = deadTime < 0 && drone.state === 'landed' && drone.pos.distanceTo(baseInfo.pad) < 12; // posé dans l'enceinte de la base
    for (let i = 0; i < TYPE_ORDER.length; i++) {
      if ((input.consume(`Digit${i + 1}`) | input.consume(`Numpad${i + 1}`)) && atBase) selectType(TYPE_ORDER[i]);
    }
    if (atBase && !drone.kamikaze && (drone.bombs < drone.cfg.bombs || drone.hp < drone.cfg.hp)) {
      drone.rearm(); drone.repair();
      report.textContent = 'RÉARMÉ — batterie changée'; report.className = ''; reportT = 2.5;
    }
    hangar.classList.toggle('hidden', !atBase);
    if (atBase) for (const d of hangarList.children) d.classList.toggle('sel', d.dataset.type === drone.type);
    if (deadTime < 0 && drone.state === 'landed') {
      showStatus(atBase ? 'PRÊT AU DÉCOLLAGE' : 'POSÉ', drone.cfg.kind === 'wing' ? 'Espace / ↑ : lancer l\'aile' : 'Espace / ↑ pour décoller', 'info');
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
    // messages de mission (objectif repéré…)
    if (missions.events.length) { notice = missions.events.shift(); noticeT = 3; }
    noticeT -= dt;
    if (!w && noticeT > 0 && deadTime < 0) w = notice;
    warn.textContent = w;
    warn.classList.toggle('hidden', !w);

    // interférences : en vue FPV seulement (c'est le retour vidéo qui est brouillé)
    const fpv = view !== 'chase';
    grade.uniforms.interf.value = fpv ? (videoLost ? 1 : Math.min(1, link.noise + hitFlash * 0.7)) : 0;
    grade.uniforms.snow.value = fpv && videoLost ? 1 : 0;

    updateCamera(dt, inp);
    updateDropAid();
    updateDropOverlay();
    // grenades en chute (elles continuent de tomber même si le drone est perdu)
    for (const b of bombs.update(dt, world, (p, r) => targets.touches(p, r))) onBomb(b);
    reportT -= dt;
    report.classList.toggle('hidden', reportT <= 0);
    effects.update(dt, camera.position);
    // l'infanterie tire sur le drone
    const fireEv = targets.update(dt, drone, camera.position);
    fireEv.hits += missions.update(dt, drone).hits; // canons antiaériens des missions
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

    hud.update(dt, drone, view, link, targets, missions);
    updateMissionPanel(dt);
    composer.render(dt);
  });
}

init().catch((err) => {
  console.error(err);
  document.getElementById('loading').textContent = 'Erreur : ' + err.message;
});
