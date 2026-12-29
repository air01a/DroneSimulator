// Sons : échantillons et propagation. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { blastNear, blastFar, rifle, cannon, hiss, heard, panOf, ENGINES, engineRate, doppler } from '../src/soundSynth.js';
import { MISSIONS } from '../src/missionRules.js';

const RATE = 24000;
const rms = (a, from, to) => Math.sqrt(a.slice(from * RATE, to * RATE).reduce((s, v) => s + v * v, 0) / ((to - from) * RATE));

test('échantillons valides, sans saturation, qui s\'éteignent sans clic', () => {
  for (const make of [blastNear, blastFar, rifle, cannon]) {
    const a = make(RATE), end = a.length / RATE;
    assert.ok(a.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.91), make.name);
    assert.ok(rms(a, end * 0.9, end) < 0.1 * rms(a, 0, end * 0.2), make.name);
    assert.ok(Math.abs(a[a.length - 1]) < 0.001, make.name);
  }
});

test('le bruit en boucle se raccorde sans saut', () => {
  const a = hiss(RATE, 2, 320);
  assert.ok(Math.abs(a[0] - a[a.length - 1]) < 0.1);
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
