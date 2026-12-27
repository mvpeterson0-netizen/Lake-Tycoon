// A bigger lake: a new dam further down the valley that holds the same water level, so it stands taller than the one before.
// Pure functions on plain arrays (DEM cell units, like flood.js and lots.js), so node tests and simulations can run them.
import {
  M_PER_FT, M_PER_MILE, GROW_SUGGEST_SHARE, FREEBOARD_M, MAX_DAM_HEIGHT_FT, SQM_PER_ACRE, LAND_COST_PER_ACRE, SITE_FIXED_COST, OLD_DAM_REMOVE_SHARE,
  GROW_MIN_SHARE, LOT_FLOODED_SHARE, BUY_OUT_FACTOR,
} from './constants.js';
import { placeDam, computeLake, damBaseElevation, damCells, copyDam, snapToValley, hydrology } from './flood.js';
import { inPoly } from './art.js';

/** A dam across the valley at (x, y), or at the main stream within `snap` cells of it, long enough to hold `level`; null where the ground is already above the water. */
export function growDam(dem, level, x, y, snap = 30) {
  const [sx, sy] = snapToValley(dem, Math.round(x), Math.round(y), snap), floor = dem.elev[sy * dem.n + sx];
  if (floor >= level - 0.5) return null;
  const d = straighten(dem, placeDam(dem, sx, sy, level - floor + FREEBOARD_M + 1.5, 150, snap), sx, sy, level + FREEBOARD_M);
  d.auto = true;
  return d;
}
/** In a river bend "square to the stream" can run along the valley, not across it, and end on a knoll the water gets round. Then the dam turns to the
 *  narrowest way across: both ends on ground above `top` that stays above it. A dam that already holds and is not much longer stays as it is. */
function straighten(dem, dam, cx, cy, top) {
  const { n, elev } = dem, high = (x, y) => x >= 1 && y >= 1 && x < n - 1 && y < n - 1 && elev[Math.round(y) * n + Math.round(x)] > top;
  const holds = (ux, uy) => { // cells from the stream to lasting high ground, or 0
    for (let k = 4; k < 150; k++) if ([0, 2, 4, 7, 10].every((j) => high(cx + ux * (k + j), cy + uy * (k + j)))) return k;
    return 0;
  };
  const ways = [];
  for (let i = 0; i < 24; i++) {
    const t = (i * Math.PI) / 24, ux = Math.cos(t), uy = Math.sin(t), ka = holds(ux, uy), kb = ka && holds(-ux, -uy);
    if (kb) ways.push({ ux, uy, ka, kb, len: ka + kb });
  }
  if (!ways.length) return dam;
  const best = ways.reduce((p, q) => (q.len < p.len ? q : p));
  const w = Math.hypot(dam.b.x - dam.a.x, dam.b.y - dam.a.y), vx = (dam.b.x - dam.a.x) / w, vy = (dam.b.y - dam.a.y) / w;
  const past = (e, s) => [0, 2, 4, 7, 10].every((j) => high(e.x + s * vx * j, e.y + s * vy * j));
  const wall = past(dam.a, -1) && past(dam.b, 1) && w <= 1.5 * best.len ? dam
    : { a: { x: cx + best.ux * best.ka, y: cy + best.uy * best.ka }, b: { x: cx - best.ux * best.kb, y: cy - best.uy * best.kb } };
  // which side is upstream: away from where the stream has got to once it is well clear of the wall
  const l = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y), nx = -(wall.b.y - wall.a.y) / l, ny = (wall.b.x - wall.a.x) / l, { recv } = hydrology(dem);
  let side = 0;
  for (let c = cy * n + cx, k = 0; c >= 0 && k < 400 && Math.abs(side) < 12; c = recv[c], k++) side = ((c % n) - cx) * nx + (((c / n) | 0) - cy) * ny;
  return { ...wall, n: side > 0 ? { x: -nx, y: -ny } : { x: nx, y: ny } };
}
/** Which side of a dam the water stands on is read from the drainage, which a flat river can get wrong. The side that holds today's lake is right. */
export function facing(dem, dam, level, old) {
  const fine = (d) => ['ok', 'edge', 'small'].includes(growLake(dem, d, level, old).status);
  if (fine(dam)) return dam;
  const other = { ...dam, n: { x: -dam.n.x, y: -dam.n.y } };
  return fine(other) ? other : dam;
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
/** The way up from a dam to where its lake leaves the survey: the lowest place the water comes in from outside, from the dam upward.
 *  (How much land drains through there cannot be told: it lies outside.) Empty if no water that comes in runs to the dam. */
function wayOut(dem, dam, water) {
  const { n } = dem, { recv } = hydrology(dem), at = new Set(damCells(dem, dam)), rim = [];
  for (let k = 2; k < n - 2; k++) for (const i of [2 * n + k, (n - 3) * n + k, k * n + 2, k * n + n - 3]) if (water[i]) rim.push(i);
  rim.sort((a, b) => dem.elev[a] - dem.elev[b]);
  for (const from of rim.slice(0, 300)) {
    const path = [];
    for (let c = from; c >= 0; c = recv[c]) {
      if (at.has(c)) return path.reverse();
      path.push([c % n, (c / n) | 0]);
    }
  }
  if (!rim.length) return [];
  // On a flat river the elevation data does not tell which way it runs: then the shortest way over the water to that place will do.
  const back = new Int32Array(n * n).fill(-1), queue = [rim[0]];
  back[rim[0]] = rim[0];
  for (let q = 0; q < queue.length; q++) for (const d of [-1, 1, -n, n]) {
    const c = queue[q], j = c + d;
    if (at.has(j)) {
      const path = [];
      for (let k = c; ; k = back[k]) { path.push([k % n, (k / n) | 0]); if (back[k] === k) return path; }
    }
    if (water[j] && back[j] < 0) { back[j] = c; queue.push(j); }
  }
  return [];
}
/** An upper dam for a lake that would run too far up its valley: a second wall that ends it. Tried every `step` cells up the stream; keeps
 *  today's lake (`old`, if any) and picks the most shoreline for the money within `budget`, else the cheapest that makes a real lake. Null if none does. */
export function upperDam(dem, dam, level, old = null, budget = Infinity, extra = () => 0, step = 20) {
  const none = old || new Uint8Array(dem.n * dem.n), shoreNow = old ? shoreOf(old, dem) : 0, had = none.reduce((a, v) => a + v, 0) * dem.cell * dem.cell / SQM_PER_ACRE;
  let best = null, cheap = null;
  const path = wayOut(dem, dam, growLake(dem, dam, level, none).water);
  for (let k = step; k < path.length; k += step) {
    const up = growDam(dem, level, ...path[k], 12);
    if (!up) break; // the stream bed is above the water from here on
    const l = growLake(dem, { ...dam, up }, level, none);
    if (l.status === 'edge') break; // round the end of the wall, or a side valley that leaves the survey: further up is no better
    if (l.status !== 'ok' || l.addedAcres < Math.max(10, had * GROW_SUGGEST_SHARE)) continue;
    const cost = l.damCost + l.spillCost + l.addedAcres * LAND_COST_PER_ACRE + SITE_FIXED_COST + extra(l), c = { up, cost, perMile: cost / Math.max(0.05, l.shorelineMiles - shoreNow) };
    if (!cheap || cost < cheap.cost) cheap = c;
    if (cost <= budget && (!best || c.perMile < best.perMile)) best = c;
  }
  return best || cheap;
}
/** A first spot to show: the most new shoreline for the money among lakes a good deal bigger that cost no more than `budget`,
 *  else the cheapest of those, else the cheapest lake that is any bigger, else null. `upper`: also try lakes that would run past the survey, ended by an upper dam. `extra(lake)` is what else the lake would cost there, such as moving a 4-lane road. */
export function suggestDam(dem, dam, level, old, budget, extra = () => 0, step = 15, upper = false) {
  const path = streamBelow(dem, dam);
  const shoreNow = shoreOf(old, dem);
  let best = null, good = null, cheap = null, tries = 0;
  for (let k = step; k < path.length; k += step) {
    const [x, y] = path[k];
    if (dem.noBuild && dem.noBuild[y * dem.n + x]) break; // the stream runs into an existing lake
    const d = growDam(dem, level, x, y);
    if (!d) continue;
    if (dam.up) d.up = { ...copyDam(dam.up), built: true }; // it still ends the lake up the valley
    let l = growLake(dem, d, level, old);
    if (l.status === 'apart' || l.status === 'leak') { Object.assign(d, facing(dem, d, level, old)); l = growLake(dem, d, level, old); }
    if (l.status === 'edge' && upper && !d.up && tries++ < 5) {
      const u = upperDam(dem, d, level, old, budget, extra, 40);
      if (u) { d.up = u.up; l = growLake(dem, d, level, old); }
    }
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

/** The dam that ends up inside the lake is always taken down. */
export const oldDamCost = (damCost) => damCost * OLD_DAM_REMOVE_SHARE;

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
 *  Returns null when nothing is wet, { pts, moved: cells of new road, wet: cells under water } or { lost: true } when there is no way round. */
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
  return { pts: out, moved, wet: W.filter(Boolean).length };
}

/** What a lot the lake takes costs the player: nothing if unsold, else its value and something on top. `value` = what it is worth now. */
export const buyOut = (l, value) => (l.home || l.build ? value : l.deal ? l.deal.paid : l.sold ? l.soldFor || 0 : 0) * BUY_OUT_FACTOR;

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
export function shiftTown({ lots = [], segs = [], links = [] }, off) {
  const move = (pts) => pts?.map(([x, y]) => [x + off, y + off]);
  for (const l of lots) { l.poly = move(l.poly); l.cx += off; l.cy += off; if (l.chord) l.chord = move(l.chord); if (l.pier) { l.pier.x += off; l.pier.y += off; } }
  for (const s of segs) s.pts = move(s.pts);
  for (const l of links) {
    l.pts = move(l.pts); l.via = move(l.via);
    if (l.join) l.join = [l.join[0] + off, l.join[1] + off];
    if (l.suggested) { l.suggested.pts = move(l.suggested.pts); l.suggested.via = move(l.suggested.via); }
  }
}
