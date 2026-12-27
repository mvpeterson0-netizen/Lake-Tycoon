import test from 'node:test';
import assert from 'node:assert/strict';
import { MARINA, MARINA_GRANT, RESTAURANT } from '../src/constants.js';
import * as M from '../src/marina.js';
import { marinaForecast } from '../src/marinaplan.js';
import { pierSpot, pierPoints } from '../src/docks.js';
import * as T from '../src/town.js';
import { createSim, advance, buildPlant, population } from '../src/sim.js';
import { moodParts } from '../src/mood.js';
import { pack, apply } from '../src/save.js';

/** A town of `n` homes, every other one a B lot, with `spare` unsold lakefront lots after them. */
const town = ({ n = 60, spare = 4, cash = 2e6, acres = 100, seed = 5 } = {}) => {
  const lots = Array.from({ length: n + spare }, (_, i) => ({ id: i, no: i + 1, seg: 0, active: true, row: i < n && i % 2 ? 'B' : 'A', suggested: 60000, price: 60000, acres: 0.4, roadOk: true, water: true, power: true, cx: i, cy: 0, poly: [[i, 0], [i + 1, 0], [i + 1, 1]] }));
  const sim = createSim({ cash, lots, seed, rules: true, damCost: 400000, acres });
  sim.cash = 1e8;
  for (let i = 0; i < n + 20; i += 20) { buildPlant(sim, 'water'); buildPlant(sim, 'power'); } // enough for every home
  sim.cash = cash;
  for (const l of lots.slice(0, n)) Object.assign(l, { sold: true, soldFor: 60000, home: { level: 2, occupied: true, unhappy: 0, taste: 0 } });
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
  M.setSlipRent(sim, 1.4);
  assert.ok(M.slipDemand(sim, 0).b < before);
  M.setVisitors(sim, false); run(sim, 30);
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
test('one restaurant can only serve so many', () => {
  const sim = town({ n: 60 }), most = RESTAURANT.full * RESTAURANT.margin - RESTAURANT.fixed;
  assert.ok(M.restProfit(sim) < most);
  assert.equal(M.restProfit(town({ n: 600 }), 1.3), most);
  const need = M.restBreakEven(sim);
  assert.ok(M.restProfit(sim) > 0 === population(sim) >= need);
});
test('nobody rents the lot where it cannot pay, and an operator can give up', () => {
  assert.equal(M.openRestaurant(Object.assign(town({ n: 20 })), 20, 'lease'), false);
  const sim = town();
  assert.ok(M.openRestaurant(sim, 60, 'lease'));
  run(sim, 8);
  assert.ok(sim.town.rest.open);
  for (const l of sim.lots.slice(4, 60)) l.home.occupied = false;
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
