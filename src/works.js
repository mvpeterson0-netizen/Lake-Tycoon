// How far along everything under construction is, for the map. No screen code. The rules decide when a thing is finished (sim.js,
// marina.js, town.js); a finished road can be used at once, so its crew is only there to be seen.
import { MARINA, RESTAURANT, LAKE_FILL_MONTHS } from './constants.js';
import { DAYS_PER_MONTH, clamp } from './simbase.js';
import { expanding } from './town.js';

export const ROAD_DAYS = 26;      // a road crew at work
export const FIRST_DAM_DAYS = 45; // the first dam and the lake behind it, from the day the land is bought
const GROW_DAM_MONTHS = 3;        // a new dam downstream stands before the water reaches its top

/** The beach, the ramp and the like. */
export const ADDED_DAYS = 24;
export const addedShare = (sim, from) => (from == null ? 1 : clamp((sim.day - from) / ADDED_DAYS, 0, 1));
const monthPart = (sim) => (sim.day % DAYS_PER_MONTH) / DAYS_PER_MONTH;
/** Months of work left counted down at month ends, as a share done that also moves between them. */
export const siteShare = (sim, left, rest = false) => { const all = rest ? RESTAURANT.months : MARINA.months; return clamp((all - left + monthPart(sim)) / all, 0, 1); };
/** `laid` is missing on roads from before crews were shown: those are finished. */
export const roadShare = (sim, r) => (!sim || r.laid == null ? 1 : clamp((sim.day - r.laid) / ROAD_DAYS, 0, 1));
/** The dam that is there from the start. */
export const firstDamShare = (sim) => (!sim?.town || sim.town.expansions.length ? 1 : clamp(0.12 + (0.88 * sim.day) / FIRST_DAM_DAYS, 0, 1));
/** The new dam of a bigger lake. */
export const newDamShare = (sim) => { const e = sim && expanding(sim); return e ? clamp((LAKE_FILL_MONTHS - e.fillLeft + monthPart(sim)) / GROW_DAM_MONTHS, 0.06, 1) : 1; };
/** How full the lake looks: it fills behind the first dam, and lies nearly empty after a dam failure until the repair is done. */
export function waterShare(sim) {
  const d = sim?.town?.dam;
  if (!d) return 1;
  if (d.drainLeft > 0) { const left = d.drainLeft - monthPart(sim); return left > 1.5 ? 0.1 : clamp(1 - (0.9 * left) / 1.5, 0.1, 1); }
  return sim.town.expansions.length ? 1 : clamp(0.3 + (0.7 * sim.day) / FIRST_DAM_DAYS, 0, 1);
}
