// The full screens of a running town: People, Lake and Money, the list of things to build, and the figures along the top. Each function
// returns HTML for today's numbers; shell.js decides what is open and site.js runs the buttons (data-town, data-act, data-go, data-build).
import { game, money, fmt, canPay, monthRows, growBlock, worksHtml, utilsHtml, meanMood, buildSpots } from './plan.js';
import { icon } from './icons.js';
import { lakeMark } from './lakemark.js';
import { runChart, monthBars } from './charts.js';
import { tap } from './explain.js';
import { escapeHtml } from './names.js';
import * as K from './constants.js';
import * as T from './town.js';
import { BASE_MOOD, acresPerBoat, boatsFrom, damGrade, moodContext, moodParts, moodSummary, extraBoats } from './mood.js';
import { homes, occupied, population, townPrice } from './simbase.js';
import { marinaBoats, marinaUnlocked } from './marina.js';
import { restUnlocked } from './restaurant.js';
import { usualHtml } from './dealui.js';
import { roadsHtml } from './roadui.js';
import { yearsDone } from './report.js';
import { recurring, sum } from './flows.js';
import { ui, MOOD_NAMES, asksHtml, damPane, grantsPane, growPane, livesHtml, loansPane, rulesHtml, servedText, waterPane } from './townui.js';

const minus = (v) => money(v).replace('-', '&minus;');
const signed = (v, d = 1) => { const r = +v.toFixed(d); return `${r > 0 ? '+' : r < 0 ? '&minus;' : ''}${Math.abs(r)}`; };
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const head = (t, right = '') => `<div class="ttl"><b>${t}</b><span>${right}</span></div>`;
const NOTHING = '<p class="note">Nobody lives here yet.</p>';

// ---------- along the top ----------
const cell = (go, value, sub, cls = '') => `<button data-go="${go}" class="${cls}"><b>${value}</b><span>${sub}</span></button>`;
export function hudHtml(dem, lake) {
  const sim = game.sim, net = sim.report?.net, pop = population(sim), r = T.rank(sim), all = game.lots.filter((l) => l.active), H = sim.history, lived = occupied(sim).length;
  const now = Math.round(meanMood()), was = H.at(-2)?.mood, by = was == null || !lived ? 0 : now - was, d = sim.town.dam, name = escapeHtml(game.names.lake || 'Your lake'), src = lakeMark(dem, lake);
  return `<button id="menu-btn" aria-label="Game menu, ${name}">${src ? `<img src="${src}" alt="">` : icon('lake', 30)}<b>${name}</b></button>` +
    cell('Cash', minus(sim.cash), net == null ? 'cash' : `<i class="${net < 0 ? 'less' : 'more'}">${net > 0 ? '+' : ''}${minus(net)}</i> last month`, sim.cash < 0 ? 'low' : '') +
    cell('People', fmt(pop), `people${r.next ? `, ${r.next.pop} next` : ''}`) + cell('Mood', lived ? now : '–', `mood${by ? `, ${by > 0 ? 'up' : 'down'} ${Math.abs(by)}` : ''}`, lived && now < 55 ? 'low' : '') +
    cell('Lots', `${all.filter((l) => l.sold).length} of ${all.length}`, 'lots sold', 'wide') + cell('Lake', d.rating, `dam, ${damGrade(d.rating).name.toLowerCase()}`, 'wide');
}

// ---------- people ----------
const FIX = { rates: ['Rates', 'Change the rates'], crowded: ['Rules', 'Boat rules'], visitors: ['Rules', 'Visitor rules'], rules: ['Rules', 'Lake rules'], lakeWater: ['Rules', 'Shore rules'], road: ['Lake', 'See the roads'], dust: ['Lake', 'See the roads'], surface: ['Lake', 'See the roads'], dam: ['Lake', 'See the dam'],
  water: ['Lake', 'See the utilities'], power: ['Lake', 'See the utilities'], overWater: ['Lake', 'Add room'], overPower: ['Lake', 'Add room'], services: ['Build', 'Build something'], trees: ['Lots', 'Find a home'], goodwill: ['Lots', 'Find a home to visit'], incident: ['To do', 'Send a crew'], petition: ['To do', 'See what waits'], assess: ['Loans', 'Special charges'] };
/** The numbers behind one reason, so it is clear what to change. */
function facts(sim, key) {
  const t = sim.town, out = [];
  if (key === 'crowded') { const boats = (boatsFrom(homes(sim)) + marinaBoats(sim)) * Math.max(0.1, 1 + extraBoats(sim)); out.push([`Boats out at a busy time, room for ${fmt(t.acres / K.BOAT_ACRES_GOOD)}`, fmt(boats)]); }
  if (key === 'rates') out.push([`Both rates, ${(K.FAIR_RATE_TOTAL * 100).toFixed(2)}% is fair`, `${((sim.rates.water + sim.rates.power) * 100).toFixed(2)}%`]);
  if (key === 'lakeWater') out.push(['Water quality, out of 100', Math.round(t.water)]);
  if (key === 'dam') out.push(['Dam rating', t.dam.rating]);
  if (key === 'services') out.push(['Built', Object.keys(t.services).filter((k) => t.services[k]).map((k) => K.SERVICES[k].name.toLowerCase()).join(', ')]);
  return out;
}
function moodWhy(sim, key) {
  const occ = occupied(sim), ctx = moodContext(sim), by = {};
  let hit = 0;
  for (const l of occ) { const v = moodParts(sim, l, ctx).find((p) => p.key === key)?.value || 0; if (Math.abs(v) >= 0.5) hit++; const s = l.home.side; if (s) (by[s] ||= []).push(v); }
  const before = sim.history.at(-13)?.why, rows = [...facts(sim, key), ['Homes that feel it', `${hit} of ${occ.length}`], ...Object.entries(by).map(([s, v]) => [`${K.SIDES[s].name} homes, ${v.length}`, `${signed(v.reduce((a, x) => a + x, 0) / v.length)} each`]), ...(before ? [['A year ago', signed(before[key] || 0)]] : [])];
  return `<tr class="behind"><td colspan="3"><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${FIX[key] ? `<button data-go="${FIX[key][0]}" class="ghost small">${FIX[key][1]}</button>` : ''}</td></tr>`;
}
function moodHtml(sim) {
  const list = moodSummary(sim).filter((p) => Math.abs(p.value) >= 0.05), most = Math.max(6, ...list.map((p) => Math.abs(p.value))), near = T.nearLeaving(sim);
  const line = (p) => { const w = (Math.abs(p.value) / most) * 50, on = ui.mood === p.key; return `<tr class="${on ? 'on' : ''}" data-town="moodof:${p.key}"><td class="l"><button aria-expanded="${on}">${MOOD_NAMES[p.key] || p.key}</button></td><td class="bar"><i class="${p.value < 0 ? 'neg' : 'pos'}" style="width:${w}%"></i></td><td class="${p.value < 0 ? 'bad' : 'good'}">${signed(p.value)}</td></tr>${on ? moodWhy(sim, p.key) : ''}`; };
  return `${head('Mood', `<b class="big">${Math.round(meanMood())}</b>`)}<table class="grid mood"><tbody><tr class="soft"><td class="l">Everyone starts at</td><td></td><td>${BASE_MOOD}</td></tr>${list.map(line).join('')}${near ? `<tr><td class="l bad" colspan="2">Close to leaving</td><td class="bad">${plural(near, 'home')}</td></tr>` : ''}</tbody></table>`;
}
export function peoplePage() {
  const sim = game.sim, pop = population(sim), r = T.rank(sim), occ = occupied(sim).length, share = r.next ? Math.min(100, Math.max(0, ((pop - r.pop) / (r.next.pop - r.pop)) * 100)) : 100;
  const later = [['Restaurant', K.RESTAURANT.opens, restUnlocked(sim)], ['Marina', K.MARINA.opens, marinaUnlocked(sim)]].filter(([, , open]) => !open).map(([n, at]) => `<tr><th>${n} from</th><td>${at} people</td></tr>`).join('');
  const rank = `<div class="rank"><span><b>${r.name}${r.pop ? `, ${r.pop}` : ''}</b><b>${r.next ? `${r.next.name}, ${r.next.pop}` : ''}</b></span><div><i style="width:${share}%"></i><b style="left:min(calc(${share}% + 6px), calc(100% - 40px))" class="${share > 14 ? 'in' : ''}">${fmt(pop)}</b></div></div>`;
  return { title: 'People', right: `<b>${fmt(pop)}</b> in ${plural(occ, 'home')}`, body: `<div class="cols"><section>${rank}<table class="kv">${later}<tr><th>Town size adds to lot prices</th><td>+${Math.round((townPrice(sim) - 1) * 100)}%</td></tr></table>${occ ? moodHtml(sim) : NOTHING}</section><section>${occ ? livesHtml(sim) + asksHtml(sim) : ''}${rulesHtml(sim)}${usualHtml(sim)}</section></div>` };
}

// ---------- lake ----------
export function lakePage(w) {
  const sim = game.sim, t = sim.town, now = acresPerBoat(sim), dry = t.dam.drainLeft > 0, month = Math.floor(sim.day / 30);
  const points = [...sim.history.filter((r) => r.apb != null).slice(-36).map((r) => ({ month: r.month, v: r.apb })), ...(Number.isFinite(now) && !dry ? [{ month, v: now }] : [])];
  const boats = dry ? '<p class="note">The lake is empty.</p>' : points.length > 2 ? runChart(points, w, { limit: K.BOAT_ACRES_GOOD, label: `Crowded below ${K.BOAT_ACRES_GOOD}` }) : `<p class="note">${Number.isFinite(now) ? `${fmt(now, 1)} now, crowded below ${K.BOAT_ACRES_GOOD}. The chart starts after a few months.` : 'No boats yet.'}</p>`;
  return { title: 'Lake', right: `<b>${fmt(t.acres)} acres</b>`, body: `<div class="cols"><section>${head('Acres of water per boat')}${boats}${dry ? '' : waterPane(sim)}${damPane(sim)}${growPane(sim)}</section><section>${worksHtml()}${roadsHtml()}</section></div>` };
}

// ---------- money ----------
const MONTHLY = new Set(['Water fees', 'Power fees', 'Marina, restaurant', 'Running costs', 'Staff, tax on unsold lots', 'Dam upkeep', 'Road upkeep', 'Beach, ramp, trail', 'Loan payments', 'Marina, restaurant costs']);
export const MONEY_TABS = ['Cash', 'Loans', 'Grants', 'Rates'];
function cashTab(sim, w, most) {
  const H = sim.history;
  if (!H.length) return '<p class="note">The first month has not ended yet.</p>';
  const show = H.slice(-most), val = (r, cats, s) => cats.reduce((a, c) => a + (r.ledger[c] || 0), 0) * s;
  const rows = monthRows().map(([name, cats, s, always]) => ({ name, cats, v: show.map((r) => val(r, cats, s)), always })).filter((x) => x.v.some((v) => Math.abs(v) >= 0.5));
  const td = (v, key) => `<td class="${v < -0.5 ? 'bad' : ''}">${Math.abs(v) < 0.5 ? '0' : key ? tap(key, minus(v)) : minus(v)}</td>`;
  const lines = (list) => list.map((x) => `<tr><td class="l">${x.name}</td>${x.v.map((v, i) => td(v, `month:${show[i].month}:${x.cats.join('+')}`)).join('')}</tr>`).join('');
  const regular = rows.filter((x) => MONTHLY.has(x.name)), once = rows.filter((x) => !MONTHLY.has(x.name)), sum = (list) => show.map((_, i) => list.reduce((a, x) => a + x.v[i], 0));
  const total = (name, v, key) => `<tr class="total"><td class="l">${name}</td>${v.map((x, i) => td(x, key?.(show[i]))).join('')}</tr>`;
  const sec = (name) => `<tr class="sec"><th class="l" colspan="${show.length + 1}">${name}</th></tr>`, years = yearsDone(sim);
  return `${head('Cash kept each month', 'in thousands')}${monthBars(H.slice(-12), w)}<table class="grid books"><thead><tr><th class="l">Reports</th>${show.map((r) => `<th><button data-rp-open="month:${r.month}">${r.label.replace(/ (Year|Y)/i, ' $1')}</button></th>`).join('')}</tr></thead><tbody>` +
    `${sec('Every month')}${lines(regular)}${total('Left from fees and bills', sum(regular))}${once.length ? sec('One time') + lines(once) : ''}${total('Kept', show.map((r) => r.net), (r) => `month:${r.month}:net`)}<tr class="total"><td class="l">Cash at month end</td>${show.map((r) => td(r.cash)).join('')}</tr></tbody></table>` +
    `${years ? `<div class="actions">${Array.from({ length: Math.min(4, years) }, (_, i) => `<button class="ghost small" data-rp-open="year:${years - 1 - i}">Year ${years - i} report</button>`).join('')}</div>` : ''}`;
}
/** What comes in and goes out every month as things stand, line by line. */
function feesTable(sim) {
  const { income, costs } = recurring(sim), i = sum(income), c = sum(costs), line = (x, s) => `<tr><td class="l wrap">${x.what}${x.how ? ` <small>${x.how}</small>` : ''}</td><td class="${s < 0 ? 'bad' : ''}">${x.why ? tap(x.why, minus(x.amt * s)) : minus(x.amt * s)}</td></tr>`;
  const big = (list) => list.filter((x) => x.amt >= 0.5), total = (name, v, cls = '') => `<tr class="total"><td class="l">${name}</td><td class="${cls}">${minus(v)}</td></tr>`;
  return `<table class="grid books"><tbody><tr class="sec"><th class="l" colspan="2">Comes in each month</th></tr>${big(income).map((x) => line(x, 1)).join('')}${total('Fees and income', i)}<tr class="sec"><th class="l" colspan="2">Goes out each month</th></tr>${big(costs).map((x) => line(x, -1)).join('')}${total('Bills', -c, 'bad')}${total(i >= c ? 'Left over each month' : 'Short each month', i - c, i < c ? 'bad' : 'good')}</tbody></table>`;
}
export function moneyPage(w, tab, most) {
  const sim = game.sim, debt = T.debt(sim);
  const body = tab === 'Loans' ? loansPane(sim) : tab === 'Grants' ? grantsPane(sim) || '<p class="note">No grants open now.</p>' : tab === 'Rates' ? `${utilsHtml()}${feesTable(sim)}` : most > 3 && w >= 1000 ? `<div class="cols"><section>${cashTab(sim, Math.floor(w * 0.6), most)}</section><section>${feesTable(sim)}</section></div>` : cashTab(sim, w, most);
  return { title: 'Money', right: `<b>${tap('cash', minus(sim.cash))}</b>${debt ? `, owes ${tap('debt', money(debt))}` : ''}`, tabs: MONEY_TABS, on: tab, body };
}

// ---------- the list of things to build ----------
/** [icon, name, what it does, price, button attribute or '', why not] */
export function buildList() {
  const sim = game.sim, t = sim.town, S = K.SERVICES, spots = buildSpots(), row = (ic, name, note, price, attr, off = false) => `<tr ${attr && !off ? attr : ''}><td>${icon(ic, 21)}</td><td class="l"><button ${off || !attr ? 'disabled' : ''}>${name}</button></td><td class="l wrap">${note}</td><td>${price}</td></tr>`, sec = (n) => `<tr class="sec"><th class="l" colspan="4">${n}</th></tr>`;
  const works = (k, ic, name) => row(ic, name, sim.plants[k] ? `${K.HOMES_PER_PLANT} more homes` : `for ${K.HOMES_PER_PLANT} homes`, money(K.PLANT_COST[k]), `data-act="plant-${k}"`, !canPay(K.PLANT_COST[k]));
  const block = growBlock(), mine = (id) => (id != null && game.lots[id]?.active ? id : null), biz = (ic, name, there, own, open, at, spot, price, note) => (there ? row(ic, name, `at ${there}`, own == null ? 'Built' : 'Yours', own == null ? '' : `data-build="open:${own}"`) : row(ic, name, !open ? `from ${at} people` : spot ? note : 'no lot has room', open && spot ? `from ${money(price)}` : '', `data-build="${name.toLowerCase()}"`, !open || !spot));
  return `<table class="grid build"><tbody>${sec('Land')}${row('road', 'Road', 'draw it on the map', `$${K.SURFACES[game.surface].cost}/ft`, 'data-build="road"', !!game.filling)}${row('dam', 'Bigger lake', block || 'a new dam downstream', '', 'data-town="grow"', !!block)}${spots.back ? row('lots', 'B lots', `${plural(spots.back.lots, 'lot')} across the road`, money(spots.back.cost), 'data-build="back"') : ''}` +
    `${sec('Utilities')}${works('water', 'drop', 'Water works')}${works('power', 'bolt', 'Power link')}` +
    `${sec('For residents')}${Object.entries(S).map(([id, s]) => row({ beach: 'beach', ramp: 'boat', trail: 'trail', dock: 'dock' }[id], s.name, servedText(s), t.services[id] ? 'Built' : money(s.cost), t.services[id] ? '' : `data-town="place:${id}"`, !canPay(s.cost))).join('')}` +
    `${sec('Business')}${biz('fork', 'Restaurant', spots.restAt, mine(t.rest?.lot), restUnlocked(sim), K.RESTAURANT.opens, spots.rest, spots.restCost, 'run it or rent it out')}${biz('anchor', 'Marina', spots.marinaAt, mine(t.marina?.piers[0]?.lot), marinaUnlocked(sim), K.MARINA.opens, spots.marina, spots.marinaCost, 'slips for 10 to 40 boats')}</tbody></table>`;
}
