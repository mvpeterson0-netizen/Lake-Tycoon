// The grade card under the Iowa map: what the tapped spot is good for, in a few lines.
import { gradeWord, MIN_LAKE_ACRES } from './gradecalc.js';

const fmt = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const mil = (v) => `$${fmt(v / 1e6, 1)}M`;
/** Round so the numbers do not pretend to be exact: acres to the nearest 1, 5 or 10; lots to the nearest 5 or 10. */
const roughAcres = (a) => (a < 20 ? Math.round(a) : a < 100 ? Math.round(a / 5) * 5 : Math.round(a / 10) * 10);
const roughLots = (n) => (n < 30 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10);

export const loadingHtml = (pct) => `<div class="g-load">Grading this spot&hellip; ${pct ? `${Math.round(pct * 100)}%` : ''}</div>`;
export const errorHtml = '<div class="g-load">Could not load terrain to grade this spot. You can still scout it.</div>';

/** Meter: how much of the grant the cheapest useful lake takes. */
function meter(cost, grant) {
  const f = cost / grant;
  const tone = f > 1 ? 'bad' : f > 0.75 ? 'ok' : 'good';
  return `<div class="g-meter ${tone}" role="img" aria-label="The cheapest useful lake costs ${Math.round(f * 100)} percent of the grant"><div class="g-fill" style="width:${Math.min(100, f * 100)}%"></div></div>`;
}

export function gradeHtml(g) {
  const w = gradeWord(g);
  const head = `<div class="g-head"><b class="g-word ${w.tone}">${w.word}</b><span class="g-est">estimate</span></div>`;
  const fine = '<p class="g-fine">Quick estimate from coarse terrain. Scouting the spot shows the exact numbers.</p>';
  if (g.status === 'existing-lake') {
    return `${head}<p class="g-line">This spot is on an existing lake. Tap the land beside it, or a stream above or below it.</p>`;
  }
  if (g.status === 'no-lake') {
    return `${head}<p class="g-line">No dam here makes a lake of ${MIN_LAKE_ACRES}+ acres. Look for a low, narrow valley or a creek.</p>${fine}`;
  }
  const s = g.starter;
  const atLeast = s.status === 'edge' ? 'at least ' : '';
  if (g.status === 'too-costly') {
    const small = `${s.status === 'edge' ? 'over ' : ''}${fmt(roughAcres(s.acres))} acres, ${fmt(s.ft)} ft dam`;
    const why = s.total > g.grant ? `The starter grant is ${mil(g.grant)}.` : `That leaves too little of the ${mil(g.grant)} grant for roads.`;
    return `${head}<p class="g-line">The smallest lake here (${small}) costs ${atLeast}${mil(s.total)}. ${why}</p>${meter(s.total, g.grant)}${fine}`;
  }
  const a = g.afford, t = g.at10;
  const line10 = t
    ? `<p class="g-sub">The game's 10 ft starter dam here: ${t.status === 'edge' ? 'at least ' : ''}${mil(t.total)}${t.total > g.budget ? ' <b class="bad">(over the grant)</b>' : ''}.</p>`
    : '';
  return `${head}
    <p class="g-line">The ${mil(g.grant)} grant buys about <b>${fmt(roughAcres(a.acres))} acres</b>${a.open ? ' or more' : ''} and <b>~${fmt(roughLots(a.lots))} lots</b>.</p>
    <p class="g-sub">Dam up to ~${fmt(Math.round(a.ft))} ft, shoreline ~${fmt(a.shoreMi, 1)} mi. Cheapest useful lake: ${atLeast}${mil(s.total)}.</p>
    ${meter(s.total, g.grant)}${line10}${fine}`;
}
