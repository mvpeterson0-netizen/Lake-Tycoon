// The marina: what it costs, who rents a slip, what it earns, and what it and the restaurant (restaurant.js) do to crowding, mood and home
// values. The player sets the rent, who may rent, the dock help and the upkeep; those and the state of the lake move a rating out of 5, and
// the rating decides what people would pay for a slip. No screen code; every number is in MARINA in constants.js. State, plain data saved with the game:
//   sim.town.marina = { piers: [{ lot, slips, build }], visitors, rent, help, care, cond, rating, fuel, hire, a, b, v, cost, open }   null until one is started
//     build: months of work left on that pier. a, b, v: slips rented by A homes, B homes and visitors. rent: one of MARINA.rents.
//     help: which of MARINA.help. care: which of MARINA.care. cond: the piers' condition, 0 to 100. fuel, hire: bought or not.
//   lot.held: kept off the market by the player.  lot.site: 'marina' | 'rest', the lot is built on and out of the lot business.
import { MARINA, RESTAURANT, MARINA_STORY, MARINA_GRANT, WATER_NATURAL } from './constants.js';
import { clamp, occupied, spend, earn } from './simbase.js';
import { exact, count, fmt } from './format.js';
import { sway } from './story.js';
import { mod, crowdNow } from './mood.js';
import { stepRestaurant, upgradeRestaurant, openRestaurant as open, ratingGoal } from './restaurant.js';

const M = MARINA, R = RESTAURANT;
const isB = (l) => l.row === 'B';
/** Slips finished and usable today. */
export const slipsOpen = (m) => (m ? m.piers.reduce((a, p) => a + (p.build > 0 ? p.slips - (p.adding || p.slips) : p.slips), 0) : 0);
export const slipsPlanned = (m) => (m ? m.piers.reduce((a, p) => a + p.slips, 0) : 0);
export const slipsRented = (m) => (m ? m.a + m.b + m.v : 0);
/** How a new marina is run until the player changes it. */
export const newMarina = (visitors, cost = 0) => ({ piers: [], visitors, rent: 1, help: 1, care: 'normal', cond: 100, rating: M.startRating, fuel: false, hire: false, a: 0, b: 0, v: 0, cost, open: false });

// ---------- what other rules read ----------
/** Boats these slips put on the lake at a busy time, on top of the homes' own. */
export const marinaBoats = (sim) => { const m = sim.town?.marina; return m ? m.b * M.residentBoats + m.v * M.visitorBoats + (m.hire && m.open ? M.hireBoats * M.hireOut : 0) : 0; };
/** Mood per row: { A: [[key, value]], B: [...] }, the same for every household of that row. */
export function marinaMood(sim) {
  const out = { A: [], B: [] }, m = sim.town?.marina, r = sim.town?.rest;
  const add = (row, key, v) => { if (v) out[row].push([key, v]); };
  if (m?.open) {
    const want = occupied(sim).filter(isB).length * M.wantB, slips = Math.max(1, slipsPlanned(m));
    const good = m.rating / M.startRating;
    add('A', 'marina', M.moodA * good);
    add('B', 'marina', M.moodB * good * clamp(m.b / Math.max(1, want), 0, 1));
    for (const row of ['A', 'B']) add(row, 'visitors', M.visitorMood[row] * clamp(m.v / slips, 0, 1));
  }
  if (r?.done) for (const row of ['A', 'B']) add(row, 'restaurant', r.open ? R.mood * (r.mode === 'own' ? r.rating / R.startRating : 1) : R.emptyMood);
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
/** The first piers also pay for the building, the ramp and the parking. */
export const marinaCost = (sim, slips) => (sim.town.marina ? M.pierBase : M.base) + M.perSlip * slips;
/** Start the marina, or add piers to it: [{ lot, slips }], one lakefront lot each. */
export function buildPiers(sim, list, visitors = false) {
  const slips = list.reduce((a, p) => a + p.slips, 0);
  if (!list.length || !marinaUnlocked(sim) || !list.every((p) => p.slips > 0 && p.slips <= M.perPier && free(sim, p.lot))) return false;
  const cost = marinaCost(sim, slips);
  if (!can(sim, cost) || slipsPlanned(sim.town.marina) + slips > M.maxSlips) return false;
  spend(sim, 'buildings', cost);
  sim.town.marina ??= newMarina(visitors, cost);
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
/** Change how it is run: { visitors, rent, help or care }. */
export function runMarina(sim, change) {
  const m = sim.town?.marina;
  if (!m) return false;
  for (const [k, v] of Object.entries(change)) if (k === 'visitors' ? typeof v === 'boolean' : k === 'rent' ? M.rents.includes(v) : k === 'help' ? M.help[v] : k === 'care' && M.care[v]) m[k] = v;
  return true;
}
/** A fuel dock ('fuel') or boats to rent out ('hire'). */
export const extraCost = (what) => (what === 'fuel' ? M.fuelCost : M.hireCost);
export function buyExtra(sim, what) {
  const m = sim.town?.marina, cost = extraCost(what);
  if (!m?.open || m[what] || !can(sim, cost)) return false;
  spend(sim, 'buildings', cost);
  m[what] = true;
  return true;
}
/** Put up a restaurant on this lot: 'own' it with a plan, or 'lease' the lot to somebody. */
export const openRestaurant = (sim, lot, mode, plan) => open(sim, lot, mode, (id) => { if (!free(sim, id)) return false; take(sim, id, 'rest'); return true; }, plan);
/** A bigger lake took these lots: what stood there is gone. */
export function loseBuildings(sim, ids) {
  const t = sim.town;
  if (t.marina) { t.marina.piers = t.marina.piers.filter((p) => !ids.includes(p.lot)); if (!t.marina.piers.length) t.marina = null; }
  if (t.rest && ids.includes(t.rest.lot)) t.rest = null;
}

// ---------- the month ----------
/** What people would pay for a slip today, on the same scale as `rent`. */
export const slipWorth = (m) => M.worthBase + M.worthStar * m.rating;
/** What the rating is heading for and why: [{ key, value }], counted from M.startRating. */
export function marinaReasons(sim, m = sim.town.marina, crowd = crowdNow(sim)) {
  const out = [], add = (key, value) => { if (Math.abs(value) >= 0.05) out.push({ key, value }); };
  add('piers', m.cond >= M.careGood ? ((m.cond - M.careGood) / (100 - M.careGood)) * M.careMoves : ((m.cond - M.careGood) / M.careGood) * 2 * M.careMoves);
  add('help', clamp(M.helpBest - (slipsRented(m) / M.help[m.help].slips - M.helpEasy) * M.helpSlope, -M.helpWorst, M.helpBest));
  add('water', clamp((sim.town.water - WATER_NATURAL) / 25, -1, 1) * M.waterMoves);
  add('crowd', -crowd * M.crowdMoves);
  if (m.fuel) add('fuel', M.fuelStars);
  add('events', mod(sim, 'marinaName'));
  return out;
}
/** Slips wanted at today's rent and rating: { b, a, v }. */
export function slipDemand(sim, crowd) {
  const { marina: m, acres, water } = sim.town, occ = occupied(sim), wants = (sensitivity) => clamp((m.rent / slipWorth(m)) ** -sensitivity, 0, 1.4) * clamp((m.rating - M.wreck) / (M.sound - M.wreck), 0, 1), k = wants(M.rentSensitivity), nb = occ.filter(isB).length, s = sim.town.story;
  const name = 1 + ((s?.fish || 0) * M.visitorsLike.fish + (s?.buzz || 0) * M.visitorsLike.buzz) / 10;
  return {
    b: nb * Math.min(0.9, M.wantB * k), a: (occ.length - nb) * M.wantA * k,
    v: m.visitors ? acres * M.visitorsPerAcre * wants(M.visitorSensitivity) * (m.rating / M.startRating) * Math.max(0.2, name) * (1 - M.crowdPutsOff * crowd) * clamp(water / 70, 0.2, 1.2) : 0,
  };
}
/** Renters come and go a little every month. Residents are served first, then visitors. */
export function fillSlips(sim, crowd) {
  const m = sim.town.marina, want = slipDemand(sim, crowd);
  let left = slipsOpen(m);
  for (const k of ['b', 'a', 'v']) { m[k] = Math.min(left, m[k] + (Math.min(left, want[k]) - m[k]) * M.fillShare); left -= m[k]; }
}
/** A month's money: { parts: [{ what, how, amt }] (costs below zero), takings, costs, profit }. The parts add up to the profit. */
export function marinaMonth(sim, m = sim.town.marina, dry = false) {
  const slips = slipsOpen(m), rented = slipsRented(m), front = occupied(sim).filter((l) => !isB(l)).length;
  const fills = rented + front * M.fuelHomes, goes = M.hireDays * (m.rating / M.startRating), care = M.care[m.care].pay;
  const parts = [
    { what: 'Slip rent', how: `${count(rented, 'slip')} × ${exact(M.rent * m.rent)}`, amt: rented * M.rent * m.rent },
    { what: 'Bait, ice and snacks', how: `${count(rented, 'slip')} × ${exact(M.store)}`, amt: rented * M.store },
    { what: 'Fuel dock', how: `${count(fills, 'boat')} × ${exact(M.fuelBoat)} kept`, amt: m.fuel && !dry ? fills * M.fuelBoat : 0 },
    { what: 'Boats rented out', how: `${M.hireBoats} boats × ${fmt(goes, 1)} days × ${exact(M.hirePrice)}, ${Math.round(M.hireKeep * 100)}% kept`, amt: m.hire && !dry ? M.hireBoats * goes * M.hirePrice * M.hireKeep : 0 },
    { what: 'Dock help', how: 'wages', amt: -M.help[m.help].pay },
    { what: 'Pier upkeep', how: `${count(slips, 'slip')} × ${exact(care)}`, amt: -care * slips },
    { what: 'Insurance, power, phone', how: `${exact(M.upkeep)} + ${count(slips, 'slip')} × ${exact(M.upkeepPerSlip)}`, amt: -(M.upkeep + M.upkeepPerSlip * slips) },
  ].filter((p) => p.amt);
  const sum = (sign) => parts.reduce((a, p) => a + Math.max(0, sign * p.amt), 0);
  return { parts, takings: sum(1), costs: sum(-1), profit: sum(1) - sum(-1) };
}
/** The takings, or the costs as plain amounts, the way the ledger keeps them. */
export const inParts = (parts) => parts.filter((p) => p.amt > 0);
export const outParts = (parts) => parts.filter((p) => p.amt < 0).map((p) => ({ ...p, amt: -p.amt }));
/** Called by town.js at each month end. `roll` is the town's own dice, used only when there is a restaurant. Returns news. */
export function stepMarina(sim, { crowd, drained, roll }) {
  const t = sim.town, news = [], known = { fish: 0, buzz: 0 };
  if (t.marina) {
    const m = t.marina;
    for (const p of m.piers) if (p.build > 0 && --p.build === 0) { delete p.adding; news.push(m.open ? 'pierOpen' : 'marinaOpen'); m.open = true; }
    if (m.open) {
      if (drained) m.a = m.b = m.v = 0; else fillSlips(sim, crowd);
      const { parts, takings, costs } = marinaMonth(sim, m, drained);
      earn(sim, 'marinaIn', takings, inParts(parts)); spend(sim, 'marinaOps', costs, outParts(parts));
      m.cond += (M.care[m.care].to - m.cond) * M.carePace;
      m.rating += (ratingGoal(marinaReasons(sim, m, crowd), M.startRating) - m.rating) * M.ratingPace;
      const busy = t.acres ? clamp(m.v / (t.acres * M.visitorsPerAcre), 0, 1) : 0;
      known.buzz += MARINA_STORY.visitors.buzz * busy; known.fish += MARINA_STORY.visitors.fish * busy;
    }
  }
  news.push(...stepRestaurant(sim, roll));
  if (t.rest?.open) known.buzz += MARINA_STORY.restaurant.buzz;
  if (known.buzz || known.fish) sway(sim, known);
  return news;
}
/** Give a marina or restaurant saved by an older version what it lacks. */
export function upgradeShore(sim) {
  const m = sim.town?.marina;
  if (m && !m.rating) {
    sim.town.marina = { ...newMarina(m.visitors, m.cost), ...m, cond: 85, rent: M.rents.reduce((a, v) => (Math.abs(v - m.rent) < Math.abs(a - m.rent) ? v : a)) };
  }
  upgradeRestaurant(sim);
}
/** The grant's size: a share of what the first piers cost. */
export const marinaGrantTotal = (sim) => (sim.town.marina ? Math.min(MARINA_GRANT.max, sim.town.marina.cost * MARINA_GRANT.share) : MARINA_GRANT.max);
