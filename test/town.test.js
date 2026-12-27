import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/constants.js';
import { createSim, advance, buildPlant, population, requests, satisfaction, saleRate, setRate } from '../src/sim.js';
import { complaints, moodParts, moodSummary } from '../src/mood.js';
import * as T from '../src/town.js';
import { townPrice } from '../src/simbase.js';
import { pack, apply } from '../src/save.js';
import { startAllWork } from '../src/deals.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const town = ({ n = 20, cash = 500000, damCost = 400000, seed = 3, rules = true, homes = 0 } = {}) => {
  const lots = Array.from({ length: n }, (_, i) => ({ id: i, seg: Math.floor(i / 4), active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true }));
  const sim = createSim({ cash, lots, seed, rules, damCost });
  buildPlant(sim, 'water'); buildPlant(sim, 'power');
  for (let i = 0; i < homes; i++) { lots[i].sold = true; lots[i].home = { level: 1, occupied: true, unhappy: 0, taste: 0 }; }
  if (rules) T.syncRoads(sim, [0, 1, 2, 3, 4].map((s) => ({ key: `s${s}`, ft: 400 })));
  sim.ledger = Object.fromEntries(Object.keys(sim.ledger).map((k) => [k, 0]));
  return sim;
};
const run = (sim, months) => { for (let i = 0; i < months && !sim.over; i++) { startAllWork(sim); advance(sim, 30); } };
const calm = (sim) => { sim.town.incidents = [{ day: 1e9, lots: [] }, { day: 1e9, lots: [] }]; return sim; }; // no new incidents: two are already waiting

test('without the rules nothing new happens and no town state is kept', () => {
  const sim = town({ rules: false });
  run(sim, 60);
  assert.equal('town' in sim, false);
  for (const k of ['damUpkeep', 'crews', 'grants', 'loanPay']) assert.ok(sim.history.every((r) => r.ledger[k] === 0));
});
test('every dollar is in the monthly report', () => {
  const sim = town({ cash: 900000 });
  T.borrow(sim, 50000); T.buildService(sim, 'beach');
  let before = 900000 - 2 * K.PLANT_COST.water; // the plants were bought before the ledger was cleared
  for (let i = 0; i < 120; i++) {
    startAllWork(sim); advance(sim, 30);
    near(sim.report.net, sim.cash - before, 1e-4);
    before = sim.cash;
    for (const q of T.openIncidents(sim)) T.sendCrew(sim, q.id);
    T.payDamOrder(sim);
    for (const w of T.wornRoads(sim)) T.repave(sim, w.key);
    if (i === 70) assert.ok(T.assess(sim, 'dam', 0.01));
  }
});
test('mood is the sum of named reasons, and households differ in taste', () => {
  const sim = town({ homes: 10 });
  assert.equal(satisfaction(sim, sim.lots[0]), 75);
  sim.lots[0].home.taste = -10;
  T.buildService(sim, 'beach');
  assert.equal(satisfaction(sim, sim.lots[0]), 75 - 10 + K.SERVICES.beach.mood);
  assert.deepEqual(moodParts(sim, sim.lots[0]).map((p) => p.key).sort(), ['services', 'taste']);
  assert.ok(moodSummary(sim).some((p) => p.key === 'services' && p.value === K.SERVICES.beach.mood));
  for (const s of Object.values(K.SERVICES)) assert.ok(Object.values(s.sides).some((v) => v > 0) && Object.values(s.sides).some((v) => v < 0), s.name); // nothing built pleases everybody
  const many = town({ n: 20, homes: 0 });
  run(many, 60);
  const tastes = many.lots.filter((l) => l.home).map((l) => l.home.taste);
  assert.ok(new Set(tastes).size > 4 && tastes.every((t) => Math.abs(t) <= K.TASTE_SPREAD));
});
test('high rates drive households out one by one, not all in the same month', () => {
  let left = 0;
  for (const seed of [1, 2, 3, 4, 5]) { // several towns, since one can lose everybody by bad luck
    const sim = calm(town({ cash: 2e6, seed }));
    for (let i = 0; i < 60; i++) { run(sim, 1); sim.town.choices = []; } // rates alone: ignoring five years of questions sours the town as well
    setRate(sim, 'water', 0.0105); setRate(sim, 'power', 0.0125);
    const months = [];
    for (let i = 0; i < 12; i++) { run(sim, 1); if (sim.report.movedOut) months.push(i); }
    assert.ok(months.length > 1);
    if (population(sim) > 0) left++;
  }
  assert.ok(left >= 4);
});
test('a shared complaint becomes a petition: fixing it lifts mood, ignoring it lowers mood', () => {
  for (const fix of [true, false]) {
    const sim = calm(town({ homes: 12 }));
    setRate(sim, 'water', 0.0075); setRate(sim, 'power', 0.0075);
    run(sim, 1);
    assert.equal(complaints(sim)[0].key, 'rates');
    assert.equal(sim.town.petitions[0].cause, 'rates');
    assert.ok(requests(sim).some((q) => q.kind === 'petition'));
    if (fix) { setRate(sim, 'water', 0.005); setRate(sim, 'power', 0.007); run(sim, 1); assert.equal(sim.town.petitionMood, K.PETITION_MOOD); }
    else { run(sim, 2); assert.equal(sim.town.petitions.length, 1); run(sim, 1); assert.equal(sim.town.petitionMood, -K.PETITION_MOOD); }
    assert.equal(sim.town.petitions.length, 0);
    run(sim, 3);
    assert.equal(sim.town.petitions.length, 0); // it rests before the same complaint comes back
  }
});
test('incidents: at most two open, a crew fixes one, and one left open for a month hurts only the homes it touches', () => {
  const sim = town({ homes: 20, cash: 1e6 });
  let made = 0;
  for (let i = 0; i < 240; i++) {
    run(sim, 1);
    assert.ok(sim.town.incidents.length <= K.INCIDENT_MAX_OPEN);
    advance(sim, 0);
    const before = sim.town.incidents.length;
    for (const q of sim.town.incidents.slice()) { q.day = Math.min(q.day, sim.day); assert.ok(q.cost >= K.CREW_COST_MIN && q.cost <= K.CREW_COST_MAX); assert.ok(T.sendCrew(sim, q.id)); made++; }
    if (before) assert.equal(sim.town.incidents.length, 0);
  }
  assert.ok(made > 20 && made < 65, `${made} in 20 years for 20 homes`); // about 40 expected
  const s2 = town({ homes: 12 });
  s2.town.incidents = [{ id: 1, type: 'leak', lot: 0, lots: [0, 1], cost: 500, day: 0 }];
  const base = satisfaction(s2, s2.lots[5]);
  assert.equal(satisfaction(s2, s2.lots[0]), base);
  s2.day = 30;
  assert.equal(satisfaction(s2, s2.lots[0]), base + K.INCIDENT_MOOD);
  assert.equal(satisfaction(s2, s2.lots[5]), base);
  assert.equal(T.sendCrew(s2, 99), false);
});
test('roads wear until repaved', () => {
  const sim = calm(town({ homes: 8, cash: 2e6 }));
  run(sim, 170);
  assert.ok(T.wornRoads(sim).length === 5);
  assert.ok(moodParts(sim, sim.lots[0]).find((p) => p.key === 'road').value < -3);
  const c = sim.cash, cost = T.repaveCost(sim, 's0');
  assert.ok(T.repave(sim, 's0'));
  assert.equal(sim.cash, c - cost);
  assert.equal(moodParts(sim, sim.lots[0]).some((p) => p.key === 'road'), false);
  assert.equal(T.repave(sim, 's0'), false);
});
test('buyer demand moves lot sizes apart and changes sale speed', () => {
  const sim = town();
  const base = saleRate(sim, sim.lots[0]);
  sim.town.demand.standard = 1.3;
  assert.ok(saleRate(sim, sim.lots[0]) > base);
  run(sim, 120);
  for (const v of Object.values(sim.town.demand)) assert.ok(v >= K.DEMAND_MIN && v <= K.DEMAND_MAX);
});
test('assessment: the preview matches what happens; need halves the mood cost and a repeat raises it', () => {
  const sim = calm(town({ homes: 12 }));
  assert.equal(T.assessPreview(sim, 'dam', 0.021), null);
  const plain = T.assessPreview(sim, 'dam', 0.02);
  assert.equal(plain.mood, -30);
  sim.town.dam.order = { cost: 20000 };
  assert.equal(T.assessPreview(sim, 'dam', 0.02).mood, -15);
  const c = sim.cash;
  assert.ok(T.assess(sim, 'dam', 0.02));
  near(sim.cash - c, plain.raised);
  assert.equal(sim.town.assessMood, -15);
  assert.equal(T.assessPreview(sim, 'dam', 0.02).mood, -22.5);
  run(sim, 1);
  near(sim.town.assessMood, -13.5);
});
test('the assessment preview names the people who then leave', () => {
  const sim = calm(town({ homes: 20, cash: 2e6 }));
  sim.lots.forEach((l, i) => { l.home.taste = (i % 21) - 10; });
  const p = T.assessPreview(sim, 'lakefront', 0.02);
  assert.ok(p.leaving > 0);
  T.assess(sim, 'lakefront', 0.02);
  run(sim, 3);
  assert.equal(sim.history.reduce((a, r) => a + r.movedOut, 0), p.leaving);
});
test('loans: capped, paid off in 20 years, and early payoff ends them', () => {
  const sim = calm(town({ cash: 3e6, damCost: 0 }));
  const room = T.loanRoom(sim);
  near(room, 20 * 48000 * K.LOAN_LOT_SHARE);
  sim.lots[0].price = 1e6; // a high asking price does not raise the limit
  assert.equal(T.loanRoom(sim), room);
  assert.equal(T.borrow(sim, room + 1), false);
  assert.equal(T.borrow(sim, 100), false);
  assert.ok(T.borrow(sim, 100000));
  for (const l of sim.lots) l.held = true; // no lot sales, which would pay it down sooner
  near(T.loanTerms(100000).payment, 775.3, 0.01); // standard 20-year payment at 7%
  run(sim, 240);
  assert.equal(sim.town.loans.length, 0);
  near(sim.history.reduce((a, r) => a + r.ledger.loanPay, 0), T.loanTerms(100000).payment * 240, 1);
  assert.equal(sim.report.ledger.loanPay > 0, true);
  T.borrow(sim, 20000);
  const { id } = sim.town.loans[0];
  assert.ok(T.repayLoan(sim, id, 5000));
  near(T.debt(sim), 15000);
  assert.ok(T.repayLoan(sim, id));
  assert.equal(T.debt(sim), 0);
});
test('dam upkeep: standard holds the rating, minimal leads to a repair order, extra raises it to 100', () => {
  const keep = (level) => { const s = calm(town({ cash: 5e6 })); T.setDamUpkeep(s, level); run(s, 36); return s; };
  const std = keep('standard');
  assert.equal(std.town.dam.rating, 80);
  near(std.history.reduce((a, r) => a + r.ledger.damUpkeep, 0), 3 * 0.01 * 400000, 0.01);
  assert.equal(std.history.reduce((a, r) => a + r.ledger.inspections, 0), 6000);
  const min = keep('minimal');
  if (!min.town.dam.failures) {
    assert.equal(min.town.dam.rating, 65);
    near(min.town.dam.order.cost, 20000);
    assert.ok(requests(min).some((q) => q.kind === 'dam'));
    assert.ok(T.payDamOrder(min));
    assert.equal(min.town.dam.rating, 80);
  }
  const ex = keep('extra');
  assert.equal(ex.town.dam.rating, 95);
  run(ex, 24);
  assert.equal(ex.town.dam.rating, 100);
});
test('the rating only changes at the yearly inspection', () => {
  const sim = calm(town());
  T.setDamUpkeep(sim, 'minimal');
  run(sim, 11);
  assert.equal(sim.town.dam.rating, 80);
  run(sim, 1);
  assert.equal(sim.town.dam.rating, 75);
});
test('dam failure: a bill, six months with no sales, then the lake is back', () => {
  const sim = calm(town({ homes: 4 }));
  run(sim, 1);
  const c = sim.cash;
  T.failDam(sim);
  assert.equal(sim.cash, c - 100000);
  assert.equal(sim.over, null);
  const sold = sim.lots.filter((l) => l.sold).length;
  assert.equal(saleRate(sim, sim.lots.find((l) => !l.sold)), 0);
  run(sim, 5);
  assert.ok(T.drained(sim));
  assert.equal(sim.offers.length, 0);
  run(sim, 1);
  assert.equal(T.drained(sim), false);
  assert.equal(sim.lots.filter((l) => l.sold).length, sold);
  assert.ok(saleRate(sim, sim.lots.find((l) => !l.sold)) > 0);
});
test('failure is rare with standard upkeep and common for a neglected dam', () => {
  const failed = (level) => { let n = 0; for (let s = 1; s <= 300; s++) { const x = createSim({ cash: 1e8, lots: [], seed: s, rules: true, damCost: 1000 }); T.setDamUpkeep(x, level); run(x, 240); if (x.town.dam.failures) n++; } return n / 300; };
  assert.ok(failed('standard') < 0.05);
  assert.ok(failed('minimal') > 0.12); // never paying the repair orders
});
test('settlement grant pays in three parts, in order, once each', () => {
  const sim = calm(town({ cash: 3e6, n: 20, damCost: 0 }));
  sim.lots.forEach((l, i) => { if (i < 17) { l.sold = true; l.home = { level: 3, occupied: true, unhappy: 0, taste: 5 }; } else l.roadOk = false; });
  run(sim, 1);
  assert.equal(sim.town.grants.settlement, 1);
  assert.equal(sim.report.ledger.grants, 15000);
  sim.lots[17].sold = true; sim.lots[17].home = { level: 1, occupied: true, unhappy: 0, taste: 0 };
  run(sim, 1);
  assert.equal(sim.town.grants.settlement, 2);
  run(sim, 12);
  assert.equal(sim.town.grants.settlement, 3);
  run(sim, 12);
  assert.equal(sim.history.reduce((a, r) => a + r.ledger.grants, 0), 45000);
});
test('expansion: the first grant helps pay for the works, and the taller dam takes over', () => {
  const sim = calm(town({ cash: 4e6, homes: 20 }));
  sim.town.peakPop = 60;
  assert.equal(T.addLots(sim, [{}]), false);
  assert.ok(T.startExpansion(sim, { damCost: 900000, landCost: 100000 }));
  assert.equal(T.startExpansion(sim, { damCost: 1 }), false); // one at a time
  assert.equal(sim.ledger.expansion, 1e6);
  assert.equal(sim.events.find((e) => e.type === 'grant' && e.id === 'expansion1').amount, 540000);
  assert.equal(sim.town.grants.expansion1, 1);
  assert.equal(T.growGrant(sim, 900000), 0); // the second expansion gets none
  run(sim, K.LAKE_FILL_MONTHS);
  assert.equal(T.expanding(sim), null);
  assert.equal(sim.town.dam.cost, 900000);
  assert.ok(T.addLots(sim, Array.from({ length: 4 }, () => ({ acres: 0.4, suggested: 48000, roadOk: true, water: true, power: true }))));
  assert.deepEqual(sim.lots.slice(-4).map((l) => [l.id, l.batch]), [[20, 1], [21, 1], [22, 1], [23, 1]]);
  const big = T.grants({ ...sim, town: { ...sim.town, expansions: [{ damCost: 9e6, full: false, fillLeft: 6 }] } }).find((g) => g.id === 'expansion1');
  assert.equal(big.total, K.EXPANSION_GRANTS[0].max);
});
test('expansion: too few people means no grant yet, and it is paid once they are there', () => {
  const sim = calm(town({ cash: 2e6, homes: 20 }));
  sim.town.peakPop = 0;
  assert.ok(T.startExpansion(sim, { damCost: 1e6 }));
  assert.equal(sim.ledger.grants, 0);
  run(sim, 1); // 20 homes: more than 40 people
  assert.equal(sim.town.grants.expansion1, 1);
  run(sim, 3);
  assert.equal(sim.history.reduce((a, r) => a + r.ledger.grants, 0) >= 600000, true);
  assert.equal(sim.town.grants.expansion1, 1);
});
test('expansion loan: 80% of the bill, 60% of the new lots, less what is owed, from 50 people', () => {
  const sim = town({ homes: 20 });
  const room = T.growLoanRoom(sim, 4e6, 4e6);
  assert.equal(room, 2.4e6);
  assert.equal(T.growLoanRoom(sim, 1e6, 4e6), 800000);
  assert.equal(T.borrow(sim, 2.4e6), false); // not for anything else
  assert.ok(T.borrow(sim, 2.4e6, room));
  assert.equal(Math.round(T.growLoanRoom(sim, 4e6, 4e6)), 0);
  assert.equal(T.growLoanRoom(town({ homes: 6 }), 4e6, 4e6), T.loanRoom(town({ homes: 6 })));
});
test('lot prices rise with the town and never build on their own rise', () => {
  const sim = calm(town({ homes: 20 })), l = sim.lots[19], was = l.suggested;
  run(sim, 6);
  const times = townPrice(sim);
  assert.ok(times > 1.1);
  assert.equal(l.base, was);
  assert.equal(l.suggested, Math.round((was * times) / 500) * 500);
  for (const x of sim.lots) x.home = null;
  assert.equal(townPrice(sim), 1);
  assert.equal(townPrice({ lots: Array.from({ length: 900 }, () => ({ active: true, home: { level: 1, occupied: true } })), town: {} }), K.TOWN_PRICE_MAX);
});
test('a loan rests at first, is paid down from lot sales, and the bank helps once', () => {
  const sim = calm(town({ cash: 200000 }));
  T.borrow(sim, 100000, 1e6, 3);
  for (const l of sim.lots) l.held = true;
  run(sim, 3);
  near(T.debt(sim), 100000 * (1 + K.LOAN_RATE / 12) ** 3, 0.01); // no payments, the interest is added
  assert.equal(sim.report.ledger.loanPay, 0);
  const rested = T.debt(sim);
  run(sim, 1);
  assert.ok(T.debt(sim) < rested);
  const before = T.debt(sim), pay = sim.town.loans[0].payment;
  sim.ledger.closings = 0;
  Object.assign(sim.lots[0], { sold: true, soldFor: 50000, deal: { paid: 5000, due: 45000, back: 5000, finish: 'standard', done: true, since: 0 } });
  run(sim, 1);
  if (!sim.lots[0].deal && sim.lots[0].sold) { near(before - T.debt(sim), 50000 * K.LOAN_FROM_SALES, 300); assert.ok(sim.town.loans[0].payment < pay); }
  assert.equal(T.bankHelp(sim), null);
  sim.cash = -40000;
  assert.equal(T.bankHelp(sim).amount, 100000);
  assert.ok(T.takeBankHelp(sim));
  near(sim.cash, K.BANK_HELP.cushion);
  assert.ok(sim.town.loans.every((l) => l.rest >= K.BANK_HELP.rest));
  sim.cash = -40000;
  assert.equal(T.takeBankHelp(sim), false, 'not twice in a few years');
});
test('running out of cash warns with ways out that work, then ends the game', () => {
  const sim = calm(town({ homes: 6 }));
  sim.cash = -300000;
  run(sim, 1);
  const w = requests(sim)[0];
  assert.equal(w.kind, 'bankrupt');
  assert.deepEqual(w.ways, ['bank', 'borrow', 'assess', 'rates', 'prices']);
  sim.cash = -300000; run(sim, 1); sim.cash = -300000; run(sim, 1);
  assert.equal(sim.over, 'bankrupt');
  assert.equal(T.borrow(sim, 20000), false);
  assert.equal(T.assess(sim, 'dam', 0.01), false);
});
test('ranks follow the most people the town has had', () => {
  const sim = town();
  assert.equal(T.rank(sim).name, 'New lake');
  sim.town.peakPop = 150;
  assert.equal(T.rank(sim).name, 'Village');
  assert.equal(T.rank(sim).next.pop, 300);
});

// ---------- saves ----------
const site = { lat: 41, lon: -93, size: 4000, ft: 20, dam: {} }, lake = { water: new Uint8Array(4), level: 1 };
const asGame = (sim) => ({ sim, lots: sim.lots, segs: [], links: [], runs: [], leftOut: {}, frontageFt: 100, priceFactor: 1, depthFt: 200 });
const reopen = (save, opts) => { const g = {}; assert.equal(apply(g, JSON.parse(JSON.stringify(save)), { applyPrices() {}, syncServices() {}, ...opts }), null); return g.sim; };

test('a saved town carries on exactly as if it had never been closed', () => {
  const a = town({ cash: 900000 });
  T.borrow(a, 60000); T.setDamUpkeep(a, 'minimal');
  run(a, 50); advance(a, 12);
  const b = reopen(pack(asGame(a), site, lake), {});
  run(a, 60); run(b, 60);
  assert.equal(a.cash, b.cash);
  assert.deepEqual(a.town, b.town);
});
test('a save from before these rules opens either way', () => {
  const old = town({ rules: false, cash: 900000 });
  run(old, 40);
  const s = JSON.parse(JSON.stringify(pack(asGame(old), site, lake)));
  for (const k of Object.keys(s.sim.ledger)) if (!['lotSales', 'waterFees', 'powerFees', 'roads', 'lines', 'plants', 'waterOps', 'powerOps'].includes(k)) delete s.sim.ledger[k];
  assert.equal('town' in s.sim, false);
  const off = reopen(s, { rules: false }), on = reopen(s, { rules: true, damCost: 300000 });
  run(old, 24); run(off, 24); run(on, 24);
  assert.equal(off.cash, old.cash);
  assert.equal(on.town.dam.cost, 300000);
  assert.ok(Number.isFinite(on.cash) && on.report.ledger.damUpkeep > 0);
  assert.ok(on.lots.filter((l) => l.home?.occupied).every((l) => Number.isFinite(l.home.taste)));
});
