// The marina and the restaurant while they are being built: the yard is stripped, the building goes from foundation to roof and the
// pier or deck grows out from the bank. The finished pictures come from marina-art.js.
import { drawMarina, drawRestaurant, inFrame, room } from './marina-art.js';
import { yardWorks, shellWorks } from './worksart.js';
import { polyPath } from './art.js';

/** How far out over the water the pier reaches so far, in cells. `from`: the length already in use when an old pier is made longer. */
export const reachOf = (len, share, from = 0) => from + (len - from) * Math.max(0, Math.min(1, from ? share : (share - 0.12) / 0.7));

/** `kind` 'marina' | 'rest'; `opts` go to the finished picture; `from`: see reachOf. */
export function drawShoreWorks(ctx, toScreen, l, p, s, kind, share, opts, from = 0) {
  const done = (c) => (kind === 'rest' ? drawRestaurant(c, toScreen, l, p, s, { ...opts, closed: true }) : drawMarina(c, toScreen, l, p, s, opts));
  const [x, y] = toScreen(p.x, p.y), ang = Math.atan2(-p.dx, p.dy);
  const over = (v0, v1, fn) => { // only what lies between these distances from the bank
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.beginPath(); ctx.rect(-6 * s, v0 * s, 12 * s, (v1 - v0) * s); ctx.rotate(-ang); ctx.translate(-x, -y); ctx.clip(); fn(); ctx.restore();
  };
  const out = kind === 'rest' ? 2.6 : p.len, reach = reachOf(out, share, from);
  if (from) { over(-20, reach, () => done(ctx)); return; }
  if (reach > 0.05) over(-0.25, reach, () => done(ctx));
  if (share > 0.75) { ctx.save(); polyPath(ctx, toScreen, l.poly); ctx.clip(); done(ctx); ctx.restore(); }
  yardWorks(ctx, toScreen, l, s, share);
  if (kind === 'marina' && !opts.first) return;
  const g = room(l, p), w = g.right - g.left;
  ctx.save(); polyPath(ctx, toScreen, l.poly); ctx.clip();
  inFrame(ctx, toScreen, p, s, () => {
    if (kind === 'marina') { const wide = w > 1.9; shellWorks(ctx, ang, g.left + (wide ? 0.85 : 0.1), g.top + 1.75, w - (wide ? 0.95 : 0.2), 1.35, [112, 128, 138], share); } else {
      const bw = Math.min(2.3, w - 0.3); shellWorks(ctx, ang, -bw / 2 + (g.left + g.right) / 2, Math.max(g.top + 1.85, g.bottom - 2.15), bw, 1.15, [96, 78, 66], share);
    }
  });
  ctx.restore();
}
