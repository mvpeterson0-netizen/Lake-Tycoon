// Money rules for lots and roads, kept free of any screen code so a simulation can run them later.
// Every number comes from constants.js (placeholders).
import { FOUR_LANE_MOVE_PER_MILE, M_PER_MILE, RING_LAND_COST_PER_ACRE, B_LAND_COST_PER_ACRE, SURFACES, TERRAIN_COSTS_ON, STEEP_EXTRA_PER_FT, CREEK_CROSSING_COST, BRIDGE_EXTRA_PER_FT, PRICE_ROUND, WATER_LINE_PER_FT, POWER_LINE_PER_FT, PLANT_COST, HOMES_PER_PLANT,
  RIVER_SPILLWAY_ON, RIVER_FROM_SQMI, RIVER_SPILLWAY_COST, LOAN_MIN, FIRST_ROAD_SPARE } from './constants.js';

/** What a lot is called: A lots are on the water, B lots are across the lake road. Saves from before B lots only hold A lots.
 *  A lots added with a bigger lake carry their own number, so the names run on without gaps. */
export const lotName = (l) => (l.row === 'B' ? `B${l.no}` : `A${l.no ?? l.id + 1}`);
export const landCost = (l) => l.acres * (l.row === 'B' ? B_LAND_COST_PER_ACRE : RING_LAND_COST_PER_ACRE);

export const roadCost = (feet, surface = 'asphalt') => feet * SURFACES[surface].cost;

/** Extra cost of a road on difficult ground, kept separate from the base price: { steep, creek, total } in dollars. */
export function roadExtras({ steepFt = 0, creeks = 0, bridgeFt = 0 } = {}) {
  if (!TERRAIN_COSTS_ON) return { steep: 0, creek: 0, bridge: 0, total: 0 };
  const steep = steepFt * STEEP_EXTRA_PER_FT, creek = creeks * CREEK_CROSSING_COST, bridge = bridgeFt * BRIDGE_EXTRA_PER_FT;
  return { steep, creek, bridge, total: steep + creek + bridge };
}

/** Totals for the lots, road pieces and connecting roads that are still in the plan (pass only active items). `times`: how much dearer building is in a bigger town. */
export function platTotals(lots, segs, links, times = 1, surface = 'asphalt') {
  const acres = lots.reduce((a, l) => a + l.acres, 0);
  const potential = lots.reduce((a, l) => a + l.price, 0);
  const lotRoadFt = segs.reduce((a, s) => a + s.lengthFt, 0);
  const linkFt = links.reduce((a, l) => a + l.newLengthFt, 0);
  const lotRoadExtra = segs.reduce((a, s) => a + (s.extra || 0), 0), linkExtra = links.reduce((a, l) => a + (l.extra || 0), 0);
  return {
    lots: lots.length, bLots: lots.filter((l) => l.row === 'B').length, acres, landCost: lots.reduce((a, l) => a + landCost(l), 0), potential,
    avgAcres: lots.length ? acres / lots.length : 0,
    avgPrice: lots.length ? potential / lots.length : 0,
    special: lots.filter((l) => l.kind === 'peninsula' || l.kind === 'view').length,
    segs: segs.length, links: links.length,
    lotRoadFt, linkFt, roadFt: lotRoadFt + linkFt,
    lotRoadExtra, linkExtra,
    lotRoadCost: (roadCost(lotRoadFt, surface) + lotRoadExtra) * times, linkCost: (roadCost(linkFt, surface) + linkExtra) * times,
    roadCost: (roadCost(lotRoadFt + linkFt, surface) + lotRoadExtra + linkExtra) * times,
  };
}

/** Extra spillway for damming a river: `sqmi` is the land that drains to the dam. */
export function riverSpillway(sqmi) {
  if (!RIVER_SPILLWAY_ON || !(sqmi > RIVER_FROM_SQMI)) return 0;
  return RIVER_SPILLWAY_COST * (Math.sqrt(sqmi) - Math.sqrt(RIVER_FROM_SQMI));
}

/** What the average lot costs to open, before the dam: its land, its share of every road and line, and of the water and power works.
 *  Few lots on a long road cost more each. `t` comes from platTotals. */
export function openCost(t) {
  if (!t.lots) return { perLot: 0, per1000: 0 };
  const lines = t.roadFt * (WATER_LINE_PER_FT + POWER_LINE_PER_FT);
  const works = (PLANT_COST.water + PLANT_COST.power) / HOMES_PER_PLANT;
  return { perLot: (t.landCost + t.roadCost + lines) / t.lots + works, per1000: t.roadFt ? (t.lots / t.roadFt) * 1000 : 0 };
}

/** Can the player open a first lot after buying? Every start must, from cash or with a day-one loan (`room`: the most that can be borrowed).
 *  `left` = cash after buying, `first` = cheapest road to any lot (Infinity when there is no lot to sell). { ok, short, loan }: `loan` is what must be borrowed. */
export function firstRoadCheck({ left, first, room = 0 }) {
  const short = Math.max(0, first - left);
  if (left < 0 || !Number.isFinite(first)) return { ok: false, short, loan: 0 };
  if (!short) return { ok: true, short, loan: 0 };
  const most = Math.floor(room / 1000) * 1000, loan = Math.min(most, Math.max(LOAN_MIN, Math.ceil((short + FIRST_ROAD_SPARE) / 1000) * 1000));
  return loan >= LOAN_MIN && loan >= short ? { ok: true, short, loan } : { ok: false, short, loan: 0 };
}

/** What is paid on the day of purchase, and what is left of the grant. */
export function purchase({ grant, damCost, moveCost, landCost }) {
  const total = damCost + moveCost + landCost;
  return { dam: damCost, move: moveCost, land: landCost, total, left: grant - total };
}

/** Asking price of a lot. `suggested` is what the layout works out (acreage and premiums); the player may scale all unsold lots
 *  (factor) or set one lot's price (custom, which the all-lots factor leaves alone). A sold lot keeps the price it sold for. */
export function askingPrice(lot, factor = 1) {
  if (lot.sold && lot.soldFor != null) return lot.soldFor;
  if (lot.custom != null) return lot.custom;
  return Math.max(PRICE_ROUND, Math.round((lot.suggested * factor) / PRICE_ROUND) * PRICE_ROUND);
}
/** A lot price written out in full: 28k, 28.5k, 1.2M. */
export function priceText(v) {
  return v >= 1e6 && v % 10000 === 0 ? `${v / 1e6}M` : `${Math.round(v / 100) / 10}k`;
}
/** Read a typed price: 28k, 28.5k, 28000, $28,000 and 1.2M all work, and a bare number under 1,000 means thousands. null if it is not a price. */
export function parsePrice(text) {
  const m = /^(\d+\.?\d*|\.\d+)([km]?)$/i.exec(String(text).replace(/[$,\s]/g, ''));
  if (!m || !(Number(m[1]) > 0)) return null;
  const n = Number(m[1]), unit = m[2].toLowerCase();
  return n * (unit === 'm' ? 1e6 : unit === 'k' || n < 1000 ? 1000 : 1);
}
/** Clamp a typed price to a sensible whole-dollar asking price (at least one rounding step). */
export function cleanPrice(v) {
  const n = Math.round(Number(v) / PRICE_ROUND) * PRICE_ROUND;
  return Number.isFinite(n) ? Math.max(PRICE_ROUND, Math.min(n, 100000000)) : null;
}
/** Cost of moving the major (4-lane) roads a lake floods. `byClass` = metres flooded per road class (0..5);
 *  classes 0 and 1 (motorway, trunk) are the 4-lane roads. Smaller flooded roads are lost at no cost for now. */
export function fourLaneMove(byClass) {
  const fourLaneMi = (byClass[0] + byClass[1]) / M_PER_MILE;
  const otherMi = (byClass[2] + byClass[3] + byClass[4] + byClass[5]) / M_PER_MILE;
  return { fourLaneMi, otherMi, moveCost: fourLaneMi * FOUR_LANE_MOVE_PER_MILE };
}
