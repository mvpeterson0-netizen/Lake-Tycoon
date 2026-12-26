// A bigger lake: a new dam further down the valley that holds the same water level, so it stands taller than the one before.
// Pure functions on plain arrays (DEM cell units, like flood.js and lots.js), so node tests and simulations can run them.
import {
  M_PER_FT, M_PER_MILE, GROW_SUGGEST_SHARE, FREEBOARD_M, MAX_DAM_HEIGHT_FT, SQM_PER_ACRE, LAND_COST_PER_ACRE, SITE_FIXED_COST, OLD_DAM_BRIDGE_COST, OLD_DAM_REMOVE_SHARE,
  GROW_MIN_SHARE, LOT_FLOODED_SHARE, BUY_OUT_FACTOR,
} from './constants.js';
import { placeDam, computeLake, damBaseElevation, damCells, snapToValley, hydrology } from './flood.js';
import { distSeg, inPoly } from './art.js';

/** A dam across the valley at (x, y), long enough to hold `level`; null where the ground is already above the water. */
export function growDam(dem, level, x, y) {
  const [sx, sy] = snapToValley(dem, Math.round(x), Math.round(y)), floor = dem.elev[sy * dem.n + sx];
  if (floor >= level - 0.5) return null;
  const d = placeDam(dem, sx, sy, level - floor + FREEBOARD_M + 1.5, 150);
  d.auto = true;
  return d;
}
/** How tall a dam here must be to hold the lake's level, in metres of water. */
export const growHeight = (dem, dam, level) => level - damBaseElevation(dem, dam);

/** The lake behind the new dam. `old` is today's water. Status is computeLake's, or:
 *  'high' (a dam taller than allowed), 'apart' (does not hold back today's lake), 'small' (hardly any bigger).
 *  Adds newWet (cells the water newly reaches) and addedAcres. */
export function growLake(dem, dam, level, old) {
  const h = growHeight(dem, dam, level), lake = computeLake(dem, dam, Math.max(0, h)), N = old.length;
  lake.level = level;
  lake.newWet = new Uint8Array(N);
  lake.addedAcres = 0;
  if (lake.status !== 'ok' && lake.status !== 'edge') return lake;
  let had = 0, kept = 0, more = 0;
  for (let i = 0; i < N; i++) {
    if (old[i]) { had++; if (lake.water[i]) kept++; } else if (lake.water[i]) { more++; lake.newWet[i] = 1; }
  }
  if (kept < had * 0.97) { lake.status = 'apart'; return lake; }
  for (let i = 0; i < N; i++) if (old[i]) lake.water[i] = 1;
  lake.addedAcres = (more * dem.cell * dem.cell) / SQM_PER_ACRE;
  if (h / M_PER_FT > MAX_DAM_HEIGHT_FT) lake.status = 'high';
  else if (more < had * GROW_MIN_SHARE && lake.status === 'ok') lake.status = 'small';
  return lake;
}

const shoreOf = (water, { n, cell }) => { // the same measure as computeLake's shorelineMiles
  let edges = 0;
  for (let i = n; i < water.length - n; i++) if (water[i]) edges += 4 - water[i - 1] - water[i + 1] - water[i - n] - water[i + n];
  return (edges * cell * (Math.PI / 4)) / M_PER_MILE;
};
/** Cells of the stream below a dam, in order, until it leaves the survey. */
export function streamBelow(dem, dam, maxCells = 400) {
  const { n } = dem, { recv } = hydrology(dem);
  const mx = (dam.a.x + dam.b.x) / 2, my = (dam.a.y + dam.b.y) / 2;
  let low = -1; // the stream crosses the dam at its lowest cell
  for (const i of damCells(dem, dam)) if (low < 0 || dem.elev[i] < dem.elev[low]) low = i;
  if (low < 0) low = Math.round(my) * n + Math.round(mx);
  const out = [];
  for (let c = low; c >= 0 && out.length < maxCells; c = recv[c]) out.push([c % n, (c / n) | 0]);
  return out;
}
/** A first spot to show: the most new shoreline for the money among lakes a good deal bigger that cost no more than `budget`,
 *  else the cheapest of those, else the cheapest lake that is any bigger, else null. `extra(lake)` is what else the lake would cost there, such as moving a 4-lane road. */
export function suggestDam(dem, dam, level, old, budget, extra = () => 0, step = 15) {
  const path = streamBelow(dem, dam);
  const shoreNow = shoreOf(old, dem);
  let best = null, good = null, cheap = null;
  for (let k = step; k < path.length; k += step) {
    const [x, y] = path[k];
    if (dem.noBuild && dem.noBuild[y * dem.n + x]) break; // the stream runs into an existing lake
    const d = growDam(dem, level, x, y);
    if (!d) continue;
    const l = growLake(dem, d, level, old);
    if (l.status === 'high') break;
    if (l.status !== 'ok') continue;
    const cost = l.damCost + l.spillCost + l.addedAcres * LAND_COST_PER_ACRE + SITE_FIXED_COST + extra(l), c = { dam: d, cost, perMile: cost / Math.max(0.05, l.shorelineMiles - shoreNow) };
    if (!cheap || cost < cheap.cost) cheap = c;
    if (l.addedAcres <= (l.acres - l.addedAcres) * GROW_SUGGEST_SHARE) continue;
    if (!good || cost < good.cost) good = c;
    if (cost <= budget && (!best || c.perMile < best.perMile)) best = c;
  }
  return (best || good || cheap)?.dam || null;
}

// ---------- the town that is already there ----------
/** Lots the bigger lake would take: their middle, or a good part of their dry ground, goes under. Returns the lots. */
export function lotsUnder(lots, newWet, old, n) {
  return lots.filter((l) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of l.poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    let dry = 0, under = 0;
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(n - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(n - 1, Math.ceil(x1)); x++) {
      const i = y * n + x;
      if (old[i] || !inPoly(x, y, l.poly)) continue;
      dry++; if (newWet[i]) under++;
    }
    return newWet[Math.round(l.cy) * n + Math.round(l.cx)] === 1 || (dry > 0 && under / dry > LOT_FLOODED_SHARE);
  });
}
/** Lots the dam itself would stand on. */
export const lotsOnDam = (lots, cells, n) => lots.filter((l) => cells.some((i) => { const x = i % n, y = (i / n) | 0; return Math.abs(x - l.cx) < 60 && Math.abs(y - l.cy) < 60 && inPoly(x, y, l.poly); }));

/** Where along the dam (0 to 1) the ground is lowest: the middle of the valley, where the gap for boats goes. */
export function damLow(dem, dam) {
  let best = 0.5, low = Infinity;
  for (let k = 5; k <= 35; k++) {
    const t = k / 40, i = Math.round(dam.a.y + (dam.b.y - dam.a.y) * t) * dem.n + Math.round(dam.a.x + (dam.b.x - dam.a.x) * t);
    if (dem.elev[i] < low - 1e-6) { low = dem.elev[i]; best = t; }
  }
  return best;
}
/** Does any of these roads run along the top of the dam, over the middle of the valley at `mid` (see damLow)? */
export function roadOnDam(dam, roads, mid = 0.5) {
  const vx = dam.b.x - dam.a.x, vy = dam.b.y - dam.a.y, l2 = vx * vx + vy * vy || 1;
  return roads.some((r) => {
    let on = false; // the road counts when a stretch of it on the dam passes the middle, not when it only crosses the dam's end
    for (let k = 1; k < r.pts.length && !on; k++) {
      const [p, q] = [r.pts[k - 1], r.pts[k]], ts = [p, q].map(([x, y]) => ((x - dam.a.x) * vx + (y - dam.a.y) * vy) / l2);
      const x = p[0] + (q[0] - p[0]) * 0.5, y = p[1] + (q[1] - p[1]) * 0.5;
      on = Math.min(...ts) <= mid && Math.max(...ts) >= mid && distSeg(x, y, [dam.a.x, dam.a.y], [dam.b.x, dam.b.y]) < 2.5;
    }
    return on;
  });
}
/** What becomes of the dam that ends up inside the lake: with a road on it, it stays and gets a bridge over a gap for boats;
 *  without one it is taken down below the water. */
export const oldDamCost = (road, damCost) => (road ? OLD_DAM_BRIDGE_COST : damCost * OLD_DAM_REMOVE_SHARE);
/** Cells an old dam with a road on it takes up, a little wider than the wall, so its road does not count as flooded. */
export function causewayMask(dem, dams) {
  const { n } = dem, m = new Uint8Array(n * n);
  for (const d of dams) if (d.road) for (const i of damCells(dem, d)) {
    const x = i % n, y = (i / n) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < n && y + dy < n) m[(y + dy) * n + x + dx] = 1;
  }
  return m;
}

const even = (pts, step = 1) => { // the same line with points no further than `step` apart
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], k = Math.ceil(Math.hypot(bx - ax, by - ay) / step);
    for (let s = 1; s <= k; s++) out.push([ax + ((bx - ax) * s) / k, ay + ((by - ay) * s) / k]);
  }
  return out;
};
/** Take a road off the parts that go under. `wet(x, y)` says where; `route(from, to)` finds a dry way between two points, and
 *  `rejoin(from, atStart)` a way from the road to whatever it met at an end that goes under. Each returns points in order, or null.
 *  Returns null when nothing is wet, { pts, moved: cells of new road } or { lost: true } when there is no way round. */
export function dryRoute(pts, wet, route, rejoin) {
  const P = even(pts), W = P.map(([x, y]) => wet(x, y));
  if (!W.some(Boolean)) return null;
  if (W.every(Boolean)) return { lost: true };
  const len = (q) => q.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]) : 0), 0);
  let out = [], moved = 0;
  for (let i = 0; i < P.length;) {
    if (!W[i]) { out.push(P[i]); i++; continue; }
    let j = i;
    while (j < P.length && W[j]) j++;
    let way;
    if (i === 0) { way = rejoin(P[j], true); way = way && way.slice().reverse(); } // rejoin starts at the road
    else if (j === P.length) way = rejoin(P[i - 1], false);
    else way = route(P[i - 1], P[j]);
    if (!way) return { lost: true };
    moved += len(way);
    out = i === 0 ? way.slice() : out.concat(way.slice(1));
    i = j;
    if (i < P.length && out.length) out.pop(); // the road carries on from its own point
  }
  return { pts: out, moved };
}

/** What a lot the lake takes costs the player: nothing if unsold, else its value and something on top. `value` = what it is worth now. */
export const buyOut = (l, value) => (l.home ? value : l.sold ? l.soldFor || 0 : 0) * BUY_OUT_FACTOR;

/** The bill for the works, apart from the new shore's lots. */
export function growBill({ lake, oldDam, moveCost = 0, roadCost = 0, buyOuts = 0 }) {
  const dam = lake.damCost + lake.spillCost, land = lake.addedAcres * LAND_COST_PER_ACRE + SITE_FIXED_COST;
  return { dam, land, oldDam, move: moveCost, roads: roadCost, buyOuts, total: dam + land + oldDam + moveCost + roadCost + buyOuts };
}

/** Water on the map while the lake fills: today's lake plus the pool rising behind the new dam. `share` 0..1 of the filling time. */
export function fillingWater(dem, dam, level, old, final, share) {
  const h = growHeight(dem, dam, level) * Math.sqrt(Math.max(0, Math.min(1, share)));
  const out = old.slice();
  if (share <= 0) return out;
  const pool = computeLake(dem, dam, h).water;
  for (let i = 0; i < out.length; i++) if (pool[i] && final[i]) out[i] = 1;
  return out;
}

/** Move a grid of cells into a bigger one that has `off` more cells on every side. */
export function padMask(mask, n, off) {
  const m = n + 2 * off, out = new Uint8Array(m * m);
  for (let y = 0; y < n; y++) out.set(mask.subarray(y * n, (y + 1) * n), (y + off) * m + off);
  return out;
}
/** The survey grew: slide everything in the town to its new cells. */
export function shiftTown({ lots = [], segs = [], links = [], dams = [] }, off) {
  const move = (pts) => pts?.map(([x, y]) => [x + off, y + off]);
  for (const l of lots) { l.poly = move(l.poly); l.cx += off; l.cy += off; if (l.chord) l.chord = move(l.chord); }
  for (const s of segs) s.pts = move(s.pts);
  for (const l of links) {
    l.pts = move(l.pts); l.via = move(l.via);
    if (l.join) l.join = [l.join[0] + off, l.join[1] + off];
    if (l.suggested) { l.suggested.pts = move(l.suggested.pts); l.suggested.via = move(l.suggested.via); }
  }
  for (const d of dams) if (d) for (const e of ['a', 'b']) { d[e].x += off; d[e].y += off; }
}
