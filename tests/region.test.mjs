// Région : décor et habitants. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { REGIONS, region, regionKey } from '../src/world/region.js';
import { PEOPLE_OF } from '../src/missions/people.js';
import { describePerson } from '../src/missions/manhunt.js';
import { SIGNS } from '../src/town/desertTown.js';
import { BUILDINGS } from '../src/town/townPlan.js';

const root = new URL('../', import.meta.url);

test('Occident par défaut, et pour toute valeur inconnue', () => {
  assert.equal(region.key, 'west');
  for (const v of [null, '', 'lune', 'toString']) assert.equal(regionKey(v), 'west');
  assert.equal(regionKey('mideast'), 'mideast');
});

test('Occident : aucun réglage ne modifie le décor d\'origine', () => {
  const r = REGIONS.west;
  assert.deepEqual([r.colors, r.fields, r.grass, r.lush, r.trees, r.flora, r.sun, r.dust, r.fog, r.arid], [{}, null, 1, true, 1, null, [1, 1, 1], [1, 1, 1], 1, false]);
});

test('chaque région a un bouton, six textures de sol présentes, sept cultures', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  assert.deepEqual([...html.matchAll(/data-region="(\w+)"/g)].map((m) => m[1]), Object.keys(REGIONS));
  for (const r of Object.values(REGIONS)) {
    assert.equal(r.ground.length, 6);
    for (const n of r.ground) for (const k of ['diff', 'nor']) assert.ok(existsSync(new URL(`assets/textures/${n}_${k}.jpg`, root)), n);
    assert.ok(!r.fields || r.fields.length === 7);
  }
});

test('habitants : mêmes modèles et mêmes groupes de sosies, signalements tous différents', () => {
  const { west, mideast } = PEOPLE_OF;
  assert.deepEqual(mideast.map((p) => [p.f, p.look]), west.map((p) => [p.f, p.look]));
  for (const list of [west, mideast]) assert.equal(new Set(list.map(describePerson)).size, list.length);
  assert.ok(west.every((p) => !p.wear));
  assert.ok(mideast.some((p) => !p.wear), 'certains gardent une tenue moderne');
});

test('Moyen-Orient : aucune coiffe ne désigne à elle seule un groupe de sosies', () => {
  const heads = (look) => PEOPLE_OF.mideast.filter((p) => p.look === look && p.wear).length;
  assert.ok(['costume', 'jupe', 'ouvert', 'pull', 'tailleur'].every((l) => heads(l) > 0));
});

test('chaque enseigne du bourg a sa traduction', () => {
  for (const b of BUILDINGS) if (b.name) assert.ok(SIGNS[b.name], b.name);
});
