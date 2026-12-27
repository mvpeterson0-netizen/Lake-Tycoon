// Where a boat can go. Works on the lake's water cells (10 m): how far each one is from land, docks and piers, and routes that stay
// clear of all of them. No screen code.

export const KEEP = 2; // cells from the middle of a route to the nearest land or dock cell

/** `water`: 0/1 per cell of an n x n grid. `solid`: points [{ x, y }] a boat must keep clear of besides land (docks, piers). */
export function makeNav(water, n, solid = []) {
  let x0 = n, y0 = n, x1 = -1, y1 = -1;
  for (let i = 0; i < n * n; i++) if (water[i]) {
    const x = i % n, y = (i / n) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
  x0--; y0--; x1++; y1++; // a rim of land all round
  const w = x1 - x0 + 1, h = y1 - y0 + 1, far = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x + x0, Y = y + y0;
    far[y * w + x] = X >= 0 && Y >= 0 && X < n && Y < n && water[Y * n + X] ? 1e6 : 0;
  }
  for (const p of solid) {
    const x = Math.floor(p.x) - x0, y = Math.floor(p.y) - y0;
    if (x >= 0 && y >= 0 && x < w && y < h) far[y * w + x] = 0;
  }
  const near = (i, j, d) => { if (far[j] + d < far[i]) far[i] = far[j] + d; };
  for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; near(i, i - 1, 1); near(i, i - w, 1); near(i, i - w - 1, 1.41); near(i, i - w + 1, 1.41); }
  for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; near(i, i + 1, 1); near(i, i + w, 1); near(i, i + w + 1, 1.41); near(i, i + w - 1, 1.41); }

  // separate stretches of open water, the largest first
  const part = new Int32Array(w * h).fill(-1), parts = [];
  for (let s = 0; s < w * h; s++) {
    if (part[s] >= 0 || far[s] < KEEP) continue;
    const cells = [s];
    part[s] = parts.length;
    for (let q = 0; q < cells.length; q++) for (const d of [1, -1, w, -w]) { const j = cells[q] + d; if (part[j] < 0 && far[j] >= KEEP) { part[j] = parts.length; cells.push(j); } }
    parts.push(cells);
  }
  const nav = { w, h, x0, y0, far, part, parts, main: parts.reduce((b, c, i) => (c.length > (parts[b]?.length || 0) ? i : b), 0) };
  nav.cost = new Int32Array(w * h); nav.from = new Int32Array(w * h); nav.seen = new Int32Array(w * h); nav.turn = 0;
  return nav;
}
export const cellAt = (nav, x, y) => {
  const i = Math.floor(x) - nav.x0, j = Math.floor(y) - nav.y0;
  return i < 0 || j < 0 || i >= nav.w || j >= nav.h ? -1 : j * nav.w + i;
};
export const middle = (nav, i) => [(i % nav.w) + nav.x0 + 0.5, ((i / nav.w) | 0) + nav.y0 + 0.5];
/** Distance to the nearest land or dock, smoothed between cells. */
export function room(nav, x, y) {
  const px = x - nav.x0 - 0.5, py = y - nav.y0 - 0.5, i = Math.floor(px), j = Math.floor(py);
  if (i < 0 || j < 0 || i >= nav.w - 1 || j >= nav.h - 1) return 0;
  const f = px - i, g = py - j, k = j * nav.w + i, F = nav.far;
  return (F[k] * (1 - f) + F[k + 1] * f) * (1 - g) + (F[k + nav.w] * (1 - f) + F[k + nav.w + 1] * f) * g;
}
/** The open-water cell nearest to a point, within `reach` cells and in a straight clear line over the water, or -1. */
export function openNear(nav, x, y, reach = 5) {
  let best = -1, bd = reach;
  for (let j = Math.floor(y - reach); j <= y + reach; j++) for (let i = Math.floor(x - reach); i <= x + reach; i++) {
    const c = cellAt(nav, i, j), d = Math.hypot(i + 0.5 - x, j + 0.5 - y);
    if (c < 0 || nav.part[c] < 0 || d >= bd) continue;
    let ok = true;
    for (let t = 0.2; t < 1 && ok; t += 0.2) { const k = cellAt(nav, x + (i + 0.5 - x) * t, y + (j + 0.5 - y) * t); ok = k >= 0 && (nav.far[k] >= 1 || t < 0.45); }
    if (ok) { best = c; bd = d; }
  }
  return best;
}
/** A route between two cells of the same stretch as points [x, y], keeping toward the middle of the water. Null when there is none. */
export function route(nav, a, b) {
  const { w, far, part, cost, from, seen } = nav;
  if (a < 0 || b < 0 || part[a] < 0 || part[a] !== part[b]) return null;
  const mark = ++nav.turn, buckets = [[b]], price = (i) => (far[i] < 3 ? 34 : far[i] < 5 ? 17 : far[i] < 8 ? 12 : 10);
  cost[b] = 0; seen[b] = mark; from[b] = b;
  search: for (let c = 0, idle = 0; idle < 64; c++) {
    const list = buckets[c];
    if (!list) { idle++; continue; }
    idle = 0;
    for (let q = 0; q < list.length; q++) {
      const i = list[q];
      if (cost[i] !== c) continue;
      if (i === a) break search;
      for (const [d, k] of [[1, 1], [-1, 1], [w, 1], [-w, 1], [w + 1, 1.41], [w - 1, 1.41], [1 - w, 1.41], [-w - 1, 1.41]]) {
        const j = i + d;
        if (part[j] !== part[a]) continue;
        const v = c + Math.round(price(j) * k);
        if (seen[j] === mark && cost[j] <= v) continue;
        seen[j] = mark; cost[j] = v; from[j] = i;
        (buckets[v] ||= []).push(j);
      }
    }
    buckets[c] = null;
  }
  if (seen[a] !== mark) return null;
  let pts = [middle(nav, a)];
  for (let i = a; i !== b;) { i = from[i]; pts.push(middle(nav, i)); }
  for (let k = 0; k < 14; k++) pts = pts.map((p, i) => { // rounds the corners, never closer to land than the route allows
    if (!i || i === pts.length - 1) return p;
    const q = [(pts[i - 1][0] + 2 * p[0] + pts[i + 1][0]) / 4, (pts[i - 1][1] + 2 * p[1] + pts[i + 1][1]) / 4];
    return room(nav, q[0], q[1]) >= Math.min(KEEP - 0.3, room(nav, p[0], p[1])) ? q : p;
  });
  return pts;
}
