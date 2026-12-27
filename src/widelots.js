// What buyers of wide lots expect, with no screen code. The first half acre of a lot sells at the full price; the land beyond it is
// only worth its full (lower) price where the road has sidewalks and there is something to do by the water. Numbers are in constants.js.
import { LOT_FULL_ACRES, WIDE_FROM_ACRES, WIDE_PRICE_CUT, WIDE_SLOWER } from './constants.js';
import { landPrice } from './lots.js';
import { townPrice, priceLot } from './simbase.js';
import { roadKey, surfacePrice, upgradeBill, upgradeRoad } from './roads.js';

export const isWide = (l) => l.acres > WIDE_FROM_ACRES;
/** What the buyer of a wide lot looks for: [{ key, what, met }]. Empty for an ordinary lot. */
export function wishes(sim, l) {
  if (!isWide(l)) return [];
  const t = sim?.town, s = t?.services || {};
  return [
    { key: 'road', what: 'Sidewalks', met: t?.roads[roadKey(l)]?.surface === 'walks' },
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
/** Work out every suggested price again: a bigger town, a better road and met wishes make lots worth more.
 *  `plan`: what roads that are not built yet will be made of. */
export function repriceLots(sim, lots = sim.lots, plan = undefined) {
  const times = townPrice(sim);
  for (const l of lots) priceLot(l, times, widePrice(sim, l) * surfacePrice(sim, l, plan));
}

/** Sidewalks along a wide lot: { key, ft, cost }, or null when they are there already or no road is built yet. */
export function sidewalks(sim, l) {
  const key = roadKey(l);
  if (!isWide(l) || !sim?.town?.roads[key]) return null;
  const b = upgradeBill(sim, [key], 'walks');
  return b.ft ? { key, ft: b.ft, cost: b.cost } : null;
}
/** Every stretch with a wide lot on it that has no sidewalks yet. */
export function noSidewalks(sim) {
  const out = new Map();
  for (const l of sim.lots) if (l.active) { const r = sidewalks(sim, l); if (r) out.set(r.key, r); }
  return [...out.values()];
}
/** A better surface, with every lot along it priced again. Returns the stretches done, or null. */
export function improveRoads(sim, keys, to) {
  const done = upgradeRoad(sim, keys, to);
  if (done) repriceLots(sim);
  return done;
}
