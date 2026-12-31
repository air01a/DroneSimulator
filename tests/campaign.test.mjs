// Règles de la campagne. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ORDER, LENGTH, COSTS, MAX, WIN, PAR, THREATS, newCampaign, offers, launchFleet, reward, buy, win, bonus, upgrade, threatOn, skyFor } from '../src/missions/campaign.js';
import { MISSIONS, fleetFor, usable } from '../src/missions/missionRules.js';
import { difficulty, setDifficulty, setTension, LEVELS } from '../src/core/difficulty.js';

const OK = { time: 60, lost: 0 };

test('chaque mission a sa conséquence, sa prime, et sa place dans la campagne', () => {
  const ids = MISSIONS.map((m) => m.id).sort();
  for (const list of [ORDER, Object.keys(THREATS), Object.keys(PAR)]) assert.deepEqual([...list].sort(), ids);
  assert.deepEqual(Object.keys(COSTS), Object.keys(MISSIONS[0].fleet));
});

test('réserve vide : chaque mission reste jouable, à tous les niveaux', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const c = newCampaign(level);
    for (const t of Object.keys(c.reserve)) c.reserve[t] = 0;
    for (const m of MISSIONS) {
      assert.deepEqual(launchFleet(c, m.id), fleetFor(m, 'hard'));
      assert.ok(usable(m, launchFleet(c, m.id)) > 0);
    }
  }
});

test('toute la réserve est engagée, et le complément ne s\'y ajoute pas', () => {
  const c = newCampaign('normal');
  c.reserve.fpv = 9;
  assert.equal(launchFleet(c, 'recon').fpv, 9);
  c.reserve = launchFleet(c, 'recon');
  assert.deepEqual(launchFleet(c, 'recon'), c.reserve); // relancer ne rapporte rien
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

test('les 512 parcours : deux choix par étape, jamais deux fois la même mission, toutes accessibles', () => {
  const seen = new Set();
  for (let path = 0; path < 2 ** LENGTH; path++) {
    const c = newCampaign('normal'), done = [];
    for (let i = 0; i < LENGTH; i++) {
      const o = offers(c).map((m) => m.id);
      assert.equal(o.length, 2); assert.notEqual(o[0], o[1]);
      assert.equal(o.includes('swarm') && o.includes('assault'), i === LENGTH - 1);
      const id = o[(path >> i) & 1], other = o[1 - ((path >> i) & 1)];
      assert.ok(!done.includes(id)); done.push(id); seen.add(id);
      win(c, id, OK);
      if (i < LENGTH - 1) {
        assert.equal(c.threat, other);
        assert.ok(!offers(c).some((m) => m.id === other), 'la mission laissée ne revient pas tout de suite');
      }
    }
    assert.deepEqual(offers(c), []);
    assert.equal(c.threat, null);
    assert.ok(Object.values(c.reserve).every((n) => n >= 0 && n <= MAX));
  }
  assert.equal(seen.size, ORDER.length);
});

test('laisser l\'artillerie coûte un drone et met la base sous le feu', () => {
  const c = newCampaign('normal');
  c.queue = ['depot', 'arty', 'recon', 'radar', ...ORDER.slice(5)];
  const lost = c.lost, r = win(c, 'depot', OK);
  assert.equal(c.lost, lost + 1);
  assert.equal(Object.values(r.gone).reduce((a, b) => a + b), 1);
  assert.ok(r.threat.shells);
  c.threat = 'depot';
  assert.equal(threatOn(c, 'hunt'), null); // pas de garnison en l'air
  assert.ok(threatOn(c, 'radar').guards);
});

test('prime : rapidité et drones épargnés', () => {
  assert.deepEqual(bonus('radar', { time: 100, lost: 1 }), { speed: 10, spared: 10, total: 20 });
  assert.deepEqual(bonus('radar', { time: 200, lost: 3 }), { speed: 5, spared: 4, total: 9 });
  assert.equal(bonus('radar', { time: 999, lost: 9 }).total, 0);
  const c = newCampaign('hard');
  win(c, 'recon', { time: 999, lost: 9 });
  assert.equal(c.credits, WIN.campaign);
});

test('prévisions : une météo différente par mission proposée', () => {
  const c = newCampaign('normal'), [a, b] = offers(c);
  assert.ok(skyFor(c, a.id)); assert.notEqual(skyFor(c, a.id), skyFor(c, b.id));
});

test('anciennes sauvegardes : reprises à une étape équivalente, jouables jusqu\'au bout', () => {
  for (let step = 0; step <= 12; step++) {
    const { queue, threat, sky, ...old } = newCampaign('normal');
    const c = upgrade({ ...old, step, credits: 33 });
    assert.equal(c.credits, 33);
    if (step === 12) { assert.deepEqual(offers(c), []); continue; }
    assert.ok(offers(c).length);
    for (let i = 0; offers(c).length; i++) { assert.ok(i < LENGTH); win(c, offers(c)[0].id, OK); }
    assert.equal(c.step, LENGTH);
  }
});

test('la tension s\'ajoute à la difficulté, sans s\'accumuler, et disparaît', () => {
  setDifficulty('normal');
  setTension({ spread: 0.8 }); setTension({ spread: 0.8 });
  assert.equal(difficulty.spread, LEVELS.normal.spread * 0.8);
  setDifficulty('hard');
  assert.equal(difficulty.spread, 0.8);
  setTension(null);
  assert.equal(difficulty.spread, 1);
  setDifficulty('normal');
});
