// Lumière et atmosphère du niveau Ultra. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD_MAX, MIST_MAX, airFor } from '../src/render/atmosphereRules.js';
import { WEATHERS } from '../src/world/weather.js';

test('chaque météo a ses réglages, dans les limites d\'équité', () => {
  assert.ok(MIST_MAX <= 0.1 && CLOUD_MAX <= 0.7);
  const seen = new Set();
  for (const k in WEATHERS) {
    const a = airFor(k, false);
    seen.add(a);
    assert.ok(a.cloud >= 0 && a.cloud <= CLOUD_MAX, k);
    assert.ok(a.sunSize > 0 && a.mist >= 0 && a.rays >= 0, k);
  }
  assert.equal(seen.size, Object.keys(WEATHERS).length);
});

test('ni nuages ni rayons sous la pluie, dans le brouillard et la nuit', () => {
  for (const a of [airFor('rain', false), airFor('fog', false), ...Object.keys(WEATHERS).map((k) => airFor(k, true))]) {
    assert.equal(a.cloud, 0);
    assert.equal(a.rays, 0);
  }
  assert.ok(airFor('clear', false).rays > 0); // la nuit ne modifie pas les réglages du jour
});
