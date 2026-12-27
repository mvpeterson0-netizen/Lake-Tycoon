// What happens on a lot between the sale and the owner's home, with no screen code. A buyer signs with a deposit, the player gets the lot
// ready (clear, grade, hook up), the buyer pays the rest, and the owner builds what the permit allows. Now and then something goes wrong.
//   l.deal   the contract until it is paid in full: { paid, due, finish, back (what the buyer adds for the work), since (month), done }
//   l.work   months of lot work left     l.ready  lot work already done when a sale fell through: { finish, back }
//   l.finish how well the lot was finished     l.permit  home size allowed on this lot (none: the town's usual one)
//   l.snag   a problem waiting for an answer: { type, due (month) }
// Lots sold before these rules existed have no deal and count as paid in full. Every number is in constants.js.
import {
  DEPOSIT_SHARE, LOT_WORK, LOT_WORK_ACRES, LOT_WORK_B, LOT_WORK_STEEP, FINISHES, DEAL_WAIT_MONTHS, DEAL_FALLS, PERMITS,
  SNAGS, SNAG_CHANCE, SNAG_MAX_OPEN, SNAG_MONTHS,
} from './constants.js';
import { clamp, costTimes, delayWork, earn, spend, monthIndex, roll, tell } from './simbase.js';
import { newFamily, remember } from './household.js';
import { lotName } from './economy.js';
import { exact, percent } from './format.js';

const name = (l) => `Lot ${lotName(l)}`;
const say = (sim, type, l, more) => tell(sim, type, { lot: l.id, who: l.buyer?.n, ...more });

// ---------- the sale ----------
/** A buyer signs: the deposit now, the rest at closing. Without the town rules the whole price is paid at once.
 *  From a haggled offer: `who` signs, `down` the share paid now, `from` the first offer. */
export function sell(sim, l, price, how, { who, down = DEPOSIT_SHARE, from } = {}) {
  Object.assign(l, { sold: true, soldFor: price, snag: null });
  if (!sim.town) { earn(sim, 'lotSales', price, name(l), how); return; }
  const paid = Math.round(price * down);
  l.buyer = who || newFamily(sim);
  remember(sim, l, 'sold', { who: l.buyer.n, amt: price });
  say(sim, 'sold', l, { amount: price, ...(from ? { from } : {}) });
  l.deal = { paid, due: price - paid, since: monthIndex(sim), finish: l.ready?.finish || null, back: l.ready?.back || 0, done: !!l.ready };
  earn(sim, 'lotSales', paid, name(l), `${percent(down, 0)} down on ${exact(price)}, ${how}`);
}
/** The lot is the player's again. */
export const clearDeal = (l) => Object.assign(l, { deal: null, work: 0, snag: null });
function backOnMarket(sim, l) { remember(sim, l, 'fell', { who: l.buyer?.n }); delete l.buyer; Object.assign(clearDeal(l), { sold: false, soldFor: null, listedMonths: 0 }); }

// ---------- lot work ----------
export const usualFinish = (sim) => sim.town?.finish || 'standard';
/** The price of getting a lot ready, part by part: { lines: [{ what, how, amt }], total, back, months }. */
export function lotWork(sim, l, finish = usualFinish(sim)) {
  const f = FINISHES[finish], b = l.row === 'B', size = clamp(Math.sqrt(l.acres / LOT_WORK_ACRES), 0.7, 1.8), steep = (l.flaws || []).some((x) => x.why === 'steep');
  const lines = [];
  let total = 0;
  const add = (what, amt, how) => { const v = Math.round(amt); if (v) { lines.push({ what, how, amt: v }); total += v; } };
  for (const [key, p] of Object.entries(LOT_WORK)) {
    if (b && p.shore) continue;
    add(p.name, p.cost * (p.ground ? size : 1) * (b ? LOT_WORK_B : 1) * (steep && p.ground ? LOT_WORK_STEEP : 1), key === 'grade' && steep ? 'steep lot' : p.ground ? `${l.acres.toFixed(2)} acres` : '');
  }
  if (f.cost !== 1) add(`${f.name} finish`, total * (f.cost - 1), `${f.cost > 1 ? '+' : '&minus;'}${percent(Math.abs(f.cost - 1), 0)}`);
  const times = costTimes(sim);
  if (times > 1) add('Bigger town, higher wages', total * (times - 1), `+${percent(times - 1, 0)}`);
  return { lines, total, back: Math.round(total * f.back), months: f.months };
}
export const needsWork = (l) => !!l.deal && !l.deal.done && !(l.work > 0);
export const waitingLots = (sim) => sim.lots.filter((l) => l.active && l.sold && needsWork(l));
export function startLotWork(sim, id, finish = usualFinish(sim)) {
  const l = sim.lots[id];
  if (!l || !l.active || !needsWork(l) || !l.roadOk || !FINISHES[finish] || sim.over) return false;
  const w = lotWork(sim, l, finish);
  if (sim.cash < w.total) return false;
  spend(sim, 'lotWork', w.total, name(l), `${FINISHES[finish].name.toLowerCase()} finish`);
  Object.assign(l.deal, { finish, back: w.back });
  l.work = w.months;
  return true;
}
/** Start on every lot that is waiting, the longest waiting first, as far as the cash goes. Returns how many. */
export function startAllWork(sim, finish = usualFinish(sim)) {
  return waitingLots(sim).sort((a, b) => a.deal.since - b.deal.since).filter((l) => startLotWork(sim, l.id, finish)).length;
}
/** Months until the buyer gives up on a lot nobody has started on. */
export const patience = (sim, l) => Math.max(1, l.deal.since + DEAL_WAIT_MONTHS - monthIndex(sim));

function close(sim, l) {
  const d = l.deal;
  if (roll(sim.town) < DEAL_FALLS) { // the buyer's bank said no: the deposit stays, and the next buyer gets a finished lot
    l.ready = { finish: d.finish, back: d.back };
    say(sim, 'dealFell', l, { kept: d.paid });
    backOnMarket(sim, l);
    return false;
  }
  earn(sim, 'closings', d.due + d.back, [
    { what: name(l), how: 'the rest of the price', amt: d.due }, { what: name(l), how: 'the buyer pays for the lot work', amt: d.back }]);
  Object.assign(clearDeal(l), { finish: d.finish, ready: null });
  say(sim, 'closed', l, { amount: d.due + d.back });
  return true;
}
/** One month of contracts and lot work, before owners start building. Returns how many sales closed. */
export function stepDeals(sim, m) {
  if (!sim.town) return 0;
  let closed = 0;
  for (const l of sim.lots) {
    if (l.snag && m >= l.snag.due) { say(sim, 'snagLapsed', l, { snag: l.snag.type }); answerSnag(sim, l.id, SNAGS[l.snag.type].options.length - 1); }
    if (!l.active || !l.deal) continue;
    if (l.work > 0 && --l.work <= 0) l.deal.done = true;
    if (l.deal.done) { if (!l.snag && close(sim, l)) closed++; continue; }
    if (needsWork(l) && m - l.deal.since >= DEAL_WAIT_MONTHS) {
      spend(sim, 'refunds', l.deal.paid, name(l), 'waited too long, deposit returned');
      say(sim, 'dealLeft', l);
      backOnMarket(sim, l);
    }
  }
  drawSnags(sim, m);
  return closed;
}

// ---------- permits ----------
export const permitOf = (sim, l) => l.permit || sim.town?.permit || 'any';
/** An owner's plans under this lot's permit: { start (size of the new home), most, pace }. `most` is what the lot has room for. */
export function permitRules(sim, l, most) {
  const p = sim.town ? PERMITS[permitOf(sim, l)] : PERMITS.any;
  return { start: Math.min(p.start, most), most: Math.min(p.most, most), pace: p.pace };
}
/** Set the permit for one lot, or with no lot the usual one for lots without their own. */
export function setPermit(sim, id, permit) {
  if (!sim.town || !PERMITS[permit]) return false;
  if (id == null) sim.town.permit = permit; else sim.lots[id].permit = permit;
  return true;
}
export function setFinish(sim, finish) { if (sim.town && FINISHES[finish]) sim.town.finish = finish; }

// ---------- surprises ----------
export const openSnags = (sim) => sim.lots.filter((l) => l.active && l.snag);
const snagCost = (sim, o) => Math.round(((o.cost || 0) * costTimes(sim)) / 100) * 100;
/** The problem on a lot with its answers, for the to-do card: { title, months, options: [{ label, cost, can, text }] }. */
export function snagView(sim, l) {
  const s = SNAGS[l.snag.type];
  return {
    title: s.title, months: Math.max(1, l.snag.due - monthIndex(sim) + 1),
    options: s.options.map((o) => { const cost = snagCost(sim, o); return { label: o.label, cost, can: sim.cash >= cost, text: o.text }; }),
  };
}
export function answerSnag(sim, id, i) {
  const l = sim.lots[id], s = l?.snag && SNAGS[l.snag.type], o = s?.options[i];
  if (!o || sim.over) return false;
  const cost = snagCost(sim, o);
  if (cost && sim.cash < cost) return false;
  l.snag = null;
  if (cost) spend(sim, 'lotWork', cost, `${name(l)}, ${s.title.toLowerCase()}`, o.label.toLowerCase());
  if (o.pays && l.deal) l.deal.back += Math.round(cost * o.pays);
  if (o.months) {
    if (l.build) delayWork(sim, l.build, o.months);
    else if (l.deal) { l.work = (l.work || 0) + o.months; l.deal.done = false; }
  }
  if (o.taste) l.liking = (l.liking || 0) + o.taste;
  if (o.mood) sim.town.choiceMood = clamp(sim.town.choiceMood + o.mood, -10, 8);
  if (o.walks && l.deal && roll(sim.town) < o.walks) {
    spend(sim, 'refunds', l.deal.paid, name(l), 'buyer walked away, deposit returned');
    if (l.deal.done) l.ready = { finish: l.deal.finish, back: l.deal.back };
    say(sim, 'dealLeft', l);
    backOnMarket(sim, l);
  }
  return true;
}
function drawSnags(sim, m) {
  let open = openSnags(sim).length;
  for (const l of sim.lots) {
    if (open >= SNAG_MAX_OPEN) return;
    const when = l.work > 0 ? 'work' : l.build ? 'build' : null;
    if (!l.active || l.snag || l.snagged || !when || roll(sim.town) >= SNAG_CHANCE[when]) continue;
    const fits = Object.keys(SNAGS).filter((k) => SNAGS[k].when === when && !(SNAGS[k].shore && l.row === 'B'));
    l.snag = { type: fits[Math.floor(roll(sim.town) * fits.length)], due: m + SNAG_MONTHS };
    l.snagged = true; // one a lot is enough
    open++;
    say(sim, 'snag', l, { snag: l.snag.type });
  }
}
/** How the way the lot was handled colours the household's view of the town. */
export const lotLiking = (l) => (FINISHES[l.finish]?.taste || 0) + (l.liking || 0);
