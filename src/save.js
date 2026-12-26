// Saving and loading a game on the player's own device (localStorage, no accounts).
// No screen code here, and nothing that needs a browser except localStorage (so it runs in node tests). A save holds what the PLAYER decided and what the sim has done, not the terrain:
// on load the terrain, lake and lot layout are rebuilt from the saved spot and dam, then checked against
// a fingerprint. If a later version of the game lays the lots out differently, the save is refused with a
// clear message instead of loading a broken town.
import { createSim, rngState, setRngState, dateLabel, population } from './sim.js';

export const SAVE_FORMAT = 1;
export const SLOTS = 3;
const KEY = (slot) => `laketycoon.save.${slot}`;

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** What the rebuilt plat must match: a cheap fingerprint of the layout. */
export function fingerprint(game, lake) {
  return {
    lots: game.lots.length, segs: game.segs.length, links: game.links.length,
    value: Math.round(game.lots.reduce((a, l) => a + l.suggested, 0)),
    acres: Math.round((lake?.acres || 0) * 10),
  };
}

/** `site` = { lat, lon, size, dam, ft } from the site view. */
export function pack(game, site, lake, now = Date.now()) {
  const sim = game.sim;
  return {
    format: SAVE_FORMAT,
    savedAt: now,
    meta: { label: dateLabel(sim), pop: population(sim), cash: Math.round(sim.cash), lat: site.lat, lon: site.lon, over: sim.over || null },
    site: { lat: site.lat, lon: site.lon, size: site.size, ft: site.ft, dam: clone(site.dam) },
    game: { frontageFt: game.frontageFt, priceFactor: game.priceFactor },
    plat: fingerprint(game, lake),
    lots: game.lots.map((l) => ({ sold: !!l.sold, soldFor: l.soldFor, home: clone(l.home), listed: l.listedMonths || 0, custom: l.custom ?? null })),
    segs: game.segs.map((s) => ({ planned: s.planned, built: !!s.built, water: !!s.water, power: !!s.power })),
    links: game.links.map((l) => ({
      planned: l.planned, built: !!l.built, water: !!l.water, power: !!l.power,
      pts: clone(l.pts), parent: clone(l.parent), via: clone(l.via), join: clone(l.join), ctrlIdx: clone(l.ctrlIdx),
      lengthFt: l.lengthFt, newLengthFt: l.newLengthFt, autoDropped: clone(l.autoDropped) ?? null,
    })),
    sim: {
      cash: sim.cash, day: sim.day, rates: clone(sim.rates), plants: clone(sim.plants), lineFt: clone(sim.lineFt),
      ledger: clone(sim.ledger), history: clone(sim.history), report: clone(sim.report), offers: clone(sim.offers),
      nextOffer: sim.nextOffer, negMonths: sim.negMonths, over: sim.over, rng: rngState(sim),
    },
  };
}

/** Is this save something this version can open? Returns null when fine, else a message for the player. */
export function problem(s) {
  if (!s || typeof s !== 'object' || !s.site || !s.sim || !Array.isArray(s.lots)) return 'This save is damaged.';
  if (s.format !== SAVE_FORMAT) return 'This save was made by a different version of the game and cannot be opened.';
  return null;
}

/** After the terrain, lake and lots are rebuilt from the save: check they match, then lay the player's state on top.
 *  `hooks` are plan.js's computeActive, applyPrices and syncServices. Returns null on success, or a message. Leaves `game` half-filled on failure, so the caller starts over. */
export function apply(game, s, lake, { computeActive, applyPrices, syncServices }) {
  const bad = problem(s);
  if (bad) return bad;
  const now = fingerprint(game, lake);
  if (Object.keys(now).some((k) => now[k] !== s.plat[k])) {
    return 'This save was made by an older version, and the lake and lots no longer lay out the same way, so it cannot be opened.';
  }
  game.frontageFt = s.game.frontageFt;
  game.priceFactor = s.game.priceFactor;
  s.segs.forEach((x, i) => Object.assign(game.segs[i], { planned: x.planned, built: x.built, water: x.water, power: x.power }));
  s.links.forEach((x, i) => Object.assign(game.links[i], clone(x)));
  computeActive();
  game.phase = 'sell';
  game.sel = null;
  game.speed = 0; // always resumes paused
  const sim = createSim({ cash: s.sim.cash, lots: game.lots, seed: 1 });
  s.lots.forEach((x, i) => {
    const l = game.lots[i];
    l.sold = x.sold; l.soldFor = x.soldFor; l.home = clone(x.home); l.listedMonths = x.listed; l.custom = x.custom;
  });
  const { rng, ...rest } = s.sim;
  Object.assign(sim, clone(rest));
  setRngState(sim, rng);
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
