import test from 'node:test';
import assert from 'node:assert/strict';
import { jobShare, jobMonths, delayWork, startWork } from '../src/simbase.js';
import { DAYS_PER_YEAR } from '../src/constants.js';
import { addShow, showsNow, SHOWS } from '../src/shows.js';
import { CHOICES } from '../src/choices.js';
import { added, placeAdded } from '../src/amenities.js';

const MONTH = DAYS_PER_YEAR / 12;
test('a delay adds months and never takes down what stands', () => {
  const sim = { day: 100 }, job = { from: 100 - MONTH * 2, until: 100 + MONTH };
  const was = jobShare(sim, job);
  delayWork(sim, job, 2);
  assert.ok(Math.abs(jobShare(sim, job) - was) < 1e-9);
  assert.equal(jobMonths(sim, job), 3);
});
test('a home is enlarged once at a time', () => {
  const sim = { day: 10 }, l = { home: { level: 1 } };
  assert.ok(startWork(sim, l));
  assert.equal(startWork(sim, l), false);
  assert.equal(l.home.level, 1);
});
test('every show belongs to a real answer', () => {
  for (const [type, list] of Object.entries(SHOWS)) {
    assert.ok(CHOICES[type], type);
    const c = { h: 100, lots: [], names: [], dam: 1e5, luck: 1, k: {} }, o = CHOICES[type].options, n = (typeof o === 'function' ? null : o?.length);
    if (n) assert.ok(list.length <= n, type);
  }
});
test('a show runs for its days, comes back when it should, and is then forgotten', () => {
  let shows = addShow([], 'tournament', 0, 50);
  assert.equal(showsNow({ shows }, 55)[0].scene, 'tournament');
  assert.equal(showsNow({ shows }, 90).length, 0);
  shows = addShow(shows, 'tour', 0, 100);
  assert.equal(shows.length, 1);
  assert.equal(showsNow({ shows }, 100 + 365 * 2 + 5).length, 1);
  assert.equal(showsNow({ shows }, 100 + 365 * 2 + 60).length, 0);
});
test('an old save without shows or places is fine', () => {
  assert.deepEqual(showsNow({}, 10), []);
  assert.deepEqual(added({ services: { beach: true } }), [{ id: 'beach', from: null }]);
});
test('a beach goes on the shore, off the lots, and stays put', () => {
  const n = 60, water = new Uint8Array(n * n), elev = new Float32Array(n * n);
  for (let y = 15; y < 45; y++) for (let x = 20; x < 45; x++) water[y * n + x] = 1;
  const wet = (x, y) => (x > 20 && x < 45 && y > 15 && y < 45 ? 1 : 0), loop = [];
  for (let y = 15; y <= 45; y++) loop.push([20, y]);
  for (let x = 21; x <= 45; x++) loop.push([x, 45]);
  const lot = { cx: 17, cy: 25, poly: [[14, 15], [20, 15], [20, 35], [14, 35]], home: {}, sold: true };
  const town = { services: { beach: true } }, w = { n, water, wet, elev, lots: [lot], roads: [], shore: [loop], dam: null };
  assert.ok(placeAdded(town, w));
  const p = town.places.beach;
  assert.ok(!wet(p.x - p.dx, p.y - p.dy) && wet(p.x + p.dx, p.y + p.dy));
  assert.ok(!(p.x < 20.5 && p.y > 15 && p.y < 35));
  assert.equal(placeAdded(town, w), false);
});
