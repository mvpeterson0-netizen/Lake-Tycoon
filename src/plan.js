// Game state and screens for milestone 2: starter grant, lot sizing, suggested roads, selling lots.
// Terrain/lake/view state stays in site.js; this module holds the money, the plat (lots + roads),
// what is drawn on top of the terrain, and the panel text.
import { wetness, planDock, dockPoints, waterLoops, pierSpot, pierPoints, pierLength, slipsAt } from './docks.js';
import { drawMarina, drawRestaurant } from './marina-art.js';
import { drawShoreWorks } from './shoreworks.js';
import { drawDirt } from './worksart.js';
import { added, placeAdded } from './amenities.js';
import { drawAdded, drawTrail, beside } from './amenityart.js';
import { roadShare, siteShare, addedShare } from './works.js';
import { marinaBoats, slipsRented } from './marina.js';
import { lotButtons, buildingCard, planningCard, marinaIdeas, ghosts } from './marinaui.js';
import { SHOWS } from './shows.js';
import { data, riversFor } from './data.js';
import { closeGaps, rehang, drawCost } from './roadtool.js';
import { newNames, escapeHtml } from './names.js';
import { PRICE_STEPS, PRICE_ROUND, PRICE_FACTOR_MIN, PRICE_FACTOR_MAX, PRICE_FACTOR_STEP,
  STARTER_GRANT,
  LOT_PRESETS, LOT_MIN_FT, LOT_MAX_FT, lotDepthFt, PREMIUM_PENINSULA, PREMIUM_VIEW, M_PER_FT, LEAVE_OUT_COST_RATIO, RAVINE_PRICE_FACTOR, STEEP_GRADE, CREEK_MIN_CATCHMENT_CELLS, ROAD_WIDTH_M,
} from './constants.js';
import { fmt, money, short, exact, count } from './format.js';
import { tap } from './explain.js';
import { shoreLoops, layoutLots, floodedRoads } from './lots.js';
import { routeNetwork, routeThrough, shortestPath, smoothPath, waterDistance, makeCost } from './network.js';
import * as Grow from './grow.js';
import { overDam } from './damroad.js';
import { copyDam } from './flood.js';
import { hydrology } from './flood.js';
import { layoutBLots } from './blots.js';
import { shrink, quadsOverlap } from './lots.js';
import { estimateLots, GRADE_FRONTAGE_FT } from './gradecalc.js';
import {
  inPoly, distSeg, lotFrame, polyPath, linePath, smoothLine, chainRoads, drawLawn, drawStreets, STREET, drawHouse, drawDock, drawTags,
} from './art.js';
import { lotName, landCost, askingPrice, cleanPrice, priceText, roadCost, roadExtras, platTotals as totals, purchase, fourLaneMove, openCost, firstRoadCheck } from './economy.js';
import {
  createSim, spend, buildPlant, setRate, requests, population, capacity, homesOn, valueNow, satisfaction,
  dateLabel, monthIndex, saleRate as saleChance, priceInterest, acceptOffer, declineOffer,
} from './sim.js';
import { repriceLots } from './widelots.js';
import { stepsHtml, dealRows, snagHtml, finishHtml, permitHtml, wishRows} from './dealui.js';
import { surfacePicker, roadRows, upgradeTable, sidewalkButton } from './roadui.js';
import { costTimes, jobShare, jobMonths } from './simbase.js';
import { LOT_STATES, PLANNED, lotState, waitsFor } from './lotstate.js';
import { syncRoads, borrow, loanRoom, roadLoanRoom, growLoanRoom, growGrant, startExpansion, addLots, takeLots, expanding, drained, grants, nearLeaving } from './town.js';
import { lakeUse, extraBoats, acresPerBoat, damGrade } from './mood.js';
import { status } from './flows.js';
import { townLine, LEDGER_LINES, LEDGER_COSTS } from './townui.js';
import {
  WATER_LINE_PER_FT, POWER_LINE_PER_FT, PLANT_COST, FIRST_ROAD_SPARE, HOMES_PER_PLANT, FAIR_RATE_TOTAL, MAX_RATE, BANKRUPT_MONTHS, RESIDENTS, TOWN_RULES_ON, GROW_TODO_CASH, SURFACES, SURFACE_ORDER, START_SURFACE, B_LAND_COST_PER_ACRE, BUY_OUT_FACTOR, GROW_TODO_SOLD, GROW_LOT_REACH_M, EXPANSION_GRANT_SHARE, GROW_LOAN_PER_LOT, GROW_LOAN_SPARE_MAX, GROW_LOAN_REST, LOAN_FROM_SALES, LAKE_FILL_MONTHS, LOAN_LOT_SHARE, LOAN_MIN, FIRST_ROAD_WINDING,
} from './constants.js';

const EARTH_C = 40075016.686;
export { fmt, money, short };

export const game = {
  phase: 'dam', // 'dam' -> 'lots' -> 'sell'
  grant: STARTER_GRANT,
  sim: null, // set when the land is bought: time, money and people (sim.js). Cash lives there from then on.
  _cash: STARTER_GRANT,
  get cash() { return this.sim ? this.sim.cash : this._cash; },
  set cash(v) { if (this.sim) this.sim.cash = v; else this._cash = v; },
  get surface() { return this.sim?.town ? this.sim.town.surface : this._surface; }, // what the next road is built of
  set surface(v) { if (this.sim?.town) this.sim.town.surface = v; else this._surface = v; },
  _surface: START_SURFACE,
  frontageFt: 100,
  bAll: false, // the player asked for B lots along the whole lake road
  priceFactor: 1, lots: [], segs: [], links: [], runs: [], depthFt: 200, noPublicRoad: false, unreachableLots: 0,
  loops: null, editWhy: '',
  flood: null, // flooded roads under the current lake
  sel: null, // { type: 'lot' | 'seg', id }
  // A bigger lake (grow.js). The plan is made in the 'dam' and 'lots' phases again, on top of the town that is there.
  growing: null, // the plan being made: { n, base, keep, oldWater, level, bill, ... }, dropped on cancel
  names: newNames(), // what the player calls the lake and its main road
  filling: null, // paid for, water still rising: { dam, level, acres, road, start, final }
};
/** Part of the plan on screen, not of the town that is already there. Before the first purchase everything is. */
export const isDraft = (x) => !game.growing || x.batch === game.growing.n;

export function resetGame() {
  Object.assign(game, {
    sim: null, speed: 0, phase: 'dam', priceFactor: 1, bAll: false, cash: game.grant, lots: [], segs: [], links: [], runs: [], loops: null, flood: null, sel: null, growing: null, filling: null, names: newNames(),
    _surface: START_SURFACE,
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
  const f = floodedRoads(dem.roads, game.growing ? lake.newWet : lake.water, dem.n, dem.cell); // a bigger lake: only what it newly reaches
  // ASSUMPTION: classes motorway + trunk are the 4-lane roads Michael wants players to pay to move.
  // Primary and secondary roads (2-lane) that get flooded are simply lost for now, at no cost.
  game.flood = { runs: f.runs, ...fourLaneMove(f.byClass) };
  return game.flood;
}

// ---------- plat: lots, road pieces behind them, connecting roads ----------
const M_PER_FT_ = 0.3048;

/** Mark what is still in the plan. A road piece is in the plan only if it and everything between it and the
 *  public road (earlier pieces in its run, connecting roads) has not been dropped, and it can be reached at all. */
export function accessSeg(id, out) {
  const s = game.segs[id], run = game.runs[s.run];
  if (run.unreachable) { out.bad = true; return out; }
  const [a, b] = [Math.min(run.attach, s.idx), Math.max(run.attach, s.idx)];
  for (let i = a; i <= b; i++) out.segs.add(run.segs[i]);
  if (run.link >= 0) accessLink(run.link, out);
  return out;
}
export function accessLink(id, out) {
  if (out.links.has(id)) return out;
  out.links.add(id);
  const l = game.links[id];
  if (l.parent?.type === 'seg') accessSeg(l.parent.id, out);
  else if (l.parent?.type === 'link') accessLink(l.parent.id, out);
  return out;
}
/** A lots and most B lots sit on a road piece; a B lot can also sit on a stretch of lake road between pieces. */
const accessLot = (l, out) => (l.link != null ? accessLink(l.link, out) : accessSeg(l.seg, out));
export const newAccess = () => ({ segs: new Set(), links: new Set(), bad: false });
export function accessOf(sel) {
  const out = newAccess();
  if (sel.type === 'lot') accessLot(game.lots[sel.id], out);
  else if (sel.type === 'seg') accessSeg(sel.id, out);
  else accessLink(sel.id, out);
  return out;
}
const roadIn = (l) => (l.link != null ? game.links[l.link] : game.segs[l.seg]).active;
/** A B lot the player could still add: its road is in the plan. */
export const isSpare = (l) => l.row === 'B' && !l.on && !l.gone && !l.pending && roadIn(l);
export function computeActive() {
  for (const s of game.segs) {
    const a = accessSeg(s.id, newAccess());
    s.active = !a.bad && [...a.segs].every((i) => game.segs[i].planned) && [...a.links].every((i) => game.links[i].planned);
  }
  for (const l of game.links) {
    const a = accessLink(l.id, newAccess());
    l.active = !a.bad && [...a.links].every((i) => game.links[i].planned) && [...a.segs].every((i) => game.segs[i].planned);
  }
  for (const l of game.lots) l.active = roadIn(l) && (l.row !== 'B' || !!l.on) && !l.gone && !l.pending && !l.site;
}
/** Lots the town uses: for homes, or built on by the player (marina.js). */
const inUse = (l) => l.active || (!!l.site && !l.gone && roadIn(l));

export function rasterPolys(n, polys, lineWidth) {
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
  const { n } = dem, g = game.growing;
  const town = g ? fitTown(dem, lake, wallCells) : null; // what stands there already, moved out of the water's way
  if (!g) { game.lots = []; game.segs = []; game.links = []; game.runs = []; }
  game.acres = lake.acres;
  const base = { lots: game.lots.length, segs: game.segs.length, links: game.links.length, runs: game.runs.length };
  const wall = town ? town.wall : new Uint8Array(n * n);
  for (const i of wallCells) wall[i] = 1;
  if (!game.loops) game.loops = shoreLoops(lake.water, n);
  const blocked = (i) => lake.water[i] === 1 || wall[i] === 1 || (dem.noBuild && dem.noBuild[i] === 1) ||
    (dem.roadMask && dem.roadMask[i] === 1) || (town && town.mask[i] === 1);
  const r = layoutLots({
    n, cell: dem.cell, elev: dem.elev, water: lake.water, level: lake.level,
    blocked: town ? (i) => blocked(i) || !town.newShore(i) : blocked, loops: game.loops, frontageFt: game.frontageFt,
    hard: (i) => (dem.noBuild && dem.noBuild[i] === 1) || (dem.roadMask && dem.roadMask[i] === 1) || (town && town.mask[i] === 1), wall, keep: town?.keep,
  });
  if (g) { // the new shore's lots and roads carry on where the town's numbers stop
    let no = Math.max(0, ...game.lots.filter((l) => l.row !== 'B').map((l) => l.no ?? l.id + 1));
    for (const l of r.lots) Object.assign(l, { id: l.id + base.lots, seg: l.seg + base.segs, batch: g.n, no: ++no });
    for (const s of r.segs) Object.assign(s, { id: s.id + base.segs, run: s.run + base.runs, lots: s.lots.map((i) => i + base.lots), batch: g.n });
    for (const j of r.joins) { j.pieceA += base.segs; j.pieceB += base.segs; }
    for (const e of r.ends) e.piece += base.segs;
    for (const e of r.apart) { e.pieceA += base.segs; e.pieceB += base.segs; }
  }
  for (const l of r.lots) l.frontFt = game.frontageFt;
  game.lots.push(...r.lots); game.segs.push(...r.segs); game.depthFt = r.depthFt;
  for (const l of r.lots) l.suggested = l.price;
  repriceLots(game.sim, r.lots, game.surface); // what the layout works out, more in a bigger town; l.price from here on is the asking price
  applyPrices();
  game.sel = null;

  // group the pieces into runs (pieces joined end to end), then route them into one network
  const byRun = new Map();
  for (const s of r.segs) (byRun.get(s.run) || byRun.set(s.run, []).get(s.run)).push(s);
  const runList = [...byRun.keys()].sort((a, b) => a - b).map((k) => byRun.get(k).sort((a, b) => a.idx - b.idx));
  const lotMask = rasterPolys(n, game.lots.filter((l) => l.batch === g?.n || inUse(l)).map((l) => l.poly), 3);
  const existing = town ? town.existing : publicRoads(dem, lake.water);
  const ringC = (game.depthFt * M_PER_FT_) / dem.cell + (ROAD_WIDTH_M / 2 + 1) / dem.cell + 0.5; // where the roads behind the lots run, in cells from the water
  const shoreDist = waterDistance(lake.water, n);
  const net = routeNetwork({
    shoreDist, ringFrom: ringC - 2.5, ringTo: ringC + 2.5,
    n, cell: dem.cell, elev: dem.elev, acc: hydrology(dem).acc, level: lake.level,
    water: lake.water, wall, noBuild: dem.noBuild || new Uint8Array(n * n), lotMask, existing,
    joins: r.joins, own: town?.own, linkBase: base.links,
    runs: runList.map((segs) => ({ pieces: segs.map((s) => ({ id: s.id, pts: s.pts })) })),
  });
  game.noPublicRoad = net.noPublicRoad;
  game.dem = dem;
  game.net = { dams: lake.dams, cost: net.cost, pieceAt: net.pieceAt, existing, water: lake.water, wall, shoreDist, level: lake.level, blocked };
  const links = net.links.map((l) => ({
    ...(g ? { batch: g.n } : {}), id: l.id, pts: l.pts, run: l.run < 0 ? -1 : l.run + base.runs, parent: l.parent,
    lengthFt: l.lengthM / M_PER_FT_, newLengthFt: l.newLengthM / M_PER_FT_, planned: true, built: false, active: true,
    stub: !l.ring && l.newLengthM < 3 && l.lengthM < 18, // roads that merely touch: kept in the network, not drawn or pickable
    ring: !!l.ring, loop: !!l.loop, // a stretch of the lake road across a gap between lots
  }));
  game.links.push(...links);
  game.runs.push(...runList.map((segs, ri) => ({
    segs: segs.map((s) => s.id), attach: net.attach[ri] || 0, unreachable: net.unreachable.includes(ri),
    link: links.find((l) => l.run === ri + base.runs)?.id ?? -1,
  })));
  for (const l of links) {
    l.attachPiece = net.links[l.id - base.links].attachPiece;
    l.via = []; l.join = null; l.ctrlIdx = [0, l.pts.length - 1];
    snapEnds(l);
    ontoDams(l);
    measure(l);
    l.suggested = snapshot(l);
  }
  if (g) {
    for (const l of links) if (l.stub && l.parent && l.lengthFt > 10) Object.assign(l, { stub: false, ring: true }); // the last few feet to the old road show too
    closeRing(r.ends);
  }
  closeGaps(r.apart);
  for (const sg of r.segs) hardGround(sg); // road pieces behind the lots: the same difficult-ground extras
  game.unreachableLots = r.lots.filter((l) => game.runs[game.segs[l.seg].run].unreachable).length;
  rehang();
  leaveOutCostly();
  layB();
}

/** Join the lake road behind the new lots to the one behind the old lots next to them, where the network does not do so already. */
function closeRing(ends) {
  const { dem, growing: g } = game;
  for (const e of ends) {
    const old = game.segs[game.lots[e.old].seg];
    if (!old?.active) continue;
    const to = nearestOnLine(old.pts, e.pt[0], e.pt[1]);
    if (game.links.some((l) => isDraft(l) && [l.pts[0], l.pts.at(-1)].some((p) => Math.hypot(p[0] - e.pt[0], p[1] - e.pt[1]) < 4) && [l.pts[0], l.pts.at(-1)].some((p) => Math.hypot(p[0] - to.x, p[1] - to.y) < 6))) continue;
    const path = e.pts ? null : to.d < 1.5 ? [[to.x, to.y], e.pt] : shortestPath(game.net.cost, dem.n, to.x, to.y, e.pt[0], e.pt[1], 40);
    if (!path && !e.pts) continue;
    const pts = e.pts || [[to.x, to.y], ...smoothPath(path, 3).slice(1, -1), e.pt];
    if (!e.pts && pts.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0) > 2.5 * to.d + 12) continue; // never a long swing
    const l = { batch: g.n, id: game.links.length, pts, run: -1, parent: { type: 'seg', id: old.id }, attachPiece: e.piece, planned: true, built: false, active: true, ring: true, loop: true, via: [], join: null, ctrlIdx: [0, pts.length - 1] };
    ontoDams(l);
    if (e.pts && wetOf(l.pts) > 6) continue; // a plain line over open water is no road
    measure(l);
    l.suggested = snapshot(l);
    game.links.push(l);
  }
}
/** Cells of a road in the water, off the dam. */
const wetOf = (pts, { water, wall } = game.net, n = game.dem.n) => pts.reduce((c, [x, y], i) => {
  if (!i) return c;
  const k = Math.round((y + pts[i - 1][1]) / 2) * n + Math.round((x + pts[i - 1][0]) / 2);
  return water[k] && !wall[k] ? c + Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]) : c;
}, 0);
/** Cells of the public roads that stay dry. */
export function publicRoads(dem, water) {
  const m = rasterPolys(dem.n, (dem.roads || []).map(roadLine), 1.3);
  for (let i = 0; i < m.length; i++) if (water[i]) m[i] = 0;
  return m;
}
function hardGround(sg) {
  const t = terrainOf(sg.pts, () => true);
  sg.steepFt = t.steepFt; sg.creeks = t.creeks; sg.bridgeFt = t.bridgeFt; sg.extras = roadExtras(t); sg.extra = sg.extras.total;
  return t;
}

// ---------- B lots: across the lake road ----------
/** Lay the B lots again after the lots or roads changed. Ones the player added, and prices they set, stay with the spot. */
export function layB() {
  if (game.phase !== 'lots') return;
  const { dem, net } = game, old = game.lots.filter((l) => l.row === 'B' && isDraft(l)), first = game.lots.findIndex((l) => l.row === 'B' && isDraft(l));
  if (first >= 0) game.lots.length = first; // they always come last
  computeActive();
  const near = (game.frontageFt * M_PER_FT) / dem.cell / 2;
  const roads = [...game.segs.filter((s) => s.active).map((s) => ({ type: 'seg', id: s.id, pts: s.pts, lake: isDraft(s) })),
    ...game.links.filter((l) => l.active && !l.stub).map((l) => ({ type: 'link', id: l.id, pts: l.pts, lake: l.ring && isDraft(l) }))];
  const made = layoutBLots({
    n: dem.n, cell: dem.cell, elev: dem.elev, acc: hydrology(dem).acc, level: net.level, blocked: net.blocked, shoreDist: net.shoreDist,
    roads, lots: game.growing ? game.lots.filter((l) => inUse(l) || isDraft(l)) : game.lots, frontageFt: game.frontageFt,
  });
  const no = Math.max(0, ...game.lots.filter((l) => l.row === 'B').map((l) => l.no)), n = game.growing?.n;
  for (const l of made) {
    const was = old.find((o) => Math.hypot(o.cx - l.cx, o.cy - l.cy) < near);
    game.lots.push({ ...l, ...(n ? { batch: n } : {}), no: l.no + no, frontFt: game.frontageFt, id: game.lots.length, suggested: l.price, on: was ? was.on : game.bAll, custom: was?.custom ?? null });
    repriceLots(game.sim, [game.lots.at(-1)], game.surface);
  }
  applyPrices();
  computeActive();
  if (n) dropSpares();
}
/** B lots not yet in the plan: all of them, the ones along a road, or a single one. */
export function spareB(sel) {
  const lots = !sel ? game.lots.filter((l) => isSpare(l) && isDraft(l)) : sel.type === 'lot' ? [game.lots[sel.id]].filter(isSpare) : game.lots.filter((l) => isSpare(l) && l[sel.type] === sel.id);
  return { lots, cost: lots.reduce((a, l) => a + landCost(l), 0), value: lots.reduce((a, l) => a + l.price, 0) };
}
/** Put B lots in the plan. Before buying they join the land bill; afterwards their land is paid for now. */
export function addB(sel) {
  const { lots, cost } = spareB(sel);
  if (!lots.length) return false;
  if (game.phase === 'sell') {
    if (game.sim.over || !canPay(cost)) return false;
    spend(game.sim, 'land', cost, count(lots.length, 'B lot'), `${fmt(lots.reduce((a, l) => a + l.acres, 0), 1)} ac × ${exact(B_LAND_COST_PER_ACRE)}`);
  }
  for (const l of lots) l.on = true;
  computeActive();
  if (game.phase === 'sell') syncServices();
  return true;
}
/** Take B lots out again, only while planning. */
export function dropB(sel) {
  if (game.phase !== 'lots') return;
  for (const l of game.lots) if (l.row === 'B' && isDraft(l) && (!sel || (sel.type === 'lot' ? l.id === sel.id : l[sel.type] === sel.id))) l.on = false;
  computeActive();
}
export function setAllB(on) { game.bAll = on; if (on) addB(); else dropB(); }

/** The suggested plan skips a connecting road that costs more than the lots it alone opens would sell for.
 *  The player can add it back; nothing about prices changes. */
export function leaveOutCostly() {
  game.leftOut = { links: 0, lots: 0, value: 0, cost: 0 };
  for (let guard = 0; guard < 50; guard++) {
    let worst = null;
    for (const l of game.links) {
      if (l.stub || l.ring || !l.planned || !l.active || !isDraft(l)) continue; // the lake road itself is never left out
      const cut = game.lots.filter((x) => x.active && accessLot(x, newAccess()).links.has(l.id)); // B lots may face a connecting road
      const value = cut.reduce((a, x) => a + x.price, 0);
      const gap = linkCost(l, 'asphalt') - value * LEAVE_OUT_COST_RATIO;
      if (gap > 0 && (!worst || gap > worst.gap)) worst = { l, gap, cut, value };
    }
    if (!worst) break;
    worst.l.planned = false;
    worst.l.autoDropped = { cost: linkCost(worst.l, 'asphalt'), lots: worst.cut.length, value: worst.value };
    computeActive();
  }
  for (const l of game.links) if (l.autoDropped && isDraft(l)) {
    game.leftOut.links++; game.leftOut.cost += l.autoDropped.cost;
  }
  const out = game.lots.filter((x) => isDraft(x) && x.row !== 'B' && !x.active && !game.runs[game.segs[x.seg].run].unreachable);
  game.leftOut.lots = out.length;
  game.leftOut.value = out.reduce((a, x) => a + x.price, 0);
}

/** What is in the plan on screen: everything, or while a bigger lake is planned only what it adds. */
export const activeSegs = () => game.segs.filter((s) => s.active && isDraft(s));
export const activeLinks = () => game.links.filter((l) => l.active && isDraft(l));
export const activeLots = () => game.lots.filter((l) => l.active && isDraft(l));

export const segCost = (s, surface = game.surface) => (roadCost(s.lengthFt, surface) + (s.extra || 0)) * costTimes(game.sim);
export const linkCost = (l, surface = game.surface) => (roadCost(l.newLengthFt, surface) + (l.extra || 0)) * costTimes(game.sim);
export const platTotals = () => totals(activeLots(), activeSegs(), activeLinks(), costTimes(game.sim), game.surface);
/** Pick what the next roads are made of. Lots without a road yet are priced for it. */
export function setSurface(id) {
  if (!SURFACES[id]) return;
  game.surface = id;
  repriceLots(game.sim, game.lots, id);
  applyPrices();
}
/** The road piece or connecting road behind a key such as s3 or l0. */
export const roadItem = (key) => (key[0] === 's' ? game.segs : game.links)[+key.slice(1)];

/** Cost of everything bought up front (land under the lake + dam + moving 4-lane roads + shore land). */
export function purchaseTotal(lake) {
  const t = platTotals();
  return purchase({
    grant: game.grant, damCost: lake.cost, moveCost: game.flood?.moveCost || 0,
    landCost: game.phase === 'dam' ? 0 : t.landCost,
  });
}

export function buy(lake) {
  const p = purchaseTotal(lake), start = startCheck(p), surface = game.surface;
  if (!start.ok) return false;
  game.cash = p.left;
  game.phase = 'sell';
  game.sel = null;
  for (const l of game.lots) { l.sold = false; l.home = null; }
  game.sim = createSim({ cash: p.left, lots: game.lots, seed: 1 + Math.floor(Math.random() * 1e6), rules: TOWN_RULES_ON, damCost: lake.damCost + (lake.spillCost || 0), acres: lake.acres });
  game.surface = surface;
  if (start.loan) borrow(game.sim, start.loan);
  game.speed = 0; // starts paused so the first roads and pipes can be planned
  syncServices();
  return true;
}

const itemCost = (it, surface) => (it.kind === 'link' ? linkCost(game.links[it.id], surface) : segCost(game.segs[it.id], surface));
/** Road pieces and connecting roads that must still be built before `sel` is joined to the public road, at the price of `surface`. */
export function missingFor(sel, surface = game.surface) {
  const a = accessOf(sel);
  const items = [];
  for (const i of a.links) if (!game.links[i].built) items.push({ kind: 'link', id: i });
  for (const i of a.segs) if (!game.segs[i].built) items.push({ kind: 'seg', id: i });
  return { items, cost: items.reduce((c, it) => c + itemCost(it, surface), 0), links: items.filter((i) => i.kind === 'link').length };
}
/** For a card: how much dearer building is in a town this big, or ''. */
export const dearer = () => { const t = costTimes(game.sim); return t > 1.004 ? `, +${Math.round((t - 1) * 100)}% in a bigger town` : ''; };
export function buildTo(sel) {
  const m = missingFor(sel);
  if (!m.items.length || !canPay(m.cost, opensLot(m))) return false;
  spend(game.sim, 'roads', m.cost, m.items.map((i) => {
    const it = (i.kind === 'link' ? game.links : game.segs)[i.id], extra = it.extra || 0;
    return { what: i.kind === 'link' && !it.ring ? 'Connecting road' : game.names.road ? escapeHtml(game.names.road) : 'Main road', how: `${fmt(itemFt(it))} ft of ${SURFACES[game.surface].name.toLowerCase()} × ${exact(SURFACES[game.surface].cost)}${extra ? ` + ${exact(extra)} for hard ground` : ''}${dearer()}`, amt: itemCost(i) };
  }));
  for (const it of m.items) Object.assign((it.kind === 'link' ? game.links : game.segs)[it.id], { built: true, laid: game.sim.day }); // laid: the day the crew started, for the map
  rehang(); // a finished road can be a cheaper way out for the lots next to it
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
    if (!inUse(l)) { l.roadOk = l.water = l.power = false; delete l.way; continue; }
    const a = accessOf({ type: 'lot', id: l.id });
    const items = [...[...a.segs].map((i) => game.segs[i]), ...[...a.links].map((i) => game.links[i])];
    l.way = [...[...a.segs].map((i) => `s${i}`), ...[...a.links].map((i) => `l${i}`)];
    l.roadOk = !a.bad && items.every((it) => it.built);
    l.water = l.roadOk && items.every((it) => it.water);
    l.power = l.roadOk && items.every((it) => it.power);
  }
  syncRoads(game.sim, [...game.segs.map((s, i) => [`s${i}`, s]), ...game.links.map((l, i) => [`l${i}`, l])]
    .filter(([, it]) => it.active && it.built).map(([key, it]) => ({ key, ft: itemFt(it), surface: it.surface })));
}
/** Water or power line, $ a foot today. */
export const lineRate = (kind) => (kind === 'water' ? WATER_LINE_PER_FT : POWER_LINE_PER_FT) * costTimes(game.sim);
const CHEAPEST = SURFACE_ORDER[0];
const itemFt = (it) => it.newLengthFt ?? it.lengthFt ?? 0;
const builtItems = () => [...activeSegs(), ...activeLinks()].filter((it) => it.built);
/** Built road pieces on the way to `sel` that still lack this utility (lines follow built roads: an assumption). */
export function linesMissing(sel, kind) {
  const a = accessOf(sel);
  const items = [...[...a.segs].map((i) => game.segs[i]), ...[...a.links].map((i) => game.links[i])].filter((it) => it.built && !it[kind]);
  return { items, cost: items.reduce((c, it) => c + itemFt(it) * lineRate(kind), 0), ft: items.reduce((c, it) => c + itemFt(it), 0) };
}
function layItems(items, kind, cost, ft) {
  if (!game.sim.plants[kind] || game.cash < cost || !items.length) return false;
  spend(game.sim, 'lines', cost, kind === 'water' ? 'Water lines' : 'Power lines', `${fmt(ft)} ft × ${exact(lineRate(kind))}`);
  game.sim.lineFt[kind] += ft;
  for (const it of items) it[kind] = true;
  syncServices();
  return true;
}
export const layTo = (sel, kind) => { const m = linesMissing(sel, kind); return layItems(m.items, kind, m.cost, m.ft); };
/** Every built road piece that still lacks the line. */
export function linesAll(kind) {
  const items = builtItems().filter((it) => !it[kind]);
  return { items, cost: items.reduce((c, it) => c + itemFt(it) * lineRate(kind), 0), ft: items.reduce((c, it) => c + itemFt(it), 0) };
}
export const layAll = (kind) => { const m = linesAll(kind); return layItems(m.items, kind, m.cost, m.ft); };
export const plantBuy = (kind) => canPay(PLANT_COST[kind]) && buildPlant(game.sim, kind);
export const rateSet = (kind, v) => setRate(game.sim, kind, v);
/** The unsold lot with the cheapest road bill: { lot, cost }, cost Infinity when there is none. */
export function firstLot(surface = game.surface) {
  let best = { lot: null, cost: Infinity };
  for (const l of activeLots()) {
    if (l.sold || l.held || accessOf({ type: 'lot', id: l.id }).bad) continue;
    const { cost } = missingFor({ type: 'lot', id: l.id }, surface);
    if (cost < best.cost) best = { lot: l, cost };
  }
  return best;
}
export const loanable = () => (game.sim ? loanRoom(game.sim) : TOWN_RULES_ON ? activeLots().reduce((a, l) => a + l.suggested, 0) * LOAN_LOT_SHARE : 0);
/** Whether the plan on screen leaves enough to open a first lot, alone or with a day-one loan. The cheapest surface will do. */
export const startCheck = (p) => { const first = firstLot(CHEAPEST).cost; return { first, ...firstRoadCheck({ left: p.left, first, room: loanable() }) }; };
/** Money that must stay reachable until the first lot has a road, so no spending can leave the player with nothing to sell. */
const roadHold = () => (game.phase !== 'sell' || activeLots().some((l) => l.roadOk || l.sold) ? 0 : firstLot(CHEAPEST).cost);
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
  const m = missingFor(sel), loan = roadLoan(m);
  return !!loan && borrow(game.sim, loan, Math.max(loan, loanable())) && buildTo(sel);
}
/** The loan that builds the missing road, or 0. The bank counts the lots that road opens, on top of what it lends anyway. */
function roadLoan({ cost, items }) {
  if (!game.sim?.town) return 0;
  const ids = new Set(items.map((i) => i.kind + i.id));
  const opens = game.lots.filter((l) => l.active && !l.sold && !l.roadOk && missingFor({ type: 'lot', id: l.id }).items.every((i) => ids.has(i.kind + i.id)));
  const room = roadLoanRoom(game.sim, opens.reduce((a, l) => a + l.suggested, 0));
  const c = firstRoadCheck({ left: Math.max(0, game.cash), first: cost + Math.max(0, -game.cash), room });
  return c && c.ok ? c.loan : 0;
}
export const readyCount = () => game.lots.filter((l) => l.active && !l.sold && l.roadOk).length;

// ---------- editing connecting roads: snapping, re-routing through the player's points ----------
export function nearestOnLine(pts, x, y) {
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
export const roadLine = (r) => Array.from(r.xs, (x, i) => [x, r.ys[i]]);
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
    if (!s.active && !isDraft(s) || !s.planned || game.runs[s.run].unreachable) continue;
    if (forLink && accessSeg(s.id, newAccess()).links.has(forLink.id)) continue;
    consider(s.pts, { type: 'seg', id: s.id });
  }
  for (const l of game.links) {
    if (l === forLink || l.stub || !l.planned || (!l.active && !isDraft(l))) continue;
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
/** A road at a dam runs over its top, not through the water beside it. True when the road was moved. */
function ontoDams(link, { dams, water, wall } = game.net) {
  let moved = false;
  if (!wall || !water) return moved;
  const lots = game.lots.filter((l) => l.active);
  for (const d of dams || []) {
    const pts = overDam(link.pts, d, { n: game.dem.n, water, wall, avoid: (x, y) => lots.some((l) => Math.abs(l.cx - x) < 20 && Math.abs(l.cy - y) < 20 && inPoly(x, y, l.poly)) });
    if (pts) { link.pts = pts; moved = true; }
  }
  if (moved && link.ctrlIdx) link.ctrlIdx = link.ctrlIdx.map((_, i, all) => (i === 0 ? 0 : i === all.length - 1 ? link.pts.length - 1 : nearestIndex(link.pts, link.via[i - 1])));
  return moved;
}
const nearestIndex = (pts, q) => pts.reduce((b, p, i) => (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.hypot(pts[b][0] - q[0], pts[b][1] - q[1]) ? i : b), 0);
/** Saved games from before roads kept to the dam's top: put them there. The road is already paid for, so nothing is charged. */
export function mendDamRoads(dams, water, wallCells) {
  const wall = new Uint8Array(water.length);
  for (const i of wallCells) wall[i] = 1;
  const len = (q) => q.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]) : 0), 0);
  for (const l of game.links) {
    const was = len(l.pts);
    if (l.lost || !ontoDams(l, { dams, water, wall })) continue;
    const f = len(l.pts) / (was || 1);
    l.lengthFt *= f; l.newLengthFt *= f;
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
export function measure(link) {
  const t = terrainOf(link.pts, (c) => !game.net.existing[c] && game.net.pieceAt[c] < 0);
  link.lengthFt = t.lengthFt;
  link.newLengthFt = t.newLengthFt;
  link.stub = !link.ring && !link.drawn && link.newLengthFt < 10 && link.lengthFt < 60; // roads that merely touch; anything longer is drawn
  link.steepFt = t.steepFt; link.creeks = t.creeks; link.bridgeFt = t.bridgeFt;
  link.extras = roadExtras(t);
  link.extra = link.extras.total;
  link.warn = [];
  if (t.grade >= STEEP_GRADE) link.warn.push(`Steep, about ${Math.round(t.grade * 100)}% grade`);
  if (t.bridgeFt > 5) link.warn.push(`Bridge, about ${Math.round(t.bridgeFt)} ft`);
  if (t.creeks) link.warn.push(`Crosses ${t.creeks === 1 ? 'a creek' : `${t.creeks} creeks`}`);
}
export const snapshot = (l) => ({ pts: l.pts.map((p) => [...p]), parent: l.parent ? { ...l.parent } : null, via: l.via.map((p) => [...p]), ctrlIdx: [...l.ctrlIdx] });

/** Re-route a link through the join point, the player's via points and its end. Returns false if a leg has no way through. */
let rerouteWhy = '';
function reroute(link) {
  const { dem } = game, { n } = dem;
  const start = link.pts[0], end = link.pts[link.pts.length - 1];
  const r = routeThrough(costFor(link), n, [link.join || start, ...link.via, end], 45);
  if (!r.all) { rerouteWhy = r.why; return false; }
  const { all, idx } = r;
  let pts = smoothPath(all, 3);
  if (link.via.length) { // a bend the player placed gets a rounder curve, as long as it stays on buildable ground
    const round = smoothPath(all, 9);
    const { mulOf } = costFor(link);
    if (round.every(([x, y]) => Number.isFinite(mulOf(Math.round(y) * n + Math.round(x))))) pts = round;
  }
  const s0 = link.join || start;
  pts[0] = [s0[0], s0[1]];
  pts[pts.length - 1] = [end[0], end[1]];
  link.pts = pts;
  link.ctrlIdx = idx;
  ontoDams(link);
  measure(link);
  return true;
}
/** Roads the player drew may cross water and are measured afresh; suggested ones stay on land. */
const costFor = (link) => (link?.drawn ? drawCost(link) : game.net.cost);
const isOpenCell = (x, y, link) => {
  const { n } = game.dem;
  if (x < 2 || y < 2 || x > n - 3 || y > n - 3) return false;
  return Number.isFinite(costFor(link).mulOf(Math.round(y) * n + Math.round(x)));
};

/** Handles to draw/drag on a selected link: where it joins, the player's bend points, and "+" ghosts between them. */
export function linkHandles(link) {
  if (!link || !link.planned || !isDraft(link) || !(game.phase === 'lots' || (link.drawn && !link.built && game.phase === 'sell'))) return [];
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
    if (!isOpenCell(j.x, j.y, link)) return { ok: false, why: 'Water: no joining in the lake.' };
    link.parent = j.parent;
    link.join = [j.x, j.y];
    link.pts[0] = [j.x, j.y];
    if (!reroute(link)) { restore(); return { ok: false, why: rerouteWhy }; }
    computeActive();
    return { ok: true };
  }
  if (!isOpenCell(x, y, link)) return { ok: false, why: link.drawn ? 'Lots or a lake in the way.' : 'Water, a lake or lots in the way.' };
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
  if (s.parent && accessOf(s.parent).links.has(link.id)) return; // that road now gets its own way out over this one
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
  for (const s of game.segs) near(s.pts, { type: 'seg', id: s.id }, isDraft(s) && (lotsPhase ? !game.runs[s.run].unreachable : s.active));
  for (const l of game.links) near(l.pts, { type: 'link', id: l.id }, isDraft(l) && !l.stub && (lotsPhase || l.active));
  if (best) return best;
  for (const l of game.lots) {
    if ((!inUse(l) && !isSpare(l) && !l.pending) || !isDraft(l)) continue;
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
  rehang();
  layB();
}
/** How many lots would be cut off from the public road if this piece were dropped. */
function lotsCutBy(sel) {
  const it = itemOf(sel);
  if (!it.planned) return 0;
  const before = activeLots().length, keep = copy({ runs: game.runs, links: game.links });
  it.planned = false; rehang(); // another road may take over
  const after = activeLots().length;
  game.runs = keep.runs;
  game.links.forEach((l, i) => Object.assign(l, keep.links[i]));
  it.planned = true; computeActive();
  return before - after;
}

// ---------- drawing (on top of the ground; `s` = CSS px per cell, `px` = device pixels per CSS pixel) ----------
const frameOf = (l) => lotFrame(l);
let shoreline = { water: null };
/** Wipe yards and lot lines off the water, so the drawn shore stays the shore. */
function clearWater(ctx, toScreen, s) {
  const path = shorePath();
  const [x, y] = toScreen(0, 0);
  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill(path, 'evenodd');
  ctx.restore();
}
/** The drawn shoreline as a path in cells. */
export function shorePath() {
  const { water } = game.net, { n } = game.dem;
  if (shoreline.water !== water) {
    const path = new Path2D();
    for (const loop of waterLoops(water, n, wetness(water, n))) { loop.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath(); }
    shoreline = { water, path };
  }
  return shoreline.path;
}
let docks = { water: null };
/** The softened lake the docks are checked against, worked out once for the lake as it stands. */
export function waterNow() {
  const { water } = game.net, { n } = game.dem;
  if (docks.water !== water) docks = { water, wet: wetness(water, n), spots: new Map(), boats: {} };
  return docks;
}
/** Where a pier ('marina') or a restaurant's deck ('rest') could go on this lot, or null. Piers never touch each other. */
export function spotOf(l, kind) {
  if (l.row === 'B') return null;
  const others = game.lots.filter((o) => o.site && o.pier && !o.gone && o !== l && Math.hypot(o.cx - l.cx, o.cy - l.cy) < 25), key = `${l.id}${kind}${others.map((o) => o.id)}`;
  const { spots, wet } = waterNow(), f = frameOf(l);
  if (!spots.has(key)) spots.set(key, pierSpot(f.shore, [f.dx, f.dy], wet, others.flatMap((o) => pierPoints(o.pier, o.site === 'rest')), kind === 'rest'));
  return spots.get(key);
}
/** Most slips a pier from this lot can hold. */
export const slipsFor = (l) => { const p = spotOf(l, 'marina'); return p ? slipsAt(p.len) : 0; };
/** Everything the player has built on the shore, and what is being planned on the selected lot: [{ l, kind, spot, slips, ghost, wait }]. */
export function buildings() {
  const t = game.sim?.town, out = [];
  if (!t) return out;
  const at = (id, kind, more) => { const l = game.lots[id], spot = more.ghost ? spotOf(l, kind) : (l.pier ??= spotOf(l, kind)); if (spot) out.push({ l, kind, spot: more.slips ? { ...spot, len: Math.min(spot.len, pierLength(more.slips)) } : spot, ...more }); };
  const there = (id) => !game.lots[id].gone; // a bigger lake being planned may take one
  for (const p of t.marina?.piers || []) if (there(p.lot)) at(p.lot, 'marina', { slips: p.slips, wait: p.build > 0 && !p.adding, share: p.build > 0 ? siteShare(game.sim, p.build) : 1, adding: p.build > 0 ? p.adding || 0 : 0, usable: p.build > 0 ? p.slips - (p.adding || p.slips) : p.slips });
  if (t.rest && there(t.rest.lot)) at(t.rest.lot, 'rest', { wait: !t.rest.done, share: t.rest.done ? 1 : siteShare(game.sim, t.rest.build, true), closed: t.rest.done && !t.rest.open });
  if (game.phase === 'sell') for (const g of ghosts()) at(g.lot, g.kind, { slips: g.slips, ghost: true });
  return out;
}
function drawBuildings(ctx, toScreen, s) {
  const list = buildings();
  let left = Math.round(slipsRented(game.sim.town?.marina)), first = true;
  for (const b of list) {
    if (b.kind === 'rest') {
      if (b.wait) drawShoreWorks(ctx, toScreen, b.l, b.spot, s, 'rest', b.share, { seed: 9 });
      else drawRestaurant(ctx, toScreen, b.l, b.spot, s, { ghost: b.ghost, closed: b.closed, seed: 9 });
    }
    else {
      const filled = b.ghost || b.wait ? 0 : Math.min(left, b.usable);
      left -= filled;
      const look = { slips: b.slips, filled, first, ghost: b.ghost, seed: 5 + b.l.id };
      if (b.wait || b.adding) drawShoreWorks(ctx, toScreen, b.l, b.spot, s, 'marina', b.share, look, b.adding ? Math.min(b.spot.len, pierLength(b.slips - b.adding)) : 0);
      else drawMarina(ctx, toScreen, b.l, b.spot, s, look);
      first = false;
    }
    if (b.ghost) { polyPath(ctx, toScreen, b.l.poly); ctx.strokeStyle = '#ff9a1f'; ctx.lineWidth = 2; ctx.stroke(); }
  }
}
const isWay = (r) => !r.lots && !r.ring; // leads in from the public road
/** What the player has added, each with its spot on the map: [{ id, p, share }]. The spots are found when first needed and then kept. */
export function additions() {
  const sim = game.sim, t = sim?.town;
  if (!t || game.phase !== 'sell') return [];
  const list = added(t);
  if (!list.length) return [];
  const { water, wet } = waterNow(), n = game.dem.n, roads = [...game.segs, ...game.links.filter((l) => !l.stub)].filter((r) => r.active && r.built);
  const key = `${list.map((a) => a.id)}|${game.lots.length}|${roads.length}`;
  if (docks.added !== key || t.places !== docks.places) {
    placeAdded(t, { n, water, wet, elev: game.dem.elev, lots: game.lots.filter((l) => !l.gone), roads: roads.map((r) => ({ pts: r.pts, way: isWay(r) })), shore: waterLoops(water, n, wet), dam: game.filling?.dam || window.__site?.ends() });
    docks.added = key; docks.places = t.places;
  }
  return list.map(({ id, from }) => ({ id, p: t.places[id], share: addedShare(sim, from) }));
}
/** The walking trail: beside the main road, on the side away from the lake. */
let trail = { key: '' };
export function trailLines() {
  if (!game.sim?.town?.services.trail) return [];
  const roads = [...game.segs, ...game.links.filter((l) => !l.stub && l.ring)].filter((r) => r.active && r.built), key = `${roads.length}.${roads.reduce((a, r) => a + r.pts.length, 0)}.${game.dem.n}`;
  if (trail.key !== key || trail.water !== game.net.water) {
    const { wet } = waterNow();
    trail = { key, water: game.net.water, lines: chainRoads(roads).map((pts) => { const inland = pts.filter((p, i) => i && wet(...beside([pts[i - 1], p], 3)[1]) > 0.5).length > pts.filter((p, i) => i && wet(...beside([pts[i - 1], p], -3)[1]) > 0.5).length ? -1 : 1; return beside(pts, inland * 0.72); }) };
  }
  return trail.lines;
}
function drawAdditions(ctx, toScreen, s) {
  for (const { id, p, share } of additions()) if (p) drawAdded(ctx, toScreen, id, p, s, share);
  const t = game.sim?.town;
  if (!t) return;
  for (const q of t.shows) if (SHOWS[q.type]?.[q.opt]?.fix === 'double') for (const id of q.lots || []) { // a second berth on the other side
    const l = game.lots[id], d = l?.home && dockOf(l, l.home.level);
    if (d?.boat && dockPoints({ ...d, side: -d.side }).every((o) => o.out < 0.5 || waterNow().wet(o.x, o.y) > 0.62)) drawDock(ctx, toScreen, l, { ...d, side: -d.side, head: true }, s);
  }
  const rest = t.rest && game.lots[t.rest.lot];
  if (rest && !rest.gone && added(t).some((a) => a.id === 'soundwall')) { // along the sides and back of the restaurant
    const P = rest.poly, half = Math.max(1, Math.floor(P.length / 2) - 1);
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    for (const [w, c] of [[0.2, 'rgba(6,12,14,0.45)'], [0.12, 'rgb(150,112,78)']]) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(1, w * s); for (const [a, b] of [[P[half], P[half + 1]], [P[P.length - 1], P[0]]]) { linePath(ctx, toScreen, [a, b]); ctx.stroke(); } }
  }
}
/** The dock for a home of this level, or null. Worked out once for the lake as it stands; neighbours' docks never touch. */
export function dockOf(l, level) {
  if (l.row === 'B') return null; // across the road
  waterNow();
  const piers = buildings(), sig = piers.map((b) => `${b.l.id}${b.kind}${b.spot.len}`).join();
  if (docks.lots !== game.lots.length || docks.sig !== sig) {
    Object.assign(docks, { lots: game.lots.length, sig, big: new Map(), plans: new Map() });
    const taken = piers.flatMap((b) => pierPoints(b.spot, b.kind === 'rest'));
    docks.big.set('piers', taken.slice());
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

/** Colour of a lot: what is happening to it, or plain while it is only a plan. */
const lookOf = (l) => (game.sim && (game.phase === 'sell' || !isDraft(l)) ? LOT_STATES[lotState(game.sim, l)] : PLANNED);

/** What a finished road is made of. */
export const surfaceAt = (it) => game.sim?.town?.roads[`${it.lots ? 's' : 'l'}${it.id}`]?.surface || 'asphalt';

export function drawPlat(ctx, toScreen, s, px = 1, lines = false) {
  drawFlood(ctx, toScreen, s);
  if (game.phase === 'dam' && !game.growing) return;
  const sell = game.phase === 'sell', lotsPhase = !sell, before = sell || game.phase === 'dam'; // before: only the town that is there
  const rw = Math.max(1.8, 0.85 * s); // 8.5 m road
  ctx.lineJoin = 'round';
  for (const l of game.lots) { // yards and survey lines
    if (!l.active) {
      if (l.gone) {
        if (!lotsPhase || !game.growing.taken.includes(l.id)) continue;
        polyPath(ctx, toScreen, l.poly); ctx.fillStyle = 'rgba(255,60,50,0.4)'; ctx.fill(); ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 1.4; ctx.stroke(); // the bigger lake takes this one
      } else if (l.pending) {
        if (l.row === 'B' && !l.on) continue;
        polyPath(ctx, toScreen, l.poly); ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 0.9; ctx.stroke(); ctx.setLineDash([]);
      } else if (isSpare(l)) {
        if (game.dragging || !isDraft(l)) continue;
        polyPath(ctx, toScreen, l.poly); ctx.setLineDash([3, 3]); ctx.strokeStyle = lotsPhase ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.4)'; ctx.lineWidth = 0.9; ctx.stroke(); ctx.setLineDash([]);
      } else if (lotsPhase && isDraft(l) && l.row !== 'B') { polyPath(ctx, toScreen, l.poly); ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 0.7; ctx.stroke(); }
      continue;
    }
    if (l.home) drawLawn(ctx, toScreen, l, s, l.home.occupied ? 0.66 : 0.45);
    else if (l.sold) drawLawn(ctx, toScreen, l, s, 0.4);
    if (l.work > 0) drawDirt(ctx, toScreen, l, s, 0.5); // cleared and graded before the owner builds
    else if (l.build) drawDirt(ctx, toScreen, l, s, l.build.bare ? Math.max(0.12, jobShare(game.sim, l.build)) : jobShare(game.sim, l.build));
    polyPath(ctx, toScreen, l.poly);
    const look = lookOf(l);
    ctx.fillStyle = look.tint; ctx.fill();
    ctx.strokeStyle = look.line; ctx.lineWidth = l.home?.occupied ? 0.8 : 1.2;
    ctx.stroke();
  }
  if (game.net && !game.flatGround) clearWater(ctx, toScreen, s); // without WebGL the lake is painted on this very canvas
  if (sell) { const line = trailLines(); if (line.length) drawTrail(ctx, toScreen, line, s); }
  ctx.lineCap = 'round';
  const roads = [...game.links.filter((l) => !l.stub), ...game.segs.filter((g) => !((sell || !isDraft(g)) && game.runs[g.run].unreachable))];
  const done = roads.filter((r) => r.active && r.built && roadShare(game.sim, r) >= 1);
  drawStreets(ctx, toScreen, SURFACE_ORDER.map((id) => ({ id, chains: chainRoads(done.filter((r) => surfaceAt(r) === id)) })).filter((g) => g.chains.length), rw, s); // the ones being built: lively.js
  const dashes = (items, color) => {
    for (const pts of chainRoads(items)) {
      linePath(ctx, toScreen, pts); ctx.strokeStyle = 'rgba(10,14,12,0.45)'; ctx.lineWidth = rw * 0.7 + 1.4; ctx.stroke();
      ctx.setLineDash([rw * 1.5, rw * 1.2]); ctx.strokeStyle = color; ctx.lineWidth = rw * 0.7; ctx.stroke(); ctx.setLineDash([]);
    }
  };
  const planned = roads.filter((r) => r.active && !r.built);
  dashes(planned.filter((r) => r.lots || r.ring), '#ffd977'); // the main road around the lake
  dashes(planned.filter((r) => !r.lots && !r.ring), '#a4e2ff'); // connecting
  if (!before) for (const r of roads) if (!r.active && isDraft(r)) {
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
  const homes = game.lots.filter((l) => l.active && l.home), going = game.lots.filter((l) => l.active && l.build);
  for (const l of homes) drawDock(ctx, toScreen, l, dockOf(l, l.home.level), s, false); // the boats at them: lively.js
  if (sell) drawAdditions(ctx, toScreen, s);
  if (game.sim?.town) drawBuildings(ctx, toScreen, s);
  for (const l of homes) drawHouse(ctx, toScreen, l, frameOf(l), s, px, l.home.work ? jobShare(game.sim, l.home.work) : null);
  for (const l of going) drawHouse(ctx, toScreen, l, frameOf(l), s, px, jobShare(game.sim, l.build));
  drawSelection(ctx, toScreen, rw);
  if (s < 3 || game.dragging) return;
  const ghosted = new Set(sell ? ghosts().map((g) => g.lot) : []), tags = [], chosen = game.sel?.type === 'lot' ? game.sel.id : -1;
  for (const l of game.lots) {
    if (!l.active || ghosted.has(l.id)) continue;
    const text = short(l.home ? valueNow(game.sim, l) : l.sold ? l.soldFor : l.price), color = l.home ? lookOf(l).line : '#fff';
    tags.push({ l, f: frameOf(l), text, color, dock: l.home ? dockOf(l, l.home.level) : null, rank: l.id === chosen ? Infinity : l.home ? valueNow(game.sim, l) : l.sold ? l.soldFor : l.price });
  }
  drawTags(ctx, toScreen, tags, s);
}
function drawSelection(ctx, toScreen, rw) {
  const sel = game.sel;
  if (!sel) return;
  if (sel.type === 'lot') {
    polyPath(ctx, toScreen, game.lots[sel.id].poly);
    ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); // white: orange means a home is being built
    return;
  }
  const it = itemOf(sel);
  linePath(ctx, toScreen, smoothLine(it.pts));
  ctx.strokeStyle = '#ff9a1f'; ctx.lineWidth = rw + 4; ctx.stroke();
  ctx.setLineDash(it.built ? [] : [rw * 1.5, rw * 1.2]); ctx.strokeStyle = it.built ? STREET[surfaceAt(it)] : isMainRoad(sel) ? '#ffd977' : '#a4e2ff'; ctx.lineWidth = rw * 0.8; ctx.stroke(); ctx.setLineDash([]);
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
export const row = (k, v, cls = '') => `<tr class="${cls}"><th>${k}</th><td>${v}</td></tr>`;
export const table = (rows) => `<table class="kv">${rows}</table>`;
const note = (t, cls = '') => `<p class="note ${cls}">${t}</p>`;
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const pct = (v) => `${(v * 100).toFixed(2)}%`;
const minus = (v) => (v ? `&minus;${money(v)}` : '0');

/** The strip along the top: five figures, different in each phase. */
export function kpis(lake) {
  const cell = (k, v, cls = '') => `<div class="${cls}"><small>${k}</small><b>${v}</b></div>`;
  if (game.phase === 'sell') {
    const sim = game.sim, lots = activeLots(), homes = lots.filter((l) => l.home), lived = homes.some((l) => l.home.occupied), mood = meanMood();
    const net = sim.report?.net;
    return cell('Cash', tap('cash', money(sim.cash)), sim.cash < 0 ? 'bad' : '') + cell('Last month', net == null ? '–' : tap('month:last:net', `${net > 0 ? '+' : ''}${money(net)}`), net < 0 ? 'bad' : net > 0 ? 'good' : '') +
      cell('People', lived ? tap('people', fmt(population(sim))) : '0') + cell('Sold', tap('sold', `${lots.filter((l) => l.sold).length}/${lots.length}`)) + cell('Homes', homes.length ? tap('homes', fmt(homes.length)) : '0') +
      cell('Mood', lived ? tap('mood', Math.round(mood)) : '–', lived && (mood < 60 || (sim.town && nearLeaving(sim))) ? 'bad' : '');
  }
  if (game.growing) return growKpis(lake, cell);
  if (game.phase === 'lots') {
    const t = platTotals(), p = purchaseTotal(lake);
    return cell('Grant', tap('grant', money(game.grant))) + cell('Lots', t.bLots ? `${t.lots - t.bLots}A ${t.bLots}B` : fmt(t.lots)) + cell('Avg lot', `${fmt(t.avgAcres, 2)} ac`) + cell('Avg price', t.lots ? tap('avgprice', money(t.avgPrice)) : '–') +
      cell('All lots', t.lots ? tap('alllots', money(t.potential)) : '0') + cell('Cash left', tap('left', money(p.left)), p.left < 0 ? 'bad' : 'good');
  }
  const ok = lake && lake.status !== 'leak' && lake.status !== 'dry';
  const left = ok ? game.grant - lake.cost - (game.flood?.moveCost || 0) : game.grant;
  return cell('Grant', tap('grant', money(game.grant))) + cell('Lake', ok ? `${fmt(lake.acres, lake.acres < 100 ? 1 : 0)} ac` : '–') + cell('Shore', ok ? `${fmt(lake.shorelineMiles, 1)} mi` : '–') +
    cell('Deepest', ok ? `${fmt(lake.maxDepthM / M_PER_FT)} ft` : '–') + cell('Dam', ok ? `${fmt(lake.damLengthM / M_PER_FT)} ft` : '–') + cell('Left', ok ? tap('left', money(left)) : money(left), left < 0 ? 'bad' : 'good');
}
/** The second strip, once the town runs: how things stand every month. Nothing here is a task, so it never fills the to-do list. */
export function statusRow() {
  const sim = game.sim, s = status(sim), rate = sim.rates.water + sim.rates.power, d = sim.town?.dam, w = s.works;
  const cell = (k, v, bad = false) => `<div class="${bad ? 'bad' : ''}"><small>${k}</small><b>${v}</b></div>`;
  return cell('Income/mo', s.income ? tap('steadyin', money(s.income)) : '0') + cell('Fixed costs', s.costs ? tap('steadyout', money(s.costs)) : '0') +
    cell('Covered', s.cover == null ? '–' : tap('cover', `${Math.floor(s.cover * 100)}%`), s.cover != null && s.cover < 1) + cell('Rates', tap('rates', `${+(rate * 100).toFixed(2)}%`), rate > FAIR_RATE_TOTAL * 1.4) +
    cell(w?.kind === 'power' ? 'Power used' : 'Water used', w ? tap('works', `${w.used}/${w.room}`) : '–', !!w?.tight) + (d ? cell('Dam', tap('damrating', damGrade(d.rating).name), damGrade(d.rating).mood < 0) : '');
}

const spillRow = (lake) => (lake.spillCost > 0 ? row(`River spillway, drains ${fmt(lake.riverSqMi)} sq mi`, tap('spill', minus(lake.spillCost))) : '');

export function budgetDam(lake) {
  const f = game.flood || { moveCost: 0, fourLaneMi: 0, otherMi: 0 };
  const left = game.grant - lake.cost - f.moveCost;
  let h = row('Grant', tap('grant', money(game.grant))) + row('Dam and flooded land', tap('damland', minus(lake.cost - (lake.spillCost || 0)))) + spillRow(lake);
  if (f.fourLaneMi > 0.005) h += row(`Move ${fmt(f.fourLaneMi, 2)} mi of 4-lane road`, tap('move', minus(f.moveCost)));
  if (f.otherMi > 0.005) h += row('Small roads flooded', `${fmt(f.otherMi, 2)} mi`);
  h += row('Water held', `${fmt(lake.volumeAcreFt)} acre-ft`);
  h += row('Left', tap('left', money(left)), `total ${left < 0 ? 'bad' : 'good'}`);
  const keep = startEstimate(lake), low = left < keep.total;
  if (keep.total) h += row('Keep for the first road, roughly', tap('keeproad', money(keep.road))) + row(`Keep for the land of about ${plural(keep.lots, 'lot')}`, tap('keepland', money(keep.land)));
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
  if (game.growing) return budgetGrow(lake);
  const t = platTotals();
  const p = purchaseTotal(lake);
  let h = row('Grant', tap('grant', money(game.grant))) + row('Dam and flooded land', tap('damland', minus(p.dam - (lake.spillCost || 0)))) + spillRow(lake);
  if (p.move > 0) h += row('Move 4-lane road', tap('move', minus(p.move)));
  const bLand = activeLots().filter((l) => l.row === 'B').reduce((a, l) => a + landCost(l), 0);
  h += row(`Land, ${plural(t.lots - t.bLots, 'A lot')}`, tap('land:A', minus(t.landCost - bLand)));
  if (t.bLots) h += row(`Land, ${plural(t.bLots, 'B lot')}`, tap('land:B', minus(bLand)));
  h += row('Cash after buying', tap('left', money(p.left)), `total ${p.left < 0 ? 'bad' : 'good'}`);
  const start = startCheck(p), none = !Number.isFinite(start.first);
  if (!none) h += row('Keep for a first gravel road', tap('firstroad', money(start.first)), p.left < start.first ? 'bad' : '');
  if (start.loan) h += row('Day-one loan for it', money(start.loan));
  h += row(`Lot roads later, ${fmt(t.lotRoadFt / 5280, 2)} mi`, tap('lotroads', money(t.lotRoadCost))) + row(`Connecting roads later, ${fmt(t.linkFt / 5280, 2)} mi`, t.linkCost ? tap('linkroads', money(t.linkCost)) : '0');
  if (t.lots) { // what one more lot brings in and what it takes to open it, before the dam
    const o = openCost(t);
    h += row('Lots per 1,000 ft of road', fmt(o.per1000, 1));
    h += row('Average lot sells for', tap('avgprice', money(t.avgPrice))) + row('Average cost to open a lot', tap('opencost', money(o.perLot)), o.perLot > t.avgPrice ? 'bad' : 'good');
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

export const meanMood = () => {
  const occ = activeLots().filter((l) => l.home?.occupied);
  return occ.length ? occ.reduce((a, l) => a + satisfaction(game.sim, l), 0) / occ.length : 75;
};
export const clockText = () => dateLabel(game.sim);

const KIND_NAME = { peninsula: `Peninsula, +${Math.round((PREMIUM_PENINSULA - 1) * 100)}%`, view: `Hilltop view, +${Math.round((PREMIUM_VIEW - 1) * 100)}%`, ravine: `Ravine, ${Math.round((1 - RAVINE_PRICE_FACTOR) * 100)}% less per acre` };
const FLAW_NAME = { corner: 'Tight corner', steep: 'Steep', shallow: 'Shallow water' };
export const FLAW_SHORT = { corner: 'Corner', steep: 'Steep', shallow: 'Shallow' };
export const KIND_SHORT = { peninsula: 'Point', view: 'View', ravine: 'Ravine' };

function buildLine(sel) {
  const m = missingFor(sel);
  if (!m.items.length) return { rows: '', btn: '', pick: '' };
  const ok = canPay(m.cost, opensLot(m)), loan = ok ? 0 : roadLoan(m);
  return {
    pick: surfacePicker(m.items.length > 1 ? `Road to here, ${plural(m.items.length, 'piece')}` : 'Road to here'),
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
export const actions = (h) => (h ? `<div class="actions">${h}</div>` : '');

/** Card for the selected lot or road. Buttons carry data-act for site.js to wire. */
export function pickCard() {
  const sel = game.sel;
  if (!sel) return '';
  if (sel.type === 'lot') return lotCard(game.lots[sel.id], sel);
  return roadCard(sel);
}
function lotCard(l, sel) {
  const sell = game.phase === 'sell', sim = game.sim;
  const size = `${fmt(l.acres, 2)} ac${l.row === 'B' ? ', across the road' : l.chord ? '' : `, ${fmt(l.frontFt ?? game.frontageFt)} ft of waterfront`}`;
  let h = `<div class="card"><div class="ttl"><b>Lot ${lotName(l)}</b><span>${size}</span></div>`;
  if (l.site) return `<div class="card">${buildingCard(l)}</div>`;
  const planned = sell && planningCard(l);
  if (planned) return planned;
  const flaws = (l.flaws || []).map((f) => row(FLAW_NAME[f.why], `${Math.round((1 - f.share) * 100)}% less`)).join('');
  let t = '';
  if (l.pending) return `${h}${table(row('For sale', `when the lake is full, ${plural(expanding(sim)?.fillLeft || 1, 'month')}`) + row('Asking', money(l.price)))}</div>`;
  if (!l.active) { // a B lot that is not in the plan yet
    const c = landCost(l), ok = !sell || canPay(c);
    return `${h}${table(flaws + row('Land', money(c)) + row('Suggested price', money(l.suggested)) + useAfter([l]))}${actions(`<button data-act="addB" ${ok ? '' : 'disabled'}>Add lot</button>`)}</div>`;
  }
  if (sell) t += row('Status', `<b class="st" style="--st:${lookOf(l).line}">${lookOf(l).name}</b>`);
  if (l.kind) t += row('Type', KIND_NAME[l.kind]);
  t += flaws;
  if (l.sold) t += row('Sold for', `$${priceText(l.soldFor)}`) + dealRows(sim, l);
  else {
    t += row('<label for="lot-price">Asking</label>', `<input id="lot-price" type="text" inputmode="decimal" autocomplete="off" value="${priceText(l.price)}">`);
    t += `<tr><td colspan="2" class="steps">${[...PRICE_STEPS.map((v) => -v).reverse(), ...PRICE_STEPS].map((v) => `<button class="ghost" data-step="${v}" ${l.price + v < PRICE_ROUND ? 'disabled' : ''}>${v < 0 ? '&minus;' : '+'}${Math.abs(v) / 1000}k</button>`).join('')}</td></tr>`;
    t += row('Suggested', `${tap(`suggested:${l.id}`, `$${priceText(l.suggested)}`)}${l.custom != null ? ' <button data-act="priceReset" class="ghost small">Use</button>' : ''}`);
  }
  t += sell && !l.sold ? wishRows(sim, l) : '';
  let pick = '';
  let btn = l.row === 'B' && !sell ? '<button data-act="dropB" class="ghost">Remove</button>' : '';
  if (sell) {
    if (l.home) {
      t += row('Property value', tap(`value:${l.id}`, money(valueNow(game.sim, l))));
      t += row(l.home.occupied ? 'People' : 'Home', l.home.occupied ? RESIDENTS[l.home.level - 1] : 'Empty');
      if (l.home.occupied) t += row('Mood', Math.round(satisfaction(sim, l)));
      t += row('Fees a year', tap(`fees:${l.id}`, money(valueNow(game.sim, l) * (sim.rates.water * !!l.water + sim.rates.power * !!l.power))));
      if (l.home.work) t += row('Adding on', `${plural(jobMonths(sim, l.home.work), 'month')} left`);
    } else if (l.build) t += row('Building', `${plural(jobMonths(sim, l.build), 'month')} left`);
    else if (l.sold && !l.deal) { const w = waitsFor(sim, l).replace('lines', 'water and power'); t += row('Building', w ? `Needs ${w}` : 'Soon'); }
    else if (l.held && !l.sold) t += row('Held back', 'not for sale');
    else if (l.roadOk && !l.sold) t += priceInterest(l) ? row('Chance of sale this month', `${Math.round(saleChance(sim, l) * 100)}%`) : row('Priced too high', 'no buyers', 'bad');
    if (!l.roadOk) { const b = buildLine(sel); t += b.rows; btn += b.btn; pick = b.pick; } else btn += utilButtons(sel);
    btn += (l.sold ? '' : sidewalkButton(sim, l)) + lotButtons(l);
  }
  return `${h}${sell ? stepsHtml(l) + snagHtml(sim, l) + finishHtml(sim, l) : ''}${table(t)}${sell ? permitHtml(sim, l) : ''}${pick}${actions(btn)}</div>`;
}
/** The road around the lake: the pieces the lots sit on and the stretches that join them. */
const isMainRoad = (sel) => sel.type === 'seg' || (sel.type === 'link' && !!game.links[sel.id].ring);
function roadCard(sel) {
  const it = itemOf(sel), isLink = sel.type === 'link';
  if (isLink && game.dragging) { // while a thumb is on a dot: one short line, so the dot and road stay visible
    let c = `<div class="card"><b>${money(linkCost(it))}</b> &middot; ${fmt(it.newLengthFt)} ft`;
    if (game.editWhy) c += ` &middot; <span class="bad">${game.editWhy}</span>`;
    else if (it.warn.length) c += ` &middot; <span class="bad">${it.warn.join(', ')}</span>`;
    return `${c}</div>`;
  }
  const lots = isLink ? game.lots.filter((l) => l.active && accessLot(l, newAccess()).links.has(it.id)) : [...it.lots.map((id) => game.lots[id]), ...game.lots.filter((l) => l.active && l.row === 'B' && l.seg === it.id)];
  const main = isMainRoad(sel), name = main ? escapeHtml(game.names.road || 'Main road') : 'Connecting road';
  let h = `<div class="card"><div class="ttl"><b>${name}</b><span>${fmt(isLink ? it.newLengthFt : it.lengthFt)} ft</span></div>`;
  const key = `${isLink ? 'l' : 's'}${it.id}`;
  let t = it.built && game.sim ? '' : row('Cost', tap(`road:${sel.type}:${it.id}`, money(isLink ? linkCost(it) : segCost(it))));
  const x = it.extras;
  if (!it.built && x?.steep) t += row(`Of that, steep ground, ${fmt(it.steepFt)} ft`, money(x.steep));
  if (!it.built && x?.creek) t += row(`Of that, ${plural(it.creeks, 'creek crossing')}`, money(x.creek));
  if (!it.built && x?.bridge) t += row(`Of that, bridge, ${fmt(it.bridgeFt)} ft`, money(x.bridge));
  const a = !it.planned && it.autoDropped;
  t += a ? row('Would open', `${plural(a.lots, 'lot')}, ${money(a.value)}`) : row('Opens', `${plural(lots.length, 'lot')}, ${money(lots.reduce((s, l) => s + l.price, 0))}`);
  let btn = '', pick = '';
  if (game.phase === 'lots') {
    const cut = lotsCutBy(sel);
    if (game.editWhy) t += row(game.editWhy, '', 'bad');
    btn += it.drawn ? '<button data-act="undraw" class="ghost">Remove road</button>' : `<button data-act="toggle" class="ghost">${it.planned ? `Drop${cut ? `, lose ${plural(cut, 'lot')}` : ''}` : 'Add back'}</button>`;
    if (isLink && linkChanged(it)) btn += '<button data-act="reset" class="ghost">Undo bends</button>';
  } else if (it.built) { t += roadRows(key); pick = upgradeTable(key, main); btn += utilButtons(sel); }
  else { const b = buildLine(sel); t += b.rows; btn += b.btn; pick = b.pick; if (it.drawn) btn += '<button data-act="undraw" class="ghost">Remove road</button>'; }
  if (main && game.phase === 'sell') btn += `<button data-act="nameroad" class="ghost">${game.names.road ? 'Rename' : 'Name it'}</button>`;
  const sp = spareB(sel);
  if (sp.lots.length) t += useAfter(sp.lots);
  if (sp.lots.length) btn += `<button data-act="addB" ${game.phase === 'sell' && !canPay(sp.cost) ? 'disabled' : ''}>Add ${plural(sp.lots.length, 'B lot')} ${money(sp.cost)}</button>`;
  else if (game.phase === 'lots' && game.lots.some((l) => l.row === 'B' && l.on && l[sel.type] === sel.id)) btn += '<button data-act="dropB" class="ghost">Remove B lots</button>';
  return `${h}${table(t)}${pick}${actions(btn)}</div>`;
}

const lakeAcres = () => (game.growing ? game.acres : game.sim?.town?.acres) || game.acres || 0;
/** Acres a boat on this lake once all of `lots` have homes, and the mood it costs: [text, colour] for a table row. */
function useText(lots) {
  const u = lakeUse(lakeAcres(), lots, game.sim ? extraBoats(game.sim) : 0, game.sim ? marinaBoats(game.sim) : 0);
  return [`${fmt(u.acres, 1)} ac each, ${u.word}${u.crowd ? `, mood ${Math.round(u.mood)}` : ''}`, u.crowd ? 'bad' : 'good'];
}
/** What adding these B lots does to the lake, once every lot has a home. */
const useAfter = (more) => (TOWN_RULES_ON && lakeAcres() ? row('Boats when full', ...useText([...game.lots.filter((l) => l.active), ...more])) : '');

/** Planning: B lots along the whole lake road, all or none. Single ones are added on the map. */
export function bLotsHtml() {
  const all = game.lots.filter((l) => l.row === 'B' && isDraft(l) && roadIn(l)), on = all.filter((l) => l.on);
  if (!all.length) return note('No room for B lots across the road.');
  const sum = (ls, f) => ls.reduce((a, l) => a + f(l), 0), show = on.length ? on : all;
  const aLots = game.lots.filter((l) => l.active && !(l.row === 'B' && isDraft(l))), room = lakeUse(lakeAcres(), aLots).roomB;
  return `<div class="blots"><span>B lots</span><button data-b="0" class="chip${on.length ? '' : ' on'}">None</button><button data-b="1" class="chip${on.length === all.length ? ' on' : ''}">All ${all.length}</button></div>` +
    note(`${on.length || all.length} lot${show.length === 1 ? '' : 's'} across the road: land ${money(sum(show, landCost))}, asking ${money(sum(show, (l) => l.price))}`) +
    (TOWN_RULES_ON ? table(row(game.growing ? 'Boats when full, no new B' : 'Boats when full, A only', ...useText(aLots)) +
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
  if (hold && Number.isFinite(hold)) { const { lot, cost } = firstLot(); rq.unshift({ kind: 'road', lot: lot.id, text: `First road, to lot ${lotName(lot)}: ${SURFACES[game.surface].name.toLowerCase()} ${money(cost)}. Nothing sells before it.` }); }
  if (opp) rq.push({ kind: 'road', lot: opp.lot, text: `Road to lot ${lotName(game.lots[opp.lot])} opens ${plural(opp.opens, 'lot')}, ${money(opp.cost)}` });
  if (growIdea()) rq.push({ kind: 'grow', text: 'Most lots are sold: plan a bigger lake' });
  if (!hold) rq.push(...marinaIdeas());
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
  h += table(row('Both rates', pct(t), t > FAIR_RATE_TOTAL * 1.05 ? 'bad' : '') + row('Residents call fair', pct(FAIR_RATE_TOTAL)) + (sim.town?.promise ? row('You promised no more than', `${pct(sim.town.promise.rate)}, ${plural(sim.town.promise.left, 'month')}`, t > sim.town.promise.rate + 1e-9 ? 'bad' : '') : '') + row('A $250k home pays', tap('homepays', `${money((250000 * t) / 12)} a month`)));
  for (const k of ['water', 'power']) {
    const la = linesAll(k), works = k === 'water' ? 'water works' : 'power link';
    let b = `<button data-act="plant-${k}" class="ghost" ${canPay(PLANT_COST[k]) ? '' : 'disabled'}>${sim.plants[k] ? `${NAME[k]}: +${HOMES_PER_PLANT} homes` : `Build ${works}`} ${money(PLANT_COST[k])}</button>`;
    if (sim.plants[k] && la.items.length) b += `<button data-act="layall-${k}" class="ghost" ${game.cash >= la.cost ? '' : 'disabled'}>Lay ${k} on all roads ${money(la.cost)}</button>`;
    h += actions(b);
  }
  return h;
}
/** The money lines of the monthly table: [name, ledger names, sign, always shown]. */
export const monthRows = () => [
  ['Lot sales', ['lotSales', 'closings'], 1, true], ['Water fees', ['waterFees'], 1, true], ['Power fees', ['powerFees'], 1, true], ...LEDGER_LINES,
  ['Running costs', ['waterOps', 'powerOps'], -1, true], ['Land', ['land'], -1], ['Roads', ['roads'], -1, true], ['Utilities built', ['lines', 'plants'], -1, true], ...LEDGER_COSTS,
];
/** Income and spending, the last three months side by side. Every figure opens its own card. */
export function reportHtml() {
  const H = game.sim.history.slice(-3);
  if (!H.length) return note('The first month is not over yet.');
  const line = (name, key, f, cls = '') => `<tr class="${cls}"><td class="l">${name}</td>${H.map((r) => { const v = f(r); return `<td class="${v < 0 ? 'neg' : ''}">${Math.round(v) ? tap(`month:${r.month}:${key}`, money(v)) : '–'}</td>`; }).join('')}</tr>`;
  const number = (name, key, f) => `<tr><td class="l">${name}</td>${H.map((r) => `<td>${f(r) ? (r.log ? tap(`month:${r.month}:${key}`, fmt(f(r))) : fmt(f(r))) : '–'}</td>`).join('')}</tr>`;
  let h = `<table class="grid"><thead><tr><th class="l"></th>${H.map((r) => `<th>${r.label}</th>`).join('')}</tr></thead><tbody>`;
  for (const [name, cats, sign, always] of monthRows()) {
    if (always || H.some((r) => cats.some((k) => r.ledger[k]))) h += line(name, cats.join('+'), (r) => cats.reduce((a, k) => a + (r.ledger[k] || 0), 0) * sign);
  }
  h += line('Net', 'net', (r) => r.net, 'total');
  h += number('Lots sold', 'sold', (r) => r.sold) + number('Homes finished', 'built', (r) => r.built) + number('Moved in', 'movedIn', (r) => r.movedIn) + number('Left', 'movedOut', (r) => r.movedOut) + number('People', 'pop', (r) => r.pop);
  h += '</tbody></table>';
  if (game.sim.cash < 0) h += note(`Cash below zero. ${BANKRUPT_MONTHS} month-ends in a row ends the game.`, 'bad');
  return h;
}
export const reportToast = (r) => `${r.label}: ${r.net >= 0 ? '+' : ''}${money(r.net)}, ${fmt(r.sold)} sold, ${fmt(r.movedIn)} in${r.movedOut ? `, ${fmt(r.movedOut)} left` : ''}`;

// ---------- a bigger lake: planning a new dam downstream on top of the town (the rules are in grow.js) ----------
const copy = (v) => JSON.parse(JSON.stringify(v));
/** Why a bigger lake cannot be planned right now, or '' when it can. */
export function growBlock() {
  const sim = game.sim;
  if (!sim?.town || sim.over) return 'Not possible now';
  if (expanding(sim) || game.filling) return 'The lake is still filling';
  return drained(sim) ? 'The lake is empty' : '';
}
function growIdea() {
  if (growBlock()) return false;
  const a = activeLots().filter((l) => l.row !== 'B');
  return a.length > 0 && a.filter((l) => l.sold).length >= a.length * GROW_TODO_SOLD && game.cash > GROW_TODO_CASH;
}
/** Start planning. `lake` is today's; nothing in the town changes until the works are paid for. */
export function startGrowth(lake) {
  if (growBlock()) return false;
  for (const l of game.lots) l.frontFt ??= game.frontageFt;
  game.growing = {
    n: game.sim.town.expansions.length + 1, lots: game.lots.length, keep: copy({ segs: game.segs, links: game.links, runs: game.runs }), facing: game.lots.map((l) => l.link),
    front: game.frontageFt, bAll: game.bAll, depth: game.depthFt, net: game.net, flood: game.flood, acres: game.acres,
    oldWater: lake.water, level: lake.level, taken: [], hidden: [], bill: null, why: '',
  };
  Object.assign(game, { phase: 'dam', sel: null, loops: null, bAll: false });
  return true;
}
/** Back to the town exactly as it was, with the plan's lots and roads dropped. */
function undoDrafts() {
  const g = game.growing, k = copy(g.keep);
  game.lots.length = g.lots;
  for (const id of [...g.taken, ...g.hidden]) { delete game.lots[id].gone; delete game.lots[id].covered; }
  g.taken = []; g.hidden = [];
  Object.assign(game, { segs: k.segs, links: k.links, runs: k.runs });
  game.lots.forEach((l, i) => { l.link = g.facing[i]; }); // B lots go back to facing the road they had
  computeActive();
}
export function cancelGrowth() {
  const g = game.growing;
  undoDrafts();
  Object.assign(game, { phase: 'sell', sel: null, loops: null, growing: null, frontageFt: g.front, bAll: g.bAll, depthFt: g.depth, net: g.net, flood: g.flood, acres: g.acres });
  applyPrices();
  syncServices();
}
/** The survey grew by `off` cells on every side while planning. */
export function shiftGrowth(off, n) {
  const g = game.growing;
  Grow.shiftTown({ lots: game.lots, segs: game.segs, links: game.links }, off);
  Grow.shiftTown(g.keep, off);
  for (const p of Object.values(game.sim.town.places)) { p.x += off; p.y += off; }
  g.oldWater = Grow.padMask(g.oldWater, n, off);
  g.net = { water: g.oldWater };
  game.loops = null;
}

/** Fit the town to the bigger lake: roads that go under are led round it, lots that go under are bought out. Everything it costs ends up
 *  in growing.bill. Returns the masks the new lots and roads are laid out with. */
export function fitTown(dem, lake, wallCells) {
  const g = game.growing, { n, cell } = dem, N = n * n;
  undoDrafts();
  const { newWet } = lake, had = game.lots.filter(inUse);
  const wall = new Uint8Array(N);
  for (const i of wallCells) wall[i] = 1;
  g.onDam = Grow.lotsOnDam(had, wallCells, n).length;
  const values = new Map(had.map((l) => [l.id, l.home || l.build ? valueNow(game.sim, l) : 0]));
  const under = Grow.lotsUnder(game.lots.filter((l) => inUse(l) || isSpare(l)), newWet, g.oldWater, n);
  const bought = under.filter((l) => l.active && l.sold);
  g.lost = { homes: bought.filter((l) => l.home).length, people: bought.reduce((a, l) => a + (l.home?.occupied ? RESIDENTS[l.home.level - 1] : 0), 0), sold: bought.filter((l) => !l.home).length, unsold: under.filter((l) => l.active && !l.sold).length, built: under.filter(inUse).map((l) => l.site).filter(Boolean) };
  const buyOuts = bought.reduce((a, l) => a + Grow.buyOut(l, values.get(l.id)), 0);
  for (const l of under) { (inUse(l) ? g.taken : g.hidden).push(l.id); l.gone = true; }

  const existing = publicRoads(dem, lake.water), acc = hydrology(dem).acc, shoreDist = waterDistance(lake.water, n);
  const ownPts = () => [...game.segs, ...game.links].filter((r) => r.active).map((r) => r.pts);
  const lots = had.filter((l) => !l.gone);
  const hard = rasterPolys(n, lots.map((l) => shrink(l.poly, 0.85)), 2.01), paved = rasterPolys(n, ownPts(), 1.3);
  for (let i = 0; i < N; i++) hard[i] = (hard[i] && !paved[i]) || (dem.noBuild && dem.noBuild[i]) ? 1 : 0;
  const cost = makeCost({ n, cell, elev: dem.elev, acc, level: g.level, water: lake.water, wall, noBuild: hard, lotMask: hard, existing }, new Int32Array(N).fill(-1));
  game.dem = dem;
  game.net = { dams: lake.dams, cost, pieceAt: new Int32Array(N).fill(-1), existing, water: lake.water, wall, shoreDist, level: g.level, blocked: () => true };

  // ---- roads
  const wet = (x, y) => { const i = Math.round(y) * n + Math.round(x); return newWet[i] === 1; };
  const route = (a, b) => {
    const p = shortestPath(cost, n, a[0], a[1], b[0], b[1], 80);
    return p && [a, ...smoothPath(p, 3).slice(1, -1), b];
  };
  const onto = (from, pts) => { // the way to the nearest dry point of a line
    let best = null, bd = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i], d = Math.hypot(x - from[0], y - from[1]);
      if (d < bd && x > 2 && y > 2 && x < n - 3 && y < n - 3 && !lake.water[Math.round(y) * n + Math.round(x)]) { bd = d; best = pts[i]; }
    }
    return best && (bd < 1.5 ? [from, best] : route(from, best));
  };
  const served = lots.filter((l) => l.roadOk).map((l) => ({ id: l.id, water: l.water, power: l.power })); // nobody loses a road or a line
  let moved = 0, movedCost = 0;
  const lead = (it, rejoin) => {
    if (!it.active) return;
    const r = Grow.dryRoute(it.pts, wet, route, rejoin);
    if (!r) return;
    if (r.lost || (!it.lots && r.moved > 1.5 * r.wet + 10)) { it.lots ? (it.planned = false) : dropLink(it, wet); return; } // no short way round, as for a road over the old dam
    it.pts = r.pts;
    if (it.lots) it.lengthFt = hardGround(it).lengthFt; else measure(it);
    if (!it.built) return;
    const ft = (r.moved * cell) / M_PER_FT;
    moved += ft; movedCost += ft * (SURFACES[surfaceAt(it)].cost * costTimes(game.sim) + (it.water ? lineRate('water') : 0) + (it.power ? lineRate('power') : 0));
  };
  for (const run of game.runs) run.segs.forEach((id, k) => lead(game.segs[id], (from, start) => {
    const next = game.segs[run.segs[k + (start ? -1 : 1)]];
    return next ? onto(from, next.pts) : [from]; // the last piece simply ends sooner
  }));
  for (const l of game.links) lead(l, (from, start) => {
    if (!start) return game.segs[l.attachPiece] ? onto(from, game.segs[l.attachPiece].pts) : [from];
    const p = l.parent && (l.parent.type === 'seg' ? game.segs : game.links)[l.parent.id];
    return onto(from, p ? p.pts : (dem.roads || []).flatMap(roadLine));
  });
  // ---- what the new lots and roads must keep clear of, and the roads they can join
  const own = new Int32Array(N).fill(-1);
  const mark = (r, code) => {
    for (let k = 1; k < r.pts.length; k++) {
      const [ax, ay] = r.pts[k - 1], [bx, by] = r.pts[k], steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let s = 0; s <= steps; s++) {
        const i = Math.round(ay + ((by - ay) * s) / steps) * n + Math.round(ax + ((bx - ax) * s) / steps);
        if (i >= 0 && i < N && !lake.water[i]) { own[i] = code; existing[i] = 1; }
      }
    }
  };
  const markAll = () => {
    computeActive();
    for (const l of game.links) if (l.active) mark(l, -2 - l.id);
    for (const s of game.segs) if (s.active) mark(s, s.id);
  };
  reconnect(new Set(lots.map((l) => (l.link != null ? null : game.segs[l.seg].run)).filter((r) => r != null)), (runs) => { // lots whose road is still to be built need a way out too
    markAll();
    return routeNetwork({
      n, cell, elev: dem.elev, acc, level: g.level, water: lake.water, wall, noBuild: hard, lotMask: hard, existing, own, linkBase: game.links.length,
      runs: runs.map((r) => ({ pieces: game.runs[r].segs.map((id) => ({ id, pts: game.segs[id].pts })) })),
    });
  });
  computeActive();
  for (const v of served) {
    if (!inUse(game.lots[v.id])) continue;
    const a = accessOf({ type: 'lot', id: v.id });
    for (const it of [...[...a.segs].map((i) => game.segs[i]), ...[...a.links].map((i) => game.links[i])]) {
      if (!it.built) { it.built = true; moved += itemFt(it); movedCost += it.lots ? segCost(it) : linkCost(it); }
      for (const k of ['water', 'power']) if (v[k] && !it[k]) { it[k] = true; movedCost += itemFt(it) * lineRate(k); }
    }
  }
  markAll();
  g.cut = lots.filter((l) => !inUse(l)).length; // no dry way to them is left
  g.movedFt = moved;
  g.bill = Grow.growBill({ lake, oldDam: Grow.oldDamCost(game.sim.town.dam.cost), moveCost: game.flood?.moveCost || 0, roadCost: movedCost, buyOuts });

  const mask = rasterPolys(n, ownPts(), 1.3), fromNew = waterDistance(newWet, n), near = GROW_LOT_REACH_M / cell; // the shore by the old dam is part of it, so old and new lots meet
  const plats = game.lots.filter((l) => !l.gone && l.row !== 'B').map((l) => ({ id: l.id, poly: l.poly, road: game.segs[l.seg].active ? game.segs[l.seg].pts : null }));
  return { wall, own, existing, mask, keep: { lots: plats, solid: lots.map((l) => l.poly), roads: ownPts() }, newShore: (i) => fromNew[i] < near };
}
/** A connecting road goes under and has no short way round: it is taken up. Dry ends that B lots face stay as dead ends. */
function dropLink(link, wet) {
  const facing = game.lots.filter((l) => l.link === link.id && l.active && !l.gone), P = link.pts;
  Object.assign(link, { planned: false, built: false, stub: true, lost: true });
  const w = P.map(([x, y]) => wet(x, y)), a = w.indexOf(true), b = w.lastIndexOf(true);
  const spur = (pts, parent) => {
    let last = 0;
    const mine = facing.filter((l) => {
      let best = -1, bd = 12;
      pts.forEach(([x, y], i) => { const d = Math.hypot(x - l.cx, y - l.cy); if (d < bd) { bd = d; best = i; } });
      last = Math.max(last, best);
      return best >= 0;
    });
    if (!mine.length || !parent || pts.length < 2) return;
    const s = { ...link, id: game.links.length, pts: pts.slice(0, Math.min(pts.length, last + 4)), parent, run: -1, attachPiece: -1, via: [], join: null, planned: true, built: true, stub: false, lost: false, ring: true, loop: true, surface: surfaceAt(link) };
    if (s.pts.length < 2) return;
    s.ctrlIdx = [0, s.pts.length - 1];
    measure(s);
    s.suggested = snapshot(s);
    game.links.push(s);
    for (const l of mine) { l.link = s.id; facing.splice(facing.indexOf(l), 1); }
  };
  if (a > 1) spur(P.slice(0, a), link.parent);
  if (b >= 0 && b < P.length - 2) spur(P.slice(b + 1).reverse(), game.segs[link.attachPiece] ? { type: 'seg', id: link.attachPiece } : null);
}
/** Give every run of road pieces in `need` a way out again: over roads that are there first, then a planned stretch of lake road, then a new road.
 *  `route(runs)` lays roads to runs that have none left. */
function reconnect(need, route) {
  const ok = (r) => {
    const run = game.runs[r], a = accessSeg(run.segs[run.attach], newAccess());
    return !a.bad && [...a.links].every((i) => game.links[i].planned) && [...a.segs].every((i) => game.segs[i].planned);
  };
  const hang = (link, r) => { // the run now hangs off this road
    const was = game.links[game.runs[r].link];
    if (was && was !== link) Object.assign(was, { run: -1, loop: true });
    Object.assign(link, { run: r, loop: false });
    Object.assign(game.runs[r], { link: link.id, attach: game.runs[r].segs.indexOf(link.attachPiece), unreachable: false });
  };
  for (let guard = 0; guard < 60; guard++) {
    if (![...need].some((r) => !ok(r))) return;
    let best = null;
    for (const l of game.links) {
      const to = game.segs[l.attachPiece];
      if (!l.planned || !to || !l.parent) continue;
      const u = l.parent.type === 'seg' ? game.segs[l.parent.id].run : -1, forward = u < 0 ? accessLink(l.parent.id, newAccess()) : null;
      const fromOk = u < 0 ? !forward.bad && [...forward.links].every((i) => game.links[i].planned) : ok(u), toOk = ok(to.run);
      if (fromOk === toOk || (toOk && u < 0) || (fromOk && game.runs[to.run].link === l.id)) continue;
      const cost = l.built ? 0 : 1 + linkCost(l);
      if (!best || cost < best.cost) best = { l, cost, back: toOk, run: toOk ? u : to.run };
    }
    if (best) {
      const { l } = best;
      if (best.back) {
        const { parent } = l;
        l.pts.reverse(); l.via.reverse();
        Object.assign(l, { parent: { type: 'seg', id: l.attachPiece }, attachPiece: parent.id, join: null, ctrlIdx: l.ctrlIdx.map((i) => l.pts.length - 1 - i).reverse() });
        l.suggested = snapshot(l);
      }
      hang(l, best.run);
      continue;
    }
    const cut = game.runs.map((_, i) => i).filter((r) => need.has(r) && !ok(r)), net = route(cut), made = net.links[0];
    if (!made) return;
    const l = { id: game.links.length, pts: made.pts, run: cut[made.run], parent: made.parent, attachPiece: made.attachPiece, planned: true, built: false, active: true, ring: false, loop: false, via: [], join: null, ctrlIdx: [0, made.pts.length - 1] };
    game.links.push(l);
    snapEnds(l); ontoDams(l); measure(l);
    l.suggested = snapshot(l);
    hang(l, l.run);
  }
}
/** Spare B lots of the town that the new lots or roads now stand on can no longer be added. */
function dropSpares() {
  const g = game.growing;
  for (const id of g.hidden.filter((i) => game.lots[i].covered)) { delete game.lots[id].gone; delete game.lots[id].covered; }
  g.hidden = g.hidden.filter((id) => game.lots[id].gone);
  const fresh = game.lots.filter((l) => isDraft(l)), pts = [...game.segs, ...game.links].filter(isDraft).flatMap((r) => r.pts);
  for (const l of game.lots) {
    if (isDraft(l) || !isSpare(l)) continue;
    const q = shrink(l.poly, 0.95);
    if (fresh.some((d) => Math.abs(d.cx - l.cx) < 60 && Math.abs(d.cy - l.cy) < 60 && quadsOverlap(q, d.poly)) || pts.some(([x, y]) => inPoly(x, y, q))) { l.gone = l.covered = true; g.hidden.push(l.id); }
  }
}

/** What the first suggested spot may cost: today's cash and the grant, but no loan. The player can look further down the valley. */
export const growBudget = () => (game.cash + growGrant(game.sim, Infinity)) * 0.85;
/** Everything paid on the day the works start, less the grant, what is left, and a loan if the cash falls short and the bank covers it. */
export function growTotal() {
  const g = game.growing, p = game.phase === 'lots' ? platTotals() : null, land = p?.landCost || 0, total = (g.bill?.total || 0) + land;
  const grant = g.bill ? growGrant(game.sim, g.bill.dam) : 0, short = Math.max(0, total - grant - game.cash);
  const value = p ? activeLots().reduce((a, l) => a + l.suggested, 0) : Infinity; // not known until the lots are laid out
  const room = Math.floor(growLoanRoom(game.sim, total, value) / 1000) * 1000;
  let loan = short ? Math.max(LOAN_MIN, Math.ceil(short / 1000) * 1000) : 0;
  // a loan also brings what it takes to get going: the first new road and something for each new lot. It asks for no payments at first. Less if the bank stops short of that.
  const more = p ? first() + FIRST_ROAD_SPARE + Math.min(GROW_LOAN_SPARE_MAX, p.lots * GROW_LOAN_PER_LOT) : 0;
  if (loan && loan <= room) loan = Math.min(room, Math.ceil((loan + more) / 1000) * 1000);
  return { land, total, grant, left: game.cash + grant - total, loan: loan <= room ? loan : 0, ok: !!g.bill && !g.cut && !g.onDam && (!short || loan <= room), room };
}
const first = () => { const { cost } = firstLot(CHEAPEST); return Number.isFinite(cost) ? cost : 0; };
function growKpis(lake, cell) {
  const g = game.growing, t = growTotal(), was = game.sim.town.acres, ok = lake && lake.addedAcres > 0;
  const left = ok ? t.left : game.cash, end = cell('Left', ok ? tap('growleft', money(left)) : money(left), left < 0 ? 'bad' : 'good');
  if (game.phase === 'lots') {
    const p = platTotals();
    return cell('Cash', money(game.cash)) + cell('New lots', p.bLots ? `${p.lots - p.bLots}A ${p.bLots}B` : fmt(p.lots)) + cell('Avg lot', `${fmt(p.avgAcres, 2)} ac`) + cell('Avg price', p.lots ? tap('avgprice', money(p.avgPrice)) : '–') + cell('All new lots', p.lots ? tap('alllots', money(p.potential)) : '0') + end;
  }
  return cell('Cash', money(game.cash)) + cell('Lake now', `${fmt(was, was < 100 ? 1 : 0)} ac`) + cell('Then', ok ? `${fmt(lake.acres, lake.acres < 100 ? 1 : 0)} ac` : '–') + cell('Shore', ok ? `${fmt(lake.shorelineMiles, 1)} mi` : '–') +
    cell('Dam', ok ? `${fmt((lake.level - lake.crest + lake.damHeightM) / M_PER_FT)} ft` : '–') + end;
}
/** The works, line by line. Things taken from residents come first. */
export function budgetGrow(lake) {
  const g = game.growing, b = g.bill, t = growTotal();
  if (!b || !lake?.addedAcres) return { html: '', ok: false, loan: 0, left: game.cash };
  const L = g.lost, lots = game.phase === 'lots', p = lots ? platTotals() : null;
  let h = '', n = '';
  if (g.onDam) n += note(`The dam stands on ${plural(g.onDam, 'lot')}. Move it.`, 'bad');
  if (g.cut) n += note(`No road could reach ${plural(g.cut, 'lot')} any more. Move the dam.`, 'bad');
  if (L.homes) h += row(`${plural(L.homes, 'home')} under water, ${fmt(L.people)} people leave`, '', 'bad');
  if (L.sold) h += row(`${plural(L.sold, 'sold lot')} under water`, '', 'bad');
  if (L.unsold) h += row(`${plural(L.unsold, 'unsold lot')} under water`, '', 'bad');
  for (const k of new Set(L.built)) h += row(`The ${k === 'rest' ? 'restaurant' : 'marina'} lot goes under water, you lose it`, '', 'bad');
  if (b.buyOuts) h += row('Buying them out', minus(b.buyOuts));
  h += row('Cash', money(game.cash)) + row(`New dam, ${fmt(lake.damLengthM / M_PER_FT)} ft long`, tap('newdam', minus(lake.damCost - (lake.upCost || 0)))) + (lake.upCost ? row('Upper dam', tap('updam', minus(lake.upCost))) : '') + spillRow(lake) + row(`Land, ${fmt(lake.addedAcres)} ac more water`, tap('newland', minus(b.land))) +
    row('Take down the old dam', tap('olddam', minus(b.oldDam)));
  if (b.move) h += row(`Move ${fmt(game.flood.fourLaneMi, 2)} mi of 4-lane road`, tap('move', minus(b.move)));
  if (g.movedFt) h += row(`Move ${fmt(g.movedFt)} ft of your roads`, minus(b.roads));
  if (game.flood?.otherMi > 0.005) h += row('Small roads flooded', `${fmt(game.flood.otherMi, 2)} mi`);
  if (lots) {
    const bLand = activeLots().filter((l) => l.row === 'B').reduce((a, l) => a + landCost(l), 0);
    if (p.lots > p.bLots) h += row(`Land, ${plural(p.lots - p.bLots, 'A lot')}`, tap('land:A', minus(t.land - bLand)));
    if (p.bLots) h += row(`Land, ${plural(p.bLots, 'B lot')}`, tap('land:B', minus(bLand)));
  }
  if (t.grant) h += row('Bigger lake grant', tap('growgrant', `+${money(t.grant)}`), 'good');
  h += row('Cash left', tap('growleft', money(t.left)), `total ${t.left < 0 ? 'bad' : 'good'}`);
  if (t.loan) h += row('Loan, with some to get going', money(t.loan)) + row('Cash after the loan', money(t.left + t.loan)) + row(`No payments for ${GROW_LOAN_REST / 12} years, but`, tap('growpay', `${Math.round(LOAN_FROM_SALES * 100)}% of lot closings`));
  if (t.room >= LOAN_MIN) h += row('Bank lends up to', money(t.room));
  if (lots && first()) h += row('Keep for a first new gravel road', tap('firstroad', money(first())), t.left + t.loan < first() ? 'bad' : '');
  const gr = grants(game.sim).find((x) => x.id === `expansion${g.n}`);
  if (gr && !gr.open) h += row(`Grant once ${gr.opens} people live here`, `+${money(Math.min(gr.total, b.dam * EXPANSION_GRANT_SHARE))}`);
  h += row('Months to fill', LAKE_FILL_MONTHS);
  if (lots && p.lots) {
    h += row(`New roads later, ${fmt(p.roadFt / 5280, 2)} mi`, tap('newroads', money(p.roadCost))) + row('Average lot sells for', tap('avgprice', money(p.avgPrice)));
    const each = (t.total + p.roadCost) / p.lots;
    h += row('All works and roads, per new lot', tap('perlot', money(each)), each > p.avgPrice ? 'bad' : 'good');
  }
  if (lots && !p.lots) n += note('No new lots fit on this shore.', 'bad');
  if (t.left < 0) n += t.loan ? note(`${money(-t.left)} short. The works start with a ${money(t.loan)} loan.`, 'bad') : note(`${money(-t.left)} short, and the bank lends at most ${money(t.room)}. Move the dam closer.`, 'bad');
  return { html: n + table(h), ok: t.ok, loan: t.loan, left: t.left };
}

/** The whole bill for a bigger lake: [{ what, how, amt, why }]. */
export function growLines(lake) {
  const g = game.growing, b = g.bill, land = growTotal().land;
  return [
    { what: 'New dam', amt: lake.damCost - (lake.upCost || 0), why: 'newdam' }, lake.upCost > 0 && { what: 'Upper dam', amt: lake.upCost, why: 'updam' }, lake.spillCost > 0 && { what: 'River spillway', amt: lake.spillCost, why: 'spill' },
    { what: 'Land the lake newly covers', amt: b.land, why: 'newland' }, { what: 'Taking down the old dam', amt: b.oldDam, why: 'olddam' },
    b.move > 0 && { what: 'Moving 4-lane road', amt: b.move, why: 'move' }, b.roads > 0 && { what: 'Moving your roads', how: `${fmt(g.movedFt || 0)} ft`, amt: b.roads },
    b.buyOuts > 0 && { what: 'Buying out lots under water', how: `${BUY_OUT_FACTOR} × what they are worth`, amt: b.buyOuts }, land > 0 && { what: 'Land for new lots', amt: land },
  ].filter(Boolean);
}
/** Pay for the works. The town carries on at once; the new lots wait until the lake is full. */
export function buyGrowth(lake, dam) {
  const g = game.growing, sim = game.sim, t = growTotal(), parts = growLines(lake);
  if (!t.ok || (t.loan && !borrow(sim, t.loan, t.room, GROW_LOAN_REST))) return false;
  const fresh = game.lots.splice(g.lots);
  if (!startExpansion(sim, { damCost: g.bill.dam, landCost: t.total - g.bill.dam, acres: lake.acres, held: lake.upHeld || 0, parts })) { game.lots.push(...fresh); return false; }
  addLots(sim, fresh);
  for (const l of game.links) if (l.lost) delete sim.town.roads[`l${l.id}`]; // taken up: nothing left to look after
  takeLots(sim, g.taken);
  for (const k of ['water', 'power']) sim.lineFt[k] = [...game.segs, ...game.links].reduce((a, it) => a + (it[k] ? itemFt(it) : 0), 0); // roads that moved
  const wall = { ...copyDam(dam), auto: false };
  delete wall.up?.built;
  game.filling = { dam: wall, level: lake.level, acres: lake.acres, start: g.oldWater, final: lake.water };
  Object.assign(game, { phase: 'sell', sel: null, loops: null, growing: null, acres: g.acres, net: { water: g.oldWater }, flood: null });
  computeActive();
  applyPrices();
  syncServices();
  return true;
}
/** How far the filling is, 0 to 1. */
export const fillShare = () => { const e = game.sim && expanding(game.sim); return e ? 1 - e.fillLeft / LAKE_FILL_MONTHS : 1; };
/** The bigger lake is full and the new lots go on the market. */
export function finishGrowth() {
  game.acres = game.filling.acres;
  game.filling = null;
  computeActive();
  syncServices();
}
