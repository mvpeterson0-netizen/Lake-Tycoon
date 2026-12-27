// What a road is made of and how it holds up: gravel to concrete with sidewalks. No screen code; every number is in constants.js (SURFACES).
//   sim.town.roads    { [road key]: { ft, cond (0 to 100), wear (this stretch's own pace), surface } }
//   sim.town.surface  what the next road is built of
//   lot.way           keys of every road between the lot and the public road, its own first (set by plan.js); homes out that way wear them
import { SURFACES, SURFACE_ORDER, UPGRADE_FACTOR, ROAD_WEAR_SPREAD, ROAD_BUSY_MAX, ROAD_TODO_BELOW, ROAD_GOOD, ROAD_BAD, ROAD_MOOD, REPAVE_ASK_SHARE } from './constants.js';
import { clamp, costTimes, occupied, roll, spend } from './simbase.js';
import { exact, fmt } from './format.js';

/** The road piece a lot fronts: a stretch of lot road, or for some B lots a connecting road. */
export const roadKey = (l) => (l.seg >= 0 ? `s${l.seg}` : l.link != null ? `l${l.link}` : null);
export const surfaceOf = (r) => SURFACES[r?.surface] || SURFACES.asphalt;
export const isBetter = (a, b) => SURFACE_ORDER.indexOf(a) > SURFACE_ORDER.indexOf(b);

/** Tell the town which stretches are built: [{ key, ft, surface }]. New ones start perfect, of the surface given or the usual one. */
export function syncRoads(sim, list) {
  if (!sim.town) return;
  for (const { key, ft, surface } of list) {
    const r = sim.town.roads[key];
    if (r) r.ft = ft; else sim.town.roads[key] = { ft, cond: 100, wear: 1 + (roll(sim.town) * 2 - 1) * ROAD_WEAR_SPREAD, surface: surface || sim.town.surface };
  }
}
/** Saves from before surfaces: every road was asphalt, and the ones with curbs and lights count as concrete with sidewalks. */
export function upgradeRoads(t) {
  for (const [key, r] of Object.entries(t.roads)) r.surface ??= t.nice?.[key] ? 'walks' : 'asphalt';
  delete t.nice;
}

// ---------- traffic and wear ----------
/** Lived-in homes that drive over each road: { [key]: homes }. */
export function roadUse(sim) {
  const use = {};
  for (const l of occupied(sim)) for (const k of l.way || [roadKey(l)]) use[k] = (use[k] || 0) + 1;
  return use;
}
/** How many times too busy a road is for its surface: 1 up to the homes it is made for, then rising to ROAD_BUSY_MAX. */
export const busyTimes = (r, homes = 0) => clamp(homes / surfaceOf(r).homes, 1, ROAD_BUSY_MAX);
/** Condition points a year this stretch loses. */
export const wearRate = (r, homes) => surfaceOf(r).wear * r.wear * busyTimes(r, homes);
export function wearRoads(sim) {
  const use = roadUse(sim);
  for (const [key, r] of Object.entries(sim.town.roads)) r.cond = Math.max(0, r.cond - wearRate(r, use[key]) / 12);
}
/** What upkeep of these roads comes to in an average year, at today's traffic. */
export const yearlyUpkeep = (sim, list, use = roadUse(sim)) => list.reduce((a, [key, r]) => a + (r.ft * surfaceOf(r).fix * wearRate(r, use[key])) / (100 - ROAD_TODO_BELOW), 0);

// ---------- what households and buyers make of it ----------
export const roadMood = (cond) => ROAD_MOOD * clamp((ROAD_GOOD - cond) / (ROAD_GOOD - ROAD_BAD), 0, 1);
/** The worst stretch a household drives over on its way out, or null. */
export const worstCond = (sim, l) => { const c = (l.way || [roadKey(l)]).map((k) => sim.town.roads[k]?.cond).filter((v) => v != null); return c.length ? Math.min(...c) : null; };
/** Mood from the surface in front of the home. Gravel gets dustier with traffic. */
export function surfaceMood(r, homes) {
  const s = surfaceOf(r);
  return s.dust ? s.mood * busyTimes(r, homes) : s.mood;
}
/** What the surface in front does to a lot's price; `plan` is what a road that is not there yet will be made of. */
export const surfacePrice = (sim, l, plan) => SURFACES[sim?.town?.roads[roadKey(l)]?.surface || plan || sim?.town?.surface || 'asphalt'].price;

// ---------- upkeep ----------
export const repaveCost = (sim, key) => { const r = sim.town?.roads[key]; return r ? r.ft * surfaceOf(r).fix : 0; };
export function repave(sim, key) {
  const r = sim.town?.roads[key], cost = repaveCost(sim, key), s = surfaceOf(r);
  if (!r || r.cond >= 100 || sim.over || sim.cash < cost) return false;
  spend(sim, 'repave', cost, `${s.name}: ${s.job.toLowerCase()}`, `${fmt(r.ft)} ft × ${exact(s.fix)}`);
  r.cond = 100;
  return true;
}
export const wornRoads = (sim) => Object.entries(sim.town?.roads || {}).filter(([, r]) => r.cond < ROAD_TODO_BELOW).map(([key, r]) => ({ key, ...r })).sort((a, b) => a.cond - b.cond);
/** Is enough road worn that the player should be asked about it? */
export function repaveDue(sim) {
  const ft = (list) => list.reduce((a, r) => a + r.ft, 0);
  return ft(wornRoads(sim)) > REPAVE_ASK_SHARE * ft(Object.values(sim.town?.roads || {}));
}

// ---------- a better surface ----------
/** $ a foot to turn one surface into a better one: the difference, and something for tearing up what is there. */
export const upgradePerFt = (sim, from, to) => (SURFACES[to].cost - SURFACES[from].cost) * UPGRADE_FACTOR * costTimes(sim);
/** The bill for giving these stretches a surface: { keys, ft, cost }. Those already as good are left out. */
export function upgradeBill(sim, keys, to) {
  const roads = keys.filter((k) => sim.town.roads[k] && isBetter(to, sim.town.roads[k].surface));
  return { keys: roads, ft: roads.reduce((a, k) => a + sim.town.roads[k].ft, 0), cost: Math.round(roads.reduce((a, k) => a + sim.town.roads[k].ft * upgradePerFt(sim, sim.town.roads[k].surface, to), 0)) };
}
/** Pays and lays it. Returns the stretches done, or null. Lot prices follow at the next repriceLots. */
export function upgradeRoad(sim, keys, to) {
  if (!sim.town || !SURFACES[to] || sim.over) return null;
  const b = upgradeBill(sim, keys, to);
  if (!b.keys.length || sim.cash < b.cost) return null;
  const from = new Map();
  for (const k of b.keys) { const r = sim.town.roads[k]; from.set(r.surface, (from.get(r.surface) || 0) + r.ft); }
  const parts = [...from].map(([was, ft]) => ({ what: `${SURFACES[was].name} to ${SURFACES[to].name.toLowerCase()}`, how: `${fmt(ft)} ft × ${exact(upgradePerFt(sim, was, to))}`, amt: Math.round(ft * upgradePerFt(sim, was, to)) }));
  parts[0].amt += b.cost - parts.reduce((a, p) => a + p.amt, 0); // rounding
  spend(sim, 'roads', b.cost, parts);
  for (const k of b.keys) Object.assign(sim.town.roads[k], { surface: to, cond: 100 });
  return b.keys;
}
