// Which of the player's answers can be seen on the map, and for how long. No screen code and no effect on the rules:
// lively.js draws what is listed here. Saved with the game as sim.town.shows = [{ type, opt, from, until }] (days).
const MONTH = 365 / 12;

// scene: what lively.js draws. days: how long it lasts. every: comes back this often (months) for `days` each time, for `months` in all.
// size: 0 to 1, how much of it there is. name: the few words written on the map, for things that last days, not months.
const T = (size, name, more) => ({ scene: 'tournament', days: 24, size, name, ...more });
const F = (size, name, more) => ({ scene: 'festival', days: 22, size, name, fireworks: true, ...more });
const C = (size, name, more) => ({ scene: 'festival', days: 9, size, name, ...more });
const P = (name, more) => ({ scene: 'party', days: 14, size: 0.6, name, ...more });
const RING = { scene: 'buoys', days: 24 * MONTH };
const PATROL = (months) => ({ scene: 'patrol', days: months * MONTH });
/** Something built, there for good: amenities.js finds its spot. */
const B = (fix) => ({ scene: `built:${fix}`, fix, days: 1e6 });
export const SHOWS = {
  sleepy: [B('playground'), P('Movie night', { every: 1, months: 6, days: 6 })],
  retreat: [B('cabin')], cabins: [B('cabins'), B('cabins')], trespass: [B('gate')], tower: [B('tower'), B('pine')], dish: [B('tower2')],
  solar: [B('solar'), B('solarshore')], wetfield: [B('wildlife'), B('storage')], ads: [{ ...B('billboard'), days: 12 * MONTH }],
  deckbandlate: [B('soundwall')], dock: [{ ...B('double'), many: true }, { ...B('double'), many: true }], dockrow: [null, B('dock2')], runoff: [{ scene: 'reeds', days: 48 * MONTH }],
  tournament: [T(0.7, 'Fishing tournament'), T(0.3, 'Residents\' tournament')],
  bigclub: [T(1, 'Weekend tournament'), T(0.5, 'Club tournament')],
  tour: [T(1, 'Bass tour', { every: 12, months: 60 }), T(1, 'Bass tour')],
  derby: [T(0.25, 'Kids\' fishing day', { ashore: true }), T(0.15, 'Kids\' fishing day', { ashore: true })],
  festival: [F(0.8, 'Lake festival'), P('Potluck')],
  sponsor: [F(1, 'Lake festival'), P('Family day', { size: 1 })],
  outgrown: [F(1, 'Three-day fair', { ashore: true }), F(0.6, 'Lake festival')],
  concert: [C(0.8, 'Concert', { every: 1, months: 18 }), C(0.8, 'Concert')],
  cookout: [P('Cookout'), P('Cookout'), null, P('Cookout')],
  deckband: [P('Live music', { every: 1, months: 6, days: 8, at: 'rest' }), P('Live music', { at: 'rest' })],
  fishfry: [P('Fish fry', { at: 'rest' }), P('Fish fry', { at: 'rest', size: 1 })],
  stand: [{ scene: 'stand', days: 24 * MONTH }],
  weeds: [{ scene: 'cutter', days: 26, name: 'Weed cutting' }, { scene: 'sprayer', days: 26, name: 'Spraying' }, { scene: 'reeds', days: 36 * MONTH }, { scene: 'weeds', days: 5 * MONTH }],
  algae: [{ scene: 'treat', days: 26, name: 'Lake treatment' }, { scene: 'scum', days: 3 * MONTH }, { scene: 'scum', days: 2 * MONTH }],
  fish: [{ scene: 'stocking', days: 16, name: 'Stocking bass' }, { scene: 'stocking', days: 16, name: 'Stocking panfish' }],
  smallfish: [null, { scene: 'stocking', days: 18, name: 'Stocking fish' }],
  patrol: [PATROL(12), PATROL(2)],
  watch: [PATROL(36), PATROL(18)],
  wakes: [PATROL(18), { ...RING, days: 18 * MONTH }],
  wake: [RING],
  collision: [RING, { ...RING, slow: true }],
  boatshow: [{ scene: 'boatshow', days: 18, name: 'Boat show' }, { scene: 'boatshow', days: 18, name: 'Wooden boat show', wood: true }],
  fuelspill: [{ scene: 'boom', days: 20, name: 'Fuel cleanup' }, { scene: 'boom', days: 20 }, { scene: 'slick', days: 30 }],
};
/** What shows while a question is still open. */
export const ASKED = { weeds: 'weeds', algae: 'scum', collision: 'wreck', fuelspill: 'slick' };

/** The list with a new answer on it. The same scene started again takes the older one's place; ones long over are dropped. */
export function addShow(shows, type, opt, day, lots = []) {
  const d = SHOWS[type]?.[opt], left = (shows || []).filter((s) => s.until > day - MONTH - 1 && /* until its result is in the monthly report */ SHOWS[s.type]?.[s.opt]);
  if (!d) return left;
  const until = day + (d.every ? d.months * MONTH : d.days);
  return [...left.filter((s) => SHOWS[s.type][s.opt].scene !== d.scene || SHOWS[s.type][s.opt].every || d.many), { type, opt, from: day, until, ...(d.many ? { lots } : {}) }];
}
/** What is on right now: [{ key, scene, share (0..1 of this showing), days, size, name, ... }]. */
export function showsNow(town, day) {
  const out = [];
  for (const s of town?.shows || []) {
    const d = SHOWS[s.type]?.[s.opt];
    if (!d || d.fix || day < s.from || day >= s.until) continue;
    const every = d.every ? d.every * MONTH : Infinity, turn = d.every ? Math.floor((day - s.from) / every) : 0, since = day - s.from - (turn ? turn * every : 0);
    if (since < d.days) out.push({ ...d, key: `${s.type}${s.opt}.${Math.round(s.from)}.${turn}`, share: since / d.days });
  }
  for (const c of town?.choices || []) if (c.day <= day && ASKED[c.type]) out.push({ scene: ASKED[c.type], key: `ask${c.id}`, share: 0.5, days: 60 });
  return out;
}
