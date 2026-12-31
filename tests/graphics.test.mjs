// Réglages graphiques. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESETS, OPTIONS, MODES, guessPreset, parseSettings, resolve, cycle, pixelRatio, AutoScale } from '../src/render/graphics.js';

test('chaque niveau donne une valeur permise à chaque option', () => {
  for (const [k, p] of Object.entries(PRESETS)) {
    assert.deepEqual(Object.keys(p).sort(), Object.keys(OPTIONS).sort(), k);
    for (const o in p) assert.ok(OPTIONS[o].choices.some(([v]) => v === p[o]), `${k}.${o}`);
  }
});

test('niveau de départ selon la carte', () => {
  for (const [name, level] of [
    ['Google SwiftShader', 'low'], ['llvmpipe (LLVM 17)', 'low'], ['ANGLE (Intel, Intel(R) UHD Graphics 620)', 'low'],
    ['ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (RPL-P), OpenGL ES 3.2)', 'low'],
    ['ANGLE (AMD, AMD Radeon(TM) Graphics)', 'medium'], ['AMD Radeon Vega 8 Graphics', 'medium'], ['NVIDIA GeForce MX350', 'medium'],
    ['Apple M2', 'medium'], ['', 'medium'], [undefined, 'medium'],
    ['NVIDIA GeForce GTX 980, or similar', 'high'], ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', 'high'], ['AMD Radeon RX 6600', 'high'],
    ['Intel(R) Arc(TM) A770 Graphics', 'high'], ['Intel(R) Arc(TM) Graphics', 'medium'],
    ['NVIDIA GeForce RTX 4080', 'ultra'], ['NVIDIA GeForce RTX 3070 Ti', 'ultra'], ['AMD Radeon RX 7900 XT', 'ultra'],
  ]) assert.equal(guessPreset(name), level, name);
});

test('réglages mémorisés absents, abîmés ou inconnus : Auto', () => {
  for (const v of [null, '', '{', 'null', '3', '{"mode":"toString"}', '{"mode":"custom"}', '{"mode":"custom","options":3}']) {
    assert.equal(parseSettings(v).mode, 'auto', v);
  }
  assert.equal(parseSettings('{"mode":"high"}').mode, 'high');
});

test('personnalisé : une valeur interdite est remplacée par celle du niveau Moyen', () => {
  const s = parseSettings('{"mode":"custom","options":{"shadows":3,"grass":99}}');
  assert.equal(resolve(s, 'low').shadows, 3);
  assert.equal(resolve(s, 'low').grass, PRESETS.medium.grass);
});

test('changer une option part du niveau courant et passe en personnalisé', () => {
  const s = cycle({ mode: 'auto' }, 'high', 'bloom');
  assert.equal(s.mode, 'custom');
  assert.deepEqual(s.options, { ...PRESETS.high, bloom: 0 });
  assert.equal(cycle(s, 'high', 'bloom').options.bloom, 1); // revient au début de la liste
});

const run = (a, seconds, fps) => { for (let i = 0; i < seconds * fps(a.scale); i++) a.update(1 / fps(a.scale)); };

test('trop lent : la résolution baisse jusqu\'à retrouver la fluidité', () => {
  const a = new AutoScale();
  run(a, 60, (s) => 30 / (s * s));
  assert.ok(a.scale < 1 && 30 / a.scale ** 2 >= 45);
});

test('jamais sous 60 %', () => {
  const a = new AutoScale();
  run(a, 60, (s) => 10 / (s * s));
  assert.equal(a.scale, 0.6);
});

test('limité par le processeur : la résolution est rendue', () => {
  const a = new AutoScale();
  run(a, 60, () => 30);
  assert.equal(a.scale, 1);
});

test('la résolution remonte quand la charge retombe, avec des tentatives de plus en plus rares', () => {
  const a = new AutoScale();
  run(a, 20, (s) => 30 / (s * s));
  run(a, 200, () => 60);
  assert.equal(a.scale, 1);
  const b = new AutoScale();
  let changes = 0, last = 1;
  const fps = (s) => (s > 0.9 ? 35 : 60); // fluide juste en dessous de 90 %
  for (let i = 0; i < 20000; i++) { b.update(1 / fps(b.scale)); if (b.scale !== last) { changes++; last = b.scale; } }
  assert.ok(changes <= 7, `${changes} changements`);
});

test('une longue pause (onglet caché) ne compte pas', () => {
  const a = new AutoScale();
  for (let i = 0; i < 50; i++) a.update(3);
  assert.equal(a.scale, 1);
});

test('chaque mode a un bouton dans le menu', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.deepEqual([...html.matchAll(/data-gfx="(\w+)"/g)].map((m) => m[1]), Object.keys(MODES).filter((k) => k !== 'custom'));
});

test('effets d\'Ultra : absents des autres niveaux et des anciens réglages personnalisés', () => {
  const old = parseSettings('{"mode":"custom","options":{"scale":2,"msaa":4,"shadows":3,"ao":2,"detail":2,"grass":3,"water":3,"bloom":1}}');
  for (const o of [PRESETS.low, PRESETS.medium, PRESETS.high, old.options]) {
    assert.deepEqual([o.air, o.soft, o.clouds, o.blades, o.smoke, o.ss], [0, 0, 0, 0, 0, 1]);
  }
  assert.deepEqual([PRESETS.ultra.air, PRESETS.ultra.soft, PRESETS.ultra.clouds, PRESETS.ultra.blades, PRESETS.ultra.smoke, PRESETS.ultra.ss], [1, 1, 1, 1, 1, 1.5]);
});

test('finesse de l\'image : suréchantillonnée en Ultra seulement, plafonnée, jamais sous la normale', () => {
  for (const screen of [1, 1.25, 2, 3]) {
    for (const k of ['low', 'medium', 'high']) assert.equal(pixelRatio(PRESETS[k], screen), Math.min(screen, PRESETS[k].scale));
  }
  assert.equal(pixelRatio(PRESETS.ultra, 1), 1.5);
  assert.equal(pixelRatio(PRESETS.ultra, 1.5), 2);
  assert.equal(pixelRatio(PRESETS.ultra, 2), 2);
  assert.equal(pixelRatio(PRESETS.ultra, 1, 1 / 1.5), 1);
  assert.equal(pixelRatio(PRESETS.ultra, 1, 0.1), 1);
});

test('suréchantillonnage : baisse sous 55 i/s, pas à 60', () => {
  const at = (fps) => { const a = new AutoScale({ slow: 55, min: 1 / 1.5 }); run(a, 30, () => fps); return a; };
  assert.equal(at(60).scale, 1);
  const a = new AutoScale({ slow: 55, min: 1 / 1.5 });
  run(a, 60, (s) => 28 / (s * s));
  assert.equal(a.scale, 1 / 1.5);
});
