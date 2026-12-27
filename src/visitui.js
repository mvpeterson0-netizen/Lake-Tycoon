// A stop at one lot: the map comes in close and this card says who is there, what they think and what can be done. The clock waits.
// The rules are in household.js. Buttons carry data-town="call:lot:what" (or call:lot:gift-id) for callAct; data-visit is handled here.
import { game, money } from './plan.js';
import { lotName } from './economy.js';
import { monthLabel, mostSize, saleRate } from './sim.js';
import { satisfaction, moodParts, valueNow } from './mood.js';
import { jobMonths, monthIndex } from './simbase.js';
import { CALLS_PER_MONTH, FAVORS, GIFTS, OPEN_HOUSE, PLANS, SHADE_TREES, VISIT_WARM, VOW } from './constants.js';
import * as H from './household.js';
import { thing, cap } from './homeui.js';
import { icon } from './icons.js';

let page = null, hooks = { changed: () => {} }; // { id, back (to the report), said (what just happened), gifts (the list is open), speed }
const $ = (id) => document.getElementById(id);
const months = (n) => `${n} month${n === 1 ? '' : 's'}`;
const SIZE = ['Small', 'Medium', 'Large', 'Very large'];
const plus = (v) => `${v > 0 ? '+' : v < 0 ? '&minus;' : ''}${Math.abs(Math.round(v))}`;

/** What they say about living here: their strongest reason, true to the number behind it. */
const BAD = {
  rates: 'The water and power bill is too high.', road: 'The road out front is falling apart.', dam: 'We worry about that dam.', crowded: 'There are too many boats out there on a Saturday.', visitors: 'Too many people here who do not live here.',
  lakeWater: 'The water has turned murky.', incident: 'We are still waiting for a repair crew.', assess: 'That special charge hurt.', drained: 'We bought a lake house, and there is no lake.', water: 'We have no water.', power: 'We have no power.',
  overWater: 'The water pressure drops every evening.', overPower: 'The lights flicker every evening.', petition: 'You did not answer our petition.', choices: 'We did not like some of your decisions.', goodwill: 'You broke your word to us.', taste: 'We expected more from this place.', marina: 'The marina is loud.', restaurant: 'The restaurant keeps us up at night.',
};
const GOOD = {
  services: 'The kids use the beach and the trail all the time.', rates: 'The bills are fair.', lakeWater: 'You can see your feet in the water.', goodwill: 'It is good to see you again.', trees: 'We sit under those trees every evening.', choices: 'You have made good decisions for this lake.', taste: 'We like it here.', restaurant: 'It is nice to have a place to eat on the lake.', marina: 'The marina is handy.', dam: 'The dam looks well kept.',
};
function line(sim, l) {
  const list = moodParts(sim, l).filter((p) => (p.value < 0 ? BAD : GOOD)[p.key]).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)), bad = list.find((p) => p.value <= -VOW.from), p = bad || list[0];
  return p && Math.abs(p.value) >= 1 ? (p.value < 0 ? BAD : GOOD)[p.key] : 'No complaints.';
}
const fact = (k, v) => `<span>${k} <b>${v}</b></span>`;
/** One thing to do: what it is, what it costs and brings. `why`: the reason it cannot be done now. */
const job = (id, what, text, effect, why = '') => `<li><button data-town="call:${id}:${what}" ${why ? 'disabled' : ''}><b>${text}</b><small>${why || effect}</small></button></li>`;

function atHome(sim, l) {
  const f = l.home.fam, w = f.warm || 0, left = H.callsLeft(sim), busy = left ? '' : 'no house calls left this month', g = H.gripe(sim, l), rest = H.giftRest(sim, f), to = H.lotToShow(sim, l), quiet = H.speakRest(sim);
  const poor = (n) => (w < n ? `needs ${n} goodwill, they have ${Math.max(0, Math.floor(w))}` : '');
  let h = f.knows ? '' : job(l.id, 'talk', 'Sit down with them', `learn what they like, goodwill +${VISIT_WARM}`, busy);
  if (f.vow) h += `<li class="done"><b>You promised ${thing(f.vow.key)}</b><small>${months(Math.max(1, f.vow.due - monthIndex(sim)))} left, goodwill &minus;${-VOW.broken} if you do not</small></li>`;
  else if (g) h += job(l.id, 'vow', `Promise ${thing(g.key)}`, `goodwill +${VOW.warm} now, but &minus;${-VOW.broken} if it is not done in ${VOW.months} months`, busy);
  h += rest ? `<li class="done"><b>Bring a gift</b><small>again in ${months(rest)}</small></li>` : `<li><button data-visit="gifts" aria-expanded="${!!page.gifts}" ${busy ? 'disabled' : ''}><b>Bring a gift</b><small>${busy || `one a year${f.knows ? `, they like ${f.like}` : ', you do not know what they like yet'}`}</small></button>` +
    `${page.gifts && !busy ? `<div class="things">${Object.entries(GIFTS).map(([id, x]) => `<button class="ghost ${f.knows && x.likes === f.like ? 'fits' : ''}" data-town="call:${l.id}:${id}">${x.name}</button>`).join('')}</div>` : ''}</li>`;
  if (to) h += job(l.id, 'show', `Ask them to show ${lotName(to)} to buyers`, `+${Math.round((OPEN_HOUSE.interest - 1) * 100)}% buyers for ${OPEN_HOUSE.months} months, uses ${FAVORS.show.cost} goodwill`, busy || poor(FAVORS.show.cost));
  h += job(l.id, 'speak', 'Ask them to speak up for you', `every home +${FAVORS.speak.mood} mood, fading, uses ${FAVORS.speak.cost} goodwill`, busy || (quiet ? `somebody just did, again in ${months(quiet)}` : poor(FAVORS.speak.cost)));
  if (!l.extra?.trees) h += trees(sim, l);
  return { sub: `${H.KINDS[f.k].name}${f.since == null ? '' : `, here since ${monthLabel(f.since)}`}`, says: line(sim, l), facts: fact('Mood', Math.round(satisfaction(sim, l))) + fact('Goodwill', plus(w)) + fact('Home', money(valueNow(sim, l))) + (f.knows ? fact('Like', f.like) : ''), list: h };
}
const trees = (sim, l) => job(l.id, 'trees', `Plant shade trees, ${money(H.treesCost(l))}`, `${l.sold ? `mood +${SHADE_TREES.mood}, ` : `+${Math.round(SHADE_TREES.interest * 100)}% buyers, `}property worth ${money(SHADE_TREES.value)} more`, sim.cash < H.treesCost(l) ? 'not enough cash' : '');
const PLANNED = { bigger: 'You had them go one size bigger', keep: 'The crew is working around the old trees', hurry: 'A second crew is on it' };
function goingUp(sim, l) {
  const b = l.build, most = mostSize(sim, l), left = H.callsLeft(sim), busy = left ? '' : 'no house calls left this month', f = l.buyer;
  const can = (p, why) => (H.canPlan(sim, l, p, most) ? '' : busy || why), T = PLANS;
  let h = f && !f.knows ? job(l.id, 'talk', 'Sit down with them', `learn what they like, goodwill +${VISIT_WARM}`, busy) : '';
  h += b.plan ? `<li class="done"><b>${PLANNED[b.plan]}</b><small>plans change only once</small></li>` :
    job(l.id, 'bigger', 'Talk them into a bigger house', `${months(T.bigger.months)} later, mood &minus;${-T.bigger.liking} for good: the payment is a stretch`, can('bigger', 'no bigger house fits this lot or its permit')) +
    job(l.id, 'keep', 'Save the old trees', `${months(T.keep.months)} later, mood +${SHADE_TREES.mood} for good, worth ${money(SHADE_TREES.value)} more`, can('keep', 'the trees are staying already')) +
    job(l.id, 'hurry', `Pay a second crew, ${money(T.hurry.cost)}`, `${months(-T.hurry.months)} sooner, mood &minus;${-T.hurry.liking} for good: corners get cut`, can('hurry', sim.cash < T.hurry.cost ? 'not enough cash' : 'it is nearly done'));
  return { sub: f ? `${H.KINDS[f.k].name}, moving in when it is done` : '', says: `${SIZE[b.level - 1]} house, ${months(jobMonths(sim, b))} to go.`, plain: true, facts: fact('Paid', money(l.soldFor)) + (f?.knows ? fact('Like', f.like) : ''), list: h };
}
function buyerOnly(sim, l) {
  const f = l.buyer, busy = H.callsLeft(sim) ? '' : 'no house calls left this month';
  const wait = !l.deal ? 'They start building once water and power are there.' : l.deal.done ? 'They pay the rest at the end of the month.' : l.work > 0 ? `The crew needs ${months(l.work)} more to get the lot ready.` : 'They wait for you to get the lot ready.';
  return { sub: `${H.KINDS[f.k].name}, bought this lot`, says: wait, plain: true, facts: fact('Price', money(l.soldFor)) + (f.knows ? fact('Like', f.like) : ''), list: f.knows ? '' : job(l.id, 'talk', 'Sit down with them', `learn what they like, goodwill +${VISIT_WARM}`, busy) };
}
function empty(sim, l) {
  const sale = !l.sold && l.roadOk && !l.held, rest = H.openHouseRest(sim, l), on = H.openHouseOn(sim, l), out = (l.story || []).findLast((s) => s.k === 'out');
  const open = !sale ? '' : on ? `<li class="done"><b>Open house</b><small>${months(l.extra.open - monthIndex(sim))} left, +${Math.round((OPEN_HOUSE.interest - 1) * 100)}% buyers</small></li>` : job(l.id, 'open', `Hold an open house, ${money(OPEN_HOUSE.cost)}`, `+${Math.round((OPEN_HOUSE.interest - 1) * 100)}% buyers for ${OPEN_HOUSE.months} months`, rest ? `again in ${months(rest)}` : sim.cash < OPEN_HOUSE.cost ? 'not enough cash' : '');
  return { who: l.home ? 'Nobody lives here' : l.sold ? 'Sold' : 'For sale', sub: `${l.acres.toFixed(2)} acres`, plain: true, says: l.home ? `${out?.who ? `The ${H.plural(out.who)} left` : 'The last owners left'} ${out ? `in ${monthLabel(out.m)}` : ''}.` : sale ? `${Math.round(saleRate(sim, l) * 100)}% chance that it sells this month.` : 'Nothing going on here yet.',
    facts: l.home ? fact('Worth', money(valueNow(sim, l))) : fact('Asking', money(l.price)) + fact('Suggested', money(l.suggested)), list: open + (l.extra?.trees ? '' : trees(sim, l)) };
}
function draw() {
  const sim = game.sim, l = game.lots[page.id], f = H.familyOf(l), d = l.home?.occupied ? atHome(sim, l) : l.build ? goingUp(sim, l) : l.buyer ? buyerOnly(sim, l) : empty(sim, l), el = $('visit-page');
  const names = f ? `${H.firstNames(f).join(' and ')} ${f.n}` : d.who || 'The owners', list = el.querySelector('ul')?.scrollTop || 0;
  el.innerHTML = `<div class="vs-card" role="dialog" aria-label="Lot ${lotName(l)}" tabindex="-1"><header><b class="vs-lot">${lotName(l)}</b><div><b>${names}</b><small>${d.sub}</small></div><button class="ghost" data-visit="close" aria-label="Close">${icon('x', 17)}</button></header>` +
    `<p class="says">${page.said ? page.said : d.plain ? d.says : `&ldquo;${d.says}&rdquo;`}</p><div class="vs-facts">${d.facts}</div>` +
    `${d.list ? `<ul>${d.list}</ul>` : ''}<footer><span>${H.callsLeft(sim)} of ${CALLS_PER_MONTH} house calls left</span>${page.back ? '<button data-visit="close">Back to the report</button>' : ''}</footer></div>`;
  if (el.querySelector('ul')) el.querySelector('ul').scrollTop = list;
}

/** Everything the card's buttons do. */
export function callAct(sim, id, what) {
  const f = H.familyOf(sim.lots[id]), said = (t) => { if (page) page.said = t; };
  if (what === 'talk') { if (H.visit(sim, id)) said(`They like ${f.like}.`); }
  else if (what === 'vow') { const g = H.gripe(sim, sim.lots[id]); if (H.vow(sim, id)) said(`You promised ${thing(g.key)}. They will hold you to it.`); }
  else if (what === 'show') { const to = H.lotToShow(sim, sim.lots[id]); if (H.askFavor(sim, id, 'show')) said(`They will show ${lotName(to)} to buyers.`); }
  else if (what === 'speak') { if (H.askFavor(sim, id, 'speak')) said('They will put in a word for you with the neighbors.'); }
  else if (what === 'open') { if (H.openHouse(sim, id)) said('The sign is up.'); }
  else if (what === 'trees') { if (H.plantTrees(sim, id)) said('The trees are in.'); }
  else if (PLANS[what]) { if (H.changePlan(sim, id, what, mostSize(sim, sim.lots[id]))) said(cap(`${PLANNED[what]}.`)); }
  else if (GIFTS[what]) {
    const was = f.warm || 0, r = H.giveGift(sim, id, what);
    if (r) { said(`You brought ${GIFTS[what].short}. ${r.liked && GIFTS[what].likes ? 'They love it' : GIFTS[what].likes ? 'They say thanks, but it is not their thing' : 'They thank you'}: goodwill ${plus(f.warm - was)}.`); if (page) page.gifts = false; }
  }
}
export const visiting = () => !!page;
/** `back`: a report is waiting behind it. */
export function openVisit(id, back = false) {
  const speed = page ? page.speed : game.speed;
  page = { id, back: page ? page.back : back, speed };
  game.speed = 0;
  $('visit-page').classList.remove('hidden');
  draw();
  $('visit-page').querySelector('.vs-card').focus({ preventScroll: true });
}
export function closeVisit(resume = true) {
  if (!page) return;
  const { speed, back } = page;
  page = null;
  $('visit-page').classList.add('hidden');
  $('visit-page').innerHTML = '';
  if (resume && game.phase === 'sell' && !game.sim?.over) game.speed = speed;
  if (back) hooks.back();
  if (resume) hooks.changed();
}
export function refreshVisit() { if (page) draw(); }
export function initVisit(h) {
  hooks = { back: () => {}, ...h };
  $('visit-page').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-visit]');
    if (!b) return;
    if (b.dataset.visit === 'close') closeVisit();
    else { page.gifts = !page.gifts; draw(); }
  });
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeVisit(); });
}
