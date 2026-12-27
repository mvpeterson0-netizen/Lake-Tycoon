// Tap a value to see what it is made of. Any screen can use it:
//   1. put the value in a cell with  tap('rent', money(v))   or, for one of many,  tap('lot:12', money(v))
//   2. say once what is behind it    explain('rent', () => ({ title, lines, note }))   explain('lot', (id) => ({ ... }))
// The function runs when the card opens and again whenever the panels are redrawn, so an open card stays up to date. It returns null when
// there is nothing to show (the card then closes), or:
//   title  what the value is
//   lines  [{ what, how, amt, text, why }]  what: the part's name.  how: its sum in words and real numbers, '1,250 ft × $90'.
//          amt: dollars, minus when it takes away.  text: shown instead of amt when it is not money.  why: another key, to go deeper.
//   total  the last line. Left out, it is the sum of the amounts; null for none; or { what, amt, text, how }.
//   note   one short sentence, only when the sum does not speak for itself
//   go     [tab, text]  a button that opens the panel where the player can change it
import { exact } from './format.js';

const book = new Map();
export const explain = (name, fn) => book.set(name, fn);
/** A value that opens its card. `key` is a name given to explain(), with any arguments after colons. */
export const tap = (key, html) => `<button type="button" class="val" data-why="${key}">${html}</button>`;
export function reason(key) {
  const [name, ...args] = key.split(':');
  return book.get(name)?.(...args) || null;
}

const amount = (l) => (l.text != null ? l.text : l.amt == null ? '' : exact(l.amt).replace(/^-/, '&minus;'));
const line = (l, cls = '') => `<tr class="${cls}"><th>${l.what}${l.how ? `<small>${l.how}</small>` : ''}</th><td class="${l.amt < 0 ? 'neg' : ''}">${l.why && reason(l.why) ? tap(l.why, amount(l)) : amount(l)}</td></tr>`;
/** The card's HTML. `deep`: opened from another card, so it gets a way back. */
export function cardHtml(r, deep = false) {
  const lines = r.lines.filter(Boolean), sums = lines.filter((l) => l.amt != null);
  const total = r.total !== undefined ? r.total : sums.length > 1 ? { what: 'Total', amt: sums.reduce((a, l) => a + l.amt, 0) } : null;
  return `<div class="ttl">${deep ? '<button type="button" class="ghost small" data-why-back aria-label="Back">&lsaquo;</button>' : ''}<b>${r.title}</b><button type="button" class="ghost small" data-why-close aria-label="Close">&times;</button></div>` +
    `<table class="kv">${lines.map((l) => line(l)).join('')}${total ? line(total, 'total') : ''}</table>` +
    `${r.note ? `<p class="note">${r.note}</p>` : ''}${r.go ? `<div class="actions"><button type="button" class="ghost small" data-why-go="${r.go[0]}">${r.go[1]}</button></div>` : ''}`;
}

// ---------- the card on screen ----------
let el = null, stage = null, stack = [], openTab = () => {};
export function closeWhy() {
  stack = [];
  if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
}
/** Draw the open card again with today's numbers. */
export function refreshWhy() {
  if (!stack.length) return;
  const r = reason(stack.at(-1));
  if (!r) { closeWhy(); return; }
  const top = el.scrollTop;
  el.innerHTML = cardHtml(r, stack.length > 1);
  el.classList.remove('hidden');
  el.scrollTop = top;
}
/** The card sits over the map, on the side of the panel that was tapped, so the table stays in view. */
function place(from) {
  const a = from.getBoundingClientRect(), s = stage.getBoundingClientRect();
  el.dataset.side = a.bottom <= s.top + 1 ? 'top' : a.right <= s.left + 1 ? 'left' : a.left >= s.right - 1 ? 'right' : a.top >= s.bottom - 1 ? 'bottom' : 'top';
}
const NOT_VALUES = 'button:not(.val), input, label, a, [data-town], [data-req]';
/** The value a tap was meant for: the number itself, or the row or cell around it when it holds just one. */
function meant(target) {
  const hit = target.closest('[data-why]');
  if (hit) return hit;
  if (target.closest(NOT_VALUES)) return null;
  const all = target.closest('.kv tr, .grid td, .figs > div')?.querySelectorAll('[data-why]');
  return all?.length === 1 ? all[0] : null;
}
/** `root` holds every value and the card; `card` is the empty element for it, inside `over` (the map); `open` shows a panel by name. */
export function initWhy({ root, card, over, open }) {
  el = card; stage = over; openTab = open;
  root.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-why-close]')) { closeWhy(); return; }
    if (ev.target.closest('[data-why-back]')) { stack.pop(); el.scrollTop = 0; refreshWhy(); return; }
    const go = ev.target.closest('[data-why-go]');
    if (go) { const tab = go.dataset.whyGo; closeWhy(); openTab(tab); return; }
    const v = meant(ev.target);
    if (!v) return;
    ev.stopPropagation(); // the row behind it is not picked as well
    const key = v.dataset.why;
    if (el.contains(v)) stack.push(key);
    else if (stack[0] === key) { closeWhy(); return; } // tapped again: put it away
    else { stack = [key]; place(v); }
    el.scrollTop = 0;
    refreshWhy();
  }, true);
  card.addEventListener('pointerdown', (ev) => ev.stopPropagation());
}
