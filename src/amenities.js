// Where the things the player adds go on the map: the beach, boat ramp, trail and community dock, and what answers to questions put up
// (playground, cabins, towers...). No screen code. A spot is worked out once from the real shore, lots and roads and kept in
// sim.town.places = { [id]: { x, y, dx, dy, size } } in cells, so it stays put; dx, dy point at the water, or down the road for things ashore.
// It moves only when a bigger lake drowns it.
import { SHOWS } from './shows.js';
import { inPoly, distSeg } from './geom.js';

/** Half the width along the shore, how far it reaches inland and how far out over the water, in cells; a tight shore takes the smallest. */
const SHORE = {
  beach: [[2.3, 1.7, 1.6], [1.7, 1.2, 1.4], [1.2, 0.8, 1.2]], ramp: [[0.9, 2.4, 1.6], [0.6, 1.5, 1.4], [0.45, 0.8, 1.2]],
  dock: [[1.3, 0.6, 3.2], [1.1, 0.4, 2.6], [0.7, 0.3, 2]], dock2: [[1.3, 0.6, 3.2], [1.1, 0.4, 2.6], [0.7, 0.3, 2]],
};
/** Things ashore: clear ground all round them, and what makes a good spot. */
const LAND = {
  green: { r: 1.6, like: 'homes' }, playground: { r: 1.3, like: 'homes' }, cabin: { r: 1.0, like: 'quiet' }, cabins: { r: 2.4, like: 'quiet' }, tower: { r: 0.9, like: 'high' }, pine: { r: 0.9, like: 'high' }, tower2: { r: 0.9, like: 'high' },
  solar: { r: 3.2, like: 'flat' }, solarshore: { r: 2.2, like: 'homes' }, wildlife: { r: 2.4, like: 'low' }, storage: { r: 1.8, like: 'road' },
};
const ASHORE = ['party', 'stand']; // these need open grass when no lot is free
const ROADSIDE = { gate: 0.75, billboard: 0.45 }; // how far down the way in

/** Everything there is to place: [{ id, from (day the work began, null when long done) }]. */
export function added(town) {
  const out = Object.keys(town.services || {}).filter((k) => town.services[k]).map((id) => ({ id, from: town.began?.[id] ?? null }));
  for (const s of town.shows || []) { const fix = SHOWS[s.type]?.[s.opt]?.fix; if (fix && !out.some((o) => o.id === fix)) out.push({ id: fix, from: s.from }); }
  if ((town.shows || []).some((s) => ASHORE.includes(SHOWS[s.type]?.[s.opt]?.scene) || SHOWS[s.type]?.[s.opt]?.ashore)) out.push({ id: 'green', from: null });
  return out;
}

/** Fill in `places` for whatever has none, or whose spot is gone. `w`: { n, water, wet, elev, lots, roads: [{ pts, way }], shore: loops, dam: { a, b } };
 *  `way` marks a road that leads in from outside. Returns true when something was placed. */
export function placeAdded(town, w) {
  const places = (town.places ||= {});
  let changed = false;
  for (const { id } of added(town)) {
    if (places[id] && stillFine(id, places[id], w)) continue;
    delete places[id];
    const others = Object.values(places), p = SHORE[id] ? onShore(id, w, others) : LAND[id] ? onLand(id, w, others) : ROADSIDE[id] ? byRoad(id, w) : null;
    if (p) { places[id] = p; changed = true; }
  }
  return changed;
}
const wetCell = (w, x, y) => { const i = Math.floor(x), j = Math.floor(y); return i >= 0 && j >= 0 && i < w.n && j < w.n && w.water[j * w.n + i]; };
function stillFine(id, p, w) {
  if (SHORE[id]) return !wetCell(w, p.x - p.dx * 1.3, p.y - p.dy * 1.3) && w.wet(p.x + p.dx * 1.2, p.y + p.dy * 1.2) > 0.5;
  return !wetCell(w, p.x, p.y) && !onLot(w, p.x, p.y);
}
const onLot = (w, x, y) => w.lots.some((l) => Math.abs(l.cx - x) < 14 && Math.abs(l.cy - y) < 14 && inPoly(x, y, l.poly));
const roadGap = (w, x, y) => { let d = 99; for (const r of w.roads) for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1]; if (Math.abs(a[0] - x) > 40 || Math.abs(a[1] - y) > 40) continue; d = Math.min(d, distSeg(x, y, a, r.pts[i])); } return d; };
const homesNear = (w, x, y) => w.lots.reduce((a, l) => a + (l.home || l.sold) * (Math.hypot(l.cx - x, l.cy - y) < 25), 0);
const apart = (others, x, y, r) => others.every((o) => Math.hypot(o.x - x, o.y - y) > r + (o.size || 1) + 0.4);

function onShore(id, w, others) {
  for (const [half, back, out] of SHORE[id]) {
    let best = null;
    for (const loop of w.shore) for (let i = 0; i < loop.length; i += 2) {
      const a = loop[(i - 2 + loop.length) % loop.length], b = loop[(i + 2) % loop.length], [x, y] = loop[i], m = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!m || !apart(others, x, y, half)) continue;
      let dx = -(b[1] - a[1]) / m, dy = (b[0] - a[0]) / m;
      if (w.wet(x + dx * 0.8, y + dy * 0.8) < w.wet(x - dx * 0.8, y - dy * 0.8)) { dx = -dx; dy = -dy; }
      const at = (u, v) => [x + dx * v - dy * u, y + dy * v + dx * u];
      let ok = true;
      for (let u = -half; u <= half + 1e-6 && ok; u += half / 2) {
        for (let v = 0.9; v <= out && ok; v += 0.5) ok = w.wet(...at(u, v)) > 0.6;
        for (let v = 0.5; v <= back && ok; v += 0.35) { const p = at(u, -v); ok = w.wet(...p) < 0.55 && !onLot(w, ...p) && !(w.dam && distSeg(p[0], p[1], [w.dam.a.x, w.dam.a.y], [w.dam.b.x, w.dam.b.y]) < 1.3) && !(v < back - 0.4 && roadGap(w, ...p) < 0.55); }
      }
      if (!ok) continue;
      const score = homesNear(w, x, y) * 0.35 - Math.min(20, roadGap(w, x - dx * back, y - dy * back)) * (id === 'ramp' ? 0.9 : 0.4);
      if (!best || score > best.score) best = { x, y, dx, dy, size: half, back, score };
    }
    if (best) { delete best.score; return best; }
  }
  if (!w.dam) return null; // every bit of shore is a lot: the bank of the dam is always the player's own
  const { a, b } = w.dam, m = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let dx = -(b.y - a.y) / m, dy = (b.x - a.x) / m;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  if (w.wet(mx + dx * 3, my + dy * 3) < w.wet(mx - dx * 3, my - dy * 3)) { dx = -dx; dy = -dy; }
  const [half, back] = SHORE[id][2];
  for (const t of { beach: [0.45, 0.55, 0.35, 0.65], ramp: [0.25, 0.75, 0.6] }[id] || [0.72, 0.28, 0.5, 0.6, 0.4]) {
    const x0 = a.x + (b.x - a.x) * t, y0 = a.y + (b.y - a.y) * t;
    for (let v = 0.8; v < 3.4; v += 0.1) { const x = x0 + dx * v, y = y0 + dy * v; if (w.wet(x, y) >= 0.5 && w.wet(x + dx * 1.6, y + dy * 1.6) > 0.6 && apart(others, x, y, half)) return { x, y, dx, dy, size: half, back, onDam: true }; }
  }
  return null;
}
function onLand(id, w, others) {
  const { r, like } = LAND[id], hs = w.lots.filter((l) => l.home || l.sold), near = hs.length ? hs : w.lots;
  let best = null;
  if (!near.length) return null;
  for (const road of w.roads) for (let i = 1; i < road.pts.length; i += 2) {
    const [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i], m = Math.hypot(bx - ax, by - ay);
    if (m < 1e-6) continue;
    for (const side of [1, -1]) for (const off of [r + 0.9, r + 3, r + 7, r + 12]) {
      const dx = (side * (by - ay)) / m, dy = (-side * (bx - ax)) / m, x = bx + dx * off, y = by + dy * off;
      if (x < r + 1 || y < r + 1 || x > w.n - r - 1 || y > w.n - r - 1 || !apart(others, x, y, r) || roadGap(w, x, y) < r + 0.5) continue;
      let ok = true, lo = Infinity, hi = -Infinity;
      for (let k = 0; k < 9 && ok; k++) { const q = k ? r : 0, px = x + Math.cos(k * 0.785) * q, py = y + Math.sin(k * 0.785) * q; ok = w.wet(px, py) < 0.05 && !onLot(w, px, py); const e = w.elev[Math.floor(py) * w.n + Math.floor(px)]; lo = Math.min(lo, e); hi = Math.max(hi, e); }
      if (!ok || (w.dam && distSeg(x, y, [w.dam.a.x, w.dam.a.y], [w.dam.b.x, w.dam.b.y]) < r + 1.6)) continue;
      const crowd = homesNear(w, x, y), score = -(hi - lo) * 0.5 - off * 0.12 + { homes: crowd * 0.3, quiet: -crowd * 0.25 + off * 0.15, high: lo * 0.25 + off * 0.1, low: -lo * 0.2, flat: -(hi - lo) * 0.8 + off * 0.2, road: -off * 0.3 }[like];
      if (!best || score > best.score) best = { x, y, dx: -dx, dy: -dy, size: r, score };
    }
  }
  if (best) delete best.score;
  return best;
}
function byRoad(id, w) {
  const road = w.roads.filter((r) => r.way).sort((a, b) => b.pts.length - a.pts.length)[0] || w.roads[0];
  if (!road || road.pts.length < 2) return null;
  const i = Math.max(1, Math.min(road.pts.length - 1, Math.round(road.pts.length * ROADSIDE[id]))), [ax, ay] = road.pts[i - 1], [bx, by] = road.pts[i], m = Math.hypot(bx - ax, by - ay) || 1;
  return { x: bx, y: by, dx: (bx - ax) / m, dy: (by - ay) / m, size: 0.6 };
}
