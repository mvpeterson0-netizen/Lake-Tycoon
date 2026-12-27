// What is happening on a lot right now, and its colour. The map, the Lots table and the legend all read this. No screen code.
import { full } from './simbase.js';

/** In the order a lot goes through them. `line` is the outline on the map, `tint` its fill. The table and legend use the same colour as `line`. */
export const LOT_STATES = {
  noroad: { name: 'No road', line: '#b4bdb9', tint: 'rgba(150,160,156,0.30)' },
  held: { name: 'Held back', line: '#e9e4d4', tint: 'rgba(150,160,156,0.30)' },
  sale: { name: 'For sale', line: '#4fe58a', tint: 'rgba(60,220,120,0.30)' },
  sold: { name: 'Sold', line: '#5cbcff', tint: 'rgba(60,160,255,0.34)' },
  building: { name: 'Building', line: '#ffa63d', tint: 'rgba(255,150,40,0.36)' },
  home: { name: 'Home', line: '#d9b0ff', tint: 'rgba(200,150,255,0.10)' },
  empty: { name: 'Empty home', line: '#ff7a6e', tint: 'rgba(255,90,80,0.26)' },
};
export const STATE_ORDER = Object.keys(LOT_STATES);
/** Lots that are still only a plan, before the land is bought. */
export const PLANNED = { name: 'Planned lot', line: '#ffffff', tint: 'rgba(255,255,255,0.12)' };

/** An owner builds once the road, water and power are there and both works have room for one more home. */
const canBuild = (sim, l) => l.roadOk && l.water && l.power && !full(sim, 'water') && !full(sim, 'power');

/** A home is going up. `l.build` marks broken ground; until every build has that period, an owner who has all they need counts too. */
const isBuilding = (sim, l) => !!l.build || canBuild(sim, l);

export function lotState(sim, l) {
  if (l.home) return l.home.occupied ? 'home' : 'empty';
  if (l.sold) return isBuilding(sim, l) ? 'building' : 'sold';
  if (!l.roadOk) return 'noroad';
  return l.held ? 'held' : 'sale';
}

/** What a sold lot is waiting for before its owner can build (lines: both water and power); '' when nothing is missing. */
export function waitsFor(sim, l) {
  if (!l.roadOk) return 'road';
  if (!l.water || !l.power) return l.water ? 'power' : l.power ? 'water' : 'lines';
  return full(sim, 'water') ? 'bigger water works' : full(sim, 'power') ? 'bigger power link' : '';
}

/** A lots by number, then B lots. */
export const lotOrder = (l) => (l.row === 'B' ? 1e6 : 0) + (l.no ?? l.id + 1);
/** Lots by what `col.by` gives, blanks last either way, ties in lot order. */
export function sortLots(lots, col, down) {
  return lots.map((l) => ({ l, v: col.by(l) })).sort((a, b) => {
    if (a.v == null || b.v == null) return (a.v == null) - (b.v == null) || lotOrder(a.l) - lotOrder(b.l);
    const d = typeof a.v === 'string' ? a.v.localeCompare(b.v) : a.v - b.v;
    return (down ? -d : d) || lotOrder(a.l) - lotOrder(b.l);
  }).map((x) => x.l);
}
