import test from 'node:test';
import assert from 'node:assert/strict';
import { shoreLoops, shoreBend, layoutLots, floodedRoads, lotPrice, lotUse, cornerFactor } from '../src/lots.js';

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
  assert.equal(lotPrice(0.2, null) * 2, lotPrice(0.4, null));
  assert.equal(lotPrice(0.5, null), 60000);
  assert.equal(lotPrice(2.5, null), 60000 + 2 * 45000); // land past the first half acre sells for less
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

import { quadsOverlap, shrink, segsCross } from '../src/lots.js';
test('no lots overlap and no road pieces cross, even on a crescent lake with tight bends', () => {
  const n = 240, water = new Uint8Array(n * n), elev = new Float32Array(n * n).fill(100);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (Math.hypot(x - 120, y - 120) < 70 && Math.hypot(x - 150, y - 110) > 45) water[y * n + x] = 1;
  }
  for (const ft of [60, 150, 300]) {
    const { lots, segs } = layoutLots({ n, cell: 10, elev, water, level: 99, loops: shoreLoops(water, n), frontageFt: ft, blocked: (i) => water[i] === 1 });
    assert.ok(lots.length > 5);
    for (let i = 0; i < lots.length; i++) for (let j = i + 1; j < lots.length; j++) {
      assert.ok(!quadsOverlap(shrink(lots[i].poly, 0.9), shrink(lots[j].poly, 0.9)), `lots ${i},${j} overlap at ${ft} ft`);
    }
    const edges = segs.flatMap((s) => s.pts.slice(1).map((p, i) => [s.pts[i], p]));
    for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
      assert.ok(!segsCross(edges[i][0], edges[i][1], edges[j][0], edges[j][1]), `road edges ${i},${j} cross at ${ft} ft`);
    }
  }
});

import { makeCost, shortestPath } from '../src/network.js';
test('shortestPath goes around water and returns null when walled off', () => {
  const o = plain(100);
  for (let y = 20; y < 80; y++) for (let x = 45; x < 55; x++) o.water[y * 100 + x] = 1;
  const cost = makeCost(o, new Int32Array(100 * 100).fill(-1));
  const p = shortestPath(cost, 100, 20, 50, 80, 50, 60);
  assert.ok(p && p.length > 60);
  for (const [x, y] of p) assert.ok(!o.water[y * 100 + x]);
  for (let y = 0; y < 100; y++) for (let x = 45; x < 55; x++) o.water[y * 100 + x] = 1;
  const cost2 = makeCost(o, new Int32Array(100 * 100).fill(-1));
  assert.equal(shortestPath(cost2, 100, 20, 50, 80, 50, 60), null);
});

import { doublesBack, maxTurn, routeThrough } from '../src/network.js';
test('doublesBack flags a dead-end spur and a hairpin, not a curve', () => {
  const spur = [];
  for (let x = 10; x <= 60; x++) spur.push([x, 50]);
  for (let y = 49; y >= 30; y--) spur.push([60, y]);
  for (let y = 31; y <= 50; y++) spur.push([61, y]);
  for (let x = 62; x <= 110; x++) spur.push([x, 50]);
  assert.ok(doublesBack(spur) > 0.1, 'spur should be flagged');
  const curve = [];
  for (let i = 0; i <= 120; i++) curve.push([10 + i, 50 + 12 * Math.sin(i / 20)]);
  assert.equal(doublesBack(curve), 0);
});
test('a bend off the route pulls the road through it without retracing', () => {
  const n = 160;
  const mul = new Float64Array(n * n).fill(1);
  for (let x = 0; x < n; x++) for (let d = -1; d <= 1; d++) mul[(80 + d) * n + x] = 0.25; // a cheap corridor along y = 80
  const cost = { mulOf: (c) => mul[c] };
  // a bend far off the route would need a spur or a loop: refused, never drawn
  const far = routeThrough(cost, n, [[20, 80], [80, 55], [140, 80]], 60);
  assert.ok(!far.all, 'far bend must be refused');
  assert.match(far.why, /loop back/);
  // a gentle bend near the route is accepted and passes through the point
  const ok = routeThrough(cost, n, [[20, 80], [80, 74], [140, 80]], 60);
  assert.ok(ok.all, ok.why);
  assert.ok(ok.all.some(([x, y]) => Math.hypot(x - 80, y - 74) < 1.5));
});
test('maxTurn tells a loop from a gentle curve', () => {
  const curve = [];
  for (let i = 0; i <= 150; i++) curve.push([10 + i, 50 + 12 * Math.sin(i / 25)]);
  assert.ok(maxTurn(curve) < 60);
  const loop = [];
  for (let i = 0; i <= 150; i++) { const t = i / 12; loop.push([10 + i * 0.5 + 8 * Math.cos(t), 50 + 8 * Math.sin(t)]); }
  assert.ok(maxTurn(loop) > 200);
});

import { roadExtras } from '../src/economy.js';
test('difficult ground adds a separate, switchable cost on top of the base road price', () => {
  const x = roadExtras({ steepFt: 1000, creeks: 2 });
  assert.equal(x.steep, 1000 * 45);
  assert.equal(x.creek, 2 * 25000);
  assert.equal(x.total, x.steep + x.creek);
  assert.equal(roadExtras({}).total, 0);
  const t = platTotals([], [{ lengthFt: 100, extra: 500 }], [{ newLengthFt: 200, extra: 1000 }]);
  assert.equal(t.roadCost, 300 * 90 + 1500);
  assert.equal(t.linkExtra, 1000);
});
test('after the first entrance, lot groups join each other along the shore instead of each reaching the public road', async () => {
  const { routeNetwork } = await import('../src/network.js');
  const n = 200, N = n * n;
  const z = () => new Uint8Array(N);
  const existing = z();
  for (let x = 0; x < n; x++) existing[20 * n + x] = 1; // a public road along y = 20
  const piece = (id, x0, x1) => ({ id, pts: [[x0, 60], [x1, 60]] });
  const o = {
    n, cell: 10, elev: new Float32Array(N).fill(100), acc: new Float32Array(N), level: 90, water: z(), wall: z(), noBuild: z(),
    lotMask: z(), existing,
    runs: [{ pieces: [piece(0, 20, 40)] }, { pieces: [piece(1, 80, 100)] }, { pieces: [piece(2, 140, 160)] }],
  };
  const joinsRoad = (r) => r.links.filter((l) => !l.parent).length;
  const free = routeNetwork({ ...o, entrancePenalty: 0 });
  const shore = routeNetwork(o);
  assert.equal(shore.unreachable.length, 0);
  assert.ok(joinsRoad(shore) <= 1, 'one entrance, got ' + joinsRoad(shore));
  assert.ok(joinsRoad(free) >= 2, 'without the penalty each group goes to the road');
});

test('shoreBend tells a fold from a point, whichever way the shore runs', () => {
  const line = (f) => Array.from({ length: 9 }, (_, i) => [i, f(i)]);
  const fold = line((i) => 2 * Math.sin((i / 8) * Math.PI)); // dips toward +y, which is inland
  const point = line((i) => -2 * Math.sin((i / 8) * Math.PI)); // bulges toward -y, the water
  assert.ok(shoreBend(fold, [0, 1]) > 0.05, 'fold');
  assert.ok(shoreBend(point, [0, 1]) < -0.05, 'point');
  assert.ok(Math.abs(shoreBend(line(() => 0), [0, 1])) < 0.01, 'straight shore is neither');
  // the same shapes turned and mirrored give the same answer
  const turn = (pts) => pts.map(([x, y]) => [-y, x]);
  assert.ok(shoreBend(turn(fold), [-1, 0]) > 0.05);
  assert.ok(shoreBend(turn(point), [-1, 0]) < -0.05);
  assert.ok(shoreBend(fold.slice().reverse(), [0, 1]) > 0.05);
});

// Whatever gets sold whole must match its shape: a fold is a cheaper ravine lot, a point is a peninsula lot at the premium.
test('whole-shore lots match their shape', () => {
  const n = 240, water = new Uint8Array(n * n), elev = new Float32Array(n * n), block = new Uint8Array(n * n);
  const c = n / 2, r = 60;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - c, y - c), th = Math.atan2(y - c, x - c);
    const east = Math.exp(-((th / 0.08) ** 2)), west = Math.exp(-(((Math.abs(th) - Math.PI) / 0.08) ** 2));
    water[y * n + x] = d < r + 8 * east - 8 * west ? 1 : 0;
    elev[y * n + x] = water[y * n + x] ? 95 : 100 + Math.max(0, d - r) * 0.05; // deep enough for a dock, so shallow water does not lower the price
    if (Math.abs(th) < 0.1 && d > r - 10) block[y * n + x] = 1;
    if (Math.abs(Math.abs(th) - Math.PI) < 0.1 && d > r - 24) block[y * n + x] = 1;
  }
  const { lots } = layoutLots({
    n, cell: 10, elev, water, level: 100, loops: shoreLoops(water, n), frontageFt: 100,
    blocked: (i) => water[i] === 1 || block[i] === 1,
  });
  for (const l of lots.filter((k) => k.chord)) {
    assert.ok(l.kind !== 'ravine' || l.bend > 0, 'a ravine lot only where the shore folds inland');
    if (l.kind === 'ravine') assert.ok(l.price < lotPrice(l.acres, null));
    else if (l.kind === 'peninsula') assert.ok(l.price > lotPrice(l.acres, null));
  }
});

import { askingPrice, cleanPrice } from '../src/economy.js';
test('asking price: suggested x all-lots setting, a lot price you set stays put, a sold lot keeps its sale price', () => {
  const lot = { suggested: 30000 };
  assert.equal(askingPrice(lot, 1), 30000);
  assert.equal(askingPrice(lot, 1.2), 36000);
  assert.equal(askingPrice(lot, 0.5), 15000);
  assert.equal(askingPrice({ suggested: 30000, custom: 50000 }, 1.5), 50000, 'a price set on one lot ignores the all-lots setting');
  assert.equal(askingPrice({ suggested: 30000, sold: true, soldFor: 28000, custom: 99000 }, 2), 28000, 'sold lots keep what they sold for');
  assert.equal(askingPrice({ suggested: 30000 }, 1.234), 37000, 'rounded to $500');
  assert.equal(cleanPrice('41230'), 41000);
  assert.equal(cleanPrice('abc'), null);
  assert.equal(cleanPrice('-5'), 500);
});

test('awkward lots sell for less, and say why', () => {
  assert.equal(lotUse({ taper: 1, slope: 0.05, offshoreFt: 12 }).use, 1);
  const corner = lotUse({ taper: 0.5 }), steep = lotUse({ slope: 0.35 }), shallow = lotUse({ offshoreFt: 2 });
  for (const [u, why] of [[corner, 'corner'], [steep, 'steep'], [shallow, 'shallow']]) {
    assert.ok(u.use < 0.9 && u.use >= 0.5, `${why} ${u.use}`);
    assert.equal(u.flaws[0].why, why);
  }
  const all = lotUse({ taper: 0.1, slope: 1, offshoreFt: 0 });
  assert.ok(all.use < corner.use && all.use >= 0.35 && all.flaws.length === 3);
  assert.equal(lotUse({ taper: 0.5, kind: 'peninsula' }).use, 1, 'a point keeps its premium whatever its shape');
});

test('corner factor reads the outline, whichever end is the narrow one', () => {
  assert.equal(cornerFactor([[0, 0], [10, 0], [10, 20], [0, 20]]), 1);
  const a = cornerFactor([[0, 0], [10, 0], [7, 20], [3, 20]]), b = cornerFactor([[3, 0], [7, 0], [10, 20], [0, 20]]);
  assert.ok(a < 0.8 && Math.abs(a - b) < 1e-9);
});

test('a shallow lake sells its lots for less than a deep one', () => {
  const { n, water, elev } = bowl();
  const at = (depthM) => {
    const e = elev.map((v, i) => (water[i] ? 100 - depthM : v));
    const { lots } = layoutLots({ n, cell: 10, elev: e, water, level: 100, loops: shoreLoops(water, n), frontageFt: 100, blocked: (i) => water[i] === 1 });
    return lots.reduce((a, l) => a + l.price, 0) / lots.length;
  };
  assert.ok(at(0.5) < at(5) * 0.8);
});

test('no bare shore: a wavy lake has a lot on every stretch where one fits', () => {
  const n = 240, water = new Uint8Array(n * n), elev = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - 120, y - 120), r = 60 + 5 * Math.sin(9 * Math.atan2(y - 120, x - 120));
    water[y * n + x] = d < r ? 1 : 0;
    elev[y * n + x] = d < r ? 95 : 100 + (d - r) * 0.05;
  }
  for (const ft of [75, 80, 100]) {
    const { lots, segs, joins } = layoutLots({ n, cell: 10, elev, water, level: 100, loops: shoreLoops(water, n), frontageFt: ft, blocked: (i) => water[i] === 1 });
    const { m } = lots[0], had = new Set(lots.flatMap((l) => Array.from({ length: (l.k2 ?? l.k) - l.k + 1 }, (_, i) => (l.k + i) % m)));
    assert.ok(had.size >= 0.97 * m, `${had.size} of ${m} lot widths at ${ft} ft`);
    assert.ok(joins.length <= 1, 'the road behind them is one piece');
    for (const l of lots) { assert.ok(l.price >= 500 && l.acres > 0); assert.ok(segs[l.seg].lots.includes(l.id)); }
    for (let i = 0; i < lots.length; i++) for (let j = i + 1; j < lots.length; j++) {
      if (!lots[i].chord && !lots[j].chord) assert.ok(!quadsOverlap(shrink(lots[i].poly, 0.9), shrink(lots[j].poly, 0.9)), `lots ${i},${j} overlap at ${ft} ft`);
    }
  }
});

test('a join between the two ends of one run closes the circle', () => {
  const o = plain();
  for (let x = 0; x < 200; x++) o.existing[20 * 200 + x] = 1;
  const runs = [{ pieces: [piece(0, [[60, 60], [90, 60]]), piece(1, [[90, 60], [90, 90]])] }];
  const r = routeNetwork({ ...o, runs, joins: [{ pieceA: 1, pieceB: 0, pts: [[90, 90], [60, 60]] }] });
  const loops = r.links.filter((l) => l.loop);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].run, -1, 'nothing depends on it');
});
