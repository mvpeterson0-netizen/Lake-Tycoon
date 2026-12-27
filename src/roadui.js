// What the player sees and taps about road surfaces: the picker for new roads, the card of a finished road, and the Roads table of the Lake
// screen. The rules are in roads.js. Buttons carry data-act (picker, handled in site.js) or data-town (townAct in townui.js).
import { game, money, fmt } from './plan.js';
import { tap } from './explain.js';
import { SURFACES, SURFACE_ORDER, ROAD_TODO_BELOW } from './constants.js';
import { busyTimes, isBetter, repaveCost, roadUse, surfaceOf, upgradeBill, wornRoads, yearlyUpkeep } from './roads.js';
import { sidewalks, noSidewalks } from './widelots.js';

const row = (k, v, cls = '') => `<tr class="${cls}"><th>${k}</th><td>${v}</td></tr>`;
const btn = (act, text, cost, cls = '') => `<button data-town="${act}" class="${cls}" ${game.cash >= cost ? '' : 'disabled'}>${text}</button>`;
const change = (s) => { const v = Math.round((s.price - 1) * 100); return v ? `lots ${v > 0 ? '+' : '&minus;'}${Math.abs(v)}%` : 'lots 0%'; };

/** What the next road is built of. */
export function surfacePicker(title = 'New roads') {
  return `<div class="ttl"><b>${title}</b><span>${tap(`surface:${game.surface}`, SURFACES[game.surface].name.toLowerCase())}</span></div>` +
    `<div class="chips surf">${SURFACE_ORDER.map((id) => { const s = SURFACES[id]; return `<button class="chip ${id === game.surface ? 'on' : ''}" data-act="surface-${id}">${s.short}<small>$${s.cost}/ft</small><small>${change(s)}</small></button>`; }).join('')}</div>`;
}

const mainKeys = () => [...game.segs.map((s, i) => [`s${i}`, s]), ...game.links.map((l, i) => [`l${i}`, l]).filter(([, l]) => l.ring)].filter(([, it]) => it.active && it.built).map(([k]) => k);
/** Rows for a finished road: surface, condition, traffic, upkeep. */
export function roadRows(key) {
  const sim = game.sim, r = sim?.town?.roads[key];
  if (!r) return '';
  const s = surfaceOf(r), use = roadUse(sim), n = use[key] || 0, busy = busyTimes(r, n);
  return row('Surface', tap(`surface:${r.surface}`, s.name.toLowerCase())) + row('Condition', `${Math.round(r.cond)} of 100`, r.cond < ROAD_TODO_BELOW ? 'bad' : '') +
    row(`Homes using it, made for ${s.homes}`, busy > 1 ? `${n}, wears ${+busy.toFixed(1)}x as fast` : n, busy > 1 ? 'bad' : '') +
    row('Upkeep a year, about', tap(`roadupkeep:${key}`, money(yearlyUpkeep(sim, [[key, r]], use))));
}
/** Better surfaces for a finished road, this piece or the whole main road, each with its price. */
export function upgradeTable(key, main) {
  const sim = game.sim, r = sim?.town?.roads[key], better = r ? SURFACE_ORDER.filter((id) => isBetter(id, r.surface)) : [];
  const fix = r && r.cond < 95 ? `<div class="actions">${btn(`fix:${key}`, `${surfaceOf(r).job} ${money(repaveCost(sim, key))}`, repaveCost(sim, key), 'ghost')}</div>` : '';
  if (!better.length) return fix;
  const all = main ? mainKeys() : null;
  return `${fix}<table class="grid"><thead><tr><th class="l">Upgrade to</th><th>Lots, mood</th><th>This piece</th>${all ? '<th>All of it</th>' : ''}</tr></thead><tbody>${better.map((id) => {
    const s = SURFACES[id], one = upgradeBill(sim, [key], id).cost, full = all && upgradeBill(sim, all, id).cost;
    return `<tr><td class="l">${tap(`surface:${id}`, s.short)}</td><td>${change(s).replace('lots ', '')}, ${s.mood > 0 ? '+' : s.mood < 0 ? '&minus;' : ''}${Math.abs(s.mood)}</td><td>${btn(`pave:${key}:${id}`, money(one), one, 'small')}</td>${all ? `<td>${btn(`pave:main:${id}`, money(full), full, 'small ghost')}</td>` : ''}</tr>`;
  }).join('')}</tbody></table>`;
}
/** The stretches a button is about: one, or the whole main road. */
export const keysOf = (what) => (what === 'main' ? mainKeys() : [what]);

/** The Roads part of the Lake screen: what there is of each surface, its state and its yearly cost. */
export function roadsHtml() {
  const sim = game.sim, all = Object.entries(sim.town.roads);
  if (!all.length) return '';
  const use = roadUse(sim), worn = wornRoads(sim), cost = worn.reduce((a, w) => a + repaveCost(sim, w.key), 0), busy = all.filter(([k, r]) => busyTimes(r, use[k]) > 1).length;
  const lines = SURFACE_ORDER.map((id) => {
    const list = all.filter(([, r]) => r.surface === id), ft = list.reduce((a, [, r]) => a + r.ft, 0);
    return ft ? `<tr><td class="l">${tap(`surface:${id}`, SURFACES[id].short)}</td><td>${fmt(ft / 5280, 2)} mi</td><td>${Math.round(list.reduce((a, [, r]) => a + r.cond * r.ft, 0) / ft)}</td><td>${money(yearlyUpkeep(sim, list, use))}</td></tr>` : '';
  }).join('');
  let h = `<table class="grid"><thead><tr><th class="l">Roads</th><th>Length</th><th>Condition</th><th>Upkeep a year</th></tr></thead><tbody>${lines}</tbody></table>`;
  if (busy) h += `<table class="kv">${row('Pieces with too many homes for their surface', busy, 'bad')}</table>`;
  const wide = noSidewalks(sim), bill = wide.reduce((a, r) => a + r.cost, 0);
  const fix = (worn.length ? btn('repave', `Fix ${worn.length} worn ${worn.length === 1 ? 'piece' : 'pieces'}, ${money(cost)}`, cost) : '') + (wide.length ? btn('walks:all', `Sidewalks at all wide lots, ${money(bill)}`, bill, 'ghost') : '');
  if (fix) h += `<div class="actions">${fix}</div>`;
  const main = mainKeys().filter((k) => sim.town.roads[k]), better = SURFACE_ORDER.filter((id) => main.some((k) => isBetter(id, sim.town.roads[k].surface)));
  if (better.length) h += `<table class="grid"><thead><tr><th class="l">Whole main road to</th><th>A foot</th><th>Lots</th><th>Mood</th><th>Cost</th></tr></thead><tbody>${better.map((id) => {
    const s = SURFACES[id], full = upgradeBill(sim, main, id).cost;
    return `<tr><td class="l">${tap(`surface:${id}`, s.name)}</td><td>$${s.cost}</td><td>${change(s).replace('lots ', '')}</td><td>${s.mood > 0 ? '+' : s.mood < 0 ? '&minus;' : ''}${Math.abs(s.mood)}</td><td>${btn(`pave:main:${id}`, money(full), full, 'small ghost')}</td></tr>`;
  }).join('')}</tbody></table>`;
  return h + surfacePicker('New roads are built of');
}
export function sidewalkButton(sim, l) {
  const r = sidewalks(sim, l);
  return r ? btn(`walks:${r.key}`, `Add sidewalks ${money(r.cost)}`, r.cost, 'ghost') : '';
}
/** How long a new road of this surface lasts before it needs work, in years, with no more homes than it is made for. */
export const yearsGood = (s) => (100 - ROAD_TODO_BELOW) / s.wear;

