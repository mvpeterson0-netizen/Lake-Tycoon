// Everything that asks for the player, as stops: a sign on the map at the place itself, and what is said once the map is there.
// The rules are in sim.js and town.js (plan.js adds what only the view of roads and lots can tell); shell.js walks the player round.
// Kinds of sign: now = it costs to wait, ask = the player's call before a deadline, know = good to know, no rush.
import { game, money, canPay, openRequests } from './plan.js';
import { lotName, priceText } from './economy.js';
import { monthIndex } from './simbase.js';
import { waterDistance } from './network.js';
import * as K from './constants.js';
import * as T from './town.js';
import { lotWork, patience, snagView, usualFinish, waitingLots } from './deals.js';
import { damGrade, complaints, COMPLAINTS } from './mood.js';
import { offerStop } from './haggleui.js';
import { sides } from './townui.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const left = (n) => (n <= 1 ? 'last month' : `${n} months left`);
const button = (attr, text, { off = false, cls = '' } = {}) => `<button ${attr} class="${cls}" ${off ? 'disabled' : ''}>${text}</button>`;
const town = (act, text, o) => button(`data-town="${act}"`, text, o);
const goTo = (tab, text) => button(`data-go="${tab}"`, text);
const LATER = '<button data-stop="next" class="ghost">Later</button>';
const say = (text, buttons) => `${text ? `<p>${text}</p>` : ''}<div class="actions">${buttons}${LATER}</div>`;
const answers = (rows, silent) => `<table class="answers"><tbody>${rows.map((r) => `<tr><td class="l"><b>${r.label}</b>${r.text}</td><td>${r.can ? town(r.act, r.cost ? money(r.cost) : 'Pick') : `<small>needs ${money(r.cost)}</small>`}</td></tr>`).join('')}</tbody></table><p class="note">No answer means: ${silent.toLowerCase()}.</p>`;
const TAB_FOR = { rates: 'Rates', crowded: 'People', visitors: 'People' };
const INCIDENT_ICON = { leak: 'drop', line: 'bolt', washout: 'road', boat: 'boat' };
const CHOICE_ICON = [[/fish|tourn/i, 'fish'], [/boat|wake|ski|ramp|regatta/i, 'boat'], [/road|street/i, 'road'], [/swim|beach/i, 'beach'], [/dock|pier/i, 'dock'], [/marina/i, 'anchor'], [/food|restaurant|truck/i, 'fork'], [/tree|trail|walk/i, 'trail'], [/pay|rent|money|cash/i, 'money']];

const DRAW = {
  offer: (q, sim) => ({ sign: 'ask', icon: 'money', ...offerStop(sim, q.offer), place: { lot: q.offer.lots[0] } }),
  incident(q, sim) {
    const i = T.openIncidents(sim).find((x) => x.id === q.id), late = q.urgency >= 90;
    return { sign: 'now', icon: INCIDENT_ICON[i.type] || 'drop', title: `${K.INCIDENTS[i.type].name} at ${lotName(sim.lots[i.lot])}`, time: late ? 'overdue' : '', place: { lot: i.lot },
      html: say(late ? 'Homes nearby are unhappy about the wait.' : 'Fix it within a month, or the homes nearby turn unhappy.', town(`crew:${q.id}`, `Send crew, ${money(q.cost)}`, { cls: 'call', off: sim.cash < q.cost })) };
  },
  choice(q, sim) {
    const c = T.openChoices(sim).find((x) => x.id === q.id);
    return { sign: 'ask', icon: CHOICE_ICON.find(([re]) => re.test(c.title))?.[1] || 'people', title: c.title, months: c.months, place: c.lots[0] != null ? { lot: c.lots[0] } : { lake: true },
      html: (c.why ? `<p>${c.why}.</p>` : '') + answers(c.options.map((o, n) => ({ label: o.label, text: sides(o), can: o.can, cost: o.can ? 0 : -o.cash, act: `answer:${c.id}:${n}` })), c.options.at(-1).label) };
  },
  snag(q, sim) {
    const l = sim.lots[q.lot], v = snagView(sim, l);
    return { sign: 'ask', icon: 'build', title: `${v.title}, ${lotName(l)}`, months: v.months, place: { lot: l.id }, html: answers(v.options.map((o, n) => ({ label: o.label, text: o.text ? `<small>${o.text}</small>` : '', can: o.can, cost: o.cost, act: `snag:${l.id}:${n}` })), v.options.at(-1).label) };
  },
  lotwork(q, sim) {
    const w = waitingLots(sim), first = Math.min(...w.map((l) => patience(sim, l))), one = Math.min(...w.map((l) => lotWork(sim, l).total)), names = w.length < 5 ? w.map(lotName).join(', ') : `${w.length} sold lots`;
    return { sign: first <= 2 ? 'now' : 'ask', icon: 'build', title: `Get ${names} ready`, months: first, place: { lot: q.lot },
      html: say(`${w.length === 1 ? 'The buyer waits' : 'The buyers wait'} for lot work, ${usualFinish(sim)} finish. No work, no closing.`, town('workall', `Start ${sim.cash < q.cost && w.length > 1 ? 'what fits' : money(q.cost)}`, { cls: 'call', off: sim.cash < one })) };
  },
  bankrupt(q, sim) {
    const help = T.bankHelp(sim), n = K.BANKRUPT_MONTHS - sim.negMonths;
    return { sign: 'now', icon: 'money', title: 'Out of cash', months: n, html: say(help ? `The bank lends ${money(help.amount)}, with no payments for a year.` : 'Borrow, charge the homes, raise rates or cut lot prices.', help ? town('bank', 'Take the loan', { cls: 'call' }) : goTo('Loans', 'Open Money')) };
  },
  petition(q, sim) {
    const p = sim.town.petitions.find((x) => x.id === q.id), n = complaints(sim).find((c) => c.key === q.cause)?.homes;
    return { sign: 'ask', icon: 'people', title: `Petition: ${COMPLAINTS[q.cause].toLowerCase()}`, months: Math.max(1, p.due - monthIndex(sim) + 1), place: { lake: true }, html: say(`${n ? `${plural(n, 'home')} signed. ` : ''}Settle it and the mood goes up. Ignore it and it drops.`, goTo(TAB_FOR[q.cause] || 'Lake', 'See what to change')) };
  },
  dam: (q, sim) => ({ sign: 'now', icon: 'dam', title: 'The dam needs repair', time: `rated ${sim.town.dam.rating}`, place: { dam: true }, html: say(`Rated ${damGrade(sim.town.dam.rating).name.toLowerCase()}. ${(damGrade(sim.town.dam.rating).fail * 100).toFixed(1)}% a year that it fails.`, town('order', `Repair, ${money(q.cost)}`, { cls: 'call', off: sim.cash < q.cost })) }),
  firstroad: (q) => ({ sign: 'now', icon: 'road', title: `First road, to ${lotName(game.lots[q.lot])}`, place: { lot: q.lot }, card: true }),
  water: (q) => ({ sign: 'now', icon: 'drop', title: `${lotName(game.lots[q.lot])} has no water`, place: { lot: q.lot }, card: true }),
  power: (q) => ({ sign: 'now', icon: 'bolt', title: `${lotName(game.lots[q.lot])} has no power`, place: { lot: q.lot }, card: true }),
  capacity: (q) => ({ sign: 'now', icon: /^Water/.test(q.text) ? 'drop' : 'bolt', title: q.text, html: say('They cannot build until there is room.', button(`data-act="plant-${/^Water/.test(q.text) ? 'water' : 'power'}"`, `Room for ${K.HOMES_PER_PLANT} more, ${money(K.PLANT_COST[/^Water/.test(q.text) ? 'water' : 'power'])}`, { cls: 'call', off: !canPay(K.PLANT_COST[/^Water/.test(q.text) ? 'water' : 'power']) })) }),
  plant: (q) => ({ sign: 'now', icon: q.plant === 'water' ? 'drop' : 'bolt', title: q.text, html: say('Nobody can build a home without it.', button(`data-act="plant-${q.plant}"`, `Build, ${money(q.cost)}`, { cls: 'call', off: !canPay(q.cost) })) }),
  repave: (q, sim) => { const worn = T.wornRoads(sim), cost = worn.reduce((a, w) => a + T.repaveCost(sim, w.key), 0); return { sign: 'know', icon: 'road', title: `${plural(worn.length, 'worn road piece')}`, place: q.lot != null ? { lot: q.lot } : null, html: say('', town('repave', `Fix, ${money(cost)}`, { off: sim.cash < cost })) }; },
  price: (q) => ({ sign: 'know', icon: 'money', title: `${lotName(game.lots[q.lot])} is not selling`, time: `asking $${priceText(game.lots[q.lot].price)}`, place: { lot: q.lot }, card: true }),
  road: (q) => ({ sign: 'know', icon: 'road', title: q.text, place: { lot: q.lot }, card: true }),
  marina: (q) => ({ sign: 'know', icon: /restaurant/.test(q.text) ? 'fork' : 'anchor', title: `Room for a ${/restaurant/.test(q.text) ? 'restaurant' : 'marina'} at ${lotName(game.lots[q.lot])}`, place: { lot: q.lot }, card: true }),
  blots: (q) => ({ sign: 'know', icon: 'lots', title: q.text, place: { road: q.road }, card: true }),
  grow: () => ({ sign: 'know', icon: 'dam', title: 'Room for a bigger lake', place: { dam: true }, html: say('Most lots are sold. A new dam further down the valley makes more shore.', town('grow', 'Plan it')) }),
};
const RANK = { now: 0, ask: 1, know: 2 };
/** Every stop, the most urgent first: { key, sign, icon, title, time, months, place, html }. `card`: the lot's or road's own card says it all. */
export function stops() {
  const sim = game.sim;
  if (!sim?.town || sim.over) return [];
  const all = [...sim.offers.map((o) => ({ kind: 'offer', id: o.id, offer: o })), ...openRequests()];
  return all.map((q, i) => {
    const s = DRAW[q.kind]?.(q, sim);
    return s && { key: `${q.kind}:${q.id ?? q.plant ?? q.lot ?? q.road ?? (q.kind === 'capacity' ? q.text[0] : '')}`, i, ...s, time: s.time || (s.months ? left(s.months) : '') };
  }).filter(Boolean).sort((a, b) => RANK[a.sign] - RANK[b.sign] || (a.sign === 'ask' ? (a.months || 99) - (b.months || 99) : 0) || a.i - b.i);
}
export const waiting = (list) => list.filter((s) => s.sign !== 'know').length;

let mid = { water: null, p: null };
/** The open water furthest from any shore. */
function openWater(lake, n) {
  if (mid.water === lake.water) return mid.p;
  const d = waterDistance(lake.water.map((v) => (v ? 0 : 1)), n);
  let best = -1, at = 0;
  for (let i = 0; i < n * n; i++) if (lake.water[i] && Number.isFinite(d[i]) && d[i] > best) { best = d[i]; at = i; }
  mid = { water: lake.water, p: [at % n, Math.floor(at / n)] };
  return mid.p;
}
/** Where a stop is, in map cells, or null when it is about no one place. */
export function spotFor(place, lake, dam, n) {
  if (!place) return null;
  if (place.lot != null) { const l = game.lots[place.lot]; return l ? [l.cx, l.cy] : null; }
  if (place.road) { const [type, id] = place.road.split('-'), pts = (type === 'seg' ? game.segs : game.links)[+id]?.pts; return pts ? pts[pts.length >> 1] : null; }
  if (place.dam) return dam ? [(dam.a.x + dam.b.x) / 2, (dam.a.y + dam.b.y) / 2] : null;
  return place.lake && lake ? openWater(lake, n) : null;
}
