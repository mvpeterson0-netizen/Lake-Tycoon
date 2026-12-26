// Game state and screens for milestone 2: starter grant, lot sizing, suggested roads, selling lots.
// Terrain/lake/view state stays in site.js; this module holds the money, the plat (lots + roads),
// what is drawn on top of the terrain, and the panel text.
import { data } from './data.js';
import { PRICE_FACTOR_MIN, PRICE_FACTOR_MAX, PRICE_FACTOR_STEP,
  STARTER_GRANT, FOUR_LANE_MOVE_PER_MILE, M_PER_MILE,
  LOT_PRESETS, LOT_MIN_FT, LOT_MAX_FT, lotDepthFt, PREMIUM_PENINSULA, PREMIUM_VIEW, M_PER_FT, LEAVE_OUT_COST_RATIO, RAVINE_PRICE_FACTOR, STEEP_GRADE, CREEK_MIN_CATCHMENT_CELLS, ROAD_WIDTH_M,
} from './constants.js';
import { shoreLoops, layoutLots, floodedRoads } from './lots.js';
import { routeNetwork, routeThrough, shortestPath, smoothPath, waterDistance } from './network.js';
import { hydrology } from './flood.js';
import { askingPrice, cleanPrice, roadCost, roadExtras, platTotals as totals, purchase } from './economy.js';
import {
  createSim, spend, buildPlant, setRate, requests, population, capacity, homesOn, homeValue, satisfaction,
  appeal, dateLabel, monthIndex, saleRate as saleChance, acceptOffer, declineOffer,
} from './sim.js';
import {
  WATER_LINE_PER_FT, POWER_LINE_PER_FT, PLANT_COST, HOMES_PER_PLANT, FAIR_RATE_TOTAL, MAX_RATE, BANKRUPT_MONTHS, RESIDENTS,
} from './constants.js';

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
  sim: null, // set when the land is bought: time, money and people (sim.js). Cash lives there from then on.
  _cash: STARTER_GRANT,
  get cash() { return this.sim ? this.sim.cash : this._cash; },
  set cash(v) { if (this.sim) this.sim.cash = v; else this._cash = v; },
  frontageFt: 100,
  priceFactor: 1, lots: [], segs: [], links: [], runs: [], depthFt: 200, noPublicRoad: false, unreachableLots: 0,
  loops: null, editWhy: '',
  flood: null, // flooded roads under the current lake
  sel: null, // { type: 'lot' | 'seg', id }
};

export function resetGame() {
  Object.assign(game, {
    sim: null, speed: 0, phase: 'dam', priceFactor: 1, cash: game.grant, lots: [], segs: [], links: [], runs: [], loops: null, flood: null, sel: null,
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
  if (!dem.roads?.length || !lake || lake.status !== 'ok') return (game.flood = none);
  const f = floodedRoads(dem.roads, lake.water, dem.n, dem.cell);
  // ASSUMPTION: classes motorway + trunk are the 4-lane roads Michael wants players to pay to move.
  // Primary and secondary roads (2-lane) that get flooded are simply lost for now, at no cost.
  const fourLaneMi = (f.byClass[0] + f.byClass[1]) / M_PER_MILE;
  const otherMi = (f.byClass[2] + f.byClass[3] + f.byClass[4] + f.byClass[5]) / M_PER_MILE;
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
export function computeActive() {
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
  const net = routeNetwork({
    shoreDist: waterDistance(lake.water, n), ringFrom: ringC - 2.5, ringTo: ringC + 2.5,
    n, cell: dem.cell, elev: dem.elev, acc: hydrology(dem).acc, level: lake.level,
    water: lake.water, wall, noBuild: dem.noBuild || new Uint8Array(n * n), lotMask, existing,
    joins: r.joins,
    runs: runList.map((segs) => ({ pieces: segs.map((s) => ({ id: s.id, pts: s.pts })) })),
  });
  game.noPublicRoad = net.noPublicRoad;
  game.dem = dem;
  game.net = { cost: net.cost, pieceAt: net.pieceAt, existing, water: lake.water, wall };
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
}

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
  const p = purchaseTotal(lake);
  if (p.total > game.grant) return false;
  game.cash = p.left;
  game.phase = 'sell';
  game.sel = null;
  for (const l of game.lots) { l.sold = false; l.home = null; }
  game.sim = createSim({ cash: p.left, lots: game.lots, seed: 1 + Math.floor(Math.random() * 1e6) });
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
  if (!m.items.length || game.cash < m.cost) return false;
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
export const plantBuy = (kind) => buildPlant(game.sim, kind);
export const rateSet = (kind, v) => setRate(game.sim, kind, v);
/** Cheapest road bill before the very first lot can be sold (so the player can never be stuck with no way to earn). */
export function firstSaleCost() {
  let best = Infinity;
  for (const l of activeLots()) best = Math.min(best, missingFor({ type: 'lot', id: l.id }).cost);
  return best === Infinity ? 0 : best;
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
}
export function straighten(link) { link.via = []; if (!reroute(link)) restoreSuggested(link); }
export function restoreSuggested(link) {
  const s = link.suggested;
  link.pts = s.pts.map((p) => [...p]); link.parent = s.parent ? { ...s.parent } : null;
  link.via = []; link.ctrlIdx = [...s.ctrlIdx]; link.join = null;
  measure(link);
  computeActive();
}
export const linkChanged = (l) => l.via.length > 0 || JSON.stringify(l.parent) !== JSON.stringify(l.suggested.parent) ||
  Math.hypot(l.pts[0][0] - l.suggested.pts[0][0], l.pts[0][1] - l.suggested.pts[0][1]) > 0.5;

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
  const it = itemOf(sel);
  it.planned = !it.planned;
  if (it.planned) it.autoDropped = null;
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
const KIND_FILL = { peninsula: 'rgba(255,196,64,0.8)', view: 'rgba(196,140,255,0.8)', ravine: 'rgba(60,200,170,0.75)' };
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
    if (l.home?.occupied) ctx.fillStyle = 'rgba(70,200,120,0.75)';
    else if (l.sold) ctx.fillStyle = 'rgba(70,200,120,0.4)';
    else if (l.kind) ctx.fillStyle = KIND_FILL[l.kind];
    else ctx.fillStyle = sell && !seg.built ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.34)';
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = l.sold ? 'rgba(20,90,50,0.9)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  if (s > 2.2) { // houses grow with their size level; an empty home is grey; each sits fully inside its lot
    for (const l of game.lots) {
      if (!l.home) continue;
      const sp = innerSpot(l);
      const [x, y] = toScreen(sp.x, sp.y);
      const r = Math.max(1.5, Math.min(s * (0.7 + 0.22 * l.home.level), sp.d * s * 0.6)); // roof is 1.5 r high, body 1.2 r wide
      ctx.fillStyle = l.home.occupied ? '#fff' : '#9aa5ab';
      ctx.fillRect(x - r, y - r * 0.6, r * 2, r * 1.3);
      ctx.fillStyle = l.home.occupied ? '#c0392b' : '#6b7479';
      ctx.beginPath(); ctx.moveTo(x - r * 1.2, y - r * 0.6); ctx.lineTo(x, y - r * 1.5); ctx.lineTo(x + r * 1.2, y - r * 0.6); ctx.fill();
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
  if (sell) { // water (cyan, solid) and power (yellow, dashed) lines laid along built roads
    for (const it of builtItems()) {
      if (it.stub) continue;
      if (it.water) { pathOf(ctx, toScreen, it.pts); ctx.strokeStyle = '#5fd4ff'; ctx.lineWidth = Math.max(1, rw * 0.28); ctx.stroke(); }
      if (it.power) { pathOf(ctx, toScreen, it.pts); ctx.setLineDash([rw * 0.7, rw * 0.5]); ctx.strokeStyle = '#ffe14a'; ctx.lineWidth = Math.max(1, rw * 0.28); ctx.stroke(); ctx.setLineDash([]); }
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
  } else if (sel) {
    const it = itemOf(sel);
    pathOf(ctx, toScreen, it.pts);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = rw + 6; ctx.globalAlpha = 0.9; ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ff8a00'; ctx.lineWidth = rw + 2; ctx.stroke();
    ctx.setLineDash([rw * 1.6, rw * 1.1]); ctx.strokeStyle = it.built ? '#8b9096' : sel.type === 'link' ? '#8fe3ff' : '#ffd36b'; ctx.lineWidth = rw; ctx.stroke(); ctx.setLineDash([]);
    if (sel.type === 'link') drawHandles(ctx, toScreen, it);
  }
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
  h += `<p class="hint">Roads are paid for as you build them, not today: ${fmt(t.lotRoadFt / 5280, 2)} mi behind the lots (${money(t.lotRoadCost)}) plus ${fmt(t.linkFt / 5280, 2)} mi of connecting road (${money(t.linkCost)}). A lot sells once a road links it to a public road.${t.lotRoadExtra + t.linkExtra > 0 ? ` Those totals include ${money(t.lotRoadExtra + t.linkExtra)} for steep ground and creek crossings.` : ''}</p>`;
  if (game.noPublicRoad) h += '<p class="hint bad">No public road is known within about 2 km (the map only holds larger roads). Assumption: the network joins the outside world at its largest road group, and that link costs nothing.</p>';
  if (game.unreachableLots) h += `<p class="hint bad">${fmt(game.unreachableLots)} lots have no sensible way to a road (the lake or steep ground is in the way) and were left out.</p>`;
  if (game.leftOut?.lots) h += `<p class="hint">${plural(game.leftOut.lots, 'lot')} (${money(game.leftOut.value)}) left out of the suggested plan: ${game.leftOut.links === 1 ? 'the road' : 'the roads'} to ${game.leftOut.lots === 1 ? 'it costs' : 'them cost'} more than ${LEAVE_OUT_COST_RATIO} times what ${game.leftOut.lots === 1 ? "it" : "they"} would sell for. Tap its dashed road to add it back.</p>`;
  const first = firstSaleCost();
  h += row('Road bill for the first sale', usd(first), p.left < first ? 'bad' : '');
  const stuck = p.left >= 0 && p.left < first;
  if (stuck) h += '<p class="hint bad">The cash left after buying would not cover the cheapest road to a first sale, so the game could not start. Choose a smaller lake or fewer lots, or drop far-away roads.</p>';
  if (p.left < 0) h += '<p class="hint bad">Over budget. Choose bigger or fewer lots, or drop road pieces.</p>';
  return { html: h, left: p.left - (stuck ? 1e12 : 0), total: p.total, first };
}

export function sellStats() {
  const sim = game.sim, lots = activeLots();
  const homes = lots.filter((l) => l.home), occ = homes.filter((l) => l.home.occupied).length;
  return [
    stat('Population', fmt(population(sim))),
    stat('Cash', money(sim.cash)),
    stat('Homes lived in', `${occ} of ${homes.length}`),
    stat('Lots sold', `${lots.filter((l) => l.sold).length} / ${lots.length}`),
    stat('On the market', fmt(readyCount())),
    stat('Mood', `${Math.round(meanMood())} / 100`),
  ].join('');
}
const meanMood = () => {
  const occ = activeLots().filter((l) => l.home?.occupied);
  return occ.length ? occ.reduce((a, l) => a + satisfaction(game.sim, l), 0) / occ.length : 75;
};
export const clockText = () => `${dateLabel(game.sim)} &middot; Pop ${fmt(population(game.sim))}`;
export const hudCash = () => `Cash ${usd(game.cash)}`;

/** A spot well inside the lot (not just the centre, which can fall outside a bent lot) and how far it is from the nearest edge, in cells. */
function innerSpot(l) {
  if (l._in) return l._in;
  const P = l.poly;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  let best = { x: l.cx, y: l.cy, d: -1 };
  const N = 12;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const x = x0 + ((x1 - x0) * i) / N, y = y0 + ((y1 - y0) * j) / N;
    if (!inPoly(x, y, P)) continue;
    let d = Infinity;
    for (let k = 0; k < P.length; k++) d = Math.min(d, distSeg(x, y, P[k], P[(k + 1) % P.length]));
    if (d > best.d) best = { x, y, d };
  }
  return (l._in = best);
}
const KIND_NAME = { peninsula: `Peninsula lot (+${Math.round((PREMIUM_PENINSULA - 1) * 100)}%)`, view: `Hilltop view (+${Math.round((PREMIUM_VIEW - 1) * 100)}%)`, ravine: `Ravine lot (${Math.round((1 - RAVINE_PRICE_FACTOR) * 100)}% cheaper per acre)` };
/** One line on what difficult ground adds to a road's price (empty when nothing). */
function extrasLine(it) {
  const x = it.extras;
  if (!x || !x.total) return '';
  const parts = [];
  if (x.steep) parts.push(`${money(x.steep)} for ${fmt(it.steepFt)} ft of steep ground`);
  if (x.creek) parts.push(`${money(x.creek)} for ${plural(it.creeks, 'creek crossing')}`);
  if (x.bridge) parts.push(`${money(x.bridge)} for a ${fmt(it.bridgeFt)} ft bridge`);
  return `<div class="sub">Includes ${parts.join(' and ')}.</div>`;
}
const pct = (v) => `${(v * 100).toFixed(2)}%`;
function lotSellCard(l, sel) {
  const sim = game.sim;
  let h = '';
  if (l.home) {
    const st = satisfaction(sim, l);
    h += `<div class="sub">${l.home.occupied ? `Home, size ${l.home.level} of 4, ${RESIDENTS[l.home.level - 1]} residents` : 'Empty home, waiting for a household'} &middot; worth ${money(homeValue(l))} &middot; mood ${Math.round(st)}</div>`;
    h += `<div class="sub">Pays ${money(homeValue(l) * (sim.rates.water * !!l.water + sim.rates.power * !!l.power))} a year in fees.</div>`;
  } else if (l.sold) h += `<div class="sub">${l.water && l.power ? 'The owner will start building soon.' : 'The owner is waiting for ' + (l.water ? 'power' : l.power ? 'water' : 'water and power') + '.'}</div>`;
  else if (l.roadOk) h += `<div class="sub">Chance of a buyer this month: ${Math.round(saleChance(game.sim, l) * 100)}%.${l.price > l.suggested * 1.05 ? ' Asking above the suggested price slows sales.' : ''}${!l.water || !l.power ? ' Buyers want water and power too.' : ''}</div>`;
  else h += '<div class="sub">Not on the market until a built road reaches it.</div>';
  if (!l.roadOk) { const b = buildLine(sel); h += `<div class="sub">${b.text}</div>${b.btn}`; return h; }
  h += utilButtons(sel);
  return h;
}
function utilButtons(sel) {
  let h = '';
  for (const k of ['water', 'power']) {
    const m = linesMissing(sel, k);
    if (!m.items.length) continue;
    const NAME = k === 'water' ? 'water' : 'power';
    if (!game.sim.plants[k]) { h += `<div class="sub">Build the ${k === 'water' ? 'water works' : 'power connection'} (below) before laying ${NAME} lines.</div>`; continue; }
    h += `<div class="actions"><button data-act="lay-${k}" ${game.cash >= m.cost ? '' : 'disabled'}>Lay ${NAME} ${usd(m.cost)}</button></div>`;
  }
  return h;
}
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
    let h = l.chord
      ? `<div class="card"><b>${usd(l.price)}</b> &middot; ${fmt(l.acres, 2)} acres of land`
      : `<div class="card"><b>${usd(l.price)}</b> &middot; ${fmt(l.acres, 2)} acres &middot; ${fmt(game.frontageFt)} ft on the water`;
    if (l.kind) h += `<div class="tag">${l.kind === 'ravine' ? '' : '&#9733; '}${KIND_NAME[l.kind]}</div>`;
    if (l.kind === 'ravine') h += '<div class="sub">The whole ravine where the shore folds inland, sold as one big lot. It is steep and awkward, so it sells for less per acre than ordinary lots.</div>';
    if (l.sold) h += `<div class="sub">Sold for ${usd(l.soldFor)}. Price changes do not touch a sold lot.</div>`;
    else {
      const pct = Math.round(game.priceFactor * 100);
      h += `<label class="priceedit">Asking price <input id="lot-price" type="number" inputmode="numeric" min="500" step="500" value="${l.price}"></label>`;
      h += `<div class="sub">Suggested ${usd(l.suggested)}${l.custom != null ? ' &middot; <b class="tagc">set by you</b>, so the all-lots setting does not change it' : pct !== 100 ? ` &middot; all-lots setting ${pct}%` : ''}</div>`;
      if (l.custom != null) h += '<div class="actions"><button data-act="priceReset">Back to suggested</button></div>';
    }
    if (game.phase === 'sell') h += lotSellCard(l, sel);
    return h + '</div>';
  }
  const it = itemOf(sel);
  const isLink = sel.type === 'link';
  if (isLink && game.dragging) { // while a thumb is on a dot: one short line, so the dot and road stay visible
    let c = `<div class="card"><b>${usd(linkCost(it))}</b> &middot; ${fmt(it.newLengthFt)} ft new`;
    if (game.editWhy) c += ` &middot; <span class="bad">${game.editWhy}</span>`;
    else if (it.warn.length) c += ` &middot; <span class="bad">&#9888; ${it.warn.join(' &middot; ')}</span>`;
    return c + '</div>';
  }
  let h;
  if (isLink) {
    const opens = game.lots.filter((l) => l.active && accessSeg(l.seg, newAccess()).links.has(it.id));
    h = `<div class="card"><b>${it.loop ? 'Lake road, closing the loop' : it.ring ? 'Lake road across a gap' : 'Connecting road'}</b> &middot; ${fmt(it.newLengthFt)} ft new &middot; ${usd(linkCost(it))}`;
    if (it.planned) h += `<div class="sub">Opens ${plural(opens.length, 'lot')} (${money(opens.reduce((a, l) => a + l.price, 0))})${linkChanged(it) ? ' &middot; <b class="tagc">changed by you</b>' : ''}</div>`;
    if (it.warn.length) h += `<div class="sub bad">&#9888; ${it.warn.join(' &middot; ')}</div>`;
    h += extrasLine(it);
  } else {
    const val = it.lots.reduce((a, id) => a + game.lots[id].price, 0);
    h = `<div class="card"><b>Road behind lots</b> &middot; ${fmt(it.lengthFt)} ft &middot; ${usd(segCost(it))}`;
    h += `<div class="sub">Serves ${plural(it.lots.length, 'lot')} (${money(val)})</div>`;
    h += extrasLine(it);
  }
  if (game.phase === 'lots') {
    const cut = lotsCutBy(sel);
    if (isLink && it.planned) h += `<div class="sub ${game.editWhy ? 'bad' : ''}">${game.editWhy || 'Drag the dots to bend it or move its join.'}</div>`;
    if (!it.planned) {
      const a = it.autoDropped;
      h += a
        ? `<div class="sub">Left out of the suggested plan: this road costs ${money(a.cost)} and opens only ${plural(a.lots, 'lot')} worth ${money(a.value)}. Add it back if you want ${a.lots === 1 ? 'that lot' : 'those lots'}.</div>`
        : '<div class="sub">Dropped. Add it back to get its lots.</div>';
    }
    h += `<div class="actions"><button data-act="toggle" class="ghost">${it.planned ? `Drop${cut ? ` (cuts off ${plural(cut, 'lot')})` : ''}` : 'Add it back'}</button>`;
    if (isLink && linkChanged(it)) h += '<button data-act="reset" class="ghost">Back to suggested</button>';
    h += '</div>';
  } else if (it.built) h += `<div class="sub">Built.</div>${game.phase === 'sell' ? utilButtons(sel) : ''}`;
  else { const b = buildLine(sel); h += b.btn || ''; }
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


// ---------- sell-phase panels: requests, water and power, prices, last month ----------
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
export function offersHtml() {
  const sim = game.sim;
  return sim.offers.map((o) => {
    const left = o.expires - monthIndex(sim) + 1;
    const what = o.type === 'bulk' ? `A builder offers ${usd(o.total)} for ${o.lots.length} lots (${o.lots.map((i) => i + 1).join(', ')}), paid now. Asking is ${usd(o.asking)}.` : `A buyer offers ${usd(o.total)} for lot ${o.lots[0] + 1} (asking ${usd(o.asking)}), paid now.`;
    return `<div class="card offer"><b>${o.type === 'bulk' ? 'Bulk offer' : 'Offer'}</b> <span class="sub">expires in ${left} ${left === 1 ? 'month' : 'months'}</span><div class="sub">${what}</div><div class="actions"><button data-act="offer-accept" data-id="${o.id}">Accept ${usd(o.total)}</button><button data-act="offer-decline" data-id="${o.id}" class="ghost">Decline</button></div></div>`;
  }).join('');
}
export const offerAct = (what, id) => (what === 'accept' ? acceptOffer(game.sim, +id) : declineOffer(game.sim, +id)) || syncServices();
export function requestsHtml() {
  const sim = game.sim;
  const rq = requests(sim);
  const lotsReady = activeLots().some((l) => l.roadOk);
  for (const k of ['water', 'power']) if (lotsReady && !sim.plants[k]) rq.push({ kind: 'plant', text: `Build the ${k === 'water' ? 'water works' : 'power connection'} so homes can be built` });
  const opp = roadOpportunity();
  if (opp) rq.push({ kind: 'road', lot: opp.lot, text: `Open ${plural(opp.opens, 'more lot')} for sale: build a road to lot ${opp.lot + 1} (${money(opp.cost)})` });
  if (!rq.length) return offersHtml() + '<p class="hint">Nothing needs you right now. Press play and watch the monthly report.</p>';
  const icon = { water: '&#128167;', power: '&#9889;', capacity: '&#9888;', nearfull: '&#9888;', rates: '&#128176;', costs: '&#128176;', unhappy: '&#128577;', price: '&#127991;', plant: '&#128295;', road: '&#128739;' };
  const rows = rq.slice(0, 6).map((q, i) => `<button class="req ${q.kind}" data-req="${i}" data-lot="${q.lot ?? ''}" data-kind="${q.kind}">${icon[q.kind] || ''} ${q.text}</button>`).join('');
  return `${offersHtml()}<div class="reqs"><div class="sub">To do (${rq.length})</div>${rows}${rq.length > 6 ? `<div class="hint">and ${rq.length - 6} more</div>` : ''}</div>`;
}
export function utilsHtml() {
  const sim = game.sim;
  let h = '';
  for (const k of ['water', 'power']) {
    const name = k === 'water' ? 'Water' : 'Power', works = k === 'water' ? 'water works' : 'power connection';
    const cap = capacity(sim, k), used = homesOn(sim, k), la = linesAll(k);
    h += `<div class="util"><div class="brow"><span><b>${name}</b> &middot; ${sim.plants[k] ? `serves ${used} of ${cap} homes` : `no ${works} yet`}</span></div>`;
    h += `<div class="actions"><button data-act="plant-${k}" class="ghost" ${game.cash >= PLANT_COST[k] ? '' : 'disabled'}>${sim.plants[k] ? `Add capacity for ${HOMES_PER_PLANT} homes` : `Build ${works}`} ${usd(PLANT_COST[k])}</button>`;
    if (sim.plants[k] && la.items.length) h += `<button data-act="layall-${k}" class="ghost" ${game.cash >= la.cost ? '' : 'disabled'}>Lay along all built roads ${money(la.cost)}</button>`;
    h += '</div>';
    h += `<label class="rate">${name} rate <b>${pct(sim.rates[k])}</b> of home value a year</label><input type="range" data-rate="${k}" min="0" max="${MAX_RATE}" step="0.0005" value="${sim.rates[k]}" />`;
    h += '</div>';
  }
  const t = sim.rates.water + sim.rates.power;
  h += `<p class="hint">Together ${pct(t)} a year; residents think about ${pct(FAIR_RATE_TOTAL)} is fair. A $250,000 home pays ${usd(250000 * t / 12)} a month. Fees follow property value only. Prices and rates are placeholders. Assumption: pipes and wires follow the roads you build.</p>`;
  return h;
}
export function reportHtml() {
  const r = game.sim.report;
  if (!r) return '<p class="hint">The first monthly report arrives at the end of the first month. Press play.</p>';
  const L = r.ledger;
  let h = `<div class="budget"><div class="sub">${r.label}</div>`;
  h += row('Lot sales', usd(L.lotSales)) + row('Water fees', usd(L.waterFees)) + row('Power fees', usd(L.powerFees));
  h += row('Roads built', `&minus;${usd(L.roads)}`) + row('Pipes and wires built', `&minus;${usd(L.lines)}`) + row('Water and power works built', `&minus;${usd(L.plants)}`);
  h += row('Running costs, water and power', `&minus;${usd(L.waterOps + L.powerOps)}`);
  h += row('Net this month', usd(r.net), r.net < 0 ? 'bad' : 'good');
  h += '</div>';
  h += `<div class="sub">${plural(r.sold, 'lot')} sold &middot; ${plural(r.built, 'home')} started &middot; ${fmt(r.movedIn)} moved in &middot; ${fmt(r.movedOut)} left &middot; population ${fmt(r.pop)}</div>`;
  if (game.sim.cash < 0) h += `<p class="hint bad">Cash is below zero. If it stays below zero for ${BANKRUPT_MONTHS} month-ends in a row, the lake goes bankrupt and the game ends.</p>`;
  return h;
}
export const reportToast = (r) => `${r.label}: ${r.net >= 0 ? '+' : ''}${money(r.net)} &middot; ${plural(r.sold, 'lot')} sold &middot; ${fmt(r.movedIn)} moved in${r.movedOut ? `, ${fmt(r.movedOut)} left` : ''}`;
