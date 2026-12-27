// Roads the player draws: tap a road, tap the road to join, see the price, add it. Also closes short gaps in the lake road by itself,
// and keeps every group of lots on its cheapest way out once there is more than one.
import {
  game, money, isDraft, accessSeg, accessLink, newAccess, segCost, linkCost, computeActive, layB, isSpare,
  measure, snapshot, publicRoads, rasterPolys, nearestOnLine, roadLine, row, table, actions, fmt,
} from './plan.js';
import { hydrology } from './flood.js';
import { makeCost, shortestPath, smoothPath } from './network.js';
import { shrink } from './lots.js';
import { distSeg, inPoly, linePath } from './art.js';
import { M_PER_FT, BRIDGE_MAX_M, DRAW_BRIDGE_MAX_M, CLOSE_GAP_MAX_M, CLOSE_GAP_MAX_COST, CLOSE_GAP_DETOUR } from './constants.js';

export const tool = { on: false, from: null, draft: null, why: '', wall: [] };
const BRIDGE_MUL = 8; // the route goes over water only where land would be a much longer way

const ownRoads = (but) => [...game.segs, ...game.links].filter((r) => r.planned && !r.lost && r !== but).map((r) => r.pts);
/** What measuring a road needs. A game that was opened from a save, or whose lake has grown, starts without it. */
function fillNet() {
  const { net, dem } = game, N = dem.n * dem.n;
  if (!net.wall) { net.wall = new Uint8Array(N); for (const i of tool.wall) net.wall[i] = 1; }
  if (!net.existing) net.existing = publicRoads(dem, net.water);
  if (!net.pieceAt) net.pieceAt = new Int32Array(N).fill(-1);
}
/** Cost of a road the player draws: may bridge water, keeps off lots, and takes the direct way instead of hugging roads that are there. */
let last = { key: '' };
export function drawCost(but) { // `but`: the road being moved
  fillNet();
  const { net } = game, mark = ownRoads(but).reduce((a, p) => a + p.length + p[0][0] + p.at(-1)[1], 0);
  const key = [game.phase, but?.id, game.lots.length, game.lots.filter((l) => l.active).length, mark].join();
  if (last.key !== key || last.net !== net) last = { key, net, cost: newCost(but) };
  return last.cost;
}
function newCost(but) {
  const { dem, net } = game, { n } = dem, N = n * n;
  const lots = game.lots.filter((l) => (l.active || l.pending || l.site) && !l.gone && !(game.phase === 'lots' && l.row === 'B' && isDraft(l)));
  const paved = rasterPolys(n, [...ownRoads(but), ...(dem.roads || []).map(roadLine)], 1.6), hard = rasterPolys(n, lots.map((l) => shrink(l.poly, 0.85)), 2.01);
  for (let i = 0; i < N; i++) hard[i] = (hard[i] && !paved[i]) || (dem.noBuild && dem.noBuild[i]) ? 1 : 0;
  const none = new Uint8Array(N), level = net.level ?? -1e9;
  const land = makeCost({ n, cell: dem.cell, elev: dem.elev, acc: hydrology(dem).acc, level, water: none, wall: net.wall, noBuild: hard, lotMask: none, existing: none }, new Int32Array(N).fill(-1));
  return { mulOf: (i) => (hard[i] ? Infinity : paved[i] ? 1 : net.wall[i] ? 0.5 : net.water[i] ? BRIDGE_MUL : land.mulOf(i)) };
}
function route(cost, a, b) {
  const path = shortestPath(cost, game.dem.n, a[0], a[1], b[0], b[1], 60);
  return path && [a, ...smoothPath(path, 3).slice(1, -1), b];
}
/** A road between two spots { pt, parent }, not yet part of the plan. */
function makeLink(a, b, pts, more = {}) {
  if (b.parent?.type !== 'seg' && a.parent?.type === 'seg') { [a, b] = [b, a]; pts = pts.slice().reverse(); } // lots hang off its far end
  const both = a.parent?.type === 'seg' && b.parent?.type === 'seg';
  const l = {
    ...(game.growing ? { batch: game.growing.n } : {}), id: game.links.length, pts, run: -1, parent: a.parent, attachPiece: b.parent?.type === 'seg' ? b.parent.id : -1,
    planned: true, built: false, active: true, ring: both, loop: true, via: [], join: null, ctrlIdx: [0, pts.length - 1], ...more,
  };
  measure(l);
  l.suggested = snapshot(l);
  return l;
}

// ---------- the cheapest way out for every group of lots ----------
const planned = (a) => !a.bad && [...a.segs].every((i) => game.segs[i].planned) && [...a.links].every((i) => game.links[i].planned);
const parts = (a) => [...[...a.segs].map((i) => game.segs[i]), ...[...a.links].map((i) => game.links[i])];
const bill = (a) => (planned(a) ? parts(a).reduce((c, it) => c + (it.built ? 0 : it.lots ? segCost(it) : linkCost(it)), 0) : 1e9);
/** What run V saves by leaving over `l` (`back`: against the way it was laid), or 0 when it cannot or would not gain. */
function gain(l, back) {
  if (back && l.parent?.type !== 'seg') return 0;
  const end = game.segs[back ? l.parent.id : l.attachPiece], V = game.runs[end.run];
  if (!isDraft(end)) return 0;
  const out = newAccess();
  if (back) accessSeg(l.attachPiece, out); else if (l.parent) (l.parent.type === 'seg' ? accessSeg : accessLink)(l.parent.id, out);
  if (!planned(out) || out.links.has(l.id) || V.segs.some((i) => out.segs.has(i))) return 0;
  const at = V.segs.indexOf(end.id);
  let sum = 0;
  for (let j = 0; j < V.segs.length; j++) {
    const next = { bad: false, links: new Set([...out.links, l.id]), segs: new Set(out.segs) };
    for (let i = Math.min(at, j); i <= Math.max(at, j); i++) next.segs.add(V.segs[i]);
    const now = accessSeg(V.segs[j], newAccess()), was = bill(now), will = bill(next);
    if (was === 0 && (will > 0 || ['water', 'power'].some((k) => parts(now).every((it) => it[k]) && !parts(next).every((it) => it[k])))) return 0; // nobody loses a road or a line
    sum += was - will;
  }
  return sum;
}
function hang(l, back) {
  if (back) {
    const to = l.parent.id;
    l.pts.reverse(); l.via.reverse();
    Object.assign(l, { parent: { type: 'seg', id: l.attachPiece }, attachPiece: to, join: null, ctrlIdx: l.ctrlIdx.map((i) => l.pts.length - 1 - i).reverse() });
    l.suggested = snapshot(l);
  }
  const r = game.segs[l.attachPiece].run, was = game.links[game.runs[r].link];
  if (was) Object.assign(was, { run: -1, loop: true });
  Object.assign(l, { run: r, loop: false });
  Object.assign(game.runs[r], { link: l.id, attach: game.runs[r].segs.indexOf(l.attachPiece), unreachable: false });
}
export function rehang() {
  for (let guard = 0; guard < 40; guard++) {
    let best = null;
    for (const l of game.links) {
      if (l.run >= 0 || !l.planned || l.lost || !game.segs[l.attachPiece]) continue;
      for (const back of [false, true]) { const g = gain(l, back); if (g > 1 && (!best || g > best.g)) best = { l, back, g }; }
    }
    if (!best) break;
    hang(best.l, best.back);
  }
  computeActive();
}

// ---------- closing short gaps ----------
/** Gaps in the lake road (from the lot layout) that a short road or bridge closes, where the way round is much longer. */
export function closeGaps(gaps) {
  const { dem } = game, { n, cell } = dem;
  for (const g of gaps) {
    if (Math.hypot(g.to[0] - g.from[0], g.to[1] - g.from[1]) * cell > CLOSE_GAP_MAX_M) continue;
    const pts = route(drawCost(), g.from, g.to);
    if (!pts) continue;
    const l = makeLink({ parent: { type: 'seg', id: g.pieceA } }, { parent: { type: 'seg', id: g.pieceB } }, pts);
    if (l.bridgeFt * M_PER_FT > BRIDGE_MAX_M || l.lengthFt * M_PER_FT > 1.5 * CLOSE_GAP_MAX_M || linkCost(l) > CLOSE_GAP_MAX_COST) continue;
    const road = rasterPolys(n, [...ownRoads(), ...(dem.roads || []).map(roadLine)], 1.99);
    for (const r of ownRoads()) for (const [x, y] of r) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) road[(Math.round(y) + dy) * n + Math.round(x) + dx] = 1;
    const round = shortestPath({ mulOf: (i) => (road[i] ? 1 : Infinity) }, n, g.from[0], g.from[1], g.to[0], g.to[1], n);
    if (round && round.length * cell < CLOSE_GAP_DETOUR * l.lengthFt * M_PER_FT) continue;
    game.links.push(l);
  }
}

// ---------- drawing one ----------
/** The road at or near a tapped spot, its open end if that is close too: { pt, parent }. */
function roadNear(x, y, tol) {
  let best = null, bd = tol;
  const near = (pts, parent) => {
    const b = nearestOnLine(pts, x, y);
    let { d } = b, pt = [b.x, b.y];
    if (parent) for (const e of [pts[0], pts.at(-1)]) if (Math.hypot(e[0] - x, e[1] - y) < tol) { pt = [e[0], e[1]]; d *= 0.7; } // ends are what a gap is closed from
    if (d < bd) { bd = d; best = { pt, parent }; }
  };
  for (const s of game.segs) if (s.planned) near(s.pts, { type: 'seg', id: s.id });
  for (const l of game.links) if (l.planned && !l.stub && !l.lost) near(l.pts, { type: 'link', id: l.id });
  const { net, dem } = game;
  for (const r of dem.roads || []) { const b = nearestOnLine(roadLine(r), x, y); if (b.d < bd && !net.water[Math.round(b.y) * dem.n + Math.round(b.x)]) near(roadLine(r), null); }
  return best;
}
const open = (p) => !p.parent || (p.parent.type === 'seg' ? game.segs : game.links)[p.parent.id].active;
export function startTool(wall) { Object.assign(tool, { on: true, from: null, draft: null, why: '', wall }); game.sel = null; }
export function stopTool() { Object.assign(tool, { on: false, from: null, draft: null, why: '' }); }
export function toolTap(x, y, tol) {
  tool.why = '';
  const p = roadNear(x, y, tol);
  if (!p) { tool.why = 'No road there. Tap closer to one.'; return; }
  if (!tool.from || tool.draft) { Object.assign(tool, { from: p, draft: null }); return; }
  if (Math.hypot(p.pt[0] - tool.from.pt[0], p.pt[1] - tool.from.pt[1]) < 1.5) { tool.why = 'That is where it starts. Tap where it should join.'; return; }
  if (!open(tool.from) && !open(p)) { tool.why = 'Neither end has a way out to a public road.'; return; }
  const pts = route(drawCost(), tool.from.pt, p.pt);
  if (!pts) { tool.why = 'No way through: lots or an existing lake are in between.'; return; }
  const l = makeLink(tool.from, p, pts, { drawn: true });
  if (l.bridgeFt * M_PER_FT > DRAW_BRIDGE_MAX_M) { tool.why = `Too much water: ${fmt(l.bridgeFt)} ft, a bridge can be ${fmt(DRAW_BRIDGE_MAX_M / M_PER_FT)} ft.`; return; }
  tool.draft = l;
}
/** Put the drawn road in the plan and select it. It is paid for like any other road, when it is built. */
export function addDrawn() {
  const l = tool.draft;
  if (!l) return;
  l.id = game.links.length;
  game.links.push(l);
  stopTool();
  settle();
  game.sel = { type: 'link', id: l.id };
}
export function removeDrawn(l) {
  if (!l.drawn || l.built) return;
  Object.assign(l, { planned: false, stub: true, lost: true });
  game.sel = null;
  settle();
}
/** After a road was added, moved or taken out: ways out, B lots, and spare B lots a road now runs over. */
export function settle() {
  rehang();
  if (game.phase === 'lots') { layB(); return; }
  const mine = game.links.filter((l) => l.drawn && !l.lost);
  for (const l of game.lots) if (l.row === 'B' && (l.underRoad || (isSpare(l) && !l.gone))) {
    const q = shrink(l.poly, 0.95), hit = mine.some((r) => r.pts.some(([x, y]) => inPoly(x, y, q)));
    if (hit) l.gone = l.underRoad = true; else if (l.underRoad) { delete l.gone; delete l.underRoad; }
  }
  computeActive();
}
export function toolCard() {
  const l = tool.draft, no = '<button data-tool="cancel" class="ghost">Cancel</button>';
  const why = tool.why ? row(tool.why, '', 'bad') : '';
  if (!l) return `<div class="card"><div class="ttl"><b>New road</b><span>${tool.from ? '2 of 2' : '1 of 2'}</span></div>${table(row(tool.from ? 'Tap the road it should join' : 'Tap the road it starts from', '') + why)}${actions(no)}</div>`;
  const x = l.extras;
  return `<div class="card"><div class="ttl"><b>New road</b><span>${fmt(l.newLengthFt)} ft</span></div>${table(row('Cost', money(linkCost(l))) +
    (x.bridge ? row(`Of that, bridge, ${fmt(l.bridgeFt)} ft`, money(x.bridge)) : '') + (x.steep ? row('Of that, steep ground', money(x.steep)) : '') + (x.creek ? row('Of that, creek crossings', money(x.creek)) : '') + why)}` +
    `${actions(`<button data-tool="add">Add road</button>${no}`)}</div>`;
}
/** Ends of the lake road that lead nowhere. */
function looseEnds() {
  const roads = [...game.segs, ...game.links].filter((r) => r.planned && !r.lost), out = [];
  for (const s of game.segs) if (s.planned) for (const e of [s.pts[0], s.pts.at(-1)]) {
    if (!roads.some((r) => r !== s && r.pts.some((p, i) => i && distSeg(e[0], e[1], r.pts[i - 1], p) < 1.2))) out.push(e);
  }
  return out;
}
export function drawTool(ctx, toScreen, s) {
  if (!tool.on) return;
  const dot = ([x, y], r, fill) => { const [a, b] = toScreen(x, y); ctx.beginPath(); ctx.arc(a, b, r, 0, 7); ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = '#ff9a1f'; ctx.lineWidth = 2; ctx.stroke(); };
  if (!tool.draft) for (const e of looseEnds()) dot(e, 5, 'rgba(255,255,255,0.9)');
  if (tool.draft) {
    linePath(ctx, toScreen, tool.draft.pts);
    ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(10,14,12,0.6)'; ctx.lineWidth = Math.max(5, s * 0.9) + 2; ctx.stroke();
    ctx.strokeStyle = '#ff9a1f'; ctx.lineWidth = Math.max(3, s * 0.6); ctx.stroke();
    dot(tool.draft.pts.at(-1), 6, '#fff'); dot(tool.draft.pts[0], 6, '#fff');
  } else if (tool.from) dot(tool.from.pt, 8, '#ff9a1f');
}
