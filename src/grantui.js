// Picking the grant a game starts with, and the lists of what the state wants for it. The rules are in starter.js.
import { STARTER_GRANTS, STATE_PAYBACK, LOAN_MONTHS, RESIDENTS } from './constants.js';
import { grantById, goalText, starterGoals, atRisk, mostOwed } from './starter.js';
import { loanTerms } from './town.js';
import { summarise } from './gradecalc.js';
import { game, money, fmt, row } from './plan.js';

let box = null; // made the first time the list opens
let on = null; // while open: { id, grade, lake, go, done }
/** Grant sizes read better without the cents: $2M, $3.5M. */
export const size = (v) => `$${v / 1e6}M`;
const roughly = (v) => fmt(v < 20 ? Math.round(v) : Math.round(v / 5) * 5);
const FIRST_HOME = RESIDENTS.reduce((a, v) => a + v, 0) / RESIDENTS.length;

/** The biggest lake a grant pays for at the graded spot, or null when it buys none. */
export const buysHere = (grade, g) => (grade?.rows?.length ? summarise(grade.rows, g.amount).afford : null);

function goalRows(g, acres) {
  return g.goals.map((q) => {
    const small = q.kind === 'acres' && acres != null && acres < q.n * 0.97;
    const extra = q.kind === 'people' ? `about ${roughly(q.n / FIRST_HOME)} homes` : small ? on?.lake || !on ? `your lake: ${fmt(Math.round(acres))} acres` : `this grant buys about ${roughly(acres)} here` : '';
    return `<tr class="${small ? 'bad' : ''}"><th>${goalText(q)}${extra ? `<small>${extra}</small>` : ''}</th><td>year ${q.year}</td><td>${money(q.share)}</td></tr>`;
  }).join('');
}
function card(g) {
  const picked = g.id === on.id, a = on.lake ? null : buysHere(on.grade, g);
  const spot = a ? `Buys about ${roughly(a.acres)} acres, ${roughly(a.lots)} lots here` : on.grade?.rows?.length && !on.lake ? 'Too small for a lake here' : '';
  const owe = mostOwed(g);
  const body = !picked ? '' : g.goals.length
    ? `<table class="g-goals"><thead><tr><th>The state wants</th><td>by end of</td><td>worth</td></tr></thead><tbody>${goalRows(g, on.lake ? on.lake.acres : a?.acres)}</tbody></table><p class="note">Miss them all and you owe ${money(owe)}, ${money(loanTerms(owe).payment)} a month for ${LOAN_MONTHS / 12} years.</p>`
    : '<p class="note">No goals, and never paid back.</p>';
  return `<div class="g-card ${picked ? 'on' : ''}"><button class="g-pick" role="radio" aria-checked="${picked}" data-grant="${g.id}"><span><b>${g.name}</b><small class="${spot.startsWith('Too') ? 'bad' : ''}">${spot || (g.goals.length ? `${g.goals.length} goals, ${money(atRisk(g))} at stake` : 'No goals')}</small></span><b class="g-size">${size(g.amount)}</b></button>${body}</div>`;
}
function makeBox() {
  box = document.createElement('div');
  box.className = 'grants';
  document.body.append(box);
  box.addEventListener('click', (ev) => {
    const g = ev.target.closest('[data-grant]'), act = ev.target.closest('[data-grants]')?.dataset.grants;
    if (g) { on.id = g.dataset.grant; show(); box.querySelector('[aria-checked=true]').focus({ preventScroll: true }); return; }
    if (act === 'close' || ev.target === box) closeGrants();
    if (act === 'go') { const { id, done } = on; closeGrants(); done(id); }
  });
  addEventListener('keydown', (ev) => { if (on && ev.key === 'Escape') closeGrants(); });
}
function show() {
  if (!box) makeBox();
  const g = grantById(on.id);
  box.innerHTML = `<div class="g-sheet" role="dialog" aria-modal="true" aria-label="Pick your starting grant"><div class="ttl"><b>Pick your starting grant</b><button class="ghost small" data-grants="close">Cancel</button></div>` +
    `<div class="g-list" role="radiogroup">${STARTER_GRANTS.map(card).join('')}</div>` +
    `<div class="g-foot"><p class="note">Meet a goal in time and its money is yours. Miss it and you owe it back, plus ${Math.round((STATE_PAYBACK - 1) * 100)}%.</p><button data-grants="go">${on.go} ${size(g.amount)}</button></div></div>`;
  box.hidden = false;
}
/** Ask which grant to take. `grade`: the tapped spot's quick grade; `lake`: the lake already planned, when the grant is changed later; `go`: words on the button. */
export function askGrant({ grade = null, lake = null, go }, done) {
  on = { id: game.grantId, grade, lake, go, done };
  show();
  box.querySelector('[aria-checked=true]').focus({ preventScroll: true });
}
/** The spot's grade came in while the list was open. */
export function gradeCame(grade) { if (on && !on.lake) { on.grade = grade; show(); } }
export function closeGrants() { on = null; if (box) box.hidden = true; }
// ---------- lists in the panels ----------
/** While planning: the goals next to what the plan makes. */
export function planGoals(lake) {
  const g = grantById(game.grantId);
  if (!g.goals.length) return '';
  return `<div class="ttl"><b>${g.name}</b><span>worth</span></div><table class="g-goals"><tbody>${goalRows(g, lake?.acres)}</tbody></table>`;
}
const STATE = { met: 'Met', missed: 'Missed' };
/** In the Money panel: where each goal stands. */
export function goalsTable(sim) {
  const list = starterGoals(sim);
  if (!list.length) return '';
  const g = grantById(sim.town.starter.id), time = (q) => (q.left >= 24 ? `${Math.floor(q.left / 12)} years left` : `${q.left} month${q.left === 1 ? '' : 's'} left`);
  return `<div class="ttl"><b>${g.name}</b><span>${size(g.amount)}</span></div><table class="g-goals"><tbody>${list.map((q) =>
    `<tr class="${q.state === 'missed' ? 'bad' : ''}"><th>${q.text}<small>${q.state === 'open' ? `${q.now}, ${time(q)}` : q.state === 'met' ? `${money(q.amount)} is yours` : `${money(q.owed)} owed to the state`}</small>${q.state === 'open' ? `<i class="g-bar"><i style="width:${Math.round(q.progress * 100)}%"></i></i>` : ''}</th><td>year ${q.year}</td><td class="${q.state}">${STATE[q.state] || money(q.amount)}</td></tr>`).join('')}</tbody></table>`;
}
/** The grant's line in a budget, with a way to change it before the land is bought. */
export const grantRow = () => row('Grant', `<button class="ghost small" data-fix="grant">Change</button> ${money(game.grant)}`);
