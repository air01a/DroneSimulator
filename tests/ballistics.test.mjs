// Balles du drone tireur. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { BULLET, GUN, MARKS, fly, recoil, shotAt, sway } from '../src/combat/ballistics.js';
import { MISSIONS, SPECIAL, fleetFor, usable } from '../src/missions/missionRules.js';
import { load, newCampaign } from '../src/missions/campaign.js';
import { hearing } from '../src/missions/manhunt.js';

test('chute : visible à 100 m, et elle s\'accélère avec la distance', () => {
  const [a, b, c, d] = MARKS.map((m) => shotAt(m).drop);
  assert.ok(b > 0.55 && b < 0.75, `${b} m à 100 m`);
  assert.ok(a < b && b < c && c < d && d > 4 * b);
  assert.ok(shotAt(100).time > 0.33 && shotAt(100).time < 0.4);
});

test('vent de travers : déporte la balle dans son sens, plus par vent fort, jamais par temps calme', () => {
  const drift = (x) => shotAt(100, { x, y: 0, z: 0 }).drift;
  assert.equal(drift(0), 0);
  assert.ok(drift(2) > 0 && drift(5.5) > 2 * drift(2) && drift(-2) < 0);
  assert.ok(drift(5.5) > 0.15, `${drift(5.5)} m : assez pour manquer une personne visée au bord`);
});

test('la balle ralentit sans jamais repartir en arrière', () => {
  const p = { x: 0, y: 0, z: 0 }, v = { x: 0, y: 0, z: -BULLET.speed };
  let last = BULLET.speed;
  for (let i = 0; i < 400; i++) { fly(p, v, { x: 0, y: 0, z: 0 }, 1 / 400); assert.ok(-v.z > 0 && -v.z < last); last = -v.z; }
});

test('visée : en stationnaire, l\'oscillation reste plus petite qu\'une personne à 100 m, pas en déplacement', () => {
  const worst = (o) => { let m = 0; for (let t = 0; t < 60; t += 0.02) m = Math.max(m, ...sway(t, o).map(Math.abs)); return m * 100; };
  assert.ok(worst({ speed: 0.1 }) < 0.22, `${worst({ speed: 0.1 })} m`);
  assert.ok(worst({ speed: 5 }) > 0.4);
  assert.ok(worst({ speed: 500 }) < 2.1, 'bornée');
});

test('recul d\'environ 1 m/s, et on tire hors de portée d\'oreille', () => {
  assert.ok(Math.abs(recoil(2.6) - 0.92) < 0.01);
  assert.ok(hearing('gunner', 0.5) < GUN.near, 'le coup de feu porte plus loin que les hélices');
});

test('dotation : le tireur suffit contre une personne, pas pour détruire un objectif', () => {
  const only = (def) => ({ ...Object.fromEntries(Object.keys(def.fleet).map((t) => [t, 0])), gunner: 1 });
  assert.equal(usable(SPECIAL[0], only(SPECIAL[0])), 1);
  for (const m of MISSIONS.filter((d) => !d.recon && !d.person)) assert.equal(usable(m, only(m)), 0, m.id);
  for (const m of MISSIONS.filter((d) => d.person)) assert.equal(usable(m, only(m)), 1, m.id);
  for (const level of ['easy', 'normal', 'hard']) assert.ok(fleetFor(SPECIAL[0], level).gunner >= 1);
});

test('campagne enregistrée avant le tireur : reprise, avec zéro tireur', () => {
  const c = newCampaign('normal');
  c.credits = 17; delete c.reserve.gunner;
  globalThis.localStorage = { getItem: () => JSON.stringify(c), setItem() {} };
  try {
    const back = load();
    assert.equal(back?.credits, 17);
    assert.equal(back.reserve.gunner, 0);
    c.reserve.fpv = 'x';
    assert.equal(load(), null, 'une réserve abîmée reste refusée');
  } finally { delete globalThis.localStorage; }
});
