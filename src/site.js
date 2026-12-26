// Site view: real terrain around a chosen spot, a draggable dam, live lake stats.
// The surveyed square is not a hard limit: it grows (more terrain is fetched) when the
// lake or the player's panning reaches its edge, up to SITE_MAX_M for now.
import { buildDem, SITE_SIZE_M, SITE_STEP_M, SITE_MAX_M } from './terrain.js';
import { placeDam, moveEndpoint, computeLake, damCells, damBaseElevation } from './flood.js';
import { M_PER_FT, MAX_DAM_HEIGHT_FT, M_PER_MILE, FREEBOARD_M } from './constants.js';
import { loadData, data, loadLocalRoads } from './data.js';
import { drawOverlays } from './overlay.js';
import {
  missingFor, linkHandles, dragHandle, removeVia, restoreSuggested,
  game, applyPrices, syncServices, prepRoads, checkFlood, layoutPlat, buy, buildTo, setLotPrice, setPriceFactor, pick, toggleItem, drawPlat, readyCount,
  budgetDam, budgetLots, lotStats, sellStats, pickCard, presetChips, frontageLabel, usd, money, resetGame,
  LOT_MIN_FT, LOT_MAX_FT,
  layTo, layAll, plantBuy, rateSet, offerAct, requestsHtml, utilsHtml, reportHtml, reportToast, clockText,
} from './plan.js';
import { advance } from './sim.js';
import { apply as applySave, unrle } from './save.js';
import { DAYS_PER_YEAR, REAL_SECONDS_PER_YEAR } from './constants.js';

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0) =>
  v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const paint = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
const EARTH_C = 40075016.686;
/** County/local road tiles for the surveyed square plus 3 km around it. Failure is not fatal (the game still works). */
function loadLocalFor(lat, lon, sizeM) {
  const half = sizeM / 2 + 3000;
  const dLat = half / 111320, dLon = half / (111320 * Math.cos((lat * Math.PI) / 180));
  return loadLocalRoads(lon - dLon, lat - dLat, lon + dLon, lat + dLat).catch(() => null);
}

const stage = $('stage');
const canvas = $('view');
const ctx = canvas.getContext('2d');
const slider = $('height');

// The dam height limit comes from the terrain (relief above the dam's base), not a fixed number.
// The slider is non-linear so low dams stay easy to set precisely on a phone.
const SLIDER_STEPS = 1000;
slider.min = 0; slider.max = SLIDER_STEPS; slider.step = 1;
let maxFt = 60; // set from the terrain whenever the dam moves
let curFt = 10;
const ftOf = (v) => Math.round(maxFt * (v / SLIDER_STEPS) ** 2);
const posOf = (ft) => Math.round(SLIDER_STEPS * Math.sqrt(Math.min(1, ft / maxFt)));
function updateMaxFt() {
  const base = damBaseElevation(dem, dam);
  const relief = (dem.max - base) / M_PER_FT;
  const next = Math.max(30, Math.min(MAX_DAM_HEIGHT_FT, Math.ceil(relief / 10) * 10));
  if (next !== maxFt) maxFt = next;
  curFt = Math.min(curFt, maxFt);
  slider.value = posOf(curFt);
  $('height-max').textContent = `(up to ${maxFt} ft here)`;
}

let dem = null;
let dam = null;
let baseImg = null;
let terr = null; // offscreen n x n canvas: terrain + water
let wallMask = [];
let lake = null;
let view = { x: 0, y: 0, s: 1 }; // x,y = cell under the canvas centre; s = CSS px per cell
let box = { w: 300, h: 300, px: 1 };
let busy = false;
const NO_DAM_MSG = 'This spot is on an existing lake. Tap the land, or a stream above or below the lake, to place a dam.';

// ---------- terrain painting ----------
function drawBase() {
  const { n, elev, min, max } = dem;
  const img = new ImageData(n, n);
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
      const t = Math.min(1, Math.max(0, (elev[i] - min) / range));
      img.data[i * 4] = Math.min(255, (70 + t * 150) * k);
      img.data[i * 4 + 1] = Math.min(255, (130 + t * 60 - t * t * 40) * k);
      img.data[i * 4 + 2] = Math.min(255, (80 + t * 40) * k);
      img.data[i * 4 + 3] = 255;
    }
  }
  baseImg = img;
  terr = document.createElement('canvas');
  terr.width = terr.height = n;
}

function paintTerrain() {
  const { n } = dem;
  const out = new ImageData(new Uint8ClampedArray(baseImg.data), n, n);
  const d = out.data;
  const w = lake.water;
  for (let i = 0; i < n * n; i++) {
    if (!w[i]) continue;
    const depth = Math.min(1, (lake.level - dem.elev[i]) / 12);
    const a = 0.6 + 0.3 * depth;
    d[i * 4] = d[i * 4] * (1 - a) + 25 * a;
    d[i * 4 + 1] = d[i * 4 + 1] * (1 - a) + (110 - 40 * depth) * a;
    d[i * 4 + 2] = d[i * 4 + 2] * (1 - a) + (200 - 40 * depth) * a;
  }
  if (lake.spill) {
    // water that would escape around the dam: shown in warning orange, not counted as a lake
    for (let i = 0; i < n * n; i++) {
      if (!lake.spill[i]) continue;
      d[i * 4] = d[i * 4] * 0.35 + 255 * 0.65;
      d[i * 4 + 1] = d[i * 4 + 1] * 0.35 + 140 * 0.65;
      d[i * 4 + 2] = d[i * 4 + 2] * 0.35 + 40 * 0.65;
    }
  }
  for (const i of wallMask) {
    d[i * 4] = 120; d[i * 4 + 1] = 80; d[i * 4 + 2] = 50;
  }
  terr.getContext('2d').putImageData(out, 0, 0);
}

// ---------- view ----------
const minScale = () => Math.min(box.w, box.h) / (dem.n * 1.15);
const maxScale = () => 10;
const toScreen = (cx, cy) => [box.w / 2 + (cx - view.x) * view.s, box.h / 2 + (cy - view.y) * view.s];
const toCell = (sx, sy) => [view.x + (sx - box.w / 2) / view.s, view.y + (sy - box.h / 2) / view.s];

function clampView() {
  view.s = Math.min(maxScale(), Math.max(minScale(), view.s));
  view.x = Math.min(dem.n, Math.max(0, view.x));
  view.y = Math.min(dem.n, Math.max(0, view.y));
}

function zoomAt(sx, sy, factor) {
  const [cx, cy] = toCell(sx, sy);
  view.s = Math.min(maxScale(), Math.max(minScale(), view.s * factor));
  view.x = cx - (sx - box.w / 2) / view.s;
  view.y = cy - (sy - box.h / 2) / view.s;
  clampView();
  draw();
}

function fitView(cx, cy, widthCells = 420) {
  view = { x: cx, y: cy, s: Math.min(box.w, box.h) / widthCells };
  clampView();
}

function syncSize() {
  const r = stage.getBoundingClientRect();
  const px = window.devicePixelRatio || 1;
  box = { w: Math.max(100, r.width), h: Math.max(100, r.height), px };
  canvas.width = Math.round(box.w * px);
  canvas.height = Math.round(box.h * px);
  if (dem) draw();
}
new ResizeObserver(syncSize).observe(stage);

/** Keep the selection card off the road dots: it sits at the top, or the bottom if that covers fewer dots.
 *  It stays put while a thumb is dragging. */
function placePick() {
  const el = $('pick');
  if (game.dragging || el.classList.contains('hidden')) return;
  if (game.phase !== 'lots' || game.sel?.type !== 'link') { el.classList.remove('low'); return; }
  const hs = linkHandles(game.links[game.sel.id]).map((h) => toScreen(h.pt[0], h.pt[1]));
  const ch = el.offsetHeight + 14, H = canvas.clientHeight;
  const top = hs.filter(([, y]) => y < ch + 14).length, bottom = hs.filter(([, y]) => y > H - ch - 14).length;
  el.classList.toggle('low', top > bottom);
}
function draw() {
  if (!dem || !terr) return;
  placePick();
  const { w, h, px } = box;
  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.fillStyle = '#0e2029';
  ctx.fillRect(0, 0, w, h);
  const [ox, oy] = toScreen(0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(terr, ox, oy, dem.n * view.s, dem.n * view.s);
  // edge of the surveyed area
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(ox, oy, dem.n * view.s, dem.n * view.s);
  ctx.setLineDash([]);

  // roads, existing lakes and town names for this spot
  const mercPerCell = dem.cell / (EARTH_C * Math.cos((dem.lat * Math.PI) / 180));
  const [cx0, cy0] = toCell(0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0); // drawOverlays applies the pixel ratio itself
  drawOverlays(ctx, {
    mx0: dem.mercX0 + cx0 * mercPerCell,
    my0: dem.mercY0 + cy0 * mercPerCell,
    s: view.s / mercPerCell, w, h, px,
  }, { lakeFill: 'rgba(90,150,210,0.45)' }); // existing lakes: lighter than the player's water
  ctx.setTransform(px, 0, 0, px, 0, 0);

  drawPlat(ctx, toScreen, view.s);
  if (dam) {
    const [ax, ay] = toScreen(dam.a.x, dam.a.y);
    const [bx, by] = toScreen(dam.b.x, dam.b.y);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.strokeStyle = '#7a4f2a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    if (game.phase === 'dam') for (const [x, y] of [[ax, ay], [bx, by]]) {
      ctx.beginPath(); ctx.arc(x, y, 9, 0, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill();
      ctx.strokeStyle = '#7a4f2a'; ctx.lineWidth = 2.5; ctx.stroke();
    }
  }
  // scale bar
  const metres = [100, 200, 500, 1000, 2000, 5000].find((m) => (m / dem.cell) * view.s > 60) || 5000;
  const len = (metres / dem.cell) * view.s;
  ctx.fillStyle = 'rgba(14,32,41,0.7)';
  ctx.fillRect(8, h - 30, len + 16 + 52, 22);
  ctx.fillStyle = '#fff';
  ctx.fillRect(16, h - 15, len, 2);
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(metres >= 1000 ? `${metres / 1000} km` : `${metres} m`, 16 + len + 8, h - 19);
  window.__site = { dem, view, redraw: draw, toScreen }; // test hook
}

// ---------- simulation + stats ----------
function render() {
  updateMaxFt();
  const heightFt = curFt;
  $('height-val').textContent = `${heightFt} ft`;
  lake = computeLake(dem, dam, heightFt * M_PER_FT);
  checkFlood(dem, lake);
  paintTerrain();
  const atMax = dem.size >= SITE_MAX_M;
  $('warn').textContent = {
    dry: 'No lake yet. Raise the dam, or move it into a valley.',
    edge: atMax
      ? 'The lake runs past the largest area I can survey right now. Lower the dam or move it.'
      : 'The lake reaches the edge of the surveyed land. Surveying more…',
    leak: `Water would spill around the end of the dam and run downhill (about ${fmt(lake.spillAcres)} acres, shown in orange). That is not a lake. Make the dam longer or lower it.`,
    ok: '',
  }[lake.status];
  const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const noLake = lake.status === 'leak';
  $('stats').innerHTML = [
    stat('Lake', noLake ? 'No lake' : `${fmt(lake.acres, 1)} acres`),
    stat('Shoreline', noLake ? '–' : `${fmt(lake.shorelineMiles, 1)} mi`),
    stat('Deepest', noLake ? '–' : `${fmt(lake.maxDepthM / M_PER_FT)} ft`),
    stat('Water held', noLake ? '–' : `${fmt(lake.volumeAcreFt)} acre-ft`),
    stat('Dam', `${fmt(lake.damLengthM / M_PER_FT)} ft long`),
    stat('Est. cost', heightFt ? money(lake.cost) : '$0'),
  ].join('');
  $('survey').textContent = `Surveyed land: ${fmt(dem.size / M_PER_MILE, 1)} mi square`;
  const b = budgetDam(lake);
  $('budget').innerHTML = heightFt && lake.status !== 'dry' && lake.status !== 'leak' ? b.html : '';
  $('to-lots').disabled = !(lake.status === 'ok' && lake.acres >= 5 && b.left >= 0);
  updateHud();
  window.__lake = lake; // handy for tests/debugging
  window.__site = { dem, view, redraw: draw };
  draw();
}

function renderNoDam(msg) {
  dam = null;
  lake = null;
  wallMask = [];
  terr.getContext('2d').putImageData(baseImg, 0, 0);
  $('warn').textContent = msg;
  $('height-val').textContent = '';
  $('height-max').textContent = '';
  $('stats').innerHTML = '';
  $('budget').innerHTML = '';
  $('to-lots').disabled = true;
  updateHud();
  $('survey').textContent = `Surveyed land: ${fmt(dem.size / M_PER_MILE, 1)} mi square`;
  window.__lake = { status: 'nodam' };
  window.__site = { dem, view, redraw: draw };
  draw();
}

function setBusy(msg) {
  busy = !!msg;
  $('loading').style.display = msg ? 'grid' : 'none';
  if (msg) $('loading').textContent = msg;
}

/** Place a wall across the valley long enough for the current dam height ("auto" until the player drags an end). */
function fitDam(cx, cy) {
  const reach = curFt * M_PER_FT + FREEBOARD_M + 1.5;
  const d = placeDam(dem, cx, cy, Math.max(4, reach), 150);
  d.auto = true;
  wallMask = damCells(dem, d);
  return d;
}

async function newDam(cx, cy) {
  setBusy('Analysing terrain…');
  await paint();
  dam = fitDam(cx, cy); // the first call also builds the drainage model
  setBusy(null);
  render();
}

function attachGeo(d) {
  const latToMy = (lat) => {
    const s = Math.sin((lat * Math.PI) / 180);
    return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  };
  d.mercX0 = (d.lon0 + 180) / 360;
  d.mercY0 = latToMy(d.lat0);
}

/** Mark cells covered by existing lakes (from the map data) as no-build / not the player's water. */
function applyLakeMask(d) {
  d.noBuild = null;
  if (!data.ready) return;
  const mercPerCell = d.cell / (EARTH_C * Math.cos((d.lat * Math.PI) / 180));
  const c = document.createElement('canvas');
  c.width = c.height = d.n;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000';
  const lim = d.n * mercPerCell;
  let any = false;
  for (const l of data.lakes) {
    if (Math.abs(l.x - d.mercX0 - lim / 2) > lim || Math.abs(l.y - d.mercY0 - lim / 2) > lim) continue;
    for (const r of l.rings) {
      g.beginPath();
      for (let i = 0; i < r.xs.length; i++) {
        const x = (r.xs[i] - d.mercX0) / mercPerCell, y = (r.ys[i] - d.mercY0) / mercPerCell;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
      g.fill();
      any = true;
    }
  }
  if (!any) return;
  const px = g.getImageData(0, 0, d.n, d.n).data;
  const mask = new Uint8Array(d.n * d.n);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > 127 ? 1 : 0;
  d.noBuild = mask;
}
const inExistingLake = (cx, cy) => {
  const x = Math.round(cx), y = Math.round(cy);
  return !!dem.noBuild && x >= 0 && y >= 0 && x < dem.n && y < dem.n && dem.noBuild[y * dem.n + x] === 1;
};
let noticeTimer = 0;
function notice(msg) {
  $('warn').textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (dam ? render() : renderNoDam(NO_DAM_MSG)), 3500);
}

/** Fetch more terrain around the same centre and keep everything where it is. */
async function grow() {
  if (busy || !dem || dem.size >= SITE_MAX_M || game.phase !== 'dam') return;
  setBusy('Surveying more land…');
  await paint();
  try {
    await loadLocalFor(dem.lat, dem.lon, Math.min(SITE_MAX_M, dem.size + SITE_STEP_M));
    const bigger = await buildDem(dem.lat, dem.lon, Math.min(SITE_MAX_M, dem.size + SITE_STEP_M), (f) => {
      $('loading').textContent = `Surveying more land… ${Math.round(f * 100)}%`;
    });
    attachGeo(bigger);
    applyLakeMask(bigger);
    prepRoads(bigger);
    const off = (bigger.n - dem.n) / 2;
    if (dam) dam = { a: { x: dam.a.x + off, y: dam.a.y + off }, b: { x: dam.b.x + off, y: dam.b.y + off }, n: dam.n, auto: dam.auto };
    view.x += off;
    view.y += off;
    dem = bigger;
    drawBase();
    setBusy(null);
    if (dam) {
      wallMask = damCells(dem, dam);
      render();
      if (lake.status === 'edge') growSoon();
    } else {
      renderNoDam(NO_DAM_MSG);
    }
  } catch (e) {
    setBusy(null);
    $('warn').textContent = 'Could not load more terrain. Check your connection and try again.';
  }
}
const growSoon = () => setTimeout(grow, 50);

function viewExceedsSurvey() {
  const [x0, y0] = toCell(0, 0);
  const [x1, y1] = toCell(box.w, box.h);
  return x0 < -2 || y0 < -2 || x1 > dem.n + 2 || y1 > dem.n + 2;
}

// ---------- input ----------
const pointers = new Map();
let gesture = null; // { kind: 'handle', end } | { kind: 'pan', moved } | { kind: 'pinch', d, mx, my }
const local = (ev) => {
  const r = canvas.getBoundingClientRect();
  return [ev.clientX - r.left, ev.clientY - r.top];
};

canvas.addEventListener('pointerdown', (ev) => {
  if (!dem || busy) return;
  canvas.setPointerCapture(ev.pointerId);
  const [sx, sy] = local(ev);
  pointers.set(ev.pointerId, { sx, sy, x0: sx, y0: sy });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    gesture = {
      kind: 'pinch', d: Math.hypot(a.sx - b.sx, a.sy - b.sy),
      mx: (a.sx + b.sx) / 2, my: (a.sy + b.sy) / 2,
    };
    return;
  }
  gesture = { kind: 'pan', moved: false };
  if (game.phase === 'lots' && game.sel?.type === 'link') {
    const link = game.links[game.sel.id];
    let bestH = null, bd = 26;
    for (const h of linkHandles(link)) {
      const [hx, hy] = toScreen(h.pt[0], h.pt[1]);
      const d = Math.hypot(hx - sx, hy - sy) - (h.kind === 'ghost' ? 4 : 0); // real handles win over ghosts
      if (d < bd) { bd = d; bestH = h; }
    }
    if (bestH) { gesture = { kind: 'lhandle', h: { ...bestH }, link, moved: false }; game.editWhy = ''; return; }
  }
  for (const end of dam && game.phase === 'dam' ? ['a', 'b'] : []) {
    const [hx, hy] = toScreen(dam[end].x, dam[end].y);
    if (Math.hypot(hx - sx, hy - sy) < 24) gesture = { kind: 'handle', end };
  }
});

canvas.addEventListener('pointermove', (ev) => {
  const p = pointers.get(ev.pointerId);
  if (!p || !gesture) return;
  const [sx, sy] = local(ev);
  const dx = sx - p.sx, dy = sy - p.sy;
  p.sx = sx;
  p.sy = sy;
  if (gesture.kind === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.sx - b.sx, a.sy - b.sy);
    const mx = (a.sx + b.sx) / 2, my = (a.sy + b.sy) / 2;
    view.x -= (mx - gesture.mx) / view.s;
    view.y -= (my - gesture.my) / view.s;
    zoomAt(mx, my, d / gesture.d);
    Object.assign(gesture, { d, mx, my });
  } else if (gesture.kind === 'lhandle') {
    if (Math.hypot(sx - p.x0, sy - p.y0) > 6) gesture.moved = true;
    if (!gesture.moved) return;
    game.dragging = { low: sy < canvas.clientHeight / 2 };
    const [cx, cy] = toCell(sx, sy);
    const r = dragHandle(gesture.link, gesture.h, cx, cy);
    game.editWhy = r.ok ? '' : r.why;
    panelSoon();
  } else if (gesture.kind === 'handle') {
    const [cx, cy] = toCell(sx, sy);
    const c = (v) => Math.max(1, Math.min(dem.n - 2, v));
    if (inExistingLake(cx, cy)) return; // the dam cannot be built on an existing lake
    dam = moveEndpoint(dam, gesture.end, c(cx), c(cy));
    wallMask = damCells(dem, dam);
    render();
  } else if (gesture.kind === 'pan') {
    if (Math.hypot(sx - p.x0, sy - p.y0) > 8) gesture.moved = true;
    if (gesture.moved) {
      view.x -= dx / view.s;
      view.y -= dy / view.s;
      clampView();
      draw();
    }
  }
});

function endPointer(ev) {
  const p = pointers.get(ev.pointerId);
  pointers.delete(ev.pointerId);
  if (!p || !gesture) return;
  const g = gesture;
  if (pointers.size > 0) {
    gesture = g.kind === 'pinch' ? { kind: 'pan', moved: true } : g;
    return;
  }
  gesture = null;
  if (g.kind === 'lhandle') game.dragging = null;
  if (ev.type === 'pointercancel') { if (g.kind === 'lhandle') refreshPanel(); return; }
  if (g.kind === 'lhandle') {
    if (!g.moved && g.h.kind === 'via') removeVia(g.link, g.h.i); // a tap on a bend point removes it
    game.editWhy = '';
    game.dragging = null;
    refreshPanel();
    return;
  }
  if (g.kind === 'pan' && !g.moved && game.phase !== 'dam') {
    const [cx, cy] = toCell(p.sx, p.sy);
    game.sel = pick(cx, cy, Math.max(0.9, 14 / view.s)); // about 14 px touch tolerance
    refreshPanel();
  } else if (g.kind === 'pan' && !g.moved) {
    const [cx, cy] = toCell(p.sx, p.sy);
    if (inExistingLake(cx, cy)) {
      notice('That is an existing lake. Tap the land or a stream above it to place a dam.');
      return;
    }
    newDam(Math.round(cx), Math.round(cy)).then(() => lake.status === 'edge' && growSoon());
  } else if (g.kind === 'handle') {
    if (lake.status === 'edge') growSoon();
  } else if (game.phase === 'dam' && viewExceedsSurvey()) {
    growSoon();
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (ev) => {
  if (!dem) return;
  ev.preventDefault();
  const [sx, sy] = local(ev);
  zoomAt(sx, sy, Math.exp(-ev.deltaY * 0.0015));
  clearTimeout(canvas._wt);
  canvas._wt = setTimeout(() => game.phase === 'dam' && viewExceedsSurvey() && growSoon(), 300);
}, { passive: false });

function applyHeight(ft) {
  if (!dem || busy || !dam || game.phase !== 'dam') return;
  curFt = ft;
  if (dam.auto) dam = fitDam((dam.a.x + dam.b.x) / 2, (dam.a.y + dam.b.y) / 2);
  render();
}
slider.addEventListener('input', () => applyHeight(ftOf(+slider.value)));
slider.addEventListener('change', () => dem && !busy && lake && lake.status === 'edge' && growSoon());
window.__setHeight = (ft) => { applyHeight(ft); if (lake?.status === 'edge') growSoon(); }; // test hook
$('zin').addEventListener('click', () => dem && zoomAt(box.w / 2, box.h / 2, 1.6));
$('zout').addEventListener('click', () => {
  if (!dem) return;
  zoomAt(box.w / 2, box.h / 2, 1 / 1.6);
  if (game.phase === 'dam' && viewExceedsSurvey()) growSoon();
});
$('grow').addEventListener('click', () => grow());

// ---------- phases: dam -> lots -> sell ----------
function updateHud() {
  $('cash').textContent = game.phase === 'sell' ? `Cash ${usd(game.cash)}` : `Grant ${money(game.grant)}`;
  $('clock').classList.toggle('hidden', game.phase !== 'sell');
  if (game.phase === 'sell') {
    $('clock-text').innerHTML = clockText();
    for (const b of $('clock').querySelectorAll('[data-speed]')) b.classList.toggle('on', +b.dataset.speed === game.speed);
    $('clock').classList.toggle('hint-play', game.speed === 0 && !game.sim.report && game.sim.day === 0);
  }
}
function showPhase() {
  $('pick').classList.add('hidden');
  for (const k of ['dam', 'lots', 'sell']) $(`ph-${k}`).classList.toggle('hidden', game.phase !== k);
  updateHud();
}
function fitLake() {
  const { n } = dem;
  let x0 = n, y0 = n, x1 = 0, y1 = 0;
  for (let i = 0; i < n * n; i++) {
    if (!lake.water[i]) continue;
    const x = i % n, y = (i / n) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const w = Math.max(x1 - x0, 20) * 1.35, h = Math.max(y1 - y0, 20) * 1.35;
  view = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: Math.min(box.w / w, box.h / h) };
  clampView();
}
function platAgain() {
  layoutPlat(dem, lake, wallMask);
  refreshPanel();
}
let panelQueued = false;
function panelSoon() {
  if (panelQueued) return;
  panelQueued = true;
  requestAnimationFrame(() => { panelQueued = false; refreshPanel(); });
}
function showPick(hintId) {
  const card = game.sel ? pickCard() : '';
  const inPanel = game.phase === 'sell'; // sell phase: the card has many buttons, so it sits in the panel, not over the map
  $('pick').innerHTML = inPanel ? '' : card;
  $('pick').classList.toggle('hidden', !card || inPanel);
  $('pick').classList.toggle('drag', !!game.dragging);
  $('pick').classList.toggle('low', !!game.dragging?.low); // sits at the bottom when the thumb is in the top half
  $(hintId).innerHTML = inPanel ? card : game.sel ? '' : pickCard();
}
function syncPriceControls() {
  const pct = Math.round(game.priceFactor * 100), custom = game.lots.filter((l) => l.custom != null && !l.sold).length;
  for (const k of ['lots', 'sell']) {
    const r = $('price-all-' + k);
    if (document.activeElement !== r) r.value = pct;
    $('price-pct-' + k).textContent = `${pct}%`;
    $('price-reset-' + k).hidden = pct === 100;
    $('price-note-' + k).textContent = custom ? `${custom} ${custom === 1 ? 'lot has' : 'lots have'} a price you set yourself and stays as set.` : '';
  }
}
function refreshPanel() {
  updateHud();
  syncPriceControls();
  if (game.phase === 'lots') {
    $('front-val').innerHTML = frontageLabel();
    $('chips').innerHTML = presetChips();
    $('lot-stats').innerHTML = lotStats();
    const b = budgetLots(lake);
    $('lot-budget').innerHTML = b.html;
    $('buy').disabled = b.left < 0;
    showPick('lot-pick');
  } else if (game.phase === 'sell') {
    $('sell-stats').innerHTML = sellStats();
    showPick('sell-pick');
    $('requests').innerHTML = requestsHtml();
    if (!sliding) {
      $('utils').innerHTML = utilsHtml();
    }
    $('report').innerHTML = reportHtml();
    showOver();
  }
  draw();
}
$('to-lots').addEventListener('click', () => {
  if (!lake || lake.status !== 'ok') return;
  game.phase = 'lots';
  game.loops = null;
  showPhase();
  fitLake();
  platAgain();
});
$('to-dam').addEventListener('click', () => {
  game.phase = 'dam';
  game.lots = [];
  game.segs = [];
  game.sel = null;
  showPhase();
  render();
});
const frontage = $('frontage');
frontage.min = LOT_MIN_FT;
frontage.max = LOT_MAX_FT;
frontage.value = game.frontageFt;
frontage.addEventListener('input', () => { game.frontageFt = +frontage.value; platAgain(); });
$('chips').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-ft]');
  if (!b) return;
  game.frontageFt = +b.dataset.ft;
  frontage.value = game.frontageFt;
  platAgain();
});
$('buy').addEventListener('click', () => {
  if (!buy(lake)) return;
  showPhase();
  refreshPanel();
  document.dispatchEvent(new CustomEvent('lt:bought'));
});
function pickAction(ev) {
  const b = ev.target.closest('[data-act]');
  if (!b || b.disabled || !game.sel) return;
  const sel = game.sel;
  const act = b.dataset.act;
  if (act === 'toggle') toggleItem(sel);
  if (act === 'reset') restoreSuggested(game.links[sel.id]);
  if (act === 'build') buildTo(sel);
  if (act.startsWith('lay-')) layTo(sel, act.slice(4));
  if (act === 'priceReset') setLotPrice(sel.id, null);
  refreshPanel();
}
$('pick').addEventListener('click', pickAction);
$('sell-pick').addEventListener('click', pickAction);
for (const id of ['pick', 'sell-pick']) {
  $(id).addEventListener('change', (ev) => { // a price typed on a lot's card
    if (ev.target.id !== 'lot-price' || !game.sel || game.sel.type !== 'lot') return;
    setLotPrice(game.sel.id, ev.target.value);
    refreshPanel();
  });
}
// the all-lots asking price, in both phases
for (const id of ['price-all-lots', 'price-all-sell']) {
  $(id).addEventListener('input', (ev) => { setPriceFactor(ev.target.valueAsNumber / 100); refreshPanel(); });
}
for (const id of ['price-reset-lots', 'price-reset-sell']) $(id).addEventListener('click', () => { setPriceFactor(1); refreshPanel(); });
$('pick').addEventListener('pointerdown', (ev) => ev.stopPropagation());

// ---------- sell phase: clock, speed, panels ----------
let sliding = false;
const centerOn = (l) => { view.x = l.cx; view.y = l.cy; view.s = Math.max(view.s, 6); clampView(); };
$('ph-sell').addEventListener('click', (ev) => {
  const rq = ev.target.closest('[data-req]');
  if (rq) {
    const id = rq.dataset.lot;
    if (id !== '') { game.sel = { type: 'lot', id: +id }; centerOn(game.lots[+id]); }
    else if (['plant', 'capacity', 'nearfull', 'rates', 'costs'].includes(rq.dataset.kind)) $('d-utils').open = true;
    refreshPanel();
    return;
  }
  const b = ev.target.closest('[data-act]');
  if (!b || b.disabled || b.closest('#sell-pick')) return;
  const [kind, what] = b.dataset.act.split('-');
  if (kind === 'offer') offerAct(what, b.dataset.id);
  else if (kind === 'plant') plantBuy(what);
  else if (kind === 'layall') layAll(what);
  refreshPanel();
});
$('ph-sell').addEventListener('input', (ev) => {
  const t = ev.target;
  const label = t.previousElementSibling;
  if (t.dataset.rate) { rateSet(t.dataset.rate, +t.value); label.querySelector('b').textContent = `${(+t.value * 100).toFixed(2)}%`; }
});
$('ph-sell').addEventListener('pointerdown', (ev) => { if (ev.target.type === 'range') sliding = true; });
addEventListener('pointerup', () => { if (sliding) { sliding = false; refreshPanel(); } });
$('clock').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-speed]');
  if (!b) return;
  game.speed = +b.dataset.speed;
  updateHud();
});
$('clock').addEventListener('pointerdown', (ev) => ev.stopPropagation());
let toastTimer = 0;
function toast(html) {
  const el = $('toast');
  el.innerHTML = html;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 6000);
}
function showOver() {
  const go = $('gameover');
  if (game.phase !== 'sell' || !game.sim?.over) { go.innerHTML = ''; go.classList.add('hidden'); return; }
  game.speed = 0;
  go.classList.remove('hidden');
  go.innerHTML = '<h2>Bankrupt</h2><p>Cash stayed below zero for three months in a row, so the lake is closed. (A state bailout may come in a later version.)</p><p>Population reached its peak at ' + fmt(Math.max(0, ...game.sim.history.map((r) => r.pop))) + '. Press Map to try another spot.</p>';
}
let lastT = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, (t - lastT) / 1000);
  lastT = t;
  if (game.phase !== 'sell' || !game.sim || !game.speed || game.sim.over || sliding) return;
  const made = advance(game.sim, dt * game.speed * (DAYS_PER_YEAR / REAL_SECONDS_PER_YEAR));
  if (made.length) {
    toast(reportToast(made[made.length - 1]));
    refreshPanel();
  } else $('clock-text').innerHTML = clockText();
}
requestAnimationFrame(frame);
window.__game = game; // tests and debugging
window.__plan = { dragHandle, linkHandles, missingFor, buildTo, layTo, layAll, plantBuy, advance: (d) => { const m = advance(game.sim, d); refreshPanel(); return m; }, refresh: () => refreshPanel() };

// ---------- entry ----------
export async function openSite(lat, lon) {
  $('site-title').textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  resetGame();
  showPhase();
  dem = null;
  dam = null;
  terr = null;
  lake = null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  $('stats').innerHTML = '';
  $('warn').textContent = '';
  setBusy('Loading terrain…');
  syncSize();
  try {
    const [d] = await Promise.all([
      buildDem(lat, lon, SITE_SIZE_M, (f) => {
        $('loading').textContent = `Loading terrain… ${Math.round(f * 100)}%`;
      }),
      loadData().then(() => loadLocalFor(lat, lon, SITE_SIZE_M)).catch(() => null), // roads/towns are a nicety; the game works without them
    ]);
    attachGeo(d);
    applyLakeMask(d);
    prepRoads(d);
    dem = d;
  } catch (e) {
    $('loading').textContent = 'Could not load elevation data. Check your connection, go back and try again.';
    return;
  }
  drawBase();
  curFt = 10;
  maxFt = 60;
  fitView(dem.n / 2, dem.n / 2, 420);
  if (inExistingLake(dem.n / 2, dem.n / 2)) {
    setBusy(null);
    renderNoDam(NO_DAM_MSG); // scouted right on an existing lake: no starter dam
    return;
  }
  await newDam(dem.n / 2, dem.n / 2);
}

// ---------- saving: what save.js / saveui.js need from the site view ----------
/** Where the dam is and how high, for a save. Null until a lake has been bought. */
export function siteState() {
  if (!dem || !dam || !lake || game.phase !== 'sell') return null;
  return { lat: dem.lat, lon: dem.lon, size: dem.size, ft: curFt, dam: { a: dam.a, b: dam.b, n: dam.n, auto: dam.auto }, lake };
}

/** Reopen a saved game: rebuild terrain, lake and lots from the saved spot and dam, then lay the saved state on top.
 *  Returns { ok: true } or { ok: false, why }. */
export async function resumeSite(s) {
  $('site-title').textContent = `${s.site.lat.toFixed(4)}, ${s.site.lon.toFixed(4)}`;
  resetGame();
  showPhase();
  dem = dam = terr = lake = null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  $('stats').innerHTML = '';
  $('warn').textContent = '';
  setBusy('Opening saved game…');
  syncSize();
  const fail = (why) => { setBusy(null); dem = dam = lake = null; resetGame(); return { ok: false, why }; };
  try {
    const { lat, lon, size } = s.site;
    const [d] = await Promise.all([
      buildDem(lat, lon, size, (f) => { $('loading').textContent = `Opening saved game… ${Math.round(f * 100)}%`; }),
      loadData().then(() => loadLocalFor(lat, lon, size)).catch(() => null),
    ]);
    attachGeo(d);
    applyLakeMask(d);
    prepRoads(d);
    dem = d;
  } catch (e) {
    return fail('Could not load elevation data. Check your connection and try again.');
  }
  drawBase();
  curFt = s.site.ft;
  maxFt = 60;
  dam = { a: { ...s.site.dam.a }, b: { ...s.site.dam.b }, n: { ...s.site.dam.n }, auto: s.site.dam.auto };
  wallMask = damCells(dem, dam);
  fitView(dem.n / 2, dem.n / 2, 420);
  render();
  const why = applySave(game, s, { applyPrices, syncServices });
  if (why) return fail(why);
  // The lake as it was when the land was bought, whatever the flood rules say today.
  if (s.lake.n !== dem.n * dem.n) return fail('This save does not fit the terrain data, so it cannot be opened.');
  lake.water = unrle(s.lake.water, s.lake.n);
  lake.level = s.lake.level;
  lake.spill = null;
  lake.status = 'ok';
  checkFlood(dem, lake);
  paintTerrain();
  showPhase();
  fitLake();
  refreshPanel();
  setBusy(null);
  return { ok: true };
}
