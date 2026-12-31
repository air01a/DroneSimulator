// Règles de la météo. Lancer : node --test tests/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WEATHERS, RANDOM, weather, setWeather, draw, gustAt, windSpeed } from '../src/world/weather.js';
import { setNight, enemySight, spotSight } from '../src/world/night.js';

test('couvert par défaut, sans effet sur les règles d\'origine', () => {
  setNight(false);
  assert.equal(weather.key, 'overcast');
  assert.equal(enemySight(), 1); assert.equal(spotSight('day'), 1); assert.equal(spotSight('thermal'), 1);
  assert.deepEqual({ ...weather.wind }, { x: 2.2, y: 0, z: 0.7 });
});

test('chaque temps a un bouton dans le menu et tous les réglages', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const k of [...Object.keys(WEATHERS), RANDOM]) assert.match(html, new RegExp(`data-weather="${k}"`));
  const keys = Object.keys(WEATHERS.overcast);
  for (const [k, w] of Object.entries(WEATHERS)) assert.ok(keys.every((p) => w[p] !== undefined), k);
});

test('brouillard : on voit moins loin, l\'ennemi aussi, la thermique perce mieux ; cumulé avec la nuit', () => {
  setNight(false); setWeather('fog');
  assert.ok(enemySight() < 0.5 && spotSight('day') < 0.5 && spotSight('thermal') > spotSight('day'));
  const day = enemySight(); setNight(true);
  assert.equal(enemySight(), day / 2);
  setNight(false); setWeather('overcast');
});

test('vent : bien plus fort par vent fort, faible par beau temps, même objet partagé', () => {
  const ref = weather.wind;
  setWeather('wind'); const strong = windSpeed();
  setWeather('clear'); const calm = windSpeed();
  assert.equal(weather.wind, ref);
  assert.ok(strong > 5 && strong < 7 && calm < 1.5);
  for (let t = 0; t < 200; t++) assert.ok(gustAt(t) > 0 && gustAt(t) < 2);
  setWeather('overcast');
});

test('rien ne reste d\'un temps à l\'autre', () => {
  for (const a of Object.keys(WEATHERS)) for (const b of Object.keys(WEATHERS)) {
    setWeather(a); setWeather(b);
    assert.equal(!!weather.clear, b === 'clear', `${a} puis ${b}`); assert.equal(weather.rain, WEATHERS[b].rain);
  }
  setWeather('overcast');
});

test('au hasard : un temps connu ; choix inconnu ignoré', () => {
  assert.equal(draw(() => 0), 'clear'); assert.equal(draw(() => 0.999), 'wind');
  setWeather(RANDOM); assert.equal(weather.mode, RANDOM); assert.ok(WEATHERS[weather.key]);
  setWeather('neige'); assert.equal(weather.mode, RANDOM);
  setWeather('overcast');
});
