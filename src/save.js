// Saving and loading a game on the player's own device (localStorage, no accounts).
// No screen code here, and nothing that needs a browser except localStorage (so it runs in node tests).
// A save holds the FINISHED town: the lots, road pieces and connecting roads exactly as the player left them,
// the shape of the lake, and the sim's state. Nothing about the layout is recomputed on load, so changing the
// layout rules later does not break old saves. Only the terrain picture is rebuilt from the saved spot.
// If a later version adds fields to lots or roads, old saves load without them (sim.js/plan.js defaults cover it);
// bump SAVE_FORMAT only when a save truly cannot be read any more.
import { createSim, setRngState, rngState, dateLabel, population } from './sim.js';
import { upgradeSim } from './town.js';
import { newNames } from './names.js';
import { TOWN_RULES_ON } from './constants.js';

export const SAVE_FORMAT = 1;
export const SLOTS = 3;
const KEY = (slot) => `laketycoon.save.${slot}`;

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Run-length code for the lake's water mask (0/1 per cell): alternating run lengths, starting with a run of 0s. */
export function rle(mask) {
  const out = [];
  let cur = 0, run = 0;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ? 1 : 0;
    if (v === cur) run++; else { out.push(run); cur = v; run = 1; }
  }
  out.push(run);
  return out;
}
export function unrle(runs, n) {
  const m = new Uint8Array(n);
  let i = 0, v = 0;
  for (const r of runs) { if (v) m.fill(1, i, i + r); i += r; v ^= 1; }
  return m;
}

/** `site` = { lat, lon, size, dam, ft } from the site view. */
export function pack(game, site, lake, now = Date.now()) {
  const sim = game.sim;
  return {
    format: SAVE_FORMAT,
    savedAt: now,
    meta: { label: dateLabel(sim), pop: population(sim), cash: Math.round(sim.cash), lat: site.lat, lon: site.lon, name: game.names?.lake || '', over: sim.over || null },
    site: { lat: site.lat, lon: site.lon, size: site.size, ft: site.ft, dam: clone(site.dam) },
    lake: { water: rle(lake.water), level: lake.level, n: lake.water.length },
    plat: {
      frontageFt: game.frontageFt, priceFactor: game.priceFactor, depthFt: game.depthFt, noPublicRoad: game.noPublicRoad,
      unreachableLots: game.unreachableLots, leftOut: clone(game.leftOut),
      lots: clone(game.lots), segs: clone(game.segs), links: clone(game.links), runs: clone(game.runs),
      names: clone(game.names),
      filling: game.filling ? { ...clone({ ...game.filling, start: null, final: null }), start: rle(game.filling.start), final: rle(game.filling.final) } : null,
    },
    sim: {
      cash: sim.cash, day: sim.day, rates: clone(sim.rates), plants: clone(sim.plants), lineFt: clone(sim.lineFt),
      ledger: clone(sim.ledger), log: clone(sim.log), news: clone(sim.news), history: clone(sim.history), report: clone(sim.report), offers: clone(sim.offers),
      nextOffer: sim.nextOffer, negMonths: sim.negMonths, over: sim.over, rng: rngState(sim), town: clone(sim.town),
    },
  };
}

/** Is this save something this version can open? Returns null when fine, else a message for the player. */
export function problem(s) {
  if (!s || typeof s !== 'object' || !s.site || !s.sim || !s.plat || !s.lake) return 'This save is damaged.';
  if (s.format !== SAVE_FORMAT) return 'This save was made by a different version of the game and cannot be opened.';
  return null;
}

/** Put the saved town back: lots, roads and sim go straight into `game`. `hooks` are plan.js's applyPrices and
 *  syncServices; `damCost` and `acres` describe the lake for a save from before dam upkeep. Returns null on success, or a message for the player. */
export function apply(game, s, { applyPrices, syncServices, damCost = 0, acres = 0, rules = TOWN_RULES_ON }) {
  const bad = problem(s);
  if (bad) return bad;
  const p = clone(s.plat);
  const listed = p.lots.map((l) => l.listedMonths || 0);
  Object.assign(game, {
    frontageFt: p.frontageFt, priceFactor: p.priceFactor, depthFt: p.depthFt, noPublicRoad: p.noPublicRoad,
    unreachableLots: p.unreachableLots, leftOut: p.leftOut, lots: p.lots, segs: p.segs, links: p.links, runs: p.runs,
    growing: null, filling: p.filling ? { ...p.filling, start: unrle(p.filling.start, s.lake.n), final: unrle(p.filling.final, s.lake.n) } : null, // none in saves from before lakes could grow
    names: { ...newNames(), ...p.names }, // none in saves from before lakes had names
    phase: 'sell', sel: null, speed: 0, // always resumes paused
  });
  const sim = createSim({ cash: s.sim.cash, lots: game.lots, seed: 1 });
  game.lots.forEach((l, i) => { l.listedMonths = listed[i]; });
  const { rng, ...rest } = s.sim;
  Object.assign(sim, clone(rest));
  setRngState(sim, rng);
  upgradeSim(sim, { rules, damCost, acres });
  game.sim = sim;
  applyPrices();
  syncServices();
  return null;
}

// ---------- storage ----------
/** Slots as { slot, save } where save is the parsed save, null for an empty slot, or { broken: message }. */
export function listSaves() {
  const out = [];
  for (let slot = 1; slot <= SLOTS; slot++) {
    let save = null;
    try {
      const raw = localStorage.getItem(KEY(slot));
      if (raw) {
        save = JSON.parse(raw);
        if (!save?.meta) save = { broken: 'This save is damaged.' };
        else if (save.format !== SAVE_FORMAT) save = { broken: problem(save), meta: save.meta };
      }
    } catch { save = { broken: 'This save is damaged.' }; }
    out.push({ slot, save });
  }
  return out;
}
export const firstFreeSlot = () => listSaves().find((x) => !x.save)?.slot ?? null;
export function readSave(slot) {
  try { return JSON.parse(localStorage.getItem(KEY(slot))); } catch { return null; }
}
/** Returns null when stored, else why not (storage full, or blocked such as private browsing). */
export function writeSave(slot, s) {
  try { localStorage.setItem(KEY(slot), JSON.stringify(s)); return null; } catch { return 'Could not save: this browser is not letting the game store data (storage full or private mode).'; }
}
export function deleteSave(slot) { try { localStorage.removeItem(KEY(slot)); } catch { /* nothing to do */ } }
