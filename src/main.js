import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildTerrain, getHeight, heights, HALF, toUV, deformCrater, frontZ, trenchLines, WATER_Y } from './world/terrain.js';
import { region, setRegion } from './world/region.js';
import { map, setMap, setPlace, takePending } from './world/maps.js';
import { buildProps } from './world/props.js';
import { Effects } from './render/effects.js';
import { Drone } from './drones/drone.js';
import { Input } from './core/input.js';
import { ControlsPanel, showHelp } from './ui/controlsPanel.js';
import { Hud } from './ui/hud.js';
import { loadGroundTextures, loadPropTextures, loadSky } from './core/assets.js';
import { groundUniforms, makeGroundMaterial } from './render/groundMaterial.js';
import { SunShadows } from './render/sunShadows.js';
import { WaterFx } from './world/water.js';
import { TINT, airUniforms, driftClouds, setAir } from './render/atmosphere.js';
import { shadowUniforms } from './render/softShadows.js';
import { SunRays } from './render/sunRays.js';
import { bindGround, setSmokeLight, smokeUniforms } from './render/smokeLight.js';
import { MeshLods } from './render/lod.js';
import { MODES, OPTIONS, AutoScale, cycle, guessPreset, loadSettings, pixelRatio, resolve, saveSettings, withOption } from './render/graphics.js';
import { loadFoliageTextures } from './world/trees.js';
import { Grass } from './world/grass.js';
import { loadModels } from './core/models.js';
import { difficulty, setDifficulty, setTension } from './core/difficulty.js';
import { Targets } from './combat/targets.js';
import { Damage } from './combat/damage.js';
import { Blood } from './render/blood.js';
import { Link } from './drones/link.js';
import { Relays } from './drones/relay.js';
import { Sound } from './audio/sound.js';
import { assistFor, meetingPoint, steer } from './drones/intercept.js';
import { baseInfo } from './world/base.js';
import { Missions, agree } from './missions/missions.js';
import { MISSIONS, SPECIAL, RELAY, fleetFor, fleetText, fleetSize, pickType } from './missions/missionRules.js';
import { WEAPONS } from './combat/weapons.js';
import { Shelling } from './combat/shelling.js';
import * as campaign from './missions/campaign.js';
import { BATTERY, CRITICAL, batteryAlert } from './drones/battery.js';
import { Bullets } from './combat/bullets.js';
import { GUN } from './combat/ballistics.js';
import { Scope } from './ui/scope.js';
import { Bombs, predictImpact } from './combat/bombs.js';
import { DRONE_TYPES, TYPE_ORDER } from './drones/drone.js';
import { night, setNight, nextSensor, pickSensor, SENSORS } from './world/night.js';
import { sensorUniforms, SENSOR_ID } from './render/sensors.js';
import { RANDOM, WEATHERS, apply as applyForecast, draw, setWeather, weather } from './world/weather.js';
import { Rain } from './world/rain.js';
import { Replay } from './ui/replay.js';
import { findLookout } from './ui/lookout.js';
import { Recognition } from './missions/recognition.js';
import { loadPeople } from './town/peopleRig.js';
import { loadBuildings } from './town/townModels.js';
import { Crowd, Person, groundAt } from './town/citizens.js';
import { Spotter } from './missions/spotter.js';
import { Post } from './missions/post.js';
import { Dossier, photos } from './missions/dossier.js';
import { PENALTY } from './missions/manhunt.js';
import { ROAD_HALF, WALK, WAY_HALF, onPlaza, roadGap, wayNear } from './town/townPlan.js';

// Occlusion ambiante : on exclut aussi les sprites (fumée) et le ciel du calcul
// calculée en demi-résolution pour diviser son coût (sauf réglage « précises »)
class AOPass extends GTAOPass {
  // over : suréchantillonnage de l'image, inutile à ces ombres diffuses
  setSize(w, h) {
    this.fullSize = [w, h];
    const k = (this.precise ? 1 : 0.5) / (this.over ?? 1);
    super.setSize(Math.round(w * k), Math.round(h * k));
  }
  setPrecise(on) {
    this.precise = on;
    this.updateGtaoMaterial({ radius: 2.0, distanceExponent: 1.5, thickness: 3, scale: 1.0, samples: on ? 16 : 8 });
    if (this.fullSize) this.setSize(...this.fullSize);
  }
  overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine || o.isSprite || o.userData.noAO) o.visible = false;
    });
  }
}

const SUN_DIR = new THREE.Vector3(-0.66, 0.43, 0.42).normalize(); // 29° au-dessus de l'horizon : ombres longues, relief lisible
const CLEAR_SUN = { u: 0.595, elev: 48.2 }; // soleil dans l'image du ciel dégagé : colonne (0 à 1), hauteur (degrés)
// Ambiances, à multiplier par les réglages de la météo (weather.js) : mêmes lumières de jour et de nuit, seuls leurs réglages changent (aucun shader recompilé)
const AMBIENCE = {
  day: { sun: 6.4, sunColor: 0xffecd0, env: 0.46, sky: [1, 1, 1], smoke: 1 },
  night: { sun: 0.22, sunColor: 0x9db8ff, env: 0.06, sky: [0.036, 0.048, 0.08], smoke: 0.08 }, // peu de lune, couvert
};
const RAYS = 0.35;       // clarté des rayons de soleil
const IR_GAIN = 7;       // amplification de la caméra de nuit
const CHASE_GAIN = 3;    // vue poursuite la nuit : éclaircie, pour garder un décor lisible

// Ciel : l'image HDRI, fondue vers la couleur du brouillard à l'horizon.
// Rendu en linéaire : la tonalité est appliquée ensuite par OutputPass, comme pour le reste de la scène.
function makeSky(tex, fogColor) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { tSky: { value: tex }, fogColor: { value: fogColor }, intensity: { value: new THREE.Vector3(1, 1, 1) }, haze: { value: 0.09 }, uSensor: sensorUniforms.uSensor, uAir: airUniforms.uAir, uSunW: airUniforms.uSunW, uSunTint: airUniforms.uSunTint },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tSky; uniform vec3 fogColor; uniform vec3 intensity; uniform float uSensor, haze, uAir; uniform vec3 uSunW, uSunTint;
      ${TINT}
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        vec3 sky = texture2D(tSky, uv).rgb * intensity;
        gl_FragColor = vec4(mix(uAir > 0.5 ? airTint(fogColor, d) : fogColor, sky, smoothstep(0.0, haze, d.y)), 1.0);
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
    wet: { value: 0 },       // gouttes de pluie sur l'objectif (0 ou 1)
    snow: { value: 0 },      // neige plein écran : plus d'image (0..1)
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float time, grain, vignette, saturation, interf, snow, mono, wet;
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
      // gouttes sur l'objectif : petites lentilles qui apparaissent, glissent un peu, puis disparaissent
      if (wet > 0.5) {
        vec2 g = vUv * vec2(18.0, 10.0), id = floor(g);
        float r0 = hash(id), t = time * 0.35 + r0 * 7.0, life = fract(t);
        vec2 rnd = vec2(hash(id + floor(t) * 3.1), hash(id * 1.7 + floor(t) * 5.3));
        vec2 q = fract(g) - vec2(0.3 + 0.4 * rnd.x, 0.65 - 0.25 * life);
        float rad = (0.08 + 0.16 * rnd.y) * step(0.62, hash(id * 2.3 + floor(t))) * smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.6, life);
        float k = length(q) / max(rad, 1e-3);
        if (k < 1.0) uv -= q * vec2(0.055, 0.1) * (0.4 + k * k) * 2.0;
      }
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
  // réglages graphiques (graphics.js) : mode choisi, valeurs qui en découlent
  const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuName = gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER), gpuGuess = guessPreset(gpuName);
  let gfx = loadSettings();
  const autoScale = new AutoScale();
  const fineScale = new AutoScale({ slow: 55, min: 1 / 1.5 }); // suréchantillonnage : réduit en premier, dans tous les modes
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  document.getElementById('app').appendChild(renderer.domElement);

  await status('Chargement des textures…');
  const [ground, propTex, skyData, foliage, models] = await Promise.all([loadGroundTextures(), loadPropTextures(), loadSky(), loadFoliageTextures(renderer), loadModels()]);

  // habitants, voitures et bâtiments du bourg
  let kit = null;
  if (map.peaceful) [kit, models.town] = await Promise.all([loadPeople(models.soldier), region.arid ? null : loadBuildings()]);
  if (kit) models.car = kit.cars[1 % kit.cars.length]; // voiture de l'équipe, au point de départ

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, weather.fog);
  scene.background = new THREE.Color();

  // Éclairage : l'image du ciel éclaire toute la scène, le soleil donne les ombres portées.
  // Deux ciels : couvert (toujours chargé) et dégagé (seulement s'il sert)
  const makeSkyData = ({ tex, horizon }, sunDir) => {
    const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromEquirectangular(tex).texture;
    pmrem.dispose();
    return { tex, horizon, env, sunDir };
  };
  const skies = { overcast: makeSkyData(skyData, SUN_DIR), clear: null };
  async function loadClearSky() {
    if (skies.clear) return;
    const az = Math.atan2(SUN_DIR.z, SUN_DIR.x), el = THREE.MathUtils.degToRad(CLEAR_SUN.elev);
    skies.clear = makeSkyData(await loadSky('sky_clear', CLEAR_SUN.u, az), new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)));
  }
  if (weather.clear) await loadClearSky().catch((e) => console.warn('Ciel dégagé indisponible :', e.message));

  const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.2, 7000);
  camera.rotation.order = 'YXZ';

  const sunShadows = new SunShadows(scene, SUN_DIR);
  const { sun } = sunShadows;

  const sky = makeSky(skyData.tex, new THREE.Color());
  scene.add(sky);

  let grass = null;
  let air = null; // force des effets d'atmosphère (atmosphereRules.js)
  // lumières, ciel et brouillard selon l'heure et la météo
  // bourg : lumière renvoyée par le dallage et les murs clairs, sinon les façades à l'ombre sont noires
  const bounce = map.peaceful ? new THREE.HemisphereLight(0xb4bccb, 0xd8c6a6, 0) : null;
  if (bounce) scene.add(bounce);
  function applyAmbience() {
    const a = night.on ? AMBIENCE.night : AMBIENCE.day, w = weather;
    const s = (w.clear && skies.clear) || skies.overcast;
    if (scene.environment !== s.env) {
      scene.environment = s.env;
      sky.material.uniforms.tSky.value = s.tex;
      sunShadows.setDir(s.sunDir);
    }
    sun.intensity = a.sun * w.sun;
    sun.color.set(a.sunColor); sun.color.r *= region.sun[0]; sun.color.g *= region.sun[1]; sun.color.b *= region.sun[2];
    scene.environmentIntensity = a.env * w.env;
    if (bounce) bounce.intensity = a.env * w.env * 1.1;
    sky.material.uniforms.intensity.value.fromArray(a.sky).multiplyScalar(w.sky);
    sky.material.uniforms.haze.value = w.haze;
    const fog = sky.material.uniforms.fogColor.value.copy(s.horizon).multiplyScalar(w.sky);
    fog.r *= a.sky[0] * region.dust[0]; fog.g *= a.sky[1] * region.dust[1]; fog.b *= a.sky[2] * region.dust[2];
    scene.fog.color.copy(fog);
    scene.fog.density = w.fog * region.fog;
    scene.background.copy(fog);
    sensorUniforms.uAmbient.value = a.smoke * Math.min(1, w.sky);
    sensorUniforms.uSunHeat.value = night.on ? 0 : Math.min(1, w.sun);
    sensorUniforms.uHaze.value = w.fog > 0.0015 ? w.fog * 0.45 : 0;
    sensorUniforms.uThermalFog.value = Math.max(0.0007, w.fog * 0.3);
    groundUniforms.uWet.value = w.rain;
    setSmokeLight(resolve(gfx, gpuGuess).smoke, night.on ? 0 : w.sun);
    air = setAir(resolve(gfx, gpuGuess), w.key, night.on);
    shadowUniforms.uSunSize.value = air.sunSize;
    grass?.mat.color.setScalar(1 - 0.35 * w.rain);
  }
  applyAmbience();
  // après un changement de météo ; le ciel dégagé arrive un peu plus tard la première fois
  function weatherChanged() {
    applyAmbience();
    if (weather.clear && !skies.clear) loadClearSky().then(applyAmbience, (e) => console.warn('Ciel dégagé indisponible :', e.message));
  }

  await status(map.peaceful ? 'Construction du bourg…' : 'Génération du champ de bataille…');
  const t0 = performance.now();
  buildTerrain(scene, makeGroundMaterial(ground));
  bindGround(heights, HALF);
  const { burning, marks, forest, colliders, staticMesh, houseMeshes, lods } = buildProps(scene, propTex, foliage, models);
  console.log(`Monde généré en ${Math.round(performance.now() - t0)} ms`);

  const effects = new Effects(scene, burning, getHeight);
  grass = new Grass(scene, foliage.grass);
  applyAmbience();
  const water = new WaterFx(scene);
  const rain = new Rain(scene);
  const meshLods = new MeshLods(scene);
  const drone = new Drone(scene, models);
  drone.spawn(baseInfo.pad, baseInfo.yaw);
  const link = new Link(baseInfo.antenna);
  const targets = new Targets(scene, { colliders, effects, models });
  const damage = new Damage(scene, [staticMesh, ...houseMeshes]);
  const crowd = kit && new Crowd({ scene, kit, effects, colliders });
  const blood = new Blood(scene, {
    ground: (x, z) => Math.max(colliders.surface(x, z), crowd ? groundAt(...toUV(x, z), x, z) : -Infinity), slope: getHeight, hit: (x, y, z, r) => colliders.hit(x, y, z, r),
  });
  // personne touchée : gerbe dans le sens du coup, flaque, et mur éclaboussé s'il y en a un juste derrière
  Person.bleed = targets.soldiers.bleed = (q, from, at) => {
    const feet = new THREE.Vector3(q.x, q.y, q.z), p = at?.clone() ?? feet.clone().setY(q.y + (q.state === 'seat' ? 0.9 : 1.2)), dir = p.clone().sub(from);
    if (dir.lengthSq() < 0.01) dir.set(0, 1, 0);
    dir.normalize();
    blood.hit(p, dir, feet, at ? 1 : 1.6, q.obj.getObjectByName('mixamorigSpine1'));
    for (let d = 0.3; d < 3; d += 0.1) {
      const w = p.clone().addScaledVector(dir, d), wall = colliders.hit(w.x, w.y, w.z, 0.05);
      if (!wall) continue;
      if (wall.t === 1 && !wall.owner) damage.markAt(w, colliders.surfacePoint(wall, w).normal, 0.9 + d * 0.3, blood.mats[1]);
      break;
    }
  };
  const missions = new Missions(scene, { targets, effects, colliders, models, crowd });
  const bombs = new Bombs(scene), bullets = new Bullets(scene);
  const relays = new Relays(scene, models);
  const replay = new Replay({ scene, camera, drone, targets, missions, damage, effects, colliders, bombs, bullets, blood, crowd, night: () => night.on });
  const lookout = findLookout(colliders, baseInfo.pad);
  const recog = new Recognition({ targets, missions, colliders, crowd });
  const spotter = new Spotter({ crowd, drone, recog, missions });
  const struck = (p, skip = []) => targets.struck(p, skip) ?? crowd?.struck(p, skip);
  const scope = new Scope({ drone, colliders, terrain: getHeight, people: (p) => !!struck(p) });
  const post = new Post(scene, models);
  const sound = new Sound(baseInfo);
  effects.onBlast = (p, k) => sound.blast(p, k);
  targets.gun.onShot = (p, k) => sound.shot(p, k > 1.5);
  // obus d'ambiance : jamais près du drone, des relais, de la base, des obstacles, des tranchées ni des cibles
  const apart = (x, z, p, d) => Math.abs(p.x - x) > d || Math.abs(p.z - z) > d;
  let craters = 0;
  const shelling = new Shelling({
    front: frontZ,
    free: (x, z) => apart(x, z, drone.pos, 90) && apart(x, z, baseInfo.pad, 160) && [...relays.list, ...post.list].every((r) => apart(x, z, r.pos, 80))
      && !colliders.hit(x, getHeight(x, z) + 1.5, z, 4)
      && targets.vehicles.every((v) => apart(x, z, v, 35)) && missions.objs.every((o) => o.kind === 'air' || apart(x, z, o, 40))
      && targets.convoys.every(({ road: r }) => Math.abs((x - r.p0[0]) * r.dir[1] - (z - r.p0[1]) * r.dir[0]) > 12)
      && targets.soldiers.list.every((s) => !s.alive || apart(x, z, s, 25))
      && trenchLines.every((l) => l.every(([tx, tz]) => apart(x, z, { x: tx, z: tz }, 14))),
    fire: (x, z, k) => {
      const g = getHeight(x, z), water = g < WATER_Y;
      effects.explode(new THREE.Vector3(x, water ? WATER_Y : g + 0.5, z), water, k, true);
      if (!water && craters++ < 80) { deformCrater(x, z, 1.4 + k * 0.7, 0.25 * k); smokeUniforms.tGround.value.needsUpdate = true; } // le terrain ne se laboure pas sans fin
    },
  });
  const world = {
    surface: (x, z) => colliders.surface(x, z),
    hit: (x, y, z, r, down) => colliders.hit(x, y, z, r, down),
    terrain: getHeight,
  };

  console.log(`Caisse : ${models.crate.height.toFixed(2)} m de haut`);
  const input = new Input(renderer.domElement);
  window.game = { drone, scene, renderer, marks, link, colliders, effects, targets, damage, missions, camera, bombs, bullets, blood, scope, relays, sound, shelling, input, replay, recog, lookout, crowd, spotter, post }; // accès depuis la console, pour le débogage
  const hud = new Hud(marks, baseInfo, input);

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
  const shadowCenter = new THREE.Vector3();
  let videoLost = false;  // plus d'image FPV (liaison perdue ou drone détruit)
  let statusHold = '';    // bilan de l'impact, gardé à l'écran

  function respawn() {
    if (missions.limited) { // type épuisé : on prépare un autre appareil
      const type = pickType(missions.stock, drone.type);
      if (type && type !== drone.type) { drone.setType(type); sensor = pickSensor(sensor, type); }
    }
    drone.spawn(baseInfo.pad, baseInfo.yaw);
    link.reset();
    link.rangeK = drone.cfg.range * (threat?.radio ?? 1);
    deadTime = -1;
    videoLost = false;
    spotter.reset(); scope.reset();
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
  const campResult = () => `${count(camp.kills, 'cible détruite', 'cibles détruites')}, ${count(camp.lost, 'drone perdu', 'drones perdus')}, ${count(camp.tries, 'mission lancée', 'missions lancées')} pour ${campaign.LENGTH} réussies`;
  const campOpen = () => !!camp && campaign.offers(camp).length > 0;
  let threat = null;          // conséquence qui pèse sur la mission en cours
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
      const reserve = Object.fromEntries(Object.entries(missions.stock).map(([t, n]) => [t, n + (missions.out[t] ?? 0)])); // un drone en poste sera récupéré
      const gone = fleetSize(camp.reserve) - fleetSize(reserve);
      if (gone) { camp.reserve = reserve; camp.lost += gone; campaign.save(camp); }
    }
    if (!missions.done && !missions.failed) return;
    runOver = true;
    if (run) camp.time += missions.time;
    if (missions.done && run) {
      const w = campaign.win(camp, missions.active.id, { time: missions.time, lost: missions.lost });
      const got = fleetText(w.got), gone = fleetText(w.gone);
      delivered = `+${campaign.WIN.campaign} crédits, prime +${w.bonus.total} (rapidité ${w.bonus.speed}/10, drones épargnés ${w.bonus.spared}/10).`
        + (campOpen() ? `${got ? ` Renforts : ${got}.` : ''}${w.threat ? ` Laissé de côté : ${w.threat.text}${gone ? ` (${gone})` : ''}.` : ''}` : ` Campagne terminée ! ${campResult()}.`);
    } else if (missions.done) {
      camp.credits += campaign.WIN.single;
      delivered = `Campagne : +${campaign.WIN.single} crédits.`;
    }
    campaign.save(camp);
  }
  // après une victoire de campagne : le menu, où choisir la mission suivante
  const nextInCampaign = () => openMenu();

  // conséquence « base sous le feu » : des obus tombent autour de l'aire d'envol, jamais dessus
  let salvo = 20, incoming = []; // s avant la prochaine salve, obus en l'air
  function bombard(dt) {
    let hits = 0;
    if (!threat?.shells || !missions.limited || missions.failed) { incoming = []; return hits; }
    salvo -= dt;
    if (salvo <= 0) {
      salvo = 35 + Math.random() * 35;
      missions.events.push('BASE SOUS LE FEU');
      for (let i = 0; i < 5; i++) incoming.push(1 + i * 0.8 + Math.random() * 0.6);
    }
    incoming = incoming.map((t) => t - dt);
    for (const t of incoming) {
      if (t > 0) continue;
      const a = Math.random() * 6.28, d = 20 + Math.random() * 45;
      const p = new THREE.Vector3(baseInfo.pad.x + Math.cos(a) * d, 0, baseInfo.pad.z + Math.sin(a) * d);
      p.y = getHeight(p.x, p.z) + 0.4;
      effects.explode(p, false, 2.2, true);
      if (drone.alive && drone.pos.distanceTo(p) < 8) hits += 2;
    }
    incoming = incoming.filter((t) => t > 0);
    return hits;
  }

  // mise en place d'une mission (ou vol libre) : objectifs neufs, premier drone sur la base
  // inCampaign : mission de la campagne, avec les drones de la réserve
  function startMission(id, inCampaign = false) {
    if (crowd) { blood.clear(); damage.wipe(blood.mats[1]); } // ailleurs, les corps et les traces restent sur le champ de bataille
    bombs.clear(); bullets.clear(); relays.clear(); replay.clear(); recog.clear(); post.clear(); spotter.clear(); showMap(false);
    if (weather.mode === RANDOM) { applyForecast((inCampaign && campaign.skyFor(camp, id)) || draw()); weatherChanged(); showWeather(); }
    threat = inCampaign ? campaign.threatOn(camp, id) : null;
    setTension(threat); salvo = 20;
    run = inCampaign; runOver = false; delivered = '';
    if (run) { camp.reserve = campaign.launchFleet(camp, id); camp.tries++; campaign.save(camp); }
    if (id === 'free') missions.clear(); else missions.start(id, run ? camp.reserve : null, threat);
    const first = missions.active?.first;
    if (first && first !== drone.type) { drone.setType(first); sensor = pickSensor(sensor, first); }
    respawn();
    showStatus('');
    reportT = 0; noticeT = 0; failShown = false;
    dossier.hide(); photo.classList.add('hidden');
    if (missions.plan) { // cible en ville : le dossier d'abord, le chronomètre part quand on le referme
      const { plan } = missions, { traits } = crowd.target, pics = photos(kit, plan.target);
      photo.src = pics.face; photo.classList.remove('hidden');
      document.exitPointerLock?.();
      dossier.show({ plan, traits, pics, fleet: fleetText(missions.fleet), key: (id) => `<kbd>${input.name(id)}</kbd>` });
    }
  }
  const photo = document.getElementById('m-photo');
  const dossier = new Dossier(document.getElementById('dossier'), () => beginHunt());
  function beginHunt() {
    dossier.hide();
    missions.time = 0;
    sound.start(); input.lock();
    say(`${input.name('up')} : décoller, puis ${input.name('view')} : caméra du VTOL`, 5);
  }

  // VTOL laissé en poste : on prend un autre drone à la base, il continue d'observer et de transmettre
  function postVtol() {
    if (drone.empty) { say('BATTERIE VIDE — impossible de le laisser en poste'); return; }
    if (drone.fixedWing || drone.trans > 0) { say(`PASSEZ D'ABORD EN VOL STATIONNAIRE (${input.name('mode')})`); return; }
    const next = missions.limited ? pickType({ ...missions.stock, vtol: 0 }, strikeType) : strikeType;
    if (!next) { say('PLUS D\'AUTRE DRONE À LA BASE'); return; }
    const marked = spotter.choose(drone.pos), what = !marked ? (crowd ? 'personne n\'est marqué' : 'il transmet ce qu\'il voit') : crowd ? 'il suit la personne marquée' : `il suit : ${spotter.name(spotter.tag)}`;
    post.deploy(drone, sensor);
    missions.leave('vtol');
    drone.setType(next);
    sensor = pickSensor(sensor, next);
    respawn();
    say(`VTOL EN POSTE — ${what} · ${input.name('respawn')} à la base : le reprendre`, 5);
  }
  function resumeVtol() {
    if (!post.active.linked && deadTime < 0) { say('VTOL SANS LIAISON — replacez un relais radio pour le reprendre', 4); return; }
    const p = post.take();
    missions.regain('vtol');
    drone.setType('vtol');
    sensor = pickSensor(sensor, 'vtol');
    respawn();
    drone.takeOver(p.pos, p.yaw, p.charge);
    drone.hp = p.hp;
    setView('fpv');
    const over = missions.done || missions.failed;
    say(`VTOL REPRIS EN MAIN — base à ${Math.round(Math.hypot(p.pos.x - baseInfo.pad.x, p.pos.z - baseInfo.pad.z))} m, batterie ${Math.ceil(p.charge * 100)} %${over ? ' : ramenez-le' : ''}`, 5);
  }
  // mission terminée, ou plus rien à la base : le VTOL en poste se reprend de partout, même après l'explosion du dernier kamikaze
  const canRecover = () => !!post.active && (missions.done || !!missions.failed || !missions.left);
  const onPad = () => deadTime < 0 && drone.state === 'landed' && drone.pos.distanceTo(baseInfo.pad) < 12; // posé dans l'enceinte de la base
  // évènements du VTOL en poste : alerte de batterie, tirs, perte
  function onPost({ type, pos }) {
    const pct = Math.round(CRITICAL * 100), key = `${input.name('respawn')} ou 5`;
    if (type === 'low') { sound.battery(); say(`VTOL EN POSTE : BATTERIE ${pct} % — ${onPad() ? `${key} : le ramener` : `depuis la base, ${key} : le ramener`}`, 7, 'fail'); }
    else if (type === 'empty') { sound.battery(); say('VTOL EN POSTE : BATTERIE VIDE — il descend', 6, 'fail'); }
    else if (type === 'landed') {
      if (pos.z > frontZ(pos.x)) { missions.regain('vtol'); say('VTOL POSÉ, BATTERIE VIDE — l\'équipe l\'a récupéré', 5); }
      else { missions.leftLost('vtol'); say('VTOL POSÉ EN TERRAIN ENNEMI — perdu', 5, 'fail'); }
    } else if (type === 'down') { missions.leftLost('vtol'); say('VTOL EN POSTE ABATTU', 5, 'fail'); }
    else if (type === 'crash') effects.explode(pos, false, 0.3);
    else if (type === 'hit') missions.events.push('VTOL EN POSTE SOUS LE FEU');
    else if (type === 'cut') missions.events.push('VTOL EN POSTE : PLUS DE LIAISON');
    else if (type === 'back') missions.events.push('VTOL EN POSTE : LIAISON RÉTABLIE');
  }
  // un drone de reconnaissance vole, piloté ou en poste : sans lui, plus de position transmise
  const reconUp = () => !!post.watching || (!!drone.cfg.recon && drone.state === 'flying' && !link.lost && deadTime < 0);
  // sources de bruit pour les habitants
  const noises = () => [...(drone.state === 'flying' ? [{ pos: drone.pos, type: drone.type, throttle: drone.throttle }] : []), ...post.list.filter((p) => p.alive)];
  const paved = (x, z) => { if (!map.peaceful) return false; const [u, v] = toUV(x, z); return onPlaza(u, v) || roadGap(u, v) < ROAD_HALF + WALK || wayNear(u, v).d < WAY_HALF; };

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
    missions.leave('relay');
    drone.setType(missions.limited ? pickType(missions.stock, strikeType) : strikeType);
    sensor = pickSensor(sensor, drone.type);
    respawn();
    say('RELAIS EN POSTE — à vous de choisir le drone suivant', 5);
  }

  const bigMap = document.getElementById('bigmap');
  function showMap(on) {
    bigMap.classList.toggle('hidden', !on);
    if (on) bigMap.querySelector('p').textContent = `Dernières positions connues · ${input.name('map')} : fermer`;
  }

  const NAMES = { tank: 'char', apc: 'blindé', truck: 'camion' };
  // tir du drone tireur, dans l'axe de la lunette
  function shoot() {
    if (view !== 'fpv') { say(`TIR : EN VUE FPV (${input.name('view')})`); return; }
    if (!drone.bombs) { say('PLUS DE BALLES — retour à la base pour réarmer', 2.5); return; }
    if (scope.cool > 0) return;
    const { pos, dir } = scope.muzzle(), carried = drone.vel.clone();
    if (!drone.shoot(dir)) return;
    bullets.fire(pos, dir, carried);
    scope.fired();
    sound.muffled(pos);
    crowd?.startle(pos, GUN.near); missions.startle(pos, GUN.near);
  }
  const civilian = (q) => !!crowd?.people.includes(q);
  function onHit(q, b) {
    if (!b.victims.length) replay.mark(b.pos, b.mesh); // avant les dégâts
    if (civilian(q)) {
      q.kill(b.from, b.pos);
      if (!q.target && missions.plan && !missions.done && !missions.failed) missions.hits++;
    } else { targets.soldiers.kill(q, b.from, b.pos); targets.score.soldiers++; }
    crowd?.startle(b.pos, GUN.impact);
  }
  // une balle s'arrête : bilan
  function onBullet(b) {
    crowd?.startle(b.pos, GUN.impact); missions.startle(b.pos, GUN.impact);
    if (!b.water) effects.sparks.burst(b.pos, b.obstacle ? 14 : 5, b.obstacle ? 5 : 2.5);
    const folk = b.victims.filter(civilian), target = folk.some((q) => q.target), hit = folk.length - (target ? 1 : 0), all = b.victims.length - folk.length;
    const wasDone = missions.done, hits = [], named = missions.settle(), soldiers = all - named.filter((o) => o.onFoot).length;
    for (const o of named) hits.push(`${o.name} neutralisé`);
    if (target) hits.push('cible neutralisée');
    if (soldiers) hits.push(soldiersDown(soldiers));
    if (hit) hits.push(bystanders(hit));
    if (!b.victims.length) hits.push(b.obstacle?.owner ? 'véhicule touché, sans effet' : b.obstacle ? 'la balle a touché un obstacle' : 'manqué');
    const gain = target || all ? earn({ vehicles: [], soldiers, objectives: named.length + (target ? 1 : 0) }) : '';
    if (gain) hits.push(gain);
    const won = missions.done && !wasDone;
    if (won) hits.push(missionSummary());
    if (target || all) replayHint = 6;
    say((won ? 'MISSION ACCOMPLIE — ' : 'TIR — ') + hits.join(' · '), won ? 8 : 3, won ? 'win' : hit && !target ? 'fail' : '');
  }
  const soldiersDown = (n) => count(n, 'soldat neutralisé', 'soldats neutralisés');
  // passants touchés : amende de campagne, et texte du bilan
  function bystanders(n) {
    if (campOpen()) { camp.credits = Math.max(0, camp.credits - PENALTY.credits * n); campaign.save(camp); }
    return `${count(n, 'passant touché', 'passants touchés')} (−${PENALTY.bystander * n})`;
  }

  // explosion d'une munition (charge du drone kamikaze ou grenade larguée) : dégâts, traces, bilan
  // bomb : grenade qui frappe (null : le drone)
  function strike(pos, obstacle, water, w, bomb = null) {
    replay.mark(pos, bomb);
    effects.explode(pos, water, w.k);
    let res = { vehicles: [], damaged: [], soldiers: 0 };
    let objs = { destroyed: [], damaged: [], people: [] };
    let folk = { target: false, hit: 0, cars: 0 }; // habitants du bourg
    const wasDone = missions.done;
    if (!water) {
      res = targets.blast(pos, obstacle, w);
      if (crowd) folk = crowd.blast(pos, w.k);
      if (missions.plan && !wasDone && !missions.failed) missions.hits += folk.hit;
      objs = missions.blast(pos, obstacle, w); missions.startle(pos); // après les véhicules, dont certains sont des objectifs
      // dégâts permanents : trace sur l'obstacle percuté, cratère si l'explosion a lieu près du sol
      if (obstacle && !obstacle.owner && obstacle.t === 1) {
        const { normal } = colliders.surfacePoint(obstacle, pos);
        damage.markAt(pos, normal, (2.4 + Math.random() * 0.8) * Math.sqrt(w.k));
      }
      const g = getHeight(pos.x, pos.z);
      if (pos.y - g < 3 && paved(pos.x, pos.z)) damage.markAt(new THREE.Vector3(pos.x, g + 0.14, pos.z), new THREE.Vector3(0, 1, 0), 3 * Math.sqrt(w.k)); // chaussée noircie, pas de cratère
      else if (pos.y - g < 3 && !(obstacle && obstacle.owner)) {
        const k = (1 - Math.max(0, pos.y - g) / 3) * w.crater; // plus faible si la charge explose en l'air
        deformCrater(pos.x, pos.z, (1.2 + 0.4 * k) * Math.max(0.5, w.crater), 0.5 * k);
        grass.rebuild();
        smokeUniforms.tGround.value.needsUpdate = true;
      }
    }
    const hits = objs.destroyed.map((n) => `${n} ${agree(n, 'détruit')}`).concat(res.vehicles.map((t) => `${NAMES[t]} détruit`));
    for (const d of res.damaged ?? []) {
      hits.push(`${NAMES[d.type]} endommagé${d.top ? ' (toit)' : ''} — blindage ${Math.round(d.left * 100)} %`);
    }
    for (const d of objs.damaged) hits.push(`${d.name} endommagé — structure ${Math.round(d.left * 100)} %`);
    const named = objs.people.length, soldiers = res.soldiers - objs.people.filter((o) => o.onFoot).length;
    for (const o of objs.people) hits.unshift(`${o.name} neutralisé`);
    if (soldiers) hits.push(soldiersDown(soldiers));
    if (folk.target) hits.push('cible neutralisée');
    if (folk.hit) hits.push(bystanders(folk.hit));
    if (folk.cars) hits.push(count(folk.cars, 'voiture brûlée', 'voitures brûlées'));
    if (!missions.active?.recon) {
      const gain = earn({ vehicles: res.vehicles, soldiers, objectives: objs.destroyed.length + named + (folk.target ? 1 : 0) });
      if (gain) hits.push(gain);
    }
    const won = missions.done && !wasDone;
    if (won) hits.push(missionSummary());
    return { hits, won, wrong: folk.hit && !folk.target, kill: objs.destroyed.length || named || res.vehicles.length || res.soldiers || folk.target };
  }

  const missionSummary = () => (missions.plan ? huntSummary() : lossSummary());
  function huntSummary() {
    const { total, parts } = missions.rating, why = [[parts.hit, 'passants touchés'], [parts.alerted, 'cible alertée'], [parts.drones, 'drones en plus'], [parts.time, 'temps']].filter(([n]) => n).map(([n, t]) => `${t} −${-n}`);
    return `Note ${total}/100${why.length ? ` (${why.join(', ')})` : ''} · ${clock2(missions.time)}`;
  }
  const lossSummary = () => `drones perdus : ${missions.lost}/${missions.total} · ${clock2(missions.time)}`;

  // impact d'une grenade larguée : bilan affiché sous le compas, le drone continue de voler
  let reportT = 0;
  const report = document.getElementById('report');
  function onBomb(b) {
    const r = strike(b.pos, b.obstacle, b.water, WEAPONS[b.weapon], b.mesh);
    if (r.kill) replayHint = 6;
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
    else if (r.wrong) showStatus('MAUVAISE PERSONNE', hits.join(' · '), 'dead');
    else if (hits.length) showStatus(r.kill ? 'CIBLE ATTEINTE' : 'CIBLE TOUCHÉE', hits.join(' · '), 'hit');
    else showStatus(ev.shot ? 'DRONE ABATTU' : drone.empty && !link.lost ? 'BATTERIE VIDE' : link.lost ? 'SIGNAL PERDU' : 'DRONE DÉTRUIT',
      ev.water ? 'Le drone est tombé dans la rivière' : ev.shot ? 'Touché par des tirs ennemis'
        : link.lost ? 'Le drone s\'est écrasé sans liaison'
        : ev.detonated ? 'Charge déclenchée — aucune cible à portée' : 'Collision',
      'dead');
    statusHold = hits.length ? hits.join(' · ') : '';
  }

  // ---- Replay de la dernière frappe : le jeu est en pause pendant qu'il passe
  const replayBox = document.getElementById('replay');
  let replayHint = 0; // s : rappel de la touche après une grenade au but
  function toggleReplay() {
    if (replay.on) { endReplay(); return; }
    if (!start.classList.contains('hidden')) return;
    if (!replay.start()) { say(replay.last ? 'REPLAY PRÊT DANS UN INSTANT' : 'AUCUNE FRAPPE À REVOIR', 1.5); return; }
    replayHint = 0;
    showMap(false);
    replayBox.classList.remove('hidden');
    replayBox.querySelector('span').textContent = `${input.name('replay')} : passer`;
    document.body.classList.add('replay');
    applySensor();
  }
  function endReplay() {
    replay.stop();
    replayBox.classList.add('hidden');
    document.body.classList.remove('replay');
    applySensor();
  }
  function replayFrame(dt) {
    const more = replay.update(dt);
    grade.uniforms.interf.value = 0; grade.uniforms.snow.value = 0; grade.uniforms.wet.value = 0;
    grade.uniforms.time.value += dt;
    updateScenery(dt, shadowCenter.copy(replay.last.pos));
    sound.listen(camera);
    sound.update(dt, drone, link, missions.air);
    renderFrame(dt);
    if (!more) endReplay();
  }
  // décor qui dépend de la caméra ; center : autour de quoi les ombres sont précises
  function updateScenery(dt, center) {
    forest.update(dt, camera.position);
    grass.update(dt, camera.position);
    rain.update(dt, camera.position);
    lods.forEach((l) => l.update(camera.position));
    meshLods.update(dt, camera.position);
    sunShadows.update(dt, center);
    sky.position.copy(camera.position);
    driftClouds(dt, weather.wind);
    water.update(dt, renderer, camera, grass.meshes);
  }

  // ---- Post-traitement
  const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const gtao = new AOPass(scene, camera, innerWidth, innerHeight);
  gtao.blendIntensity = 0.9;
  composer.addPass(gtao);
  // profondeur de la scène, pour les rayons : seulement quand ils servent (niveau Ultra)
  const sceneDepth = new THREE.DepthTexture(innerWidth, innerHeight, THREE.UnsignedIntType);
  const sunRays = new SunRays(camera, sceneDepth, sunShadows);
  composer.addPass(sunRays);
  // halo des feux, explosions et tirs, calculé avant la tonalité : seules les sources plus claires que le ciel débordent
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.5, 1.6);
  // un pixel invalide (NaN) ou infini ne doit pas passer dans le flou du halo : il y deviendrait un grand carré noir
  bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader
    .replace(/(vec4 texel = texture2D\(\s*tDiffuse, vUv\s*\);)/, '$1\nif (!(texel.r + texel.g + texel.b < 1.0e5)) texel = vec4(0.0);');
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  // ---- Réglages graphiques, applicables en jeu
  const opt = () => resolve(gfx, gpuGuess);
  let applied = {};
  function applyResolution() {
    const fine = pixelRatio(opt(), devicePixelRatio, fineScale.scale);
    const r = fine * (gfx.mode === 'auto' ? autoScale.scale : 1);
    gtao.over = fine / Math.min(devicePixelRatio, opt().scale);
    renderer.setPixelRatio(r);
    renderer.setSize(innerWidth, innerHeight);
    composer.setPixelRatio(r);
    composer.setSize(innerWidth, innerHeight);
  }
  function applyGraphics() {
    const o = opt(), changed = (k) => applied[k] !== o[k];
    // anticrénelage : seulement sur l'image où la scène est dessinée (voir renderFrame)
    if (changed('msaa')) { composer.renderTarget2.dispose(); composer.renderTarget2.samples = o.msaa; }
    if (changed('air')) {
      composer.renderTarget2.dispose();
      composer.renderTarget2.depthTexture = o.air ? sceneDepth : null;
    }
    shadowUniforms.uSoft.value = o.soft;
    if (changed('shadows')) sunShadows.setLevel(o.shadows);
    if (changed('ao')) gtao.setPrecise(o.ao === 2);
    if (changed('detail')) { forest.setDetail(o.detail); [...lods, meshLods, rain].forEach((l) => l.setDetail(o.detail)); groundUniforms.uSimple.value = o.detail ? 0 : 1; }
    if (changed('grass')) grass.setLevel(o.grass);
    grass.setBlades(o.blades);
    if (changed('water')) water.setLevel(o.water);
    applied = { ...o };
    autoScale.reset(); fineScale.reset();
    applyResolution();
    applyAmbience();
    applySensor();
  }
  function setGraphics(s) { gfx = s; saveSettings(s); applyGraphics(); showGraphics(); }
  function renderFrame(dt) {
    sunRays.strength = air.rays * RAYS;
    sunRays.enabled = !!opt().air && air.rays > 0 && sensorUniforms.uSensor.value < 1.5;
    composer.readBuffer = composer.renderTarget2; composer.writeBuffer = composer.renderTarget1;
    composer.render(dt);
  }

  // ---- Caméra
  let view = 'chase'; // chase : poursuite, base : depuis la base, fpv et drop : caméras du drone
  const videoView = () => view === 'fpv' || view === 'drop';
  let sensor = night.on ? 'ir' : 'day'; // capteur choisi (vues FPV et largage)
  // réglages de rendu du capteur actif ; la vue poursuite n'est pas une caméra du drone : toujours une vue normale
  function applySensor() {
    const outside = !videoView() || !!replay.on; // vue qui n'est pas celle d'une caméra du drone
    const s = outside ? 'day' : sensor;
    sensorUniforms.uSensor.value = SENSOR_ID[s];
    renderer.toneMappingExposure = !night.on ? 1 : outside ? CHASE_GAIN : s === 'ir' ? IR_GAIN : 1;
    const video = !outside;
    grade.uniforms.mono.value = SENSOR_ID[s];
    grade.uniforms.grain.value = !video ? 0.025 : s === 'ir' && night.on ? 0.16 : night.on && s === 'day' ? 0.13 : 0.09;
    grade.uniforms.saturation.value = video ? 0.65 : 0.82;
    gtao.enabled = opt().ao > 0 && !night.on && s !== 'thermal'; // invisible la nuit et en thermique, mais coûteuse
    bloom.enabled = opt().bloom > 0 && s !== 'thermal';
    bloom.threshold = night.on ? 0.25 : 1.6; // la nuit, feux et tirs débordent bien plus
    bloom.strength = night.on ? 0.6 : 0.35;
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

  const basis = new THREE.Matrix4(), baseQ = new THREE.Quaternion(), up0 = new THREE.Vector3(0, 1, 0);
  let baseFov = 60, baseZoom = 1, baseCut = true; // baseCut : changement de vue, sans transition
  const acroUp = new THREE.Vector3(), camUpVec = new THREE.Vector3(0, 1, 0);
  // caméra de poursuite : ramenée vers le drone si un mur les sépare, pour ne jamais se retrouver dans un bâtiment
  const chaseCamera = () => {
    const u = colliders.clearTo(drone.pos, camPos, 0.3);
    camera.position.lerpVectors(drone.pos, camPos, u);
    if (u < 1) camera.position.y += 0.35 * (1 - u); // très près : légèrement au-dessus du drone
  };
  function updateCamera(dt, inp) {
    // outil de développement : game.debugCam = { pos: Vector3, at: Vector3 } fige la caméra
    const dbg = window.game?.debugCam;
    if (dbg) { camera.position.copy(dbg.pos); camera.lookAt(dbg.at); return; }
    const f = drone.forward;
    if (view === 'base') {
      // depuis un poste d'observation près de l'aire d'envol : la caméra suit le drone (ou son épave) et zoome pour le garder visible
      const at = deadTime >= 0 ? wreck : drone.root.position;
      camera.position.copy(lookout);
      const d = camera.position.distanceTo(at), turn = 1 - Math.exp(-10 * dt);
      basis.lookAt(camera.position, at, up0);
      camera.quaternion.slerp(baseQ.setFromRotationMatrix(basis), baseCut ? 1 : turn);
      const fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(16 / d)), 4, 60) / baseZoom;
      baseFov = baseCut ? fov : baseFov + (fov - baseFov) * (1 - Math.exp(-3 * dt));
      baseCut = false;
      camera.fov = baseFov; camera.updateProjectionMatrix();
      camPos.copy(drone.pos).addScaledVector(f, -4).add(tmp.set(0, 2, 0)); // prête pour le retour en poursuite
    } else if (deadTime >= 0 && view === 'chase') {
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
      chaseCamera();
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
      chaseCamera();
      camera.lookAt(tmp.copy(drone.pos).addScaledVector(f, 1.5).add(new THREE.Vector3(0, 0.3, 0)));
    } else if (view === 'drop') {
      // caméra de largage : nacelle stabilisée, verticale, le haut de l'image vers l'avant du drone
      camera.quaternion.setFromEuler(dropEuler.set(-Math.PI / 2, drone.yaw, 0, 'YXZ'));
      camera.position.copy(drone.root.position).add(tmp.set(0, -0.12, 0));
      camPos.copy(camera.position);
    } else {
      const stab = stabilized();
      if (spotter.active || scope.able) { /* lunette : scope.js ; nacelle du VTOL : spotter.js */ } else if (stab) gimbalTilt = THREE.MathUtils.clamp(gimbalTilt - inp.mdy * 0.002, -1.4, 1.1);
      else fpvTilt = THREE.MathUtils.clamp(fpvTilt - inp.mdy * 0.002, -0.6, 1.1);
      gimbal = THREE.MathUtils.clamp(gimbal + (stab ? dt : -dt) / 0.3, 0, 1);
      // fixée au châssis : elle suit exactement l'assiette du drone ; stabilisée : le cap, et un peu de l'inclinaison
      camera.quaternion.copy(drone.q).multiply(camTiltQ.setFromAxisAngle(xAxis, fpvTilt));
      camera.quaternion.slerp(gimbalQ.setFromEuler(gimbalE.set(gimbalTilt + drone.pitch * GIMBAL_LEAN, drone.yaw, drone.roll * GIMBAL_LEAN, 'YXZ')), gimbal);
      camera.position.copy(drone.root.position).add(tmp.fromArray(drone.cfg.fpv).applyQuaternion(drone.q));
      if (spotter.able) spotter.look(camera); else if (scope.able) scope.look(camera);
      camPos.copy(camera.position);
    }
  }

  function setView(v) {
    if (v === 'drop' && !drone.dropper) v = 'chase'; // réservée aux largueurs
    if (v === 'base' && view !== 'base') { baseCut = true; baseZoom = 1; }
    view = v;
    const video = videoView();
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
    dropInfo.textContent = `HAUT. ${alt.toFixed(0)} m · ${drone.bombs}/${drone.cfg.bombs} ${w.name} · ${input.name('fire')} : larguer · molette : zoom ×${(55 / dropFov).toFixed(1)}`;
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
  // vue de la base : le drone n'est parfois qu'un point, un repère l'entoure
  const baseMark = document.getElementById('base-mark');
  let masked = false, maskNext = 0;
  function updateBaseMark() {
    const on = view === 'base' && drone.alive && drone.state === 'flying';
    baseMark.classList.toggle('hidden', !on);
    if (!on) return;
    camera.updateMatrixWorld();
    pin(baseMark, drone.pos, true);
    if (clock.elapsedTime > maskNext) { maskNext = clock.elapsedTime + 0.25; masked = !recog.sees(lookout, drone.pos.x, drone.pos.y, drone.pos.z); }
    baseMark.classList.toggle('masked', masked);
    baseMark.firstElementChild.textContent = `${Math.round(camera.position.distanceTo(drone.pos))} m${masked ? ' · masqué' : ''}`;
  }
  // personne marquée : même repère dans toutes les vues et sur tous les drones
  const tagMark = document.getElementById('tag-mark');
  function updateTag() {
    const t = spotter.shown, on = !!t && start.classList.contains('hidden');
    tagMark.classList.toggle('hidden', !on);
    if (!on) return;
    camera.updateMatrixWorld();
    pin(tagMark, tagP.set(t.x, t.y + 1, t.z), true);
    tagMark.classList.toggle('stale', !t.live);
    tagMark.firstElementChild.textContent = spotter.label(deadTime < 0 ? drone.pos : camera.position);
  }
  const tagP = new THREE.Vector3(), aimed = new THREE.Vector3();
  // point regardé par la caméra zoom, au sol : c'est là que les ombres doivent être précises
  function lookedAt(out) {
    camera.getWorldDirection(out);
    const d = Math.min(900, out.y < -0.02 ? (camera.position.y - drone.ground) / -out.y : 900);
    return out.multiplyScalar(d).add(camera.position).setY(drone.ground);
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
    ic.info.textContent = guided ? `GUIDAGE — contact dans ${meet ? meet.time.toFixed(1) : '—'} s · ${input.name('guide')} : reprendre la main`
      : ready ? `À PORTÉE — ${input.name('guide')} : GUIDAGE AUTOMATIQUE` : `${prey.name} — visez le repère vert`;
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
    d.querySelector('small').textContent = input.text(t.desc);
    hangarList.appendChild(d);
  });
  function selectType(k) {
    if (k === 'vtol' && post.active) { resumeVtol(); return; }
    if (k === drone.type) return;
    if (!missions.available(k)) {
      report.textContent = `${DRONE_TYPES[k].name.toUpperCase()} : AUCUN DISPONIBLE`; report.className = ''; reportT = 2.5;
      return;
    }
    drone.setType(k);
    if (k !== 'relay' && k !== 'vtol') strikeType = k;
    drone.spawn(baseInfo.pad, baseInfo.yaw);
    spotter.reset(); scope.reset();
    guided = false; prey = null;
    fpvTilt = drone.cfg.camUp ?? 0.17; gimbalTilt = 0; gimbal = drone.type === 'interceptor' ? 1 : 0;
    link.rangeK = drone.cfg.range * (threat?.radio ?? 1);
    sensor = pickSensor(sensor, k);
    setView(view);
  }

  // ---- Démarrage / capture de la souris
  loading.classList.add('hidden');
  start.classList.remove('hidden');
  const missionList = document.getElementById('missions');
  for (const m of [...MISSIONS, ...SPECIAL]) {
    const b = document.createElement('button');
    b.dataset.mission = m.id;
    if (m.special) b.className = 'special';
    b.innerHTML = '<b></b><span></span><em></em>';
    b.querySelector('b').textContent = m.name;
    b.querySelector('span').textContent = m.hint;
    missionList.appendChild(b);
  }
  const resumeHint = document.getElementById('resume-hint');
  resumeHint.classList.add('hidden');
  let started = false;
  function closeMenu() { controls.close(); start.classList.add('hidden'); if (!dossier.open) input.lock(); }
  function openMenu() {
    showMap(false);
    document.exitPointerLock?.();
    resumeHint.classList.remove('hidden');
    for (const b of start.querySelectorAll('button[data-mission]')) b.classList.toggle('current', !run && b.dataset.mission === (missions.active?.id ?? 'free'));
    cb.go.forEach((b) => b.classList.toggle('current', run && b.dataset.id === missions.active?.id));
    confirmNew = false; showCampaign();
    start.classList.remove('hidden');
    if (run && missions.done && campOpen()) cb.go[0].focus({ preventScroll: true });
  }
  const levelButtons = start.querySelectorAll('button[data-level]');
  // ---- Campagne dans le menu
  const campBox = document.getElementById('campaign');
  const cb = { go: [...campBox.querySelectorAll('[data-campaign=go]')], fresh: campBox.querySelector('[data-campaign=new]'), shop: campBox.querySelector('.c-shop'), credits: campBox.querySelector('.c-credits'), buy: campBox.querySelector('.c-buy') };
  const BUY_NAMES = { fpv: 'FPV', mavic: 'Mavic', bomber: 'Bomb.', wing: 'Aile', vtol: 'VTOL', relay: 'Relais', interceptor: 'Interc.', gunner: 'Tireur' };
  for (const t of TYPE_ORDER) {
    const b = document.createElement('button');
    b.dataset.buy = t;
    b.innerHTML = '<b></b><span></span>';
    cb.buy.appendChild(b);
  }
  let confirmNew = false;
  function showCampaign() {
    const list = camp ? campaign.offers(camp) : [], open = list.length > 0;
    const fill = (b, id, ...texts) => { b.dataset.id = id; ['b', 'span', 'em', 'i'].forEach((q, i) => { b.querySelector(q).textContent = texts[i] ?? ''; }); };
    cb.go[1].classList.toggle('hidden', list.length < 2);
    if (!camp) fill(cb.go[0], '', 'Campagne', `${campaign.LENGTH} étapes, deux missions au choix à chaque fois, une réserve de drones à préserver`, 'Commencer');
    else if (!open) fill(cb.go[0], '', 'Campagne terminée', campResult(), 'Cliquer pour en commencer une autre');
    list.forEach((m, i) => {
      const other = list[1 - i], sky = campaign.skyFor(camp, m.id);
      fill(cb.go[i], m.id, `${camp.step + 1}/${campaign.LENGTH} — ${m.name}`, m.hint,
        `${weather.mode === RANDOM && sky ? `${WEATHERS[sky].name} · ` : ''}${fleetText(campaign.launchFleet(camp, m.id))}`,
        other && camp.step + 1 < campaign.LENGTH ? `Si vous laissez l'autre : ${campaign.THREATS[other.id].text}` : '');
    });
    cb.fresh.classList.toggle('hidden', !open);
    cb.fresh.textContent = confirmNew ? 'Tout effacer ?' : 'Recommencer';
    cb.shop.classList.toggle('hidden', !open);
    if (!open) return;
    const busy = run && missions.active && !missions.done && !missions.failed; // renforts : pas au milieu d'une mission de campagne
    cb.credits.innerHTML = `<b>${camp.credits} crédits</b> — ${busy ? 'renforts indisponibles pendant la mission' : 'renforts. Tout ce que vous détruisez en rapporte.'}${camp.threat ? `<br><u>En ce moment : ${campaign.THREATS[camp.threat].text}.</u>` : ''}`;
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
    for (const m of [...MISSIONS, ...SPECIAL]) { // dotations du niveau choisi
      missionList.querySelector(`[data-mission=${m.id}] em`).textContent = fleetText(fleetFor(m, difficulty.key)) + (m.limit ? ` · ${m.limit / 60} min` : '');
    }
  };
  showLevel();
  for (const b of start.querySelectorAll('button[data-region]')) b.classList.toggle('current', b.dataset.region === region.key);
  for (const b of start.querySelectorAll('button[data-map]')) b.classList.toggle('current', b.dataset.map === map.key);
  const timeButtons = start.querySelectorAll('button[data-time]');
  const showTime = () => timeButtons.forEach((b) => b.classList.toggle('current', (b.dataset.time === 'night') === night.on));
  showTime();
  const weatherButtons = start.querySelectorAll('button[data-weather]');
  weatherButtons.forEach((b) => { b.title = WEATHERS[b.dataset.weather]?.hint ?? 'Tirée au sort à chaque mission'; });
  const showWeather = () => {
    weatherButtons.forEach((b) => b.classList.toggle('current', b.dataset.weather === weather.mode));
    document.getElementById('weather-hint').textContent = weather.mode === RANDOM ? `En ce moment : ${weather.name.toLowerCase()}` : weather.hint;
  };
  showWeather();
  const gfxButtons = start.querySelectorAll('button[data-gfx]'), gfxList = document.getElementById('gfx-list');
  document.getElementById('gfx-gpu').textContent = `Auto : ${MODES[gpuGuess]} sur ce PC`;
  document.getElementById('gfx-gpu').title = gpuName;
  for (const k in OPTIONS) {
    const b = document.createElement('button');
    b.dataset.gfxOption = k;
    gfxList.appendChild(b);
  }
  function showGraphics() {
    gfxButtons.forEach((b) => b.classList.toggle('current', b.dataset.gfx === gfx.mode));
    document.getElementById('gfx-more').textContent = gfx.mode === 'custom' ? 'Personnalisé…' : 'Détails…';
    document.getElementById('gfx-more').classList.toggle('current', gfx.mode === 'custom');
    for (const b of gfxList.children) {
      const { name, choices } = OPTIONS[b.dataset.gfxOption];
      b.textContent = `${name} : ${choices.find(([v]) => v === opt()[b.dataset.gfxOption])[1]}`;
    }
  }
  applyGraphics();
  showGraphics();
  const soundButtons = start.querySelectorAll('button[data-sound]');
  const showSound = () => soundButtons.forEach((b) => b.classList.toggle('current', b.dataset.sound === sound.level));
  showSound();
  // ---- Écran des commandes, et textes qui citent une touche
  const controls = new ControlsPanel(document.getElementById('controls'), input, () => {
    showHelp(document.getElementById('help'), input);
    document.getElementById('menu-key').textContent = input.keyName(input.bindings.keys.menu[0]);
    for (const d of hangarList.children) d.querySelector('small').textContent = input.text(DRONE_TYPES[d.dataset.type].desc);
    panelKey = '';
  });
  start.addEventListener('click', (e) => {
    sound.start(); // autorisé par le navigateur à partir du premier clic
    const sb = e.target.closest('button[data-sound]');
    if (e.target.closest('#open-controls')) { controls.open(); return; }
    if (sb) { sound.setLevel(sb.dataset.sound); showSound(); return; }
    const lv = e.target.closest('button[data-level]');
    if (lv) { setDifficulty(lv.dataset.level); showLevel(); return; } // le menu reste ouvert
    const rb = e.target.closest('button[data-region]');
    if (rb) { // comme le terrain : le monde se construit au chargement
      if (rb.dataset.region !== region.key && setRegion(rb.dataset.region)) location.reload();
      return;
    }
    const mb = e.target.closest('button[data-map]');
    if (mb) { // le monde n'est construit qu'au chargement : on recharge la page sur le nouveau terrain
      if (mb.dataset.map !== map.key && setMap(mb.dataset.map)) { if (map.peaceful) setPlace(null, ''); location.reload(); }
      return;
    }
    const gb = e.target.closest('button[data-gfx]');
    if (gb) { setGraphics({ mode: gb.dataset.gfx }); return; }
    const go = e.target.closest('button[data-gfx-option]');
    if (go) { setGraphics(cycle(gfx, gpuGuess, go.dataset.gfxOption)); return; }
    if (e.target.closest('#gfx-more')) { gfxList.classList.toggle('hidden'); return; }
    if (e.target.closest('#gfx-list')) return;
    const wb = e.target.closest('button[data-weather]');
    if (wb) { setWeather(wb.dataset.weather); weatherChanged(); showWeather(); return; }
    const tb = e.target.closest('button[data-time]');
    if (tb) {
      const on = tb.dataset.time === 'night';
      if (on !== night.on) {
        setNight(on);
        sensor = on ? 'ir' : 'day';
        applyAmbience(); applySensor();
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
      if (!campOpen()) { // première campagne : on voit d'abord les deux missions proposées
        camp = campaign.newCampaign(difficulty.key); campaign.save(camp); showCampaign();
        return;
      }
      if (map.peaceful) { travel(null, `campaign:${cp.dataset.id}`); return; }
      startMission(cp.dataset.id, true);
      missionPanel.classList.remove('compact');
    } else if (b) {
      // nouvelle mission (ou vol libre) : objectifs remis en place, drone neuf sur la base
      const id = b.dataset.mission, town = SPECIAL.some((m) => m.id === id);
      if (town !== !!map.peaceful) { travel(town ? 'town' : null, id); return; }
      startMission(id);
      missionPanel.classList.remove('compact');
    } else if (!started && e.target.closest('.panel')) return; // premier lancement : choisir dans le menu
    started = true;
    closeMenu();
  });
  // la mission demandée se joue sur une autre carte : la page se recharge, puis la mission démarre
  function travel(where, id) {
    if (setPlace(where, id)) location.reload();
    else say('CHANGEMENT DE CARTE IMPOSSIBLE — stockage du navigateur désactivé', 5);
  }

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
    const key = delivered + m.id + (missions.brief ?? '') + missions.objs.map((o) => missions.describe(o)).join('|') + missions.done + missions.failed;
    if (key !== panelKey) {
      panelKey = key;
      mp.title.textContent = `${run ? 'CAMPAGNE' : 'MISSION'} ${missions.done ? 'ACCOMPLIE ' : missions.failed ? 'ÉCHOUÉE ' : ''}— ${m.name.toUpperCase()}`;
      mp.brief.textContent = (missions.plan && missions.done ? `${missionSummary()}. ` : '') + (delivered || missions.brief || input.text(m.brief));
      mp.obj.innerHTML = '';
      for (const o of missions.goals) {
        const d = document.createElement('div');
        const ok = missions.complete(o);
        d.className = ok ? 'done' : o.found ? 'found' : '';
        d.textContent = `${ok ? '■' : '□'} ${o.name} — ${missions.describe(o)}`;
        mp.obj.appendChild(d);
      }
    }
    const left = missions.remaining;
    mp.foot.textContent = `${missions.plan ? `passants touchés : ${missions.hits}` : `${n}/${total} ${m.recon ? 'transmis' : m.person ? 'neutralisé' : 'détruits'}`} · drones : ${missions.total - missions.lost}/${missions.total}${fleetSize(missions.out) ? ` (${fleetText(missions.out)} en poste)` : ''} · `
      + (left === null ? clock2(missions.time) : `${m.deadline} dans ${clock2(left)}`)
      + (missions.done ? (run && campOpen() ? ` · ${input.name('respawn')} : choisir la mission suivante` : `${canRecover() ? ` · ${input.name('respawn')} : reprendre le VTOL` : ''} · ${input.name('menu')} : menu`) : missions.failed ? ` · ${input.name('respawn')} : recommencer` : '');
  }
  let notice = '', noticeT = 0;
  renderer.domElement.addEventListener('click', () => {
    sound.start();
    if (!dossier.open) input.lock();
  });

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    applyResolution();
  });

  // ---- Mission demandée avant un changement de carte
  const pending = takePending();
  if (pending || map.peaceful) {
    const [, camping, id] = /^(campaign:)?(.*)$/.exec(pending || 'manhunt');
    const known = id === 'free' || [...MISSIONS, ...SPECIAL].some((m) => m.id === id);
    if (known && (!camping || campOpen()) && SPECIAL.some((m) => m.id === id) === !!map.peaceful) {
      startMission(id, !!camping);
      started = true;
      start.classList.add('hidden');
    }
  }

  // ---- Boucle
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const real = Math.min(clock.getDelta(), 1), dt = Math.min(real, 0.05);
    // d'abord le suréchantillonnage, puis, en mode Auto seulement, la résolution elle-même
    const spare = opt().ss * fineScale.scale > 1.01;
    if (opt().ss > 1 && fineScale.update(real)) applyResolution();
    if (gfx.mode === 'auto' && !spare && autoScale.update(real)) applyResolution();
    const inp = input.read();
    const { act } = inp;
    if (act.replay || (replay.on && (act.respawn || act.fire || act.menu))) { toggleReplay(); act.respawn = act.fire = act.menu = false; }
    if (replay.on) { replayFrame(dt); return; }
    if (dossier.open) { // on lit le dossier : le drone attend sur l'aire
      if (act.respawn && start.classList.contains('hidden')) beginHunt();
      Object.assign(inp, { forward: 0, right: 0, up: 0, yaw: 0, mdx: 0, mdy: 0, wheel: 0, pick: -1 });
      for (const k in act) if (k !== 'menu' && k !== 'sound') act[k] = false;
      missions.time = 0;
    }
    // au clavier, une touche par vue ; à la manette, un seul bouton les fait défiler
    if (act.view) setView(view === 'chase' ? 'fpv' : act.view !== 'pad' || view === 'base' ? 'chase' : view === 'fpv' && drone.dropper ? 'drop' : 'base');
    if (act.baseView) setView(view === 'base' ? 'chase' : 'base');
    if (view === 'base' && inp.wheel) { baseZoom = THREE.MathUtils.clamp(baseZoom * (1 - inp.wheel * 0.15), 0.4, 3); inp.wheel = 0; }
    if (act.map) {
      if (!bigMap.classList.contains('hidden')) showMap(false);
      else if (recog.launched) showMap(true);
      else say(missions.available('vtol') ? 'CARTE : LANCEZ D\'ABORD UNE RECONNAISSANCE AVEC LE VTOL' : 'CARTE : PAS DE DRONE DE RECONNAISSANCE DANS CETTE MISSION', 3);
    }
    if (spotter.able && view === 'fpv' && drone.state === 'flying' && deadTime < 0) { // caméra zoom du VTOL
      if (act.nextDrone === 'pad') inp.wheel -= 2;
      if (act.prevDrone === 'pad') inp.wheel += 2;
      inp.pad = input.device === 'pad';
      spotter.control(dt, inp, fpvTilt);
    }
    if (scope.able && view === 'fpv' && drone.state === 'flying' && deadTime < 0) { // lunette du drone tireur
      if (act.nextDrone === 'pad') inp.wheel -= 2;
      if (act.prevDrone === 'pad') inp.wheel += 2;
      inp.pad = input.device === 'pad';
      scope.control(dt, inp);
    }
    if (act.drop) setView(view === 'drop' ? 'chase' : 'drop');
    if (view === 'drop' && inp.wheel) { // zoom de la caméra de largage
      dropFov = THREE.MathUtils.clamp(dropFov * (1 + inp.wheel * 0.12), 12, 75);
      camera.fov = dropFov; camera.updateProjectionMatrix();
      inp.wheel = 0;
    }
    // à la manette, dans le menu : gauche / droite pour choisir la mission de campagne, « nouveau drone » (Entrée au clavier) pour partir
    if (!start.classList.contains('hidden') && campOpen()) {
      if (act.prevDrone === 'pad') cb.go[0].focus();
      if (act.nextDrone === 'pad') cb.go[1].focus();
      if (act.respawn && cb.go.includes(document.activeElement)) { document.activeElement.click(); return; }
      act.respawn = false;
    }
    if (act.help) document.getElementById('help').classList.toggle('hidden');
    if (act.menu) { if (start.classList.contains('hidden')) openMenu(); else if (started) closeMenu(); }
    if (act.sound) {
      sound.setLevel(sound.level === 'off' ? 'normal' : 'off'); showSound();
      say(sound.level === 'off' ? 'SON COUPÉ' : 'SON ACTIVÉ', 1.5);
    }
    if (act.panel) missionPanel.classList.toggle('compact');
    if (act.ao) { // occlusion ambiante (coûteuse)
      setGraphics(withOption(gfx, gpuGuess, 'ao', opt().ao ? 0 : 1));
      say(opt().ao ? 'OMBRES DE CONTACT ACTIVÉES' : 'OMBRES DE CONTACT COUPÉES', 1.5);
    }
    if (act.sensor) { // caméra de jour, IR, thermique
      if (!videoView()) report.textContent = `CAPTEURS : en vue FPV (${input.name('view')}) ou caméra de largage (${input.name('drop')})`;
      else {
        sensor = nextSensor(sensor, drone.type);
        applySensor();
        report.textContent = `CAPTEUR : ${SENSORS[sensor]}`;
      }
      report.className = ''; reportT = 2;
    }
    if (act.mode) {
      if (drone.cfg.kind === 'vtol') {
        const to = drone.transition();
        if (to) say(to === 'cruise' ? 'TRANSITION — accélération vers le vol rapide' : 'ROTORS — freinage vers le vol stationnaire', 2.5);
      } else drone.setMode(drone.mode === 'stab' ? 'acro' : 'stab');
    }

    // ---- Mission terminée : reprendre le VTOL en poste pour le poser (Entrée après une victoire, 5 dans tous les cas)
    if (canRecover() && start.classList.contains('hidden') && (deadTime < 0 || deadTime > 0.8)
      && ((act.respawn && !missions.failed && deadTime >= 0) || (act.respawn && missions.done) || TYPE_ORDER[inp.pick] === 'vtol')) {
      resumeVtol();
      act.respawn = false; inp.pick = -1;
    }
    // drone à la base : la même touche reprend le VTOL en poste
    if (act.respawn && post.active && onPad() && !missions.failed && start.classList.contains('hidden')) { resumeVtol(); act.respawn = false; }

    // ---- Vol, liaison radio, crash
    if (deadTime >= 0) {
      deadTime += dt;
      const want = act.respawn;
      // dernier drone perdu : échec, une fois les grenades encore en l'air tombées
      if (deadTime > 1.5 && missions.stuck && !bombs.list.length && !bullets.list.length) missions.fail(missions.left ? 'plus de drone armé' : 'plus de drone disponible');
      if (missions.failed) {
        if (!failShown) { failShown = true; showStatus('MISSION ÉCHOUÉE', '', 'dead'); reportT = 0; }
        msgSub.textContent = `${missions.failed[0].toUpperCase()}${missions.failed.slice(1)} — ${input.name('respawn', true)} : recommencer${canRecover() ? ' · 5 : reprendre le VTOL' : ''} · ${input.name('menu')} : menu`;
        if (deadTime > 0.8 && want) startMission(missions.active.id, run);
      } else if (missions.stuck) msgSub.textContent = statusHold || 'Dernier drone perdu';
      else if (run && missions.done) {
        if (deadTime > 0.8) msgSub.textContent = `${statusHold ? `${statusHold} — ` : ''}${input.name('respawn', true)} : ${campOpen() ? 'choisir la suite' : 'menu'} · ${input.name('replay')} : revoir la frappe`;
        if (deadTime > 0.8 && want) nextInCampaign();
      } else if (canRecover()) {
        if (deadTime > 0.8) msgSub.textContent = `${statusHold ? `${statusHold} — ` : ''}${input.name('respawn', true)} : reprendre le VTOL${replay.last ? ` · ${input.name('replay')} : revoir la frappe` : ''}`;
      } else if (deadTime > 0.8 && want) respawn();
      else if (deadTime > 0.8) msgSub.textContent = (statusHold ? statusHold + ' — ' : '') + `${input.name('respawn', true)} : nouveau drone depuis la base${replay.last ? ` · ${input.name('replay')} : revoir la frappe` : ''}`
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
      const wantGuide = act.guide;
      if (icActive()) pickPrey(); else guided = false;
      if (wantGuide && spotter.able) say(view === 'fpv' ? spotter.toggleLock() : `CAMÉRA DU VTOL : ${input.name('view')}`, 2);
      else if (wantGuide) toggleGuide();
      if (guided) Object.assign(inp, steer(drone, prey.pos, prey.vel), { mdx: 0 });
      let ev = drone.update(dt, link.lost ? { forward: 0, right: 0, up: 0, yaw: 0, mdx: 0, mdy: 0, wheel: 0 } : inp, world);
      const fire = act.fire; // mise à feu (kamikaze) ou largage d'une grenade
      if (drone.kamikaze) {
        if (!ev && ((fire && !link.lost) || (drone.alive && (targets.touches(drone.pos, 0.3) || crowd?.touches(drone.pos, 0.3))))) {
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
      } else if (fire && !link.lost && drone.state === 'flying' && drone.cfg.gun) shoot();
      else if (fire && !link.lost && drone.state === 'flying' && !drone.dropper) {
        if (drone.type === 'relay') postRelay(); else say(view === 'fpv' ? spotter.mark() : `MARQUAGE : DEPUIS LA CAMÉRA DU VTOL (${input.name('view')})`, 3);
      } else if (fire && !link.lost && drone.state === 'flying') {
        const b = drone.drop();
        if (b) bombs.release(b);
        else { report.textContent = 'PLUS DE GRENADES — retour à la base pour réarmer'; report.className = ''; reportT = 2.5; }
      }
      if (ev?.type === 'crash') onCrash(ev);
      if (ev?.type === 'takeoff' && drone.dropper && view !== 'drop') { // rappel : caméra verticale pour viser
        report.textContent = `${input.name('drop')} : caméra de largage (vue vers le sol)`; report.className = ''; reportT = 4;
      }
      if (ev?.type === 'takeoff' && drone.cfg.gun) say(`${input.name('view')} : lunette · molette : zoom · ${input.name('fire')} : tirer`, 5);
      if (ev?.type === 'takeoff' && drone.cfg.kind === 'vtol') say(`${input.name('mode')} : passer en vol rapide · ${input.name('view')} puis molette : caméra zoom · ${input.name('respawn')} : laisser en poste`, 5);
      if (ev?.type === 'takeoff' && drone.type === 'interceptor') say(missions.air.length ? `Volez vers le repère vert, puis ${input.name('guide')} à portée` : 'Aucun drone ennemi en vol pour l\'instant', 4);
      if (ev?.type === 'takeoff' && drone.type === 'relay') say(`${input.name('fire')} : ACTIVER LE RELAIS, à ${RELAY.minAlt} m de haut au moins`, 5);
      const again = act.respawn;
      if (missions.failed && !failShown && deadTime < 0) { // échec drone en vol (temps écoulé, site détruit)
        failShown = true;
        report.textContent = `MISSION ÉCHOUÉE — ${missions.failed} · ${input.name('respawn', true)} : recommencer${canRecover() ? ' · 5 : reprendre le VTOL' : ''}`;
        report.className = 'fail'; reportT = 8;
      } else if (missions.failed && again && deadTime < 0) startMission(missions.active.id, run);
      else if (run && missions.done && again && deadTime < 0) nextInCampaign();
      else if (again && !missions.done && (!crowd || crowd.target) && drone.type === 'vtol' && drone.state === 'flying' && !link.lost && deadTime < 0) postVtol();
    }
    // à la base : choix du drone, réarmement et remise en état des largueurs
    const atBase = onPad();
    if (atBase && TYPE_ORDER[inp.pick]) selectType(TYPE_ORDER[inp.pick]);
    if (atBase && (act.prevDrone || act.nextDrone)) { // type voisin parmi ceux qui restent disponibles
      const list = TYPE_ORDER.filter((t) => t === drone.type || missions.available(t)), n = list.length;
      selectType(list[(list.indexOf(drone.type) + (act.nextDrone ? 1 : n - 1)) % n]);
    }
    if (atBase && !drone.kamikaze && (drone.bombs < drone.cfg.bombs || drone.hp < drone.cfg.hp)) {
      drone.rearm(); drone.repair();
      report.textContent = drone.cfg.bombs ? 'RÉARMÉ — batterie changée' : 'BATTERIE CHANGÉE'; report.className = ''; reportT = 2.5;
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
      const posted = d.dataset.type === 'vtol' && !!post.active, n = posted ? 1 : missions.available(d.dataset.type);
      d.classList.toggle('sel', d.dataset.type === drone.type);
      d.classList.toggle('none', n === 0);
      d.classList.toggle('hidden', missions.limited && !missions.fleet[d.dataset.type]); // type non prévu par la mission
      d.querySelector('i').textContent = `${(BATTERY[d.dataset.type].time * difficulty.battery / 60).toFixed(1).replace('.0', '').replace('.', ',')} min de vol`;
      d.querySelector('em').textContent = posted ? `en poste, ${Math.ceil(post.active.charge * 100)} % : reprendre` : n === Infinity ? '' : n ? `× ${n}` : 'aucun';
    }
    if (deadTime < 0 && drone.state === 'landed') {
      showStatus(atBase ? 'PRÊT AU DÉCOLLAGE' : 'POSÉ', `${input.device === 'pad' ? 'Gaz vers le haut' : input.name('up', true)} : ${drone.cfg.kind === 'wing' ? 'lancer l\'aile' : 'décoller'}`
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
    const fpv = videoView();
    grade.uniforms.interf.value = fpv ? (videoLost ? 1 : Math.min(1, link.noise + hitFlash * 0.7)) : 0;
    grade.uniforms.snow.value = fpv && videoLost ? 1 : 0;
    grade.uniforms.wet.value = fpv && weather.rain && sensor !== 'thermal' ? 1 : 0;

    scope.update(dt);
    updateCamera(dt, inp);
    scope.draw(dt, view === 'fpv' && drone.state === 'flying' && deadTime < 0 && !videoLost, input.name('fire'));
    updateDropAid();
    updateDropOverlay();
    updateIntercept();
    // grenades en chute (elles continuent de tomber même si le drone est perdu)
    for (const b of bombs.update(dt, world, (p, r) => targets.touches(p, r) || !!crowd?.touches(p, r))) onBomb(b);
    for (const b of bullets.update(dt, world, { find: struck, hit: onHit })) onBullet(b);
    reportT -= dt;
    report.classList.toggle('hidden', reportT <= 0);
    effects.update(dt, camera.position, night.on);
    blood.update(dt);
    // l'infanterie tire sur le drone
    const posted = post.active ? [...relays.active, post.active] : relays.active; // drones en poste, que l'ennemi peut viser
    const fireEv = targets.update(dt, drone, camera.position, posted);
    const spotting = view === 'fpv' && spotter.active;
    if (crowd) crowd.update(dt, noises(), camera.position, spotting ? spotter.zoom : 1);
    spotter.update(dt, camera, { post: post.watching, on: view === 'fpv' && deadTime < 0, up: reconUp(), sensor, linked: !link.lost, mark: `${input.name('fire')} : marquer · ${input.name('guide')} : suivre${missions.done || missions.failed ? '' : ` · ${input.name('respawn')} : laisser en poste`}` });
    if (spotter.cut) { spotter.cut = false; if (deadTime < 0 && !missions.done && !missions.failed) say('MARQUAGE COUPÉ — plus de VTOL en vol', 3); }
    updateTag();
    const flying = !!drone.cfg.recon && drone.state === 'flying' && !link.lost;
    recog.update(dt, [...(flying ? [{ pos: drone.pos, cfg: drone.cfg, sensor: videoView() ? sensor : 'day' }] : []), ...(post.watching ? [post.watching] : [])], flying);
    recog.draw(camera, view !== 'base');
    updateBaseMark();
    fireEv.hits += bombard(dt);
    fireEv.hits += missions.update(dt, drone, posted, post.watching).hits; // canons antiaériens des missions
    for (let i = 0; i < fireEv.hits && deadTime < 0; i++) {
      const r = drone.hit();
      if (!r) break;
      hitFlash = 1;
      shake = Math.max(shake, 0.25);
      if (r === 'down') showStatus('DRONE TOUCHÉ', 'Moteurs hors service — le drone tombe', 'dead');
    }
    for (const e of post.update(dt, { battery: difficulty.battery, surface: world.surface, reaches: (p) => link.reaches(p.pos, p.cfg.range * (threat?.radio ?? 1), (q) => missions.jam(q), relays.active) })) onPost(e);
    for (const e of relays.update(dt)) {
      if (e.type === 'down') { missions.leftLost('relay'); missions.events.push('RELAIS ABATTU'); } else effects.explode(e.pos, false, 0.3);
    }
    if (missions.justDone) { missions.justDone = false; say(`MISSION ACCOMPLIE — ${missionSummary()}`, 8, 'win'); }
    hitFlash = Math.max(0, hitFlash - dt * 2.5);
    underFire = fireEv.nearMiss || fireEv.hits ? 1.5 : Math.max(0, underFire - dt);
    updateScenery(dt, spotting ? lookedAt(aimed) : shadowCenter.set(drone.pos.x, drone.ground, drone.pos.z)); // l'ombre portée suit le drone
    replay.sample(dt);
    replayHint -= dt;
    if (replayHint > 0 && replay.ready) { say(`${input.name('replay')} : revoir la frappe`, 4); replayHint = 0; }
    grade.uniforms.time.value += dt;

    hud.update(dt, drone, view, link, targets, missions, SENSORS[sensor], relays.active, recog.contacts, !bigMap.classList.contains('hidden'), spotter.shown, post.active ? [post.active] : []);
    trackCampaign();
    updateMissionPanel(dt);
    if (!map.peaceful) shelling.update(dt, missions.active?.id !== 'arty'); // artillerie : pas de fausse piste, ses départs de coup la trahissent
    sound.listen(view === 'base' ? null : camera);
    sound.update(dt, drone, link, missions.air);
    renderFrame(dt);
  });
}

init().catch((err) => {
  console.error(err);
  document.getElementById('loading').textContent = 'Erreur : ' + err.message;
});
