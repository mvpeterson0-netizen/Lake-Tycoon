import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeDem, summarise, gradeWord, estimateLots, MIN_LAKE_ACRES, START_RESERVE } from '../src/gradecalc.js';
import { STARTER_GRANT } from '../src/constants.js';

// A north-south valley that drains south, with a steady floor slope and 6% side slopes.
function valley(n = 300, sideSlope = 0.6) {
  const elev = new Float32Array(n * n);
  let min = Infinity, max = -Infinity;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = 200 + sideSlope * Math.abs(x - n / 2) + 0.08 * (n - y);
      elev[y * n + x] = v;
      min = Math.min(min, v); max = Math.max(max, v);
    }
  }
  return { n, cell: 10, elev, min, max, lat: 42, lon: -93, size: n * 10, roads: [], noBuild: null };
}

test('a valley gets a lake the grant can pay for, growing with the dam', () => {
  const g = gradeDem(valley());
  assert.equal(g.status, 'ok');
  assert.ok(g.afford.acres >= MIN_LAKE_ACRES);
  assert.ok(g.afford.total <= STARTER_GRANT * (1 - START_RESERVE) + 1);
  const ok = g.rows.filter((r) => r.status === 'ok');
  for (let i = 1; i < ok.length; i++) assert.ok(ok[i].acres >= ok[i - 1].acres - 1e-6, 'bigger dam, bigger lake');
  for (let i = 1; i < ok.length; i++) assert.ok(ok[i].damCost >= ok[i - 1].damCost, 'bigger dam, higher dam cost');
});

test('a smaller grant gives a smaller or equal lake, and can become too costly', () => {
  const dem = valley();
  const big = gradeDem(dem, STARTER_GRANT), small = gradeDem(dem, STARTER_GRANT / 20);
  assert.ok(!small.afford || small.afford.acres <= big.afford.acres);
  const tiny = gradeDem(dem, 1000);
  assert.equal(tiny.status, 'too-costly');
  assert.equal(gradeWord(tiny).word, 'Needs a bigger grant'); // a real grant buys a lake here
  const steep = { ...tiny, rows: tiny.rows.map((r) => ({ ...r, total: r.total + 1e9 })) };
  assert.equal(gradeWord(steep).word, 'Too costly to start');
});

test('the tapped spot on an existing lake is reported, not graded', () => {
  const dem = valley();
  dem.noBuild = new Uint8Array(dem.n * dem.n).fill(1);
  assert.equal(gradeDem(dem).status, 'existing-lake');
});

test('summarise reads the cost curve: between two heights, never above the budget', () => {
  const row = (ft, acres, total, status = 'ok') => ({ ft, status, acres, shoreMi: acres / 20, total, lots: Math.floor(acres), damCost: total });
  const rows = [row(5, 12, 600000), row(10, 40, 1500000), row(20, 100, 4000000)];
  const s = summarise(rows, 3000000);
  assert.equal(s.status, 'ok');
  assert.equal(s.at10.ft, 10);
  assert.equal(s.afford.open, false);
  assert.ok(s.afford.acres > 40 && s.afford.acres < 100);
  assert.ok(s.afford.total <= s.budget + 1);
  assert.ok(s.grow && s.grow.ft === 20 && s.grow.acres === 100 && s.grow.tier === 0, 'a taller dam later makes the lake bigger');
  assert.ok(gradeWord(s).word);
  assert.equal(summarise([row(5, 12, 5000000)], 3000000).status, 'too-costly');
  assert.equal(summarise([row(5, 4, 1000)], 3000000).status, 'no-lake'); // under the minimum useful size
  // a lake that reaches the edge of the survey is flagged open instead of pretending to be exact
  const open = summarise([row(5, 60, 1000000, 'edge')], 3000000);
  assert.ok(open.open && open.afford.open);
});

test('lot estimate follows shoreline and prices the shore land', () => {
  const a = estimateLots(1), b = estimateLots(2);
  assert.ok(b.lots >= 2 * a.lots - 1);
  assert.ok(b.landCost > a.landCost);
  assert.equal(estimateLots(0).lots, 0);
});
