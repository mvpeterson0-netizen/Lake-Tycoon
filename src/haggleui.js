// Offers for lots, and talking a buyer up. The rules are in haggle.js. Buttons carry data-town="haggle:what:offer", handled by haggleAct.
import { game, money } from './plan.js';
import { lotName, priceText } from './economy.js';
import { monthIndex } from './simbase.js';
import { acceptOffer, declineOffer } from './sim.js';
import { plural } from './household.js';
import { HAGGLE } from './constants.js';
import * as H from './haggle.js';

const ui = { open: null, ask: {}, gone: null }; // the offer being talked over, the price asked per offer, who just left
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
function table(sim, o) {
  const t = o.talk, ask = askOf(o);
  let h = `<p class="says">&ldquo;${says(o)}&rdquo;</p>`;
  if (!H.canHaggle(o)) return `<div class="haggle">${h}</div>`;
  h += `<div class="ask"><span>Your price</span>${btn('less', o.id, '&minus;', { off: ask <= o.total + 100, ghost: true })}<b>${k(ask)}</b>${btn('more', o.id, '+', { off: ask >= o.asking, ghost: true })}${btn('ask', o.id, 'Ask for it')}</div>`;
  h += `<p class="note">${t.left === 1 ? 'They hear one more price' : `They hear ${t.left} more prices`}. Far too much counts double, and then they may leave.</p>`;
  const extra = (o.type === 'single' && !t.trees && H.canAddTrees(sim, o) ? btn('trees', o.id, `Add shade trees, ${money(H.treesPrice(sim, o))}`, { ghost: true }) : '') +
    (H.canAskDown(o) ? btn('down', o.id, `30% down now, price ${money(H.downCut(o))} less`, { ghost: true }) : '');
  const done = [t.trees ? 'shade trees included, they can go higher' : '', o.down ? `${Math.round(HAGGLE.down * 100)}% down when they sign` : ''].filter(Boolean).join(', ');
  return `<div class="haggle">${h}${extra ? `<div class="actions">${extra}</div>` : ''}${done ? `<p class="note">${done[0].toUpperCase()}${done.slice(1)}.</p>` : ''}</div>`;
}
function offerRow(sim, o) {
  const left = o.expires - monthIndex(sim) + 1, below = Math.round((1 - o.total / o.asking) * 100), on = ui.open === o.id;
  return `<div class="offer deal"><span data-town="show:${o.lots[0]}"><b>${lotsOf(sim, o)}</b> ${who(o)}: <b>${k(o.total)}</b><small>asking ${k(o.asking)}${below > 0 ? `, ${below}% under` : ''}, ${months(left)} left</small></span>` +
    `<div>${btn('take', o.id, 'Take it')}${H.canHaggle(o) || on ? btn('open', o.id, on ? 'Close' : 'Negotiate', { ghost: true }) : ''}${btn('drop', o.id, 'Say no', { ghost: true })}</div></div>${on && o.talk ? table(sim, o) : ''}`;
}
export function offersHtml() {
  const sim = game.sim;
  return (ui.gone && ui.gone.m === monthIndex(sim) ? `<p class="note left">${ui.gone.text}</p>` : '') + sim.offers.map((o) => offerRow(sim, o)).join('');
}
/** The offer for one lot, on its own card. */
export const lotOffer = (sim, l) => sim.offers.filter((o) => o.lots.includes(l.id)).map((o) => offerRow(sim, o)).join('');

export function haggleAct(sim, what, id) {
  const o = H.offerOf(sim, id);
  if (!o) return {};
  if (what === 'open') { ui.open = ui.open === id ? null : id; return ui.open == null ? {} : { lot: o.lots[0] }; } // the map goes to the lot being talked about
  if (what === 'take') acceptOffer(sim, id);
  else if (what === 'drop') declineOffer(sim, id);
  else if (what === 'less' || what === 'more') ui.ask[id] = askOf(o) + (what === 'more' ? 1 : -1) * stepOf(o);
  else if (what === 'trees') H.addTrees(sim, id);
  else if (what === 'down') H.askDown(sim, id);
  else if (what === 'ask') {
    const said = H.counter(sim, id, askOf(o)), name = who(o), lots = lotsOf(sim, o);
    delete ui.ask[id];
    if (said === 'yes') { acceptOffer(sim, id); ui.gone = { m: monthIndex(sim), text: `${lots}: ${name} said yes to ${k(o.total)}.` }; }
    if (said === 'gone') ui.gone = { m: monthIndex(sim), text: `${lots}: ${name} left. You asked for too much.` };
  }
  return {};
}
