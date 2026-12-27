// The mark of the game: a depth chart of a lake. On the start screen it is a sample lake; in a game it is the player's own, drawn from the
// ground under the water.
import sample from './lakemark.json';

const BANDS = ['#CDE8E6', '#9DCFD2', '#6FB3BD', '#4797A6', '#2A7C90', '#1B6076']; // shallow to deep
const LINE = [10, 36, 48];
const DEPTHS = [0, 0.14, 0.32, 0.5, 0.68, 0.85]; // share of the deepest point where each band starts

export const sampleMark = (line = 0.22) => `<svg class="chart" aria-hidden="true" viewBox="0 0 ${sample.W} ${sample.H}">${sample.out.map((d, i) => `<path d="${d}" fill="${BANDS[i]}" stroke="#0A2430" stroke-width="${line}"/>`).join('')}</svg>`;

let made = { water: null, url: '' };
/** A picture (data address) of this lake's depth chart, `size` pixels on its long side. Kept until the water changes. */
export function lakeMark(dem, lake, size = 192) {
  if (!dem || !lake?.water) return '';
  if (made.water === lake.water) return made.url;
  const { n, elev } = dem, w = lake.water;
  let x0 = n, y0 = n, x1 = -1, y1 = -1;
  for (let i = 0; i < n * n; i++) if (w[i]) { const x = i % n, y = (i / n) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return '';
  x0 -= 2; y0 -= 2; x1 += 2; y1 += 2;
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, raw = new Float32Array(cw * ch);
  const wet = (x, y) => x >= 0 && y >= 0 && x < n && y < n && w[y * n + x];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) raw[y * cw + x] = wet(x + x0, y + y0) ? Math.max(0.6, lake.level - elev[(y + y0) * n + x + x0]) : -0.6;
  const soft = raw.map((v, i) => { // rounds the 10 m steps
    const x = i % cw, y = (i / cw) | 0;
    let a = 0, c = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (x + k >= 0 && x + k < cw && y + j >= 0 && y + j < ch) { a += raw[i + j * cw + k]; c++; }
    return a / c;
  });
  const deepest = soft.reduce((a, v) => Math.max(a, v), 1), k = size / Math.max(cw, ch), W = Math.round(cw * k), H = Math.round(ch * k), band = new Int8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = Math.min(cw - 1.001, Math.max(0, x / k - 0.5)), v = Math.min(ch - 1.001, Math.max(0, y / k - 0.5)), i = u | 0, j = v | 0, f = u - i, g = v - j, q = j * cw + i;
    const d = (soft[q] * (1 - f) + soft[q + 1] * f) * (1 - g) + (soft[q + cw] * (1 - f) + soft[q + cw + 1] * f) * g;
    band[y * W + x] = d <= 0 ? -1 : DEPTHS.findLastIndex((s) => d / deepest >= s);
  }
  const c = document.createElement('canvas'), g = c.getContext('2d'), img = g.createImageData(W, H), rgb = BANDS.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  c.width = W; c.height = H;
  for (let i = 0; i < W * H; i++) {
    if (band[i] < 0) continue;
    const edge = (i % W < W - 1 && band[i + 1] >= 0 && band[i + 1] !== band[i]) || (i + W < W * H && band[i + W] >= 0 && band[i + W] !== band[i]);
    img.data.set([...(edge ? LINE : rgb[band[i]]), 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  made = { water: lake.water, url: c.toDataURL() };
  return made.url;
}
