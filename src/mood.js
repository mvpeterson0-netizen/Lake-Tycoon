// How households feel about the town, as a list of named reasons so the player can see why. No screen code.
// `sim.town` (town.js) holds the state of the newer rules; without it only services and rates count.
import {
  EMPTY_HOME_BOATS, SIDES, WATER_VALUE, EXTRA_BOATS_MAX, FAIR_RATE_TOTAL, TASTE_SPREAD, DRAINED_MOOD, SERVICES, SHADE_TREES, DAM_GRADES,
  INCIDENT_MOOD, INCIDENT_GRACE_DAYS, BOATS_OUT, BOAT_ACRES_GOOD, BOAT_ACRES_BAD, CROWDED_MOOD, CROWDED_VALUE, WATER_MOOD, PETITION_MIN_HIT,
} from './constants.js';
import { ruleMod, ruleMood, SIDE_IDS } from './rules.js';
import { storyValue, storyTraffic, storyMood } from './story.js';
import { marinaBoats, marinaMood, marinaValue } from './marina.js';
import { clamp, over, homes, occupied, homeValue } from './simbase.js';
import { roadKey, roadMood, roadUse, surfaceMood, surfaceOf, worstCond } from './roads.js';
export { roadKey, roadMood } from './roads.js';

export const BASE_MOOD = 75;
const BUSY_BELOW = 0.3; // crowding from here up is called crowded, not just busy
/** Reasons a household can complain about and the player can fix. The words are what residents say. */
export const COMPLAINTS = {
  water: 'No water', power: 'No power', overWater: 'Water works overloaded', overPower: 'Power link overloaded',
  rates: 'Rates are too high', road: 'The road is worn out', dust: 'Dust from the gravel road', dam: 'The dam is in poor shape', incident: 'Waiting for a repair crew',
  assess: 'The special assessment', drained: 'The lake is empty',
  crowded: 'Too many boats', visitors: 'Too many visitors', lakeWater: 'The water is murky',
};

export const damGrade = (rating) => DAM_GRADES.find((g) => rating >= g.from) || DAM_GRADES[DAM_GRADES.length - 1];

/** Sum of the running changes of one kind that answers to choices have left, and that the lake rules make (0 when none). */
export const mod = (sim, key) => (sim.town?.mods || []).reduce((a, x) => a + (x.key === key ? x.value : 0), 0) + ruleMod(sim, key);
/** Share of extra boats that answers, lake rules, a ramp and a dock have brought, for now or through the lake's name. */
export function extraBoats(sim) {
  const x = mod(sim, 'traffic') + storyTraffic(sim) + Object.keys(sim.town?.services || {}).reduce((a, k) => a + (SERVICES[k]?.traffic || 0), 0);
  return x > 0 ? x / (1 + x / EXTRA_BOATS_MAX) : x;
}
/** Boats out at a busy time from this many homes. */
export const boatsFrom = (lots) => lots.reduce((a, l) => a + (l.row === 'B' ? BOATS_OUT.B : BOATS_OUT.A) * (l.home && !l.home.occupied ? EMPTY_HOME_BOATS : 1), 0);
/** Lake acres per boat at a busy time, with the homes built so far or with `lots` all built; Infinity
 *  with no boats or no known lake size. Homes that stand empty count for half, so a crowded lake eases only partly when people leave. */
export function acresPerBoat(sim, lots = homes(sim)) {
  const boats = (boatsFrom(lots) + marinaBoats(sim)) * Math.max(0.1, 1 + extraBoats(sim));
  return boats && sim.town?.acres ? sim.town.acres / boats : Infinity;
}
/** How crowded the lake is, 0 (room for everyone) to 1. */
export const crowding = (acres) => clamp((BOAT_ACRES_GOOD - acres) / (BOAT_ACRES_GOOD - BOAT_ACRES_BAD), 0, 1);
const rowOf = (l) => (l.row === 'B' ? 'B' : 'A');
export const crowdMood = (acres, row = 'A') => CROWDED_MOOD[row] * crowding(acres);
export const crowdNow = (sim) => (!sim.town || sim.town.dam.drainLeft > 0 ? 0 : crowding(acresPerBoat(sim)));
/** How busy a lake of this size gets once every one of `lots` has a home, for the planning screens
 *  (`traffic`: the share of extra boats that answers to choices have brought):
 *  `moored`: boats a marina adds. Returns { acres (per boat), crowd 0..1, word, mood (of lakefront homes), roomB (B lots that still fit before crowding starts) }. */
export function lakeUse(lakeAcres, lots, traffic = 0, moored = 0) {
  const boats = (boatsFrom(lots.map((l) => ({ row: l.row }))) + moored) * Math.max(0.1, 1 + traffic), acres = boats && lakeAcres ? lakeAcres / boats : Infinity, crowd = crowding(acres);
  return {
    acres, crowd, word: crowd === 0 ? 'fine' : crowd < BUSY_BELOW ? 'busy' : 'crowded', mood: CROWDED_MOOD.A * crowd,
    roomB: Math.max(0, Math.floor((lakeAcres / BOAT_ACRES_GOOD - boats) / BOATS_OUT.B + 1e-9)),
  };
}
/** What a crowded lake leaves of a lot's property value and of buyers' interest in it, 0..1. */
export const crowdValue = (l, crowd) => 1 - CROWDED_VALUE[rowOf(l)] * crowd;
/** What a home and its lot are worth today: what fees, assessments and loans are worked out from. */
export const valueNow = (sim, l, crowd = crowdNow(sim)) => homeValue(l) * crowdValue(l, crowd) * waterValue(sim) * (1 + storyValue(sim)) * marinaValue(sim, l);
export function propertyValue(sim) {
  const crowd = crowdNow(sim);
  return occupied(sim).reduce((a, l) => a + valueNow(sim, l, crowd), 0);
}
/** A value read off three points [[x, y], ...], flat beyond the ends. */
function along(P, q) {
  const i = q < P[1][0] ? 0 : 1;
  return clamp(P[i][1] + ((q - P[i][0]) / (P[i + 1][0] - P[i][0])) * (P[i + 1][1] - P[i][1]), P[0][1], P[2][1]);
}
export const waterMood = (q) => along(WATER_MOOD, q);
/** What the water leaves of property value and of buyers' interest: less than 1 when it is murky. */
export const waterValue = (sim) => (sim.town?.acres ? along(WATER_VALUE, sim.town.water) : 1);

/** What is the same for every household this instant. Pass it on when asking about many lots. */
export function moodContext(sim) {
  const c = { overWater: over(sim, 'water'), overPower: over(sim, 'power'), late: new Map() };
  const t = sim.town;
  if (!t) return c;
  const built = Object.keys(SERVICES).filter((k) => t.services[k]);
  c.services = { any: built.reduce((a, k) => a + SERVICES[k].mood, 0) };
  c.rules = {};
  for (const s of SIDE_IDS) { c.services[s] = built.reduce((a, k) => a + (SERVICES[k].sides[s] || 0), 0); c.rules[s] = ruleMood(sim, s); }
  c.crowd = crowdNow(sim);
  c.use = roadUse(sim);
  c.marina = marinaMood(sim);
  for (const i of t.incidents) {
    if (sim.day - i.day < INCIDENT_GRACE_DAYS) continue;
    for (const id of i.lots) c.late.set(id, (c.late.get(id) || 0) + INCIDENT_MOOD);
  }
  return c;
}

/** Everything that raises or lowers this household's mood: [{ key, value }], starting from BASE_MOOD. */
export function moodParts(sim, l, ctx = moodContext(sim)) {
  const out = [];
  const add = (key, value) => { if (value) out.push({ key, value }); };
  if (!l.water) add('water', -35);
  if (!l.power) add('power', -35);
  if (l.water && ctx.overWater) add('overWater', -20);
  if (l.power && ctx.overPower) add('overPower', -20);
  const side = l.home?.side, own = SIDES[side] || { rates: 1, crowd: 1, water: 1 }; // what this household wants
  const rate = sim.rates.water + sim.rates.power;
  add('rates', own.rates * (rate <= FAIR_RATE_TOTAL ? ((FAIR_RATE_TOTAL - rate) / FAIR_RATE_TOTAL) * 12 : (-35 * (rate - FAIR_RATE_TOTAL)) / FAIR_RATE_TOTAL));
  const t = sim.town;
  if (!t) return out;
  add('taste', clamp(l.home?.taste || 0, -TASTE_SPREAD, TASTE_SPREAD));
  add('goodwill', l.home?.fam?.warm || 0);
  if (l.extra?.trees) add('trees', SHADE_TREES.mood);
  add('assess', t.assessMood);
  add('dam', damGrade(t.dam.rating).mood);
  if (t.dam.drainLeft > 0) add('drained', DRAINED_MOOD);
  add('services', ctx.services[side] ?? ctx.services.any);
  const road = t.roads[roadKey(l)];
  if (road) {
    add('road', roadMood(worstCond(sim, l)));
    add(surfaceOf(road).dust ? 'dust' : 'surface', surfaceMood(road, ctx.use[roadKey(l)]));
  }
  add('petition', t.petitionMood);
  for (const [key, v] of ctx.marina[rowOf(l)]) add(key, v);
  add('crowded', CROWDED_MOOD[rowOf(l)] * ctx.crowd * own.crowd);
  if (t.acres) add('lakeWater', waterMood(t.water) * own.water);
  add('choices', t.choiceMood + storyMood(sim));
  add('side', t.sideMood?.[side] || 0);
  add('rules', ctx.rules[side] || 0);
  add('incident', ctx.late.get(l.id) || 0);
  return out;
}

/** 0..100: how a household on this lot feels about the town. */
export function satisfaction(sim, l, ctx) {
  return clamp(moodParts(sim, l, ctx).reduce((a, p) => a + p.value, BASE_MOOD), 0, 100);
}
export function meanSatisfaction(sim) {
  const occ = occupied(sim);
  if (!occ.length) return BASE_MOOD;
  const ctx = moodContext(sim);
  return occ.reduce((a, l) => a + satisfaction(sim, l, ctx), 0) / occ.length;
}

/** Shared complaints, most common first: [{ key, text, homes, share }]. Small grumbles are left out. */
export function complaints(sim) {
  const occ = occupied(sim), ctx = moodContext(sim), n = {};
  for (const l of occ) for (const p of moodParts(sim, l, ctx)) if (COMPLAINTS[p.key] && p.value <= -PETITION_MIN_HIT) n[p.key] = (n[p.key] || 0) + 1;
  return Object.entries(n).map(([key, homes]) => ({ key, text: COMPLAINTS[key], homes, share: homes / occ.length })).sort((a, b) => b.homes - a.homes);
}
/** Average of each reason across lived-in homes, for the full list behind the mood number: [{ key, value }]. */
export function moodSummary(sim) {
  const occ = occupied(sim), ctx = moodContext(sim), sum = {};
  for (const l of occ) for (const p of moodParts(sim, l, ctx)) sum[p.key] = (sum[p.key] || 0) + p.value;
  return Object.entries(sum).map(([key, v]) => ({ key, value: v / occ.length })).sort((a, b) => a.value - b.value);
}
