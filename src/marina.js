// The marina and the lakeside restaurant: what they cost, who rents a slip, what they earn, and what they do to crowding, mood and home
// values. No screen code; every number is in constants.js (MARINA, RESTAURANT). State, all plain data that is saved with the game:
//   sim.town.marina = { piers: [{ lot, slips, build }], visitors, rent, a, b, v, cost, open }   null until one is started
//     build: months of work left on that pier. a, b, v: slips rented by A homes, B homes and visitors. rent: 1 is the fair rate.
//   sim.town.rest   = { lot, mode: 'own' | 'lease', build, done, open, repute, loss, empty, last }
//   lot.held: kept off the market by the player.  lot.site: 'marina' | 'rest', the lot is built on and out of the lot business.
import { MARINA, RESTAURANT, MARINA_STORY, MARINA_GRANT } from './constants.js';
import { clamp, occupied, population, spend, earn } from './simbase.js';
import { sway } from './story.js';

const M = MARINA, R = RESTAURANT;
const isB = (l) => l.row === 'B';
/** Slips finished and usable today. */
export const slipsOpen = (m) => (m ? m.piers.reduce((a, p) => a + (p.build > 0 ? p.slips - (p.adding || p.slips) : p.slips), 0) : 0);
export const slipsPlanned = (m) => (m ? m.piers.reduce((a, p) => a + p.slips, 0) : 0);
export const slipsRented = (m) => (m ? m.a + m.b + m.v : 0);

// ---------- what other rules read ----------
/** Boats these slips put on the lake at a busy time, on top of the homes' own. */
export const marinaBoats = (sim) => { const m = sim.town?.marina; return m ? m.b * M.residentBoats + m.v * M.visitorBoats : 0; };
/** Mood per row: { A: [[key, value]], B: [...] }, the same for every household of that row. */
export function marinaMood(sim) {
  const out = { A: [], B: [] }, m = sim.town?.marina, r = sim.town?.rest;
  const add = (row, key, v) => { if (v) out[row].push([key, v]); };
  if (m?.open) {
    const want = occupied(sim).filter(isB).length * M.wantB, slips = Math.max(1, slipsPlanned(m));
    add('A', 'marina', M.moodA);
    add('B', 'marina', M.moodB * clamp(m.b / Math.max(1, want), 0, 1));
    for (const row of ['A', 'B']) add(row, 'visitors', M.visitorMood[row] * clamp(m.v / slips, 0, 1));
  }
  if (r?.done) for (const row of ['A', 'B']) add(row, 'restaurant', r.open ? R.mood : R.emptyMood);
  return out;
}
/** B homes are worth more, and grow faster, once they can keep a boat on the lake. */
export const marinaValue = (sim, l) => (isB(l) && sim.town?.marina?.open ? 1 + M.valueB : 1);
export const growFactor = (sim, l) => (isB(l) && sim.town?.marina?.open ? M.growB : 1);

// ---------- lots ----------
/** Keep a lot off the market, or put it back on. */
export function holdLot(sim, id, on) {
  const l = sim.lots[id];
  if (!l || !l.active || l.sold) return false;
  l.held = !!on;
  if (on) sim.offers = sim.offers.filter((o) => !o.lots.includes(id));
  return true;
}
const free = (sim, id) => { const l = sim.lots[id]; return !!l && l.active && !l.sold && !isB(l) && l.roadOk; };
function take(sim, id, site) {
  const l = sim.lots[id];
  Object.assign(l, { site, active: false, held: false });
  sim.offers = sim.offers.filter((o) => !o.lots.includes(id));
}
const can = (sim, cost) => !!sim.town && !sim.over && sim.cash >= cost;

// ---------- building ----------
export const marinaUnlocked = (sim) => !!sim.town && (sim.town.peakPop >= M.opens || !!sim.town.marina);
export const restUnlocked = (sim) => !!sim.town && (sim.town.peakPop >= R.opens || !!sim.town.rest);
/** The first piers also pay for the building, the ramp and the parking. */
export const marinaCost = (sim, slips) => (sim.town.marina ? M.pierBase : M.base) + M.perSlip * slips;
/** Start the marina, or add piers to it: [{ lot, slips }], one lakefront lot each. */
export function buildPiers(sim, list, visitors = false) {
  const slips = list.reduce((a, p) => a + p.slips, 0);
  if (!list.length || !marinaUnlocked(sim) || !list.every((p) => p.slips > 0 && p.slips <= M.perPier && free(sim, p.lot))) return false;
  const cost = marinaCost(sim, slips);
  if (!can(sim, cost) || slipsPlanned(sim.town.marina) + slips > M.maxSlips) return false;
  spend(sim, 'buildings', cost);
  sim.town.marina ??= { piers: [], visitors, rent: 1, a: 0, b: 0, v: 0, cost, open: false };
  for (const p of list) { take(sim, p.lot, 'marina'); sim.town.marina.piers.push({ lot: p.lot, slips: p.slips, build: M.months }); }
  return true;
}
/** Make a short pier longer. The slips already there stay in use. */
export function lengthenPier(sim, lot, slips) {
  const p = sim.town?.marina?.piers.find((x) => x.lot === lot), more = p ? slips - p.slips : 0, cost = more * M.perSlip;
  if (!(more > 0) || p.build > 0 || slips > M.perPier || slipsPlanned(sim.town.marina) + more > M.maxSlips || !can(sim, cost)) return false;
  spend(sim, 'buildings', cost);
  Object.assign(p, { slips, adding: more, build: M.months });
  return true;
}
export function setVisitors(sim, on) { const m = sim.town?.marina; if (m) m.visitors = !!on; return !!m; }
export function setSlipRent(sim, v) { const m = sim.town?.marina; if (m && M.rents.includes(v)) m.rent = v; return !!m; }

/** What people would spend there in a month, and what one restaurant can serve of it. Both with an average reputation. */
const restWanted = (sim) => (population(sim) * R.perPerson + slipsRented(sim.town.marina) * R.perSlip + R.passing) * (1 + (clamp((sim.town.story?.buzz || 0) / 10, -1, 1)) * R.buzz);
export const restSales = (sim) => Math.min(R.full, restWanted(sim));
export const restProfit = (sim, repute = 1) => Math.min(R.full, restWanted(sim) * repute) * R.margin - R.fixed;
/** Someone will run it only when it would pay them after the rent. */
export const operatorWants = (sim) => restProfit(sim) - R.lease > 0;
/** People needed before it pays, with the boats there are now. */
export function restBreakEven(sim, lease = false) {
  const pop = population(sim), none = restWanted({ ...sim, lots: [] }), each = (restWanted(sim) - none) / Math.max(1, pop) || R.perPerson;
  return Math.max(0, Math.ceil(((R.fixed + (lease ? R.lease : 0)) / R.margin - none) / each));
}
export function openRestaurant(sim, lot, mode) {
  const cost = mode === 'own' ? R.cost : 0;
  if (!restUnlocked(sim) || sim.town.rest || !free(sim, lot) || !can(sim, cost) || (mode === 'lease' && !operatorWants(sim))) return false;
  if (cost) spend(sim, 'buildings', cost);
  take(sim, lot, 'rest');
  sim.town.rest = { lot, mode, build: R.months, done: false, open: false, repute: R.startRepute, loss: 0, empty: 0, last: 0 };
  return true;
}
/** Stop running it yourself and look for someone who will. */
export function leaseRestaurant(sim) {
  const r = sim.town?.rest;
  if (!r?.done || r.mode === 'lease') return false;
  Object.assign(r, { mode: 'lease', loss: 0, empty: 0, last: 0, open: operatorWants(sim) });
  return true;
}
/** A bigger lake took these lots: what stood there is gone. */
export function loseBuildings(sim, ids) {
  const t = sim.town;
  if (t.marina) { t.marina.piers = t.marina.piers.filter((p) => !ids.includes(p.lot)); if (!t.marina.piers.length) t.marina = null; }
  if (t.rest && ids.includes(t.rest.lot)) t.rest = null;
}

// ---------- the month ----------
/** Slips wanted at today's rent: { b, a, v }. */
export function slipDemand(sim, crowd) {
  const { marina: m, acres, water } = sim.town, occ = occupied(sim), k = m.rent ** -M.rentSensitivity, nb = occ.filter(isB).length, s = sim.town.story;
  const name = 1 + ((s?.fish || 0) * M.visitorsLike.fish + (s?.buzz || 0) * M.visitorsLike.buzz) / 10;
  return {
    b: nb * M.wantB * k, a: (occ.length - nb) * M.wantA * k,
    v: m.visitors ? acres * M.visitorsPerAcre * k * Math.max(0.2, name) * (1 - M.crowdPutsOff * crowd) * clamp(water / 70, 0.2, 1.2) : 0,
  };
}
/** Renters come and go a little every month. Residents are served first, then visitors. */
export function fillSlips(sim, crowd) {
  const m = sim.town.marina, want = slipDemand(sim, crowd);
  let left = slipsOpen(m);
  for (const k of ['b', 'a', 'v']) { m[k] = Math.min(left, m[k] + (Math.min(left, want[k]) - m[k]) * M.fillShare); left -= m[k]; }
}
/** Rent, fuel and store, and running costs a month: { takings, costs, profit }. */
export function marinaMonth(m, slips = slipsOpen(m)) {
  const takings = slipsRented(m) * (M.rent * m.rent + M.store), costs = M.upkeep + M.upkeepPerSlip * slips;
  return { takings, costs, profit: takings - costs };
}
/** Called by town.js at each month end. `roll` is the town's own dice, used only when there is a restaurant. Returns news. */
export function stepMarina(sim, { crowd, drained, roll }) {
  const t = sim.town, news = [], known = { fish: 0, buzz: 0 };
  if (t.marina) {
    const m = t.marina;
    for (const p of m.piers) if (p.build > 0 && --p.build === 0) { delete p.adding; news.push(m.open ? 'pierOpen' : 'marinaOpen'); m.open = true; }
    if (m.open) {
      if (drained) m.a = m.b = m.v = 0; else fillSlips(sim, crowd);
      const { takings, costs } = marinaMonth(m);
      earn(sim, 'marinaIn', takings); spend(sim, 'marinaOps', costs);
      const busy = t.acres ? clamp(m.v / (t.acres * M.visitorsPerAcre), 0, 1) : 0;
      known.buzz += MARINA_STORY.visitors.buzz * busy; known.fish += MARINA_STORY.visitors.fish * busy;
    }
  }
  const r = t.rest;
  if (r && !r.done) { if (--r.build <= 0) { Object.assign(r, { done: true, open: true, build: 0 }); news.push('restOpen'); } }
  else if (r?.mode === 'own') {
    r.repute = clamp(r.repute + (roll(t) - 0.5) * R.reputeSwing + (1 - r.repute) * R.reputePull, R.reputeMin, R.reputeMax);
    r.last = restProfit(sim, r.repute);
    earn(sim, 'restIn', Math.max(0, r.last)); spend(sim, 'restOut', Math.max(0, -r.last));
  } else if (r?.open) {
    earn(sim, 'restIn', R.lease); r.last = R.lease;
    r.loss = operatorWants(sim) ? 0 : r.loss + 1;
    if (r.loss >= R.quitAfter || roll(t) < R.closeYear / 12) { Object.assign(r, { open: false, empty: 0, loss: 0, last: 0 }); news.push('restClosed'); }
  } else if (r && ++r.empty >= R.letMonths && operatorWants(sim)) { r.open = true; r.last = 0; news.push('restBack'); }
  if (r?.open) known.buzz += MARINA_STORY.restaurant.buzz;
  if (known.buzz || known.fish) sway(sim, known);
  return news;
}
/** The grant's size: a share of what the first piers cost. */
export const marinaGrantTotal = (sim) => (sim.town.marina ? Math.min(MARINA_GRANT.max, sim.town.marina.cost * MARINA_GRANT.share) : MARINA_GRANT.max);
