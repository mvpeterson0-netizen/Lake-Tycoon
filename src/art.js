// How the town looks from the air: roofs, yards, docks, streets and the price written on each lot.
// All of it is drawn by code in cell coordinates (10 m). Houses are painted once per shape and direction, then stamped.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rgb = (c, k = 1, a = 1) => `rgba(${clamp(c[0] * k, 0, 255) | 0},${clamp(c[1] * k, 0, 255) | 0},${clamp(c[2] * k, 0, 255) | 0},${a})`;
/** Repeatable random numbers from a lot's number, so a house never changes between two drawings. */
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const SUN = [-0.66, -0.75]; // from the north-west, as in ground.js

// ---------- where things sit on a lot ----------
const frames = new WeakMap(); // kept beside the lots, not on them, so saved games stay small
/** Facing, waterfront middle, size and house position of a lot, worked out once from its outline. */
export function lotFrame(l, isWater) {
  if (frames.has(l)) return frames.get(l);
  const P = l.poly, half = l.chord || P.length > 4 ? Math.max(1, Math.floor(P.length / 2) - 1) : 1;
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
  // the dock starts at the first water met going out from the waterfront
  let dock = null;
  if (isWater) {
    for (let t = -1.5; t < 3 && !dock; t += 0.2) if (isWater(front[0] + dx * t, front[1] + dy * t)) dock = [front[0] + dx * t, front[1] + dy * t];
    let run = 0;
    while (dock && run < 5 && isWater(dock[0] + dx * run, dock[1] + dy * run)) run += 0.25;
    if (run < 1.6) dock = null;
  }
  const f = { dx, dy, ang: Math.atan2(-dx, dy), house: best, dock };
  frames.set(l, f);
  return f;
}
export function inPoly(x, y, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  }
  return c;
}
export function distSeg(px, py, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
  const t = l2 ? clamp(((px - a[0]) * vx + (py - a[1]) * vy) / l2, 0, 1) : 0;
  return Math.hypot(px - (a[0] + t * vx), py - (a[1] + t * vy));
}

// ---------- houses ----------
// shingle colours seen from the air: greys, browns, a few clay reds
const ROOFS = [[92, 94, 98], [118, 104, 90], [74, 76, 82], [140, 124, 104], [122, 82, 66], [104, 92, 84], [150, 148, 142], [84, 72, 64], [134, 98, 78], [98, 104, 106]];
const SIZE = [[1.8, 1.2], [2.05, 1.4], [2.3, 1.55], [2.6, 1.7]]; // by size level, in cells: slightly larger than life so they read on a phone

/** One roof: `hip` slopes on all four sides, otherwise a ridge from end to end. Each slope is lit by the way it faces. */
function roof(x, ang, cx, cy, w, d, col, hip) {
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
function tree(x, cx, cy, r, tone) {
  x.fillStyle = 'rgba(8,14,8,0.42)';
  x.beginPath(); x.ellipse(cx + r * 0.42, cy + r * 0.48, r, r * 0.95, 0.7, 0, 7); x.fill();
  const g = x.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.08, cx, cy, r);
  g.addColorStop(0, rgb([118, 134, 74], tone)); g.addColorStop(0.55, rgb([70, 90, 46], tone)); g.addColorStop(1, rgb([38, 54, 30], tone));
  x.fillStyle = g;
  x.beginPath();
  for (let i = 0; i <= 9; i++) { // a ragged crown, not a circle
    const a = (i / 9) * Math.PI * 2, k = r * (0.86 + 0.16 * Math.sin(i * 2.4 + cx * 9 + cy * 5));
    x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * k, cy + Math.sin(a) * k);
  }
  x.closePath(); x.fill();
}

const EXT = 3.4; // half size of a house picture, in cells
const TURNS = 48; // directions a house can face
const pictures = new Map();
function housePicture(id, level, empty, turn, u) {
  const key = `${id}|${level}|${empty}|${turn}|${u}`;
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
  x.save(); x.rotate(ang);
  // drive and terrace
  x.fillStyle = 'rgb(168,165,156)'; x.fillRect(wx - 0.24, -d / 2 - wingD - 1.15, 0.48, 1.3);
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

/** Stamp a home. `s` = CSS px per cell, `px` = device pixels per CSS pixel. */
export function drawHouse(ctx, toScreen, l, f, s, px) {
  const level = l.home.level, room = f.house.d;
  const fit = clamp((room * 2) / (SIZE[level - 1][0] * 1.08), 0.55, 1.15); // a narrow lot gets a narrower house
  const want = s * fit * px, u = Math.max(4, Math.round(2 ** (Math.ceil(Math.log2(want) * 2) / 2))); // a few picture sizes, scaled between
  const turn = ((Math.round((f.ang / (Math.PI * 2)) * TURNS) % TURNS) + TURNS) % TURNS;
  const pic = housePicture(l.id, level, !l.home.occupied, turn, u);
  const size = EXT * 2 * s * fit, [x, y] = toScreen(f.house.x, f.house.y);
  ctx.drawImage(pic, x - size / 2, y - size / 2, size, size);
}

/** A plank dock, longer and with a boat for bigger homes. */
export function drawDock(ctx, toScreen, l, f, s) {
  if (!f.dock || s < 2.5) return;
  const level = l.home.level, r = rng(l.id + 77), len = 1.3 + level * 0.28, side = r() < 0.5 ? -1 : 1;
  const [x, y] = toScreen(f.dock[0], f.dock[1]);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(f.ang); ctx.scale(s, s); // +y runs out over the water
  const plank = (px0, py, w, h) => {
    ctx.fillStyle = 'rgba(4,10,16,0.45)'; ctx.fillRect(px0 + 0.07, py + 0.08, w, h);
    ctx.fillStyle = 'rgb(158,146,126)'; ctx.fillRect(px0, py, w, h);
  };
  plank(-0.11, -0.5, 0.22, len + 0.5);
  if (level >= 2) plank(side > 0 ? -0.11 : -0.75, len - 0.2, 0.86, 0.24);
  if (level >= 2 || r() < 0.4) {
    ctx.translate(side * 0.42, len * 0.48);
    ctx.fillStyle = 'rgba(4,10,16,0.45)'; ctx.beginPath(); ctx.ellipse(0.06, 0.07, 0.2, 0.52, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgb(232,232,226)';
    ctx.beginPath(); ctx.moveTo(-0.18, -0.46); ctx.lineTo(0.18, -0.46); ctx.quadraticCurveTo(0.24, 0.12, 0, 0.56); ctx.quadraticCurveTo(-0.24, 0.12, -0.18, -0.46); ctx.fill();
    ctx.fillStyle = r() < 0.5 ? 'rgb(120,96,74)' : 'rgb(58,78,104)'; ctx.fillRect(-0.11, -0.32, 0.22, 0.44);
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
export function drawStreets(ctx, toScreen, chains, rw) {
  for (const [w, c] of [[rw * 1.5, 'rgba(150,142,116,0.55)'], [rw, '#8d8c88']]) {
    ctx.strokeStyle = c; ctx.lineWidth = w;
    for (const pts of chains) { linePath(ctx, toScreen, pts); ctx.stroke(); }
  }
}

/** The dam: a grassed earth bank with a gravel top. */
export function drawDam(ctx, toScreen, dam, s, handles) {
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
/** Turn an angle so text along it is never upside down. */
const readable = (a) => (a > Math.PI / 2 + 0.01 ? a - Math.PI : a <= -Math.PI / 2 + 0.01 ? a + Math.PI : a);
/** Write short numbers on the lots, along each lot's long side. `items`: { l, text, color, at }. Ones that do not fit are left out. */
export function drawTags(ctx, toScreen, items, s) {
  const fs = clamp(s * 1.25, 7.5, 12);
  ctx.font = `600 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const { l, text, color, x, y, f } of items) {
    const tw = ctx.measureText(text).width, P = l.poly;
    let long = 0, wide = 0; // lot size along and across the way it faces, px
    for (const p of P) for (const q of P) {
      long = Math.max(long, Math.abs((p[0] - q[0]) * f.dx + (p[1] - q[1]) * f.dy) * s);
      wide = Math.max(wide, Math.abs((p[0] - q[0]) * -f.dy + (p[1] - q[1]) * f.dx) * s);
    }
    let a = 0;
    if (tw + 3 > Math.min(long, wide)) { // level text does not fit: turn it along the lot
      if (tw > Math.max(long, wide) + 2 || fs > Math.min(long, wide) + 1) continue;
      a = readable(long >= wide ? Math.atan2(f.dy, f.dx) : Math.atan2(f.dx, -f.dy));
    }
    const [sx, sy] = toScreen(x, y);
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(a);
    ctx.strokeStyle = 'rgba(8,12,10,0.8)'; ctx.lineWidth = fs * 0.24; ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color; ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.textAlign = 'start';
}
