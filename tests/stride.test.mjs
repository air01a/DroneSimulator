// Foulée des habitants. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ANKLE, BALL, HEEL, footAt, gaitAt, strideAt } from '../src/town/stride.js';

const SPEEDS = [0.8, 1.1, 1.35, 1.5, 2.4, 3.7, 5];
const ground = (f) => { // point le plus bas de la semelle
  const c = Math.cos(f.pitch), s = Math.sin(f.pitch);
  return Math.min(...[-HEEL, BALL].map((p) => f.y - ANKLE * c + p * s));
};

test('un pied posé ne glisse pas et reste au sol', () => {
  for (const v of SPEEDS) {
    const g = gaitAt(v), d = 0.002;
    for (let p = 0.001; p < g.stance - d; p += 0.01) {
      const f = footAt(p, g), n = footAt(p + d, g), on = (x) => { const q = x.pitch > 0 ? -HEEL : BALL; return x.a + q * Math.cos(x.pitch) + ANKLE * Math.sin(x.pitch) - q; };
      assert.ok(Math.abs(ground(f)) < 1e-6, `${v} m/s, phase ${p.toFixed(2)} : ${ground(f)}`);
      assert.ok(Math.abs((on(f) - on(n)) - d * g.length) < 1e-6, `glisse à ${v} m/s`);
    }
  }
});

test('le pied en l\'air ne traverse pas le sol et la trajectoire est continue', () => {
  for (const v of SPEEDS) {
    const g = gaitAt(v);
    let last = footAt(0, g);
    for (let p = 0.005; p <= 1.0001; p += 0.005) {
      const f = footAt(p, g);
      assert.ok(ground(f) > -0.012, `${v} m/s, phase ${p.toFixed(2)} : ${ground(f).toFixed(3)}`);
      assert.ok(Math.hypot(f.a - last.a, f.y - last.y) < 0.06, `saut à ${v} m/s, phase ${p.toFixed(2)}`);
      last = f;
    }
  }
});

test('la jambe atteint le sol sans s\'étirer ; en marchant, un pied au moins est posé', () => {
  const hip = 0.977, leg = 0.861; // squelette du soldat, mesuré
  for (const v of SPEEDS) for (let p = 0; p < 1; p += 0.01) {
    const g = gaitAt(v), s = strideAt(p, g);
    for (const f of s.feet) if (f.down) assert.ok(Math.hypot(f.a, hip - s.drop - f.y) < leg * 1.01, `${v} m/s, phase ${p.toFixed(2)} : ${Math.hypot(f.a, hip - s.drop - f.y).toFixed(3)}`);
    if (v < 1.6) assert.ok(s.feet.some((f) => f.down));
  }
});

test('chaque bras part à l\'opposé de sa jambe ; à l\'arrêt, plus rien ne bouge', () => {
  const s = strideAt(0, gaitAt(1.35));
  assert.ok(s.feet[0].a > 0.2 && s.arms[0].swing < 0 && s.feet[1].a < -0.2 && s.arms[1].swing > 0);
  for (const p of [0, 0.3, 0.7]) { const z = strideAt(p, gaitAt(0)); assert.ok(z.feet.every((f) => f.a === 0 && f.y === ANKLE) && z.drop === 0); }
});
