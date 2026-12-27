// Panels and to-do lines for the rules in town.js and choices.js. Returns HTML; buttons carry data-town for site.js to pass to townAct.
import { game, money, fmt, canPay, growBlock, roadItem, applyPrices } from './plan.js';
import { tap } from './explain.js';
import * as K from './constants.js';
import * as T from './town.js';
import { complaints, moodSummary, acresPerBoat, damGrade, crowdMood, lakeUse, waterMood, mod, extraBoats, COMPLAINTS } from './mood.js';
import { effects } from './effects.js';
import { ruleLevel, ruleRest, RULE_IDS } from './rules.js';
import { occupied, townPrice } from './simbase.js';
import { marinaBoats, marinaUnlocked } from './marina.js';
import { restUnlocked } from './restaurant.js';
import { marinaGrantHead } from './marinaui.js';
import { lotName } from './economy.js';
import { lotLine, usualHtml, snagTitle } from './dealui.js';
import { startLotWork, startAllWork, answerSnag, setPermit, setFinish, openSnags } from './deals.js';
import { improveRoads, noSidewalks } from './widelots.js';
import { roadsHtml, keysOf } from './roadui.js';
import { follow } from './household.js';
import { callAct } from './visitui.js';
import { haggleAct } from './haggleui.js';

/** What the player has open or picked in these panels; not part of the game. */
export const ui = { choice: null, rule: null, loan: 50000, project: 'dam', share: 0.01 };
const row = (k, v, cls = '') => `<tr class="${cls}"><th>${k}</th><td>${v}</td></tr>`;
const table = (rows) => `<table class="kv">${rows}</table>`;
const head = (t, right = '') => `<div class="ttl"><b>${t}</b><span>${right}</span></div>`;
const btn = (act, text, { off = false, ghost = false, small = false } = {}) => `<button data-town="${act}" class="${ghost ? 'ghost' : ''}${small ? ' small' : ''}" ${off ? 'disabled' : ''}>${text}</button>`;
const signed = (v) => { const r = Math.round(v * 10) / 10; return `${r > 0 ? '+' : r < 0 ? '&minus;' : ''}${Math.abs(r)}`; };
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const chips = (act, list, on) => `<div class="chips">${list.map((c) => `<button class="chip ${c.id === on ? 'on' : ''}" data-town="${act}:${c.id}" ${c.off ? 'disabled' : ''}>${c.name}${c.sub ? `<small>${c.sub}</small>` : ''}</button>`).join('')}</div>`;

/** What is gained and what is given up, on a line each. */
const sides = (e) => `${e.gains.length ? `<small class="gain">${e.gains.join(', ')}</small>` : ''}${e.costs.length ? `<small class="loss">${e.costs.join(', ')}</small>` : ''}${e.odds ? `<small>${e.odds}</small>` : ''}`;

// ---------- to do ----------
function choiceCard(sim, id) {
  const all = T.openChoices(sim), c = all.find((x) => x.id === id);
  const open = (all.some((x) => x.id === ui.choice) ? ui.choice : all[0].id) === id;
  const left = plural(c.months, 'month');
  if (!open) return `<button class="req choice" data-town="ask:${id}"><b>${c.title}</b> <small>${left}</small></button>`;
  return `<div class="choice open">${head(c.title, left)}${c.why ? `<p class="note">${c.why}.</p>` : ''}${c.options.map((o, i) =>
    `<button class="opt" data-town="answer:${id}:${i}" ${o.can ? '' : 'disabled'}><b>${o.label}</b>${o.can ? sides(o) : `<small>not enough cash, needs ${money(-o.cash)}</small>`}</button>`).join('')}` +
    `<p class="note">No answer means: ${c.options.at(-1).label.toLowerCase()}.</p></div>`;
}
const line = (cls, text, sub, button, lot) => `<div class="offer ${cls}"><span${lot != null ? ` data-town="show:${lot}"` : ''}>${text}${sub ? `<small>${sub}</small>` : ''}</span>${button}</div>`;
/** A to-do line for the newer kinds, or null for plan.js to draw as before. */
export function townLine(sim, q) {
  const lot = lotLine(sim, q);
  if (lot) return lot;
  if (q.kind === 'choice') return choiceCard(sim, q.id);
  if (q.kind === 'incident') {
    const i = T.openIncidents(sim).find((x) => x.id === q.id), late = q.urgency >= 90;
    return line('urgent', `${K.INCIDENTS[i.type].name}, lot ${lotName(sim.lots[i.lot])}`, late ? 'homes nearby are unhappy' : '', btn(`crew:${q.id}`, `Send crew ${money(q.cost)}`, { off: sim.cash < q.cost }), q.lot);
  }
  if (q.kind === 'repave') {
    const worn = T.wornRoads(sim), cost = worn.reduce((a, w) => a + T.repaveCost(sim, w.key), 0);
    return line('', plural(worn.length, 'worn road piece'), '', btn('repave', `Fix ${money(cost)}`, { off: sim.cash < cost }), q.lot);
  }
  if (q.kind === 'dam') return line('urgent', `Dam rated ${damGrade(sim.town.dam.rating).name.toLowerCase()}`, 'repair ordered', btn('order', `Repair ${money(q.cost)}`, { off: sim.cash < q.cost }));
  if (q.kind === 'petition') {
    const months = Math.max(1, sim.town.petitions.find((p) => p.id === q.id).due - Math.floor(sim.day / 30) + 1);
    return line('urgent', `Petition: ${COMPLAINTS[q.cause].toLowerCase()}`, `${plural(months, 'month')} to fix it`, btn(`tab:${{ road: 'Dam', dust: 'Dam', dam: 'Dam' }[q.cause] || 'Utilities'}`, 'Open', { ghost: true }));
  }
  if (q.kind === 'bankrupt' && T.bankHelp(sim)) return line('urgent', `Out of cash, ${plural(K.BANKRUPT_MONTHS - sim.negMonths, 'month')} left`, `the bank lends ${money(T.bankHelp(sim).amount)}, no payments for a year`, btn('bank', 'Take it'));
  if (q.kind === 'bankrupt') return line('urgent', `Out of cash, ${plural(K.BANKRUPT_MONTHS - sim.negMonths, 'month')} left`, 'borrow, charge, raise rates or cut lot prices', btn('tab:Money', 'Open'));
  return null;
}

// ---------- town ----------
export const MOOD_NAMES = { ...COMPLAINTS, rates: 'Rates', taste: 'Easy or hard to please', assess: 'Special charge', dam: 'Dam rating', drained: 'Lake drained', services: 'Beach, ramp, trail, dock', road: 'Road wear', dust: 'Gravel dust', surface: 'Road surface', petition: 'Petitions', side: 'Your decisions', rules: 'Lake rules', crowded: 'Boats', lakeWater: 'Water quality', choices: 'Decisions everyone felt', marina: 'Marina', restaurant: 'Restaurant', incident: 'Repairs waiting', goodwill: 'How they feel about you', trees: 'Shade trees' };
const wishBtn = (w) => (w.open.rule ? btn(`rule:${w.open.rule}`, K.LAKE_RULES[w.open.rule].name, { small: true, ghost: true }) : w.open.service ? btn(`place:${w.open.service}`, `Build ${money(K.SERVICES[w.open.service].cost)}`, { small: true, off: !canPay(K.SERVICES[w.open.service].cost) }) : btn(`tab:${w.open.tab}`, 'Open', { small: true, ghost: true }));
/** Who lives here and what they want, what they ask for now, and the lake rules that settle it. */
function sidesHtml(sim) {
  const n = occupied(sim).length, w = T.wishes(sim);
  let h = head('Who lives here', 'homes, mood') + '<table class="grid sides"><tbody>' + T.sideMoods(sim).map((x) => `<tr><td class="l"><b>${K.SIDES[x.id].name}</b> <small>${K.SIDES[x.id].wants}</small></td><td>${x.homes}</td><td class="${x.mood != null && x.mood < K.LEAVE_SAT + 5 ? 'neg' : ''}">${x.mood == null ? '' : tap(`side:${x.id}`, Math.round(x.mood))}</td></tr>`).join('') + '</tbody></table>';
  if (w.length) h += head('What they ask for') + w.map((x) => `<div class="wish"><span>${x.text}<small>${plural(x.homes, 'home')} for${x.against ? `, ${x.against} against` : ''}</small></span>${wishBtn(x)}</div>`).join('');
  h += head('Lake rules');
  for (const r of RULE_IDS) {
    const at = sim.town.rules[r], rest = ruleRest(sim, r), open = ui.rule === r;
    h += `<button class="rule ${open ? 'on' : ''}" data-town="rule:${r}"><span>${K.LAKE_RULES[r].name}</span><b>${ruleLevel(r, at).name}</b></button>`;
    if (!open) continue;
    if (rest) h += `<p class="note">Changed lately. You can change it again in ${plural(rest, 'month')}.</p>`;
    for (const l of K.LAKE_RULES[r].levels) {
      const on = l.id === at, p = on ? null : T.rulePreview(sim, r, l.id), e = on ? null : effects({ rule: [r, l.id, at] }, [], n);
      if (p?.leaving) e.costs.push(`${plural(p.leaving, 'home')} may leave`);
      h += `<button class="opt ${on ? 'on' : ''}" data-town="setrule:${r}:${l.id}" ${on || rest ? 'disabled' : ''}><b>${l.name}</b>${on ? '<small>now</small>' : sides(e)}</button>`;
    }
  }
  return h;
}
export function townPane() {
  const sim = game.sim, t = sim.town, occ = occupied(sim).length;
  const r = T.rank(sim), near = T.nearLeaving(sim), later = (name, at, open) => (open ? '' : row(`${name} from`, `${fmt(at)} people`));
  let h = table(row('Community size', r.name.toLowerCase()) + (r.next ? row('Next size', `${r.next.name.toLowerCase()}, ${r.next.pop} people`) : '') +
    later('Restaurant', K.RESTAURANT.opens, restUnlocked(sim)) + later('Marina', K.MARINA.opens, marinaUnlocked(sim)) +
    row('Town size adds to lot prices', `+${Math.round((townPrice(sim) - 1) * 100)}%`) + (near ? row('Close to leaving', plural(near, 'home'), 'bad') : ''));
  if (occ) h += sidesHtml(sim);
  if (occ) {
    const sum = moodSummary(sim).filter((p) => Math.abs(p.value) >= 0.05);
    const total = 75 + sum.reduce((a, p) => a + p.value, 0);
    h += head('Mood, out of 100') + table(row('Everyone starts at', 75) + sum.map((p) => row(MOOD_NAMES[p.key] || p.key, signed(p.value), p.value <= -5 ? 'bad' : '')).join('') + row('Average mood', Math.round(Math.max(0, Math.min(100, total))), 'total'));
    const top = complaints(sim).slice(0, 3);
    if (top.length) h += head('Complaints', 'homes') + table(top.map((c) => row(c.text, `${c.homes} of ${occ}`)).join(''));
  }
  h += usualHtml(sim) + head('Build for residents') + '<table class="grid"><tbody>' + Object.entries(K.SERVICES).map(([id, s]) =>
    `<tr><td class="l">${s.name}</td><td class="wrap">${Object.entries(s.sides).map(([k, v]) => `${K.SIDES[k].name} ${signed(v)}`).join(', ')}${s.traffic ? ', more boats' : ''}</td><td>${money(s.upkeep)}/mo</td><td>${t.services[id] ? 'Built' : btn(`place:${id}`, money(s.cost), { small: true, off: !canPay(s.cost) })}</td></tr>`).join('') + '</tbody></table>';
  return h;
}

// ---------- dam, lake and roads ----------
export const failCost = (sim) => sim.town.dam.cost * K.DAM_FAILURE_SHARE * Math.max(0, 1 - mod(sim, 'damCover'));
export function damPane() {
  const sim = game.sim, t = sim.town, d = t.dam, g = damGrade(d.rating);
  let h = '';
  if (d.drainLeft > 0) h += `<p class="note bad">Dam failed. The lake is empty for ${plural(d.drainLeft, 'more month')} and no lots sell.</p>`;
  h += table(row('Rating', `${d.rating}, ${g.name.toLowerCase()}`, g.mood < 0 ? 'bad' : '') + row('Chance of failure a year', `${(g.fail * 100).toFixed(1)}%`) +
    row(mod(sim, 'damCover') ? 'A failure would cost, insured' : 'A failure would cost', tap('damfail', money(failCost(sim)))));
  h += head('Upkeep a year') + chips('upkeep', Object.entries(K.DAM_UPKEEP).map(([id, u]) => ({ id, name: `${u.name} ${money(d.cost * u.share)}`, sub: u.rating ? `rating ${signed(u.rating)}` : 'holds rating' })), d.upkeep);
  if (d.order) h += `<div class="actions">${btn('order', `Repair the dam ${money(d.order.cost)}`, { off: sim.cash < d.order.cost })}</div>`;
  if (t.acres) {
    const a = acresPerBoat(sim), mw = waterMood(t.water), mb = crowdMood(a), full = lakeUse(t.acres, sim.lots.filter((l) => l.active), extraBoats(sim), marinaBoats(sim)), extra = Math.round(extraBoats(sim) * 100);
    h += head('Lake', 'mood') + table(row(`Water quality ${Math.round(t.water)}`, signed(mw), mw <= -3 ? 'bad' : '') +
      (d.drainLeft > 0 ? '' : row(Number.isFinite(a) ? `Boats, ${fmt(a, 1)} acres each` : 'No boats yet', signed(mb), mb < 0 ? 'bad' : '') +
        (extra ? row('Boats from your answers', `${signed(extra)}%`) : '') +
        row(`When full, ${fmt(full.acres, 1)} acres each`, signed(full.mood), full.crowd ? 'bad' : '')));
  }
  const why = growBlock(), e = T.expanding(sim);
  h += head('Bigger lake') + (e ? table(row('New dam holds back', `${fmt(e.acres)} ac`) + row('Full in', plural(e.fillLeft, 'month'))) : `<div class="actions">${btn('grow', 'Plan a dam downstream', { off: !!why })}</div>`);
  h += roadsHtml();
  return h;
}

// ---------- loans, special charges, grants ----------
const loanChoices = (room) => {
  const full = Math.floor(room / 1000) * 1000;
  return [...[25000, 50000, 100000, 250000].filter((v) => v < full), ...(full >= K.LOAN_MIN ? [full] : [])];
};
export function moneyPane() {
  const sim = game.sim, t = sim.town, room = T.loanRoom(sim), debt = T.debt(sim);
  let h = head('Loans', `${Math.round(K.LOAN_RATE * 1000) / 10}%, ${K.LOAN_MONTHS / 12} years`);
  h += table(row('Owed', debt ? tap('debt', money(debt)) : money(0)) + row('Can still borrow', tap('room', money(room))));
  const amounts = loanChoices(room);
  if (amounts.length) {
    if (!amounts.includes(ui.loan)) ui.loan = amounts.find((v) => v >= ui.loan) || amounts.at(-1);
    const terms = T.loanTerms(ui.loan), run = sim.report ? sim.report.operating ?? null : null;
    h += chips('loan', amounts.map((v, i) => ({ id: v, name: money(v), sub: i === amounts.length - 1 ? 'most' : '' })), ui.loan);
    h += table(row('Payment a month', tap('payment', money(terms.payment))) + row('Interest in all', tap('interest', money(terms.interest))) +
      (run == null ? '' : row('Running profit, now and after', `${money(run)}, ${money(run - terms.payment)}`, run - terms.payment < 0 ? 'bad' : '')));
    h += `<div class="actions">${btn(`borrow:${ui.loan}`, `Borrow ${money(ui.loan)}`)}</div>`;
  }
  if (t.loans.length) h += `<p class="note">${Math.round(K.LOAN_FROM_SALES * 100)}% of every lot closing pays loans down.</p>` + '<table class="grid"><tbody>' + t.loans.map((l) => `<tr><td class="l">Loan ${money(l.amount)}</td><td>${l.rest > 0 ? `no payments, ${l.rest} mo` : `${money(l.payment)}/mo`}</td><td>${btn(`payoff:${l.id}`, `Pay off ${money(l.balance)}`, { small: true, ghost: true, off: !canPay(l.balance) })}</td></tr>`).join('') + '</tbody></table>';

  h += head('Special charge', 'on every home');
  const projects = T.assessProjects(sim), p = T.assessPreview(sim, ui.project, ui.share);
  if (!p) h += '<p class="note">Needs people living here first.</p>';
  else {
    h += chips('project', projects.map((x) => ({ id: x.id, name: x.name, sub: x.needed ? 'needed' : '' })), ui.project);
    h += chips('share', [0.005, 0.01, 0.015, 0.02].map((v) => ({ id: v, name: `${v * 100}%` })), ui.share);
    h += table(row('Raises', tap('assess', money(p.raised))) + row('Mood', signed(p.mood), 'bad') + (p.repeat ? row('Second charge within 2 years', '1.5x mood') : '') +
      row('People likely to leave', p.leaving || 'None', p.leaving ? 'bad' : ''));
    h += `<div class="actions">${btn('assess', `Charge ${money(p.raised)}`)}</div>`;
  }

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
  if (what === 'ask') ui.choice = +a;
  else if (what === 'answer') { if (T.choose(sim, +a, +b)) ui.choice = null; }
  else if (what === 'rule') ui.rule = ui.rule === a ? null : a;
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
  else if (what === 'tab') return { tab: a };
  else if (what === 'show') return { lot: +a };
  return {};
}
/** Changes when a new thing asks for the player, so the list can refresh in the middle of a month. */
export const askKey = (sim) => (sim.town ? [...T.openIncidents(sim), ...T.openChoices(sim)].map((x) => x.id).join() + openSnags(sim).map((l) => `s${l.id}`).join() : '');
