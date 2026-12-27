import test from 'node:test';
import assert from 'node:assert/strict';
import { lotFrame, houseAt } from '../src/art.js';
import { shiftTown } from '../src/grow.js';

const lot = () => ({ poly: [[10, 10], [14, 10], [14, 15], [10, 15]], cx: 12, cy: 12.5, chord: null });

test('a house stays on its lot when a bigger survey slides the town to new cells', () => {
  const l = lot();
  const before = houseAt(l, lotFrame(l));
  shiftTown({ lots: [l] }, 120);
  const after = houseAt(l, lotFrame(l));
  assert.ok(Math.abs(after[0] - before[0] - 120) < 1e-9 && Math.abs(after[1] - before[1] - 120) < 1e-9, `${before} -> ${after}`);
  assert.equal(lotFrame(l), lotFrame(l), 'worked out once while the lot stays put');
});
