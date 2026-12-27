// Cards for the marina and the restaurant, on the lakefront lot the player has tapped. Returns HTML; buttons carry data-act="shore-..."
// for site.js to pass to shoreAct. The same choices are drawn on the map as a see-through plan (`ghosts`).
import { game, money, fmt, canPay, row, table, actions, spotOf, slipsFor } from './plan.js';
import { MARINA, MARINA_GRANT, RESTAURANT, RESIDENTS } from './constants.js';
import { lotName } from './economy.js';
import { population } from './simbase.js';
import { acresPerBoat, crowding } from './mood.js';
import { buyBack, buyBackCost, drained } from './town.js';
import {
  marinaUnlocked, restUnlocked, marinaCost, buildPiers, lengthenPier, setVisitors, setSlipRent, openRestaurant, leaseRestaurant, holdLot,
  restProfit, restBreakEven, operatorWants, slipsRented, slipsOpen, slipsPlanned, marinaMonth, marinaGrantTotal,
} from './marina.js';
import { marinaForecast } from './marinaplan.js';

const NEXT_DOOR = 14; // cells between the middles of two lots that can share a 40-slip marina
/** What the player is looking at on a lot's card; not part of the game. */
const ui = { lot: -1, kind: null, slips: 20, visitors: false, own: true, asked: -1 };
const btn = (act, text, { off = false, ghost = false } = {}) => `<button data-act="shore-${act}" class="${ghost ? 'ghost' : ''}" ${off ? 'disabled' : ''}>${text}</button>`;
const chips = (list) => `<div class="chips">${list.map(([act, name, on, sub, off]) => `<button class="chip ${on ? 'on' : ''}" data-act="shore-${act}" ${off ? 'disabled' : ''}>${name}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
const head = (title, right) => `<div class="ttl"><b>${title}</b><span>${right}</span></div>`;
const signed = (v) => { const r = Math.round(v); return r > 0 ? `+${r}` : r < 0 ? `&minus;${-r}` : '0'; };
const perYear = (rent) => `${money(MARINA.rent * rent * 12)} a year`;
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const renters = (m) => ({ home: Math.round(m.a + m.b), away: Math.round(slipsRented(m)) - Math.round(m.a + m.b) }); // whole boats that add up to the total
const free = (l) => l.active && !l.sold && l.row !== 'B' && l.roadOk;
const boatsRow = (now, after, crowded) => row('Lake acres a boat', `${Number.isFinite(now) ? `${fmt(now, 1)} now, ` : ''}${fmt(after, 1)} after${crowded ? ', crowded' : ''}`, crowded ? 'bad' : '');

/** A warning when building would leave so little in the bank that one bad season could sink the town. */
const LOW_CASH = 100000;
const cashRow = (cost) => { const left = game.sim.cash - cost; return left < LOW_CASH ? row('Cash left after', left < 0 ? 'not enough' : money(left), 'bad') : ''; };

const planOf = (l) => (ui.kind && ui.lot === l.id && free(l) ? ui.kind : null);
/** The unsold lot nearest to this one that can hold the other half of a 40-slip marina. */
function nextDoor(l) {
  const near = game.lots.filter((o) => o !== l && free(o) && Math.hypot(o.cx - l.cx, o.cy - l.cy) < NEXT_DOOR && slipsFor(o) >= MARINA.perPier);
  return near.sort((a, b) => Math.hypot(a.cx - l.cx, a.cy - l.cy) - Math.hypot(b.cx - l.cx, b.cy - l.cy))[0] || null;
}
/** The piers this plan would build: [{ lot, slips }]. */
function piersFor(l) {
  const most = slipsFor(l), second = ui.slips > MARINA.perPier && !game.sim.town.marina ? nextDoor(l) : null;
  if (second && most >= MARINA.perPier) return [{ lot: l.id, slips: MARINA.perPier }, { lot: second.id, slips: MARINA.perPier }];
  return [{ lot: l.id, slips: Math.min(ui.slips, most, MARINA.perPier) }];
}
/** What to draw see-through on the map while a plan is open: [{ lot, kind, slips }]. */
export function ghosts() {
  const l = game.sel?.type === 'lot' && game.lots[game.sel.id], kind = l && planOf(l);
  if (!kind) return [];
  return kind === 'rest' ? [{ lot: l.id, kind }] : piersFor(l).map((p) => ({ ...p, kind }));
}

/** Buttons on an ordinary lakefront lot's card: hold it back, build on it, or buy it back first. */
export function lotButtons(l) {
  const sim = game.sim;
  if (!sim?.town || l.row === 'B') return '';
  const marina = marinaUnlocked(sim) && spotOf(l, 'marina') && slipsPlanned(sim.town.marina) < MARINA.maxSlips, rest = restUnlocked(sim) && !sim.town.rest && spotOf(l, 'rest');
  if (l.sold) {
    if (!marina && !rest) return '';
    const cost = buyBackCost(sim, l), people = l.home?.occupied ? RESIDENTS[l.home.level - 1] : 0;
    return btn('buyback', ui.asked === l.id ? `Yes, ${money(cost)}${people ? `, ${people} people leave` : ''}` : `Buy back ${money(cost)}`, { ghost: ui.asked !== l.id, off: !canPay(cost) });
  }
  let h = '';
  if (l.roadOk) h += (marina ? btn('marina', sim.town.marina ? 'Add a pier' : 'Marina') : '') + (rest ? btn('rest', 'Restaurant') : '');
  return h + btn('hold', l.held ? 'Sell this lot' : 'Hold back', { ghost: true });
}

// ---------- planning ----------
/** The card while a marina or a restaurant is being planned on this lot, or ''. */
export function planningCard(l) {
  const kind = planOf(l);
  return kind === 'marina' ? marinaPlan(l) : kind === 'rest' ? restPlan(l) : '';
}
function marinaPlan(l) {
  const sim = game.sim, m = sim.town.marina, most = slipsFor(l), beside = !m && most >= MARINA.perPier && nextDoor(l), piers = piersFor(l), slips = piers.reduce((a, p) => a + p.slips, 0);
  const visitors = m ? m.visitors : ui.visitors, f = marinaForecast(sim, slips, visitors), cost = marinaCost(sim, slips);
  const sizes = MARINA.sizes.filter((n) => !m || n <= MARINA.perPier).map((n) => {
    const off = n > MARINA.perPier ? !beside : n > most;
    return [`slips:${n}`, `${n} slips`, n === slips, off ? (n > MARINA.perPier ? 'needs 2 lots' : 'no room') : money(marinaCost(sim, n)), off];
  });
  let t = '';
  if (!m) t += row(`Grant, in 3 parts${sim.town.peakPop < MARINA_GRANT.opens ? `, at ${MARINA_GRANT.opens} people` : ''}`, money(Math.min(MARINA_GRANT.max, cost * MARINA_GRANT.share)));
  t += row('Slips rented', `${plural(Math.round(f.residents), 'resident')}${visitors ? `, ${plural(Math.round(f.visitors), 'visitor')}` : ''}${m ? ` of ${f.slips}` : ''}`);
  t += row('Added income a month', money(f.income), f.income >= 0 ? 'good' : 'bad') + boatsRow(f.now, f.after, f.crowded);
  t += row('Mood, A homes and B homes', `${signed(f.mood.A)} and ${signed(f.mood.B)}`, Math.min(f.mood.A, f.mood.B) < -0.5 ? 'bad' : '') + cashRow(cost);
  return `<div class="card">${head(m ? 'Marina, another pier' : 'Marina', piers.length > 1 ? `Lots ${piers.map((p) => lotName(game.lots[p.lot])).join(' and ')}` : `Lot ${lotName(l)}`)}${chips(sizes)}` +
    `${m ? '' : chips([['visitors:0', 'Residents only', !visitors], ['visitors:1', 'Visitors too', visitors]])}${table(t)}` +
    `${actions(btn('build', `Build ${money(cost)}`, { off: !canPay(cost) }) + btn('back', 'Back', { ghost: true }))}</div>`;
}
function restPlan(l) {
  const sim = game.sim, R = RESTAURANT, wants = operatorWants(sim), people = population(sim), need = restBreakEven(sim, !ui.own);
  let t = '';
  if (ui.own) {
    const mid = restProfit(sim);
    t += row('Profit a month, about', money(mid), mid >= 0 ? 'good' : 'bad') + row('Bad year to good year', `${money(restProfit(sim, 0.75))} to ${money(restProfit(sim, 1.25))}`) + row('Breaks even at', `${fmt(need)} people, ${fmt(people)} now`, need > people ? 'bad' : '') + cashRow(R.cost);
  } else t += row('Rent a month', money(R.lease), 'good') + row(wants ? 'Someone wants to run it' : 'Nobody wants it yet, needs about', wants ? 'Yes' : `${fmt(need)} people`, wants ? '' : 'bad');
  t += row('Mood, open', signed(R.mood)) + row('Mood, if it closes', signed(R.emptyMood));
  return `<div class="card">${head('Restaurant', `Lot ${lotName(l)}`)}${chips([['own:1', 'Run it yourself', ui.own, money(R.cost)], ['own:0', 'Rent out the lot', !ui.own, '$0']])}${table(t)}` +
    `${actions(btn('build', ui.own ? `Build ${money(R.cost)}` : 'Rent it out', { off: ui.own ? !canPay(R.cost) : !wants }) + btn('back', 'Back', { ghost: true }))}</div>`;
}

// ---------- once it is there ----------
/** The inside of the card for a lot that is built on. */
export function buildingCard(l) { return l.site === 'marina' ? marinaCard(l) : restCard(); }
function marinaCard(l) {
  const sim = game.sim, m = sim.town.marina, pier = m.piers.find((p) => p.lot === l.id), wait = pier.build > 0, open = slipsOpen(m);
  let h = head('Marina', m.open ? `${fmt(slipsRented(m))} of ${open} slips rented` : 'being built'), t = '';
  h += chips([['visitors:0', 'Residents only', !m.visitors], ['visitors:1', 'Visitors too', m.visitors]]) + chips(MARINA.rents.map((v) => [`rent:${v}`, perYear(v), v === m.rent, v < 1 ? 'cheap' : v > 1 ? 'high' : 'fair']));
  if (wait) t += row(pier.adding ? `${pier.adding} more slips open in` : `${plural(pier.slips, 'slip')} open in`, plural(pier.build, 'month'));
  if (m.open) {
    const month = marinaMonth(m), each = acresPerBoat(sim), crowded = crowding(each) > 0;
    t += row('Slips rented', `${plural(renters(m).home, 'resident')}, ${plural(renters(m).away, 'visitor')}`);
    t += row('Rent, fuel and store', `${money(month.takings)} a month`) + row('Running costs', `&minus;${money(month.costs)} a month`) + row('Profit a month', money(month.profit), month.profit >= 0 ? 'good' : 'bad');
    if (Number.isFinite(each)) t += row('Lake acres a boat', `${fmt(each, 1)}${crowded ? ', crowded' : ''}`, crowded ? 'bad' : '');
    if (drained(sim)) t += row('The lake is empty', 'no boats', 'bad');
  }
  const next = MARINA.sizes.find((n) => n > pier.slips && n <= Math.min(MARINA.perPier, slipsFor(l))), cost = (next - pier.slips) * MARINA.perSlip;
  return h + table(t) + (next && !wait ? actions(btn(`longer:${next}`, `Add ${next - pier.slips} slips ${money(cost)}`, { off: !canPay(cost) })) : '');
}
function restCard() {
  const sim = game.sim, r = sim.town.rest, own = r.mode === 'own', R = RESTAURANT;
  let t = '';
  if (!r.done) t += row('Opens in', plural(r.build, 'month'));
  else if (own) {
    const need = restBreakEven(sim);
    t += row('Profit last month', money(r.last), r.last >= 0 ? 'good' : 'bad') + row('Reputation', r.repute < 0.8 ? 'poor' : r.repute < 1 ? 'fair' : r.repute < 1.15 ? 'good' : 'very good') + row('Breaks even at', `${fmt(need)} people, ${fmt(population(sim))} now`, need > population(sim) ? 'bad' : '');
  } else if (r.open) t += row('Rent a month', money(R.lease), 'good') + (r.loss ? row('Losing money for', plural(r.loss, 'month'), 'bad') : '');
  else t += row('Closed for', plural(r.empty, 'month'), 'bad') + (operatorWants(sim) ? row('New people take over', 'soon') : row('Nobody wants it, needs about', `${fmt(restBreakEven(sim, true))} people`, 'bad'));
  if (r.done) t += row('Mood', signed(r.open ? R.mood : R.emptyMood), r.open ? '' : 'bad');
  return head('Restaurant', own ? 'yours' : r.open || !r.done ? 'rented out' : 'closed') + table(t) + (own && r.done ? actions(btn('lease', 'Rent it out instead', { ghost: true })) : '');
}

// ---------- to do ----------
/** To-do lines that suggest a spot once there are enough people, only when it can be paid for and should earn something. */
export function marinaIdeas() {
  const sim = game.sim, t = sim.town, out = [];
  if (!t || drained(sim) || sim.over) return out;
  const best = (ok) => { const all = game.lots.filter((l) => l.active && l.row !== 'B' && l.roadOk && ok(l)), un = all.filter((l) => !l.sold); return un[0] || all.sort((a, b) => buyBackCost(sim, a) - buyBackCost(sim, b))[0]; };
  if (!t.marina && marinaUnlocked(sim)) {
    const l = best((x) => slipsFor(x) >= MARINA.perPier) || best((x) => slipsFor(x) > 0);
    if (l && canPay(marinaCost(sim, MARINA.sizes[0]) + buyBackCost(sim, l) + LOW_CASH)) out.push({ kind: 'marina', lot: l.id, text: `Enough people for a marina: lot ${lotName(l)} has room for a pier` });
  }
  if (!t.rest && restUnlocked(sim) && restProfit(sim) > 0) {
    const l = best((x) => spotOf(x, 'rest'));
    if (l && canPay(buyBackCost(sim, l))) out.push({ kind: 'marina', lot: l.id, text: `Enough people for a restaurant: lot ${lotName(l)} would suit` });
  }
  return out;
}
/** Grant line for the Money panel's title. */
export const marinaGrantHead = () => (game.sim.town.marina ? money(marinaGrantTotal(game.sim)) : `up to ${money(MARINA_GRANT.max)}`);

// ---------- buttons ----------
export function shoreAct(act, id) {
  const sim = game.sim, l = game.lots[id], [what, a] = act.split(':'), asked = ui.asked;
  ui.asked = -1;
  if (what === 'marina' || what === 'rest') Object.assign(ui, { lot: id, kind: what });
  else if (what === 'back') ui.kind = null;
  else if (what === 'hold') holdLot(sim, id, !l.held);
  else if (what === 'buyback') { if (asked === id) buyBack(sim, id); else ui.asked = id; }
  else if (what === 'slips') ui.slips = +a;
  else if (what === 'own') ui.own = a === '1';
  else if (what === 'visitors') { if (l.site) setVisitors(sim, a === '1'); else ui.visitors = a === '1'; }
  else if (what === 'rent') setSlipRent(sim, +a);
  else if (what === 'longer') lengthenPier(sim, id, +a);
  else if (what === 'lease') leaseRestaurant(sim);
  else if (what === 'build') {
    const kind = planOf(l), lots = kind === 'marina' ? piersFor(l) : [{ lot: id }], spots = lots.map((p) => spotOf(game.lots[p.lot], kind));
    const ok = kind === 'marina' ? canPay(marinaCost(sim, lots.reduce((s, p) => s + p.slips, 0))) && buildPiers(sim, lots, ui.visitors) : kind === 'rest' && openRestaurant(sim, id, ui.own ? 'own' : 'lease');
    if (ok) { lots.forEach((p, i) => { game.lots[p.lot].pier = spots[i]; }); ui.kind = null; }
  }
}
