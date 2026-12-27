// The parts of the town that both the month step (sim.js) and its rules (mood.js, town.js) read. No screen code.
import { HOMES_PER_PLANT, BUILD_VALUE, RESIDENTS, DAYS_PER_YEAR, TOWN_PRICE_PEOPLE, TOWN_PRICE_MAX, PRICE_ROUND, ADD_MONTHS, COST_RISE, SHADE_TREES } from './constants.js';

export const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const monthIndex = (sim) => Math.floor(sim.day / DAYS_PER_MONTH);

export const emptyLedger = () => ({
  lotSales: 0, closings: 0, lotWork: 0, refunds: 0, lotTax: 0, staff: 0, waterFees: 0, powerFees: 0, land: 0, roads: 0, lines: 0, plants: 0, waterOps: 0, powerOps: 0,
  assessments: 0, grants: 0, loanIn: 0, loanPay: 0, loanPayoff: 0, damUpkeep: 0, inspections: 0, damOrders: 0, damRepair: 0,
  crews: 0, choiceIn: 0, choiceOut: 0, repave: 0, services: 0, serviceUpkeep: 0, expansion: 0, buildings: 0, gifts: 0, marinaIn: 0, marinaOps: 0, restIn: 0, restOut: 0,
});
const INCOME = ['lotSales', 'closings', 'waterFees', 'powerFees', 'assessments', 'grants', 'loanIn', 'choiceIn', 'marinaIn', 'restIn'];
export const ledgerIncome = (L) => INCOME.reduce((a, k) => a + (L[k] || 0), 0);
export const ledgerSpent = (L) => Object.keys(L).reduce((a, k) => a + (INCOME.includes(k) ? 0 : L[k] || 0), 0);
/** Fees less everything it takes to keep the town running: no lot sales, grants, one-off charges or new building. */
export const operating = (L) => L.waterFees + L.powerFees - L.waterOps - L.powerOps - L.damUpkeep - L.inspections - L.damOrders -
  L.crews + L.choiceIn - L.choiceOut - L.repave - L.serviceUpkeep - L.loanPay - (L.lotTax || 0) - (L.staff || 0) - (L.gifts || 0) +
  (L.marinaIn || 0) - (L.marinaOps || 0) + (L.restIn || 0) - (L.restOut || 0);

/** What each amount of this month was for, so the player can look behind a total: `what` it was, and `how` it was worked out, in words and
 *  real numbers ('1,250 ft × $90'). `what` can also be a list of parts [{ what, how, amt }] that add up to the amount. Kept with the
 *  month's report: { c: category, a: amount, w: what, h: how }. */
export function note(sim, cat, amt, what, how) {
  if (Array.isArray(what)) { for (const p of what) note(sim, cat, p.amt, p.what, p.how); return; }
  if (amt) (sim.log ??= []).push({ c: cat, a: amt, ...(what ? { w: what } : {}), ...(how ? { h: how } : {}) });
}
export function spend(sim, cat, amt, what, how) { sim.cash -= amt; sim.ledger[cat] = (sim.ledger[cat] || 0) + amt; note(sim, cat, amt, what, how); }
export function earn(sim, cat, amt, what, how) { sim.cash += amt; sim.ledger[cat] = (sim.ledger[cat] || 0) + amt; note(sim, cat, amt, what, how); }

/** Something happened: for the short news line (sim.events, which anybody may drop) and for this month's report (sim.news, kept until the month ends). */
export function tell(sim, type, more) {
  const e = { type, day: sim.day, ...more };
  sim.events.push(e);
  (sim.news ??= []).push(e);
}

export const capacity = (sim, kind) => sim.plants[kind] * HOMES_PER_PLANT;
export const homes = (sim) => sim.lots.filter((l) => l.active && l.home);
export const occupied = (sim) => sim.lots.filter((l) => l.active && l.home && l.home.occupied);
/** Homes on the water or power, with the ones going up: their connection is reserved. */
export const homesOn = (sim, kind) => sim.lots.filter((l) => l.active && (l.home || l.build) && l[kind]).length;
/** How far along a job is, 0 to 1. `job` = { from, until } in days: `lot.build` for a new home, `lot.home.work` for an addition. */
export const jobShare = (sim, job) => clamp((sim.day - job.from) / Math.max(1, job.until - job.from), 0, 1);
/** Whole months left on a job, at least 1. */
export const jobMonths = (sim, job) => Math.max(1, Math.ceil((job.until - sim.day) / DAYS_PER_MONTH - 1e-6));
/** Hold a job up by some months, or with fewer than none hurry it along. What stands already stays standing: only the rest takes longer. */
export function delayWork(sim, job, months) {
  const done = Math.min(0.95, jobShare(sim, job)), left = Math.max(1, job.until - sim.day) + months * DAYS_PER_MONTH;
  job.until = sim.day + left;
  job.from = job.until - left / (1 - done);
}
/** Start enlarging a home. It stays lived in and grows when the work is done. */
export function startWork(sim, l) {
  if (!l.home || l.home.work) return false;
  l.home.work = { from: sim.day, until: sim.day + ADD_MONTHS * DAYS_PER_MONTH };
  return true;
}
export const over = (sim, kind) => homesOn(sim, kind) > capacity(sim, kind);
/** At capacity: no new home can be connected until the works is extended. */
export const full = (sim, kind) => homesOn(sim, kind) >= capacity(sim, kind);
export const population = (sim) => occupied(sim).reduce((a, l) => a + RESIDENTS[l.home.level - 1], 0);

/** How many times the layout's price a lot is worth in a town this big (needs the town.js rules). */
export const townPrice = (sim) => (sim?.town ? Math.min(TOWN_PRICE_MAX, 1 + population(sim) / TOWN_PRICE_PEOPLE) : 1);
/** How many times the first prices builders charge for roads, lines and lot work in a town this big. */
export const costTimes = (sim) => 1 + (townPrice(sim) - 1) * COST_RISE;
/** Set the suggested price from the layout's own price (`base`), the size of the town, and `share`: what is left when a wide lot's buyer misses something. */
export function priceLot(l, times, share = 1) {
  l.base ??= l.suggested;
  l.suggested = times === 1 && share === 1 ? l.base : Math.max(PRICE_ROUND, Math.round((l.base * times * share) / PRICE_ROUND) * PRICE_ROUND);
}

/** What a home and its lot are worth on an uncrowded lake (see valueNow in mood.js). */
export function homeValue(l, level = l.home?.level || 1) {
  const size = clamp(Math.pow(l.acres / 0.4, 0.4), 0.8, 1.6);
  return l.suggested + BUILD_VALUE[level - 1] * size + (l.extra?.trees ? SHADE_TREES.value : 0);
}

/** The town's own dice, kept in the town so a save carries on with the same ones. */
export function roll(t) { // mulberry32
  t.dice = (t.dice + 0x6D2B79F5) | 0;
  let x = Math.imul(t.dice ^ (t.dice >>> 15), 1 | t.dice);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
