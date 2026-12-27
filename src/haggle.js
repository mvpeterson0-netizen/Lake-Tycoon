// Talking a buyer up when an offer comes in below the asking price. No screen code.
//   offer.talk = { fam (the household that signs), kind (BUYERS), first (what they opened with), top (the most they would pay: never shown),
//     left (counters they will still sit through), last (what the player asked last), said ('open' | 'up' | 'firm'), trees (the player offered shade trees) }
//   offer.down   share paid when signing, when it is more than usual
// The rules the player can count on: a counter at or under their limit is taken at once; one above it uses up a round and brings a better
// offer; far above it uses up two; when the rounds run out they leave. What they say about themselves is true and hints at the limit.
// Names and limits come from chance(), not from the town's dice, so a game in which nobody haggles stays the same.
import { BUYERS, HAGGLE, OFFER_TOP } from './constants.js';
import { tell } from './simbase.js';
import { chance, newFamily, treesCost } from './household.js';

const to100 = (v) => Math.round(v / 100) * 100;
/** The price above which nobody would go: the asking price, or a bit over the suggested one when that is less. */
const ceiling = (sim, o) => o.lots.reduce((a, id) => a + Math.min(sim.lots[id].price, sim.lots[id].suggested * OFFER_TOP), 0);
export const canHaggle = (o) => !!o.talk && o.talk.left > 0;
export const offerOf = (sim, id) => sim.offers.find((o) => o.id === id);

/** Put a household behind an offer below asking. */
export function openTalk(sim, o) {
  if (!sim.town || o.talk || o.friend || o.total >= o.asking || !o.lots.length) return;
  let kind = 'bulk';
  if (o.type !== 'bulk') {
    const kinds = Object.entries(BUYERS);
    let w = chance(sim) * kinds.reduce((a, [, b]) => a + b.weight, 0);
    kind = (kinds.find(([, b]) => (w -= b.weight) < 0) || kinds[0])[0];
  }
  const B = BUYERS[kind], room = Math.max(0, ceiling(sim, o) - o.total), share = B.share[0] + chance(sim) * (B.share[1] - B.share[0]);
  // a buyer of several lots builds for others: each lot gets its own household when it is sold
  o.talk = { kind, fam: kind === 'bulk' ? null : newFamily(sim), n: newFamily(sim).n, first: o.total, top: to100(o.total + room * share), left: B.rounds, last: null, said: 'open' };
  if (o.talk.fam) o.talk.n = o.talk.fam.n;
}
/** Spread a new total over the lots in the offer. */
function setTotal(o, total) {
  const was = o.total;
  let rest = total;
  o.items.forEach((i, n) => { i.price = n === o.items.length - 1 ? rest : to100((i.price / was) * total); rest -= i.price; });
  o.total = total;
}
/** Ask for more. Returns 'yes' (they agree: the offer now stands at that price, take it), 'up', 'firm' (their last word), 'gone', or false. */
export function counter(sim, id, price) {
  const o = offerOf(sim, id), t = o?.talk;
  if (!o || sim.over || !canHaggle(o) || !(price > o.total) || price > o.asking) return false;
  t.last = price;
  if (price <= t.top) { setTotal(o, price); return 'yes'; }
  t.left -= price - t.top > HAGGLE.far * (o.asking - t.first) ? 2 : 1;
  if (t.left < 0) {
    sim.offers = sim.offers.filter((x) => x !== o);
    tell(sim, 'walked', { lot: o.lots[0], who: t.n, amount: o.total });
    return 'gone';
  }
  setTotal(o, Math.max(o.total, to100(o.total + (t.top - o.total) * HAGGLE.step)));
  t.said = t.left ? 'up' : 'firm';
  return t.said;
}
/** Shade trees thrown in: planted, and paid for, when they sign. They will go higher for it, but only if asked. */
export const treesPrice = (sim, o) => o.lots.reduce((a, id) => a + treesCost(sim.lots[id]), 0);
export const canAddTrees = (sim, o) => canHaggle(o) && !o.talk.trees && o.type === 'single' && !sim.lots[o.lots[0]].extra?.trees && sim.cash >= treesPrice(sim, o);
export function addTrees(sim, id) {
  const o = offerOf(sim, id);
  if (!o || sim.over || !canAddTrees(sim, o)) return false;
  o.talk.trees = true;
  o.talk.top = Math.min(o.asking, to100(o.talk.top + treesPrice(sim, o) * HAGGLE.trees));
  return true;
}
/** More cash when they sign, for a little off the price. */
export const canAskDown = (o) => canHaggle(o) && !o.down;
export const downCut = (o) => to100(o.asking * HAGGLE.downCut);
export function askDown(sim, id) {
  const o = offerOf(sim, id);
  if (!o || sim.over || !canAskDown(o)) return false;
  o.down = HAGGLE.down;
  o.talk.top -= downCut(o);
  setTotal(o, o.total - downCut(o));
  return true;
}
