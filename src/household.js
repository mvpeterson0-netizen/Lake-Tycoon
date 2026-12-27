// The people behind the lots: who bought, who lives there, what they like, and what the player does for them. No screen code.
//   l.buyer    the household that signed for the lot, until its home stands: { n (name), k (kind), like }
//   l.home.fam the household living there: the same, with `since` (month moved in) and what the player has done for it:
//     knows  what they like has been found out      warm  goodwill from gifts and visits, WARM_MIN to WARM_MAX, fades
//     vow    a promise the player made: { key (the complaint), was (mood it cost then), due (month) }
//     gift   month of the last gift                 told  month they last brought a friend
//   l.story    what happened on this lot, newest last: [{ m (month), k (what), ... }], STORY_LINES at most
//   l.star     the player follows this lot: it always has a line in the monthly report
//   l.extra    { trees: true, open: month until which an open house still draws buyers, rest: month from which another one may be held }
// Names and likes come from the town's seed, not from its dice, so they change nothing else in a game. Numbers are in constants.js.
import { GIFTS, GIFT_REST_MONTHS, WARM_MAX, WARM_MIN, VOW, FAVORS, PLANS, CHOICE_MOOD_MIN, CHOICE_MOOD_MAX, WARM_FADE, CALLS_PER_MONTH, VISIT_WARM, FRIEND_WARM, FRIEND_MOOD, FRIEND_CHANCE, FRIEND_REST_MONTHS, FRIEND_TOWN_REST, OPEN_HOUSE, SHADE_TREES, OFFER_TOP, OFFER_MONTHS, STORY_LINES } from './constants.js';
import { DAYS_PER_MONTH, clamp, delayWork, monthIndex, occupied, spend, tell } from './simbase.js';
import { lotName } from './economy.js';
import { COMPLAINTS, moodParts, satisfaction, moodContext } from './mood.js';
import { openTalk } from './haggle.js';

const NAMES = ['Olson', 'Miller', 'Hansen', 'Nguyen', 'Becker', 'Garcia', 'Schmidt', 'Carter', 'Larson', 'Patel', 'Meyer', 'Johnson', 'Vander Ploeg', 'Lopez', 'Petersen', 'Walsh', 'Novak', 'Brown', 'Christensen', 'Kim', 'Dvorak', 'Reed', 'Jensen', 'Morales', 'Hoffman', 'Bailey', 'Sorensen', 'Pham', 'Kruse', 'Foster', 'De Vries', 'Wagner', 'Ramirez', 'Nelson', 'Haugen', 'Coleman', 'Fischer', 'Murphy', 'Anderson', 'Singh', 'Voss', 'Bennett', 'Lindgren', 'Ortiz', 'Kowalski', 'Hayes', 'Bauer', 'Sullivan', 'Erickson', 'Price', 'Schultz', 'Diaz', 'Knudsen', 'Porter', 'Weber', 'Ellis', 'Thompson', 'Ibarra', 'Swanson', 'Keller'];
/** Kinds of household, and what each may like. `weight`: how common. */
export const KINDS = {
  kids: { name: 'Family with kids', weight: 4, likes: ['swimming', 'swimming', 'boating', 'fishing'] },
  teens: { name: 'Family with teenagers', weight: 2, likes: ['boating', 'boating', 'swimming', 'cookouts'] },
  retired: { name: 'Retired, family visits', weight: 3, likes: ['fishing', 'gardening', 'gardening', 'cookouts'] },
  weekend: { name: 'Weekenders', weight: 2, likes: ['boating', 'cookouts', 'fishing'] },
};
function hash(seed, n) {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 1597334677) ^ Math.imul(n + 1, 3812015801);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
/** The next number 0..1 for people and results: a line of its own, so the town's dice stay as they were. */
export function chance(sim) { const t = sim.town; t.told = (t.told || 0) + 1; return hash(t.story.seed, t.told); }

export function newFamily(sim) {
  const used = new Set(sim.lots.flatMap((l) => [l.buyer?.n, l.home?.fam?.n]));
  const free = NAMES.filter((n) => !used.has(n)), list = free.length ? free : NAMES;
  const n = list[Math.floor(chance(sim) * list.length)], kinds = Object.entries(KINDS);
  let w = chance(sim) * kinds.reduce((a, [, k]) => a + k.weight, 0);
  const [k, kind] = kinds.find(([, x]) => (w -= x.weight) < 0) || kinds[0];
  return { n, k, like: kind.likes[Math.floor(chance(sim) * kind.likes.length)] };
}
export const plural = (n) => (/(s|x|z|ch|sh)$/.test(n) ? `${n}es` : `${n}s`);
/** 'the Olsons'. */
export const theFamily = (fam) => (fam ? `the ${plural(fam.n)}` : 'the owners');
export const familyOf = (l) => l.home?.fam || l.buyer || null;

const FIRST = ['Dana', 'Marcus', 'Ruth', 'Tom', 'Priya', 'Luis', 'Karen', 'Ben', 'Joyce', 'Eric', 'Megan', 'Carl', 'Anita', 'Pete', 'Sofia', 'Glenn', 'Hannah', 'Ray', 'Lori', 'Sam', 'Nadia', 'Doug', 'Claire', 'Victor', 'Janet', 'Owen', 'Teresa', 'Wes', 'Amy', 'Curtis'];
/** First names of the two adults. Worked out from the household itself, so nothing is stored. */
export function firstNames(fam) {
  let n = 7;
  for (const c of `${fam.n}${fam.k}${fam.like}`) n = (n * 31 + c.charCodeAt(0)) | 0;
  const a = Math.floor(hash(n, 1) * FIRST.length), b = (a + 1 + Math.floor(hash(n, 2) * (FIRST.length - 1))) % FIRST.length;
  return [FIRST[a], FIRST[b]];
}

/** Add a line to the lot's own story. */
export function remember(sim, l, k, more) {
  if (!sim.town) return;
  (l.story ??= []).push({ m: Math.max(0, Math.ceil(sim.day / DAYS_PER_MONTH - 1e-6) - 1), k, ...more }); // at a month end this is the month that just ended
  if (l.story.length > STORY_LINES) l.story.splice(0, l.story.length - STORY_LINES);
}
/** A household moves into a finished or an empty home. `m`: the month that just ended. */
export function moveIn(sim, l, m) {
  if (!sim.town) return;
  l.home.fam = { ...(l.buyer || newFamily(sim)), since: m, warm: l.buyer?.warm || 0 };
  delete l.buyer;
  remember(sim, l, 'in', { who: l.home.fam.n });
}
export function moveOut(sim, l, why) {
  if (!sim.town) return;
  const who = l.home.fam?.n;
  remember(sim, l, 'out', { who, why });
  delete l.home.fam;
}
/** Homes and buyers from before households had names. */
export function upgradeFamilies(sim) {
  sim.news ??= [];
  for (const l of sim.lots) {
    if (l.home?.occupied) l.home.fam ??= { ...newFamily(sim), since: null, warm: 0 };
    else if (l.sold && !l.home) l.buyer ??= newFamily(sim);
  }
  for (const o of sim.offers) openTalk(sim, o);
}

// ---------- the player's own time ----------
export function callsLeft(sim) { const c = sim.town?.calls; return CALLS_PER_MONTH - (c && c.m === monthIndex(sim) ? c.used : 0); }
function useCall(sim) { const m = monthIndex(sim), c = sim.town.calls; sim.town.calls = { m, used: (c?.m === m ? c.used : 0) + 1 }; }
const warm = (fam, by) => { fam.warm = clamp((fam.warm || 0) + by, WARM_MIN, WARM_MAX); };
const homeOf = (sim, id) => (sim.town && !sim.over && sim.lots[id]?.active && sim.lots[id].home?.occupied ? sim.lots[id] : null);

/** Months until this household can get another gift, 0 when it can now. */
export const giftRest = (sim, fam) => (fam.gift == null ? 0 : Math.max(0, fam.gift + GIFT_REST_MONTHS - monthIndex(sim)));
/** A household to sit down with: the one living here, or the buyer waiting for the house. */
const hostOf = (sim, id) => { const l = sim.lots[id]; return sim.town && !sim.over && l?.active ? (l.home?.occupied ? l.home.fam : !l.home && l.buyer) || null : null; };
export const canVisit = (sim, l) => { const f = hostOf(sim, l.id); return !!f && !f.knows && callsLeft(sim) > 0; };
/** Sit down with them: find out what they like. Costs no money, only one of the month's house calls. */
export function visit(sim, id) {
  const l = sim.lots[id];
  if (!l || !canVisit(sim, l)) return false;
  useCall(sim);
  const fam = hostOf(sim, id);
  fam.knows = true;
  warm(fam, VISIT_WARM);
  return true;
}
/** A gift. The one that fits what they like is worth much more. Returns { liked } or false. */
export function giveGift(sim, id, gift) {
  const l = homeOf(sim, id), g = GIFTS[gift];
  if (!l || !g || giftRest(sim, l.home.fam) || callsLeft(sim) < 1) return false;
  const fam = l.home.fam, liked = g.likes === fam.like;
  useCall(sim);
  warm(fam, liked ? g.liked : g.warm);
  fam.gift = monthIndex(sim);
  if (liked) fam.knows = true;
  remember(sim, l, 'gift', { gift, liked });
  tell(sim, 'gift', { lot: l.id, who: fam.n, gift, liked });
  return { liked };
}

/** What bothers this household most that the player can do something about: { key, value } or null. */
export function gripe(sim, l, ctx) {
  const worst = moodParts(sim, l, ctx).filter((p) => COMPLAINTS[p.key] && p.value <= -VOW.from).sort((a, b) => a.value - b.value)[0];
  return worst || null;
}
export const canVow = (sim, l) => !!homeOf(sim, l.id) && !l.home.fam.vow && callsLeft(sim) > 0 && !!gripe(sim, l);
/** Promise to fix their biggest complaint. Goodwill now, more when it is done in time, a lot less when it is not. */
export function vow(sim, id) {
  const l = homeOf(sim, id);
  if (!l || !canVow(sim, l)) return false;
  const g = gripe(sim, l);
  useCall(sim);
  l.home.fam.vow = { key: g.key, was: g.value, due: monthIndex(sim) + VOW.months };
  warm(l.home.fam, VOW.warm);
  remember(sim, l, 'vow', { key: g.key });
  return true;
}
function checkVow(sim, l, m, ctx) {
  const fam = l.home.fam, v = fam.vow, now = moodParts(sim, l, ctx).find((p) => p.key === v.key)?.value || 0, done = now >= v.was * (1 - VOW.share);
  if (!done && m + 1 < v.due) return;
  delete fam.vow;
  warm(fam, done ? VOW.kept : VOW.broken);
  remember(sim, l, done ? 'vowKept' : 'vowBroken', { key: v.key });
  tell(sim, done ? 'vowKept' : 'vowBroken', { lot: l.id, who: fam.n, key: v.key });
}

/** The lot a household would show buyers: the nearest one for sale without an open house on. */
export function lotToShow(sim, from) {
  const free = sim.lots.filter((l) => forSale(l) && !openHouseOn(sim, l));
  return free.length ? nearest(free, from) : null;
}
export const speakRest = (sim) => Math.max(0, (sim.town.spoke ?? -99) + FAVORS.speak.rest - monthIndex(sim));
export function canAsk(sim, l, favor) {
  if (!homeOf(sim, l.id) || callsLeft(sim) < 1 || (l.home.fam.warm || 0) < FAVORS[favor].cost) return false;
  return favor === 'show' ? !!lotToShow(sim, l) : !speakRest(sim);
}
/** Ask a household for something. It uses up their goodwill. */
export function askFavor(sim, id, favor) {
  const l = homeOf(sim, id);
  if (!l || !FAVORS[favor] || !canAsk(sim, l, favor)) return false;
  const F = FAVORS[favor], m = monthIndex(sim);
  useCall(sim);
  warm(l.home.fam, -F.cost);
  if (favor === 'show') { const to = lotToShow(sim, l); to.extra = { ...to.extra, open: m + OPEN_HOUSE.months, rest: Math.max(to.extra?.rest ?? 0, m + OPEN_HOUSE.rest) }; remember(sim, l, 'show', { lot: to.id }); }
  else { sim.town.choiceMood = clamp(sim.town.choiceMood + F.mood, CHOICE_MOOD_MIN, CHOICE_MOOD_MAX); sim.town.spoke = m; remember(sim, l, 'speak'); }
  return true;
}

// ---------- a house going up ----------
/** Can this change still be made to the plans? `most`: the biggest size the lot and its permit allow. */
export function canPlan(sim, l, plan, most) {
  const b = l.build, P = PLANS[plan];
  if (!sim.town || sim.over || !l.active || !b || b.plan || !P || callsLeft(sim) < 1 || sim.cash < (P.cost || 0)) return false;
  if (plan === 'bigger') return b.level < most;
  if (plan === 'keep') return !l.extra?.trees;
  return b.until - sim.day > DAYS_PER_MONTH; // there has to be a month left to save
}
/** Change the plans once, at a price: see PLANS. */
export function changePlan(sim, id, plan, most) {
  const l = sim.lots[id], P = PLANS[plan];
  if (!l || !canPlan(sim, l, plan, most)) return false;
  useCall(sim);
  if (P.cost) spend(sim, 'lotWork', P.cost, `Lot ${lotName(l)}`, 'second crew to finish sooner');
  if (plan === 'bigger') l.build.level++;
  if (plan === 'keep') l.extra = { ...l.extra, trees: true };
  if (P.liking) l.liking = (l.liking || 0) + P.liking;
  delayWork(sim, l.build, P.months);
  l.build.plan = plan;
  remember(sim, l, `plan-${plan}`);
  return true;
}

// ---------- the lot itself ----------
export const treesCost = (l) => Math.round((SHADE_TREES.cost * clamp(l.acres / 0.4, 0.6, 2)) / 100) * 100;
/** `agreed`: part of a sale, so they are planted whatever the cash. */
export function plantTrees(sim, id, agreed = false) {
  const l = sim.lots[id], c = l && treesCost(l);
  if (!sim.town || sim.over || !l?.active || l.site || l.extra?.trees || (sim.cash < c && !agreed)) return false;
  spend(sim, 'gifts', c, `Shade trees, lot ${lotName(l)}`);
  l.extra = { ...l.extra, trees: true };
  if (l.home?.fam) warm(l.home.fam, 2);
  remember(sim, l, 'trees');
  return true;
}
const nearest = (list, from) => list.reduce((a, l) => (Math.hypot(l.cx - from.cx, l.cy - from.cy) < Math.hypot(a.cx - from.cx, a.cy - from.cy) ? l : a));
const forSale = (l) => l.active && !l.sold && l.roadOk && !l.held && !l.site;
export const openHouseOn = (sim, l) => monthIndex(sim) < (l.extra?.open ?? 0);
export const openHouseRest = (sim, l) => Math.max(0, (l.extra?.rest ?? 0) - monthIndex(sim));
export function openHouse(sim, id) {
  const l = sim.lots[id];
  if (!sim.town || sim.over || !l || !forSale(l) || openHouseRest(sim, l) || sim.cash < OPEN_HOUSE.cost) return false;
  const m = monthIndex(sim);
  spend(sim, 'gifts', OPEN_HOUSE.cost, `Open house, lot ${lotName(l)}`);
  l.extra = { ...l.extra, open: m + OPEN_HOUSE.months, rest: m + OPEN_HOUSE.rest };
  return true;
}
/** How much more buyers look at this lot because of what the player did there. */
export const careInterest = (sim, l) => (l.extra ? (l.extra.trees ? 1 + SHADE_TREES.interest : 1) * (openHouseOn(sim, l) ? OPEN_HOUSE.interest : 1) : 1);
export function follow(sim, id) { const l = sim.lots[id]; if (!l) return; if (l.star) delete l.star; else l.star = true; }

// ---------- the month ----------
/** Goodwill fades, and now and then a happy household that was looked after brings a friend who offers the asking price. */
export function stepFamilies(sim, m) {
  const t = sim.town, ctx = moodContext(sim);
  for (const l of occupied(sim)) {
    const fam = l.home.fam;
    if (!fam) continue;
    const kind = (fam.warm || 0) >= FRIEND_WARM && m - (fam.told ?? -99) >= FRIEND_REST_MONTHS && m - (t.friend ?? -99) >= FRIEND_TOWN_REST && sim.offers.length < 2 && !t.dam.drainLeft;
    if (kind && satisfaction(sim, l, ctx) >= FRIEND_MOOD && chance(sim) < FRIEND_CHANCE) bringFriend(sim, l, m);
    if (fam.vow) checkVow(sim, l, m, ctx);
    fam.warm = Math.abs(fam.warm || 0) < 0.1 ? 0 : fam.warm * WARM_FADE;
  }
}
function bringFriend(sim, from, m) {
  const free = sim.lots.filter((l) => forSale(l) && !sim.offers.some((o) => o.lots.includes(l.id)));
  if (!free.length) return;
  const near = nearest(free, from); // friends want to live close by
  const price = Math.round(Math.min(near.price, near.suggested * OFFER_TOP) / 100) * 100;
  sim.offers.push({ id: sim.nextOffer++, type: 'single', items: [{ id: near.id, price }], total: price, asking: near.price, lots: [near.id], expires: m + OFFER_MONTHS, friend: { n: from.home.fam.n, lot: from.id } });
  from.home.fam.told = m; sim.town.friend = m;
  tell(sim, 'friend', { lot: near.id, from: from.id, who: from.home.fam.n, amount: price });
}
/** Homes where a house call would do the most good now: [{ l, why: 'leaving' | 'new' | 'low' }]. */
export function callIdeas(sim, most = 3) {
  if (!sim.town) return [];
  const m = monthIndex(sim), ctx = moodContext(sim), out = [];
  for (const l of occupied(sim)) {
    const fam = l.home.fam;
    if (!fam || giftRest(sim, fam)) continue;
    const sat = satisfaction(sim, l, ctx);
    const why = l.home.unhappy > 0 ? 'leaving' : fam.since != null && m - fam.since <= 3 ? 'new' : sat < 60 ? 'low' : l.star ? 'star' : null;
    if (why) out.push({ l, why, sat });
  }
  const order = ['leaving', 'new', 'low', 'star'];
  return out.sort((a, b) => order.indexOf(a.why) - order.indexOf(b.why) || a.sat - b.sat).slice(0, most);
}
