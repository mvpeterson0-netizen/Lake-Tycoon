// Time, money and people for the lake town, with no screen code so many years can run quickly in node.
// The sim works on lot objects (the same ones the plan screens use) and reads/writes these fields:
//   in:  active, suggested (price from the layout), price (asking price, set by the player), acres, roadOk, water, power
//   out: sold, soldFor, build (a home going up: { from, until, level } in days, no `home` yet), home (with `work` while it is enlarged), listedMonths; `suggested` rises with the town from `base`, the layout's own price
// Every number comes from constants.js (placeholders).
import {
  PLANT_COST, PLANT_UPKEEP_PER_MONTH, LINE_UPKEEP_PER_FT_MONTH, HOME_COST_PER_MONTH, FAIR_RATE_TOTAL,
  DEFAULT_RATES, MAX_RATE, BASE_SALE_RATE, PRICE_SENSITIVITY, BUILD_CHANCE, BUILD_MONTHS, GROW_CHANCE, RESIDENTS,
  OFFER_SINGLE_FACTOR, OFFER_BULK_FACTOR, OFFER_MONTHS, MOVE_IN_SAT, LEAVE_SAT, GROW_SAT, LEAVE_MONTHS, BANKRUPT_MONTHS,
} from './constants.js';
import {
  DAYS_PER_MONTH, clamp, monthIndex, emptyLedger, ledgerIncome, ledgerSpent, operating, spend, capacity, homes, homesOn, full, population, townPrice, priceLot, startWork,
} from './simbase.js';
import { lotName } from './economy.js';
import { growFactor } from './marina.js';
import { moodContext, satisfaction, meanSatisfaction, mod, crowdNow, valueNow } from './mood.js';
import { newTown, townMonth, townRequests, newTaste, drained, demandFor } from './town.js';

export { DAYS_PER_MONTH, monthIndex, emptyLedger, spend, capacity, homesOn, over, full, population, homeValue } from './simbase.js';
export { satisfaction, meanSatisfaction, valueNow } from './mood.js';

function mulberry32(a) {
  const r = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.getState = () => a;
  r.setState = (v) => { a = v | 0; };
  return r;
}
/** The random generator's position, so a saved game carries on with the same dice. */
export const rngState = (sim) => sim.rng.getState();
export const setRngState = (sim, v) => sim.rng.setState(v);

/** Start a town. `lots` are the plan's lot objects; they are given the sim's fields.
 *  `rules` adds the rules in town.js (dam upkeep, incidents, loans, grants...); `damCost` is what the dam and its river spillway cost and `acres`
 *  the size of the lake. */
export function createSim({ cash, lots, seed = 1, rules = false, damCost = 0, acres = 0 }) {
  for (const l of lots) {
    if (l.suggested == null) l.suggested = l.price;
    l.sold = !!l.sold; l.home = l.home || null; l.listedMonths = 0;
    l.roadOk = !!l.roadOk; l.water = !!l.water; l.power = !!l.power;
  }
  return {
    cash, day: 0, lots, rates: { ...DEFAULT_RATES }, plants: { water: 0, power: 0 }, lineFt: { water: 0, power: 0 },
    ledger: emptyLedger(), history: [], report: null, offers: [], nextOffer: 1, rng: mulberry32(seed), negMonths: 0, over: null, events: [],
    ...(rules ? { town: newTown({ damCost, acres, seed }) } : {}),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (m) => `${MONTHS[m % 12]} Y${Math.floor(m / 12) + 1}`;
export const dateLabel = (sim) => monthLabel(monthIndex(sim));

const maxLevel = (l) => (l.acres < 0.3 ? 2 : l.acres < 0.6 ? 3 : 4);

export function buildPlant(sim, kind) {
  const c = PLANT_COST[kind];
  if (sim.over || sim.cash < c) return false;
  spend(sim, 'plants', c);
  sim.plants[kind]++;
  return true;
}
export function setRate(sim, kind, v) { sim.rates[kind] = clamp(v, 0, MAX_RATE); }

/** How attractive the town looks to would-be buyers: happy residents and fair rates. About 0.5..1.6. */
export function appeal(sim) {
  const t = Math.max(sim.rates.water + sim.rates.power, 0.003);
  const rateFactor = clamp(Math.pow(FAIR_RATE_TOTAL / t, 0.6), 0.6, 1.4);
  return (0.6 + (meanSatisfaction(sim) / 100) * 0.8) * rateFactor;
}
/** Chance per month that a lot on the market finds a buyer. */
export function saleRate(sim, l, townAppeal = appeal(sim), crowd = crowdNow(sim)) {
  if (l.sold || !l.active || !l.roadOk || l.held || drained(sim)) return 0;
  const price = clamp(Math.pow(l.price / l.suggested, -PRICE_SENSITIVITY), 0.05, 3);
  const svc = l.water && l.power ? 1 : l.water || l.power ? 0.5 : 0.25;
  return 1 - Math.exp(-BASE_SALE_RATE * price * svc * townAppeal * demandFor(sim, l, crowd));
}

/** Small tasks for the player, worked out from the state (nothing is stored). With the town.js rules on, the most urgent come first. */
export function requests(sim) {
  const out = [];
  const owners = sim.lots.filter((l) => l.active && l.sold && !l.home && !l.build);
  for (const l of owners) {
    if (!l.roadOk) continue;
    if (!l.water) out.push({ kind: 'water', lot: l.id, text: `Lot ${lotName(l)} has no water` });
    else if (!l.power) out.push({ kind: 'power', lot: l.id, text: `Lot ${lotName(l)} has no power` });
  }
  for (const k of ['water', 'power']) {
    const waiting = owners.filter((l) => l.roadOk && l.water && l.power).length;
    if (full(sim, k) && sim.plants[k] && waiting) out.push({ kind: 'capacity', text: `${k === 'water' ? 'Water works' : 'Power link'} full, ${waiting} ${waiting === 1 ? 'owner' : 'owners'} waiting` });
  }
  for (const k of ['water', 'power']) {
    const used = homesOn(sim, k), cap = capacity(sim, k);
    if (cap && !full(sim, k) && used >= cap * 0.8) out.push({ kind: 'nearfull', text: `${k === 'water' ? 'Water works' : 'Power link'} nearly full, ${used} of ${cap} homes` });
  }
  const rp = sim.report;
  if (rp && rp.homes >= 5 && rp.ledger.waterFees + rp.ledger.powerFees < (rp.ledger.waterOps + rp.ledger.powerOps) * 1.1) {
    const cover = Math.round(((rp.ledger.waterFees + rp.ledger.powerFees) / Math.max(1, rp.ledger.waterOps + rp.ledger.powerOps)) * 100);
    out.push({ kind: 'costs', text: `Fees cover ${cover}% of utility running costs` });
  }
  const t = sim.rates.water + sim.rates.power;
  if (t > FAIR_RATE_TOTAL * 1.4 && homes(sim).length) out.push({ kind: 'rates', text: 'Residents say rates are too high' });
  for (const l of homes(sim)) if (l.home.occupied && l.home.unhappy >= 2) out.push({ kind: 'unhappy', lot: l.id, text: `Lot ${lotName(l)} may move out` });
  for (const l of sim.lots) if (l.active && !l.sold && l.roadOk && !l.held && l.listedMonths >= 6 && l.price > l.suggested * 1.25) out.push({ kind: 'price', lot: l.id, text: `Lot ${lotName(l)} priced high, not selling` });
  if (!sim.town) return out;
  const urgency = { unhappy: 75, water: 65, power: 65, capacity: 55, rates: 50, costs: 40, nearfull: 35, price: 20 };
  return [...townRequests(sim), ...out.map((q) => ({ urgency: urgency[q.kind], ...q }))].sort((a, b) => b.urgency - a.urgency);
}

const lotsOnMarket = (sim) => sim.lots.filter((l) => l.active && !l.sold && l.roadOk && !l.held);
/** Occasional offers from buyers: take the money now at a lower price, or keep waiting for the asking price. They expire. */
function makeOffer(sim, m) {
  if (sim.offers.length >= 2 || sim.rng() > 0.3) return;
  const mk = lotsOnMarket(sim).filter((l) => !sim.offers.some((o) => o.lots.includes(l.id)));
  if (!mk.length) return;
  const pick = (n) => mk.slice().sort(() => sim.rng() - 0.5).slice(0, n);
  const bulk = mk.length >= 3 && sim.rng() < 0.4;
  const lots = bulk ? pick(3) : pick(1);
  const factor = bulk ? OFFER_BULK_FACTOR : OFFER_SINGLE_FACTOR;
  const items = lots.map((l) => ({ id: l.id, price: Math.round((l.price * factor) / 100) * 100 }));
  sim.offers.push({ id: sim.nextOffer++, type: bulk ? 'bulk' : 'single', items, total: items.reduce((a, i) => a + i.price, 0), asking: lots.reduce((a, l) => a + l.price, 0), lots: lots.map((l) => l.id), expires: m + OFFER_MONTHS });
}
export function acceptOffer(sim, id) {
  const o = sim.offers.find((x) => x.id === id);
  if (!o || sim.over || drained(sim)) return false;
  const ok = o.items.every((i) => { const l = sim.lots[i.id]; return l && l.active && !l.sold && l.roadOk; });
  sim.offers = sim.offers.filter((x) => x !== o);
  if (!ok) return false;
  for (const i of o.items) { const l = sim.lots[i.id]; l.sold = true; l.soldFor = i.price; sim.cash += i.price; sim.ledger.lotSales += i.price; }
  return true;
}
export function declineOffer(sim, id) { sim.offers = sim.offers.filter((x) => x.id !== id); }

/** One month: sales, building, moving in and out, growth, fees and costs. Returns the report. */
export function monthStep(sim) {
  const m = Math.round(sim.day / DAYS_PER_MONTH) - 1; // the month that just ended
  const r = { month: m, label: monthLabel(m), sold: 0, started: 0, built: 0, movedIn: 0, movedOut: 0, grew: 0, popBefore: population(sim) };
  const rng = sim.rng;

  const townAppeal = appeal(sim), crowd = crowdNow(sim); // the same all through the buyers' turn: no home changes in it
  for (const l of sim.lots) { // buyers
    if (!l.active || l.sold || !l.roadOk || l.held) continue;
    if (rng() < saleRate(sim, l, townAppeal, crowd)) {
      l.sold = true; l.soldFor = l.price; sim.cash += l.price; sim.ledger.lotSales += l.price; r.sold++;
      sim.events.push({ type: 'sold', lot: l.id });
    } else l.listedMonths++;
  }
  sim.offers = sim.offers.filter((o) => o.expires > m && o.lots.every((id) => !sim.lots[id].sold));
  if (!drained(sim)) makeOffer(sim, m);
  for (const l of sim.lots) { // owners build when water and power reach them
    if (l.build && l.active) { // under way: finished once its time is up
      if (sim.day < l.build.until - 1e-6) continue;
      l.home = { level: l.build.level, occupied: true, unhappy: 0, ...(sim.town ? { taste: newTaste(sim) } : {}) };
      l.build = null;
      r.built++; r.movedIn += RESIDENTS[l.home.level - 1];
      continue;
    }
    if (!l.active || !l.sold || l.home || !l.water || !l.power || !l.roadOk) continue;
    if (full(sim, 'water') || full(sim, 'power')) continue; // the works is full: owners wait for more capacity
    if (rng() < BUILD_CHANCE) { l.build = { from: sim.day, until: sim.day + BUILD_MONTHS * DAYS_PER_MONTH, level: 1 }; r.started++; }
  }
  const mood = moodContext(sim);
  for (const l of homes(sim)) { // households come, go and add rooms
    const h = l.home;
    if (h.work && sim.day >= h.work.until - 1e-6) { delete h.work; h.level = Math.min(RESIDENTS.length, h.level + 1); r.grew++; }
    if (sim.town && !h.occupied) h.taste = newTaste(sim); // a different household looks at an empty home each month
    const sat = satisfaction(sim, l, mood);
    if (h.occupied) {
      h.unhappy = sat < LEAVE_SAT ? h.unhappy + 1 : 0;
      if (h.unhappy >= LEAVE_MONTHS) { h.occupied = false; h.unhappy = 0; r.movedOut += RESIDENTS[h.level - 1]; }
      else if (sat >= GROW_SAT && !h.work && h.level < maxLevel(l) && rng() < GROW_CHANCE * growFactor(sim, l)) startWork(sim, l);
    } else if (sat >= MOVE_IN_SAT && rng() < 0.3 * appeal(sim)) { h.occupied = true; r.movedIn += RESIDENTS[h.level - 1]; }
  }
  const occ = homes(sim).filter((l) => l.home.occupied), crowdedNow = crowdNow(sim);
  for (const l of occ) { // fees on property value only, no flat fee per lot
    const v = valueNow(sim, l, crowdedNow);
    if (l.water) sim.ledger.waterFees += (v * sim.rates.water) / 12;
    if (l.power) sim.ledger.powerFees += (v * sim.rates.power) / 12;
  }
  for (const k of ['water', 'power']) {
    sim.ledger[k + 'Ops'] += sim.plants[k] * PLANT_UPKEEP_PER_MONTH[k] + sim.lineFt[k] * LINE_UPKEEP_PER_FT_MONTH[k] +
      occ.filter((l) => l[k]).length * HOME_COST_PER_MONTH[k];
  }
  if (sim.town) { // what the player's answers changed
    const fees = 1 + mod(sim, 'fees');
    sim.ledger.waterFees *= fees; sim.ledger.powerFees *= fees;
    sim.ledger.powerOps *= 1 + mod(sim, 'powerCost');
  }
  const L = sim.ledger;
  sim.cash += L.waterFees + L.powerFees - L.waterOps - L.powerOps; // everything else moved the cash when it happened
  if (sim.town) {
    townMonth(sim, m);
    const times = townPrice(sim);
    for (const l of sim.lots) priceLot(l, times); // a bigger town makes every lot worth more
  }
  const income = ledgerIncome(L), spent = ledgerSpent(L);
  Object.assign(r, { ledger: { ...L }, income, spent, net: income - spent, operating: operating(L), cash: sim.cash, pop: population(sim), homes: homes(sim).length });
  if (sim.events.length > 200) sim.events.splice(0, sim.events.length - 200);
  sim.report = r;
  sim.history.push(r);
  sim.ledger = emptyLedger();
  sim.negMonths = sim.cash < 0 ? sim.negMonths + 1 : 0;
  if (sim.negMonths >= BANKRUPT_MONTHS) sim.over = 'bankrupt';
  return r;
}

/** Move the clock forward; runs every month boundary crossed. Returns the reports made. */
export function advance(sim, days) {
  const made = [];
  if (sim.over) return made;
  let left = days;
  while (left > 0 && !sim.over) {
    const toBoundary = DAYS_PER_MONTH - (sim.day % DAYS_PER_MONTH);
    const step = Math.min(left, toBoundary);
    sim.day += step; left -= step;
    if (left < 1e-9) left = 0; // a rounding crumb must not run the same month end twice
    if (sim.day % DAYS_PER_MONTH < 1e-9 || DAYS_PER_MONTH - (sim.day % DAYS_PER_MONTH) < 1e-9) {
      sim.day = Math.round(sim.day / DAYS_PER_MONTH) * DAYS_PER_MONTH;
      made.push(monthStep(sim));
    }
  }
  return made;
}
