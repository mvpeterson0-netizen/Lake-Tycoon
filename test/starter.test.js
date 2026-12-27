import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/constants.js';
import { createSim, advance, buildPlant, requests } from '../src/sim.js';
import * as T from '../src/town.js';
import { starterGoals, grantById, atRisk, mostOwed } from '../src/starter.js';
import { pack, apply } from '../src/save.js';

const town = (grant, { homes = 0, cash = 5e6, acres = 20 } = {}) => {
  const lots = Array.from({ length: 300 }, (_, i) => ({ id: i, seg: 0, active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true }));
  const sim = createSim({ cash, lots, seed: 3, rules: true, damCost: 400000, acres, grant });
  for (let i = 0; i < 20; i++) { buildPlant(sim, 'water'); buildPlant(sim, 'power'); }
  for (let i = 0; i < homes; i++) { lots[i].sold = true; lots[i].home = { level: 1, occupied: true, unhappy: 0, taste: 0 }; }
  return sim;
};
const run = (sim, months) => { for (let i = 0; i < months && !sim.over; i++) advance(sim, 30); };
const state = (sim, id) => starterGoals(sim).find((q) => q.id === id).state;

test('every dollar above the first grant hangs on a goal, and bigger grants ask for more', () => {
  const [first, ...rest] = K.STARTER_GRANTS;
  assert.equal(first.amount, 2000000);
  assert.equal(first.goals.length, 0);
  let before = 0;
  for (const g of rest) {
    assert.equal(atRisk(g), g.amount - first.amount);
    assert.ok(atRisk(g) > before);
    before = atRisk(g);
    assert.equal(new Set(g.goals.map((q) => q.id)).size, g.goals.length);
  }
});
test('the first grant is never owed back', () => {
  const sim = town('hometown');
  run(sim, 130);
  assert.deepEqual(starterGoals(sim), []);
  assert.equal(T.debt(sim), 0);
});
test('a goal met in time is safe for good', () => {
  const sim = town('regional');
  T.buildService(sim, 'beach');
  assert.equal(starterGoals(sim)[0].now, '1 of 2 built');
  T.buildService(sim, 'ramp');
  run(sim, 1);
  assert.equal(state(sim, 'public'), 'met');
  assert.ok(sim.events.some((e) => e.type === 'goalMet' && e.amount === 150000));
  run(sim, 30);
  assert.equal(sim.town.loans.some((l) => l.amount === 150000 * K.STATE_PAYBACK), false);
});
test('a goal missed is owed with half on top, once, and no cash comes in for it', () => {
  const sim = town('regional');
  run(sim, 18);
  assert.ok(requests(sim).some((q) => q.kind === 'goal' && q.id === 'public'));
  run(sim, 5);
  assert.equal(state(sim, 'public'), 'open');
  assert.equal(T.debt(sim), 0);
  run(sim, 1); // the end of year 2
  assert.equal(state(sim, 'public'), 'missed');
  assert.equal(T.debt(sim), 150000 * K.STATE_PAYBACK);
  assert.equal(sim.report.ledger.loanIn, 0);
  T.buildService(sim, 'beach'); T.buildService(sim, 'ramp');
  run(sim, 3);
  assert.equal(state(sim, 'public'), 'missed');
  assert.equal(sim.town.loans.length, 1);
  assert.ok(sim.report.ledger.loanPay > 0);
});
test('missing everything costs what the grant screen says', () => {
  const sim = town('landmark', { cash: 3e7 });
  run(sim, 120);
  const missed = starterGoals(sim).filter((q) => q.state === 'missed');
  assert.equal(missed.length, 5);
  assert.equal(sim.town.loans.reduce((a, l) => a + l.amount, 0), mostOwed(grantById('landmark')));
});
test('people and lake size count from the town itself', () => {
  const sim = town('governor', { homes: 150, acres: 90 });
  run(sim, 1);
  assert.equal(state(sim, 'people'), 'met');
  assert.equal(state(sim, 'acres'), 'met');
});
test('goals are saved, and a save from before the choice opens without any', () => {
  const sim = town('landmark');
  T.buildService(sim, 'beach');
  run(sim, 30);
  const game = { sim, names: null, lots: sim.lots, segs: [], links: [], runs: [] };
  const s = JSON.parse(JSON.stringify(pack(game, { lat: 42, lon: -93, size: 4000, ft: 10, dam: {} }, { water: new Uint8Array(4), level: 1 }, 0)));
  const open = (x) => { const g = {}; assert.equal(apply(g, x, { applyPrices() {}, syncServices() {} }), null); return g.sim; };
  assert.deepEqual(starterGoals(open(s)), starterGoals(sim));
  delete s.sim.town.starter;
  const old = open(s);
  assert.deepEqual(starterGoals(old), []);
  run(old, 3);
  assert.equal(old.over, null);
});
