// Boats, their wakes and what happens around them on the water, from above. Every boat is painted once per kind, colour and size,
// then stamped, so a busy lake stays quick to draw. Cell coordinates (10 m).
import { boat as marinaBoat } from './marina-art.js';

const TINTS = ['rgb(150,44,40)', 'rgb(38,72,118)', 'rgb(44,92,72)', 'rgb(196,138,40)'];
/** Bow toward +y, about 0.8 long. `tint` 0 to 3. */
const PAINT = {
  runabout: (x, tint) => marinaBoat(x, 0, 0, 0, tint % 2 ? 0 : 2, tint / 4 + 0.1),
  ski: (x, tint) => marinaBoat(x, 0, 0, 0, 0, tint / 4),
  pontoon: (x, tint) => { marinaBoat(x, 0, 0, 0, 1, tint / 4); x.fillStyle = TINTS[tint]; x.fillRect(-0.15, -0.32, 0.3, 0.3); x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(-0.15, -0.32, 0.12, 0.3); },
  angler: (x, tint) => hull(x, 0.13, 0.4, 'rgb(126,132,124)', () => { x.fillStyle = 'rgb(92,98,90)'; x.fillRect(-0.09, -0.28, 0.18, 0.44); for (const y of [-0.2, -0.02, 0.12]) { x.fillStyle = 'rgb(164,166,156)'; x.fillRect(-0.09, y, 0.18, 0.04); } }),
  bass: (x, tint) => hull(x, 0.15, 0.42, TINTS[tint], () => { x.fillStyle = 'rgb(172,170,160)'; x.fillRect(-0.1, -0.32, 0.2, 0.16); x.beginPath(); x.moveTo(-0.1, 0.06); x.lineTo(0.1, 0.06); x.lineTo(0, 0.34); x.fill(); x.fillStyle = 'rgb(48,50,52)'; x.fillRect(-0.09, -0.14, 0.18, 0.13); x.fillStyle = 'rgb(30,30,32)'; x.fillRect(-0.04, -0.45, 0.08, 0.1); }),
  kayak: (x, tint) => { shade(x, 0.06, 0.24); x.fillStyle = ['rgb(214,82,40)', 'rgb(236,196,60)', 'rgb(70,150,90)', 'rgb(70,140,190)'][tint]; x.beginPath(); x.ellipse(0, 0, 0.06, 0.25, 0, 0, 7); x.fill(); x.fillStyle = 'rgb(40,40,44)'; x.beginPath(); x.arc(0, -0.02, 0.045, 0, 7); x.fill(); },
  sail: (x, tint) => hull(x, 0.13, 0.42, 'rgb(226,226,220)', () => { x.fillStyle = 'rgba(6,10,14,0.3)'; x.beginPath(); x.moveTo(0.06, 0.14); x.quadraticCurveTo(0.4, -0.14, 0.24, -0.4); x.lineTo(0.06, 0.14); x.fill(); x.fillStyle = 'rgb(246,246,242)'; x.beginPath(); x.moveTo(0, 0.12); x.quadraticCurveTo(0.32, -0.12, 0.18, -0.42); x.closePath(); x.fill(); x.fillStyle = TINTS[tint]; x.beginPath(); x.moveTo(0, 0.4); x.quadraticCurveTo(0.2, 0.24, 0.12, 0.06); x.lineTo(0, 0.12); x.fill(); }),
  patrol: (x) => hull(x, 0.16, 0.46, 'rgb(236,238,238)', () => { x.fillStyle = 'rgb(34,72,140)'; x.fillRect(-0.15, -0.2, 0.3, 0.07); x.fillStyle = 'rgb(208,212,214)'; x.fillRect(-0.1, -0.1, 0.2, 0.24); x.fillStyle = 'rgb(38,50,60)'; x.fillRect(-0.09, 0.08, 0.18, 0.06); }),
  work: (x, tint) => { shade(x, 0.24, 0.5); x.fillStyle = 'rgb(104,116,96)'; x.beginPath(); x.roundRect(-0.24, -0.48, 0.48, 0.94, 0.04); x.fill(); x.fillStyle = 'rgb(214,168,48)'; x.fillRect(-0.3, 0.38, 0.6, 0.1); x.fillStyle = 'rgb(222,222,214)'; x.fillRect(-0.12, -0.42, 0.24, 0.2); x.fillStyle = tint === 1 ? 'rgb(214,220,222)' : tint === 2 ? 'rgb(96,138,168)' : 'rgb(74,104,44)'; x.fillRect(-0.19, -0.14, 0.38, 0.44); if (tint === 1 || tint === 2) { x.fillStyle = 'rgba(20,40,60,0.35)'; x.beginPath(); x.arc(0, 0.08, 0.13, 0, 7); x.fill(); } },
  wood: (x) => hull(x, 0.13, 0.46, 'rgb(122,66,34)', () => { x.strokeStyle = 'rgba(226,170,110,0.8)'; x.lineWidth = 0.02; for (const u of [-0.06, 0, 0.06]) { x.beginPath(); x.moveTo(u, 0.05); x.lineTo(u * 0.4, 0.4); x.stroke(); } x.fillStyle = 'rgb(198,178,140)'; x.fillRect(-0.09, -0.3, 0.18, 0.3); }),
};
function shade(x, w, h) { x.fillStyle = 'rgba(4,10,16,0.4)'; x.beginPath(); x.ellipse(0.04, 0.05, w * 1.1, h * 0.95, 0, 0, 7); x.fill(); }
function hull(x, w, h, col, inside) {
  shade(x, w, h);
  x.fillStyle = col; x.beginPath(); x.moveTo(-w, -h * 0.88); x.lineTo(w, -h * 0.88); x.quadraticCurveTo(w * 1.25, h * 0.3, 0, h); x.quadraticCurveTo(-w * 1.25, h * 0.3, -w, -h * 0.88); x.fill();
  inside();
}
const sprites = new Map(), HALF = 0.62;
function sprite(kind, tint, want) {
  const u = Math.max(8, Math.round(2 ** (Math.ceil(Math.log2(want) * 2) / 2))), key = `${kind}${tint}.${u}`;
  let c = sprites.get(key);
  if (c) return c;
  if (sprites.size > 240) sprites.clear();
  c = document.createElement('canvas');
  c.width = c.height = Math.ceil(HALF * 2 * u);
  const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.scale(u, u);
  PAINT[kind](x, tint);
  sprites.set(key, c);
  return c;
}
/** Stamp a boat: `s` px per cell on the canvas, `k` how much larger than life. */
export function drawBoat(ctx, X, Y, a, kind, tone, s, k, px) {
  const size = HALF * 2 * s * k, pic = sprite(kind, Math.floor(tone * 3.999), s * k * px);
  ctx.save(); ctx.translate(X, Y); ctx.rotate(a);
  ctx.drawImage(pic, -size / 2, -size / 2, size, size);
  ctx.restore();
}
/** The water a boat has just crossed: a pale churned strip and two spreading lines that bend with its turns. */
export function drawWake(ctx, toScreen, b, now, s, k) {
  const T = b.trail, n = T.length;
  if (n < 3) return;
  const L = [], R = [], M = [];
  for (let i = 0; i < n; i++) {
    const p = T[i], q = T[Math.min(n - 1, i + 1)], o = T[Math.max(0, i - 1)], m = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1, nx = -(q[1] - o[1]) / m, ny = (q[0] - o[0]) / m;
    const wide = 0.08 * k + (now - p[2]) * 0.13 * Math.min(1.4, p[3]);
    L.push(toScreen(p[0] + nx * wide, p[1] + ny * wide)); R.push(toScreen(p[0] - nx * wide, p[1] - ny * wide)); M.push(toScreen(p[0], p[1]));
  }
  const strength = Math.min(1, b.v / 0.9) * b.fade;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const [from, alpha] of [[0, 0.1], [Math.floor(n * 0.4), 0.16], [Math.floor(n * 0.7), 0.24]]) { // brighter toward the boat
    ctx.strokeStyle = `rgba(220,232,236,${alpha * strength})`; ctx.lineWidth = Math.max(0.7, s * 0.05 * k);
    ctx.beginPath();
    for (const side of [L, R]) for (let i = from; i < n; i++) (i === from ? ctx.moveTo(...side[i]) : ctx.lineTo(...side[i]));
    ctx.stroke();
  }
  ctx.strokeStyle = `rgba(226,236,240,${0.4 * strength})`; ctx.lineWidth = Math.max(0.9, s * 0.13 * k);
  ctx.beginPath(); for (let i = Math.max(0, n - 6); i < n; i++) (i === Math.max(0, n - 6) ? ctx.moveTo(...M[i]) : ctx.lineTo(...M[i])); ctx.stroke();
}
/** A skier and the rope, following the line the boat took. */
export function drawSkier(ctx, toScreen, b, now, s, k) {
  const T = b.trail, p = T[Math.max(0, T.length - 5)];
  if (!p || b.v < 1) return;
  const sway = Math.sin(now * 1.1 + b.id) * 0.32, nx = Math.cos(b.a), ny = Math.sin(b.a), [x, y] = toScreen(p[0] + nx * sway, p[1] + ny * sway), [bx, by] = toScreen(b.x, b.y);
  ctx.strokeStyle = 'rgba(236,236,226,0.5)'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(x, y); ctx.stroke();
  ctx.fillStyle = 'rgba(236,244,248,0.5)'; ctx.beginPath(); ctx.ellipse(x - Math.cos(now * 1.1 + b.id) * s * 0.12, y, s * 0.13 * k, s * 0.08 * k, b.a, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgb(206,64,48)'; ctx.beginPath(); ctx.arc(x, y, Math.max(1, s * 0.055 * k), 0, 7); ctx.fill();
}
/** Lines in the water and rings where they go in, on a boat that has stopped to fish. */
export function drawFishing(ctx, X, Y, a, now, id, s, k) {
  ctx.save(); ctx.translate(X, Y); ctx.rotate(a); ctx.scale(s * k, s * k);
  ctx.strokeStyle = 'rgba(232,232,220,0.75)'; ctx.lineWidth = 0.022;
  for (const [y0, side] of [[-0.18, 1], [0.12, -1]]) {
    const cast = Math.sin(now * 0.5 + id * 2.1 + side) * 0.5, ex = side * (0.62 + cast * 0.12), ey = y0 + cast * 0.4;
    ctx.beginPath(); ctx.moveTo(side * 0.05, y0); ctx.lineTo(ex, ey); ctx.stroke();
    const age = (now * 0.45 + id * 0.37 + (side + 1) * 0.25) % 1;
    ctx.save(); ctx.strokeStyle = `rgba(214,228,234,${0.45 * (1 - age)})`; ctx.beginPath(); ctx.arc(ex, ey, 0.04 + age * 0.22, 0, 7); ctx.stroke(); ctx.restore();
    ctx.fillStyle = side > 0 ? 'rgb(204,72,52)' : 'rgb(232,206,120)'; ctx.beginPath(); ctx.arc(side * 0.03, y0, 0.05, 0, 7); ctx.fill();
  }
  ctx.restore();
}
/** Weeds, reeds or scum on the water: a loose patch of blotches. `look`: 'weeds' | 'scum' | 'reeds' | 'dying'. */
export function drawPatch(ctx, toScreen, p, s, look, k = 1) {
  const C = { weeds: ['rgba(58,92,40,0.62)', 'rgba(92,124,54,0.55)'], scum: ['rgba(112,150,52,0.5)', 'rgba(150,178,74,0.42)'], reeds: ['rgba(104,112,54,0.75)', 'rgba(168,160,92,0.8)'], dying: ['rgba(112,104,58,0.5)', 'rgba(142,128,76,0.4)'] }[look];
  for (let j = 0; j < 2; j++) {
    ctx.fillStyle = C[j]; ctx.beginPath();
    for (const [u, v, q] of p.blobs) { const z = q * k * (j ? 0.55 : 1), [x, y] = toScreen(p.x + u * k + j * 0.06, p.y + v * k - j * 0.05), rad = Math.max(0.5, z * s); ctx.moveTo(x + rad, y); ctx.arc(x, y, rad, 0, 6.284); }
    ctx.fill();
  }
}
/** An open-air platform on the water: planks, and either a stage or the weigh-in tent. */
export function drawBarge(ctx, X, Y, s, kind, now, lit) {
  ctx.save(); ctx.translate(X, Y); ctx.scale(s, s);
  ctx.fillStyle = 'rgba(4,10,16,0.45)'; ctx.fillRect(-1.12, -0.72, 2.4, 1.6);
  ctx.fillStyle = 'rgb(150,138,118)'; ctx.fillRect(-1.2, -0.8, 2.4, 1.6);
  ctx.strokeStyle = 'rgba(70,54,36,0.35)'; ctx.lineWidth = 0.02; for (let y = -0.7; y < 0.8; y += 0.13) { ctx.beginPath(); ctx.moveTo(-1.2, y); ctx.lineTo(1.2, y); ctx.stroke(); }
  if (kind === 'stage') {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-0.72, -0.62, 1.5, 0.8); ctx.fillStyle = 'rgb(52,54,60)'; ctx.fillRect(-0.78, -0.7, 1.5, 0.8);
    ctx.fillStyle = 'rgb(30,30,34)'; ctx.fillRect(-1.08, -0.5, 0.2, 0.5); ctx.fillRect(0.84, -0.5, 0.2, 0.5);
    ['255,96,80', '255,206,92', '110,190,255', '206,126,255'].forEach((c, i) => { const g = 0.35 + 0.35 * Math.sin(now * 1.7 + i * 1.6); ctx.fillStyle = `rgba(${c},${(lit ? 0.95 : 0.6) * (0.5 + g)})`; ctx.beginPath(); ctx.arc(-0.56 + i * 0.36, 0.02, 0.07, 0, 7); ctx.fill(); if (lit) { ctx.fillStyle = `rgba(${c},${0.16 * (0.5 + g)})`; ctx.beginPath(); ctx.arc(-0.56 + i * 0.36, 0.5, 0.6, 0, 7); ctx.fill(); } });
    [[-0.4, 'rgb(206,72,52)'], [0, 'rgb(236,226,200)'], [0.36, 'rgb(72,112,168)']].forEach(([u, c], i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(u + 0.03 * Math.sin(now * 3 + i), -0.3 + 0.03 * Math.cos(now * 2.6 + i), 0.055, 0, 7); ctx.fill(); });
  } else {
    tent(ctx, -0.45, -0.1, 0.44, 'rgb(236,236,230)', 'rgb(204,206,204)'); tent(ctx, 0.5, -0.1, 0.36, 'rgb(48,92,146)', 'rgb(34,70,116)');
    ctx.fillStyle = 'rgb(214,176,60)'; ctx.fillRect(-0.18, 0.44, 0.36, 0.16); // the scale
    for (let i = 0; i < 5; i++) { ctx.fillStyle = ['rgb(206,72,52)', 'rgb(236,226,200)', 'rgb(72,112,168)', 'rgb(90,140,80)', 'rgb(226,176,64)'][i]; ctx.beginPath(); ctx.arc(-0.8 + i * 0.4 + 0.05 * Math.sin(now * 0.8 + i * 2), 0.58 - (i % 2) * 0.12, 0.05, 0, 7); ctx.fill(); }
  }
  ctx.restore();
}
/** A canopy from above: four slopes, lit from the north-west. */
export function tent(ctx, x, y, r, light, dark) {
  ctx.fillStyle = 'rgba(0,0,0,0.32)'; ctx.fillRect(x - r + 0.07, y - r + 0.09, r * 2, r * 2);
  ctx.fillStyle = light; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.fillStyle = dark; ctx.beginPath(); ctx.moveTo(x + r, y - r); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.lineTo(x, y); ctx.fill();
}
export function buoy(ctx, X, Y, s, col, now, i) {
  const u = Math.max(1.4, s * 0.09), bob = 0.12 * Math.sin(now * 1.4 + i);
  ctx.fillStyle = 'rgba(214,228,234,0.25)'; ctx.beginPath(); ctx.arc(X, Y, u * (1.7 + bob), 0, 7); ctx.fill();
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X, Y, u, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(X - u * 0.3, Y - u * 0.35, u * 0.35, 0, 7); ctx.fill();
}
const hash = (n) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const GLOW = ['255,120,90', '255,212,110', '130,200,255', '214,150,255', '150,255,170', '255,255,240'];
/** Bursts over the water around a point, one about every 0.7 s. */
export function drawFireworks(ctx, X, Y, s, now, strength) {
  const every = 0.7, size = Math.max(26, s * 4.2);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (let i = Math.floor(now / every); i > now / every - 4; i--) {
    const age = (now - i * every) / (every * 3.4);
    if (age < 0 || age >= 1 || hash(i + 0.5) > 0.86) continue;
    const cx = X + (hash(i) - 0.5) * size * 3.2, cy = Y + (hash(i + 9) - 0.5) * size * 2.2, reach = size * (0.55 + hash(i + 3) * 0.6) * (1 - (1 - age) ** 3), c = GLOW[Math.floor(hash(i + 5) * GLOW.length)], alpha = (1 - age) ** 1.3 * strength;
    if (age < 0.25) { const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 1.2); g.addColorStop(0, `rgba(${c},${0.32 * strength * (1 - age * 4)})`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; ctx.fillRect(cx - size * 1.2, cy - size * 1.2, size * 2.4, size * 2.4); }
    ctx.strokeStyle = `rgba(${c},${alpha * 0.8})`; ctx.lineWidth = Math.max(1, size * 0.028); ctx.beginPath();
    const rays = 22;
    for (let k = 0; k < rays; k++) { const a = (k / rays) * 6.283 + hash(i + 7), far = reach * (0.8 + hash(i * 31 + k) * 0.25); ctx.moveTo(cx + Math.cos(a) * far * (0.55 + age * 0.3), cy + Math.sin(a) * far * (0.55 + age * 0.3)); ctx.lineTo(cx + Math.cos(a) * far, cy + Math.sin(a) * far); }
    ctx.stroke();
  }
  ctx.restore();
}
