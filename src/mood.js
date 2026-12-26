// How households feel about the town, as a list of named reasons so the player can see why. No screen code.
// `sim.town` (town.js) holds the state of the newer rules; without it only services and rates count.
import {
  FAIR_RATE_TOTAL, TASTE_SPREAD, DRAINED_MOOD, SERVICES, ROAD_GOOD, ROAD_BAD, ROAD_MOOD, DAM_GRADES,
  INCIDENT_MOOD, INCIDENT_GRACE_DAYS, BOATS_OUT, BOAT_ACRES_GOOD, BOAT_ACRES_BAD, CROWDED_MOOD, WATER_MOOD, PETITION_MIN_HIT,
} from './constants.js';
import { clamp, over, occupied } from './simbase.js';

export const BASE_MOOD = 75;
/** Reasons a household can complain about and the player can fix. The words are what residents say. */
export const COMPLAINTS = {
  water: 'No water', power: 'No power', overWater: 'Water works overloaded', overPower: 'Power link overloaded',
  rates: 'Rates are too high', road: 'The road is worn out', dam: 'The dam is in poor shape', incident: 'Waiting for a repair crew',
  assess: 'The special assessment', drained: 'The lake is empty',
  crowded: 'Too many boats', lakeWater: 'The water is murky',
};

export const damGrade = (rating) => DAM_GRADES.find((g) => rating >= g.from) || DAM_GRADES[DAM_GRADES.length - 1];
/** The road piece a lot fronts: a stretch of lot road, or for some B lots a connecting road. */
export const roadKey = (l) => (l.seg >= 0 ? `s${l.seg}` : l.link != null ? `l${l.link}` : null);
export const roadMood = (cond) => ROAD_MOOD * clamp((ROAD_GOOD - cond) / (ROAD_GOOD - ROAD_BAD), 0, 1);

/** Sum of the running changes of one kind that answers to choices have left (0 when none). */
export const mod = (sim, key) => (sim.town?.mods || []).reduce((a, x) => a + (x.key === key ? x.value : 0), 0);
/** Lake acres per boat at a busy time; Infinity on an empty lake or when the lake's size is not known. */
export function acresPerBoat(sim) {
  const boats = occupied(sim).reduce((a, l) => a + (l.row === 'B' ? BOATS_OUT.B : BOATS_OUT.A), 0) * Math.max(0.1, 1 + mod(sim, 'traffic'));
  return boats && sim.town.acres ? sim.town.acres / boats : Infinity;
}
export const crowdMood = (acres) => CROWDED_MOOD * clamp((BOAT_ACRES_GOOD - acres) / (BOAT_ACRES_GOOD - BOAT_ACRES_BAD), 0, 1);
export function waterMood(q) {
  const P = WATER_MOOD, i = q < P[1][0] ? 0 : 1;
  return clamp(P[i][1] + ((q - P[i][0]) / (P[i + 1][0] - P[i][0])) * (P[i + 1][1] - P[i][1]), P[0][1], P[2][1]);
}

/** What is the same for every household this instant. Pass it on when asking about many lots. */
export function moodContext(sim) {
  const c = { overWater: over(sim, 'water'), overPower: over(sim, 'power'), late: new Map() };
  const t = sim.town;
  if (!t) return c;
  c.services = Object.keys(SERVICES).reduce((a, k) => a + (t.services[k] ? SERVICES[k].mood : 0), 0);
  c.crowded = t.dam.drainLeft > 0 ? 0 : crowdMood(acresPerBoat(sim));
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
  const rate = sim.rates.water + sim.rates.power;
  add('rates', rate <= FAIR_RATE_TOTAL ? ((FAIR_RATE_TOTAL - rate) / FAIR_RATE_TOTAL) * 12 : (-35 * (rate - FAIR_RATE_TOTAL)) / FAIR_RATE_TOTAL);
  const t = sim.town;
  if (!t) return out;
  add('taste', clamp(l.home?.taste || 0, -TASTE_SPREAD, TASTE_SPREAD));
  add('assess', t.assessMood);
  add('dam', damGrade(t.dam.rating).mood);
  if (t.dam.drainLeft > 0) add('drained', DRAINED_MOOD);
  add('services', ctx.services);
  const road = t.roads[roadKey(l)];
  if (road) add('road', roadMood(road.cond));
  add('petition', t.petitionMood);
  add('crowded', ctx.crowded);
  if (t.acres) add('lakeWater', waterMood(t.water));
  add('choices', t.choiceMood);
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
