// What residents want, and the lake rules the player sets. Residents come in three kinds (SIDES) that want different things, so every rule
// pleases some and upsets others for as long as it stands. State: `home.side` on each lived-in home; `town.rules` { boats, shore, guests },
// the level each rule is at; `town.ruleSet` { rule: month it last changed }; `town.sideMood`, what answers have done to each side (fades).
// Only plain facts here: what a rule would do to the town as a whole is rulePreview in town.js. No screen code.
import { SIDES, SIDE_MOOD_MIN, SIDE_MOOD_MAX, SIDE_PULL, SIDE_BUZZ, B_SIDE, LAKE_RULES, RULE_REST_MONTHS, RULE_BACKLASH } from './constants.js';
import { clamp, monthIndex, occupied, roll } from './simbase.js';

export const SIDE_IDS = Object.keys(SIDES);
export const RULE_IDS = Object.keys(LAKE_RULES);
export const newRules = () => Object.fromEntries(RULE_IDS.map((k) => [k, 'usual']));
export const newSideMood = () => Object.fromEntries(SIDE_IDS.map((k) => [k, 0]));
export const ruleLevel = (rule, id) => LAKE_RULES[rule].levels.find((l) => l.id === id) || LAKE_RULES[rule].levels.find((l) => l.id === 'usual');
const now = (sim) => (sim.town?.rules ? RULE_IDS.map((r) => ruleLevel(r, sim.town.rules[r])) : []);

/** Sum of what the rules change of one kind: traffic, runoff, sales, incidents (shares). */
export const ruleMod = (sim, key) => now(sim).reduce((a, l) => a + (l.mods?.[key] || 0), 0);
/** Mood a side has for as long as the rules stay as they are. */
export const ruleMood = (sim, side) => now(sim).reduce((a, l) => a + (l.sides?.[side] || 0), 0);
export const levelMoney = (l, homes) => (l.money ? Math.round(l.money[0] + l.money[1] * homes) : 0);
/** What the rules bring in (+) or cost (-) this month: [{ rule, what, how, amt }]. */
export function ruleMoney(sim) {
  const n = occupied(sim).length;
  return RULE_IDS.map((r) => { const l = ruleLevel(r, sim.town?.rules?.[r]); return { rule: r, what: l.name, how: l.money && `$${Math.abs(l.money[0])} + ${n} homes × $${Math.abs(l.money[1])}`, amt: levelMoney(l, n) }; }).filter((x) => x.amt);
}

/** What changes from one level of a rule to another, in the shape an answer has (see effects.js). */
export function ruleChange(rule, from, to, homes = 0) {
  const a = ruleLevel(rule, from), b = ruleLevel(rule, to), diff = (x = {}, y = {}) => Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].map((k) => [k, Math.round(((y[k] || 0) - (x[k] || 0)) * 1000) / 1000]).filter(([, v]) => v));
  return { sides: diff(a.sides, b.sides), mods: diff(a.mods, b.mods), money: levelMoney(b, homes) - levelMoney(a, homes) };
}
/** Months until the player may change this rule again. */
export const ruleRest = (sim, rule) => Math.max(0, (sim.town.ruleSet?.[rule] ?? -99) + RULE_REST_MONTHS - monthIndex(sim));
/** Set a rule. Whoever loses by the change is also sore about it for a while. */
export function putRule(sim, rule, level) {
  const t = sim.town, from = t.rules[rule];
  if (from === level || ruleLevel(rule, level).id !== level) return false;
  for (const [k, v] of Object.entries(ruleChange(rule, from, level).sides)) if (v < 0) swaySide(sim, k, v * RULE_BACKLASH);
  t.rules[rule] = level;
  t.ruleSet[rule] = monthIndex(sim);
  return true;
}

export function swaySide(sim, side, by) { const m = sim.town.sideMood; m[side] = clamp((m[side] || 0) + by, SIDE_MOOD_MIN, SIDE_MOOD_MAX); }

/** What a new household wants. Rules and the lake's name draw those they suit, and homes across the road draw more who watch their bills. */
export function newSide(sim, l) {
  const buzz = sim.town.story?.buzz || 0;
  const w = SIDE_IDS.map((k) => SIDES[k].share * (l?.row === 'B' ? B_SIDE[k] : 1) * Math.exp(ruleMood(sim, k) * SIDE_PULL + buzz * (SIDE_BUZZ[k] || 0)));
  let x = roll(sim.town) * w.reduce((a, v) => a + v, 0);
  return SIDE_IDS.find((_, i) => (x -= w[i]) < 0) || SIDE_IDS[0];
}
/** Homes lived in by each side: { lively, quiet, thrifty }. */
export function sideCount(sim) {
  const n = newSideMood();
  for (const l of occupied(sim)) if (l.home.side in n) n[l.home.side]++;
  return n;
}
