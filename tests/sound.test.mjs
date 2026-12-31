// Sons : fichiers, point d'écoute et propagation. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { heard, panOf, ENGINES, ENEMY_ENGINES, engineRate, playRate, doppler } from '../src/audio/soundRules.js';
import { Sound } from '../src/audio/sound.js';
import { MISSIONS } from '../src/missions/missionRules.js';

const asked = [];
globalThis.fetch = async (url) => { asked.push(url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }; };
const newSound = () => new Sound({ pad: { x: 10, y: 2, z: 20 }, yaw: 0 });

test('chaque son demandé par le jeu existe', () => {
  newSound();
  for (const e of [...Object.values(ENGINES), ...Object.values(ENEMY_ENGINES)]) assert.ok(asked.includes(`assets/sounds/drone_${e.loop}.ogg`), e.loop);
  for (const url of asked) assert.ok(existsSync(new URL(`../${url}`, import.meta.url)), url);
});

test('point d\'écoute : la caméra en vue drone, le poste du pilote sinon', () => {
  const s = newSound(), h = Math.SQRT1_2;
  s.listen({ position: { x: 500, y: 60, z: -300 }, quaternion: { x: 0, y: h, z: 0, w: h } }); // tournée vers l'ouest
  assert.equal(s.ear.x, 500);
  assert.ok(Math.abs(s.ear.yaw - Math.PI / 2) < 1e-9);
  s.listen({ position: { x: 0, y: 0, z: 0 }, quaternion: { x: -h, y: 0, z: 0, w: h } }); // regard à la verticale vers le bas
  assert.ok(Math.abs(s.ear.yaw) < 1e-9);
  s.listen(null);
  assert.deepEqual(s.ear, { x: 10, y: 2, z: 20, yaw: 0 });
});

test('avec la distance : plus tard, moins fort, moins d\'aigus', () => {
  assert.ok(Math.abs(heard(686).delay - 2) < 1e-9);
  for (const [a, b] of [[0, 50], [50, 300], [300, 900]]) {
    assert.ok(heard(a).gain > heard(b).gain && heard(a).cutoff > heard(b).cutoff);
  }
});

test('direction : est à droite, ouest à gauche quand le pilote regarde au nord', () => {
  assert.ok(panOf(100, 0) > 0.8 && panOf(-100, 0) < -0.8);
  assert.ok(Math.abs(panOf(0, -100)) < 1e-9);
  assert.ok(Math.abs(panOf(-100, 0, Math.PI / 2)) < 1e-9); // tourné vers l'ouest
});

test('un moteur par type de drone ; muet une fois détruit ; plus aigu avec les gaz', () => {
  assert.deepEqual(Object.keys(ENGINES), Object.keys(MISSIONS[0].fleet));
  assert.equal(engineRate({ state: 'destroyed', throttle: 1 }), 0);
  assert.equal(engineRate({ state: 'flying', throttle: 0.5, hover: 0.5 }), 1);
  assert.ok(engineRate({ state: 'flying', throttle: 0.9, hover: 0.5 }) > 1);
});

test('Doppler : plus aigu à l\'approche, plus grave en s\'éloignant', () => {
  const ear = { x: 0, y: 0, z: 0 }, p = { x: 0, y: 0, z: -500 };
  assert.ok(doppler(p, { x: 0, y: 0, z: 36 }, ear) > 1.1);
  assert.ok(doppler(p, { x: 0, y: 0, z: -36 }, ear) < 0.91);
  assert.equal(doppler(p, { x: 36, y: 0, z: 0 }, ear), 1);
});

test('le régime change la hauteur du moteur, sans l\'écraser au ralenti', () => {
  assert.equal(playRate(1), 1);
  assert.ok(playRate(0.35) > 0.45 && playRate(0.35) < playRate(1) && playRate(1) < playRate(1.8));
});
