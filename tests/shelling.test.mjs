// Bombardement d'ambiance. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Shelling } from '../src/combat/shelling.js';

const run = (free, deep, seconds) => {
  const out = [];
  let t = 0;
  const s = new Shelling({ front: () => 0, free, fire: (x, z, k) => out.push({ x, z, k, t }) });
  for (; t < seconds; t += 1 / 30) s.update(1 / 30, deep);
  return out;
};

test('des obus réguliers mais irréguliers dans le temps, par moments en salve', () => {
  const s = run(() => true, true, 1800), perMin = s.length / 30;
  assert.ok(perMin > 6 && perMin < 14, `${perMin} par minute`);
  const gaps = s.slice(1).map((o, i) => o.t - s[i].t);
  assert.ok(Math.min(...gaps) < 1 && Math.max(...gaps) > 9);
});

test('rien ne tombe dans une zone interdite, même si elle le devient après le départ du coup', () => {
  let open = true;
  const out = [];
  const s = new Shelling({ front: () => 0, free: (x) => open && x > 0, fire: (x) => out.push(x) });
  for (let i = 0; i < 30000; i++) { open = Math.floor(i / 100) % 2 === 0; const n = out.length; s.update(1 / 30); if (!open) assert.equal(out.length, n); }
  assert.ok(out.length && out.every((x) => x > 0));
});

test('sans tir en profondeur, tout reste près du front', () => {
  assert.ok(run(() => true, false, 1200).every((o) => Math.abs(o.z) < 135));
  assert.ok(run(() => true, true, 1200).some((o) => o.z < -180));
});
