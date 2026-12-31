// Plan du bourg. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/town/townPlan.js';
import { MAPS, TOWN } from '../src/world/maps.js';
import { LEVELS } from '../src/core/difficulty.js';

test('le bourg est une carte à part, sans front ni terrain au menu', () => {
  assert.ok(TOWN.peaceful && !Object.values(MAPS).includes(TOWN));
});

test('aucun bâtiment sur une rue, sur la place ou sur un autre', () => {
  const all = [...T.BUILDINGS, ...T.HOUSES].map((b) => (/[NS]/.test(b.face) ? { ...b, hu: b.w / 2, hv: b.d / 2 } : { ...b, hu: b.d / 2, hv: b.w / 2 }));
  all.forEach((a, i) => {
    for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const u = a.u + du * a.hu, v = a.v + dv * a.hv;
      assert.ok(T.roadGap(u, v) >= T.ROAD_HALF + 1, `${a.name ?? 'maison'} ${a.u},${a.v} sur la rue`);
      assert.ok(!T.onPlaza(u, v), `${a.name ?? 'maison'} sur la place`);
    }
    for (const b of all.slice(i + 1)) assert.ok(Math.abs(a.u - b.u) > a.hu + b.hu - 1e-6 || Math.abs(a.v - b.v) > a.hv + b.hv - 1e-6, `${a.name ?? a.u} / ${b.name ?? b.u}`);
  });
});

test('de partout dans le bourg, on atteint une porte, chaque lieu et la voiture', () => {
  const start = [...T.SPOTS, ...T.SEATS, ...T.BENCHES, ...T.DOORS];
  const car = T.PARKED.find((p) => p.escape);
  const goals = [T.DOORS, [{ u: car.u, v: car.v + 1.6 }], ...T.SPOTS.map((s) => [s])];
  for (const g of goals) {
    const f = T.field(g);
    for (const s of start) {
      let { u, v } = s, n = 0, d;
      while ((d = T.follow(f, u, v)) && n++ < 3000) { u += d[0] * 0.2; v += d[1] * 0.2; }
      const left = Math.min(...g.map((q) => Math.hypot(q.u - u, q.v - v)));
      assert.ok(left < 1.6, `de ${s.u},${s.v} : arrêt à ${left.toFixed(1)} m`);
    }
  }
});

test('la voie de circulation et la sortie évitent les voitures garées', () => {
  const lanes = [...T.LOOP.map((p, i) => [p, T.LOOP[(i + 1) % T.LOOP.length]]), ...T.EXIT.slice(1).map((p, i) => [T.EXIT[i], p])];
  for (const [a, b] of lanes) for (let t = 0; t <= 1; t += 0.005) {
    const u = a[0] + (b[0] - a[0]) * t, v = a[1] + (b[1] - a[1]) * t;
    assert.ok(!T.blocked(u, v, T.CAR.w / 2 + 0.1), `obstacle en ${u.toFixed(0)},${v.toFixed(0)}`);
  }
});

test('le point de repli de la cible est atteignable et la laisse à découvert', () => {
  for (const { refuge } of Object.values(LEVELS)) for (const s of [...T.SEATS, ...T.BENCHES, ...T.SPOTS]) {
    const door = T.refugeFrom(s.u, s.v, refuge), f = T.field([door]);
    let { u, v } = s, d, path = 0;
    assert.ok(Math.hypot(door.u - u, door.v - v) > refuge[0] * 0.7, `${door.name} trop près de ${u},${v}`);
    while ((d = T.follow(f, u, v)) && path < 600) { u += d[0] * 0.2; v += d[1] * 0.2; path += 0.2; }
    assert.ok(Math.hypot(door.u - u, door.v - v) < 1.3, `${door.name} non atteint depuis ${s.u},${s.v}`);
  }
});

test('les routes de campagne prolongent les rues, sans cassure et loin des maisons', () => {
  for (const w of T.WAYS) {
    const [u0, v0] = T.wayPoint(w, 0);
    assert.ok(T.roadGap(u0, v0) < T.ROAD_HALF + 0.1, `route détachée du bourg en ${u0},${v0}`);
    for (let s = 1; s < 2900; s += 3) {
      const [u, v] = T.wayPoint(w, s), [a, b] = T.wayPoint(w, s - 1), [c, d] = T.wayPoint(w, s + 1);
      const turn = Math.abs(Math.atan2(d - v, c - u) - Math.atan2(v - b, u - a));
      assert.ok(Math.min(turn, Math.abs(turn - 2 * Math.PI)) < 0.012, `virage trop serré à ${s} m`);
      assert.ok(T.wayNear(u, v).d < 0.05);
      for (const h of [...T.BUILDINGS, ...T.HOUSES]) assert.ok(Math.hypot(h.u - u, h.v - v) > 15);
    }
  }
});

test('la voiture en fuite sort du bourg par la route', () => {
  for (const [u, v] of T.EXIT.slice(2)) assert.ok(T.wayNear(u, v).d < T.WAY_HALF - 0.9, `hors de la route en ${u}`);
  assert.ok(T.EXIT.at(-1)[0] > 420);
});

test('le point de départ est à l\'écart des routes, au bout du chemin', () => {
  const c = Math.cos(0.21), s = Math.sin(0.21), { x, z } = TOWN.base, u = x * c + z * s, v = -x * s + z * c;
  assert.ok(T.wayNear(u, v).d > 60 && T.roadGap(u, v) > 60);
  assert.ok(T.trackGap(u, v) < 9);
  assert.ok(T.wayNear(...T.TRACK[0]).d < 0.1);
});
