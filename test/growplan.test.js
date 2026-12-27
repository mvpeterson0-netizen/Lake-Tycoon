// Planning a bigger lake (plan.js) without a screen: B lots that face a connecting road must survive replanning.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createSim } from '../src/sim.js';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
after(() => vite.close());
const P = await vite.ssrLoadModule('/src/plan.js');

/** One road piece with two lakefront lots, reached by connecting road 0; a B lot faces that connecting road. */
function town() {
  const lot = (id, more) => ({ id, no: id + 1, seg: 0, link: null, row: 'A', acres: 0.4, suggested: 50000, price: 50000, cx: id * 5, cy: 0, poly: [[0, 0], [1, 0], [1, 1]], ...more });
  const road = (id, more) => ({ id, pts: [[0, 0], [9, 0]], lengthFt: 300, newLengthFt: 300, planned: true, built: true, extra: 0, ...more });
  const lots = [lot(0), lot(1), lot(2, { row: 'B', seg: null, link: 0, on: true })];
  Object.assign(P.game, {
    phase: 'sell', growing: null, filling: null, lots, segs: [road(0, { run: 0, idx: 0, lots: [0, 1] })], links: [road(0, { parent: null, run: 0 })],
    runs: [{ id: 0, segs: [0], attach: 0, link: 0 }], priceFactor: 1, frontageFt: 100, sim: createSim({ cash: 1e6, lots, seed: 1, rules: true }),
  });
  P.computeActive();
  assert.ok(lots.every((l) => l.active));
  return lots;
}
test('dropping a bigger-lake plan puts B lots back on the road they faced', () => {
  const lots = town();
  assert.ok(P.startGrowth({ water: new Uint8Array(4), level: 0 }));
  P.game.links.push({ ...P.game.links[0], id: 1 }); // the plan takes up road 0 and leaves the lot on a new dead end
  lots[2].link = 1;
  P.cancelGrowth();
  assert.equal(lots[2].link, 0);
  assert.equal(P.game.links.length, 1);
  assert.ok(lots[2].active && lots[2].roadOk);
});
test('weighing which new roads are worth it copes with B lots on a connecting road', () => {
  const lots = town();
  P.game.links[0].extra = 9e6; // costs far more than the lots it opens
  P.leaveOutCostly();
  assert.equal(P.game.links[0].planned, false);
  assert.ok(lots.every((l) => !l.active));
});
