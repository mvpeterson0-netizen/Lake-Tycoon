// Road network planner: joins the road pieces behind the lots into one network that reaches an existing
// public road, routing over the terrain (a least-cost path on the DEM grid).
// Pure functions on typed arrays so they can be tested in node. Coordinates are DEM cell units.
//
// What the router prefers: gentle ground, high ground, staying clear of the shore, creeks and ravines
// (depressions), and staying out of the lots. It never crosses open water or an existing lake.
// It can run over the dam crest, and it reuses existing public roads at a fraction of the cost.

export const ENTRANCE_PENALTY_CELLS = 3000; // route-cost units (about 3 km of plain ground, far more over rough ground): a second public-road junction must save this much, i.e. only where the lake road cannot practically go around
export const ROUTE_MARGIN_M = 2000; // how far beyond the lots we look for an existing public road

class Heap {
  constructor(cap) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, val) {
    if (this.n === this.k.length) { // grow
      const k = new Float64Array(this.n * 2), v = new Int32Array(this.n * 2);
      k.set(this.k); v.set(this.v); this.k = k; this.v = v;
    }
    let i = this.n++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= key) break;
      this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p;
    }
    this.k[i] = key; this.v[i] = val;
  }
  pop() {
    const topV = this.v[0], topK = this.k[0];
    const key = this.k[--this.n], val = this.v[this.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && this.k[c + 1] < this.k[c]) c++;
      if (this.k[c] >= key) break;
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
    }
    this.k[i] = key; this.v[i] = val;
    this.popped = topK;
    return topV;
  }
}

/** Distance from open water in cells (chamfer 3-4 transform, so about 8% error at worst). Water cells are 0. */
export function waterDistance(water, n) {
  const INF = 1e9, d = new Float32Array(n * n);
  for (let i = 0; i < d.length; i++) d[i] = water[i] ? 0 : INF;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x; let v = d[i];
    if (!v) continue;
    if (x > 0) v = Math.min(v, d[i - 1] + 3);
    if (y > 0) { v = Math.min(v, d[i - n] + 3); if (x > 0) v = Math.min(v, d[i - n - 1] + 4); if (x < n - 1) v = Math.min(v, d[i - n + 1] + 4); }
    d[i] = v;
  }
  for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
    const i = y * n + x; let v = d[i];
    if (!v) continue;
    if (x < n - 1) v = Math.min(v, d[i + 1] + 3);
    if (y < n - 1) { v = Math.min(v, d[i + n] + 3); if (x < n - 1) v = Math.min(v, d[i + n + 1] + 4); if (x > 0) v = Math.min(v, d[i + n - 1] + 4); }
    d[i] = v;
  }
  for (let i = 0; i < d.length; i++) d[i] = d[i] >= INF ? 1e6 : d[i] / 3;
  return d;
}

/** Cost of building a road across each cell, as a multiplier on distance (Infinity = cannot build). Cached lazily. */
export function makeCost(o, pieceAt) {
  const { n, cell, elev, acc, level, water, wall, noBuild, lotMask, existing } = o;
  const N = n * n;
  // a lake road: the band where the roads behind the lots run is cheap to follow (and to cross small creeks in),
  // the strip between it and the water is kept for lots
  const sd = o.shoreDist, r0 = o.ringFrom ?? 0, r1 = o.ringTo ?? 0;
  const mulCache = new Float32Array(N).fill(-1);
  const mulOf = (i) => {
    let m = mulCache[i];
    if (m >= 0) return m;
    const x = i % n, y = (i - x) / n;
    if (wall && wall[i] && !noBuild[i]) return (mulCache[i] = 0.2); // the dam top is a ready-made road bed
    if (water[i] || noBuild[i]) return (mulCache[i] = Infinity);
    if (existing[i]) return (mulCache[i] = 0.25);
    if (pieceAt[i] >= 0) return (mulCache[i] = 0.3);
    const dzdx = (elev[i + 1] - elev[i - 1]) / (2 * cell), dzdy = (elev[i + n] - elev[i - n]) / (2 * cell);
    const s = Math.hypot(dzdx, dzdy);
    m = 1 + (s / 0.05) ** 2;
    if (s > 0.15) m *= 40;
    // depressions: lower than the ground around it (7 x 7 average)
    let sum = 0, cnt = 0;
    for (let dy = -3; dy <= 3; dy += 2) {
      for (let dx = -3; dx <= 3; dx += 2) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
        sum += elev[yy * n + xx]; cnt++;
      }
    }
    const dep = sum / cnt - elev[i];
    const inBand = sd && sd[i] >= r0 && sd[i] <= r1;
    if (dep > 1) m *= 1 + Math.min(5, dep * (inBand ? 0.3 : 0.8));
    if (acc[i] >= 100) m *= inBand ? 1.3 : 4; // a creek near the shore is crossed (and charged for), not climbed around
    else if (acc[i] >= 25) m *= 1.5;
    if (elev[i] < level + 1.0) m *= inBand ? 1.2 : 3; // floodplain, the lake edge in a wet year
    for (const [dx, dy] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]]) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < n && yy < n && water[yy * n + xx]) { m *= 2.5; break; }
    }
    if (lotMask[i]) m *= 12;
    if (wall) { // ground right beside the dam is graded for the dam road, so reaching its top is cheap
      let nearWall = false;
      for (let dy = -2; dy <= 2 && !nearWall; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < n && yy < n && wall[yy * n + xx]) { nearWall = true; break; }
      }
      if (nearWall) m = Math.min(m, 1.2);
    }
    if (sd) {
      if (sd[i] >= r0 && sd[i] <= r1) m *= 0.55;      // follow the lake road
      else if (sd[i] < r0) m *= 2.5;                  // the lot strip
    }
    return (mulCache[i] = m);
  };
  return { mulOf };
}

/** Least-cost path between two cells (a window around them is searched). Returns [[x,y],...] cell centres, or null. */
export function shortestPath(cost, n, ax, ay, bx, by, pad = 40) {
  const { mulOf } = cost;
  ax = Math.round(ax); ay = Math.round(ay); bx = Math.round(bx); by = Math.round(by);
  const x0 = Math.max(1, Math.min(ax, bx) - pad), x1 = Math.min(n - 2, Math.max(ax, bx) + pad);
  const y0 = Math.max(1, Math.min(ay, by) - pad), y1 = Math.min(n - 2, Math.max(ay, by) + pad);
  const W = x1 - x0 + 1, H = y1 - y0 + 1;
  const dist = new Float64Array(W * H).fill(Infinity);
  const prev = new Int32Array(W * H).fill(-1);
  const at = (x, y) => (y - y0) * W + (x - x0);
  const heap = new Heap(1024);
  const start = at(ax, ay), goal = at(bx, by);
  if (ax < x0 || ax > x1 || ay < y0 || ay > y1 || bx < x0 || bx > x1 || by < y0 || by > y1) return null;
  dist[start] = 0; heap.push(0, start);
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.n) {
    const c = heap.pop(), d = heap.popped;
    if (d > dist[c]) continue;
    if (c === goal) break;
    const x = (c % W) + x0, y = ((c / W) | 0) + y0;
    const mi = mulOf(y * n + x);
    for (const [dx, dy, w] of D8) {
      const xx = x + dx, yy = y + dy;
      if (xx < x0 || xx > x1 || yy < y0 || yy > y1) continue;
      const mj = mulOf(yy * n + xx);
      if (!Number.isFinite(mj)) continue;
      if (dx && dy && (!Number.isFinite(mulOf(y * n + xx)) || !Number.isFinite(mulOf(yy * n + x)))) continue;
      const nd = d + w * 0.5 * ((Number.isFinite(mi) ? mi : mj) + mj);
      const j = at(xx, yy);
      if (nd < dist[j]) { dist[j] = nd; prev[j] = c; heap.push(nd, j); }
    }
  }
  if (!Number.isFinite(dist[goal])) return null;
  const out = [];
  for (let c = goal, guard = 0; c !== -1 && guard <= W * H; c = prev[c], guard++) out.push([(c % W) + x0, ((c / W) | 0) + y0]);
  return out.reverse();
}

/**
 * How much of a path runs back alongside an earlier part of itself (a dead-end spur or a hairpin).
 * Returns the fraction of points that sit within `near` cells of a point at least `gap` points further along.
 */
export function doublesBack(pts, near = 3, gap = 12) {
  if (pts.length < gap * 2) return 0;
  const key = (x, y) => Math.floor(x / near) * 100003 + Math.floor(y / near);
  const grid = new Map();
  pts.forEach((p, i) => { const k = key(p[0], p[1]); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  let hits = 0;
  pts.forEach((p, i) => {
    const cx = Math.floor(p[0] / near), cy = Math.floor(p[1] / near);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const j of grid.get((cx + a) * 100003 + cy + b) || []) {
        if (Math.abs(j - i) >= gap && Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]) < near) { hits++; return; }
      }
    }
  });
  return hits / pts.length;
}

/** The most the path turns (net, in degrees) within any stretch of `span` points. A loop or hairpin turns 180 or more. */
export function maxTurn(pts, span = 40, step = 5) {
  const hd = [];
  for (let i = 0; i + step < pts.length; i += 2) hd.push(Math.atan2(pts[i + step][1] - pts[i][1], pts[i + step][0] - pts[i][0]));
  let unwrapped = [hd[0] || 0];
  for (let i = 1; i < hd.length; i++) {
    let d = hd[i] - hd[i - 1];
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    unwrapped.push(unwrapped[i - 1] + d);
  }
  const w = Math.max(2, Math.round(span / 2));
  let best = 0;
  for (let i = w; i < unwrapped.length; i++) best = Math.max(best, Math.abs(unwrapped[i] - unwrapped[i - w]));
  return (best * 180) / Math.PI;
}

/**
 * Route through control points in order (join, the player's bends, the end).
 * Later legs avoid what earlier legs used, so a bend pulls the road through the point instead of
 * running to it and back. Returns { all, idx } or { why } when it can't be done sensibly.
 */
export function routeThrough(cost, n, ctrl, pad = 45) {
  let all = [];
  const idx = [0];
  const used = new Set();
  const base = cost.mulOf;
  for (let i = 1; i < ctrl.length; i++) {
    const a = ctrl[i - 1], b = ctrl[i];
    const leg = shortestPath({ ...cost, mulOf: (c) => base(c) * (used.has(c) ? 12 : 1) }, n, a[0], a[1], b[0], b[1], pad);
    if (!leg) return { why: 'No way through from there.' };
    all = all.concat(i === 1 ? leg : leg.slice(1));
    idx.push(all.length - 1);
    for (const [x, y] of leg) {
      if (Math.hypot(x - b[0], y - b[1]) < 3) continue; // the bend point itself stays open
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) used.add((y + dy) * n + x + dx);
    }
  }
  if (ctrl.length > 2 && (doublesBack(all) > 0.06 || maxTurn(smoothPath(all, 3)) > 150)) {
    return { why: 'That bend would make the road loop back on itself. Try a spot closer to the route.' };
  }
  return { all, idx };
}

/** Moving-average smoothing that keeps both ends where they are. */
export function smoothPath(pts, passes = 3) {
  let cur = pts;
  for (let pass = 0; pass < passes; pass++) {
    const prev = cur;
    cur = prev.map((p, k) => {
      if (k === 0 || k === prev.length - 1) return p;
      let sx = 0, sy = 0, c = 0;
      for (let q = Math.max(0, k - 2); q <= Math.min(prev.length - 1, k + 2); q++) { sx += prev[q][0]; sy += prev[q][1]; c++; }
      return [sx / c, sy / c];
    });
  }
  return cur;
}

/**
 * @param {object} o
 *  n, cell, elev (Float32Array), acc (flow accumulation, per cell), level (lake surface elevation)
 *  water, wall, noBuild, lotMask, existing: Uint8Array(n*n) (existing = cells of existing public roads, not under water)
 *  runs: [{ pieces: [{ id, pts: [[x,y],...] }] }]  road pieces grouped into runs (a run = pieces joined end to end)
 *  own, linkBase (when a lake grows): the town's own road cells hold their owner's code (piece id, or -2 - link id; -1 elsewhere), are also
 *    marked in `existing`, and can be joined anywhere without an entrance penalty; new links are numbered from linkBase
 * @returns { links, unreachable: run indexes, noPublicRoad, attach: per-run piece index where its link joins }
 */
export function routeNetwork(o) {
  const { n, cell, elev, acc, level, water, wall, noBuild, lotMask, existing, runs } = o;
  const N = n * n;
  // ---- raster of the pieces: which piece / run owns a cell
  const pieceAt = new Int32Array(N).fill(-1);
  const runOfPiece = new Map();
  const idxOfPiece = new Map();
  let x0 = n, y0 = n, x1 = 0, y1 = 0;
  runs.forEach((r, ri) => r.pieces.forEach((p, pi) => {
    runOfPiece.set(p.id, ri); idxOfPiece.set(p.id, pi);
    for (let i = 1; i < p.pts.length; i++) {
      const [ax, ay] = p.pts[i - 1], [bx, by] = p.pts[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(ax + ((bx - ax) * s) / steps), y = Math.round(ay + ((by - ay) * s) / steps);
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        pieceAt[y * n + x] = p.id;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }));
  const margin = Math.round(ROUTE_MARGIN_M / cell);
  const wx0 = Math.max(1, x0 - margin), wy0 = Math.max(1, y0 - margin);
  const wx1 = Math.min(n - 2, x1 + margin), wy1 = Math.min(n - 2, y1 + margin);
  const inWin = (x, y) => x >= wx0 && x <= wx1 && y >= wy0 && y <= wy1;

  const cost = makeCost(o, pieceAt);
  const { mulOf } = cost;

  // ---- grow a tree from existing public roads (or from the biggest run if there are none in range)
  const inTree = new Uint8Array(N);
  const owner = new Int32Array(N).fill(-1); // piece id (>=0), link id (<= -2 encoded as -2-id), -1 existing/none
  let havePublic = false;
  for (let y = wy0; y <= wy1; y++) for (let x = wx0; x <= wx1; x++) {
    const i = y * n + x;
    if (existing[i] && !water[i]) { inTree[i] = 1; havePublic = true; if (o.own) owner[i] = o.own[i]; }
  }
  const connected = new Array(runs.length).fill(false);
  const attach = new Array(runs.length).fill(0);
  const cellsOfRun = runs.map(() => []);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const pid = pieceAt[y * n + x];
    if (pid >= 0) cellsOfRun[runOfPiece.get(pid)].push(y * n + x);
  }
  const links = [], linkBase = o.linkBase || 0;
  // ---- lake-road joins: ready-made roads between neighbouring runs on the same shore. A run joined to others is
  // connected together with them, and each join becomes a link hanging off the side that is already connected.
  const joinsOf = runs.map(() => []);
  const joinUsed = new Set();
  const wetCells = (a, b) => { // of a straight line, off the dam
    const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    let c = 0;
    for (let s = 0; s <= k; s++) { const i = Math.round(a[1] + ((b[1] - a[1]) * s) / k) * n + Math.round(a[0] + ((b[0] - a[0]) * s) / k); if (water[i] && !o.wall?.[i]) c++; }
    return c;
  };
  (o.joins || []).forEach((j, ji) => {
    const ra = runOfPiece.get(j.pieceA), rb = runOfPiece.get(j.pieceB);
    if (ra === undefined || rb === undefined) return;
    j.ji = ji;
    if (j.from && j.to) { // beside the dam: follow the dam top
      const path = shortestPath(cost, n, j.from[0], j.from[1], j.to[0], j.to[1], 60);
      if (path) {
        let len = 0; for (let k = 1; k < path.length; k++) len += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
        const direct = Math.hypot(j.to[0] - j.from[0], j.to[1] - j.from[1]);
        // never a long swing, unless the plain line would go through the water: then a way round a bay and over the dam is fine
        if (len <= (wetCells(j.from, j.to) > 3 ? 5 : 2.5) * direct + 6) { j.pts = [j.from, ...path, j.to]; j.dry = true; }
      }
      if (!j.dry && wetCells(j.from, j.to) > 14) return; // open water and no way over the dam: no road here
    }
    joinsOf[ra].push(j);
    if (rb !== ra) joinsOf[rb].push(j); // both ends in one run: lots all the way round, and this closes the circle
  });
  const lineLength = (pts) => { let t = 0, fresh = 0; for (let k = 1; k < pts.length; k++) {
    const seg = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    t += seg;
    const mx = Math.round((pts[k][0] + pts[k - 1][0]) / 2), my = Math.round((pts[k][1] + pts[k - 1][1]) / 2);
    const c = my * n + mx;
    if (!(c >= 0 && c < N) || (!existing[c] && pieceAt[c] < 0)) fresh += seg;
  } return [t * cell, fresh * cell]; };
  const addToTree = (pts, ownerCode) => {
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let sx = 0; sx <= steps; sx++) {
        const x = Math.round(ax + ((bx - ax) * sx) / steps), y = Math.round(ay + ((by - ay) * sx) / steps);
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const c = y * n + x;
        if (!inTree[c]) { inTree[c] = 1; owner[c] = ownerCode; }
      }
    }
  };
  const connectComponent = (start) => {
    const queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      for (const j of joinsOf[cur]) {
        if (joinUsed.has(j.ji)) continue;
        joinUsed.add(j.ji);
        const ra = runOfPiece.get(j.pieceA), rb = runOfPiece.get(j.pieceB);
        const fromA = ra === cur;
        const other = fromA ? rb : ra;
        const pts = (fromA ? j.pts : j.pts.slice().reverse()).map((p) => [p[0], p[1]]);
        const [lengthM, newLengthM] = lineLength(pts);
        const redundant = connected[other];
        const link = {
          id: linkBase + links.length, pts, run: redundant ? -1 : other, parent: { type: 'seg', id: fromA ? j.pieceA : j.pieceB },
          attachPiece: fromA ? j.pieceB : j.pieceA, lengthM, newLengthM, ring: true, loop: redundant,
        };
        links.push(link);
        addToTree(pts, -2 - link.id);
        if (!redundant) {
          connected[other] = true;
          attach[other] = idxOfPiece.get(link.attachPiece);
          for (const c of cellsOfRun[other]) { inTree[c] = 1; owner[c] = pieceAt[c]; }
          queue.push(other);
        }
      }
    }
  };

  let noPublicRoad = false;
  if (!havePublic && runs.length) {
    noPublicRoad = true;
    let best = 0;
    runs.forEach((r, ri) => { if (r.pieces.length > runs[best].pieces.length) best = ri; });
    for (const i of cellsOfRun[best]) { inTree[i] = 1; owner[i] = pieceAt[i]; }
    connected[best] = true;
    connectComponent(best);
  }

  const unreachable = [];
  const dist = new Float64Array(N);
  const prev = new Int32Array(N);
  const stamp = new Int32Array(N);
  let round = 0;
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

  const todo = () => runs.map((_, i) => i).filter((i) => !connected[i] && !unreachable.includes(i));
  for (let left = todo(); left.length; left = todo()) {
    round++;
    const heap = new Heap(4096);
    // Lot groups join each other along the shore first. Once there is an entrance, a further junction
    // with a public road has to save more than the penalty to be worth it.
    const entrances = links.filter((l) => !l.parent).length + (o.own ? 1 : 0); // a town that is there already has its way in
    const fee = entrances > 0 ? (o.entrancePenalty ?? ENTRANCE_PENALTY_CELLS) : 0;
    for (let y = wy0; y <= wy1; y++) for (let x = wx0; x <= wx1; x++) {
      const i = y * n + x;
      if (!inTree[i]) continue;
      const start = existing[i] && owner[i] === -1 ? fee : 0;
      stamp[i] = round; dist[i] = start; prev[i] = -1;
      heap.push(start, i);
    }
    let hit = -1;
    while (heap.n) {
      const i = heap.pop();
      const d = heap.popped;
      if (stamp[i] !== round || d > dist[i]) continue;
      const pid = pieceAt[i];
      if (pid >= 0 && !connected[runOfPiece.get(pid)] && !unreachable.includes(runOfPiece.get(pid))) { hit = i; break; }
      const x = i % n, y = (i - x) / n;
      const mi = mulOf(i);
      for (const [dx, dy, w] of D8) {
        const xx = x + dx, yy = y + dy;
        if (!inWin(xx, yy)) continue;
        const j = yy * n + xx;
        const mj = mulOf(j);
        if (!Number.isFinite(mj)) continue;
        if (dx && dy && (!Number.isFinite(mulOf(y * n + xx)) || !Number.isFinite(mulOf(yy * n + x)))) continue; // no corner cutting past water
        const nd = d + w * 0.5 * (mi + mj) + (fee && existing[j] && !existing[i] ? fee : 0); // a new junction onto a public road
        if (stamp[j] !== round || nd < dist[j]) { stamp[j] = round; dist[j] = nd; prev[j] = i; heap.push(nd, j); }
      }
    }
    if (hit < 0) {
      // nothing left can be reached: all remaining runs are unreachable
      for (const r of left) unreachable.push(r);
      break;
    }
    const path = [];
    for (let c = hit; c !== -1; c = prev[c]) path.push(c);
    path.reverse(); // from the tree to the run
    const src = path[0];
    const ri = runOfPiece.get(pieceAt[hit]);
    // where does it start? on an existing road, on a piece of a connected run, or on an earlier link
    let parent = null;
    if (owner[src] >= 0) parent = { type: 'seg', id: owner[src] };
    else if (owner[src] <= -2) parent = { type: 'link', id: -2 - owner[src] };
    // smooth the path (average of neighbours), keep the ends
    const pts = smoothPath(path.map((c) => [c % n, (c - (c % n)) / n]));
    let total = 0, fresh = 0;
    for (let k = 1; k < path.length; k++) {
      const seg = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      total += seg;
      const c = path[k];
      if (!existing[c] && pieceAt[c] < 0) fresh += seg;
    }
    const link = {
      id: linkBase + links.length, pts, run: ri, parent, attachPiece: pieceAt[hit],
      lengthM: total * cell, newLengthM: fresh * cell,
    };
    links.push(link);
    attach[ri] = idxOfPiece.get(pieceAt[hit]);
    connected[ri] = true;
    for (const c of path) if (!inTree[c]) { inTree[c] = 1; owner[c] = -2 - link.id; }
    for (const c of cellsOfRun[ri]) { inTree[c] = 1; owner[c] = pieceAt[c]; }
    connectComponent(ri);
  }
  return { links, unreachable, noPublicRoad, attach, connected, cost: { mulOf }, pieceAt };
}
