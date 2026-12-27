// The Lots table: every lot, coloured by what is happening to it, sorted by any column, narrowed to one state.
import { game, fmt, short, KIND_SHORT, FLAW_SHORT } from './plan.js';
import { lotName } from './economy.js';
import { moodContext, satisfaction, valueNow } from './mood.js';
import { jobMonths } from './simbase.js';
import { LOT_STATES, STATE_ORDER, PLANNED, lotState, waitsFor, sortLots, lotOrder } from './lotstate.js';
import { LEAVE_SAT } from './constants.js';

const view = { sort: 'lot', down: false, only: null };
const typeOf = (l) => KIND_SHORT[l.kind] || FLAW_SHORT[l.flaws?.[0]?.why] || '';
const swatch = (s) => `<i style="background:${s.line}"></i>`;

/** Each column: its header, what it sorts by (null goes last), what it shows. `text`: left aligned, sorts A to Z first; numbers sort largest first. */
const LOT = { id: 'lot', name: 'Lot', text: true, by: lotOrder, show: (l) => lotName(l) };
const ACRES = { id: 'acres', name: 'Acres', by: (l) => l.acres, show: (l) => fmt(l.acres, 2) };
const TYPE = { id: 'type', name: 'Type', text: true, by: (l) => typeOf(l) || null, show: typeOf };
const PLAN_COLS = [LOT, ACRES, TYPE,
  { id: 'price', name: 'Asking', by: (l) => l.price, show: (l) => short(l.price) },
  { id: 'suggested', name: 'Suggested', by: (l) => l.suggested, show: (l) => short(l.suggested) }];
const MO = (n) => `${n} mo`;
/** A home: its mood. Anything else: how long the step it is at still takes, or has taken so far. */
const detail = (l, st) => (st === 'work' ? MO(l.work) : l.deal ? (l.deal.done ? 'closing' : 'needs work') : st === 'sold' ? waitsFor(game.sim, l) ? `needs ${waitsFor(game.sim, l).replace('bigger ', '')}` : 'soon' : st === 'building' ? MO(jobMonths(game.sim, l.build)) : st === 'home' ? Math.round(satisfaction(game.sim, l, ctx)) : st === 'sale' && l.listedMonths ? MO(l.listedMonths) : '');
const bid = (l) => game.sim.offers.find((o) => o.lots.includes(l.id));
const owner = (l) => (l.site ? { marina: 'Marina', rest: 'Restaurant' }[l.site] : l.home ? l.home.occupied ? l.home.fam?.n : null : l.buyer?.n) || null;
const worth = (l) => (l.home ? valueNow(game.sim, l) : l.sold ? l.soldFor : l.price);
let ctx = null; // what every home's mood shares, worked out once a table
const TOWN_COLS = [LOT,
  { id: 'status', name: 'Status', text: true, by: (l) => STATE_ORDER.indexOf(lotState(game.sim, l)), show: (l) => LOT_STATES[lotState(game.sim, l)].name },
  { id: 'owner', name: 'Owner', text: true, by: owner, show: (l) => { const o = !l.sold && bid(l); return o ? `<b class="bid">offer ${short(o.items.find((i, n) => o.lots[n] === l.id)?.price ?? o.total)}</b>` : owner(l) || ''; } },
  ACRES,
  { id: 'price', name: 'Worth', by: worth, show: (l) => short(worth(l)) },
  { id: 'mood', name: 'Mood, time', by: (l) => (l.home?.occupied ? satisfaction(game.sim, l, ctx) : null), show: (l) => { const st = lotState(game.sim, l), d = detail(l, st); return st === 'home' && d < LEAVE_SAT + 5 ? `<b class="bad">${d}</b>` : d; } }];

const columns = () => (game.phase === 'sell' ? TOWN_COLS : PLAN_COLS);
/** Tap a header: sort by it. Tap it again: the other way round. */
export function sortBy(id) {
  const col = columns().find((c) => c.id === id);
  if (!col) return;
  view.down = view.sort === id ? !view.down : !col.text;
  view.sort = id;
}
/** Show one state only; the same again, or null, shows all. */
export function showOnly(state) { view.only = view.only === state ? null : state || null; }

function counts() {
  const n = {};
  for (const l of game.lots) if (l.active) { const st = lotState(game.sim, l); n[st] = (n[st] || 0) + 1; }
  return n;
}

/** Tapping a line selects the lot; headers sort; the coloured counts on top narrow the list. */
export function lotsTable() {
  const sell = game.phase === 'sell', all = game.lots.filter((l) => l.active);
  if (!all.length) return '<p class="note">No lots fit here.</p>';
  const cols = columns(), col = cols.find((c) => c.id === view.sort) || LOT, down = col.id === view.sort && view.down;
  let top = '', lots = all;
  if (sell) {
    ctx = moodContext(game.sim);
    const n = counts(), only = n[view.only] ? view.only : null;
    if (only) lots = all.filter((l) => lotState(game.sim, l) === only);
    top = `<div class="tabrow"><button data-only="" aria-pressed="${!only}">All ${all.length}</button>${STATE_ORDER.filter((s) => n[s]).map((s) => `<button data-only="${s}" aria-pressed="${only === s}">${LOT_STATES[s].name} ${n[s]}</button>`).join('')}</div>`;
  }
  const head = cols.map((c) => `<th class="${c.text ? 'l' : ''}" aria-sort="${c === col ? (down ? 'descending' : 'ascending') : 'none'}"><button data-sort="${c.id}">${c.name}<span>${c === col ? (down ? '&#9660;' : '&#9650;') : ''}</span></button></th>`).join('');
  const picked = game.sel?.type === 'lot' ? game.sel.id : -1;
  const rows = sortLots(lots, col, down).map((l) => {
    const st = sell ? LOT_STATES[lotState(game.sim, l)] : PLANNED;
    return `<tr data-row="${l.id}" class="${l.id === picked ? 'on' : ''}${sell && lotState(game.sim, l) === 'home' ? ' calm' : ''}" style="--st:${st.line}">${cols.map((c) => `<td class="${c.text ? 'l' : ''}${c.id === 'status' ? ' status' : ''}">${c.show(l)}</td>`).join('')}</tr>`;
  }).join('');
  return `${top}<table class="grid lots${sell ? ' live' : ''}"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

/** The legend: only the states there are on the map now. */
export function legendHtml() {
  const n = counts();
  return STATE_ORDER.filter((s) => n[s]).map((s) => `<span>${swatch(LOT_STATES[s])}${LOT_STATES[s].name}</span>`).join('');
}
