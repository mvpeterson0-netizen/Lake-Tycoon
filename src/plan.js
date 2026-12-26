// Game state and screens for milestone 2: starter grant, lot sizing, suggested roads, selling lots.
// Terrain/lake/view state stays in site.js; this module holds the money, the plat (lots + roads),
// what is drawn on top of the terrain, and the panel text.
import { data } from './data.js';
import {
  STARTER_GRANT, RING_LAND_COST_PER_ACRE, ROAD_COST_PER_FT, FOUR_LANE_MOVE_PER_MILE, M_PER_MILE,
  LOT_PRESETS, LOT_MIN_FT, LOT_MAX_FT, lotDepthFt, PREMIUM_PENINSULA, PREMIUM_VIEW, M_PER_FT,
} from './constants.js';
import { shoreLoops, layoutLots, floodedRoads } from './lots.js';

const EARTH_C = 40075016.686;
export const fmt = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
export const usd = (v) => `${v < 0 ? '-' : ''}$${fmt(Math.abs(Math.round(v)))}`;
export const money = (v) => {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  return a >= 1e6 ? `${s}$${fmt(a / 1e6, 2)}M` : `${s}$${fmt(Math.round(a / 1000))}k`;
};

export const game = {
  phase: 'dam', // 'dam' -> 'lots' -> 'sell'
  grant: STARTER_GRANT,
  cash: STARTER_GRANT,
  frontageFt: 100,
  lots: [], segs: [], depthFt: 200,
  loops: null,
  flood: null, // flooded roads under the current lake
  sel: null, // { type: 'lot' | 'seg', id }
  income: 0,
};

export function resetGame() {
  Object.assign(game, {
    phase: 'dam', cash: game.grant, lots: [], segs: [], loops: null, flood: null, sel: null, income: 0,
  });
}

// ---------- existing roads in site coordinates ----------
/** Convert map roads near the site to cell coordinates; build a mask of cells that are on a road. */
export function prepRoads(dem) {
  dem.roads = [];
  dem.roadMask = null;
  if (!data.ready) return;
  const mercPerCell = dem.cell / (EARTH_C * Math.cos((dem.lat * Math.PI) / 180));
  const x1 = dem.mercX0 + dem.n * mercPerCell, y1 = dem.mercY0 + dem.n * mercPerCell;
  for (const set of [data.major, data.minor]) {
    for (const l of data.query(set, dem.mercX0, dem.mercY0, x1, y1)) {
      const xs = new Float64Array(l.xs.length), ys = new Float64Array(l.ys.length);
      for (let i = 0; i < xs.length; i++) {
        xs[i] = (l.xs[i] - dem.mercX0) / mercPerCell;
        ys[i] = (l.ys[i] - dem.mercY0) / mercPerCell;
      }
      dem.roads.push({ cls: l.cls, xs, ys });
    }
  }
  if (!dem.roads.length) return;
  const c = document.createElement('canvas');
  c.width = c.height = dem.n;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.strokeStyle = '#000';
  g.lineWidth = 3.2; // about 32 m: lots keep clear of existing roads
  for (const r of dem.roads) {
    g.beginPath();
    for (let i = 0; i < r.xs.length; i++) (i ? g.lineTo : g.moveTo).call(g, r.xs[i], r.ys[i]);
    g.stroke();
  }
  const px = g.getImageData(0, 0, dem.n, dem.n).data;
  const mask = new Uint8Array(dem.n * dem.n);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > 20 ? 1 : 0;
  dem.roadMask = mask;
}

/** Roads the lake would flood, and what moving the major (4-lane) ones costs. */
export function checkFlood(dem, lake) {
  const none = { runs: [], fourLaneMi: 0, otherMi: 0, moveCost: 0 };
  if (!dem.roads?.length || !lake || lake.status !== 'ok') return (game.flood = none);
  const f = floodedRoads(dem.roads, lake.water, dem.n, dem.cell);
  // ASSUMPTION: classes motorway + trunk are the 4-lane roads Michael wants players to pay to move.
  // Primary and secondary roads (2-lane) that get flooded are simply lost for now, at no cost.
  const fourLaneMi = (f.byClass[0] + f.byClass[1]) / M_PER_MILE;
  const otherMi = (f.byClass[2] + f.byClass[3]) / M_PER_MILE;
  game.flood = { runs: f.runs, fourLaneMi, otherMi, moveCost: fourLaneMi * FOUR_LANE_MOVE_PER_MILE };
  return game.flood;
}

// ---------- plat ----------
export function layoutPlat(dem, lake, wallCells) {
  const wall = new Uint8Array(dem.n * dem.n);
  for (const i of wallCells) wall[i] = 1;
  if (!game.loops) game.loops = shoreLoops(lake.water, dem.n);
  const blocked = (i) => lake.water[i] === 1 || wall[i] === 1 || (dem.noBuild && dem.noBuild[i] === 1) ||
    (dem.roadMask && dem.roadMask[i] === 1);
  const r = layoutLots({
    n: dem.n, cell: dem.cell, elev: dem.elev, water: lake.water, level: lake.level,
    blocked, loops: game.loops, frontageFt: game.frontageFt,
  });
  game.lots = r.lots; game.segs = r.segs; game.depthFt = r.depthFt;
  game.sel = null;
}

const activeSegs = () => game.segs.filter((s) => s.planned);
const activeLots = () => game.lots.filter((l) => game.segs[l.seg]?.planned);

export function platTotals() {
  const lots = activeLots(), segs = activeSegs();
  const acres = lots.reduce((a, l) => a + l.acres, 0);
  const potential = lots.reduce((a, l) => a + l.price, 0);
  const roadFt = segs.reduce((a, s) => a + s.lengthFt, 0);
  return {
    lots: lots.length, acres, landCost: acres * RING_LAND_COST_PER_ACRE, potential,
    avgAcres: lots.length ? acres / lots.length : 0,
    avgPrice: lots.length ? potential / lots.length : 0,
    special: lots.filter((l) => l.kind).length,
    roadFt, roadCost: roadFt * ROAD_COST_PER_FT, segs: segs.length,
  };
}
export const segCost = (s) => s.lengthFt * ROAD_COST_PER_FT;

/** Cost of everything bought up front (land under the lake + dam + moving 4-lane roads + shore land). */
export function purchaseTotal(lake) {
  const t = platTotals();
  return { dam: lake.cost, move: game.flood?.moveCost || 0, land: game.phase === 'dam' ? 0 : t.landCost };
}

export function buy(lake) {
  const p = purchaseTotal(lake);
  const total = p.dam + p.move + p.land;
  if (total > game.grant) return false;
  game.cash = game.grant - total;
  game.segs = game.segs.filter((s) => s.planned);
  const keep = new Set(game.segs.map((s) => s.id));
  game.lots = game.lots.filter((l) => keep.has(l.seg));
  game.phase = 'sell';
  game.sel = null;
  return true;
}

export function buildRoad(id) {
  const s = game.segs[id];
  if (!s || s.built || game.cash < segCost(s)) return false;
  game.cash -= segCost(s);
  s.built = true;
  return true;
}
export function sellLot(id) {
  const l = game.lots[id];
  if (!l || l.sold || !game.segs[l.seg]?.built) return false;
  l.sold = true;
  game.cash += l.price;
  game.income += l.price;
  return true;
}
export function sellAllReady() {
  let n = 0;
  for (const l of game.lots) if (sellLot(l.id)) n++;
  return n;
}

// ---------- picking ----------
function inPoly(x, y, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  }
  return c;
}
function distSeg(px, py, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * vx + (py - a[1]) * vy) / l2)) : 0;
  return Math.hypot(px - (a[0] + t * vx), py - (a[1] + t * vy));
}
/** What is at cell (cx,cy)? `tol` = touch tolerance in cells. Roads win near their line, else lots. */
export function pick(cx, cy, tol) {
  let best = null, bd = tol;
  for (const s of game.segs) {
    if (game.phase === 'sell' && !s.planned) continue;
    for (let i = 1; i < s.pts.length; i++) {
      const d = distSeg(cx, cy, s.pts[i - 1], s.pts[i]);
      if (d < bd) { bd = d; best = { type: 'seg', id: s.id }; }
    }
  }
  if (best) return best;
  for (const l of game.lots) {
    if (game.phase === 'lots' && !game.segs[l.seg]?.planned) continue;
    if (game.phase === 'sell' && !game.segs[l.seg]?.planned) continue;
    if (Math.abs(l.cx - cx) < 40 && Math.abs(l.cy - cy) < 40 && inPoly(cx, cy, l.poly)) return { type: 'lot', id: l.id };
  }
  return null;
}
export function toggleSeg(id) {
  const s = game.segs[id];
  if (s && game.phase === 'lots') s.planned = !s.planned;
}

// ---------- drawing (on top of terrain; `s` = CSS px per cell) ----------
const KIND_FILL = { peninsula: 'rgba(255,196,64,0.8)', view: 'rgba(196,140,255,0.8)' };
export function drawPlat(ctx, toScreen, s) {
  if (game.phase === 'dam') {
    drawFlood(ctx, toScreen, s);
    return;
  }
  drawFlood(ctx, toScreen, s);
  const sell = game.phase === 'sell';
  const detail = s * 3 >= 5; // lots big enough to outline
  for (const l of game.lots) {
    const seg = game.segs[l.seg];
    const off = !seg?.planned;
    ctx.beginPath();
    l.poly.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
    ctx.closePath();
    if (off) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fill();
      continue;
    }
    if (l.sold) ctx.fillStyle = 'rgba(70,200,120,0.75)';
    else if (l.kind) ctx.fillStyle = KIND_FILL[l.kind];
    else ctx.fillStyle = sell && !seg.built ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.34)';
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = l.sold ? 'rgba(20,90,50,0.9)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  if (s > 2.2) { // house markers on sold lots
    ctx.fillStyle = '#fff';
    for (const l of game.lots) {
      if (!l.sold) continue;
      const [x, y] = toScreen(l.cx, l.cy);
      const r = Math.max(2, s * 0.9);
      ctx.fillRect(x - r, y - r * 0.6, r * 2, r * 1.3);
      ctx.fillStyle = '#c0392b';
      ctx.beginPath(); ctx.moveTo(x - r * 1.2, y - r * 0.6); ctx.lineTo(x, y - r * 1.5); ctx.lineTo(x + r * 1.2, y - r * 0.6); ctx.fill();
      ctx.fillStyle = '#fff';
    }
  }
  // roads
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const rw = Math.max(1.6, 0.9 * s); // 9 m road
  for (const seg of game.segs) {
    ctx.beginPath();
    seg.pts.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
    if (!seg.planned) {
      ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
    } else if (seg.built) {
      ctx.strokeStyle = '#2b2f33'; ctx.lineWidth = rw + 1; ctx.stroke();
      ctx.strokeStyle = '#8b9096'; ctx.lineWidth = rw; ctx.stroke();
      ctx.setLineDash([rw * 1.5, rw * 1.5]); ctx.strokeStyle = '#f2d95c'; ctx.lineWidth = Math.max(0.8, rw * 0.18); ctx.stroke(); ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = 'rgba(20,20,20,0.6)'; ctx.lineWidth = rw + 1.5; ctx.stroke();
      ctx.setLineDash([rw * 1.6, rw * 1.1]); ctx.strokeStyle = '#ffd36b'; ctx.lineWidth = rw; ctx.stroke(); ctx.setLineDash([]);
    }
  }
  // selection
  const sel = game.sel;
  if (sel?.type === 'lot') {
    const l = game.lots[sel.id];
    ctx.beginPath();
    l.poly.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
    ctx.closePath();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#ff8a00'; ctx.lineWidth = 2; ctx.stroke();
  } else if (sel?.type === 'seg') {
    const seg = game.segs[sel.id];
    ctx.beginPath();
    seg.pts.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
    ctx.strokeStyle = '#fff'; ctx.lineWidth = rw + 6; ctx.globalAlpha = 0.9; ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ff8a00'; ctx.lineWidth = rw + 2; ctx.stroke();
    ctx.setLineDash([rw * 1.6, rw * 1.1]); ctx.strokeStyle = seg.built ? '#8b9096' : '#ffd36b'; ctx.lineWidth = rw; ctx.stroke(); ctx.setLineDash([]);
  }
}

function drawFlood(ctx, toScreen, s) {
  const f = game.flood;
  if (!f?.runs.length) return;
  ctx.lineCap = 'round';
  for (const r of f.runs) {
    ctx.beginPath();
    r.pts.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
    const four = r.cls <= 1;
    ctx.strokeStyle = four ? '#ff4d4d' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = four ? 5 : 2.5;
    ctx.setLineDash(four ? [] : [4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// ---------- panel text ----------
const row = (k, v, cls = '') => `<div class="brow ${cls}"><span>${k}</span><b>${v}</b></div>`;
const stat = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;

export function budgetDam(lake) {
  const f = game.flood || { moveCost: 0, fourLaneMi: 0, otherMi: 0 };
  const left = game.grant - lake.cost - f.moveCost;
  let h = row('Starter grant (never repaid)', usd(game.grant));
  h += row('Dam, flooded land, surveys', `&minus;${usd(lake.cost)}`);
  if (f.fourLaneMi > 0.005) h += row(`Move ${fmt(f.fourLaneMi, 2)} mi of 4-lane road (red)`, `&minus;${usd(f.moveCost)}`);
  h += row('Left over', usd(left), left < 0 ? 'bad' : 'good');
  if (f.otherMi > 0.005) h += `<p class="hint">${fmt(f.otherMi, 2)} mi of smaller roads go under water. Assumption for now: they are lost at no cost.</p>`;
  if (left < 0) h += '<p class="hint bad">Over budget. Lower the dam, move it, or pick a smaller lake.</p>';
  return { html: h, left };
}

export function lotStats() {
  const t = platTotals();
  return [
    stat('Lots', fmt(t.lots)),
    stat('Avg lot', `${fmt(t.avgAcres, 2)} ac`),
    stat('Avg price', t.lots ? usd(t.avgPrice) : '–'),
    stat('Special lots', `${fmt(t.special)} ★`),
    stat('Road pieces', `${fmt(t.segs)}`),
    stat('Sales value', money(t.potential)),
  ].join('');
}

export function budgetLots(lake) {
  const t = platTotals();
  const p = purchaseTotal(lake);
  const total = p.dam + p.move + t.landCost;
  const left = game.grant - total;
  let h = row('Starter grant (never repaid)', usd(game.grant));
  h += row('Dam, flooded land, surveys', `&minus;${usd(p.dam)}`);
  if (p.move > 0) h += row('Moving 4-lane road', `&minus;${usd(p.move)}`);
  h += row(`Shore land for ${fmt(t.lots)} lots (${fmt(t.acres, 1)} ac)`, `&minus;${usd(t.landCost)}`);
  h += row('Cash after buying', usd(left), left < 0 ? 'bad' : 'good');
  h += `<p class="hint">Roads are paid for as you build them (suggested: ${fmt(t.roadFt / 5280, 2)} mi, ${money(t.roadCost)} in all). Lots sell only once their road is built.</p>`;
  if (left < 0) h += '<p class="hint bad">Over budget. Choose bigger or fewer lots, or drop road pieces.</p>';
  return { html: h, left, total };
}

export function sellStats() {
  const lots = game.lots, sold = lots.filter((l) => l.sold).length;
  const ready = lots.filter((l) => !l.sold && game.segs[l.seg].built).length;
  const built = game.segs.filter((s) => s.built).length;
  return [
    stat('Cash', money(game.cash)),
    stat('Lots sold', `${sold} / ${lots.length}`),
    stat('Ready to sell', fmt(ready)),
    stat('Roads built', `${built} / ${game.segs.length}`),
    stat('Sales so far', money(game.income)),
    stat('Still for sale', money(lots.filter((l) => !l.sold).reduce((a, l) => a + l.price, 0))),
  ].join('');
}

const KIND_NAME = { peninsula: `Peninsula lot (+${Math.round((PREMIUM_PENINSULA - 1) * 100)}%)`, view: `Hilltop view (+${Math.round((PREMIUM_VIEW - 1) * 100)}%)` };

/** Card for the selected lot or road piece. Buttons carry data-act for site.js to wire. */
export function pickCard() {
  const sel = game.sel;
  if (!sel) {
    return game.phase === 'lots'
      ? '<p class="hint">Tap a road piece to drop it (its lots go with it) or add it back. Tap a lot to see its price.</p>'
      : '<p class="hint">Tap a road piece to build it, or tap a lot to see its price. A lot can only be sold once its road is built.</p>';
  }
  if (sel.type === 'lot') {
    const l = game.lots[sel.id], seg = game.segs[l.seg];
    const ftF = fmt((game.frontageFt));
    let h = `<div class="card"><b>${usd(l.price)}</b> &middot; ${fmt(l.acres, 2)} acres &middot; ${ftF} ft on the water`;
    if (l.kind) h += `<div class="tag">&#9733; ${KIND_NAME[l.kind]}</div>`;
    if (game.phase === 'sell') {
      if (l.sold) h += '<div class="sub">Sold. A family is moving in soon (later milestone).</div>';
      else if (seg.built) h += `<div class="actions"><button data-act="sell">Sell for ${usd(l.price)}</button></div>`;
      else {
        const c = segCost(seg);
        h += `<div class="sub">Needs its road first (${fmt(seg.lengthFt)} ft, ${usd(c)}, serves ${seg.lots.length} lots).</div>`;
        h += `<div class="actions"><button data-act="build" ${game.cash < c ? 'disabled' : ''}>Build road ${usd(c)}</button></div>`;
        if (game.cash < c) h += `<div class="sub bad">Not enough cash yet.</div>`;
      }
    }
    return h + '</div>';
  }
  const seg = game.segs[sel.id];
  const val = seg.lots.reduce((a, id) => a + game.lots[id].price, 0);
  let h = `<div class="card"><b>Road piece</b> &middot; ${fmt(seg.lengthFt)} ft &middot; serves ${seg.lots.length} lots (${money(val)} of sales)`;
  if (game.phase === 'lots') {
    h += `<div class="sub">${usd(segCost(seg))} to build later. Dropping it removes its lots and their land from the plan.</div>`;
    h += `<div class="actions"><button data-act="toggle" class="ghost">${seg.planned ? 'Drop this road and its lots' : 'Add it back'}</button></div>`;
  } else if (seg.built) {
    h += '<div class="sub">Built.</div>';
  } else {
    const c = segCost(seg);
    h += `<div class="actions"><button data-act="build" ${game.cash < c ? 'disabled' : ''}>Build road ${usd(c)}</button></div>`;
    if (game.cash < c) h += `<div class="sub bad">Not enough cash yet. Sell a lot from a built road first.</div>`;
  }
  return h + '</div>';
}

export function presetChips() {
  return LOT_PRESETS.map((p) =>
    `<button class="chip${Math.abs(p.ft - game.frontageFt) < 8 ? ' on' : ''}" data-ft="${p.ft}">${p.name}<small>${p.ft} ft</small></button>`).join('');
}
export const frontageLabel = () => {
  const d = lotDepthFt(game.frontageFt);
  return `${game.frontageFt} ft wide &times; ${d} ft deep`;
};
export { LOT_MIN_FT, LOT_MAX_FT, M_PER_FT };
