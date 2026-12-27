// The lakeside restaurant. The player chooses seats, menu, open days and crew; those and the state of the lake move a rating out of 5, the
// rating brings guests, and guests bring sales. No screen code; every number is in RESTAURANT in constants.js.
//   sim.town.rest = { lot, mode: 'own' | 'lease', seats, menu, days, crew, rating, months, build, done, open, loss, empty, last, rent, books }
//     build: months of work left. months: how long it has been open. books: last month's figures, from restBooks. rent: what an operator pays now.
import { RESTAURANT, WATER_NATURAL } from './constants.js';
import { clamp, population, spend, earn } from './simbase.js';
import { mod, crowdNow } from './mood.js';
import { exact, fmt, percent } from './format.js';

const R = RESTAURANT;
const drained = (sim) => sim.town.dam.drainLeft > 0;
export const restUnlocked = (sim) => !!sim.town && (sim.town.peakPop >= R.opens || !!sim.town.rest);
export const restCost = (seats) => seats * R.seatCost;
/** Crew sizes to choose from in a place this big. */
export const crewSizes = (seats) => R.crews.map((n) => Math.round((n * seats) / R.sizes[0]));
export const firstPlan = (seats = R.sizes[0]) => ({ seats, menu: 'family', days: 'weekends', crew: crewSizes(seats)[1] });

/** A month's guests and money for a plan at a rating: { guests: [{ key, n }], wanted, served, price, sales, food, staff, bills, profit, load }.
 *  sales = served x price, and profit = sales - food - staff - bills. `luck` is this month's share of the usual trade. */
export function restBooks(sim, plan, rating = R.startRating, luck = 1) {
  const menu = R.menus[plan.menu], days = R.days[plan.days], t = sim.town, m = t.marina, s = t.story, dry = drained(sim) ? R.drainedTrade : 1;
  const near = (rating / R.startRating) ** R.nearPower, far = (rating / R.startRating) ** menu.farPower;
  const known = 1 + ((s?.buzz || 0) * R.farLikes.buzz + (s?.fish || 0) * R.farLikes.fish) / 10;
  const guests = [
    { key: 'residents', n: population(sim) * R.visits * menu.near * near },
    { key: 'boaters', n: (m ? m.a + m.b + m.v : 0) * R.visitsBoat * menu.near * near },
    { key: 'outside', n: (R.outside + R.outsideAcre * Math.min(t.acres, R.outsideAcresMax)) * menu.far * far * Math.max(0.3, known) },
  ].map((g) => ({ ...g, n: g.n * days.reach * luck * dry }));
  const wanted = guests.reduce((a, g) => a + g.n, 0), shifts = days.days * days.shifts;
  const hands = plan.crew * menu.perWorker * shifts, room = plan.seats * R.turns * shifts, served = Math.min(wanted, room, hands * R.stretch);
  const sales = served * menu.price, food = sales * menu.food, staff = plan.crew * R.shiftPay * shifts, bills = R.bills + R.billsSeat * plan.seats + sales * R.billsShare;
  return { guests, wanted, served, price: menu.price, sales, food, staff, bills, profit: sales - food - staff - bills, load: Math.min(wanted, room) / hands, full: wanted / room };
}
/** The same month as named sums: { sales: [...], costs: [...] }, each [{ what, how, amt }]. */
export function restParts(plan, b) {
  const days = R.days[plan.days], menu = R.menus[plan.menu];
  return {
    sales: [{ what: 'Meals and drinks', how: `${fmt(b.served)} guests × ${exact(b.price)}`, amt: b.sales }],
    costs: [
      { what: 'Food and drink', how: `${percent(menu.food)} of ${exact(b.sales)}`, amt: b.food },
      { what: 'Wages', how: `${plan.crew} people × ${days.days * days.shifts} shifts × ${exact(R.shiftPay)}`, amt: b.staff },
      { what: 'Power, insurance, supplies', how: `${exact(R.bills)} + ${plan.seats} seats × ${exact(R.billsSeat)} + ${percent(R.billsShare)} of sales`, amt: b.bills },
    ],
  };
}
/** Guests a month before it pays for itself. */
export const evenGuests = (plan, b) => Math.ceil((b.staff + R.bills + R.billsSeat * plan.seats) / (b.price * (1 - R.menus[plan.menu].food - R.billsShare)));
/** What the rating is heading for and why: [{ key, value }], counted from R.startRating. */
export function restReasons(sim, plan, books, months = 0) {
  const t = sim.town, out = [];
  const add = (key, value) => { if (Math.abs(value) >= 0.05) out.push({ key, value }); };
  add('service', clamp(R.serviceBest - (books.load - R.easyLoad) * R.serviceSlope, -R.serviceWorst, R.serviceBest));
  add('seats', -clamp(books.full - 1, 0, 1) * R.waitHurts);
  add('water', clamp((t.water - WATER_NATURAL) / 25, -1, 1) * R.waterMoves);
  add('crowd', -crowdNow(sim) * R.crowdMoves);
  add('regulars', clamp(months / R.regularMonths, 0, 1) * R.regulars);
  add('events', mod(sim, 'restName'));
  return out;
}
export const ratingGoal = (reasons, start) => clamp(reasons.reduce((a, r) => a + r.value, start), 1, 5);

/** The most sensible way to run a small place here, which is how somebody renting it would do it. */
export function bestPlan(sim, seats = R.sizes[0], rating = R.startRating) {
  let best = null;
  for (const menu of Object.keys(R.menus)) for (const days of Object.keys(R.days)) for (const crew of crewSizes(seats)) {
    const plan = { seats, menu, days, crew }, books = restBooks(sim, plan, rating);
    if (books.load <= 1.2 && (!best || books.profit > best.books.profit)) best = { plan, books };
  }
  return best;
}
/** An operator's offer: a share of their sales as rent, or 0 when it would not pay them. */
export function operatorRent(sim, seats = sim.town.rest?.seats || R.sizes[0]) {
  const best = bestPlan(sim, seats), rent = best ? best.books.sales * R.rentShare : 0;
  return best && best.books.profit - rent > R.operatorNeeds ? Math.round(rent / 50) * 50 : 0;
}
/** What renting it out would bring today; an empty lot has no building yet, so it needs a town that can pay for one. */
export const operatorWants = (sim) => operatorRent(sim) > 0;

export function openRestaurant(sim, lot, mode, take, plan = firstPlan()) {
  const cost = mode === 'own' ? restCost(plan.seats) : 0;
  if (!restUnlocked(sim) || sim.town.rest || sim.over || sim.cash < cost || (mode === 'lease' && !operatorWants(sim)) || !take(lot)) return false;
  if (cost) spend(sim, 'buildings', cost);
  sim.town.rest = { lot, mode, ...plan, rating: R.startRating, months: 0, build: R.months, done: false, open: false, loss: 0, empty: 0, last: 0, rent: 0, books: null };
  return true;
}
/** Change how it is run: { menu, days or crew }. */
export function runRestaurant(sim, change) {
  const r = sim.town?.rest;
  if (!r || r.mode !== 'own') return false;
  for (const [k, v] of Object.entries(change)) if (k === 'menu' ? R.menus[v] : k === 'days' ? R.days[v] : k === 'crew' && crewSizes(r.seats).includes(v)) r[k] = v;
  return true;
}
/** More tables. The crew grows with it. */
export function moreSeats(sim) {
  const r = sim.town?.rest, next = r && R.sizes.find((n) => n > r.seats), cost = next && restCost(next - r.seats);
  if (!next || !r.done || r.mode !== 'own' || sim.cash < cost) return false;
  spend(sim, 'buildings', cost);
  const i = crewSizes(r.seats).indexOf(r.crew);
  Object.assign(r, { seats: next, crew: crewSizes(next)[Math.max(0, i)] });
  return true;
}
/** Stop running it yourself and look for someone who will, or take it back. */
export function handOver(sim, mode) {
  const r = sim.town?.rest;
  if (!r?.done || r.mode === mode) return false;
  const rent = mode === 'lease' ? operatorRent(sim) : 0;
  Object.assign(r, { mode, loss: 0, empty: 0, last: 0, books: null, rent, open: mode === 'own' || rent > 0 });
  return true;
}
/** Called at each month end. Returns news. `roll` is the town's own dice. */
export function stepRestaurant(sim, roll) {
  const t = sim.town, r = t.rest, news = [];
  if (!r) return news;
  if (!r.done) { if (--r.build <= 0) { Object.assign(r, { done: true, open: true, build: 0, rent: r.mode === 'lease' ? operatorRent(sim) || R.rentLeast : 0 }); news.push('restOpen'); } return news; }
  if (r.mode === 'own') {
    r.books = restBooks(sim, r, r.rating, 1 + (roll(t) - 0.5) * 2 * R.luck);
    r.months++;
    r.last = r.books.profit;
    const parts = restParts(r, r.books);
    earn(sim, 'restIn', r.books.sales, parts.sales); spend(sim, 'restOut', r.books.food + r.books.staff + r.books.bills, parts.costs);
    r.rating += (ratingGoal(restReasons(sim, r, r.books, r.months), R.startRating) - r.rating) * R.ratingPace;
  } else if (r.open) {
    const rent = operatorRent(sim);
    if (rent) r.rent = rent;
    earn(sim, 'restIn', r.rent, 'Restaurant rent', 'paid by whoever runs it'); r.last = r.rent;
    r.loss = rent ? 0 : r.loss + 1;
    if (r.loss >= R.quitAfter || roll(t) < R.closeYear / 12) { Object.assign(r, { open: false, empty: 0, loss: 0, last: 0, rent: 0 }); news.push('restClosed'); }
  } else if (++r.empty >= R.letMonths && operatorWants(sim)) { Object.assign(r, { open: true, last: 0, rent: operatorRent(sim) }); news.push('restBack'); }
  return news;
}
/** A restaurant saved before it had a rating: keep it going the way that suits the town. */
export function upgradeRestaurant(sim) {
  const r = sim.town?.rest;
  if (!r || r.rating) return;
  const plan = bestPlan(sim)?.plan || firstPlan();
  Object.assign(r, { ...plan, rating: clamp(R.startRating * (r.repute || 1), 2, 4), months: 0, rent: r.mode === 'lease' && r.open ? R.rentLeast : 0, books: null });
  delete r.repute;
}
