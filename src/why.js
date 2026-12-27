// What is behind each figure on the main screens: one explain() per value, with this lake's real numbers. The cards are drawn by explain.js.
// The values themselves are wrapped with tap() where the tables are made (plan.js, townui.js). Marina and restaurant figures live in marinaui.js.
import { explain } from './explain.js';
import { game, activeLots, activeSegs, activeLinks, segCost, linkCost, platTotals, purchaseTotal, startEstimate, missingFor, firstLot, growTotal, growLines, monthRows, meanMood, linesAll, lineRate } from './plan.js';
import { exact, fmt, money, percent, count } from './format.js';
import * as K from './constants.js';
import { landCost, lotName, openCost } from './economy.js';
import { monthLabel, dateLabel, HOME_SIZE } from './sim.js';
import { occupied, population, homesOn, capacity, homeValue, townPrice, costTimes } from './simbase.js';
import { crowdNow, crowdValue, waterValue, valueNow, propertyValue, moodSummary, moodContext, moodParts, satisfaction, damGrade, BASE_MOOD } from './mood.js';
import { storyValue } from './story.js';
import { marinaValue } from './marina.js';
import { debt, loanTerms, loanRoom, nearLeaving, assessPreview, growGrant, sideMoods } from './town.js';
import { recurring, status } from './flows.js';
import { landPrice } from './lots.js';
import { lotWork } from './deals.js';
import { wishes } from './widelots.js';
import { roadKey, roadUse, surfacePrice, surfaceOf, busyTimes, wearRate } from './roads.js';
import { yearsGood } from './roadui.js';
import { MOOD_NAMES, failCost, ui } from './townui.js';

/** The lake on screen, set by site.js. */
export const at = { lake: () => null };
const sim = () => game.sim;
const lakeOk = () => { const l = at.lake(); return l && l.status !== 'dry' && l.status !== 'leak' ? l : null; };
const near = (v) => Math.abs(v) >= 0.5;
const sign = (v) => `${v > 0 ? '+' : v < 0 ? '&minus;' : ''}${fmt(Math.abs(v), Math.abs(v) < 10 ? 1 : 0)}`;
const listed = (title, lines, more = {}) => (lines.filter(Boolean).length ? { title, lines, ...more } : null);

// ---------- the dam and the site budget ----------
const fillLines = (cost) => {
  const earth = cost / (1 + K.SPILLWAY_FRACTION);
  return [
    { what: 'Earth in the dam', how: `${fmt(earth / K.COST_PER_YD3_FILL)} cu yd × ${exact(K.COST_PER_YD3_FILL)}`, amt: earth },
    { what: 'Ordinary spillway', how: `${percent(K.SPILLWAY_FRACTION)} of the earth`, amt: cost - earth },
  ];
};
explain('grant', () => ({ title: 'Grant', lines: [{ what: 'State starter grant', how: 'never paid back', amt: game.grant }] }));
explain('damland', () => {
  const lake = lakeOk();
  return lake && { title: 'Dam and flooded land', lines: [...fillLines(lake.damCost),
    { what: 'Land under the lake', how: `${fmt(lake.acres, 1)} ac × ${exact(K.LAND_COST_PER_ACRE)}`, amt: lake.landCost },
    { what: 'Survey and permits', how: 'the same for every lake', amt: K.SITE_FIXED_COST }],
  note: `The dam is ${fmt(lake.damLengthM / K.M_PER_FT)} ft long and ${fmt(lake.damHeightM / K.M_PER_FT)} ft tall. A taller dam also gets thicker, so its cost climbs fast.` };
});
explain('spill', () => {
  const lake = lakeOk();
  return lake?.spillCost > 0 ? { title: 'River spillway', total: null, lines: [{ what: 'Room for the river\'s floods', how: `${exact(K.RIVER_SPILLWAY_COST)} × (√${fmt(lake.riverSqMi)} − √${K.RIVER_FROM_SQMI})`, amt: lake.spillCost }],
    note: `${fmt(lake.riverSqMi)} sq mi of land drains to this dam. Below ${K.RIVER_FROM_SQMI} sq mi there is no extra cost.` } : null;
});
explain('move', () => {
  const f = game.flood;
  return f?.moveCost ? { title: 'Moving 4-lane road', total: null, lines: [{ what: 'Road the lake floods', how: `${fmt(f.fourLaneMi, 2)} mi × ${exact(K.FOUR_LANE_MOVE_PER_MILE)}`, amt: f.moveCost }] } : null;
});
const upFront = (lake) => [
  { what: 'Grant', amt: game.grant, why: 'grant' }, { what: 'Dam and flooded land', amt: -(lake.cost - (lake.spillCost || 0)), why: 'damland' },
  lake.spillCost > 0 && { what: 'River spillway', amt: -lake.spillCost, why: 'spill' },
  game.flood?.moveCost > 0 && { what: 'Moving 4-lane road', amt: -game.flood.moveCost, why: 'move' },
];
explain('left', () => {
  const lake = lakeOk();
  if (!lake) return null;
  const lines = upFront(lake);
  if (game.phase === 'lots') lines.push(...['A', 'B'].map((r) => { const c = rowLots(r).reduce((a, l) => a + landCost(l), 0); return c && { what: `Land for ${r} lots`, amt: -c, why: `land:${r}` }; }));
  return { title: game.phase === 'lots' ? 'Cash after buying' : 'Left', lines, total: { what: 'Left', amt: lines.filter(Boolean).reduce((a, l) => a + l.amt, 0) } };
});
explain('keeproad', () => {
  const lake = lakeOk(), e = lake && startEstimate(lake);
  return e?.road ? { title: 'First road, roughly', total: null, lines: [{ what: 'From the nearest public road to a first lot', how: `${fmt(e.road / K.ROAD_COST_PER_FT / K.FIRST_ROAD_WINDING)} ft × ${exact(K.ROAD_COST_PER_FT)} × ${K.FIRST_ROAD_WINDING} for bends`, amt: e.road }],
    note: 'A guess until the lots and roads are laid out on the next screen.' } : null;
});
explain('keepland', () => {
  const lake = lakeOk(), e = lake && startEstimate(lake);
  return e?.land ? { title: 'Land for the lots, roughly', total: null, lines: [{ what: 'Shore land', how: `${fmt(e.lots)} lots × ${fmt(e.land / e.lots / K.RING_LAND_COST_PER_ACRE, 2)} ac × ${exact(K.RING_LAND_COST_PER_ACRE)}`, amt: e.land }],
    note: `Counted from ${fmt(lake.shorelineMiles, 1)} mi of shore. The next screen lays out the real lots.` } : null;
});

// ---------- lots and roads ----------
const rowLots = (r) => activeLots().filter((l) => (l.row === 'B' ? 'B' : 'A') === r);
explain('land', (r) => {
  const lots = rowLots(r), acres = lots.reduce((a, l) => a + l.acres, 0);
  return lots.length ? { title: `Land for ${r} lots`, total: null, lines: [{ what: count(lots.length, 'lot'), how: `${fmt(acres, 1)} ac × ${exact(r === 'B' ? K.B_LAND_COST_PER_ACRE : K.RING_LAND_COST_PER_ACRE)}`, amt: lots.reduce((a, l) => a + landCost(l), 0) }] } : null;
});
/** Road work by kind, over any mix of lot road pieces and connecting roads. */
function roadLines(items, surface = game.surface) {
  const add = (f) => items.reduce((a, it) => a + (f(it) || 0), 0), ft = add((it) => it.newLengthFt ?? it.lengthFt);
  const steep = add((it) => it.extras?.steep), creek = add((it) => it.extras?.creek), bridge = add((it) => it.extras?.bridge), more = costTimes(sim()) - 1, each = K.SURFACES[surface].cost;
  return [
    { what: `${K.SURFACES[surface].name} road`, how: `${fmt(ft)} ft × ${exact(each)}`, amt: ft * each },
    steep > 0 && { what: 'Steep ground', how: `${fmt(steep / K.STEEP_EXTRA_PER_FT)} ft × ${exact(K.STEEP_EXTRA_PER_FT)} more`, amt: steep },
    creek > 0 && { what: 'Creek crossings', how: `${fmt(creek / K.CREEK_CROSSING_COST)} × ${exact(K.CREEK_CROSSING_COST)}`, amt: creek },
    bridge > 0 && { what: 'Bridges', how: `${fmt(bridge / K.BRIDGE_EXTRA_PER_FT)} ft × ${exact(K.BRIDGE_EXTRA_PER_FT)} more`, amt: bridge },
    more > 0.004 && { what: 'Bigger town, higher wages', how: `+${percent(more, 0)}`, amt: (ft * each + steep + creek + bridge) * more },
  ];
}
explain('lotroads', () => listed('Lot roads', roadLines(activeSegs()), { note: 'Paid piece by piece, when you build them.' }));
explain('linkroads', () => listed('Connecting roads', roadLines(activeLinks()), { note: 'Paid piece by piece, when you build them.' }));
explain('newroads', () => listed('New roads', roadLines([...activeSegs(), ...activeLinks()])));
explain('firstroad', () => {
  const cheap = K.SURFACE_ORDER[0], { lot } = firstLot(cheap);
  if (!lot) return null;
  const items = missingFor({ type: 'lot', id: lot.id }).items.map((i) => (i.kind === 'link' ? game.links : game.segs)[i.id]);
  return listed(`First road, to lot ${lotName(lot)}`, roadLines(items, cheap), { note: 'The cheapest road that opens a lot, in gravel. Nothing sells before one is built.' });
});
explain('road', (type, id) => {
  const it = (type === 'link' ? game.links : game.segs)[id];
  return it && listed('Road cost', roadLines([it]));
});
explain('avgprice', () => {
  const t = platTotals();
  return t.lots ? { title: 'Average price', lines: [{ what: 'All lots at their asking price', amt: t.potential, why: 'alllots' }, { what: 'Number of lots', text: fmt(t.lots) }], total: { what: 'Average', how: `${exact(t.potential)} ÷ ${fmt(t.lots)}`, amt: t.avgPrice } } : null;
});
explain('alllots', () => listed('All lots', activeLots().map((l) => ({ what: `Lot ${lotName(l)}`, how: `${fmt(l.acres, 2)} ac`, amt: l.price, why: `suggested:${l.id}` }))));
explain('opencost', () => {
  const t = platTotals(), o = openCost(t);
  if (!t.lots) return null;
  const lines = t.roadFt * (K.WATER_LINE_PER_FT + K.POWER_LINE_PER_FT);
  return { title: 'To open one lot', lines: [
    { what: 'Land', how: `${exact(t.landCost)} ÷ ${fmt(t.lots)} lots`, amt: t.landCost / t.lots },
    { what: 'Roads', how: `${exact(t.roadCost)} ÷ ${fmt(t.lots)} lots`, amt: t.roadCost / t.lots },
    { what: 'Water and power lines', how: `${fmt(t.roadFt)} ft × ${exact(K.WATER_LINE_PER_FT + K.POWER_LINE_PER_FT)} ÷ ${fmt(t.lots)} lots`, amt: lines / t.lots },
    { what: 'Water works and power link', how: `${exact(K.PLANT_COST.water + K.PLANT_COST.power)} ÷ ${K.HOMES_PER_PLANT} homes`, amt: (K.PLANT_COST.water + K.PLANT_COST.power) / K.HOMES_PER_PLANT },
  ], total: { what: 'Average lot', amt: o.perLot }, note: 'The dam is not in this figure.' };
});

explain('surface', (id) => {
  const s = K.SURFACES[id];
  return s && { title: s.name, total: null, lines: [
    { what: 'New, on easy ground', text: `${exact(s.cost)} a ft` }, { what: 'Lot prices along it', text: s.price === 1 ? 'no change' : `${s.price > 1 ? '+' : '&minus;'}${percent(Math.abs(s.price - 1), 0)}` },
    { what: 'Mood of homes along it', text: sign(s.mood).replace('.0', '') }, { what: 'Made for', text: `${s.homes} homes` },
    { what: `${s.job}, when worn`, how: `about every ${fmt(yearsGood(s), 0)} years`, text: `${exact(s.fix)} a ft` }],
  note: `${s.dust ? 'Dust gets worse with traffic, up to 3 times. ' : ''}More homes than it is made for wear it out faster.${id === 'gravel' ? '' : ` Upgrading later costs the difference and ${percent(K.UPGRADE_FACTOR - 1, 0)} more.`}` };
});
explain('roadupkeep', (key) => {
  const r = sim()?.town?.roads[key], n = r && roadUse(sim())[key];
  if (!r) return null;
  const s = surfaceOf(r), rate = wearRate(r, n), busy = busyTimes(r, n), years = (100 - K.ROAD_TODO_BELOW) / rate;
  return { title: 'Road upkeep a year, about', total: null, lines: [{ what: s.job, how: `${fmt(r.ft)} ft × ${exact(s.fix)} ÷ ${fmt(years, 1)} years`, amt: (r.ft * s.fix) / years }], note: `It needs work at ${K.ROAD_TODO_BELOW} of 100 and loses ${fmt(rate, 1)} a year${busy > 1 ? `, ${fmt(busy, 1)} times as fast because of traffic` : ''}. Paid when you order the work, not every year.` };
});

// ---------- one lot ----------
const KIND = { peninsula: ['On a point', K.PREMIUM_PENINSULA], view: ['Hilltop view', K.PREMIUM_VIEW], ravine: ['Ravine', K.RAVINE_PRICE_FACTOR] };
const FLAW = { corner: 'Tight corner', steep: 'Steep', shallow: 'Shallow water' };
explain('suggested', (id) => {
  const l = game.lots[id];
  if (!l) return null;
  const base = l.base ?? l.suggested, b = l.row === 'B', extra = l.acres - K.LOT_FULL_ACRES;
  const lines = [{ what: `${fmt(Math.min(l.acres, K.LOT_FULL_ACRES), 2)} acres`, how: `× ${exact(K.LOT_PRICE_PER_ACRE)} an acre`, amt: Math.min(l.acres, K.LOT_FULL_ACRES) * K.LOT_PRICE_PER_ACRE },
    extra > 0 && { what: `${fmt(extra, 2)} acres more`, how: `× ${exact(K.LOT_EXTRA_PER_ACRE)} an acre`, amt: extra * K.LOT_EXTRA_PER_ACRE }].filter(Boolean);
  let run = landPrice(l.acres);
  const times = (what, f) => { if (Math.abs(f - 1) > 0.001) { lines.push({ what, how: `${f > 1 ? '+' : '&minus;'}${percent(Math.abs(f - 1), 0)}`, amt: run * (f - 1) }); run *= f; } };
  if (b) times('Across the road, not on the water', K.B_PRICE_FACTOR);
  if (KIND[l.kind]) times(...KIND[l.kind]);
  for (const f of l.flaws || []) times(FLAW[f.why], f.share);
  if (near(base - run)) lines.push({ what: Math.abs(base - run) <= K.PRICE_ROUND ? `Rounded to ${exact(K.PRICE_ROUND)}` : 'Limit on an awkward lot', amt: base - run });
  const face = surfacePrice(sim(), l, game.surface), under = K.SURFACES[sim()?.town?.roads[roadKey(l)]?.surface || game.surface];
  if (face !== 1) lines.push({ what: `${under.name} road in front`, how: `${face > 1 ? '+' : '&minus;'}${percent(Math.abs(face - 1), 0)}`, amt: base * (face - 1) });
  const grown = base * face * townPrice(sim()), miss = wishes(sim(), l).filter((w) => !w.met);
  if (near(grown - base * face)) lines.push({ what: 'Size of the town', how: `${fmt(population(sim()))} people: +${percent(townPrice(sim()) - 1, 0)}`, amt: grown - base * face });
  if (near(l.suggested - grown)) lines.push({ what: miss.length ? 'Buyers of wide lots miss' : 'Rounded', how: miss.map((w) => w.what.toLowerCase()).join(', '), amt: l.suggested - grown });
  if (!l.sold && l.price !== l.suggested) lines.push({ what: 'Your own price', how: l.custom != null ? 'set on this lot' : `all lots at ${percent(game.priceFactor, 0)}`, amt: l.price - l.suggested });
  const end = l.sold ? l.suggested : l.price;
  return { title: `Lot ${lotName(l)}, ${l.sold ? 'land value' : 'asking price'}`, lines, total: { what: l.sold ? 'Land value' : 'Asking', amt: end } };
});
explain('lotwork', (id, finish) => {
  const l = game.lots[id], s = sim();
  if (!l || !s?.town || !K.FINISHES[finish]) return null;
  const w = lotWork(s, l, finish), f = K.FINISHES[finish];
  return { title: `Lot ${lotName(l)}, ${f.name.toLowerCase()} finish`, lines: w.lines, total: { what: 'You pay now', amt: w.total }, note: `The buyer adds ${exact(w.back)} at closing, ${percent(f.back, 0)} of this. ${f.taste ? `The owner likes the town ${f.taste > 0 ? 'more' : 'less'}: mood ${sign(f.taste)}.` : ''}` };
});
explain('closing', (id) => {
  const l = game.lots[id], d = l?.deal;
  return d ? { title: `Lot ${lotName(l)}, at closing`, lines: [{ what: 'Sold for', amt: l.soldFor }, { what: 'Deposit, already paid', amt: -d.paid }, d.back > 0 && { what: 'The buyer pays for the lot work', amt: d.back }], total: { what: 'Paid at closing', amt: d.due + d.back }, note: d.done ? '' : 'The buyer pays once the lot is cleared, graded and hooked up.' } : null;
});
explain('value', (id) => {
  const l = game.lots[id], s = sim();
  if (!l?.home || !s) return null;
  const plain = homeValue(l), lines = [{ what: 'The lot', amt: l.suggested, why: `suggested:${id}` }, { what: `The house, ${HOME_SIZE[l.home.level - 1]}`, how: `${exact(K.BUILD_VALUE[l.home.level - 1])}, scaled to a ${fmt(l.acres, 2)} ac lot`, amt: plain - l.suggested }];
  let run = plain;
  const times = (what, f) => { if (near(run * (f - 1))) { lines.push({ what, how: `${f > 1 ? '+' : '&minus;'}${percent(Math.abs(f - 1), 1)}`, amt: run * (f - 1) }); run *= f; } };
  times('Crowded lake', crowdValue(l, crowdNow(s)));
  times('Water quality', waterValue(s));
  times('How buyers see this lake', 1 + storyValue(s));
  times('Marina nearby', marinaValue(s, l));
  return { title: `Lot ${lotName(l)}, property value`, lines, total: { what: 'Property value', amt: valueNow(s, l) } };
});
explain('fees', (id) => {
  const l = game.lots[id], s = sim();
  if (!l?.home || !s) return null;
  const v = valueNow(s, l);
  return { title: `Lot ${lotName(l)}, fees a year`, lines: ['water', 'power'].map((k) => l[k] && { what: k === 'water' ? 'Water' : 'Power', how: `${exact(v)} × ${percent(s.rates[k])}`, amt: v * s.rates[k], why: `value:${id}` }), total: { what: 'A year', amt: v * (s.rates.water * !!l.water + s.rates.power * !!l.power) }, go: ['Utilities', 'Change the rates'] };
});
explain('property', () => {
  const s = sim();
  return s && listed('All property', occupied(s).map((l) => ({ what: `Lot ${lotName(l)}`, amt: valueNow(s, l), why: `value:${l.id}` })), { note: 'Only homes with people in them pay fees.' });
});

// ---------- the monthly table ----------
const monthOf = (m) => (m === 'now' ? { label: `${dateLabel(sim())} so far`, ledger: sim().ledger, log: sim().log, now: true } : m === 'last' ? sim().report : sim().history.find((r) => r.month === +m));
const COUNTS = { sold: ['Lots sold', 'lotSales'], built: ['Homes finished', 'movedIn'], movedIn: ['Moved in', 'movedIn'], movedOut: ['Left', 'movedOut'], pop: ['People', 'pop'] };
const rowSum = (r, cats) => cats.reduce((a, c) => a + (r.ledger[c] || 0), 0);
explain('month', (m, what) => {
  const r = sim() && monthOf(m);
  if (!r) return null;
  const log = r.log || [];
  if (what === 'net') {
    const lines = monthRows().map(([name, cats, s]) => ({ what: name, amt: rowSum(r, cats) * s, why: `month:${m}:${cats.join('+')}` })).filter((l) => near(l.amt));
    return { title: `Net, ${r.label}`, lines, total: { what: 'Net', amt: r.net } };
  }
  if (COUNTS[what]) {
    const [name, cat] = COUNTS[what], own = log.filter((e) => e.c === cat && (what !== 'built' || e.h === 'new home'));
    return listed(`${name}, ${r.label}`, own.map((e) => ({ what: e.w, how: e.h, text: what === 'sold' ? exact(e.a) : what === 'built' ? '1' : fmt(e.a) })), { total: own.length > 1 ? { what: 'Total', text: fmt(what === 'sold' || what === 'built' ? own.length : own.reduce((a, e) => a + e.a, 0)) } : null });
  }
  const cats = what.split('+'), row = monthRows().find((x) => x[1].join('+') === what), s = row?.[2] ?? 1, all = rowSum(r, cats) * s;
  const lines = log.filter((e) => cats.includes(e.c)).map((e) => ({ what: e.w || row?.[0] || 'Other', how: e.h, amt: e.a * s }));
  const rest = all - lines.reduce((a, l) => a + l.amt, 0);
  if (near(rest)) lines.push({ what: lines.length ? 'Other' : 'No details kept for this month', amt: rest });
  return listed(`${row?.[0] || 'Amount'}, ${r.label}`, lines, { ...(lines.length > 1 ? { total: { what: 'Total', amt: all } } : {}), ...(/Fees/.test(what) ? { go: ['Utilities', 'Change the rates'] } : {}) });
});

// ---------- the top of the screen ----------
explain('cash', () => {
  const s = sim();
  if (!s) return { title: 'Cash', lines: [{ what: 'Cash', amt: game.cash }] };
  const moved = monthRows().map(([name, cats, sg]) => ({ what: name, amt: rowSum(s, cats) * sg, why: `month:now:${cats.join('+')}` })).filter((l) => near(l.amt));
  const start = s.cash - moved.reduce((a, l) => a + l.amt, 0);
  return { title: 'Cash', lines: [{ what: s.report ? `At the end of ${monthLabel(s.report.month)}` : 'After buying the land', amt: start, why: s.report ? 'month:last:net' : undefined }, ...moved], total: { what: 'Now', amt: s.cash }, note: 'Fees come in and monthly costs go out when the month ends.' };
});
explain('steadyin', () => {
  const x = recurring(sim());
  return listed('Fees and other income a month', x.income.map((l) => ({ ...l, why: l.cat.endsWith('Fees') && !/answers/.test(l.what) ? 'property' : undefined })), { note: 'As things stand today. Lot sales and grants are not counted.', go: ['Utilities', 'Change the rates'] });
});
explain('steadyout', () => listed('Fixed costs a month', recurring(sim()).costs, { note: 'What the town costs every month before you build anything. Lines and works cost the same however many homes use them.' }));
explain('cover', () => {
  const s = status(sim());
  return { title: 'Income against fixed costs', lines: [{ what: 'Income a month', amt: s.income, why: 'steadyin' }, { what: 'Fixed costs a month', amt: -s.costs, why: 'steadyout' }], total: { what: s.income >= s.costs ? 'Left over' : 'Short', amt: s.income - s.costs },
    note: s.cover == null ? '' : `Income covers ${Math.floor(s.cover * 100)}% of fixed costs. ${s.cover < 1 ? 'More homes or higher rates close the gap; until then lot sales pay for it.' : ''}`, go: ['Utilities', 'Change the rates'] };
});
explain('rates', () => {
  const s = sim(), t = s.rates.water + s.rates.power, m = moodSummary(s).find((p) => p.key === 'rates')?.value || 0;
  return { title: 'Rates a year', lines: [{ what: 'Water', text: percent(s.rates.water) }, { what: 'Power', text: percent(s.rates.power) }], total: { what: 'Share of property value', text: percent(t) }, note: `Residents call ${percent(K.FAIR_RATE_TOTAL)} fair.${m ? ` Rates now move the mood ${sign(m)}.` : ''}`, go: ['Utilities', 'Change the rates'] };
});
explain('works', () => ({ title: 'Homes on water and power', total: null, lines: ['water', 'power'].map((k) => ({ what: k === 'water' ? 'Water works' : 'Power link', how: `${sim().plants[k]} built × ${K.HOMES_PER_PLANT} homes`, text: `${homesOn(sim(), k)} of ${capacity(sim(), k)}` })), note: 'At the limit, new owners wait to build.', go: ['Utilities', 'Add room'] }));
explain('damrating', () => {
  const d = sim().town?.dam, g = d && damGrade(d.rating);
  return d ? { title: 'Dam', total: null, lines: [{ what: 'Rating at the last inspection', text: `${d.rating}, ${g.name.toLowerCase()}` }, { what: 'Rating change a year', how: `${K.DAM_UPKEEP[d.upkeep].name} upkeep`, text: sign(K.DAM_UPKEEP[d.upkeep].rating) || '0' }, { what: 'Chance of failure a year', text: percent(g.fail, 1) }], go: ['Dam', 'Change the upkeep'] } : null;
});
explain('mood', () => {
  const s = sim(), leaving = s.town ? nearLeaving(s) : 0;
  if (!occupied(s).length) return null;
  const lines = [{ what: 'Everyone starts at', text: BASE_MOOD }, ...moodSummary(s).filter((p) => Math.abs(p.value) >= 0.05).map((p) => ({ what: MOOD_NAMES[p.key] || p.key, text: sign(p.value) }))];
  return { title: 'Mood, out of 100', lines, total: { what: 'Average', text: fmt(meanMood()) }, note: leaving ? `${count(leaving, 'home')} close to leaving. A home empties after ${K.LEAVE_MONTHS} months below ${K.LEAVE_SAT}.` : '', ...(s.town ? { go: ['People', 'See complaints'] } : {}) };
});
explain('lotmood', (id) => {
  const s = sim(), l = s?.lots[id];
  if (!l?.home?.occupied) return null;
  return { title: `Mood, lot ${lotName(l)}`, lines: [{ what: 'Everyone starts at', text: BASE_MOOD }, ...moodParts(s, l).filter((p) => Math.abs(p.value) >= 0.05).sort((a, b) => a.value - b.value).map((p) => ({ what: MOOD_NAMES[p.key] || p.key, text: sign(p.value) }))], total: { what: 'Mood, 0 to 100', text: fmt(satisfaction(s, l)) } };
});
explain('side', (id) => {
  const s = sim(), d = K.SIDES[id], occ = occupied(s).filter((l) => l.home.side === id);
  if (!d || !occ.length) return null;
  const sum = {}, ctx = moodContext(s);
  for (const l of occ) for (const p of moodParts(s, l, ctx)) sum[p.key] = (sum[p.key] || 0) + p.value / occ.length;
  const late = s.town.decided.map((x) => ({ ...x, v: (x.sides[id] || 0) + x.mood })).filter((x) => x.v).slice(0, 4);
  return { title: `${d.name}: ${d.wants}`, lines: [{ what: 'Everyone starts at', text: BASE_MOOD }, ...Object.entries(sum).filter(([, v]) => Math.abs(v) >= 0.05).sort((a, b) => a[1] - b[1]).map(([k, v]) => ({ what: MOOD_NAMES[k] || k, text: sign(v) })),
    ], total: { what: 'Average', text: fmt(sideMoods(s).find((x) => x.id === id).mood) }, note: late.length ? `Lately: ${late.map((x) => `${x.what}, ${x.how.toLowerCase()} ${sign(x.v)}`).join('. ')}. These fade over months.` : '' };
});
explain('people', () => {
  const s = sim(), occ = occupied(s);
  return listed('People', K.RESIDENTS.map((n, i) => { const h = occ.filter((l) => l.home.level === i + 1).length; return h && { what: count(h, `${HOME_SIZE[i]} home`), how: `${h} × ${n} people`, text: fmt(h * n) }; }), { total: { what: 'Total', text: fmt(population(s)) } });
});
explain('sold', () => {
  const lots = activeLots(), n = (f) => lots.filter(f).length;
  return { title: 'Lots', lines: [{ what: 'Sold', text: n((l) => l.sold) }, { what: 'For sale', text: n((l) => !l.sold && l.roadOk && !l.held) }, { what: 'No road yet', text: n((l) => !l.sold && !l.roadOk) }, n((l) => l.held && !l.sold) && { what: 'Held back', text: n((l) => l.held && !l.sold) }], total: { what: 'All lots', text: lots.length }, go: ['Lots', 'See the lots'] };
});
explain('homes', () => {
  const lots = activeLots().filter((l) => l.home), full = lots.filter((l) => l.home.occupied).length, wait = activeLots().filter((l) => l.sold && !l.home).length;
  return { title: 'Homes', lines: [{ what: 'Lived in', text: full }, { what: 'Empty', text: lots.length - full }], total: { what: 'Homes', text: lots.length }, note: wait ? `${count(wait, 'more owner')} still to build.` : '' };
});

// ---------- money, dam and utilities panels ----------
explain('debt', () => listed('Owed', sim().town.loans.map((l) => ({ what: `Loan of ${money(l.amount)}`, how: l.rest > 0 ? `no payments for ${count(l.rest, 'month')}` : `${exact(l.payment)} a month`, amt: l.balance }))));
explain('room', () => {
  const s = sim(), land = s.lots.reduce((a, l) => a + (l.active && (!l.sold || l.deal) ? l.suggested : 0), 0), owed = debt(s);
  return { title: 'Can still borrow', lines: [{ what: 'On homes', how: `${exact(propertyValue(s))} × ${percent(K.LOAN_VALUE_SHARE)}`, amt: propertyValue(s) * K.LOAN_VALUE_SHARE, why: 'property' }, { what: 'On lots not paid for yet', how: `${exact(land)} × ${percent(K.LOAN_LOT_SHARE)}`, amt: land * K.LOAN_LOT_SHARE }, owed > 0 && { what: 'Already owed', amt: -owed, why: 'debt' }], total: { what: 'Can still borrow', amt: loanRoom(s) }, note: 'Lots count at the suggested price.' };
});
const loanCard = (amount, title) => {
  const t = loanTerms(amount), first = (amount * K.LOAN_RATE) / 12;
  return { title, lines: [{ what: 'Interest, first month', how: `${exact(amount)} × ${percent(K.LOAN_RATE)} ÷ 12`, amt: first }, { what: 'Paid off the loan, first month', amt: t.payment - first }], total: { what: 'Payment', amt: t.payment }, note: `The same payment for ${K.LOAN_MONTHS} months. Each month less of it is interest.` };
};
explain('payment', () => loanCard(ui.loan, `Payment on ${money(ui.loan)}`));
explain('interest', () => { const a = ui.loan, t = loanTerms(a); return { title: 'Interest in all', lines: [{ what: 'All payments', how: `${t.months} × ${exact(t.payment)}`, amt: t.payment * t.months }, { what: 'The loan itself', amt: -a }], total: { what: 'Interest', amt: t.interest } }; });
explain('assess', () => { const s = sim(), p = assessPreview(s, ui.project, ui.share); return p && { title: 'Special charge', total: null, lines: [{ what: 'From every home, once', how: `${exact(propertyValue(s))} × ${percent(ui.share)}`, amt: p.raised, why: 'property' }] }; });
explain('damfail', () => { const s = sim(), d = s.town.dam, cost = failCost(s); return { title: 'If the dam fails', total: null, lines: [{ what: 'Repairs, paid at once', how: `${exact(d.cost)} dam × ${percent(d.cost ? cost / d.cost : 0, 1)}`, amt: cost }], note: `The lake is also empty for ${K.DAM_DRAINED_MONTHS} months and no lots sell.` }; });
explain('homepays', () => { const r = sim().rates; return { title: 'A $250k home pays', lines: ['water', 'power'].map((k) => ({ what: k === 'water' ? 'Water' : 'Power', how: `$250,000 × ${percent(r[k])} ÷ 12`, amt: (250000 * r[k]) / 12 })), total: { what: 'A month', amt: (250000 * (r.water + r.power)) / 12 } }; });
explain('lay', (k) => { const m = linesAll(k); return m.items.length ? { title: `${k === 'water' ? 'Water' : 'Power'} lines`, total: null, lines: [{ what: 'Along your roads', how: `${fmt(m.ft)} ft × ${exact(lineRate(k))}`, amt: m.cost }] } : null; });

// ---------- a bigger lake ----------
const bill = () => game.growing?.bill;
explain('newdam', () => { const l = at.lake(); return bill() && l?.addedAcres ? { title: 'New dam', lines: fillLines(l.damCost - (l.upCost || 0)), note: `${fmt(l.damLengthM / K.M_PER_FT)} ft long.` } : null; });
explain('updam', () => { const l = at.lake(); return bill() && l?.upCost ? { title: 'Upper dam', lines: fillLines(l.upCost), note: 'A second dam that ends the lake up the valley.' } : null; });
explain('newland', () => { const l = at.lake(); return bill() && l?.addedAcres ? { title: 'Land the lake newly covers', lines: [{ what: 'Land', how: `${fmt(l.addedAcres, 1)} ac × ${exact(K.LAND_COST_PER_ACRE)}`, amt: l.addedAcres * K.LAND_COST_PER_ACRE }, { what: 'Survey and permits', amt: K.SITE_FIXED_COST }] } : null; });
explain('olddam', () => (bill() ? { title: 'Taking down the old dam', total: null, lines: [{ what: 'Share of what it cost', how: `${exact(sim().town.dam.cost)} × ${percent(K.OLD_DAM_REMOVE_SHARE)}`, amt: bill().oldDam }] } : null));
explain('growleft', () => {
  if (!bill() || !at.lake()?.addedAcres) return null;
  const t = growTotal();
  return { title: 'Cash left', lines: [{ what: 'Cash', amt: game.cash }, ...growLines(at.lake()).map((l) => ({ ...l, amt: -l.amt })), t.grant > 0 && { what: 'Bigger lake grant', amt: t.grant, why: 'growgrant' }], total: { what: 'Left', amt: t.left } };
});
explain('growgrant', () => { const b = bill(); return b ? { title: 'Bigger lake grant', total: null, lines: [{ what: 'Share of the new dam', how: `${exact(b.dam)} × ${percent(K.EXPANSION_GRANT_SHARE)}${b.dam * K.EXPANSION_GRANT_SHARE > growGrant(sim(), b.dam) ? ', up to the limit' : ''}`, amt: growGrant(sim(), b.dam) }] } : null; });
explain('growpay', () => { const t = game.growing && growTotal(); return t?.loan ? { title: `Loan of ${money(t.loan)}`, total: null, lines: [{ what: 'Interest a month, added to the loan', how: `${exact(t.loan)} × ${percent(K.LOAN_RATE)} ÷ 12`, amt: (t.loan * K.LOAN_RATE) / 12 }, { what: 'Payment, if nothing were paid down', how: `after ${K.GROW_LOAN_REST / 12} years`, amt: loanTerms(t.loan * (1 + K.LOAN_RATE / 12) ** K.GROW_LOAN_REST).payment }], note: `${percent(K.LOAN_FROM_SALES, 0)} of what buyers pay at closing goes to the bank until the loan is gone.` } : null; });
explain('perlot', () => { const p = platTotals(), t = game.growing && growTotal(); return t && p.lots ? { title: 'Works and roads, per new lot', lines: [{ what: 'All the works', amt: t.total, why: 'growleft' }, { what: 'New roads', amt: p.roadCost, why: 'newroads' }], total: { what: 'Per lot', how: `${exact(t.total + p.roadCost)} ÷ ${fmt(p.lots)} lots`, amt: (t.total + p.roadCost) / p.lots } } : null; });
