import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, advance, buildPlant, acceptOffer, setRate, requests, homesOn } from '../src/sim.js';
import * as T from '../src/town.js';
import { recurring, status, sum, utilityLines } from '../src/flows.js';
import { explain, reason, cardHtml, tap } from '../src/explain.js';
import { pack, apply } from '../src/save.js';
import { startAllWork } from '../src/deals.js';

const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const town = (n = 30, cash = 700000) => {
  const lots = Array.from({ length: n }, (_, i) => ({ id: i, seg: Math.floor(i / 4), active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true }));
  const sim = createSim({ cash, lots, seed: 5, rules: true, damCost: 400000, acres: 60 });
  buildPlant(sim, 'water'); buildPlant(sim, 'power');
  sim.lineFt = { water: 2000, power: 2000 };
  T.syncRoads(sim, [0, 1, 2, 3, 4, 5, 6, 7].map((s) => ({ key: `s${s}`, ft: 400 })));
  return sim;
};
/** Everything a player can pay for, so every kind of amount shows up. */
function play(sim, months) {
  for (let m = 0; m < months && !sim.over; m++) {
    if (m === 3) T.buildService(sim, 'beach');
    if (m === 5) T.borrow(sim, 40000);
    if (m === 40 && sim.town.loans.length) T.repayLoan(sim, sim.town.loans[0].id);
    if (m === 50) T.assess(sim, 'roads', 0.01);
    if (m === 60) T.failDam(sim);
    if (m % 2) for (const o of [...sim.offers]) acceptOffer(sim, o.id);
    for (const i of T.openIncidents(sim)) T.sendCrew(sim, i.id);
    for (const w of T.wornRoads(sim)) T.repave(sim, w.key);
    T.payDamOrder(sim);
    for (const c of T.openChoices(sim)) T.choose(sim, c.id, 0);
    if (homesOn(sim, 'water') > 15 && sim.plants.water < 2) { buildPlant(sim, 'water'); buildPlant(sim, 'power'); }
    startAllWork(sim);
    advance(sim, 30);
  }
}

test('the reasons kept with a month add up to every amount in it', () => {
  const sim = town(), seen = new Set();
  let checked = 0;
  for (let m = 0; m < 90 && !sim.over; m++) {
    play(sim, 1);
    if ([5, 9].includes(m)) T.borrow(sim, 20000);
    const r = sim.report;
    for (const [cat, total] of Object.entries(r.ledger)) {
      near(r.log.filter((e) => e.c === cat).reduce((a, e) => a + e.a, 0), total);
      if (total) { seen.add(cat); checked++; }
    }
    for (const [key, cat] of [['movedIn', 'movedIn'], ['movedOut', 'movedOut'], ['pop', 'pop']]) near(r.log.filter((e) => e.c === cat).reduce((a, e) => a + e.a, 0), r[key]);
    assert.equal(r.log.filter((e) => e.c === 'lotSales').length, r.sold, 'lots sold through offers count too');
    assert.ok(r.log.every((e) => e.w), 'every amount says what it was for');
  }
  for (const k of ['lotSales', 'waterFees', 'powerFees', 'waterOps', 'powerOps', 'loanPay', 'damUpkeep', 'inspections', 'closings', 'lotWork', 'staff', 'lotTax']) assert.ok(seen.has(k), k);
  assert.ok(checked > 300);
});
test('longer play keeps the details of the last year only, and a save brings them back', () => {
  const sim = town();
  play(sim, 70);
  assert.equal(sim.history.filter((r) => r.log).length, 12);
  assert.ok(sim.report.log.length);
  const game = { sim, lots: sim.lots, segs: [], links: [], runs: [], names: {} }, back = {};
  apply(back, JSON.parse(JSON.stringify(pack(game, { lat: 1, lon: 1, size: 1, ft: 1, dam: {} }, { water: new Uint8Array(4), level: 1 }))), { applyPrices() {}, syncServices() {} });
  assert.deepEqual(back.sim.report.log, sim.report.log);
  assert.deepEqual(back.sim.log, sim.log);
});
test('a save from before reasons were kept still runs', () => {
  const sim = town();
  play(sim, 6);
  delete sim.log;
  for (const r of sim.history) delete r.log;
  T.upgradeSim(sim, { rules: true });
  play(sim, 2);
  assert.ok(sim.report.log.length);
});
test('the status row matches what the next month really costs', () => {
  const sim = town();
  play(sim, 20);
  T.borrow(sim, 30000);
  sim.town.mods = []; sim.town.gambles = [];
  const before = recurring(sim), util = sum(utilityLines(sim).filter((x) => x.cat.endsWith('Ops')));
  near(sum(before.costs) - util, sum(before.costs.filter((x) => ['damUpkeep', 'inspections', 'serviceUpkeep', 'loanPay', 'choiceOut', 'staff', 'lotTax'].includes(x.cat))));
  const s = status(sim);
  near(s.cover, s.income / s.costs, 1e-9);
  const loans = sum(before.costs.filter((x) => x.cat === 'loanPay')), dam = sum(before.costs.filter((x) => x.cat === 'damUpkeep'));
  advance(sim, 30);
  near(sim.report.ledger.loanPay, loans);
  near(sim.report.ledger.damUpkeep, dam);
});
test('standing conditions never sit on the to-do list', () => {
  const sim = town();
  play(sim, 30);
  setRate(sim, 'water', 0.0005); setRate(sim, 'power', 0.0005);
  advance(sim, 60);
  assert.ok(status(sim).cover < 1);
  setRate(sim, 'water', 0.02); setRate(sim, 'power', 0.02);
  assert.ok(!requests(sim).some((q) => ['costs', 'rates', 'nearfull', 'unhappy'].includes(q.kind)));
});
test('a card adds up its lines, links deeper values and takes arguments', () => {
  explain('t.rent', (n) => ({ title: 'Rent', lines: [{ what: 'Slips', how: `${n} × $100`, amt: n * 100, why: 't.deep' }, { what: 'Costs', amt: -300 }, null] }));
  explain('t.deep', () => ({ title: 'Deep', lines: [] }));
  const h = cardHtml(reason('t.rent:12'));
  assert.ok(h.includes('$900') && h.includes('12 × $100') && h.includes('data-why="t.deep"') && h.includes('&minus;$300'));
  assert.equal(reason('nothing'), null);
  assert.ok(tap('a:1', '$5').includes('data-why="a:1"'));
});
