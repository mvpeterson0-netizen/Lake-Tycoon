// Questions the town brings to the player, and where each answer leads. No screen code.
// Residents want different things (SIDES in constants.js): what pleases one side costs another, or costs money, water or buyers.
// EVERY ANSWER SHOWS AT LEAST ONE GAIN AND ONE COST, the last one too; test/choices.test.js holds this.
// An answer can: move `cash` now; please or upset the three `sides` (s(lively, quiet, thrifty), fades); nudge everybody's `mood`; change the lake's
// `water` quality; add `mods` that run for some months ({ key: [value, months] }); touch the `taste` of the households named in the question;
// `grow` a home; make a rate `promise`; set a lake `rule` ([rule, level], see rules.js), which stays until the player changes it;
// sway what the lake is known for (`known`, hidden: see story.js); bring a `next` question later ('id' or ['id', chance]);
// or be a `gamble` settled `after` some months, with everything above in `win` and `lose` plus a few words to `say`.
// `plus` and `minus`: a gain or a cost in words, for what no number shows.
// The last answer is what happens when nobody answers in time.
// Mod keys: sales, traffic, incidents, powerCost, fees, runoff (shares, 0.1 = 10% more), marinaName and restName (stars on what the rating heads for), damCover (share of a failure bill paid),
// income ($ a month, may be negative). Amounts grow with the number of homes (c.h). All numbers are first guesses.
// `follow: [from, to]` marks a question that only comes after another one, that many months later. `draw` makes a question likelier
// as the lake gets known for something. c.k holds the lake's scores and c.rules the lake rules when the question was asked.
// shows.js draws some answers on the map by their place in the list, so keep the order of answers.
import { DAM_FAILURE_SHARE, CHOICE_MONEY, CHOICE_RENT } from './constants.js';
import { effects } from './effects.js';

const round = (v) => Math.sign(v) * Math.max(50, Math.round(Math.abs(v) / 50) * 50);
/** Money that grows with the town: `base` plus `each` per home, nudged by the question's own luck. */
const per = (c, base, each) => round((base + each * c.h) * c.luck * CHOICE_MONEY);
/** The same for money that comes or goes every month. */
const rent = (c, base, each) => round((base + each * c.h) * c.luck * CHOICE_RENT);
const s = (lively, quiet, thrifty) => Object.fromEntries(Object.entries({ lively, quiet, thrifty }).filter(([, v]) => v));
const FREE = 'costs nothing';
const k = (c, name) => c.k?.[name] || 0;
const good = (c, name) => Math.max(0, k(c, name));
/** Chance that a gamble goes well: `base`, plus so much per point of each score. */
const odds = (c, base, by) => Math.max(0.12, Math.min(0.92, Object.entries(by).reduce((a, [n, w]) => a + k(c, n) * w, base)));

/** when(s): s = { homes, unsold, water, crowded, pop, damCost, promise, rules ({ boats, shore, guests }: the level each is at), fish, buzz, trust, green, slips, slipsFull, visitors (slips rented), eats (a restaurant is open), dockStars, foodStars (their ratings, 0 when there is none or somebody else runs it), piers (condition of the piers) }. `lots` = households the question is about. */
export const CHOICES = {
  // ---------- the shore and the water ----------
  weeds: { title: 'Weeds along the shore', rest: 16, weight: 3, when: (x) => x.water < 74, options: (c) => [
    { label: 'Cut by machine', cash: -per(c, 300, 45), water: 6, sides: s(2, 0, -2), known: { green: 0.5 } },
    { label: 'Spray', cash: -per(c, 150, 12), water: 6, sides: s(1, -3, 0), known: { green: -1 }, gamble: { chance: odds(c, 0.65, { green: 0.03 }), after: 3, text: 'Shore spraying', win: { say: 'worked' }, lose: { water: -7, known: { fish: -1.5 }, next: 'algae', say: 'fish found dead' } } },
    { label: 'Plant native reeds', cash: -per(c, 500, 60), sides: s(-3, 3, 0), mods: { runoff: [-0.2, 36] }, known: { green: 2.5, fish: 1 }, next: ['cleanlake', 0.5] },
    { label: 'Leave them', sides: s(-3, 0, 1), known: { fish: 0.5, green: -0.5 } }] },
  algae: { title: 'Green scum on the water', why: 'After the spraying', follow: [1, 4], rest: 12, options: (c) => [
    { label: 'Treat the lake', cash: -per(c, 600, 45), water: 7, known: { green: 0.5 } },
    { label: 'Close swimming', sides: s(-6, 1, 0), water: 3, known: { trust: 1.5, buzz: -1 } },
    { label: 'Say nothing', plus: FREE, gamble: { chance: 0.45, after: 2, text: 'Green scum', win: { say: 'cleared by itself' }, lose: { mood: -4, known: { trust: -3, fish: -1 }, say: 'a dog got sick, owners are furious' } } }] },
  cleanlake: { title: 'State wants to list it as a clean lake', why: 'The reeds got noticed', follow: [8, 16], rest: 60, when: (x) => x.water > 62, options: () => [
    { label: 'Sign up, with lawn limits', sides: s(-3, 4, -3), mods: { runoff: [-0.35, 48] }, known: { green: 3, fish: 1 } },
    { label: 'Take the sign only', sides: s(0, -2, 0), mods: { sales: [0.1, 12] }, known: { green: 0.5, buzz: 0.5 } },
    { label: 'No thanks', sides: s(1, -3, 2) }] },
  runoff: { title: 'Farm runoff after rain', rest: 24, weight: 2, when: (x) => x.water < 75, options: (c) => [
    { label: 'Plant a buffer strip', cash: -per(c, 900, 60), sides: s(0, 2, -1), mods: { runoff: [-0.5, 48] }, known: { green: 1 }, next: ['wetfield', 0.6] },
    { label: 'Ask the county to pay', gamble: { chance: odds(c, 0.5, { trust: 0.02, green: 0.02 }), after: 4, text: 'County buffer strip', win: { mods: { runoff: [-0.5, 48] }, known: { green: 1, trust: 1 }, say: 'approved' }, lose: { water: -4, known: { green: -1 }, say: 'turned down' } } },
    { label: 'Blame the farmer', known: { trust: 0.5 }, gamble: { chance: 0.4, after: 3, text: 'Farmer upstream', win: { cash: per(c, 700, 30), say: 'paid for the damage' }, lose: { water: -3, known: { green: -1.5 }, say: 'stopped talking to you' } } },
    { label: 'Do nothing', water: -2, sides: s(0, -2, 1), known: { green: -1 } }] },
  wetfield: { title: 'The farmer would sell the wet field', why: 'After the buffer strip', follow: [6, 14], rest: 96, options: (c) => [
    { label: 'Buy it for wildlife', cash: -per(c, 3500, 90), water: 3, sides: s(-1, 4, -2), mods: { runoff: [-0.3, 96] }, known: { green: 3, buzz: -1 } },
    { label: 'Rent it for boat storage', sides: s(2, -3, 0), mods: { income: [rent(c, 40, 4), 48], runoff: [0.1, 48] }, known: { green: -1.5, buzz: 1 } },
    { label: 'Pass', sides: s(0, -2, 1) }] },
  lawns: { title: 'Ban lawn fertilizer?', rest: 40, weight: 2, when: (x) => x.water < 74 && x.homes >= 8 && x.rules.shore === 'usual', options: () => [
    { label: 'Ban it', rule: ['shore', 'strict'], known: { green: 1.5 }, next: ['lawnfight', 0.8] },
    { label: 'Ban it near the water', rule: ['shore', 'strip'], known: { green: 0.5 } },
    { label: 'Allow it', sides: s(1, -4, 2), known: { green: -1 } }] },
  lawnfight: { title: 'Some owners ignore the lawn ban', why: 'Very green lawns', follow: [3, 9], rest: 24, when: (x) => x.rules.shore === 'strict', options: (c) => [
    { label: 'Fine them', cash: per(c, 250, 12), sides: s(-2, 2, -4), known: { trust: -1.5, green: 1.5 } },
    { label: 'Talk to them', gamble: { chance: odds(c, 0.5, { trust: 0.05 }), after: 2, text: 'Lawn talks', win: { sides: s(0, 2, 1), known: { trust: 1.5, green: 1 }, say: 'they came around' }, lose: { water: -3, sides: s(0, -2, 0), known: { trust: -0.5, green: -1 }, say: 'they laughed it off' } } },
    { label: 'Look away', sides: s(1, -4, 2), known: { green: -2 } }] },

  // ---------- fishing ----------
  fish: { title: 'Restock the fish', rest: 18, weight: 2.5, draw: { fish: 0.08 }, options: (c) => [
    // Guests pay to fish a lake with a name for it, so stocking earns more the better the fishing already is.
    { label: 'Trophy bass', cash: -per(c, 600, 50), sides: s(3, 1, -2), mods: { ...(k(c, 'fish') >= 2 ? { income: [rent(c, 12 * k(c, 'fish'), 0.6 * k(c, 'fish')), 18] } : {}), traffic: [0.08, 12] }, known: { fish: 2.5 }, next: ['guide', 0.3 + 0.06 * good(c, 'fish')] },
    { label: 'Panfish', cash: -per(c, 200, 18), sides: s(1, 1, 0), known: { fish: 1, trust: 0.5 } },
    { label: 'Skip this year', sides: s(-2, -1, 1), known: { fish: -1.5 }, next: ['smallfish', 0.25 + 0.05 * good(c, 'fish')] }] },
  smallfish: { title: 'Catches are getting small', why: 'The lake is fished hard', follow: [4, 10], rest: 24, options: (c) => [
    { label: 'Catch and release only', sides: s(-4, 2, 0), known: { fish: 2.5, green: 0.5 } },
    { label: 'Stock heavily', cash: -per(c, 900, 65), sides: s(2, 1, -2), known: { fish: 3 } },
    { label: 'Let nature sort it out', sides: s(-3, 0, 1), known: { fish: -2 } }] },
  tournament: { title: 'Fishing club wants a tournament', rest: 16, weight: 3, draw: { fish: 0.1, buzz: 0.05 }, options: (c) => [
    { label: 'Open to all', cash: per(c, 700 + 60 * good(c, 'fish'), 50), sides: s(3, -4, 0), mods: { traffic: [0.2, 1] }, known: { buzz: 1 }, gamble: { chance: odds(c, 0.58, { fish: 0.04, trust: 0.01 }), after: 1, text: 'Fishing tournament',
      win: { sides: s(1, 0, 1), mods: { sales: [0.15, 4] }, known: { fish: 2 }, next: ['bigclub', 0.85], say: 'big catches, good press' },
      lose: { sides: s(-1, -3, 0), water: -2, known: { fish: -1, trust: -1 }, next: ['litter', 0.8], say: 'few fish, big mess' } } },
    { label: 'Residents only', cash: -per(c, 100, 15), sides: s(1, 1, 0), known: { trust: 1, fish: 0.5 }, next: ['derby', 0.4] },
    { label: 'Turn it down', sides: s(-3, 2, 0), known: { buzz: -1 } }] },
  derby: { title: 'Kids want their own fishing day', why: 'They loved the last one', follow: [6, 12], rest: 30, options: (c) => [
    { label: 'Pay for rods and prizes', cash: -per(c, 250, 20), sides: s(2, 1, 0), known: { trust: 1.5, fish: 0.5 } },
    { label: 'Let the parents run it', known: { trust: 0.5 }, gamble: { chance: odds(c, 0.6, { trust: 0.04 }), after: 1, text: 'Kids\' fishing day', win: { sides: s(2, 0, 1), say: 'the parents did it well' }, lose: { sides: s(-2, -1, 0), say: 'nobody brought rods' } } },
    { label: 'Not this year', sides: s(-3, 0, 1) }] },
  litter: { title: 'Trash and ruts after the tournament', why: 'Residents are waiting', follow: [1, 3], rest: 10, options: (c) => [
    { label: 'Clean it up yourself', cash: -per(c, 350, 22), sides: s(0, 3, -1), known: { trust: 1.5, green: 0.5 } },
    { label: 'Bill the club', gamble: { chance: 0.5, after: 2, text: 'Tournament bill', win: { cash: per(c, 300, 15), known: { trust: 1 }, say: 'paid in full' }, lose: { sides: s(-2, -1, 0), known: { fish: -1.5, trust: -0.5 }, say: 'unpaid, and anglers heard about it' } } },
    { label: 'Leave it', sides: s(0, -4, 1), water: -2, known: { trust: -1.5, green: -1 } }] },
  bigclub: { title: 'A bigger club asks for a weekend', why: 'Word got around', follow: [6, 13], rest: 18, options: (c) => [
    { label: 'Host the whole weekend', cash: per(c, 2000, 110), sides: s(3, -6, 0), mods: { traffic: [0.3, 1] }, known: { buzz: 1.5 }, gamble: { chance: odds(c, 0.5, { fish: 0.05, trust: 0.015 }), after: 1, text: 'Weekend tournament',
      win: { mods: { sales: [0.2, 6] }, known: { fish: 2.5 }, next: ['tour', 0.8], say: 'a lake record, and a photo in the paper' },
      lose: { sides: s(-1, -4, 0), water: -3, known: { fish: -2, trust: -1.5 }, next: ['litter', 0.7], say: 'overrun, and the fish are thinned out' } } },
    { label: 'One day, half the boats', cash: per(c, 800, 45), sides: s(1, -3, 0), known: { fish: 1, buzz: 0.5 }, next: ['smallfish', 0.25] },
    { label: 'Keep it local', sides: s(-3, 3, 0), known: { buzz: -1, trust: 1 } }] },
  tour: { title: 'A bass tour wants a stop every year', why: 'After the record weekend', follow: [5, 11], rest: 72, options: (c) => [
    { label: 'Sign for five years', sides: s(3, -5, 2), mods: { income: [rent(c, 240, 10.5), 60], traffic: [0.12, 60] }, known: { fish: 2, buzz: 2 }, next: 'tourtired' },
    { label: 'One year to try it', cash: per(c, 1500, 60), sides: s(1, -3, 0), known: { fish: 1, buzz: 1 } },
    { label: 'Stay a hometown lake', sides: s(-3, 4, -2), known: { buzz: -2, trust: 1.5 } }] },
  tourtired: { title: 'Residents are tired of the bass tour', why: 'Same week every year', follow: [18, 34], rest: 40, options: (c) => [
    { label: 'Give residents free entry', cash: -per(c, 400, 25), sides: s(3, -2, 1), known: { trust: 1, fish: 0.5 } },
    { label: 'Buy out the contract', cash: -per(c, 2500, 110), sides: s(-3, 6, -2), mods: { traffic: [-0.12, 30], income: [-rent(c, 240, 10.5), 24] }, known: { buzz: -3, trust: 2 } },
    { label: 'A deal is a deal', sides: s(1, -6, 2), known: { trust: -2 } }] },
  guide: { title: 'A fishing guide wants to work here', why: 'The bass got noticed', follow: [3, 9], rest: 48, options: (c) => [
    { label: 'License one guide', sides: s(0, -3, 0), mods: { income: [rent(c, 75, 6), 36], traffic: [0.05, 36] }, known: { fish: 1.5, buzz: 0.5 } },
    { label: 'Free, if they teach kids', sides: s(3, 0, -1), mods: { traffic: [0.05, 24] }, known: { fish: 1, trust: 1.5 } },
    { label: 'No guides', sides: s(-2, 1, 0), known: { buzz: -0.5 } }] },
  magazine: { title: 'A fishing magazine wants a story', rest: 60, weight: 5, draw: { fish: 0.1 }, when: (x) => x.fish >= 4, options: () => [
    { label: 'Show them everything', sides: s(1, -4, 0), mods: { sales: [0.3, 9], traffic: [0.15, 18] }, known: { fish: 1.5, buzz: 1.5 } },
    { label: 'Hide the lake\'s name', known: { trust: 0.5 }, gamble: { chance: 0.6, after: 2, text: 'Magazine story', win: { sides: s(1, 2, 0), known: { fish: 1 }, say: 'nobody guessed the lake' }, lose: { sides: s(0, -4, 0), mods: { traffic: [0.15, 12] }, known: { buzz: 1.5 }, say: 'anglers guessed it in a day' } } },
    { label: 'Say no', sides: s(-2, 2, 0), known: { buzz: -1 } }] },

  // ---------- visitors and events ----------
  festival: { title: 'Summer lake festival', rest: 14, weight: 3, draw: { buzz: 0.06 }, options: (c) => [
    { label: 'Fireworks and band', cash: -per(c, 900, 55), sides: s(5, -4, -1), known: { buzz: 1.5 }, gamble: { chance: odds(c, 0.65, { trust: 0.02, buzz: 0.02 }), after: 1, text: 'Lake festival',
      win: { sides: s(3, 0, 1), mods: { sales: [0.2, 4] }, known: { trust: 1, buzz: 1 }, next: ['sponsor', 0.8], say: 'packed, everyone is talking about it' },
      lose: { sides: s(-3, -3, 0), known: { trust: -0.5 }, next: ['rowdy', 0.6], say: 'rained out, then a fight in the parking lot' } } },
    { label: 'Potluck', cash: -per(c, 80, 8), sides: s(-1, 2, 1), known: { trust: 1 } },
    { label: 'No festival', sides: s(-4, 1, 1), known: { buzz: -1 }, next: ['cookout', 0.5] }] },
  cookout: { title: 'Residents plan a cookout without you', why: 'There was no festival', follow: [2, 8], rest: 24, options: (c) => [
    { label: 'Bring the food', cash: -per(c, 150, 15), sides: s(2, 0, 2), known: { trust: 2 } },
    { label: 'Just show up', gamble: { chance: odds(c, 0.6, { trust: 0.05 }), after: 1, text: 'Cookout', win: { sides: s(1, 0, 1), known: { trust: 1 }, say: 'you were welcome' }, lose: { sides: s(0, 0, -3), known: { trust: -1 }, say: 'you got an earful about rates' } } },
    { label: 'Ask for a permit', cash: per(c, 60, 4), sides: s(-4, 1, -2), known: { trust: -1.5, buzz: -0.5 } },
    { label: 'Stay away', sides: s(-2, 1, 0), known: { trust: -0.5 } }] },
  rowdy: { title: 'Neighbors complain about festival night', why: 'After the fight', follow: [1, 3], rest: 12, options: (c) => [
    { label: 'Apologize, pay for damage', cash: -per(c, 300, 20), sides: s(0, 3, -1), known: { trust: 1.5 } },
    { label: 'Ban alcohol next time', sides: s(-4, 3, 0), known: { buzz: -1.5, trust: 0.5 } },
    { label: 'It was one night', sides: s(2, -5, 0), known: { trust: -1.5, buzz: 0.5 } }] },
  sponsor: { title: 'A brewery would sponsor the festival', why: 'After last summer', follow: [7, 13], rest: 24, options: (c) => [
    { label: 'Take the big check', cash: per(c, 1500, 80), sides: s(3, -5, 0), known: { buzz: 2.5, trust: -0.5 }, next: ['outgrown', 0.75] },
    { label: 'Family day, small check', cash: per(c, 300, 20), sides: s(-2, 1, 1), mods: { traffic: [0.05, 3] }, known: { trust: 1, buzz: 0.5 } },
    { label: 'No sponsors', sides: s(-1, 3, -2), known: { trust: 0.5, buzz: -1 } }] },
  outgrown: { title: 'The festival has outgrown the park', why: 'Twice the crowd', follow: [9, 14], rest: 30, options: (c) => [
    { label: 'Make it a three-day fair', sides: s(4, -6, 0), mods: { traffic: [0.15, 6], incidents: [0.3, 6] }, known: { buzz: 2.5 }, gamble: { chance: odds(c, 0.52, { trust: 0.03 }), after: 2, text: 'Three-day fair', win: { cash: per(c, 3000, 150), mods: { sales: [0.25, 6] }, say: 'sold out all three days' }, lose: { cash: -per(c, 1200, 70), sides: s(-2, -4, -3), water: -3, known: { trust: -2 }, say: 'the lake looked like a landfill' } } },
    { label: 'Cap it with tickets', cash: per(c, 700, 35), sides: s(-3, 1, -1), known: { trust: 0.5 } },
    { label: 'End it', sides: s(-7, 5, 1), mods: { traffic: [-0.1, 12] }, known: { buzz: -3.5 } }] },
  concert: { title: 'A promoter wants summer concerts', rest: 48, weight: 5, draw: { buzz: 0.1 }, when: (x) => x.buzz >= 4, options: (c) => [
    { label: 'A concert every month', sides: s(5, -8, 1), mods: { income: [rent(c, 330, 19.5), 18], traffic: [0.12, 18], incidents: [0.25, 18] }, known: { buzz: 2, trust: -1 } },
    { label: 'One night, home by ten', cash: per(c, 700, 35), sides: s(2, -2, 0), mods: { traffic: [0.05, 3] }, known: { buzz: 0.5 } },
    { label: 'No concerts', sides: s(-4, 3, 0), known: { buzz: -2 } }] },
  retreat: { title: 'A buyer wants to pay for the quiet', rest: 48, weight: 5, draw: { buzz: -0.1 }, when: (x) => x.buzz <= -3.5, options: (c) => [
    { label: 'Lease them a retreat cabin', sides: s(-3, 0, 1), mods: { income: [rent(c, 130, 6), 36], traffic: [0.02, 36] }, known: { buzz: 0.5 }, next: ['cabins', 0.7] },
    { label: 'Put quiet in the deeds', cash: -per(c, 400, 10), sides: s(-6, 4, 0), mods: { sales: [0.25, 12] }, known: { buzz: -2, trust: 1 } },
    { label: 'Not interested', sides: s(1, -2, 0) }] },
  cabins: { title: 'The retreat wants six more cabins', why: 'It is booked solid', follow: [8, 18], rest: 60, options: (c) => [
    { label: 'Build them together', cash: -per(c, 2000, 60), sides: s(0, -3, 0), mods: { income: [rent(c, 190, 10), 48], traffic: [0.05, 48] }, known: { buzz: 1.5 } },
    { label: 'Two more, in the trees', mods: { income: [rent(c, 45, 3), 36] }, sides: s(0, -2, 0), known: { green: -0.5 } },
    { label: 'One is enough', sides: s(0, 2, -2), known: { buzz: -0.5 } }] },
  sleepy: { title: 'Families say there is nothing to do', rest: 44, weight: 5, draw: { buzz: -0.1 }, when: (x) => x.buzz <= -4 && x.homes >= 8, options: (c) => [
    { label: 'Build a playground', cash: -per(c, 900, 45), sides: s(4, -1, -1), mods: { sales: [0.1, 18] }, known: { trust: 1.5, buzz: 1 } },
    { label: 'Movie nights on the grass', cash: -per(c, 200, 12), sides: s(3, -3, 0), known: { buzz: 2.5 }, next: ['cookout', 0.4] },
    { label: 'That is the point', sides: s(-5, 3, 0), mods: { sales: [-0.15, 12] }, known: { buzz: -1.5 }, next: ['youngleave', 0.6] }] },
  youngleave: { title: 'Young owners talk of a livelier lake', why: 'There is still nothing to do', follow: [6, 14], rest: 40, options: (c) => [
    { label: 'Ask them what they want', cash: -per(c, 250, 20), sides: s(4, -2, 0), known: { trust: 1.5, buzz: 1.5 } },
    { label: 'Court retirees instead', cash: -per(c, 300, 12), sides: s(-5, 3, 0), mods: { sales: [0.15, 12], traffic: [-0.06, 24] }, known: { buzz: -1.5 } },
    { label: 'Let them go', sides: s(-5, 1, 0), mods: { fees: [-0.05, 12] }, known: { trust: -0.5 } }] },
  daypass: { title: 'Visitors ask for day passes', rest: 26, weight: 3, draw: { fish: 0.05, buzz: 0.05 }, when: (x) => x.homes >= 8 && x.rules.guests === 'usual', options: () => [
    { label: 'Sell passes', rule: ['guests', 'open'], known: { buzz: 1.5 }, next: ['beachcrowd', 0.7] },
    { label: 'Weekdays only', rule: ['guests', 'weekday'], known: { buzz: 0.5 } },
    { label: 'Keep it private', sides: s(0, 2, -3), known: { buzz: -1.5 }, next: ['trespass', 0.55] }] },
  trespass: { title: 'Strangers fish the lake at night', why: 'You sell no passes', follow: [3, 11], rest: 30, when: (x) => x.rules.guests === 'usual', options: (c) => [
    { label: 'Put up a gate', cash: -per(c, 700, 22), sides: s(-1, 2, 0), mods: { incidents: [-0.1, 36] }, known: { buzz: -1.5, trust: 1 } },
    { label: 'Sell them passes after all', rule: ['guests', 'weekday'], known: { buzz: 1.5 } },
    { label: 'Ask owners to keep watch', gamble: { chance: odds(c, 0.5, { trust: 0.05 }), after: 2, text: 'Night watch', win: { sides: s(0, 2, 1), known: { trust: 1.5 }, say: 'they moved on' }, lose: { sides: s(-1, -3, 0), known: { fish: -1.5 }, say: 'a shouting match, and the big fish are gone' } } },
    { label: 'Ignore them', sides: s(0, -3, 1), known: { fish: -1.5, trust: -0.5 } }] },
  beachcrowd: { title: 'Visitors fill the shore by noon', why: 'The passes sell out', follow: [3, 9], rest: 20, when: (x) => x.rules.guests === 'open', options: (c) => [
    { label: 'Double the price', sides: s(0, 1, 0), mods: { traffic: [-0.05, 9] }, known: { buzz: -0.5 }, gamble: { chance: 0.6, after: 2, text: 'Pricier passes', win: { mods: { income: [rent(c, 60, 6), 9] }, say: 'visitors still come' }, lose: { mods: { income: [-rent(c, 60, 6), 9] }, say: 'most stopped coming' } } },
    { label: 'Hire shore staff', cash: -per(c, 350, 25), sides: s(1, 3, -1), known: { trust: 1, green: 1 } },
    { label: 'Sell even more', cash: per(c, 600, 35), sides: s(-3, -6, 0), water: -3, known: { buzz: 1.5, trust: -1.5, green: -1 } },
    { label: 'Let it be', sides: s(-1, -3, 1), known: { trust: -0.5 } }] },
  rentals: { title: 'Owners want to rent by the week', rest: 40, weight: 2, draw: { buzz: 0.06 }, when: (x) => x.homes >= 10, options: () => [
    { label: 'Allow, with a permit fee', sides: s(1, -5, 3), mods: { fees: [0.06, 24], traffic: [0.1, 24], incidents: [0.3, 24] }, known: { buzz: 2 }, next: 'renters' },
    { label: 'Four weeks a year', sides: s(0, -2, 2), mods: { fees: [0.02, 24], traffic: [0.02, 24] }, known: { buzz: 0.5 }, next: ['renters', 0.25] },
    { label: 'Ban it', sides: s(0, 3, -4), mods: { sales: [-0.1, 18] }, known: { buzz: -2, trust: 0.5 }, next: ['secret', 0.55] }] },
  secret: { title: 'Someone rents their home in secret', why: 'Rentals are banned', follow: [4, 13], rest: 36, options: (c) => [
    { label: 'Fine them', cash: per(c, 500, 6), sides: s(0, 2, -4), known: { buzz: -1 } },
    { label: 'Allow a few after all', sides: s(0, -3, 2), mods: { fees: [0.03, 24], traffic: [0.05, 24] }, known: { buzz: 1.5 }, next: ['renters', 0.5] },
    { label: 'Look away', sides: s(0, -3, 1), known: { trust: -1, buzz: 0.5 } }] },
  renters: { title: 'Weekly renters keep neighbors up', why: 'Rentals are booming', follow: [5, 14], rest: 24, options: (c) => [
    { label: 'End the rentals', sides: s(0, 5, -5), mods: { fees: [-0.05, 12], traffic: [-0.08, 12] }, known: { buzz: -2.5, trust: -1 } },
    { label: 'Quiet hours, with fines', cash: per(c, 200, 8), sides: s(-2, 0, 0), gamble: { chance: odds(c, 0.55, { trust: 0.03 }), after: 2, text: 'Quiet hours', win: { sides: s(0, 3, 0), known: { trust: 1.5 }, say: 'the nights are calm' }, lose: { sides: s(0, -4, 0), known: { trust: -1 }, say: 'nobody keeps them' } } },
    { label: 'Welcome more of them', sides: s(1, -8, 2), mods: { fees: [0.06, 24], traffic: [0.08, 24], incidents: [0.2, 24] }, known: { buzz: 2.5, trust: -1.5 } },
    { label: 'Leave it', sides: s(0, -4, 1), known: { trust: -1 } }] },
  stand: { title: 'A snack stand wants a spot', rest: 30, weight: 2, draw: { buzz: 0.05 }, when: (x) => x.pop >= 30, options: (c) => [
    { label: 'By the water', sides: s(3, -4, 0), water: -2, mods: { income: [rent(c, 105, 7.5), 24], traffic: [0.1, 24] }, known: { buzz: 1, green: -1 }, next: ['music', 0.7] },
    { label: 'Up by the road', mods: { income: [rent(c, 25, 2), 24] }, sides: s(1, -1, 0), known: { buzz: 0.5 }, next: ['music', 0.35] },
    { label: 'No stand', sides: s(-2, 1, 0), known: { buzz: -0.5 } }] },
  music: { title: 'The snack stand wants live music', why: 'Lines out to the road', follow: [6, 16], rest: 36, options: (c) => [
    { label: 'Every weekend', sides: s(3, -5, 0), mods: { income: [rent(c, 90, 6), 18], traffic: [0.08, 18] }, known: { buzz: 2 } },
    { label: 'Sunday afternoons', sides: s(1, -1, 0), mods: { income: [rent(c, 15, 1), 18], traffic: [0.03, 18] }, known: { buzz: 0.5, trust: 0.5 } },
    { label: 'No music', sides: s(-3, 2, 0), known: { buzz: -1 } }] },

  // ---------- boats ----------
  wake: { title: 'Too many boats', rest: 20, weight: 5, when: (x) => x.crowded && (x.rules.boats === 'usual' || x.rules.boats === 'open'), options: (c) => [
    { label: 'No wakes after six', rule: ['boats', 'calm'], known: { buzz: -1, fish: 0.5 }, next: ['skiers', 0.5] },
    { label: 'Charge for boat stickers', sides: s(-3, 1, -3), mods: { traffic: [-0.08, 24], income: [rent(c, 20, 3), 24] }, known: { trust: -0.5 } },
    { label: 'Leave it open', sides: s(2, -4, 0), known: { buzz: 1 }, next: ['collision', 0.5] }] },
  skiers: { title: 'Water-skiers want their evenings back', why: 'Since the no-wake rule', follow: [4, 10], rest: 30, when: (x) => x.rules.boats === 'calm', options: () => [
    { label: 'Give them two evenings', sides: s(3, -2, 0), mods: { traffic: [0.06, 18] }, known: { buzz: 0.5, trust: 0.5 } },
    { label: 'Hold the line', sides: s(-3, 2, 0), known: { buzz: -1, fish: 1 } },
    { label: 'Drop the rule', rule: ['boats', 'usual'], sides: s(2, -2, 0), known: { buzz: 1.5, trust: -1 }, next: ['collision', 0.4] }] },
  collision: { title: 'Two boats collided', why: 'It was a busy evening', follow: [3, 10], rest: 30, options: (c) => [
    { label: 'Buoys and lanes', cash: -per(c, 500, 30), sides: s(1, 1, -1), mods: { incidents: [-0.15, 24] }, known: { trust: 1.5 } },
    { label: 'Speed limit', sides: s(-5, 3, 0), mods: { traffic: [-0.1, 24] }, known: { buzz: -1.5, fish: 0.5 } },
    { label: 'Call it bad luck', sides: s(1, -4, 0), known: { trust: -1.5 }, next: ['lawsuit', 0.45] }] },
  lawsuit: { title: 'An injured boater is suing', why: 'After the collision', follow: [3, 8], rest: 60, options: (c) => [
    { label: 'Settle', cash: -per(c, 1500, 45), plus: 'over at once', known: { trust: 0.5 } },
    { label: 'Go to court', gamble: { chance: odds(c, 0.5, { trust: 0.02 }), after: 5, text: 'Boat lawsuit', win: { known: { trust: 0.5 }, say: 'thrown out' }, lose: { cash: -per(c, 2600, 85), known: { trust: -1.5 }, say: 'you lost' } } }] },
  easement: { title: 'A nature group would pay for wild shore', rest: 60, weight: 5, draw: { green: 0.1 }, when: (x) => x.green >= 3, options: (c) => [
    { label: 'Sign for good', cash: per(c, 2200, 80), sides: s(-4, 3, 0), mods: { sales: [-0.1, 24] }, known: { green: 2.5, buzz: -1 } },
    { label: 'Try it for five years', cash: per(c, 600, 25), sides: s(-2, 1, 0), known: { green: 1 } },
    { label: 'Keep the shore free', sides: s(1, -3, 0), known: { green: -0.5 } }] },
  dock: { title: 'wants a double dock', rest: 12, weight: 3, lots: 1, needs: 'lakefront', options: (c) => [
    { label: 'Allow it', sides: s(0, -2, 0), taste: [4], mods: { traffic: [0.06, 60] }, known: { buzz: 0.5 }, next: ['dockrow', 0.6] },
    { label: 'Sell a permit', cash: per(c, 800, 4), sides: s(0, -2, 0), taste: [-1], mods: { traffic: [0.06, 60] }, next: ['dockrow', 0.35] },
    { label: 'Refuse', sides: s(0, 1, 0), taste: [-5], known: { buzz: -0.5 } }] },
  dockrow: { title: 'Now everyone wants a double dock', why: 'They saw the first one', follow: [3, 9], rest: 48, options: (c) => [
    { label: 'Sell permits to all', cash: per(c, 1800, 70), sides: s(3, -5, 0), mods: { traffic: [0.12, 60] }, known: { buzz: 1, green: -1.5 } },
    { label: 'One shared dock', cash: -per(c, 700, 30), sides: s(3, -1, 0), mods: { traffic: [0.05, 60] }, known: { trust: 1.5 } },
    { label: 'No more docks', sides: s(-5, 3, 0), known: { trust: -1, green: 1 } }] },
  patrol: { title: 'Hire a lake patrol?', rest: 24, weight: 2, draw: { buzz: 0.06 }, when: (x) => x.homes >= 10, options: (c) => [
    { label: 'Hire for a year', sides: s(-2, 3, 0), mods: { income: [-rent(c, 70, 6), 12], incidents: [-0.35, 12], traffic: [-0.05, 12] }, known: { trust: 1, buzz: -0.5 } },
    { label: 'Use volunteers', gamble: { chance: odds(c, 0.55, { trust: 0.04 }), after: 2, text: 'Volunteer patrol', win: { sides: s(0, 1, 1), mods: { incidents: [-0.2, 12] }, known: { trust: 1.5 }, next: ['watch', 0.7], say: 'going well' }, lose: { sides: s(-4, -1, 0), known: { trust: -1 }, say: 'one volunteer took it too far' } } },
    { label: 'No patrol', sides: s(1, -3, 1) }] },
  watch: { title: 'The volunteers want a real boat', why: 'A good first summer', follow: [6, 12], rest: 48, options: (c) => [
    { label: 'Buy it', cash: -per(c, 1200, 35), sides: s(-1, 2, 0), mods: { incidents: [-0.3, 36] }, known: { trust: 2 } },
    { label: 'Lend them yours', mods: { income: [-rent(c, 20, 1), 18], incidents: [-0.1, 18] }, known: { trust: 0.5 } },
    { label: 'Thank them and stop', sides: s(1, -3, 1), known: { trust: -1 } }] },

  // ---------- neighbors ----------
  variance: { title: 'disagree on a third story', rest: 30, weight: 3, lots: 2, needs: 'smallHome', when: (x) => x.homes >= 6, options: (c) => [
    { label: 'Let the first build', sides: s(0, -3, 0), grow: true, taste: [3, -6], known: { trust: -0.5 }, next: ['copycats', 0.65] },
    { label: 'Allow it for a fee', cash: per(c, 1200, 10), sides: s(0, -4, -1), grow: true, taste: [-2, -6], known: { trust: -1 }, next: ['copycats', 0.4] },
    { label: 'Refuse', sides: s(0, 2, 0), taste: [-5, 3], known: { buzz: -0.5 } }] },
  copycats: { title: 'More owners want a third story', why: 'You said yes once', follow: [4, 12], rest: 40, options: (c) => [
    { label: 'Let them all build', cash: per(c, 1000, 30), sides: s(1, -7, 0), mods: { fees: [0.05, 60] }, known: { green: -2, buzz: 1 } },
    { label: 'Only away from the shore', sides: s(-2, -1, 0), mods: { fees: [0.05, 24] }, known: { trust: 0.5 } },
    { label: 'That was the last one', sides: s(-4, 2, 0), known: { trust: -1, green: 0.5 } }] },
  dispute: { title: 'argue over noise', rest: 10, weight: 3, lots: 2, draw: { trust: -0.05 }, when: (x) => x.homes >= 6, options: (c) => [
    { label: 'Side with the first', taste: [3, -5], next: ['feud', 0.45] },
    { label: 'Side with the second', taste: [-5, 3], next: ['feud', 0.45] },
    { label: 'Pay a mediator', cash: -per(c, 400, 4), taste: [1, 1], known: { trust: 0.5 } },
    { label: 'Stay out of it', plus: FREE, taste: [-2, -2], known: { trust: -0.5 }, next: ['feud', 0.3] }] },
  feud: { title: 'are at it again', why: 'It never got settled', follow: [2, 7], rest: 14, lots: 2, same: true, options: (c) => [
    { label: 'Pay for a tall fence', cash: -per(c, 900, 6), taste: [4, 4] },
    { label: 'Fine them both', cash: per(c, 300, 2), sides: s(0, 1, 0), taste: [-5, -5], known: { trust: 0.5 } },
    { label: 'Let the whole lake vote', gamble: { chance: odds(c, 0.5, { trust: 0.05 }), after: 1, text: 'Neighbor vote', win: { mood: 1, known: { trust: 1.5 }, say: 'settled for good' }, lose: { mood: -2, known: { trust: -1 }, say: 'now everyone is arguing' } } },
    { label: 'Ignore it', plus: FREE, mood: -1, taste: [-3, -3], known: { trust: -0.5 } }] },
  freeze: { title: 'Residents want rates held', rest: 34, weight: 2, when: (x) => x.homes >= 6 && !x.promise, options: () => [
    { label: 'Promise two years', sides: s(0, 0, 7), promise: 24, known: { trust: 2 }, next: 'renew' },
    { label: 'Promise one year', sides: s(0, 0, 4), promise: 12, known: { trust: 1 }, next: ['renew', 0.4] },
    { label: 'No promise', plus: 'free to raise rates', sides: s(0, 0, -4), known: { trust: -0.5 } }] },
  renew: { title: 'They want the rate promise renewed', why: 'The old one ran out', follow: [25, 31], rest: 30, when: (x) => !x.promise, options: () => [
    { label: 'Two more years', sides: s(0, 0, 5), promise: 24, known: { trust: 1.5 } },
    { label: 'Raise bills once, then promise', sides: s(0, 0, -4), promise: 18, mods: { fees: [0.05, 18] }, known: { trust: 0.5 } },
    { label: 'No more promises', plus: 'free to raise rates', sides: s(0, 0, -5), known: { trust: -1.5 } }] },
  council: { title: 'Residents offer to run the shore', rest: 60, weight: 5, draw: { trust: 0.1 }, when: (x) => x.trust >= 3.5 && x.homes >= 8, options: (c) => [
    { label: 'Hand it over', sides: s(-4, 5, 1), mods: { fees: [-0.05, 24], incidents: [-0.15, 24] }, known: { green: 2, buzz: -1 } },
    { label: 'Run it together', cash: -per(c, 250, 15), sides: s(-1, 2, 0), mods: { incidents: [-0.1, 24] }, known: { trust: 1.5, green: 1 } },
    { label: 'Keep control', sides: s(1, -3, 0), known: { trust: -1.5 } }] },
  revolt: { title: 'Residents want to see the books', rest: 36, weight: 6, draw: { trust: -0.12 }, when: (x) => x.trust <= -2.5 && x.homes >= 6, options: (c) => [
    { label: 'Open the books', cash: -per(c, 200, 10), known: { trust: 3 }, gamble: { chance: 0.6, after: 1, text: 'Open books', win: { sides: s(0, 1, 4), say: 'most people calmed down' }, lose: { sides: s(0, 0, -5), say: 'they did not like what they saw' } } },
    { label: 'Give back some fees', sides: s(0, 0, 7), mods: { fees: [-0.08, 12] }, known: { trust: 2.5 } },
    { label: 'Refuse', plus: FREE, sides: s(-1, -1, -7), known: { trust: -1.5 }, next: ['lawyers', 0.5] }] },
  lawyers: { title: 'Residents hired a lawyer', why: 'You kept the books closed', follow: [3, 7], rest: 48, options: (c) => [
    { label: 'Settle with them', cash: -per(c, 900, 45), sides: s(0, 0, 4), known: { trust: 2 } },
    { label: 'Fight it', gamble: { chance: 0.5, after: 4, text: 'Residents\' lawyer', win: { known: { trust: -0.5 }, say: 'the case was dropped' }, lose: { cash: -per(c, 1800, 80), sides: s(0, 0, -4), known: { trust: -1 }, say: 'you must pay them back' } } }] },

  // ---------- the marina and the restaurant ----------
  fuelspill: { title: 'Fuel leaked at the marina', rest: 40, weight: 2, when: (x) => x.slips >= 6, options: (c) => [
    { label: 'Call a cleanup crew', cash: -per(c, 900, 25), sides: s(0, 2, -1), mods: { marinaName: [0.1, 6] }, known: { green: 1, trust: 1 } },
    { label: 'Soak it up yourself', cash: -per(c, 150, 4), gamble: { chance: odds(c, 0.55, { green: 0.03 }), after: 1, text: 'Fuel leak', win: { say: 'caught in time' }, lose: { water: -5, known: { fish: -2, green: -1 }, say: 'it reached the shore' } } },
    { label: 'Keep quiet', plus: FREE, water: -4, mods: { marinaName: [-0.4, 8] }, known: { trust: -1.5, green: -1.5, fish: -1 } }] },
  slipline: { title: 'More people want slips than you have', rest: 24, weight: 3, when: (x) => x.slipsFull, options: (c) => [
    { label: 'Residents first', sides: s(3, 0, 0), mods: { marinaName: [-0.15, 8] }, known: { trust: 1.5, buzz: -0.5 } },
    { label: 'Sell places in the line', cash: per(c, 900, 18), sides: s(-4, 0, -2), mods: { marinaName: [-0.3, 10] }, known: { trust: -1.5 } },
    { label: 'Draw names', sides: s(-2, 0, 1), mods: { marinaName: [0.1, 8] }, known: { buzz: 0.5 } }] },
  wakes: { title: 'Visitors race past the docks', rest: 26, weight: 2.5, draw: { buzz: 0.06 }, when: (x) => x.visitors >= 5, options: (c) => [
    { label: 'Pay for a lake patrol', cash: -per(c, 500, 20), sides: s(-1, 3, 0), mods: { traffic: [-0.05, 18] }, known: { trust: 1, green: 0.5 } },
    { label: 'Slow zone near shore', sides: s(-4, 3, 0), mods: { traffic: [-0.08, 18] }, known: { buzz: -1 } },
    { label: 'Let them have fun', sides: s(2, -5, 0), mods: { sales: [0.1, 6] }, known: { buzz: 1.5, fish: -1 } }] },
  boatshow: { title: 'A dealer wants a boat show at the marina', rest: 30, weight: 2, draw: { buzz: 0.08 }, when: (x) => x.slips >= 10, options: (c) => [
    { label: 'Host the weekend', cash: per(c, 1200, 30), sides: s(2, -4, 0), mods: { traffic: [0.25, 1], marinaName: [0.3, 10] }, known: { buzz: 1.5 }, next: ['demo', 0.6] },
    { label: 'Old wooden boats only', cash: -per(c, 300, 14), sides: s(0, 3, 0), mods: { sales: [0.1, 3] }, known: { green: 0.5, trust: 0.5 } },
    { label: 'No show', sides: s(-2, 1, 0), known: { buzz: -0.5 } }] },
  demo: { title: 'The dealer wants to keep demo boats here', why: 'The show sold well', follow: [2, 6], rest: 48, options: (c) => [
    { label: 'Rent them space', sides: s(0, -3, 0), mods: { income: [rent(c, 140, 3), 24], traffic: [0.08, 24] }, known: { buzz: 1 } },
    { label: 'Only if residents ride free', sides: s(4, -2, 0), mods: { traffic: [0.05, 24] }, known: { trust: 1 } },
    { label: 'No', sides: s(-2, 1, 0), known: { buzz: -0.5 } }] },
  deckband: { title: 'The restaurant wants live music', rest: 28, weight: 3, draw: { buzz: 0.06 }, when: (x) => x.eats, options: (c) => [
    { label: 'Every weekend', cash: per(c, 500, 12), sides: s(3, -5, 0), mods: { restName: [0.3, 12] }, known: { buzz: 2 }, next: ['deckbandlate', 0.6] },
    { label: 'Once a month, early', sides: s(1, -1, 0), mods: { restName: [0.15, 12] }, known: { buzz: 0.5 } },
    { label: 'Keep it quiet', sides: s(-3, 2, 0), known: { buzz: -1, green: 0.5 } }] },
  deckbandlate: { title: 'The band plays past midnight', why: 'Every weekend on the deck', follow: [2, 7], rest: 24, options: (c) => [
    { label: 'Build a sound wall', cash: -per(c, 1200, 25), sides: s(1, 2, -1), known: { trust: 1 } },
    { label: 'Music off at ten', sides: s(-4, 3, 0), known: { buzz: -1 } },
    { label: 'Let them play', sides: s(3, -6, 0), mods: { sales: [0.1, 6] }, known: { buzz: 1.5, trust: -1 } }] },
  fishfry: { title: 'Friday fish fry at the restaurant', rest: 30, weight: 2, draw: { fish: 0.08 }, when: (x) => x.eats, options: (c) => [
    { label: 'Serve fish from the lake', cash: per(c, 400, 10), sides: s(1, -3, 0), mods: { restName: [0.2, 8] }, known: { fish: -1.5, buzz: 0.5 } },
    { label: 'Free for residents once', cash: -per(c, 250, 18), sides: s(1, 0, 4), mods: { restName: [0.15, 8] }, known: { trust: 1.5 } },
    { label: 'Not now', plus: FREE, sides: s(-1, 0, -1) }] },

  loose: { title: 'A boater fell through a loose board', rest: 30, weight: 5, when: (x) => x.piers < 55, options: (c) => [
    { label: 'Pay the doctor and fix it', cash: -per(c, 1500, 30), sides: s(1, 1, 0), mods: { marinaName: [0.1, 6] }, known: { trust: 1 } },
    { label: 'Fix the board', cash: -per(c, 200, 4), mods: { marinaName: [-0.3, 8] }, gamble: { chance: odds(c, 0.6, { trust: 0.05 }), after: 2, text: 'The fall on the pier', win: { say: 'nobody sued' }, lose: { cash: -per(c, 2200, 60), say: 'you settled out of court' } } },
    { label: 'Put up a sign', plus: FREE, sides: s(-3, -1, 0), mods: { marinaName: [-0.6, 12] }, known: { trust: -1 } }] },
  critic: { title: 'A food writer is coming to dinner', rest: 40, weight: 3, when: (x) => x.foodStars >= 3.2, options: (c) => [
    { label: 'Cook something special', cash: -per(c, 600, 6), gamble: { chance: Math.max(0.15, Math.min(0.9, 0.35 + ((c.stars || 3.3) - 3) * 0.5)) /* the better the restaurant, the better the odds */, after: 1, text: 'The review', win: { mods: { restName: [0.6, 14] }, known: { buzz: 1 }, say: 'a glowing review' }, lose: { mods: { restName: [-0.3, 8] }, say: 'slow and overpriced, it said' } } },
    { label: 'Serve the usual', gamble: { chance: 0.5, after: 1, text: 'The review', win: { mods: { restName: [0.25, 10] }, say: 'honest food, it said' }, lose: { mods: { restName: [-0.15, 6] }, say: 'nothing special, it said' } } },
    { label: 'Say you are full', plus: 'no risk', minus: 'no review' }] },
  cook: { title: 'Your cook has another offer', rest: 34, weight: 2.5, when: (x) => x.foodStars > 0, options: (c) => [
    { label: 'Pay a bonus', cash: -per(c, 2400, 8), mods: { restName: [0.15, 12] }, known: { trust: 0.5 } },
    { label: 'Let them go', plus: FREE, mods: { restName: [-0.45, 7] } },
    { label: 'Promote the assistant', gamble: { chance: 0.5, after: 2, text: 'The new cook', win: { mods: { restName: [0.3, 14] }, say: 'guests love the new dishes' }, lose: { mods: { restName: [-0.5, 8] }, say: 'orders come out cold' } } }] },

  // ---------- business ----------
  tower: { title: 'Phone company wants a tower', rest: 96, weight: 1, when: (x) => x.homes >= 10, options: (c) => [
    { label: 'Tall tower', sides: s(0, -7, 1), mods: { income: [rent(c, 220, 1), 96], fees: [-0.03, 96], sales: [-0.1, 96] }, known: { green: -1.5 }, next: ['dish', 0.6] },
    { label: 'Disguise it as a pine', sides: s(0, -3, 0), mods: { income: [rent(c, 110, 0), 96], fees: [-0.01, 96], sales: [-0.03, 96] }, known: { green: -0.5 } },
    { label: 'Turn it down', sides: s(0, 2, -2), known: { green: 0.5 } }] },
  dish: { title: 'The phone company wants a second tower', why: 'The first one is full', follow: [12, 28], rest: 96, options: (c) => [
    { label: 'Build it', sides: s(0, -5, 1), mods: { income: [rent(c, 150, 1), 72], fees: [-0.03, 72] }, known: { green: -2 } },
    { label: 'Ask them to repaint instead', gamble: { chance: 0.5, after: 2, text: 'Tower repaint', win: { sides: s(0, 3, 0), known: { green: 1 }, say: 'you barely see it now' }, lose: { sides: s(0, -1, -1), known: { trust: -0.5 }, say: 'they said no' } } },
    { label: 'One is enough', sides: s(0, 1, -2) }] },
  power: { title: 'Power supplier offers a fixed price', rest: 26, weight: 2, when: (x) => x.homes >= 5, options: () => [
    { label: 'Lock it in, 4% more', plus: 'no surprises', mods: { powerCost: [0.04, 24] } },
    { label: 'Take the market price', gamble: { chance: 0.6, after: 1, text: 'Market power price', win: { mods: { powerCost: [-0.12, 24] }, say: 'down 12%' }, lose: { mods: { powerCost: [0.25, 24] }, next: ['solar', 0.8], say: 'up 25%' } } }] },
  solar: { title: 'A solar farm offers cheap power', why: 'Prices are high', follow: [2, 8], rest: 72, options: (c) => [
    { label: 'Buy in', cash: -per(c, 1500, 70), mods: { powerCost: [-0.2, 60] }, known: { green: 1 } },
    { label: 'Panels by the shore', sides: s(-1, -4, 1), mods: { powerCost: [-0.18, 60] }, known: { green: -1.5 } },
    { label: 'Not now', plus: FREE, minus: 'power stays expensive' }] },
  cover: { title: 'Dam insurance for three years', rest: 36, weight: 1.5, when: (x) => x.damCost > 0, options: (c) => [
    { label: 'Cover all of a failure', cash: -round(c.dam * DAM_FAILURE_SHARE * 0.012 + 200), mods: { damCover: [1, 36] } },
    { label: 'Cover half', cash: -round(c.dam * DAM_FAILURE_SHARE * 0.006 + 100), mods: { damCover: [0.5, 36] } },
    { label: 'No cover', plus: FREE, minus: 'you pay for any failure' }] },
  survey: { title: 'Pipes and lines are due a check', rest: 26, weight: 2, when: (x) => x.homes >= 6, options: (c) => [
    { label: 'Check everything', cash: -per(c, 400, 32), mods: { incidents: [-0.5, 24] }, known: { trust: 0.5 } },
    { label: 'Check the oldest', cash: -per(c, 150, 12), mods: { incidents: [-0.2, 24] }, next: ['mainbreak', 0.15] },
    { label: 'Wait', plus: FREE, mods: { incidents: [0.15, 12] }, next: ['mainbreak', 0.5] }] },
  mainbreak: { title: 'An old main burst', why: 'It was never checked', follow: [4, 16], rest: 24, options: (c) => [
    { label: 'Replace the line', cash: -per(c, 1300, 60), mods: { incidents: [-0.3, 36] }, known: { trust: 1 } },
    { label: 'Patch it', cash: -per(c, 350, 15), plus: 'water back today', mods: { incidents: [0.1, 12] } },
    { label: 'Let it leak a while', plus: FREE, mood: -4, water: -2, mods: { incidents: [0.2, 12] }, known: { trust: -2 } }] },
  ads: { title: 'Advertise the lots?', rest: 10, weight: 4, when: (x) => x.unsold >= 3, options: (c) => [
    { label: 'Billboard and radio', cash: -round(12000 * c.luck), sides: s(0, -2, 0), mods: { sales: [0.4, 4] }, known: { buzz: 1.5 } },
    { label: 'Open house', cash: -round(3000 * c.luck), sides: s(0, -1, 0), mods: { sales: [0.12, 3] }, known: { trust: 0.5 } },
    { label: 'Ask residents to spread the word', gamble: { chance: odds(c, 0.4, { trust: 0.07 }), after: 1, text: 'Word of mouth', win: { mods: { sales: [0.35, 5] }, say: 'friends are asking about lots' }, lose: { mods: { sales: [-0.1, 3] }, say: 'they had complaints to share' } } },
    { label: 'Not now', plus: FREE, minus: 'no new buyers' }] },
};

/** Title in full, with the lots it is about. */
export function choiceTitle(c) {
  const d = CHOICES[c.type];
  if (!c.lots.length) return d.title;
  return `${c.lots.length > 1 ? `Lots ${c.names.join(' and ')}` : `Lot ${c.names[0]}`} ${d.title}`;
}
/** The answers. One that sets a lake rule also says what the rule was, so its effects can be told as a change. */
export const choiceOptions = (c) => CHOICES[c.type].options(c).map((o) => (o.rule ? { ...o, rule: [o.rule[0], o.rule[1], c.rules?.[o.rule[0]] || 'usual'] } : o));

/** What an answer plainly does, as { gains, costs, odds }: see effects.js. What it leads to later, and what it does to the lake's name,
 *  is left for the player to find out. */
export const answerEffects = (o, names = [], homes = 0) => effects(o, names, homes);
/** The same as one list of short lines. */
export function effectLines(o, names = [], homes = 0) {
  const e = effects(o, names, homes);
  return [...e.gains, ...e.costs, ...(e.odds ? [e.odds] : [])];
}
