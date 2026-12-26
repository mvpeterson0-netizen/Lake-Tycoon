// Questions the town brings to the player, each with two or three answers that trade one thing for another. No screen code.
// An answer can: move `cash` now; nudge the town's `mood` (fades); change the lake's `water` quality; add `mods` that run for
// some months ({ key: [value, months] }); touch the `taste` of the households named in the question; `grow` a home; make a rate
// `promise`; or be a `gamble` settled `after` some months. The last answer is what happens when nobody answers in time.
// Mod keys: sales, traffic, incidents, powerCost, fees, runoff (shares, 0.1 = 10% more), damCover (share of a failure bill paid),
// income ($ a month, may be negative). Amounts grow with the number of homes (c.h). All numbers are first guesses.
import { DAM_FAILURE_SHARE } from './constants.js';

const round = (v) => Math.sign(v) * Math.max(50, Math.round(Math.abs(v) / 50) * 50);
/** Money that grows with the town: `base` plus `each` per home, nudged by the question's own luck. */
const per = (c, base, each) => round((base + each * c.h) * c.luck);
const lot = (id) => `Lot ${id + 1}`;

/** when(s): s = { homes, unsold, water, crowded, pop, rate, fair, damCost, promise }. `lots` = households the question is about. */
export const CHOICES = {
  weeds: { title: 'Weeds along the shore', rest: 14, weight: 3, when: (s) => s.water < 68, options: (c) => [
    { label: 'Cut by machine', cash: -per(c, 300, 45), water: 8 },
    { label: 'Spray', cash: -per(c, 150, 12), water: 6, gamble: { chance: 0.65, after: 3, win: {}, lose: { mood: -3, water: -9 }, text: 'Algae after the spraying' } },
    { label: 'Leave them', mood: -1 }] },
  runoff: { title: 'Farm runoff after rain', rest: 24, weight: 2, when: (s) => s.water < 72, options: (c) => [
    { label: 'Plant a buffer strip', cash: -per(c, 900, 60), mods: { runoff: [-0.5, 48] } },
    { label: 'Ask the county to pay', gamble: { chance: 0.5, after: 4, win: { mods: { runoff: [-0.5, 48] } }, lose: { water: -4 }, text: 'County answer on the buffer strip' } },
    { label: 'Do nothing', water: -1 }] },
  lawns: { title: 'Ban lawn fertilizer?', rest: 36, weight: 2, when: (s) => s.water < 72 && s.homes >= 8, options: () => [
    { label: 'Ban it', mood: -3, mods: { runoff: [-0.4, 36] } },
    { label: 'Ban it near the water', mood: -1, mods: { runoff: [-0.15, 36] } },
    { label: 'Allow it', mood: 1 }] },
  fish: { title: 'Restock the fish', rest: 18, weight: 2, options: (c) => [
    { label: 'Trophy bass', cash: -per(c, 600, 50), mood: 3, mods: { traffic: [0.1, 12] } },
    { label: 'Panfish', cash: -per(c, 120, 10), mood: 1 },
    { label: 'Skip this year', mood: -1 }] },
  tournament: { title: 'Fishing club wants a tournament', rest: 12, weight: 3, options: (c) => [
    { label: 'Open to all', cash: per(c, 900, 60), mood: -1.5, water: -1, mods: { sales: [0.1, 3], traffic: [0.4, 1] } },
    { label: 'Residents only', cash: -per(c, 100, 6), mood: 2 },
    { label: 'Turn it down' }] },
  daypass: { title: 'Visitors ask for day passes', rest: 18, weight: 3, when: (s) => s.homes >= 8, options: (c) => [
    { label: 'Sell passes', mood: -2, mods: { income: [per(c, 60, 7), 12], traffic: [0.4, 12] } },
    { label: 'Weekdays only', mood: -1, mods: { income: [per(c, 25, 3), 12], traffic: [0.12, 12] } },
    { label: 'Keep it private', mood: 1 }] },
  wake: { title: 'Too many boats', rest: 18, weight: 5, when: (s) => s.crowded, options: (c) => [
    { label: 'No-wake evenings', mood: -2, mods: { traffic: [-0.3, 24] } },
    { label: 'Charge for boat stickers', mood: -3, mods: { traffic: [-0.2, 24], income: [per(c, 20, 3), 24] } },
    { label: 'Leave it open', mood: 1 }] },
  festival: { title: 'Summer lake festival', rest: 12, weight: 3, options: (c) => [
    { label: 'Fireworks and band', cash: -per(c, 900, 55), mood: 4, mods: { sales: [0.2, 3] } },
    { label: 'Potluck', cash: -per(c, 80, 5), mood: 1.5 },
    { label: 'No festival' }] },
  tower: { title: 'Phone company wants a tower', rest: 96, weight: 1, when: (s) => s.homes >= 10, options: (c) => [
    { label: 'Tall tower', mood: -3, mods: { income: [per(c, 220, 1), 96], fees: [-0.03, 96], sales: [-0.1, 96] } },
    { label: 'Disguise it as a pine', mood: -1, mods: { income: [per(c, 110, 0), 96], fees: [-0.01, 96], sales: [-0.03, 96] } },
    { label: 'Turn it down' }] },
  rentals: { title: 'Owners want to rent by the week', rest: 36, weight: 2, when: (s) => s.homes >= 10, options: () => [
    { label: 'Allow, with a permit fee', mood: -3, mods: { fees: [0.05, 24], traffic: [0.25, 24], incidents: [0.3, 24] } },
    { label: 'Four weeks a year', mood: -1, mods: { fees: [0.02, 24], traffic: [0.05, 24] } },
    { label: 'Ban it', mood: 1 }] },
  power: { title: 'Power supplier offers a fixed price', rest: 24, weight: 2, when: (s) => s.homes >= 5, options: () => [
    { label: 'Lock it in, 4% more', mods: { powerCost: [0.04, 24] } },
    { label: 'Take the market price', gamble: { chance: 0.6, after: 1, win: { mods: { powerCost: [-0.12, 24] } }, lose: { mods: { powerCost: [0.25, 24] } }, text: 'Market power price' } }] },
  cover: { title: 'Dam insurance for three years', rest: 36, weight: 2, when: (s) => s.damCost > 0, options: (c) => [
    { label: 'Cover all of a failure', cash: -round(c.dam * DAM_FAILURE_SHARE * 0.012 + 200), mods: { damCover: [1, 36] } },
    { label: 'Cover half', cash: -round(c.dam * DAM_FAILURE_SHARE * 0.006 + 100), mods: { damCover: [0.5, 36] } },
    { label: 'No cover' }] },
  variance: { title: 'disagree on a third story', rest: 30, weight: 3, lots: 2, needs: 'smallHome', when: (s) => s.homes >= 6, options: (c) => [
    { label: 'Let the first build', mood: -3, grow: true, taste: [3, -6] },
    { label: 'Allow it for a fee', cash: per(c, 1200, 10), mood: -3, grow: true, taste: [-2, -6] },
    { label: 'Refuse', mood: 1, taste: [-3, 3] }] },
  dock: { title: 'wants a double dock', rest: 10, weight: 3, lots: 1, needs: 'lakefront', options: (c) => [
    { label: 'Allow it', mood: -1, taste: [4], mods: { traffic: [0.06, 60] } },
    { label: 'Sell a permit', cash: per(c, 800, 4), mood: -1.5, taste: [0], mods: { traffic: [0.06, 60] } },
    { label: 'Refuse', taste: [-4] }] },
  dispute: { title: 'argue over noise', rest: 8, weight: 3, lots: 2, when: (s) => s.homes >= 6, options: (c) => [
    { label: 'Side with the first', taste: [3, -5] },
    { label: 'Side with the second', taste: [-5, 3] },
    { label: 'Pay a mediator', cash: -per(c, 300, 2), taste: [1, 1] },
    { label: 'Stay out of it', taste: [-2, -2] }] },
  patrol: { title: 'Hire a lake patrol?', rest: 18, weight: 2, when: (s) => s.homes >= 10, options: (c) => [
    { label: 'Hire for a year', mood: 2, mods: { income: [-per(c, 70, 6), 12], incidents: [-0.35, 12], traffic: [-0.05, 12] } },
    { label: 'Use volunteers', gamble: { chance: 0.6, after: 2, win: { mods: { incidents: [-0.2, 12] } }, lose: { mood: -2 }, text: 'Volunteer patrol' } },
    { label: 'No patrol' }] },
  survey: { title: 'Pipes and lines are due a check', rest: 24, weight: 2, when: (s) => s.homes >= 6, options: (c) => [
    { label: 'Check everything', cash: -per(c, 400, 32), mods: { incidents: [-0.5, 24] } },
    { label: 'Check the oldest', cash: -per(c, 150, 12), mods: { incidents: [-0.2, 24] } },
    { label: 'Wait', mods: { incidents: [0.15, 12] } }] },
  stand: { title: 'A snack stand wants a spot', rest: 24, weight: 2, when: (s) => s.pop >= 30, options: (c) => [
    { label: 'By the water', mood: -1, water: -2, mods: { income: [per(c, 70, 5), 24], traffic: [0.1, 24] } },
    { label: 'Up by the road', mods: { income: [per(c, 25, 2), 24] }, mood: -0.5 },
    { label: 'No stand' }] },
  freeze: { title: 'Residents want rates held', rest: 30, weight: 2, when: (s) => s.homes >= 6 && !s.promise, options: () => [
    { label: 'Promise two years', mood: 3, promise: 24 },
    { label: 'Promise one year', mood: 1.5, promise: 12 },
    { label: 'No promise', mood: -1 }] },
  ads: { title: 'Advertise the lots?', rest: 9, weight: 4, when: (s) => s.unsold >= 3, options: (c) => [
    { label: 'Billboard and radio', cash: -round(4500 * c.luck), mods: { sales: [0.4, 4] } },
    { label: 'Open house', cash: -round(900 * c.luck), mood: -0.5, mods: { sales: [0.12, 3] } },
    { label: 'Not now' }] },
};

/** Title in full, with the lots it is about. */
export function choiceTitle(c) {
  const d = CHOICES[c.type];
  if (!c.lots.length) return d.title;
  return `${c.lots.length > 1 ? `Lots ${c.lots.map((i) => i + 1).join(' and ')}` : lot(c.lots[0])} ${d.title}`;
}
export const choiceOptions = (c) => CHOICES[c.type].options(c);

const pct = (v) => `${v > 0 ? '+' : '-'}${Math.round(Math.abs(v) * 100)}%`;
const usd = (v) => {
  const a = Math.abs(v);
  return `${v < 0 ? '-' : '+'}$${a >= 1000 ? `${(a / 1000).toFixed(1).replace('.0', '')}k` : a}`;
};
const MOD_TEXT = { sales: 'lot sales', traffic: 'boats', incidents: 'breakdowns', powerCost: 'power cost', fees: 'fees', runoff: 'runoff' };
/** What an answer does, in short words the player can weigh. */
export function effectLines(o, lots = []) {
  const out = [];
  if (o.cash) out.push(usd(o.cash));
  for (const [k, [v, n]] of Object.entries(o.mods || {})) {
    if (k === 'income') out.push(`${usd(v)} a month, ${n} months`);
    else if (k === 'damCover') out.push(`pays ${Math.round(v * 100)}% of a dam failure, ${n} months`);
    else out.push(`${pct(v)} ${MOD_TEXT[k]}, ${n} ${n === 1 ? 'month' : 'months'}`);
  }
  if (o.mood) out.push(`mood ${o.mood > 0 ? '+' : ''}${o.mood}`);
  if (o.water) out.push(`water quality ${o.water > 0 ? '+' : ''}${o.water}`);
  (o.taste || []).forEach((v, i) => out.push(`${lots[i] != null ? lot(lots[i]).toLowerCase() : 'household'} ${v > 0 ? 'happier' : 'unhappier'}`));
  if (o.grow) out.push('bigger home, more fees');
  if (o.promise) out.push(`no rate rise for ${o.promise} months`);
  if (o.gamble) {
    const g = o.gamble, side = (e) => effectLines(e).join(', ') || 'no harm';
    out.push(`${Math.round(g.chance * 100)}% chance: ${side(g.win)}; otherwise ${side(g.lose)}`);
  }
  return out;
}
