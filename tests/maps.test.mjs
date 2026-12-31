// Terrains disponibles. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAPS, map, mapKey } from '../src/world/maps.js';

test('quatre terrains, la Vallée par défaut', () => {
  assert.deepEqual(Object.keys(MAPS), ['valley', 'forest', 'steppe', 'city']);
  assert.equal(map.key, 'valley');
});

test('valeur mémorisée absente ou inconnue : Vallée', () => {
  for (const v of [null, '', 'lune', 'toString']) assert.equal(mapKey(v), 'valley');
  assert.equal(mapKey('steppe'), 'steppe');
});

test('chaque terrain a un bouton dans le menu', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-map="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(keys, Object.keys(MAPS));
});

test('chaque terrain a au moins un village, une route et une culture', () => {
  for (const m of Object.values(MAPS)) {
    assert.ok(m.villages.length && m.roads.length && m.fields.length, m.name);
    assert.ok(m.fields.every((f) => f >= 0 && f < 7), m.name);
  }
});
