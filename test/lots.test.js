import test from 'node:test';
import assert from 'node:assert/strict';
import { shoreLoops, layoutLots, floodedRoads, lotPrice } from '../src/lots.js';

// A round lake of radius 60 cells (600 m) on a gently rising plain.
function bowl(n = 240, r = 60) {
  const water = new Uint8Array(n * n), elev = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - n / 2, y - n / 2);
    water[y * n + x] = d < r ? 1 : 0;
    elev[y * n + x] = 100 + Math.max(0, d - r) * 0.05;
  }
  return { n, water, elev };
}

test('shoreline loop is one closed ring near the right radius', () => {
  const { n, water } = bowl();
  const loops = shoreLoops(water, n);
  assert.equal(loops.length, 1);
  const r = loops[0].map(([x, y]) => Math.hypot(x - n / 2, y - n / 2));
  const mean = r.reduce((a, b) => a + b) / r.length;
  assert.ok(Math.abs(mean - 60) < 1.5, `mean radius ${mean}`);
});

function lay(frontageFt, extra = {}) {
  const { n, water, elev } = bowl();
  return layoutLots({
    n, cell: 10, elev, water, level: 100, loops: shoreLoops(water, n), frontageFt,
    blocked: (i) => water[i] === 1, ...extra,
  });
}

test('lot count follows frontage and no lot sits in the water', () => {
  const small = lay(100), big = lay(200);
  const shoreFt = (2 * Math.PI * 600) / 0.3048;
  assert.ok(small.lots.length > 0.85 * (shoreFt / 100) && small.lots.length <= shoreFt / 100 + 1, `${small.lots.length}`);
  assert.ok(big.lots.length < small.lots.length * 0.6);
  for (const l of small.lots) assert.ok(Math.hypot(l.cx - 120, l.cy - 120) > 60);
  assert.ok(big.lots[0].acres > small.lots[0].acres * 3);
});

test('every lot belongs to exactly one road segment and segments cover their lots', () => {
  const { lots, segs } = lay(75);
  const seen = new Set();
  for (const s of segs) for (const id of s.lots) { assert.ok(!seen.has(id)); seen.add(id); assert.equal(lots[id].seg, s.id); }
  assert.equal(seen.size, lots.length);
});

test('blocked cells remove lots', () => {
  const all = lay(100).lots.length;
  const fewer = lay(100, { blocked: (i) => i % 240 > 120 || (i / 240 | 0) < 0 }).lots.length;
  assert.ok(fewer < all * 0.7);
});

test('price follows acreage with a premium for exceptional lots', () => {
  assert.equal(lotPrice(1, null) * 2, lotPrice(2, null));
  assert.ok(lotPrice(1, 'peninsula') > lotPrice(1, null));
});

test('flooded road length by class', () => {
  const { n, water } = bowl();
  const line = { cls: 1, xs: Float64Array.from([0, 239]), ys: Float64Array.from([120, 120]) };
  const f = floodedRoads([line], water, n, 10);
  assert.ok(Math.abs(f.byClass[1] - 1200) < 30, `${f.byClass[1]}`);
  assert.equal(f.runs.length, 1);
});

import { routeNetwork } from '../src/network.js';

function plain(n = 200) {
  const o = {
    n, cell: 10, elev: new Float32Array(n * n).fill(100), acc: new Float32Array(n * n), level: 90,
    water: new Uint8Array(n * n), wall: new Uint8Array(n * n), noBuild: new Uint8Array(n * n),
    lotMask: new Uint8Array(n * n), existing: new Uint8Array(n * n),
  };
  return o;
}
const piece = (id, pts) => ({ id, pts });

test('runs join an existing road and go around a lake', () => {
  const o = plain();
  for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) if (Math.hypot(x - 100, y - 100) < 30) o.water[y * 200 + x] = 1;
  for (let x = 0; x < 200; x++) o.existing[20 * 200 + x] = 1; // public road along the north
  const runs = [
    { pieces: [piece(0, [[90, 60], [110, 60]])] }, // north shore
    { pieces: [piece(1, [[90, 140], [110, 140]])] }, // south shore, across the lake from the road
  ];
  const r = routeNetwork({ ...o, runs });
  assert.equal(r.unreachable.length, 0);
  assert.equal(r.links.length, 2);
  for (const l of r.links) {
    assert.ok(l.newLengthM > 0);
    for (const [x, y] of l.pts) assert.ok(Math.hypot(x - 100, y - 100) > 29, 'no road across water');
  }
  const south = r.links.find((l) => l.run === 1);
  assert.ok(south.lengthM > 500, 'the long way around');
});

test('a run cut off by water is reported unreachable', () => {
  const o = plain(100);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) if (Math.abs(x - 50) < 3) o.water[y * 100 + x] = 1; // river across the whole grid
  for (let x = 0; x < 40; x++) o.existing[10 * 100 + x] = 1;
  const runs = [{ pieces: [piece(0, [[70, 60], [80, 60]])] }];
  const r = routeNetwork({ ...o, runs });
  assert.deepEqual(r.unreachable, [0]);
});

test('with no public road the biggest run is the root', () => {
  const o = plain(100);
  const runs = [{ pieces: [piece(0, [[20, 20], [30, 20]])] }, { pieces: [piece(1, [[70, 70], [80, 70]]), piece(2, [[80, 70], [85, 75]])] }];
  const r = routeNetwork({ ...o, runs });
  assert.ok(r.noPublicRoad);
  assert.equal(r.links.length, 1);
  assert.equal(r.links[0].run, 0);
});

test('routes prefer gentle ground over a steep ridge', () => {
  const o = plain(160);
  for (let y = 0; y < 160; y++) for (let x = 70; x < 90; x++) o.elev[y * 160 + x] = 100 + 30; // plateau wall...
  for (let y = 70; y < 90; y++) for (let x = 70; x < 90; x++) o.elev[y * 160 + x] = 100; // ...with a low pass
  for (let y = 0; y < 160; y++) o.existing[y * 160 + 10] = 1;
  const r = routeNetwork({ ...o, runs: [{ pieces: [piece(0, [[130, 80], [140, 80]])] }] });
  assert.equal(r.links.length, 1);
  const through = r.links[0].pts.filter(([x]) => x > 71 && x < 89);
  assert.ok(through.length > 0 && through.every(([, y]) => y > 66 && y < 94), 'goes through the pass');
});

import { purchase, platTotals } from '../src/economy.js';
test('economy: purchase and totals are plain functions', () => {
  const p = purchase({ grant: 1000, damCost: 400, moveCost: 100, landCost: 200 });
  assert.equal(p.left, 300);
  const t = platTotals([{ acres: 1, price: 500, kind: null }], [{ lengthFt: 100 }], [{ newLengthFt: 50 }]);
  assert.equal(t.roadFt, 150);
  assert.equal(t.potential, 500);
});
