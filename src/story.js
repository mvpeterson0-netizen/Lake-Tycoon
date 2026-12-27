// What a lake becomes known for. Answers to the questions in choices.js push four hidden scores up or down, and the scores then nudge
// home values, lot sales, boats, breakdowns and mood, how risky answers turn out, and which questions come next. The player is never shown them.
// Each score runs from -10 to 10, moves less the further out it is, and fades when nothing feeds it, so no path can run away.
//   fish: good or poor fishing.  buzz: lively (+) or quiet (-).  trust: residents' faith in the manager.  green: a clean or a neglected shore.
// `nature` is this lake's own leaning, drawn once: the same answers count for more on one lake than on another. No screen code.
import { STORY_FADE, STORY_NATURE, STORY_VALUE, STORY_SALES, STORY_SIZE_BUZZ, STORY_TRAFFIC, STORY_INCIDENTS, STORY_MOOD, STORY_SPENDING, STORY_WATER, STORY_FISH_WATER, WATER_NATURAL } from './constants.js';
import { clamp } from './simbase.js';

export const SCORES = ['fish', 'buzz', 'trust', 'green'];
const MAX = 10;
/** A fixed number 0..1 from a seed and a word, without touching any dice. */
function hash(seed, word) {
  let h = seed | 0;
  for (const c of word) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
/** `queue`: follow-up questions on their way, [{ type, at (month), lots }]. */
export function newStory(seed) {
  const nature = Object.fromEntries(SCORES.map((k) => [k, 1 + (hash(seed, k) * 2 - 1) * STORY_NATURE]));
  return { fish: 0, buzz: 0, trust: 0, green: 0, nature, seed, queue: [] };
}
export const scores = (sim) => Object.fromEntries(SCORES.map((k) => [k, Math.round((sim.town?.story?.[k] || 0) * 10) / 10]));

/** Push the scores: { fish: 2, trust: -1 }. */
export function sway(sim, by = {}) {
  const s = sim.town.story;
  for (const [k, v] of Object.entries(by)) {
    const outward = Math.sign(v) === Math.sign(s[k]) ? 1 - Math.abs(s[k]) / MAX : 1;
    s[k] = clamp(s[k] + v * outward * (v > 0 ? s.nature[k] : 2 - s.nature[k]), -MAX, MAX);
  }
}
export function fadeStory(sim) {
  const t = sim.town, s = t.story;
  for (const k of SCORES) s[k] = Math.abs(s[k]) < 0.05 ? 0 : s[k] * STORY_FADE;
  if (t.acres) s.fish = clamp(s.fish + clamp((t.water - WATER_NATURAL) / 25, -1, 1) * STORY_FISH_WATER, -MAX, MAX); // fish do well in clear water and badly in murky
}

/** Weighted sum of the scores, each as -1..1. A weight is one number, or [when positive, when negative]. */
const blend = (sim, weights) => {
  const s = sim.town?.story;
  return s ? Object.entries(weights).reduce((a, [k, w]) => a + (s[k] / MAX) * (Array.isArray(w) ? w[s[k] < 0 ? 1 : 0] : w), 0) : 0;
};
export const storyValue = (sim) => blend(sim, STORY_VALUE);
export const storySales = (sim, size) => blend(sim, STORY_SALES) + blend(sim, { buzz: STORY_SIZE_BUZZ[size] || 0 });
export const storyTraffic = (sim) => blend(sim, STORY_TRAFFIC);
export const storyIncidents = (sim) => blend(sim, STORY_INCIDENTS);
export const storyMood = (sim) => blend(sim, STORY_MOOD);
/** $ a month from people who come for what the lake is known for. */
export const storySpending = (sim, homes) => Math.round(blend(sim, STORY_SPENDING) * homes);
export const naturalWater = (sim) => WATER_NATURAL + blend(sim, STORY_WATER);

/** How likely a question is on this lake now: some come up more on this lake than on others, and offers follow what it is known for. */
export function askWeight(sim, type, d) {
  const s = sim.town.story;
  const known = Object.entries(d.draw || {}).reduce((a, [k, w]) => a + s[k] * w, 1);
  return d.weight * (0.5 + hash(s.seed, type)) * clamp(known, 0.2, 2.5);
}
