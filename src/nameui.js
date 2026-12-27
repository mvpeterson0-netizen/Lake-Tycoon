// Asks for the lake's name and then its main road's, right after the land is bought (or when an unnamed saved game is opened).
import { game } from './plan.js';
import { data } from './data.js';
import { cleanName, lakeIdeas, roadIdeas, pageOf, escapeHtml, NAME_MAX } from './names.js';

const $ = (id) => document.getElementById(id);
const box = document.createElement('div');
box.className = 'naming';
box.hidden = true;
$('stage').append(box);
let step = null; // 'lake' | 'road'
let thenRoad = false, page = 0, done = () => {};
const town = () => game.dem?.town || '';
const ideas = () => (step === 'lake' ? lakeIdeas(town(), (game.dem.lat + game.dem.lon) * 1000, data.lakes?.map((l) => l.name).filter(Boolean)) : roadIdeas(game.names.lake));

/** Open the question. `what` is 'lake' or 'road'; naming the lake for the first time leads on to its road. */
export function askName(what, onDone) {
  step = what; page = 0; done = onDone || done;
  thenRoad = what === 'lake' && !game.names.road;
  show();
}
export function closeNaming() { step = null; box.hidden = true; }
/** After buying or opening a game: ask once. */
export function offerNames(onDone) {
  if (game.names.asked || game.phase !== 'sell' || game.sim?.over) return;
  game.speed = 0;
  askName(game.names.lake ? 'road' : 'lake', onDone);
}
function show() {
  const lake = step === 'lake', now = game.names[step];
  box.innerHTML = `<div class="ttl"><b>${lake ? 'Name your lake' : 'Name the main road'}</b>${lake ? '' : `<span>around ${escapeHtml(game.names.lake || 'the lake')}</span>`}</div>` +
    `<div class="name-row"><input id="name-in" type="text" maxlength="${NAME_MAX}" autocomplete="off" aria-label="${lake ? 'Lake name' : 'Road name'}" placeholder="Type a name or pick one" value="${escapeHtml(now)}"><button data-name="save"${now ? '' : ' disabled'}>${thenRoad && lake ? 'Next' : 'Save'}</button></div>` +
    `<div class="name-ideas">${pageOf(ideas(), page).map((n) => `<button class="ghost" data-idea="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('')}</div>` +
    '<div class="name-foot"><button class="ghost small" data-name="more">More names</button><button class="ghost small" data-name="later">Not now</button></div>';
  box.hidden = false;
}
function finish() {
  game.names.asked = true;
  closeNaming();
  done();
}
function save() {
  const name = cleanName($('name-in').value);
  if (!name) return;
  game.names[step] = name;
  if (step === 'lake' && thenRoad) { step = 'road'; page = 0; done(); show(); return; }
  finish();
}
box.addEventListener('pointerdown', (ev) => ev.stopPropagation());
box.addEventListener('input', () => { box.querySelector('[data-name=save]').disabled = !cleanName($('name-in').value); });
box.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') save(); });
box.addEventListener('click', (ev) => {
  const idea = ev.target.closest('[data-idea]');
  if (idea) { $('name-in').value = idea.dataset.idea; box.querySelector('[data-name=save]').disabled = false; return; }
  const act = ev.target.closest('[data-name]')?.dataset.name;
  if (act === 'save') save();
  if (act === 'more') { const typed = $('name-in').value; page++; show(); $('name-in').value = typed; box.querySelector('[data-name=save]').disabled = !cleanName(typed); }
  if (act === 'later') finish();
});
