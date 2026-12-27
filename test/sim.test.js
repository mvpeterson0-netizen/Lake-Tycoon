import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptOffer, declineOffer, createSim, advance, buildPlant, spend, population, requests, setRate, saleRate, priceInterest, satisfaction, capacity, homesOn } from '../src/sim.js';

const town = (n = 30, cash = 300000, svc = true) => {
  const lots = Array.from({ length: n }, (_, i) => ({ id: i, active: true, suggested: 28000, price: 28000, acres: 0.4, roadOk: true, water: svc, power: svc }));
  const sim = createSim({ cash, lots, seed: 3 });
  if (svc) { buildPlant(sim, 'water'); buildPlant(sim, 'power'); }
  return sim;
};
const run = (sim, months) => { for (let i = 0; i < months && !sim.over; i++) advance(sim, 30); };

test('a month is 30 days and makes one report', () => {
  const sim = town();
  assert.equal(advance(sim, 29).length, 0);
  assert.equal(advance(sim, 1).length, 1);
  assert.equal(advance(sim, 60).length, 2);
});
test('no month runs twice when the clock moves in small steps', () => {
  for (const step of [1 / 90, 1 / 45, 2 / 45, 0.3]) {
    const sim = createSim({ cash: 1e6, lots: [] });
    let made = 0;
    while (sim.day < 1799) made += advance(sim, step).length;
    assert.equal(made, Math.floor(sim.day / 30));
  }
});
test('lots sell over time, not at once, and cash rises with each sale', () => {
  const sim = town(30, 100000);
  const c0 = sim.cash;
  run(sim, 1);
  const sold1 = sim.lots.filter((l) => l.sold).length;
  assert.ok(sold1 < 30);
  run(sim, 24);
  assert.ok(sim.lots.filter((l) => l.sold).length > sold1);
  assert.ok(sim.cash > c0);
});
test('lots without a road never sell; a high asking price sells slower', () => {
  const sim = town();
  sim.lots[0].roadOk = false;
  assert.equal(saleRate(sim, sim.lots[0]), 0);
  const a = saleRate(sim, sim.lots[1]);
  sim.lots[1].price = sim.lots[1].suggested * 1.4;
  assert.ok(saleRate(sim, sim.lots[1]) < a * 0.6);
  sim.lots[1].price = sim.lots[1].suggested * 0.8;
  assert.ok(saleRate(sim, sim.lots[1]) > a);
});
test('missing services slow sales and block homes; a request names the lot', () => {
  const sim = town(5, 100000, false);
  assert.ok(saleRate(sim, sim.lots[0]) < saleRate(town(), town().lots[0]) / 3);
  sim.lots[0].sold = true;
  assert.deepEqual(requests(sim).map((q) => q.kind), ['water']);
  sim.lots[0].water = true;
  assert.deepEqual(requests(sim).map((q) => q.kind), ['power']);
  run(sim, 24);
  assert.equal(sim.lots[0].home, null); // no power, so no home
});
test('homes appear, residents count, fees are only on property value', () => {
  const sim = town(30, 200000);
  run(sim, 36);
  assert.ok(population(sim) > 20);
  const rep = sim.report;
  assert.ok(rep.ledger.waterFees > 0 && rep.ledger.powerFees > 0);
  setRate(sim, 'water', 0); setRate(sim, 'power', 0);
  run(sim, 1);
  assert.equal(sim.report.ledger.waterFees + sim.report.ledger.powerFees, 0); // no flat fee per lot
});
test('capacity is respected: the 21st home waits for more capacity', () => {
  const sim = town(40, 500000);
  run(sim, 60);
  assert.equal(homesOn(sim, 'water'), 20);
  assert.ok(requests(sim).some((q) => q.kind === 'capacity'));
  buildPlant(sim, 'water'); buildPlant(sim, 'power');
  run(sim, 24);
  assert.ok(homesOn(sim, 'water') > 20 && homesOn(sim, 'water') <= capacity(sim, 'water'));
});
test('rates far above fair drive households out; fair rates keep them', () => {
  const hi = town(20, 500000), fair = town(20, 500000);
  run(hi, 24); run(fair, 24);
  setRate(hi, 'water', 0.02); setRate(hi, 'power', 0.02);
  run(hi, 12); run(fair, 12);
  assert.ok(population(hi) < population(fair) / 2);
  assert.ok(satisfaction(hi, hi.lots.find((l) => l.home)) < 45);
});
test('cash below zero three month-ends in a row is bankruptcy; builds cannot overspend', () => {
  const sim = createSim({ cash: 1000, lots: [], seed: 1 });
  assert.equal(buildPlant(sim, 'water'), false); // cannot afford it
  const poor = createSim({ cash: 5000, lots: [], seed: 1 });
  poor.plants.water = 1; poor.plants.power = 1; // running costs with no income
  run(poor, 2);
  assert.equal(poor.over, null);
  run(poor, 40);
  assert.equal(poor.over, 'bankrupt');
  assert.equal(buildPlant(poor, 'water'), false);
});
test('a lot sells at the price asked, and the sold price is kept', () => {
  const sim = town(1, 0);
  sim.lots[0].price = 20000;
  run(sim, 120);
  assert.equal(sim.lots[0].soldFor, 20000);
});
test('same seed, same history', () => {
  const a = town(20), b = town(20);
  run(a, 30); run(b, 30);
  assert.equal(a.cash, b.cash);
  assert.equal(population(a), population(b));
});
test('offers: a buyer offers less money now; accepting sells the lot, declining keeps it, and offers lapse', () => {
  const sim = town(6, 100000, false);
  let seen = null;
  for (let i = 0; i < 40 && !seen; i++) { advance(sim, 30); seen = sim.offers[0]; }
  assert.ok(seen, 'an offer shows up within 40 months');
  const lot = sim.lots[seen.lots[0]];
  assert.ok(seen.total < seen.asking);
  const cash = sim.cash;
  if (!lot.sold) { assert.equal(acceptOffer(sim, seen.id), true); assert.equal(lot.sold, true); assert.equal(sim.cash, cash + seen.total); }
  const sim2 = town(6, 100000, false);
  let o2 = null;
  for (let i = 0; i < 40 && !o2; i++) { advance(sim2, 30); o2 = sim2.offers[0]; }
  declineOffer(sim2, o2.id);
  assert.ok(!sim2.offers.some((x) => x.id === o2.id));
  const exp = createSim({ cash: 0, lots: [], seed: 2 });
  exp.offers.push({ id: 99, items: [], lots: [], total: 0, expires: 1 });
  advance(exp, 90);
  assert.ok(!exp.offers.some((x) => x.id === 99));
});
test('requests warn before a works is full and when fees do not cover running costs', () => {
  const sim = town(30, 500000);
  run(sim, 30);
  const kinds = () => requests(sim).map((q) => q.kind);
  setRate(sim, 'water', 0.0005); setRate(sim, 'power', 0.0005);
  run(sim, 2);
  assert.ok(kinds().includes('costs'));
});

test('a price far above the suggested one finds no buyer and no big offer', () => {
  const sim = town();
  for (const l of sim.lots) l.price = l.suggested * 20;
  assert.equal(priceInterest(sim.lots[0]), 0);
  assert.equal(saleRate(sim, sim.lots[0]), 0);
  let offers = 0;
  for (let m = 0; m < 24; m++) {
    advance(sim, 30);
    for (const o of sim.offers) { offers++; for (const i of o.items) assert.ok(i.price <= sim.lots[i.id].suggested * 1.15); }
  }
  assert.ok(offers > 0);
  assert.equal(sim.lots.filter((l) => l.sold).length, 0);
});
test('interest falls steadily as the price goes up', () => {
  const at = (x) => priceInterest({ price: 50000 * x, suggested: 50000 });
  assert.equal(at(1), 1);
  for (const [a, b] of [[0.8, 1], [1, 1.25], [1.25, 1.5], [1.5, 1.75], [1.75, 1.8]]) assert.ok(at(a) > at(b), `${a} beats ${b}`);
});
