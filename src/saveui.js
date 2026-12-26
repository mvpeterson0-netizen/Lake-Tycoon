// Small on-screen part of saving: a "Saved games" list on the map screen and a Save button in the site header.
// All the rules live in save.js; this file only wires clicks, autosave and the two screens together.
import { game, money } from './plan.js';
import { siteState, resumeSite } from './site.js';
import { pack, listSaves, firstFreeSlot, readSave, writeSave, deleteSave, problem } from './save.js';

const $ = (id) => document.getElementById(id);
let slot = null; // the slot this game saves to
let lastKey = '';
const keyOf = () => `${game.sim.day}|${Math.round(game.sim.cash)}`;
let note = '';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ---------- saving ----------
/** Save the running game to its slot. Returns null when saved or when there is nothing to save; else a message. */
export function saveNow() {
  const site = siteState();
  if (!site || !game.sim) return null;
  if (slot == null) slot = firstFreeSlot();
  if (slot == null) return 'All 3 save slots are full. Delete one on the map screen to save this game.';
  const why = writeSave(slot, pack(game, site, site.lake));
  if (!why) lastKey = keyOf();
  return why;
}

const btn = el('button', 'save-btn', 'Save');
btn.type = 'button';
btn.hidden = true;
$('cash').before(btn);
btn.addEventListener('click', () => {
  const why = saveNow();
  btn.textContent = why ? 'Not saved' : 'Saved';
  btn.title = why || '';
  if (why) showToast(why);
  setTimeout(() => { btn.textContent = 'Save'; }, 1500);
});
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 4000);
}

document.addEventListener('lt:bought', () => {
  slot = firstFreeSlot();
  if (slot == null) showToast('All 3 save slots are full, so this game is not being saved. Delete one on the map screen.');
  else saveNow();
  btn.hidden = false;
});
// Autosave: every few seconds while the clock moves, and whenever the page is left or hidden.
setInterval(() => {
  btn.hidden = !(game.phase === 'sell' && game.sim);
  if (!btn.hidden && keyOf() !== lastKey && !game.sim.over) saveNow();
}, 5000);
for (const ev of ['pagehide', 'visibilitychange']) {
  window.addEventListener(ev, () => { if (ev === 'pagehide' || document.hidden) saveNow(); });
}
$('back').addEventListener('click', () => { saveNow(); renderList(); }, true);

// ---------- map screen list ----------
const box = el('div', 'saves');
box.hidden = true;
$('sheet').before(box);
const armed = new Set(); // slots whose delete button has been pressed once

function renderList() {
  const all = listSaves().filter((x) => x.save);
  box.hidden = !all.length && !note;
  box.replaceChildren();
  if (note) box.append(el('div', 'saves-note', note));
  for (const { slot: n, save } of all) {
    const row = el('div', 'save-row');
    const m = save.meta || {};
    row.append(el('span', 'save-slot', `#${n}`));
    row.append(el('span', 'save-main', save.broken ? `${m.label || 'Old save'} · ${save.broken}` : `${m.label} · pop ${m.pop} · ${money(m.cash)}${m.over ? ' · over' : ''}`));
    row.append(el('span', 'save-where', m.lat != null ? `${m.lat.toFixed(2)}, ${m.lon.toFixed(2)}` : ''));
    if (!save.broken) {
      const go = el('button', null, 'Continue');
      go.type = 'button';
      go.addEventListener('click', () => open(n));
      row.append(go);
    }
    const del = el('button', 'ghost', armed.has(n) ? 'Delete?' : '✕');
    del.type = 'button';
    del.setAttribute('aria-label', `Delete save ${n}`);
    del.addEventListener('click', () => {
      if (!armed.has(n)) { armed.add(n); renderList(); setTimeout(() => { armed.delete(n); renderList(); }, 3000); return; }
      armed.delete(n);
      if (slot === n) slot = null;
      deleteSave(n);
      renderList();
    });
    row.append(del);
    box.append(row);
  }
}

async function open(n) {
  note = '';
  const s = readSave(n);
  const bad = problem(s);
  if (bad) { note = bad; renderList(); return; }
  $('scout').classList.add('hidden');
  $('site').classList.remove('hidden');
  const r = await resumeSite(s);
  if (!r.ok) {
    $('site').classList.add('hidden');
    $('scout').classList.remove('hidden');
    note = r.why;
    renderList();
    return;
  }
  slot = n;
  lastKey = keyOf();
  btn.hidden = false;
}
renderList();

