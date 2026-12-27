// The two charts: boats on the lake over time, and what each month brought in or cost. Every one has an axis, dates and its values written on it.
import { money } from './format.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const name = (m) => MONTHS[m % 12], year = (m) => Math.floor(m / 12) + 1;
const text = (x, y, s, more = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${more}>${s}</text>`;
const minus = (s) => String(s).replace('-', '−');
/** A round step that gives about `n` lines over `span`. */
function stepFor(span, n) {
  const raw = Math.max(span / n, 1e-6), p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw * 0.999);
}

/** Acres of water per boat, month by month. `points`: [{ month, v }]. The red ground is where the lake is crowded. */
export function runChart(points, w, { limit, label }) {
  const h = 152, l = 32, r = 54, t = 12, b = 22, last = points.at(-1), first = points[0], span = Math.max(1, last.month - first.month);
  const top = Math.min(12, Math.max(limit * 1.6, Math.ceil(Math.max(...points.map((p) => p.v))))), step = stepFor(top, 4);
  const X = (m) => l + ((m - first.month) / span) * (w - l - r), Y = (v) => t + (1 - Math.min(v, top) / top) * (h - t - b);
  let s = `<rect x="${l}" y="${Y(limit)}" width="${w - l - r}" height="${Y(0) - Y(limit)}" class="crowd"/>`;
  for (let v = 0; v <= top - step * 0.4; v += step) s += `<path d="M${l} ${Y(v)}H${w - r}" class="rule"/>${text(l - 6, Y(v) + 4, +v.toFixed(1), 'text-anchor="end" class="soft"')}`;
  if (points.some((p) => p.v > top)) s += text(l - 6, Y(top) + 4, `${top}+`, 'text-anchor="end" class="soft"');
  s += `<path d="M${l} ${Y(limit)}H${w - r}" class="limit"/>${text(l + 6, Y(limit) + 15, label, 'class="limit-t"')}`;
  s += `<path d="M${points.map((p) => `${X(p.month).toFixed(1)} ${Y(p.v).toFixed(1)}`).join('L')}" class="run"/><circle cx="${X(last.month)}" cy="${Y(last.v)}" r="4.5" class="dot"/>${text(X(last.month) + 9, Y(last.v) + 7, last.v.toFixed(1), 'class="now"')}`;
  const every = [1, 2, 3, 6, 12, 24, 60].find((k) => span / k <= Math.max(2, w / 110)) || 60;
  for (let m = first.month; m <= last.month; m++) if (m % every === 0 && X(m) > l + 14 && X(m) < w - r + 8) s += text(X(m), h - 5, `${name(m)} Y${year(m)}`, 'text-anchor="middle" class="soft"');
  return `<svg class="plot" role="img" aria-label="Acres of water per boat: ${first.v.toFixed(1)} in ${name(first.month)} of year ${year(first.month)}, ${last.v.toFixed(1)} now" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
}

/** Cash kept each month: `months` are records of the history. A bar opens that month's sum. */
export function monthBars(months, w, h = 178) {
  const l = 50, r = 6, t = 16, b = 40, V = months.map((m) => m.net), hi0 = Math.max(0, ...V), lo0 = Math.min(0, ...V), step = stepFor(Math.max(hi0 - lo0, 1000), 4);
  const fine = Math.max(hi0, -lo0) < 10000; // small sums keep a decimal
  const hi = Math.ceil(hi0 / step) * step, lo = Math.floor(lo0 / step) * step, Y = (v) => t + ((hi - v) / (hi - lo || 1)) * (h - t - b), slot = (w - l - r) / Math.max(months.length, 6);
  let s = '';
  for (let v = lo; v <= hi + 1; v += step) s += `<path d="M${l} ${Y(v)}H${w - r}" class="${Math.abs(v) < 1 ? 'zero' : 'rule'}"/>${text(l - 5, Y(v) + 4, minus(Math.abs(v) < 1 ? '0' : money(v)), 'text-anchor="end" class="soft"')}`;
  months.forEach((m, i) => {
    const x = l + i * slot + 3, bw = Math.min(slot - 6, 64), v = m.net, y = v > 0 ? Y(v) : Y(0), bh = Math.max(1, Math.abs(Y(v) - Y(0))), mid = x + bw / 2, big = Math.abs(v) >= 999500;
    s += `<g data-why="month:${m.month}:net" class="tapbar"><rect x="${x.toFixed(1)}" y="${t}" width="${bw.toFixed(1)}" height="${h - t}" fill="transparent"/><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" class="${v < 0 ? 'down' : i === months.length - 1 ? 'last' : 'plus'}"/>` +
      `${text(mid, v > 0 ? y - 4 : y + bh + 12, minus(big ? `${(v / 1e6).toFixed(1)}M` : fine ? (v / 1000).toFixed(1) : Math.round(v / 1000)), 'text-anchor="middle" class="val-t"')}${text(mid, h - 22, name(m.month), 'text-anchor="middle"')}</g>`;
    if (i === 0 || m.month % 12 === 0) s += text(x, h - 6, `Year ${year(m.month)}`, 'class="soft"');
  });
  return `<svg class="plot" role="img" aria-label="Cash kept each month, ${months.length} months, last ${minus(money(V.at(-1)))}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
}
