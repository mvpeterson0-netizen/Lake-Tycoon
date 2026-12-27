// How the events on the lake turned out: who caught what, how many came. Read by the monthly report. No screen code.
// An event is one of the answers in shows.js. Its result comes in the month it ends, or with the news about it if that is earlier.
// Fish are bigger on a lake that has been looked after for fishing (the hidden score in story.js), so the player's answers show here.
import { WINNER_WARM, WARM_MAX } from './constants.js';
import { DAYS_PER_MONTH, clamp, occupied, population, tell } from './simbase.js';
import { SHOWS } from './shows.js';
import { chance, newFamily, remember } from './household.js';

const SCENES = ['tournament', 'festival', 'party', 'boatshow'];
/** Which showing of it ended in the month that just ended, or -1. */
function endedNow(sim, s, d) {
  const from = sim.day - DAYS_PER_MONTH, every = d.every ? d.every * DAYS_PER_MONTH : Infinity;
  for (let i = 0, a = s.from; a < s.until && a < sim.day; i++, a += every) if (a + d.days > from && a + d.days <= sim.day) return i;
  return -1;
}
const guest = (sim) => ({ n: newFamily(sim).n, lot: null });
const resident = (sim, hs, used) => {
  const free = hs.filter((l) => l.home.fam && !used.has(l.id));
  if (!free.length) return null;
  const l = free[Math.floor(chance(sim) * free.length)];
  used.add(l.id);
  return { n: l.home.fam.n, lot: l.id };
};
function winners(sim, own) {
  const hs = occupied(sim), used = new Set(), out = [];
  for (let i = 0; i < 3; i++) { const r = own || chance(sim) < 0.45 ? resident(sim, hs, used) : null; if (r || !own) out.push(r || guest(sim)); }
  return out;
}
function honour(sim, w, title) {
  const l = w?.lot != null && sim.lots[w.lot];
  if (!l) return;
  l.home.fam.warm = Math.min(WARM_MAX, (l.home.fam.warm || 0) + WINNER_WARM);
  remember(sim, l, 'won', { what: title });
}
function resultOf(sim, s, d) {
  const t = sim.town, own = /resident|kid|club/i.test(d.name) || d.ashore, kids = /kid/i.test(d.name), pop = population(sim), out = { name: d.name, scene: d.scene };
  if (d.scene === 'tournament') {
    const base = kids ? 0.35 + 0.02 * t.story.fish : 3.4 + 0.24 * t.story.fish, span = kids ? 0.5 : 1.9;
    const lb = [0, 1, 2].map(() => Math.round(clamp(base + (chance(sim) ** 1.5) * span, kids ? 0.2 : 1.2, 9) * 10) / 10).sort((a, b) => b - a);
    out.places = winners(sim, own).map((w, i) => ({ ...w, lb: lb[i] }));
    out.fish = kids ? 'bluegill' : 'largemouth bass';
    if (!out.places.length) return null;
    honour(sim, out.places[0], d.name);
    if (!kids && lb[0] > (t.record?.lb || 0)) { out.record = t.record ? 'broken' : 'first'; t.record = { lb: lb[0], n: out.places[0].n, lot: out.places[0].lot, m: Math.round(sim.day / DAYS_PER_MONTH) - 1 }; }
  } else {
    const outside = d.scene === 'party' ? 0 : 160 * (d.size || 0.6) * Math.max(0.3, 1 + t.story.buzz / 10);
    out.came = Math.round(pop * (0.45 + 0.35 * chance(sim)) + outside * (0.8 + 0.4 * chance(sim)));
    if (d.scene === 'boatshow') { out.places = winners(sim, false).slice(0, 1); honour(sim, out.places[0], d.name); }
    if (!out.came) return null;
  }
  return out;
}
export function stepResults(sim) {
  const t = sim.town;
  for (const s of t.shows) {
    const d = SHOWS[s.type]?.[s.opt];
    if (!d || !SCENES.includes(d.scene)) continue;
    const news = (sim.news || []).find((e) => e.type === 'gamble' && e.kind === s.type), turn = d.every ? endedNow(sim, s, d) : news || endedNow(sim, s, d) === 0 ? 0 : -1;
    if (turn < 0 || turn <= (s.told ?? -1)) continue;
    s.told = turn;
    if (d.every === 1 && turn) continue; // the first of a monthly series is news, the rest are not
    const r = resultOf(sim, s, d);
    if (r) tell(sim, 'result', { ...r, ...(news ? { say: news.say, cash: news.cash } : {}) });
  }
}
