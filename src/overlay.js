// Draws roads, existing lakes and town names onto a 2D canvas.
// View `v`: { mx0, my0 } = normalised-mercator coords of the canvas top-left,
// `dry()` returns a path (even-odd) of everything on screen that is not under the player's lake; roads are drawn only there.
// `s` = canvas pixels per mercator unit, `w`,`h` = canvas size, `px` = pixel ratio.
import { FONT } from './format.js';
import { data } from './data.js';

const ROAD_STYLE = [
  { w: 2.2, c: '#f4d58a' }, // motorway
  { w: 1.8, c: '#f0e0b4' }, // trunk
  { w: 1.4, c: '#e9e7df' }, // primary
  { w: 1.0, c: '#dcdad1' }, // secondary
  { w: 0.8, c: '#c6c0ae' }, // county / local, often gravel
  { w: 0.6, c: '#c2c0b8' }, // residential street
];
// real widths, metres, used once the view is close enough for them to be wider than the map lines
const ROAD_M = [24, 20, 9, 8, 7, 7];

/** "Zoom equivalent" of a view, used to decide what detail to show. */
export const zoomOf = (s) => Math.log2(s / 256);

function minPopFor(z) {
  return z < 7.5 ? 25000 : z < 8.5 ? 5000 : z < 9.5 ? 1500 : z < 10.5 ? 600 : z < 11.5 ? 200 : 0;
}
function minLakeAcresFor(z) {
  return z < 8 ? 4000 : z < 9 ? 1200 : z < 10 ? 300 : z < 11 ? 60 : 0;
}

function strokePath(ctx, xs, ys, v) {
  ctx.moveTo((xs[0] - v.mx0) * v.s, (ys[0] - v.my0) * v.s);
  for (let i = 1; i < xs.length; i++) ctx.lineTo((xs[i] - v.mx0) * v.s, (ys[i] - v.my0) * v.s);
}

export function drawOverlays(ctx, v, { site = false, photo = false, dry = null } = {}) {
  const pxPerM = v.s / (40075016.686 * Math.cos((42 * Math.PI) / 180));
  if (!data.ready) return;
  const z = zoomOf(v.s);
  const px = v.px || 1;
  const vx0 = v.mx0, vy0 = v.my0, vx1 = v.mx0 + v.w / v.s, vy1 = v.my0 + v.h / v.s;
  ctx.save();
  ctx.scale(px, px);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // existing lakes
  for (const l of data.lakes) {
    if (l.acres < (z < 8 ? 150 : z < 9 ? 40 : 0)) continue;
    for (const r of l.rings) {
      ctx.beginPath();
      strokePath(ctx, r.xs, r.ys, v);
      ctx.closePath();
      if (!photo) { ctx.fillStyle = site ? '#1b2a33' : '#24404f'; ctx.fill(); }
      ctx.strokeStyle = 'rgba(190,200,170,0.45)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  // roads: casing first, then fill, minor roads only when zoomed in
  const sets = [data.major];
  if (z >= 10) sets.push(data.minor);
  if (z >= 12 && data.local.lines.length) sets.push(data.local);
  // fewer road classes at state scale so the map stays readable
  const maxClass = z < 8.5 ? 1 : z < 9.5 ? 2 : 3;
  const grow = Math.max(0.7, Math.min(1.7, 0.4 + (z - 7) * 0.25));
  ctx.save();
  if (dry) ctx.clip(dry(), 'evenodd'); // the player's lake covers the roads it flooded
  ctx.globalAlpha = photo ? 0.4 : 1; // the photo already shows these roads: only a light tint marks them
  for (const pass of photo ? [1] : [0, 1]) {
    for (const set of sets) {
      for (const l of data.query(set, vx0, vy0, vx1, vy1)) {
        if (l.cls > maxClass && l.cls < 4) continue;
        const st = ROAD_STYLE[l.cls];
        ctx.beginPath();
        strokePath(ctx, l.xs, l.ys, v);
        if (pass === (photo ? 1 : 0) && window.__PROBE && !window.__PROBE.done) {
          // test hook: where (in device pixels) does the first vertex of the first road land?
          const p = ctx.getTransform().transformPoint(new DOMPoint((l.xs[0] - v.mx0) * v.s, (l.ys[0] - v.my0) * v.s));
          window.__PROBE.done = true;
          window.__PROBE.last = { mx: l.xs[0], my: l.ys[0], dx: p.x, dy: p.y };
        }
        const lw = Math.max(st.w * grow, ROAD_M[l.cls] * pxPerM);
        if (pass === 0) { ctx.strokeStyle = 'rgba(16,20,14,0.4)'; ctx.lineWidth = lw + 1.2; }
        else { ctx.strokeStyle = st.c; ctx.lineWidth = lw; }
        ctx.stroke();
      }
    }
  }

  ctx.restore();

  // labels (greedy, biggest first, no overlaps)
  const placed = [];
  const fits = (x, y, w, h) => {
    for (const p of placed) if (x < p[0] + p[2] && x + w > p[0] && y < p[1] + p[3] && y + h > p[1]) return false;
    placed.push([x, y, w, h]);
    return true;
  };
  const halo = (text, x, y, color) => {
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(10,16,12,0.8)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  ctx.textBaseline = 'middle';
  const minPop = minPopFor(z);
  const placeLabel = (p) => {
    const x = (p.x - v.mx0) * v.s, y = (p.y - v.my0) * v.s;
    const big = p.pop >= 20000;
    ctx.font = `${big ? 700 : 600} ${big ? 12 : 10.5}px ${FONT}`;
    const w = ctx.measureText(p.name).width;
    const flip = x + 8 + w > v.w - 4; // keep labels on screen
    if (!fits(flip ? x - 10 - w : x + 6, y - 8, w + 4, 16)) return;
    ctx.beginPath();
    ctx.arc(x, y, big ? 3 : 2.2, 0, 7);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = '#141a16';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = flip ? 'right' : 'start';
    halo(p.name, flip ? x - 8 : x + 8, y, '#fff');
    ctx.textAlign = 'start';
  };
  const visible = (o) => o.x >= vx0 && o.x <= vx1 && o.y >= vy0 && o.y <= vy1;
  const places = [];
  for (const p of data.places) {
    if (p.pop < minPop) break; // sorted by population, descending
    if (visible(p)) places.push(p);
  }
  // order: big cities, then named lakes, then smaller towns
  for (const p of places) if (p.pop >= 20000) placeLabel(p);
  const minAcres = minLakeAcresFor(z);
  ctx.font = `italic 500 10.5px ${FONT}`;
  for (const l of data.lakes) {
    if (!l.name || l.acres < minAcres || !visible(l)) continue;
    const x = (l.x - v.mx0) * v.s, y = (l.y - v.my0) * v.s;
    const w = ctx.measureText(l.name).width;
    // try the lake's middle, then nudge the label around it
    for (const [dx, dy] of [[0, 0], [0, -18], [0, 18], [0, -36], [0, 36], [w * 0.5, 0], [-w * 0.5, 0]]) {
      if (fits(x + dx - w / 2, y + dy - 8, w + 4, 16)) {
        ctx.textAlign = 'center';
        halo(l.name, x + dx, y + dy, '#bfe4ff');
        ctx.textAlign = 'start';
        break;
      }
    }
  }
  for (const p of places) if (p.pop < 20000) placeLabel(p);
  ctx.restore();
}
