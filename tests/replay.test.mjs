// Déroulement du replay. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { AFTER, BEFORE, around, speedAt } from '../src/ui/replayTime.js';

test('ralenti autour de l\'impact, durée totale raisonnable, jamais arrêté', () => {
  assert.equal(speedAt(-2), 1);
  assert.equal(speedAt(0), 0.2);
  let t = -BEFORE, real = 0;
  while (t < AFTER && real < 60) { assert.ok(speedAt(t) >= 0.2 && speedAt(t) <= 1); t += speedAt(t) / 60; real += 1 / 60; }
  assert.ok(real > 6 && real < 13, `${real.toFixed(1)} s`);
});

test('trajectoire : encadrement et interpolation, bornes comprises', () => {
  const l = [{ t: 0 }, { t: 1 }, { t: 3 }];
  assert.deepEqual(around(l, 2), { a: l[1], b: l[2], u: 0.5 });
  assert.equal(around(l, -5).a, l[0]); assert.equal(around(l, -5).u, 1);
  assert.equal(around(l, 9).b, l[2]); assert.equal(around(l, 9).u, 1);
  assert.equal(around([], 1), null);
  assert.equal(around([{ t: 1 }, { t: 1 }], 1).u, 1); // deux enregistrements au même instant
});
