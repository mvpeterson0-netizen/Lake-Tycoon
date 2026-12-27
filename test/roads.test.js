import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, advance } from '../src/sim.js';
import * as K from '../src/constants.js';
import * as R from '../src/roads.js';
import { upgradeSim, townRequests } from '../src/town.js';
import { improveRoads, repriceLots } from '../src/widelots.js';
import { moodParts, complaints } from '../src/mood.js';
import { townPrice } from '../src/simbase.js';
import { roadCost } from '../src/economy.js';

const S = K.SURFACES;
/** 20 lived-in homes, 4 to a stretch; every home drives out over s0. */
function town(surface, n = 20) {
  const lots = Array.from({ length: n }, (_, i) => ({ id: i, no: i + 1, seg: Math.floor(i / 4), active: true, suggested: 50000, price: 50000, acres: 0.4, roadOk: true, water: true, power: true }));
  const sim = createSim({ cash: 1e6, lots, seed: 3, rules: true, damCost: 200000, acres: 200 });
  sim.town.surface = surface;
  sim.plants = { water: 2, power: 2 };
  for (const l of lots) { l.way = [...new Set([`s${l.seg}`, 's0'])]; Object.assign(l, { sold: true, home: { level: 1, occupied: true, unhappy: 0, taste: 0 } }); }
  R.syncRoads(sim, Array.from({ length: Math.ceil(n / 4) }, (_, i) => ({ key: `s${i}`, ft: 400 })));
  repriceLots(sim);
  return sim;
}
const part = (sim, i, key) => moodParts(sim, sim.lots[i]).find((p) => p.key === key)?.value || 0;

test('each better surface costs more, lasts longer and sells lots for more', () => {
  const list = K.SURFACE_ORDER.map((id) => S[id]);
  for (let i = 1; i < list.length; i++) {
    assert.ok(list[i].cost > list[i - 1].cost && list[i].price > list[i - 1].price && list[i].mood > list[i - 1].mood);
    assert.ok(list[i].wear <= list[i - 1].wear && list[i].homes >= list[i - 1].homes);
  }
  assert.equal(roadCost(100), 100 * K.ROAD_COST_PER_FT);
  assert.equal(roadCost(100, 'gravel'), 100 * S.gravel.cost);
});

test('the surface in front sets the lot price; a road still to come counts as the one picked', () => {
  const sim = town('gravel'), worth = (id) => Math.round((50000 * townPrice(sim) * S[id].price) / K.PRICE_ROUND) * K.PRICE_ROUND;
  assert.equal(sim.lots[0].suggested, worth('gravel'));
  assert.equal(R.surfacePrice(sim, { seg: 99 }), S.gravel.price);
  assert.equal(R.surfacePrice(null, { seg: 0 }, 'walks'), S.walks.price);
  assert.ok(improveRoads(sim, ['s1'], 'concrete'));
  assert.equal(sim.lots[4].suggested, worth('concrete'));
  assert.equal(sim.lots[0].suggested, worth('gravel'));
});

test('upgrading costs the difference and the double work, once, and never goes back down', () => {
  const sim = town('gravel'), cash = sim.cash;
  sim.town.roads.s0.cond = 30;
  const bill = R.upgradeBill(sim, ['s0', 's1'], 'asphalt');
  assert.equal(bill.ft, 800);
  assert.deepEqual(R.upgradeRoad(sim, ['s0', 's1'], 'asphalt'), ['s0', 's1']);
  assert.ok(Math.abs(cash - sim.cash - bill.cost) < 1e-6);
  assert.equal(sim.town.roads.s0.cond, 100);
  assert.equal(R.upgradeRoad(sim, ['s0'], 'chip'), null);
  assert.equal(R.upgradeRoad(sim, ['s0'], 'asphalt'), null);
  sim.cash = 10;
  assert.equal(R.upgradeRoad(sim, ['s0'], 'walks'), null);
  assert.equal(sim.log.reduce((a, x) => a + (x.c === 'roads' ? x.a : 0), 0), sim.ledger.roads);
});

test('a road with more homes than it is made for wears faster, and gravel gets dustier', () => {
  const sim = town('gravel', 40);
  assert.equal(R.roadUse(sim).s0, 40);
  const [busy, quiet] = [sim.town.roads.s0, sim.town.roads.s5];
  assert.equal(R.busyTimes(busy, 40), 40 / S.gravel.homes);
  assert.equal(R.busyTimes(quiet, 4), 1);
  assert.equal(R.busyTimes(busy, 4000), K.ROAD_BUSY_MAX);
  assert.ok(part(sim, 0, 'dust') < part(sim, 20, 'dust') && part(sim, 20, 'dust') < 0);
  assert.ok(complaints(sim).some((c) => c.key === 'dust'));
  busy.wear = quiet.wear = 1;
  advance(sim, 360);
  assert.ok(busy.cond < quiet.cond);
});

test('a worn road by the gate bothers everyone who drives over it', () => {
  const sim = town('asphalt');
  assert.equal(part(sim, 19, 'road'), 0);
  sim.town.roads.s0.cond = 20;
  assert.equal(part(sim, 19, 'road'), K.ROAD_MOOD);
});

test('fixing costs what the surface asks for', () => {
  const sim = town('chip'), cash = sim.cash;
  for (const r of Object.values(sim.town.roads)) r.cond = 40;
  assert.ok(townRequests(sim).some((q) => q.kind === 'repave'));
  assert.ok(R.repave(sim, 's0'));
  assert.equal(cash - sim.cash, 400 * S.chip.fix);
  assert.equal(sim.town.roads.s0.surface, 'chip');
});

test('older saves: roads were asphalt, and the nicer ones get sidewalks', () => {
  const sim = town('asphalt');
  for (const r of Object.values(sim.town.roads)) delete r.surface;
  sim.town.nice = { s1: true };
  delete sim.town.surface;
  upgradeSim(sim);
  assert.equal(sim.town.roads.s0.surface, 'asphalt');
  assert.equal(sim.town.roads.s1.surface, 'walks');
  assert.equal(sim.town.surface, 'asphalt');
  assert.equal(sim.town.nice, undefined);
});
