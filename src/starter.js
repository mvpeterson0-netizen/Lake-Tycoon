// The grant a game starts with, and what the state wants for it. No screen code; the grants themselves are in constants.js (STARTER_GRANTS).
// The first grant's money is never paid back. A bigger grant holds more than that, and the extra is split over its goals: a goal met in
// time makes its share the player's for good, a goal missed turns it into a loan from the state for STATE_PAYBACK times as much.
// State, plain data that is saved with the game: sim.town.starter = { id, met: { goal: month }, missed: { goal: month } }.
// A save from before there was a choice has none, and plays as the first grant.
import { STARTER_GRANTS, STATE_PAYBACK, SERVICES } from './constants.js';
import { monthIndex, population } from './simbase.js';
import { slipsOpen } from './marina.js';

export const grantById = (id) => STARTER_GRANTS.find((g) => g.id === id) || STARTER_GRANTS[0];
/** The part of a grant that hangs on its goals, and what is owed if every one is missed. */
export const atRisk = (g) => g.goals.reduce((a, q) => a + q.share, 0);
export const mostOwed = (g) => atRisk(g) * STATE_PAYBACK;
export const newStarter = (id) => ({ id: grantById(id).id, met: {}, missed: {} });

const places = (q) => q.places.map((id) => SERVICES[id].name.toLowerCase());
const listed = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
/** A goal in a few words, without its deadline. */
export function goalText(q) {
  switch (q.kind) {
    case 'acres': return `A lake of ${q.n} acres`;
    case 'people': return `${q.n.toLocaleString('en-US')} people`;
    case 'places': { const t = listed(places(q)); return `${t[0].toUpperCase()}${t.slice(1)} built`; }
    case 'profit': return 'A full year in profit';
    case 'restaurant': return 'Restaurant open';
    case 'marina': return `Marina with ${q.n} slips`;
    default: return q.kind;
  }
}
/** How far along a goal is today: { done, progress 0..1, now }. `now` is where it stands, in words. */
export function goalNow(sim, q) {
  const t = sim.town, count = (v, n, unit) => ({ done: v >= n, progress: Math.min(1, v / n), now: `${Math.floor(v)} ${unit}` });
  const open = (b, what) => ({ done: !!b?.open, progress: b?.open ? 1 : b ? 0.5 : 0, now: b?.open ? 'open' : b ? 'being built' : `no ${what} yet` });
  switch (q.kind) {
    case 'acres': return count(t.acres, q.n, 'acres');
    case 'people': return count(population(sim), q.n, 'people');
    case 'places': { const n = q.places.filter((id) => t.services[id]).length; return { done: n === q.places.length, progress: n / q.places.length, now: `${n} of ${q.places.length} built` }; }
    case 'profit': {
      const year = t.profits.slice(-12), sum = year.reduce((a, v) => a + v, 0);
      return { done: year.length >= 12 && sum > 0, progress: year.length >= 12 && sum > 0 ? 1 : 0, now: year.length ? `${sum < 0 ? 'losing money' : 'making money'}, last ${year.length} months` : 'not started' };
    }
    case 'restaurant': return open(t.rest?.done ? t.rest : t.rest && { open: false }, 'restaurant');
    case 'marina': return t.marina ? count(slipsOpen(t.marina), q.n, 'slips open') : { done: false, progress: 0, now: 'no marina yet' };
    default: return { done: false, progress: 0, now: '' };
  }
}
/** The goals of this game's grant: [{ id, text, amount, owed (if missed), state: 'open' | 'met' | 'missed', left (months), year, progress, now }]. */
export function starterGoals(sim) {
  const s = sim.town?.starter;
  if (!s) return [];
  const g = grantById(s.id), m = monthIndex(sim);
  return g.goals.map((q) => {
    const state = s.met[q.id] != null ? 'met' : s.missed[q.id] != null ? 'missed' : 'open';
    return { id: q.id, kind: q.kind, text: goalText(q), amount: q.share, owed: q.share * STATE_PAYBACK, state, year: q.year, left: Math.max(0, q.year * 12 - m), ...goalNow(sim, q) };
  });
}
/** Month end `m`: goals reached are safe from then on, goals past their date are lost. `lend(amount)` books the state's loan. */
export function stepStarter(sim, m, { tell, lend }) {
  const s = sim.town.starter;
  if (!s) return;
  for (const q of grantById(s.id).goals) {
    if (s.met[q.id] != null || s.missed[q.id] != null) continue;
    if (goalNow(sim, q).done) { s.met[q.id] = m; tell(sim, 'goalMet', { goal: goalText(q), amount: q.share }); }
    else if (m + 1 >= q.year * 12) { s.missed[q.id] = m; lend(q.share * STATE_PAYBACK); tell(sim, 'goalMissed', { goal: goalText(q), amount: q.share * STATE_PAYBACK }); }
  }
}
