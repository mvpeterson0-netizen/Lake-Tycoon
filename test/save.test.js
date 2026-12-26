import test from 'node:test';
import assert from 'node:assert/strict';
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
const { problem, rle, unrle, listSaves, writeSave, deleteSave, firstFreeSlot, SAVE_FORMAT } = await import('../src/save.js');
const { createSim, advance, rngState, setRngState } = await import('../src/sim.js');

test('the dice carry on after a save', () => {
  const a = createSim({ cash: 1, lots: [], seed: 7 }), b = createSim({ cash: 1, lots: [], seed: 99 });
  a.rng(); a.rng();
  setRngState(b, rngState(a));
  assert.deepEqual([a.rng(), a.rng()], [b.rng(), b.rng()]);
});
test('old or damaged saves are refused with a message', () => {
  assert.ok(problem(null));
  assert.ok(problem({ format: SAVE_FORMAT + 1, site: {}, sim: {}, plat: {}, lake: {} }).includes('different version'));
  assert.equal(problem({ format: SAVE_FORMAT, site: {}, sim: {}, plat: {}, lake: {} }), null);
});
test('slots store, list and delete', () => {
  assert.equal(firstFreeSlot(), 1);
  assert.equal(writeSave(1, { format: SAVE_FORMAT, meta: { label: 'Jan Y1' } }), null);
  assert.equal(firstFreeSlot(), 2);
  store.set('laketycoon.save.2', '{bad');
  assert.ok(listSaves()[1].save.broken);
  deleteSave(1);
  assert.equal(listSaves()[0].save, null);
});
test('lake mask run-length code round-trips', () => {
  const m = new Uint8Array(1000);
  for (let i = 100; i < 300; i++) m[i] = 1;
  for (let i = 999; i < 1000; i++) m[i] = 1;
  assert.deepEqual(unrle(rle(m), 1000), m);
  assert.deepEqual(unrle(rle(new Uint8Array(5)), 5), new Uint8Array(5));
  assert.deepEqual(unrle(rle(new Uint8Array(5).fill(1)), 5), new Uint8Array(5).fill(1));
});
