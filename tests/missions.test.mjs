// Règles des missions. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MISSIONS, fleetFor, fleetSize, fleetText, pickType, usable, relayJam, RELAY, boundProgress, jamming, BUNKER_HP } from '../src/missions/missionRules.js';
import { WEAPONS } from '../src/combat/weapons.js';
import { LEVELS } from '../src/core/difficulty.js';

const def = (id) => MISSIONS.find((m) => m.id === id);

test('chaque mission a un identifiant unique, un ordre et une dotation par type', () => {
  assert.equal(new Set(MISSIONS.map((m) => m.id)).size, MISSIONS.length);
  for (const m of MISSIONS) {
    assert.ok(m.name && m.hint && m.brief, m.id);
    assert.deepEqual(Object.keys(m.fleet), ['fpv', 'mavic', 'bomber', 'wing', 'vtol', 'relay', 'interceptor', 'gunner'], m.id);
    assert.ok(fleetSize(m.fleet) > 0, m.id);
  }
});

test('chaque mission a sa méthode de mise en place dans missions.js', () => {
  const src = readFileSync(new URL('../src/missions/missions.js', import.meta.url), 'utf8');
  for (const m of MISSIONS) assert.match(src, new RegExp(`^  ${m.id}\\(\\) \\{`, 'm'));
});

test('dotation : plus en facile, moins en difficile, aucun type prévu ne disparaît, aucun ne s\'ajoute', () => {
  for (const m of MISSIONS) {
    const [e, n, h] = ['easy', 'normal', 'hard'].map((l) => fleetFor(m, l));
    assert.deepEqual(n, m.fleet);
    for (const t of Object.keys(n)) {
      assert.ok(e[t] >= n[t] && n[t] >= h[t], `${m.id} ${t}`);
      assert.equal(h[t] > 0, n[t] > 0, `${m.id} ${t}`);
    }
    assert.ok(fleetSize(e) > fleetSize(n) && fleetSize(n) > fleetSize(h), m.id);
  }
});

test('à tous les niveaux, un drone armé de plus que d\'objectifs, et de quoi percer le poste de commandement sans se réarmer', () => {
  const objectives = { recon: 1, radar: 1, depot: 3, jammer: 1, blackout: 2, arty: 3, aa: 2, bunker: 1, assault: 3, raid: 3, hunt: 2, swarm: 5, sniper: 1, officer: 1, general: 1 };
  for (const level of Object.keys(LEVELS)) {
    for (const m of MISSIONS) assert.ok(usable(m, fleetFor(m, level)) > objectives[m.id], `${m.id} ${level}`);
    const f = fleetFor(def('bunker'), level);
    assert.ok(f.fpv * WEAPONS.charge.contact + f.wing * WEAPONS.wing.contact + f.bomber * 3 * WEAPONS.rkg.contact > BUNKER_HP, level);
  }
});

test('type préparé : celui demandé, sinon un autre disponible, sinon aucun', () => {
  const f = { fpv: 0, mavic: 0, bomber: 1, wing: 2 };
  assert.equal(pickType(f, 'wing'), 'wing');
  assert.equal(pickType(f, 'fpv'), 'bomber');
  assert.equal(pickType({ fpv: 0, mavic: 0, bomber: 0, wing: 0 }, 'fpv'), null);
});

test('texte de la dotation', () => {
  assert.equal(fleetText({ fpv: 4, mavic: 0, bomber: 1, wing: 2 }), '4 FPV · 1 bombardier · 2 ailes volantes');
});

test("l'assaut avance sans reculer, par bonds, et arrive exactement à l'heure", () => {
  const { limit } = def('assault');
  for (const i of [0, 1, 2]) {
    let last = 0, still = 0;
    for (let t = 0; t < limit; t++) {
      const p = boundProgress(t, limit, i);
      assert.ok(p >= last && p <= 1);
      if (p === last) still++;
      last = p;
    }
    assert.ok(still > limit / 2, 'arrêté plus de la moitié du temps');
    assert.ok(last > 0.9);
    assert.equal(boundProgress(0, limit, i), 0);
    assert.equal(boundProgress(limit, limit, i), 1);
  }
});

test('brouillage : maximal près de la station, nul au loin', () => {
  assert.equal(jamming(0), 0.2);
  assert.ok(jamming(450) > 0 && jamming(450) < 0.2);
  assert.equal(jamming(700), 0);
  assert.equal(jamming(5000), 0);
});

test('sans drone armé, seule la reconnaissance peut continuer', () => {
  const f = { fpv: 0, mavic: 0, bomber: 0, wing: 0, vtol: 1, relay: 1 };
  assert.equal(usable(def('radar'), f), 0);
  assert.equal(usable(def('recon'), f), 2);
});

test('la station lourde coupe la liaison directe, pas celle d\'un relais bien placé', () => {
  const jam = jamming(100, true) + 0.45; // brouillage du front vers 300 m de profondeur
  assert.ok(1 - jam < 0.12, 'liaison directe perdue');
  assert.ok(1 - relayJam(jam, RELAY.radius) > 0.3, 'relais à sa portée utile');
  assert.ok(1 - relayJam(jam, 900) < 0.12, 'relais trop loin');
});
