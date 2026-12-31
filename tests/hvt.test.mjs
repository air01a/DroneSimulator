// Règles des cibles désignées. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { GENERAL, OFFICER, SNIPER, bearing, nearestRide, sniperHit } from '../src/missions/hvtRules.js';
import { LEVELS } from '../src/core/difficulty.js';
import { hearing } from '../src/missions/manhunt.js';
import { ORDER, LENGTH, newCampaign } from '../src/missions/campaign.js';

test("tireur d'élite : redoutable sur un drone immobile, presque inoffensif sur un drone rapide", () => {
  for (const { spread } of Object.values(LEVELS)) {
    assert.ok(sniperHit(150, 0, 0.2, spread) > 3 * sniperHit(150, 12, 0.2, spread));
    assert.ok(sniperHit(150, 0, 0.2, spread) > sniperHit(400, 0, 0.2, spread));
  }
  assert.ok(sniperHit(200, 0, 0.2, LEVELS.normal.spread) > 0.5);
  assert.ok(sniperHit(200, 15, 0.2, LEVELS.normal.spread) < 0.05);
});

test("officier : il n'entend pas le VTOL à sa distance d'identification, mais un FPV avant l'impact", () => {
  assert.ok(hearing('vtol', 0.5) * OFFICER.ear < 110);
  assert.ok(hearing('fpv', 1) * OFFICER.ear > 7.5);
});

test('général : il rejoint le blindé en état de rouler le plus proche', () => {
  const cars = [{ x: 5, z: 0, mobile: false }, { x: 30, z: 0, mobile: true }, { x: 0, z: 20, mobile: true }];
  assert.equal(nearestRide({ x: 0, z: 0 }, cars), cars[2]);
  assert.equal(nearestRide({ x: 0, z: 0 }, cars.slice(0, 1)), null);
  assert.ok(GENERAL.hurry > 1);
});

test('direction du tir : nord vers -z, est vers +x', () => {
  assert.equal(bearing(0, -10), 'AU NORD');
  assert.equal(bearing(10, 0), "À L'EST");
  assert.equal(bearing(0, 10), 'AU SUD');
  assert.equal(bearing(-10, 10), 'AU SUD-OUEST');
});

test('campagne : douze missions tirées parmi quinze, dans l\'ordre, toutes finissent par sortir', () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const { queue } = newCampaign('normal');
    assert.equal(queue.length, 12);
    assert.ok(queue.length >= LENGTH);
    assert.equal(queue[0], 'recon');
    assert.deepEqual(queue.slice(-2), ['swarm', 'assault']);
    assert.deepEqual(queue, ORDER.filter((m) => queue.includes(m)));
    queue.forEach((m) => seen.add(m));
  }
  assert.equal(seen.size, ORDER.length);
});
