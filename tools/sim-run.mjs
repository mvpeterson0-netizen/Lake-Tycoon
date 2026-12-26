// Headless run of the town economy: node tools/sim-run.mjs [years] [lots] [startCash]
import { createSim, advance, buildPlant, spend, population, requests } from '../src/sim.js';
const years = +process.argv[2] || 15, n = +process.argv[3] || 34, cash = +process.argv[4] || 400000;
const lots = Array.from({ length: n }, (_, i) => ({ id: i, active: true, suggested: 28000, price: 28000, acres: 0.4, roadOk: true, water: false, power: false }));
const sim = createSim({ cash, lots, seed: 7 });
const lineFt = 9400;
buildPlant(sim, 'water'); buildPlant(sim, 'power');
for (const k of ['water', 'power']) { spend(sim, 'lines', lineFt * (k === 'water' ? 25 : 20)); sim.lineFt[k] = lineFt; lots.forEach((l) => (l[k] = true)); }
for (let m = 0; m < years * 12; m++) {
  const [r] = advance(sim, 30);
  if (sim.cash > 80000) for (const k of ['water', 'power']) if (requests(sim).some((q) => q.kind === 'capacity')) buildPlant(sim, k);
  if (m % 12 === 11) console.log(`Y${(m + 1) / 12}: cash ${Math.round(sim.cash)} pop ${population(sim)} homes ${r.homes} sold ${lots.filter((l) => l.sold).length} net/mo ${Math.round(r.net)}`);
  if (sim.over) { console.log('GAME OVER', sim.over, 'month', m); break; }
}
