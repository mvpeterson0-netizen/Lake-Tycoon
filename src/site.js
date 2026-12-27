// Site view: real terrain around a chosen spot, a draggable dam, live lake stats.
// The surveyed square is not a hard limit: it grows (more terrain is fetched) when the
// lake or the player's panning reaches its edge, up to SITE_MAX_M for now.
import { buildDem, SITE_SIZE_M, SITE_STEP_M, SITE_MAX_M } from './terrain.js';
import { placeDam, moveEndpoint, computeLake, damCells, damBaseElevation, copyDam } from './flood.js';
import { M_PER_FT, MAX_DAM_HEIGHT_FT, FREEBOARD_M } from './constants.js';
import { loadData, data, loadLocalRoads } from './data.js';
import { drawOverlays } from './overlay.js';
import { createGround } from './ground.js';
import { sitePhoto, aroundPhoto, PHOTO_CREDIT } from './photo.js';
import { drawDam } from './art.js';
import { growDam, facing, growLake, growHeight, suggestDam, upperDam, fillingWater, growBill, oldDamCost, padMask } from './grow.js';
import { shoreLoops } from './lots.js';
import {
  addB, dropB, setAllB, layB, bLotsHtml, dockOf, spotOf, slipsFor, missingFor, setSurface, linkHandles, dragHandle, removeVia, restoreSuggested,
  game, money, startEstimate, borrowAndBuild, applyPrices, syncServices, prepRoads, checkFlood, layoutPlat, buy, buildTo, setLotPrice, setPriceFactor, pick, toggleItem, drawPlat,
  budgetDam, budgetLots, kpis, pickCard, presetChips, frontageLabel, resetGame,
  LOT_MIN_FT, LOT_MAX_FT,
  startGrowth, cancelGrowth, shiftGrowth, fitTown, budgetGrow, buyGrowth, growBudget, finishGrowth, fillShare,
  additions, mendDamRoads, buildSpots,
  layTo, layAll, plantBuy, rateSet, reportToast, clockText,
} from './plan.js';
import { lotsTable, sortBy, showOnly } from './lotstable.js';
import { parsePrice } from './economy.js';
import { advance } from './sim.js';
import { tool, startTool, stopTool, toolTap, addDrawn, removeDrawn, toolCard, drawTool, settle } from './roadtool.js';
import { drawNames } from './namesmap.js';
import { askName, offerNames, closeNaming } from './nameui.js';
import { shoreAct } from './marinaui.js';
import { initWhy, refreshWhy, closeWhy } from './explain.js';
import { at } from './why.js';
import { DAYS_PER_MONTH } from './simbase.js';
import { surfacePicker } from './roadui.js';
import { townAct, newsText, askKey } from './townui.js';
import { lastWord } from './haggleui.js';
import { afterReport, closeAll, drawClock, drawHud, goTo, initShell, lastCalls, openLot, openStops, placeSigns, render as drawFrame, resetShell, setSpeed, showRules } from './shell.js';
import { initReport, reportDue, refreshReport, closeReport, reportOpen, hideReport, showReport } from './reportui.js';
import { openVisit, closeVisit, refreshVisit, initVisit } from './visitui.js';
import { apply as applySave, unrle } from './save.js';
import { DAYS_PER_YEAR, REAL_SECONDS_PER_YEAR } from './constants.js';
import { createLively } from './lively.js';
import { FONT } from './format.js';
import { firstDamShare, newDamShare, waterShare } from './works.js';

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
const ground = createGround($('ground'), () => draw());
game.flatGround = !ground;
const lively = createLively($('water'), $('air'));
stage.classList.toggle('flat', !ground);
let showLines = false;
let relief = false; // hills shaded more strongly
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
  $('height-max').textContent = `of ${maxFt} ft`;
}

let dem = null;
let dam = null;
let baseImg = null; // plain ground, only used when the browser has no WebGL
let terr = null; // offscreen n x n canvas: that ground + water
let wallMask = [];
let lake = null;
let view = { x: 0, y: 0, s: 1 }; // x,y = cell under the canvas centre; s = CSS px per cell
let box = { w: 300, h: 300, px: 1 };
let busy = false;
const NO_DAM_MSG = 'An existing lake. Tap nearby land or a stream to place a dam.';

// ---------- terrain painting ----------
function drawBase() {
  if (ground) { ground.setPhoto(null); ground.setLand(dem); $('credit').textContent = ''; loadPhoto(dem); return; }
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
      img.data[i * 4] = Math.min(255, (82 + t * 44) * k);
      img.data[i * 4 + 1] = Math.min(255, (98 + t * 26) * k);
      img.data[i * 4 + 2] = Math.min(255, (56 + t * 24) * k);
      img.data[i * 4 + 3] = 255;
    }
  }
  baseImg = img;
  terr = document.createElement('canvas');
  terr.width = terr.height = n;
}

/** Swap the drawn ground for a real aerial photo, if it can be had. A photo that is quick to load is there from the
 *  first look; a slow one fades in over the drawn ground. */
const pictures = new WeakMap(); // survey -> promise of its photo
const PHOTO_PATIENCE_MS = 3500;
function photoFor(d) {
  if (!ground) return Promise.resolve(null);
  if (!pictures.has(d)) pictures.set(d, sitePhoto(d, ground.maxTexture).catch(() => null));
  return pictures.get(d);
}
const waitForPhoto = (d) => Promise.race([photoFor(d), new Promise((ok) => setTimeout(ok, PHOTO_PATIENCE_MS))]);
let photoFrom = 0; // when the photo started to fade in
async function loadPhoto(d) {
  const asked = performance.now(), pic = await photoFor(d);
  if (!pic || dem !== d) return; // out of reach, or the player has moved on
  ground.setPhoto(pic);
  $('credit').textContent = PHOTO_CREDIT;
  const now = performance.now();
  photoFrom = now - asked < 60 ? -1e9 : now;
  const fade = () => { draw(); if (dem === d && performance.now() - photoFrom < 500) requestAnimationFrame(fade); };
  fade();
}

/** What the lake looks like while it fills behind the first dam or lies drained: `lake` with less water, or null when it is full. */
let low = null;
const LOW_STEPS = 14;
function lowWater() {
  const share = game.phase === 'sell' && !game.filling && game.sim ? waterShare(game.sim) : 1, step = Math.round(share * LOW_STEPS);
  if (share >= 1 || !lake || !dam) { const was = low; low = null; return !!was; }
  if (low?.step === step && low.of === lake.water) return false;
  low = { step, of: lake.water, lake: { ...lake, water: fillingWater(dem, dam, lake.level, new Uint8Array(lake.water.length), lake.water, step / LOW_STEPS) } };
  return true;
}
function paintTerrain() {
  lowWater();
  const shown = low ? low.lake : lake;
  if (ground) { ground.setLake(dem, shown); return; }
  const { n } = dem;
  const out = new ImageData(new Uint8ClampedArray(baseImg.data), n, n);
  const d = out.data;
  const w = shown.water;
  for (let i = 0; i < n * n; i++) {
    if (!w[i]) continue;
    const depth = Math.min(1, (lake.level - dem.elev[i]) / 12);
    const a = 0.6 + 0.3 * depth;
    d[i * 4] = d[i * 4] * (1 - a) + 24 * a;
    d[i * 4 + 1] = d[i * 4 + 1] * (1 - a) + (44 - 14 * depth) * a;
    d[i * 4 + 2] = d[i * 4 + 2] * (1 - a) + (52 - 8 * depth) * a;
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
const maxScale = () => 16;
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
  lively.resize(box);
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
/** The view minus the lake, for drawing roads that stop at the water. */
function dryPath() {
  if (lake.shoreFor !== lake.water) { lake.shore = shoreLoops(lake.water, dem.n); lake.shoreFor = lake.water; }
  const p = new Path2D();
  p.rect(0, 0, box.w, box.h);
  for (const l of lake.shore) { l.forEach(([x, y], i) => p[i ? 'lineTo' : 'moveTo'](...toScreen(x, y))); p.closePath(); }
  return p;
}
/** A dam and its upper dam, if it has one. */
const walls = (d) => (d ? (d.up ? [d, d.up] : [d]) : []);
/** Aerial photos of the land around the survey, so the map does not end in black. */
function drawBeyond(ox, oy) {
  const { w, h } = box, side = dem.n * view.s;
  if (ox <= 0 && oy <= 0 && ox + side >= w && oy + side >= h) return;
  const s = (view.s * EARTH_C * Math.cos((dem.lat * Math.PI) / 180)) / dem.cell; // pixels across the whole world
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(ox, oy, side, side); ctx.clip('evenodd');
  ctx.fillStyle = '#4a5538'; ctx.fillRect(0, 0, w, h);
  if (!relief) aroundPhoto(ctx, { x0: dem.mercX0 - ox / s, y0: dem.mercY0 - oy / s, s, w, h, px: box.px }, draw);
  ctx.fillStyle = 'rgba(20,24,14,0.28)'; ctx.fillRect(0, 0, w, h); // a little darker: not surveyed yet
  ctx.restore();
}
function draw() {
  if (!dem || !(terr || ground)) return;
  placePick();
  const { w, h, px } = box;
  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const [ox, oy] = toScreen(0, 0);
  if (ground) ground.draw(view, box, dem.n, relief ? 2.4 : ground.photo ? 0.7 : 1.15, Math.min(1, (performance.now() - photoFrom) / 500));
  else ctx.drawImage(terr, ox, oy, dem.n * view.s, dem.n * view.s);
  drawBeyond(ox, oy);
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
  }, { site: true, photo: !!ground?.photo, dry: lake && (game.flood?.runs.length || game.growing) ? dryPath : null });
  ctx.setTransform(px, 0, 0, px, 0, 0);

  if (game.filling) for (const d of walls(game.filling.dam)) drawDam(ctx, toScreen, d, view.s, false, newDamShare(game.sim));
  for (const d of walls(dam)) drawDam(ctx, toScreen, d, view.s, false, game.phase === 'sell' ? firstDamShare(game.sim) : 1);
  // pipes and wires show on request, and on phones while the utilities tab is open
  drawPlat(ctx, toScreen, view.s, px, showLines);
  drawNames(ctx, toScreen, view.s);
  drawTool(ctx, toScreen, view.s);
  if (game.phase === 'dam') for (const d of walls(dam)) if (!d.built) drawDam(ctx, toScreen, d, view.s, true); // on top, so its ends can always be grabbed
  // scale bar
  const low = game.phase === 'sell' ? h - 42 : h; // above the clock
  const feet = [100, 200, 500, 1000, 2640, 5280, 10560, 26400].find((f) => ((f * M_PER_FT) / dem.cell) * view.s > 50) || 26400;
  const len = ((feet * M_PER_FT) / dem.cell) * view.s;
  ctx.font = `600 11px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.lineCap = 'butt';
  for (const [c, lw] of [['rgba(0,0,0,0.6)', 3.5], ['#fff', 1.5]]) {
    ctx.strokeStyle = c; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(9, low - 13); ctx.lineTo(9, low - 8); ctx.lineTo(9 + len, low - 8); ctx.lineTo(9 + len, low - 13); ctx.stroke();
  }
  const label = feet >= 5280 ? `${feet / 5280} mi` : feet === 2640 ? '1/2 mi' : `${feet} ft`;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2.5; ctx.strokeText(label, 14, low - 12);
  ctx.fillStyle = '#fff'; ctx.fillText(label, 14, low - 12);
  lively.draw(toScreen, view.s);
  placeSigns(toScreen, box);
  window.__site = { dem, view, redraw: draw, toScreen, ground, ends: () => dam }; // test hook
}

// ---------- simulation + stats ----------
function render() {
  if (game.growing) { renderGrow(); return; }
  updateMaxFt();
  const heightFt = curFt;
  $('height-val').textContent = `${heightFt} ft`;
  lake = computeLake(dem, dam, heightFt * M_PER_FT);
  checkFlood(dem, lake);
  paintTerrain();
  const atMax = dem.size >= SITE_MAX_M;
  showUpper();
  $('warn').textContent = {
    dry: 'No lake yet. Raise the dam or move it into a valley.',
    edge: atMax
      ? 'The lake runs past the largest survey. Lower or move the dam, or add an upper dam.'
      : 'Surveying more land…',
    leak: 'Water escapes around the dam (orange). Lengthen or lower it.',
    ok: '',
  }[lake.status];
  const b = budgetDam(lake);
  $('budget').innerHTML = heightFt && lake.status !== 'dry' && lake.status !== 'leak' ? b.html : '';
  $('to-lots').disabled = !(lake.status === 'ok' && lake.acres >= 5 && b.left >= 0);
  updateHud();
  window.__lake = lake; // handy for tests/debugging
  draw();
}

// ---------- a bigger lake: a new dam downstream that holds today's water level ----------
// ---------- the upper dam: a second wall that ends a lake which would run up the valley past the survey ----------
let moving = 'low'; // which dam a tap on the map moves
let noUpper = false; // the player took the upper dam away: do not put it back by itself
const levelNow = () => (game.growing ? game.growing.level : damBaseElevation(dem, dam) + curFt * M_PER_FT);
function showUpper() {
  const up = dam?.up && !dam.up.built, offer = noUpper && dam && !dam.up && lake?.status === 'edge' && dem.size >= SITE_MAX_M;
  if (!up) moving = 'low';
  const chip = (id, text) => `<button class="chip${moving === id ? ' on' : ''}" data-dam="${id}">${text}</button>`;
  $('dam-which').innerHTML = up ? chip('low', 'Lower dam') + chip('up', 'Upper dam') + chip('off', 'Remove upper') : offer ? chip('add', 'Add an upper dam') : '';
}
async function addUpper() {
  if (!dam || dam.up) return;
  setBusy('Finding a spot for an upper dam…');
  await paint();
  const g = game.growing, u = upperDam(dem, dam, levelNow(), g?.oldWater, g ? growBudget() : game.grant, (l) => checkFlood(dem, l).moveCost);
  setBusy(null);
  if (!u) { noUpper = true; render(); $('warn').textContent = 'The lake runs past the largest survey and no upper dam fits. Move the dam up the valley.'; return; }
  dam = { ...dam, up: u.up };
  wallMask = damCells(dem, dam);
  render();
  fitLake();
  draw();
  notice('An upper dam ends the lake up the valley. Drag it, or remove it.');
}
$('dam-which').addEventListener('click', (ev) => {
  const id = ev.target.closest('[data-dam]')?.dataset.dam;
  if (!id || busy || !dam) return;
  if (id === 'add') { noUpper = false; addUpper(); return; }
  if (id === 'off') { noUpper = true; dam = { ...dam, up: undefined }; wallMask = damCells(dem, dam); render(); return; }
  moving = id;
  showUpper();
});

let home = null; // the lake as it is while a bigger one is planned: { dam, lake, ft }
const GROW_WARN = {
  apart: 'A dam here does not hold back today\'s lake. Tap closer below today\'s dam.', small: 'Hardly any bigger. Move it further down the valley.',
  high: `Taller than ${MAX_DAM_HEIGHT_FT} ft. Move it up the valley.`, dry: 'No valley here. Tap the stream below today\'s dam.', leak: 'Water escapes around the dam (orange). Lengthen or move it.',
};
/** `settled` is false while a finger is still dragging: then only the lake and the dam are worked out, not what it does to the town. */
function renderGrow(settled = true) {
  const g = game.growing;
  lake = growLake(dem, dam, g.level, g.oldWater);
  if (settled) showUpper();
  checkFlood(dem, lake);
  paintTerrain();
  curFt = growHeight(dem, dam, g.level) / M_PER_FT;
  $('height-val').textContent = `${Math.round(curFt)} ft`;
  g.bill = null;
  if (lake.status === 'ok') {
    if (settled) fitTown(dem, lake, wallMask);
    else g.bill = growBill({ lake, oldDam: oldDamCost(game.sim.town.dam.cost), moveCost: game.flood.moveCost });
  }
  $('warn').textContent = lake.status === 'edge' ? (dem.size >= SITE_MAX_M ? 'The lake runs past the largest survey. Add an upper dam, or move this one up the valley.' : 'Surveying more land…') : GROW_WARN[lake.status] || '';
  const b = lake.status === 'ok' && settled ? budgetGrow(lake) : { html: '', ok: false };
  if (settled || lake.status !== 'ok') $('budget').innerHTML = b.html;
  $('to-lots').disabled = !b.ok;
  updateHud();
  window.__lake = lake;
  draw();
}
async function planGrowth() {
  document.dispatchEvent(new CustomEvent('lt:save'));
  if (!startGrowth(lake, dam)) return;
  home = { dam, lake, ft: curFt };
  showPhase();
  setBusy('Looking down the valley…');
  await paint();
  const g = game.growing, extra = (l) => checkFlood(dem, l).moveCost;
  noUpper = false;
  let d = suggestDam(dem, home.dam, g.level, g.oldWater, growBudget(), extra);
  if (!d && dem.size < SITE_MAX_M) { setBusy(null); await grow(); d = suggestDam(dem, home.dam, g.level, g.oldWater, growBudget(), extra); }
  if (!d) { setBusy('Looking for a spot with an upper dam…'); await paint(); d = suggestDam(dem, home.dam, g.level, g.oldWater, growBudget(), extra, 15, true); }
  setBusy(null);
  if (!game.growing) return;
  if (d) { dam = d; wallMask = damCells(dem, dam); render(); fitLake(); draw(); if (lake.status === 'edge') growSoon(); }
  else { render(); $('warn').textContent = 'No good spot found close by. Tap further down the valley.'; }
}
function endPlan() { // today's lake is back on the map
  ({ dam, lake } = home);
  curFt = home.ft;
  home = null;
  wallMask = damCells(dem, dam);
  frontage.value = game.frontageFt;
  $('warn').textContent = '';
  showPhase();
  paintTerrain();
  checkFlood(dem, lake);
  refreshPanel();
}
/** The water rises month by month behind the new dam. When it is full, that dam becomes the lake's own. */
function showFill() {
  const f = game.filling;
  if (!f) return;
  const share = fillShare(), full = share >= 1;
  lake = { ...lake, water: full ? f.final : fillingWater(dem, f.dam, f.level, f.start, f.final, share), level: f.level, spill: null, status: 'ok' };
  game.net = { water: lake.water };
  if (full) {
    finishGrowth();
    dam = f.dam;
    curFt = growHeight(dem, dam, f.level) / M_PER_FT;
    lake.acres = f.acres;
  }
  wallMask = damCells(dem, dam);
  checkFlood(dem, lake);
  paintTerrain();
}

function renderNoDam(msg) {
  dam = null;
  lake = null;
  wallMask = [];
  if (ground) ground.setLake(dem, null); else terr.getContext('2d').putImageData(baseImg, 0, 0);
  $('warn').textContent = msg;
  $('height-val').textContent = '';
  $('height-max').textContent = '';
  $('budget').innerHTML = '';
  $('to-lots').disabled = true;
  updateHud();
  window.__lake = { status: 'nodam' };
  draw();
}

function setBusy(msg) {
  busy = !!msg;
  $('loading').style.display = msg ? 'grid' : 'none';
  if (msg) $('loading').textContent = msg;
  else if (game.phase === 'sell') drawFrame(); // the signs and the line under the map wait for the map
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
  if (moving === 'up' && dam?.up) {
    const up = growDam(dem, levelNow(), cx, cy);
    setBusy(null);
    if (!up) { notice('The ground there is above the water already.'); return; }
    dam = { ...dam, up };
    wallMask = damCells(dem, dam);
    render();
    return;
  }
  noUpper = false;
  if (game.growing) {
    let d = growDam(dem, game.growing.level, cx, cy);
    setBusy(null);
    if (!d) { notice('The ground there is above the water already.'); return; }
    if (home.dam.up) d.up = { ...copyDam(home.dam.up), built: true };
    d = facing(dem, d, game.growing.level, game.growing.oldWater);
    dam = d;
    wallMask = damCells(dem, dam);
    render();
    return;
  }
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
  noticeTimer = setTimeout(() => {
    if (game.phase !== 'dam') $('warn').textContent = ''; // the lots are being planned by now: working out the dam again would wipe them
    else if (dam) render();
    else renderNoDam(NO_DAM_MSG);
  }, 3500);
}

/** Fetch more terrain around the same centre and keep everything where it is. */
async function grow() {
  if (busy || !dem || game.phase !== 'dam') return;
  if (dem.size >= SITE_MAX_M) { if (lake?.status === 'edge' && !noUpper) await addUpper(); return; }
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
    await waitForPhoto(bigger);
    const off = (bigger.n - dem.n) / 2;
    const slide = (d) => copyDam(d, off);
    if (game.growing) {
      const same = dam === home.dam;
      shiftGrowth(off, dem.n);
      home = { ...home, dam: slide(home.dam), lake: { ...home.lake, water: padMask(home.lake.water, dem.n, off) } };
      game.growing.oldWater = home.lake.water;
      dam = same ? home.dam : slide(dam);
    } else if (dam) dam = slide(dam);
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
/** "Near Osceola": names a site without coordinates. */
export function nearestTown(lat, lon) {
  const k = Math.cos((lat * Math.PI) / 180), my = (d) => (1 - Math.log(Math.tan((d * Math.PI) / 180) + 1 / Math.cos((d * Math.PI) / 180)) / Math.PI) / 2;
  const x = (lon + 180) / 360, y = my(lat);
  let best = null, bd = Infinity;
  for (const p of data.places) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
  return best && bd * EARTH_C * k < 40000 ? `Near ${best.name}` : '';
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
  flight = 0;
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
  if (game.sel?.type === 'link') {
    const link = game.links[game.sel.id];
    let bestH = null, bd = 26;
    for (const h of linkHandles(link)) {
      const [hx, hy] = toScreen(h.pt[0], h.pt[1]);
      const d = Math.hypot(hx - sx, hy - sy) - (h.kind === 'ghost' ? 4 : 0); // real handles win over ghosts
      if (d < bd) { bd = d; bestH = h; }
    }
    if (bestH) { gesture = { kind: 'lhandle', h: { ...bestH }, link, moved: false }; game.editWhy = ''; return; }
  }
  for (const d of game.phase === 'dam' ? walls(dam) : []) for (const end of d.built ? [] : ['a', 'b']) {
    const [hx, hy] = toScreen(d[end].x, d[end].y);
    if (Math.hypot(hx - sx, hy - sy) < 24) gesture = { kind: 'handle', end, up: d !== dam };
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
    dam = gesture.up ? { ...dam, up: moveEndpoint(dam.up, gesture.end, c(cx), c(cy)) } : moveEndpoint(dam, gesture.end, c(cx), c(cy));
    wallMask = damCells(dem, dam);
    if (game.growing) renderGrow(false); else render();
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
  if (g.kind === 'lhandle') { game.dragging = null; if (g.moved) settle(); } // B lots make way for the road's new line
  if (ev.type === 'pointercancel') { if (g.kind === 'lhandle') refreshPanel(); return; }
  if (g.kind === 'lhandle') {
    if (!g.moved && g.h.kind === 'via') removeVia(g.link, g.h.i); // a tap on a bend point removes it
    game.editWhy = '';
    refreshPanel();
    return;
  }
  if (g.kind === 'pan' && !g.moved && game.phase !== 'dam') {
    const [cx, cy] = toCell(p.sx, p.sy);
    if (tool.on) { toolTap(cx, cy, Math.max(1.5, 24 / view.s)); refreshPanel(); return; }
    game.sel = pick(cx, cy, Math.min(2.2, Math.max(0.6, 12 / view.s))); // about 12 px touch tolerance
    if (game.phase === 'sell') { if (game.sel) openLot(); else closeAll(false); }
    refreshPanel();
  } else if (g.kind === 'pan' && !g.moved) {
    const [cx, cy] = toCell(p.sx, p.sy);
    if (inExistingLake(cx, cy)) {
      notice(NO_DAM_MSG);
      return;
    }
    newDam(Math.round(cx), Math.round(cy)).then(() => lake.status === 'edge' && growSoon());
  } else if (g.kind === 'handle') {
    if (game.growing) render();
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
  if (!dem || busy || !dam || game.phase !== 'dam' || game.growing) return;
  curFt = ft;
  const { up } = dam;
  if (dam.auto) dam = fitDam((dam.a.x + dam.b.x) / 2, (dam.a.y + dam.b.y) / 2);
  if (up) { // it follows the water level too
    const fit = up.auto ? growDam(dem, levelNow(), (up.a.x + up.b.x) / 2, (up.a.y + up.b.y) / 2) : up;
    dam = { ...dam, up: fit || undefined };
    wallMask = damCells(dem, dam);
  }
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

at.lake = () => lake;
initWhy({ root: $('site'), card: $('why'), box: $('site-body'), over: () => (game.phase === 'sell' && !$('page').classList.contains('hidden') ? $('page') : stage), open: goTo });

// ---------- phases: dam -> lots -> sell ----------
const tabOf = {}; // open tab per planning phase on phones; null = closed, so the map fills the screen
const FIRST_TAB = { dam: 'Dam', lots: 'Lot size' };
const panes = [...document.querySelectorAll('.pane')];
function showTabs() {
  const here = panes.filter((p) => p.dataset.phase === game.phase);
  if (tabOf[game.phase] === undefined) tabOf[game.phase] = FIRST_TAB[game.phase];
  const open = tabOf[game.phase];
  for (const p of panes) {
    p.classList.toggle('here', here.includes(p));
    p.classList.toggle('on', here.includes(p) && p.dataset.tab === open);
  }
  $('tabs').innerHTML = here.map((p) => `<button data-tab="${p.dataset.tab}" class="${p.dataset.tab === open ? 'on' : ''}">${p.dataset.tab}</button>`).join('');
}
$('tabs').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-tab]');
  if (!b) return;
  tabOf[game.phase] = tabOf[game.phase] === b.dataset.tab ? null : b.dataset.tab;
  showTabs();
  draw();
});
/** The date, and a bar that fills as the month goes by. */
function showClock() {
  const text = clockText();
  if ($('clock-text').textContent !== text) $('clock-text').textContent = text;
  $('month-fill').style.width = `${((game.sim.day % DAYS_PER_MONTH) / DAYS_PER_MONTH) * 100}%`;
}
function updateHud() {
  const sell = game.phase === 'sell';
  $('kpis').innerHTML = sell ? '' : kpis(lake);
  refreshWhy();
  if (!sell || !dem) return;
  drawHud();
  showClock();
  drawClock();
  $('clock').classList.toggle('hint-play', game.speed === 0 && !game.sim.report && game.sim.day === 0);
}
function showPhase() {
  const p = game.phase;
  resetShell();
  closeVisit(false);
  closeReport(false);
  closeWhy();
  stopTool();
  if (p !== 'sell') closeNaming();
  $('pick').classList.add('hidden');
  $('site').dataset.phase = p;
  $('site').classList.toggle('growing', !!game.growing);
  $('to-town').classList.toggle('hidden', !game.growing || p !== 'dam');
  $('height-max').textContent = game.growing ? 'tall, same water level' : '';
  $('dam-note').textContent = game.growing ? 'Tap the valley below today\'s dam. Drag the ends to reshape it.' : 'Tap to move the dam. Drag its ends to reshape it.';
  $('to-lots').classList.toggle('hidden', p !== 'dam');
  for (const id of ['to-dam', 'buy']) $(id).classList.toggle('hidden', p !== 'lots');
  $('grow').hidden = p !== 'dam';
  $('lines').hidden = p !== 'sell';
  $('road').hidden = p !== 'lots';
  $(p === 'sell' ? 'page' : 'left').append($('lots-pane'));
  $('lots-pane').hidden = false;
  showTabs();
  drawFrame();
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
/** Before buying, the card floats on the map next to what was tapped; afterwards it has its own tab or side panel. */
function showPick() {
  $('road').setAttribute('aria-pressed', tool.on);
  const card = tool.on ? '' : pickCard(), sell = game.phase === 'sell', onMap = tool.on ? toolCard() : sell ? '' : card; // the road tool keeps its card on the map; in a running town the lot's card has its own place (shell.js)
  $('pick').innerHTML = onMap;
  $('pick').classList.toggle('hidden', !onMap);
  $('pick').classList.toggle('drag', !!game.dragging);
  $('pick').classList.toggle('low', !!game.dragging?.low); // sits at the bottom when the thumb is in the top half
}
function syncPriceControls() {
  const pct = Math.round(game.priceFactor * 100);
  $('price-pct').textContent = `${pct}%`;
  $('price-reset').hidden = pct === 100;
}
function refreshPanel() {
  updateHud();
  syncPriceControls();
  if (game.phase === 'lots') {
    $('front-val').innerHTML = frontageLabel();
    $('chips').innerHTML = presetChips();
    $('b-lots').innerHTML = bLotsHtml();
    $('new-roads').innerHTML = surfacePicker();
    const b = budgetLots(lake);
    $('lot-budget').innerHTML = b.html;
    $('buy').disabled = !b.ok;
    $('buy').textContent = game.growing ? (b.loan ? `Borrow ${money(b.loan)} and build` : 'Buy land, build the dam') : b.loan ? `Borrow ${money(b.loan)} and buy` : 'Buy land, build the dam';
    $('lots-table').innerHTML = lotsTable();
    showPick();
  } else if (game.phase === 'sell') {
    $('lots-table').innerHTML = lotsTable();
    showPick();
    if (game.sim.town) asked = askKey(game.sim);
    if (!sliding) drawFrame();
    refreshReport();
    refreshVisit();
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
$('to-town').addEventListener('click', () => { if (!game.growing || busy) return; cancelGrowth(); endPlan(); });
$('to-dam').addEventListener('click', () => {
  game.phase = 'dam';
  if (game.growing) { game.sel = null; showPhase(); render(); return; }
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
$('b-lots').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-b]');
  if (!b) return;
  setAllB(b.dataset.b === '1');
  refreshPanel();
});
for (const id of ['new-roads', 'page']) $(id).addEventListener('click', (ev) => { // what new roads are made of
  const b = ev.target.closest('[data-act^="surface-"]');
  if (b) { setSurface(b.dataset.act.slice(8)); refreshPanel(); }
});
/** Lower the dam until what is left covers `keep`: the highest dam that fits, down to the smallest usable lake. */
function lowerToFit(keep) {
  const at = (ft) => {
    const d = dam.auto ? placeDam(dem, (dam.a.x + dam.b.x) / 2, (dam.a.y + dam.b.y) / 2, Math.max(4, ft * M_PER_FT + FREEBOARD_M + 1.5), 150) : { ...dam };
    if (dam.up) d.up = (dam.up.auto && growDam(dem, damBaseElevation(dem, d) + ft * M_PER_FT, (dam.up.a.x + dam.up.b.x) / 2, (dam.up.a.y + dam.up.b.y) / 2)) || dam.up;
    const l = computeLake(dem, d, ft * M_PER_FT);
    checkFlood(dem, l);
    return l.status === 'ok' && l.acres >= 5 && game.grant - l.cost - game.flood.moveCost >= keep(l);
  };
  let ft = curFt - 1;
  while (ft > 1 && !at(ft)) ft--;
  if (ft > 1) applyHeight(ft); else render();
  return ft > 1;
}
$('site-body').addEventListener('click', (ev) => {
  const fix = ev.target.closest('[data-fix]')?.dataset.fix;
  if (!fix || !lake) return;
  if (fix === 'dropB') { setAllB(false); refreshPanel(); return; }
  const need = game.phase === 'lots' ? budgetLots(lake).need : 0; // the real plan's land and first road, once there is one
  if (game.phase === 'lots') $('to-dam').click();
  if (!lowerToFit((l) => need || startEstimate(l).total)) $('warn').textContent = 'No lower dam fits the grant here. Move the dam or pick another spot.';
});
$('buy').addEventListener('click', () => {
  if (game.growing) {
    if (!buyGrowth(lake, dam)) return;
    endPlan();
    showFill();
    refreshPanel();
    document.dispatchEvent(new CustomEvent('lt:save'));
    return;
  }
  if (!buy(lake)) return;
  showPhase();
  refreshPanel();
  document.dispatchEvent(new CustomEvent('lt:bought'));
  offerNames(named);
});
/** The lake or its road got a name, or the player will do it later. */
function named() {
  $('site-title').textContent = game.names.lake || nearestTown(dem.lat, dem.lon);
  refreshPanel();
  document.dispatchEvent(new CustomEvent('lt:save'));
}
$('road').addEventListener('click', () => {
  if (!dem || busy) return;
  if (tool.on) stopTool();
  else if (game.filling) { $('warn').textContent = 'Wait until the lake is full.'; setTimeout(() => { $('warn').textContent = ''; }, 3000); return; }
  else { startTool(wallMask); closeNaming(); }
  refreshPanel();
});
/** A price typed on the selected lot's card. Anything that is not a price leaves the old one. */
function typePrice(text) { const v = parsePrice(text); if (v != null) setLotPrice(game.sel.id, v); }
function pickAction(ev) {
  const t = ev.target.closest('[data-tool]')?.dataset.tool;
  if (t) { if (t === 'add') { addDrawn(); if (game.phase === 'sell' && game.sel) openLot(); } else stopTool(); refreshPanel(); return; }
  const step = ev.target.closest('[data-step]');
  if (step) {
    if (game.sel?.type !== 'lot') return;
    const field = $('lot-price');
    if (document.activeElement === field) { typePrice(field.value); field.blur(); } // a typed price counts first
    setLotPrice(game.sel.id, game.lots[game.sel.id].price + Number(step.dataset.step));
    refreshPanel();
    return;
  }
  const b = ev.target.closest('[data-act]');
  if (b?.dataset.act === 'namelake') { askName('lake', named); return; }
  if (!b || b.disabled || !game.sel) return;
  const sel = game.sel;
  const act = b.dataset.act;
  if (act === 'toggle') toggleItem(sel);
  if (act === 'reset') restoreSuggested(game.links[sel.id]);
  if (act.startsWith('surface-')) setSurface(act.slice(8));
  if (act === 'build') buildTo(sel);
  if (act === 'loanbuild') borrowAndBuild(sel);
  if (act.startsWith('lay-')) layTo(sel, act.slice(4));
  if (act.startsWith('plant-')) plantBuy(act.slice(6));
  if (act === 'addB') addB(sel);
  if (act === 'dropB') dropB(sel);
  if (act === 'undraw') removeDrawn(game.links[sel.id]);
  if (act === 'nameroad') askName('road', named);
  if (act === 'priceReset') setLotPrice(sel.id, null);
  if (act.startsWith('shore-') && sel.type === 'lot') { shoreAct(act.slice(6), sel.id); syncServices(); }
  refreshPanel();
}
$('pick').addEventListener('click', pickAction);
$('sell-pick').addEventListener('click', pickAction);
for (const id of ['pick', 'sell-pick']) {
  $(id).addEventListener('mousedown', (ev) => { if (ev.target.closest('[data-step]')) ev.preventDefault(); }); // keep the typed price until the button reads it
  $(id).addEventListener('focusin', (ev) => { if (ev.target.id === 'lot-price') ev.target.select(); });
  $(id).addEventListener('change', (ev) => { // a price typed on a lot's card
    if (ev.target.id !== 'lot-price' || !game.sel || game.sel.type !== 'lot') return;
    typePrice(ev.target.value);
    ev.target.blur(); // so the card shows the price as it was understood
    refreshPanel();
  });
}
$('lots-pane').addEventListener('click', (ev) => {
  const by = +ev.target.closest('[data-price]')?.dataset.price;
  if (!by) return;
  setPriceFactor(Math.min(2, Math.max(0.5, Math.round(game.priceFactor * 20 + by / 5) / 20)));
  refreshPanel();
});
$('price-reset').addEventListener('click', () => { setPriceFactor(1); refreshPanel(); });
$('lots-table').addEventListener('click', (ev) => {
  const by = ev.target.closest('[data-sort]'), only = ev.target.closest('[data-only]');
  if (by || only) {
    if (by) sortBy(by.dataset.sort); else showOnly(only.dataset.only);
    $('lots-table').innerHTML = lotsTable();
    $('lots-table').querySelector(by ? `[data-sort="${by.dataset.sort}"]` : `[data-only="${only.dataset.only}"]`)?.focus({ preventScroll: true });
    return;
  }
  const tr = ev.target.closest('[data-row]');
  if (!tr) return;
  game.sel = { type: 'lot', id: +tr.dataset.row };
  if (game.phase === 'sell') { openLot(); fly([game.lots[game.sel.id].cx, game.lots[game.sel.id].cy], 11); } else centerOn(game.lots[game.sel.id]);
  refreshPanel();
});
$('lines').addEventListener('click', () => { showLines = !showLines; $('lines').setAttribute('aria-pressed', showLines); draw(); });
$('relief').addEventListener('click', () => { relief = !relief; $('relief').setAttribute('aria-pressed', relief); draw(); });
$('pick').addEventListener('pointerdown', (ev) => ev.stopPropagation());

// ---------- sell phase: clock, speed, panels ----------
let sliding = false;
let asked = ''; // what was asking for the player when the panels were last drawn
const centerOn = (l) => { view.x = l.cx; view.y = l.cy; view.s = Math.max(view.s, 6); clampView(); };
/** A picture of one lot as it is now, cut out of the map, with the lot's edge drawn on it. */
function lotPhoto(id, w, h) {
  const l = game.lots[id], was = view, sel = game.sel, c = document.createElement('canvas'), px = box.px, k = 11;
  if (!l || !dem || box.w < 50) return '';
  view = { x: l.cx, y: l.cy, s: k };
  game.sel = { type: 'lot', id };
  draw(); // the picture has to be taken before the browser shows this view, so it is put back at once
  c.width = Math.round(w * 2); c.height = Math.round(h * 2);
  const g = c.getContext('2d'), cw = Math.min(w, box.w) * px, ch = Math.min(h, box.h) * px;
  for (const from of [$('ground'), $('water'), canvas, $('air')]) if (from.width) { const r = from.width / (box.w * px); g.drawImage(from, (box.w * px - cw) / 2 * r, (box.h * px - ch) / 2 * r, cw * r, ch * r, 0, 0, c.width, c.height); }
  view = was; game.sel = sel;
  draw();
  return c.toDataURL('image/jpeg', 0.85);
}
/** The map glides to a place and comes in to `scale`. `then` runs once it is there. */
let flight = 0;
const still = matchMedia('(prefers-reduced-motion: reduce)');
function fly([x, y], scale) {
  const from = { ...view }, to = { x, y, s: Math.min(maxScale(), Math.max(minScale(), scale)) }, id = ++flight || (flight = 1), t0 = performance.now(), MS = 850;
  const near = Math.hypot(to.x - from.x, to.y - from.y) * view.s < 4 && Math.abs(to.s - from.s) < 0.3;
  if (window.__hold || still.matches || near) { view = to; clampView(); draw(); return; }
  const go = (t) => {
    if (flight !== id) return;
    const k = Math.min(1, (t - t0) / MS), e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2, s = from.s * (to.s / from.s) ** e;
    const m = Math.abs(to.s - from.s) < 0.01 ? e : (1 / from.s - 1 / s) / (1 / from.s - 1 / to.s); // the place slides in evenly while the scale changes
    view = { x: from.x + (to.x - from.x) * m, y: from.y + (to.y - from.y) * m, s };
    draw();
    if (k < 1) requestAnimationFrame(go);
  };
  requestAnimationFrame(go);
}
/** Stop at a lot: the map comes in close, above the card about it. */
function goSee(id) {
  const l = game.lots[id];
  if (!l) return;
  closeAll();
  game.sel = { type: 'lot', id };
  const again = hideReport();
  openVisit(id, again);
  refreshPanel();
  fly([l.cx, l.cy], 13);
}
$('site-body').addEventListener('click', (ev) => {
  const tb = ev.target.closest('[data-town]');
  if (tb) {
    if (tb.disabled || game.phase !== 'sell' || game.sim.over) return;
    const then = townAct(tb.dataset.town);
    if (then.grow) { planGrowth(); return; }
    if (then.visit != null) { goSee(then.visit); return; }
    if (tb.dataset.town.startsWith('place:')) { closeAll(); const p = additions().find((a) => a.id === tb.dataset.town.slice(6))?.p; if (p) fly([p.x, p.y], 9); } // show the player where it went
    syncServices();
    refreshPanel();
    if (then.rules) showRules();
    const word = lastWord();
    if (word) toast(word);
    return;
  }
  const make = ev.target.closest('[data-build]')?.dataset.build;
  if (make) {
    const spots = buildSpots();
    closeAll();
    if (make === 'road') { refreshPanel(); $('road').click(); return; }
    if (make.startsWith('open:')) { const l = game.lots[+make.slice(5)]; game.sel = { type: 'lot', id: l.id }; fly([l.cx, l.cy], 11); }
    else if (make === 'back') { const it = (spots.back.type === 'seg' ? game.segs : game.links)[spots.back.id]; game.sel = { type: spots.back.type, id: it.id }; fly(it.pts[it.pts.length >> 1], 9); }
    else { const id = spots[make === 'marina' ? 'marina' : 'rest'], l = game.lots[id]; game.sel = { type: 'lot', id }; if (!l.sold) shoreAct(make === 'marina' ? 'marina' : 'rest', id); fly([l.cx, l.cy], 11); }
    openLot();
    refreshPanel();
    return;
  }
  const b = ev.target.closest('[data-act]');
  if (!b || b.disabled || game.phase !== 'sell' || b.closest('#sell-pick, #pick')) return;
  if (b.dataset.act === 'namelake') { closeAll(); refreshPanel(); askName('lake', named); return; }
  const [kind, what] = b.dataset.act.split('-');
  if (kind === 'plant') plantBuy(what);
  else if (kind === 'layall') layAll(what);
  refreshPanel();
});
$('page').addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset.rate) { rateSet(t.dataset.rate, +t.value); $('page').querySelector(`[data-ratecell="${t.dataset.rate}"]`).textContent = `${(+t.value * 100).toFixed(2)}%`; }
});
$('page').addEventListener('pointerdown', (ev) => { if (ev.target.type === 'range') sliding = true; });
addEventListener('pointerup', () => { if (sliding) { sliding = false; refreshPanel(); } });
$('clock').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-speed]');
  if (!b) return;
  closeVisit(false);
  if (b.dataset.speed !== '0') closeReport(false); // playing on puts away a report left open behind the map
  setSpeed(b.dataset.speed);
  refreshPanel();
});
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
  go.innerHTML = `<h2>Bankrupt</h2><p>Three months below zero. Most people at once: ${fmt(Math.max(0, ...game.sim.history.map((r) => r.pop)))}.</p>`;
}
let lastT = 0, drawnStage = '', drawnAt = 0;
const REDRAW_MS = 450; // the map itself is redrawn for a new building stage at most this often
function frame(t) {
  requestAnimationFrame(frame);
  if (window.__hold) return; // tests step the clock themselves
  const dt = Math.min(0.25, (t - lastT) / 1000);
  lastT = t;
  tick(dt);
}
/** `dt` seconds pass: the calendar, then what moves on the map. */
function tick(dt) {
  if (game.phase !== 'sell' || !game.sim || !game.speed || game.sim.over || sliding) return;
  runClock(dt);
  lively.step(dt, game.speed);
  const now = performance.now(), stageNow = lively.stage();
  if (stageNow !== drawnStage && (window.__hold || now - drawnAt > REDRAW_MS)) {
    drawnStage = stageNow; drawnAt = now;
    if (lowWater()) paintTerrain();
    draw(); // also draws what moves
  } else lively.draw(toScreen, view.s);
}
function runClock(dt) {
  if (game.phase !== 'sell' || !game.sim || !game.speed || game.sim.over || sliding) return;
  const from = game.sim.day;
  const made = advance(game.sim, dt * game.speed * (DAYS_PER_YEAR / REAL_SECONDS_PER_YEAR));
  if (made.length) {
    applyPrices(); // lot prices move with the size of the town
    showFill();
    const news = game.sim.events.filter((e) => e.day > from).map(newsText).filter(Boolean).slice(0, 3);
    const reported = reportDue(made);
    if (!reported) toast([reportToast(made[made.length - 1]), ...news].join('<br>'));
    lastCalls(!reported);
    refreshPanel();
  } else {
    showClock();
    if (game.sim.town && askKey(game.sim) !== asked) refreshPanel();
  }
}
initReport({
  show: (id) => { game.sel = { type: 'lot', id }; openLot(); fly([game.lots[id].cx, game.lots[id].cy], 11); refreshPanel(); },
  todo: () => openStops(),
  changed: () => { if (game.phase === 'sell') updateHud(); },
  closed: afterReport,
  photo: lotPhoto,
});
initVisit({ back: showReport, changed: () => { if (game.phase === 'sell') refreshPanel(); } });
initShell({ draw: () => dem && draw(), refresh: () => refreshPanel(), fly, lake: () => lake, dam: () => dam, dem: () => dem, busy: () => busy || tool.on });
requestAnimationFrame(frame);
window.__lively = lively; window.__tick = tick; // test hooks
window.__report = { due: reportDue, open: reportOpen };
window.__game = game; // tests and debugging
window.__plan = { dockOf, spotOf, slipsFor, setAllB, additions, addB, dropB, layB, dragHandle, linkHandles, missingFor, buildTo, layTo, layAll, plantBuy, planGrowth, tapDam: (x, y) => newDam(x, y), advance: (d) => { const m = advance(game.sim, d); if (m.length) { applyPrices(); showFill(); } refreshPanel(); return m; }, refresh: () => refreshPanel() };

// ---------- entry ----------
export async function openSite(lat, lon) {
  $('site-title').textContent = '';
  resetGame();
  showPhase();
  dem = null;
  dam = null;
  terr = null;
  lake = null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  $('budget').innerHTML = '';
  $('warn').textContent = '';
  lake = null;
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
    await waitForPhoto(d);
    dem = d;
    dem.town = nearestTown(lat, lon).replace(/^Near /, '');
    $('site-title').textContent = nearestTown(lat, lon);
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
  return { lat: dem.lat, lon: dem.lon, size: dem.size, ft: curFt, dam: copyDam(dam), lake };
}

/** Reopen a saved game: rebuild terrain, lake and lots from the saved spot and dam, then lay the saved state on top.
 *  Returns { ok: true } or { ok: false, why }. */
export async function resumeSite(s) {
  $('site-title').textContent = '';
  resetGame();
  showPhase();
  dem = dam = terr = lake = null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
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
    await waitForPhoto(d);
    dem = d;
    dem.town = nearestTown(lat, lon).replace(/^Near /, '');
    $('site-title').textContent = nearestTown(lat, lon);
  } catch (e) {
    return fail('Could not load elevation data. Check your connection and try again.');
  }
  drawBase();
  curFt = s.site.ft;
  maxFt = 60;
  dam = copyDam(s.site.dam);
  wallMask = damCells(dem, dam);
  fitView(dem.n / 2, dem.n / 2, 420);
  render();
  const why = applySave(game, s, { applyPrices, syncServices, damCost: (lake?.damCost || 0) + (lake?.spillCost || 0), acres: lake?.acres || 0 });
  if (why) return fail(why);
  // The lake as it was when the land was bought, whatever the flood rules say today.
  if (s.lake.n !== dem.n * dem.n) return fail('This save does not fit the terrain data, so it cannot be opened.');
  lake.water = unrle(s.lake.water, s.lake.n);
  lake.level = s.lake.level;
  lake.spill = null;
  lake.status = 'ok';
  game.dem = dem; // what the drawing of docks and yards looks at; roads are not re-routed after buying
  game.net = { water: lake.water };
  const f = game.filling, damNow = f?.dam || dam; // roads already follow a bigger lake's new dam while it fills
  mendDamRoads(walls(damNow), f?.final || lake.water, damCells(dem, damNow));
  checkFlood(dem, lake);
  paintTerrain();
  showFill();
  showPhase();
  fitLake();
  named();
  setBusy(null);
  offerNames(named);
  return { ok: true };
}
