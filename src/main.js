import './style.css';
import './saveui.js';
import { createScoutMap } from './scout.js';
import { openSite } from './site.js';

const $ = (id) => document.getElementById(id);
let picked = null;
const defaultMsg = $('sheet-msg').textContent;
const selectedMsg = () => `Selected ${picked.lat.toFixed(3)}, ${picked.lon.toFixed(3)}.`;

const map = createScoutMap($('map'), {
  onPick(lat, lon) {
    picked = { lat, lon };
    $('sheet-msg').textContent = selectedMsg();
    $('scout-btn').disabled = false;
  },
  onInvalid(msg) {
    picked = null;
    $('scout-btn').disabled = true;
    $('sheet-msg').textContent =
      msg || 'Version one only covers Iowa. Tap inside the outlined area.';
  },
});

window.__map = map; // for tests

$('scout-btn').addEventListener('click', () => {
  if (!picked) return;
  $('scout').classList.add('hidden');
  $('site').classList.remove('hidden');
  openSite(picked.lat, picked.lon);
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
