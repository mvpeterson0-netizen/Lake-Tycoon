// What a marina would do before the player pays for it. Runs the same rules on a copy, so the forecast and the game agree. No screen code.
import { CROWDED_MOOD } from './constants.js';
import { occupied } from './simbase.js';
import { fillSlips, marinaMonth, marinaMood, slipsRented, slipsPlanned } from './marina.js';
import { acresPerBoat, crowding, crowdNow, valueNow } from './mood.js';

const copy = (sim) => ({ ...sim, town: { ...sim.town, marina: sim.town.marina && { ...sim.town.marina, piers: sim.town.marina.piers.map((p) => ({ ...p })) } } });
function settled(sim) {
  const m = sim.town.marina;
  if (m) for (let i = 0; i < 60; i++) fillSlips(sim, crowdNow(sim)); // crowding turns visitors away, so it takes a few rounds
  const crowd = crowdNow(sim), feel = marinaMood(sim), sum = (row) => feel[row].filter(([k]) => k !== 'restaurant').reduce((a, [, v]) => a + v, 0);
  const fees = occupied(sim).reduce((a, l) => a + valueNow(sim, l, crowd) * (sim.rates.water * !!l.water + sim.rates.power * !!l.power), 0) / 12;
  return { profit: (m ? marinaMonth(m).profit : 0) + fees, acres: acresPerBoat(sim), crowd, mood: { A: sum('A') + CROWDED_MOOD.A * crowd, B: sum('B') + CROWDED_MOOD.B * crowd } };
}
/** `slips` more slips, open to visitors or not: { residents, visitors, slips, income (a month, more than now), now, after (acres a boat), crowded, mood: { A, B } }. */
export function marinaForecast(sim, slips, visitors) {
  const before = copy(sim), after = copy(sim), had = sim.town.marina;
  if (before.town.marina) for (const p of before.town.marina.piers) p.build = 0;
  after.town.marina ??= { piers: [], visitors, rent: 1, a: 0, b: 0, v: 0, cost: 0, open: true };
  const m = after.town.marina;
  m.piers = [...m.piers.map((p) => ({ ...p, build: 0 })), ...(slips ? [{ lot: -1, slips, build: 0 }] : [])];
  Object.assign(m, { visitors, open: true });
  if (had) before.town.marina.open = true;
  const a = settled(before), b = settled(after);
  return { residents: m.a + m.b, visitors: m.v, rented: slipsRented(m), slips: slipsPlanned(m), income: b.profit - a.profit, now: a.acres, after: b.acres, crowded: crowding(b.acres) > 0, mood: { A: b.mood.A - a.mood.A, B: b.mood.B - a.mood.B } };
}

