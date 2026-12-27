import '@fontsource-variable/national-park';
import './style.css';
import './saveui.js';
import { createScoutMap } from './scout.js';
import { openSite, nearestTown } from './site.js';
import { gradeSite } from './grade.js';
import { gradeHtml, loadingHtml, errorHtml } from './gradecard.js';
import { loadData } from './data.js';

const $ = (id) => document.getElementById(id);
let picked = null;
const defaultMsg = $('sheet-msg').textContent;
const selectedMsg = () => nearestTown(picked.lat, picked.lon) || 'Spot selected.';

// Quick grade of the tapped spot: coarse terrain, about 400 KB, advisory only (scouting stays available).
let gradeToken = 0;
let gradeTimer = 0;
const grades = new Map(); // finished grades by position, so tapping the same spot again is free
async function showGrade(lat, lon) {
  const token = ++gradeToken;
  clearTimeout(gradeTimer);
  const el = $('grade');
  el.classList.remove('hidden');
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (grades.has(key)) { el.innerHTML = gradeHtml(grades.get(key)); return; }
  el.innerHTML = loadingHtml(0);
  gradeTimer = setTimeout(async () => { // a short wait, so quick repeat taps do not each start a download
    try {
      await loadData();
      const g = await gradeSite(lat, lon, { onProgress: (f) => token === gradeToken && (el.innerHTML = loadingHtml(f)) });
      grades.set(key, g);
      window.__lastGrade = g; // test hook
      if (token === gradeToken) el.innerHTML = gradeHtml(g);
    } catch (e) {
      console.error('grade', e);
      if (token === gradeToken) el.innerHTML = errorHtml;
    }
  }, 250);
}
const hideGrade = () => { gradeToken++; clearTimeout(gradeTimer); $('grade').classList.add('hidden'); };

const map = createScoutMap($('map'), {
  onPick(lat, lon) {
    picked = { lat, lon };
    $('sheet-msg').textContent = selectedMsg();
    $('scout-btn').disabled = false;
    showGrade(lat, lon);
  },
  onInvalid(msg) {
    hideGrade();
    picked = null;
    $('scout-btn').disabled = true;
    $('sheet-msg').textContent =
      msg || 'Iowa only for now. Tap inside the outline.';
  },
});

window.__map = map; // for tests

$('scout-btn').addEventListener('click', () => {
  if (!picked) return;
  screen('site');
  openSite(picked.lat, picked.lon);
});
const screen = (id) => { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id); };
$('new-lake').addEventListener('click', () => { screen('scout'); map.invalidateSize(); });
$('to-start').addEventListener('click', () => screen('start'));
$('to-main').addEventListener('click', () => { $('back').click(); screen('start'); }); // saves first (saveui.js)
$('back').addEventListener('click', () => {
  screen('scout');
  $('sheet-msg').textContent = picked ? selectedMsg() : defaultMsg;
  map.invalidateSize();
});

document.fonts?.load('600 11px "National Park Variable"').then(() => window.__site?.redraw()).catch(() => {}); // names on the map use the game's font

// Deep link for testing/sharing: #site=lat,lon opens that site directly.
const m = /site=(-?[\d.]+),(-?[\d.]+)/.exec(location.hash);
if (m) {
  picked = { lat: +m[1], lon: +m[2] };
  screen('site');
  openSite(picked.lat, picked.lon);
}
