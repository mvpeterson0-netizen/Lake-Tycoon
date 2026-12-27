// The start screen (go on with a lake, a new one, the saved ones) and the Save button in the game menu.
// All the rules live in save.js; this file only wires clicks, autosave and the two screens together.
import { game, money } from './plan.js';
import { siteState, resumeSite, nearestTown } from './site.js';
import { loadData } from './data.js';
import { sampleMark } from './lakemark.js';
import { pack, listSaves, firstFreeSlot, readSave, writeSave, deleteSave, problem } from './save.js';

const $ = (id) => document.getElementById(id);
let slot = null; // the slot this game saves to
let lastKey = '';
const keyOf = () => `${game.sim.day}|${Math.round(game.sim.cash)}`;
let note = '';

const place = (m, n) => m.name || (m.lat != null && nearestTown(m.lat, m.lon)) || `Game ${n}`;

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
  if (slot == null) return 'All 3 save slots are full.';
  const why = writeSave(slot, pack(game, site, site.lake));
  if (!why) lastKey = keyOf();
  if (why) btn.textContent = 'Not saved!';
  else if (btn.textContent === 'Not saved!') btn.textContent = 'Save';
  return why;
}

const btn = $('save');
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

// Buying the land starts a game that gets saved, so a free slot is needed first: if all are full, ask which to replace.
const pick = el('div', 'slotpick');
pick.hidden = true;
$('stage').append(pick);
function showPicker() {
  pick.replaceChildren(el('div', 'saves-note', 'All 3 save slots are full. Replace one:'));
  for (const { slot: n, save } of listSaves()) {
    const m = save.meta || {};
    const row = el('div', 'save-row');
    row.append(el('span', 'save-slot', place(m, n)), el('span', 'save-main', save.broken ? `${m.label || 'Old save'}, unreadable` : `${m.label}, ${m.pop} people, ${money(m.cash)}`));
    const b = el('button', null, 'Replace');
    b.type = 'button';
    b.addEventListener('click', () => { deleteSave(n); pick.hidden = true; $('buy').click(); });
    row.append(b);
    pick.append(row);
  }
  const c = el('button', 'ghost', 'Cancel');
  c.type = 'button';
  c.addEventListener('click', () => { pick.hidden = true; });
  pick.append(c);
  pick.hidden = false;
}
$('buy').addEventListener('click', (ev) => {
  if (game.growing || firstFreeSlot() != null) return; // a bigger lake is part of a game that has its slot
  ev.stopImmediatePropagation();
  showPicker();
}, true);

document.addEventListener('lt:bought', () => {
  pick.hidden = true;
  slot = firstFreeSlot();
  const why = slot == null ? 'No free save slot.' : saveNow();
  if (why) showToast(`${why} This game is not saved.`);
});
document.addEventListener('lt:save', () => saveNow()); // before a bigger lake is planned, and once it is paid for
// Autosave: every few seconds while the clock moves, and whenever the page is left or hidden.
setInterval(() => {
  if (game.phase === 'sell' && game.sim && !$('site').classList.contains('hidden') && keyOf() !== lastKey && !game.sim.over) saveNow();
}, 5000);
for (const ev of ['pagehide', 'visibilitychange']) {
  window.addEventListener(ev, () => { if (ev === 'pagehide' || document.hidden) saveNow(); });
}
$('back').addEventListener('click', () => { saveNow(); renderList(); }, true);

// ---------- start screen ----------
$('start-lake').innerHTML = sampleMark();
const box = $('saves');
let listed = false; // the saved lakes are open
$('saved').addEventListener('click', () => { listed = !listed; renderList(); });
$('resume').addEventListener('click', () => open(+$('resume').dataset.slot));
/** The latest game that can go on, as the first button. */
function renderResume(all) {
  const last = all.filter(({ save }) => !save.broken).sort((a, b) => (b.save.savedAt || 0) - (a.save.savedAt || 0))[0], b = $('resume');
  b.hidden = !last;
  if (!last) return;
  const m = last.save.meta;
  b.dataset.slot = last.slot;
  b.replaceChildren(el('b', null, place(m, last.slot)), el('span', null, `${m.label}, ${m.pop} people, ${money(m.cash)}${m.over ? ', over' : ''}`));
}
const armed = new Set(); // slots whose delete button has been pressed once

function renderList() {
  const all = listSaves().filter((x) => x.save);
  renderResume(all);
  $('saved').disabled = !all.length;
  $('saved').setAttribute('aria-expanded', listed);
  box.hidden = !(listed && all.length) && !note;
  box.replaceChildren();
  if (note) box.append(el('div', 'saves-note', note));
  for (const { slot: n, save } of all) {
    const row = el('div', 'save-row');
    const m = save.meta || {};
    row.append(el('span', 'save-slot', place(m, n)));
    row.append(el('span', 'save-main', save.broken ? `${m.label || 'Old save'}. ${save.broken}` : `${m.label}, ${m.pop} people, ${money(m.cash)}${m.over ? ', over' : ''}`));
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
  $('start').classList.add('hidden');
  $('site').classList.remove('hidden');
  const r = await resumeSite(s);
  if (!r.ok) {
    $('site').classList.add('hidden');
    $('start').classList.remove('hidden');
    note = r.why;
    renderList();
    return;
  }
  slot = n;
  lastKey = keyOf();
}
renderList();
loadData().then(renderList).catch(() => {}); // town names for the list
