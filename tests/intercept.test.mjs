// Aide à l'interception. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { leadTime, meetingPoint, steer, fuze, assistFor } from '../src/drones/intercept.js';

const v = (x, y, z) => ({ x, y, z });

test('point de rencontre : les deux y arrivent en même temps', () => {
  const m = meetingPoint(v(0, 0, 0), v(300, 50, -400), v(-30, 0, 10), 55);
  assert.ok(Math.abs(Math.hypot(m.point.x, m.point.y, m.point.z) - 55 * m.time) < 1e-6);
});

test('cible plus rapide qui s\'éloigne : pas de rencontre', () => {
  assert.equal(leadTime(v(0, 0, -100), v(0, 0, -60), 50), null);
});

test('guidage : il se penche vers la cible, tourne du bon côté et monte', () => {
  const me = { pos: v(0, 0, 0), vel: v(0, 0, 0), yaw: 0, maxTilt: 1, cfg: { speed: 60, climb: 18, descent: 14, dragQ: 0.0035 } };
  const c = steer(me, v(100, 80, -200), v(0, 0, 0));
  assert.ok(c.forward > 0 && c.right > 0 && c.yaw > 0 && c.up > 0);
  assert.ok(steer(me, v(0, -50, 200), v(0, 0, 0)).forward < 0);
});

test('fusée : rien tant qu\'on s\'approche, explosion au plus près, rien si on passe trop loin', () => {
  assert.equal(fuze(v(2, 0, 50), v(0, 0, -100), 0.02, 4.5), null);
  assert.deepEqual(fuze(v(2, 0, 1), v(0, 0, -100), 0.02, 4.5), v(2, 0, 0));
  assert.equal(fuze(v(8, 0, 1), v(0, 0, -100), 0.02, 4.5), null);
  assert.ok(fuze(v(1, 0, -1), v(0, 0, -100), 0.02, 4.5)); // juste dépassée
});

test('aide plus généreuse en facile qu\'en difficile', () => {
  const [e, n, h] = ['easy', 'normal', 'hard'].map(assistFor);
  assert.ok(e.guide > n.guide && n.guide > h.guide && e.fuze > n.fuze && n.fuze > h.fuze);
});
