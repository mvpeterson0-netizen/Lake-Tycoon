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
