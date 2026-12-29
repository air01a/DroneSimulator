// Règles de la campagne. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ORDER, COSTS, MAX, WIN, newCampaign, current, launchFleet, reward, buy, win } from '../src/campaign.js';
import { MISSIONS, fleetFor, usable } from '../src/missionRules.js';

test('la campagne passe une fois par chaque mission', () => {
  assert.deepEqual([...ORDER].sort(), MISSIONS.map((m) => m.id).sort());
  assert.deepEqual(Object.keys(COSTS), Object.keys(MISSIONS[0].fleet));
});

test('réserve vide : chaque mission reste jouable, à tous les niveaux', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const c = newCampaign(level);
    for (const t of Object.keys(c.reserve)) c.reserve[t] = 0;
    for (c.step = 0; c.step < ORDER.length; c.step++) {
      const f = launchFleet(c);
      assert.deepEqual(f, fleetFor(current(c), 'hard'));
      assert.ok(usable(current(c), f) > 0);
    }
  }
});

test('toute la réserve est engagée, et le complément ne s\'y ajoute pas', () => {
  const c = newCampaign('normal');
  c.reserve.fpv = 9;
  assert.equal(launchFleet(c).fpv, 9);
  c.reserve = launchFleet(c);
  assert.deepEqual(launchFleet(c), c.reserve); // relancer ne rapporte rien
});

test('crédits et achats', () => {
  assert.equal(reward({ vehicles: ['tank', 'truck'], soldiers: 3, objectives: 1 }), 22);
  const c = newCampaign('normal'), n = c.reserve.fpv;
  assert.equal(buy(c, 'fpv'), false);
  c.credits = COSTS.fpv;
  assert.equal(buy(c, 'fpv'), true);
  assert.equal(c.reserve.fpv, n + 1);
  assert.equal(c.credits, 0);
  c.credits = 100; c.reserve.fpv = MAX;
  assert.equal(buy(c, 'fpv'), false);
});

test('douze victoires terminent la campagne', () => {
  const c = newCampaign('hard');
  for (let i = 0; i < 12; i++) { assert.ok(current(c)); win(c); }
  assert.equal(current(c), null);
  assert.equal(c.credits, 12 * WIN.campaign);
  assert.ok(Object.values(c.reserve).every((n) => n <= MAX));
});
