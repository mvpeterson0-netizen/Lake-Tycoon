import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/constants.js';
import { createSim, advance, buildPlant, saleRate, mostSize } from '../src/sim.js';
import * as H from '../src/household.js';
import * as R from '../src/report.js';
import * as T from '../src/town.js';
import * as D from '../src/deals.js';
import { satisfaction, valueNow } from '../src/mood.js';
import { occupied } from '../src/simbase.js';

const make = (n = 14, cash = 600000) => {
  const lots = Array.from({ length: n }, (_, i) => ({ id: i, no: i + 1, seg: Math.floor(i / 4), cx: i * 10, cy: 0, active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true }));
  const sim = createSim({ cash, lots, seed: 4, rules: true, damCost: 400000, acres: 90 });
  buildPlant(sim, 'water'); buildPlant(sim, 'power');
  T.syncRoads(sim, [0, 1, 2, 3].map((s) => ({ key: `s${s}`, ft: 400 })));
  return sim;
};
/** Months of an owner who keeps up with the lots. */
const live = (sim, months) => { for (let i = 0; i < months; i++) { D.startAllWork(sim); for (const l of D.openSnags(sim)) D.answerSnag(sim, l.id, 0) || D.answerSnag(sim, l.id, 1); advance(sim, 30); } return sim; };

test('a buyer has a name, and the same household moves in and leads the report', () => {
  const sim = make(), l = sim.lots[0];
  D.sell(sim, l, 50000, 'test');
  const who = l.buyer.n;
  for (let i = 0; i < 40 && !l.home; i++) { if (!l.sold) return; live(sim, 1); }
  assert.equal(l.home.fam.n, who);
  assert.equal(l.buyer, undefined);
  const r = sim.history.find((x) => x.news?.some((e) => e.type === 'built' && e.lot === 0)), d = R.monthReport(sim, r.month);
  assert.ok(d.built.some((e) => e.lot === 0 && e.who === who && e.people === K.RESIDENTS[0]));
  assert.equal(d.built.reduce((a, e) => a + e.people, 0) - d.left.reduce((a, e) => a + e.people, 0), r.movedIn - r.movedOut);
  assert.equal(l.home.fam.since, r.month);
  assert.equal(l.story.at(-1).m, r.month, 'the lot tells the same month as the report');
});
test('house calls are few, and the right gift is worth more', () => {
  const sim = live(make(), 30), [a, b] = occupied(sim);
  a.home.fam.like = 'fishing'; b.home.fam.like = 'fishing';
  a.home.taste = b.home.taste = -10;
  const mood = (l) => satisfaction(sim, l), was = [mood(a), mood(b)], cash = sim.cash;
  assert.ok(H.visit(sim, a.id) && a.home.fam.knows && !H.visit(sim, a.id));
  assert.equal(sim.cash, cash, 'stopping by is free');
  assert.ok(H.giveGift(sim, a.id, 'map').liked);
  assert.equal(H.giveGift(sim, b.id, 'oak').liked, false);
  assert.ok(mood(a) - was[0] > 3 * (mood(b) - was[1]));
  assert.equal(sim.cash, cash, 'gifts are things, not money');
  assert.equal(H.giveGift(sim, a.id, 'pie'), false, 'one gift a year');
  assert.equal(H.callsLeft(sim), K.CALLS_PER_MONTH - 3);
  live(sim, 1);
  assert.equal(H.callsLeft(sim), K.CALLS_PER_MONTH);
});
test('a promise kept brings goodwill, a broken one costs more than it gave', () => {
  const run = (fix) => {
    const sim = live(make(), 30), l = occupied(sim)[0], f = l.home.fam;
    f.warm = 0; f.vow = undefined; sim.rates.water = sim.rates.power = K.FAIR_RATE_TOTAL;
    assert.equal(H.gripe(sim, l).key, 'rates');
    assert.ok(H.vow(sim, l.id) && !H.vow(sim, l.id));
    assert.equal(f.warm, K.VOW.warm);
    if (fix) sim.rates.water = sim.rates.power = K.FAIR_RATE_TOTAL / 2;
    let kept = null;
    for (let i = 0; i < K.VOW.months + 1 && kept == null; i++) { live(sim, 1); const e = sim.report.news.find((x) => x.type.startsWith('vow') && x.lot === l.id); if (e) kept = [e.type, i, f.warm]; if (l.home.fam !== f) return null; }
    return kept;
  };
  const good = run(true), bad = run(false);
  assert.equal(good[0], 'vowKept'); assert.equal(good[1], 0); assert.ok(good[2] > K.VOW.warm);
  if (bad) { assert.equal(bad[0], 'vowBroken'); assert.equal(bad[1], K.VOW.months - 1); assert.ok(bad[2] < -4); }
});
test('favors use up goodwill', () => {
  const sim = live(make(20), 18), l = occupied(sim)[0], f = l.home.fam;
  f.warm = 3;
  assert.equal(H.askFavor(sim, l.id, 'show'), false, 'not from people who hardly know you');
  f.warm = 10;
  const to = H.lotToShow(sim, l);
  if (to) { const was = saleRate(sim, to); assert.ok(H.askFavor(sim, l.id, 'show')); assert.ok(saleRate(sim, to) > was); assert.equal(f.warm, 6); }
  f.warm = 10;
  const mood = sim.town.choiceMood;
  assert.ok(H.askFavor(sim, l.id, 'speak') && !H.askFavor(sim, l.id, 'speak'));
  assert.ok(sim.town.choiceMood > mood && f.warm === 5);
});
test('plans for a house change once, each with a price', () => {
  const plan = (what) => {
    const sim = make();
    let l;
    for (let i = 0; i < 40 && !l; i++) { live(sim, 1); l = sim.lots.find((x) => x.build && !x.snag); }
    const was = { until: l.build.until, level: l.build.level, cash: sim.cash, liking: l.liking || 0 }, most = mostSize(sim, l);
    assert.ok(H.changePlan(sim, l.id, what, most), what);
    assert.equal(H.changePlan(sim, l.id, 'keep', most), false, 'once');
    return { months: Math.round((l.build.until - was.until) / 30), up: l.build.level - was.level, cost: was.cash - sim.cash, liking: (l.liking || 0) - was.liking, trees: !!l.extra?.trees };
  };
  assert.deepEqual(plan('bigger'), { months: 2, up: 1, cost: 0, liking: -4, trees: false });
  assert.deepEqual(plan('keep'), { months: 1, up: 0, cost: 0, liking: 0, trees: true });
  assert.deepEqual(plan('hurry'), { months: -1, up: 0, cost: K.PLANS.hurry.cost, liking: -3, trees: false });
});
test('an open house brings buyers for a while, shade trees stay', () => {
  const sim = make(), l = sim.lots[3], before = saleRate(sim, l);
  l.price = l.suggested * 1.5;
  const slow = saleRate(sim, l);
  assert.ok(H.openHouse(sim, 3) && !H.openHouse(sim, 3));
  assert.ok(saleRate(sim, l) > slow * 1.3 && before > slow);
  sim.day += 30 * K.OPEN_HOUSE.months;
  assert.ok(Math.abs(saleRate(sim, l) - slow) < 1e-9);
  assert.ok(H.plantTrees(sim, 3) && !H.plantTrees(sim, 3));
  assert.ok(saleRate(sim, l) > slow);
  const t = live(make(), 30), h = occupied(t)[0], v = valueNow(t, h);
  H.plantTrees(t, h.id);
  assert.ok(valueNow(t, h) > v);
});
test('looking after people changes no dice', () => {
  const a = live(make(), 24), b = make();
  H.follow(b, 2);
  live(b, 24);
  assert.equal(a.town.dice, b.town.dice);
  assert.equal(Math.round(a.cash), Math.round(b.cash));
  assert.ok(b.report.stars.some((s) => s.lot === 2));
});
test('a tournament has winners, and good fishing means bigger fish', () => {
  const best = (fish) => {
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      const sim = live(make(), 14);
      sim.town.story.fish = fish; sim.town.told += i * 7;
      sim.town.shows = [{ type: 'tournament', opt: 1, from: sim.day + 2, until: sim.day + 26 }];
      live(sim, 1);
      const e = sim.report.news.filter((x) => x.type === 'result');
      assert.equal(e.length, 1);
      assert.ok(e[0].places.every((p, j) => p.lot != null && (!j || p.lb <= e[0].places[j - 1].lb)), 'residents only');
      sum += e[0].places[0].lb;
      live(sim, 1);
      assert.ok(!sim.report.news.some((x) => x.type === 'result'), 'told once');
    }
    return sum / 12;
  };
  assert.ok(best(8) > best(-5) + 1.5);
});
test('the year adds up to its twelve months, and an unanswered question counts as missed', () => {
  const sim = live(make(), 36), y = R.yearReport(sim, 2), sum = (f) => y.months.reduce((a, r) => a + f(r), 0);
  assert.equal(y.months.length, 12);
  assert.ok(Math.abs(y.sums.net - sum((r) => r.net)) < 1e-6);
  assert.equal(y.pop[1] - y.pop[0], sum((r) => r.movedIn - r.movedOut + (r.news || []).reduce((a, e) => a + (e.type === 'grew' ? e.people : 0), 0)));
  assert.equal(sim.town.years.length, 3);
  assert.equal(y.kept.y, 2);
  assert.ok(R.yearReport(sim, 3) === null);
  assert.ok(sim.town.years.some((k) => k.missed > 0));
  assert.ok(sim.history.filter((r) => r.news).length <= 12, 'details are kept for a year only');
  assert.ok(sim.history.flatMap((r) => (r.news ? R.monthReport(sim, r.month).missed : [])).length > 0);
});
test('a save from before households gets names', () => {
  const sim = live(make(), 20);
  for (const l of sim.lots) { delete l.buyer; delete l.story; if (l.home) delete l.home.fam; }
  delete sim.news; for (const r of sim.history) delete r.news;
  T.upgradeSim(sim, { rules: true });
  assert.ok(occupied(sim).every((l) => l.home.fam.n && l.home.fam.since === null));
  assert.equal(R.monthReport(sim, sim.report.month).detail, false);
  live(sim, 2);
  assert.ok(sim.report.news);
});
