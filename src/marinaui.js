// Cards for the marina and the restaurant, on the lakefront lot the player has tapped. Returns HTML; buttons carry data-act="shore-..."
// for site.js to pass to shoreAct, and figures open their sums (explain.js). The same choices are drawn on the map as a see-through plan (`ghosts`).
import { game, money, fmt, canPay, row, table, actions, spotOf, slipsFor } from './plan.js';
import { MARINA, MARINA_GRANT, RESTAURANT, RESIDENTS } from './constants.js';
import { lotName } from './economy.js';
import { acresPerBoat, crowding } from './mood.js';
import { buyBack, buyBackCost, drained } from './town.js';
import { tap, explain } from './explain.js';
import {
  marinaUnlocked, marinaCost, buildPiers, lengthenPier, runMarina, buyExtra, extraCost, openRestaurant, holdLot, slipWorth, marinaReasons,
  slipsRented, slipsOpen, slipsPlanned, marinaMonth, marinaGrantTotal,
} from './marina.js';
import { restUnlocked, restCost, crewSizes, firstPlan, restBooks, restParts, restReasons, evenGuests, bestPlan, operatorRent, runRestaurant, moreSeats, handOver, ratingGoal } from './restaurant.js';
import { marinaForecast } from './marinaplan.js';

const NEXT_DOOR = 14; // cells between the middles of two lots that can share a 40-slip marina
/** What the player is looking at on a lot's card; not part of the game. */
const ui = { lot: -1, kind: null, slips: 20, visitors: false, own: true, seats: RESTAURANT.sizes[0], run: {}, asked: -1 };
const btn = (act, text, { off = false, ghost = false } = {}) => `<button data-act="shore-${act}" class="${ghost ? 'ghost' : ''}" ${off ? 'disabled' : ''}>${text}</button>`;
const chips = (list, name = '') => `<div class="chips ${name ? 'named' : ''}">${name ? `<span>${name}</span>` : ''}${list.map(([act, name, on, sub, off]) => `<button class="chip ${on ? 'on' : ''}" data-act="shore-${act}" ${off ? 'disabled' : ''}>${name}${sub ? `<small>${sub}</small>` : ''}</button>`).join('')}</div>`;
const head = (title, right) => `<div class="ttl"><b>${title}</b><span>${right}</span></div>`;
const stay = (h) => h.replace('class="actions"', 'class="actions stay"'); // keeps the build button in view while the card scrolls
const signed = (v) => { const r = Math.round(v); return r > 0 ? `+${r}` : r < 0 ? `&minus;${-r}` : '0'; };
const perYear = (rent) => money(Math.round((MARINA.rent * rent * 12) / 100) * 100);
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

// ---------- figures and what is behind them ----------
const MENU = { grill: 'Grill', family: 'Family', supper: 'Supper club' };
const DAYS = { weekends: 'Weekends', dinners: 'Dinners', allday: 'All day' };
const HELP = ['No help', 'Part time', 'Full time', '3 people'];
const CARE = { little: 'Little', normal: 'Normal', thorough: 'Thorough' };
const GUESTS = { residents: 'Residents', boaters: 'From the slips', outside: 'From outside' };
const stars = (v) => fmt(v, 1);
const signed1 = (v) => `${v > 0 ? '+' : '&minus;'}${fmt(Math.abs(v), 1)}`;
/** 3.4 of 5, and which way it is going. */
const ratingText = (now, goal) => `${stars(now)} of 5${goal - now > 0.15 ? ', rising' : now - goal > 0.15 ? ', falling' : ''}`;
/** What it makes, for the title and the build bar. */
const makes = (v) => `<b class="${v < 0 ? 'bad' : 'good'}">${v < 0 ? 'loses' : 'makes'} ${money(Math.abs(v))}/mo</b>`;
const ratingLines = (title, now, reasons, start, how) => {
  const goal = ratingGoal(reasons, start);
  return { title, lines: [{ what: 'Everyone starts at', text: stars(start) }, ...reasons.map((r) => ({ what: how[r.key][0], how: how[r.key][1], text: signed1(r.value) }))], total: { what: 'Heading for', how: `${stars(now)} now, moves a little every month`, text: stars(goal) } };
};
const crowdWords = () => `${fmt(acresPerBoat(game.sim), 1)} acres a boat`;
const waterWords = () => `${fmt(game.sim.town.water)} of 100`;
const goalOf = (r, books) => ratingGoal(restReasons(game.sim, r, books, r.months), RESTAURANT.startRating);
const openMarina = () => { const m = game.sim?.town?.marina; return m?.open ? m : null; };
const openKitchen = () => { const r = game.sim?.town?.rest; return r?.done && r.mode === 'own' ? r : null; };
/** The restaurant on the planning card: what the player has picked so far. */
const wantedPlan = () => { const first = firstPlan(ui.seats), plan = { ...first, ...ui.run }; return crewSizes(ui.seats).includes(plan.crew) ? plan : { ...plan, crew: first.crew }; };
/** The same with the figures it should start out with. */
const kitchenPlan = () => { const plan = wantedPlan(); return { ...plan, rating: RESTAURANT.startRating, months: 0, books: restBooks(game.sim, plan) }; };
/** Menu, days and crew. */
const kitchenChips = (r) => {
  const R = RESTAURANT, d = R.days[r.days];
  return chips(Object.keys(MENU).map((k) => [`menu:${k}`, MENU[k], k === r.menu, `$${R.menus[k].price} a guest`]), 'Menu') + chips(Object.keys(DAYS).map((k) => [`days:${k}`, DAYS[k], k === r.days, `${R.days[k].days} days/mo`]), 'Open') +
    chips(crewSizes(r.seats).map((n) => [`crew:${n}`, `${n} people`, n === r.crew, `${money(n * R.shiftPay * d.days * d.shifts)}/mo`]), 'Crew');
};
const kitchen = (which) => { if (which === 'plan') return kitchenPlan(); const r = openKitchen(); return r && { ...r, books: r.books || restBooks(game.sim, r, r.rating) }; };

explain('marina.rating', () => {
  const m = openMarina(), sim = game.sim;
  return m && ratingLines('Marina rating', m.rating, marinaReasons(sim), MARINA.startRating, {
    piers: ['Condition of the piers', `${fmt(m.cond)} of 100`], help: ['Dock help', `${plural(Math.round(slipsRented(m)), 'boat')} for ${HELP[m.help].toLowerCase()}`], water: ['Lake water', waterWords()],
    crowd: ['Crowded lake', crowdWords()], fuel: ['Fuel on the dock', ''], events: ['Your to-do answers', 'wears off'],
  });
});
explain('marina.worth', () => {
  const m = openMarina(), M = MARINA, year = M.rent * 12;
  return m && { title: 'What people would pay for a slip', lines: [{ what: 'Any slip on the lake', how: 'a year', amt: year * M.worthBase }, { what: 'For the rating', how: `${stars(m.rating)} × ${money(year * M.worthStar)}`, amt: year * M.worthStar * m.rating }], note: 'Ask more than this and fewer people rent.' };
});
explain('marina.month', () => { const m = openMarina(); return m && { title: 'Marina, a month', lines: marinaMonth(game.sim, m, drained(game.sim)).parts, total: { what: 'Profit', amt: marinaMonth(game.sim, m, drained(game.sim)).profit } }; });
explain('rest.rating', (which) => {
  const r = kitchen(which);
  return r && ratingLines('Restaurant rating', r.rating, restReasons(game.sim, r, r.books, r.months), RESTAURANT.startRating, {
    service: ['Service', `${fmt((r.books.load) * RESTAURANT.menus[r.menu].perWorker)} guests a worker each shift, ${RESTAURANT.menus[r.menu].perWorker} is all they can do`], seats: ['Waiting for a table', `${fmt(r.books.full * 100)}% of the seats asked for`],
    water: ['Lake water', waterWords()], crowd: ['Noisy, crowded lake', crowdWords()], regulars: ['Regulars', `open ${plural(r.months, 'month')}`], events: ['Your to-do answers', 'wears off'],
  });
});
explain('rest.guests', (which) => {
  const r = kitchen(which), b = r?.books, lost = b && b.wanted - b.served;
  return r && { title: 'Guests a month', lines: [...b.guests.map((g) => ({ what: GUESTS[g.key], text: fmt(g.n) })), lost > 0.5 && { what: 'Turned away', how: b.full > 1 ? 'no table free' : 'crew too small', text: `&minus;${fmt(lost)}` }], total: { what: 'Served', text: fmt(b.served) }, note: 'A better rating brings more.' };
});
explain('rest.month', (which) => {
  const r = kitchen(which), p = r && restParts(r, r.books);
  return r && { title: 'Restaurant, a month', lines: [...p.sales, ...p.costs.map((c) => ({ ...c, amt: -c.amt }))], total: { what: r.books.profit < 0 ? 'Loss' : 'Profit', amt: r.books.profit } };
});
/** Sales, what they cost and what is left. */
function books(r, which) {
  const b = r.books, open = (html) => tap(`rest.month:${which}`, html), need = evenGuests(r, b), less = (v) => open(`&minus;${money(v)}`);
  return row('Guests', tap(`rest.guests:${which}`, `${fmt(b.served)} a month, needs ${fmt(need)}`), b.served < need ? 'bad' : '') + row('Sales', open(money(b.sales))) +
    row('Food', less(b.food)) + row('Wages', less(b.staff)) + row('Other bills', less(b.bills)) + row(b.profit < 0 ? 'Loss' : 'Profit', open(money(Math.abs(b.profit))), b.profit < 0 ? 'bad' : 'good');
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
  t += row('Slips rented, first year', `${plural(Math.round(f.residents), 'resident')}${visitors ? `, ${plural(Math.round(f.visitors), 'visitor')}` : ''}${m ? ` of ${f.slips}` : ''}`);
  t += row('Added income a month, first year', money(f.income), f.income >= 0 ? 'good' : 'bad') + boatsRow(f.now, f.after, f.crowded);
  t += row('Mood, A homes and B homes', `${signed(f.mood.A)} and ${signed(f.mood.B)}`, Math.min(f.mood.A, f.mood.B) < -0.5 ? 'bad' : '') + cashRow(cost);
  return `<div class="card">${head(m ? 'Marina, another pier' : 'Marina', piers.length > 1 ? `Lots ${piers.map((p) => lotName(game.lots[p.lot])).join(' and ')}` : `Lot ${lotName(l)}`)}${chips(sizes)}` +
    `${m ? '' : chips([['visitors:0', 'Residents only', !visitors], ['visitors:1', 'Visitors too', visitors]], 'Rent to')}${table(t)}` +
    `${stay(actions(btn('build', `Build ${money(cost)}`, { off: !canPay(cost) }) + btn('back', 'Back', { ghost: true })))}</div>`;
}
function restPlan(l) {
  const sim = game.sim, R = RESTAURANT, rent = operatorRent(sim, R.sizes[0]), cost = restCost(ui.seats), plan = kitchenPlan();
  let t = '', c = '';
  if (ui.own) {
    c = chips(R.sizes.map((n) => [`seats:${n}`, `${n} seats`, n === ui.seats, money(restCost(n))]), 'Size') + kitchenChips(plan);
    t += row('Rating', tap('rest.rating:plan', `opens at ${stars(plan.rating)}, heading for ${stars(goalOf(plan, plan.books))}`)) + books(plan, 'plan') + cashRow(cost);
  } else t += row('Rent a month, about', rent ? money(rent) : 'nobody wants it yet', rent ? 'good' : 'bad') + row('How it is run', 'up to them') + row('If it does badly', 'they close');
  t += row('Mood', `${signed(R.mood)}, or ${signed(R.emptyMood)} closed`);
  return `<div class="card">${head('Restaurant', `Lot ${lotName(l)}`)}${chips([['own:1', 'Run it yourself', ui.own], ['own:0', 'Rent out the lot', !ui.own]])}${c}${table(t)}` +
    `${stay(actions(btn('build', ui.own ? `Build ${money(cost)}` : 'Rent it out', { off: ui.own ? !canPay(cost) : !rent }) + btn('back', 'Back', { ghost: true }) + (ui.own ? `<span class="makes">At first ${makes(plan.books.profit)}</span>` : '')))}</div>`;
}

// ---------- once it is there ----------
/** The inside of the card for a lot that is built on. */
export function buildingCard(l) { return l.site === 'marina' ? marinaCard(l) : restCard(); }
function marinaCard(l) {
  const sim = game.sim, m = sim.town.marina, pier = m.piers.find((p) => p.lot === l.id), wait = pier.build > 0, open = slipsOpen(m), planned = slipsPlanned(m), dry = drained(sim);
  let h = head('Marina', m.open ? `rated ${ratingText(m.rating, ratingGoal(marinaReasons(sim), MARINA.startRating))}, ${makes(marinaMonth(sim, m, drained(sim)).profit)}` : 'being built'), t = '';
  h += chips(MARINA.rents.map((v) => [`rent:${v}`, perYear(v), v === m.rent, 'a year']), 'Slip rent') + chips([['visitors:0', 'Residents only', !m.visitors], ['visitors:1', 'Visitors too', m.visitors]], 'Rent to');
  h += chips(HELP.map((name, i) => [`help:${i}`, name, i === m.help, `${money(MARINA.help[i].pay)}/mo`]), 'Dock staff') + chips(Object.keys(CARE).map((k) => [`care:${k}`, CARE[k], k === m.care, `${money(MARINA.care[k].pay * planned)}/mo`]), 'Pier care');
  if (wait) t += row(pier.adding ? `${pier.adding} more slips open in` : `${plural(pier.slips, 'slip')} open in`, plural(pier.build, 'month'));
  if (m.open) {
    const month = marinaMonth(sim, m, dry), each = acresPerBoat(sim), crowded = crowding(each) > 0, worth = slipWorth(m);
    t += row('Rating', tap('marina.rating', `${stars(m.rating)} of 5`), m.rating < 2.5 ? 'bad' : '') + row('Slips rented', `${fmt(slipsRented(m))} of ${open}: ${plural(renters(m).home, 'resident')}, ${plural(renters(m).away, 'visitor')}`);
    t += row('People would pay', tap('marina.worth', `${money(MARINA.rent * worth * 12)} a year`), m.rent > worth * 1.1 ? 'bad' : '') + row('Pier condition', `${fmt(m.cond)} of 100`, m.cond < 55 ? 'bad' : '');
    t += row('Takings', tap('marina.month', money(month.takings))) + row('Costs', tap('marina.month', `&minus;${money(month.costs)}`)) + row(month.profit < 0 ? 'Loss' : 'Profit', tap('marina.month', money(Math.abs(month.profit))), month.profit >= 0 ? 'good' : 'bad');
    if (dry) t += row('The lake is empty', 'no boats', 'bad'); else if (Number.isFinite(each)) t += row('Lake acres a boat', `${fmt(each, 1)}${crowded ? ', crowded' : ''}`, crowded ? 'bad' : '');
  }
  const next = MARINA.sizes.find((n) => n > pier.slips && n <= Math.min(MARINA.perPier, slipsFor(l))), cost = (next - pier.slips) * MARINA.perSlip;
  const extra = (what, name) => (m.open && !m[what] ? btn(what, `${name} ${money(extraCost(what))}`, { off: !canPay(extraCost(what)), ghost: true }) : '');
  const more = (next && !wait ? btn(`longer:${next}`, `Add ${next - pier.slips} slips ${money(cost)}`, { off: !canPay(cost), ghost: true }) : '') + extra('fuel', 'Fuel dock') + extra('hire', `${MARINA.hireBoats} boats to rent out`);
  return h + table(t) + (more ? actions(more) : '');
}
function restCard() {
  const sim = game.sim, r = sim.town.rest, own = r.mode === 'own', R = RESTAURANT, now = own ? kitchen('now') || { ...r, books: restBooks(sim, r, r.rating) } : null;
  let h = head('Restaurant', !r.done ? 'being built' : own ? `rated ${ratingText(r.rating, goalOf(now, now.books))}, ${makes(now.books.profit)}` : r.open ? 'rented out' : 'closed'), t = '', more = '';
  if (own) h += kitchenChips(r);
  if (!r.done) t += row('Opens in', plural(r.build, 'month'));
  else if (own) {
    const next = R.sizes.find((n) => n > r.seats), cost = next && restCost(next - r.seats);
    t += row('Rating', tap('rest.rating:now', `${stars(r.rating)} of 5`), r.rating < 2.5 ? 'bad' : '') + books(now, 'now');
    more = (next ? btn('moreseats', `${next - r.seats} more seats ${money(cost)}`, { ghost: true, off: !canPay(cost) }) : '') + btn('lease', 'Let someone else run it', { ghost: true });
  } else {
    const rent = operatorRent(sim);
    if (r.open) t += row('Rent a month', money(r.rent), 'good') + (r.loss ? row('They have lost money for', plural(r.loss, 'month'), 'bad') : '');
    else t += row('Closed for', plural(r.empty, 'month'), 'bad') + row('Someone new', rent ? 'soon' : 'not until there are more guests', rent ? '' : 'bad');
    t += row('Mood', signed(r.open ? R.mood : R.emptyMood), r.open ? '' : 'bad');
    more = btn('takeback', 'Run it yourself', { ghost: true });
  }
  return h + table(t) + (more ? actions(more) : '');
}

// ---------- to do ----------
/** The best lakefront lot for one: unsold if there is any, else the cheapest to buy back. */
export function shoreSpot(kind) {
  const ok = (l) => l.active && !l.site && l.row !== 'B' && l.roadOk && (kind === 'marina' ? slipsFor(l) >= MARINA.sizes[0] : spotOf(l, 'rest')), all = game.lots.filter(ok), un = all.filter((l) => !l.sold);
  return un[0] || all.sort((a, b) => buyBackCost(game.sim, a) - buyBackCost(game.sim, b))[0] || null;
}
/** To-do lines that suggest a spot once there are enough people, only when it can be paid for and should earn something. */
export function marinaIdeas() {
  const sim = game.sim, t = sim.town, out = [];
  if (!t || drained(sim) || sim.over) return out;
  const best = (ok) => { const all = game.lots.filter((l) => l.active && l.row !== 'B' && l.roadOk && ok(l)), un = all.filter((l) => !l.sold); return un[0] || all.sort((a, b) => buyBackCost(sim, a) - buyBackCost(sim, b))[0]; };
  if (!t.marina && marinaUnlocked(sim)) {
    const l = best((x) => slipsFor(x) >= MARINA.perPier) || best((x) => slipsFor(x) > 0);
    if (l && canPay(marinaCost(sim, MARINA.sizes[0]) + buyBackCost(sim, l) + LOW_CASH)) out.push({ kind: 'marina', lot: l.id, text: `Enough people for a marina: lot ${lotName(l)} has room for a pier` });
  }
  if (!t.rest && restUnlocked(sim) && bestPlan(sim)?.books.profit > 0) {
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
  else if (what === 'seats') ui.seats = +a;
  else if (what === 'visitors') { if (l.site) runMarina(sim, { visitors: a === '1' }); else ui.visitors = a === '1'; }
  else if (what === 'rent' || what === 'help') runMarina(sim, { [what]: +a });
  else if (what === 'care') runMarina(sim, { care: a });
  else if (what === 'fuel' || what === 'hire') { if (canPay(extraCost(what))) buyExtra(sim, what); }
  else if (what === 'longer') lengthenPier(sim, id, +a);
  else if (what === 'menu' || what === 'days' || what === 'crew') {
    const change = { [what]: what === 'crew' ? +a : a };
    if (l.site) runRestaurant(sim, change); else Object.assign(ui.run, change);
  }
  else if (what === 'moreseats') moreSeats(sim);
  else if (what === 'lease' || what === 'takeback') handOver(sim, what === 'lease' ? 'lease' : 'own');
  else if (what === 'build') {
    const kind = planOf(l), lots = kind === 'marina' ? piersFor(l) : [{ lot: id }], spots = lots.map((p) => spotOf(game.lots[p.lot], kind));
    const ok = kind === 'marina' ? canPay(marinaCost(sim, lots.reduce((s, p) => s + p.slips, 0))) && buildPiers(sim, lots, ui.visitors) : kind === 'rest' && openRestaurant(sim, id, ui.own ? 'own' : 'lease', wantedPlan());
    if (ok) { lots.forEach((p, i) => { game.lots[p.lot].pier = spots[i]; }); ui.kind = null; }
  }
}
