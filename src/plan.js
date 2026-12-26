// Game state and screens for milestone 2: starter grant, lot sizing, suggested roads, selling lots.
// Terrain/lake/view state stays in site.js; this module holds the money, the plat (lots + roads),
// what is drawn on top of the terrain, and the panel text.
import { data } from './data.js';
import {
  STARTER_GRANT, FOUR_LANE_MOVE_PER_MILE, M_PER_MILE,
  LOT_PRESETS, LOT_MIN_FT, LOT_MAX_FT, lotDepthFt, PREMIUM_PENINSULA, PREMIUM_VIEW, M_PER_FT,
} from './constants.js';
import { shoreLoops, layoutLots, floodedRoads } from './lots.js';
import { routeNetwork } from './network.js';
import { hydrology } from './flood.js';
import { roadCost, platTotals as totals, purchase } from './economy.js';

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
  lots: [], segs: [], links: [], runs: [], depthFt: 200, noPublicRoad: false, unreachableLots: 0,
  loops: null,
  flood: null, // flooded roads under the current lake
  sel: null, // { type: 'lot' | 'seg', id }
  income: 0,
};

export function resetGame() {
  Object.assign(game, {
    phase: 'dam', cash: game.grant, lots: [], segs: [], links: [], runs: [], loops: null, flood: null, sel: null, income: 0,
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

// ---------- plat: lots, road pieces behind them, connecting roads ----------
const M_PER_FT_ = 0.3048;

/** Mark what is still in the plan. A road piece is in the plan only if it and everything between it and the
 *  public road (earlier pieces in its run, connecting roads) has not been dropped, and it can be reached at all. */
function accessSeg(id, out) {
  const s = game.segs[id], run = game.runs[s.run];
  if (run.unreachable) { out.bad = true; return out; }
  const [a, b] = [Math.min(run.attach, s.idx), Math.max(run.attach, s.idx)];
  for (let i = a; i <= b; i++) out.segs.add(run.segs[i]);
  if (run.link >= 0) accessLink(run.link, out);
  return out;
}
function accessLink(id, out) {
  if (out.links.has(id)) return out;
  out.links.add(id);
  const l = game.links[id];
  if (l.parent?.type === 'seg') accessSeg(l.parent.id, out);
  else if (l.parent?.type === 'link') accessLink(l.parent.id, out);
  return out;
}
const newAccess = () => ({ segs: new Set(), links: new Set(), bad: false });
export function accessOf(sel) {
  const out = newAccess();
  if (sel.type === 'lot') accessSeg(game.lots[sel.id].seg, out);
  else if (sel.type === 'seg') accessSeg(sel.id, out);
  else accessLink(sel.id, out);
  return out;
}
function computeActive() {
  for (const s of game.segs) {
    const a = accessSeg(s.id, newAccess());
    s.active = !a.bad && [...a.segs].every((i) => game.segs[i].planned) && [...a.links].every((i) => game.links[i].planned);
  }
  for (const l of game.links) {
    const a = accessLink(l.id, newAccess());
    l.active = !a.bad && [...a.links].every((i) => game.links[i].planned) && [...a.segs].every((i) => game.segs[i].planned);
  }
  for (const l of game.lots) l.active = game.segs[l.seg].active;
}

function rasterPolys(n, polys, lineWidth) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = g.strokeStyle = '#000';
  g.lineWidth = lineWidth;
  for (const poly of polys) {
    g.beginPath();
    poly.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    if (lineWidth > 2) g.closePath();
    if (lineWidth > 2) g.fill(); else g.stroke();
  }
  const px = g.getImageData(0, 0, n, n).data;
  const m = new Uint8Array(n * n);
  for (let i = 0; i < m.length; i++) m[i] = px[i * 4 + 3] > 20 ? 1 : 0;
  return m;
}

export function layoutPlat(dem, lake, wallCells) {
  const { n } = dem;
  const wall = new Uint8Array(n * n);
  for (const i of wallCells) wall[i] = 1;
  if (!game.loops) game.loops = shoreLoops(lake.water, n);
  const blocked = (i) => lake.water[i] === 1 || wall[i] === 1 || (dem.noBuild && dem.noBuild[i] === 1) ||
    (dem.roadMask && dem.roadMask[i] === 1);
  const r = layoutLots({
    n, cell: dem.cell, elev: dem.elev, water: lake.water, level: lake.level,
    blocked, loops: game.loops, frontageFt: game.frontageFt,
  });
  game.lots = r.lots; game.segs = r.segs; game.depthFt = r.depthFt;
  game.sel = null;

  // group the pieces into runs (pieces joined end to end), then route them into one network
  const byRun = new Map();
  for (const s of game.segs) (byRun.get(s.run) || byRun.set(s.run, []).get(s.run)).push(s);
  const runList = [...byRun.keys()].sort((a, b) => a - b).map((k) => byRun.get(k).sort((a, b) => a.idx - b.idx));
  const lotMask = rasterPolys(n, game.lots.map((l) => l.poly), 3);
  const existing = rasterPolys(n, (dem.roads || []).map((rd) => Array.from(rd.xs, (x, i) => [x, rd.ys[i]])), 1.3);
  for (let i = 0; i < existing.length; i++) if (lake.water[i]) existing[i] = 0;
  const net = routeNetwork({
    n, cell: dem.cell, elev: dem.elev, acc: hydrology(dem).acc, level: lake.level,
    water: lake.water, wall, noBuild: dem.noBuild || new Uint8Array(n * n), lotMask, existing,
    runs: runList.map((segs) => ({ pieces: segs.map((s) => ({ id: s.id, pts: s.pts })) })),
  });
  game.noPublicRoad = net.noPublicRoad;
  game.links = net.links.map((l) => ({
    id: l.id, pts: l.pts, run: l.run, parent: l.parent,
    lengthFt: l.lengthM / M_PER_FT_, newLengthFt: l.newLengthM / M_PER_FT_, planned: true, built: false, active: true,
    stub: l.newLengthM < 3 && l.lengthM < 80, // roads that merely touch: kept in the network, not drawn or pickable
  }));
  game.runs = runList.map((segs, ri) => ({
    segs: segs.map((s) => s.id), attach: net.attach[ri] || 0, unreachable: net.unreachable.includes(ri),
    link: game.links.find((l) => l.run === ri)?.id ?? -1,
  }));
  game.unreachableLots = game.lots.filter((l) => game.runs[game.segs[l.seg].run].unreachable).length;
  computeActive();
}

const activeSegs = () => game.segs.filter((s) => s.active);
const activeLinks = () => game.links.filter((l) => l.active);
export const activeLots = () => game.lots.filter((l) => l.active);

export const segCost = (s) => roadCost(s.lengthFt);
export const linkCost = (l) => roadCost(l.newLengthFt);
export const platTotals = () => totals(activeLots(), activeSegs(), activeLinks());

/** Cost of everything bought up front (land under the lake + dam + moving 4-lane roads + shore land). */
export function purchaseTotal(lake) {
  const t = platTotals();
  return purchase({
    grant: game.grant, damCost: lake.cost, moveCost: game.flood?.moveCost || 0,
    landCost: game.phase === 'dam' ? 0 : t.landCost,
  });
}

export function buy(lake) {
  const p = purchaseTotal(lake);
  if (p.total > game.grant) return false;
  game.cash = p.left;
  game.phase = 'sell';
  game.sel = null;
  return true;
}

const itemCost = (it) => (it.kind === 'link' ? linkCost(game.links[it.id]) : segCost(game.segs[it.id]));
/** Road pieces and connecting roads that must still be built before `sel` is joined to the public road. */
export function missingFor(sel) {
  const a = accessOf(sel);
  const items = [];
  for (const i of a.links) if (!game.links[i].built) items.push({ kind: 'link', id: i });
  for (const i of a.segs) if (!game.segs[i].built) items.push({ kind: 'seg', id: i });
  return { items, cost: items.reduce((c, it) => c + itemCost(it), 0), links: items.filter((i) => i.kind === 'link').length };
}
export function buildTo(sel) {
  const m = missingFor(sel);
  if (!m.items.length || game.cash < m.cost) return false;
  game.cash -= m.cost;
  for (const it of m.items) (it.kind === 'link' ? game.links : game.segs)[it.id].built = true;
  return true;
}
export function sellLot(id) {
  const l = game.lots[id];
  if (!l || l.sold || !l.active || missingFor({ type: 'lot', id }).items.length) return false;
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
/** Cheapest road bill before the very first lot can be sold (so the player can never be stuck with no way to earn). */
export function firstSaleCost() {
  let best = Infinity;
  for (const l of activeLots()) best = Math.min(best, missingFor({ type: 'lot', id: l.id }).cost);
  return best === Infinity ? 0 : best;
}
export const readyCount = () => game.lots.filter((l) => l.active && !l.sold && !missingFor({ type: 'lot', id: l.id }).items.length).length;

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
  const near = (pts, sel, ok) => {
    if (!ok) return;
    for (let i = 1; i < pts.length; i++) {
      const d = distSeg(cx, cy, pts[i - 1], pts[i]);
      if (d < bd) { bd = d; best = sel; }
    }
  };
  const lotsPhase = game.phase === 'lots';
  for (const s of game.segs) near(s.pts, { type: 'seg', id: s.id }, lotsPhase ? !game.runs[s.run].unreachable : s.active);
  for (const l of game.links) near(l.pts, { type: 'link', id: l.id }, !l.stub && (lotsPhase || l.active));
  if (best) return best;
  for (const l of game.lots) {
    if (!l.active) continue;
    if (Math.abs(l.cx - cx) < 40 && Math.abs(l.cy - cy) < 40 && inPoly(cx, cy, l.poly)) return { type: 'lot', id: l.id };
  }
  return null;
}
const itemOf = (sel) => (sel.type === 'link' ? game.links[sel.id] : game.segs[sel.id]);
export function toggleItem(sel) {
  if (game.phase !== 'lots' || sel.type === 'lot') return;
  itemOf(sel).planned = !itemOf(sel).planned;
  computeActive();
}
/** How many lots would be cut off from the public road if this piece were dropped. */
function lotsCutBy(sel) {
  const it = itemOf(sel);
  if (!it.planned) return 0;
  const before = activeLots().length;
  it.planned = false; computeActive();
  const after = activeLots().length;
  it.planned = true; computeActive();
  return before - after;
}

// ---------- drawing (on top of terrain; `s` = CSS px per cell) ----------
const KIND_FILL = { peninsula: 'rgba(255,196,64,0.8)', view: 'rgba(196,140,255,0.8)' };
function pathOf(ctx, toScreen, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
}
function strokeRoad(ctx, toScreen, item, rw, kind, lotsPhase) {
  pathOf(ctx, toScreen, item.pts);
  const link = kind === 'link';
  if (!item.active) {
    if (!lotsPhase) return;
    ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
  } else if (item.built) {
    ctx.strokeStyle = '#2b2f33'; ctx.lineWidth = rw + 1; ctx.stroke();
    ctx.strokeStyle = '#8b9096'; ctx.lineWidth = rw; ctx.stroke();
    ctx.setLineDash([rw * 1.5, rw * 1.5]); ctx.strokeStyle = '#f2d95c'; ctx.lineWidth = Math.max(0.8, rw * 0.18); ctx.stroke(); ctx.setLineDash([]);
  } else {
    ctx.strokeStyle = 'rgba(20,20,20,0.6)'; ctx.lineWidth = rw + 1.5; ctx.stroke();
    ctx.setLineDash([rw * 1.6, rw * 1.1]); ctx.strokeStyle = link ? '#8fe3ff' : '#ffd36b'; ctx.lineWidth = rw; ctx.stroke(); ctx.setLineDash([]);
  }
}
export function drawPlat(ctx, toScreen, s) {
  drawFlood(ctx, toScreen, s);
  if (game.phase === 'dam') return;
  const sell = game.phase === 'sell';
  const lotsPhase = !sell;
  const detail = s * 3 >= 5; // lots big enough to outline
  for (const l of game.lots) {
    const seg = game.segs[l.seg];
    if (sell && !l.active) continue;
    ctx.beginPath();
    l.poly.forEach((p, i) => { const [x, y] = toScreen(p[0], p[1]); (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); });
    ctx.closePath();
    if (!l.active) {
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
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const rw = Math.max(1.6, 0.9 * s); // 9 m road
  for (const l of game.links) if (!l.stub) strokeRoad(ctx, toScreen, l, rw, 'link', lotsPhase);
  for (const seg of game.segs) {
    if (game.runs[seg.run].unreachable && sell) continue;
    strokeRoad(ctx, toScreen, seg, rw, 'seg', lotsPhase);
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
  } else if (sel) {
    const it = itemOf(sel);
    pathOf(ctx, toScreen, it.pts);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = rw + 6; ctx.globalAlpha = 0.9; ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ff8a00'; ctx.lineWidth = rw + 2; ctx.stroke();
    ctx.setLineDash([rw * 1.6, rw * 1.1]); ctx.strokeStyle = it.built ? '#8b9096' : sel.type === 'link' ? '#8fe3ff' : '#ffd36b'; ctx.lineWidth = rw; ctx.stroke(); ctx.setLineDash([]);
  }
}

function drawFlood(ctx, toScreen) {
  const f = game.flood;
  if (!f?.runs.length) return;
  ctx.lineCap = 'round';
  for (const r of f.runs) {
    pathOf(ctx, toScreen, r.pts);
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
    stat('Roads', `${fmt(t.roadFt / 5280, 2)} mi`),
    stat('Sales value', money(t.potential)),
  ].join('');
}

export function budgetLots(lake) {
  const t = platTotals();
  const p = purchaseTotal(lake);
  let h = row('Starter grant (never repaid)', usd(game.grant));
  h += row('Dam, flooded land, surveys', `&minus;${usd(p.dam)}`);
  if (p.move > 0) h += row('Moving 4-lane road', `&minus;${usd(p.move)}`);
  h += row(`Shore land for ${fmt(t.lots)} lots (${fmt(t.acres, 1)} ac)`, `&minus;${usd(t.landCost)}`);
  h += row('Cash after buying', usd(p.left), p.left < 0 ? 'bad' : 'good');
  h += `<p class="hint">Roads are paid for as you build them, not today: ${fmt(t.lotRoadFt / 5280, 2)} mi behind the lots (${money(t.lotRoadCost)}) plus ${fmt(t.linkFt / 5280, 2)} mi of connecting road (${money(t.linkCost)}). A lot sells once a road links it to a public road.</p>`;
  if (game.noPublicRoad) h += '<p class="hint bad">No public road is known within about 2 km (the map only holds larger roads). Assumption: the network joins the outside world at its largest road group, and that link costs nothing.</p>';
  if (game.unreachableLots) h += `<p class="hint bad">${fmt(game.unreachableLots)} lots have no sensible way to a road (the lake or steep ground is in the way) and were left out.</p>`;
  const first = firstSaleCost();
  h += row('Road bill for the first sale', usd(first), p.left < first ? 'bad' : '');
  const stuck = p.left >= 0 && p.left < first;
  if (stuck) h += '<p class="hint bad">The cash left after buying would not cover the cheapest road to a first sale, so the game could not start. Choose a smaller lake or fewer lots, or drop far-away roads.</p>';
  if (p.left < 0) h += '<p class="hint bad">Over budget. Choose bigger or fewer lots, or drop road pieces.</p>';
  return { html: h, left: p.left - (stuck ? 1e12 : 0), total: p.total, first };
}

export function sellStats() {
  const lots = activeLots(), sold = lots.filter((l) => l.sold).length;
  const roads = [...activeSegs(), ...activeLinks()];
  return [
    stat('Cash', money(game.cash)),
    stat('Lots sold', `${sold} / ${lots.length}`),
    stat('Ready to sell', fmt(readyCount())),
    stat('Roads built', `${roads.filter((r) => r.built).length} / ${roads.length}`),
    stat('Sales so far', money(game.income)),
    stat('Still for sale', money(lots.filter((l) => !l.sold).reduce((a, l) => a + l.price, 0))),
  ].join('');
}

const KIND_NAME = { peninsula: `Peninsula lot (+${Math.round((PREMIUM_PENINSULA - 1) * 100)}%)`, view: `Hilltop view (+${Math.round((PREMIUM_VIEW - 1) * 100)}%)` };
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;

function buildLine(sel) {
  const m = missingFor(sel);
  if (!m.items.length) return { text: 'Joined to a public road.', btn: '' };
  const many = m.items.length > 1;
  const what = many ? `${plural(m.items.length, 'road piece')}${m.links ? `, ${plural(m.links, 'connecting road')}` : ''}` : (m.links ? 'a connecting road' : 'its road');
  const ok = game.cash >= m.cost;
  return {
    text: `Needs ${what} first (${usd(m.cost)}).${ok ? '' : ' <span class="bad">Not enough cash yet.</span>'}`,
    btn: `<div class="actions"><button data-act="build" ${ok ? '' : 'disabled'}>${many ? 'Build road to here' : 'Build road'} ${usd(m.cost)}</button></div>`,
  };
}

/** Card for the selected lot or road. Buttons carry data-act for site.js to wire. */
export function pickCard() {
  const sel = game.sel;
  if (!sel) {
    return game.phase === 'lots'
      ? '<p class="hint">Tap a road (yellow = behind the lots, blue = connecting) to drop it or add it back. Tap a lot to see its price.</p>'
      : '<p class="hint">Tap a lot or road to build the way to it. A lot sells once a built road joins it to a public road.</p>';
  }
  if (sel.type === 'lot') {
    const l = game.lots[sel.id];
    let h = `<div class="card"><b>${usd(l.price)}</b> &middot; ${fmt(l.acres, 2)} acres &middot; ${fmt(game.frontageFt)} ft on the water`;
    if (l.kind) h += `<div class="tag">&#9733; ${KIND_NAME[l.kind]}</div>`;
    if (game.phase === 'sell') {
      if (l.sold) h += '<div class="sub">Sold. A family is moving in soon (later milestone).</div>';
      else {
        const b = buildLine(sel);
        h += b.btn ? `<div class="sub">${b.text}</div>${b.btn}` : `<div class="actions"><button data-act="sell">Sell for ${usd(l.price)}</button></div>`;
      }
    }
    return h + '</div>';
  }
  const it = itemOf(sel);
  const isLink = sel.type === 'link';
  let h;
  if (isLink) {
    h = `<div class="card"><b>Connecting road</b> &middot; ${fmt(it.lengthFt)} ft, ${fmt(it.newLengthFt)} ft new`;
    const opens = game.lots.filter((l) => l.active && accessSeg(l.seg, newAccess()).links.has(it.id));
    h += `<div class="sub">${usd(linkCost(it))} to build. Opens ${plural(opens.length, 'lot')} (${money(opens.reduce((a, l) => a + l.price, 0))} of sales). Follows gentle ground and goes around ravines and the shore.</div>`;
  } else {
    const val = it.lots.reduce((a, id) => a + game.lots[id].price, 0);
    h = `<div class="card"><b>Road behind lots</b> &middot; ${fmt(it.lengthFt)} ft &middot; serves ${plural(it.lots.length, 'lot')} (${money(val)})`;
    h += `<div class="sub">${usd(segCost(it))} to build.</div>`;
  }
  if (game.phase === 'lots') {
    const cut = lotsCutBy(sel);
    h += it.planned
      ? `<div class="sub">${cut ? `Dropping it cuts off ${plural(cut, 'lot')}${isLink ? ' beyond it' : ''}; their land leaves the plan.` : 'Dropping it removes nothing else.'}</div>`
      : '<div class="sub">Dropped. Add it back to get its lots.</div>';
    h += `<div class="actions"><button data-act="toggle" class="ghost">${it.planned ? 'Drop this road' : 'Add it back'}</button></div>`;
  } else if (it.built) h += '<div class="sub">Built.</div>';
  else { const b = buildLine(sel); h += b.btn || ''; if (b.btn) h = h.replace(/<div class="sub">[^<]*<\/div>/, ''); }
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
