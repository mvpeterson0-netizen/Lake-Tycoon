// What buyers of wide lots expect, with no screen code. The first half acre of a lot sells at the full price; the land beyond it is
// only worth its full (lower) price where the road is nicer and there is something to do by the water. Numbers are in constants.js.
//   sim.town.nice   road stretches with curbs, lights and trees: { [road key]: true }
import { LOT_FULL_ACRES, WIDE_FROM_ACRES, WIDE_PRICE_CUT, WIDE_SLOWER, NICE_ROAD_PER_FT } from './constants.js';
import { landPrice } from './lots.js';
import { costTimes, spend, townPrice, priceLot } from './simbase.js';

export const isWide = (l) => l.acres > WIDE_FROM_ACRES;
const keyOf = (l) => (l.seg >= 0 ? `s${l.seg}` : null);
/** What the buyer of a wide lot looks for: [{ key, what, met }]. Empty for an ordinary lot. */
export function wishes(sim, l) {
  if (!isWide(l)) return [];
  const t = sim?.town, s = t?.services || {};
  return [
    { key: 'road', what: 'Nicer road', met: !!t?.nice?.[keyOf(l)] },
    { key: 'beach', what: 'Beach', met: !!s.beach },
    { key: 'dock', what: 'Community dock', met: !!s.dock },
    { key: 'trail', what: 'Trail', met: !!s.trail },
  ];
}
/** Share of the wishes that nobody has met yet, the road counting as much as the rest together. 0 for an ordinary lot. */
export function unmet(sim, l) {
  const w = wishes(sim, l), others = w.length - 1;
  return w.reduce((a, x) => a + (x.met ? 0 : x.key === 'road' ? 0.5 : 0.5 / others), 0);
}
/** Share of the lot's price that is for the land past the first half acre. */
export const extraShare = (l) => 1 - landPrice(Math.min(l.acres, LOT_FULL_ACRES)) / landPrice(l.acres);
/** What the unmet wishes leave of the suggested price, and of the chance of a sale. Without the town rules nothing changes. */
export const widePrice = (sim, l) => (isWide(l) && (!sim || sim.town) ? 1 - extraShare(l) * WIDE_PRICE_CUT * unmet(sim, l) : 1);
export const widePace = (sim, l) => (sim?.town ? 1 - WIDE_SLOWER * unmet(sim, l) : 1);
/** Work out every suggested price again: a bigger town and met wishes make lots worth more. */
export function repriceLots(sim, lots = sim.lots) {
  const times = townPrice(sim);
  for (const l of lots) priceLot(l, times, widePrice(sim, l));
}

/** The nicer road along a wide lot: { key, ft, cost }, or null when it is there already or no road is built yet. */
export function niceRoad(sim, l) {
  const key = keyOf(l), r = sim?.town?.roads[key];
  if (!isWide(l) || !r || sim.town.nice?.[key]) return null;
  return { key, ft: r.ft, cost: Math.round(r.ft * NICE_ROAD_PER_FT * costTimes(sim)) };
}
/** Every stretch with a wide lot on it that still has a plain road. */
export function plainRoads(sim) {
  const out = new Map();
  for (const l of sim.lots) if (l.active) { const r = niceRoad(sim, l); if (r) out.set(r.key, r); }
  return [...out.values()];
}
export function buildNiceRoad(sim, key) {
  const r = plainRoads(sim).find((x) => x.key === key);
  if (!r || sim.over || sim.cash < r.cost) return false;
  spend(sim, 'roads', r.cost, 'Nicer road', `${Math.round(r.ft)} ft of curbs, lights and trees`);
  sim.town.nice = { ...sim.town.nice, [key]: true };
  repriceLots(sim);
  return true;
}
