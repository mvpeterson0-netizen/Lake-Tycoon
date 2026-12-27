// What goes in the monthly report and the year's report, as plain data. No screen code: reportui.js writes it out.
// Every month in sim.history has the totals; the last 12 also have `news` (what happened, from tell() in simbase.js) and `log` (each payment).
// `sim.town.years` keeps a few lines a year that cannot be worked out again later.
import { occupied } from './simbase.js';
import { acresPerBoat, meanSatisfaction, moodSummary, satisfaction, moodContext, propertyValue, valueNow } from './mood.js';
import { slipsRented, slipsOpen } from './marina.js';

const MILESTONES = [25, 50, 100, 150, 250, 400, 600, 800, 1000, 1500, 2000, 3000];
const r1 = (v) => Math.round(v * 10) / 10;

/** How things stood at the month's end, kept with the month. `why`: what moved the mood; `apb`: acres of water a boat. */
export function snapshot(sim) {
  const t = sim.town;
  if (!t) return {};
  const m = t.marina, r = t.rest, ctx = moodContext(sim), apb = acresPerBoat(sim);
  return {
    mood: occupied(sim).length ? Math.round(meanSatisfaction(sim)) : null, why: Object.fromEntries(moodSummary(sim).filter((p) => Math.abs(p.value) >= 0.05).map((p) => [p.key, r1(p.value)])),
    ...(Number.isFinite(apb) && t.dam.drainLeft <= 0 ? { apb: r1(apb) } : {}), water: Math.round(t.water), worth: Math.round(propertyValue(sim)),
    owed: Math.round(t.loans.reduce((a, l) => a + l.balance, 0)),
    ...(m?.open ? { marina: { slips: Math.round(slipsRented(m)), of: slipsOpen(m), stars: r1(m.rating), profit: Math.round((sim.ledger.marinaIn || 0) - (sim.ledger.marinaOps || 0)) } } : {}),
    ...(r?.done ? { rest: { open: r.open, own: r.mode === 'own', guests: Math.round(r.books?.served || 0), full: r1(r.books?.full || 0), stars: r1(r.rating), sales: Math.round(r.books?.sales || 0), profit: Math.round((sim.ledger.restIn || 0) - (sim.ledger.restOut || 0)) } } : {}),
    ...(sim.lots.some((l) => l.star) ? { stars: sim.lots.filter((l) => l.star && l.active).map((l) => ({ lot: l.id, mood: l.home?.occupied ? Math.round(satisfaction(sim, l, ctx)) : null, value: Math.round(l.home ? valueNow(sim, l) : l.suggested) })) } : {}),
  };
}

const of = (r, ...types) => (r.news || []).filter((e) => types.includes(e.type));
/** The one thing worth saying first about a month: { k, ... }. */
export function headline(r, before) {
  const was = before?.pop || 0, passed = MILESTONES.findLast((n) => r.pop >= n && was < n), one = (t) => of(r, t)[0];
  if (one('damFailed')) return { k: 'damFailed' };
  if (one('lakeFull')) return { k: 'lakeFull' };
  if (one('marinaOpen')) return { k: 'marinaOpen' };
  if (one('restOpen')) return { k: 'restOpen' };
  if (passed) return { k: 'people', n: passed };
  const caught = of(r, 'result').find((e) => e.places?.length);
  if (caught) return { k: 'result', e: caught };
  const out = of(r, 'left');
  if (out.length >= 3) return { k: 'leaving', n: out.length };
  const built = of(r, 'built');
  if (built.length) return { k: 'built', e: built[0], more: built.length - 1 };
  if (of(r, 'result').length) return { k: 'result', e: one('result') };
  if (out.length) return { k: 'left', e: out[0] };
  const sold = of(r, 'sold').sort((a, b) => b.amount - a.amount);
  if (sold.length) return { k: 'sold', e: sold[0], more: sold.length - 1 };
  if (one('started')) return { k: 'started', e: one('started') };
  return { k: 'quiet' };
}
/** What moved the most against the month before: [{ name, key, now, was, by }]. `rows` is the monthly table's [name, ledger names, sign]. */
export function movers(r, before, rows, most = 3) {
  const val = (x, cats, s) => (x ? cats.reduce((a, k) => a + (x.ledger[k] || 0), 0) * s : 0);
  return rows.map(([name, cats, s]) => ({ name, key: cats.join('+'), now: val(r, cats, s), was: val(before, cats, s) })).map((x) => ({ ...x, by: x.now - x.was }))
    .filter((x) => Math.abs(x.by) >= 50).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, most);
}
/** The month sorted by subject. `missed`: what ran out before the player got to it. */
export function monthReport(sim, m) {
  const i = sim.history.findIndex((r) => r.month === m), r = sim.history[i], before = sim.history[i - 1];
  if (!r) return null;
  return {
    r, before, detail: !!r.news, headline: headline(r, before),
    sold: of(r, 'sold'), closed: of(r, 'closed'), started: of(r, 'started'), built: of(r, 'built', 'filled'), grew: of(r, 'grew'), left: of(r, 'left'), friends: of(r, 'friend'), walked: of(r, 'walked'), vows: of(r, 'vowKept', 'vowBroken'),
    results: of(r, 'result'), gambles: of(r, 'gamble').filter((g) => !of(r, 'result').some((e) => e.say === g.say && g.say)), other: of(r, 'grant', 'inspected', 'damFailed', 'lakeFull', 'marinaOpen', 'pierOpen', 'restOpen', 'restClosed', 'restBack', 'refilled', 'petition', 'petitionMet', 'dealFell'),
    missed: of(r, 'choiceLapsed', 'snagLapsed', 'dealLeft', 'petitionIgnored', 'promiseBroken'),
  };
}

// ---------- the year ----------
export const YEAR_MONTHS = 12;
/** Called once the last month of a year is in the history. */
export function closeYear(sim) {
  const months = sim.history.slice(-YEAR_MONTHS), t = sim.town, y = Math.floor(sim.history.at(-1).month / YEAR_MONTHS);
  const all = (type) => months.flatMap((r) => of(r, type).map((e) => ({ ...e, month: r.month })));
  const best = (list, by) => list.reduce((a, e) => (!a || by(e) > by(a) ? e : a), null);
  const catches = all('result').filter((e) => e.places?.[0]?.lb && e.fish !== 'bluegill').map((e) => ({ ...e.places[0], name: e.name, month: e.month }));
  const sale = best(all('sold'), (e) => e.amount), ctx = moodContext(sim), m = sim.history.at(-1).month;
  const settled = occupied(sim).filter((l) => l.home.fam && (l.home.fam.since == null || m - l.home.fam.since >= 6)).map((l) => ({ lot: l.id, n: l.home.fam.n, mood: Math.round(satisfaction(sim, l, ctx)) }));
  (t.years ??= []).push({
    y, fish: best(catches, (c) => c.lb), sale: sale && { lot: sale.lot, n: sale.who, amount: sale.amount, month: sale.month },
    happy: best(settled, (s) => s.mood), events: all('result').length, gifts: all('gift').length, liked: all('gift').filter((e) => e.liked).length, friends: all('friend').length, missed: months.reduce((a, r) => a + of(r, 'choiceLapsed', 'snagLapsed', 'dealLeft', 'petitionIgnored').length, 0),
  });
}
/** What residents think of the year, from the average mood. */
export const gradeOf = (mood) => (mood == null ? null : mood >= 85 ? 'A' : mood >= 76 ? 'B' : mood >= 67 ? 'C' : mood >= 58 ? 'D' : 'F');
/** A whole year: { y, months, sums, before (sums of the year before), pop: [start, end], best, worst, mood, grade, kept }. Null before the first year is over. */
export function yearReport(sim, y) {
  const pickYear = (n) => sim.history.filter((r) => Math.floor(r.month / YEAR_MONTHS) === n), months = pickYear(y);
  if (months.length < YEAR_MONTHS) return null;
  const add = (list) => {
    if (list.length < YEAR_MONTHS) return null;
    const s = { ledger: {} };
    for (const k of ['income', 'spent', 'net', 'operating', 'sold', 'started', 'built', 'movedIn', 'movedOut']) s[k] = list.reduce((a, r) => a + (r[k] || 0), 0);
    for (const r of list) for (const k in r.ledger) s.ledger[k] = (s.ledger[k] || 0) + r.ledger[k];
    return s;
  };
  const moods = months.map((r) => r.mood).filter((v) => v != null), mood = moods.length ? moods.reduce((a, v) => a + v, 0) / moods.length : null;
  return {
    y, months, sums: add(months), before: add(pickYear(y - 1)), pop: [months[0].popBefore, months.at(-1).pop], cash: months.at(-1).cash, cashBefore: pickYear(y - 1).at(-1)?.cash ?? null,
    best: months.reduce((a, r) => (r.net > a.net ? r : a)), worst: months.reduce((a, r) => (r.net < a.net ? r : a)),
    mood, grade: gradeOf(mood), last: months.at(-1), kept: sim.town?.years?.find((k) => k.y === y) || null,
  };
}
/** Years that have a report. */
export const yearsDone = (sim) => Math.floor(sim.history.length / YEAR_MONTHS);
