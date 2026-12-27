// The beach, boat ramp, trail, community dock and the other things the player adds, from above. Cell coordinates (10 m).
import { inFrame, boat, gable } from './marina-art.js';
import { rng, tree, linePath } from './art.js';

const shade = 'rgba(6,12,14,0.42)', PLANK = 'rgb(156,146,126)';
const slab = (x, a, b, w, h, c) => { x.fillStyle = shade; x.fillRect(a + 0.06, b + 0.07, w, h); x.fillStyle = c; x.fillRect(a, b, w, h); };
const blob = (x, pts, c) => { x.fillStyle = c; x.beginPath(); pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; if (!i) { const o = pts[pts.length - 1]; x.moveTo((o[0] + p[0]) / 2, (o[1] + p[1]) / 2); } x.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }); x.fill(); };
const UMBRELLA = [['rgb(206,72,52)', 'rgb(240,232,214)'], ['rgb(48,104,160)', 'rgb(240,240,234)'], ['rgb(232,180,60)', 'rgb(250,244,226)'], ['rgb(60,136,112)', 'rgb(238,240,230)']];
function umbrella(x, u, v, r, i) {
  x.fillStyle = 'rgba(0,0,0,0.28)'; x.beginPath(); x.arc(u + 0.07, v + 0.08, r, 0, 7); x.fill();
  for (let k = 0; k < 8; k++) { x.fillStyle = UMBRELLA[i % 4][k % 2]; x.beginPath(); x.moveTo(u, v); x.arc(u, v, r, k * 0.785, (k + 1) * 0.785 + 0.02); x.fill(); }
}
// Each drawing works in the spot's own frame: +y toward the water (or away from the road), the shoreline at y = 0.
const DRAW = {
  beach(x, p, r) {
    const w = p.size, b = p.back;
    blob(x, [[-w - 0.3, -0.1], [-w * 0.8, -b * 0.7], [-w * 0.2, -b], [w * 0.5, -b * 0.9], [w * 0.95, -b * 0.45], [w + 0.35, 0], [w * 0.7, 0.55], [0, 0.72], [-w * 0.7, 0.5]], 'rgb(206,186,142)');
    blob(x, [[-w * 0.85, 0], [-w * 0.6, -b * 0.55], [0, -b * 0.78], [w * 0.6, -b * 0.6], [w * 0.88, 0], [w * 0.5, 0.2], [-w * 0.5, 0.2]], 'rgb(224,206,162)');
    x.fillStyle = 'rgba(150,176,164,0.35)'; blob(x, [[-w, 0.3], [0, 0.42], [w, 0.3], [w * 0.8, 1.05], [0, 1.25], [-w * 0.8, 1.05]], 'rgba(196,196,156,0.3)'); // sand under shallow water
    for (let i = 0, n = Math.max(3, Math.round(w * 2.6)); i < n; i++) { const u = -w * 0.78 + (w * 1.56 * (i + 0.5)) / n, v = -b * 0.38 + (r() - 0.5) * b * 0.36; x.fillStyle = ['rgb(214,96,80)', 'rgb(96,150,190)', 'rgb(240,238,226)', 'rgb(236,196,88)'][i % 4]; x.fillRect(u + 0.12, v + 0.02, 0.1, 0.2); umbrella(x, u, v, 0.17, i); }
    x.strokeStyle = 'rgba(244,240,226,0.9)'; x.lineWidth = 0.03; x.setLineDash([0.07, 0.09]); x.beginPath(); x.moveTo(-w * 0.9, 0.35); x.lineTo(-w * 0.82, 1.4); x.lineTo(w * 0.82, 1.4); x.lineTo(w * 0.9, 0.35); x.stroke(); x.setLineDash([]); // roped swimming area
    slab(x, w * 0.1, -0.06, 0.16, 0.16, 'rgb(236,236,230)'); // lifeguard's chair
  },
  ramp(x, p, r) {
    const b = p.back, w = Math.min(0.42, p.size * 0.6);
    if (!p.onDam) { x.fillStyle = 'rgb(152,146,132)'; x.fillRect(-p.size, -b - 0.3, p.size * 2, Math.max(0.5, b - 0.5)); }
    x.fillStyle = 'rgb(186,184,176)'; x.fillRect(-w, -b - 0.1, w * 2, b + 0.1);
    x.fillStyle = 'rgba(186,190,184,0.55)'; x.fillRect(-w, 0, w * 2, 0.75); x.fillStyle = 'rgba(150,164,160,0.3)'; x.fillRect(-w, 0.75, w * 2, 0.45);
    x.strokeStyle = 'rgba(96,94,88,0.45)'; x.lineWidth = 0.025; for (let y = -b; y < 0.7; y += 0.16) { x.beginPath(); x.moveTo(-w, y); x.lineTo(w, y); x.stroke(); }
    slab(x, w + 0.06, -0.3, 0.17, 1.7, PLANK); // courtesy dock
    if (b > 1) { x.fillStyle = 'rgb(60,78,102)'; x.fillRect(-0.1, -1.3, 0.2, 0.48); x.fillStyle = 'rgba(24,32,38,0.85)'; x.fillRect(-0.08, -1.18, 0.16, 0.07); x.strokeStyle = 'rgb(70,70,70)'; x.lineWidth = 0.05; x.beginPath(); x.moveTo(0, -0.82); x.lineTo(0, -0.68); x.stroke(); boat(x, 0, -0.3, Math.PI, 0, 0.3, 0.85); } else boat(x, 0, 0.35, 0, 0, 0.3, 0.85);
  },
  dock(x, p) {
    const L = Math.min(3, p.size > 1.2 ? 3 : p.size > 1 ? 2.4 : 1.8), w = p.size > 0.8 ? 1 : 0.55;
    slab(x, -0.14, -0.35, 0.28, L + 0.35, PLANK); slab(x, -w, L - 0.5, w * 2, 0.55, PLANK); if (w > 0.8) slab(x, -0.75, L * 0.42, 1.5, 0.2, PLANK);
    x.strokeStyle = 'rgba(70,52,34,0.35)'; x.lineWidth = 0.02; for (let u = -w + 0.12; u < w; u += 0.14) { x.beginPath(); x.moveTo(u, L - 0.5); x.lineTo(u, L + 0.05); x.stroke(); }
    slab(x, -0.3, L - 0.45, 0.6, 0.42, 'rgb(96,112,104)'); x.strokeStyle = 'rgba(230,236,226,0.35)'; x.lineWidth = 0.03; x.beginPath(); x.moveTo(-0.3, L - 0.24); x.lineTo(0.3, L - 0.24); x.stroke(); // shelter
    if (w > 0.8) { boat(x, -0.5, L * 0.42 + 0.55, 0, 1, 0.3, 0.8); boat(x, 0.52, L * 0.42 - 0.35, 0, 0, 0.7, 0.8); }
  },
  playground(x, p, r) {
    blob(x, [[-1.1, -0.8], [0, -1.15], [1.1, -0.75], [1.15, 0.6], [0.2, 1.05], [-1.1, 0.7]], 'rgb(188,146,98)');
    slab(x, -0.6, -0.5, 0.42, 0.42, 'rgb(206,72,52)'); slab(x, 0.1, -0.45, 0.32, 0.32, 'rgb(48,104,160)'); x.fillStyle = 'rgb(222,196,120)'; x.fillRect(-0.18, -0.34, 0.28, 0.1);
    x.strokeStyle = 'rgb(240,196,60)'; x.lineWidth = 0.13; x.beginPath(); x.moveTo(-0.4, -0.08); x.lineTo(-0.46, 0.5); x.stroke();
    x.strokeStyle = 'rgb(60,136,112)'; x.lineWidth = 0.05; x.beginPath(); x.moveTo(0.3, 0.45); x.lineTo(0.9, 0.35); x.stroke(); for (const u of [0.42, 0.6, 0.78]) { x.fillStyle = 'rgb(40,40,44)'; x.fillRect(u - 0.03, 0.46 - u * 0.05, 0.08, 0.05); }
    for (const [u, v] of [[-1.2, 0.95], [1.25, -0.9], [1.1, 0.95]]) tree(x, u, v, 0.32, 1);
  },
  cabin(x, p, r, ang) { gable(x, -0.45, -0.4, 0.9, 0.7, [112, 74, 48], ang); slab(x, -0.45, 0.32, 0.9, 0.2, 'rgb(158,132,98)'); for (const [u, v] of [[-0.8, -0.3], [0.8, 0.3], [0.1, -0.85]]) tree(x, u, v, 0.38, 0.95); },
  cabins(x, p, r, ang) { x.strokeStyle = 'rgb(180,162,130)'; x.lineWidth = 0.16; x.beginPath(); x.moveTo(-1.9, 0.1); x.lineTo(1.9, 0.1); x.stroke(); for (let i = 0; i < 6; i++) { const u = -1.5 + (i % 3) * 1.5, v = i < 3 ? -0.95 : 0.55; gable(x, u - 0.38, v, 0.76, 0.6, [[112, 74, 48], [126, 90, 60], [98, 68, 48]][i % 3], ang); tree(x, u + 0.72, v + 0.1, 0.32, 0.95); } },
  tower(x) { x.fillStyle = 'rgb(168,164,152)'; x.fillRect(-0.55, -0.55, 1.1, 1.1); x.strokeStyle = 'rgba(60,64,64,0.7)'; x.lineWidth = 0.03; x.strokeRect(-0.55, -0.55, 1.1, 1.1); slab(x, 0.12, 0.1, 0.32, 0.3, 'rgb(214,216,212)'); x.strokeStyle = 'rgba(8,12,10,0.45)'; x.lineWidth = 0.1; x.beginPath(); x.moveTo(-0.1, -0.1); x.lineTo(1.5, 1.75); x.stroke(); x.strokeStyle = 'rgb(206,206,202)'; x.lineWidth = 0.05; x.beginPath(); x.moveTo(-0.28, 0.06); x.lineTo(0.08, 0.06); x.lineTo(-0.1, -0.28); x.closePath(); x.stroke(); for (let k = 0; k < 3; k++) { x.fillStyle = 'rgb(236,238,236)'; x.fillRect(-0.15 + Math.cos(k * 2.1) * 0.2, -0.12 + Math.sin(k * 2.1) * 0.2, 0.11, 0.08); } },
  pine(x) { x.fillStyle = 'rgb(150,142,120)'; x.fillRect(-0.45, -0.1, 0.55, 0.5); x.strokeStyle = 'rgba(8,12,10,0.45)'; x.lineWidth = 0.34; x.beginPath(); x.moveTo(0, 0); x.lineTo(0.9, 1.05); x.stroke(); for (const [q, c] of [[0.52, 'rgb(34,58,38)'], [0.36, 'rgb(48,78,48)'], [0.18, 'rgb(70,102,60)']]) { x.fillStyle = c; x.beginPath(); for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283, d = q * (i % 2 ? 0.66 : 1); x.lineTo(Math.cos(a) * d, Math.sin(a) * d); } x.fill(); } },
  solar(x, p) { const w = p.size * 0.86; x.fillStyle = 'rgba(132,140,92,0.8)'; x.fillRect(-w - 0.2, -w - 0.2, 2 * w + 0.4, 2 * w + 0.4); for (let v = -w; v < w - 0.3; v += 0.72) { slab(x, -w, v, 2 * w, 0.42, 'rgb(34,48,82)'); x.strokeStyle = 'rgba(170,190,216,0.55)'; x.lineWidth = 0.025; for (let u = -w; u <= w; u += 0.3) { x.beginPath(); x.moveTo(u, v); x.lineTo(u, v + 0.42); x.stroke(); } x.beginPath(); x.moveTo(-w, v + 0.21); x.lineTo(w, v + 0.21); x.stroke(); } },
  wildlife(x, p, r) { blob(x, [[-2, -1], [-0.3, -1.8], [1.7, -1.3], [2, 0.8], [0.4, 1.7], [-1.7, 1.2]], 'rgba(126,132,72,0.75)'); blob(x, [[-1.1, -0.5], [0, -0.95], [1.1, -0.4], [0.9, 0.6], [-0.2, 0.85], [-1.2, 0.4]], 'rgb(34,50,54)'); for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = 1 + r() * 0.8; x.fillStyle = r() < 0.5 ? 'rgb(168,158,90)' : 'rgb(92,108,54)'; x.beginPath(); x.arc(Math.cos(a) * d * 1.1, Math.sin(a) * d * 0.85, 0.08 + r() * 0.08, 0, 7); x.fill(); } for (let i = 0; i < 3; i++) { x.fillStyle = 'rgb(240,240,234)'; x.beginPath(); x.ellipse(-0.4 + i * 0.4, 0.1 * i - 0.1, 0.05, 0.03, 0.4, 0, 7); x.fill(); } },
  storage(x, p, r) { x.fillStyle = 'rgb(166,158,138)'; x.fillRect(-1.6, -1.2, 3.2, 2.4); for (let i = 0; i < 12; i++) boat(x, -1.3 + (i % 6) * 0.52, i < 6 ? -0.6 : 0.6, 0, 2, r() * 0.99, 0.95); x.strokeStyle = 'rgba(70,74,74,0.7)'; x.lineWidth = 0.03; x.strokeRect(-1.6, -1.2, 3.2, 2.4); },
  gate(x) { slab(x, 0.5, -0.24, 0.36, 0.46, 'rgb(120,92,70)'); slab(x, -0.62, -0.08, 0.16, 0.16, 'rgb(170,164,152)'); x.strokeStyle = 'rgb(236,236,230)'; x.lineWidth = 0.075; x.beginPath(); x.moveTo(-0.52, 0); x.lineTo(0.5, 0); x.stroke(); x.strokeStyle = 'rgb(200,60,48)'; x.setLineDash([0.13, 0.13]); x.beginPath(); x.moveTo(-0.52, 0); x.lineTo(0.5, 0); x.stroke(); x.setLineDash([]); },
  billboard(x) { x.save(); x.translate(1.1, 0); x.fillStyle = shade; x.fillRect(-0.4, 0.06, 1.3, 0.34); slab(x, -0.5, -0.1, 1.3, 0.16, 'rgb(236,236,228)'); x.fillStyle = 'rgb(48,120,170)'; x.fillRect(-0.44, -0.06, 0.75, 0.08); x.restore(); },
};
DRAW.dock2 = DRAW.dock; DRAW.tower2 = DRAW.tower; DRAW.solarshore = DRAW.solar;
/** One addition at its spot. `share` below 1: stripped ground first, then it appears from the back to the water. */
export function drawAdded(ctx, toScreen, id, p, s, share = 1) {
  const fn = DRAW[id];
  if (!fn) return;
  const ang = Math.atan2(-p.dx, p.dy), r = rng(Math.round(p.x * 31 + p.y * 17) + 3), back = (p.back ?? p.size) + 0.6;
  inFrame(ctx, toScreen, p, s, () => {
    if (share < 1 && id !== 'gate' && id !== 'billboard') {
      ctx.fillStyle = 'rgba(146,118,86,0.85)'; ctx.beginPath(); ctx.ellipse(0, -back * 0.45, p.size * Math.min(1, share * 5), back * 0.55 * Math.min(1, share * 5), 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.rect(-8, -back - 1, 16, (back + 4.5) * Math.max(0, (share - 0.25) / 0.75)); ctx.clip();
    }
    fn(ctx, p, r, ang);
  });
}
/** The walking trail beside the lake road: packed gravel with a worn edge. */
export function drawTrail(ctx, toScreen, lines, s) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [w, c] of [[0.34, 'rgba(96,84,60,0.45)'], [0.22, 'rgb(202,184,146)']]) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(w > 0.3 ? 1.8 : 1.1, w * s); for (const l of lines) { linePath(ctx, toScreen, l); ctx.stroke(); } }
}
/** A line `off` cells to one side of another. */
export function beside(pts, off) {
  return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - ((b[1] - a[1]) / m) * off, p[1] + ((b[0] - a[0]) / m) * off]; });
}
