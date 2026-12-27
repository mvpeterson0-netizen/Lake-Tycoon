// Game state and screens for milestone 2: starter grant, lot sizing, suggested roads, selling lots.
// Terrain/lake/view state stays in site.js; this module holds the money, the plat (lots + roads),
// what is drawn on top of the terrain, and the panel text.
import { wetness, planDock, dockPoints, waterLoops } from './docks.js';
import { data, riversFor } from './data.js';
import { PRICE_FACTOR_MIN, PRICE_FACTOR_MAX, PRICE_FACTOR_STEP,
  STARTER_GRANT,
  LOT_PRESETS, LOT_MIN_FT, LOT_MAX_FT, lotDepthFt, PREMIUM_PENINSULA, PREMIUM_VIEW, M_PER_FT, LEAVE_OUT_COST_RATIO, RAVINE_PRICE_FACTOR, STEEP_GRADE, CREEK_MIN_CATCHMENT_CELLS, ROAD_WIDTH_M,
} from './constants.js';
import { shoreLoops, layoutLots, floodedRoads } from './lots.js';
import { routeNetwork, routeThrough, shortestPath, smoothPath, waterDistance } from './network.js';
import { hydrology } from './flood.js';
import { layoutBLots } from './blots.js';
import { estimateLots, GRADE_FRONTAGE_FT } from './gradecalc.js';
import {
  inPoly, distSeg, lotFrame, polyPath, linePath, smoothLine, chainRoads, drawLawn, drawStreets, drawHouse, drawDock, drawTags,
} from './art.js';
import { lotName, landCost, askingPrice, cleanPrice, roadCost, roadExtras, platTotals as totals, purchase, fourLaneMove, openCost, firstRoadCheck } from './economy.js';
import {
  createSim, spend, buildPlant, setRate, requests, population, capacity, homesOn, valueNow, satisfaction,
  dateLabel, monthIndex, saleRate as saleChance, acceptOffer, declineOffer,
} from './sim.js';
import { syncRoads, borrow, loanRoom } from './town.js';
import { lakeUse, extraBoats } from './mood.js';
import { townLine, LEDGER_LINES, LEDGER_COSTS } from './townui.js';
import {
  WATER_LINE_PER_FT, POWER_LINE_PER_FT, PLANT_COST, HOMES_PER_PLANT, FAIR_RATE_TOTAL, MAX_RATE, BANKRUPT_MONTHS, RESIDENTS, TOWN_RULES_ON, LOAN_LOT_SHARE, LOAN_MIN, FIRST_ROAD_WINDING,
} from './constants.js';

const EARTH_C = 40075016.686;
export const fmt = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
/** Short money, as in the tables: $450, $2.1k, $45k, $1.33M. */
export const money = (v) => {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  if (a >= 999500) return `${s}$${fmt(a / 1e6, a < 99.5e6 ? 2 : 0)}M`;
  if (a >= 9950) return `${s}$${fmt(Math.round(a / 1000))}k`;
  return a >= 1000 ? `${s}$${(a / 1000).toFixed(1).replace('.0', '')}k` : `${s}$${fmt(Math.round(a))}`;
};
/** The same without the dollar sign, for the number written on a lot: 45k, 1.2M. */
export const short = (v) => money(v).replace('$', '');

export const game = {
  phase: 'dam', // 'dam' -> 'lots' -> 'sell'
  grant: STARTER_GRANT,
  sim: null, // set when the land is bought: time, money and people (sim.js). Cash lives there from then on.
  _cash: STARTER_GRANT,
  get cash() { return this.sim ? this.sim.cash : this._cash; },
  set cash(v) { if (this.sim) this.sim.cash = v; else this._cash = v; },
  frontageFt: 100,
  bAll: false, // the player asked for B lots along the whole lake road
  priceFactor: 1, lots: [], segs: [], links: [], runs: [], depthFt: 200, noPublicRoad: false, unreachableLots: 0,
  loops: null, editWhy: '',
  flood: null, // flooded roads under the current lake
  sel: null, // { type: 'lot' | 'seg', id }
};

export function resetGame() {
  Object.assign(game, {
    sim: null, speed: 0, phase: 'dam', priceFactor: 1, bAll: false, cash: game.grant, lots: [], segs: [], links: [], runs: [], loops: null, flood: null, sel: null,
  });
}

// ---------- existing roads in site coordinates ----------
/** Convert map roads near the site to cell coordinates; build a mask of cells that are on a road. */
export function prepRoads(dem) {
  dem.roads = [];
  dem.roadMask = null;
  dem.rivers = riversFor(dem);
  if (!data.ready) return;
  const mercPerCell = dem.cell / (EARTH_C * Math.cos((dem.lat * Math.PI) / 180));
  const x1 = dem.mercX0 + dem.n * mercPerCell, y1 = dem.mercY0 + dem.n * mercPerCell;
  for (const set of [data.major, data.minor, data.local]) {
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
  game.dem = dem;
  if (!dem.roads?.length || !lake || lake.status !== 'ok') return (game.flood = none);
  const f = floodedRoads(dem.roads, lake.water, dem.n, dem.cell);
  // ASSUMPTION: classes motorway + trunk are the 4-lane roads Michael wants players to pay to move.
  // Primary and secondary roads (2-lane) that get flooded are simply lost for now, at no cost.
  game.flood = { runs: f.runs, ...fourLaneMove(f.byClass) };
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
/** A lots and most B lots sit on a road piece; a B lot can also sit on a stretch of lake road between pieces. */
const accessLot = (l, out) => (l.link != null ? accessLink(l.link, out) : accessSeg(l.seg, out));
const newAccess = () => ({ segs: new Set(), links: new Set(), bad: false });
export function accessOf(sel) {
  const out = newAccess();
  if (sel.type === 'lot') accessLot(game.lots[sel.id], out);
  else if (sel.type === 'seg') accessSeg(sel.id, out);
  else accessLink(sel.id, out);
  return out;
}
const roadIn = (l) => (l.link != null ? game.links[l.link] : game.segs[l.seg]).active;
/** A B lot the player could still add: its road is in the plan. */
const isSpare = (l) => l.row === 'B' && !l.on && roadIn(l);
export function computeActive() {
  for (const s of game.segs) {
    const a = accessSeg(s.id, newAccess());
    s.active = !a.bad && [...a.segs].every((i) => game.segs[i].planned) && [...a.links].every((i) => game.links[i].planned);
  }
  for (const l of game.links) {
    const a = accessLink(l.id, newAccess());
    l.active = !a.bad && [...a.links].every((i) => game.links[i].planned) && [...a.segs].every((i) => game.segs[i].planned);
  }
  for (const l of game.lots) l.active = roadIn(l) && (l.row !== 'B' || !!l.on);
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
  game.acres = lake.acres;
  const { n } = dem;
  const wall = new Uint8Array(n * n);
  for (const i of wallCells) wall[i] = 1;
  if (!game.loops) game.loops = shoreLoops(lake.water, n);
  const blocked = (i) => lake.water[i] === 1 || wall[i] === 1 || (dem.noBuild && dem.noBuild[i] === 1) ||
    (dem.roadMask && dem.roadMask[i] === 1);
  const r = layoutLots({
    n, cell: dem.cell, elev: dem.elev, water: lake.water, level: lake.level,
    blocked, loops: game.loops, frontageFt: game.frontageFt,
    hard: (i) => (dem.noBuild && dem.noBuild[i] === 1) || (dem.roadMask && dem.roadMask[i] === 1), wall,
  });
  game.lots = r.lots; game.segs = r.segs; game.depthFt = r.depthFt;
  for (const l of game.lots) l.suggested = l.price; // what the layout works out; l.price from here on is the asking price
  applyPrices();
  game.sel = null;

  // group the pieces into runs (pieces joined end to end), then route them into one network
  const byRun = new Map();
  for (const s of game.segs) (byRun.get(s.run) || byRun.set(s.run, []).get(s.run)).push(s);
  const runList = [...byRun.keys()].sort((a, b) => a - b).map((k) => byRun.get(k).sort((a, b) => a.idx - b.idx));
  const lotMask = rasterPolys(n, game.lots.map((l) => l.poly), 3);
  const existing = rasterPolys(n, (dem.roads || []).map((rd) => Array.from(rd.xs, (x, i) => [x, rd.ys[i]])), 1.3);
  for (let i = 0; i < existing.length; i++) if (lake.water[i]) existing[i] = 0;
  const ringC = (game.depthFt * M_PER_FT_) / dem.cell + (ROAD_WIDTH_M / 2 + 1) / dem.cell + 0.5; // where the roads behind the lots run, in cells from the water
  const shoreDist = waterDistance(lake.water, n);
  const net = routeNetwork({
    shoreDist, ringFrom: ringC - 2.5, ringTo: ringC + 2.5,
    n, cell: dem.cell, elev: dem.elev, acc: hydrology(dem).acc, level: lake.level,
    water: lake.water, wall, noBuild: dem.noBuild || new Uint8Array(n * n), lotMask, existing,
    joins: r.joins,
    runs: runList.map((segs) => ({ pieces: segs.map((s) => ({ id: s.id, pts: s.pts })) })),
  });
  game.noPublicRoad = net.noPublicRoad;
  game.dem = dem;
  game.net = { cost: net.cost, pieceAt: net.pieceAt, existing, water: lake.water, wall, shoreDist, level: lake.level, blocked };
  game.links = net.links.map((l) => ({
    id: l.id, pts: l.pts, run: l.run, parent: l.parent,
    lengthFt: l.lengthM / M_PER_FT_, newLengthFt: l.newLengthM / M_PER_FT_, planned: true, built: false, active: true,
    stub: !l.ring && l.newLengthM < 3 && l.lengthM < 18, // roads that merely touch: kept in the network, not drawn or pickable
    ring: !!l.ring, loop: !!l.loop, // a stretch of the lake road across a gap between lots
  }));
  game.runs = runList.map((segs, ri) => ({
    segs: segs.map((s) => s.id), attach: net.attach[ri] || 0, unreachable: net.unreachable.includes(ri),
    link: game.links.find((l) => l.run === ri)?.id ?? -1,
  }));
  for (const l of game.links) {
    l.attachPiece = net.links[l.id].attachPiece;
    l.via = []; l.join = null; l.ctrlIdx = [0, l.pts.length - 1];
    snapEnds(l);
    measure(l);
    l.suggested = snapshot(l);
  }
  for (const sg of game.segs) { // road pieces behind the lots: the same difficult-ground extras
    const t = terrainOf(sg.pts, () => true);
    sg.steepFt = t.steepFt; sg.creeks = t.creeks; sg.bridgeFt = t.bridgeFt; sg.extras = roadExtras(t); sg.extra = sg.extras.total;
  }
  game.unreachableLots = game.lots.filter((l) => game.runs[game.segs[l.seg].run].unreachable).length;
  computeActive();
  leaveOutCostly();
  layB();
}

// ---------- B lots: across the lake road ----------
/** Lay the B lots again after the lots or roads changed. Ones the player added, and prices they set, stay with the spot. */
export function layB() {
  if (game.phase !== 'lots') return;
  const { dem, net } = game, old = game.lots.filter((l) => l.row === 'B');
  game.lots = game.lots.filter((l) => l.row !== 'B');
  computeActive();
  const near = (game.frontageFt * M_PER_FT) / dem.cell / 2;
  const roads = [...activeSegs().map((s) => ({ type: 'seg', id: s.id, pts: s.pts, lake: true })),
    ...activeLinks().filter((l) => !l.stub).map((l) => ({ type: 'link', id: l.id, pts: l.pts, lake: l.ring }))];
  const made = layoutBLots({
    n: dem.n, cell: dem.cell, elev: dem.elev, acc: hydrology(dem).acc, level: net.level, blocked: net.blocked, shoreDist: net.shoreDist,
    roads, lots: game.lots, frontageFt: game.frontageFt,
  });
  for (const l of made) {
    const was = old.find((o) => Math.hypot(o.cx - l.cx, o.cy - l.cy) < near);
    game.lots.push({ ...l, id: game.lots.length, suggested: l.price, on: was ? was.on : game.bAll, custom: was?.custom ?? null });
  }
  applyPrices();
  computeActive();
}
/** B lots not yet in the plan: all of them, the ones along a road, or a single one. */
export function spareB(sel) {
  const lots = !sel ? game.lots.filter(isSpare) : sel.type === 'lot' ? [game.lots[sel.id]].filter(isSpare) : game.lots.filter((l) => isSpare(l) && l[sel.type] === sel.id);
  return { lots, cost: lots.reduce((a, l) => a + landCost(l), 0), value: lots.reduce((a, l) => a + l.price, 0) };
}
/** Put B lots in the plan. Before buying they join the land bill; afterwards their land is paid for now. */
export function addB(sel) {
  const { lots, cost } = spareB(sel);
  if (!lots.length) return false;
  if (game.phase === 'sell') {
    if (game.sim.over || !canPay(cost)) return false;
    spend(game.sim, 'land', cost);
  }
  for (const l of lots) l.on = true;
  computeActive();
  if (game.phase === 'sell') syncServices();
  return true;
}
/** Take B lots out again, only while planning. */
export function dropB(sel) {
  if (game.phase !== 'lots') return;
  for (const l of game.lots) if (l.row === 'B' && (!sel || (sel.type === 'lot' ? l.id === sel.id : l[sel.type] === sel.id))) l.on = false;
  computeActive();
}
export function setAllB(on) { game.bAll = on; if (on) addB(); else dropB(); }

/** The suggested plan skips a connecting road that costs more than the lots it alone opens would sell for.
 *  The player can add it back; nothing about prices changes. */
function leaveOutCostly() {
  game.leftOut = { links: 0, lots: 0, value: 0, cost: 0 };
  for (let guard = 0; guard < 50; guard++) {
    let worst = null;
    for (const l of game.links) {
      if (l.stub || l.ring || !l.planned || !l.active) continue; // the lake road itself is never left out
      const cut = game.lots.filter((x) => x.active && accessSeg(x.seg, newAccess()).links.has(l.id));
      const value = cut.reduce((a, x) => a + x.price, 0);
      const gap = linkCost(l) - value * LEAVE_OUT_COST_RATIO;
      if (gap > 0 && (!worst || gap > worst.gap)) worst = { l, gap, cut, value };
    }
    if (!worst) break;
    worst.l.planned = false;
    worst.l.autoDropped = { cost: linkCost(worst.l), lots: worst.cut.length, value: worst.value };
    computeActive();
  }
  for (const l of game.links) if (l.autoDropped) {
    game.leftOut.links++; game.leftOut.cost += l.autoDropped.cost;
  }
  game.leftOut.lots = game.lots.filter((x) => !x.active && !game.runs[game.segs[x.seg].run].unreachable).length;
  game.leftOut.value = game.lots.filter((x) => !x.active && !game.runs[game.segs[x.seg].run].unreachable).reduce((a, x) => a + x.price, 0);
}

const activeSegs = () => game.segs.filter((s) => s.active);
const activeLinks = () => game.links.filter((l) => l.active);
export const activeLots = () => game.lots.filter((l) => l.active);

export const segCost = (s) => roadCost(s.lengthFt) + (s.extra || 0);
export const linkCost = (l) => roadCost(l.newLengthFt) + (l.extra || 0);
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
  const p = purchaseTotal(lake), start = startCheck(p);
  if (!start.ok) return false;
  game.cash = p.left;
  game.phase = 'sell';
  game.sel = null;
  for (const l of game.lots) { l.sold = false; l.home = null; }
  game.sim = createSim({ cash: p.left, lots: game.lots, seed: 1 + Math.floor(Math.random() * 1e6), rules: TOWN_RULES_ON, damCost: lake.damCost + (lake.spillCost || 0), acres: lake.acres });
  if (start.loan) borrow(game.sim, start.loan);
  game.speed = 0; // starts paused so the first roads and pipes can be planned
  syncServices();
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
  if (!m.items.length || !canPay(m.cost, opensLot(m))) return false;
  spend(game.sim, 'roads', m.cost);
  for (const it of m.items) (it.kind === 'link' ? game.links : game.segs)[it.id].built = true;
  syncServices();
  return true;
}
/** Asking prices follow the suggested price, the player's all-lots setting and any price set on one lot. */
export function applyPrices() { for (const l of game.lots) l.price = askingPrice(l, game.priceFactor); }
export function setPriceFactor(f) {
  game.priceFactor = Math.round(Math.min(PRICE_FACTOR_MAX, Math.max(PRICE_FACTOR_MIN, f)) / PRICE_FACTOR_STEP) * PRICE_FACTOR_STEP;
  applyPrices();
}
/** One lot's price: a number sets it, null goes back to the suggested price (and the all-lots setting). Sold lots are not touched. */
export function setLotPrice(id, v) {
  const l = game.lots[id];
  if (!l || l.sold) return;
  const n = v == null ? null : cleanPrice(v);
  l.custom = n; // null: back to suggested
  applyPrices();
}
/** Tell the sim which lots have a road, water and power (it never looks at the road graph itself). */
export function syncServices() {
  for (const l of game.lots) {
    if (!l.active) { l.roadOk = l.water = l.power = false; continue; }
    const a = accessOf({ type: 'lot', id: l.id });
    const items = [...[...a.segs].map((i) => game.segs[i]), ...[...a.links].map((i) => game.links[i])];
    l.roadOk = !a.bad && items.every((it) => it.built);
    l.water = l.roadOk && items.every((it) => it.water);
    l.power = l.roadOk && items.every((it) => it.power);
  }
  syncRoads(game.sim, [...game.segs.map((s, i) => [`s${i}`, s]), ...game.links.map((l, i) => [`l${i}`, l])]
    .filter(([, it]) => it.active && it.built).map(([key, it]) => ({ key, ft: itemFt(it) })));
}
const lineRate = { water: WATER_LINE_PER_FT, power: POWER_LINE_PER_FT };
const itemFt = (it) => it.newLengthFt ?? it.lengthFt ?? 0;
const builtItems = () => [...activeSegs(), ...activeLinks()].filter((it) => it.built);
/** Built road pieces on the way to `sel` that still lack this utility (lines follow built roads: an assumption). */
export function linesMissing(sel, kind) {
  const a = accessOf(sel);
  const items = [...[...a.segs].map((i) => game.segs[i]), ...[...a.links].map((i) => game.links[i])].filter((it) => it.built && !it[kind]);
  return { items, cost: items.reduce((c, it) => c + itemFt(it) * lineRate[kind], 0), ft: items.reduce((c, it) => c + itemFt(it), 0) };
}
function layItems(items, kind, cost, ft) {
  if (!game.sim.plants[kind] || game.cash < cost || !items.length) return false;
  spend(game.sim, 'lines', cost);
  game.sim.lineFt[kind] += ft;
  for (const it of items) it[kind] = true;
  syncServices();
  return true;
}
export const layTo = (sel, kind) => { const m = linesMissing(sel, kind); return layItems(m.items, kind, m.cost, m.ft); };
/** Every built road piece that still lacks the line. */
export function linesAll(kind) {
  const items = builtItems().filter((it) => !it[kind]);
  return { items, cost: items.reduce((c, it) => c + itemFt(it) * lineRate[kind], 0), ft: items.reduce((c, it) => c + itemFt(it), 0) };
}
export const layAll = (kind) => { const m = linesAll(kind); return layItems(m.items, kind, m.cost, m.ft); };
export const plantBuy = (kind) => canPay(PLANT_COST[kind]) && buildPlant(game.sim, kind);
export const rateSet = (kind, v) => setRate(game.sim, kind, v);
/** The unsold lot with the cheapest road bill: { lot, cost }, cost Infinity when there is none. */
function firstLot() {
  let best = { lot: null, cost: Infinity };
  for (const l of activeLots()) {
    if (l.sold || accessOf({ type: 'lot', id: l.id }).bad) continue;
    const { cost } = missingFor({ type: 'lot', id: l.id });
    if (cost < best.cost) best = { lot: l, cost };
  }
  return best;
}
const loanable = () => (game.sim ? loanRoom(game.sim) : TOWN_RULES_ON ? activeLots().reduce((a, l) => a + l.suggested, 0) * LOAN_LOT_SHARE : 0);
/** Whether the plan on screen leaves enough to open a first lot, alone or with a day-one loan. */
export const startCheck = (p) => ({ first: firstLot().cost, ...firstRoadCheck({ left: p.left, first: firstLot().cost, room: loanable() }) });
/** Money that must stay reachable until the first lot has a road, so no spending can leave the player with nothing to sell. */
const roadHold = () => (game.phase !== 'sell' || activeLots().some((l) => l.roadOk || l.sold) ? 0 : firstLot().cost);
/** Can this be paid for now, without using up the money for the first road? `opens`: the spending is that road. */
export function canPay(cost, opens = false) {
  if (game.cash < cost) return false;
  const hold = opens ? 0 : roadHold(), room = loanable();
  return !Number.isFinite(hold) || !hold || game.cash - cost + (room >= LOAN_MIN ? room : 0) >= hold;
}
const opensLot = (m) => {
  const have = new Set(m.items.map((i) => `${i.kind}${i.id}`));
  return activeLots().some((l) => !l.sold && !l.roadOk && missingFor({ type: 'lot', id: l.id }).items.every((i) => have.has(`${i.kind}${i.id}`)));
};
/** Borrow what is missing and build the road to `sel`. */
export function borrowAndBuild(sel) {
  const m = missingFor(sel), loan = roadLoan(m.cost);
  return !!loan && borrow(game.sim, loan) && buildTo(sel);
}
function roadLoan(cost) {
  const c = game.sim?.town && firstRoadCheck({ left: Math.max(0, game.cash), first: cost + Math.max(0, -game.cash), room: loanable() });
  return c && c.ok ? c.loan : 0;
}
export const readyCount = () => game.lots.filter((l) => l.active && !l.sold && l.roadOk).length;

// ---------- editing connecting roads: snapping, re-routing through the player's points ----------
function nearestOnLine(pts, x, y) {
  let best = { d: Infinity, x: 0, y: 0 };
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / l2)) : 0;
    const px = ax + t * vx, py = ay + t * vy, d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { d, x: px, y: py };
  }
  return best;
}
const roadLine = (r) => Array.from(r.xs, (x, i) => [x, r.ys[i]]);
/** Nearest point on any road a new connecting road may join (existing public roads, road pieces, other links). */
function nearestJoin(x, y, radius, forLink) {
  let best = { d: radius, x, y, parent: undefined };
  const consider = (pts, parent) => {
    const b = nearestOnLine(pts, x, y);
    if (b.d < best.d) best = { ...b, parent };
  };
  for (const r of game.dem.roads || []) {
    // cheap reject using the first/last vertex before measuring the whole line
    consider(roadLine(r), null);
  }
  for (const s of game.segs) {
    if (!s.planned || game.runs[s.run].unreachable) continue;
    if (forLink && accessSeg(s.id, newAccess()).links.has(forLink.id)) continue;
    consider(s.pts, { type: 'seg', id: s.id });
  }
  for (const l of game.links) {
    if (l === forLink || l.stub || !l.planned) continue;
    if (forLink && accessLink(l.id, newAccess()).links.has(forLink.id)) continue;
    consider(l.pts, { type: 'link', id: l.id });
  }
  return best.parent === undefined ? null : best;
}
function parentLine(link) {
  const p = link.parent;
  if (!p) {
    const a = link.pts[0];
    let best = { d: Infinity, pts: null };
    for (const r of game.dem.roads || []) {
      const pts = roadLine(r);
      const b = nearestOnLine(pts, a[0], a[1]);
      if (b.d < best.d) best = { d: b.d, pts };
    }
    return best.pts;
  }
  return p.type === 'seg' ? game.segs[p.id].pts : game.links[p.id].pts;
}
/** Make the ends of a link sit exactly on the road it joins and on the piece it serves. */
function snapEnds(link) {
  const pl = parentLine(link);
  if (pl) { const b = nearestOnLine(pl, link.pts[0][0], link.pts[0][1]); if (b.d < 4) link.pts[0] = [b.x, b.y]; }
  const piece = game.segs[link.attachPiece];
  if (piece) {
    const e = link.pts[link.pts.length - 1];
    const b = nearestOnLine(piece.pts, e[0], e[1]);
    if (b.d < 4) link.pts[link.pts.length - 1] = [b.x, b.y];
  }
}
/** Length, new-build length and difficult ground along a path (cell units). `fresh(mid)` says whether a stretch is built new. */
function terrainOf(pts, fresh) {
  const { dem } = game, { n, cell } = dem;
  let total = 0, freshLen = 0, steepM = 0, grade = 0, creeks = 0, wasCreek = false, wetM = 0;
  const acc = hydrology(dem).acc;
  const cellAt = (x, y) => Math.min(n - 1, Math.max(0, Math.round(y))) * n + Math.min(n - 1, Math.max(0, Math.round(x)));
  let sinceSample = 0, sampleElev = dem.elev[cellAt(pts[0][0], pts[0][1])], windowFresh = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
    const seg = Math.hypot(bx - ax, by - ay);
    total += seg;
    const mid = cellAt((ax + bx) / 2, (ay + by) / 2);
    const isFresh = fresh(mid);
    if (isFresh) freshLen += seg;
    const onWall = game.net.wall && game.net.wall[mid];
    if (game.net.water && game.net.water[mid] && !onWall) wetM += seg * cell; // a bridge
    const creek = acc[mid] >= CREEK_MIN_CATCHMENT_CELLS && isFresh && !onWall;
    if (creek && !wasCreek) creeks++;
    wasCreek = creek;
    sinceSample += seg * cell;
    if (isFresh && !onWall) windowFresh += seg * cell;
    if (sinceSample >= 30) {
      const e = dem.elev[cellAt(bx, by)];
      const g = Math.abs(e - sampleElev) / sinceSample;
      grade = Math.max(grade, g);
      if (g >= STEEP_GRADE) steepM += windowFresh;
      sampleElev = e; sinceSample = 0; windowFresh = 0;
    }
  }
  return { lengthFt: (total * cell) / M_PER_FT_, newLengthFt: (freshLen * cell) / M_PER_FT_, steepFt: steepM / M_PER_FT_, bridgeFt: wetM / M_PER_FT_, creeks, grade };
}
/** Length, new-build length, difficult ground, extra cost and warnings for a link's current path. */
function measure(link) {
  const t = terrainOf(link.pts, (c) => !game.net.existing[c] && game.net.pieceAt[c] < 0);
  link.lengthFt = t.lengthFt;
  link.newLengthFt = t.newLengthFt;
  link.stub = !link.ring && link.newLengthFt < 10 && link.lengthFt < 60; // roads that merely touch; anything longer is drawn
  link.steepFt = t.steepFt; link.creeks = t.creeks; link.bridgeFt = t.bridgeFt;
  link.extras = roadExtras(t);
  link.extra = link.extras.total;
  link.warn = [];
  if (t.grade >= STEEP_GRADE) link.warn.push(`Steep, about ${Math.round(t.grade * 100)}% grade`);
  if (t.bridgeFt > 5) link.warn.push(`Bridge, about ${Math.round(t.bridgeFt)} ft`);
  if (t.creeks) link.warn.push(`Crosses ${t.creeks === 1 ? 'a creek' : `${t.creeks} creeks`}`);
}
const snapshot = (l) => ({ pts: l.pts.map((p) => [...p]), parent: l.parent ? { ...l.parent } : null, via: l.via.map((p) => [...p]), ctrlIdx: [...l.ctrlIdx] });

/** Re-route a link through the join point, the player's via points and its end. Returns false if a leg has no way through. */
let rerouteWhy = '';
function reroute(link) {
  const { dem } = game, { n } = dem;
  const start = link.pts[0], end = link.pts[link.pts.length - 1];
  const r = routeThrough(game.net.cost, n, [link.join || start, ...link.via, end], 45);
  if (!r.all) { rerouteWhy = r.why; return false; }
  const { all, idx } = r;
  let pts = smoothPath(all, 3);
  if (link.via.length) { // a bend the player placed gets a rounder curve, as long as it stays on buildable ground
    const round = smoothPath(all, 9);
    if (round.every(([x, y]) => isOpenCell(x, y))) pts = round;
  }
  const s0 = link.join || start;
  pts[0] = [s0[0], s0[1]];
  pts[pts.length - 1] = [end[0], end[1]];
  link.pts = pts;
  link.ctrlIdx = idx;
  measure(link);
  return true;
}
const isOpenCell = (x, y) => {
  const { n } = game.dem;
  if (x < 2 || y < 2 || x > n - 3 || y > n - 3) return false;
  return Number.isFinite(game.net.cost.mulOf(Math.round(y) * n + Math.round(x)));
};

/** Handles to draw/drag on a selected link: where it joins, the player's bend points, and "+" ghosts between them. */
export function linkHandles(link) {
  if (!link || game.phase !== 'lots' || !link.planned) return [];
  const out = [{ kind: 'join', pt: link.pts[0] }];
  link.via.forEach((pt, i) => { // drawn on the (rounded) road
    const on = nearestOnLine(link.pts, pt[0], pt[1]);
    out.push({ kind: 'via', i, pt: on.d < 6 ? [on.x, on.y] : pt });
  });
  for (let i = 0; i + 1 < link.ctrlIdx.length; i++) {
    const m = link.pts[Math.floor((link.ctrlIdx[i] + link.ctrlIdx[i + 1]) / 2)];
    if (m && link.lengthFt > 120) out.push({ kind: 'ghost', i, pt: m });
  }
  return out;
}
/** The player drags a handle to cell (x, y). Returns { ok, why } and leaves the link unchanged when not ok. */
export function dragHandle(link, h, x, y) {
  const before = snapshot(link), beforeJoin = link.join;
  const restore = () => { Object.assign(link, before); link.join = beforeJoin; measure(link); };
  if (h.kind === 'join') {
    const j = nearestJoin(x, y, 30, link);
    if (!j) return { ok: false, why: 'Nothing to join there. Drag onto a road.' };
    if (!isOpenCell(j.x, j.y)) return { ok: false, why: 'Water: no joining in the lake.' };
    link.parent = j.parent;
    link.join = [j.x, j.y];
    link.pts[0] = [j.x, j.y];
    if (!reroute(link)) { restore(); return { ok: false, why: rerouteWhy }; }
    computeActive();
    return { ok: true };
  }
  if (!isOpenCell(x, y)) return { ok: false, why: 'Water, a lake or lots in the way.' };
  if (h.kind === 'ghost') { link.via.splice(h.i, 0, [x, y]); h.kind = 'via'; }
  else link.via[h.i] = [x, y];
  if (!reroute(link)) { restore(); return { ok: false, why: rerouteWhy }; }
  return { ok: true };
}
export function removeVia(link, i) {
  link.via.splice(i, 1);
  if (!reroute(link)) restoreSuggested(link);
  else layB();
}
export function straighten(link) { link.via = []; if (!reroute(link)) restoreSuggested(link); }
export function restoreSuggested(link) {
  const s = link.suggested;
  link.pts = s.pts.map((p) => [...p]); link.parent = s.parent ? { ...s.parent } : null;
  link.via = []; link.ctrlIdx = [...s.ctrlIdx]; link.join = null;
  measure(link);
  computeActive();
  layB();
}
export const linkChanged = (l) => l.via.length > 0 || JSON.stringify(l.parent) !== JSON.stringify(l.suggested.parent) ||
  Math.hypot(l.pts[0][0] - l.suggested.pts[0][0], l.pts[0][1] - l.suggested.pts[0][1]) > 0.5;

// ---------- picking ----------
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
    if (!l.active && !isSpare(l)) continue;
    if (Math.abs(l.cx - cx) < 40 && Math.abs(l.cy - cy) < 40 && inPoly(cx, cy, l.poly)) return { type: 'lot', id: l.id };
  }
  return null;
}
const itemOf = (sel) => (sel.type === 'link' ? game.links[sel.id] : game.segs[sel.id]);
export function toggleItem(sel) {
  if (game.phase !== 'lots' || sel.type === 'lot') return;
  const it = itemOf(sel);
  it.planned = !it.planned;
  if (it.planned) it.autoDropped = null;
  layB();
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

// ---------- drawing (on top of the ground; `s` = CSS px per cell, `px` = device pixels per CSS pixel) ----------
const KIND_LINE = { peninsula: '#ffcf5a', view: '#cda6ff', ravine: '#5fdcbc' };
const KIND_TINT = { peninsula: 'rgba(255,207,90,0.26)', view: 'rgba(205,166,255,0.26)', ravine: 'rgba(95,220,188,0.24)' };
const B_LINE = '#ffb08a', B_TINT = 'rgba(255,176,138,0.24)';
const TAG = { ask: '#ffffff', sold: '#a5f0ae', value: '#ffe48f' }; // the number on a lot: asking, sold for, property value
const frameOf = (l) => lotFrame(l);
let shoreline = { water: null };
/** Wipe yards and lot lines off the water, so the drawn shore stays the shore. */
function clearWater(ctx, toScreen, s) {
  const { water } = game.net, { n } = game.dem;
  if (shoreline.water !== water) {
    const path = new Path2D();
    for (const loop of waterLoops(water, n, wetness(water, n))) { loop.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath(); }
    shoreline = { water, path };
  }
  const [x, y] = toScreen(0, 0);
  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill(shoreline.path, 'evenodd');
  ctx.restore();
}
let docks = { water: null };
/** The dock for a home of this level, or null. Worked out once for the lake as it stands; neighbours' docks never touch. */
export function dockOf(l, level) {
  if (l.row === 'B') return null; // across the road
  const { water } = game.net, { n } = game.dem;
  if (docks.water !== water || docks.lots !== game.lots) {
    docks = { water, lots: game.lots, wet: wetness(water, n), big: new Map(), plans: new Map() };
    const taken = [];
    for (const o of game.lots) if (o.active && o.row !== 'B') {
      const d = plan(o, 4, taken);
      docks.big.set(o.id, d ? dockPoints(d) : []);
      taken.push(...docks.big.get(o.id));
    }
  }
  const key = l.id * 8 + level;
  if (!docks.plans.has(key)) docks.plans.set(key, plan(l, level, [...docks.big].flatMap(([id, pts]) => (id === l.id ? [] : pts))));
  return docks.plans.get(key);
}
function plan(l, level, taken) {
  const f = frameOf(l);
  return planDock(f.shore, [f.dx, f.dy], level, l.id % 2 ? 1 : -1, docks.wet, taken.filter((t) => Math.abs(t.x - l.cx) < 12 && Math.abs(t.y - l.cy) < 12));
}

export function drawPlat(ctx, toScreen, s, px = 1, lines = false) {
  drawFlood(ctx, toScreen, s);
  if (game.phase === 'dam') return;
  const sell = game.phase === 'sell', lotsPhase = !sell;
  const rw = Math.max(1.8, 0.85 * s); // 8.5 m road
  ctx.lineJoin = 'round';
  for (const l of game.lots) { // yards and survey lines
    if (!l.active) {
      if (isSpare(l)) {
        if (game.dragging) continue;
        polyPath(ctx, toScreen, l.poly); ctx.setLineDash([3, 3]); ctx.strokeStyle = lotsPhase ? 'rgba(255,176,138,0.85)' : 'rgba(255,176,138,0.6)'; ctx.lineWidth = 0.9; ctx.stroke(); ctx.setLineDash([]);
      } else if (lotsPhase && l.row !== 'B') { polyPath(ctx, toScreen, l.poly); ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 0.7; ctx.stroke(); }
      continue;
    }
    if (l.home) drawLawn(ctx, toScreen, l, s, l.home.occupied ? 0.66 : 0.45);
    else if (l.sold) drawLawn(ctx, toScreen, l, s, 0.4);
    polyPath(ctx, toScreen, l.poly);
    if (!l.sold) { ctx.fillStyle = (l.row === 'B' ? B_TINT : KIND_TINT[l.kind]) || 'rgba(255,255,255,0.1)'; ctx.fill(); }
    ctx.strokeStyle = l.home ? 'rgba(235,235,215,0.3)' : l.sold ? 'rgba(165,240,174,0.8)' : (l.row === 'B' ? B_LINE : KIND_LINE[l.kind]) || 'rgba(255,255,255,0.75)';
    ctx.lineWidth = l.home ? 0.6 : 1;
    ctx.stroke();
  }
  if (game.net && !game.flatGround) clearWater(ctx, toScreen, s); // without WebGL the lake is painted on this very canvas
  ctx.lineCap = 'round';
  const roads = [...game.links.filter((l) => !l.stub), ...game.segs.filter((g) => !(sell && game.runs[g.run].unreachable))];
  drawStreets(ctx, toScreen, chainRoads(roads.filter((r) => r.active && r.built)), rw, s);
  const dashes = (items, color) => {
    for (const pts of chainRoads(items)) {
      linePath(ctx, toScreen, pts); ctx.strokeStyle = 'rgba(10,14,12,0.45)'; ctx.lineWidth = rw * 0.7 + 1.4; ctx.stroke();
      ctx.setLineDash([rw * 1.5, rw * 1.2]); ctx.strokeStyle = color; ctx.lineWidth = rw * 0.7; ctx.stroke(); ctx.setLineDash([]);
    }
  };
  const planned = roads.filter((r) => r.active && !r.built);
  dashes(planned.filter((r) => r.lots), '#ffd977'); // behind the lots
  dashes(planned.filter((r) => !r.lots), '#a4e2ff'); // connecting
  if (lotsPhase) for (const r of roads) if (!r.active) {
    linePath(ctx, toScreen, r.pts); ctx.setLineDash([2, 5]); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
  }
  if (sell && lines) { // buried water main (blue) and power line (yellow), thin, one on each side of the street
    const built = builtItems().filter((it) => !it.stub), off = Math.max(1.1, rw * 0.32);
    for (const [k, color, o] of [['water', '#58c8f5', -off], ['power', '#ffd84a', off]]) {
      ctx.save(); ctx.translate(o * 0.7, o * 0.7);
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(0.9, rw * 0.13);
      for (const pts of chainRoads(built.filter((it) => it[k]))) { linePath(ctx, toScreen, pts); ctx.stroke(); }
      ctx.restore();
    }
  }
  const homes = game.lots.filter((l) => l.active && l.home);
  for (const l of homes) drawDock(ctx, toScreen, l, dockOf(l, l.home.level), s);
  for (const l of homes) drawHouse(ctx, toScreen, l, frameOf(l), s, px);
  drawSelection(ctx, toScreen, rw);
  if (s < 3 || game.dragging) return;
  const tags = [], chosen = game.sel?.type === 'lot' ? game.sel.id : -1;
  for (const l of game.lots) {
    if (!l.active) continue;
    const [text, color] = l.home ? [short(valueNow(game.sim, l)), TAG.value] : l.sold ? [short(l.soldFor), TAG.sold] : [short(l.price), TAG.ask];
    tags.push({ l, f: frameOf(l), text, color, dock: l.home ? dockOf(l, l.home.level) : null, rank: l.id === chosen ? Infinity : l.home ? valueNow(game.sim, l) : l.sold ? l.soldFor : l.price });
  }
  drawTags(ctx, toScreen, tags, s);
}
function drawSelection(ctx, toScreen, rw) {
  const sel = game.sel;
  if (!sel) return;
  if (sel.type === 'lot') {
    polyPath(ctx, toScreen, game.lots[sel.id].poly);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#ff9a1f'; ctx.lineWidth = 2; ctx.stroke();
    return;
  }
  const it = itemOf(sel);
  linePath(ctx, toScreen, smoothLine(it.pts));
  ctx.strokeStyle = '#ff9a1f'; ctx.lineWidth = rw + 4; ctx.stroke();
  ctx.setLineDash(it.built ? [] : [rw * 1.5, rw * 1.2]); ctx.strokeStyle = it.built ? '#8d8c88' : sel.type === 'link' ? '#a4e2ff' : '#ffd977'; ctx.lineWidth = rw * 0.8; ctx.stroke(); ctx.setLineDash([]);
  if (sel.type === 'link') drawHandles(ctx, toScreen, it);
}

/** Round handles like the dam's: white with a ring. Blue ring = this road; red ring = the last spot tried is not allowed. */
function drawHandles(ctx, toScreen, link) {
  for (const h of linkHandles(link)) {
    const [x, y] = toScreen(h.pt[0], h.pt[1]);
    ctx.beginPath();
    ctx.arc(x, y, h.kind === 'ghost' ? 7 : 9, 0, 7);
    ctx.fillStyle = h.kind === 'ghost' ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.95)';
    ctx.fill();
    ctx.strokeStyle = game.editWhy ? '#ff4d4d' : '#1c8fc0';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    if (h.kind === 'ghost') {
      ctx.strokeStyle = '#1c8fc0'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x + 3, y); ctx.moveTo(x, y - 3); ctx.lineTo(x, y + 3); ctx.stroke();
    } else if (h.kind === 'join') {
      ctx.fillStyle = '#1c8fc0'; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fill();
    }
  }
}

/** While planning: the 4-lane road the player must pay to move. Smaller flooded roads are simply under water. */
function drawFlood(ctx, toScreen) {
  const f = game.flood;
  if (!f?.runs.length || game.phase === 'sell') return; // moved by the time the lake is there
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ff4d4d';
  ctx.lineWidth = 4;
  for (const r of f.runs) if (r.cls <= 1) { linePath(ctx, toScreen, r.pts); ctx.stroke(); }
}

// ---------- tables and cards ----------
const row = (k, v, cls = '') => `<tr class="${cls}"><th>${k}</th><td>${v}</td></tr>`;
const table = (rows) => `<table class="kv">${rows}</table>`;
const note = (t, cls = '') => `<p class="note ${cls}">${t}</p>`;
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const pct = (v) => `${(v * 100).toFixed(2)}%`;
const minus = (v) => (v ? `&minus;${money(v)}` : '0');

/** The strip along the top: five figures, different in each phase. */
export function kpis(lake) {
  const cell = (k, v, cls = '') => `<div class="${cls}"><small>${k}</small><b>${v}</b></div>`;
  if (game.phase === 'sell') {
    const sim = game.sim, lots = activeLots(), homes = lots.filter((l) => l.home);
    const net = sim.report?.net;
    return cell('Cash', money(sim.cash), sim.cash < 0 ? 'bad' : '') + cell('Last month', net == null ? '–' : `${net > 0 ? '+' : ''}${money(net)}`, net < 0 ? 'bad' : net > 0 ? 'good' : '') +
      cell('People', fmt(population(sim))) + cell('Sold', `${lots.filter((l) => l.sold).length}/${lots.length}`) + cell('Homes', fmt(homes.length)) + cell('Mood', homes.length ? Math.round(meanMood()) : '–');
  }
  if (game.phase === 'lots') {
    const t = platTotals(), p = purchaseTotal(lake);
    return cell('Grant', money(game.grant)) + cell('Lots', t.bLots ? `${t.lots - t.bLots}A ${t.bLots}B` : fmt(t.lots)) + cell('Avg lot', `${fmt(t.avgAcres, 2)} ac`) + cell('Avg price', t.lots ? money(t.avgPrice) : '–') +
      cell('All lots', money(t.potential)) + cell('Cash left', money(p.left), p.left < 0 ? 'bad' : 'good');
  }
  const ok = lake && lake.status !== 'leak' && lake.status !== 'dry';
  const left = ok ? game.grant - lake.cost - (game.flood?.moveCost || 0) : game.grant;
  return cell('Grant', money(game.grant)) + cell('Lake', ok ? `${fmt(lake.acres, lake.acres < 100 ? 1 : 0)} ac` : '–') + cell('Shore', ok ? `${fmt(lake.shorelineMiles, 1)} mi` : '–') +
    cell('Deepest', ok ? `${fmt(lake.maxDepthM / M_PER_FT)} ft` : '–') + cell('Dam', ok ? `${fmt(lake.damLengthM / M_PER_FT)} ft` : '–') + cell('Left', money(left), left < 0 ? 'bad' : 'good');
}

const spillRow = (lake) => (lake.spillCost > 0 ? row(`River spillway, drains ${fmt(lake.riverSqMi)} sq mi`, minus(lake.spillCost)) : '');

export function budgetDam(lake) {
  const f = game.flood || { moveCost: 0, fourLaneMi: 0, otherMi: 0 };
  const left = game.grant - lake.cost - f.moveCost;
  let h = row('Grant', money(game.grant)) + row('Dam and flooded land', minus(lake.cost - (lake.spillCost || 0))) + spillRow(lake);
  if (f.fourLaneMi > 0.005) h += row(`Move ${fmt(f.fourLaneMi, 2)} mi of 4-lane road`, minus(f.moveCost));
  if (f.otherMi > 0.005) h += row('Small roads flooded', `${fmt(f.otherMi, 2)} mi`);
  h += row('Water held', `${fmt(lake.volumeAcreFt)} acre-ft`);
  h += row('Left', money(left), `total ${left < 0 ? 'bad' : 'good'}`);
  const keep = startEstimate(lake), low = left < keep.total;
  if (keep.total) h += row('Keep for the first road, roughly', money(keep.road)) + row(`Keep for the land of about ${plural(keep.lots, 'lot')}`, money(keep.land));
  return {
    // what is wrong and the way out come first, so they show without scrolling on a phone
    html: (left < 0 ? note('Over budget. Lower or move the dam.', 'bad') : low ? note('Tight. A first road may need a loan, or a lower dam.', 'bad') : '') + (low ? fixes([LOWER]) : '') + table(h),
    left, keep: keep.total,
  };
}

const LOWER = ['lower', 'Lower the dam to fit'];
const fixes = (list) => actions(list.map(([id, text]) => `<button data-fix="${id}" class="ghost">${text}</button>`).join(''));
/** Rough look, before lots and roads are laid out, at what a first lot will need: a road from the nearest public road
 *  to the lake, and the land for the lots (the site grade's own estimate). */
export function startEstimate(lake) {
  if (lake.status !== 'ok') return { road: 0, land: 0, lots: 0, total: 0 };
  const e = estimateLots(lake.shorelineMiles), road = roadCost(roadGapFt(game.dem, lake) + lotDepthFt(GRADE_FRONTAGE_FT) + GRADE_FRONTAGE_FT) * FIRST_ROAD_WINDING;
  return { road, land: e.landCost, lots: e.lots, total: road + e.landCost };
}
/** Straight distance from the lake to the nearest public road, in feet; 0 when none is known. */
function roadGapFt(dem, lake) {
  const { n, cell, roadMask } = dem;
  if (!roadMask) return 0;
  if (dem.roadDistFor !== roadMask) { dem.roadDist = waterDistance(roadMask, n); dem.roadDistFor = roadMask; }
  let best = Infinity; // waterDistance counts 3 per cell
  for (let i = 0; i < n * n; i++) if (lake.water[i] && dem.roadDist[i] < best) best = dem.roadDist[i];
  return Number.isFinite(best) ? ((best / 3) * cell) / M_PER_FT : 0;
}

export function budgetLots(lake) {
  const t = platTotals();
  const p = purchaseTotal(lake);
  let h = row('Grant', money(game.grant)) + row('Dam and flooded land', minus(p.dam - (lake.spillCost || 0))) + spillRow(lake);
  if (p.move > 0) h += row('Move 4-lane road', minus(p.move));
  const bLand = activeLots().filter((l) => l.row === 'B').reduce((a, l) => a + landCost(l), 0);
  h += row(`Land, ${plural(t.lots - t.bLots, 'A lot')}`, minus(t.landCost - bLand));
  if (t.bLots) h += row(`Land, ${plural(t.bLots, 'B lot')}`, minus(bLand));
  h += row('Cash after buying', money(p.left), `total ${p.left < 0 ? 'bad' : 'good'}`);
  const start = startCheck(p), none = !Number.isFinite(start.first);
  if (!none) h += row('Keep for the first road', money(start.first), p.left < start.first ? 'bad' : '');
  if (start.loan) h += row('Day-one loan for it', money(start.loan));
  h += row(`Lot roads later, ${fmt(t.lotRoadFt / 5280, 2)} mi`, money(t.lotRoadCost)) + row(`Connecting roads later, ${fmt(t.linkFt / 5280, 2)} mi`, money(t.linkCost));
  if (t.lots) { // what one more lot brings in and what it takes to open it, before the dam
    const o = openCost(t);
    h += row('Lots per 1,000 ft of road', fmt(o.per1000, 1));
    h += row('Average lot sells for', money(t.avgPrice)) + row('Average cost to open a lot', money(o.perLot), o.perLot > t.avgPrice ? 'bad' : 'good');
    const odd = activeLots().filter((l) => l.flaws?.length).length;
    if (odd) h += row('Awkward lots, priced lower', fmt(odd));
  }
  if (game.leftOut?.lots) h += row('Left out, road costs too much', plural(game.leftOut.lots, 'lot'));
  if (game.unreachableLots) h += row('No way to a road', plural(game.unreachableLots, 'lot'), 'bad');
  let n = '';
  if (game.noPublicRoad) n += note('No public road known within 2 km. The link to it is free for now.');
  if (none) n += note('No lot can be sold here. Add a road back or move the dam.', 'bad');
  else if (p.left < 0) n += note(`Over budget by ${money(-p.left)}.`, 'bad');
  else if (!start.ok) n += note(`${money(start.short)} short for a first road, and the bank lends at most ${money(loanable())}.`, 'bad');
  else if (start.loan) n += note(`Cash runs ${money(start.short)} short of a first road. Buying takes out a ${money(start.loan)} loan.`, 'bad');
  if (!none && (!start.ok || start.loan)) {
    const noB = firstRoadCheck({ left: p.left + bLand, first: start.first });
    n += fixes([...(bLand && noB.ok ? [['dropB', 'Take out the B lots']] : []), LOWER]);
  }
  return { html: n + table(h), ok: start.ok, loan: start.loan, left: p.left, total: p.total, first: start.first, need: p.land + (none ? 0 : start.first) };
}

const meanMood = () => {
  const occ = activeLots().filter((l) => l.home?.occupied);
  return occ.length ? occ.reduce((a, l) => a + satisfaction(game.sim, l), 0) / occ.length : 75;
};
export const clockText = () => dateLabel(game.sim);

const KIND_NAME = { peninsula: `Peninsula, +${Math.round((PREMIUM_PENINSULA - 1) * 100)}%`, view: `Hilltop view, +${Math.round((PREMIUM_VIEW - 1) * 100)}%`, ravine: `Ravine, ${Math.round((1 - RAVINE_PRICE_FACTOR) * 100)}% less per acre` };
const FLAW_NAME = { corner: 'Tight corner', steep: 'Steep', shallow: 'Shallow water' };
const FLAW_SHORT = { corner: 'Corner', steep: 'Steep', shallow: 'Shallow' };
const KIND_SHORT = { peninsula: 'Point', view: 'View', ravine: 'Ravine' };

/** Every lot in one table. Tapping a line selects the lot. */
export function lotsTable() {
  const sell = game.phase === 'sell';
  const lots = game.lots.filter((l) => l.active);
  if (!lots.length) return note('No lots fit here.');
  const status = (l) => (l.home ? (l.home.occupied ? 'Home' : 'Empty') : l.sold ? 'Sold' : l.roadOk ? 'For sale' : 'No road');
  const rows = lots.map((l) => {
    const tone = l.home ? 'v' : l.sold ? 's' : '';
    return `<tr data-row="${l.id}" class="${game.sel?.type === 'lot' && game.sel.id === l.id ? 'on' : ''}"><td>${lotName(l)}</td><td>${fmt(l.acres, 2)}</td><td class="l">${KIND_SHORT[l.kind] || FLAW_SHORT[l.flaws?.[0]?.why] || ''}</td>` +
      `<td class="${l.sold ? 's' : ''}">${short(l.sold ? l.soldFor : l.price)}</td>` +
      (sell ? `<td class="${tone}">${l.home ? short(valueNow(game.sim, l)) : ''}</td><td class="l">${status(l)}</td>` : `<td>${short(l.suggested)}</td>`) + '</tr>';
  }).join('');
  return `<table class="grid"><thead><tr><th>Lot</th><th>Acres</th><th class="l">Type</th><th>${sell ? 'Price' : 'Asking'}</th>${sell ? '<th>Value</th><th class="l">Status</th>' : '<th>Suggested</th>'}</tr></thead><tbody>${rows}</tbody></table>`;
}

function buildLine(sel) {
  const m = missingFor(sel);
  if (!m.items.length) return { rows: '', btn: '' };
  const ok = canPay(m.cost, opensLot(m)), loan = ok ? 0 : roadLoan(m.cost);
  return {
    rows: ok ? '' : row('Road to here', `${money(m.cost)}, ${game.cash < m.cost ? 'not enough cash' : 'keep it for the first road'}`, 'bad'),
    btn: loan ? `<button data-act="loanbuild">Borrow ${money(loan)} and build road</button>` : `<button data-act="build" ${ok ? '' : 'disabled'}>Build road ${money(m.cost)}</button>`,
  };
}
function utilButtons(sel) {
  let h = '';
  for (const k of ['water', 'power']) {
    const m = linesMissing(sel, k);
    if (!m.items.length) continue;
    h += game.sim.plants[k]
      ? `<button data-act="lay-${k}" ${game.cash >= m.cost ? '' : 'disabled'}>Lay ${k} ${money(m.cost)}</button>`
      : `<button class="ghost" data-act="plant-${k}" ${canPay(PLANT_COST[k]) ? '' : 'disabled'}>Build ${k === 'water' ? 'water works' : 'power link'} ${money(PLANT_COST[k])}</button>`;
  }
  return h;
}
const actions = (h) => (h ? `<div class="actions">${h}</div>` : '');

/** Card for the selected lot or road. Buttons carry data-act for site.js to wire. */
export function pickCard() {
  const sel = game.sel;
  if (!sel) return '';
  if (sel.type === 'lot') return lotCard(game.lots[sel.id], sel);
  return roadCard(sel);
}
function lotCard(l, sel) {
  const sell = game.phase === 'sell', sim = game.sim;
  const size = `${fmt(l.acres, 2)} ac${l.row === 'B' ? ', across the road' : l.chord ? '' : `, ${fmt(game.frontageFt)} ft of waterfront`}`;
  let h = `<div class="card"><div class="ttl"><b>Lot ${lotName(l)}</b><span>${size}</span></div>`;
  const flaws = (l.flaws || []).map((f) => row(FLAW_NAME[f.why], `${Math.round((1 - f.share) * 100)}% less`)).join('');
  let t = '';
  if (!l.active) { // a B lot that is not in the plan yet
    const c = landCost(l), ok = !sell || canPay(c);
    return `${h}${table(flaws + row('Land', money(c)) + row('Suggested price', money(l.suggested)) + useAfter([l]))}${actions(`<button data-act="addB" ${ok ? '' : 'disabled'}>Add lot</button>`)}</div>`;
  }
  if (l.kind) t += row('Type', KIND_NAME[l.kind]);
  t += flaws;
  if (l.sold) t += row('Sold for', money(l.soldFor));
  else {
    t += row('<label for="lot-price">Asking</label>', `<input id="lot-price" type="number" inputmode="numeric" min="500" step="500" value="${l.price}">`);
    t += row('Suggested', `${money(l.suggested)}${l.custom != null ? ' <button data-act="priceReset" class="ghost small">Use</button>' : ''}`);
  }
  let btn = l.row === 'B' && !sell ? '<button data-act="dropB" class="ghost">Remove</button>' : '';
  if (sell) {
    if (l.home) {
      t += row('Property value', money(valueNow(game.sim, l)));
      t += row(l.home.occupied ? 'People' : 'Home', l.home.occupied ? RESIDENTS[l.home.level - 1] : 'Empty');
      if (l.home.occupied) t += row('Mood', Math.round(satisfaction(sim, l)));
      t += row('Fees a year', money(valueNow(game.sim, l) * (sim.rates.water * !!l.water + sim.rates.power * !!l.power)));
    } else if (l.sold) t += row('Building', l.water && l.power ? 'Soon' : `Waiting for ${l.water ? 'power' : l.power ? 'water' : 'water and power'}`);
    else if (l.roadOk) t += row('Chance of sale this month', `${Math.round(saleChance(sim, l) * 100)}%`);
    if (!l.roadOk) { const b = buildLine(sel); t += b.rows; btn += b.btn; } else btn += utilButtons(sel);
  }
  return `${h}${table(t)}${actions(btn)}</div>`;
}
function roadCard(sel) {
  const it = itemOf(sel), isLink = sel.type === 'link';
  if (isLink && game.dragging) { // while a thumb is on a dot: one short line, so the dot and road stay visible
    let c = `<div class="card"><b>${money(linkCost(it))}</b> &middot; ${fmt(it.newLengthFt)} ft`;
    if (game.editWhy) c += ` &middot; <span class="bad">${game.editWhy}</span>`;
    else if (it.warn.length) c += ` &middot; <span class="bad">${it.warn.join(', ')}</span>`;
    return `${c}</div>`;
  }
  const lots = isLink ? game.lots.filter((l) => l.active && accessLot(l, newAccess()).links.has(it.id)) : [...it.lots.map((id) => game.lots[id]), ...game.lots.filter((l) => l.active && l.row === 'B' && l.seg === it.id)];
  const name = isLink ? (it.ring || it.loop ? 'Lake road' : 'Connecting road') : 'Road behind lots';
  let h = `<div class="card"><div class="ttl"><b>${name}</b><span>${fmt(isLink ? it.newLengthFt : it.lengthFt)} ft</span></div>`;
  let t = row('Cost', it.built ? 'Built' : money(isLink ? linkCost(it) : segCost(it)));
  const x = it.extras;
  if (!it.built && x?.steep) t += row(`Of that, steep ground, ${fmt(it.steepFt)} ft`, money(x.steep));
  if (!it.built && x?.creek) t += row(`Of that, ${plural(it.creeks, 'creek crossing')}`, money(x.creek));
  if (!it.built && x?.bridge) t += row(`Of that, bridge, ${fmt(it.bridgeFt)} ft`, money(x.bridge));
  const a = !it.planned && it.autoDropped;
  t += a ? row('Would open', `${plural(a.lots, 'lot')}, ${money(a.value)}`) : row('Opens', `${plural(lots.length, 'lot')}, ${money(lots.reduce((s, l) => s + l.price, 0))}`);
  let btn = '';
  if (game.phase === 'lots') {
    const cut = lotsCutBy(sel);
    if (game.editWhy) t += row(game.editWhy, '', 'bad');
    btn += `<button data-act="toggle" class="ghost">${it.planned ? `Drop${cut ? `, lose ${plural(cut, 'lot')}` : ''}` : 'Add back'}</button>`;
    if (isLink && linkChanged(it)) btn += '<button data-act="reset" class="ghost">Undo bends</button>';
  } else if (it.built) btn += utilButtons(sel);
  else { const b = buildLine(sel); t += b.rows; btn += b.btn; }
  const sp = spareB(sel);
  if (sp.lots.length) t += useAfter(sp.lots);
  if (sp.lots.length) btn += `<button data-act="addB" ${game.phase === 'sell' && !canPay(sp.cost) ? 'disabled' : ''}>Add ${plural(sp.lots.length, 'B lot')} ${money(sp.cost)}</button>`;
  else if (game.phase === 'lots' && game.lots.some((l) => l.row === 'B' && l.on && l[sel.type] === sel.id)) btn += '<button data-act="dropB" class="ghost">Remove B lots</button>';
  return `${h}${table(t)}${actions(btn)}</div>`;
}

const lakeAcres = () => game.sim?.town?.acres || game.acres || 0;
/** Acres a boat on this lake once all of `lots` have homes, and the mood it costs: [text, colour] for a table row. */
function useText(lots) {
  const u = lakeUse(lakeAcres(), lots, game.sim ? extraBoats(game.sim) : 0);
  return [`${fmt(u.acres, 1)} ac each, ${u.word}${u.crowd ? `, mood ${Math.round(u.mood)}` : ''}`, u.crowd ? 'bad' : 'good'];
}
/** What adding these B lots does to the lake, once every lot has a home. */
const useAfter = (more) => (TOWN_RULES_ON && lakeAcres() ? row('Boats when full', ...useText([...activeLots(), ...more])) : '');

/** Planning: B lots along the whole lake road, all or none. Single ones are added on the map. */
export function bLotsHtml() {
  const all = game.lots.filter((l) => l.row === 'B' && roadIn(l)), on = all.filter((l) => l.on);
  if (!all.length) return note('No room for B lots across the road.');
  const sum = (ls, f) => ls.reduce((a, l) => a + f(l), 0), show = on.length ? on : all;
  const aLots = game.lots.filter((l) => l.active && l.row !== 'B'), room = lakeUse(lakeAcres(), aLots).roomB;
  return `<div class="blots"><span>B lots</span><button data-b="0" class="chip${on.length ? '' : ' on'}">None</button><button data-b="1" class="chip${on.length === all.length ? ' on' : ''}">All ${all.length}</button></div>` +
    note(`${on.length || all.length} lots across the road: land ${money(sum(show, landCost))}, asking ${money(sum(show, (l) => l.price))}`) +
    (TOWN_RULES_ON ? table(row('Boats when full, A only', ...useText(aLots)) +
      (on.length && on.length < all.length ? row(`With your ${on.length} B`, ...useText([...aLots, ...on])) : '') +
      row(`With all ${all.length} B`, ...useText([...aLots, ...all])) +
      row('Room for', room >= all.length ? 'all B lots' : room ? plural(room, 'B lot') : 'no B lots', room >= all.length ? 'good' : 'bad')) : '');
}

export function presetChips() {
  return LOT_PRESETS.map((p) =>
    `<button class="chip${Math.abs(p.ft - game.frontageFt) < 8 ? ' on' : ''}" data-ft="${p.ft}">${p.name}<small>${p.ft} ft</small></button>`).join('');
}
export const frontageLabel = () => `${game.frontageFt} ft of waterfront, ${lotDepthFt(game.frontageFt)} ft deep`;
export { LOT_MIN_FT, LOT_MAX_FT, M_PER_FT };


// ---------- sell phase: to do, utilities, monthly table ----------
/** The best next road: the closed lot whose road bill per lot opened is lowest and that the player can pay for now. */
export function roadOpportunity() {
  const sim = game.sim;
  const closed = activeLots().filter((l) => !l.sold && !l.roadOk);
  const market = activeLots().filter((l) => !l.sold && l.roadOk).length;
  if (!closed.length || market >= 8) return null;
  const cand = closed.map((l) => ({ l, m: missingFor({ type: 'lot', id: l.id }) })).filter((c) => c.m.items.length).sort((a, b) => a.m.cost - b.m.cost).slice(0, 8);
  let best = null;
  for (const c of cand) {
    const have = new Set(c.m.items.map((i) => `${i.kind}${i.id}`));
    const opens = closed.filter((o) => { const mo = missingFor({ type: 'lot', id: o.id }); return mo.items.length && mo.items.every((i) => have.has(`${i.kind}${i.id}`)); }).length;
    const r = c.m.cost / Math.max(1, opens);
    if (!best || r < best.r) best = { lot: c.l.id, cost: c.m.cost, opens, r };
  }
  return best && best.cost <= sim.cash - 20000 ? best : null;
}
/** The finished road with room for the most B lots, when few lots are left to sell and the land is affordable. */
function bOpportunity() {
  if (activeLots().filter((l) => !l.sold && l.roadOk).length >= 8) return null;
  let best = null;
  for (const [type, list] of [['seg', game.segs], ['link', game.links]]) for (const it of list) {
    if (!it.built) continue;
    const s = spareB({ type, id: it.id });
    if (s.lots.length && s.cost <= game.cash - 20000 && (!best || s.lots.length > best.lots)) best = { type, id: it.id, lots: s.lots.length, cost: s.cost };
  }
  return best;
}
export function offersHtml() {
  const sim = game.sim;
  return sim.offers.map((o) => {
    const left = o.expires - monthIndex(sim) + 1;
    const what = o.type === 'bulk' ? `Lots ${o.lots.map((i) => lotName(sim.lots[i])).join(', ')}` : `Lot ${lotName(sim.lots[o.lots[0]])}`;
    return `<div class="offer"><span><b>${what}: ${money(o.total)} offered</b><small>asking ${money(o.asking)}, ${plural(left, 'month')} left</small></span><button data-act="offer-accept" data-id="${o.id}">Accept</button><button data-act="offer-decline" data-id="${o.id}" class="ghost">Decline</button></div>`;
  }).join('');
}
export const offerAct = (what, id) => (what === 'accept' ? acceptOffer(game.sim, +id) : declineOffer(game.sim, +id)) || syncServices();
export function requestsHtml() {
  const sim = game.sim;
  const rq = requests(sim);
  const lotsReady = activeLots().some((l) => l.roadOk);
  for (const k of ['water', 'power']) if (lotsReady && !sim.plants[k]) rq.push({ kind: 'plant', text: `Build the ${k === 'water' ? 'water works' : 'power link'}, ${money(PLANT_COST[k])}` });
  const hold = roadHold(), opp = hold ? null : roadOpportunity();
  if (hold && Number.isFinite(hold)) { const { lot } = firstLot(); rq.unshift({ kind: 'road', lot: lot.id, text: `First road, to lot ${lotName(lot)}: ${money(hold)}. Nothing sells before it.` }); }
  if (opp) rq.push({ kind: 'road', lot: opp.lot, text: `Road to lot ${lotName(game.lots[opp.lot])} opens ${plural(opp.opens, 'lot')}, ${money(opp.cost)}` });
  const more = bOpportunity();
  if (more) rq.push({ kind: 'blots', road: `${more.type}-${more.id}`, text: `Add ${plural(more.lots, 'B lot')} on a finished road, ${money(more.cost)}` });
  if (!rq.length) return offersHtml() || note('Nothing to do right now.');
  const rows = rq.slice(0, 8).map((q, i) => (sim.town && townLine(sim, q)) || `<button class="req ${q.kind}" data-req="${i}" data-lot="${q.lot ?? ''}" data-road="${q.road ?? ''}" data-kind="${q.kind}">${q.text}</button>`).join('');
  return `${offersHtml()}${rows}${rq.length > 8 ? note(`and ${rq.length - 8} more`) : ''}`;
}
export function utilsHtml() {
  const sim = game.sim;
  let h = '<table class="grid utils"><thead><tr><th class="l"></th><th>Homes</th><th>Room for</th><th>Rate a year</th></tr></thead><tbody>';
  const NAME = { water: 'Water', power: 'Power' };
  for (const k of ['water', 'power']) h += `<tr><td class="l">${NAME[k]}</td><td>${homesOn(sim, k)}</td><td>${capacity(sim, k)}</td><td data-ratecell="${k}">${pct(sim.rates[k])}</td></tr>`;
  h += '</tbody></table>';
  for (const k of ['water', 'power']) h += `<div class="slide"><label for="rate-${k}">${NAME[k]} rate</label><input id="rate-${k}" type="range" data-rate="${k}" min="0" max="${MAX_RATE}" step="0.0005" value="${sim.rates[k]}" /></div>`;
  const t = sim.rates.water + sim.rates.power;
  h += table(row('Both rates', pct(t), t > FAIR_RATE_TOTAL * 1.05 ? 'bad' : '') + row('Residents call fair', pct(FAIR_RATE_TOTAL)) + (sim.town?.promise ? row('You promised no more than', `${pct(sim.town.promise.rate)}, ${plural(sim.town.promise.left, 'month')}`, t > sim.town.promise.rate + 1e-9 ? 'bad' : '') : '') + row('A $250k home pays', `${money((250000 * t) / 12)} a month`));
  for (const k of ['water', 'power']) {
    const la = linesAll(k), works = k === 'water' ? 'water works' : 'power link';
    let b = `<button data-act="plant-${k}" class="ghost" ${canPay(PLANT_COST[k]) ? '' : 'disabled'}>${sim.plants[k] ? `${NAME[k]}: +${HOMES_PER_PLANT} homes` : `Build ${works}`} ${money(PLANT_COST[k])}</button>`;
    if (sim.plants[k] && la.items.length) b += `<button data-act="layall-${k}" class="ghost" ${game.cash >= la.cost ? '' : 'disabled'}>Lay ${k} on all roads ${money(la.cost)}</button>`;
    h += actions(b);
  }
  return h;
}
/** Income and spending, the last three months side by side. */
export function reportHtml() {
  const H = game.sim.history.slice(-3);
  if (!H.length) return note('The first month is not over yet.');
  const line = (name, f, sign = 1, cls = '') => `<tr class="${cls}"><td class="l">${name}</td>${H.map((r) => { const v = f(r) * sign; return `<td class="${v < 0 ? 'neg' : ''}">${Math.round(v) ? money(v) : '–'}</td>`; }).join('')}</tr>`;
  const count = (name, f) => `<tr><td class="l">${name}</td>${H.map((r) => `<td>${f(r) || '–'}</td>`).join('')}</tr>`;
  const L = (k) => (r) => r.ledger[k];
  let h = `<table class="grid"><thead><tr><th class="l"></th>${H.map((r) => `<th>${r.label}</th>`).join('')}</tr></thead><tbody>`;
  const extra = (list) => list.filter(([, ks]) => H.some((r) => ks.some((k) => r.ledger[k]))).map(([name, ks, sign]) => line(name, (r) => ks.reduce((a, k) => a + (r.ledger[k] || 0), 0), sign)).join('');
  h += line('Lot sales', L('lotSales')) + line('Water fees', L('waterFees')) + line('Power fees', L('powerFees')) + extra(LEDGER_LINES);
  h += line('Running costs', (r) => r.ledger.waterOps + r.ledger.powerOps, -1);
  if (H.some((r) => r.ledger.land)) h += line('Land', (r) => r.ledger.land || 0, -1);
  h += line('Roads', L('roads'), -1) + line('Utilities built', (r) => r.ledger.lines + r.ledger.plants, -1) + extra(LEDGER_COSTS);
  h += line('Net', (r) => r.net, 1, 'total');
  h += count('Lots sold', (r) => r.sold) + count('Homes started', (r) => r.built) + count('Moved in', (r) => r.movedIn) + count('Left', (r) => r.movedOut) + count('People', (r) => r.pop);
  h += '</tbody></table>';
  if (game.sim.cash < 0) h += note(`Cash below zero. ${BANKRUPT_MONTHS} month-ends in a row ends the game.`, 'bad');
  return h;
}
export const reportToast = (r) => `${r.label}: ${r.net >= 0 ? '+' : ''}${money(r.net)}, ${fmt(r.sold)} sold, ${fmt(r.movedIn)} in${r.movedOut ? `, ${fmt(r.movedOut)} left` : ''}`;
