// Plays real test lakes for many years with a simple but sensible player, to check the rules in src/town.js.
//   node tools/town-run.mjs <lakes.json> [games per case] [years]
// lakes.json: [{ name, h, spent, move, lake: { damCost, acres }, lots: [{ acres, suggested, need }], segs, links }], as measured
// in the browser: with `b` (the B lots that fit) at today's prices, otherwise when a lot sold at $60k an acre and dam fill cost $15 a cubic yard; both are rescaled to today's constants.
import fs from 'node:fs';
import * as K from '../src/constants.js';
import { createSim, advance, buildPlant, spend, full, population, requests, acceptOffer, meanSatisfaction } from '../src/sim.js';
import { acresPerBoat } from '../src/mood.js';
import * as T from '../src/town.js';
import { choiceOptions } from '../src/choices.js';
import { SCORES, storyValue } from '../src/story.js';

import { CHOICES as CH } from '../src/choices.js';
const [file, N = 20, YEARS = 20] = process.argv.slice(2);
const damK = K.COST_PER_YD3_FILL / 15, lotK = K.LOT_PRICE_PER_ACRE / 60000;
const lakes = JSON.parse(fs.readFileSync(file)).sort((a, b) => a.name.localeCompare(b.name) || a.h - b.h);
const today = (s) => !!s.b; // measured at today's prices, with the B lots that fit in `b`
const startCost = (s) => (today(s) ? s.spent : s.spent - s.lake.damCost * (1 - damK));
const damOf = (s) => (today(s) ? s.lake.damCost + (s.lake.spillCost || 0) : s.lake.damCost * damK);
/** Which answer a player with one idea in mind picks: `want` weighs what the lake gets known for, cash and mood. */
function wanted(sim, id, want) {
  const c = sim.town.choices.find((x) => x.id === id), h = c.h;
  const worth = (o) => (want.cash || 0) * ((o.cash || 0) + (o.mods?.income ? o.mods.income[0] * o.mods.income[1] : 0)) / (300 + 30 * h) + (want.mood || 0) * (o.mood || 0) +
    Object.entries(o.known || {}).reduce((a, [k, v]) => a + (want[k] || 0) * v, 0) + (o.gamble ? o.gamble.chance * worth(o.gamble.win) + (1 - o.gamble.chance) * worth(o.gamble.lose) : 0);
  const w = choiceOptions(c).map(worth);
  return w.indexOf(Math.max(...w));
}
const med = (a, p = 0.5) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)];

function lakeLots(s) {
  const seen = {};
  for (const l of s.lots) for (const k of l.need) seen[k] = (seen[k] || 0) + 1;
  return s.lots.map((l, i) => {
    const own = l.need.filter((k) => k[0] === 's').sort((a, b) => seen[a] - seen[b])[0]; // its own stretch serves the fewest lots
    const v = Math.round((l.suggested * (today(s) ? 1 : lotK)) / 500) * 500;
    return { id: i, acres: l.acres, need: l.need.map((k) => `0${k}`), seg: own ? +own.slice(1) : -1, active: true, suggested: v, price: v };
  });
}

function play(s, o, seed) {
  const cash0 = K.STARTER_GRANT - startCost(s);
  const sim = createSim({ cash: cash0, lots: lakeLots(s), seed, rules: o.rules !== false, damCost: damOf(s), acres: s.lake.acres });
  if (o.b) { // the first share of the real B lots, spread along the road, with their land paid on day one (measured at 40% of the lakefront price)
    const add = s.b.filter((_, i) => Math.floor((i + 1) * o.b) > Math.floor(i * o.b));
    for (const l of lakeLots({ ...s, lots: add.map((x) => ({ ...x, suggested: (x.suggested * K.B_PRICE_FACTOR) / 0.4 })) })) sim.lots.push({ ...l, id: sim.lots.length, row: 'B', no: sim.lots.length, sold: false, home: null, listedMonths: 0 });
    spend(sim, 'land', add.reduce((a, l) => a + l.acres * K.B_LAND_COST_PER_ACRE, 0));
  }
  if (o.bLots) for (let i = 0; i < s.lots.length * 0.7; i++) sim.lots.push({ ...sim.lots[i], id: sim.lots.length, row: 'B', acres: 0.4, suggested: 24000, price: 24000, home: null });
  const sites = [s], built = new Set(), lined = new Set();
  const it = (k) => { const S = sites[+k[0]], i = +k.slice(2); return k[1] === 'l' ? S.links[i] : S.segs[i]; };
  const roadC = (k) => it(k).ft * K.ROAD_COST_PER_FT + it(k).extra, lineC = (k) => it(k).ft * (K.WATER_LINE_PER_FT + K.POWER_LINE_PER_FT);
  const sync = () => {
    for (const l of sim.lots) { l.roadOk = l.need.every((k) => built.has(k)); l.water = l.power = l.roadOk && sim.plants.water > 0 && l.need.every((k) => lined.has(k)); }
    T.syncRoads(sim, [...built].map((k) => ({ key: k[1] === 's' ? `s${+k[0] * 1000 + +k.slice(2)}` : k, ft: it(k).ft })));
  };
  const out = { yr: [], low: cash0, choices: 0, left: 0, borrowed: 0, grants: [], expandedAt: null, ops: [], minorCost: 0, orders: 0, petitions: 0, offers: 0, repaved: 0, seen: new Set(), asks: [], id: 1, offer: 1 };
  if (o.loan) { const a = Math.min(o.loan, T.loanRoom(sim)); out.room = T.loanRoom(sim); T.borrow(sim, a); out.borrowed = a; }
  const keep = 40000;
  for (let m = 0; m < YEARS * 12; m++) {
    const market = () => sim.lots.filter((l) => l.roadOk && !l.sold).length;
    if (!sim.plants.water && sim.cash >= 2 * K.PLANT_COST.water + keep) { buildPlant(sim, 'water'); buildPlant(sim, 'power'); sync(); }
    for (let g = 0; g < 200 && market() < 12; g++) {
      let b = null; const lines = sim.plants.water > 0;
      for (const l of sim.lots) {
        if (l.roadOk && (l.water || !lines)) continue;
        const ks = l.need.filter((k) => !built.has(k)), ls = lines ? l.need.filter((k) => !lined.has(k)) : [];
        const c = ks.reduce((a, k) => a + roadC(k), 0) + ls.reduce((a, k) => a + lineC(k), 0);
        if (!b || c < b.c) b = { c, ks, ls };
      }
      if (!b || (!lines && market() >= 4)) break;
      // Short of cash with nothing to sell: borrow for the next road if the bank allows it.
      if (sim.town && o.borrow !== false && !market() && sim.cash - b.c < keep) {
        const need = Math.max(K.LOAN_MIN, Math.ceil((b.c + keep - sim.cash) / 1000) * 1000);
        if (T.borrow(sim, need)) out.borrowed += need;
      }
      if (sim.cash - b.c < (market() ? keep : 0)) break;
      for (const k of b.ks) { spend(sim, 'roads', roadC(k)); built.add(k); }
      for (const k of b.ls) { spend(sim, 'lines', lineC(k)); for (const u of ['water', 'power']) sim.lineFt[u] += it(k).ft; lined.add(k); }
      sync();
    }
    for (const k of ['water', 'power']) if (sim.plants[k] && full(sim, k) && sim.lots.some((l) => l.sold && !l.home && l.water) && sim.cash > K.PLANT_COST[k] + keep) buildPlant(sim, k);
    for (const l of sim.lots) if (!l.sold) l.price = sim.cash < 80000 ? Math.round((l.suggested * 0.7) / 500) * 500 : l.suggested;
    if (sim.cash < 80000) for (const f of [...sim.offers]) acceptOffer(sim, f.id);
    const t = sim.town;
    if (t) {
      T.setDamUpkeep(sim, o.upkeep || 'standard');
      if (o.services && m >= 24) for (const k of Object.keys(K.SERVICES)) if (sim.cash > K.SERVICES[k].cost + 100000) T.buildService(sim, k);
      if (o.rate && m >= 48) { sim.rates.water = (o.rate * 5) / 12; sim.rates.power = (o.rate * 7) / 12; }
      if (o.assess && o.need && m === 60) t.dam.order = { cost: t.dam.cost * K.DAM_ORDER_SHARE, month: m };
      if (o.assess && m >= 60 && (m - 60) % (o.every || 999) === 0) T.assess(sim, o.need ? 'dam' : 'lakefront', o.assess);
      if (o.fail === m) T.failDam(sim);
      if (sim.cash < 0 && o.borrow !== false && T.loanRoom(sim) >= K.LOAN_MIN) { const a = Math.min(T.loanRoom(sim), Math.max(K.LOAN_MIN, 50000 - sim.cash)); if (T.borrow(sim, a)) out.borrowed += a; }
      if (!o.careless) {
        if (t.dam.order && T.payDamOrder(sim)) out.orders++;
        for (const w of T.wornRoads(sim)) if (sim.cash > 60000 && T.repave(sim, w.key) && m >= 60 && m < 120) out.repaved++;
      }
      const next = o.expand && !T.expanding(sim) && o.expand[t.expansions.length];
      if (next) {
        const cur = sites.at(-1), acres = (S) => S.lots.reduce((a, l) => a + l.acres, 0);
        const dam = damOf(next), land = (Math.max(0, next.lake.acres - cur.lake.acres) + Math.max(0, acres(next) - acres(cur))) * K.LAND_COST_PER_ACRE + K.SITE_FIXED_COST;
        const award = Math.min(K.EXPANSION_GRANTS[t.expansions.length].max, dam * K.EXPANSION_GRANT_SHARE);
        if (sim.cash > dam + land + 150000 - (t.peakPop >= K.EXPANSION_GRANTS[t.expansions.length].opens ? award / 3 : 0) && T.startExpansion(sim, { damCost: dam, landCost: land, acres: next.lake.acres })) {
          (out.expandedAt ??= []).push(m); sites.push(next); out.waitLots = true;
        }
      }
      if (out.waitLots && !T.expanding(sim)) {
        out.waitLots = false;
        const i = sites.length - 1, more = lakeLots(sites[i]).slice(-(sites[i].lots.length - sites[i - 1].lots.length));
        for (const l of more) { l.need = l.need.map((k) => `${i}${k.slice(1)}`); if (l.seg >= 0) l.seg += i * 1000; }
        T.addLots(sim, more); sync();
      }
    }
    let r;
    for (let d = 0; d < 30; d += 5) { // crews go out within a few days
      [r] = advance(sim, 5).concat(r || []);
      if (t && !o.careless) for (const i of T.openIncidents(sim)) if (T.sendCrew(sim, i.id)) out.choices++;
      if (t) for (const c of T.openChoices(sim)) {
        const n = c.options.length, dice = (Math.imul(c.id * 31 + seed, 2654435761) >>> 0) / 4294967296;
        if (o.log) o.log.push([m, c.type]);
        const i = o.force?.[c.type] ?? (o.want ? wanted(sim, c.id, o.want) : null) ?? { first: 0, middle: 1, last: n - 1, random: Math.floor(dice * n) }[o.answers || 'random'];
        if (!T.choose(sim, c.id, i)) T.choose(sim, c.id, n - 1);
      }
      if (m >= 60 && m < 120) for (const f of sim.offers) if (!out.seen.has(f.id)) { out.seen.add(f.id); out.offers++; }
    }
    if (t) {
      // everything that asked for the player this month, by kind
      const a = { crews: t.incidents.filter((x) => x.id >= out.id).length, choices: t.choices.filter((x) => x.id >= out.id).length, petitions: t.petitions.filter((x) => x.id >= out.id).length, offers: sim.nextOffer - out.offer, repave: T.repaveDue(sim) && !out.due ? 1 : 0, build: (r.ledger.roads > 0) + (r.ledger.lines + r.ledger.plants > 0) };
      out.id = t.nextId; out.offer = sim.nextOffer; out.due = T.repaveDue(sim); out.asks.push(a); out.water = t.water; out.known = SCORES.map((x) => t.story[x]); out.value = storyValue(sim);
    }
    out.ops.push(r.operating); out.left += r.movedOut; out.low = Math.min(out.low, sim.cash);
    for (const k of ['crews', 'repave', 'damUpkeep', 'inspections', 'damOrders']) out.minorCost += r.ledger[k];
    for (const e of sim.events.filter((x) => x.day === sim.day)) {
      if (e.type === 'grant') out.grants.push([e.id, e.part, m + 1]);
      if (e.type === 'petition') out.petitions++;
      if (e.type === 'damFailed') out.failed = true;
    }
    if (sim.over) { out.over = m + 1; break; }
    if (m % 12 === 11) out.yr.push({ cash: sim.cash, pop: r.pop, op: out.ops.slice(-12).reduce((a, v) => a + v, 0) / 12, todo: requests(sim).length, debt: sim.town ? T.debt(sim) : 0, mood: meanSatisfaction(sim), boat: acresPerBoat(sim), aEmpty: sim.lots.filter((l) => l.row !== 'B' && l.home && !l.home.occupied).length });
  }
  for (let m = 11; m < out.ops.length; m++) { const a = out.ops.slice(m - 11, m + 1).reduce((x, y) => x + y, 0); if (a > 0) out.pos ??= m + 1; else out.pos = null; }
  return out;
}

const CASES = {
  'older rules only': { rules: false }, normal: {}, 'never borrows': { borrow: false }, 'ignores every task': { careless: true }, 'minimal upkeep': { upkeep: 'minimal' }, 'extra upkeep': { upkeep: 'extra' },
  'all services': { services: true }, 'rates 1.5%': { rate: 0.015 }, 'services + 1.5%': { services: true, rate: 0.015 }, 'loan 250k day one': { loan: 250000 }, 'borrows the most': { loan: Infinity }, 'charge 2% y5': { assess: 0.02 }, 'charge 2% needed': { assess: 0.02, need: true }, 'charge 2% yearly': { assess: 0.02, every: 12 },
  'answers first': { answers: 'first' }, 'answers middle': { answers: 'middle' }, 'answers last': { answers: 'last' }, 'with B lots': { bLots: true }, 'dam fails y3': { fail: 36 }, 'dam fails y10': { fail: 120 }, expands: { expand: true },
};
const k = (v) => (v == null ? '-' : `${Math.round(v / 1000)}k`);
/** Average asks a game year between two months, and what they were: total (choices/crews/other), busiest month in brackets. */
function asksIn(R, a, b) {
  const all = R.flatMap((r) => r.asks.slice(a, b)), yr = (f) => ((all.reduce((s, x) => s + f(x), 0) / Math.max(1, all.length)) * 12).toFixed(1);
  const sum = (x) => Object.values(x).reduce((s, v) => s + v, 0);
  return `${yr(sum)} (${yr((x) => x.choices)}/${yr((x) => x.crews)}/${yr((x) => sum(x) - x.choices - x.crews)}) [${Math.max(0, ...all.map(sum))}]`;
}
/** How alike the games of one player on one lake are: the share of their 5th to 30th questions that match, place by place. */
const alike = (logs) => { let same = 0, n = 0; for (let i = 1; i < logs.length; i++) for (let j = 4; j < 30; j++) { n++; if (logs[i][j] && logs[i][j][1] === logs[i - 1][j]?.[1]) same++; } return Math.round((100 * same) / Math.max(1, n)); };
const only = process.env.CASES?.split(',');
if (process.env.ANSWERS) { // compare the answers to each question: the rest are answered at random, and only one question is pinned
  const { CHOICES } = await import('../src/choices.js');
  const use = lakes.filter((l) => l.lots.length >= 12 && K.STARTER_GRANT - startCost(l) > 150000).filter((l, i) => i % 3 === 0).slice(0, 6);
  for (const type of process.env.ANSWERS === 'all' ? Object.keys(CHOICES) : process.env.ANSWERS.split(',')) {
    const c = { h: 30, dam: 400000, luck: 1, lots: [0, 1] };
    const rows = CHOICES[type].options(c).map((x, i) => [0, 0.015].map((rate) => {
      const R = use.flatMap((s) => Array.from({ length: +N }, (_, j) => play(s, { force: { [type]: i }, rate }, j + 1)));
      const avg = (f) => R.reduce((a, r) => a + f(r), 0) / R.length;
      return [avg((r) => r.yr.at(-1)?.cash || 0), avg((r) => r.yr.reduce((a, y) => a + y.pop, 0) / r.yr.length)];
    }));
    console.log(type.padEnd(11), rows.map((r) => r.map(([cash, pop], j) => `${Math.round((cash - rows[0][j][0]) / 1000)}k ${(pop - rows[0][j][1]).toFixed(1)}p`).join(' / ')).join('  |  '));
  }
  process.exit();
}
if (process.env.STORY) { // players who each want a different lake: do they get one, and does every way pay?
  const WAYS = { random: null, angler: { fish: 1, cash: 0.1 }, party: { buzz: 1, cash: 0.1 }, quiet: { buzz: -1, mood: 0.1 }, steward: { trust: 1, green: 1, mood: 0.1 }, 'cash first': { cash: 1 }, 'never answers': 'last' };
  const use = lakes.filter((l) => l.lots.length >= 12 && K.STARTER_GRANT - startCost(l) > 150000).filter((l, i) => i % 5 === 0).slice(0, +process.env.STORY || 8);
  const all = {};
  for (const s of use) {
    console.log(`\n${s.name} ${s.h}ft ${s.lake.acres.toFixed(0)}ac ${s.lots.length} lots`);
    for (const [name, w] of Object.entries(WAYS)) {
      const logs = [], R = Array.from({ length: +N }, (_, i) => { const log = []; logs.push(log); return play(s, { log, ...(w === 'last' ? { answers: 'last' } : w ? { want: w } : {}) }, i + 1); });
      const net = R.map((r) => (r.yr.at(-1)?.cash ?? 0) - (r.yr.at(-1)?.debt ?? 0)), pop = R.map((r) => r.yr.at(-1)?.pop ?? 0), v = R.map((r) => r.value * 100);
      const row = { net: med(net), pop: med(pop) }; (all[name] ??= []).push(row);
      console.log(`${name.padEnd(14)} cash ${k(med(net, 0.1))}/${k(row.net)}/${k(med(net, 0.9))} pop ${med(pop, 0.1)}/${row.pop}/${med(pop, 0.9)} op ${Math.round(med(R.map((r) => r.yr.at(-1)?.op ?? 0)))} mood ${Math.round(med(R.map((r) => r.yr.at(-1)?.mood ?? 0)))} bust ${R.filter((r) => r.over).length} known ${SCORES.map((x, i) => `${x} ${med(R.map((r) => r.known[i])).toFixed(1)}`).join(' ')} value ${med(v, 0.1).toFixed(1)}/${med(v).toFixed(1)}/${med(v, 0.9).toFixed(1)}% asks/yr ${asksIn(R, 60, 180)} follow-ups ${Math.round((100 * logs.flat().filter(([, t]) => CH[t].follow).length) / Math.max(1, logs.flat().length))}% kinds ${new Set(logs.flat().map((x) => x[1])).size} alike ${alike(logs)}%`);
    }
  }
  console.log('\nshare of lakes where each way is best: ' + Object.keys(all).map((n) => `${n} cash ${use.filter((_, i) => Object.values(all).every((a) => a[i].net <= all[n][i].net)).length} people ${use.filter((_, i) => Object.values(all).every((a) => a[i].pop <= all[n][i].pop)).length}`).join(' | '));
  process.exit();
}
if (process.env.BLOTS) { // no, half or every B lot on each lake that can afford them
  for (const s of lakes.filter((l) => l.b?.length)) {
    const land = s.b.reduce((a, l) => a + l.acres * K.B_LAND_COST_PER_ACRE, 0), left = K.STARTER_GRANT - startCost(s);
    if (left < land + 50000) continue;
    const boats = (b) => s.lots.length * K.BOATS_OUT.A + b * K.BOATS_OUT.B;
    const out = [0, 0.5, 1].map((b) => {
      const R = Array.from({ length: +N }, (_, i) => play(s, { b }, i + 1)), y = (n, f) => med(R.map((r) => r.yr[n - 1]?.[f] ?? 0));
      return { bust: R.filter((r) => r.over).length, ac: s.lake.acres / boats(Math.floor(s.b.length * b)), pop: y(10, 'pop'), cash: y(10, 'cash') - y(10, 'debt'), cash20: y(+YEARS, 'cash') - y(+YEARS, 'debt'), op: y(10, 'op'), mood: y(10, 'mood'), empty: y(10, 'aEmpty') };
    });
    const best = (f) => ['none', 'half', 'all'][out.reduce((a, r, i) => (r[f] > out[a][f] ? i : a), 0)];
    console.log(`${s.name.padEnd(16)} ${String(s.h).padStart(2)}ft ${s.lake.acres.toFixed(0).padStart(3)}ac A${s.lots.length} B${s.b.length}`.padEnd(38),
      out.map((r) => `${r.ac.toFixed(1)}ac/boat pop ${r.pop} cash ${k(r.cash)} y${YEARS} ${k(r.cash20)} op ${Math.round(r.op)} mood ${Math.round(r.mood)} emptyA ${r.empty}${r.bust ? ` BUST ${r.bust}` : ''}`).join(' | '), `| best: pop ${best('pop')}, cash ${best('cash20')}`);
  }
  process.exit();
}
for (const name of [...new Set(lakes.map((l) => l.name))]) {
  const all = lakes.filter((l) => l.name === name && l.lots.length >= 12);
  const fits = all.filter((l) => K.STARTER_GRANT - startCost(l) > 0);
  if (fits.length < 2) continue;
  const small = fits.reduce((a, b) => (Math.abs(startCost(b) - 0.28 * K.STARTER_GRANT) < Math.abs(startCost(a) - 0.28 * K.STARTER_GRANT) ? b : a)), large = fits.at(-1);
  for (const [tag, s] of [['small', small], ['large', large]]) {
    console.log(`\n## ${name}, ${tag}: ${s.h} ft, ${s.lots.length} lots, dam ${k(damOf(s))}, left ${k(K.STARTER_GRANT - startCost(s))}`);
    for (const [cn, c] of Object.entries(CASES)) {
      if (only && !only.includes(cn)) continue;
      const o = { ...c };
      if (o.expand) { let n = s.lots.length; o.expand = all.filter((l) => l.h > s.h && (l.lots.length >= n + 8 ? (n = l.lots.length, true) : false)); if (!o.expand.length) continue; }
      const R = Array.from({ length: +N }, (_, i) => play(s, o, i + 1));
      const y = (n, f) => med(R.map((r) => r.yr[n - 1]?.[f] ?? 0));
      const g = (id, p) => med(R.map((r) => r.grants.find((x) => x[0] === id && x[1] === p)?.[2] ?? 999));
      console.log(`${cn.padEnd(19)} bust ${R.filter((r) => r.over).length} low ${k(med(R.map((r) => r.low)))} profit from mo ${med(R.map((r) => r.pos ?? 999))} op/mo y5/10/20 ${[5, 10, 20].map((n) => Math.round(y(n, 'op'))).join('/')} pop ${[2, 5, 10, 20].map((n) => y(n, 'pop')).join('/')} cash ${[2, 5, 10, 20].map((n) => k(y(n, 'cash'))).join('/')} left ${med(R.map((r) => r.left))} borrowed ${k(med(R.map((r) => r.borrowed)))}` +
        (o.rules === false ? '' : ` settle mo ${[1, 2, 3].map((p) => g('settlement', p)).join('/')} petitions ${med(R.map((r) => r.petitions))} water ${Math.round(med(R.map((r) => r.water ?? 0)))} asks/yr ${[[0, 24], [24, 60], [60, 120], [120, 240]].map(([a, b]) => asksIn(R, a, b)).join(' ; ')}${o.loan ? ` room ${k(R[0].room)}` : ''}`) +
        (o.expand ? ` | expanded mo ${[0, 1, 2].map((i) => med(R.map((r) => r.expandedAt?.[i] ?? 999))).join('/')} exp1 parts ${[1, 2, 3].map((p) => g('expansion1', p)).join('/')}` : ''));
    }
  }
}
