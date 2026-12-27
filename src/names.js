// Names the player gives the lake and its main road, with suggestions. No screen code: nameui.js asks, namesmap.js draws.
export const NAME_MAX = 28;
export const newNames = () => ({ lake: '', road: '', asked: false }); // asked: the player has seen the question once

const WILD = ['Heron', 'Bluestem', 'Goldfinch', 'Cottonwood', 'Wild Rose', 'Walnut', 'Meadowlark', 'Big Timber', 'Whitetail', 'Sycamore', 'Prairie', 'Red Cedar', 'Kingfisher', 'Hidden Oaks'];
const spin = (list, by) => list.map((_, i) => list[(i + by) % list.length]);

/** Trimmed, single-spaced and no longer than NAME_MAX. */
export const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Lake names to choose from: the nearest town first, then plants and birds. `seed` picks where that list starts, `real` holds names of actual lakes to stay clear of. */
export function lakeIdeas(town, seed = 0, real = []) {
  const known = new Set(real.map((n) => String(n).toLowerCase()));
  const wild = spin(WILD, Math.abs(Math.round(seed)) % WILD.length).map((w, i) => (i % 3 === 1 ? `Lake ${w}` : `${w} Lake`));
  return [...(town ? [`Lake ${town}`, `${town} Lake`] : []), ...wild].filter((n) => n.length <= NAME_MAX && !known.has(n.toLowerCase()));
}
/** Names for the road around the lake, built on the lake's own name. */
export function roadIdeas(lake) {
  const name = cleanName(lake), core = cleanName(name.replace(/\b(the|lake|reservoir|pond)\b/gi, ''));
  const own = core ? [`${/lake/i.test(name) ? name : core} Drive`, `${core} Shore Road`, `${core} Loop`, `${core} Parkway`] : [];
  return [...own, 'Lakeshore Drive', 'Shoreline Road', 'Waterfront Way', 'Lakeview Drive', 'Sunset Drive', 'Harbor Road'].filter((n) => n.length <= NAME_MAX);
}
/** Four suggestions at a time; `page` counts taps on "More". */
export const pageOf = (list, page, size = 4) => spin(list, (page * size) % list.length).slice(0, size);
