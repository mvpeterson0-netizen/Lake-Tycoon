// What comes in and goes out every month, part by part, with the sum behind each part. The month step books the water and power parts from
// here, and the status row and its cards show the same parts for the town as it is now. No screen code.
import { PLANT_UPKEEP_PER_MONTH, LINE_UPKEEP_PER_FT_MONTH, HOME_COST_PER_MONTH, DAM_UPKEEP, DAM_INSPECTION_COST, SERVICES, LOAN_RATE, HOMES_PER_PLANT, BILLS_FROM_MONTH, LOT_TAX_SHARE, STAFF_PER_HOME } from './constants.js';
import { occupied, homesOn, monthIndex } from './simbase.js';
import { crowdNow, valueNow, mod } from './mood.js';
import { storySpending } from './story.js';
import { ruleMoney } from './rules.js';
import { marinaMonth } from './marina.js';
import { exact, percent, count } from './format.js';

const NAME = { water: 'Water', power: 'Power' }, WORKS = { water: 'Water works', power: 'Power link' };
const factor = (v) => `${v < 0 ? '&minus;' : '+'}${percent(Math.abs(v), 1)}`;

/** Water and power for one month: [{ cat, what, how, amt }], amounts always positive except a discount. */
export function utilityLines(sim) {
  const occ = occupied(sim), crowd = crowdNow(sim), out = [];
  const add = (cat, what, how, amt) => { if (amt) out.push({ cat, what, how, amt }); };
  for (const k of ['water', 'power']) { // fees on property value only, no flat fee per lot
    const on = occ.filter((l) => l[k]), worth = on.reduce((a, l) => a + valueNow(sim, l, crowd), 0), fee = (worth * sim.rates[k]) / 12, change = sim.town ? mod(sim, 'fees') : 0;
    add(`${k}Fees`, `${NAME[k]}, ${count(on.length, 'home')}`, `${exact(worth)} of property × ${percent(sim.rates[k])} ÷ 12`, fee);
    add(`${k}Fees`, 'Your to-do answers', `${factor(change)} on ${k} fees`, fee * change);
  }
  for (const k of ['water', 'power']) {
    const n = occ.filter((l) => l[k]).length, each = [
      [WORKS[k], `${sim.plants[k]} × ${exact(PLANT_UPKEEP_PER_MONTH[k])}`, sim.plants[k] * PLANT_UPKEEP_PER_MONTH[k]],
      [`${NAME[k]} lines`, `${Math.round(sim.lineFt[k]).toLocaleString()} ft × ${exact(LINE_UPKEEP_PER_FT_MONTH[k])}`, sim.lineFt[k] * LINE_UPKEEP_PER_FT_MONTH[k]],
      [`${NAME[k]} used`, `${count(n, 'home')} × ${exact(HOME_COST_PER_MONTH[k])}`, n * HOME_COST_PER_MONTH[k]],
    ];
    for (const [what, how, amt] of each) add(`${k}Ops`, what, how, amt);
    const change = sim.town && k === 'power' ? mod(sim, 'powerCost') : 0;
    add('powerOps', 'Your to-do answers', `${factor(change)} on power costs`, change * each.reduce((a, [, , v]) => a + v, 0));
  }
  return out;
}

/** The dam's upkeep and inspection for one month (the inspection is paid once a year; `spread` shares it over the months). */
export const damLine = (d) => ({ cat: 'damUpkeep', what: `Dam upkeep, ${DAM_UPKEEP[d.upkeep].name.toLowerCase()}`, how: `${exact(d.cost)} dam × ${percent(DAM_UPKEEP[d.upkeep].share)} ÷ 12`, amt: (d.cost * DAM_UPKEEP[d.upkeep].share) / 12 });
/** This month's payment on a loan, split into interest and what comes off the debt. */
export function loanLines(l) {
  if (l.rest > 0) return [];
  const interest = (l.balance * LOAN_RATE) / 12, pay = Math.min(l.payment, l.balance + interest);
  return [
    { cat: 'loanPay', what: 'Loan interest', how: `${exact(l.balance)} owed × ${percent(LOAN_RATE)} ÷ 12`, amt: interest },
    { cat: 'loanPay', what: 'Loan paid down', how: `${exact(pay)} payment − ${exact(interest)} interest`, amt: pay - interest },
  ];
}

/** Staff, and tax and mowing on unsold lots, for one month. */
export function billLines(sim) {
  if (monthIndex(sim) <= BILLS_FROM_MONTH) return [];
  const n = occupied(sim).length, left = sim.lots.filter((l) => l.active && !l.sold && !l.site), worth = left.reduce((a, l) => a + l.suggested, 0);
  return [
    { cat: 'staff', what: 'Office and grounds staff', how: `${count(n, 'home')} × ${exact(STAFF_PER_HOME)}`, amt: n * STAFF_PER_HOME },
    { cat: 'lotTax', what: `Tax and mowing, ${count(left.length, 'unsold lot')}`, how: `${exact(worth)} × ${percent(LOT_TAX_SHARE)} ÷ 12`, amt: (worth * LOT_TAX_SHARE) / 12 },
  ].filter((x) => x.amt);
}
/** Everything that repeats each month for the town as it stands now: { income: [...], costs: [...] }, all amounts positive (a discount aside). */
export function recurring(sim) {
  const util = utilityLines(sim), t = sim.town;
  const income = util.filter((x) => x.cat.endsWith('Fees')), costs = util.filter((x) => x.cat.endsWith('Ops'));
  if (!t) return { income, costs };
  costs.push(damLine(t.dam), { cat: 'inspections', what: 'Dam inspection', how: `${exact(DAM_INSPECTION_COST)} a year ÷ 12`, amt: DAM_INSPECTION_COST / 12 });
  for (const k of Object.keys(t.services)) if (SERVICES[k]) costs.push({ cat: 'serviceUpkeep', what: `${SERVICES[k].name} upkeep`, amt: SERVICES[k].upkeep });
  costs.push(...billLines(sim));
  for (const l of t.loans) costs.push(...loanLines(l));
  const extra = mod(sim, 'income') + storySpending(sim, occupied(sim).length);
  if (extra) (extra > 0 ? income : costs).push({ cat: extra > 0 ? 'choiceIn' : 'choiceOut', what: 'Your to-do answers', how: 'what they still bring in or cost', amt: Math.abs(extra) });
  for (const x of ruleMoney(sim)) (x.amt > 0 ? income : costs).push({ cat: x.amt > 0 ? 'choiceIn' : 'choiceOut', what: x.what, how: x.how, amt: Math.abs(x.amt) });
  if (t.marina?.open) {
    const { takings, costs: spent } = marinaMonth(sim, t.marina, t.dam.drainLeft > 0);
    income.push({ cat: 'marinaIn', what: 'Marina takings', why: 'marina.month', amt: takings });
    costs.push({ cat: 'marinaOps', what: 'Marina costs', why: 'marina.month', amt: spent });
  }
  const r = t.rest;
  if (r?.open && r.mode === 'lease') income.push({ cat: 'restIn', what: 'Restaurant rent', amt: r.rent });
  else if (r?.books) {
    const { sales, food, staff, bills } = r.books;
    income.push({ cat: 'restIn', what: 'Restaurant sales, as last month', why: 'rest.month:now', amt: sales });
    costs.push({ cat: 'restOut', what: 'Restaurant costs, as last month', why: 'rest.month:now', amt: food + staff + bills });
  }
  return { income, costs };
}
export const sum = (lines) => lines.reduce((a, x) => a + x.amt, 0);

/** Standing conditions, for the status row (nothing here has an end the player can reach, so none of it is a to-do):
 *  { income, costs, cover, works: { kind, used, room, tight } | null } */
export function status(sim) {
  const { income, costs } = recurring(sim), i = sum(income), c = sum(costs);
  const works = ['water', 'power'].filter((k) => sim.plants[k]).map((kind) => ({ kind, used: homesOn(sim, kind), room: sim.plants[kind] * HOMES_PER_PLANT }))
    .map((w) => ({ ...w, tight: w.used >= w.room * 0.8 })).sort((a, b) => b.used / b.room - a.used / a.room)[0] || null;
  return { income: i, costs: c, cover: c ? i / c : null, works };
}
