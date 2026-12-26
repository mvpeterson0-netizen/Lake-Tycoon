// Site view: 4 km square of real terrain, a draggable dam, live lake stats.
import { buildDem } from './terrain.js';
import { placeDam, moveEndpoint, computeLake, damCells } from './flood.js';
import { M_PER_FT, MAX_DAM_HEIGHT_FT } from './constants.js';

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0) =>
  v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const money = (v) => (v >= 1e6 ? `$${fmt(v / 1e6, 2)}M` : `$${fmt(Math.round(v / 1000))}k`);

let dem = null;
let dam = null;
let baseImg = null;
let wallMask = [];
const canvas = $('terrain');
const ctx = canvas.getContext('2d');
const svg = $('overlay');
const slider = $('height');
slider.max = MAX_DAM_HEIGHT_FT;

function drawBase() {
  const { n, elev, min, max } = dem;
  const img = ctx.createImageData(n, n);
  const range = Math.max(10, max - min);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const l = elev[y * n + Math.max(x - 1, 0)];
      const r = elev[y * n + Math.min(x + 1, n - 1)];
      const u = elev[Math.max(y - 1, 0) * n + x];
      const d = elev[Math.min(y + 1, n - 1) * n + x];
      const dzdx = ((r - l) / 20) * 3;
      const dzdy = ((d - u) / 20) * 3;
      const k = Math.max(0.5, Math.min(1.4, 0.95 + (-0.7 * dzdx - 0.7 * dzdy) * 0.5));
      const t = (elev[i] - min) / range; // 0 low .. 1 high
      img.data[i * 4] = Math.min(255, (70 + t * 150) * k);
      img.data[i * 4 + 1] = Math.min(255, (130 + t * 60 - t * t * 40) * k);
      img.data[i * 4 + 2] = Math.min(255, (80 + t * 40) * k);
      img.data[i * 4 + 3] = 255;
    }
  }
  baseImg = img;
}

function render() {
  const heightFt = +slider.value;
  $('height-val').textContent = `${heightFt} ft`;
  const lake = computeLake(dem, dam, heightFt * M_PER_FT);
  const { n } = dem;
  const out = new ImageData(new Uint8ClampedArray(baseImg.data), n, n);
  const d = out.data;
  for (let i = 0; i < n * n; i++) {
    if (lake.water[i]) {
      const depth = Math.min(1, (lake.level - dem.elev[i]) / 12);
      const a = 0.6 + 0.3 * depth;
      d[i * 4] = d[i * 4] * (1 - a) + 25 * a;
      d[i * 4 + 1] = d[i * 4 + 1] * (1 - a) + (110 - 40 * depth) * a;
      d[i * 4 + 2] = d[i * 4 + 2] * (1 - a) + (200 - 40 * depth) * a;
    }
  }
  for (const i of wallMask) {
    d[i * 4] = 120;
    d[i * 4 + 1] = 80;
    d[i * 4 + 2] = 50;
  }
  ctx.putImageData(out, 0, 0);

  $('warn').textContent = {
    dry: 'No lake yet. Raise the dam, or move it into a valley.',
    edge: 'The lake would be bigger than this 4 km site (or water escapes at the edge). Lower the dam or move it.',
    leak: 'Water spills around the end of the dam. Lengthen the dam or lower it.',
    ok: '',
  }[lake.status];

  const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  $('stats').innerHTML = [
    stat('Lake', `${fmt(lake.acres, 1)} acres`),
    stat('Shoreline', `${fmt(lake.shorelineMiles, 1)} mi`),
    stat('Deepest', `${fmt(lake.maxDepthM / M_PER_FT)} ft`),
    stat('Water held', `${fmt(lake.volumeAcreFt)} acre-ft`),
    stat('Dam', `${fmt(lake.damLengthM / M_PER_FT)} ft long`),
    stat('Est. cost', heightFt ? money(lake.cost) : '$0'),
  ].join('');
  drawOverlay();
  window.__lake = lake; // handy for tests/debugging
}

function drawOverlay() {
  const { a, b } = dam;
  const h = (end, p) =>
    `<circle class="handle" data-end="${end}" cx="${p.x}" cy="${p.y}" r="5" fill="#fff" fill-opacity=".9" stroke="#7a4f2a" stroke-width="2"/>`;
  svg.innerHTML = `${h('a', a)}${h('b', b)}
    <text x="8" y="392" fill="#fff" fill-opacity=".85" font-size="11">N ↑ · 4 km square</text>`;
}

function toCell(ev) {
  const r = svg.getBoundingClientRect();
  return {
    x: ((ev.clientX - r.left) / r.width) * dem.n,
    y: ((ev.clientY - r.top) / r.height) * dem.n,
  };
}

let dragging = null;
svg.addEventListener('pointerdown', (ev) => {
  if (!dem) return;
  const p = toCell(ev);
  const hit = (e) => Math.hypot(dam[e].x - p.x, dam[e].y - p.y) < 16;
  if (hit('a')) dragging = 'a';
  else if (hit('b')) dragging = 'b';
  if (dragging) {
    svg.setPointerCapture(ev.pointerId);
  } else {
    dam = placeDam(dem, Math.round(p.x), Math.round(p.y));
    wallMask = damCells(dem, dam);
    render();
  }
});
svg.addEventListener('pointermove', (ev) => {
  if (!dragging) return;
  const p = toCell(ev);
  const clamp = (v) => Math.max(1, Math.min(dem.n - 2, v));
  dam = moveEndpoint(dam, dragging, clamp(p.x), clamp(p.y));
  wallMask = damCells(dem, dam);
  render();
});
const stop = () => {
  dragging = null;
};
svg.addEventListener('pointerup', stop);
svg.addEventListener('pointercancel', stop);
slider.addEventListener('input', () => dem && render());

export async function openSite(lat, lon) {
  $('site-title').textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  $('loading').style.display = 'grid';
  $('loading').textContent = 'Loading terrain…';
  dem = null;
  svg.innerHTML = '';
  try {
    dem = await buildDem(lat, lon, (f) => {
      $('loading').textContent = `Loading terrain… ${Math.round(f * 100)}%`;
    });
  } catch (e) {
    $('loading').textContent =
      'Could not load elevation data. Check your connection, go back and try again.';
    return;
  }
  canvas.width = canvas.height = dem.n;
  drawBase();
  dam = placeDam(dem, dem.n / 2, dem.n / 2);
  wallMask = damCells(dem, dam);
  slider.value = 10;
  $('loading').style.display = 'none';
  render();
}
