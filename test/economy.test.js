import test from 'node:test';
import assert from 'node:assert/strict';
import { openCost } from '../src/economy.js';

test('fewer lots on the same road cost more each to open', () => {
  const t = (lots) => ({ lots, landCost: lots * 5000, roadCost: 5000 * 90, roadFt: 5000 });
  const dense = openCost(t(50)), sparse = openCost(t(12));
  assert.ok(sparse.perLot > 2 * dense.perLot);
  assert.equal(dense.per1000, 10);
  assert.equal(openCost({ lots: 0 }).perLot, 0);
});
