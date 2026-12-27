// Lot layout around a lake shore, plus suggested roads along the back of the lots.
// Pure functions on plain arrays so they can be tested in node. Coordinates are DEM cell units
// (1 cell = dem.cell metres, x right, y down) unless a name says otherwise.
import {
  M_PER_FT, SQM_PER_ACRE, LOT_PRICE_PER_ACRE, LOT_FULL_ACRES, LOT_EXTRA_PER_ACRE, PREMIUM_PENINSULA, PREMIUM_VIEW, ROAD_SEGMENT_M, ROAD_WIDTH_M,
  lotDepthFt, RING_GAP_MAX_UNITS, CHORD_MAX_M, BRIDGE_MAX_M, RAVINE_MAX_UNITS, RAVINE_PRICE_FACTOR, RAVINE_MIN_SIZE, ODD_LOT_MIN_SIZE,
  LOT_USE_MIN, CORNER_FROM, CORNER_FULL, CORNER_SHARE, STEEP_LOT_FROM, STEEP_LOT_FULL, STEEP_LOT_SHARE,
  SHALLOW_FROM_FT, SHALLOW_FULL_FT, SHALLOW_SHARE, SHALLOW_REACH_M,
} from './constants.js';

/** Closed shoreline loops of a 0/1 water mask (marching squares on a lightly blurred mask). */
export function shoreLoops(mask, n) {
  const f = new Float32Array(n * n);
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += mask[(y + dy) * n + x + dx];
      f[y * n + x] = s / 9;
    }
  }
  const LV = 0.5;
  const pt = new Map(); // edge id -> [x, y]
  const adj = new Map(); // edge id -> neighbour edge ids
  const edgeId = (x, y, vertical) => (y * n + x) * 2 + (vertical ? 1 : 0);
  const cross = (id, x, y, vertical) => {
    if (pt.has(id)) return;
    const a = f[y * n + x], b = vertical ? f[(y + 1) * n + x] : f[y * n + x + 1];
    const t = (LV - a) / (b - a);
    pt.set(id, vertical ? [x, y + t] : [x + t, y]);
  };
  const link = (a, b) => {
    (adj.get(a) || adj.set(a, []).get(a)).push(b);
    (adj.get(b) || adj.set(b, []).get(b)).push(a);
  };
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const tl = f[y * n + x] >= LV, tr = f[y * n + x + 1] >= LV;
      const bl = f[(y + 1) * n + x] >= LV, br = f[(y + 1) * n + x + 1] >= LV;
      if (tl === tr && tr === bl && bl === br) continue;
      const E = [];
      if (tl !== tr) { const id = edgeId(x, y, false); cross(id, x, y, false); E.push(['T', id]); }
      if (tr !== br) { const id = edgeId(x + 1, y, true); cross(id, x + 1, y, true); E.push(['R', id]); }
      if (bl !== br) { const id = edgeId(x, y + 1, false); cross(id, x, y + 1, false); E.push(['B', id]); }
      if (tl !== bl) { const id = edgeId(x, y, true); cross(id, x, y, true); E.push(['L', id]); }
      const g = (k) => E.find((e) => e[0] === k)[1];
      if (E.length === 2) link(E[0][1], E[1][1]);
      else if (E.length === 4) {
        const centre = (f[y * n + x] + f[y * n + x + 1] + f[(y + 1) * n + x] + f[(y + 1) * n + x + 1]) / 4 >= LV;
        const tlIn = tl;
        if (centre === tlIn) { link(g('T'), g('R')); link(g('B'), g('L')); }
        else { link(g('T'), g('L')); link(g('B'), g('R')); }
      }
    }
  }
  const seen = new Set();
  const loops = [];
  for (const [start, nb] of adj) {
    if (seen.has(start) || nb.length !== 2) continue;
    const ids = [start];
    seen.add(start);
    let prev = start, cur = nb[0], closed = false, ok = true;
    for (let guard = 0; guard < adj.size + 2; guard++) {
      if (cur === start) { closed = true; break; }
      const nn = adj.get(cur);
      if (seen.has(cur) || !nn || nn.length !== 2) { ok = false; break; }
      seen.add(cur);
      ids.push(cur);
      const next = nn[0] === prev ? nn[1] : nn[0];
      prev = cur; cur = next;
    }
    if (closed && ok && ids.length >= 12) loops.push(ids.map((id) => pt.get(id)));
  }
  return loops;
}

function smoothLoop(P, passes = 2) {
  let cur = P;
  for (let p = 0; p < passes; p++) {
    const m = cur.length;
    cur = cur.map((_, i) => {
      let x = 0, y = 0;
      for (let k = -2; k <= 2; k++) { const q = cur[(i + k + m) % m]; x += q[0]; y += q[1]; }
      return [x / 5, y / 5];
    });
  }
  return cur;
}

/** Evenly spaced points around a closed loop. */
function resample(P, step) {
  const m = P.length;
  const cum = [0];
  for (let i = 0; i < m; i++) {
    const a = P[i], b = P[(i + 1) % m];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const L = cum[m];
  const count = Math.floor(L / step);
  if (count < 3) return null;
  const out = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const s = (k * L) / count;
    while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const a = P[j], b = P[(j + 1) % m];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/** Points around a loop that already has lots on part of it: every open stretch between them is divided evenly, so new lots start right beside the old ones.
 *  Returns { P, open: [{ i0, i1, before, after }] } (point indexes, and the ids of the lots at either side), or null when no lot touches the loop. */
function resampleOpen(dense, step, lots) {
  const Q = resample(dense, 0.25);
  if (!Q) return null;
  const m = Q.length, who = Q.map(([x, y]) => {
    for (const l of lots) {
      if (Math.abs(x - l.box[0]) > l.box[2] || Math.abs(y - l.box[1]) > l.box[2]) continue;
      for (let i = 0; i < l.poly.length; i++) {
        const [ax, ay] = l.poly[i], [bx, by] = l.poly[(i + 1) % l.poly.length], vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
        const t = ((x - ax) * vx + (y - ay) * vy) / l2;
        if (t > 0 && t < 1 && Math.hypot(x - ax - vx * t, y - ay - vy * t) < 1) return l.id;
      }
    }
    return -1;
  });
  const first = who.findIndex((w, i) => w >= 0 && who[(i + 1) % m] !== w);
  if (first < 0) return null;
  const P = [], open = [];
  for (let k = 1; k <= m;) { // walk once round, starting where a lot ends
    const free = who[(first + k) % m] < 0;
    let e = k;
    while (e <= m && (who[(first + e) % m] < 0) === free) e++;
    const len = (e - k) * 0.25, parts = Math.max(1, Math.round(len / step)), i0 = P.length;
    if (!free || len < 0.6 * step) { if (free || !P.length || len > step) P.push(Q[(first + k) % m]); if (len > 1.6 * step) for (let j = 1; j < parts; j++) P.push(Q[(first + k + Math.round((j * (e - k)) / parts)) % m]); k = e; continue; }
    for (let j = 0; j < parts; j++) P.push(Q[(first + k + Math.round((j * (e - k)) / parts)) % m]);
    open.push({ i0, i1: P.length, before: who[(first + k - 1) % m], after: who[(first + e) % m] });
    k = e;
  }
  return P.length < 3 ? null : { P, open };
}

// ---- small geometry helpers (convex quads and segments) ----
const cross2 = (ax, ay, bx, by) => ax * by - ay * bx;
/** Proper crossing of segments p-q and r-s (touching at an end does not count). */
export function segsCross(p, q, r, s) {
  const d1 = cross2(q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1]);
  const d2 = cross2(q[0] - p[0], q[1] - p[1], s[0] - p[0], s[1] - p[1]);
  const d3 = cross2(s[0] - r[0], s[1] - r[1], p[0] - r[0], p[1] - r[1]);
  const d4 = cross2(s[0] - r[0], s[1] - r[1], q[0] - r[0], q[1] - r[1]);
  const eps = 1e-9;
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}
function pointInQuad(x, y, q) {
  let c = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    if ((q[i][1] > y) !== (q[j][1] > y) && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c;
  }
  return c;
}
function segHitsQuad(a, b, q) {
  if (pointInQuad(a[0], a[1], q) || pointInQuad(b[0], b[1], q)) return true;
  for (let i = 0; i < q.length; i++) if (segsCross(a, b, q[i], q[(i + 1) % q.length])) return true;
  return false;
}
export function quadsOverlap(a, b) {
  for (const q of [a, b]) { // separating axis test
    for (let i = 0; i < q.length; i++) {
      const [x0, y0] = q[i], [x1, y1] = q[(i + 1) % q.length];
      const nx = y1 - y0, ny = x0 - x1;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, y] of a) { const d = x * nx + y * ny; if (d < a0) a0 = d; if (d > a1) a1 = d; }
      for (const [x, y] of b) { const d = x * nx + y * ny; if (d < b0) b0 = d; if (d > b1) b1 = d; }
      if (a1 <= b0 || b1 <= a0) return false;
    }
  }
  return true;
}
export const shrink = (q, f) => {
  const cx = q.reduce((a, p) => a + p[0], 0) / q.length, cy = q.reduce((a, p) => a + p[1], 0) / q.length;
  return q.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f]);
};

const polyArea = (q) => {
  let a = 0;
  for (let i = 0; i < q.length; i++) {
    const [x0, y0] = q[i], [x1, y1] = q[(i + 1) % q.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
};

/**
 * Lay lots (frontage on the water, depth inland) around every shoreline loop, then suggested road
 * segments behind them. `blocked(x, y)` says whether a cell cannot hold a lot (water, dam, existing lake, road).
 * Returns { lots, segs, joins, apart, ends }.
 */
/** How the shore bends between its two ends: > 0 folds inland (a ravine, bay or inlet), < 0 bulges toward the water (a point).
 *  win = shore points in order, inland = a vector pointing away from the water. Scale free: the mean offset from the straight line
 *  between the ends, as a share of that line's length. */
export function shoreBend(win, inland) {
  const ex = win[win.length - 1][0] - win[0][0], ey = win[win.length - 1][1] - win[0][1], el = Math.hypot(ex, ey) || 1;
  let px = -ey / el, py = ex / el;
  if (px * inland[0] + py * inland[1] < 0) { px = -px; py = -py; }
  let dsum = 0;
  for (const q of win) dsum += (q[0] - win[0][0]) * px + (q[1] - win[0][1]) * py;
  return dsum / win.length / el;
}

/** How far a lot narrows from one end to the other: shorter / longer of its shore edge and road edge (1 = square, small = a tight corner).
 *  `poly` is a four-cornered outline in order: two corners on one edge, then the two on the opposite edge. */
export function lotTaper(poly) {
  const a = Math.hypot(poly[1][0] - poly[0][0], poly[1][1] - poly[0][1]), b = Math.hypot(poly[3][0] - poly[2][0], poly[3][1] - poly[2][1]);
  return Math.min(a, b) / (Math.max(a, b) || 1);
}
/** Price factor (0..1) of a lot outline for being a tight corner. The same rule for every row of lots. */
export const cornerFactor = (poly) => lotUse({ taper: lotTaper(poly) }).use;

/** What an awkward lot is worth as a share of its ordinary price, and why.
 *  taper = shorter / longer of the shore edge and the road edge (a tight corner), slope = rise from the shore to the road,
 *  offshoreFt = deepest water near the shore. Points keep their premium whatever their shape.
 *  Returns { use, flaws } with flaws as [{ why: 'corner' | 'steep' | 'shallow', share }], worst first. */
export function lotUse({ taper = 1, slope = 0, offshoreFt = Infinity, kind = null }) {
  const share = (v, from, full, least) => 1 - (1 - least) * Math.max(0, Math.min(1, (v - from) / (full - from)));
  const flaws = [
    { why: 'corner', share: kind === 'peninsula' ? 1 : share(taper, CORNER_FROM, CORNER_FULL, CORNER_SHARE) },
    { why: 'steep', share: share(slope, STEEP_LOT_FROM, STEEP_LOT_FULL, STEEP_LOT_SHARE) },
    { why: 'shallow', share: share(offshoreFt, SHALLOW_FROM_FT, SHALLOW_FULL_FT, SHALLOW_SHARE) },
  ].filter((f) => f.share < 0.95).sort((a, b) => a.share - b.share);
  return { use: Math.max(LOT_USE_MIN, flaws.reduce((a, f) => a * f.share, 1)), flaws };
}
const awkward = (price, use) => Math.max(500, Math.round((price * use) / 500) * 500);

export function layoutLots({ n, cell, elev, water, level, blocked, loops, frontageFt, hard = () => false, wall = null, keep = null }) {
  const F = (frontageFt * M_PER_FT) / cell;
  const depthFt = lotDepthFt(frontageFt);
  const D = (depthFt * M_PER_FT) / cell;
  const roadOff = (ROAD_WIDTH_M / 2 + 1) / cell;
  const at = (x, y) => {
    const ix = Math.round(x), iy = Math.round(y);
    return ix < 2 || iy < 2 || ix > n - 3 || iy > n - 3 ? null : iy * n + ix;
  };
  const elevAt = (x, y) => {
    const i = at(x, y);
    return i === null ? level : elev[i];
  };
  // is it open water within r cells (used for the peninsula test)
  const waterShare = (cx, cy, r) => {
    let w = 0, t = 0;
    for (let dy = -r; dy <= r; dy += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        if (dx * dx + dy * dy > r * r) continue;
        t++;
        const i = at(cx + dx, cy + dy);
        if (i !== null && water[i]) w++;
      }
    }
    return t ? w / t : 0;
  };

  // deepest water (ft) straight out from a point on the shore; (ux, uy) points inland
  const offshoreFt = (x, y, ux, uy) => {
    let d = 0;
    for (let r = 10; r <= SHALLOW_REACH_M; r += 5) {
      const i = at(x - (ux * r) / cell, y - (uy * r) / cell);
      if (i !== null && water[i]) d = Math.max(d, level - elev[i]);
    }
    return d / M_PER_FT;
  };

  const lots = [];
  const apart = []; // gaps the lake road does not cross here: { a, b, from, to }, for plan.js to close where that makes sense
  const joins = []; // gaps in the lake road that are bridged by a plain road (lot a, lot b, points from the end of a's road to the start of b's)
  const taken = new Map(); // spatial hash of accepted lot centres
  const hk = (x, y) => `${Math.floor(x / F)},${Math.floor(y / F)}`;
  const crowded = (cx, cy) => {
    const gx = Math.floor(cx / F), gy = Math.floor(cy / F);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const [x, y] of taken.get(`${gx + dx},${gy + dy}`) || []) {
        if (Math.hypot(x - cx, y - cy) < F * 0.4) return true;
      }
    }
    return false;
  };

  // everything already placed, so a new lot or road edge never overlaps or crosses what is there
  const GH = Math.max(F, D) * 1.5;
  const placedLots = new Map(), placedEdges = new Map();
  const cellsOf = (pts) => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const out = [];
    for (let gx = Math.floor(x0 / GH); gx <= Math.floor(x1 / GH); gx++) for (let gy = Math.floor(y0 / GH); gy <= Math.floor(y1 / GH); gy++) out.push(`${gx},${gy}`);
    return out;
  };
  const nearby = (map, pts) => {
    const seen = new Set();
    for (const c of cellsOf(pts)) for (const it of map.get(c) || []) seen.add(it);
    return seen;
  };
  const register = (map, pts, item) => { for (const c of cellsOf(pts)) (map.get(c) || map.set(c, []).get(c)).push(item); };

  // a town that is there already: its lots and roads stay clear, and new lots start where its lots end
  const ends = [], town = (keep?.lots || []).map((l) => {
    const c = l.poly.reduce((a, p) => [a[0] + p[0] / l.poly.length, a[1] + p[1] / l.poly.length], [0, 0]);
    return { ...l, box: [...c, 2 + Math.max(...l.poly.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])))] };
  });
  for (const poly of [...town.map((l) => l.poly), ...(keep?.solid || [])]) register(placedLots, poly, { shrunk: shrink(poly, 0.9) });
  for (const r of keep?.roads || []) for (let i = 1; i < r.length; i++) register(placedEdges, [r[i - 1], r[i]], { a: r[i - 1], b: r[i] });

  const gentle = (A, B, inland) => { // a curve from A to B, bowed a little inland
    const Lc = Math.hypot(B[0] - A[0], B[1] - A[1]), nl = Math.hypot(...inland) || 1, bulge = Math.min(0.08 * Lc, 2.5);
    const C = [(A[0] + B[0]) / 2 + (inland[0] / nl) * bulge, (A[1] + B[1]) / 2 + (inland[1] / nl) * bulge];
    const steps = Math.max(2, Math.ceil(Lc / 1.2)), out = [];
    for (let t = 0; t <= steps; t++) {
      const u = t / steps, v = 1 - u;
      out.push([v * v * A[0] + 2 * v * u * C[0] + u * u * B[0], v * v * A[1] + 2 * v * u * C[1] + u * u * B[1]]);
    }
    return out;
  };

  loops.forEach((raw, ring) => {
    const dense = smoothLoop(raw, 2), fit = town.length ? resampleOpen(dense, F, town) : null;
    const P = fit ? fit.P : resample(dense, F);
    if (!P) return;
    const m = P.length;
    // inland normals: rotate the tangent, then flip the ring so it points away from the water
    const N = P.map((_, i) => {
      const a = P[(i - 1 + m) % m], b = P[(i + 1) % m];
      const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1;
      return [ty / l, -tx / l];
    });
    let vote = 0;
    for (let i = 0; i < m; i += Math.max(1, Math.floor(m / 60))) {
      const wi = at(P[i][0] + N[i][0] * 2.5, P[i][1] + N[i][1] * 2.5);
      vote += wi !== null && water[wi] ? -1 : 1;
    }
    if (vote < 0) for (const v of N) { v[0] = -v[0]; v[1] = -v[1]; }
    const Q = P.map((p, i) => [p[0] + N[i][0] * D, p[1] + N[i][1] * D]);
    const R = Q.map((q, i) => [q[0] + N[i][0] * roadOff, q[1] + N[i][1] * roadOff]);
    const convex = new Int8Array(m); // +1: this stretch of shore is a corner pointing into the lake (back edge pinched), -1: it opens out
    /** The lot on one lot width of shore, or false when it does not fit. `odd`: what is left between other lots, where a small or narrow one is
     *  better than bare shore (its price drops with its size and its corner). */
    const tryLot = (k, odd = false) => {
      const k1 = (k + 1) % m;
      const poly = [P[k], P[k1], Q[k1], Q[k]];
      const ar = polyArea(poly);
      const back = Math.hypot(Q[k1][0] - Q[k][0], Q[k1][1] - Q[k][1]);
      if (back < 0.8 * F) convex[k] = 1; else if (back > 1.25 * F) convex[k] = -1;
      if (ar < (odd ? ODD_LOT_MIN_SIZE : 0.55) * F * D || ar > (odd ? 2.6 : 2.2) * F * D) return false;
      // a wedge (the back edge much shorter than the frontage, as at the head of an inlet) has no room for a road of its own
      if (back < (odd ? 0.2 : 0.5) * F) return false;
      const along = (U, V) => (V[0] - U[0]) * (P[k1][0] - P[k][0]) + (V[1] - U[1]) * (P[k1][1] - P[k][1]);
      if (along(Q[k], Q[k1]) <= 0 || along(R[k], R[k1]) <= 0) return false; // the sides cross before they reach the road
      let bad = false;
      for (const v of [0.12, 0.5, 0.88]) {
        for (const u of [0.15, 0.5, 0.85]) {
          const fx = P[k][0] + (P[k1][0] - P[k][0]) * u, fy = P[k][1] + (P[k1][1] - P[k][1]) * u;
          const bx = Q[k][0] + (Q[k1][0] - Q[k][0]) * u, by = Q[k][1] + (Q[k1][1] - Q[k][1]) * u;
          const x = fx + (bx - fx) * v, y = fy + (by - fy) * v;
          const i = at(x, y);
          if (v < 0.2 && i !== null && water[i] && !hard(i) && !(wall && wall[i])) continue; // right at the shore a 10 m cell is often still water
          if (i === null || blocked(i)) { bad = true; break; }
        }
        if (bad) break;
      }
      if (bad) return false;
      const cx = (P[k][0] + P[k1][0] + Q[k][0] + Q[k1][0]) / 4;
      const cy = (P[k][1] + P[k1][1] + Q[k][1] + Q[k1][1]) / 4;
      if (crowded(cx, cy)) return false;
      const mine = shrink(poly, 0.9), edge = [R[k], R[k1]];
      let clash = false;
      for (const o of nearby(placedLots, [...poly, ...edge])) {
        if (quadsOverlap(mine, o.shrunk) || segHitsQuad(edge[0], edge[1], o.shrunk)) { clash = true; break; }
      }
      if (clash) return false;
      for (const o of nearby(placedEdges, [...poly, ...edge])) {
        if (segsCross(edge[0], edge[1], o.a, o.b) || segHitsQuad(o.a, o.b, mine)) { clash = true; break; }
      }
      if (clash) return false;

      const fm = [(P[k][0] + P[k1][0]) / 2, (P[k][1] + P[k1][1]) / 2];
      const bm = [(Q[k][0] + Q[k1][0]) / 2, (Q[k][1] + Q[k1][1]) / 2];
      const rise = (elevAt(bm[0], bm[1]) - elevAt(fm[0], fm[1])) / (D * cell);
      if (rise > 0.45) return false; // too steep to build on
      register(placedLots, [...poly, ...edge], { shrunk: mine });
      register(placedEdges, [...poly, ...edge], { a: edge[0], b: edge[1] });
      (taken.get(hk(cx, cy)) || taken.set(hk(cx, cy), []).get(hk(cx, cy))).push([cx, cy]);
      const acres = (ar * cell * cell) / SQM_PER_ACRE;
      // exceptional lots: water on several sides (peninsula) is checked at a fixed distance inland, so it
      // does not depend on lot size; hilltop-view lots are picked after layout (a few of the highest)
      const bl = Math.hypot(bm[0] - fm[0], bm[1] - fm[1]) || 1;
      const ux = (bm[0] - fm[0]) / bl, uy = (bm[1] - fm[1]) / bl;
      const near = 30 / cell, far = 60 / cell;
      const kind = waterShare(fm[0] + ux * near, fm[1] + uy * near, Math.max(8, Math.round(80 / cell))) >= 0.42 ? 'peninsula' : null;
      const viewM = elevAt(fm[0] + ux * far, fm[1] + uy * far) - level;
      const u = lotUse({ taper: lotTaper(poly), slope: rise, offshoreFt: offshoreFt(fm[0], fm[1], ux, uy), kind });
      lots.push({
        id: lots.length, ring, k, m, poly, cx, cy, acres, kind, viewM, rise, use: u.use, flaws: u.flaws,
        price: awkward(lotPrice(acres, kind), u.use),
        sold: false, seg: -1,
      });
      return true;
    };
    for (let k = 0; k < m; k++) tryLot(k);

    /** One lot on the g lot widths of shore from g0 on, in front of the road `chord`. `free`: where that road meets an old one; an ordinary-sized corner is enough there. */
    const foldLot = (g0, g, chord, free = null) => {
      const typical = F * D; // area of an ordinary lot, in cells
      const front = [];
      for (let t = 0; t <= g; t++) front.push(P[(g0 + t) % m]);
      const poly = [...front, ...chord.slice().reverse()];
      // a fold goes inland of the straight line between its ends (a ravine or inlet); a point bulges out toward the water
      const win = [];
      for (let t = -2; t <= g + 2; t++) win.push(P[(((g0 + t) % m) + m) % m]); // look a little beyond the gap so a short gap has a shape
      const bend = shoreBend(win, [N[g0][0] + N[(g0 + g) % m][0], N[g0][1] + N[(g0 + g) % m][1]]);
      // a stretch of shore whose lot backs pinch together is a point even if its overall bend is gentle
      let pinch = 0;
      for (let t = 0; t < g; t++) pinch += convex[(g0 + t) % m];
      const isPoint = bend < -0.03 || (bend < 0.05 && pinch >= Math.max(1, g / 3));
      const isFold = !isPoint && bend > 0.03;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      let land = 0, clash = false;
      // a lot whose outline crosses itself (the shore doubles back through the chord) is not a lot
      for (let e1 = 0; e1 < poly.length && !clash; e1++) {
        for (let e2 = e1 + 2; e2 < poly.length; e2++) {
          if (e1 === 0 && e2 === poly.length - 1) continue;
          if (segsCross(poly[e1], poly[(e1 + 1) % poly.length], poly[e2], poly[(e2 + 1) % poly.length])) { clash = true; break; }
        }
      }
      for (let y = Math.floor(y0); y <= Math.ceil(y1) && !clash; y++) {
        for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
          if (!pointInQuad(x, y, poly)) continue;
          const ci = at(x, y);
          if (ci === null || (hard(ci) && !(free && Math.hypot(x - free[0], y - free[1]) < 2.5)) || (wall && wall[ci])) { clash = true; break; }
          if (!water[ci]) land++;
          for (const o of nearby(placedLots, [[x, y]])) if (pointInQuad(x, y, o.shrunk)) { clash = true; break; }
          if (clash) break;
        }
      }
      const acres = (land * cell * cell) / SQM_PER_ACRE;
      const ordinary = (typical * cell * cell) / SQM_PER_ACRE;
            const big = acres >= RAVINE_MIN_SIZE * ordinary; // otherwise an odd-shaped lot of about ordinary size, priced as one
      if (!clash && acres >= (free ? 0.6 : ODD_LOT_MIN_SIZE) * ordinary) { // a fold, a point, or plain shore whose ordinary lots would not fit
        const cx = poly.reduce((s2, q) => s2 + q[0], 0) / poly.length, cy = poly.reduce((s2, q) => s2 + q[1], 0) / poly.length;
        register(placedLots, poly, { shrunk: shrink(poly, 0.9) });
        const mid = P[(g0 + (g >> 1)) % m], nm = N[(g0 + (g >> 1)) % m]; // ravines and big shore lots have their own price; only the water in front counts
        const len = (L) => L.reduce((s2, q, t) => (t ? s2 + Math.hypot(q[0] - L[t - 1][0], q[1] - L[t - 1][1]) : 0), 0), lf = len(front), lc = len(chord);
        const kind = big || free ? (isFold ? 'ravine' : isPoint ? 'peninsula' : null) : waterShare(cx, cy, Math.max(8, Math.round(80 / cell))) >= 0.42 ? 'peninsula' : null;
        const use = lotUse({ offshoreFt: offshoreFt(mid[0], mid[1], nm[0], nm[1]), taper: big || free ? 1 : Math.min(lf, lc) / (Math.max(lf, lc) || 1), kind });
        lots.push({
          use: use.use, flaws: use.flaws,
          id: lots.length, ring, k: g0, k2: g0 + g - 1, m, poly, cx, cy, acres, bend, kind, viewM: -99, rise: 0,
          price: awkward(lotPrice(acres, kind === 'peninsula' ? kind : null), use.use * (kind === 'ravine' ? RAVINE_PRICE_FACTOR : 1)),
          sold: false, seg: -1, chord,
        });
        return true;
      }
      return false;
    };

    // ---- gaps along this shoreline: the lake road crosses them in a gentle line instead of swinging inland
    const accepted = new Map();
    for (const l of lots) if (l.ring === ring) accepted.set(l.k, l);
    const ks = [...accepted.keys()].sort((a, b) => a - b);
    const gaps = ks.length >= 2 ? ks.map((a, i) => [a, ks[(i + 1) % ks.length]]) : [];
    /** Odd lots on the bare shore between a and b, one lot width each. The gaps still left go back on the list. */
    const fill = (a, g, b) => {
      const mine = [];
      for (let t = 1; t <= g; t++) if (tryLot((a + t) % m, true)) { mine.push((a + t) % m); accepted.set((a + t) % m, lots.at(-1)); }
      if (mine.length) [a, ...mine].forEach((x, i, all) => gaps.push([x, all[i + 1] ?? b]));
      return mine.length > 0;
    };
    for (let i = 0; i < gaps.length; i++) { // grows while it runs
      const [a, b] = gaps[i];
      const g = (((b - a - 1) % m) + m) % m; // lot widths without a lot between them
      if (g === 0) continue;
      const g0 = (a + 1) % m, A = R[g0], B = R[b], open = { a: accepted.get(a).id, b: accepted.get(b).id, from: A, to: B };
      const Lc = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const chord = gentle(A, B, [N[g0][0] + N[b][0], N[g0][1] + N[b][1]]), steps = chord.length - 1;
      // can the road go straight across? (no existing lake or road, no more than a narrow inlet of water, nothing in the way)
      let ok = g <= RING_GAP_MAX_UNITS && Lc * cell <= CHORD_MAX_M, wet = 0, nearDam = false, onDam = false;
      for (let t = 0; wall && t < chord.length; t++) {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
          const wi = at(chord[t][0] + dx, chord[t][1] + dy);
          if (wi !== null && wall[wi]) { nearDam = true; if (Math.abs(dx) < 2 && Math.abs(dy) < 2) onDam = true; }
        }
      }
      for (let t = 0; t < chord.length && ok; t++) {
        const ci = at(chord[t][0], chord[t][1]);
        if (ci === null || hard(ci)) { ok = false; break; }
        if (water[ci]) wet += Lc / steps;
        if (t) {
          const p0 = chord[t - 1], p1 = chord[t];
          for (const o of nearby(placedEdges, [p0, p1])) if (segsCross(p0, p1, o.a, o.b)) { ok = false; break; }
          if (!ok) break;
          for (const o of nearby(placedLots, [p0, p1])) if (segHitsQuad(p0, p1, o.shrunk)) { ok = false; break; }
        }
      }
      if (wet * cell > BRIDGE_MAX_M || wet > 0.6 * Lc) ok = false;
      // sell the whole fold of the shore as one lot when it fits; else whatever ordinary-width lots still find room
      const whole = ok && !onDam && !(nearDam && wet) && g <= RAVINE_MAX_UNITS;
      const lay = () => { for (let t = 1; t < chord.length; t++) register(placedEdges, [chord[t - 1], chord[t]], { a: chord[t - 1], b: chord[t] }); };
      if (whole && g > 1 && foldLot(g0, g, chord)) { lay(); continue; }
      if (fill(a, g, b)) continue;
      if (whole && g === 1 && foldLot(g0, g, chord)) { lay(); continue; }
      // beside the dam the road follows the dam top (the router finds it), not a chord over the water
      if (nearDam && g <= RING_GAP_MAX_UNITS && Lc * cell <= CHORD_MAX_M) { joins.push({ ...open, pts: chord }); continue; }
      if (!ok) { apart.push(open); continue; }
      lay();
      joins.push({ a: open.a, b: open.b, pts: chord });
    }
    for (const o of fit?.open || []) { // where the lake road behind the new lots meets the old one, with a lot on the corner between them if there is room
      const side = (end) => {
        const mine = lots.filter((l) => l.ring === ring && l.k >= o.i0 && l.k < o.i1).sort((a, b) => a.k - b.k), l = end ? mine.at(-1) : mine[0];
        const old = town.find((t) => t.id === (end ? o.after : o.before));
        if (!l || !old?.road) return;
        const from = end ? (l.k2 ?? l.k) + 1 : o.i0, g = end ? o.i1 - from : l.k - o.i0;
        if (g > RING_GAP_MAX_UNITS) return;
        const pt = l.chord ? l.chord.at(end ? -1 : 0) : R[(end ? from : l.k) % m], shore = P[(end ? o.i1 : o.i0) % m];
        const E = [old.road[0], old.road.at(-1)].sort((a, b) => Math.hypot(a[0] - shore[0], a[1] - shore[1]) - Math.hypot(b[0] - shore[0], b[1] - shore[1]))[0];
        const chord = end ? gentle(pt, E, N[from % m]) : gentle(E, pt, N[o.i0]), Lc = Math.hypot(E[0] - pt[0], E[1] - pt[1]);
        const clear = Lc * cell <= CHORD_MAX_M && chord.every(([x, y], t) => {
          const i = at(x, y), near = Math.hypot(x - E[0], y - E[1]) < 2.5;
          if (i === null || water[i] || (hard(i) && !near)) return false;
          return !t || ![...nearby(placedLots, [chord[t - 1], [x, y]])].some((q) => segHitsQuad(chord[t - 1], [x, y], q.shrunk));
        });
        if (clear && g > 0 && g <= RAVINE_MAX_UNITS && foldLot(from % m, g, chord, E)) return; // its road runs right up to the old one
        ends.push({ lot: l.id, old: old.id, pt, pts: clear ? (end ? chord.slice().reverse() : chord) : null });
      };
      side(false); side(true);
    }
    lots.__rings ||= [];
    lots.__rings[ring] = { P, N, Q, m, roadOff };
  });

  // Hilltop views: the best few percent (gently sloping, well above the water), never more than ~6% of lots
  const cand = lots.filter((l) => !l.kind && l.viewM >= 6 && l.viewM <= 30 && l.rise > 0.02 && l.rise < 0.16)
    .sort((a, b) => b.viewM - a.viewM);
  for (const l of cand.slice(0, Math.floor(lots.length * 0.06))) { l.kind = 'view'; l.price = awkward(lotPrice(l.acres, 'view'), l.use); }

  // Suggested roads: runs of neighbouring lots on the same shoreline, cut into pieces of ~ROAD_SEGMENT_M.
  const segs = [];
  let runId = 0;
  const perSeg = Math.max(2, Math.round(ROAD_SEGMENT_M / (frontageFt * M_PER_FT)));
  const byRing = new Map();
  for (const l of lots) (byRing.get(l.ring) || byRing.set(l.ring, []).get(l.ring)).push(l);
  for (const [ring, list] of byRing) {
    const { Q, N, m } = lots.__rings[ring];
    list.sort((a, b) => a.k - b.k);
    const last = (l) => l.k2 ?? l.k; // a ravine lot covers several lot widths
    // runs of consecutive k (also across the wrap-around)
    const runs = [];
    let run = [];
    for (const l of list) {
      if (run.length && l.k !== last(run[run.length - 1]) + 1) { runs.push(run); run = []; }
      run.push(l);
    }
    if (run.length) runs.push(run);
    if (runs.length > 1 && runs[0][0].k === 0 && last(runs[runs.length - 1].at(-1)) % m === m - 1) {
      runs[0] = runs.pop().concat(runs[0]);
    }
    for (const r of runs) {
      const run = runId++;
      let idx = 0;
      const push = (part, pts) => {
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        const seg = { id: segs.length, pts, lengthFt: (len * cell) / M_PER_FT, lots: part.map((l) => l.id), planned: true, built: false, run, idx: idx++ };
        for (const l of part) l.seg = seg.id;
        segs.push(seg);
      };
      let part = [];
      const flush = () => {
        if (!part.length) return;
        const pts = [];
        const ks = part.map((l) => l.k);
        ks.push((ks[ks.length - 1] + 1) % m);
        for (const k of ks) pts.push([Q[k][0] + N[k][0] * roadOff, Q[k][1] + N[k][1] * roadOff]);
        push(part, pts);
        part = [];
      };
      for (const l of r) {
        if (l.chord) { flush(); push([l], l.chord); continue; } // the road across a ravine is its own piece
        part.push(l);
        if (part.length >= perSeg) flush();
      }
      flush();
    }
  }
  delete lots.__rings;
  return { lots, segs, depthFt, ends: ends.map((e) => ({ piece: lots[e.lot].seg, old: e.old, pt: e.pt, pts: e.pts })), joins: joins.map((j) => ({ pieceA: lots[j.a].seg, pieceB: lots[j.b].seg, pts: j.pts, from: j.from, to: j.to })), apart: apart.map((j) => ({ pieceA: lots[j.a].seg, pieceB: lots[j.b].seg, from: j.from, to: j.to })) };
}

/** The first half acre at the full price an acre, the rest at the lower one. */
export const landPrice = (acres) => Math.min(acres, LOT_FULL_ACRES) * LOT_PRICE_PER_ACRE + Math.max(0, acres - LOT_FULL_ACRES) * LOT_EXTRA_PER_ACRE;
export function lotPrice(acres, kind) {
  const mult = kind === 'peninsula' ? PREMIUM_PENINSULA : kind === 'view' ? PREMIUM_VIEW : 1;
  return Math.max(500, Math.round((landPrice(acres) * mult) / 500) * 500);
}

/** Length (m) of poly-lines under water, and the flooded pieces for drawing. `lines`: [{cls, xs, ys}] in cell units. */
export function floodedRoads(lines, water, n, cell) {
  const out = { byClass: [0, 0, 0, 0, 0, 0], runs: [] };
  for (const l of lines) {
    let run = null;
    for (let i = 1; i < l.xs.length; i++) {
      const x0 = l.xs[i - 1], y0 = l.ys[i - 1], x1 = l.xs[i], y1 = l.ys[i];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(len / 0.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        const ix = Math.round(x), iy = Math.round(y);
        const wet = ix >= 0 && iy >= 0 && ix < n && iy < n && water[iy * n + ix] === 1;
        if (wet) {
          if (!run) { run = { cls: l.cls, pts: [] }; out.runs.push(run); }
          run.pts.push([x, y]);
          if (s > 0) out.byClass[l.cls] += (len / steps) * cell;
        } else run = null;
      }
    }
  }
  return out;
}
