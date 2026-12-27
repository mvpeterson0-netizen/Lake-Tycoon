// The part of the lot card about the people: who they are, what they think, what the player can do for them, and the lot's own story.
// The rules are in household.js. Buttons carry data-town, handled by townAct in townui.js.
import { money } from './plan.js';
import { tap } from './explain.js';
import { GIFTS, CALLS_PER_MONTH, OPEN_HOUSE, SHADE_TREES } from './constants.js';
import { satisfaction, moodParts } from './mood.js';
import { monthLabel } from './sim.js';
import { lotName } from './economy.js';
import { game } from './plan.js';
import { MOOD_NAMES } from './townui.js';
import { KINDS, plural, callsLeft, familyOf, openHouseOn } from './household.js';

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
  if (!l.home) return row('Buyer', whoIs(l)) + (f.knows ? row('Likes', f.like) : '');
  return row('Home of', `${whoIs(l)}${f.since == null ? '' : `, since ${monthLabel(f.since)}`}`) + row('Household', KINDS[f.k].name.toLowerCase()) + row('Likes', f.knows ? f.like : 'visit to find out');
}
/** Their mood, with the strongest reasons under it. */
export function moodRows(sim, l) {
  const list = moodParts(sim, l).filter((p) => Math.abs(p.value) >= 0.5).sort((a, b) => Math.abs(b.value) - Math.abs(a.value)), v = Math.round(satisfaction(sim, l));
  const say = (p) => `${p.key === 'taste' ? (p.value > 0 ? 'Easy to please' : 'Hard to please') : MOOD_NAMES[p.key] || p.key} ${p.value > 0 ? '+' : '&minus;'}${Math.abs(Math.round(p.value))}`;
  return row('Mood', tap(`lotmood:${l.id}`, v), v < 50 ? 'bad' : '') + (list.length ? `<tr><td colspan="2" class="why-mood">${list.slice(0, 3).map(say).join(', ')}</td></tr>` : '');
}
/** Follow the lot. What else can be done there is on the visit card (visitui.js). */
export function lotCareButtons(sim, l) {
  if (!sim.town || !l.active || l.site) return '';
  return btn(`follow:${l.id}`, l.star ? '&#9733; Following' : '&#9734; Follow', false, true);
}
export const careRows = (sim, l) => (openHouseOn(sim, l) && !l.sold ? row('Open house', `+${Math.round((OPEN_HOUSE.interest - 1) * 100)}% buyers, ${months(l.extra.open - Math.floor(sim.day / 30))} left`) : '') + (l.extra?.trees ? row('Shade trees', `mood +${SHADE_TREES.mood}`) : '');

const family = (n) => (n ? `the ${plural(n)}` : 'the owners');
const VOWS = { rates: 'lower rates', road: 'a new road surface', dam: 'dam repairs', crowded: 'fewer boats', visitors: 'fewer visitors', lakeWater: 'cleaner water', incident: 'a repair crew', assess: 'no more special charges', drained: 'a full lake', water: 'water', power: 'power', overWater: 'more water', overPower: 'more power' };
/** What fixing a complaint is called: 'lower rates'. */
export const thing = (key) => VOWS[key] || key;
const LINES = {
  sold: (s) => `Sold to ${family(s.who)} for ${money(s.amt)}`, fell: (s) => `${cap(family(s.who))} did not go through with it`, in: (s) => `${cap(family(s.who))} moved in`,
  out: (s) => `${cap(family(s.who))} left${s.why ? `: ${(MOOD_NAMES[s.why] || s.why).toLowerCase()}` : ''}`, grew: () => 'Added on to the house', trees: () => 'You planted shade trees', back: () => 'You bought the lot back',
  gift: (s) => `You brought ${GIFTS[s.gift]?.short || 'a gift'}${s.liked ? ', they loved it' : ''}`, vow: (s) => `You promised: ${thing(s.key)}`, vowKept: (s) => `You kept your word: ${thing(s.key)}`, vowBroken: (s) => `You broke your word: ${thing(s.key)}`,
  show: (s) => `They showed ${lotName(game.lots[s.lot])} to buyers`, speak: () => 'They spoke up for you', 'plan-bigger': () => 'Plans changed: one size bigger', 'plan-keep': () => 'Plans changed: the old trees stay', 'plan-hurry': () => 'Second crew hired to finish sooner', won: (s) => `Won the ${s.what.toLowerCase()}`,
};
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
/** What happened here, newest first. */
export function storyHtml(l) {
  const list = (l.story || []).filter((s) => LINES[s.k]);
  return list.length ? head('Story of this lot') + `<table class="kv story">${list.slice().reverse().map((s) => `<tr><th>${LINES[s.k](s)}</th><td>${monthLabel(s.m)}</td></tr>`).join('')}</table>` : '';
}
