// Cibles reconnues par le drone de reconnaissance. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { group, layout } from '../src/missions/contacts.js';

test('regroupement par type et par proximité', () => {
  const g = group([{ kind: 'soldier', x: 0, z: 0 }, { kind: 'soldier', x: 10, z: 0 }, { kind: 'tank', x: 5, z: 0 }, { kind: 'soldier', x: 200, z: 0 }]);
  assert.deepEqual(g.map((q) => q.text), ['2 soldats', 'char', 'soldat']);
  assert.equal(g[0].x, 5);
});

test('étiquettes : jamais superposées ni hors de la carte', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ x: 20 + (i % 8) * 25, y: 20 + Math.floor(i / 8) * 12, w: 60 }));
  const out = layout(items, 14, 6, 400).map((p, i) => p && { ...p, w: items[i].w }).filter(Boolean);
  assert.ok(out.length > 5);
  for (const [i, a] of out.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 400 && a.y + 14 <= 400);
    for (const b of out.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + 14 <= b.y || b.y + 14 <= a.y);
  }
});
