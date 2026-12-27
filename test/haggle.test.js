import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/constants.js';
import { createSim, advance, acceptOffer } from '../src/sim.js';
import * as G from '../src/haggle.js';

const make = (seed = 4) => createSim({ cash: 600000, lots: Array.from({ length: 14 }, (_, i) => ({ id: i, no: i + 1, seg: 0, cx: i * 10, cy: 0, active: true, suggested: 48000, price: 48000, acres: 0.4, roadOk: true, water: true, power: true })), seed, rules: true, damCost: 400000, acres: 90 });
/** A game with an open offer below asking, its hidden limit set to `top`. */
const withOffer = (top = 46000, left = 2) => {
  const sim = make();
  sim.offers = [{ id: 7, type: 'single', items: [{ id: 3, price: 43000 }], total: 43000, asking: 48000, lots: [3], expires: 9 }];
  G.openTalk(sim, sim.offers[0]);
  Object.assign(sim.offers[0].talk, { top, left });
  return [sim, sim.offers[0]];
};

test('every offer below asking has a buyer with a limit between the offer and the asking price', () => {
  let n = 0;
  for (let seed = 1; seed < 12; seed++) {
    const sim = make(seed);
    for (let m = 0; m < 24; m++) {
      advance(sim, 30);
      for (const o of sim.offers) if (o.total < o.asking) { n++; assert.ok(o.talk.n && o.talk.top >= o.talk.first && o.talk.top <= o.asking, `${o.talk.top}`); assert.equal(!!o.talk.fam, o.type === 'single'); }
      sim.offers = [];
    }
  }
  assert.ok(n > 20);
});
test('a price under their limit is a yes, and the same household signs', () => {
  const [sim, o] = withOffer(), who = o.talk.fam.n;
  assert.equal(G.counter(sim, 7, 45500), 'yes');
  assert.ok(acceptOffer(sim, 7));
  const l = sim.lots[3], e = sim.news.find((x) => x.type === 'sold');
  assert.equal(l.soldFor, 45500);
  assert.equal(l.buyer.n, who);
  assert.equal(l.deal.paid, Math.round(45500 * K.DEPOSIT_SHARE));
  assert.equal(e.from, 43000);
});
test('above the limit they come up a little, then stop, and pushing far makes them leave', () => {
  const [sim, o] = withOffer(45000);
  assert.equal(G.counter(sim, 7, 46000), 'up');
  assert.ok(o.total > 43000 && o.total < 45000);
  assert.equal(G.counter(sim, 7, 46000), 'firm');
  assert.ok(o.total <= 45000 && !G.canHaggle(o));
  assert.equal(G.counter(sim, 7, 45900), false, 'no more talking');
  assert.ok(acceptOffer(sim, 7), 'their last word can still be taken');
  const [s2] = withOffer(44000, 1);
  assert.equal(G.counter(s2, 7, 48000), 'gone');
  assert.equal(s2.offers.length, 0);
  assert.ok(s2.news.some((x) => x.type === 'walked'));
});
test('trees raise the limit and are paid for on signing; a bigger deposit costs a bit of the price', () => {
  const [sim, o] = withOffer(44500);
  assert.ok(G.addTrees(sim, 7) && !G.addTrees(sim, 7));
  assert.equal(o.talk.top, 44500 + G.treesPrice(sim, o) * K.HAGGLE.trees);
  assert.equal(o.total, 43000);
  assert.ok(G.askDown(sim, 7) && !G.askDown(sim, 7));
  assert.equal(o.total, 43000 - G.downCut(o));
  const cash = sim.cash, price = o.total;
  assert.ok(acceptOffer(sim, 7));
  assert.equal(Math.round(sim.cash - cash), Math.round(price * K.HAGGLE.down) - 900);
  assert.ok(sim.lots[3].extra.trees);
});
test('a bulk offer spreads the new price over its lots', () => {
  const sim = make();
  sim.offers = [{ id: 7, type: 'bulk', items: [1, 2, 3].map((id) => ({ id, price: 40800 })), total: 122400, asking: 144000, lots: [1, 2, 3], expires: 9 }];
  G.openTalk(sim, sim.offers[0]);
  sim.offers[0].talk.top = 130000;
  assert.equal(G.counter(sim, 7, 129000), 'yes');
  assert.equal(sim.offers[0].items.reduce((a, i) => a + i.price, 0), 129000);
  assert.ok(acceptOffer(sim, 7));
  assert.equal(new Set([1, 2, 3].map((i) => sim.lots[i].buyer.n)).size, 3);
});
