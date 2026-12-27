import test from 'node:test';
import assert from 'node:assert/strict';
import { lotState, waitsFor, LOT_STATES, sortLots } from '../src/lotstate.js';
import { parsePrice, priceText } from '../src/economy.js';

const sim = (lots, plants = { water: 1, power: 1 }) => ({ lots, plants });
const lot = (o) => ({ id: 0, active: true, sold: false, home: null, roadOk: false, water: false, power: false, ...o });

test('a lot goes from no road to a home, one state at a time', () => {
  const l = lot(), s = sim([l]);
  assert.equal(lotState(s, l), 'noroad');
  l.roadOk = true; assert.equal(lotState(s, l), 'sale');
  l.held = true; assert.equal(lotState(s, l), 'held');
  l.held = false; l.sold = true; assert.equal(lotState(s, l), 'sold');
  assert.equal(waitsFor(s, l), 'lines');
  l.water = true; assert.equal(waitsFor(s, l), 'power');
  l.power = true; assert.equal(lotState(s, l), 'sold'); assert.equal(waitsFor(s, l), '');
  l.build = { from: 0, until: 90, level: 1 }; assert.equal(lotState(s, l), 'building');
  l.build = null;
  l.home = { level: 1, occupied: true }; assert.equal(lotState(s, l), 'home');
  l.home.occupied = false; assert.equal(lotState(s, l), 'empty');
});

test('a sold lot is not building while the works has no room', () => {
  const l = lot({ sold: true, roadOk: true, water: true, power: true }), s = sim([l], { water: 0, power: 1 });
  assert.equal(lotState(s, l), 'sold');
  assert.equal(waitsFor(s, l), 'bigger water works');
});

test('every state has its own colour', () => {
  const lines = Object.values(LOT_STATES).map((s) => s.line);
  assert.equal(new Set(lines).size, lines.length);
});

test('sorting puts blanks last both ways and falls back to lot order', () => {
  const lots = [3, null, 1, 3].map((v, i) => lot({ id: i, v })), col = { by: (l) => l.v };
  assert.deepEqual(sortLots(lots, col, false).map((l) => l.id), [2, 0, 3, 1]);
  assert.deepEqual(sortLots(lots, col, true).map((l) => l.id), [0, 3, 2, 1]);
});

test('typed prices are understood, and written prices read back the same', () => {
  for (const [t, v] of [['28k', 28000], ['28.5K', 28500], ['28', 28000], ['28000', 28000], ['$28,000', 28000], ['1.2m', 1200000], ['', null], ['abc', null], ['0', null], ['-5', null]]) assert.equal(parsePrice(t), v, t);
  for (const v of [500, 6500, 28000, 28500, 999500, 1000000, 1200000, 1250500]) assert.equal(parsePrice(priceText(v)), v);
});
