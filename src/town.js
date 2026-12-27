// Rules on top of water, power and residents: the dam's upkeep and failure, road wear, incidents, petitions, buyer demand,
// special assessments, loans, grants paid in parts, and lake expansions. No screen code; every number is in constants.js.
// All of it lives in `sim.town`, plain data that can be saved as it is. A sim without `town` plays by the older rules.
import {
  TASTE_SPREAD, MOOD_FADE, SERVICES, ROAD_WEAR_PER_YEAR, ROAD_WEAR_SPREAD, ROAD_TODO_BELOW, REPAVE_PER_FT,
  PETITION_SHARE, PETITION_MIN_HOMES, PETITION_MONTHS, PETITION_MOOD, PETITION_REST_MONTHS,
  INCIDENTS, INCIDENT_HOMES, INCIDENT_MAX_CHANCE, INCIDENT_MAX_OPEN, CREW_COST_MIN, CREW_COST_MAX,
  LOT_SIZES, DEMAND_MIN, DEMAND_MAX, DEMAND_MONTHS,
  ASSESS_MAX, ASSESS_MOOD_PER_PCT, ASSESS_NEED_FACTOR, ASSESS_REPEAT_FACTOR, ASSESS_REPEAT_MONTHS,
  LOAN_RATE, LOAN_MONTHS, LOAN_MIN, LOAN_VALUE_SHARE, LOAN_LOT_SHARE,
  GRANT_HOMES_SHARE, SETTLEMENT_GRANT, EXPANSION_GRANT_SHARE, EXPANSION_GRANTS, MARINA_GRANT, RANKS, GROW_LOAN_FROM, GROW_LOAN_BILL, GROW_LOAN_LOTS,
  DAM_START_RATING, DAM_INSPECTION_COST, DAM_UPKEEP, DAM_GRADES, DAM_ORDER_SHARE, DAM_FAILURE_SHARE, DAM_DRAINED_MONTHS, LAKE_FILL_MONTHS,
  ASKS_PER_MONTH, FOLLOW_KEEP_MONTHS, CHOICE_MIN_HOMES, CHOICE_MAX_OPEN, CHOICE_MONTHS, CHOICE_MOOD_MIN, CHOICE_MOOD_MAX, BROKEN_PROMISE_MOOD, REPAVE_ASK_SHARE, DECIDED_KEEP, LAKE_RULES, SIDE_FADE,
  WATER_NATURAL, WATER_RECOVERY, WATER_RUNOFF, WATER_WAKES, BOAT_ACRES_GOOD,
  LEAVE_SAT, LEAVE_MONTHS, FAIR_RATE_TOTAL, BANKRUPT_MONTHS, RESIDENTS, BUY_OUT_FACTOR, SNAGS, LOAN_FROM_SALES, ROAD_LOAN_SHARE, BANK_HELP,
} from './constants.js';
import { DAYS_PER_MONTH, clamp, monthIndex, emptyLedger, operating, spend, earn, homes, occupied, population, full, roll, startWork } from './simbase.js';
import { lotName } from './economy.js';
import { COMPLAINTS, complaints, damGrade, roadKey, moodContext, moodParts, mod, acresPerBoat, crowdNow, crowdValue, waterValue, propertyValue, valueNow, BASE_MOOD } from './mood.js';
import { CHOICES, choiceTitle, choiceOptions, answerEffects } from './choices.js';
import { stepMarina, upgradeShore, marinaGrantTotal, loseBuildings, slipsRented, slipsOpen } from './marina.js';
import { damLine, loanLines, billLines } from './flows.js';
import { fmt, exact, percent } from './format.js';
import { addShow } from './shows.js';
import { clearDeal, lotLiking, waitingLots, lotWork, patience, openSnags } from './deals.js';
import { newRules, newSideMood, newSide, swaySide, putRule, ruleLevel, ruleRest, ruleMoney, sideCount, SIDE_IDS } from './rules.js';
import { newStory, scores, sway, fadeStory, storySales, storySpending, storyIncidents, naturalWater, askWeight } from './story.js';

const newDam = (cost) => ({ cost, condition: DAM_START_RATING, rating: DAM_START_RATING, upkeep: 'standard', order: null, drainLeft: 0, failures: 0 });
export function newTown({ damCost = 0, acres = 0, seed = 1 } = {}) {
  return {
    dice: (seed ^ 0x5bd1e995) | 0, // its own dice, so the older rules roll the same numbers with or without these
    nextId: 1, dam: newDam(damCost), services: {}, roads: {}, incidents: [],
    petitions: [], petitionMood: 0, petitionRest: {}, assessMood: 0, lastAssess: null,
    demand: Object.fromEntries(LOT_SIZES.map((s) => [s.id, 1])),
    loans: [], grants: {}, expansions: [], marina: null, rest: null, // the last two: see marina.js
    acres, water: WATER_NATURAL, mods: [], choices: [], choiceRest: {}, choiceMood: 0, sideMood: newSideMood(), rules: newRules(), ruleSet: {}, decided: [], gambles: [], promise: null, story: newStory(seed), places: {}, began: {}, // where the player's additions stand and when work on them began (amenities.js)
    shows: [], // shows: answers that can be seen on the map for a while (shows.js)
    finish: 'standard', permit: 'any', busy: 0, seenOffer: 1, seenId: 1, askedRepave: false,
    peakPop: 0, profits: [], marinaMonths: 0,
  };
}
/** Fill in whatever an older save lacks. `rules` turns these rules on for a save from before they existed. */
export function upgradeSim(sim, { rules = false, damCost = 0, acres = 0 } = {}) {
  sim.ledger = { ...emptyLedger(), ...sim.ledger };
  sim.log ??= [];
  const known = !!sim.town?.story;
  if (!sim.town) {
    delete sim.town;
    if (!rules) return sim;
    sim.town = { ...newTown({ damCost, acres, seed: Math.round(sim.day) + 1 }), peakPop: Math.max(0, ...sim.history.map((r) => r.pop || 0)) };
  } else {
    const d = newTown({ damCost, acres });
    sim.town = { ...d, ...sim.town, dam: { ...d.dam, ...sim.town.dam }, rules: { ...d.rules, ...sim.town.rules }, demand: { ...d.demand, ...sim.town.demand } };
  }
  if (!known) sim.town.story = newStory(sim.town.dice); // a save from before lakes were known for anything
  sim.town.seenOffer = Math.max(sim.town.seenOffer, sim.nextOffer - sim.offers.length);
  for (const l of occupied(sim)) { l.home.taste ??= newTaste(sim); l.home.side ??= newSide(sim, l); }
  upgradeShore(sim);
  return sim;
}

const tell = (sim, type, more) => sim.events.push({ type, day: sim.day, ...more });
const ready = (sim, cost = 0) => !!sim.town && !sim.over && sim.cash >= cost;

/** A household's own taste, with what it makes of its lot when `l` is given. */
export const newTaste = (sim, l) => clamp(Math.round((roll(sim.town) * 2 - 1) * TASTE_SPREAD) + (l ? lotLiking(l) : 0), -TASTE_SPREAD, TASTE_SPREAD);
export const drained = (sim) => !!sim.town && sim.town.dam.drainLeft > 0;

// ---------- what buyers want ----------
export const lotSize = (l) => LOT_SIZES.find((s) => l.acres < s.below).id;
export const demandFor = (sim, l, crowd = crowdNow(sim)) => (sim.town ? sim.town.demand[lotSize(l)] * Math.max(0.1, 1 + mod(sim, 'sales') + storySales(sim, lotSize(l))) * crowdValue(l, crowd) * waterValue(sim) : 1);

// ---------- services ----------
export function buildService(sim, id) {
  const s = SERVICES[id];
  if (!s || !ready(sim, s.cost) || sim.town.services[id]) return false;
  spend(sim, 'services', s.cost, `${s.name} built`);
  sim.town.services[id] = true;
  sim.town.began[id] = sim.day;
  return true;
}

// ---------- roads ----------
/** Tell the town which stretches are built: [{ key, ft }]. Lots look up their own stretch with mood.js roadKey. New ones start perfect. */
export function syncRoads(sim, list) {
  if (!sim.town) return;
  for (const { key, ft } of list) {
    const r = sim.town.roads[key];
    if (r) r.ft = ft; else sim.town.roads[key] = { ft, cond: 100, wear: 1 + (roll(sim.town) * 2 - 1) * ROAD_WEAR_SPREAD };
  }
}
export const repaveCost = (sim, key) => (sim.town?.roads[key]?.ft || 0) * REPAVE_PER_FT;
export function repave(sim, key) {
  const r = sim.town?.roads[key], cost = repaveCost(sim, key);
  if (!r || r.cond >= 100 || !ready(sim, cost)) return false;
  spend(sim, 'repave', cost, 'Road repaved', `${fmt(r.ft)} ft × ${exact(REPAVE_PER_FT)}`);
  r.cond = 100;
  return true;
}
export const wornRoads = (sim) => Object.entries(sim.town?.roads || {}).filter(([, r]) => r.cond < ROAD_TODO_BELOW).map(([key, r]) => ({ key, ...r })).sort((a, b) => a.cond - b.cond);

/** Is enough road worn that the player should be asked about it? */
export function repaveDue(sim) {
  const ft = (list) => list.reduce((a, r) => a + r.ft, 0);
  return ft(wornRoads(sim)) > REPAVE_ASK_SHARE * ft(Object.values(sim.town?.roads || {}));
}

// ---------- incidents ----------
/** Incidents that have happened by now (the next one is drawn a little ahead, so it can land mid-month). */
export const openIncidents = (sim) => (sim.town?.incidents || []).filter((i) => i.day <= sim.day);
export function sendCrew(sim, id) {
  const i = openIncidents(sim).find((x) => x.id === id);
  if (!i || !ready(sim, i.cost)) return false;
  spend(sim, 'crews', i.cost, INCIDENTS[i.type].name, `lot ${lotName(sim.lots[i.lot])}`);
  sim.town.incidents = sim.town.incidents.filter((x) => x !== i);
  return true;
}
function drawIncident(sim) {
  const t = sim.town, hs = occupied(sim);
  const happens = roll(t) < Math.min(INCIDENT_MAX_CHANCE, hs.length / INCIDENT_HOMES) * Math.max(0, 1 + mod(sim, 'incidents') + storyIncidents(sim));
  if (!happens || t.incidents.length >= INCIDENT_MAX_OPEN) return;
  const types = Object.keys(INCIDENTS).filter((k) => k !== 'boat' || !drained(sim));
  let w = roll(t) * types.reduce((a, k) => a + INCIDENTS[k].weight, 0);
  const type = types.find((k) => (w -= INCIDENTS[k].weight) < 0) || types[0];
  const l = hs[Math.floor(roll(t) * hs.length)];
  const near = type === 'boat' ? [l] : hs.filter((x) => (roadKey(l) ? roadKey(x) === roadKey(l) : Math.abs(x.id - l.id) <= 1));
  const cost = Math.round((CREW_COST_MIN + roll(t) * (CREW_COST_MAX - CREW_COST_MIN)) / 50) * 50;
  t.incidents.push({ id: t.nextId++, type, lot: l.id, lots: near.map((x) => x.id), cost, day: sim.day + roll(t) * DAYS_PER_MONTH });
}

// ---------- petitions ----------
const PETITION_CAUSES = ['water', 'power', 'overWater', 'overPower', 'rates', 'road', 'dam']; // things the player can put right
function stepPetitions(sim, m) {
  const t = sim.town;
  t.petitionMood *= MOOD_FADE;
  const shared = occupied(sim).length >= PETITION_MIN_HOMES
    ? complaints(sim).filter((c) => c.share >= PETITION_SHARE && PETITION_CAUSES.includes(c.key)).map((c) => c.key) : [];
  t.petitions = t.petitions.filter((p) => {
    const fixed = !shared.includes(p.cause);
    if (!fixed && m < p.due) return true;
    t.petitionMood += fixed ? PETITION_MOOD : -PETITION_MOOD;
    t.petitionRest[p.cause] = m + PETITION_REST_MONTHS;
    tell(sim, fixed ? 'petitionMet' : 'petitionIgnored', { cause: p.cause });
    return false;
  });
  for (const cause of shared) {
    if (t.petitions.some((p) => p.cause === cause) || m < (t.petitionRest[cause] ?? -1)) continue;
    t.petitions.push({ id: t.nextId++, cause, due: m + PETITION_MONTHS });
    tell(sim, 'petition', { cause });
  }
}

// ---------- special assessments ----------
/** Projects a charge can be raised for, and whether residents can see the need right now. */
export function assessProjects(sim) {
  const t = sim.town;
  const waiting = sim.lots.some((l) => l.active && l.sold && !l.home && l.water && l.power);
  return [
    { id: 'dam', name: 'Dam repair', needed: !!t.dam.order || t.dam.drainLeft > 0 },
    { id: 'roads', name: 'Repaving', needed: wornRoads(sim).length > 0 },
    { id: 'works', name: 'Water and power', needed: waiting && (full(sim, 'water') || full(sim, 'power')) },
    { id: 'lakefront', name: 'Beach and dock', needed: false },
  ];
}
/** What a charge would do, before the player agrees to it: { raised, mood, needed, repeat, leaving }. Null when it is not allowed. */
export function assessPreview(sim, project, share) {
  const p = sim.town && assessProjects(sim).find((x) => x.id === project);
  if (!p || !(share > 0) || share > ASSESS_MAX || !occupied(sim).length) return null;
  const last = sim.town.lastAssess;
  const repeat = last != null && monthIndex(sim) - last < ASSESS_REPEAT_MONTHS;
  const mood = ASSESS_MOOD_PER_PCT * share * 100 * (p.needed ? ASSESS_NEED_FACTOR : 1) * (repeat ? ASSESS_REPEAT_FACTOR : 1);
  // A household goes after LEAVE_MONTHS bad month-ends, so look at the mood left at the last of them.
  const fade = MOOD_FADE ** (LEAVE_MONTHS - 1), ctx = moodContext(sim);
  const later = (l) => moodParts(sim, l, ctx).reduce((a, x) => a + (x.key === 'assess' ? x.value * fade : x.value), BASE_MOOD);
  const leaving = occupied(sim).filter((l) => later(l) + mood * fade < LEAVE_SAT && later(l) >= LEAVE_SAT);
  return { raised: propertyValue(sim) * share, mood, needed: p.needed, repeat, leaving: leaving.reduce((a, l) => a + RESIDENTS[l.home.level - 1], 0) };
}
export function assess(sim, project, share) {
  const p = ready(sim, -Infinity) ? assessPreview(sim, project, share) : null;
  if (!p) return false;
  earn(sim, 'assessments', p.raised, assessProjects(sim).find((x) => x.id === project).name, `${exact(p.raised / share)} of property × ${percent(share)}`);
  sim.town.assessMood += p.mood;
  sim.town.lastAssess = monthIndex(sim);
  tell(sim, 'assessed', { project, raised: p.raised });
  return true;
}

// ---------- loans ----------
export const debt = (sim) => (sim.town?.loans || []).reduce((a, l) => a + l.balance, 0);
/** The most that can be owed in total. Unsold lots count at the suggested price, so a high asking price does not raise it. */
export const loanLimit = (sim) => propertyValue(sim) * LOAN_VALUE_SHARE +
  sim.lots.reduce((a, l) => a + (l.active && (!l.sold || l.deal) ? l.suggested : 0), 0) * LOAN_LOT_SHARE;
export const loanRoom = (sim) => (sim.town ? Math.max(0, loanLimit(sim) - debt(sim)) : 0);
/** What a loan costs, for the player to see before signing. */
const paymentFor = (amount, months) => (amount * LOAN_RATE) / 12 / (1 - (1 + LOAN_RATE / 12) ** -months);
export function loanTerms(amount) {
  const payment = paymentFor(amount, LOAN_MONTHS);
  return { payment, months: LOAN_MONTHS, interest: payment * LOAN_MONTHS - amount };
}
/** What the bank lends towards a bigger lake that costs `bill`, whose new lots should sell for `value`. Never less than an ordinary loan.
 *  Everything already owed counts against it. */
export function growLoanRoom(sim, bill, value) {
  const room = loanRoom(sim);
  if (!sim.town || population(sim) < GROW_LOAN_FROM) return room;
  return Math.max(room, Math.min(bill * GROW_LOAN_BILL, value * GROW_LOAN_LOTS) - debt(sim));
}
/** `rest`: months without payments; the interest is added to what is owed, and lot sales pay it down (see stepLoans). */
export function borrow(sim, amount, room = loanRoom(sim), rest = 0) {
  if (!ready(sim, -Infinity) || !(amount >= LOAN_MIN) || amount > room) return false;
  sim.town.loans.push({ id: sim.town.nextId++, amount, balance: amount, payment: loanTerms(amount).payment, left: LOAN_MONTHS, rest });
  earn(sim, 'loanIn', amount, 'New loan', `${percent(LOAN_RATE)} over ${LOAN_MONTHS / 12} years`);
  return true;
}
/** Pay a loan off early, in full or in part. The monthly payment stays the same, so a part payment ends the loan sooner. */
export function repayLoan(sim, id, amount = Infinity) {
  const l = sim.town?.loans.find((x) => x.id === id);
  const pay = l && Math.min(amount, l.balance);
  if (!(pay > 0) || !ready(sim, pay)) return false;
  spend(sim, 'loanPayoff', pay, 'Loan paid off early');
  l.balance -= pay;
  sim.town.loans = sim.town.loans.filter((x) => x.balance > 0.005);
  return true;
}
/** What the bank lends for a road when the lots it opens should sell for `value`: the ordinary room, or more on those lots alone. */
export const roadLoanRoom = (sim, value) => (sim.town ? Math.max(loanRoom(sim), value * ROAD_LOAN_SHARE) : 0);
/** Out of cash: the bank asks for no payments for a while and lends enough to stand on, once in some years. { amount } or null. */
export function bankHelp(sim) {
  const t = sim.town;
  if (!t || sim.over || sim.cash >= 0 || (t.helped != null && monthIndex(sim) - t.helped < BANK_HELP.every)) return null;
  return { amount: Math.ceil((BANK_HELP.cushion - sim.cash) / 1000) * 1000 };
}
export function takeBankHelp(sim) {
  const h = bankHelp(sim);
  if (!h || !borrow(sim, h.amount, h.amount, BANK_HELP.rest)) return false;
  for (const l of sim.town.loans) l.rest = Math.max(l.rest || 0, BANK_HELP.rest);
  sim.town.helped = monthIndex(sim);
  sim.negMonths = 0;
  return true;
}
function stepLoans(sim) {
  for (const l of sim.town.loans) {
    if (l.rest > 0) { // no payment yet
      l.balance *= 1 + LOAN_RATE / 12;
      l.rest--;
      l.payment = paymentFor(l.balance, l.left ?? LOAN_MONTHS);
      continue;
    }
    const parts = loanLines(l);
    spend(sim, 'loanPay', parts.reduce((a, x) => a + x.amt, 0), parts);
    l.balance -= parts[1].amt;
    l.left = Math.max(1, (l.left ?? LOAN_MONTHS) - 1);
  }
  let share = Math.min(sim.ledger.closings * LOAN_FROM_SALES, sim.cash);
  for (const l of sim.town.loans) { // the oldest loan first
    const pay = Math.min(share, l.balance);
    if (!(pay > 1)) break;
    spend(sim, 'loanPayoff', pay, 'Loan paid down from lot sales', `${percent(LOAN_FROM_SALES, 0)} of what buyers paid at closing`);
    share -= pay; l.balance -= pay;
    l.payment = paymentFor(l.balance, l.left ?? LOAN_MONTHS);
  }
  sim.town.loans = sim.town.loans.filter((x) => x.balance > 0.005);
}

// ---------- the dam ----------
export function setDamUpkeep(sim, level) {
  if (!sim.town || !DAM_UPKEEP[level]) return false;
  sim.town.dam.upkeep = level;
  return true;
}
export function payDamOrder(sim) {
  const d = sim.town?.dam;
  if (!d?.order || !ready(sim, d.order.cost)) return false;
  spend(sim, 'damOrders', d.order.cost, 'Dam repair', `${exact(d.cost)} dam × ${percent(DAM_ORDER_SHARE)}`);
  Object.assign(d, { order: null, condition: DAM_START_RATING, rating: DAM_START_RATING });
  return true;
}
/** A failure: the repair bill at once, an empty lake for months, and buyers walk away. */
export function failDam(sim) {
  const d = sim.town.dam;
  const cost = d.cost * DAM_FAILURE_SHARE * Math.max(0, 1 - mod(sim, 'damCover'));
  spend(sim, 'damRepair', cost, 'Rebuilt after it failed', `${exact(d.cost)} dam × ${percent(d.cost ? cost / d.cost : 0, 1)}`);
  Object.assign(d, { order: null, condition: DAM_START_RATING, rating: DAM_START_RATING, drainLeft: DAM_DRAINED_MONTHS, failures: d.failures + 1 });
  sim.offers = [];
  tell(sim, 'damFailed', { cost });
}
function stepDam(sim, m) {
  const d = sim.town.dam, up = DAM_UPKEEP[d.upkeep];
  const due = damLine(d);
  spend(sim, 'damUpkeep', due.amt, due.what, due.how);
  // The real condition moves every month; the player learns it at the yearly inspection.
  d.condition = clamp(Math.round((d.condition + up.rating / 12) * 1e6) / 1e6, 0, 100);
  if ((m + 1) % 12 === 0) {
    spend(sim, 'inspections', DAM_INSPECTION_COST, 'Dam inspection', 'once a year');
    d.rating = Math.round(d.condition);
    if (d.rating < DAM_GRADES[0].from && !d.order) d.order = { cost: d.cost * DAM_ORDER_SHARE, month: m };
    tell(sim, 'inspected', { rating: d.rating, grade: damGrade(d.rating).name });
  }
  if (d.drainLeft > 0) {
    if (--d.drainLeft === 0) tell(sim, 'refilled');
    return;
  }
  const monthly = 1 - (1 - damGrade(d.condition).fail) ** (1 / 12);
  if (roll(sim.town) < monthly) failDam(sim);
}

// ---------- expansions ----------
export const expanding = (sim) => sim.town?.expansions.find((e) => !e.full) || null;
/** What the next expansion's grant pays the day work starts on a dam that costs this much: 0 when there is none, or too few people have lived here yet. */
export function growGrant(sim, damCost) {
  const g = EXPANSION_GRANTS[sim.town?.expansions.length];
  return g && sim.town.peakPop >= g.opens ? Math.min(g.max, damCost * EXPANSION_GRANT_SHARE) : 0;
}
/** Start a taller dam downstream. `acres` is the size of the bigger lake. `landCost` is everything else that is paid that day.
 *  `parts` [{ what, how, amt }] lists the whole bill for the monthly table; it must add up to both.
 *  `held`: worth of an upper dam that stays, so it counts in the upkeep. */
export function startExpansion(sim, { damCost, landCost = 0, acres = 0, held = 0, parts = null }) {
  const grant = growGrant(sim, damCost);
  if (!ready(sim, damCost + landCost - grant) || !(damCost > 0) || expanding(sim) || drained(sim)) return false;
  sim.town.expansions.push({ n: sim.town.expansions.length + 1, damCost, landCost, acres, held, fillLeft: LAKE_FILL_MONTHS, full: false });
  payGrants(sim); // the expansion grant helps pay for the works
  spend(sim, 'expansion', damCost + landCost, parts || [{ what: 'New dam', amt: damCost }, { what: 'Land and other works', amt: landCost }]);
  return true;
}
/** The new shore's lots. They come on the market once the bigger lake is full, until then they are `pending`.
 *  Ids follow on from the lots already there. */
export function addLots(sim, lots) {
  const e = sim.town?.expansions.at(-1);
  if (!e) return false;
  for (const l of lots) {
    Object.assign(l, { id: sim.lots.length, batch: e.n, active: e.full && (l.active ?? true), suggested: l.suggested ?? l.price, price: l.price ?? l.suggested, sold: false, home: null, listedMonths: 0, roadOk: !!l.roadOk, water: !!l.water, power: !!l.power });
    if (!e.full) l.pending = true;
    sim.lots.push(l);
  }
  return true;
}
/** Lots the bigger lake takes: the household moves away and nothing can be built there again. The money is part of the expansion's bill. */
export function takeLots(sim, ids) {
  for (const id of ids) Object.assign(clearDeal(sim.lots[id]), { gone: true, active: false, sold: false, build: null, home: null, site: null });
  loseBuildings(sim, ids);
  forget(sim, ids);
}
/** Nothing that was going on at these lots carries on. */
function forget(sim, ids) {
  const out = new Set(ids), t = sim.town;
  sim.offers = sim.offers.filter((o) => !o.lots.some((id) => out.has(id)));
  t.incidents = t.incidents.filter((i) => !out.has(i.lot)).map((i) => ({ ...i, lots: i.lots.filter((id) => !out.has(id)) }));
  t.choices = t.choices.filter((c) => !c.lots.some((id) => out.has(id)));
}
/** What it costs to buy a sold lot back, with the home on it if there is one. */
export const buyBackCost = (sim, l) => (l.sold ? BUY_OUT_FACTOR * (l.home || l.build ? valueNow(sim, l) : l.deal ? l.deal.paid : l.soldFor || 0) : 0);
/** Buy it back: the household leaves, and the lot is the player's again, off the market. */
export function buyBack(sim, id) {
  const l = sim.lots[id], cost = l && buyBackCost(sim, l);
  if (!l?.active || !l.sold || !ready(sim, cost)) return false;
  spend(sim, 'buildings', cost, `Lot ${lotName(l)} bought back`, `${exact(cost / BUY_OUT_FACTOR)} × ${BUY_OUT_FACTOR}`);
  Object.assign(clearDeal(l), { sold: false, soldFor: null, build: null, home: null, listedMonths: 0, held: true, custom: null, price: l.suggested });
  forget(sim, [id]);
  return true;
}
function stepExpansion(sim) {
  const e = expanding(sim);
  if (!e || drained(sim) || --e.fillLeft > 0) return;
  e.full = true;
  for (const l of sim.lots) if (l.pending) { delete l.pending; l.active = true; }
  if (e.acres) sim.town.acres = e.acres;
  sim.town.dam = { ...newDam(e.damCost + (e.held || 0)), upkeep: sim.town.dam.upkeep, failures: sim.town.dam.failures };
  tell(sim, 'lakeFull', { n: e.n });
}

// ---------- grants ----------
const yearProfit = (t) => (t.profits.length >= 12 ? t.profits.slice(-12).reduce((a, v) => a + v, 0) : null);
function homesGoal(sim, batch) {
  const lots = sim.lots.filter((l) => l.active && l.row !== 'B' && (l.batch || 0) === batch); // B lots are an extra, so adding them never sets a grant back
  const share = lots.length ? lots.filter((l) => l.home).length / lots.length : 0;
  return { done: share >= GRANT_HOMES_SHARE, progress: Math.min(1, share / GRANT_HOMES_SHARE) };
}
const yes = (v) => ({ done: !!v, progress: v ? 1 : 0 });
/** Every grant with its parts (three, or one for an expansion), for the grant cards: { id, name, opens, open, total, paid, parts: [{ goal, amount, paid, done, progress }] }.
 *  Parts are paid in order. An expansion grant's total is its ceiling until that expansion's dam is priced. */
export function grants(sim) {
  const t = sim.town;
  if (!t) return [];
  const profit = yearProfit(t);
  const defs = [{
    id: 'settlement', name: 'Settlement', opens: SETTLEMENT_GRANT.opens, total: SETTLEMENT_GRANT.total, goals: [
      { goal: `${SETTLEMENT_GRANT.opens} people`, done: t.peakPop >= SETTLEMENT_GRANT.opens, progress: Math.min(1, t.peakPop / SETTLEMENT_GRANT.opens) },
      { goal: `Homes on ${GRANT_HOMES_SHARE * 100}% of A lots`, ...homesGoal(sim, 0) },
      { goal: 'A full year of steady profit', done: profit > 0, progress: profit > 0 ? 1 : 0 },
    ],
  }];
  EXPANSION_GRANTS.forEach((g, i) => {
    const e = t.expansions[i];
    defs.push({
      id: `expansion${i + 1}`, name: `Expansion ${i + 1}`, opens: g.opens, total: e ? Math.min(g.max, e.damCost * EXPANSION_GRANT_SHARE) : g.max, goals: [
        { goal: 'Work starts', ...yes(e) },
      ],
    });
  });
  defs.push({
    id: 'marina', name: 'Marina', opens: MARINA_GRANT.opens, total: marinaGrantTotal(sim), goals: [
      { goal: 'Work starts', ...yes(t.marina) },
      { goal: 'Marina open', ...yes(t.marina?.open) },
      { goal: `${MARINA_GRANT.opens}+ people for a full year, in profit`, done: t.marinaMonths >= MARINA_GRANT.months, progress: Math.min(1, t.marinaMonths / MARINA_GRANT.months) },
    ],
  });
  return defs.map(({ goals, ...d }) => {
    const paid = t.grants[d.id] || 0;
    return { ...d, open: t.peakPop >= d.opens, paid, parts: goals.map((g, i) => ({ ...g, amount: d.total / goals.length, paid: i < paid })) };
  });
}
function payGrants(sim) {
  for (const g of grants(sim)) {
    if (!g.open) continue;
    for (let i = g.paid; i < g.parts.length && g.parts[i].done; i++) {
      earn(sim, 'grants', g.parts[i].amount, g.parts[i].goal, `${g.name} grant, part ${i + 1} of ${g.parts.length}`);
      sim.town.grants[g.id] = i + 1;
      tell(sim, 'grant', { id: g.id, part: i + 1, amount: g.parts[i].amount });
    }
  }
}
/** The town's rank by the most people it has had, and the next one up (null at the top). */
export function rank(sim) {
  const pop = sim.town ? sim.town.peakPop : population(sim);
  const i = RANKS.findLastIndex((r) => pop >= r.pop);
  return { ...RANKS[i], next: RANKS[i + 1] || null };
}

// ---------- the lake's water ----------
function stepWater(sim) {
  const t = sim.town;
  if (!t.acres || t.dam.drainLeft > 0) return;
  const load = (occupied(sim).length / t.acres) * WATER_RUNOFF * Math.max(0, 1 + mod(sim, 'runoff')) + WATER_WAKES * crowdNow(sim);
  t.water = clamp(t.water + (naturalWater(sim) - t.water) * WATER_RECOVERY - load, 0, 100);
}

// ---------- choices ----------
const openNow = (sim) => (sim.town?.choices || []).filter((c) => c.day <= sim.day);
/** Questions waiting for an answer: [{ id, type, title, lots, months, why (follow-ups only), options: [{ label, cash, can, gains, costs, odds, effects (all three in one list) }] }]. */
export const openChoices = (sim) => openNow(sim).map((c) => ({
  id: c.id, type: c.type, title: choiceTitle(c), why: CHOICES[c.type].why, lots: c.lots, months: Math.max(1, c.due - monthIndex(sim) + 1),
  options: choiceOptions({ ...c, rules: sim.town.rules }).map((o) => { const e = answerEffects(o, c.names, c.h); return { label: o.label, cash: o.cash || 0, can: !(o.cash < 0) || sim.cash >= -o.cash, ...e, effects: [...e.gains, ...e.costs, ...(e.odds ? [e.odds] : [])] }; }),
}));
function applyEffects(sim, o, lots = [], title = 'Your answer') {
  const t = sim.town;
  if (o.cash > 0) earn(sim, 'choiceIn', o.cash, title, o.label);
  if (o.cash < 0) spend(sim, 'choiceOut', -o.cash, title, o.label);
  if (o.mood) t.choiceMood = clamp(t.choiceMood + o.mood, CHOICE_MOOD_MIN, CHOICE_MOOD_MAX);
  for (const [k, v] of Object.entries(o.sides || {})) swaySide(sim, k, v);
  if (o.rule) putRule(sim, o.rule[0], o.rule[1]);
  if (o.sides || o.mood || o.rule) t.decided = [{ m: monthIndex(sim), what: title, how: o.label || o.say, sides: { ...(o.rule ? ruleLevel(o.rule[0], o.rule[1]).sides : {}), ...o.sides }, mood: o.mood || 0 }, ...t.decided].slice(0, DECIDED_KEEP);
  if (o.water) t.water = clamp(t.water + o.water, 0, 100);
  for (const [key, [value, left]] of Object.entries(o.mods || {})) t.mods.push({ key, value, left });
  (o.taste || []).forEach((v, i) => { const h = sim.lots[lots[i]]?.home; if (h) h.taste = clamp((h.taste || 0) + v, -TASTE_SPREAD, TASTE_SPREAD); });
  if (o.grow && sim.lots[lots[0]]) startWork(sim, sim.lots[lots[0]]);
  if (o.promise) t.promise = { rate: sim.rates.water + sim.rates.power, left: o.promise };
  if (o.known) sway(sim, o.known);
  if (o.next) follow(sim, o.next, lots);
}
/** Line up a follow-up question for some months from now, unless it is already on its way. */
function follow(sim, next, lots) {
  const t = sim.town, [type, chance] = Array.isArray(next) ? next : [next, 1], d = CHOICES[type];
  if (roll(t) >= chance || t.story.queue.some((q) => q.type === type)) return;
  const [a, b] = d.follow;
  t.story.queue.push({ type, at: monthIndex(sim) + a + Math.floor(roll(t) * (b - a + 1)), lots: d.same ? lots : [] });
}
/** Answer a question. False when it is gone or the answer costs more than the cash on hand. */
export function choose(sim, id, index) {
  const c = openNow(sim).find((x) => x.id === id), o = c && choiceOptions(c)[index];
  if (!o || !ready(sim, o.cash < 0 ? -o.cash : -Infinity)) return false;
  settle(sim, c, index);
  return true;
}
function settle(sim, c, index) {
  const t = sim.town, o = choiceOptions(c)[index];
  applyEffects(sim, o, c.lots, choiceTitle(c));
  t.shows = addShow(t.shows, c.type, index, sim.day, c.lots);
  if (o.gamble) t.gambles.push({ type: c.type, lots: c.lots, left: o.gamble.after, won: roll(t) < o.gamble.chance, win: o.gamble.win, lose: o.gamble.lose, text: o.gamble.text });
  t.choices = t.choices.filter((x) => x !== c);
}
function stepChoices(sim, m) {
  const t = sim.town;
  t.choiceMood = Math.abs(t.choiceMood) < 0.05 ? 0 : t.choiceMood * MOOD_FADE;
  for (const k of SIDE_IDS) t.sideMood[k] = Math.abs(t.sideMood[k]) < 0.05 ? 0 : t.sideMood[k] * SIDE_FADE;
  for (const x of ruleMoney(sim)) (x.amt > 0 ? earn : spend)(sim, x.amt > 0 ? 'choiceIn' : 'choiceOut', Math.abs(x.amt), x.what, x.how);
  const income = mod(sim, 'income') + storySpending(sim, occupied(sim).length);
  if (income > 0) earn(sim, 'choiceIn', income, 'From earlier answers', 'each month for now');
  if (income < 0) spend(sim, 'choiceOut', -income, 'From earlier answers', 'each month for now');
  t.mods = t.mods.map((x) => ({ ...x, left: x.left - 1 })).filter((x) => x.left > 0);
  t.gambles = t.gambles.filter((g) => {
    if (--g.left > 0) return true;
    const end = g.won ? g.win : g.lose;
    applyEffects(sim, end, g.lots, g.text);
    tell(sim, 'gamble', { text: g.text, won: g.won, say: end.say, cash: end.cash || 0 });
    return false;
  });
  if (t.promise) {
    if (sim.rates.water + sim.rates.power > t.promise.rate + 1e-9) {
      t.choiceMood = clamp(t.choiceMood + BROKEN_PROMISE_MOOD, CHOICE_MOOD_MIN, CHOICE_MOOD_MAX);
      sway(sim, { trust: -4 });
      t.promise = null;
      tell(sim, 'promiseBroken');
    } else if (--t.promise.left <= 0) t.promise = null;
  }
  for (const c of t.choices.filter((x) => m >= x.due)) { settle(sim, c, choiceOptions(c).length - 1); tell(sim, 'choiceLapsed', { title: choiceTitle(c) }); }
}
const NEEDS = {
  smallHome: (l) => l.home.level < RESIDENTS.length && !l.home.work,
  lakefront: (l) => l.row !== 'B',
};
/** Ask something new when the month has been quiet. Everything else that asked for the player this month counts first, so a big
 *  town with many repairs gets fewer questions and a small finished one still gets some. */
function drawChoices(sim, m) {
  const t = sim.town, hs = occupied(sim), L = sim.ledger;
  const worn = repaveDue(sim), offers = sim.nextOffer - t.seenOffer;
  const other = offers + t.incidents.filter((i) => i.id >= t.seenId).length + t.petitions.filter((p) => p.id >= t.seenId).length +
    (worn && !t.askedRepave ? 1 : 0) + (L.roads > 0 ? 1 : 0) + (L.lines + L.plants > 0 ? 1 : 0);
  t.askedRepave = worn; t.seenOffer = sim.nextOffer; t.seenId = t.nextId;
  t.busy = clamp(t.busy + ASKS_PER_MONTH - other, -2, 2);
  if (hs.length < CHOICE_MIN_HOMES || drained(sim)) return;
  const s = {
    homes: hs.length, pop: population(sim), unsold: sim.lots.filter((l) => l.active && !l.sold && l.roadOk && !l.held).length,
    water: t.acres ? t.water : 100, crowded: acresPerBoat(sim) < BOAT_ACRES_GOOD, damCost: t.dam.cost, promise: t.promise, rules: t.rules, ...scores(sim),
    slips: slipsRented(t.marina), slipsFull: !!t.marina?.open && slipsRented(t.marina) > slipsOpen(t.marina) * 0.95, visitors: t.marina?.v || 0, eats: !!t.rest?.open, dockStars: t.marina?.open ? t.marina.rating : 0, piers: t.marina?.open ? t.marina.cond : 100, foodStars: t.rest?.open && t.rest.mode === 'own' ? t.rest.rating : 0,
  };
  t.story.queue = t.story.queue.filter((q) => m < q.at + FOLLOW_KEEP_MONTHS);
  while (t.busy >= 1 && t.choices.length < CHOICE_MAX_OPEN) {
    const picks = (d) => hs.filter((l) => !d.needs || NEEDS[d.needs](l));
    const fits = ([k, d]) => m >= (t.choiceRest[k] ?? -1) && (!d.when || d.when(s)) && picks(d).length >= (d.lots || 0);
    // What earlier answers led to comes first, then something new.
    const due = t.story.queue.find((q) => m >= q.at && fits([q.type, CHOICES[q.type]]) && q.lots.every((id) => hs.some((l) => l.id === id)));
    let type = due?.type;
    if (due) t.story.queue = t.story.queue.filter((q) => q !== due);
    else {
      const can = Object.entries(CHOICES).filter(([, d]) => !d.follow).filter(fits).map(([k, d]) => [k, askWeight(sim, k, d)]);
      if (!can.length) return;
      let w = roll(t) * can.reduce((a, [, x]) => a + x, 0);
      [type] = can.find(([, x]) => (w -= x) < 0) || can[0];
    }
    const d = CHOICES[type], from = picks(d), lots = due ? [...due.lots] : [];
    while (lots.length < (d.lots || 0)) lots.push(from.splice(Math.floor(roll(t) * from.length), 1)[0].id);
    t.choices.push({ id: t.nextId++, type, lots, names: lots.map((id) => lotName(sim.lots[id])), h: hs.length, dam: t.dam.cost, luck: 0.8 + roll(t) * 0.4, k: scores(sim), stars: t.rest?.rating, day: sim.day + roll(t) * DAYS_PER_MONTH, due: m + CHOICE_MONTHS });
    t.seenId = t.nextId;
    t.choiceRest[type] = m + d.rest;
    t.busy -= 1;
  }
}

// ---------- the month ----------
/** Called by sim.js at each month end, after households have reacted and fees are in. */
export function townMonth(sim, m) {
  const t = sim.town;
  t.assessMood = Math.abs(t.assessMood) < 0.05 ? 0 : t.assessMood * MOOD_FADE;
  for (const r of Object.values(t.roads)) r.cond = Math.max(0, r.cond - (ROAD_WEAR_PER_YEAR * r.wear) / 12);
  for (const k of Object.keys(t.services)) if (SERVICES[k]) spend(sim, 'serviceUpkeep', SERVICES[k].upkeep, `${SERVICES[k].name} upkeep`);
  fadeStory(sim);
  stepChoices(sim, m);
  stepWater(sim);
  stepPetitions(sim, m);
  stepExpansion(sim);
  stepDam(sim, m);
  for (const type of stepMarina(sim, { crowd: crowdNow(sim), drained: drained(sim), roll })) tell(sim, type);
  for (const b of billLines(sim)) spend(sim, b.cat, b.amt, b.what, b.how);
  stepLoans(sim);
  drawIncident(sim);
  drawChoices(sim, m);
  if ((m + 1) % DEMAND_MONTHS === 0) for (const k of Object.keys(t.demand)) t.demand[k] = clamp(1 + (t.demand[k] - 1) * 0.6 + (roll(t) - 0.5) * 0.5, DEMAND_MIN, DEMAND_MAX);
  const pop = population(sim);
  t.peakPop = Math.max(t.peakPop, pop);
  t.profits = [...t.profits, operating(sim.ledger)].slice(-12);
  t.marinaMonths = t.marina?.open && pop >= MARINA_GRANT.opens && yearProfit(t) > 0 ? t.marinaMonths + 1 : 0;
  payGrants(sim);
}

// ---------- to do ----------
/** Ways out of the red that would work right now, for the bankruptcy warning. */
export function waysOut(sim) {
  const out = [];
  if (bankHelp(sim)) out.push('bank');
  if (loanRoom(sim) >= LOAN_MIN) out.push('borrow');
  if (occupied(sim).length) out.push('assess');
  if (occupied(sim).length && sim.rates.water + sim.rates.power < FAIR_RATE_TOTAL * 1.2) out.push('rates');
  if (sim.lots.some((l) => l.active && !l.sold && l.roadOk && !l.held) && !drained(sim)) out.push('prices');
  return out;
}
const WAY_TEXT = { bank: 'ask the bank for help', borrow: 'borrow', assess: 'charge an assessment', rates: 'raise rates', prices: 'cut lot prices' };
/** To-do lines from these rules, each with an `urgency` (higher first). */
export function townRequests(sim) {
  const t = sim.town, out = [], m = monthIndex(sim);
  if (sim.negMonths > 0 && !sim.over) {
    const left = BANKRUPT_MONTHS - sim.negMonths, ways = waysOut(sim);
    out.push({ kind: 'bankrupt', urgency: 100, ways, text: `Out of cash, ${left} ${left === 1 ? 'month' : 'months'} left${ways.length ? `: ${ways.map((w) => WAY_TEXT[w]).join(', ')}` : ''}` });
  }
  for (const i of openIncidents(sim)) {
    const late = sim.day - i.day >= DAYS_PER_MONTH;
    out.push({ kind: 'incident', id: i.id, lot: i.lot, cost: i.cost, urgency: late ? 90 : 70, text: `${INCIDENTS[i.type].name}, lot ${lotName(sim.lots[i.lot])}: send a crew, $${i.cost}` });
  }
  for (const p of t.petitions) {
    const left = Math.max(1, p.due - m + 1);
    out.push({ kind: 'petition', id: p.id, cause: p.cause, urgency: 80, text: `Petition: ${COMPLAINTS[p.cause].toLowerCase()}, ${left} ${left === 1 ? 'month' : 'months'} left` });
  }
  if (t.dam.order) out.push({ kind: 'dam', cost: t.dam.order.cost, urgency: 60, text: `Dam rated ${damGrade(t.dam.rating).name.toLowerCase()}, repair $${Math.round(t.dam.order.cost / 1000)}k` });
  const worn = wornRoads(sim);
  for (const c of openChoices(sim)) out.push({ kind: 'choice', id: c.id, lot: c.lots[0], urgency: 45, text: `${c.title}, ${c.months} ${c.months === 1 ? 'month' : 'months'} to answer` });
  if (repaveDue(sim)) out.push({ kind: 'repave', key: worn[0].key, lot: sim.lots.find((l) => roadKey(l) === worn[0].key)?.id, cost: repaveCost(sim, worn[0].key), urgency: 30, text: `${worn.length} worn road ${worn.length === 1 ? 'stretch' : 'stretches'} to repave` });
  for (const l of openSnags(sim)) { const left = Math.max(1, l.snag.due - m + 1); out.push({ kind: 'snag', lot: l.id, urgency: 72, text: `Lot ${lotName(l)}: ${SNAGS[l.snag.type].title.toLowerCase()}, ${left} ${left === 1 ? 'month' : 'months'} to answer` }); }
  const ready = waitingLots(sim);
  if (ready.length) {
    const cost = ready.reduce((a, l) => a + lotWork(sim, l).total, 0), left = Math.min(...ready.map((l) => patience(sim, l)));
    out.push({ kind: 'lotwork', lot: ready[0].id, count: ready.length, cost, urgency: left <= 2 ? 85 : 68, text: `${ready.length} sold ${ready.length === 1 ? 'lot' : 'lots'} to get ready, $${Math.round(cost / 1000)}k${left <= 2 ? `, a buyer leaves in ${left} ${left === 1 ? 'month' : 'months'}` : ''}` });
  }
  return out;
}
/** Households one bad month or more into leaving. */
export const nearLeaving = (sim) => homes(sim).filter((l) => l.home.occupied && l.home.unhappy > 0).length;

// ---------- lake rules and what residents ask for ----------
const LATER = 2; // month-ends a change is looked at ahead: a household goes after LEAVE_MONTHS bad ones
/** What a change of rule would do, before the player makes it: { change (see effects.js), rest, leaving (homes) }. */
export function rulePreview(sim, rule, level) {
  const t = sim.town, was = { rules: t.rules, ruleSet: t.ruleSet, sideMood: t.sideMood };
  const low = () => { const ctx = moodContext(sim); return new Set(occupied(sim).filter((l) => moodParts(sim, l, ctx).reduce((a, x) => a + (x.key === 'side' ? x.value * SIDE_FADE ** LATER : x.value), BASE_MOOD) < LEAVE_SAT).map((l) => l.id)); };
  const before = low();
  Object.assign(t, { rules: { ...t.rules }, ruleSet: { ...t.ruleSet }, sideMood: { ...t.sideMood } });
  putRule(sim, rule, level);
  const after = low();
  Object.assign(t, was);
  return { rest: ruleRest(sim, rule), leaving: [...after].filter((id) => !before.has(id)).length, on: t.rules[rule] === level };
}
/** Set a lake rule. False while the last change is too fresh. */
export function setRule(sim, rule, level) {
  if (!ready(sim, -Infinity) || !LAKE_RULES[rule] || ruleRest(sim, rule) || !putRule(sim, rule, level)) return false;
  const l = ruleLevel(rule, level);
  sim.town.decided = [{ m: monthIndex(sim), what: LAKE_RULES[rule].name, how: l.name, sides: { ...l.sides }, mood: 0 }, ...sim.town.decided].slice(0, DECIDED_KEEP);
  return true;
}
/** How each side of the town is doing: [{ id, homes, mood (average) }]. */
export function sideMoods(sim) {
  const ctx = moodContext(sim), n = sideCount(sim);
  return SIDE_IDS.map((id) => {
    const ls = occupied(sim).filter((l) => l.home.side === id);
    return { id, homes: n[id], mood: ls.length ? ls.reduce((a, l) => a + clamp(moodParts(sim, l, ctx).reduce((b, p) => b + p.value, BASE_MOOD), 0, 100), 0) / ls.length : null };
  });
}
/** What residents ask for now, most homes first: [{ id, text, homes, against, open }]. `against`: homes that would be worse off for it.
 *  `open`: where the player decides it, { rule } | { service } | { tab }. */
export function wishes(sim) {
  const t = sim.town, occ = occupied(sim), n = sideCount(sim), out = [];
  if (!occ.length) return out;
  const upset = Object.fromEntries(complaints(sim).map((c) => [c.key, c.homes]));
  const add = (id, text, homes, against, open) => { if (homes > 0) out.push({ id, text, homes, against, open }); };
  const strict = (rule) => LAKE_RULES[rule].levels.findIndex((l) => l.id === t.rules[rule]), last = (rule) => strict(rule) === LAKE_RULES[rule].levels.length - 1;
  if (!last('boats')) add('boats', 'Fewer boats', Math.max(upset.crowded || 0, t.rules.boats === 'open' ? n.quiet : 0), n.lively, { rule: 'boats' });
  if (strict('boats') > 1) add('freeboats', 'Looser boat rules', n.lively, n.quiet, { rule: 'boats' });
  if (!last('shore')) add('water', 'Cleaner water', Math.max(upset.lakeWater || 0, t.water < 65 ? n.quiet : 0), n.thrifty, { rule: 'shore' });
  if (t.rules.shore === 'strict') add('lawns', 'Looser lawn rules', n.thrifty, n.quiet, { rule: 'shore' });
  if (t.rules.guests === 'usual') add('passes', 'Visitors who pay', n.thrifty, n.quiet, { rule: 'guests' });
  else add('fewguests', 'Fewer visitors', n.quiet, n.thrifty, { rule: 'guests' });
  add('rates', 'Lower rates', upset.rates || 0, 0, { tab: 'Utilities' });
  add('road', 'Better roads', upset.road || 0, 0, { tab: 'Dam' });
  const lack = (id) => !t.services[id];
  if (lack('beach') || lack('ramp')) { const id = lack('beach') ? 'beach' : 'ramp'; add(id, `A ${SERVICES[id].name.toLowerCase()}`, n.lively, n.quiet, { service: id }); }
  if (lack('trail')) add('trail', 'A trail', n.quiet, n.thrifty, { service: 'trail' });
  return out.sort((a, b) => b.homes - a.homes).slice(0, 4);
}
