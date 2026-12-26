import test from 'node:test';
import assert from 'node:assert/strict';
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
const { problem, listSaves, writeSave, deleteSave, firstFreeSlot, SAVE_FORMAT } = await import('../src/save.js');
const { createSim, advance, rngState, setRngState } = await import('../src/sim.js');

test('the dice carry on after a save', () => {
  const a = createSim({ cash: 1, lots: [], seed: 7 }), b = createSim({ cash: 1, lots: [], seed: 99 });
  a.rng(); a.rng();
  setRngState(b, rngState(a));
  assert.deepEqual([a.rng(), a.rng()], [b.rng(), b.rng()]);
});
test('old or damaged saves are refused with a message', () => {
  assert.ok(problem(null));
  assert.ok(problem({ format: SAVE_FORMAT + 1, site: {}, sim: {}, lots: [] }).includes('different version'));
  assert.equal(problem({ format: SAVE_FORMAT, site: {}, sim: {}, lots: [] }), null);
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
