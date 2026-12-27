// Where docks and boats go. Everything here works in cell coordinates (10 m) on the same softened water the map draws,
// so a dock that passes these checks also looks right on the screen.

/** How wet a spot is, 0 to 1, exactly as the ground shader sees it: the water cells blurred once, then sampled smoothly. */
export function wetness(water, n) {
  const seen = new Map();
  const at = (x, y) => water[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))] ? 1 : 0;
  const cell = (x, y) => {
    const k = y * n + x;
    let v = seen.get(k);
    if (v === undefined) {
      v = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) v += at(x + i, y + j) * (2 - Math.abs(i)) * (2 - Math.abs(j));
      seen.set(k, (v /= 16));
    }
    return v;
  };
  const weights = (f) => [(1 - f) ** 3 / 6, (4 - 6 * f * f + 3 * f ** 3) / 6, (4 - 6 * (1 - f) ** 2 + 3 * (1 - f) ** 3) / 6, f ** 3 / 6];
  const wet = (px, py) => {
    const x = Math.floor(px - 0.5), y = Math.floor(py - 0.5), wx = weights(px - 0.5 - x), wy = weights(py - 0.5 - y);
    let v = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) v += wx[i] * wy[j] * cell(x - 1 + i, y - 1 + j);
    return v;
  };
  /** The same without softening: also shows islets too small to be drawn. */
  wet.raw = (px, py) => {
    const x = Math.floor(px - 0.5), y = Math.floor(py - 0.5), f = px - 0.5 - x, g = py - 0.5 - y;
    return (at(x, y) * (1 - f) + at(x + 1, y) * f) * (1 - g) + (at(x, y + 1) * (1 - f) + at(x + 1, y + 1) * f) * g;
  };
  return wet;
}

export const SHORE = 0.5; // the drawn shoreline
const AFLOAT = 0.62; // past the pale shallows: clearly open water
export const RAMP = 0.15; // the only part of a dock that may touch the bank, in cells (1.5 m)

/** The parts of a dock as boxes [x0, y0, x1, y1]; +y runs out over the water from the shoreline at y = 0. */
export function dockParts({ len, side, head, boat }) {
  const parts = [{ kind: 'deck', box: [-0.1, -RAMP, 0.1, len] }];
  if (head) parts.push({ kind: 'head', box: side > 0 ? [-0.1, len - 0.22, 0.72, len] : [-0.72, len - 0.22, 0.1, len] });
  if (boat) { const y = len - (head ? 0.85 : 0.6); parts.push({ kind: 'boat', box: [side * 0.42 - 0.22, y - 0.5, side * 0.42 + 0.22, y + 0.54] }); }
  return parts;
}
const place = (d, x, y) => [d.x + d.dx * y - d.dy * x, d.y + d.dy * y + d.dx * x];
/** Points covering every part of a placed dock: { kind, x, y, out } with `out` = distance from the shoreline. */
export function dockPoints(d) {
  const pts = [];
  for (const { kind, box: [x0, y0, x1, y1] } of dockParts(d)) {
    const nx = Math.max(1, Math.ceil((x1 - x0) / 0.2)), ny = Math.max(1, Math.ceil((y1 - y0) / 0.12));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const out = y0 + ((y1 - y0) * j) / ny, [x, y] = place(d, x0 + ((x1 - x0) * i) / nx, out);
      pts.push({ kind, x, y, out });
    }
  }
  return pts;
}
function afloat(d, wet) {
  const [tx, ty] = place(d, 0, d.len + 0.6); // room to steer past the end, so a dock never bridges a narrow inlet
  if (wet(tx, ty) < AFLOAT) return false;
  return dockPoints(d).every((p) => (p.kind === 'deck' && p.out < 0.45 ? p.out <= 0.05 || wet(p.x, p.y) > SHORE && (p.out < 0.3 || wet.raw(p.x, p.y) > 0.5) : wet(p.x, p.y) > AFLOAT && wet.raw(p.x, p.y) > 0.5));
}

/**
 * The best dock for a home of this level on a lot, or null when the water there is too narrow or too far off.
 * `front` = waterfront points of the lot, `dir` = the way the lot faces, `taken` = points of docks already placed nearby.
 */
export function planDock(front, dir, level, side, wet, taken = []) {
  const full = 1.3 + level * 0.28, tries = [];
  for (const [len, head, boat] of [[full, level >= 2, true], [1.5, false, true], [1.2, false, false], [0.85, false, false]]) if (len <= full) tries.push([len, head, boat && (level >= 2 || side > 0)]);
  const spots = [];
  for (const [fx, fy, off] of front) for (const turn of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8]) {
    const c = Math.cos(turn), s = Math.sin(turn), dx = dir[0] * c - dir[1] * s, dy = dir[0] * s + dir[1] * c;
    let a = -2;
    if (wet(fx + dx * a, fy + dy * a) > SHORE) continue; // starts in the water: not this lot's bank
    while (a < 2.5 && wet(fx + dx * a, fy + dy * a) <= SHORE) a += 0.1;
    if (a >= 2.5) continue;
    spots.push({ x: fx + dx * a, y: fy + dy * a, dx, dy, cost: off * 0.5 + Math.abs(turn) + Math.max(0, a) * 0.4 });
  }
  spots.sort((p, q) => p.cost - q.cost);
  for (const [len, head, boat] of tries) for (const p of spots) for (const sd of [side, -side]) {
    const d = { x: p.x, y: p.y, dx: p.dx, dy: p.dy, len, head, boat, side: sd };
    if (afloat(d, wet) && !(taken.length && dockPoints(d).some((q) => taken.some((t) => Math.abs(t.x - q.x) < 0.45 && Math.abs(t.y - q.y) < 0.45)))) return d;
  }
  return null;
}

// ---------- the marina's pier and the restaurant's deck ----------
const PIER_HALF = 1.05, PIER_FULL = 5.7, PIER_ROOM = 0.8; // half the width with boats in, the length for 20 slips, water kept free past the end
/** How long a pier with this many slips is drawn, in cells. */
export const pierLength = (slips) => slips * 0.25 + 0.7;
/** Slips that fit on a pier this long: 0, 10 or 20. */
export const slipsAt = (len) => (len >= 4.9 ? 20 : len >= 2.8 ? 10 : 0);
/** Points covering a pier (or, with `eat`, a restaurant's deck and the place to tie up) and the boats at it. */
export function pierPoints({ x, y, dx, dy, len }, eat = false) {
  const half = eat ? 1.2 : PIER_HALF, end = eat ? 2.6 : len + 0.4, pts = [];
  for (let v = 0; v <= end; v += 0.3) for (let u = -half; u <= half + 1e-9; u += half / 3) pts.push({ kind: 'pier', x: x + dx * v - dy * u, y: y + dy * v + dx * u, out: v });
  return pts;
}
/** Where a pier can leave this lot and run out over open water: { x, y, dx, dy, len }, or null when there is no room for even the smallest.
 *  The longest clear reach wins, straight out from the lot if it can. `taken` = points of other piers. */
export function pierSpot(front, dir, wet, taken = [], eat = false) {
  const want = eat ? 2.6 : PIER_FULL, half = eat ? 0.75 : PIER_HALF, least = eat ? 2.4 : 2.8;
  let best = null;
  for (const [fx, fy, off] of front) for (const turn of [0, 0.12, -0.12, 0.25, -0.25, 0.4, -0.4]) {
    const c = Math.cos(turn), s = Math.sin(turn), dx = dir[0] * c - dir[1] * s, dy = dir[0] * s + dir[1] * c;
    let a = -2.5;
    if (wet(fx + dx * a, fy + dy * a) > SHORE) continue;
    while (a < 2.5 && wet(fx + dx * a, fy + dy * a) <= SHORE) a += 0.1;
    if (a >= 2.5) continue;
    const x = fx + dx * a, y = fy + dy * a;
    const clear = (v) => [-half, -half / 2, 0, half / 2, half].every((u) => { const px = x + dx * v - dy * u, py = y + dy * v + dx * u; return wet(px, py) > AFLOAT && wet.raw(px, py) > 0.5; });
    let v = 0.7;
    while (v < want + PIER_ROOM && clear(v)) v += 0.1;
    const spot = { x, y, dx, dy, len: Math.min(want, v - PIER_ROOM) }, score = spot.len - off * 0.35 - Math.abs(turn) * 1.5;
    if (spot.len < least || (best && score <= best.score)) continue;
    if (taken.length && pierPoints(spot, eat).some((q) => taken.some((t) => Math.abs(t.x - q.x) < 0.45 && Math.abs(t.y - q.y) < 0.45))) continue;
    best = { ...spot, score };
  }
  if (best) delete best.score;
  return best;
}

/** The drawn shoreline as closed loops of points, in cells. Used to keep yards from covering the water. */
export function waterLoops(water, n, wet) {
  let x0 = n, y0 = n, x1 = -1, y1 = -1;
  for (let i = 0; i < n * n; i++) if (water[i]) { const x = i % n, y = (i / n) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return [];
  x0 -= 3; y0 -= 3;
  const w = x1 - x0 + 5, h = y1 - y0 + 5, v = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) v[y * w + x] = x === 0 || y === 0 || x === w - 1 || y === h - 1 ? 0 : wet(x + x0, y + y0);
  // marching squares: every crossing of a grid edge links to the next one, water kept on the same side
  const next = new Map(), pos = new Map();
  const cross = (ax, ay, bx, by) => {
    const a = v[ay * w + ax], b = v[by * w + bx], t = (SHORE - a) / (b - a), k = (Math.min(ay, by) * w + Math.min(ax, bx)) * 2 + (ax === bx ? 1 : 0);
    if (!pos.has(k)) pos.set(k, [x0 + ax + (bx - ax) * t, y0 + ay + (by - ay) * t]);
    return k;
  };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const c = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]], on = c.map(([i, j]) => v[j * w + i] > SHORE);
    const ins = [], outs = [];
    for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4]; if (on[k] !== on[(k + 1) % 4]) (on[k] ? outs : ins).push(cross(...a, ...b)); }
    if (ins.length === 1) next.set(outs[0], ins[0]);
    else if (ins.length === 2) { // two corners wet, two dry: keep the wet corners apart
      for (let k = 0; k < 4; k++) if (on[k]) next.set(cross(...c[k], ...c[(k + 1) % 4]), cross(...c[(k + 3) % 4], ...c[k]));
    }
  }
  const loops = [];
  while (next.size) {
    const first = next.keys().next().value, loop = [];
    for (let k = first; next.has(k);) { loop.push(pos.get(k)); const to = next.get(k); next.delete(k); k = to; }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}
