// The rules of the quick site grade, free of screen and download code so tests (and later simulations) can run them.
// See grade.js for how a tapped spot gets its terrain, and README for how close the estimate comes to the full result.
import { placeDam, computeLake, hydrology, damBaseElevation, flowDirection } from './flood.js';
import { floodedRoads } from './lots.js';
import { fourLaneMove } from './economy.js';
import { STARTER_GRANTS, STARTER_GRANT, M_PER_FT, FREEBOARD_M, RING_LAND_COST_PER_ACRE, LAND_COST_PER_ACRE, SQM_PER_ACRE, M3_PER_YD3, lotDepthFt } from './constants.js';

// ---- grading placeholders (tune freely; none are researched) ----
export const GRADE_ZOOM = 13;            // elevation tile zoom for the estimate (the site view uses 14): 4 tiles, about 400 KB
export const MIN_LAKE_ACRES = 10;        // smallest lake worth starting
export const GRADE_FRONTAGE_FT = 100;    // lot size used to estimate lots
export const LOTS_PER_SHORE_FT = 0.5;    // share of the shoreline that ends up as lot frontage (calibrated against the real lot layouts)
export const START_RESERVE = 0.1;        // keep this share of the grant for the first road
export const GROWTH_MAX_FT = 60;        // future growth looks at dams up to this tall (a taller dam later, paid from income)
export const GROWTH_TIERS = [200, 800];  // biggest lake (acres) a taller or moved dam could make later: below the first = Limited, below the second = Some, else High
export const GROWTH_BONUS = 0.25;        // each growth tier raises the lots counted for the grade by this share (growth numbers are rough)
export const DOWNSTREAM_M = [600, 1200, 1800]; // where later dams are tried, one per expansion stage
export const STAGE_MAX_FT = 90;                // a downstream dam taller than this is not offered
const HEIGHTS_FT = [2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 22, 26, 30, 36, 42, 50, 60, 72, 85, 100, 120, 145, 175, 210, 250];

const acresOfLot = (frontageFt) => (frontageFt * lotDepthFt(frontageFt)) / 43560;

/** Rough lot count and shore-land price for a lake with this much shoreline (standard lots). */
export function estimateLots(shorelineMiles) {
  const lots = Math.floor((shorelineMiles * 5280 * LOTS_PER_SHORE_FT) / GRADE_FRONTAGE_FT);
  return { lots, landCost: lots * acresOfLot(GRADE_FRONTAGE_FT) * RING_LAND_COST_PER_ACRE };
}

function rowFor(dem, dam, ft) {
  const lake = computeLake(dem, dam, ft * M_PER_FT);
  let move = { fourLaneMi: 0, otherMi: 0, moveCost: 0 };
  if (lake.status === 'ok' && dem.roads.length) move = fourLaneMove(floodedRoads(dem.roads, lake.water, dem.n, dem.cell).byClass);
  const est = lake.status === 'ok' || lake.status === 'edge' ? estimateLots(lake.shorelineMiles) : { lots: 0, landCost: 0 };
  return {
    ft, status: lake.status, acres: lake.acres, shoreMi: lake.shorelineMiles, damCost: lake.cost, spill: lake.spillCost, sqmi: lake.riverSqMi, move: move.moveCost,
    fourLaneMi: move.fourLaneMi, lots: est.lots, landCost: est.landCost, total: lake.cost + move.moveCost + est.landCost, damLenM: lake.damLengthM,
  };
}

/** Expansions by building a new dam further down the valley that holds the same water level (so it must be built higher
 *  than the first, the ground there is lower). Each stage is a dam further down; the old dam ends up under water. */
function downstreamStages(dem, level) {
  const cx = dem.n / 2, cy = dem.n / 2;
  const d0 = placeDam(dem, cx, cy, 6, 150);
  const mx = (d0.a.x + d0.b.x) / 2, my = (d0.a.y + d0.b.y) / 2;
  const [fx, fy] = flowDirection(dem, Math.round(mx), Math.round(my));
  const out = [];
  let prev = 0;
  for (const dist of DOWNSTREAM_M) {
    const tx = mx + (fx * dist) / dem.cell, ty = my + (fy * dist) / dem.cell;
    if (tx < 5 || ty < 5 || tx > dem.n - 5 || ty > dem.n - 5) break;
    if (dem.noBuild && dem.noBuild[Math.round(ty) * dem.n + Math.round(tx)]) continue;
    let ft = 30, dam = null, hM = 0;
    for (let k = 0; k < 2; k++) { // the dam must be as tall as the level above the valley floor it stands on
      dam = placeDam(dem, tx, ty, Math.max(4, ft * M_PER_FT + FREEBOARD_M + 1.5), 150);
      hM = level - damBaseElevation(dem, dam);
      ft = Math.max(2, hM / M_PER_FT);
    }
    if (hM <= 0 || ft > STAGE_MAX_FT) continue;
    const r = rowFor(dem, dam, ft);
    if ((r.status !== 'ok' && r.status !== 'edge') || r.acres < prev * 1.05) continue;
    prev = r.acres;
    out.push({ ...r, how: 'downstream', stage: out.length + 1, distM: dist });
    if (r.status === 'edge') break;
  }
  return out;
}

export const DIG_COST_PER_YD3 = 8;       // PLACEHOLDER: $ per cubic yard dug from the shore (the game has no digging price yet)
export const DIG_BAND_M = 80;            // dig this far back from the water
export const DIG_MAX_RISE_M = 3;         // only ground this far above the water level (about 10 ft) is worth digging out
export const DIG_DEPTH_M = 1.5;          // dug out to this far below the water level

/** Rough look at digging out low shore ground to widen the lake: acres gained, dirt moved, lots, cost. Rough on purpose. */
function digEstimate(dem, lake) {
  if (lake.status !== 'ok' || lake.acres < 1) return null;
  const { n, elev, cell } = dem;
  const R = Math.max(1, Math.round(DIG_BAND_M / cell));
  const seen = new Uint8Array(n * n);
  let cells = 0, volM3 = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!lake.water[y * n + x]) continue;
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= n || yy >= n || dx * dx + dy * dy > R * R) continue;
          const i = yy * n + xx;
          if (seen[i] || lake.water[i] || (dem.noBuild && dem.noBuild[i])) continue;
          seen[i] = 1;
          const rise = elev[i] - lake.level;
          if (rise > DIG_MAX_RISE_M) continue;
          cells++;
          volM3 += Math.max(0, rise + DIG_DEPTH_M) * cell * cell;
        }
      }
    }
  }
  const gained = (cells * cell * cell) / SQM_PER_ACRE;
  if (gained < lake.acres * 0.1) return null;
  const acres = lake.acres + gained;
  const shoreMi = lake.shorelineMiles * Math.sqrt(acres / lake.acres); // rough: shoreline grows with the square root of area
  const cost = (volM3 / M3_PER_YD3) * DIG_COST_PER_YD3 + gained * LAND_COST_PER_ACRE;
  return { acres, lots: estimateLots(shoreMi).lots, cost };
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
  for (const ft of HEIGHTS_FT) {
    // Same dam rules as the site view: the wall runs across the valley, long enough for this height.
    const reach = ft * M_PER_FT + FREEBOARD_M + 1.5;
    const dam = placeDam(dem, cx, cy, Math.max(4, reach), 150);
    const base = damBaseElevation(dem, dam);
    if ((dem.max - base) / M_PER_FT < ft * 0.5 && ft > 6) break; // far more dam than the terrain has relief for
    rows.push(rowFor(dem, dam, ft));
    if (rows[rows.length - 1].status === 'edge') break; // the lake has grown past the surveyed square: bigger than we can say
    if (rows.length >= 4 && rows.slice(-4).every((r) => r.status !== 'ok')) break; // water just escapes here
  }
  const g = summarise(rows, grant);
  if (g.afford) {
    // Growth by moving the dam downstream. Only tried where the grant already buys a lake.
    const ft = g.afford.ft;
    const dam0 = placeDam(dem, dem.n / 2, dem.n / 2, Math.max(4, ft * M_PER_FT + FREEBOARD_M + 1.5), 150);
    const lake0 = computeLake(dem, dam0, ft * M_PER_FT);
    const ok0 = lake0.status === 'ok';
    const again = summarise(rows, grant, ok0 ? downstreamStages(dem, lake0.level) : [], ok0 ? digEstimate(dem, lake0) : null);
    g.grow = again.grow;
    g.options = again.options;
  }
  return g;
}

/** Pick the interesting rows out of the sweep and say what the spot is good for.
 *  `afford` is what the grant buys on the cost curve: the biggest lake it pays for, between two heights worked out
 *  from the nearest rows, so one step of the sweep does not move the answer much. */
export function summarise(rows, grant = STARTER_GRANT, extra = [], dig = null) {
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
  // Growth options: ways the lake could get bigger later, each with the lake it makes and what it adds to the bill.
  let grow = null;
  const options = [];
  if (afford) {
    const base = afford.total;
    const bestOf = (list) => (list.length ? list.reduce((a, r) => (r.acres >= a.acres ? r : a)) : null);
    const add = (how, r) => {
      if (!r || r.acres <= afford.acres * 1.1) return;
      options.push({ how, ft: r.ft, acres: r.acres, lots: r.lots, cost: Math.max(0, r.total - base), open: r.status === 'edge' });
    };
    add('taller', bestOf(real.filter((r) => r.ft <= GROWTH_MAX_FT && r.ft > afford.ft)));
    let prevTotal = base;
    for (const r of extra) { // downstream stages: each costs what it adds over the stage before
      if (r.acres > afford.acres * 1.1) options.push({ how: 'downstream', stage: r.stage, ft: r.ft, acres: r.acres, lots: r.lots, cost: r.total > prevTotal ? r.total - prevTotal : r.damCost, open: r.status === 'edge' });
      prevTotal = Math.max(prevTotal, r.total);
    }
    if (dig) options.push({ how: 'dig', ft: afford.ft, acres: dig.acres, lots: dig.lots, cost: dig.cost, open: false });
    const top = options.reduce((a, o) => (a && a.acres >= o.acres ? a : o), null);
    if (top) {
      grow = { ...top, tier: GROWTH_TIERS.filter((t) => top.acres >= t).length, factor: top.acres / afford.acres };
    }
  }
  const open = real.some((r) => r.status === 'edge'); // some lake reaches the edge of the surveyed square
  let status;
  if (!starter) status = 'no-lake';
  else if (!afford) status = 'too-costly';
  else status = 'ok';
  const at10 = rows.find((r) => r.ft === 10 && (r.status === 'ok' || r.status === 'edge')) || null; // the game's default starter dam
  return { status, rows, starter, best, afford, grow, options, open, at10, grant, budget };
}

/** The smallest starting grant that buys a lake here, or null when none does. */
export const smallestGrant = (rows) => STARTER_GRANTS.find((x) => summarise(rows, x.amount).afford) || null;

/** A word for how good the site is for the starter grant. Based on lots the grant can pay for. */
export function gradeWord(g) {
  if (g.status === 'existing-lake') return { word: 'Existing lake', tone: 'bad' };
  if (g.status === 'no-lake') return { word: 'Not a lake site', tone: 'bad' };
  if (g.status === 'too-costly') return smallestGrant(g.rows) ? { word: 'Needs a bigger grant', tone: 'ok' } : { word: 'Too costly to start', tone: 'bad' };
  // Lots the grant buys today, raised a little when the site has room to grow later.
  const lots = g.afford.lots * (1 + GROWTH_BONUS * (g.grow ? g.grow.tier : 0));
  if (lots >= 120) return { word: 'Excellent', tone: 'good' };
  if (lots >= 60) return { word: 'Good', tone: 'good' };
  if (lots >= 25) return { word: 'Fair', tone: 'ok' };
  return { word: 'Small', tone: 'ok' };
}

