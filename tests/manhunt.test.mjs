// Règles de la mission « Cible en ville ». Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { PEOPLE, FEAR, PENALTY, ZOOM, apparent, cast, describePerson, fearAfter, fovAt, hearing, readable, score } from '../src/missions/manhunt.js';
import { mulberry32 } from '../src/core/rng.js';

test('distribution : la cible est unique, ses sosies présents, les doublons teintés', () => {
  for (let s = 0; s < 300; s++) {
    const { target, crowd } = cast(mulberry32(s), 22), t = PEOPLE[target];
    assert.equal(crowd.length, 22);
    assert.ok(crowd.every((c) => c.model !== target), 'personne n\'a le modèle de la cible');
    assert.ok(crowd.some((c) => PEOPLE[c.model].look === t.look), 'au moins un sosie');
    assert.equal(new Set(crowd.map((c) => `${c.model}/${c.tint}`)).size, 22, 'pas deux passants identiques');
  }
});

test('deux personnages n\'ont jamais le même signalement', () => {
  assert.equal(new Set(PEOPLE.map(describePerson)).size, PEOPLE.length);
});

test('ouïe : plus de gaz s\'entend de plus loin, vent et pluie couvrent le bruit, le VTOL en poste reste observable', () => {
  assert.ok(hearing('fpv', 1) > hearing('fpv', 0.3));
  assert.ok(hearing('fpv', 0.5, 8) < hearing('fpv', 0.5, 0));
  assert.ok(hearing('fpv', 0.5, 0, 1) < hearing('fpv', 0.5));
  // hors de portée d'oreille, le zoom maximal montre encore les détails
  assert.equal(readable(apparent(hearing('vtol', 0.6) + 40, fovAt(ZOOM.max))), 3);
  assert.equal(readable(apparent(150, fovAt(1))), 0, 'rien de lisible sans zoom');
});

test('peur : monte plus vite de près, se propage, retombe au calme', () => {
  const run = (d, near) => { let f = 0, t = 0; while (f < 1 && t < 30) { f = fearAfter(f, 0.05, d, 85, near); t += 0.05; } return t; };
  assert.ok(run(10) < 1 && run(80) > 2, `${run(10)} s à 10 m, ${run(80)} s à 80 m`);
  assert.ok(run(200, true) < 1.5);
  assert.equal(run(200) >= 30, true);
  assert.ok(fearAfter(0.5, 1, 200, 85) < 0.5);
  assert.ok(FEAR.alert > 0 && FEAR.alert < 1);
});

test('champ de la caméra : ×1 sans zoom, plus étroit ensuite', () => {
  assert.ok(Math.abs(fovAt(1) - ZOOM.base) < 1e-9);
  assert.ok(fovAt(40) < 4 && fovAt(40) > 2);
});

test('bilan : toucher un passant coûte des points sans jamais passer sous zéro', () => {
  assert.equal(score({ time: 100 }).total, 100);
  assert.equal(score({ time: 100, hit: 1 }).total, 100 - PENALTY.bystander);
  assert.equal(score({ time: 100, hit: 9 }).total, 0);
  assert.ok(score({ time: 900, kamikazes: 3, alerted: true }).total < score({ time: 200 }).total);
});
