// The part of the lot card about the people: who they are, what they think, what the player can do for them, and the lot's own story.
// The rules are in household.js. Buttons carry data-town, handled by townAct in townui.js.
import { money, canPay } from './plan.js';
import { tap } from './explain.js';
import { GIFTS, CALLS_PER_MONTH, OPEN_HOUSE, SHADE_TREES } from './constants.js';
import { satisfaction, moodParts } from './mood.js';
import { monthLabel } from './sim.js';
import { MOOD_NAMES } from './townui.js';
import { KINDS, plural, callsLeft, canVisit, giftRest, familyOf, treesCost, openHouseOn, openHouseRest } from './household.js';

const row = (k, v, cls = '') => `<tr class="${cls}"><th>${k}</th><td>${v}</td></tr>`;
const months = (n) => `${n} month${n === 1 ? '' : 's'}`;
const btn = (act, text, off = false, ghost = false) => `<button data-town="${act}" class="${ghost ? 'ghost' : ''}" ${off ? 'disabled' : ''}>${text}</button>`;
const head = (text, right = '') => `<div class="ttl"><b>${text}</b><span>${right}</span></div>`;
export const callsText = (sim) => `${callsLeft(sim)} of ${CALLS_PER_MONTH} left this month`;

/** 'The Olsons', or '' when nobody has signed for the lot yet. */
export const whoIs = (l) => { const f = familyOf(l); return f ? `The ${plural(f.n)}` : ''; };
/** Rows about the household: who, since when, what they like. */
export function familyRows(sim, l) {
  const f = familyOf(l);
  if (!f) return '';
  if (!l.home) return row('Buyer', whoIs(l));
  return row('Home of', `${whoIs(l)}${f.since == null ? '' : `, since ${monthLabel(f.since)}`}`) + row('Household', KINDS[f.k].name.toLowerCase()) + row('Likes', f.knows ? f.like : 'stop by to find out');
}
/** Their mood, with the strongest reasons under it. */
export function moodRows(sim, l) {
  const list = moodParts(sim, l).filter((p) => Math.abs(p.value) >= 0.5).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)), v = Math.round(satisfaction(sim, l));
  const say = (p) => `${p.key === 'taste' ? (p.value > 0 ? 'Easy to please' : 'Hard to please') : MOOD_NAMES[p.key] || p.key} ${p.value > 0 ? '+' : '&minus;'}${Math.abs(Math.round(p.value))}`;
  return row('Mood', tap(`lotmood:${l.id}`, v), v < 50 ? 'bad' : '') + (list.length ? `<tr><td colspan="2" class="why-mood">${list.slice(0, 3).map(say).join(', ')}</td></tr>` : '');
}
/** Stop by, or bring something. */
export function callsHtml(sim, l) {
  const f = l.home?.occupied && l.home.fam;
  if (!f) return '';
  const rest = giftRest(sim, f), left = callsLeft(sim);
  let h = head('House call', callsText(sim));
  if (rest) return `${h}<p class="note">Next gift in ${months(rest)}.</p>${canVisit(sim, l) ? `<div class="actions">${btn(`visit:${l.id}`, 'Stop by, free')}</div>` : ''}`;
  h += `<div class="gifts">${f.knows ? '' : `<button data-town="visit:${l.id}" ${left ? '' : 'disabled'}><b>Stop by</b><small>free, learn what they like</small></button>`}${Object.entries(GIFTS).map(([id, g]) => {
    const fits = f.knows && g.likes === f.like;
    return `<button data-town="gift:${l.id}:${id}" class="ghost ${fits ? 'fits' : ''}" ${left && canPay(g.cost) ? '' : 'disabled'}><b>${g.name}</b><small>${money(g.cost)}${fits ? ', they love this' : ''}</small></button>`;
  }).join('')}</div>`;
  return h;
}
/** Shade trees for good, an open house for a lot that will not sell, and following the lot. */
export function lotCareButtons(sim, l) {
  if (!sim.town || !l.active || l.site) return '';
  const sale = !l.sold && l.roadOk && !l.held, rest = openHouseRest(sim, l);
  return (sale ? openHouseOn(sim, l) ? '' : btn(`openhouse:${l.id}`, rest ? `Open house again in ${rest} mo` : `Open house ${money(OPEN_HOUSE.cost)}`, !!rest || !canPay(OPEN_HOUSE.cost), true) : '') +
    (l.extra?.trees ? '' : btn(`trees:${l.id}`, `Shade trees ${money(treesCost(l))}`, !canPay(treesCost(l)), true)) +
    btn(`follow:${l.id}`, l.star ? '&#9733; Following' : '&#9734; Follow', false, true);
}
export const careRows = (sim, l) => (openHouseOn(sim, l) && !l.sold ? row('Open house', `+${Math.round((OPEN_HOUSE.interest - 1) * 100)}% buyers, ${months(l.extra.open - Math.floor(sim.day / 30))} left`) : '') + (l.extra?.trees ? row('Shade trees', `mood +${SHADE_TREES.mood}`) : '');

const family = (n) => (n ? `the ${plural(n)}` : 'the owners');
const LINES = {
  sold: (s) => `Sold to ${family(s.who)} for ${money(s.amt)}`, fell: (s) => `${cap(family(s.who))} did not go through with it`, in: (s) => `${cap(family(s.who))} moved in`,
  out: (s) => `${cap(family(s.who))} left${s.why ? `: ${(MOOD_NAMES[s.why] || s.why).toLowerCase()}` : ''}`, grew: () => 'Added on to the house', trees: () => 'You planted shade trees', back: () => 'You bought the lot back',
  gift: (s) => `You brought ${/s$|tackle/.test(GIFTS[s.gift].name) ? '' : 'a '}${GIFTS[s.gift].name.toLowerCase()}${s.liked ? ', they loved it' : ''}`, won: (s) => `Won the ${s.what.toLowerCase()}`,
};
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** What happened here, newest first. */
export function storyHtml(l) {
  const list = (l.story || []).filter((s) => LINES[s.k]);
  return list.length ? head('Story of this lot') + `<table class="kv story">${list.slice().reverse().map((s) => `<tr><th>${LINES[s.k](s)}</th><td>${monthLabel(s.m)}</td></tr>`).join('')}</table>` : '';
}
