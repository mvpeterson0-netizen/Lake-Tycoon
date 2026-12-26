// B lots: lots on the far side of the lake road, across the street from the lakefront (A) lots.
// Pure functions on plain arrays, in DEM cell units like lots.js. They are laid after the roads are routed, so every
// road keeps its place and a B lot only goes where no road, lot, water, creek or steep ground is in the way.
import {
  M_PER_FT, SQM_PER_ACRE, ROAD_WIDTH_M, PRICE_ROUND, B_PRICE_FACTOR, B_MAX_GRADE, B_MIN_ABOVE_LAKE_M, CREEK_MIN_CATCHMENT_CELLS, lotDepthFt,
} from './constants.js';
import { lotPrice, lotTaper, lotUse, quadsOverlap, shrink } from './lots.js';
import { chainRoads, distSeg, inPoly } from './art.js';

/** `use` = the share left after the awkward-lot rules (tight corner, slope), the same rules as for A lots. */
export const bLotPrice = (acres, use = 1) => Math.max(PRICE_ROUND, Math.round((lotPrice(acres, null) * B_PRICE_FACTOR * use) / PRICE_ROUND) * PRICE_ROUND);

const area = (q) => {
  let a = 0;
  for (let i = 0; i < q.length; i++) { const [x0, y0] = q[i], [x1, y1] = q[(i + 1) % q.length]; a += x0 * y1 - x1 * y0; }
  return Math.abs(a) / 2;
};
const bounds = (q) => q.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const apart = (a, b, m) => a[2] + m < b[0] || b[2] + m < a[0] || a[3] + m < b[1] || b[3] + m < a[1];

/** Average slope of the ground inside the outline, or null where a B lot cannot go (blocked, wet, a creek, too steep). */
export function lotSlope(poly, { n, cell, elev, acc, level, blocked }) {
  const [x0, y0, x1, y1] = bounds(poly);
  if (x0 < 2 || y0 < 2 || x1 > n - 3 || y1 > n - 3) return null;
  let slope = 0, cells = 0;
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
    if (!inPoly(x, y, poly)) continue;
    const i = y * n + x;
    if (blocked(i) || elev[i] < level + B_MIN_ABOVE_LAKE_M || acc[i] >= CREEK_MIN_CATCHMENT_CELLS) return null;
    slope += Math.hypot(elev[i + 1] - elev[i - 1], elev[i + n] - elev[i - n]) / (2 * cell);
    cells++;
  }
  return cells && slope / cells <= B_MAX_GRADE ? slope / cells : null;
}

/**
 * Lay B lots along the lake road.
 *  roads: every road in the plan, [{ type: 'seg' | 'link', id, pts, lake }]; `lake` marks the lake road itself, the only one that gets lots
 *  lots: the A lots already placed; shoreDist: distance from the water per cell, which tells the two sides of the road apart
 * Returns [{ row: 'B', no, seg | link, poly, cx, cy, acres, price, ... }] without ids.
 */
export function layoutBLots({ n, cell, elev, acc, level, blocked, shoreDist, roads, lots, frontageFt }) {
  const F = (frontageFt * M_PER_FT) / cell, D = (lotDepthFt(frontageFt) * M_PER_FT) / cell;
  const off = (ROAD_WIDTH_M / 2 + 1) / cell, clear = ROAD_WIDTH_M / 2 / cell;
  const out = [];
  if (!roads.some((r) => r.lake)) return out;
  const boxes = roads.map((r) => bounds(r.pts));
  const ownerAt = (x, y) => { // the road a point on a drawn street belongs to
    let best = null, bd = Infinity;
    roads.forEach((r, ri) => {
      if (apart([x, y, x, y], boxes[ri], Math.min(bd, 6))) return;
      for (let i = 1; i < r.pts.length; i++) { const d = distSeg(x, y, r.pts[i - 1], r.pts[i]); if (d < bd) { bd = d; best = r; } }
    });
    return best;
  };
  // streets exactly as they are drawn (joined and rounded), so lots line up with what the player sees
  const streets = chainRoads(roads);
  const roadPts = [];
  for (const s of streets) for (let i = 0; i < s.length; i++) {
    roadPts.push(s[i]);
    if (i + 1 < s.length) for (const t of [1 / 3, 2 / 3]) roadPts.push([s[i][0] + (s[i + 1][0] - s[i][0]) * t, s[i][1] + (s[i + 1][1] - s[i][1]) * t]);
  }
  const taken = lots.map((l) => ({ poly: shrink(l.poly, 0.97), box: bounds(l.poly) }));
  const sd = (x, y) => { const i = Math.round(x), j = Math.round(y); return i < 0 || j < 0 || i >= n || j >= n ? 0 : shoreDist[j * n + i]; };

  for (const street of streets) {
    const owner = street.map(([x, y]) => ownerAt(x, y));
    for (let a = 0; a < street.length; a++) {
      if (!owner[a]?.lake) continue;
      let b = a;
      while (b + 1 < street.length && owner[b + 1]?.lake) b++;
      layStretch(street.slice(a, b + 1), owner.slice(a, b + 1));
      a = b;
    }
  }
  return out;

  function layStretch(line, owner) {
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const L = cum[cum.length - 1], count = Math.floor(L / F + 0.25);
    if (count < 1) return;
    const idx = (s) => { let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; return i; };
    const at = (s) => {
      const v = Math.max(0, Math.min(L, s)), i = idx(v), t = (v - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    };
    const w = Math.max(1.5, F * 0.5);
    const normal = (s) => {
      const p = at(s - w), q = at(s + w), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
    };
    // the far side of the road is the one farther from the water
    let vote = 0;
    for (let s = 0; s <= L; s += 1.5) { const [x, y] = at(s), [u, v] = normal(s); vote += Math.sign(sd(x + u * 4, y + v * 4) - sd(x - u * 4, y - v * 4)); }
    const side = vote < 0 ? -1 : 1, step = L / count;
    const stations = Array.from({ length: count + 1 }, (_, k) => { const [u, v] = normal(k * step); return { p: at(k * step), u: u * side, v: v * side }; });
    for (let k = 0; k < count; k++) {
      const A = stations[k], B = stations[k + 1];
      // where the road bows toward the lot, the front line moves back so it never cuts the road
      const chord = Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1]) || 1, nx = (-(B.p[1] - A.p[1]) / chord) * side, ny = ((B.p[0] - A.p[0]) / chord) * side;
      let bow = 0;
      for (let s = k * step; s < (k + 1) * step; s += 0.6) { const q = at(s); bow = Math.max(bow, (q[0] - A.p[0]) * nx + (q[1] - A.p[1]) * ny); }
      const f = off + bow * 1.1, g = off + D;
      const pt = (S, d) => [S.p[0] + S.u * d, S.p[1] + S.v * d];
      const poly = [pt(A, g), pt(B, g), pt(B, f), pt(A, f)]; // the back first: houses look away from the road, as on the A side
      const front = Math.hypot(poly[2][0] - poly[3][0], poly[2][1] - poly[3][1]), back = Math.hypot(poly[1][0] - poly[0][0], poly[1][1] - poly[0][1]);
      const ar = area(poly);
      if (f > off + D * 0.4 || ar < 0.55 * F * D || ar > 2.2 * F * D || back < 0.5 * F || front < 0.5 * F) continue;
      if ((poly[1][0] - poly[0][0]) * (B.p[0] - A.p[0]) + (poly[1][1] - poly[0][1]) * (B.p[1] - A.p[1]) <= 0) continue; // sides cross
      const box = bounds(poly);
      const slope = lotSlope(poly, { n, cell, elev, acc, level, blocked });
      if (slope === null) continue;
      if (taken.some((t) => !apart(box, t.box, 0) && quadsOverlap(shrink(poly, 0.97), t.poly))) continue;
      const hitsRoad = roadPts.some(([x, y]) => {
        if (x < box[0] - 1 || x > box[2] + 1 || y < box[1] - 1 || y > box[3] + 1) return false;
        return inPoly(x, y, poly) || poly.some((p, i) => distSeg(x, y, p, poly[(i + 1) % 4]) < clear);
      });
      if (hitsRoad) continue;
      taken.push({ poly: shrink(poly, 0.97), box });
      const acres = (ar * cell * cell) / SQM_PER_ACRE, own = owner[idx((k + 0.5) * step)];
      const { use, flaws } = lotUse({ taper: lotTaper(poly), slope });
      out.push({
        row: 'B', no: out.length + 1, [own.type]: own.id, poly, acres, kind: null, use, flaws, price: bLotPrice(acres, use), sold: false,
        cx: poly.reduce((s, p) => s + p[0], 0) / 4, cy: poly.reduce((s, p) => s + p[1], 0) / 4,
      });
    }
  }
}
