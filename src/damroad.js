// Roads at a dam run along its top, never through the water beside it. Pure functions in DEM cell units, no screen code.
import { smoothPath } from './network.js';

const REACH = 14; // cells: a wet stretch of road this close to a dam belongs on the dam

/** The road `pts` with its stretch through the water beside `dam` moved onto the dam's top, or null when there is nothing to move.
 *  `water` and `wall` are masks of the n x n grid; `avoid(x, y)` marks ground to keep off where possible (lots). */
export function overDam(pts, dam, { n, water, wall, avoid = () => false }) {
  if (!pts || pts.length < 2) return null;
  const P = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
    for (let s = 1; s <= k; s++) P.push([ax + ((bx - ax) * s) / k, ay + ((by - ay) * s) / k]);
  }
  const at = (x, y) => Math.round(y) * n + Math.round(x), wet = (x, y) => water[at(x, y)] === 1 && !wall[at(x, y)];
  const vx = dam.b.x - dam.a.x, vy = dam.b.y - dam.a.y, L = Math.hypot(vx, vy);
  if (L < 3) return null;
  const crest = (d) => [dam.a.x + (vx * d) / L, dam.a.y + (vy * d) / L]; // d = cells from the dam's first end
  const along = ([x, y]) => ((x - dam.a.x) * vx + (y - dam.a.y) * vy) / L;
  const off = (p) => { const c = crest(Math.max(0, Math.min(L, along(p)))); return Math.hypot(p[0] - c[0], p[1] - c[1]); };
  // the stretch in the water beside this dam
  let i0 = -1, i1 = -1;
  P.forEach((p, i) => { if (wet(...p) && off(p) < REACH) { if (i0 < 0) i0 = i; i1 = i; } });
  if (i0 < 1 || i1 > P.length - 2 || i1 - i0 < 2) return null;
  // where the lake touches the dam
  let w0 = -1, w1 = -1;
  for (let d = 0; d <= L; d += 0.5) {
    const [x, y] = crest(d);
    if ([1.5, 2.5, -1.5, -2.5].some((k) => wet(x + dam.n.x * k, y + dam.n.y * k))) { if (w0 < 0) w0 = d; w1 = d; }
  }
  if (w0 < 0) return null;
  const flip = along(P[i0]) > along(P[i1]);
  if (Math.abs(along(P[i0]) - along(P[i1])) < 0.4 * (w1 - w0)) return null; // comes back out on the side it went in: an inlet, not the dam
  const line = (a, b) => { const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))), o = []; for (let s = 0; s <= k; s++) o.push([a[0] + ((b[0] - a[0]) * s) / k, a[1] + ((b[1] - a[1]) * s) / k]); return o; };
  const turn = (a, b, c) => { // 0 straight on .. 1 right back
    const ux = b[0] - a[0], uy = b[1] - a[1], wx = c[0] - b[0], wy = c[1] - b[1], l = Math.hypot(ux, uy) * Math.hypot(wx, wy);
    return l < 1e-6 ? 0 : (1 - (ux * wx + uy * wy) / l) / 2;
  };
  /** Leave the road at one of its last dry points and climb onto the dam: the shortest dry way without a sharp turn. `R` = the road up to the water. */
  const climb = (R, low) => {
    let best = null;
    const mid = crest((w0 + w1) / 2);
    for (let i = R.length - 1; i >= Math.max(0, R.length - 30); i--) for (let d = low ? 0 : w1; d <= (low ? w0 : L) + 1e-9; d += 0.5) {
      const c = crest(d), way = line(R[i], c);
      if (way.some(([x, y]) => wet(x, y))) continue;
      const cost = (R.length - 1 - i) * 0.35 + way.length + Math.abs(d - (low ? w0 : w1)) + 8 * turn(R[Math.max(0, i - 3)], R[i], c) + 8 * turn(R[i], c, mid) + 3 * way.filter(([x, y]) => avoid(x, y)).length;
      if (!best || cost < best.cost) best = { cost, i, d, way };
    }
    return best;
  };
  const A = climb(P.slice(0, i0), !flip), B = climb(P.slice(i1 + 1).reverse(), flip);
  if (!A || !B) return null;
  const raw = [...P.slice(0, A.i), ...A.way, ...line(crest(A.d), crest(B.d)).slice(1, -1), ...B.way.slice().reverse(), ...P.slice(P.length - B.i)];
  const soft = smoothPath(raw, 2);
  return soft.some(([x, y]) => wet(x, y)) ? raw : soft;
}
