// Offers for lots, and talking a buyer up. The rules are in haggle.js. Buttons carry data-town="haggle:what:offer", handled by haggleAct.
import { money } from './plan.js';
import { lotName, priceText } from './economy.js';
import { monthIndex } from './simbase.js';
import { acceptOffer, declineOffer } from './sim.js';
import { plural } from './household.js';
import { HAGGLE } from './constants.js';
import * as H from './haggle.js';

const ui = { ask: {}, gone: null }; // the price asked per offer, how the last talk ended
const btn = (what, id, text, { off = false, ghost = false } = {}) => `<button data-town="haggle:${what}:${id}" class="${ghost ? 'ghost' : ''}" ${off ? 'disabled' : ''}>${text}</button>`;
const months = (n) => `${n} month${n === 1 ? '' : 's'}`;
const k = (v) => `$${priceText(v)}`; // to the hundred: a haggle is about small steps

const OPENING = {
  love: 'The kids already picked a spot for the dock.', cash: 'We pay cash, and we are in no hurry.', bank: 'The bank set our limit. We are close to it.',
  rival: 'We look at a lot on another lake this weekend.', bulk: 'I buy several at once, so I expect a better price.',
};
const who = (o) => (o.friend ? `A friend of the ${plural(o.friend.n)}` : o.talk?.kind === 'bulk' ? `${o.talk.n} Homes` : o.talk ? `The ${plural(o.talk.n)}` : 'A buyer');
const lotsOf = (sim, o) => o.lots.map((i) => lotName(sim.lots[i])).join(', ');
/** What they say now. */
function says(o) {
  const t = o.talk, now = k(o.total);
  if (t.said === 'firm') return `${now}. That is as far as we go.`;
  if (t.said === 'up') return `${k(t.last)} is too much. We could do ${now}.`;
  return OPENING[t.kind];
}
/** Prices move in steps that suit the gap. */
const stepOf = (o) => Math.max(100, Math.round((o.asking - o.talk.first) / 12 / 100) * 100);
function askOf(o) {
  const v = ui.ask[o.id] ?? Math.round((o.total + (o.asking - o.total) / 2) / 100) * 100;
  return Math.min(o.asking, Math.max(Math.min(o.asking, o.total + 100), v));
}
/** What was said so far, your next price, what can be thrown in, and the ways to end it. */
function offerBody(sim, o) {
  const t = o.talk, talk = t && H.canHaggle(o), ask = talk ? askOf(o) : 0;
  let h = t ? `<p class="says">&ldquo;${says(o)}&rdquo;</p>` : '';
  if (talk) {
    const at = (ask - o.total) / Math.max(1, o.asking - o.total);
    h += `<table class="rounds"><tbody><tr><th>${t.said === 'up' ? 'They said first' : 'They offer'}</th><td>${k(t.said === 'up' ? t.first : o.total)}</td><th>You ask</th><td>${k(o.asking)}</td></tr>${t.said === 'up' ? `<tr><th>They offer now</th><td>${k(o.total)}</td><th>You said</th><td>${k(t.last)}</td></tr>` : ''}</tbody></table>` +
      `<div class="counter">${btn('less', o.id, '&minus;', { off: ask <= o.total + 100, ghost: true })}<div><i style="--at:${Math.round(at * 100)}%"></i><span>${k(o.total)}</span><b>${k(ask)}</b><span>${k(o.asking)}</span></div>${btn('more', o.id, '+', { off: ask >= o.asking, ghost: true })}</div>` +
      `<p class="note">${t.left === 1 ? 'They hear one more price' : `They hear ${t.left} more prices`}. Ask far too much and they may leave.</p>`;
    const extra = (o.type === 'single' && !t.trees && H.canAddTrees(sim, o) ? btn('trees', o.id, `Add shade trees, ${money(H.treesPrice(sim, o))}`, { ghost: true }) : '') + (H.canAskDown(o) ? btn('down', o.id, `30% down, price ${money(H.downCut(o))} less`, { ghost: true }) : '');
    const done = [t.trees ? 'shade trees included' : '', o.down ? `${Math.round(HAGGLE.down * 100)}% down when they sign` : ''].filter(Boolean).join(', ');
    if (done) h += `<p class="note">${done[0].toUpperCase()}${done.slice(1)}.</p>`;
    if (extra) h += `<div class="actions extra">${extra}</div>`;
  } else if (!t) h += `<table class="rounds"><tbody><tr><th>They offer</th><td>${k(o.total)}</td><th>You ask</th><td>${k(o.asking)}</td></tr></tbody></table>`;
  return `${h}<div class="actions">${talk ? btn('ask', o.id, `Ask ${k(ask)}`) : ''}${btn('take', o.id, `Take ${k(o.total)}`, { ghost: talk })}${btn('drop', o.id, 'Refuse', { ghost: true })}</div>`;
}
/** One offer as a stop on the round (todo.js). */
export const offerStop = (sim, o) => ({ title: `${who(o)} ${o.talk && !o.friend && o.talk.kind !== 'bulk' ? 'want' : 'wants'} ${lotsOf(sim, o)}`, months: o.expires - monthIndex(sim) + 1, html: offerBody(sim, o) });
/** How the last talk ended, once. */
export function lastWord() { const g = ui.gone; ui.gone = null; return g?.text || ''; }
/** The offer for one lot, on its own card. */
export const lotOffer = (sim, l) => sim.offers.filter((o) => o.lots.includes(l.id)).map((o) => `<div class="offer"><div class="ttl"><b>${who(o)}: ${k(o.total)}</b><span>${months(o.expires - monthIndex(sim) + 1)} left</span></div>${offerBody(sim, o)}</div>`).join('');

export function haggleAct(sim, what, id) {
  const o = H.offerOf(sim, id);
  if (!o) return {};
  if (what === 'take') acceptOffer(sim, id);
  else if (what === 'drop') declineOffer(sim, id);
  else if (what === 'less' || what === 'more') ui.ask[id] = askOf(o) + (what === 'more' ? 1 : -1) * stepOf(o);
  else if (what === 'trees') H.addTrees(sim, id);
  else if (what === 'down') H.askDown(sim, id);
  else if (what === 'ask') {
    const said = H.counter(sim, id, askOf(o)), name = who(o), lots = lotsOf(sim, o);
    delete ui.ask[id];
    if (said === 'yes') { acceptOffer(sim, id); ui.gone = { text: `${lots}: ${name} said yes to ${k(o.total)}.` }; }
    if (said === 'gone') ui.gone = { text: `${lots}: ${name} left. You asked for too much.` };
  }
  return {};
}
