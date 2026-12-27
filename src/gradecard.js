// The grade card under the Iowa map: what the tapped spot is good for, in a few lines.
import { gradeWord, MIN_LAKE_ACRES, smallestGrant } from './gradecalc.js';
import { STARTER_GRANTS } from './constants.js';

const fmt = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const mil = (v) => `$${fmt(v / 1e6, 1)}M`;
/** Round so the numbers do not pretend to be exact: acres to the nearest 1, 5 or 10; lots to the nearest 5 or 10. */
const roughAcres = (a) => (a < 20 ? Math.round(a) : a < 100 ? Math.round(a / 5) * 5 : Math.round(a / 10) * 10);
const money = (a) => fmt(a < 200 ? roughAcres(a) : Math.round(a / 100) * 100);
const roughLots = (n) => (n < 30 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10);

export const loadingHtml = (pct) => `<div class="g-load">Grading this spot&hellip; ${pct ? `${Math.round(pct * 100)}%` : ''}</div>`;
export const errorHtml = '<div class="g-load">Could not load terrain to grade this spot. You can still scout it.</div>';

/** Meter: how much of the grant the cheapest useful lake takes. */
function meter(cost, grant) {
  const f = cost / grant;
  const tone = f > 1 ? 'bad' : f > 0.75 ? 'ok' : 'good';
  return `<div class="g-meter ${tone}" role="img" aria-label="The cheapest useful lake costs ${Math.round(f * 100)} percent of the grant"><div class="g-fill" style="width:${Math.min(100, f * 100)}%"></div></div>`;
}

const tr = (k, v, cls = '') => `<tr><th>${k}</th><td class="${cls}">${v}</td></tr>`;

const river = (r) => (r.spill > 0 ? tr('River spillway', `${mil(r.spill)}, drains ${fmt(r.sqmi)} sq mi`) : '');

export function gradeHtml(g) {
  const w = gradeWord(g);
  const head = `<div class="g-head"><b class="g-word ${w.tone}">${w.word}</b><span class="g-est">est.</span></div>`;
  if (g.status === 'existing-lake') return `${head}<p class="g-line">On an existing lake. Tap nearby land or a stream.</p>`;
  if (g.status === 'no-lake') return `${head}<p class="g-line">No dam here makes a ${MIN_LAKE_ACRES}+ ac lake.</p>`;
  const s = g.starter;
  const lo = s.status === 'edge' ? '&ge;' : '';
  if (g.status === 'too-costly') {
    const need = smallestGrant(g.rows);
    return `${head}<table class="g-tab">${tr('Smallest lake', `${lo}${fmt(roughAcres(s.acres))} ac, ${fmt(s.ft)} ft dam`)}${tr('Cost', `${lo}${mil(s.total)} of ${mil(g.grant)}`, 'bad')}${river(s)}${need ? tr('Needs at least', `${need.name}, $${need.amount / 1e6}M`) : tr('Biggest grant', `$${STARTER_GRANTS.at(-1).amount / 1e6}M, not enough`, 'bad')}</table>${meter(s.total, g.grant)}`;
  }
  const a = g.afford, t = g.at10;
  const rows = [
    tr(`$${g.grant / 1e6}M grant buys`, `${a.open ? '&ge;' : '~'}${fmt(roughAcres(a.acres))} ac, ~${fmt(roughLots(a.lots))} lots`),
    tr('Dam, shore', `&le;${fmt(Math.round(a.ft))} ft, ${fmt(a.shoreMi, 1)} mi`),
    tr('Cheapest lake', `${lo}${mil(s.total)} of ${mil(g.grant)}`),
    river(s),
    t ? tr('10 ft dam', `${t.status === 'edge' ? '&ge;' : ''}${mil(t.total)}${t.total > g.budget ? ' over' : ''}`, t.total > g.budget ? 'bad' : '') : '',
  ].join('');
  const order = { downstream: 0, taller: 1, dig: 2 };
  const names = { taller: (o) => `Taller dam, ${fmt(o.ft)} ft`, downstream: (o) => `Dam downstream ${o.stage}, ${fmt(o.ft)} ft`, dig: () => 'Dig the shore (rough)' };
  const grows = [...(g.options || [])].sort((x, y) => order[x.how] - order[y.how] || (x.stage || 0) - (y.stage || 0)).map((o) => `<tr><th>${names[o.how](o)}</th><td>${o.open ? '&ge;' : ''}${money(o.acres)} ac &middot; ${fmt(roughLots(o.lots))} lots &middot; +${mil(o.cost)}</td></tr>`).join('');
  const growth = `<tr class="g-sec"><th colspan="2">Growth later: ${g.grow ? ['Limited', 'Some', 'High'][g.grow.tier] : 'Limited'}</th></tr>${grows}`;
  return `${head}<table class="g-tab">${rows}${growth}</table>${meter(s.total, g.grant)}`;
}
