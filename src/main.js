import './style.css';
import './saveui.js';
import { createScoutMap } from './scout.js';
import { openSite, nearestTown } from './site.js';
import { gradeSite } from './grade.js';
import { gradeHtml, loadingHtml, errorHtml } from './gradecard.js';
import { loadData } from './data.js';
import { askGrant, gradeCame } from './grantui.js';
import { setGrant, resetGame } from './plan.js';

const $ = (id) => document.getElementById(id);
let picked = null;
const defaultMsg = $('sheet-msg').textContent;
const selectedMsg = () => nearestTown(picked.lat, picked.lon) || 'Spot selected.';

// Quick grade of the tapped spot: coarse terrain, about 400 KB, advisory only (scouting stays available).
let gradeToken = 0;
let gradeTimer = 0;
const grades = new Map(); // finished grades by position, so tapping the same spot again is free
const keyOf = (lat, lon) => `${lat.toFixed(4)},${lon.toFixed(4)}`;
async function showGrade(lat, lon) {
  const token = ++gradeToken;
  clearTimeout(gradeTimer);
  const el = $('grade');
  el.classList.remove('hidden');
  const key = keyOf(lat, lon);
  if (grades.has(key)) { el.innerHTML = gradeHtml(grades.get(key)); return; }
  el.innerHTML = loadingHtml(0);
  gradeTimer = setTimeout(async () => { // a short wait, so quick repeat taps do not each start a download
    try {
      await loadData();
      const g = await gradeSite(lat, lon, { onProgress: (f) => token === gradeToken && (el.innerHTML = loadingHtml(f)) });
      grades.set(key, g);
      window.__lastGrade = g; // test hook
      if (token === gradeToken) { el.innerHTML = gradeHtml(g); gradeCame(g); }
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
  const { lat, lon } = picked;
  resetGame(); // the last game is saved; a new one starts with its grant
  askGrant({ grade: grades.get(keyOf(lat, lon)), go: 'Start with' }, (id) => {
    setGrant(id);
    $('scout').classList.add('hidden');
    $('site').classList.remove('hidden');
    openSite(lat, lon);
  });
});
$('back').addEventListener('click', () => {
  $('site').classList.add('hidden');
  $('scout').classList.remove('hidden');
  $('sheet-msg').textContent = picked ? selectedMsg() : defaultMsg;
  map.invalidateSize();
});

// Deep link for testing/sharing: #site=lat,lon opens that site directly.
const m = /site=(-?[\d.]+),(-?[\d.]+)/.exec(location.hash);
if (m) {
  picked = { lat: +m[1], lon: +m[2] };
  $('scout').classList.add('hidden');
  $('site').classList.remove('hidden');
  openSite(picked.lat, picked.lon);
}
