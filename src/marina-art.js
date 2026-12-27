// How the marina, the lakeside restaurant and the boats out on the lake look from the air, and where a pier can go.
// Cell coordinates (10 m), same light and tones as art.js.
import { polyPath, inPoly, tree } from './art.js';
const rng = (seed) => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
const shade = 'rgba(6,12,14,0.42)', DECK = 'rgb(150,140,122)', DECK2 = 'rgb(132,122,106)';

const inFrame = (ctx, toScreen, p, s, fn) => { const [x, y] = toScreen(p.x, p.y); ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(-p.dx, p.dy)); ctx.scale(s, s); fn(); ctx.restore(); };
const slab = (ctx, x0, y0, w, h, col) => { ctx.fillStyle = shade; ctx.fillRect(x0 + 0.05, y0 + 0.06, w, h); ctx.fillStyle = col; ctx.fillRect(x0, y0, w, h); };

/** A boat from above, bow toward +y. kind 0 runabout, 1 pontoon, 2 covered. */
function boat(ctx, x, y, ang, kind, tone, k = 1) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(k, k);
  ctx.fillStyle = 'rgba(4,10,16,0.4)'; ctx.beginPath(); ctx.ellipse(0.04, 0.05, 0.17, 0.4, 0, 0, 7); ctx.fill();
  if (kind === 1) {
    ctx.fillStyle = 'rgb(196,196,190)'; ctx.beginPath(); ctx.roundRect(-0.16, -0.38, 0.32, 0.76, 0.05); ctx.fill();
    ctx.fillStyle = tone < 0.5 ? 'rgb(128,112,92)' : 'rgb(66,82,98)'; ctx.fillRect(-0.14, -0.3, 0.28, 0.34);
    ctx.fillStyle = 'rgb(158,152,140)'; ctx.fillRect(-0.1, 0.1, 0.2, 0.2);
  } else {
    ctx.fillStyle = 'rgb(212,212,205)'; ctx.beginPath(); ctx.moveTo(-0.14, -0.36); ctx.lineTo(0.14, -0.36); ctx.quadraticCurveTo(0.18, 0.12, 0, 0.42); ctx.quadraticCurveTo(-0.18, 0.12, -0.14, -0.36); ctx.fill();
    if (kind === 2) { ctx.fillStyle = tone < 0.4 ? 'rgb(52,70,96)' : tone < 0.7 ? 'rgb(70,74,72)' : 'rgb(110,60,52)'; ctx.beginPath(); ctx.moveTo(-0.12, -0.34); ctx.lineTo(0.12, -0.34); ctx.quadraticCurveTo(0.15, 0.1, 0, 0.32); ctx.quadraticCurveTo(-0.15, 0.1, -0.12, -0.34); ctx.fill(); }
    else { ctx.fillStyle = 'rgb(122,100,78)'; ctx.fillRect(-0.09, -0.26, 0.18, 0.32); ctx.fillStyle = 'rgba(70,90,104,0.9)'; ctx.fillRect(-0.1, 0.07, 0.2, 0.05); }
  }
  ctx.restore();
}
function cars(ctx, r, x0, y0, n, pitch, dir) {
  const C = ['rgb(188,190,190)', 'rgb(58,62,68)', 'rgb(122,48,42)', 'rgb(214,214,208)', 'rgb(62,78,100)', 'rgb(96,98,96)'];
  for (let i = 0; i < n; i++) { if (r() < 0.32) continue; const x = x0 + i * pitch; ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 0.03, y0 + 0.03, 0.17, 0.4 * dir); ctx.fillStyle = C[Math.floor(r() * C.length)]; ctx.fillRect(x, y0, 0.17, 0.4 * dir); ctx.fillStyle = 'rgba(20,28,34,0.7)'; ctx.fillRect(x + 0.02, y0 + 0.11 * dir, 0.13, 0.08 * dir); }
}
function lotPaving(ctx, toScreen, l, s) {
  polyPath(ctx, toScreen, l.poly); ctx.fillStyle = 'rgba(122,136,88,0.62)'; ctx.fill();
}
/** Asphalt with painted bays and parked cars, in the lot's own frame (+y = water). */
function parking(ctx, r, x0, y0, w, h, empty = false) {
  ctx.fillStyle = 'rgb(104,105,104)'; ctx.fillRect(x0, y0, w, h);
  ctx.strokeStyle = 'rgba(222,222,214,0.55)'; ctx.lineWidth = 0.025;
  for (let x = x0 + 0.05; x <= x0 + w; x += 0.25) { ctx.beginPath(); ctx.moveTo(x, y0 + 0.04); ctx.lineTo(x, y0 + 0.5); ctx.moveTo(x, y0 + h - 0.04); ctx.lineTo(x, y0 + h - 0.5); ctx.stroke(); }
  const n = Math.floor((w - 0.1) / 0.25);
  if (empty) return;
  cars(ctx, r, x0 + 0.09, y0 + 0.07, n, 0.25, 1); cars(ctx, r, x0 + 0.09, y0 + h - 0.07, n, 0.25, -1);
}
/** Gabled roof with a lit and a shaded side. `sun` is how much the +y side faces away from the north-west light. */
function gable(ctx, x0, y0, w, h, col, ang) {
  const lit = (nx, ny) => 1 + 0.3 * ((nx * Math.cos(ang) - ny * Math.sin(ang)) * -0.66 + (nx * Math.sin(ang) + ny * Math.cos(ang)) * -0.75);
  const c = (k) => `rgb(${col.map((v) => Math.min(255, v * k) | 0)})`;
  ctx.fillStyle = 'rgba(8,12,10,0.45)'; ctx.fillRect(x0 + 0.14, y0 + 0.17, w, h);
  if (w >= h) { ctx.fillStyle = c(lit(0, -1)); ctx.fillRect(x0, y0, w, h / 2); ctx.fillStyle = c(lit(0, 1)); ctx.fillRect(x0, y0 + h / 2, w, h / 2); } else { ctx.fillStyle = c(lit(-1, 0)); ctx.fillRect(x0, y0, w / 2, h); ctx.fillStyle = c(lit(1, 0)); ctx.fillRect(x0 + w / 2, y0, w / 2, h); }
  ctx.strokeStyle = 'rgba(20,18,16,0.4)'; ctx.lineWidth = 0.04; ctx.strokeRect(x0, y0, w, h);
}
/** Room of a lot on its own axes: how far it reaches back from the shore and to each side. */
function room(l, p) {
  const at = (u, v) => [p.x + p.dx * v - p.dy * u, p.y + p.dy * v + p.dx * u];
  const ok = (u, v) => inPoly(...at(u, v), l.poly);
  let v0 = 0; while (v0 > -9 && !ok(0, v0)) v0 -= 0.1; let v1 = v0; while (v1 > -12 && ok(0, v1)) v1 -= 0.1;
  const mid = (v0 + v1) / 2; let a = 0, b = 0; while (a > -4 && ok(a, mid)) a -= 0.05; while (b < 4 && ok(b, mid)) b += 0.05;
  return { top: v1 + 0.15, bottom: v0, left: a + 0.12, right: b - 0.12 };
}

/** The ground side of the marina on one lot, then its pier. `slips` on this pier (up to 20), `filled` of them with a boat. */
export function drawMarina(ctx, toScreen, l, p, s, { slips = 20, filled = 20, first = true, ghost = false, seed = 5 }) {
  const r = rng(seed), g = room(l, p), wide = g.right - g.left > 1.9, ang = Math.atan2(-p.dx, p.dy), pitch = Math.min(0.5, (p.len - 0.5) / (slips / 2));
  ctx.save(); if (ghost) ctx.globalAlpha = 0.72;
  lotPaving(ctx, toScreen, l, s);
  ctx.save(); polyPath(ctx, toScreen, l.poly); ctx.clip();
  inFrame(ctx, toScreen, p, s, () => {
    const w = g.right - g.left, h = g.bottom - g.top;
    if (first) {
      parking(ctx, r, g.left, g.top, w, 1.45);
      if (wide) { ctx.fillStyle = 'rgb(176,172,160)'; ctx.fillRect(g.left + 0.1, g.top + 1.45, 0.45, h); } // launch lane
      gable(ctx, g.left + (wide ? 0.85 : 0.1), g.top + 1.75, w - (wide ? 0.95 : 0.2), 1.35, [112, 128, 138], ang);
      ctx.fillStyle = 'rgba(232,232,226,0.8)'; ctx.fillRect(g.left + 1.2, g.top + 1.98, 0.12, 0.12); ctx.fillRect(g.left + 1.7, g.top + 2.7, 0.12, 0.12);
      for (const [u, v, q] of [[0.78, 3.4, 0.26], [w - 0.3, 3.5, 0.32], [w - 0.35, 4.2, 0.24]]) tree(ctx, g.left + u, g.top + v, q, 1);
      ctx.fillStyle = 'rgb(168,158,138)'; ctx.fillRect(-0.14, g.top + 3.1, 0.28, 9);
    } else {
      parking(ctx, r, g.left, g.top, w, 1.45);
      ctx.fillStyle = 'rgb(168,158,138)'; ctx.fillRect(-0.12, g.top + 1.45, 0.24, 9);
      for (let i = 0; i < 4; i++) boat(ctx, g.left + 0.5 + i * 0.55, g.top + 2.1, 0, 2, r() * 0.69, 0.95); // boats on trailers
      for (const [u, v, q] of [[0.3, 3.3, 0.3], [w - 0.4, 3.1, 0.26], [w - 0.3, 3.9, 0.3]]) tree(ctx, g.left + u, g.top + v, q, 0.95);
    }
  });
  ctx.restore();
  inFrame(ctx, toScreen, p, s, () => {
    if (first && wide) { ctx.fillStyle = 'rgba(176,172,160,0.75)'; ctx.fillRect(g.left + 0.1, g.bottom - 0.5, 0.45, 0.62 - g.bottom); } // ramp runs into the shallows
    const L = p.len, y0 = L - pitch * (slips / 2) - 0.12;
    slab(ctx, -0.13, -0.2, 0.26, L + 0.2, DECK);
    slab(ctx, -0.6, L - 0.24, 1.2, 0.24, DECK);
    for (const sd of [-1, 1]) for (let i = 0; i <= slips / 2; i++) { const y = y0 + i * pitch; slab(ctx, sd > 0 ? 0.13 : -0.93, Math.min(y, L - 0.07) - 0.035, 0.8, 0.07, DECK2); }
    let left = filled; const order = Array.from({ length: slips }, (_, i) => i).sort((a, b) => ((a * 7919 + seed) % 23) - ((b * 7919 + seed) % 23));
    for (const i of order) { if (left-- <= 0) break; const sd = i % 2 ? 1 : -1, y = y0 + (Math.floor(i / 2) + 0.5) * pitch, t = r(); boat(ctx, sd * 0.56, y, sd > 0 ? Math.PI / 2 : -Math.PI / 2, t < 0.35 ? 1 : t < 0.7 ? 2 : 0, r(), Math.min(0.95, pitch * 1.9)); }
    if (first) { ctx.fillStyle = 'rgb(150,58,48)'; ctx.fillRect(-0.45, L - 0.18, 0.13, 0.12); ctx.fillStyle = 'rgb(214,214,208)'; ctx.fillRect(0.28, L - 0.2, 0.2, 0.16); } // fuel pump and hut
  });
  ctx.restore();
}

/** The restaurant on its lot, with a deck over the water. `closed`: nobody there, no tables out. */
export function drawRestaurant(ctx, toScreen, l, p, s, { ghost = false, closed = false, seed = 9 } = {}) {
  const r = rng(seed), g = room(l, p), ang = Math.atan2(-p.dx, p.dy);
  ctx.save(); if (ghost) ctx.globalAlpha = 0.72;
  lotPaving(ctx, toScreen, l, s);
  const w = g.right - g.left, bw = Math.min(2.3, w - 0.3), bx = -bw / 2 + (g.left + g.right) / 2;
  ctx.save(); polyPath(ctx, toScreen, l.poly); ctx.clip();
  inFrame(ctx, toScreen, p, s, () => { parking(ctx, r, g.left, g.top, w, 1.45, closed); });
  ctx.restore();
  inFrame(ctx, toScreen, p, s, () => {
    const by = Math.max(g.top + 1.85, g.bottom - 2.15), end = 0.42;
    ctx.fillStyle = 'rgb(172,166,150)'; ctx.fillRect(bx + bw * 0.3, g.top + 1.4, 0.4, by - g.top - 1.4);
    for (const [u, v, q] of [[0.25, 1.85, 0.3], [w - 0.3, 1.9, 0.26], [0.2, 3.1, 0.25]]) tree(ctx, g.left + u, g.top + v, q, 1);
    slab(ctx, bx - 0.05, by + 1.0, bw + 0.1, end - by - 1.0, 'rgb(146,122,92)'); // deck, the last of it over the water
    ctx.strokeStyle = 'rgba(70,52,34,0.35)'; ctx.lineWidth = 0.02; for (let y = by + 1.1; y < end; y += 0.13) { ctx.beginPath(); ctx.moveTo(bx - 0.05, y); ctx.lineTo(bx + bw + 0.05, y); ctx.stroke(); }
    gable(ctx, bx, by, bw, 1.15, [96, 78, 66], ang); gable(ctx, bx + bw * 0.55, by - 0.32, bw * 0.4, 0.5, [104, 86, 74], ang);
    ctx.fillStyle = 'rgb(186,188,186)'; ctx.fillRect(bx + 0.3, by + 0.2, 0.2, 0.16); ctx.fillRect(bx + 0.62, by + 0.2, 0.14, 0.14);
    const rows = Math.max(1, Math.floor((end - by - 1.25) / 0.46)), U = ['rgb(202,190,164)', 'rgb(150,62,50)', 'rgb(202,190,164)', 'rgb(78,96,108)'];
    if (!closed) for (let j = 0; j < Math.min(3, rows); j++) for (let i = 0; i < 4; i++) { const x = bx + bw * (i + 0.5) / 4, y = end - 0.26 - j * 0.46; ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.arc(x + 0.05, y + 0.06, 0.17, 0, 7); ctx.fill(); ctx.fillStyle = U[(i + j) % 4]; ctx.beginPath(); for (let k = 0; k < 8; k++) ctx.lineTo(x + Math.cos(k * 0.785) * 0.17, y + Math.sin(k * 0.785) * 0.17); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 0.17, y); ctx.lineTo(x - 0.12, y - 0.12); ctx.lineTo(x, y - 0.17); ctx.fill(); }
    slab(ctx, bx + 0.25, end, 0.2, 1.9, DECK); // place to tie up for lunch
    if (!closed) for (const [sd, y, k] of [[-1, 0.95, 1], [1, 1.1, 0], [-1, 1.8, 0]]) boat(ctx, bx + 0.35 + sd * 0.32, y, 0, k, r(), 0.9);
  });
  ctx.restore();
}

/** Boats out on the lake, up to `most`, each on open water. Always the same ones for the same `seed`, so fewer boats are the first of the list. */
export function boatsOut(water, n, wet, most, avoid = [], seed = 41) {
  const cells = [], r = rng(seed), out = [];
  for (let i = 0; i < n * n; i++) if (water[i]) cells.push(i);
  if (!cells.length) return out;
  for (let t = 0; t < 1500 + most * 12 && out.length < most; t++) {
    const i = cells[Math.floor(r() * cells.length)], x = (i % n) + r(), y = ((i / n) | 0) + r(), a = r() * 6.28;
    if (out.some((b) => Math.hypot(b.x - x, b.y - y) < 4) || avoid.some((b) => Math.hypot(b.x - x, b.y - y) < 7)) continue;
    let ok = true;
    for (let k = 0; k < 10 && ok; k++) ok = wet(x + Math.cos(k * 0.63) * 3.2, y + Math.sin(k * 0.63) * 3.2) > 0.95;
    if (ok) out.push({ x, y, a, k: Math.floor(r() * 2), t: r() });
  }
  return out;
}
export function drawBoats(ctx, toScreen, list, s) {
  for (const b of list) inFrame(ctx, toScreen, { x: b.x, y: b.y, dx: -Math.sin(b.a), dy: Math.cos(b.a) }, s, () => {
    const fade = (len, a) => { const g = ctx.createLinearGradient(0, -0.3, 0, -len); g.addColorStop(0, `rgba(214,226,230,${a})`); g.addColorStop(1, 'rgba(214,226,230,0)'); return g; };
    ctx.fillStyle = fade(2.4, 0.06); ctx.beginPath(); ctx.moveTo(-0.08, -0.2); ctx.lineTo(0.08, -0.2); ctx.lineTo(0.42, -2.4); ctx.lineTo(-0.42, -2.4); ctx.fill();
    ctx.fillStyle = fade(1.7, 0.6); ctx.beginPath(); ctx.moveTo(-0.1, -0.3); ctx.lineTo(0.1, -0.3); ctx.quadraticCurveTo(0.09, -1, 0.02, -1.7); ctx.lineTo(-0.02, -1.7); ctx.quadraticCurveTo(-0.09, -1, -0.1, -0.3); ctx.fill();
    ctx.strokeStyle = fade(2.2, 0.34); ctx.lineWidth = 0.045; for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * 0.13, -0.1); ctx.quadraticCurveTo(sd * 0.28, -1.1, sd * 0.52, -2.4); ctx.stroke(); }
    boat(ctx, 0, 0, 0, b.k, b.t, 1);
  });
}
