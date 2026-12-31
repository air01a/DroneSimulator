// Règles de la batterie. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { BATTERY, CRITICAL, hoverDrain, hoverLeft, rotorDrain, wingDrain, batteryAlert } from '../src/drones/battery.js';
import { LEVELS } from '../src/core/difficulty.js';
import { MISSIONS } from '../src/missions/missionRules.js';

test('chaque type de drone a une batterie', () => {
  assert.deepEqual(Object.keys(BATTERY), Object.keys(MISSIONS[0].fleet));
});

test('même en difficile, un aller-retour de 900 m laisse au moins un quart de la batterie', () => {
  for (const [type, b] of Object.entries(BATTERY)) {
    if (type === 'relay') continue; // reste en poste
    const trip = (1800 / b.pace) * 1.2; // 20 % de consommation en plus en déplacement
    assert.ok(trip < 0.75 * b.time * LEVELS.hard.battery, type);
  }
});

test('la consommation suit l\'effort, sans exploser', () => {
  assert.equal(rotorDrain(1), 1);
  assert.ok(rotorDrain(1.3) > 1 && rotorDrain(4) <= 1.75);
  assert.equal(wingDrain(1), 1);
  assert.ok(wingDrain(0.5) < 0.7);
});

test('alertes : retour conseillé selon la distance, sauf pour un kamikaze, puis faible, critique, vide', () => {
  assert.equal(batteryAlert('mavic', 1, 900, false), 0);
  assert.equal(batteryAlert('mavic', 0.25, 50, false), 0);
  assert.equal(batteryAlert('mavic', 0.25, 900, false), 1);
  assert.equal(batteryAlert('fpv', 0.25, 900, true), 0);
  assert.equal(batteryAlert('fpv', 0.2, 0, true), 2);
  assert.equal(batteryAlert('fpv', 0.1, 0, true), 3);
  assert.equal(batteryAlert('fpv', 0, 0, true), 4);
});

test('drone en poste : une seule alerte à 10 %, puis batterie vide, après l\'autonomie annoncée', () => {
  for (const { battery } of Object.values(LEVELS)) {
    const events = [], total = BATTERY.vtol.time * battery;
    let charge = 1, t = 0;
    while (charge > 0) {
      const r = hoverDrain('vtol', charge, 0.05, battery);
      charge = r.charge; t += 0.05;
      if (r.event) events.push([r.event, t]);
    }
    assert.deepEqual(events.map(([e]) => e), ['low', 'empty']);
    assert.ok(Math.abs(events[0][1] - total * 0.9) < 1 && Math.abs(events[1][1] - total) < 1);
    assert.equal(hoverDrain('vtol', 0, 1, battery).event, null);
    // l'alerte laisse de quoi rentrer de 500 m sur les rotors, de 1 km en vol rapide (36 m/s, transitions comprises)
    const left = hoverLeft('vtol', CRITICAL, battery);
    assert.ok(left > 500 / BATTERY.vtol.pace && left > 1000 / 30 + 10);
  }
});
