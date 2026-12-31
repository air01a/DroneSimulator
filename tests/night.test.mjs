// Règles de la nuit et des capteurs. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { night, setNight, enemySight, spotSight, sensorsFor, nextSensor, pickSensor, cooled } from '../src/world/night.js';

test('la nuit, les ennemis voient deux fois moins loin', () => {
  setNight(false); assert.equal(enemySight(), 1);
  setNight(true); assert.equal(night.on, true); assert.equal(enemySight(), 0.5);
});

test('repérage des objectifs : réduit la nuit, sauf avec la thermique', () => {
  setNight(false); assert.equal(spotSight('day'), 1);
  setNight(true); assert.equal(spotSight('day'), 0.5); assert.equal(spotSight('ir'), 0.5); assert.equal(spotSight('thermal'), 1);
});

test('la thermique est réservée au Mavic, au bombardier et au VTOL', () => {
  for (const k of ['mavic', 'bomber', 'vtol', 'gunner']) assert.deepEqual(sensorsFor(k), ['day', 'ir', 'thermal']);
  for (const k of ['fpv', 'wing', 'relay']) assert.deepEqual(sensorsFor(k), ['day', 'ir']);
});

test('T passe au capteur suivant et boucle', () => {
  assert.equal(nextSensor('day', 'mavic'), 'ir');
  assert.equal(nextSensor('ir', 'mavic'), 'thermal');
  assert.equal(nextSensor('thermal', 'mavic'), 'day');
  assert.equal(nextSensor('ir', 'fpv'), 'day');
});

test('changer pour un drone sans thermique : IR la nuit, caméra de jour sinon', () => {
  setNight(true); assert.equal(pickSensor('thermal', 'fpv'), 'ir');
  setNight(false); assert.equal(pickSensor('thermal', 'fpv'), 'day');
  assert.equal(pickSensor('thermal', 'bomber'), 'thermal');
});

test('refroidissement : part du chaud, tend vers le froid sans le dépasser', () => {
  assert.equal(cooled(1, 0.1, 0, 60), 1);
  assert.ok(cooled(1, 0.1, 60, 60) < 0.5);
  assert.ok(cooled(1, 0.1, 6000, 60) >= 0.1);
});
