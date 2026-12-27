// How the town looks from the air: roofs, yards, docks, streets and the price written on each lot.
// All of it is drawn by code in cell coordinates (10 m). Houses are painted once per shape and direction, then stamped.

import { dockParts } from './docks.js';
import { inPoly, distSeg } from './geom.js';
import { framing, damWorks, STAGES } from './worksart.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const rgb = (c, k = 1, a = 1) => `rgba(${clamp(c[0] * k, 0, 255) | 0},${clamp(c[1] * k, 0, 255) | 0},${clamp(c[2] * k, 0, 255) | 0},${a})`;
/** Repeatable random numbers from a lot's number, so a house never changes between two drawings. */
export function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const SUN = [-0.66, -0.75]; // from the north-west, as in ground.js

// ---------- where things sit on a lot ----------
const frames = new WeakMap(); // kept beside the lots, not on them, so saved games stay small
/** Facing, waterfront middle, size and house position of a lot, worked out once from its outline, and again whenever the lot moves
 *  (a bigger survey slides every lot to new cells: a frame kept from before would put the house where the lot used to be, off the screen). */
export function lotFrame(l) {
  const kept = frames.get(l);
  if (kept && kept.poly === l.poly && kept.cx === l.cx && kept.cy === l.cy) return kept.f;
  const P = l.poly, half = l.k2 != null ? l.k2 - l.k + 1 : l.chord || P.length > 4 ? Math.max(1, Math.floor(P.length / 2) - 1) : 1;
  const a = P[0], b = P[half];
  const front = l.chord || P.length > 4 ? P[Math.floor(half / 2)] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let dx = front[0] - l.cx, dy = front[1] - l.cy;
  const m = Math.hypot(dx, dy) || 1;
  dx /= m; dy /= m;
  // widest clear spot for the house, a little toward the road so there is a lawn on the water side
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  let best = { x: l.cx, y: l.cy, d: 0.4, v: -1 };
  for (let i = 0; i <= 14; i++) for (let j = 0; j <= 14; j++) {
    const x = x0 + ((x1 - x0) * i) / 14, y = y0 + ((y1 - y0) * j) / 14;
    if (!inPoly(x, y, P)) continue;
    let d = Infinity;
    for (let k = 0; k < P.length; k++) d = Math.min(d, distSeg(x, y, P[k], P[(k + 1) % P.length]));
    const along = (x - l.cx) * dx + (y - l.cy) * dy, v = d - Math.abs(along + 0.5) * 0.12;
    if (v > best.v) best = { x, y, d, v };
  }
  // waterfront points a dock may start from: x, y and how far from the middle
  const shore = [];
  for (let k = 0; k < half; k++) {
    const [ax, ay] = P[k], [bx, by] = P[k + 1], n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
    for (let i = k ? 0 : 1; i < n; i++) { const x = ax + ((bx - ax) * i) / n, y = ay + ((by - ay) * i) / n; shore.push([x, y, Math.hypot(x - front[0], y - front[1])]); }
  }
  let back = 0, ahead = 0; // room behind (road side) and in front (water side) of the house spot
  while (back < 8 && inPoly(best.x - dx * back, best.y - dy * back, P)) back += 0.1;
  while (ahead < 8 && inPoly(best.x + dx * ahead, best.y + dy * ahead, P)) ahead += 0.1;
  best.back = back; best.ahead = ahead;
  const f = { dx, dy, ang: Math.atan2(-dx, dy), house: best, shore };
  frames.set(l, { f, poly: l.poly, cx: l.cx, cy: l.cy });
  return f;
}
export { inPoly, distSeg };

// ---------- houses ----------
// shingle colours seen from the air: greys, browns, a few clay reds
const ROOFS = [[92, 94, 98], [118, 104, 90], [74, 76, 82], [140, 124, 104], [122, 82, 66], [104, 92, 84], [150, 148, 142], [84, 72, 64], [134, 98, 78], [98, 104, 106]];
const SIZE = [[1.8, 1.2], [2.05, 1.4], [2.3, 1.55], [2.6, 1.7]]; // by size level, in cells: slightly larger than life so they read on a phone

/** One roof: `hip` slopes on all four sides, otherwise a ridge from end to end. Each slope is lit by the way it faces. */
export function roof(x, ang, cx, cy, w, d, col, hip) {
  const lit = (nx, ny) => { const c = Math.cos(ang), s = Math.sin(ang); return 1 + 0.34 * ((nx * c - ny * s) * SUN[0] + (nx * s + ny * c) * SUN[1]); };
  if (d > w) { // ridge along the long side
    x.save(); x.translate(cx, cy); x.rotate(Math.PI / 2);
    roof(x, ang + Math.PI / 2, 0, 0, d, w, col, hip);
    x.restore();
    return;
  }
  const L = cx - w / 2, R = cx + w / 2, T = cy - d / 2, B = cy + d / 2, r = hip ? d / 2 : 0;
  const face = (pts, k) => {
    x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath();
    x.fillStyle = rgb(col, k); x.fill();
  };
  face([[L, T], [R, T], [R - r, cy], [L + r, cy]], lit(0, -1));
  face([[L, B], [R, B], [R - r, cy], [L + r, cy]], lit(0, 1));
  if (hip) { face([[L, T], [L, B], [L + r, cy]], lit(-1, 0)); face([[R, T], [R, B], [R - r, cy]], lit(1, 0)); }
  x.strokeStyle = 'rgba(255,255,255,0.16)'; x.lineWidth = 0.035;
  x.beginPath(); x.moveTo(L + r, cy); x.lineTo(R - r, cy);
  if (hip) { x.moveTo(L, T); x.lineTo(L + r, cy); x.lineTo(L, B); x.moveTo(R, T); x.lineTo(R - r, cy); x.lineTo(R, B); }
  x.stroke();
}
/** A yard tree: a few uneven clumps of leaves with ragged edges, dark on the side away from the sun. */
export function tree(x, cx, cy, r, tone) {
  const k = rng(Math.round((cx * 97 + cy * 57 + r * 31) * 100) | 1);
  const clump = (px, py, pr, col) => {
    x.fillStyle = col;
    x.beginPath();
    for (let i = 0; i <= 11; i++) {
      const a = (i / 11) * Math.PI * 2, d = pr * (0.72 + 0.42 * k());
      x[i ? 'lineTo' : 'moveTo'](px + Math.cos(a) * d, py + Math.sin(a) * d);
    }
    x.closePath(); x.fill();
  };
  clump(cx + r * 0.4, cy + r * 0.46, r * 1.02, 'rgba(8,14,8,0.36)');
  clump(cx, cy, r, rgb([44, 60, 38], tone, 0.95));
  for (let i = 0; i < 9; i++) {
    const a = k() * 6.3, d = r * 0.62 * Math.sqrt(k()), px = Math.cos(a) * d, py = Math.sin(a) * d;
    const lit = 0.92 - ((px + py) / r) * 0.42 + (k() - 0.5) * 0.24; // north-west side brighter
    clump(cx + px, cy + py, r * (0.2 + k() * 0.24), rgb([66, 84, 50], tone * lit, 0.8));
  }
}

const EXT = 3.4; // half size of a house picture, in cells
const ROOF_SHARP = 18; // most picture pixels per cell: as crisp as the photo around it, no crisper
const TURNS = 48; // directions a house can face
const pictures = new Map();
/** `stage`: 0 to STAGES - 1 while the home is going up (worksart.js), null when it is finished. */
function housePicture(id, level, empty, turn, u, stage = null) {
  const key = `${id}|${level}|${empty}|${turn}|${u}|${stage}`;
  let c = pictures.get(key);
  if (c) return c;
  if (pictures.size > 900) pictures.clear();
  c = document.createElement('canvas');
  c.width = c.height = Math.ceil(EXT * 2 * u);
  const x = c.getContext('2d'), r = rng(id + 11), ang = (turn / TURNS) * Math.PI * 2;
  x.translate(c.width / 2, c.height / 2); x.scale(u, u);
  const [bw, bd] = SIZE[level - 1], w = bw * (0.92 + r() * 0.16), d = bd * (0.92 + r() * 0.16);
  const col = empty ? [112, 112, 110] : ROOFS[Math.floor(r() * ROOFS.length)], side = r() < 0.5 ? -1 : 1, hip = r() < 0.68;
  const wingW = w * (0.4 + r() * 0.12), wingD = d * (0.5 + r() * 0.25), wx = side * (w / 2 - wingW / 2);
  // local axes: +y looks at the water, the road is at -y
  const parts = [[0, 0, w, d], [wx, -d / 2 - wingD / 2 + 0.18, wingW, wingD]];
  if (level >= 3) parts.push([-side * (w / 2 - wingW * 0.42), d / 2 + wingD * 0.22, wingW * 0.84, wingD * 0.9]);
  if (stage != null) { framing(x, ang, parts, { stage, col, hip, wx, wingD, d, seed: id }); pictures.set(key, c); return c; }
  x.save(); x.rotate(ang);
  // drive and terrace
  x.fillStyle = 'rgb(168,165,156)'; x.fillRect(wx - 0.24, -d / 2 - wingD - 0.95, 0.48, 1.1);
  if (level >= 2) { x.fillStyle = 'rgb(176,164,142)'; x.fillRect(side * 0.1 - 0.5, d / 2, 1.0, 0.45); }
  if (level === 4 || (level === 3 && r() < 0.4)) {
    x.fillStyle = 'rgb(190,182,166)'; x.fillRect(side * 0.35 - 0.6, d / 2 + 0.42, 1.2, 0.8);
    x.fillStyle = 'rgb(84,164,178)'; x.beginPath(); x.roundRect(side * 0.35 - 0.44, d / 2 + 0.56, 0.88, 0.5, 0.14); x.fill();
  }
  x.restore();
  // shadow to the south-east, the same length whichever way the house faces
  x.save(); x.translate(0.2, 0.24); x.rotate(ang); x.fillStyle = 'rgba(8,12,10,0.5)';
  for (const [cx, cy, pw, pd] of parts) x.fillRect(cx - pw / 2, cy - pd / 2, pw, pd);
  x.restore();
  x.save(); x.rotate(ang);
  for (const [cx, cy, pw, pd] of parts.slice().reverse()) {
    x.strokeStyle = 'rgba(20,18,16,0.45)'; x.lineWidth = 0.05; x.strokeRect(cx - pw / 2, cy - pd / 2, pw, pd);
    roof(x, ang, cx, cy, pw, pd, col, hip);
  }
  x.fillStyle = 'rgba(225,225,220,0.85)'; x.fillRect(w * 0.18, -d * 0.24, 0.09, 0.09); x.fillRect(-w * 0.26, d * 0.2, 0.07, 0.07);
  if (level >= 3 && r() < 0.35) { x.fillStyle = 'rgb(38,48,68)'; x.fillRect(-w * 0.3, d * 0.08, w * 0.42, d * 0.24); }
  x.restore();
  // yard trees keep to the sides so the view of the water stays open
  const count = 2 + Math.floor(r() * 3);
  for (let i = 0; i < count; i++) {
    const s = i % 2 ? 1 : -1, tx = s * (w / 2 + 0.25 + r() * 0.35), ty = -d / 2 - 0.3 + r() * (d + 0.9);
    const cs = Math.cos(ang), sn = Math.sin(ang);
    tree(x, tx * cs - ty * sn, tx * sn + ty * cs, 0.26 + r() * 0.24, 0.85 + r() * 0.3);
  }
  pictures.set(key, c);
  return c;
}

const levelOf = (l) => l.home?.level ?? l.build?.level ?? 1; // also for a home still going up
/** How much a home is squeezed or stretched to suit its lot: a narrow lot gets a narrower house. */
const houseFit = (l, f) => clamp(Math.min((f.house.d * 2) / (SIZE[levelOf(l) - 1][0] * 1.08), (f.house.back + f.house.ahead - 0.6) / (SIZE[levelOf(l) - 1][1] * 1.8)), 0.55, 1.15);
/** Middle of the house: moved toward the water when the garage and drive would otherwise reach over the street. */
export function houseAt(l, f) {
  const d = SIZE[levelOf(l) - 1][1] * houseFit(l, f), move = clamp(d * 1.25 + 0.3 - f.house.back, 0, Math.max(0, f.house.ahead - d * 0.5 - 0.3));
  return [f.house.x + f.dx * move, f.house.y + f.dy * move];
}
/** Half the width and depth of a home as it is drawn, in cells. */
export const houseHalf = (l, f) => SIZE[levelOf(l) - 1].map((v) => (v * houseFit(l, f)) / 2);
/** Stamp a home. `s` = CSS px per cell, `px` = device pixels per CSS pixel. `share`: how far along the building work is, 0 to 1. */
export function drawHouse(ctx, toScreen, l, f, s, px, share = null) {
  if (l.home?.work && share != null) { // the addition goes up round the old house, which keeps its roof until the new one is on
    const bigger = { ...l, home: { ...l.home, level: Math.min(SIZE.length, l.home.level + 1), work: null } }, stage = Math.floor((0.25 + share * 0.75) * STAGES);
    if (stage < STAGES - 3) { stampHouse(ctx, toScreen, bigger, f, s, px, stage); share = null; } else { stampHouse(ctx, toScreen, bigger, f, s, px, Math.min(STAGES - 1, stage)); return; }
  }
  stampHouse(ctx, toScreen, l, f, s, px, share == null ? null : Math.min(STAGES - 1, Math.floor(share * STAGES)));
}
function stampHouse(ctx, toScreen, l, f, s, px, stage) {
  const level = levelOf(l);
  const fit = houseFit(l, f);
  const want = s * fit * px, u = clamp(Math.round(2 ** (Math.ceil(Math.log2(want) * 2) / 2)), 4, ROOF_SHARP); // a few picture sizes, scaled between
  const turn = ((Math.round((f.ang / (Math.PI * 2)) * TURNS) % TURNS) + TURNS) % TURNS;
  const pic = housePicture(l.id, level, !!l.home && !l.home.occupied, turn, u, stage);
  const size = EXT * 2 * s * fit, [x, y] = toScreen(...houseAt(l, f));
  ctx.drawImage(pic, x - size / 2, y - size / 2, size, size);
}

/** A plank dock with its boat, placed by docks.js so that all of it is on the water. */
export function drawDock(ctx, toScreen, l, d, s, withBoat = true) {
  if (!d || s < 2.5) return;
  const r = rng(l.id + 77), [x, y] = toScreen(d.x, d.y);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(Math.atan2(-d.dx, d.dy)); ctx.scale(s, s); // +y runs out over the water
  const parts = dockParts(d);
  ctx.fillStyle = 'rgba(4,10,16,0.4)';
  for (const { kind, box: [x0, y0, x1, y1] } of parts) if (kind !== 'boat') ctx.fillRect(x0 + 0.06, Math.max(0, y0) + 0.07, x1 - x0, y1 - Math.max(0, y0));
  ctx.fillStyle = 'rgb(148,138,120)';
  for (const { kind, box: [x0, y0, x1, y1] } of parts) if (kind !== 'boat') ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  const boat = parts.find((p) => p.kind === 'boat');
  if (boat && withBoat) {
    ctx.translate((boat.box[0] + boat.box[2]) / 2, boat.box[1] + 0.5);
    ctx.fillStyle = 'rgba(4,10,16,0.4)'; ctx.beginPath(); ctx.ellipse(0.05, 0.05, 0.19, 0.48, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgb(218,218,210)';
    ctx.beginPath(); ctx.moveTo(-0.17, -0.44); ctx.lineTo(0.17, -0.44); ctx.quadraticCurveTo(0.22, 0.12, 0, 0.52); ctx.quadraticCurveTo(-0.22, 0.12, -0.17, -0.44); ctx.fill();
    ctx.fillStyle = r() < 0.5 ? 'rgb(120,96,74)' : 'rgb(58,78,104)'; ctx.fillRect(-0.1, -0.3, 0.2, 0.42);
  }
  ctx.restore();
}

// ---------- yards ----------
let lawnTile = null;
function lawnPattern(ctx) {
  if (!lawnTile) {
    lawnTile = document.createElement('canvas');
    lawnTile.width = lawnTile.height = 64;
    const g = lawnTile.getContext('2d'), img = g.createImageData(64, 64), r = rng(5);
    for (let i = 0; i < 4096; i++) {
      const k = 0.86 + r() * 0.28;
      img.data.set([116 * k, 138 * k, 82 * k, 255], i * 4);
    }
    g.putImageData(img, 0, 0);
  }
  return ctx.createPattern(lawnTile, 'repeat');
}
export function polyPath(ctx, toScreen, poly) {
  ctx.beginPath();
  poly.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
  ctx.closePath();
}
/** Mown grass on a lot that has an owner; `strength` below 1 lets the ground show through. */
export function drawLawn(ctx, toScreen, l, s, strength) {
  polyPath(ctx, toScreen, l.poly);
  const p = lawnPattern(ctx), [ox, oy] = toScreen(0, 0);
  p.setTransform(new DOMMatrix([s / 9, 0, 0, s / 9, ox, oy]));
  ctx.globalAlpha = strength;
  ctx.fillStyle = p;
  ctx.fill();
  ctx.globalAlpha = 1;
}

// ---------- streets ----------
/** Join road pieces that meet end to end (only where exactly two meet), so a street can be drawn as one smooth curve. */
export function chainRoads(items) {
  const lines = items.map((it) => ({ pts: it.pts, used: false }));
  const key = (p) => `${Math.round(p[0] * 1.5)},${Math.round(p[1] * 1.5)}`;
  const ends = new Map();
  for (const l of lines) for (const e of [0, 1]) {
    const k = key(e ? l.pts[l.pts.length - 1] : l.pts[0]);
    (ends.get(k) || ends.set(k, []).get(k)).push([l, e]);
  }
  const next = (k, from) => {
    const at = ends.get(k);
    return at.length === 2 ? at.find(([l]) => l !== from && !l.used) : null;
  };
  const out = [];
  for (const l of lines) {
    if (l.used) continue;
    l.used = true;
    let pts = l.pts.slice();
    for (const back of [false, true]) {
      if (back) pts.reverse();
      let cur = l;
      for (let hit = next(key(pts[pts.length - 1]), cur); hit; hit = next(key(pts[pts.length - 1]), cur)) {
        cur = hit[0]; cur.used = true;
        pts = pts.concat((hit[1] ? cur.pts.slice().reverse() : cur.pts).slice(1));
      }
    }
    out.push(smoothLine(pts));
  }
  return out;
}
/** Even spacing, then a light running average: corners become curves and the ends stay put. */
export function smoothLine(pts, step = 1.2, passes = 5) {
  const res = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], len = Math.hypot(bx - ax, by - ay);
    let t = step - carry;
    for (; t <= len; t += step) res.push([ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len]);
    carry = len - (t - step);
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(res[res.length - 1][0] - last[0], res[res.length - 1][1] - last[1]) < step * 0.4 && res.length > 1) res.pop();
  res.push(last);
  let a = res;
  for (let k = 0; k < passes; k++) a = a.map((p, i) => (i === 0 || i === a.length - 1 ? p : [(a[i - 1][0] + 2 * p[0] + a[i + 1][0]) / 4, (a[i - 1][1] + 2 * p[1] + a[i + 1][1]) / 4]));
  return a;
}
export function linePath(ctx, toScreen, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
}
/** Finished streets: worn grey asphalt with a pale verge, no markings, as residential streets look from the air. */
/** The colour of each road surface, from the air. */
export const STREET = { gravel: '#bba987', chip: '#918979', asphalt: '#73726f', concrete: '#c6c3ba', walks: '#c6c3ba' };
/** `groups`: [{ id, chains }], one for each surface (constants.js SURFACES). */
export function drawStreets(ctx, toScreen, groups, rw, s) {
  const p = grainPattern(ctx), [ox, oy] = toScreen(0, 0), every = groups.flatMap((g) => g.chains);
  p.setTransform(new DOMMatrix([s / 12, 0, 0, s / 12, ox, oy]));
  const line = (chains, w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; for (const pts of chains) { linePath(ctx, toScreen, pts); ctx.stroke(); } };
  line(every, rw * 1.6, 'rgba(150,142,116,0.28)'); line(every, rw * 1.3, 'rgba(150,142,116,0.4)');
  for (const { id, chains } of groups) if (id === 'walks') { line(chains, rw * 1.9, '#d8d5cc'); line(chains, rw * 1.6, '#66753f'); } // a walk on both sides, grass between
  for (const { id, chains } of groups) {
    if (id !== 'walks') line(chains, rw * 1.06, id === 'gravel' ? 'rgba(170,152,116,0.6)' : 'rgba(146,144,138,0.6)');
    line(chains, rw * 0.94, STREET[id]);
    line(chains, rw, p);
    if (id === 'gravel' || id === 'chip') line(chains, rw * 0.9, p); // loose stone
    if (id === 'gravel' && rw > 4) { line(chains, rw * 0.62, 'rgba(120,100,70,0.22)'); line(chains, rw * 0.3, STREET.gravel); } // wheel tracks
    if (rw < 6) continue;
    ctx.save(); ctx.lineCap = 'butt';
    if (id === 'asphalt') { ctx.setLineDash([s * 0.3, s * 0.6]); line(chains, Math.max(0.8, rw * 0.045), 'rgba(236,200,84,0.85)'); } // centre line
    if (id === 'concrete' || id === 'walks') { ctx.setLineDash([Math.max(0.7, s * 0.03), s * 0.45]); line(chains, rw * 0.9, 'rgba(92,90,82,0.2)'); } // joints
    ctx.restore();
  }
}
let grainTile = null;
/** Light and dark specks, see-through, for surfaces that would look too clean next to a photo. */
function grainPattern(ctx) {
  if (!grainTile) {
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = 64;
    const g = grainTile.getContext('2d'), img = g.createImageData(64, 64), r = rng(9);
    for (let i = 0; i < 4096; i++) { const v = r(); img.data.set(v < 0.5 ? [40, 38, 34, 44 * (0.5 - v)] : [225, 222, 212, 44 * (v - 0.5)], i * 4); }
    g.putImageData(img, 0, 0);
  }
  return ctx.createPattern(grainTile, 'repeat');
}

/** The dam: a grassed earth bank with a gravel top. `share` below 1: still going up (worksart.js). */
export function drawDam(ctx, toScreen, dam, s, handles, share = 1) {
  if (share < 1) { damWorks(ctx, toScreen, dam, s, share); return; }
  const [ax, ay] = toScreen(dam.a.x, dam.a.y), [bx, by] = toScreen(dam.b.x, dam.b.y);
  const line = (w, c) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); };
  ctx.lineCap = 'round';
  line(Math.max(8, s * 2.6), 'rgba(20,24,14,0.35)');
  line(Math.max(7, s * 2.2), '#7d7f55');
  line(Math.max(2.5, s * 0.7), '#c9bfa4');
  if (!handles) return;
  for (const [x, y] of [[ax, ay], [bx, by]]) {
    ctx.beginPath(); ctx.arc(x, y, 9, 0, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill();
    ctx.strokeStyle = '#7a4f2a'; ctx.lineWidth = 2.5; ctx.stroke();
  }
}

// ---------- the number on each lot ----------
const hit = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
/** Upright box around a turned rectangle, in cells. */
const around = (x, y, w, h, ang) => {
  const c = Math.abs(Math.cos(ang)), k = Math.abs(Math.sin(ang)), hw = (w * c + h * k) / 2, hh = (w * k + h * c) / 2;
  return [x - hw, y - hh, x + hw, y + hh];
};
/**
 * Write short numbers on the lots. `items`: { l, f, text, color, dock, rank }.
 * A home's number goes beside its roof: on the lawn, over the water, or behind the house, whichever is clear.
 * Numbers never overlap; when the map is too far out for all of them, the higher `rank` wins and the rest wait for a closer look.
 */
export function drawTags(ctx, toScreen, items, s) {
  const fs = clamp(s * 1.15, 7.5, 11.5), th = (fs * 1.02) / s;
  ctx.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const roofs = [], things = [], placed = [];
  for (const { l, f, dock } of items) {
    if (!l.home && !l.build) continue;
    const fit = houseFit(l, f), [w, d] = SIZE[levelOf(l) - 1], [hx, hy] = houseAt(l, f);
    roofs.push(around(hx, hy, w * fit, d * fit, f.ang));
    // garage wing, on the road side
    roofs.push(around(hx - f.dx * d * fit * 0.75, hy - f.dy * d * fit * 0.75, w * fit * 0.5, d * fit * 0.6, f.ang));
    if (dock) things.push(around(dock.x + dock.dx * dock.len * 0.5, dock.y + dock.dy * dock.len * 0.5, 0.9, dock.len, Math.atan2(-dock.dx, dock.dy)));
  }
  const wait = items.slice().sort((a, b) => b.rank - a.rank).map((it) => ({ ...it, fs, th }));
  for (let i = 0; i < wait.length; i++) { // grows: a price without room is tried once more, smaller
    const { l, f, text, color, rank, fs, th } = wait[i];
    ctx.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    const tw = (ctx.measureText(text).width + 2) / s, spots = [];
    if (!l.home && !l.build) for (const o of [0, 0.7, -0.7, 1.4, -1.4]) spots.push([l.cx + f.dx * o, l.cy + f.dy * o, Math.abs(o) * 0.2]); // slides toward the water or the road when a neighbour's is in the way
    else {
      const fit = houseFit(l, f), [w, d] = SIZE[levelOf(l) - 1], [hx, hy] = houseAt(l, f), up = Math.abs(f.dx) * tw * 0.5 + Math.abs(f.dy) * th * 0.5, across = Math.abs(f.dy) * tw * 0.5 + Math.abs(f.dx) * th * 0.5;
      const go = (out, side, cost) => spots.push([hx + f.dx * out - f.dy * side, hy + f.dy * out + f.dx * side, cost]);
      const near = (d * fit) / 2 + up + 0.12, beside = (w * fit) / 2 + across + 0.1;
      for (const o of [0, 0.6, 1.2, 1.8, 2.6, 3.4]) for (const k of [0, -0.8, 0.8, -1.5, 1.5]) go(near + o, k, 0.3 + o * 0.25 + Math.abs(k) * 0.2);
      go(0, beside, 0.7); go(0, -beside, 0.7);
      for (const o of [0.9, 1.6, 2.4, 3.2]) go(-(near + o), 0, 1.3 + o * 0.3);
    }
    let best = null;
    for (const [x, y, cost] of spots) {
      const b = [x - tw / 2, y - th / 2, x + tw / 2, y + th / 2], area = tw * th;
      if (placed.some((p) => hit(p, b) > area * 0.04)) continue;
      let c = cost;
      for (const r of roofs) c += (hit(r, b) / area) * 9;
      for (const r of things) c += (hit(r, b) / area) * 3;
      if (!best || c < best.c) best = { x, y, b, c };
    }
    if (!best || (best.c > 4 && rank !== Infinity)) { // no clear spot at this zoom
      if (!l.home && fs > 7.5 && !wait[i].again) wait.push({ ...wait[i], fs: Math.max(7.5, fs * 0.8), th: th * Math.max(7.5 / fs, 0.8), again: true });
      continue;
    }
    placed.push(best.b);
    const [sx, sy] = toScreen(best.x, best.y);
    ctx.strokeStyle = 'rgba(8,12,10,0.62)'; ctx.lineWidth = fs * 0.22; ctx.strokeText(text, sx, sy);
    ctx.fillStyle = color; ctx.fillText(text, sx, sy);
  }
  ctx.textAlign = 'start';
}
