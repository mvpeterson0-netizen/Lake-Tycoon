import test from 'node:test';
import assert from 'node:assert/strict';
import { openCost, riverSpillway } from '../src/economy.js';
import { riverAt } from '../src/flood.js';
import { RIVER_FROM_SQMI } from '../src/constants.js';

test('fewer lots on the same road cost more each to open', () => {
  const t = (lots) => ({ lots, landCost: lots * 5000, roadCost: 5000 * 90, roadFt: 5000 });
  const dense = openCost(t(50)), sparse = openCost(t(12));
  assert.ok(sparse.perLot > 2 * dense.perLot);
  assert.equal(dense.per1000, 10);
  assert.equal(openCost({ lots: 0 }).perLot, 0);
});

test('a river dam pays for a bigger spillway, a small stream pays nothing', () => {
  assert.equal(riverSpillway(0), 0);
  assert.equal(riverSpillway(RIVER_FROM_SQMI), 0);
  assert.ok(riverSpillway(100) > 0 && riverSpillway(5000) > 5 * riverSpillway(100));
});

test('the river counts only when the dam or the lake is on it', () => {
  const n = 60, water = new Uint8Array(n * n);
  for (let y = 10; y < 30; y++) for (let x = 25; x < 35; x++) water[y * n + x] = 1;
  const dam = { a: { x: 20, y: 30 }, b: { x: 40, y: 30 } };
  const at = (rivers) => riverAt({ n, rivers }, dam, water);
  assert.equal(at([{ sqmi: 900, xs: [30, 30], ys: [5, 55] }]), 900, 'crosses the wall');
  assert.equal(at([{ sqmi: 900, xs: [28, 28], ys: [12, 25] }]), 900, 'under the lake');
  assert.equal(at([{ sqmi: 900, xs: [5, 5], ys: [5, 55] }]), 0, 'beside the site');
  assert.equal(at([{ sqmi: 900, xs: [5, 55], ys: [45, 45] }]), 0, 'below the dam');
  assert.equal(riverAt({ n }, dam, water), 0, 'no river data');
});
