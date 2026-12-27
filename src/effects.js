// What an answer or a lake rule does, in short words, split into what is gained and what is given up. No screen code.
import { SIDES } from './constants.js';
import { ruleChange } from './rules.js';

const usd = (v) => {
  const a = Math.abs(v);
  return `${v < 0 ? '−' : '+'}$${a >= 1000 ? `${(a / 1000).toFixed(1).replace('.0', '')}k` : a}`;
};
// [words when it goes up, words when it goes down, is up good]
const MOD_TEXT = {
  sales: ['lots sell faster', 'lots sell slower', true], traffic: ['more boats', 'fewer boats', false], incidents: ['more breakdowns', 'fewer breakdowns', false],
  marinaName: ['boaters talk well of the marina', 'boaters complain', true], restName: ['guests talk well of the food', 'guests complain', true],
  fees: ['more fees', 'less in fees', true], runoff: ['more runoff', 'less runoff', false],
};
const chanceText = (p) => (p >= 0.72 ? 'should go well' : p >= 0.45 ? 'could go either way' : 'a long shot');
const signed = (v) => `${v > 0 ? '+' : '−'}${Math.abs(v)}`;

/** { gains: [...], costs: [...], odds }. `odds`: how likely a gamble is to go well, with what may be won and lost; '' when nothing is left to chance. `names`: the lots a question is about. `homes`: how many are lived in, for rules paid by the home. */
export function effects(o, names = [], homes = 0) {
  const gains = [], costs = [], put = (good, text) => (good ? gains : costs).push(text);
  if (o.rule) {
    const [rule, to, from] = o.rule, d = ruleChange(rule, from || 'usual', to, homes), e = effects({ sides: d.sides, mods: Object.fromEntries(Object.entries(d.mods).map(([k, v]) => [k, [v, 0]])) });
    if (d.money) put(d.money > 0, `${usd(d.money)} a month`);
    gains.push(...e.gains); costs.push(...e.costs);
  }
  if (o.cash) put(o.cash > 0, usd(o.cash));
  for (const [key, [v, n]] of Object.entries(o.mods || {})) {
    if (key === 'income') put(v > 0, `${usd(v)} a month, ${n} months`);
    else if (key === 'damCover') gains.push(`pays ${Math.round(v * 100)}% of a dam failure, ${n} months`);
    else if (key === 'powerCost') put(v < 0, `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 100)}% power cost, ${n} months`);
    else if (Math.abs(v) >= 0.05) put(v > 0 === MOD_TEXT[key][2], MOD_TEXT[key][v > 0 ? 0 : 1]);
  }
  for (const [k, v] of Object.entries(o.sides || {})) if (v) put(v > 0, `${SIDES[k].name} ${signed(v)}`);
  if (Math.abs(o.mood) >= 1) put(o.mood > 0, `everyone ${signed(o.mood)}`);
  if (Math.abs(o.water) >= 2) put(o.water > 0, o.water > 0 ? 'cleaner water' : 'dirtier water');
  (o.taste || []).forEach((v, i) => { if (v) put(v > 0, `${names[i] ? `lot ${names[i]}` : 'household'} ${signed(v)}`); });
  if (o.grow) gains.push('bigger home, more fees');
  if (o.promise) costs.push(`no rate rise for ${o.promise} months`);
  if (o.plus) gains.push(o.plus);
  if (o.minus) costs.push(o.minus);
  if (o.gamble) { // what is at stake, but not everything it may lead to
    const { win, lose, chance } = o.gamble, most = (e) => Math.max(0, ...Object.values(e.sides || {}).map(Math.abs));
    const only = (e) => ({ ...e, sides: Object.fromEntries(Object.entries(e.sides || {}).filter(([, v]) => Math.abs(v) === most(e))) }); // the side it moves most
    return { gains, costs, odds: `${chanceText(chance)}: ${effects(only(win)).gains[0] || 'no harm done'}, or ${effects(only(lose)).costs[0] || 'nothing gained'}` };
  }
  return { gains, costs, odds: '' };
}
