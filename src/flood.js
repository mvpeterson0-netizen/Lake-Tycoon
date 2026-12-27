// Pure terrain/flood logic. Grid: row-major, x = column (east), y = row (south).
import {
  SQM_PER_ACRE, M3_PER_ACRE_FT, M_PER_MILE, M3_PER_YD3, DAM_CREST_WIDTH_M,
  DAM_SIDE_SLOPE, FREEBOARD_M, COST_PER_YD3_FILL, SPILLWAY_FRACTION,
  LAND_COST_PER_ACRE, SITE_FIXED_COST,
} from './constants.js';
import { riverSpillway } from './economy.js';

const LEAK_WINDOW = 25; // cells: how far downstream of the wall we look for escaping water
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function unit(x, y) {
  const l = Math.hypot(x, y);
  return l < 1e-9 ? [0, 1] : [x / l, y / l];
}

/**
 * Hydrology for a DEM (cached on the dem): fill pits with priority-flood, then
 * accumulate flow. Returns { recv: receiver cell per cell (-1 = outlet), acc: cells draining through }.
 */
export function hydrology(dem) {
  if (dem.hydro) return dem.hydro;
  const { n, elev } = dem;
  const N = n * n;
  const filled = new Float32Array(N);
  const recv = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const order = new Int32Array(N);
  // binary min-heap of cell indices keyed by filled[]
  const heap = new Int32Array(N);
  let size = 0;
  const push = (c) => {
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (filled[heap[p]] <= filled[c]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = c;
  };
  const pop = () => {
    const top = heap[0];
    const last = heap[--size];
    let i = 0;
    for (;;) {
      let l = 2 * i + 1;
      if (l >= size) break;
      if (l + 1 < size && filled[heap[l + 1]] < filled[heap[l]]) l++;
      if (filled[heap[l]] >= filled[last]) break;
      heap[i] = heap[l];
      i = l;
    }
    heap[i] = last;
    return top;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) {
        const c = y * n + x;
        filled[c] = elev[c];
        closed[c] = 1;
        push(c);
      }
    }
  }
  let oc = 0;
  while (size) {
    const c = pop();
    order[oc++] = c;
    const x = c % n, y = (c - x) / n;
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const j = ny * n + nx;
      if (closed[j]) continue;
      closed[j] = 1;
      filled[j] = Math.max(elev[j], filled[c] + 1e-3);
      recv[j] = c;
      push(j);
    }
  }
  const acc = new Float32Array(N).fill(1);
  for (let k = oc - 1; k >= 0; k--) {
    const c = order[k];
    if (recv[c] >= 0) acc[recv[c]] += acc[c];
  }
  dem.hydro = { recv, acc };
  return dem.hydro;
}

/**
 * Snap a tapped cell to the nearest meaningful stream (high flow accumulation)
 * within r cells; falls back to the lowest nearby cell.
 */
export function snapToValley(dem, cx, cy, r = 30, minAcc = 40) {
  const { n, elev } = dem;
  const { acc } = hydrology(dem);
  // Widen the search if everything nearby is an existing lake (cannot build there).
  for (const radius of [r, r * 2, r * 4, r * 8]) {
    let best = null, bs = 0;
    let low = null, lv = Infinity;
    for (let y = Math.max(0, cy - radius); y <= Math.min(n - 1, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(n - 1, cx + radius); x++) {
        const d2 = (x - cx) ** 2 + (y - cy) ** 2;
        if (d2 > radius * radius) continue;
        const i = y * n + x;
        if (dem.noBuild && dem.noBuild[i]) continue;
        if (elev[i] < lv) { lv = elev[i]; low = [x, y]; }
        // prefer big streams, but not at the cost of walking far from the tap
        const score = acc[i] / (1 + Math.sqrt(d2) / 6);
        if (acc[i] >= minAcc && score > bs) { bs = score; best = [x, y]; }
      }
    }
    if (best || low) return best || low;
  }
  return [cx, cy];
}

/** Downstream direction (unit vector): follow the drainage path downhill. */
export function flowDirection(dem, cx, cy, steps = 18) {
  const { n } = dem;
  const { recv } = hydrology(dem);
  let c = cy * n + cx;
  for (let s = 0; s < steps && recv[c] >= 0; s++) c = recv[c];
  const x = c % n, y = (c - x) / n;
  const dx = x - cx, dy = y - cy;
  return Math.hypot(dx, dy) < 3 ? [0, 1] : unit(dx, dy);
}

/**
 * Place a dam near a tapped cell. It runs across the valley (perpendicular to
 * the stream), ending where the ground rises `reachM` above the valley floor.
 */
export function placeDam(dem, tapX, tapY, reachM = 8, maxHalf = 50, snap = 30) {
  const { n, elev } = dem;
  const [cx, cy] = snapToValley(dem, Math.round(tapX), Math.round(tapY), snap);
  const [fx, fy] = flowDirection(dem, cx, cy);
  const nx = -fx, ny = -fy; // upstream
  const tx = -ny, ty = nx;
  const base = elev[cy * n + cx];
  const reach = (sign) => {
    let k = 8;
    for (; k < maxHalf; k++) {
      const x = Math.round(cx + sign * tx * k), y = Math.round(cy + sign * ty * k);
      if (x < 1 || y < 1 || x >= n - 1 || y >= n - 1) break;
      if (elev[y * n + x] > base + reachM || (dem.noBuild && dem.noBuild[y * n + x])) break;
    }
    return k;
  };
  const ka = reach(1), kb = reach(-1);
  return {
    a: { x: cx + tx * ka, y: cy + ty * ka },
    b: { x: cx - tx * kb, y: cy - ty * kb },
    n: { x: nx, y: ny },
  };
}

/** Move a dam endpoint, keeping the upstream side the same. */
export function moveEndpoint(dam, which, x, y) {
  const next = { ...dam, a: { ...dam.a }, b: { ...dam.b }, n: { ...dam.n }, auto: false };
  next[which] = { x, y };
  const tx = next.b.x - next.a.x, ty = next.b.y - next.a.y;
  if (Math.hypot(tx, ty) < 2) return dam;
  const [ux, uy] = unit(-ty, tx);
  next.n = ux * dam.n.x + uy * dam.n.y >= 0 ? { x: ux, y: uy } : { x: -ux, y: -uy };
  return next;
}

/** Slide the whole dam so its centre is at (x,y). */
export function moveDam(dam, x, y) {
  const cx = (dam.a.x + dam.b.x) / 2, cy = (dam.a.y + dam.b.y) / 2;
  const dx = x - cx, dy = y - cy;
  return {
    a: { x: dam.a.x + dx, y: dam.a.y + dy },
    b: { x: dam.b.x + dx, y: dam.b.y + dy },
    n: { ...dam.n },
  };
}

function distToSegment(px, py, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const l2 = vx * vx + vy * vy;
  let t = l2 ? ((px - a.x) * vx + (py - a.y) * vy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + t * vx), py - (a.y + t * vy));
}

/** A copy of a dam (and of its upper dam, if it has one), moved by `off` cells. */
export const copyDam = (d, off = 0) => ({
  a: { x: d.a.x + off, y: d.a.y + off }, b: { x: d.b.x + off, y: d.b.y + off }, n: { ...d.n }, auto: !!d.auto, ...(d.built ? { built: true } : {}), ...(d.up ? { up: copyDam(d.up, off) } : {}),
});
/** Cells (by index) the dam's walls occupy, the upper dam's too. */
export const damCells = (dem, dam) => (dam.up ? [...wallCells(dem, dam), ...wallCells(dem, dam.up)] : wallCells(dem, dam));
function wallCells(dem, dam) {
  const { n } = dem;
  const x0 = Math.max(0, Math.floor(Math.min(dam.a.x, dam.b.x) - 2));
  const x1 = Math.min(n - 1, Math.ceil(Math.max(dam.a.x, dam.b.x) + 2));
  const y0 = Math.max(0, Math.floor(Math.min(dam.a.y, dam.b.y) - 2));
  const y1 = Math.min(n - 1, Math.ceil(Math.max(dam.a.y, dam.b.y) + 2));
  const cells = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (distToSegment(x, y, dam.a, dam.b) <= 0.75) cells.push(y * n + x);
    }
  }
  return cells;
}

/** Valley floor under the dam: the lowest ground along the wall. */
export function damBaseElevation(dem, dam) {
  let m = Infinity;
  for (const i of wallCells(dem, dam)) m = Math.min(m, dem.elev[i]);
  return m;
}

/** Land (square miles) that drains to the biggest river this dam holds back: one that crosses the wall or runs under the lake. 0 for small streams. */
export function riverAt(dem, dam, water) {
  const { n } = dem;
  const { a, b } = dam;
  const side = (p, q, x, y) => (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
  let best = 0;
  for (const r of dem.rivers || []) {
    if (r.sqmi <= best) continue;
    let wet = 0, hit = false;
    for (let i = 1; i < r.xs.length && !hit; i++) {
      const p = { x: r.xs[i - 1], y: r.ys[i - 1] }, q = { x: r.xs[i], y: r.ys[i] };
      if (side(a, b, p.x, p.y) * side(a, b, q.x, q.y) < 0 && side(p, q, a.x, a.y) * side(p, q, b.x, b.y) < 0) { hit = true; break; }
      const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y)));
      for (let s = 0; s < steps; s++) {
        const x = Math.round(p.x + ((q.x - p.x) * s) / steps), y = Math.round(p.y + ((q.y - p.y) * s) / steps);
        if (x >= 0 && y >= 0 && x < n && y < n && water[y * n + x] && ++wet >= 5) { hit = true; break; }
      }
    }
    if (hit) best = r.sqmi;
  }
  return best;
}

/**
 * Fill the lake upstream of the dam to (base + heightM).
 * `dam.up`, if set, is a second wall further up the valley that ends the lake there and leads the stream past it.
 * Returns the water mask, stats and a `status` of 'ok' | 'dry' | 'leak' | 'edge'.
 */
export function computeLake(dem, dam, heightM) {
  const { n, elev, cell } = dem;
  const wall = new Uint8Array(n * n);
  const wallIdx = damCells(dem, dam);
  for (const i of wallIdx) wall[i] = 1;
  const base = damBaseElevation(dem, dam);
  const level = base + heightM;
  const cx = (dam.a.x + dam.b.x) / 2, cy = (dam.a.y + dam.b.y) / 2;
  const halfLen = Math.hypot(dam.b.x - dam.a.x, dam.b.y - dam.a.y) / 2;

  // Seed: lowest non-wall cell within a few cells upstream of the dam centre.
  let seed = -1, sv = Infinity;
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const x = Math.round(cx + dam.n.x * 4 + dx), y = Math.round(cy + dam.n.y * 4 + dy);
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const i = y * n + x;
      if (!wall[i] && !(dem.noBuild && dem.noBuild[i]) && elev[i] < sv && (x - cx) * dam.n.x + (y - cy) * dam.n.y > 1.5) {
        sv = elev[i]; seed = i;
      }
    }
  }

  const water = new Uint8Array(n * n);
  let count = 0, leak = false, edge = false, maxDepth = 0, volume = 0;
  if (seed >= 0 && elev[seed] <= level) {
    const q = dem._q || (dem._q = new Int32Array(n * n));
    let h = 0, t = 0;
    q[t++] = seed; water[seed] = 1;
    while (h < t) {
      const i = q[h++];
      const x = i % n, y = (i - x) / n;
      count++;
      const d = level - elev[i];
      volume += d * cell * cell;
      if (d > maxDepth) maxDepth = d;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) edge = true;
      const sAlong = (x - cx) * dam.n.x + (y - cy) * dam.n.y; // >0 upstream
      if (sAlong < -1.5 && sAlong > -LEAK_WINDOW) {
        const lateral = Math.abs((x - cx) * -dam.n.y + (y - cy) * dam.n.x);
        if (lateral <= halfLen + LEAK_WINDOW) leak = true;
      }
      for (let k = 0; k < 4; k++) {
        const nx = x + N8[k][0], ny = y + N8[k][1];
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
        const j = ny * n + nx;
        if (water[j] || wall[j] || elev[j] > level) continue;
        if (dem.noBuild && dem.noBuild[j]) continue; // existing lakes are not the player's water
        water[j] = 1; q[t++] = j;
      }
    }
  }

  // A puddle of a few cells is not a lake.
  if (!leak && count < 10) { water.fill(0); count = 0; volume = 0; maxDepth = 0; edge = false; }

  // Water that gets around the wall is not a lake: report it as a spill instead.
  let spill = null, spillAcres = 0;
  if (leak) {
    spill = water.slice();
    spillAcres = (count * cell * cell) / SQM_PER_ACRE;
    water.fill(0);
    count = 0; volume = 0; maxDepth = 0;
  }

  // Shoreline: count water/non-water edges, corrected for the stair-step overcount.
  let edges = 0;
  if (count) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!water[y * n + x]) continue;
        if (x === 0 || !water[y * n + x - 1]) edges++;
        if (x === n - 1 || !water[y * n + x + 1]) edges++;
        if (y === 0 || !water[(y - 1) * n + x]) edges++;
        if (y === n - 1 || !water[(y + 1) * n + x]) edges++;
      }
    }
  }
  const acres = (count * cell * cell) / SQM_PER_ACRE;
  const shorelineMiles = (edges * cell * (Math.PI / 4)) / M_PER_MILE;

  // Embankment: trapezoid cross-section along the wall, crest = level + freeboard.
  const crest = level + FREEBOARD_M;
  const wallCost = (d) => {
    const len = Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y), steps = Math.max(2, Math.ceil(len)), stepLen = (len * cell) / steps;
    let m3 = 0;
    for (let s = 0; s <= steps; s++) {
      const f = s / steps, x = Math.round(d.a.x + (d.b.x - d.a.x) * f), y = Math.round(d.a.y + (d.b.y - d.a.y) * f);
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const hgt = crest - elev[y * n + x];
      if (hgt > 0) m3 += hgt * (DAM_CREST_WIDTH_M + DAM_SIDE_SLOPE * hgt) * stepLen;
    }
    return (m3 / M3_PER_YD3) * COST_PER_YD3_FILL * (1 + SPILLWAY_FRACTION);
  };
  const lenCells = Math.hypot(dam.b.x - dam.a.x, dam.b.y - dam.a.y), upWall = dam.up ? wallCost(dam.up) : 0, upHeld = dam.up?.built ? upWall : 0, upCost = upWall - upHeld; // one that already stands is paid for
  const damCost = wallCost(dam) + upCost;
  const landCost = acres * LAND_COST_PER_ACRE;
  const river = riverAt(dem, dam, water);
  const spillCost = heightM > 0 && count ? riverSpillway(river) : 0;
  const cost = heightM > 0 ? damCost + spillCost + landCost + SITE_FIXED_COST : 0;

  const status = leak ? 'leak' : count === 0 ? 'dry' : edge ? 'edge' : 'ok';
  return {
    water, spill, spillAcres, status, level, crest, acres, shorelineMiles,
    maxDepthM: maxDepth, volumeAcreFt: volume / M3_PER_ACRE_FT,
    damLengthM: lenCells * cell, damHeightM: heightM + FREEBOARD_M,
    damCost, upCost, upHeld, dams: dam.up ? [dam, dam.up] : [dam], spillCost, riverSqMi: river, landCost, cost,
  };
}
