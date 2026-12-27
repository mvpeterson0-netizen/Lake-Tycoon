import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/constants.js';
import { createSim, advance, buildPlant, saleRate, requests } from '../src/sim.js';
import * as D from '../src/deals.js';
import * as W from '../src/widelots.js';
import * as T from '../src/town.js';
import { sum } from '../src/flows.js';

const make = (n = 12, more = {}, cash = 400000) => {
  const lots = Array.from({ length: n }, (_, i) => ({ id: i, no: i + 1, seg: Math.floor(i / 4), active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true, ...more }));
  const sim = createSim({ cash, lots, seed: 4, rules: true, damCost: 400000, acres: 60 });
  buildPlant(sim, 'water'); buildPlant(sim, 'power');
  T.syncRoads(sim, [0, 1, 2].map((s) => ({ key: `s${s}`, ft: 400 })));
  return sim;
};
const month = (sim) => advance(sim, 30);

test('a buyer pays a deposit, and the rest only once the lot is ready', () => {
  const sim = make(1), l = sim.lots[0], cash = sim.cash;
  D.sell(sim, l, 50000, 'test');
  assert.equal(sim.cash - cash, 5000);
  month(sim); month(sim);
  assert.ok(l.deal && !l.build && !l.home, 'nothing is built on a lot nobody has worked on');
  const w = D.lotWork(sim, l, 'standard');
  assert.ok(w.total > 9000 && w.total < 16000);
  assert.equal(sum(w.lines), w.total);
  assert.ok(D.startLotWork(sim, 0, 'standard') && l.work === 2);
  assert.ok(!D.startLotWork(sim, 0, 'standard'), 'only once');
  for (let i = 0; i < 9 && l.deal; i++) { for (const x of D.openSnags(sim)) D.answerSnag(sim, x.id, 0); month(sim); }
  assert.equal(l.deal, null);
  const closed = sim.history.reduce((a, r) => a + r.ledger.closings, 0);
  assert.ok(Math.abs(closed - 45000 - w.total * 1.1) < 1 || !l.sold, 'the rest, and the lot work with 10% on top');
});
test('a lot left waiting loses its buyer and the deposit', () => {
  const sim = make(1), l = sim.lots[0];
  l.price = 1e6; // nobody else buys it meanwhile
  D.sell(sim, l, 50000, 'test');
  assert.ok(requests(sim).some((q) => q.kind === 'lotwork'));
  for (let i = 0; i <= K.DEAL_WAIT_MONTHS; i++) month(sim);
  assert.ok(!l.sold && !l.deal);
  assert.equal(sim.history.reduce((a, r) => a + r.ledger.refunds, 0), 5000);
});
test('home size: small lots start sooner and stay small, large ones start bigger', () => {
  const sim = make(1), l = sim.lots[0];
  D.setPermit(sim, 0, 'small');
  assert.deepEqual(D.permitRules(sim, l, 4), { start: 1, most: 1, pace: K.PERMITS.small.pace });
  D.setPermit(sim, 0, 'large');
  assert.equal(D.permitRules(sim, l, 4).start, 2);
  assert.equal(D.permitRules(sim, l, 1).start, 1, 'never more than the lot has room for');
  D.setPermit(sim, null, 'small');
  assert.equal(D.permitOf(sim, { permit: null }), 'small');
});
test('every surprise has a free last answer, and no answer means that one', () => {
  for (const s of Object.values(K.SNAGS)) assert.ok(!s.options.at(-1).cost && s.options.length === 2, s.title);
  const sim = make(1), l = sim.lots[0];
  D.sell(sim, l, 50000, 'test');
  D.startLotWork(sim, 0);
  Object.assign(l, { snag: { type: 'soil', due: 0 }, snagged: true });
  month(sim);
  assert.equal(l.snag, null);
  assert.equal(l.work, K.FINISHES.standard.months + 2 - 1);
});
test('extra land is worth less, and least without sidewalks and things to do', () => {
  const sim = make(4, { acres: 2.5, suggested: 150000, price: 150000 }), l = sim.lots[0], plain = make(4).lots[0];
  W.repriceLots(sim);
  assert.equal(l.suggested, 105000); // 60k for the first half acre, half of 90k for the rest
  assert.equal(W.unmet(sim, plain), 0);
  l.price = l.suggested;
  const slow = saleRate(sim, l);
  for (const k of ['beach', 'dock', 'trail']) T.buildService(sim, k);
  const road = W.sidewalks(sim, l);
  assert.equal(road.cost, Math.round(400 * (K.SURFACES.walks.cost - K.SURFACES.asphalt.cost) * K.UPGRADE_FACTOR));
  assert.ok(W.improveRoads(sim, [road.key], 'walks') && !W.sidewalks(sim, l));
  assert.equal(l.suggested, 150000 * K.SURFACES.walks.price);
  l.price = l.suggested;
  assert.ok(saleRate(sim, l) > slow * 1.5);
});
test('staff and tax on unsold lots start after half a year', () => {
  const sim = make(6, { roadOk: false });
  for (let i = 0; i < K.BILLS_FROM_MONTH; i++) month(sim);
  assert.equal(sim.report.ledger.lotTax, 0);
  month(sim); month(sim);
  assert.ok(Math.abs(sim.report.ledger.lotTax - (6 * 48000 * K.LOT_TAX_SHARE) / 12) < 0.01);
});
test('a town saved before these rules carries on: its sold lots count as paid in full', () => {
  const sim = make(6);
  for (const k of ['closings', 'lotWork', 'refunds', 'lotTax', 'staff']) delete sim.ledger[k];
  Object.assign(sim.lots[0], { sold: true, soldFor: 48000 });
  sim.town.loans = [{ id: 1, amount: 50000, balance: 40000, payment: 388 }];
  delete sim.town.finish; delete sim.town.permit;
  for (let i = 0; i < 24; i++) { D.startAllWork(sim); month(sim); }
  assert.ok(sim.lots[0].home, 'its owner builds without any lot work');
  assert.ok(Number.isFinite(sim.cash) && sim.history.every((r) => Number.isFinite(r.net)));
  assert.ok(sim.town.loans.every((l) => Number.isFinite(l.balance)));
});
