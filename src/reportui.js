// The monthly report and the year's report: a page over the game that opens at a month's end. The data comes from report.js.
// Everything is drawn in section() blocks with rp- classes (end of style.css), so the look can change without touching what is said.
// Buttons: data-town goes to townAct like anywhere else; data-rp is handled here; data-rp-lot shows a lot on the map, with a way back.
import { game, money, fmt, monthRows } from './plan.js';
import { reason } from './explain.js';
import { exact } from './format.js';
import { lotName } from './economy.js';
import { monthLabel, requests } from './sim.js';
import { damGrade } from './mood.js';
import { MOOD_NAMES, newsText } from './townui.js';
import { COMPLAINTS } from './mood.js';
import { SNAGS } from './constants.js';
import { callIdeas, firstNames, plural } from './household.js';
import { monthReport, yearReport, yearsDone, movers } from './report.js';
import { callsText, cap, thing } from './homeui.js';
import { escapeHtml } from './names.js';

/** What is open: { kind: 'month' | 'year', n (month or year number) }, and the sums unfolded in it. */
let page = null, opened = new Set(), speedWas = 0, bar = null, hooks = { show: () => {}, changed: () => {} };
const $ = (id) => document.getElementById(id);
export const MODES = { month: 'Every month', year: 'Every year', off: 'Never' };
export const modeOf = (sim) => sim.town?.reports || 'month';

const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const signed = (v, f = fmt) => (Math.round(v) === 0 ? 'same' : `${v > 0 ? '+' : '&minus;'}${f(Math.abs(v))}`);
const lotTag = (id) => `<button class="rp-lot" data-rp-lot="${id}">${lotName(game.lots[id])}</button>`;
const fam = (n) => (n ? `the ${plural(n)}` : 'new owners');
const nice = (n) => `${fmt(n)} ${n === 1 ? 'person' : 'people'}`;
/** A line: text on the left, a figure on the right. `tone`: good, bad or nothing. */
const row = (text, right = '', { tone = '', sub = '', lot = null } = {}) => `<li class="${tone}">${lot != null ? lotTag(lot) : ''}<span>${text}${sub ? ` <small>${sub}</small>` : ''}</span>${right !== '' ? `<b>${right}</b>` : ''}</li>`;
/** A money line that unfolds into the payments behind it. */
function sumRow(text, amt, key, sub = '') {
  const on = opened.has(key), lines = (on && reason(key)?.lines.filter(Boolean)) || [];
  return `<li class="${amt < 0 ? 'bad' : ''} rp-sum"><button data-rp="sum" data-key="${key}" aria-expanded="${on}"><span>${text}${sub ? `<small>${sub}</small>` : ''}</span><b>${money(amt).replace('-', '&minus;')}</b></button>` +
    `${on ? `<ul class="rp-why">${lines.length ? lines.map((l) => row(l.what, l.text ?? exact(l.amt).replace('-', '&minus;'), { sub: l.how || '' })).join('') : row('No details kept for this month')}</ul>` : ''}</li>`;
}
const section = (id, title, body, right = '') => (body ? `<section class="rp-sec rp-${id}"><h3>${title}${right ? `<span>${right}</span>` : ''}</h3><ul>${body}</ul></section>` : '');
const fig = (name, value, change = '', tone = '') => `<div class="${tone}"><small>${name}</small><b>${value}</b><i>${change}</i></div>`;
/** Up to `n` rows, then how many more there were. */
const some = (list, n, draw, rest) => list.slice(0, n).map(draw).join('') + (list.length > n ? row(`and ${list.length - n} ${rest}`) : '');

// ---------- the month ----------
function headText(h, r) {
  switch (h.k) {
    case 'damFailed': return 'The dam failed';
    case 'lakeFull': return 'The bigger lake is full';
    case 'marinaOpen': return 'The marina opened';
    case 'restOpen': return 'The restaurant opened';
    case 'people': return `${fmt(h.n)} people live here now`;
    case 'result': return h.e.places?.[0]?.lb ? `The ${plural(h.e.places[0].n)} win the ${h.e.name.toLowerCase()} with a ${h.e.places[0].lb} lb fish` : `${fmt(h.e.came)} people came to the ${h.e.name.toLowerCase()}`;
    case 'leaving': return `${h.n} households left`;
    case 'built': return `Lot ${lotName(game.lots[h.e.lot])} is finished${h.e.who ? ` and the ${plural(h.e.who)} moved in` : ''}`;
    case 'left': return `The ${h.e.who ? plural(h.e.who) : 'owners'} left lot ${lotName(game.lots[h.e.lot])}`;
    case 'sold': return `Lot ${lotName(game.lots[h.e.lot])} sold for ${money(h.e.amount)}`;
    case 'started': return `Work began on the house at lot ${lotName(game.lots[h.e.lot])}`;
    default: return r.net >= 0 ? 'A quiet month' : 'A quiet month, with bills to pay';
  }
}
function people(d) {
  const out = [];
  for (const e of d.built) out.push(row(`${e.type === 'built' ? 'Finished' : 'Empty home taken'}, ${fam(e.who)} moved in`, `+${e.people}`, { tone: 'good', lot: e.lot }));
  for (const e of d.left) out.push(row(`${cap(fam(e.who))} left`, `&minus;${e.people}`, { tone: 'bad', sub: MOOD_NAMES[e.why] || '', lot: e.lot }));
  for (const e of d.sold) out.push(row(`Sold to ${fam(e.who)}`, money(e.amount), { lot: e.lot, sub: e.from ? `you talked them up from ${money(e.from)}` : '' }));
  for (const e of d.walked) out.push(row(`${e.who ? cap(fam(e.who)) : 'A buyer'} left the table`, money(e.amount), { tone: 'bad', lot: e.lot }));
  for (const e of d.friends) out.push(row(`A friend of ${fam(e.who)} offers`, money(e.amount), { tone: 'good', lot: e.lot }));
  for (const e of d.vows) out.push(row(e.type === 'vowKept' ? `You kept your promise to ${fam(e.who)}` : `You broke your promise to ${fam(e.who)}`, '', { tone: e.type === 'vowKept' ? 'good' : 'bad', sub: thing(e.key), lot: e.lot }));
  for (const e of d.grew) out.push(row(`${cap(fam(e.who))} added on`, e.people > 0 ? `+${e.people}` : '', { lot: e.lot }));
  const quiet = [[d.closed, 'Paid in full'], [d.started, 'Started building']].filter(([l]) => l.length).map(([l, t]) => row(`${t} ${l.slice(0, 8).map((e) => lotTag(e.lot)).join(' ')}${l.length > 8 ? ` and ${l.length - 8} more` : ''}`));
  return some(out, 8, (x) => x, 'more') + quiet.join('');
}
const PLACE = ['1st', '2nd', '3rd'];
function onLake(d, r, before) {
  const out = [];
  for (const e of d.results) {
    if (e.places?.[0]?.lb) {
      out.push(row(`<strong>${e.name}</strong>`, e.cash ? signed(e.cash, money) : '', { sub: [e.say, e.record === 'broken' ? 'new lake record' : e.record === 'first' ? 'first lake record' : ''].filter(Boolean).join(', ') }));
      out.push(...e.places.map((p, i) => row(`${PLACE[i]}, ${plural(p.n)} ${p.lot != null ? lotTag(p.lot) : '<small class="rp-in">visitors</small>'}`, `${p.lb} lb`)));
    } else out.push(row(`<strong>${e.name}</strong>`, `${fmt(e.came)} came`, { sub: [e.say, e.places?.[0] ? `best boat: ${fam(e.places[0].n)}` : ''].filter(Boolean).join(', ') }));
  }
  for (const g of d.gambles) out.push(row(`${escapeHtml(g.text)}: ${g.say || (g.won ? 'went well' : 'went badly')}`, g.cash ? signed(g.cash, money) : '', { tone: g.won ? 'good' : 'bad' }));
  if (r.water != null && before?.water != null && Math.abs(r.water - before.water) >= 2) out.push(row('Water quality', `${r.water}, ${signed(r.water - before.water)}`, { tone: r.water < before.water ? 'bad' : 'good' }));
  out.push(...d.other.map((e) => (e.type === 'inspected' ? row('Dam inspected', `${e.rating}, ${e.grade.toLowerCase()}`, { tone: damGrade(e.rating).mood < 0 ? 'bad' : '' }) : e.type === 'grant' ? row('Grant paid', money(e.amount), { tone: 'good' }) : row(newsText(e), '', { tone: ['damFailed', 'restClosed', 'petition', 'dealFell'].includes(e.type) ? 'bad' : '' }))));
  return out.join('');
}
const stars = (now, was) => `rated ${now.toFixed(1)} of 5${was != null && Math.abs(now - was) >= 0.05 ? `, ${now > was ? 'up' : 'down'} from ${was.toFixed(1)}` : ''}`;
function business(r, before) {
  let h = '';
  if (r.rest) {
    const b = before?.rest;
    if (!r.rest.open) h += row('Restaurant', 'closed', { tone: 'bad' });
    else if (!r.rest.own) h += row('Restaurant rent', money(r.rest.profit));
    else h += sumRow('Restaurant sales', r.rest.sales, `month:${r.month}:restIn`, `${fmt(r.rest.guests)} guests${b?.guests ? `, ${signed(r.rest.guests - b.guests)}` : ''}${r.rest.full > 1.05 ? ', people waited for tables' : ''}`) +
      sumRow('Restaurant costs', r.rest.profit - r.rest.sales, `month:${r.month}:restOut`) + row('Restaurant made', money(r.rest.profit).replace('-', '&minus;'), { tone: r.rest.profit < 0 ? 'bad' : 'good', sub: stars(r.rest.stars, b?.stars) });
  }
  if (r.marina) { const b = before?.marina; h += row('Marina made', money(r.marina.profit).replace('-', '&minus;'), { tone: r.marina.profit < 0 ? 'bad' : 'good', sub: `${r.marina.slips} of ${r.marina.of} slips rented, ${stars(r.marina.stars, b?.stars)}` }); }
  return h;
}
const MISSED = {
  choiceLapsed: (e) => [escapeHtml(e.title), 'no answer given'], snagLapsed: (e) => [`Lot ${lotName(game.lots[e.lot])}: ${SNAGS[e.snag].title}`, 'no answer given'],
  dealLeft: (e) => [`Lot ${lotName(game.lots[e.lot])}: ${cap(fam(e.who))} stopped waiting`, 'deposit returned'], petitionIgnored: (e) => [`Petition: ${COMPLAINTS[e.cause].toLowerCase()}`, 'mood down'], promiseBroken: () => ['You broke the rate promise', 'mood down'],
};
function needsYou(d, sim, live) {
  let h = d.missed.map((e) => { const [t, sub] = MISSED[e.type](e); return row(t, 'Missed', { tone: 'bad', sub }); }).join('');
  if (!live) return h;
  const list = requests(sim), todo = (text) => `<li><button class="rp-go" data-rp="todo"><span>${text}</span></button></li>`;
  h += sim.offers.map((o) => todo(`Offer for ${o.lots.map((i) => lotName(game.lots[i])).join(', ')}: ${money(o.total)}, asking ${money(o.asking)}`)).join('');
  return h + list.slice(0, 3).map((q) => todo(q.text)).join('') + (list.length > 3 ? todo(`and ${list.length - 3} more`) : '');
}
const IDEA = { leaving: 'about to leave', new: 'just moved in', low: 'not happy', star: 'you follow them' };
function houseCalls(sim) {
  return callIdeas(sim).map(({ l, why, sat }) => `<li>${lotTag(l.id)}<span>${firstNames(l.home.fam).join(' and ')} ${l.home.fam.n}, ${IDEA[why]}</span><b>${Math.round(sat)}</b><button class="ghost" data-town="see:${l.id}">Visit</button></li>`).join('');
}
function followed(r, before) {
  return (r.stars || []).filter((s) => game.lots[s.lot]?.active).map((s) => {
    const was = before?.stars?.find((x) => x.lot === s.lot), l = game.lots[s.lot], who = l.home?.fam || l.buyer;
    return row(who ? `The ${plural(who.n)}` : 'Not sold', money(s.value), { lot: s.lot, sub: s.mood == null ? '' : `mood ${s.mood}${was?.mood != null && was.mood !== s.mood ? `, ${signed(s.mood - was.mood)}` : ''}` });
  }).join('');
}
const BIZ = ['marinaIn', 'marinaOps']; // already told under Restaurant and marina
const minus = (v) => money(v).replace('-', '&minus;');
/** This month against the one before, with the lines that moved most. A tap on a line unfolds its payments. */
function moneyPart(r, before) {
  const M = `month:${r.month}:`, was = (v) => (before ? `<td>${v == null ? '' : minus(v)}</td>` : ''), by = (v, w) => (before ? `<td class="${v < w ? 'neg' : 'pos'}">${w == null || Math.abs(v - w) < 0.5 ? '' : signed(v - w, money)}</td>` : '');
  const list = movers(r, before, monthRows().filter(([, cats]) => !(r.rest || r.marina) || !BIZ.some((k) => cats.includes(k))));
  const why = (key) => { const lines = reason(key)?.lines.filter(Boolean) || []; return `<tr class="rp-why"><td colspan="4"><ul>${lines.length ? lines.map((l) => row(l.what, l.text ?? exact(l.amt).replace('-', '&minus;'), { sub: l.how || '' })).join('') : row('No payments')}</ul></td></tr>`; };
  const tr = (x) => { const key = M + x.key, on = opened.has(key); return `<tr><th><button data-rp="sum" data-key="${key}" aria-expanded="${on}">${x.name}</button></th>${was(x.was)}<td class="${x.now < 0 ? 'neg' : ''}">${x.now ? minus(x.now) : '0'}</td>${by(x.now, x.was)}</tr>${on ? why(key) : ''}`; };
  const total = (name, v, w, cls = '') => `<tr class="${cls}"><th>${name}</th>${was(w)}<td class="${v < 0 ? 'neg' : ''}">${minus(v)}</td>${by(v, w)}</tr>`;
  return `<li class="rp-table"><table class="rp-books"><thead><tr><th></th>${before ? `<td>${before.label.split(' ')[0]}</td>` : ''}<td>${r.label.split(' ')[0]}</td>${before ? '<td>Change</td>' : ''}</tr></thead><tbody>${list.map(tr).join('')}` +
    `${total('All income', r.income, before?.income, 'sub')}${total('All costs', -r.spent, before && -before.spent)}${total('Net', r.net, before?.net, 'sum')}${r.owed ? total('Owed on loans', r.owed, before?.owed) : ''}</tbody></table></li>`;
}
let shot = { key: '', url: '' };
/** The lot the month was about, seen from above. Taken once for each report. */
function picture(m, lot) {
  const key = `${m}:${lot}`;
  if (shot.key !== key) shot = { key, url: hooks.photo?.(lot, Math.min(700, innerWidth), 118) || '' };
  return shot.url;
}
function monthPage(sim, m) {
  const d = monthReport(sim, m);
  if (!d) return '';
  const { r, before } = d, live = m === sim.history.at(-1).month, dp = r.pop - r.popBefore;
  const mood = r.mood != null && before?.mood != null ? r.mood - before.mood : 0;
  const figs = fig('Net', minus(r.net), '', r.net < 0 ? 'bad' : 'good') + fig('Cash', minus(r.cash), '', r.cash < 0 ? 'bad' : '') + fig('People', fmt(r.pop), dp ? signed(dp) : '', dp < 0 ? 'bad' : 'good') + fig('Mood', r.mood ?? '–', mood ? signed(mood) : '', mood < 0 ? 'bad' : 'good');
  const lot = d.headline.e?.lot, shot = lot != null && game.lots[lot]?.active ? picture(m, lot) : '';
  return `<div class="rp-figs">${figs}</div>${shot ? `<img class="rp-shot" src="${shot}" alt="Lot ${lotName(game.lots[lot])} from above">` : ''}<h2>${d.detail ? headText(d.headline, r) : `${r.net >= 0 ? 'Up' : 'Down'} ${money(Math.abs(r.net))}`}</h2><div class="rp-cols">` +
    section('need', 'Needs you', needsYou(d, sim, live)) + section('people', 'Lots', people(d)) + section('lake', 'Lake', onLake(d, r, before)) + section('biz', 'Restaurant and marina', business(r, before)) +
    section('money', 'Money', moneyPart(r, before)) + section('star', 'Lots you follow', followed(r, before)) + (live ? section('calls', 'Worth a visit', houseCalls(sim), callsText(sim)) : '') + '</div>';
}

// ---------- the year ----------
/** Thousands for a small label: 7.3, 143. */
const short = (k) => (Math.abs(k) < 10 && Math.round(k * 10) % 10 ? k.toFixed(1) : String(Math.round(k)));
/** Twelve columns, one for each month; `tone` colours by the sign. The picked or last one is written out. */
function columns(id, title, list, say, tone) {
  const hi = Math.max(0, ...list.map((x) => x.v)), lo = Math.min(0, ...list.map((x) => x.v)), span = hi - lo || 1, i = bar?.id === id ? bar.i : list.length - 1;
  return `<figure class="rp-chart"><figcaption>${title}<b>${list[i].label}: ${say(list[i].v)}</b></figcaption><div class="rp-bars${lo < 0 ? ' below' : ''}">${list.map((x, n) =>
    `<button data-rp="bar" data-id="${id}" data-i="${n}" class="${n === i ? 'on' : ''}" aria-label="${x.label}: ${say(x.v)}"><i class="${tone ? (x.v < 0 ? 'neg' : 'pos') : ''}" style="top:${((hi - Math.max(x.v, 0)) / span) * 100}%;height:${(Math.abs(x.v) / span) * 100}%"><em class="${x.v < 0 ? 'under' : ''}">${tone ? minus(short(x.v / 1000)) : fmt(x.v)}</em></i></button>`).join('')}<hr style="top:${(hi / span) * 100}%"></div>` +
    `<div class="rp-ticks">${list.map((x) => `<span>${x.label.slice(0, 3)}</span>`).join('')}</div></figure>`;
}
function yearPage(sim, y) {
  const d = yearReport(sim, y);
  if (!d) return '';
  const s = d.sums, b = d.before, k = d.kept, dp = d.pop[1] - d.pop[0];
  const figs = fig('Your grade', d.grade || '–', d.mood == null ? '' : `mood ${Math.round(d.mood)}`, d.grade === 'F' || d.grade === 'D' ? 'bad' : d.grade === 'A' || d.grade === 'B' ? 'good' : '') + fig('People', fmt(d.pop[1]), signed(dp), dp < 0 ? 'bad' : 'good') +
    fig('Net', minus(s.net), b ? `year ${y} ${minus(b.net)}` : '', s.net < 0 ? 'bad' : 'good') + fig('Cash', minus(d.cash), d.cashBefore != null ? signed(d.cash - d.cashBefore, money) : '', d.cash < 0 ? 'bad' : '');
  const val = (x, cats, sg) => cats.reduce((a, c) => a + (x.ledger[c] || 0), 0) * sg;
  const rows = monthRows().map(([name, cats, sg]) => ({ name, now: val(s, cats, sg), was: b ? val(b, cats, sg) : null })).filter((x) => Math.abs(x.now) >= 0.5 || Math.abs(x.was || 0) >= 0.5);
  const table = `<li class="rp-table"><table class="grid"><thead><tr><th class="l"></th>${b ? `<th>Year ${y}</th>` : ''}<th>Year ${y + 1}</th></tr></thead><tbody>${rows.map((x) => `<tr><td class="l">${x.name}</td>${b ? `<td class="${x.was < 0 ? 'neg' : ''}">${x.was ? minus(x.was) : '–'}</td>` : ''}<td class="${x.now < 0 ? 'neg' : ''}">${x.now ? minus(x.now) : '–'}</td></tr>`).join('')}<tr class="total"><td class="l">Net</td>${b ? `<td>${minus(b.net)}</td>` : ''}<td>${minus(s.net)}</td></tr></tbody></table></li>`;
  const honours = !k ? '' : (k.happy ? row(`Happiest home ${lotTag(k.happy.lot)} The ${plural(k.happy.n)}`, `mood ${k.happy.mood}`) : '') + (k.fish ? row(`Biggest fish ${k.fish.lot != null ? lotTag(k.fish.lot) : ''} The ${plural(k.fish.n)}`, `${k.fish.lb} lb`, { sub: k.fish.name }) : '') +
    (k.sale ? row(`Top sale ${lotTag(k.sale.lot)} ${k.sale.n ? `The ${plural(k.sale.n)}` : ''}`, money(k.sale.amount), { sub: monthLabel(k.sale.month) }) : '') + row('Best month', minus(d.best.net), { sub: d.best.label }) + row('Hardest month', minus(d.worst.net), { sub: d.worst.label, tone: d.worst.net < 0 ? 'bad' : '' });
  const change = (now, was) => (b ? `${fmt(now)}, was ${fmt(was)}` : fmt(now));
  const town = [['Lots sold', 'sold'], ['Homes finished', 'built'], ['People moved in', 'movedIn'], ['People left', 'movedOut']].filter(([, k]) => s[k] || b?.[k]).map(([n, k]) => row(n, change(s[k], b?.[k]))).join('') + (d.last.worth ? row('All property is worth', money(d.last.worth)) : '');
  const you = !k ? '' : row('Gifts you brought', k.gifts ? `${k.gifts}, ${k.liked} just right` : 'none') + (k.friends ? row('Friends they sent you', k.friends, { tone: 'good' }) : '') + row('Events on the lake', k.events || 'none') + row('Things you missed', k.missed || 'none', { tone: k.missed ? 'bad' : 'good' });
  const biz = [['Restaurant made', ['restIn'], ['restOut']], ['Marina made', ['marinaIn'], ['marinaOps']]].map(([n, i, o]) => { const v = val(s, i, 1) - val(s, o, 1); return val(s, i, 1) || val(s, o, 1) ? row(n, minus(v), { tone: v < 0 ? 'bad' : 'good' }) : ''; }).join('');
  return `<h2>${dp > 0 ? `${nice(dp)} more than a year ago` : dp < 0 ? `${nice(-dp)} fewer than a year ago` : 'A year on the lake'}</h2><div class="rp-figs">${figs}</div><div class="rp-cols">` +
    `<section class="rp-sec rp-charts">${columns('pop', 'People', d.months.map((r) => ({ label: r.label, v: r.pop })), fmt)}${columns('net', 'Net each month, in thousands', d.months.map((r) => ({ label: r.label, v: r.net })), minus, true)}</section>` +
    section('best', 'Best of the year', honours) + section('people', 'Homes and people', town) + section('you', 'You and your residents', you) + section('biz', 'Restaurant and marina', biz) + section('money', 'Money', table) + '</div>';
}

// ---------- opening and closing ----------
const body = () => (page.kind === 'year' ? yearPage(game.sim, page.n) : monthPage(game.sim, page.n));
function draw() {
  const sim = game.sim, el = $('report-page'), last = sim.history.at(-1).month, y = page.kind === 'year', twin = y ? { kind: 'month', n: page.n * 12 + 11, name: 'December' } : page.n % 12 === 11 ? { kind: 'year', n: Math.floor(page.n / 12), name: `Year ${Math.floor(page.n / 12) + 1}` } : null;
  const scroll = el.querySelector('.rp-body')?.scrollTop || 0, back = y ? page.n > 0 : page.n > sim.history[0].month, on = y ? page.n + 1 < yearsDone(sim) : page.n < last;
  const title = y ? `Year ${page.n + 1}` : `${FULL[page.n % 12]}, year ${Math.floor(page.n / 12) + 1}`;
  el.innerHTML = `<div class="rp-card" role="dialog" aria-modal="true" aria-label="Report, ${title}" tabindex="-1"><header class="rp-head"><button class="ghost" data-rp="prev" aria-label="Earlier" ${back ? '' : 'disabled'}>&lsaquo;</button><div><b>${title}</b><small>${escapeHtml(game.names.lake || '')}</small></div>` +
    `<button class="ghost" data-rp="next" aria-label="Later" ${on ? '' : 'disabled'}>&rsaquo;</button>${twin ? `<button class="ghost rp-twin" data-rp="twin" data-kind="${twin.kind}" data-n="${twin.n}">${twin.name}</button>` : ''}</header>` +
    `<div class="rp-body">${body()}</div><footer class="rp-foot"><label>Show <select data-rp="mode">${Object.entries(MODES).map(([id, n]) => `<option value="${id}" ${id === modeOf(sim) ? 'selected' : ''}>${n.toLowerCase()}</option>`).join('')}</select></label><button data-rp="close">${speedWas ? 'Continue' : 'Close'}</button></footer></div>`;
  el.querySelector('.rp-body').scrollTop = scroll;
}
/** Put the report away for a stop at a lot. True when there was one. */
export function hideReport() { if (!reportOpen()) return false; $('report-page').classList.add('hidden'); return true; }
export function showReport() { if (page) { $('rp-back').classList.add('hidden'); $('report-page').classList.remove('hidden'); draw(); } }
export const reportOpen = () => !!page && !$('report-page').classList.contains('hidden');
/** Open a report; the clock stops and goes on at the same speed afterwards. */
export function openReport(kind, n) {
  if (!game.sim?.history.length) return;
  if (!page) { speedWas = game.speed; game.speed = 0; }
  page = { kind, n }; opened = new Set(); bar = null;
  $('rp-back').classList.add('hidden');
  $('report-page').classList.remove('hidden');
  $('report-page').innerHTML = '';
  draw();
  $('report-page').querySelector('.rp-card').focus({ preventScroll: true });
  hooks.changed();
}
export function closeReport(resume = true) {
  if (!page) return;
  page = null;
  $('report-page').classList.add('hidden');
  $('report-page').innerHTML = '';
  $('rp-back').classList.add('hidden');
  if (resume && game.phase === 'sell' && !game.sim?.over) game.speed = speedWas;
  hooks.changed();
  if (resume) hooks.closed?.();
}
/** Called after month ends: the year's report in December, else the month's, as often as the player asked for. True when one opened. */
export function reportDue(made) {
  const sim = game.sim, r = made.at(-1), mode = modeOf(sim);
  if (!sim.town || sim.over || !r || mode === 'off') return false;
  const year = made.find((x) => x.month % 12 === 11);
  if (year) openReport('year', Math.floor(year.month / 12));
  else if (mode === 'month') openReport('month', r.month);
  return !!(year || mode === 'month');
}
export function refreshReport() { if (reportOpen()) draw(); }
/** `show(lot)`: select a lot on the map. `todo()`: open the to-do list. `changed()`: the speed or the town changed. */
export function initReport(h) {
  hooks = h;
  const el = $('report-page');
  document.addEventListener('click', (ev) => {
    const o = ev.target.closest('[data-rp-open]');
    if (o) { const [kind, n] = o.dataset.rpOpen.split(':'); openReport(kind, +n); }
    if (ev.target.closest('#rp-back')) { $('rp-back').classList.add('hidden'); $('report-page').classList.remove('hidden'); draw(); }
  });
  el.addEventListener('click', (ev) => {
    const lot = ev.target.closest('[data-rp-lot]');
    if (lot) { ev.stopPropagation(); el.classList.add('hidden'); $('rp-back').classList.remove('hidden'); hooks.show(+lot.dataset.rpLot); return; }
    const b = ev.target.closest('[data-rp]');
    if (!b || b.tagName === 'SELECT') return;
    const what = b.dataset.rp;
    if (what === 'close') closeReport();
    else if (what === 'todo') { closeReport(); hooks.todo(); }
    else if (what === 'prev' || what === 'next') openReport(page.kind, page.n + (what === 'next' ? 1 : -1));
    else if (what === 'twin') openReport(b.dataset.kind, +b.dataset.n);
    else if (what === 'bar') { bar = { id: b.dataset.id, i: +b.dataset.i }; draw(); }
    else if (what === 'sum') { const k = b.dataset.key; if (!opened.delete(k)) opened.add(k); draw(); el.querySelector(`[data-key="${k}"]`)?.focus({ preventScroll: true }); }
  });
  el.addEventListener('change', (ev) => { if (ev.target.dataset.rp === 'mode') game.sim.town.reports = ev.target.value; });
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && reportOpen()) closeReport(); });
}
