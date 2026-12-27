// What the player sees and taps on a lot between the sale and the home, and on a wide lot: rows and buttons for the lot card, the
// to-do lines and the usual choices. The rules are in deals.js and widelots.js. Buttons carry data-town, handled by townAct in townui.js.
import { game, money, canPay } from './plan.js';
import { tap } from './explain.js';
import { FINISHES, PERMITS, SNAGS } from './constants.js';
import { lotName } from './economy.js';
import { lotWork, needsWork, patience, permitOf, usualFinish, snagView, waitingLots } from './deals.js';
import { wishes, niceRoad, plainRoads } from './widelots.js';

const row = (k, v, cls = '') => `<tr class="${cls}"><th>${k}</th><td>${v}</td></tr>`;
const months = (n) => `${n} month${n === 1 ? '' : 's'}`;
const btn = (act, text, off = false, ghost = false) => `<button data-town="${act}" class="${ghost ? 'ghost' : ''}" ${off ? 'disabled' : ''}>${text}</button>`;
const chips = (act, list, on) => `<div class="chips">${list.map(([id, name, sub]) => `<button class="chip ${id === on ? 'on' : ''}" data-town="${act}:${id}">${name}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
const label = (text, right = '') => `<div class="ttl"><b>${text}</b><span>${right}</span></div>`;

/** Where the lot is on its way to a home: ['Signed', 'Lot work', ...] with the step it is at. */
const STEPS = ['Signed', 'Lot work', 'Closing', 'Permit', 'Building'];
export function lotStep(l) {
  if (!l.sold || l.home) return -1;
  if (l.build) return 4;
  if (!l.deal) return 3;
  return l.deal.done ? 2 : 1;
}
export function stepsHtml(l) {
  const at = lotStep(l);
  return at < 0 ? '' : `<div class="lotsteps">${STEPS.map((s, i) => `<span class="${i < at ? 'done' : i === at ? 'now' : ''}">${s}</span>`).join('')}</div>`;
}
/** Rows for the money still to come, and what the lot waits for. */
export function dealRows(sim, l) {
  if (!l.deal) return '';
  const d = l.deal;
  let h = row('Paid so far', money(d.paid)) + row('Paid at closing', tap(`closing:${l.id}`, money(d.due + d.back)));
  if (l.work > 0) h += row('Lot work', `${FINISHES[d.finish].name.toLowerCase()} finish, ${months(l.work)} left`);
  else if (d.done) h += row('Closing', l.snag ? 'after your answer' : 'at the end of the month');
  else h += row('Buyer waits', `${months(patience(sim, l))} more`, patience(sim, l) <= 2 ? 'bad' : '');
  return h;
}
/** The surprise on a lot with its answers. */
export function snagHtml(sim, l) {
  if (!l.snag) return '';
  const v = snagView(sim, l);
  return `<div class="choice open">${label(v.title, `lot ${lotName(l)}, ${months(v.months)}`)}${v.options.map((o, i) =>
    `<button class="opt" data-town="snag:${l.id}:${i}" ${o.can ? '' : 'disabled'}><b>${o.label}${o.cost ? ` ${money(o.cost)}` : ''}</b><small>${o.can ? o.text : 'not enough cash'}</small></button>`).join('')}<p class="note">No answer means: ${v.options.at(-1).label.toLowerCase()}.</p></div>`;
}
/** The three finishes to start with, each with its cost. */
export function finishHtml(sim, l) {
  if (!needsWork(l)) return '';
  if (!l.roadOk) return '';
  return `<table class="grid finish"><thead><tr><th class="l">Start lot work</th><th>Buyer adds</th><th>Time</th><th>Cost</th></tr></thead><tbody>${Object.entries(FINISHES).map(([id, f]) => {
    const w = lotWork(sim, l, id);
    return `<tr><td class="l">${f.name}</td><td>${tap(`lotwork:${l.id}:${id}`, money(w.back))}</td><td>${f.months} mo</td><td>${btn(`work:${l.id}:${id}`, money(w.total), !canPay(w.total))}</td></tr>`;
  }).join('')}</tbody></table>`;
}
/** Which homes may be built here, until one stands. */
export function permitHtml(sim, l) {
  if (!sim.town || l.home || l.build || l.site || !l.active) return '';
  return label('Home size allowed') + chips(`permit:${l.id}`, Object.entries(PERMITS).map(([id, p]) => [id, p.name, p.pace > 1 ? 'builds sooner' : p.pace < 1 ? 'builds later' : '']), permitOf(sim, l));
}
/** What the buyer of a wide lot looks for. */
export function wishRows(sim, l) {
  const w = sim?.town ? wishes(sim, l) : [], miss = w.filter((x) => !x.met);
  if (!w.length) return '';
  return row('Buyers want', miss.length ? miss.map((x) => x.what.toLowerCase()).join(', ') : 'nothing more', miss.length ? 'bad' : 'good');
}
export function niceRoadButton(sim, l) {
  const r = niceRoad(sim, l);
  return r ? btn(`nice:${r.key}`, `Nicer road ${money(r.cost)}`, !canPay(r.cost), true) : '';
}
/** All the plain roads along wide lots, for the roads panel. */
export function niceRoadsHtml(sim) {
  const all = plainRoads(sim), cost = all.reduce((a, r) => a + r.cost, 0);
  return all.length ? `<div class="actions">${btn('nice:all', `Nicer road at all wide lots ${money(cost)}`, !canPay(cost), true)}</div>` : '';
}
/** The usual finish and home size, for every lot that has none of its own. */
export function usualHtml(sim) {
  return label('Usual lot finish') + chips('finish', Object.entries(FINISHES).map(([id, f]) => [id, f.name, `${months(f.months)}${f.taste ? `, mood ${f.taste > 0 ? '+' : '&minus;'}${Math.abs(f.taste)}` : ''}`]), usualFinish(sim)) +
    label('Usual home size') + chips('permit:all', Object.entries(PERMITS).map(([id, p]) => [id, p.name, p.pace > 1 ? 'builds sooner' : p.pace < 1 ? 'builds later' : '']), sim.town.permit || 'any');
}
/** To-do lines for lots: a surprise to answer, sold lots to get ready. Null for anything else. */
export function lotLine(sim, q) {
  if (q.kind === 'snag') return snagHtml(sim, sim.lots[q.lot]);
  if (q.kind !== 'lotwork') return null;
  const w = waitingLots(sim), first = Math.min(...w.map((l) => patience(sim, l))), one = Math.min(...w.map((l) => lotWork(sim, l).total));
  const names = w.length < 4 ? `Lot ${w.map(lotName).join(', ')}` : `${w.length} sold lots`;
  return `<div class="offer ${first <= 2 ? 'urgent' : ''}"><span data-town="show:${q.lot}">${names} to get ready<small>${first <= 2 ? `a buyer leaves in ${months(first)}` : `${usualFinish(sim)} finish`}</small></span>${btn('workall', `Start ${sim.cash < q.cost && w.length > 1 ? 'what fits' : money(q.cost)}`, sim.cash < one)}</div>`;
}
export const snagTitle = (e) => SNAGS[e.snag]?.title;
