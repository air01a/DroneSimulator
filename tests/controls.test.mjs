// Commandes configurables. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, AXES, defaults, setKey, clearKey, setButton, setAxis, cycleTuning, parseControls, keyName, buttonName, reserved } from '../src/core/controls.js';

test('par défaut : aucune touche ni bouton en double, aucune touche réservée', () => {
  const b = defaults(), keys = Object.values(b.keys).flat(), pads = Object.values(b.pad).filter((v) => v !== null);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(new Set(pads).size, pads.length);
  assert.ok(keys.every((k) => !reserved(k)));
  assert.deepEqual(parseControls(JSON.stringify(b)), b);
});

test('une touche déjà prise change d\'action, sans modifier l\'original', () => {
  const b = defaults(), r = setKey(b, 'view', 0, 'KeyM');
  assert.equal(r.from, 'mode');
  assert.deepEqual(r.bindings.keys.view, ['KeyM']);
  assert.deepEqual(r.bindings.keys.mode, []);
  assert.deepEqual(b, defaults());
});

test('emplacements : ajout, remplacement, touche déjà sur l\'autre emplacement', () => {
  let b = setKey(defaults(), 'view', 1, 'KeyP').bindings;
  assert.deepEqual(b.keys.view, ['KeyV', 'KeyP']);
  b = setKey(b, 'view', 0, 'KeyP').bindings;
  assert.deepEqual(b.keys.view, ['KeyP', 'KeyV']);
  assert.deepEqual(setKey(defaults(), 'up', 1, 'Space').bindings.keys.up, ['ArrowUp', 'Space']);
  assert.deepEqual(setKey(defaults(), 'view', 0, 'ShiftRight').bindings.keys.view, ['ShiftLeft']); // les deux Maj se valent
});

test('le menu garde toujours une touche', () => {
  assert.ok(setKey(defaults(), 'view', 0, 'Tab').error);
  assert.ok(clearKey(defaults(), 'menu', 0).error);
  const b = setKey(defaults(), 'menu', 1, 'KeyP').bindings;
  assert.deepEqual(clearKey(b, 'menu', 0).bindings.keys.menu, ['KeyP']);
  assert.deepEqual(parseControls('{"keys":{"menu":[]}}').keys.menu, ['Tab']);
});

test('touches refusées : navigateur, système, choix du drone', () => {
  for (const c of ['Escape', 'F5', 'ControlLeft', 'MetaLeft', 'AltRight', 'Digit3', 'Numpad8']) assert.ok(setKey(defaults(), 'view', 0, c).error, c);
  for (const c of ['Digit9', 'F2', 'Mouse2', 'NumpadAdd']) assert.ok(setKey(defaults(), 'view', 0, c).bindings, c);
});

test('manette : bouton repris, bouton retiré, manches échangés (mode 1)', () => {
  const r = setButton(defaults(), 'fire', 0);
  assert.equal(r.from, 'respawn'); assert.equal(r.bindings.pad.respawn, null); assert.equal(r.bindings.pad.fire, 0);
  assert.equal(setButton(defaults(), 'fire', null).bindings.pad.fire, null);
  const m = setAxis(defaults(), 'up', 3, -1).bindings.axes;
  assert.equal(m.up.axis, 3); assert.equal(m.forward.axis, 1);
  assert.equal(new Set(AXES.map((a) => m[a.id].axis)).size, 4);
  assert.deepEqual(parseControls(JSON.stringify(setAxis(defaults(), 'up', 3, 1).bindings)).axes, setAxis(defaults(), 'up', 3, 1).bindings.axes);
});

test('sauvegarde illisible ou partielle : valeurs par défaut, sans doublon', () => {
  for (const t of [null, '', '{', '[]', '3', '{"keys":5}', '{"axes":{"up":{"axis":1}}}']) assert.deepEqual(parseControls(t), defaults(), String(t));
  const b = parseControls('{"keys":{"forward":["KeyV"],"back":[4,"Escape"]},"mouse":9,"dead":0.2,"pad":{"fire":0}}');
  assert.deepEqual(b.keys.forward, ['KeyV']); assert.deepEqual(b.keys.back, []); assert.deepEqual(b.keys.view, []);
  assert.equal(b.mouse, 1); assert.equal(b.dead, 0.2);
  assert.equal(b.pad.fire, 0); assert.equal(b.pad.respawn, null);
  assert.equal(cycleTuning(defaults(), 'invert').invert, 1);
});

test('noms des touches selon le clavier', () => {
  assert.equal(keyName('KeyW', new Map([['KeyW', 'z']])), 'Z');
  assert.equal(keyName('KeyW', null, true), 'Z');
  assert.equal(keyName('KeyW'), 'W');
  assert.equal(keyName('Space'), 'Espace');
  assert.equal(buttonName(0), 'A'); assert.equal(buttonName(null), ''); assert.equal(buttonName(20), 'bouton 21');
  assert.ok(ACTIONS.every((a) => a.name));
});
