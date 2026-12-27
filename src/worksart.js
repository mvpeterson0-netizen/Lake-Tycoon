// Things going up, seen from the air: a home from bare ground to roof, a road being graded and paved, the dam's earth bank, a pier
// and its building, and the machines at work. Cell coordinates (10 m), same light and tones as art.js.
import { rng, roof, polyPath, linePath } from './art.js';

export const STAGES = 14; // pictures of one home between breaking ground and moving in
const DIRT = [146, 118, 86], LUMBER = 'rgb(222,190,138)', PLY = [204, 172, 122], SLAB = 'rgb(176,176,170)';

let dirtTile = null;
function dirtPattern(ctx) {
  if (!dirtTile) {
    dirtTile = document.createElement('canvas');
    dirtTile.width = dirtTile.height = 64;
    const g = dirtTile.getContext('2d'), img = g.createImageData(64, 64), r = rng(23);
    for (let i = 0; i < 4096; i++) { const k = 0.86 + r() * 0.24; img.data.set([DIRT[0] * k, DIRT[1] * k, DIRT[2] * k, 255], i * 4); }
    g.putImageData(img, 0, 0);
  }
  return ctx.createPattern(dirtTile, 'repeat');
}
function dirtFill(ctx, toScreen, s) {
  const p = dirtPattern(ctx), [ox, oy] = toScreen(0, 0);
  p.setTransform(new DOMMatrix([s / 9, 0, 0, s / 9, ox, oy]));
  return p;
}
/** Stripped ground on a lot where somebody is building: it opens up, and grows over again toward the end. */
export function drawDirt(ctx, toScreen, l, s, share) {
  polyPath(ctx, toScreen, l.poly);
  ctx.save();
  ctx.globalAlpha = Math.min(1, share * 9) * (share > 0.86 ? Math.max(0, 1 - (share - 0.86) / 0.14) : 1) * 0.86;
  ctx.fillStyle = dirtFill(ctx, toScreen, s); ctx.fill();
  ctx.restore();
}

// ---------- a home ----------
const box = (x, [cx, cy, w, d], grow, col) => { x.fillStyle = col; x.fillRect(cx - w / 2 - grow, cy - d / 2 - grow, w + 2 * grow, d + 2 * grow); };
/** Bare walls and rafters of one part of the house; the ridge runs along its long side. `done`: share of the rafters up. */
function rafters(x, [cx, cy, w, d], done) {
  x.save(); x.translate(cx, cy);
  if (d > w) { x.rotate(Math.PI / 2); [w, d] = [d, w]; }
  x.fillStyle = 'rgba(64,46,28,0.5)'; x.fillRect(-w / 2, -d / 2, w, d);
  x.strokeStyle = LUMBER; x.lineWidth = 0.055; x.strokeRect(-w / 2, -d / 2, w, d);
  const n = Math.max(4, Math.round(w / 0.2)), up = Math.ceil(n * done);
  x.lineWidth = 0.045; x.beginPath();
  for (let i = 0; i <= up; i++) { const px = -w / 2 + (w * i) / n; x.moveTo(px, -d / 2); x.lineTo(px, d / 2); }
  x.stroke();
  x.lineWidth = 0.07; x.beginPath(); x.moveTo(-w / 2, 0); x.lineTo(-w / 2 + (w * up) / n, 0); x.stroke();
  x.restore();
}
/** One picture of a home going up. `parts`: the same boxes the finished house is drawn from, first the main one. */
export function framing(x, ang, parts, { stage, col, hip, wx, wingD, d, seed }) {
  const r = rng(seed + 41), high = Math.max(0, Math.min(1, (stage - 4) / 5));
  if (stage >= 4) { // the shadow grows with the walls
    x.save(); x.translate(0.2 * high + 0.03, 0.24 * high + 0.03); x.rotate(ang);
    for (const p of parts) box(x, p, 0, 'rgba(8,12,10,0.42)');
    x.restore();
  }
  x.save(); x.rotate(ang);
  if (stage >= 2) { x.fillStyle = stage < 12 ? 'rgb(158,148,130)' : 'rgb(168,165,156)'; x.fillRect(wx - 0.24, -d / 2 - wingD - 0.95, 0.48, 1.1); } // gravel drive, paved last
  if (stage <= 2) { // the hole and the heap dug out of it
    const k = Math.min(1, (stage + 1) / 2);
    for (const [cx, cy, w, h] of parts) { x.fillStyle = 'rgb(96,72,50)'; x.fillRect(cx - (w * k) / 2 - 0.08, cy - h / 2 - 0.08, w * k + 0.16, h + 0.16); x.fillStyle = 'rgb(72,54,38)'; x.fillRect(cx - (w * k) / 2, cy - h / 2, w * k, h); }
    if (stage === 2) for (const p of parts) { x.strokeStyle = SLAB; x.lineWidth = 0.09; x.strokeRect(p[0] - p[2] / 2, p[1] - p[3] / 2, p[2], p[3]); }
  } else if (stage <= 4) {
    for (const p of parts) box(x, p, 0.05, SLAB);
    if (stage === 4) for (const [cx, cy, w, h] of parts) { x.strokeStyle = LUMBER; x.lineWidth = 0.06; x.strokeRect(cx - w / 2, cy - h / 2, w, h); x.beginPath(); x.moveTo(cx - w * 0.15, cy - h / 2); x.lineTo(cx - w * 0.15, cy + h / 2); x.moveTo(cx - w * 0.15, cy); x.lineTo(cx + w / 2, cy); x.stroke(); }
  } else {
    parts.slice().reverse().forEach((p, k) => { // garage first, then the main roof over it
      const main = k === parts.length - 1, t = stage - (main ? 0 : 1);
      if (t < 5) box(x, p, 0.05, SLAB);
      else if (t < 8) rafters(x, p, (t - 4) / 3);
      else {
        const shingled = Math.max(0, Math.min(1, (stage - 9) / 3)), [cx, cy, w, h] = p;
        roof(x, ang, cx, cy, w, h, t === 8 ? [188, 158, 112] : PLY, hip);
        if (shingled > 0) { x.save(); x.beginPath(); x.rect(cx - w / 2 - 0.02, cy - h / 2 - 0.02, (w + 0.04) * shingled, h + 0.04); x.clip(); roof(x, ang, cx, cy, w, h, col, hip); x.restore(); }
        x.strokeStyle = 'rgba(20,18,16,0.4)'; x.lineWidth = 0.05; x.strokeRect(cx - w / 2, cy - h / 2, w, h);
      }
    });
  }
  // stacks of lumber, then the rubbish skip
  const [, , w] = parts[0], side = wx > 0 ? -1 : 1;
  if (stage >= 3 && stage <= 9) for (let i = 0; i < 3; i++) { x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(side * (w / 2 + 0.28) - 0.13 + 0.04, -0.6 + i * 0.36 + 0.04, 0.3, 0.24); x.fillStyle = i % 2 ? 'rgb(214,184,134)' : 'rgb(196,162,112)'; x.fillRect(side * (w / 2 + 0.28) - 0.13, -0.6 + i * 0.36, 0.3, 0.24); }
  if (stage >= 7 && stage <= 12) { x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(wx + 0.38, -d / 2 - wingD - 0.55, 0.32, 0.56); x.fillStyle = 'rgb(58,84,112)'; x.fillRect(wx + 0.34, -d / 2 - wingD - 0.6, 0.32, 0.56); x.fillStyle = 'rgb(120,108,92)'; x.fillRect(wx + 0.38, -d / 2 - wingD - 0.56, 0.24, 0.48); }
  if (stage <= 2) { const hx = side * (w / 2 + 0.4); x.fillStyle = 'rgb(122,96,68)'; x.beginPath(); for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28, k = 0.3 + r() * 0.12; x.lineTo(hx + Math.cos(a) * k, 0.2 + Math.sin(a) * k * 1.3); } x.fill(); x.fillStyle = 'rgba(178,148,112,0.8)'; x.beginPath(); x.arc(hx - 0.07, 0.12, 0.17, 0, 7); x.fill(); }
  x.restore();
}

// ---------- roads ----------
/** First `share` of a line of points. */
export function partOf(pts, share) {
  let left = share * lineLength(pts);
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d >= left) { const k = d ? left / d : 0; out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]); return out; }
    left -= d; out.push(pts[i]);
  }
  return out;
}
export const lineLength = (pts) => { let a = 0; for (let i = 1; i < pts.length; i++) a += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return a; };
/** Where a line is after `share` of its length, and which way it runs there. */
export function pointAt(pts, share) {
  const p = partOf(pts, Math.max(0.0001, Math.min(1, share))), a = p[p.length - 2] || p[0], b = p[p.length - 1];
  return [b[0], b[1], Math.atan2(b[1] - a[1], b[0] - a[0])];
}
/** A road being built: graded first, then gravel, then asphalt behind the paver. */
export function drawRoadWorks(ctx, toScreen, pts, rw, s, share, top = 'rgb(74,74,76)') {
  const line = (list, w, c, a = 1) => { ctx.globalAlpha = a; ctx.strokeStyle = c; ctx.lineWidth = w; linePath(ctx, toScreen, list); ctx.stroke(); ctx.globalAlpha = 1; };
  const graded = Math.min(1, share / 0.45), gravel = Math.max(0, Math.min(1, (share - 0.2) / 0.5)), paved = Math.max(0, (share - 0.45) / 0.55);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  line(pts, rw * 1.1, 'rgba(120,96,68,0.35)');
  line(partOf(pts, Math.max(0.03, graded)), rw * 1.7, dirtFill(ctx, toScreen, s), 0.95);
  if (gravel > 0) line(partOf(pts, gravel), rw * 1.1, 'rgb(172,164,146)');
  if (paved > 0) line(partOf(pts, paved), rw * 0.98, top); // fresh asphalt is dark, it greys once in use
}

// ---------- the dam ----------
/** The earth bank going up from both sides of the valley, then the gravel top, then grass. */
export function damWorks(ctx, toScreen, dam, s, share) {
  const at = (t) => toScreen(dam.a.x + (dam.b.x - dam.a.x) * t, dam.a.y + (dam.b.y - dam.a.y) * t);
  const line = (t0, t1, w, c) => { if (t1 <= t0) return; const [x0, y0] = at(t0), [x1, y1] = at(t1); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };
  const wide = Math.max(7, s * 2.2), lifts = [[0, 0.4, 1, '#8a6c4a'], [0.22, 0.62, 0.78, '#9d7d58'], [0.45, 0.82, 0.55, '#b08f68']];
  ctx.lineCap = 'round';
  line(0, 1, wide * 1.35, 'rgba(120,94,64,0.55)'); // stripped ground
  for (const [from, to, w, c] of lifts) { // each lift starts at the banks and closes in the middle
    const k = Math.max(0, Math.min(1, (share - from) / (to - from))) * 0.5;
    if (k <= 0) continue;
    line(0, k, wide * w, c); line(1 - k, 1, wide * w, c);
  }
  if (share > 0.8) { const k = (share - 0.8) / 0.2; ctx.globalAlpha = k; line(0, 1, wide, '#7d7f55'); ctx.globalAlpha = 1; line(0, k, Math.max(2.5, s * 0.7), '#c9bfa4'); }
}

// ---------- machines and people ----------
const shadow = (x, w, h) => { x.fillStyle = 'rgba(6,10,8,0.38)'; x.fillRect(-w / 2 + 0.05, -h / 2 + 0.06, w, h); };
/** All seen from above, facing +y, about life size (one unit is 10 m) but a little larger so they read on a phone. */
const MACHINES = {
  digger(x, t) { // tracks, a cab that swings and an arm that reaches
    shadow(x, 0.34, 0.4); x.fillStyle = 'rgb(48,46,42)'; x.fillRect(-0.17, -0.2, 0.09, 0.4); x.fillRect(0.08, -0.2, 0.09, 0.4);
    x.rotate(Math.sin(t * 0.8) * 1.1); const reach = 0.42 + 0.14 * Math.sin(t * 1.6);
    x.strokeStyle = 'rgba(6,10,8,0.35)'; x.lineWidth = 0.08; x.beginPath(); x.moveTo(0.1, 0.12); x.lineTo(0.12, reach + 0.04); x.stroke();
    x.strokeStyle = 'rgb(222,160,34)'; x.lineWidth = 0.075; x.beginPath(); x.moveTo(0.05, 0.08); x.lineTo(0.05, reach); x.stroke();
    x.fillStyle = 'rgb(66,60,52)'; x.fillRect(-0.02, reach - 0.02, 0.14, 0.1);
    x.fillStyle = 'rgb(232,172,40)'; x.fillRect(-0.14, -0.2, 0.28, 0.32); x.fillStyle = 'rgb(44,56,64)'; x.fillRect(-0.12, 0, 0.11, 0.1);
  },
  dozer(x) {
    shadow(x, 0.36, 0.44); x.fillStyle = 'rgb(48,46,42)'; x.fillRect(-0.18, -0.22, 0.09, 0.4); x.fillRect(0.09, -0.22, 0.09, 0.4);
    x.fillStyle = 'rgb(232,172,40)'; x.fillRect(-0.12, -0.2, 0.24, 0.36); x.fillStyle = 'rgb(44,56,64)'; x.fillRect(-0.09, -0.12, 0.18, 0.13); x.fillStyle = 'rgb(150,150,146)'; x.fillRect(-0.24, 0.2, 0.48, 0.07);
  },
  tipper(x, t, full = 1) {
    shadow(x, 0.3, 0.78); x.fillStyle = 'rgb(196,146,40)'; x.fillRect(-0.15, -0.38, 0.3, 0.5); x.fillStyle = full ? 'rgb(120,92,62)' : 'rgb(92,86,74)'; x.fillRect(-0.11, -0.34, 0.22, 0.42);
    x.fillStyle = 'rgb(226,226,220)'; x.fillRect(-0.14, 0.15, 0.28, 0.2); x.fillStyle = 'rgb(40,52,60)'; x.fillRect(-0.11, 0.26, 0.22, 0.06);
  },
  paver(x, t) {
    shadow(x, 0.6, 0.42); x.fillStyle = 'rgb(50,50,52)'; x.fillRect(-0.36, -0.24, 0.72, 0.12); x.fillStyle = 'rgb(226,150,36)'; x.fillRect(-0.24, -0.14, 0.48, 0.36); x.fillStyle = 'rgb(36,34,34)'; x.fillRect(-0.2, 0.08, 0.4, 0.16);
    x.fillStyle = 'rgba(230,230,230,0.25)'; x.beginPath(); x.arc(0.1 * Math.sin(t), -0.4 - 0.05 * Math.sin(t * 2), 0.14, 0, 7); x.fill();
  },
  roller(x) { shadow(x, 0.34, 0.44); x.fillStyle = 'rgb(224,184,54)'; x.fillRect(-0.14, -0.16, 0.28, 0.3); x.fillStyle = 'rgb(96,96,96)'; x.fillRect(-0.17, 0.12, 0.34, 0.14); x.fillRect(-0.17, -0.28, 0.34, 0.14); },
  crane(x, t) {
    shadow(x, 0.34, 0.66); x.fillStyle = 'rgb(222,162,36)'; x.fillRect(-0.16, -0.34, 0.32, 0.64); x.fillStyle = 'rgb(44,56,64)'; x.fillRect(-0.13, 0.16, 0.26, 0.09);
    x.rotate(Math.sin(t * 0.35) * 0.7 + 0.5); x.strokeStyle = 'rgba(6,10,8,0.3)'; x.lineWidth = 0.09; x.beginPath(); x.moveTo(0.16, 0.2); x.lineTo(0.26, 1.7); x.stroke();
    x.strokeStyle = 'rgb(236,188,72)'; x.lineWidth = 0.08; x.beginPath(); x.moveTo(0, -0.1); x.lineTo(0, 1.5); x.stroke(); x.strokeStyle = 'rgb(150,104,24)'; x.lineWidth = 0.02; x.beginPath(); for (let i = 0; i < 9; i++) x.lineTo(i % 2 ? 0.035 : -0.035, i * 0.18); x.stroke();
    x.fillStyle = LUMBER; x.fillRect(-0.16, 1.42 + 0.03 * Math.sin(t), 0.32, 0.07);
  },
  pickup(x, t, tone = 0) { shadow(x, 0.2, 0.5); x.fillStyle = ['rgb(214,214,208)', 'rgb(60,78,102)', 'rgb(136,52,44)', 'rgb(74,78,80)'][Math.floor(tone * 3.99)]; x.fillRect(-0.1, -0.25, 0.2, 0.5); x.fillStyle = 'rgb(70,60,48)'; x.fillRect(-0.075, -0.22, 0.15, 0.2); x.fillStyle = 'rgba(28,36,42,0.85)'; x.fillRect(-0.08, 0.04, 0.16, 0.06); },
  barge(x, t) { // pile driver on a raft
    shadow(x, 0.7, 1.1); x.fillStyle = 'rgb(112,104,92)'; x.fillRect(-0.35, -0.55, 0.7, 1.1); x.strokeStyle = 'rgba(40,34,28,0.5)'; x.lineWidth = 0.03; x.strokeRect(-0.35, -0.55, 0.7, 1.1);
    x.save(); x.scale(0.8, 0.8); MACHINES.crane(x, t); x.restore();
  },
};
export function machine(ctx, toScreen, s, kind, cx, cy, ang, t, k = 1, more) {
  const [x, y] = toScreen(cx, cy);
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang - Math.PI / 2); ctx.scale(s * k, s * k);
  MACHINES[kind](ctx, t, more);
  ctx.restore();
}
/** Somebody seen from straight above: a hat, shoulders and a shadow. */
export function person(ctx, toScreen, s, cx, cy, hat, k = 1) {
  const [x, y] = toScreen(cx, cy), u = Math.max(1.1, s * 0.085 * k);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + u * 0.6, y + u * 0.7, u * 1.1, u * 0.8, 0.8, 0, 7); ctx.fill();
  ctx.fillStyle = hat; ctx.beginPath(); ctx.arc(x, y, u, 0, 7); ctx.fill();
}
/** A puff of dust that drifts and thins out. `age` 0 to 1. */
export function dust(ctx, toScreen, s, cx, cy, age, size = 1) {
  const [x, y] = toScreen(cx + age * 0.7 * size, cy - age * 0.3 * size), rad = s * (0.14 + age * 0.5) * size;
  ctx.fillStyle = `rgba(206,184,150,${0.34 * (1 - age)})`; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
}
/** Bare ground, foundation, frame and roof of a building on the shore, laid over its half-finished picture. */
export function yardWorks(ctx, toScreen, l, s, share) {
  polyPath(ctx, toScreen, l.poly);
  ctx.save(); ctx.globalAlpha = share < 0.75 ? 0.9 : Math.max(0, 0.9 * (1 - (share - 0.75) / 0.25)); ctx.fillStyle = dirtFill(ctx, toScreen, s); ctx.fill(); ctx.restore();
}
/** One building between foundation and roof in the lot's own frame, with the long side's rafters. */
export function shellWorks(x, ang, x0, y0, w, h, col, share) {
  const p = [x0 + w / 2, y0 + h / 2, w, h];
  if (share < 0.2) { box(x, p, 0.06, 'rgb(96,72,50)'); return; }
  if (share < 0.4) { box(x, p, 0.05, SLAB); return; }
  if (share < 0.72) { box(x, p, 0.05, SLAB); rafters(x, p, (share - 0.4) / 0.32); return; }
  roof(x, ang, p[0], p[1], w, h, PLY, false);
  x.save(); x.beginPath(); x.rect(x0 - 0.02, y0 - 0.02, (w + 0.04) * Math.min(1, (share - 0.72) / 0.24), h + 0.04); x.clip(); roof(x, ang, p[0], p[1], w, h, col, false); x.restore();
}
