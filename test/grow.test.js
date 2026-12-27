import test from 'node:test';
import assert from 'node:assert/strict';
import { placeDam, computeLake } from '../src/flood.js';
import * as G from '../src/grow.js';
import * as T from '../src/town.js';
import { layoutLots, shoreLoops, quadsOverlap, shrink } from '../src/lots.js';
import { createSim, advance } from '../src/sim.js';
import { pack, apply } from '../src/save.js';
import { MAX_DAM_HEIGHT_FT, BUY_OUT_FACTOR } from '../src/constants.js';

// A trough running down to the south (+y), 120x120 cells of 10 m, falling 0.2 m a cell, with walls that hold.
const valley = (fall = 0.2, walls = 1.2) => {
  const n = 120, elev = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) elev[y * n + x] = 300 - y * fall + Math.abs(x - 60) * walls;
  return { n, cell: 10, elev };
};
const first = (dem = valley(), h = 5) => {
  const dam = placeDam(dem, 60, 50, h * 2, 40), lake = computeLake(dem, dam, h);
  assert.equal(lake.status, 'ok');
  return { dem, dam, lake, level: lake.level };
};
const square = (cx, cy, r = 2) => ({ cx, cy, poly: [[cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]] });

test('a dam downstream holds the same water level, so it is taller and the lake is bigger', () => {
  const { dem, dam, lake, level } = first();
  const next = G.growDam(dem, level, 60, 70), big = G.growLake(dem, next, level, lake.water);
  assert.equal(big.status, 'ok');
  assert.ok(G.growHeight(dem, next, level) > G.growHeight(dem, dam, level) + 3);
  assert.ok(Math.abs(big.level - level) < 1e-6);
  assert.ok(big.acres > lake.acres);
  for (let i = 0; i < lake.water.length; i++) {
    if (lake.water[i]) assert.equal(big.water[i], 1, 'no part of the lake is lost');
    assert.equal(big.newWet[i], big.water[i] && !lake.water[i] ? 1 : 0);
  }
  const third = G.growLake(dem, G.growDam(dem, level, 60, 80), level, big.water);
  assert.equal(third.status, 'ok', 'and it can grow again');
  assert.ok(third.acres > big.acres);
});
test('spots that do not work say why', () => {
  const { dem, lake, level } = first();
  assert.equal(G.growLake(dem, G.growDam(dem, level, 60, 40), level, lake.water).status, 'apart', 'upstream of the dam');
  const steep = first(valley(1.6, 8), 20), d = G.growDam(steep.dem, steep.level, 60, 105);
  assert.ok(G.growHeight(steep.dem, d, steep.level) / 0.3048 > MAX_DAM_HEIGHT_FT);
  assert.equal(G.growLake(steep.dem, d, steep.level, steep.lake.water).status, 'high');
  assert.equal(G.growDam(dem, 250, 60, 70), null, 'ground above the water');
});
test('the suggested spot is downstream and bigger', () => {
  const { dem, dam, lake, level } = first(), s = G.suggestDam(dem, dam, level, lake.water, 1e9);
  const big = G.growLake(dem, s, level, lake.water);
  assert.equal(big.status, 'ok');
  assert.ok(big.addedAcres > 0.25 * lake.acres);
  const poor = G.growLake(dem, G.suggestDam(dem, dam, level, lake.water, 0), level, lake.water);
  assert.ok(poor.addedAcres > 0.25 * lake.acres, 'too dear for now, but still a lake worth having');
});
test('only lots that really go under are taken', () => {
  const n = 40, wet = new Uint8Array(n * n), old = new Uint8Array(n * n);
  for (let y = 20; y < n; y++) for (let x = 0; x < n; x++) wet[y * n + x] = 1;
  const high = square(10, 10), edge = square(20, 18), low = square(30, 25);
  assert.deepEqual(G.lotsUnder([high, edge, low], wet, old, n), [low]);
});
test('homes and sold lots are paid for with something on top, unsold ones are not', () => {
  assert.equal(G.buyOut({ home: {}, sold: true, soldFor: 40000 }, 200000), 200000 * BUY_OUT_FACTOR);
  assert.equal(G.buyOut({ sold: true, soldFor: 40000 }, 0), 40000 * BUY_OUT_FACTOR);
  assert.equal(G.buyOut({ sold: false }, 50000), 0);
});
test('taking the old dam down costs a small share of what it cost', () => {
  assert.ok(G.oldDamCost(1e6) > 0 && G.oldDamCost(1e6) < 2e5);
});
test('a flooded stretch of road is led round, or reported when it cannot be', () => {
  const pts = [[0, 0], [20, 0]], wet = (x) => x > 5 && x < 10;
  const way = (a, b) => [a, [a[0], 5], [b[0], 5], b];
  assert.equal(G.dryRoute(pts, () => false, way, way), null);
  const r = G.dryRoute(pts, wet, way, way);
  assert.deepEqual([r.pts[0], r.pts.at(-1)], [[0, 0], [20, 0]]);
  assert.ok(r.moved > 10 && r.pts.every(([x, y]) => y > 0 || !wet(x)));
  assert.deepEqual(G.dryRoute(pts, wet, () => null, way), { lost: true });
});
test('the pool rises from the new dam while the lake fills', () => {
  const { dem, lake, level } = first(), dam = G.growDam(dem, level, 60, 70), big = G.growLake(dem, dam, level, lake.water);
  const wet = (s) => G.fillingWater(dem, dam, level, lake.water, big.water, s).reduce((a, v) => a + v, 0);
  const steps = [0, 0.25, 0.5, 1].map(wet);
  assert.equal(steps[0], lake.water.reduce((a, v) => a + v, 0));
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1]);
  assert.equal(steps[3], big.water.reduce((a, v) => a + v, 0));
});
test('a wider survey moves everything by the same amount', () => {
  const m = new Uint8Array(9); m[4] = 1;
  const p = G.padMask(m, 3, 2);
  assert.equal(p.length, 49); assert.equal(p[3 * 7 + 3], 1); assert.equal(p.reduce((a, v) => a + v, 0), 1);
  const lot = square(5, 5), seg = { pts: [[1, 2], [3, 4]] };
  G.shiftTown({ lots: [lot], segs: [seg] }, 10);
  assert.deepEqual([lot.cx, lot.poly[0], seg.pts], [15, [13, 13], [[11, 12], [13, 14]]]);
});

test('new lots start right beside the old ones and never overlap them', () => {
  const { dem, lake, level } = first(), { n, cell, elev } = dem, big = G.growLake(dem, G.growDam(dem, level, 60, 80), level, lake.water);
  const lay = (o) => layoutLots({ n, cell, elev, water: big.water, level, frontageFt: 100, blocked: (i) => big.water[i] === 1, loops: shoreLoops(big.water, n), ...o });
  const all = lay({}), old = all.lots.filter((l) => l.kind == null && l.cy < 45 && l.cx < 60).map((l) => ({ id: l.id, poly: l.poly, road: all.segs[l.seg].pts }));
  assert.ok(old.length >= 3);
  const r = lay({ keep: { lots: old, solid: [], roads: [] } });
  assert.ok(r.lots.length > 3 && r.ends.length >= 1);
  for (const l of r.lots) for (const o of old) assert.ok(!quadsOverlap(shrink(l.poly, 0.89), shrink(o.poly, 0.89)));
  const gap = Math.min(...r.lots.flatMap((l) => old.map((o) => Math.min(...l.poly.flatMap((p) => o.poly.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))))));
  assert.ok(gap < 1.5, `the nearest new lot starts ${gap} cells from an old one`);
});

// ---------- in the running town ----------
const town = () => {
  const lots = Array.from({ length: 8 }, (_, id) => ({ id, seg: 0, active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true }));
  const sim = createSim({ cash: 3e6, lots, seed: 3, rules: true, damCost: 400000 });
  for (const l of lots.slice(0, 4)) { l.sold = true; l.home = { level: 1, occupied: true, unhappy: 0, taste: 0 }; }
  return { sim, lots };
};
test('new lots wait for the water, and lots that went under stay gone', () => {
  const { sim, lots } = town();
  T.takeLots(sim, [0, 6]);
  assert.ok(lots[0].gone && !lots[0].home && !lots[0].active);
  T.startExpansion(sim, { damCost: 900000, acres: 40 });
  T.addLots(sim, [{ acres: 0.4, suggested: 50000 }]);
  assert.equal(lots[8].id, 8);
  assert.ok(lots[8].pending && !lots[8].active);
  for (let i = 0; i < 6; i++) advance(sim, 30);
  assert.ok(lots[8].active && !lots[8].pending);
  assert.ok(!lots[0].active && !lots[0].home);
  assert.equal(sim.town.acres, 40);
});
test('a half-full lake is saved and opened again; saves from before lakes could grow still open', () => {
  const { sim, lots } = town(), water = Uint8Array.from({ length: 100 }, (_, i) => +(i > 50)), start = Uint8Array.from({ length: 100 }, (_, i) => +(i > 70));
  const game = { sim, lots, segs: [], links: [], runs: [], filling: { n: 1, start, final: water } };
  const site = { lat: 42, lon: -93, size: 4000, ft: 40, dam: { a: { x: 1, y: 9 }, b: { x: 4, y: 9 } } }, hooks = { applyPrices() {}, syncServices() {} };
  const save = JSON.parse(JSON.stringify(pack(game, site, { water: start, level: 300 }))), g = {};
  assert.equal(apply(g, save, hooks), null);
  assert.deepEqual([g.filling.start, g.filling.final], [start, water]);
  assert.equal(g.sim.lots, g.lots);
  delete save.plat.filling;
  const h = {};
  assert.equal(apply(h, save, hooks), null);
  assert.deepEqual([h.filling, h.growing], [null, null]);
});
