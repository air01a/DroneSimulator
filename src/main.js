import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildTerrain, getHeight, deformCrater, frontZ, trenchLines, WATER_Y } from './terrain.js';
import { map, setMap } from './maps.js';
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
import { Relays } from './relay.js';
import { Sound } from './sound.js';
import { assistFor, meetingPoint, steer } from './intercept.js';
import { baseInfo } from './base.js';
import { Missions, agree } from './missions.js';
import { MISSIONS, RELAY, fleetFor, fleetText, fleetSize, pickType } from './missionRules.js';
import { WEAPONS } from './weapons.js';
import { Shelling } from './shelling.js';
import * as campaign from './campaign.js';
import { BATTERY, batteryAlert } from './battery.js';
import { Bombs, predictImpact } from './bombs.js';
import { DRONE_TYPES, TYPE_ORDER } from './drone.js';
import { night, setNight, nextSensor, pickSensor, SENSORS } from './night.js';
import { sensorUniforms, SENSOR_ID } from './sensors.js';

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
// Ambiances : mêmes lumières de jour et de nuit, seuls leurs réglages changent (aucun shader recompilé)
const AMBIENCE = {
  day: { sun: 1.6, sunColor: 0xfff1dc, env: 1, sky: [1, 1, 1], smoke: 1 },
  night: { sun: 0.22, sunColor: 0x9db8ff, env: 0.06, sky: [0.036, 0.048, 0.08], smoke: 0.08 }, // peu de lune, couvert
};
const IR_GAIN = 7;       // amplification de la caméra de nuit
const CHASE_GAIN = 3;    // vue poursuite la nuit : éclaircie, pour garder un décor lisible

// Ciel : l'image HDRI, fondue vers la couleur du brouillard à l'horizon.
// Rendu en linéaire : la tonalité est appliquée ensuite par OutputPass, comme pour le reste de la scène.
function makeSky(tex, fogColor) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { tSky: { value: tex }, fogColor: { value: fogColor }, intensity: { value: new THREE.Vector3().setScalar(SKY_INTENSITY) }, uSensor: sensorUniforms.uSensor },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tSky; uniform vec3 fogColor; uniform vec3 intensity; uniform float uSensor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 sky = texture2D(tSky, uv).rgb * intensity;
        gl_FragColor = vec4(mix(fogColor, sky, smoothstep(0.0, 0.09, d.y)), 1.0);
        if (uSensor > 1.5) gl_FragColor.rgb = vec3(mix(0.045, 0.008, smoothstep(0.0, 0.5, d.y))); // thermique : ciel froid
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
    mono: { value: 0 },      // 0 : couleur, 1 : vert (vision nocturne), 2 : noir et blanc (thermique)
    snow: { value: 0 },      // neige plein écran : plus d'image (0..1)
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float time, grain, vignette, saturation, interf, snow, mono;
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
      c = mix(vec3(l), c, mono > 0.5 ? 0.0 : saturation);
      if (mono > 0.5 && mono < 1.5) c *= vec3(0.62, 1.08, 0.66);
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

  const sky = makeSky(skyData.tex, fogColor.clone());
  scene.add(sky);

  function applyNight() {
    const a = night.on ? AMBIENCE.night : AMBIENCE.day;
    sun.intensity = a.sun;
    sun.color.set(a.sunColor);
    scene.environmentIntensity = a.env;
    sky.material.uniforms.intensity.value.fromArray(a.sky).multiplyScalar(SKY_INTENSITY);
    const fog = sky.material.uniforms.fogColor.value.copy(fogColor);
    fog.r *= a.sky[0]; fog.g *= a.sky[1]; fog.b *= a.sky[2];
    scene.fog.color.copy(fog);
    scene.background.copy(fog);
    sensorUniforms.uAmbient.value = a.smoke;
    sensorUniforms.uSunHeat.value = night.on ? 0 : 1;
  }
  applyNight();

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
  const relays = new Relays(scene, models);
  const sound = new Sound(baseInfo);
  effects.onBlast = (p, k) => sound.blast(p, k);
  targets.gun.onShot = (p, k) => sound.shot(p, k > 1.5);
  // obus d'ambiance : jamais près du drone, des relais, de la base, des obstacles, des tranchées ni des cibles
  const apart = (x, z, p, d) => Math.abs(p.x - x) > d || Math.abs(p.z - z) > d;
  let craters = 0;
  const shelling = new Shelling({
    front: frontZ,
    free: (x, z) => apart(x, z, drone.pos, 90) && apart(x, z, baseInfo.pad, 160) && relays.list.every((r) => apart(x, z, r.pos, 80))
      && !colliders.hit(x, getHeight(x, z) + 1.5, z, 4)
      && targets.vehicles.every((v) => apart(x, z, v, 35)) && missions.objs.every((o) => o.kind === 'air' || apart(x, z, o, 40))
      && targets.convoys.every(({ road: r }) => Math.abs((x - r.p0[0]) * r.dir[1] - (z - r.p0[1]) * r.dir[0]) > 12)
      && targets.soldiers.list.every((s) => !s.alive || apart(x, z, s, 25))
      && trenchLines.every((l) => l.every(([tx, tz]) => apart(x, z, { x: tx, z: tz }, 14))),
    fire: (x, z, k) => {
      const g = getHeight(x, z), water = g < WATER_Y;
      effects.explode(new THREE.Vector3(x, water ? WATER_Y : g + 0.5, z), water, k, true);
      if (!water && craters++ < 80) deformCrater(x, z, 1.4 + k * 0.7, 0.25 * k); // le terrain ne se laboure pas sans fin
    },
  });
  const world = {
    surface: (x, z) => colliders.surface(x, z),
    hit: (x, y, z, r) => colliders.hit(x, y, z, r),
    terrain: getHeight,
  };

  console.log(`Caisse : ${models.crate.height.toFixed(2)} m de haut`);
  window.game = { drone, scene, renderer, marks, link, colliders, effects, targets, damage, missions, camera, bombs, relays, sound, shelling }; // accès depuis la console, pour le débogage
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
    if (missions.limited) { // type épuisé : on prépare un autre appareil
      const type = pickType(missions.stock, drone.type);
      if (type && type !== drone.type) { drone.setType(type); sensor = pickSensor(sensor, type); }
    }
    drone.spawn(baseInfo.pad, baseInfo.yaw);
    link.reset();
    link.rangeK = drone.cfg.range;
    deadTime = -1;
    videoLost = false;
    guided = false; prey = null;
    fpvTilt = drone.cfg.camUp ?? 0.17; gimbalTilt = 0; gimbal = drone.type === 'interceptor' ? 1 : 0;
    camPos.copy(drone.pos).addScaledVector(drone.forward, -4).add(new THREE.Vector3(0, 2, 0));
    setView(view);
  }

  // ---- Campagne : réserve tenue à jour pendant la mission, crédits, enchaînement
  let camp = campaign.load(); // null : pas de campagne commencée
  let run = false;            // la mission en cours est celle de la campagne
  let runOver = false;        // son résultat est déjà enregistré
  let delivered = '';         // bilan affiché dans l'ordre de mission après une victoire
  const count = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  const campResult = () => `${count(camp.kills, 'cible détruite', 'cibles détruites')}, ${count(camp.lost, 'drone perdu', 'drones perdus')}, ${count(camp.tries, 'mission lancée', 'missions lancées')} pour ${campaign.ORDER.length} réussies`;
  const campOpen = () => !!camp && !!campaign.current(camp);
  // crédits d'une frappe, dans tous les modes ; renvoie le texte du bilan
  function earn(what) {
    const n = campOpen() ? campaign.reward(what) : 0;
    if (!n) return '';
    camp.credits += n; camp.kills += (what.vehicles?.length ?? 0) + (what.objectives ?? 0);
    campaign.save(camp);
    return `+${n} crédit${n > 1 ? 's' : ''}`;
  }
  function trackCampaign() {
    if (!missions.active || runOver || !campOpen()) return;
    if (run) {
      const reserve = { ...missions.stock, relay: missions.stock.relay + missions.posted }; // un relais en poste sera récupéré
      const gone = fleetSize(camp.reserve) - fleetSize(reserve);
      if (gone) { camp.reserve = reserve; camp.lost += gone; campaign.save(camp); }
    }
    if (!missions.done && !missions.failed) return;
    runOver = true;
    if (run) camp.time += missions.time;
    if (missions.done && run) {
      const got = fleetText(campaign.win(camp));
      delivered = campOpen() ? `Campagne : +${campaign.WIN.campaign} crédits${got ? `. Renforts : ${got}` : ''}. Mission suivante : ${campaign.current(camp).name}.`
        : `Campagne terminée ! ${campResult()}.`;
    } else if (missions.done) {
      camp.credits += campaign.WIN.single;
      delivered = `Campagne : +${campaign.WIN.single} crédits.`;
    }
    campaign.save(camp);
  }
  // après une victoire de campagne : mission suivante, ou menu si c'était la dernière
  const nextInCampaign = () => { if (campOpen()) startMission(campaign.current(camp).id, true); else openMenu(); };

  // mise en place d'une mission (ou vol libre) : objectifs neufs, premier drone sur la base
  // inCampaign : mission de la campagne, avec les drones de la réserve
  function startMission(id, inCampaign = false) {
    bombs.clear(); relays.clear();
    run = inCampaign; runOver = false; delivered = '';
    if (run) { camp.reserve = campaign.launchFleet(camp); camp.tries++; campaign.save(camp); }
    if (id === 'free') missions.clear(); else missions.start(id, run ? camp.reserve : null);
    const first = missions.active?.first;
    if (first && first !== drone.type) { drone.setType(first); sensor = pickSensor(sensor, first); }
    respawn();
    showStatus('');
    reportT = 0; noticeT = 0; failShown = false;
  }

  let failShown = false;
  // annonces de la batterie, une seule fois par niveau et par vol
  let batLevel = 0;
  function watchBattery() {
    if (drone.charge > 0.97) batLevel = 0;
    if (drone.state !== 'flying' || link.lost) return;
    const home = Math.hypot(baseInfo.pad.x - drone.pos.x, baseInfo.pad.z - drone.pos.z);
    const level = batteryAlert(drone.type, drone.charge, home, drone.kamikaze, difficulty.battery);
    if (level <= batLevel) return;
    batLevel = level;
    sound.battery();
    const pct = Math.ceil(drone.charge * 100);
    if (level === 1) say(`BATTERIE ${pct} % — il est temps de rentrer`, 4);
    else if (level === 2) say(`BATTERIE FAIBLE — ${pct} %`, 4);
    else if (level === 4) say(drone.type === 'wing' ? 'BATTERIE VIDE — moteur coupé, planez' : 'BATTERIE VIDE — descente automatique, choisissez où vous poser', 5);
  }
  const say = (text, t = 3, kind = '') => { report.textContent = text; report.className = kind; reportT = t; };

  // F sur le drone relais : il reste en poste, et on reprend un autre drone à la base
  let strikeType = 'fpv'; // dernier type choisi autre que le relais
  function postRelay() {
    if (drone.empty) { say('BATTERIE VIDE — relais impossible à activer'); return; }
    if (drone.pos.y - drone.ground < RELAY.minAlt) { say(`RELAIS : MONTEZ À ${RELAY.minAlt} m AU MOINS`); return; }
    relays.deploy(drone);
    missions.relayPosted();
    drone.setType(missions.limited ? pickType(missions.stock, strikeType) : strikeType);
    sensor = pickSensor(sensor, drone.type);
    respawn();
    say('RELAIS EN POSTE — à vous de choisir le drone suivant', 5);
  }

  const NAMES = { tank: 'char', apc: 'blindé', truck: 'camion' };
  // explosion d'une munition (charge du drone kamikaze ou grenade larguée) : dégâts, traces, bilan
  function strike(pos, obstacle, water, w) {
    effects.explode(pos, water, w.k);
    let res = { vehicles: [], damaged: [], soldiers: 0 };
    let objs = { destroyed: [], damaged: [] };
    const wasDone = missions.done;
    if (!water) {
      res = targets.blast(pos, obstacle, w);
      objs = missions.blast(pos, obstacle, w); // après les véhicules, dont certains sont des objectifs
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
    const hits = objs.destroyed.map((n) => `${n} ${agree(n, 'détruit')}`).concat(res.vehicles.map((t) => `${NAMES[t]} détruit`));
    for (const d of res.damaged ?? []) {
      hits.push(`${NAMES[d.type]} endommagé${d.top ? ' (toit)' : ''} — blindage ${Math.round(d.left * 100)} %`);
    }
    for (const d of objs.damaged) hits.push(`${d.name} endommagé — structure ${Math.round(d.left * 100)} %`);
    if (res.soldiers) hits.push(`${res.soldiers} soldat${res.soldiers > 1 ? 's' : ''} neutralisé${res.soldiers > 1 ? 's' : ''}`);
    if (!missions.active?.recon) {
      const gain = earn({ vehicles: res.vehicles, soldiers: res.soldiers, objectives: objs.destroyed.length });
      if (gain) hits.push(gain);
    }
    const won = missions.done && !wasDone;
    if (won) hits.push(missionSummary());
    return { hits, won, kill: objs.destroyed.length || res.vehicles.length || res.soldiers };
  }

  const missionSummary = () => `drones perdus : ${missions.lost}/${missions.total} · ${clock2(missions.time)}`;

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
    missions.droneLost(drone.type); // avant strike() : le bilan compte ce drone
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
    else showStatus(ev.shot ? 'DRONE ABATTU' : drone.empty && !link.lost ? 'BATTERIE VIDE' : link.lost ? 'SIGNAL PERDU' : 'DRONE DÉTRUIT',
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
  let sensor = night.on ? 'ir' : 'day'; // capteur choisi (vues FPV et largage)
  let aoOn = true;                      // occlusion ambiante demandée par le joueur (touche G)
  // réglages de rendu du capteur actif ; la vue poursuite n'est pas une caméra du drone : toujours une vue normale
  function applySensor() {
    const s = view === 'chase' ? 'day' : sensor;
    sensorUniforms.uSensor.value = SENSOR_ID[s];
    renderer.toneMappingExposure = !night.on ? 1 : view === 'chase' ? CHASE_GAIN : s === 'ir' ? IR_GAIN : 1;
    const video = view !== 'chase';
    grade.uniforms.mono.value = SENSOR_ID[s];
    grade.uniforms.grain.value = !video ? 0.025 : s === 'ir' && night.on ? 0.16 : night.on && s === 'day' ? 0.13 : 0.09;
    grade.uniforms.saturation.value = video ? 0.65 : 0.82;
    gtao.enabled = aoOn && !night.on && s !== 'thermal'; // invisible la nuit et en thermique, mais coûteuse
    renderer.shadowMap.autoUpdate = s !== 'thermal';     // pas d'ombres portées en thermique
    missions.sensor = s;
  }
  let hitFlash = 0, underFire = 0; // impact de balle sur le drone (parasites), balles qui frôlent
  let camElev = 0.3;   // élévation de la caméra poursuite (rad)
  let fpvTilt = 0.17;  // inclinaison de la caméra FPV vers le haut (rad), comme sur un vrai drone FPV
  // Nacelle de l'intercepteur, qui s'incline jusqu'à 60° : en STAB, sa caméra reste presque à l'horizontale pour ne pas
  // perdre la cible. En ACRO, pendant une chute et sur tous les autres drones, la caméra est fixée au châssis.
  let gimbalTilt = 0;  // visée de la nacelle vers le haut (rad), réglée à la souris
  let gimbal = 1;      // 1 : stabilisée, 0 : fixée au châssis (fondu entre les deux)
  const GIMBAL_LEAN = 0.25; // part de l'inclinaison du drone laissée visible, pour sentir le mouvement
  const gimbalQ = new THREE.Quaternion(), gimbalE = new THREE.Euler();
  const stabilized = () => drone.type === 'interceptor' && drone.mode === 'stab' && (drone.state === 'flying' || drone.state === 'landed');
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
      const stab = stabilized();
      if (stab) gimbalTilt = THREE.MathUtils.clamp(gimbalTilt - inp.mdy * 0.002, -1.4, 1.1);
      else fpvTilt = THREE.MathUtils.clamp(fpvTilt - inp.mdy * 0.002, -0.6, 1.1);
      gimbal = THREE.MathUtils.clamp(gimbal + (stab ? dt : -dt) / 0.3, 0, 1);
      // fixée au châssis : elle suit exactement l'assiette du drone ; stabilisée : le cap, et un peu de l'inclinaison
      camera.quaternion.copy(drone.q).multiply(camTiltQ.setFromAxisAngle(xAxis, fpvTilt));
      camera.quaternion.slerp(gimbalQ.setFromEuler(gimbalE.set(gimbalTilt + drone.pitch * GIMBAL_LEAN, drone.yaw, drone.roll * GIMBAL_LEAN, 'YXZ')), gimbal);
      camera.position.copy(drone.root.position).add(tmp.fromArray(drone.cfg.fpv).applyQuaternion(drone.q));
      camPos.copy(camera.position);
    }
  }

  function setView(v) {
    if (v === 'drop' && !drone.dropper) v = 'chase'; // réservée aux largueurs
    view = v;
    const video = v !== 'chase';
    drone.root.visible = !video && drone.alive;
    camera.fov = v === 'fpv' ? 95 : v === 'drop' ? dropFov : 72;
    camera.updateProjectionMatrix();
    document.body.classList.toggle('fpv', v === 'fpv');
    document.body.classList.toggle('drop', v === 'drop');
    applySensor();
  }
  let dropFov = 55;
  const dropEuler = new THREE.Euler();
  const dropMark = document.getElementById('drop-mark'), dropInfo = document.getElementById('drop-info');
  const impact = new THREE.Vector3();
  // réticule du point d'impact prévu (chute balistique depuis la position et la vitesse actuelles)
  // Aide au largage dans la scène, en caméra de largage seulement : disque au sol (rayon d'effet sur un véhicule),
  // en complément du réticule de l'écran (zone dangereuse pour les soldats)
  const aid = new THREE.Group();
  const aidMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const aidDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), aidMat(0xff4a3a, 0.16));
  const aidCross = new THREE.Mesh(new THREE.RingGeometry(0, 0.25, 4).rotateX(-Math.PI / 2), aidMat(0xffe0d0, 0.9));
  for (const m of [aidDisc, aidCross]) { m.renderOrder = 10; aid.add(m); }
  aid.visible = false;
  scene.add(aid);
  let aidPred = null;
  function updateDropAid() {
    aidPred = null;
    const show = view === 'drop' && drone.dropper && drone.state === 'flying' && !link.lost;
    if (show) aidPred = predictImpact(tmp.copy(drone.pos).add(new THREE.Vector3(0, -0.25, 0)), drone.vel, getHeight, impact);
    aid.visible = !!aidPred;
    if (!aidPred) return;
    const w = WEAPONS[drone.cfg.weapon];
    const ok = drone.bombs > 0;
    aidDisc.material.color.set(ok ? 0xff4a3a : 0x9a9a9a);
    const p = aidPred.point;
    aidDisc.position.set(p.x, p.y + 0.15, p.z); aidDisc.scale.setScalar(Math.max(0.6, w.vehicle));
    aidCross.position.copy(aidDisc.position); aidCross.rotation.y = drone.yaw + Math.PI / 4;
    aidCross.scale.setScalar(Math.max(1, w.vehicle));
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

  // ---- Aide à l'interception (intercepteur seulement) : cible désignée, point de rencontre, guidage
  let prey = null, guided = false;
  const ic = { root: document.getElementById('intercept'), box: document.getElementById('ic-box'), lead: document.getElementById('ic-lead'), info: document.getElementById('ic-info') };
  const icActive = () => drone.type === 'interceptor' && drone.state === 'flying' && !link.lost;
  function pickPrey() {
    if (guided && prey?.airborne) return; // cible gardée pendant le guidage
    guided = false;
    // la plus proche, en favorisant celle vers laquelle on vole
    const f = drone.forward;
    let best = Infinity;
    prey = null;
    for (const o of missions.air) {
      const dx = o.x - drone.pos.x, dz = o.z - drone.pos.z, d = Math.hypot(dx, dz);
      const cost = d * (1.6 - (dx * f.x + dz * f.z) / (d || 1));
      if (cost < best) { best = cost; prey = o; }
    }
  }
  const inRange = () => prey && drone.pos.distanceTo(prey.pos) < assistFor(difficulty.key).guide;
  function toggleGuide() {
    if (!icActive()) return;
    if (guided) { guided = false; say('GUIDAGE COUPÉ — à vous', 1.5); return; }
    if (!prey) { say('AUCUN DRONE ENNEMI EN VOL', 2); return; }
    if (!inRange()) { say(`TROP LOIN POUR LE GUIDAGE — moins de ${assistFor(difficulty.key).guide} m`, 2); return; }
    drone.setMode('stab');
    guided = true;
  }
  // place un repère de l'écran sur un point du monde ; hors champ : ramené vers le centre, dans la bonne direction
  const icP = new THREE.Vector3();
  function pin(el, p, edge) {
    icP.set(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
    const behind = icP.z > -0.1, dirX = icP.x, dirY = icP.y;
    icP.applyMatrix4(camera.projectionMatrix);
    let x = icP.x, y = icP.y, off = false;
    if (behind || Math.abs(x) > 0.94 || Math.abs(y) > 0.88) {
      off = true;
      if (behind) { x = dirX; y = dirY; }
      const k = Math.max(Math.abs(x) / 0.45, Math.abs(y) / 0.5, 1e-6); // couronne autour du centre, à l'écart des panneaux
      x /= k; y /= k;
    }
    el.style.display = off && !edge ? 'none' : '';
    el.style.left = `${(x * 0.5 + 0.5) * innerWidth}px`; el.style.top = `${(-y * 0.5 + 0.5) * innerHeight}px`;
    el.classList.toggle('off', off); el.classList.toggle('left', x > 0.6);
  }
  function updateIntercept() {
    const on = icActive() && !!prey?.airborne;
    ic.root.classList.toggle('hidden', !on);
    if (!on) return;
    camera.updateMatrixWorld();
    const d = drone.pos.distanceTo(prey.pos);
    const closing = tmp.copy(drone.vel).sub(prey.vel).dot(prey.pos.clone().sub(drone.pos)) / (d || 1);
    const meet = meetingPoint(drone.pos, prey.pos, prey.vel, Math.max(30, drone.speed));
    pin(ic.box, prey.pos, true);
    ic.box.firstElementChild.textContent = `${Math.round(d)} m\n${closing >= 0 ? '+' : ''}${Math.round(closing * 3.6)} km/h`;
    if (meet) pin(ic.lead, meet.point, false); else ic.lead.style.display = 'none';
    const ready = !guided && inRange();
    ic.root.classList.toggle('ready', ready); ic.root.classList.toggle('guided', guided);
    ic.info.textContent = guided ? `GUIDAGE — contact dans ${meet ? meet.time.toFixed(1) : '—'} s · X : reprendre la main`
      : ready ? 'À PORTÉE — X : GUIDAGE AUTOMATIQUE' : `${prey.name} — visez le repère vert`;
  }

  // ---- Choix du drone (à la base)
  const hangar = document.getElementById('hangar');
  const hangarList = hangar.querySelector('.h-list');
  TYPE_ORDER.forEach((k, i) => {
    const t = DRONE_TYPES[k];
    const d = document.createElement('div');
    d.className = 'h-item';
    d.dataset.type = k;
    d.innerHTML = `<kbd>${i + 1}</kbd><b></b><i></i><em></em><small></small>`;
    d.querySelector('b').textContent = t.name;
    d.querySelector('small').textContent = t.desc;
    hangarList.appendChild(d);
  });
  function selectType(k) {
    if (k === drone.type) return;
    if (!missions.available(k)) {
      report.textContent = `${DRONE_TYPES[k].name.toUpperCase()} : AUCUN DISPONIBLE`; report.className = ''; reportT = 2.5;
      return;
    }
    drone.setType(k);
    if (k !== 'relay') strikeType = k;
    drone.spawn(baseInfo.pad, baseInfo.yaw);
    guided = false; prey = null;
    fpvTilt = drone.cfg.camUp ?? 0.17; gimbalTilt = 0; gimbal = drone.type === 'interceptor' ? 1 : 0;
    link.rangeK = drone.cfg.range;
    sensor = pickSensor(sensor, k);
    setView(view);
  }

  // ---- Démarrage / capture de la souris
  loading.classList.add('hidden');
  start.classList.remove('hidden');
  const missionList = document.getElementById('missions');
  for (const m of MISSIONS) {
    const b = document.createElement('button');
    b.dataset.mission = m.id;
    b.innerHTML = '<b></b><span></span><em></em>';
    b.querySelector('b').textContent = m.name;
    b.querySelector('span').textContent = m.hint;
    missionList.appendChild(b);
  }
  const resumeHint = document.getElementById('resume-hint');
  resumeHint.classList.add('hidden');
  let started = false;
  function openMenu() {
    document.exitPointerLock?.();
    resumeHint.classList.remove('hidden');
    for (const b of start.querySelectorAll('button[data-mission]')) b.classList.toggle('current', !run && b.dataset.mission === (missions.active?.id ?? 'free'));
    cb.go.classList.toggle('current', run);
    confirmNew = false; showCampaign();
    start.classList.remove('hidden');
  }
  const levelButtons = start.querySelectorAll('button[data-level]');
  // ---- Campagne dans le menu
  const campBox = document.getElementById('campaign');
  const cb = { go: campBox.querySelector('[data-campaign=go]'), fresh: campBox.querySelector('[data-campaign=new]'), shop: campBox.querySelector('.c-shop'), credits: campBox.querySelector('.c-credits'), buy: campBox.querySelector('.c-buy') };
  const BUY_NAMES = { fpv: 'FPV', mavic: 'Mavic', bomber: 'Bomb.', wing: 'Aile', vtol: 'VTOL', relay: 'Relais', interceptor: 'Interc.' };
  for (const t of TYPE_ORDER) {
    const b = document.createElement('button');
    b.dataset.buy = t;
    b.innerHTML = '<b></b><span></span>';
    cb.buy.appendChild(b);
  }
  let confirmNew = false;
  function showCampaign() {
    const def = camp && campaign.current(camp), n = campaign.ORDER.length;
    const [title, hint, extra] = !camp ? ['Campagne', `Enchaîner les ${n} missions avec une réserve de drones à préserver`, 'Commencer']
      : def ? [`Campagne ${camp.step + 1}/${n} — ${def.name}`, def.hint, `Engagés : ${fleetText(campaign.launchFleet(camp))}`]
        : ['Campagne terminée', campResult(), 'Cliquer pour en commencer une autre'];
    cb.go.querySelector('b').textContent = title;
    cb.go.querySelector('span').textContent = hint;
    cb.go.querySelector('em').textContent = extra;
    cb.fresh.classList.toggle('hidden', !def);
    cb.fresh.textContent = confirmNew ? 'Tout effacer ?' : 'Recommencer';
    cb.shop.classList.toggle('hidden', !def);
    if (!def) return;
    const busy = run && missions.active && !missions.done && !missions.failed; // renforts : pas au milieu d'une mission de campagne
    cb.credits.innerHTML = `<b>${camp.credits} crédits</b> — ${busy ? 'renforts indisponibles pendant la mission' : 'renforts. Tout ce que vous détruisez en rapporte, même en vol libre.'}`;
    for (const b of cb.buy.children) {
      const t = b.dataset.buy;
      b.querySelector('b').textContent = `${BUY_NAMES[t]} × ${camp.reserve[t]}`;
      b.querySelector('span').textContent = camp.reserve[t] >= campaign.MAX ? 'complet' : `+1 : ${campaign.COSTS[t]} cr.`;
      b.disabled = busy || camp.credits < campaign.COSTS[t] || camp.reserve[t] >= campaign.MAX;
    }
  }
  showCampaign();
  const showLevel = () => {
    levelButtons.forEach((b) => b.classList.toggle('current', b.dataset.level === difficulty.key));
    for (const m of MISSIONS) { // dotations du niveau choisi
      missionList.querySelector(`[data-mission=${m.id}] em`).textContent = fleetText(fleetFor(m, difficulty.key)) + (m.limit ? ` · ${m.limit / 60} min` : '');
    }
  };
  showLevel();
  for (const b of start.querySelectorAll('button[data-map]')) b.classList.toggle('current', b.dataset.map === map.key);
  const timeButtons = start.querySelectorAll('button[data-time]');
  const showTime = () => timeButtons.forEach((b) => b.classList.toggle('current', (b.dataset.time === 'night') === night.on));
  showTime();
  applySensor();
  const soundButtons = start.querySelectorAll('button[data-sound]');
  const showSound = () => soundButtons.forEach((b) => b.classList.toggle('current', b.dataset.sound === sound.level));
  showSound();
  start.addEventListener('click', (e) => {
    sound.start(); // autorisé par le navigateur à partir du premier clic
    const sb = e.target.closest('button[data-sound]');
    if (sb) { sound.setLevel(sb.dataset.sound); showSound(); return; }
    const lv = e.target.closest('button[data-level]');
    if (lv) { setDifficulty(lv.dataset.level); showLevel(); return; } // le menu reste ouvert
    const mb = e.target.closest('button[data-map]');
    if (mb) { // le monde n'est construit qu'au chargement : on recharge la page sur le nouveau terrain
      if (mb.dataset.map !== map.key && setMap(mb.dataset.map)) location.reload();
      return;
    }
    const tb = e.target.closest('button[data-time]');
    if (tb) {
      const on = tb.dataset.time === 'night';
      if (on !== night.on) {
        setNight(on);
        sensor = on ? 'ir' : 'day';
        applyNight(); applySensor();
      }
      showTime();
      return;
    }
    const by = e.target.closest('button[data-buy]');
    if (by) { if (campaign.buy(camp, by.dataset.buy)) { campaign.save(camp); showCampaign(); } return; }
    const cp = e.target.closest('button[data-campaign]');
    if (cp?.dataset.campaign === 'new') { // deux clics : la progression est effacée
      if (confirmNew) {
        camp = campaign.newCampaign(difficulty.key); campaign.save(camp);
        if (run) startMission('free');
      }
      confirmNew = !confirmNew; showCampaign();
      return;
    }
    if (e.target.closest('.c-shop')) return; // un clic à côté d'un bouton de renfort ne ferme pas le menu
    const b = e.target.closest('button[data-mission]');
    if (cp) {
      if (!campOpen()) camp = campaign.newCampaign(difficulty.key);
      startMission(campaign.current(camp).id, true);
      missionPanel.classList.remove('compact');
    } else if (b) {
      // nouvelle mission (ou vol libre) : objectifs remis en place, drone neuf sur la base
      startMission(b.dataset.mission);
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
    missionPanel.classList.toggle('fail', !!missions.failed);
    const { n, total } = missions.progress;
    const key = delivered + m.id + missions.objs.map((o) => missions.describe(o)).join('|') + missions.done + missions.failed;
    if (key !== panelKey) {
      panelKey = key;
      mp.title.textContent = `${run ? 'CAMPAGNE' : 'MISSION'} ${missions.done ? 'ACCOMPLIE ' : missions.failed ? 'ÉCHOUÉE ' : ''}— ${m.name.toUpperCase()}`;
      mp.brief.textContent = delivered || m.brief;
      mp.obj.innerHTML = '';
      for (const o of missions.objs) {
        const d = document.createElement('div');
        const ok = missions.complete(o);
        d.className = ok ? 'done' : o.found ? 'found' : '';
        d.textContent = `${ok ? '■' : '□'} ${o.name} — ${missions.describe(o)}`;
        mp.obj.appendChild(d);
      }
    }
    const left = missions.remaining;
    mp.foot.textContent = `${n}/${total} ${m.recon ? 'transmis' : 'détruits'} · drones : ${missions.total - missions.lost}/${missions.total}${missions.posted ? ` (${missions.posted} relais en poste)` : ''} · `
      + (left === null ? clock2(missions.time) : `${m.deadline} dans ${clock2(left)}`)
      + (missions.done ? (run ? (campOpen() ? ' · Entrée : mission suivante · Tab : renforts' : ' · Tab : menu') : ' · Tab : menu') : missions.failed ? ' · Entrée : recommencer' : '');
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
    if (inp.toggleView) setView(view === 'chase' ? 'fpv' : view === 'fpv' && drone.dropper ? 'drop' : 'chase');
    if (view === 'drop' && inp.wheel) { // zoom de la caméra de largage
      dropFov = THREE.MathUtils.clamp(dropFov * (1 + inp.wheel * 0.12), 12, 75);
      camera.fov = dropFov; camera.updateProjectionMatrix();
      inp.wheel = 0;
    }
    if (input.consume('KeyH')) document.getElementById('help').classList.toggle('hidden');
    if (input.consume('Tab')) openMenu();
    if (input.consume('KeyN')) {
      sound.setLevel(sound.level === 'off' ? 'normal' : 'off'); showSound();
      say(sound.level === 'off' ? 'SON COUPÉ' : 'SON ACTIVÉ', 1.5);
    }
    if (input.consume('KeyB')) missionPanel.classList.toggle('compact');
    if (input.consume('KeyG')) { aoOn = !aoOn; applySensor(); } // occlusion ambiante (coûteuse)
    if ([input.consume('KeyT'), inp.nextSensor].some(Boolean)) { // caméra de jour, IR, thermique
      if (view === 'chase') report.textContent = 'CAPTEURS : en vue FPV (V) ou caméra de largage (C)';
      else {
        sensor = nextSensor(sensor, drone.type);
        applySensor();
        report.textContent = `CAPTEUR : ${SENSORS[sensor]}`;
      }
      report.className = ''; reportT = 2;
    }
    if ([input.consume('KeyM'), inp.toggleMode].some(Boolean)) {
      if (drone.cfg.kind === 'vtol') {
        const to = drone.transition();
        if (to) say(to === 'cruise' ? 'TRANSITION — accélération vers le vol rapide' : 'ROTORS — freinage vers le vol stationnaire', 2.5);
      } else drone.setMode(drone.mode === 'stab' ? 'acro' : 'stab');
    }

    // ---- Vol, liaison radio, crash
    if (deadTime >= 0) {
      deadTime += dt;
      const want = [input.consume('Enter'), input.consume('KeyR'), inp.respawn].some(Boolean);
      // dernier drone perdu : échec, une fois les grenades encore en l'air tombées
      if (deadTime > 1.5 && missions.stuck && !bombs.list.length) missions.fail(missions.left ? 'plus de drone armé' : 'plus de drone disponible');
      if (missions.failed) {
        if (!failShown) { failShown = true; showStatus('MISSION ÉCHOUÉE', '', 'dead'); reportT = 0; }
        msgSub.textContent = `${missions.failed[0].toUpperCase()}${missions.failed.slice(1)} — Entrée / R : recommencer · Tab : menu`;
        if (deadTime > 0.8 && want) startMission(missions.active.id, run);
      } else if (missions.stuck) msgSub.textContent = statusHold || 'Dernier drone perdu';
      else if (run && missions.done) {
        if (deadTime > 0.8) msgSub.textContent = `${statusHold ? `${statusHold} — ` : ''}Entrée / R : ${campOpen() ? 'mission suivante' : 'menu'}`;
        if (deadTime > 0.8 && want) nextInCampaign();
      } else if (deadTime > 0.8 && want) respawn();
      else if (deadTime > 0.8) msgSub.textContent = (statusHold ? statusHold + ' — ' : '') + 'Entrée / R : nouveau drone depuis la base'
        + (missions.left < Infinity ? ` (reste ${fleetText(missions.stock)})` : '');
    } else {
      if (drone.state === 'flying' || drone.state === 'landed') link.update(dt, drone.pos, (p) => missions.jam(p), relays.active);
      if (link.lost && drone.state === 'flying') {
        drone.cutLink();
        videoLost = true;
        showStatus('SIGNAL PERDU', 'Le drone ne répond plus', 'dead');
      } else if (link.lost && drone.state === 'landed') {
        // posé hors de portée : le drone est perdu, mais pas d'explosion
        drone.destroy();
        missions.droneLost(drone.type);
        wreck.copy(drone.pos);
        deadTime = 0; videoLost = true;
        showStatus('SIGNAL PERDU', 'Drone posé hors de portée', 'dead');
      }
      const wantGuide = [input.consume('KeyX'), inp.guide].some(Boolean);
      if (icActive()) pickPrey(); else guided = false;
      if (wantGuide) toggleGuide();
      if (guided) Object.assign(inp, steer(drone, prey.pos, prey.vel), { mdx: 0 });
      let ev = drone.update(dt, link.lost ? { forward: 0, right: 0, up: 0, yaw: 0, mdx: 0, mdy: 0, wheel: 0 } : inp, world);
      // F, clic gauche, manette B : mise à feu (kamikaze) ou largage d'une grenade
      const fire = [input.consume('KeyF'), input.consume('Mouse0'), inp.detonate].some(Boolean);
      if (drone.kamikaze) {
        if (!ev && ((fire && !link.lost) || (drone.alive && targets.touches(drone.pos, 0.3)))) {
          ev = drone.detonate();
          if (ev) ev.detonated = true;
        }
        // drone ennemi au plus près : fusée de proximité de l'intercepteur, ou collision des autres kamikazes
        const at = !ev && drone.state === 'flying' && missions.proximity(drone, dt, drone.type === 'interceptor' ? assistFor(difficulty.key).fuze : 1);
        if (at) {
          drone.pos.copy(at);
          ev = drone.detonate();
          if (ev) ev.detonated = true;
        }
      } else if (fire && !link.lost && drone.state === 'flying' && !drone.dropper) {
        if (drone.type === 'relay') postRelay(); else say('VTOL SANS ARME — approchez les sites pour les repérer ou les filmer');
      } else if (fire && !link.lost && drone.state === 'flying') {
        const b = drone.drop();
        if (b) bombs.release(b);
        else { report.textContent = 'PLUS DE GRENADES — retour à la base pour réarmer'; report.className = ''; reportT = 2.5; }
      }
      if (ev?.type === 'crash') onCrash(ev);
      if (ev?.type === 'takeoff' && drone.dropper && view !== 'drop') { // rappel : caméra verticale pour viser
        report.textContent = 'C : caméra de largage (vue vers le sol)'; report.className = ''; reportT = 4;
      }
      if (ev?.type === 'takeoff' && drone.cfg.kind === 'vtol') say('M : passer en vol rapide', 4);
      if (ev?.type === 'takeoff' && drone.type === 'interceptor') say(missions.air.length ? 'Volez vers le repère vert, puis X à portée' : 'Aucun drone ennemi en vol pour l\'instant', 4);
      if (ev?.type === 'takeoff' && drone.type === 'relay') say(`F : ACTIVER LE RELAIS, à ${RELAY.minAlt} m de haut au moins`, 5);
      const again = [input.consume('Enter'), input.consume('KeyR'), inp.respawn].some(Boolean);
      if (missions.failed && !failShown && deadTime < 0) { // échec drone en vol (temps écoulé, site détruit)
        failShown = true;
        report.textContent = `MISSION ÉCHOUÉE — ${missions.failed} · Entrée / R : recommencer`;
        report.className = 'fail'; reportT = 8;
      } else if (missions.failed && again && deadTime < 0) startMission(missions.active.id, run);
      else if (run && missions.done && again && deadTime < 0) nextInCampaign();
    }
    // à la base : choix du drone (1 à 4), réarmement et remise en état des largueurs
    const atBase = deadTime < 0 && drone.state === 'landed' && drone.pos.distanceTo(baseInfo.pad) < 12; // posé dans l'enceinte de la base
    for (let i = 0; i < TYPE_ORDER.length; i++) {
      if ((input.consume(`Digit${i + 1}`) | input.consume(`Numpad${i + 1}`)) && atBase) selectType(TYPE_ORDER[i]);
    }
    if (atBase && !drone.kamikaze && (drone.bombs < drone.cfg.bombs || drone.hp < drone.cfg.hp)) {
      drone.rearm(); drone.repair();
      report.textContent = drone.dropper ? 'RÉARMÉ — batterie changée' : 'BATTERIE CHANGÉE'; report.className = ''; reportT = 2.5;
    }
    if (atBase && missions.deliver()) { // reconnaissance : images rapportées
      report.textContent = `MISSION ACCOMPLIE — images transmises · ${missionSummary()}`; report.className = 'win'; reportT = 8;
    }
    if (atBase && drone.charge < 1) { // rentré : batterie neuve, même pour un kamikaze qui n'a pas servi
      if (drone.charge < 0.97 && reportT <= 0) say('BATTERIE CHANGÉE', 2.5);
      drone.recharge();
    }
    // posé ailleurs, batterie vide : l'équipe va le chercher s'il est de notre côté du front, sinon il est perdu
    if (deadTime < 0 && !atBase && drone.state === 'landed' && drone.empty) {
      const ours = drone.pos.z > frontZ(drone.pos.x);
      drone.abandon();
      if (!ours) missions.droneLost(drone.type);
      wreck.copy(drone.pos);
      deadTime = 0; videoLost = true;
      statusHold = ours ? 'L\'équipe est allée le chercher, il n\'est pas perdu' : 'Drone posé en terrain ennemi, perdu';
      showStatus(ours ? 'DRONE RÉCUPÉRÉ' : 'BATTERIE VIDE', statusHold, ours ? 'win' : 'dead');
    }
    watchBattery();
    hangar.classList.toggle('hidden', !atBase);
    if (atBase) for (const d of hangarList.children) {
      const n = missions.available(d.dataset.type);
      d.classList.toggle('sel', d.dataset.type === drone.type);
      d.classList.toggle('none', n === 0);
      d.classList.toggle('hidden', missions.limited && !missions.fleet[d.dataset.type]); // type non prévu par la mission
      d.querySelector('i').textContent = `${(BATTERY[d.dataset.type].time * difficulty.battery / 60).toFixed(1).replace('.0', '').replace('.', ',')} min de vol`;
      d.querySelector('em').textContent = n === Infinity ? '' : n ? `× ${n}` : 'aucun';
    }
    if (deadTime < 0 && drone.state === 'landed') {
      showStatus(atBase ? 'PRÊT AU DÉCOLLAGE' : 'POSÉ', (drone.cfg.kind === 'wing' ? 'Espace / ↑ : lancer l\'aile' : 'Espace / ↑ pour décoller')
        + (missions.left < Infinity ? ` · ${missions.left} drone${missions.left > 1 ? 's' : ''} disponible${missions.left > 1 ? 's' : ''}` : ''), 'info');
    } else if (deadTime < 0 && drone.state === 'flying') showStatus('');

    // alertes liaison
    let w = '';
    if (deadTime < 0 && !link.lost && drone.state === 'flying') {
      if (hitFlash > 0) w = 'DRONE TOUCHÉ';
      else if (underFire > 0) w = 'SOUS LE FEU';
      else if (link.quality < 0.3) w = link.jam > 0.65 ? 'BROUILLAGE LOURD — RELAIS NÉCESSAIRE' : 'SIGNAL CRITIQUE';
      else if (batLevel === 4) w = 'BATTERIE VIDE';
      else if (batLevel === 3) w = 'BATTERIE CRITIQUE';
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
    updateIntercept();
    // grenades en chute (elles continuent de tomber même si le drone est perdu)
    for (const b of bombs.update(dt, world, (p, r) => targets.touches(p, r))) onBomb(b);
    reportT -= dt;
    report.classList.toggle('hidden', reportT <= 0);
    effects.update(dt, camera.position, night.on);
    // l'infanterie tire sur le drone
    const fireEv = targets.update(dt, drone, camera.position, relays.active);
    targets.observe(dt, drone, view === 'chase' ? 'day' : sensor);
    fireEv.hits += missions.update(dt, drone, relays.active).hits; // canons antiaériens des missions
    for (let i = 0; i < fireEv.hits && deadTime < 0; i++) {
      const r = drone.hit();
      if (!r) break;
      hitFlash = 1;
      shake = Math.max(shake, 0.25);
      if (r === 'down') showStatus('DRONE TOUCHÉ', 'Moteurs hors service — le drone tombe', 'dead');
    }
    for (const e of relays.update(dt)) {
      if (e.type === 'down') { missions.relayLost(); missions.events.push('RELAIS ABATTU'); } else effects.explode(e.pos, false, 0.3);
    }
    if (missions.justDone) { missions.justDone = false; say(`MISSION ACCOMPLIE — ${missionSummary()}`, 8, 'win'); }
    hitFlash = Math.max(0, hitFlash - dt * 2.5);
    underFire = fireEv.nearMiss || fireEv.hits ? 1.5 : Math.max(0, underFire - dt);
    forest.update(dt, camera.position);
    grass.update(dt, camera.position);

    // l'ombre portée suit le drone
    sun.target.position.set(drone.pos.x, drone.ground, drone.pos.z);
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 400);
    sky.position.copy(camera.position);
    grade.uniforms.time.value += dt;

    hud.update(dt, drone, view, link, targets, missions, SENSORS[sensor], relays.active);
    trackCampaign();
    updateMissionPanel(dt);
    shelling.update(dt, missions.active?.id !== 'arty'); // artillerie : pas de fausse piste, ses départs de coup la trahissent
    sound.update(dt, drone, link, missions.air);
    composer.render(dt);
  });
}

init().catch((err) => {
  console.error(err);
  document.getElementById('loading').textContent = 'Erreur : ' + err.message;
});
