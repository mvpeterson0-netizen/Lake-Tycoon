import test from 'node:test';
import assert from 'node:assert/strict';
import { placeDam, computeLake } from '../src/flood.js';

// Synthetic valley: a U-shaped trough running north->south that slopes
// down toward the south (+y), 100x100 cells of 10 m.
function valley() {
  const n = 100;
  const elev = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const across = Math.abs(x - 50) * 10; // metres from valley axis
      elev[y * n + x] = 300 - y * 0.2 + across * 0.1 + (across > 80 ? (across - 80) * 0.5 : 0);
    }
  }
  return { n, cell: 10, elev };
}

test('dam is placed across the valley, upstream is north', () => {
  const dem = valley();
  const dam = placeDam(dem, 50, 60, 12, 40);
  assert.ok(dam.n.y < -0.5, 'upstream points north (negative y)');
  assert.ok(Math.abs(dam.a.x - dam.b.x) > 5, 'wall spans across valley');
});

test('taller dam floods more acres, no leak while valley walls hold', () => {
  const dem = valley();
  const dam = placeDam(dem, 50, 60, 12, 40);
  const low = computeLake(dem, dam, 2);
  const high = computeLake(dem, dam, 6);
  assert.ok(high.acres > low.acres && low.acres > 0);
  assert.ok(high.shorelineMiles > low.shorelineMiles);
  assert.ok(high.cost > low.cost);
  assert.equal(high.status, 'ok');
});

test('zero height gives a dry result', () => {
  const dem = valley();
  const dam = placeDam(dem, 50, 60, 12, 40);
  assert.equal(computeLake(dem, dam, 0).status, 'dry');
});

test('water wrapping around a too-short dam is flagged', () => {
  const dem = valley();
  const dam = placeDam(dem, 50, 60, 12, 40);
  dam.a = { x: 49, y: 60 }; dam.b = { x: 51, y: 60 };
  const r = computeLake(dem, dam, 15);
  assert.notEqual(r.status, 'ok');
});
