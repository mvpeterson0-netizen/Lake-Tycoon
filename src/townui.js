// Parts of the full screens for the rules in town.js and choices.js (pages.js puts them together), and what every button does. Returns HTML; buttons
// carry data-town for site.js to pass to townAct.
import { game, money, fmt, canPay, growBlock, roadItem, applyPrices } from './plan.js';
import { tap } from './explain.js';
import * as K from './constants.js';
import * as T from './town.js';
import { damGrade, lakeUse, waterMood, mod, extraBoats, COMPLAINTS } from './mood.js';
import { effects } from './effects.js';
import { ruleLevel, ruleRest, RULE_IDS } from './rules.js';
import { occupied } from './simbase.js';
import { marinaBoats, marinaUnlocked } from './marina.js';
import { marinaGrantHead } from './marinaui.js';
import { lotName } from './economy.js';
import { snagTitle } from './dealui.js';
import { startLotWork, startAllWork, answerSnag, setPermit, setFinish, openSnags } from './deals.js';
import { improveRoads, noSidewalks } from './widelots.js';
import { keysOf } from './roadui.js';
import { follow } from './household.js';
import { callAct } from './visitui.js';
import { haggleAct } from './haggleui.js';

/** What the player has open or picked in these panels; not part of the game. */
export const ui = { rule: null, mood: null, loan: 50000, project: 'dam', share: 0.01 };
const row = (k, v, cls = '') => `<tr class="${cls}"><th>${k}</th><td>${v}</td></tr>`;
const table = (rows) => `<table class="kv">${rows}</table>`;
const head = (t, right = '') => `<div class="ttl"><b>${t}</b><span>${right}</span></div>`;
const btn = (act, text, { off = false, ghost = false, small = false } = {}) => `<button data-town="${act}" class="${ghost ? 'ghost' : ''}${small ? ' small' : ''}" ${off ? 'disabled' : ''}>${text}</button>`;
const signed = (v) => { const r = Math.round(v * 10) / 10; return `${r > 0 ? '+' : r < 0 ? '&minus;' : ''}${Math.abs(r)}`; };
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;

/** What is gained and what is given up, on a line each. */
export const sides = (e) => `${e.gains.length ? `<small class="gain">${e.gains.join(', ')}</small>` : ''}${e.costs.length ? `<small class="loss">${e.costs.join(', ')}</small>` : ''}${e.odds ? `<small>${e.odds}</small>` : ''}`;

// ---------- town ----------
export const MOOD_NAMES = { ...COMPLAINTS, rates: 'Rates', taste: 'Easy or hard to please', assess: 'Special charge', dam: 'Dam rating', drained: 'Lake drained', services: 'Beach, ramp, trail, dock', road: 'Road wear', dust: 'Gravel dust', surface: 'Road surface', petition: 'Petitions', side: 'Your decisions', rules: 'Lake rules', crowded: 'Boats', lakeWater: 'Water quality', choices: 'Decisions everyone felt', marina: 'Marina', restaurant: 'Restaurant', incident: 'Repairs waiting', goodwill: 'How they feel about you', trees: 'Shade trees' };
const small = { small: true };
/** Where a wish is settled. */
function wishBtn(w) {
  if (w.open.rule) return btn(`rule:${w.open.rule}`, 'Change the rule', { ...small, ghost: true });
  if (!w.open.service) return `<button data-go="${w.open.tab === 'Utilities' ? 'Rates' : 'Lake'}" class="ghost small">${w.open.tab === 'Utilities' ? 'Change the rates' : 'See the roads'}</button>`;
  const s = K.SERVICES[w.open.service];
  return btn(`place:${w.open.service}`, `Build, ${money(s.cost)}`, { ...small, off: !canPay(s.cost) });
}
export const servedText = (s) => `${Object.entries(s.sides).map(([k, v]) => `${K.SIDES[k].name} ${signed(v)}`).join(', ')}${s.traffic ? ', more boats' : ''}`;
/** Who lives here and what they want. */
export const livesHtml = (sim) => `<table class="grid sides"><thead><tr><th class="l">Who lives here</th><th>Homes</th><th>Mood</th></tr></thead><tbody>${T.sideMoods(sim).map((x) => `<tr><td class="l wrap"><b>${K.SIDES[x.id].name}</b> <small>${K.SIDES[x.id].wants}</small></td><td>${x.homes}</td><td class="${x.mood != null && x.mood < K.LEAVE_SAT + 5 ? 'neg' : ''}">${x.mood == null ? '' : tap(`side:${x.id}`, Math.round(x.mood))}</td></tr>`).join('')}</tbody></table>`;
export function asksHtml(sim) {
  const w = T.wishes(sim);
  return !w.length ? '' : head('What they ask for') + w.map((x) => `<div class="wish"><span><b>${x.text}</b><small><i class="gain">${plural(x.homes, 'home')} for</i>${x.against ? `<i class="loss">${x.against} against</i>` : ''}${x.open.service ? `${servedText(K.SERVICES[x.open.service])}` : ''}</small></span>${wishBtn(x)}</div>`).join('');
}
/** The three lake rules; one opens with its levels, each with what it gives and takes. */
export function rulesHtml(sim) {
  const n = occupied(sim).length;
  let h = `<div id="rules">${head('Lake rules')}`;
  for (const r of RULE_IDS) {
    const at = sim.town.rules[r], rest = ruleRest(sim, r), open = ui.rule === r;
    h += `<button class="rule ${open ? 'on' : ''}" data-town="rule:${r}" aria-expanded="${open}"><span>${K.LAKE_RULES[r].name}</span><b>${ruleLevel(r, at).name}</b></button>`;
    if (!open) continue;
    if (rest) h += `<p class="note">Changed lately. You can change it again in ${plural(rest, 'month')}.</p>`;
    h += '<table class="answers"><tbody>';
    for (const l of K.LAKE_RULES[r].levels) {
      const on = l.id === at, p = on ? null : T.rulePreview(sim, r, l.id), e = on ? null : effects({ rule: [r, l.id, at] }, [], n);
      if (p?.leaving) e.costs.push(`${plural(p.leaving, 'home')} may leave`);
      h += `<tr class="${on ? 'on' : ''}"><td class="l"><b>${l.name}</b>${on ? '' : sides(e)}</td><td>${on ? 'Now' : btn(`setrule:${r}:${l.id}`, 'Pick', { ...small, off: !!rest })}</td></tr>`;
    }
    h += '</tbody></table>';
  }
  return `${h}</div>`;
}

// ---------- dam, lake and roads ----------
export const failCost = (sim) => sim.town.dam.cost * K.DAM_FAILURE_SHARE * Math.max(0, 1 - mod(sim, 'damCover'));
const seg = (act, list, on) => `<div class="seg">${list.map((c) => `<button data-town="${act}:${c.id}" aria-pressed="${c.id === on}">${c.name}<small>${c.sub}</small></button>`).join('')}</div>`;
export function damPane(sim) {
  const d = sim.town.dam, g = damGrade(d.rating);
  let h = head('Dam', `<b class="${g.mood < 0 ? 'bad' : ''}">${tap('damrating', d.rating)}</b> ${g.name.toLowerCase()}, ${(g.fail * 100).toFixed(1)}% a year it fails`);
  if (d.drainLeft > 0) h += `<p class="note bad">The dam failed. The lake is empty for ${plural(d.drainLeft, 'more month')} and no lots sell.</p>`;
  h += seg('upkeep', Object.entries(K.DAM_UPKEEP).map(([id, u]) => ({ id, name: `${u.name}, ${money(d.cost * u.share)}`, sub: u.rating ? `rating ${signed(u.rating)} a year` : 'holds the rating' })), d.upkeep);
  h += table(row(mod(sim, 'damCover') ? 'A failure would cost, insured' : 'A failure would cost', tap('damfail', money(failCost(sim)))));
  return d.order ? `${h}<div class="actions">${btn('order', `Repair the dam, ${money(d.order.cost)}`, { off: sim.cash < d.order.cost })}</div>` : h;
}
/** The water itself: how clear it is, and how full the lake gets once every lot has a home. */
export function waterPane(sim) {
  const t = sim.town;
  if (!t.acres) return '';
  const mw = waterMood(t.water), full = lakeUse(t.acres, sim.lots.filter((l) => l.active), extraBoats(sim), marinaBoats(sim)), extra = Math.round(extraBoats(sim) * 100);
  return table(row(`Water quality, mood ${signed(mw)}`, `${Math.round(t.water)} of 100`, mw <= -3 ? 'bad' : '') + (extra ? row('Boats from your decisions', `${signed(extra)}%`) : '') + row(`When every lot has a home, mood ${signed(full.mood)}`, `${fmt(full.acres, 1)} acres a boat`, full.crowd ? 'bad' : ''));
}
export function growPane(sim) {
  const e = T.expanding(sim);
  return head('Bigger lake') + (e ? table(row('The new dam holds back', `${fmt(e.acres)} acres`) + row('Full in', plural(e.fillLeft, 'month'))) : `<div class="actions">${btn('grow', 'Plan a dam downstream', { off: !!growBlock(), ghost: true })}</div>`);
}

// ---------- loans, special charges, grants ----------
const loanChoices = (room) => {
  const full = Math.floor(room / 1000) * 1000;
  return [...[25000, 50000, 100000, 250000].filter((v) => v < full), ...(full >= K.LOAN_MIN ? [full] : [])];
};
export function loansPane(sim) {
  const t = sim.town, room = T.loanRoom(sim), debt = T.debt(sim);
  let h = head('Loans', `${Math.round(K.LOAN_RATE * 1000) / 10}%, ${K.LOAN_MONTHS / 12} years`);
  h += table(row('Owed', debt ? tap('debt', money(debt)) : money(0)) + row('Can still borrow', tap('room', money(room))));
  const amounts = loanChoices(room);
  if (amounts.length) {
    if (!amounts.includes(ui.loan)) ui.loan = amounts.find((v) => v >= ui.loan) || amounts.at(-1);
    const terms = T.loanTerms(ui.loan), run = sim.report ? sim.report.operating ?? null : null;
    h += seg('loan', amounts.map((v, i) => ({ id: v, name: money(v), sub: i === amounts.length - 1 ? 'most' : '' })), ui.loan);
    h += table(row('Payment a month', tap('payment', money(terms.payment))) + row('Interest in all', tap('interest', money(terms.interest))) +
      (run == null ? '' : row('Running profit, now and after', `${money(run)}, ${money(run - terms.payment)}`, run - terms.payment < 0 ? 'bad' : '')));
    h += `<div class="actions">${btn(`borrow:${ui.loan}`, `Borrow ${money(ui.loan)}`)}</div>`;
  }
  if (t.loans.length) h += `<p class="note">${Math.round(K.LOAN_FROM_SALES * 100)}% of every lot closing pays loans down.</p>` + '<table class="grid"><tbody>' + t.loans.map((l) => `<tr><td class="l">Loan ${money(l.amount)}</td><td>${l.rest > 0 ? `no payments, ${l.rest} mo` : `${money(l.payment)}/mo`}</td><td>${btn(`payoff:${l.id}`, `Pay off ${money(l.balance)}`, { small: true, ghost: true, off: !canPay(l.balance) })}</td></tr>`).join('') + '</tbody></table>';

  h += head('Special charge', 'on every home');
  const projects = T.assessProjects(sim), p = T.assessPreview(sim, ui.project, ui.share);
  if (!p) h += '<p class="note">Needs people living here first.</p>';
  else {
    h += seg('project', projects.map((x) => ({ id: x.id, name: x.name, sub: x.needed ? 'needed' : '' })), ui.project);
    h += seg('share', [0.005, 0.01, 0.015, 0.02].map((v) => ({ id: v, name: `${v * 100}%`, sub: '' })), ui.share);
    h += table(row('Raises', tap('assess', money(p.raised))) + row('Mood', signed(p.mood), 'bad') + (p.repeat ? row('Second charge within 2 years', '1.5x mood') : '') +
      row('People likely to leave', p.leaving || 'None', p.leaving ? 'bad' : ''));
    h += `<div class="actions">${btn('assess', `Charge ${money(p.raised)}`)}</div>`;
  }

  return h;
}
export function grantsPane(sim) {
  const t = sim.town;
  let h = '';
  const all = T.grants(sim), next = t.expansions.length;
  const show = all.filter((x) => x.id === 'settlement' || (x.id.startsWith('expansion') && x.paid < x.parts.length && +x.id.slice(9) <= next + 1) || (x.id === 'marina' && marinaUnlocked(sim) && x.paid < x.parts.length));
  for (const g of show) h += head(g.id === 'settlement' ? 'Community grant' : g.id === 'marina' ? 'Marina grant' : t.expansions[+g.id.slice(9) - 1] ? 'Bigger lake grant' : 'Next bigger lake grant', g.id === 'marina' ? marinaGrantHead() : g.open ? money(g.total) : `up to ${money(g.total)}, at ${g.opens} people`) + '<table class="grid"><tbody>' + g.parts.map((x) =>
    `<tr><td class="l wrap">${x.goal}</td><td>${money(x.amount)}</td><td class="${x.paid ? 's' : ''}">${x.paid ? 'Paid' : `${Math.floor(x.progress * 100)}%`}</td></tr>`).join('') + '</tbody></table>';
  return h;
}

// ---------- the monthly table's extra lines ----------
/** [name, keys, sign]: shown only when one of the months on screen has an amount. */
export const LEDGER_LINES = [
  ['Grants', ['grants'], 1], ['Special charges', ['assessments'], 1], ['Borrowed', ['loanIn'], 1], ['From your answers', ['choiceIn'], 1], ['Marina, restaurant', ['marinaIn', 'restIn'], 1],
];
export const LEDGER_COSTS = [
  ['Lot work', ['lotWork'], -1], ['Deposits returned', ['refunds'], -1], ['Staff, tax on unsold lots', ['staff', 'lotTax'], -1],
  ['Dam upkeep', ['damUpkeep', 'inspections'], -1], ['Dam repairs', ['damOrders', 'damRepair'], -1], ['Crews', ['crews'], -1], ['Road upkeep', ['repave'], -1],
  ['Beach, ramp, trail', ['services', 'serviceUpkeep'], -1], ['Your answers', ['choiceOut'], -1], ['Loan payments', ['loanPay', 'loanPayoff'], -1], ['Expansion', ['expansion'], -1],
  ['Open houses, trees', ['gifts'], -1], ['Marina, restaurant costs', ['marinaOps', 'restOut'], -1], ['New buildings', ['buildings'], -1],
];

// ---------- news ----------
/** Short line for something that just happened, or '' when it is not worth a pop-up. */
export function newsText(e) {
  switch (e.type) {
    case 'grant': return `Grant paid: ${money(e.amount)}`;
    case 'inspected': return `Dam inspected: ${e.rating}, ${e.grade.toLowerCase()}`;
    case 'damFailed': return `The dam failed. Repairs: ${money(e.cost)}`;
    case 'lakeFull': return 'The bigger lake is full: its lots are for sale once they have a road';
    case 'marinaOpen': return 'The marina is open';
    case 'pierOpen': return 'More slips are ready at the marina';
    case 'restOpen': return 'The restaurant is open';
    case 'restClosed': return 'The restaurant closed, the lot stands empty';
    case 'restBack': return 'New people took over the restaurant';
    case 'refilled': return 'The lake is full again';
    case 'petition': return `Petition: ${COMPLAINTS[e.cause].toLowerCase()}`;
    case 'dealFell': return `Lot ${lotName(game.lots[e.lot])}: the buyer's loan fell through, you keep ${money(e.kept)}`;
    case 'dealLeft': return `Lot ${lotName(game.lots[e.lot])}: the buyer left, deposit returned`;
    case 'snag': return `Lot ${lotName(game.lots[e.lot])}: ${snagTitle(e).toLowerCase()}`;
    case 'petitionMet': return 'Petition settled, mood up';
    case 'petitionIgnored': return 'Petition ignored, mood down';
    case 'gamble': return `${e.text}: ${e.say || (e.won ? 'good news' : 'bad news')}${e.cash ? `, ${e.cash > 0 ? '+' : '-'}${money(Math.abs(e.cash))}` : ''}`;
    case 'vowBroken': return `Lot ${lotName(game.lots[e.lot])}: you did not keep your promise, mood down`;
    case 'promiseBroken': return 'You broke the rate promise, mood down';
    case 'choiceLapsed': return `No answer given: ${e.title}`;
    default: return '';
  }
}

// ---------- buttons ----------
/** A better surface, with a crew on the map while it is laid. */
function pave(keys, to) { for (const k of improveRoads(game.sim, keys, to) || []) if (roadItem(k)) roadItem(k).laid = game.sim.day; applyPrices(); }
/** Runs a button. Returns { tab, lot, say } for site.js to follow up on. */
export function townAct(act) {
  const sim = game.sim, [what, a, b] = act.split(':');
  if (what === 'answer') T.choose(sim, +a, +b);
  else if (what === 'rule') { ui.rule = ui.rule === a ? null : a; return { rules: !!ui.rule }; }
  else if (what === 'moodof') ui.mood = ui.mood === a ? null : a;
  else if (what === 'setrule') { T.setRule(sim, a, b); }
  else if (what === 'work') startLotWork(sim, +a, b);
  else if (what === 'workall') startAllWork(sim);
  else if (what === 'snag') answerSnag(sim, +a, +b);
  else if (what === 'permit') setPermit(sim, a === 'all' ? null : +a, b);
  else if (what === 'finish') setFinish(sim, a);
  else if (what === 'pave') pave(keysOf(a), b);
  else if (what === 'walks') pave(noSidewalks(sim).map((r) => r.key).filter((k) => a === 'all' || k === a), 'walks');
  else if (what === 'fix') T.repave(sim, a);
  else if (what === 'see') return { visit: +a };
  else if (what === 'call') callAct(sim, +a, b);
  else if (what === 'haggle') return haggleAct(sim, a, +b);
  else if (what === 'follow') follow(sim, +a);
  else if (what === 'crew') T.sendCrew(sim, +a);
  else if (what === 'repave') for (const w of T.wornRoads(sim)) T.repave(sim, w.key);
  else if (what === 'order') T.payDamOrder(sim);
  else if (what === 'upkeep') T.setDamUpkeep(sim, a);
  else if (what === 'place') T.buildService(sim, a);
  else if (what === 'loan') ui.loan = +a;
  else if (what === 'bank') T.takeBankHelp(sim);
  else if (what === 'borrow') T.borrow(sim, +a);
  else if (what === 'payoff') T.repayLoan(sim, +a);
  else if (what === 'project') ui.project = a;
  else if (what === 'share') ui.share = +a;
  else if (what === 'assess') T.assess(sim, ui.project, ui.share);
  else if (what === 'grow') return { grow: true };
  else if (what === 'show') return { lot: +a };
  return {};
}
/** Changes when a new thing asks for the player, so the list can refresh in the middle of a month. */
export const askKey = (sim) => (sim.town ? [...T.openIncidents(sim), ...T.openChoices(sim)].map((x) => x.id).join() + openSnags(sim).map((l) => `s${l.id}`).join() : '');
