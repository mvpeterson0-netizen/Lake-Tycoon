import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/constants.js';
import { createSim, advance, buildPlant, requests, setRate, population, satisfaction } from '../src/sim.js';
import { ruleChange, ruleMod } from '../src/rules.js';
import { CHOICES, choiceOptions, effectLines, answerEffects } from '../src/choices.js';
import { mod, moodParts, waterMood, crowdMood, acresPerBoat, lakeUse, valueNow } from '../src/mood.js';
import * as T from '../src/town.js';
import { SCORES, sway, storyValue, askWeight } from '../src/story.js';
import { pack, apply } from '../src/save.js';
import { demandFor } from '../src/town.js';

const town = (n = 30, { homes = n, seed = 3, acres = 30, cash = 1e6 } = {}) => {
  const lots = Array.from({ length: n }, (_, i) => ({ id: i, seg: Math.floor(i / 4), active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true }));
  const sim = createSim({ cash, lots, seed, rules: true, damCost: 400000, acres });
  for (let i = 0; i <= n / 20; i++) { buildPlant(sim, 'water'); buildPlant(sim, 'power'); }
  for (let i = 0; i < homes; i++) { lots[i].sold = true; lots[i].home = { level: 1, occupied: true, unhappy: 0, taste: 0 }; }
  T.syncRoads(sim, Array.from({ length: Math.ceil(n / 4) }, (_, s) => ({ key: `s${s}`, ft: 400 })));
  return sim;
};
const ask = (sim, type, lots = []) => { const c = { id: 900, type, lots, names: lots.map((i) => `A${i + 1}`), h: 30, dam: 400000, luck: 1, day: sim.day, due: 99999 }; sim.town.choices = [c]; return c; };
const month = (sim) => advance(sim, 30);

test('every question has two to four answers, and none is plainly worse than another', () => {
  // Everything put on a "more is better" scale: money over the whole term, then each other effect on its own.
  const value = (o) => {
    const v = { cash: o.cash || 0, mood: o.mood || 0, water: o.water || 0, grow: o.grow ? 1 : 0, freedom: -(o.promise || 0), certain: o.gamble ? 0 : 1 };
    for (const [k, x] of Object.entries(o.known || {})) if (k !== 'buzz') v[k] = x; // lively or quiet is a matter of taste
    v.fuss = -([].concat(o.next || [])[1] ?? (o.next ? 1 : 0)) * 0.001;
    for (const [k, x] of Object.entries(o.sides || {})) v[k] = x;
    if (o.rule) { const d = ruleChange(o.rule[0], 'usual', o.rule[1], 30); Object.assign(v, d.sides); for (const [k, x] of Object.entries(d.mods)) v[k] = (k === 'sales' ? 1 : -1) * x * 24; v.cash += d.money * 24; }
    if (o.plus) v[o.plus] = 1;
    (o.taste || []).forEach((t, i) => { v[`taste${i}`] = t; });
    for (const [k, [x, n]] of Object.entries(o.mods || {})) {
      if (k === 'income') v.cash += x * n; else v[k] = (['traffic', 'incidents', 'powerCost', 'runoff'].includes(k) ? -1 : 1) * x * n;
    }
    if (o.gamble) for (const [e, p] of [[o.gamble.win, o.gamble.chance], [o.gamble.lose, 1 - o.gamble.chance]]) for (const [k, x] of Object.entries(value(e))) if (k !== 'certain') v[k] = (v[k] || 0) + x * p;
    return v;
  };
  for (const h of [5, 30, 200]) for (const [type, d] of Object.entries(CHOICES)) {
    const os = d.options({ h, dam: 400000, luck: 1, lots: [0, 1] });
    assert.ok(os.length >= 2 && os.length <= 4, type);
    assert.ok(!(os.at(-1).cash < 0), `${type}: the answer used when time runs out must be free`);
    const V = os.map(value);
    V.forEach((a, i) => V.forEach((b, j) => {
      if (i === j) return;
      const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
      assert.ok(keys.some((k) => (a[k] || 0) > (b[k] || 0) + 1e-9), `${type}: "${os[i].label}" is never better than "${os[j].label}" at ${h} homes`);
    }));
    for (const o of os) {
      assert.ok(effectLines(o, ['A1', 'A2']).every((t) => t && !/undefined|NaN/.test(t)));
      const e = answerEffects(o, ['A1', 'A2'], h);
      assert.ok(e.odds || (e.gains.length && e.costs.length), `${type}: "${o.label}" shows ${e.gains.length ? 'no cost' : 'no gain'}`);
    }
  }
});
test('about one thing a month asks for the player, on small and large lakes alike, never a flood', () => {
  for (const n of [15, 40, 120, 300]) {
    const sim = town(n, { acres: n * 0.8, cash: 1e8 });
    let asks = 0, busiest = 0, last = sim.town.nextId;
    for (let m = 0; m < 120; m++) {
      month(sim);
      const fresh = [...sim.town.incidents, ...sim.town.choices, ...sim.town.petitions].filter((x) => x.id >= last).length;
      last = sim.town.nextId; asks += fresh; busiest = Math.max(busiest, fresh);
      assert.ok(sim.town.choices.length <= K.CHOICE_MAX_OPEN);
      for (const c of sim.town.choices) c.day = Math.min(c.day, sim.day);
      for (const c of T.openChoices(sim)) assert.ok(T.choose(sim, c.id, 0) || T.choose(sim, c.id, c.options.length - 1));
      for (const i of sim.town.incidents) i.day = Math.min(i.day, sim.day);
      for (const i of T.openIncidents(sim)) T.sendCrew(sim, i.id);
      for (const w of T.wornRoads(sim)) T.repave(sim, w.key);
      T.payDamOrder(sim);
    }
    assert.ok(asks / 10 > 9 && asks / 10 < 18, `${n} homes: ${asks / 10} a year`);
    assert.ok(busiest <= 4, `${n} homes: ${busiest} in one month`);
  }
});
test('an answer moves money, mood and water, and its running changes end on time', () => {
  const sim = town();
  sim.town.water = 50;
  ask(sim, 'weeds');
  const [cut] = choiceOptions(sim.town.choices[0]), c = sim.cash;
  assert.ok(requests(sim).some((q) => q.kind === 'choice' && q.id === 900));
  assert.ok(T.choose(sim, 900, 0));
  assert.equal(sim.cash, c + cut.cash);
  assert.equal(sim.town.water, 56);
  assert.equal(T.choose(sim, 900, 0), false); // already answered
  ask(sim, 'daypass');
  T.choose(sim, 900, 0);
  assert.equal(sim.town.rules.guests, 'open');
  sim.town.rules.guests = 'usual';
  ask(sim, 'stand'); T.choose(sim, 900, 0);
  assert.equal(mod(sim, 'traffic'), 0.1);
  const rent = mod(sim, 'income');
  assert.ok(rent > 0);
  sim.town.choices = [];
  let earned = 0;
  for (let i = 0; i < 24; i++) { const before = mod(sim, 'income'); assert.ok(before >= rent); Object.assign(sim.town.story, { fish: 0, buzz: 0 }); month(sim); earned += sim.report.ledger.choiceIn; sim.town.choices = []; }
  assert.equal(earned, rent * 24);
  assert.equal(mod(sim, 'traffic'), 0);
});
test('an answer that costs more than the cash on hand is refused', () => {
  const sim = town();
  ask(sim, 'festival');
  sim.cash = 10;
  assert.equal(T.openChoices(sim)[0].options[0].can, false);
  assert.equal(T.choose(sim, 900, 0), false);
  assert.equal(T.choose(sim, 900, 2), true);
});
test('a question nobody answers settles as its last answer', () => {
  const sim = town();
  const c = ask(sim, 'freeze'); c.due = 0;
  month(sim);
  assert.equal(sim.town.choices.some((x) => x.id === 900), false);
  assert.ok(sim.town.sideMood.thrifty < -3 && sim.town.sideMood.lively === 0);
  assert.ok(sim.events.some((e) => e.type === 'choiceLapsed'));
});
test('a promise not to raise rates costs mood only when it is broken', () => {
  const sim = town();
  ask(sim, 'freeze'); T.choose(sim, 900, 1);
  setRate(sim, 'water', 0.004); month(sim);
  assert.ok(sim.town.promise);
  setRate(sim, 'water', 0.008);
  const before = sim.town.choiceMood;
  month(sim);
  assert.equal(sim.town.promise, null);
  assert.ok(sim.town.choiceMood < before - 6);
});
test('dam insurance pays its share of the failure bill', () => {
  for (const [i, share] of [[0, 0], [1, 0.5], [2, 1]]) {
    const sim = town();
    ask(sim, 'cover'); T.choose(sim, 900, i);
    const c = sim.cash;
    T.failDam(sim);
    assert.equal(c - sim.cash, 400000 * K.DAM_FAILURE_SHARE * share);
  }
});
test('a risky answer is settled later, sometimes well and sometimes badly', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const sim = town(10, { seed });
    ask(sim, 'power'); T.choose(sim, 900, 1);
    assert.equal(mod(sim, 'powerCost'), 0);
    month(sim);
    seen.add(mod(sim, 'powerCost'));
  }
  assert.deepEqual([...seen].sort(), [-0.12, 0.25]);
});
test('questions about lots only name homes they fit', () => {
  const sim = town(12);
  sim.lots.forEach((l, i) => { if (i % 2) l.row = 'B'; });
  let docks = 0;
  for (let m = 0; m < 240; m++) {
    month(sim);
    for (const c of sim.town.choices) {
      assert.ok(c.lots.every((id) => sim.lots[id].home));
      assert.equal(new Set(c.lots).size, c.lots.length);
      if (c.type === 'dock') { docks++; assert.notEqual(sim.lots[c.lots[0]].row, 'B'); }
    }
  }
  assert.ok(docks > 0);
});
test('boats crowd a small lake, and B lots add fewer boats than A lots', () => {
  const small = town(30, { acres: 8 }), big = town(30, { acres: 80 });
  assert.ok(moodParts(small, small.lots[0]).find((p) => p.key === 'crowded').value < -3);
  assert.equal(moodParts(big, big.lots[0]).some((p) => p.key === 'crowded'), false);
  const a = acresPerBoat(small);
  small.lots.forEach((l) => { l.row = 'B'; });
  assert.ok(acresPerBoat(small) > a);
  assert.equal(crowdMood(Infinity) === 0, true);
});
test('water quality sinks with many homes per acre and lifts or lowers mood', () => {
  assert.equal(waterMood(70), 0); assert.equal(waterMood(20), -10); assert.equal(waterMood(0), -10); assert.equal(waterMood(100), 5);
  const sim = town(30, { acres: 15 });
  for (let i = 0; i < 60; i++) { month(sim); sim.town.choices = []; }
  assert.ok(sim.town.water < 62);
  assert.ok(population(sim) > 0);
});
test('every B lot fits on a big lake and crowds a small one, and crowding costs mood, value and buyers', () => {
  const lots = [...Array(30).fill({ row: 'A' }), ...Array(30).fill({ row: 'B' })];
  assert.equal(lakeUse(60, lots).word, 'fine');
  const s = lakeUse(15, lots);
  assert.equal(s.word, 'crowded');
  assert.ok(s.mood < -15 && s.roomB >= 0);
  const fits = lakeUse(20, lots.slice(0, 30)).roomB;
  assert.equal(lakeUse(20, [...lots.slice(0, 30), ...Array(fits).fill({ row: 'B' })]).crowd, 0);
  assert.ok(lakeUse(20, [...lots.slice(0, 30), ...Array(fits + 1).fill({ row: 'B' })]).crowd > 0);
  const small = town(30, { acres: 8 }), big = town(30, { acres: 80 }), l = small.lots[0];
  assert.ok(valueNow(small, l) < valueNow(big, l) * 0.9);
  assert.ok(demandFor(small, l) < demandFor(big, l) * 0.9);
  assert.equal(valueNow(small, { ...l, row: 'B' }) > valueNow(small, l), true);
  small.lots.slice(15).forEach((x) => { x.home.occupied = false; });
  assert.ok(Math.abs(acresPerBoat(small) - 8 / (22.5 * 0.15)) < 1e-9); // empty homes count for half
});

const nexts = (o) => [o, o.gamble?.win, o.gamble?.lose].filter((e) => e?.next).map((e) => [].concat(e.next)[0]);
const ctx = (k = {}) => ({ h: 30, dam: 400000, luck: 1, lots: [0, 1], k });
test('every follow-up exists, can be reached, and is never asked out of the blue', () => {
  const led = new Set(Object.values(CHOICES).flatMap((d) => d.options(ctx({ fish: 5 })).flatMap(nexts)));
  for (const n of led) assert.ok(CHOICES[n]?.follow, `${n} is led to but is no follow-up`);
  for (const [type, d] of Object.entries(CHOICES)) if (d.follow) { assert.ok(led.has(type), `nothing leads to ${type}`); assert.ok(d.why, type); }
  const branching = Object.values(CHOICES).filter((d) => !d.follow && d.options(ctx()).some((o) => o.next || o.known || o.gamble)).length;
  assert.ok(branching >= 20);
  const sim = town(30);
  const seen = new Set();
  for (let m = 0; m < 240; m++) { month(sim); sim.town.story.queue = []; for (const c of sim.town.choices) seen.add(c.type); sim.town.choices = []; sim.town.incidents = []; }
  assert.ok(seen.size > 8 && [...seen].every((t) => !CHOICES[t].follow));
});
test('a good tournament brings a bigger club, a bad one a mess to clean up', () => {
  const led = { won: new Set(), lost: new Set() };
  for (let seed = 1; seed <= 60; seed++) {
    const sim = town(30, { seed });
    ask(sim, 'tournament'); T.choose(sim, 900, 0);
    const { won } = sim.town.gambles[0], fish = sim.town.story.fish;
    month(sim);
    assert.ok(won ? sim.town.story.fish > fish : sim.town.story.fish < fish);
    assert.ok(sim.events.some((e) => e.type === 'gamble' && e.say));
    for (const q of sim.town.story.queue) led[won ? 'won' : 'lost'].add(q.type);
    if (won && sim.town.story.queue.length) { // and the question really comes
      let came = false;
      for (let m = 0; m < 30 && !came; m++) { month(sim); came = sim.town.choices.some((c) => c.type === 'bigclub'); sim.town.choices = []; }
      assert.ok(came);
    }
  }
  assert.deepEqual([[...led.won], [...led.lost]], [['bigclub'], ['litter']]);
});
test('good fishing makes stocking worth more and lifts home values, without a word to the player', () => {
  const [plain] = CHOICES.fish.options(ctx()), [known] = CHOICES.fish.options(ctx({ fish: 6 }));
  assert.equal(plain.mods.income, undefined);
  assert.ok(known.mods.income[0] * known.mods.income[1] > -known.cash * 0.8);
  const sim = town(), v = valueNow(sim, sim.lots[0]);
  sim.town.story.fish = 6;
  assert.ok(valueNow(sim, sim.lots[0]) > v * 1.03);
  for (const d of Object.values(CHOICES)) for (const o of d.options(ctx())) {
    const { known: _k, next: _n, ...open } = o;
    assert.deepEqual(effectLines(o), effectLines(open));
  }
  assert.ok(askWeight(sim, 'tournament', CHOICES.tournament) > askWeight({ town: { story: { ...sim.town.story, fish: 0 } } }, 'tournament', CHOICES.tournament));
});
test('what a lake is known for levels off and fades', () => {
  const sim = town();
  for (let i = 0; i < 200; i++) sway(sim, { fish: 3, green: 3, trust: 3, buzz: -3 });
  assert.ok(SCORES.every((k) => Math.abs(sim.town.story[k]) <= 10));
  assert.ok(storyValue(sim) < 0.26);
  const top = sim.town.story.green;
  for (let i = 0; i < 48; i++) { month(sim); sim.town.choices = []; sim.town.gambles = []; sim.town.story.queue = []; }
  assert.ok(sim.town.story.green < top * 0.5);
});
test('the same two neighbors come back when their fight was never settled', () => {
  let back = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const sim = town(20, { seed });
    ask(sim, 'dispute', [2, 5]); T.choose(sim, 900, 0);
    for (let m = 0; m < 16; m++) { month(sim); const f = sim.town.choices.find((c) => c.type === 'feud'); if (f) { assert.deepEqual(f.lots, [2, 5]); assert.deepEqual(f.names, ['A3', 'A6']); back++; } sim.town.choices = []; }
  }
  assert.ok(back > 0 && back < 20);
});
test('an answer that suits one side costs another, and each household feels its own side', () => {
  const sim = town(6);
  ['lively', 'quiet', 'thrifty'].forEach((x, i) => { sim.lots[i].home.side = x; });
  const mood = () => sim.lots.slice(0, 4).map((l) => satisfaction(sim, l));
  const before = mood();
  ask(sim, 'bigclub'); T.choose(sim, 900, 0);
  const d = mood().map((v, i) => Math.round((v - before[i]) * 10) / 10);
  assert.ok(d[0] > 0 && d[1] < 0 && Math.abs(d[2]) < 1 && Math.abs(d[3]) < 1, String(d));
  assert.equal(sim.town.decided[0].how, 'Host the whole weekend');
});
test('a lake rule lasts, upsets whoever loses by it, and cannot be flipped back at once', () => {
  const sim = town(30, { acres: 12 });
  sim.lots.forEach((l, i) => { l.home.side = ['lively', 'quiet', 'thrifty'][i % 3]; });
  const acres = acresPerBoat(sim), before = JSON.stringify(sim.town), look = T.rulePreview(sim, 'boats', 'small');
  assert.equal(JSON.stringify(sim.town), before); // looking changes nothing
  assert.ok(look.leaving >= 0 && !look.on);
  assert.ok(T.setRule(sim, 'boats', 'small'));
  assert.ok(acresPerBoat(sim) > acres * 1.4);
  assert.ok(sim.town.sideMood.lively < -8 && sim.town.sideMood.quiet === 0);
  assert.equal(T.setRule(sim, 'boats', 'usual'), false);
  sim.day += 360;
  assert.ok(T.setRule(sim, 'boats', 'usual'));
  assert.equal(ruleMod(sim, 'traffic'), 0);
  for (const r of Object.values(K.LAKE_RULES)) for (const l of r.levels) if (l.id !== 'usual') assert.ok(Object.values(l.sides).some((v) => v < 0) && (Object.values(l.sides).some((v) => v > 0) || l.money?.[1] > 0), l.name);
});
test('visitor passes pay every month and show in the monthly report', () => {
  const sim = town(20, { acres: 80 });
  T.setRule(sim, 'guests', 'open');
  sim.town.choices = []; Object.assign(sim.town.story, { fish: 0, buzz: 0 });
  month(sim);
  assert.equal(sim.report.ledger.choiceIn, 200 + 24 * 20);
});
test('residents ask for what they lack, with who is for and who is against', () => {
  const sim = town(30, { acres: 8 });
  sim.lots.forEach((l, i) => { l.home.side = i < 20 ? 'quiet' : 'lively'; });
  const w = T.wishes(sim), boats = w.find((x) => x.id === 'boats');
  assert.ok(boats.homes >= 20 && boats.against === 10 && boats.open.rule === 'boats');
  assert.ok(w.every((x, i) => !i || x.homes <= w[i - 1].homes));
});
test('a save from before lakes were known for anything carries on', () => {
  const sim = town();
  for (let i = 0; i < 30; i++) month(sim);
  ask(sim, 'tournament');
  sim.town.gambles = [{ type: 'weeds', left: 1, won: false, win: {}, lose: { mood: -3, water: -9 }, text: 'Algae after the spraying' }]; // as the live version stores them
  for (const k of ['story', 'rules', 'ruleSet', 'sideMood', 'decided']) delete sim.town[k];
  for (const l of sim.lots) if (l.home) delete l.home.side;
  const game = { lots: sim.lots, segs: [], links: [], runs: [], sim };
  const s = JSON.parse(JSON.stringify(pack(game, { lat: 41, lon: -93, size: 4000, dam: null, ft: 20 }, { water: new Uint8Array(4), level: 1 })));
  const g2 = {};
  assert.equal(apply(g2, s, { applyPrices() {}, syncServices() {} }), null);
  assert.ok(SCORES.every((k) => g2.sim.town.story[k] === 0));
  assert.ok(T.openChoices(g2.sim)[0].options.length >= 3);
  assert.ok(g2.sim.lots.every((l) => !l.home?.occupied || K.SIDES[l.home.side]));
  assert.ok(T.choose(g2.sim, 900, 0));
  for (let i = 0; i < 60; i++) month(g2.sim);
  assert.ok(Number.isFinite(g2.sim.cash) && SCORES.every((k) => Number.isFinite(g2.sim.town.story[k])));
});
