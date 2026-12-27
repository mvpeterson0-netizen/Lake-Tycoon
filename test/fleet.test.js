import test from 'node:test';
import assert from 'node:assert/strict';
import { makeNav, route, room, KEEP } from '../src/nav.js';
import { createFleet } from '../src/fleet.js';

const N = 90;
/** A forked lake: a wide pool with two winding arms. */
function lake() {
  const w = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const pool = Math.hypot(x - 60, y - 45) < 17, arm = x > 8 && x < 60 && Math.abs(y - 45 - 14 * Math.sin(x / 9)) < 4, creek = y > 5 && y < 45 && Math.abs(x - 62 - 4 * Math.sin(y / 5)) < 3.4;
    if (pool || arm || creek) w[y * N + x] = 1;
  }
  return w;
}
const wetAt = (w, x, y) => w[Math.floor(y) * N + Math.floor(x)] === 1;

test('a route stays clear of land and docks', () => {
  const w = lake(), dock = [{ x: 60, y: 45 }], nav = makeNav(w, N, dock), cells = nav.parts[nav.main];
  const pts = route(nav, cells[0], cells.at(-1));
  assert.ok(pts.length > 10);
  for (const [x, y] of pts) assert.ok(room(nav, x, y) >= KEEP - 0.75, `${x},${y} is ${room(nav, x, y)} from land`);
  assert.equal(route(nav, cells[0], -1), null);
});

test('boats leave their docks, never touch land, and as many are out as the town has', () => {
  const w = lake(), f = createFleet(3), docks = [];
  for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.28, dx = -Math.cos(a), dy = -Math.sin(a), x = 60 + Math.cos(a) * 14.6, y = 45 + Math.sin(a) * 14.6; if (wetAt(w, x + dx * -1.5, y + dy * -1.5)) docks.push({ id: i, x, y, a: Math.atan2(dy, dx) - Math.PI / 2, dx, dy, tone: 0.5 }); }
  f.setWater(w, N, []);
  f.setDocks(docks);
  f.want = 9;
  let most = 0, moved = 0, home = 0;
  const seen = new Set();
  for (let i = 0; i < 12000; i++) {
    f.step(1 / 30);
    most = Math.max(most, f.boats.length);
    home += [...f.docks.values()].filter((d) => d.back && !d.out).length > 0 ? 1 : 0;
    for (const b of f.boats) {
      seen.add(b.id);
      if (b.v > 0.3) moved++;
      const c = Math.cos(b.a), s = Math.sin(b.a);
      for (const [u, v] of [[0, 0.42], [0, -0.38], [0.17, 0], [-0.17, 0]]) assert.ok(wetAt(w, b.x + u * c - v * s, b.y + u * s + v * c), `boat ${b.id} (${b.mode}) on land at ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
    }
  }
  assert.ok(most >= 9 && most <= 12, `${most} out`);
  assert.ok(moved > 30000, 'boats keep moving');
  assert.ok(seen.size > 15, `${seen.size} trips`);
  assert.ok(home > 0, 'some came back to their dock');
});

test('fewer boats wanted: the rest go home', () => {
  const f = createFleet(5);
  f.setWater(lake(), N, []); f.setDocks([]);
  f.want = 12; f.fill();
  assert.equal(f.boats.length, 12);
  f.want = 2;
  for (let i = 0; i < 9000; i++) f.step(1 / 20);
  assert.ok(f.boats.length <= 4, `${f.boats.length} left`);
});

test('a drained or tiny lake has no boats and nothing breaks', () => {
  const f = createFleet(5);
  f.setWater(new Uint8Array(N * N), N, []); f.setDocks([]); f.want = 5; f.fill(); f.step(0.1);
  assert.equal(f.boats.length, 0);
});
