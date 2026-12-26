import test from 'node:test';
import assert from 'node:assert/strict';
import { shoreLoops, layoutLots, quadsOverlap, shrink } from '../src/lots.js';
import { layoutBLots, bLotPrice } from '../src/blots.js';
import { waterDistance } from '../src/network.js';
import { chainRoads, distSeg, inPoly } from '../src/art.js';
import { lotName, landCost, platTotals } from '../src/economy.js';
import { createSim, spend, monthStep, emptyLedger } from '../src/sim.js';
import { B_LAND_COST_PER_ACRE } from '../src/constants.js';

// A round lake of radius 60 cells on a plain, with one road leading in from the east.
function town({ frontageFt = 100, tilt = 0.05, dig = () => 0, creek = () => false } = {}) {
  const n = 240, water = new Uint8Array(n * n), elev = new Float32Array(n * n), acc = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - n / 2, y - n / 2), i = y * n + x;
    water[i] = d < 60 ? 1 : 0;
    elev[i] = 100 + Math.max(0, d - 60) * tilt * 10 + dig(x, y);
    acc[i] = creek(x, y) ? 1000 : 1;
  }
  const blocked = (i) => water[i] === 1;
  const { lots, segs } = layoutLots({ n, cell: 10, elev, water, level: 100, loops: shoreLoops(water, n), frontageFt, blocked });
  const end = segs.flatMap((s) => s.pts).sort((a, b) => b[0] - a[0])[0];
  const roads = [...segs.map((s) => ({ type: 'seg', id: s.id, pts: s.pts, lake: true })), { type: 'link', id: 0, pts: [[235, end[1]], end], lake: false }];
  const b = layoutBLots({ n, cell: 10, elev, acc, level: 100, blocked, shoreDist: waterDistance(water, n), roads, lots, frontageFt });
  return { lots, segs, roads, b, n };
}
const gap = (l) => Math.hypot(l.cx - 120, l.cy - 120);

for (const frontageFt of [50, 100, 200, 400]) test(`B lots at ${frontageFt} ft: across the road, clear of every road and lot`, () => {
  const { lots, segs, roads, b } = town({ frontageFt });
  assert.ok(b.length >= lots.length * 0.7, `${b.length} B for ${lots.length} A`);
  const far = Math.max(...segs.flatMap((s) => s.pts).map(([x, y]) => Math.hypot(x - 120, y - 120)));
  for (const l of b) {
    assert.ok(gap(l) > far, 'on the far side of the road');
    assert.ok(l.seg != null && segs[l.seg]);
  }
  const all = [...lots, ...b];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(!quadsOverlap(shrink(all[i].poly, 0.95), shrink(all[j].poly, 0.95)), `${i} and ${j} overlap`);
  for (const street of chainRoads(roads)) for (const [x, y] of street) for (const l of b) {
    assert.ok(!inPoly(x, y, l.poly) && l.poly.every((p, i) => distSeg(x, y, p, l.poly[(i + 1) % 4]) > 0.4), 'keeps half a road width away');
  }
});

test('no B lots on steep ground, wet ground or a creek; moderate slopes sell for less', () => {
  assert.equal(town({ tilt: 0.3 }).b.length, 0);
  const plain = town().b, west = (l) => l.cx < 100;
  assert.ok(plain.some(west));
  assert.equal(town({ dig: (x) => (x < 100 ? -20 : 0) }).b.filter((l) => l.cx < 95).length, 0);
  assert.equal(town({ creek: (x) => x < 100 }).b.filter((l) => l.cx < 95).length, 0);
  const sloped = town({ tilt: 0.2 }).b;
  assert.ok(sloped.length && sloped.every((l) => l.flaws.some((f) => f.why === 'steep') && l.price < bLotPrice(l.acres)));
});

test('names, land cost and totals tell the rows apart', () => {
  const a = { id: 4, acres: 1, price: 100 }, b = { id: 9, row: 'B', no: 3, acres: 2, price: 50 };
  assert.equal(lotName(a), 'A5'); // also a lot from a save made before B lots
  assert.equal(lotName(b), 'B3');
  assert.equal(landCost(b), 2 * B_LAND_COST_PER_ACRE);
  const t = platTotals([a, b], [], []);
  assert.equal(t.lots, 2); assert.equal(t.bLots, 1); assert.equal(t.landCost, landCost(a) + landCost(b));
});

test('a save from before B lots has no land line: books still add up', () => {
  const sim = createSim({ cash: 1000, lots: [] });
  delete sim.ledger.land;
  sim.day = 30;
  assert.equal(monthStep(sim).spent, 0);
  sim.ledger = emptyLedger(); delete sim.ledger.land;
  spend(sim, 'land', 300);
  sim.day = 60;
  const r = monthStep(sim);
  assert.equal(r.spent, 300); assert.equal(sim.cash, 700);
});
