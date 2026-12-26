// The rules of the quick site grade, free of screen and download code so tests (and later simulations) can run them.
// See grade.js for how a tapped spot gets its terrain, and README for how close the estimate comes to the full result.
import { placeDam, computeLake, hydrology, damBaseElevation } from './flood.js';
import { floodedRoads } from './lots.js';
import { fourLaneMove } from './economy.js';
import { STARTER_GRANT, M_PER_FT, FREEBOARD_M, RING_LAND_COST_PER_ACRE, lotDepthFt } from './constants.js';

// ---- grading placeholders (tune freely; none are researched) ----
export const GRADE_ZOOM = 13;            // elevation tile zoom for the estimate (the site view uses 14): 4 tiles, about 400 KB
export const MIN_LAKE_ACRES = 10;        // smallest lake worth starting
export const GRADE_FRONTAGE_FT = 100;    // lot size used to estimate lots
export const LOTS_PER_SHORE_FT = 0.5;    // share of the shoreline that ends up as lot frontage (calibrated against the real lot layouts)
export const START_RESERVE = 0.1;        // keep this share of the grant for the first road
const HEIGHTS_FT = [2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 22, 26, 30, 36, 42, 50, 60, 72, 85, 100, 120, 145, 175, 210, 250];

const acresOfLot = (frontageFt) => (frontageFt * lotDepthFt(frontageFt)) / 43560;

/** Rough lot count and shore-land price for a lake with this much shoreline (standard lots). */
export function estimateLots(shorelineMiles) {
  const lots = Math.floor((shorelineMiles * 5280 * LOTS_PER_SHORE_FT) / GRADE_FRONTAGE_FT);
  return { lots, landCost: lots * acresOfLot(GRADE_FRONTAGE_FT) * RING_LAND_COST_PER_ACRE };
}

/**
 * Sweep dam heights on a DEM that already has `noBuild` and `roads`, at the tapped cell.
 * Pure (no screen code), so it can be tested and compared against the full-detail DEM.
 * Returns { status, rows, ... } where each row is one dam height with the game's own numbers.
 */
export function gradeDem(dem, grant = STARTER_GRANT) {
  const cx = dem.n / 2, cy = dem.n / 2;
  const ix = Math.round(cx), iy = Math.round(cy);
  if (dem.noBuild && dem.noBuild[iy * dem.n + ix]) return { status: 'existing-lake', rows: [] };
  hydrology(dem); // built once, shared by every height
  const rows = [];
  let maxFt = 0;
  for (const ft of HEIGHTS_FT) {
    // Same dam rules as the site view: the wall runs across the valley, long enough for this height.
    const reach = ft * M_PER_FT + FREEBOARD_M + 1.5;
    const dam = placeDam(dem, cx, cy, Math.max(4, reach), 150);
    const base = damBaseElevation(dem, dam);
    if ((dem.max - base) / M_PER_FT < ft * 0.5 && ft > 6) break; // far more dam than the terrain has relief for
    maxFt = Math.max(maxFt, ft);
    const lake = computeLake(dem, dam, ft * M_PER_FT);
    let move = { fourLaneMi: 0, otherMi: 0, moveCost: 0 };
    if (lake.status === 'ok' && dem.roads.length) move = fourLaneMove(floodedRoads(dem.roads, lake.water, dem.n, dem.cell).byClass);
    const est = lake.status === 'ok' ? estimateLots(lake.shorelineMiles) : { lots: 0, landCost: 0 };
    const total = lake.cost + move.moveCost + est.landCost;
    rows.push({
      ft, status: lake.status, acres: lake.acres, shoreMi: lake.shorelineMiles, damCost: lake.cost, move: move.moveCost,
      fourLaneMi: move.fourLaneMi, lots: est.lots, landCost: est.landCost, total, damLenM: lake.damLengthM,
    });
    if (lake.status === 'edge') break; // the lake has grown past the surveyed square: bigger than we can say
    if (rows.length >= 4 && rows.slice(-4).every((r) => r.status !== 'ok')) break; // water just escapes here
  }
  return summarise(rows, grant);
}

/** Pick the interesting rows out of the sweep and say what the spot is good for.
 *  `afford` is what the grant buys on the cost curve: the biggest lake it pays for, between two heights worked out
 *  from the nearest rows, so one step of the sweep does not move the answer much. */
export function summarise(rows, grant = STARTER_GRANT) {
  const budget = grant * (1 - START_RESERVE);
  const real = rows.filter((r) => (r.status === 'ok' || r.status === 'edge') && r.acres > 0);
  const starter = real.find((r) => r.acres >= MIN_LAKE_ACRES) || null;
  const within = real.filter((r) => r.total <= budget);
  let best = within.length ? within.reduce((a, r) => (r.acres >= a.acres ? r : a)) : null;
  let afford = null;
  if (best && best.acres >= MIN_LAKE_ACRES) {
    afford = { ft: best.ft, acres: best.acres, shoreMi: best.shoreMi, lots: best.lots, total: best.total, open: best.status === 'edge' };
    const next = real.find((r) => r.ft > best.ft && r.total > budget);
    if (next && best.status === 'ok' && next.status === 'ok' && next.total > best.total) {
      const t = Math.min(1, (budget - best.total) / (next.total - best.total));
      afford = {
        ft: best.ft + t * (next.ft - best.ft), acres: best.acres + t * (next.acres - best.acres),
        shoreMi: best.shoreMi + t * (next.shoreMi - best.shoreMi), lots: Math.round(best.lots + t * (next.lots - best.lots)),
        total: budget, open: false,
      };
    }
  } else best = null;
  const open = real.some((r) => r.status === 'edge'); // some lake reaches the edge of the surveyed square
  let status;
  if (!starter) status = 'no-lake';
  else if (!afford) status = 'too-costly';
  else status = 'ok';
  const at10 = rows.find((r) => r.ft === 10 && (r.status === 'ok' || r.status === 'edge')) || null; // the game's default starter dam
  return { status, rows, starter, best, afford, open, at10, grant, budget };
}

/** A word for how good the site is for the starter grant. Based on lots the grant can pay for. */
export function gradeWord(g) {
  if (g.status === 'existing-lake') return { word: 'Existing lake', tone: 'bad' };
  if (g.status === 'no-lake') return { word: 'Not a lake site', tone: 'bad' };
  if (g.status === 'too-costly') return { word: 'Too costly to start', tone: 'bad' };
  const lots = g.afford.lots;
  if (lots >= 120) return { word: 'Excellent', tone: 'good' };
  if (lots >= 60) return { word: 'Good', tone: 'good' };
  if (lots >= 25) return { word: 'Fair', tone: 'ok' };
  return { word: 'Small', tone: 'ok' };
}

