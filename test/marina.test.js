import test from 'node:test';
import assert from 'node:assert/strict';
import { MARINA, MARINA_GRANT, RESTAURANT } from '../src/constants.js';
import * as M from '../src/marina.js';
import * as Eat from '../src/restaurant.js';
import { marinaForecast } from '../src/marinaplan.js';
import { pierSpot, pierPoints } from '../src/docks.js';
import * as T from '../src/town.js';
import { createSim, advance, buildPlant, population } from '../src/sim.js';
import { moodParts } from '../src/mood.js';
import { pack, apply } from '../src/save.js';
import { recurring, status, sum } from '../src/flows.js';

/** A town of `n` homes, every other one a B lot, with `spare` unsold lakefront lots after them. */
const town = ({ n = 60, spare = 4, cash = 2e6, acres = 100, seed = 5 } = {}) => {
  const lots = Array.from({ length: n + spare }, (_, i) => ({ id: i, no: i + 1, seg: 0, active: true, row: i < n && i % 2 ? 'B' : 'A', suggested: 60000, price: 60000, acres: 0.4, roadOk: true, water: true, power: true, cx: i, cy: 0, poly: [[i, 0], [i + 1, 0], [i + 1, 1]] }));
  const sim = createSim({ cash, lots, seed, rules: true, damCost: 400000, acres });
  sim.cash = 1e8;
  for (let i = 0; i < n + 20; i += 20) { buildPlant(sim, 'water'); buildPlant(sim, 'power'); } // enough for every home
  sim.cash = cash;
  for (const l of lots.slice(0, n)) Object.assign(l, { sold: true, soldFor: 60000, home: { level: 2, occupied: true, unhappy: 0, taste: 0, side: 'lively' } });
  for (const l of lots.slice(n)) M.holdLot(sim, l.id, true);
  sim.town.peakPop = population(sim);
  return sim;
};
const run = (sim, months, each = () => {}) => {
  for (let i = 0; i < months && !sim.over; i++) {
    advance(sim, 30);
    sim.town.incidents = [{ day: 1e9, lots: [] }, { day: 1e9, lots: [] }]; sim.town.choices = []; sim.town.petitions = []; // nothing else going on
    each(i);
  }
};
const twenty = (sim, lot = 60) => M.buildPiers(sim, [{ lot, slips: 20 }], true);

test('a marina needs enough people, a free lakefront lot with a road, and the money', () => {
  const small = town({ n: 10 });
  assert.equal(M.marinaUnlocked(small), false);
  assert.equal(twenty(small), false);
  const sim = town();
  assert.ok(M.marinaUnlocked(sim));
  assert.equal(twenty(sim, 0), false, 'a sold lot');
  assert.equal(M.buildPiers(sim, [{ lot: 60, slips: 21 }]), false, 'more than a pier holds');
  assert.equal(twenty(town({ cash: 1000 })), false);
  const cash = sim.cash;
  assert.ok(twenty(sim));
  assert.equal(sim.cash, cash - MARINA.base - 20 * MARINA.perSlip);
  assert.deepEqual([sim.lots[60].site, sim.lots[60].active, sim.lots[60].held], ['marina', false, false]);
  assert.equal(M.marinaCost(sim, 10), MARINA.pierBase + 10 * MARINA.perSlip, 'later piers skip the building');
});
test('slips open when built, fill up, and every dollar is in the monthly report', () => {
  const sim = town();
  M.openRestaurant(sim, 61, 'own'); twenty(sim);
  run(sim, MARINA.months - 1);
  assert.equal(M.slipsRented(sim.town.marina), 0);
  let cash = sim.cash;
  run(sim, 24, () => { assert.ok(Math.abs(sim.report.net - (sim.cash - cash)) < 1e-4); cash = sim.cash; });
  const m = sim.town.marina;
  assert.ok(population(sim) > 200, 'the town is still there');
  assert.ok(m.open && M.slipsRented(m) > 18 && M.slipsRented(m) <= 20);
  assert.ok(sim.report.ledger.marinaIn > 0 && sim.report.ledger.marinaOps > 0 && sim.report.ledger.restIn > 0);
});
test('residents get slips before visitors, and dearer slips have fewer takers', () => {
  const sim = town();
  twenty(sim); run(sim, 30);
  const m = sim.town.marina, home = m.a + m.b;
  assert.ok(Math.abs(home - Math.min(20, M.slipDemand(sim, 0).a + M.slipDemand(sim, 0).b)) < 0.6);
  assert.ok(m.v > 0 && m.v <= 20 - home + 1e-9);
  const before = M.slipDemand(sim, 0).b;
  M.runMarina(sim, { rent: 1.4 });
  assert.ok(M.slipDemand(sim, 0).b < before);
  M.runMarina(sim, { visitors: false }); run(sim, 30);
  assert.ok(m.v < 0.05);
});
test('the forecast matches what happens', () => {
  const sim = town(), f = marinaForecast(sim, 20, true), was = JSON.stringify(sim.town);
  assert.equal(JSON.stringify(sim.town), was, 'looking changes nothing');
  assert.equal(sim.town.marina, null);
  twenty(sim); run(sim, 30);
  assert.ok(Math.abs(f.rented - M.slipsRented(sim.town.marina)) < 2, `${f.rented} forecast, ${M.slipsRented(sim.town.marina)} rented`);
});
test('visitors bother lakefront homes most, and the reasons are named', () => {
  const sim = town();
  twenty(sim); run(sim, 30);
  const v = (id) => moodParts(sim, sim.lots[id]).find((p) => p.key === 'visitors')?.value;
  assert.ok(v(0) < v(1) && v(1) < 0);
});
test('a longer pier keeps the slips it has in use', () => {
  const sim = town();
  M.buildPiers(sim, [{ lot: 60, slips: 10 }]); run(sim, 12);
  assert.ok(M.lengthenPier(sim, 60, 20));
  assert.equal(M.slipsOpen(sim.town.marina), 10);
  run(sim, MARINA.months);
  assert.equal(M.slipsOpen(sim.town.marina), 20);
});
test('the grant comes in three parts and never more than its limit', () => {
  const sim = town(), paid = () => sim.town.grants.marina || 0;
  M.buildPiers(sim, [{ lot: 60, slips: 20 }, { lot: 61, slips: 20 }]);
  run(sim, 1); assert.equal(paid(), 1);
  run(sim, 6); assert.equal(paid(), 2);
  run(sim, 30); assert.equal(paid(), 3);
  assert.equal(M.marinaGrantTotal(sim), Math.min(MARINA_GRANT.max, 360000 * MARINA_GRANT.share));
});
const PLAN = { seats: 40, menu: 'family', days: 'dinners', crew: 3 };
test('one restaurant can only serve so many, and its sums add up', () => {
  for (const n of [20, 60, 600]) {
    const b = Eat.restBooks(town({ n }), PLAN), p = Eat.restParts(PLAN, b);
    assert.ok(b.served <= b.wanted && b.served <= PLAN.seats * RESTAURANT.turns * 26 + 1e-9);
    const sum = (list) => list.reduce((a, x) => a + x.amt, 0);
    assert.ok(Math.abs(sum(p.sales) - sum(p.costs) - b.profit) < 1e-6);
    const even = { ...b, served: Eat.evenGuests(PLAN, b) };
    assert.equal(b.profit >= 0, b.served >= even.served - 1);
  }
});
test('a sensible restaurant looks like the surveys: food about a third, wages about a third, a thin profit', () => {
  for (const n of [70, 120, 220]) {
    const { books: b } = Eat.bestPlan(town({ n }));
    assert.ok(b.food / b.sales > 0.3 && b.food / b.sales < 0.4);
    assert.ok(b.staff / b.sales > 0.22 && b.staff / b.sales < 0.45, `${b.staff / b.sales}`);
    assert.ok(b.profit / b.sales > 0 && b.profit / b.sales < 0.2, `${b.profit / b.sales}`);
  }
});
test('too small a crew sinks the rating over time, a bigger one lifts it, and the rating brings guests', () => {
  const end = (crew) => { const sim = town({ n: 120 }); M.openRestaurant(sim, 120, 'own', { ...PLAN, crew }); run(sim, 40); return sim.town.rest; };
  const few = end(2), many = end(5);
  assert.ok(few.rating < 3 && many.rating > 3.2, `${few.rating} ${many.rating}`);
  const sim = town({ n: 120 });
  assert.ok(Eat.restBooks(sim, PLAN, 4).wanted > Eat.restBooks(sim, PLAN, 2).wanted * 1.4);
  const first = town({ n: 120 });
  M.openRestaurant(first, 120, 'own', { ...PLAN, crew: 5 }); run(first, 8);
  assert.ok(first.town.rest.rating < many.rating, 'it takes time');
});
test('the right way to run it changes with the size of the town', () => {
  const small = Eat.bestPlan(town({ n: 40, acres: 40 })).plan, big = Eat.bestPlan(town({ n: 300, acres: 400 })).plan;
  assert.notDeepEqual(small, big);
  assert.ok(RESTAURANT.days[big.days].days * RESTAURANT.days[big.days].shifts > RESTAURANT.days[small.days].days);
});
test('neglected piers empty the marina, cared for ones keep it full', () => {
  const end = (change) => { const sim = town(); M.buildPiers(sim, [{ lot: 60, slips: 20 }]); M.runMarina(sim, change); run(sim, 60); return sim.town.marina; };
  const poor = end({ care: 'little', help: 0 }), kept = end({ care: 'thorough', help: 1 });
  assert.ok(poor.cond < 50 && kept.cond > 85);
  assert.ok(kept.rating > poor.rating + 1.5);
  assert.ok(M.slipsRented(kept) > M.slipsRented(poor) + 1);
  assert.ok(M.slipWorth(kept) > M.slipWorth(poor));
});
test('fuel dock and rental boats: bought once, only when open, and they earn', () => {
  const sim = town();
  assert.equal(M.buyExtra(sim, 'fuel'), false);
  twenty(sim); assert.equal(M.buyExtra(sim, 'fuel'), false);
  run(sim, 8);
  const before = M.marinaMonth(sim).profit, boats = M.marinaBoats(sim), cash = sim.cash;
  assert.ok(M.buyExtra(sim, 'fuel') && M.buyExtra(sim, 'hire'));
  assert.equal(M.buyExtra(sim, 'hire'), false);
  assert.equal(sim.cash, cash - MARINA.fuelCost - MARINA.hireCost);
  assert.ok(M.marinaMonth(sim).profit > before && M.marinaBoats(sim) > boats);
  const m = M.marinaMonth(sim);
  assert.ok(Math.abs(m.parts.reduce((a, p) => a + p.amt, 0) - m.profit) < 1e-9);
});
test('only real choices are accepted', () => {
  const sim = town();
  M.openRestaurant(sim, 61, 'own', PLAN); twenty(sim);
  M.runMarina(sim, { rent: 99, help: 9, care: 'gold' }); Eat.runRestaurant(sim, { menu: 'x', days: 'never', crew: 50 });
  const { marina: m, rest: r } = sim.town;
  assert.deepEqual([m.rent, m.help, m.care, r.menu, r.days, r.crew], [1, 1, 'normal', 'family', 'dinners', 3]);
});
test('a marina and restaurant from the first version get what they lack', () => {
  const sim = town();
  M.openRestaurant(sim, 61, 'own', PLAN); twenty(sim); run(sim, 9);
  const t = sim.town;
  t.marina = { piers: t.marina.piers, visitors: true, rent: 0.75, a: 1, b: 9, v: 3, cost: 240000, open: true };
  t.rest = { lot: 61, mode: 'own', build: 0, done: true, open: true, repute: 1.1, loss: 0, empty: 0, last: 900 };
  M.upgradeShore(sim);
  assert.ok(MARINA.rents.includes(t.marina.rent) && t.marina.rating && t.marina.b === 9);
  assert.ok(RESTAURANT.menus[t.rest.menu] && t.rest.rating > 3 && !('repute' in t.rest));
  run(sim, 3);
  assert.ok(Number.isFinite(sim.cash) && sim.town.rest.books.sales > 0);
});
test('nobody rents the lot where it cannot pay, and an operator can give up', () => {
  assert.equal(M.openRestaurant(Object.assign(town({ n: 20 })), 20, 'lease'), false);
  const sim = town({ n: 120 });
  assert.ok(M.openRestaurant(sim, 120, 'lease'));
  run(sim, 8);
  assert.ok(sim.town.rest.open);
  for (const l of sim.lots.slice(4, 120)) l.home.occupied = false;
  for (let i = 0; i < RESTAURANT.quitAfter; i++) M.stepMarina(sim, { crowd: 0, drained: false, roll: () => 0.99 });
  assert.equal(sim.town.rest.open, false);
});
test('boats leave when the lake is drained', () => {
  const sim = town();
  twenty(sim); run(sim, 20);
  M.stepMarina(sim, { crowd: 0, drained: true, roll: () => 0.5 });
  assert.equal(M.slipsRented(sim.town.marina), 0);
  assert.ok(sim.town.marina.open);
});
test('buying a lot back costs more than it is worth and keeps it off the market', () => {
  const sim = town(), cost = T.buyBackCost(sim, sim.lots[0]), cash = sim.cash, people = population(sim);
  sim.lots[0].price = 19000; // what it sold for years ago
  assert.ok(T.buyBack(sim, 0));
  assert.equal(sim.cash, cash - cost);
  assert.equal(sim.lots[0].price, sim.lots[0].suggested);
  assert.ok(population(sim) < people && sim.lots[0].held && !sim.lots[0].sold);
  run(sim, 24);
  assert.equal(sim.lots[0].sold, false, 'held lots are not sold');
});
test('a marina and restaurant come back from a save and carry on the same', () => {
  const sim = town();
  M.openRestaurant(sim, 61, 'own'); twenty(sim); run(sim, 9);
  sim.lots[60].pier = { x: 1, y: 2, dx: 0, dy: 1, len: 5.7 };
  const game = { sim, lots: sim.lots, segs: [], links: [], runs: [], priceFactor: 1 }, site = { lat: 42, lon: -93, size: 4, ft: 20, dam: {} };
  const back = {}, s = JSON.parse(JSON.stringify(pack(game, site, { water: new Uint8Array(4), level: 0 })));
  assert.equal(apply(back, s, { applyPrices() {}, syncServices() {}, rules: true }), null);
  assert.deepEqual(back.sim.town.marina, sim.town.marina);
  assert.deepEqual(back.lots[60], sim.lots[60]);
  assert.equal(back.lots[62].held, true);
  run(sim, 12); run(back.sim, 12);
  assert.equal(back.sim.cash, sim.cash);
  delete s.sim.town.marina; delete s.sim.town.rest; // a save from before marinas
  assert.equal(apply({}, s, { applyPrices() {}, syncServices() {}, rules: true }), null);
});
test('piers stay over deep enough water and clear of each other', () => {
  const lake = (deep) => Object.assign((x, y) => (y > 10 && y < 10 + deep ? 1 : 0), { raw: (x, y) => (y > 10 && y < 10 + deep ? 1 : 0) });
  const front = [[20, 10, 0], [21, 10, 1], [19, 10, 1]], wet = lake(40);
  const a = pierSpot(front, [0, 1], wet);
  assert.ok(a.len > 5.6);
  for (const p of pierPoints(a)) if (p.out > 0.6) assert.ok(wet(p.x, p.y) > 0.5, 'on water');
  assert.equal(pierSpot(front, [0, 1], lake(2)), null, 'too narrow');
  const b = pierSpot(front, [0, 1], wet, pierPoints(a));
  assert.equal(b, null, 'no room for a second in the same place');
});
test('the monthly status counts the marina and restaurant the way the books do', () => {
  const sim = town({ n: 120 });
  M.openRestaurant(sim, 121, 'own', PLAN); M.buildPiers(sim, [{ lot: 122, slips: 20 }]); run(sim, 9);
  const { income, costs } = recurring(sim), at = (list, cat) => sum(list.filter((x) => x.cat === cat)), m = M.marinaMonth(sim), b = sim.town.rest.books;
  assert.ok(Math.abs(at(income, 'marinaIn') - m.takings) < 1e-9 && Math.abs(at(costs, 'marinaOps') - m.costs) < 1e-9);
  assert.ok(Math.abs(at(income, 'restIn') - at(costs, 'restOut') - b.profit) < 1e-9);
  assert.ok(Number.isFinite(status(sim).cover));
});
