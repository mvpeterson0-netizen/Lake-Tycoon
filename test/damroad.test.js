import test from 'node:test';
import assert from 'node:assert/strict';
import { overDam } from '../src/damroad.js';
import { placeDam, computeLake, damCells, copyDam } from '../src/flood.js';
import * as G from '../src/grow.js';

// A lake above a dam along y = 40 from x = 10 to 70; the water touches it from x = 20 to 60.
const n = 80, dam = { a: { x: 10, y: 40 }, b: { x: 70, y: 40 }, n: { x: 0, y: -1 } };
const water = new Uint8Array(n * n), wall = new Uint8Array(n * n);
for (let y = 10; y < 40; y++) for (let x = 20; x <= 60; x++) water[y * n + x] = 1;
for (let x = 10; x <= 70; x++) for (const y of [39, 40, 41]) { wall[y * n + x] = 1; water[y * n + x] = 0; }
const wetLen = (pts) => {
  let c = 0; // tenths of each piece
  for (let i = 1; i < pts.length; i++) for (let k = 0; k < 10; k++) {
    const x = Math.round(pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / 10), y = Math.round(pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / 10);
    if (water[y * n + x] && !wall[y * n + x]) c++;
  }
  return c;
};
test('a lake road that cut through the water beside the dam runs over its top', () => {
  const road = [[14, 15], [16, 30], [40, 34], [64, 30], [66, 15]], out = overDam(road, dam, { n, water, wall });
  assert.ok(wetLen(road) > 10, String(wetLen(road)));
  assert.ok(wetLen(out) < 4, 'less than half a cell'); // where the crest meets the bank
  assert.deepEqual([out[0], out.at(-1)], [road[0], road.at(-1)], 'its ends stay put');
  assert.ok(out.some(([x, y]) => Math.abs(x - 40) < 1 && Math.abs(y - 40) < 1.5), 'along the crest');
  assert.ok(wetLen(overDam(road.slice().reverse(), dam, { n, water, wall })) < 4, 'either way round');
});
test('roads that are dry, or cross water elsewhere, are left alone', () => {
  assert.equal(overDam([[14, 10], [15, 41], [65, 41], [66, 10]], dam, { n, water, wall }), null);
  assert.equal(overDam([[14, 15], [40, 15], [66, 15]], dam, { n, water, wall }), null);
});

// A side valley (from the west) meeting a long river valley that runs south; the river leaves the map at both ends.
const river = () => {
  const N = 200, elev = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const main = 300 - y * 0.02 + Math.abs(x - 130) * 0.8, side = 298 + Math.max(0, 124 - x) * 0.12 + Math.abs(y - 100) * 0.9;
    elev[y * N + x] = Math.min(main, x < 130 ? side : Infinity, 330);
  }
  return { n: N, cell: 10, elev };
};
test('where the river would carry the lake off the survey, an upper dam ends it', () => {
  const dem = river(), first = placeDam(dem, 105, 100, 12, 60), lake = computeLake(dem, first, 6);
  assert.equal(lake.status, 'ok');
  const next = G.growDam(dem, lake.level, 130, 130);
  assert.equal(G.growLake(dem, next, lake.level, lake.water).status, 'edge');
  const u = G.upperDam(dem, next, lake.level, lake.water, 1e9, undefined, 10), both = { ...next, up: u.up };
  const big = G.growLake(dem, both, lake.level, lake.water);
  assert.equal(big.status, 'ok');
  assert.ok(big.addedAcres > 10 && big.upCost > 0);
  assert.ok((u.up.a.y + u.up.b.y) / 2 < 100, 'further up the river than the side valley');
  assert.equal(damCells(dem, both).length, damCells(dem, next).length + damCells(dem, u.up).length);
  const s = G.suggestDam(dem, first, lake.level, lake.water, 1e9, undefined, 15, true);
  assert.ok(s?.up, 'and the suggestion brings one along');
  const held = computeLake(dem, { ...both, up: { ...u.up, built: true } }, G.growHeight(dem, next, lake.level));
  assert.ok(held.upCost === 0 && held.upHeld > 0 && held.damCost < big.damCost, 'one that already stands is not paid for twice');
  const moved = copyDam(both, 5);
  assert.equal(moved.up.a.x, u.up.a.x + 5);
});
