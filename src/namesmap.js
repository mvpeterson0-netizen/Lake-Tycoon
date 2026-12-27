// The lake's name on its water and the main road's name along the road.
import { game } from './plan.js';
import { waterDistance } from './network.js';

let spot = { water: null };
/** The middle of the widest water, and how far it is from shore, in cells. */
function widest(water, n) {
  if (spot.water === water) return spot;
  const land = new Uint8Array(n * n);
  for (let i = 0; i < land.length; i++) land[i] = water[i] ? 0 : 1;
  const d = waterDistance(land, n);
  let at = 0;
  for (let i = 0; i < d.length; i++) if (water[i] && d[i] < 1e6 && d[i] > d[at]) at = i;
  spot = { water, x: at % n, y: Math.floor(at / n), r: d[at] };
  return spot;
}
export function drawNames(ctx, toScreen, s) {
  if (game.phase !== 'sell' || !game.net?.water) return;
  const { lake, road } = game.names;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  if (lake) {
    const w = widest(game.net.water, game.dem.n), [x, y] = toScreen(w.x, w.y);
    ctx.font = 'italic 600 13px Georgia, "Times New Roman", serif';
    if (ctx.measureText(lake).width < Math.max(4 * w.r * s, 60)) {
      ctx.strokeStyle = 'rgba(6,18,28,0.6)'; ctx.lineWidth = 3; ctx.strokeText(lake, x, y);
      ctx.fillStyle = '#cfe6f2'; ctx.fillText(lake, x, y);
    }
  }
  if (road && s >= 3.5) {
    ctx.font = '600 9px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const tw = ctx.measureText(road).width, put = [];
    for (const g of game.segs) {
      if (!g.active || g.pts.length < 2) continue;
      const pts = g.pts.map((p) => toScreen(p[0], p[1]));
      let best = null; // the straightest stretch the words fit on
      for (let a = 0, b = 1; a < pts.length; a++) {
        while (b < pts.length && Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]) < tw) b++;
        if (b >= pts.length) break;
        const [ax, ay] = pts[a], ex = pts[b][0] - ax, ey = pts[b][1] - ay, len = Math.hypot(ex, ey);
        let off = 0;
        for (let i = a + 1; i < b; i++) off = Math.max(off, Math.abs((pts[i][0] - ax) * ey - (pts[i][1] - ay) * ex) / len);
        if (off < 5 && (!best || off < best.off)) best = { off, dx: ex, dy: ey, x: ax + ex / 2, y: ay + ey / 2 };
      }
      if (!best || put.some((q) => Math.hypot(q[0] - best.x, q[1] - best.y) < tw * 2.5)) continue;
      const { dx, dy, x, y } = best;
      put.push([x, y]);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan(dy / (dx || 1e-6)));
      ctx.strokeStyle = 'rgba(10,14,12,0.75)'; ctx.lineWidth = 2.6; ctx.strokeText(road, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillText(road, 0, 0);
      ctx.restore();
    }
  }
  ctx.textAlign = 'start';
}
