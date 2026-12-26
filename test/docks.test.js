import test from 'node:test';
import assert from 'node:assert/strict';
import { wetness, planDock, dockPoints, waterLoops, RAMP } from '../src/docks.js';

const N = 60;
const lake = (f) => { const w = new Uint8Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) w[y * N + x] = f(x + 0.5, y + 0.5) ? 1 : 0; return w; };
const front = (x, y, dx, dy) => [-1, -0.5, 0, 0.5, 1].map((t) => [x - dy * t, y + dx * t, Math.abs(t)]);
const onWater = (d, wet) => dockPoints(d).every((p) => (p.kind === 'deck' && p.out < 0.05 ? p.out >= -RAMP - 1e-9 : wet(p.x, p.y) > 0.5));

test('every part of a dock and boat is on the water, round a lake at every size and angle', () => {
  for (const r of [3, 5, 9, 16]) {
    const w = lake((x, y) => Math.hypot(x - 30, y - 30) < r + 1.2 * Math.sin(Math.atan2(y - 30, x - 30) * 5)), wet = wetness(w, N);
    let made = 0;
    for (let k = 0; k < 24; k++) for (let level = 1; level <= 4; level++) {
      const a = (k / 24) * Math.PI * 2, dx = -Math.cos(a), dy = -Math.sin(a);
      const d = planDock(front(30 - dx * r, 30 - dy * r, dx, dy), [dx, dy], level, k % 2 ? 1 : -1, wet);
      if (d) { made++; assert.ok(onWater(d, wet), `r ${r} k ${k} level ${level}`); }
    }
    assert.ok(made > (r > 4 ? 80 : 0), `r ${r}: ${made} docks`);
  }
});
test('no dock without water, and none across an inlet too narrow for one', () => {
  const dry = wetness(lake(() => false), N), slit = wetness(lake((x) => x > 30 && x < 31), N);
  assert.equal(planDock(front(30, 30, 1, 0), [1, 0], 4, 1, dry), null);
  assert.equal(planDock(front(30, 30, 1, 0), [1, 0], 1, 1, slit), null);
});
test('docks keep clear of ones already there', () => {
  const wet = wetness(lake((x) => x > 30), N), f = front(30, 30, 1, 0), a = planDock(f, [1, 0], 4, 1, wet), taken = dockPoints(a);
  const b = planDock(front(30, 31, 1, 0), [1, 0], 4, 1, wet, taken);
  if (b) for (const p of dockPoints(b)) assert.ok(taken.every((t) => Math.abs(t.x - p.x) >= 0.45 || Math.abs(t.y - p.y) >= 0.45));
});
test('the shoreline comes back as closed loops round the water, islands included', () => {
  const w = lake((x, y) => { const d = Math.hypot(x - 30, y - 30); return d < 15 && d > 5; }), loops = waterLoops(w, N, wetness(w, N));
  assert.equal(loops.length, 2);
  for (const l of loops) for (const [x, y] of l) { const d = Math.hypot(x - 30, y - 30); assert.ok(Math.min(Math.abs(d - 15), Math.abs(d - 5)) < 0.8); }
});
