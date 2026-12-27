// How numbers are written in tables, cards and the reasons kept with each payment. No screen code.
export const fmt = (v, d = 0) => v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
/** Short money, as in the tables: $450, $2.1k, $45k, $1.33M. */
export const money = (v) => {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  if (a >= 999500) return `${s}$${fmt(a / 1e6, a < 99.5e6 ? 2 : 0)}M`;
  if (a >= 9950) return `${s}$${fmt(Math.round(a / 1000))}k`;
  return a >= 1000 ? `${s}$${(a / 1000).toFixed(1).replace('.0', '')}k` : `${s}$${fmt(Math.round(a))}`;
};
/** The same without the dollar sign, for the number written on a lot: 45k, 1.2M. */
export const short = (v) => money(v).replace('$', '');
/** Money to the dollar, for equations: $2,648. Cents only for small unit prices, such as $0.10 a foot. */
export const exact = (v) => `${v < 0 ? '-' : ''}$${fmt(Math.abs(v), Math.abs(v) < 10 && Math.abs(v) % 1 > 0.004 ? 2 : 0)}`;
/** A share as a percentage with no needless zeros: 0.5%, 12%. */
export const percent = (v, d = 2) => `${+(v * 100).toFixed(d)}%`;
export const count = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
/** The game's one font, for text drawn on the map. */
export const FONT = '"National Park Variable", system-ui, sans-serif';
