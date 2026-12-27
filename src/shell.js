// The frame around a running town: the figures on top, the signs on the map, what stands above the bottom bar (a stop on the round, a lot, the
// build list) and the full screens. It keeps what is open and stops the clock while a question or a screen is up. The map itself, and what
// the buttons do, stay in site.js, which hands in the few things needed from it (initShell).
import { game, pickCard, money } from './plan.js';
import { icon, sign } from './icons.js';
import { stops, waiting, spotFor } from './todo.js';
import { hudHtml, peoplePage, lakePage, moneyPage, buildList } from './pages.js';
import { ui } from './townui.js';
import { legendHtml } from './lotstable.js';
import { escapeHtml } from './names.js';

const $ = (id) => document.getElementById(id);
const wide = () => innerWidth >= 700;
/** page: Lots, People, Lake, Money or null. sheet: 'stop', 'lot', 'build' or null. stop: the key of the stop being shown. held: the speed to go back to. */
const S = { page: null, tab: 'Cash', sheet: null, stop: null, at: 0, held: null, menu: false, list: [], told: new Set(), due: null };
let site = null, signs = [];

export const isOpen = () => !!(S.page || S.sheet || S.menu);
const coversMap = () => S.page && !(S.page === 'Lots' && wide());
/** The clock waits while something asks for an answer or hides the map, and goes on as before afterwards. */
function settle() {
  const wait = S.sheet === 'stop' || S.sheet === 'build' || S.menu || coversMap();
  if (wait && S.held == null) { S.held = game.speed; game.speed = 0; }
  else if (!wait && S.held != null) { game.speed = game.sim?.over ? 0 : S.held; S.held = null; }
}
/** Put everything away. `page`: the full screen as well. */
export function closeAll(page = true) {
  if (S.sheet === 'stop') game.sel = null;
  S.sheet = null; S.stop = null; S.menu = false;
  if (page) S.page = null;
  $('layers').classList.add('hidden');
  settle();
}
/** The player presses a speed: whatever was open goes away, except for pause. */
export function setSpeed(v) {
  if (v === 'fast') v = game.speed === 2 ? 4 : 2;
  if (+v === 0) { if (S.held != null) S.held = 0; game.speed = 0; return; }
  closeAll(!!coversMap());
  game.speed = +v;
}
export function openLot() { S.sheet = 'lot'; S.stop = null; S.menu = false; if (coversMap()) S.page = null; settle(); }
export function openPage(name, tab) {
  S.sheet = null; S.stop = null; S.menu = false;
  S.page = name;
  if (tab) S.tab = tab;
  settle();
  render();
  $('page-body').scrollTop = 0;
}
/** Where the buttons and links on any card lead. */
export function goTo(name) {
  if (['Lots', 'People', 'Lake', 'Money'].includes(name)) openPage(name, name === 'Money' ? 'Cash' : null);
  else if (['Cash', 'Loans', 'Grants', 'Rates'].includes(name)) openPage('Money', name);
  else if (name === 'Rules') { ui.rule ||= 'boats'; openPage('People'); showRules(); }
  else if (name === 'To do') openStops();
  else if (name === 'Build') { S.page = null; S.sheet = 'build'; S.stop = null; settle(); render(); }
  else if (name === 'Map') { closeAll(); render(); }
  site.draw();
}
export const showRules = () => $('rules')?.scrollIntoView({ block: 'start' });

// ---------- the round ----------
const now = () => S.list.find((s) => s.key === S.stop);
/** Go to a stop: the map first, then what it is about. */
export function openStops(key) {
  S.list = stops();
  const s = S.list.find((x) => x.key === key) || S.list[0];
  if (!s) return;
  Object.assign(S, { page: null, menu: false, sheet: 'stop', stop: s.key, at: S.list.indexOf(s) });
  settle();
  const { place } = s;
  game.sel = place?.lot != null ? { type: 'lot', id: place.lot } : place?.road ? { type: place.road.split('-')[0], id: +place.road.split('-')[1] } : null;
  site.refresh();
  $('sheet-stop').classList.remove('come'); void $('sheet-stop').offsetWidth; $('sheet-stop').classList.add('come');
  const p = spotFor(place, site.lake(), site.dam(), site.dem().n);
  if (p) site.fly(p, place.lot != null || place.road ? 11 : 7);
}
const step = (by) => { const n = S.list.length, i = S.list.findIndex((s) => s.key === S.stop); openStops(S.list[(i + by + n) % n].key); };
/** The next one that is waiting, or done. */
function later() {
  const next = S.list[S.list.findIndex((s) => s.key === S.stop) + 1];
  if (next && next.sign !== 'know') openStops(next.key); else { closeAll(); site.refresh(); }
}
/** At a month's end: what runs out this month is shown once, so nothing expires unseen. `now` false: after the report. */
export function lastCalls(open) {
  const s = stops().find((x) => x.months === 1 && x.sign !== 'know' && !S.told.has(x.key));
  if (!s) return;
  S.told.add(s.key);
  if (open) openStops(s.key); else S.due = s.key;
}
export function afterReport() { const k = S.due; S.due = null; if (k) openStops(k); }

// ---------- drawing ----------
const show = (id, on) => $(id).classList.toggle('hidden', !on);
function keepScroll(el, html) { const y = el.scrollTop; el.innerHTML = html; el.scrollTop = y; }
const NAV = [['Lots', 'lots'], ['People', 'people'], null, ['Lake', 'lake'], ['Money', 'money']];
function drawNav(n) {
  const home = S.page || S.sheet === 'build';
  $('nav').innerHTML = NAV.map((x) => (x ? `<button data-go="${x[0]}" ${S.page === x[0] ? 'aria-current="page"' : ''}>${icon(x[1], 22)}${x[0]}</button>` :
    home ? `<button class="mid" data-go="Map" aria-label="Back to the map${n ? `, ${n} waiting` : ''}">${icon('map', 24)}Map${n ? `<em>${n}</em>` : ''}</button>` : `<button class="mid build" data-go="Build">${icon('build', 24)}Build</button>`)).join('');
}
function drawPage() {
  show('page', S.page);
  $('site-body').classList.toggle('beside', S.page === 'Lots' && wide());
  if (!S.page) return;
  const all = game.lots.filter((l) => l.active), W = $('page').clientWidth, half = W >= 700 ? W / 2 : W;
  const p = S.page === 'Lots' ? { title: 'Lots', right: `<b>${all.filter((l) => l.sold).length}</b> of ${all.length} sold`, body: '' } : S.page === 'People' ? peoplePage() : S.page === 'Lake' ? lakePage(Math.floor(half)) : moneyPage(W >= 1000 ? W : Math.min(W, 900), S.tab, W >= 700 ? 5 : 3);
  $('page-head').innerHTML = `<h2>${p.title}</h2><span>${p.right}</span>`;
  $('page-tabs').innerHTML = (p.tabs || []).map((t) => `<button data-go="${t}" aria-pressed="${t === p.on}">${t}</button>`).join('');
  show('page-tabs', p.tabs);
  show('page-body', S.page !== 'Lots');
  $('lots-pane').hidden = S.page !== 'Lots';
  $('page-body').dataset.page = S.page;
  keepScroll($('page-body'), p.body);
}
function drawStop() {
  const s = now(), i = S.list.indexOf(s), n = waiting(S.list), idea = s.sign === 'know';
  $('sheet-stop').innerHTML = `<header><h2>${s.title}</h2><span>${s.time || ''}</span><button data-stop="back" aria-label="Previous">${icon('back', 18)}</button><b>${idea ? 'Idea' : `${i + 1} of ${n}`}</b><button data-stop="on" aria-label="Next">${icon('next', 18)}</button><button data-shut aria-label="Close">${icon('x', 17)}</button></header>${s.html ? `<div class="scroll">${s.html}</div>` : ''}`;
}
function drawNeeds(n) {
  const s = S.list[0], on = s && !S.page && !S.sheet && $('visit-page').classList.contains('hidden') && !site.busy();
  show('needs', on);
  if (on) $('needs').innerHTML = `${sign(s.sign, s.icon, 32)}<span><b>${s.title}</b>${s.time ? `, ${s.time}` : ''}</span><i class="${s.sign === 'know' ? 'ghost' : 'call'}">Take me there</i>${n > 1 ? `<b>1 of ${n}</b>` : ''}`;
}
/** How far above the middle of a lot its sign points, in map cells, so the house stays in view. */
const rise = (l) => (l?.poly ? 0.65 * (l.cy - Math.min(...l.poly.map((q) => q[1]))) : 0);
function drawSigns() {
  const at = new Set(), dem = site.dem();
  signs = S.list.map((s) => ({ s, p: spotFor(s.place, site.lake(), site.dam(), dem.n), up: s.place?.lot != null ? rise(game.lots[s.place.lot]) : 0 })).filter(({ s, p }) => { const k = p && p.join(); if (!p || at.has(k)) return false; at.add(k); return s; });
  $('signs').innerHTML = signs.map(({ s }) => `<button data-sign="${s.key}" class="${s.key === S.stop ? 'on' : ''}" aria-label="${escapeHtml(s.title)}">${sign(s.sign, s.icon, 38)}<svg aria-hidden="true" width="13" height="12" viewBox="0 0 14 13"><path d="M1 0h12L7 13Z" fill="#FF6B1F"/></svg></button>`).join('');
}
/** Called whenever the map moves. */
export function placeSigns(toScreen, box) {
  const on = game.phase === 'sell' && !site.busy();
  [...$('signs').children].forEach((el, i) => {
    const { p, up } = signs[i], [x, y] = toScreen(p[0], p[1] - up), out = !on || x < -10 || y < 0 || x > box.w + 10 || y > box.h + 50;
    el.style.display = out ? 'none' : '';
    if (!out) el.style.transform = `translate(${Math.round(x - 22)}px, ${Math.round(y - 52)}px)`;
  });
}
export function drawHud() {
  if (game.phase !== 'sell' || !game.sim?.town) return;
  $('hud').innerHTML = hudHtml(site.dem(), site.lake());
}
export function drawClock() {
  const c = $('clock'), v = S.held != null ? 0 : game.speed;
  for (const b of c.querySelectorAll('[data-speed]')) {
    const id = b.dataset.speed, on = id === 'fast' ? v >= 2 : +id === v;
    b.setAttribute('aria-pressed', on);
    if (id === 'fast') b.innerHTML = `${icon('ff', 20)}${v >= 2 ? `<small>${v}x</small>` : ''}`;
  }
}
/** Everything in the frame, for today's numbers. */
export function render() {
  const live = game.phase === 'sell' && !!game.sim?.town;
  for (const id of ['hud', 'nav', 'clock']) show(id, live);
  if (!live) { for (const id of ['page', 'sheet-stop', 'sheet-lot', 'sheet-build', 'needs', 'menu']) show(id, false); $('signs').innerHTML = ''; signs = []; $('site-body').classList.remove('beside'); return; }
  S.list = stops();
  if (S.sheet === 'stop' && !now()) { // dealt with: on to the next one that waits
    const next = S.list[Math.min(S.at, waiting(S.list) - 1)];
    if (next) { queueMicrotask(() => openStops(next.key)); return; }
    closeAll();
  }
  const n = waiting(S.list), s = now(), card = S.sheet === 'lot' || (S.sheet === 'stop' && s.card);
  if (S.sheet === 'lot' && !game.sel) S.sheet = null;
  drawHud(); drawClock(); drawNav(n); drawPage(); drawNeeds(n); drawSigns();
  show('sheet-stop', S.sheet === 'stop'); show('sheet-lot', card && game.sel); show('sheet-build', S.sheet === 'build');
  $('sheet-lot').classList.toggle('under', S.sheet === 'stop');
  if (S.sheet === 'stop') drawStop();
  if (S.sheet === 'build') { const el = $('sheet-build'), y = el.querySelector('.scroll')?.scrollTop || 0; el.innerHTML = `<header><h2>Build</h2><span>Cash ${money(game.sim.cash)}</span><button data-shut aria-label="Close">${icon('x', 17)}</button></header><div class="scroll">${buildList()}</div>`; el.querySelector('.scroll').scrollTop = y; }
  if (card && document.activeElement?.id !== 'lot-price') keepScroll($('sell-pick'), pickCard());
  show('menu', S.menu);
  $('tagkey').innerHTML = legendHtml();
}

// ---------- buttons ----------
export function initShell(hooks) {
  site = hooks;
  $('page').innerHTML = '<header id="page-head"></header><div id="page-tabs" class="tabrow"></div><div id="page-body"></div>';
  $('layers-btn').innerHTML = icon('layers', 21);
  $('sheet-lot').querySelector('[data-shut]').innerHTML = icon('x', 17);
  for (const [v, name] of [['0', 'pause'], ['1', 'play']]) $('clock').querySelector(`[data-speed="${v}"]`).innerHTML = icon(name, 20);
  $('layers-btn').addEventListener('click', () => { const on = $('layers').classList.toggle('hidden'); $('layers-btn').setAttribute('aria-expanded', !on); });
  $('needs').addEventListener('click', () => openStops());
  $('signs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-sign]'); if (b) openStops(b.dataset.sign); });
  $('hud').addEventListener('click', (ev) => { if (ev.target.closest('#menu-btn')) { S.menu = !S.menu; settle(); render(); } });
  $('site').addEventListener('click', (ev) => {
    const go = ev.target.closest('[data-go]'), st = ev.target.closest('[data-stop]');
    if (go) { S.menu = false; goTo(go.dataset.go); }
    else if (st) { if (st.dataset.stop === 'next') later(); else step(st.dataset.stop === 'on' ? 1 : -1); }
    else if (ev.target.closest('[data-shut]')) { if (S.sheet === 'lot') game.sel = null; closeAll(false); site.refresh(); }
  });
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && isOpen()) { closeAll(); site.refresh(); } });
  let was = wide(), W = innerWidth;
  addEventListener('resize', () => { if (innerWidth === W) return; W = innerWidth; if (was !== wide()) { was = wide(); settle(); } render(); });
}
export function resetShell() { Object.assign(S, { page: null, sheet: null, stop: null, held: null, menu: false, due: null, list: [] }); S.told.clear(); }
