// Money rules for lots and roads, kept free of any screen code so a simulation can run them later.
// Every number comes from constants.js (placeholders).
import { RING_LAND_COST_PER_ACRE, ROAD_COST_PER_FT } from './constants.js';

export const roadCost = (feet) => feet * ROAD_COST_PER_FT;

/** Totals for the lots, road pieces and connecting roads that are still in the plan (pass only active items). */
export function platTotals(lots, segs, links) {
  const acres = lots.reduce((a, l) => a + l.acres, 0);
  const potential = lots.reduce((a, l) => a + l.price, 0);
  const lotRoadFt = segs.reduce((a, s) => a + s.lengthFt, 0);
  const linkFt = links.reduce((a, l) => a + l.newLengthFt, 0);
  return {
    lots: lots.length, acres, landCost: acres * RING_LAND_COST_PER_ACRE, potential,
    avgAcres: lots.length ? acres / lots.length : 0,
    avgPrice: lots.length ? potential / lots.length : 0,
    special: lots.filter((l) => l.kind).length,
    segs: segs.length, links: links.length,
    lotRoadFt, linkFt, roadFt: lotRoadFt + linkFt,
    lotRoadCost: roadCost(lotRoadFt), linkCost: roadCost(linkFt), roadCost: roadCost(lotRoadFt + linkFt),
  };
}

/** What is paid on the day of purchase, and what is left of the grant. */
export function purchase({ grant, damCost, moveCost, landCost }) {
  const total = damCost + moveCost + landCost;
  return { dam: damCost, move: moveCost, land: landCost, total, left: grant - total };
}
