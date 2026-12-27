// PLACEHOLDER game numbers. None of these are researched real-world prices;
// they exist so the prototype shows plausible-feeling costs. Tune later.
export const M_PER_FT = 0.3048;
export const SQM_PER_ACRE = 4046.856;
export const M3_PER_ACRE_FT = 1233.48;
export const M_PER_MILE = 1609.344;
export const M3_PER_YD3 = 0.764555;

export const MAX_DAM_HEIGHT_FT = 250; // sanity cap; the real limit is the terrain's relief
export const DAM_CREST_WIDTH_M = 6;
export const DAM_SIDE_SLOPE = 3; // 3 horizontal : 1 vertical
export const FREEBOARD_M = 0.9; // dam crest sits this far above the water

export const COST_PER_YD3_FILL = 10; // $ per cubic yard of embankment
export const SPILLWAY_FRACTION = 0.15; // extra on top of embankment cost
// A dam on a river needs a spillway big enough for the river's floods. Placeholder: grows with the square root of the land that drains to
// the dam, and is nothing for the ordinary streams below RIVER_FROM_SQMI. Set RIVER_SPILLWAY_ON to false to switch the rule off.
export const RIVER_SPILLWAY_ON = true;
export const RIVER_FROM_SQMI = 20;
export const RIVER_SPILLWAY_COST = 25000; // $ x (sqrt(square miles drained) - sqrt(RIVER_FROM_SQMI))
export const LAND_COST_PER_ACRE = 12000; // $ per flooded acre
export const SITE_FIXED_COST = 25000; // surveys, permits, etc.

// ---- Lots and roads (milestone 2). ALL PLACEHOLDERS: easy to tune, none researched. ----
export const STARTER_GRANT = 2000000; // never repaid. Meant to cover land + a small dam, with a little left over
export const RING_LAND_COST_PER_ACRE = 12000; // buying the shore land that becomes lots (same as flooded land for now)
export const LOT_PRICE_PER_ACRE = 120000; // sale price follows acreage only (Michael's rule), times a premium for exceptional lots
export const LOT_FULL_ACRES = 0.5, LOT_EXTRA_PER_ACRE = 45000; // the land past the first half acre sells for less an acre; otherwise a few very wide lots earn many times what the same shore does in ordinary ones
export const PREMIUM_PENINSULA = 1.6; // lot with water on several sides
export const PREMIUM_VIEW = 1.4; // gentle rise above the water with a view
// What a two-lane road can be made of, cheapest first (roads.js). FIRST GUESSES: the order and rough spread follow published US road costs and
// lifespans (sources in the README); prices, moods and traffic are tuned for the game.
//   short: for buttons   cost: $ a foot, roadbed included   fix, job: $ a foot to make it like new, and what that is called   wear: condition points lost a year, from 100
//   homes: how many can drive over it before it wears faster   mood: of the homes along it (dust: worse with traffic)   price: times the lot price along it
export const SURFACES = {
  gravel: { name: 'Gravel', short: 'Gravel', cost: 45, fix: 3.5, job: 'Grade', wear: 14, homes: 15, mood: -3, dust: true, price: 0.92 },
  chip: { name: 'Chip seal', short: 'Chip seal', cost: 60, fix: 6, job: 'Reseal', wear: 7, homes: 50, mood: -1, price: 0.97 },
  asphalt: { name: 'Asphalt', short: 'Asphalt', cost: 90, fix: 9, job: 'Repave', wear: 3.5, homes: 150, mood: 0, price: 1 },
  concrete: { name: 'Concrete', short: 'Concrete', cost: 115, fix: 12, job: 'Patch', wear: 1.4, homes: 400, mood: 1, price: 1.02 },
  walks: { name: 'Concrete, sidewalks', short: 'Sidewalks', cost: 140, fix: 14, job: 'Patch', wear: 1.4, homes: 400, mood: 3, price: 1.05 },
};
export const SURFACE_ORDER = Object.keys(SURFACES);
export const START_SURFACE = 'gravel';     // what new roads are made of until the player picks
export const UPGRADE_FACTOR = 1.15;        // a better surface later costs the difference and this much for doing the work twice
export const ROAD_BUSY_MAX = 3;            // a road with far more homes than it is made for wears at most this many times as fast
export const ROAD_COST_PER_FT = SURFACES.asphalt.cost; // for guesses made before a surface is picked
export const ROAD_WIDTH_M = 9;
export const ROAD_SEGMENT_M = 450; // roads are built (and paid for) in pieces about this long
export const FOUR_LANE_MOVE_PER_MILE = 2500000; // moving a major (4-lane) road the lake floods: motorway/trunk classes
export const LOT_PRESETS = [ // frontage on the water, in feet; depth follows (see lotDepthFt)
  { name: 'Skinny', ft: 50 },
  { name: 'Cottage', ft: 75 },
  { name: 'Standard', ft: 100 },
  { name: 'Large', ft: 200 },
  { name: 'Estate', ft: 400 },
];
export const LOT_MIN_FT = 40;
export const LOT_MAX_FT = 500;
export const lotDepthFt = (frontageFt) => Math.max(120, Math.min(450, Math.round(frontageFt * 1.8)));

/** The suggested plan leaves out a connecting road that costs more than this many times what the lots it alone opens would sell for (placeholder; the player can add it back). */
export const LEAVE_OUT_COST_RATIO = 4;

// Extra road costs on difficult ground (placeholders, kept apart from ROAD_COST_PER_FT so they are easy to tune or switch off).
export const TERRAIN_COSTS_ON = true;     // false = steep ground and creeks only warn, as in the first version
export const STEEP_GRADE = 0.1;           // a road on ground steeper than this (10%, measured over 30 m) is "steep"
export const STEEP_EXTRA_PER_FT = 45;     // cuts and fill on steep ground: half again on top of the base price per foot
export const CREEK_MIN_CATCHMENT_CELLS = 400; // water from at least this many 10 m cells (about 10 acres) drains through a crossing
export const CREEK_CROSSING_COST = 25000; // a culvert or small bridge, per creek crossed

// Lake road: the roads behind the lots are joined into one road along the shore. Where lots cannot go (a ravine, a narrow inlet,
// steep ground) the road crosses the gap in a gentle line instead of swinging far inland. All placeholders.
export const RING_GAP_MAX_UNITS = 16;  // longest gap (in lot widths) the lake road will cross directly
export const CHORD_MAX_M = 500;        // longest direct crossing
export const BRIDGE_MAX_M = 80;        // most open water a direct crossing may bridge (a narrow inlet, not an arm of the lake)
export const BRIDGE_EXTRA_PER_FT = 250; // on top of the base road price, per foot over water
export const CLOSE_GAP_MAX_M = 200;    // a gap in the lake road up to this wide is closed by itself (over a narrow inlet if need be) ...
export const CLOSE_GAP_MAX_COST = 150000; // ... if it costs no more than this ...
export const CLOSE_GAP_DETOUR = 4;     // ... and the way round over other roads is at least this many times as long
export const DRAW_BRIDGE_MAX_M = 300;  // longest bridge on a road the player draws
export const RAVINE_MAX_UNITS = 8;     // a gap up to this many lot widths can be sold whole as a ravine lot
export const RAVINE_PRICE_FACTOR = 0.7; // ravine lots sell for this share of the ordinary price per acre
export const RAVINE_MIN_SIZE = 1.3;    // and must be at least this many times an ordinary lot

export const ODD_LOT_MIN_SIZE = 0.4;   // shore left between other lots becomes a lot of its own from this share of an ordinary lot up

// Awkward lots sell for less than their acreage alone would suggest (all placeholders). Each is measured from the lot itself;
// the shares multiply, and never go below LOT_USE_MIN. The road is not in the price: its cost per lot follows from the layout.
export const LOT_USE_MIN = 0.35;       // the least an awkward lot is worth, as a share of its ordinary price
export const CORNER_FROM = 0.8, CORNER_FULL = 0.45, CORNER_SHARE = 0.65; // shorter / longer of the shore edge and the road edge: full price from 0.8 up, 65% at 0.45 or less
export const STEEP_LOT_FROM = 0.12, STEEP_LOT_FULL = 0.4, STEEP_LOT_SHARE = 0.65; // slope from the shore to the road: full price up to 12%, 65% at 40% or more
export const SHALLOW_FROM_FT = 4, SHALLOW_FULL_FT = 1, SHALLOW_SHARE = 0.6; // deepest water within SHALLOW_REACH_M of the shore: full price from 4 ft, 60% at 1 ft or less (no room for a dock or boat)
export const SHALLOW_REACH_M = 60;

// ---- B lots: across the lake road from the lakefront (A) lots. ALL PLACEHOLDERS, none researched. ----
export const B_PRICE_FACTOR = 0.3;         // a B lot sells for this share of the ordinary lakefront price per acre (Michael found 0.4 a bit high)
export const B_LAND_COST_PER_ACRE = 12000; // land for B lots (the same as shore land for now)
export const B_MAX_GRADE = 0.25;           // average slope above this is too steep for a B lot (gentler slopes from STEEP_LOT_FROM up only lower its price)
export const B_MIN_ABOVE_LAKE_M = 0.6;     // lower ground than this above the lake stays wet

// ---- Water, power and residents (milestone 3). ALL PLACEHOLDERS: none researched, all easy to tune. ----
export const DAYS_PER_YEAR = 360;          // 12 months of 30 days
export const REAL_SECONDS_PER_YEAR = 540;  // a game year takes about 9 minutes at normal speed (tunable)
export const SPEEDS = [0, 1, 2, 4];
export const WATER_LINE_PER_FT = 25;       // $ per foot of road laid with a water main (utilities follow built roads: an assumption)
export const POWER_LINE_PER_FT = 20;       // $ per foot of road laid with power lines
export const PLANT_COST = { water: 60000, power: 60000 };      // water works / grid connection: one unit
export const HOMES_PER_PLANT = 20;         // homes one unit can serve
export const PLANT_UPKEEP_PER_MONTH = { water: 400, power: 500 };
export const LINE_UPKEEP_PER_FT_MONTH = { water: 0.1, power: 0.08 };
export const HOME_COST_PER_MONTH = { water: 10, power: 40 }; // running cost per occupied home (treatment, bought power)
export const FAIR_RATE_TOTAL = 0.012;      // water + power, share of property value per year that residents see as fair
export const DEFAULT_RATES = { water: 0.005, power: 0.007 };
export const MAX_RATE = 0.025;
export const BASE_SALE_RATE = 0.1;         // chance a lot with a road, at the suggested price, with good services, finds a buyer in a month (before appeal)
export const PRICE_SENSITIVITY = 2.2;      // sale speed goes with (asking / suggested) to minus this power
export const PRICE_FADE_FROM = 1.3, PRICE_STOP = 1.8; // above this many times the suggested price buyers also start to walk away, and at the second nobody buys
// An owner breaks ground after about 3.7 months and builds for 3, so a home is lived in as long after the sale as when it appeared at once (0.15 a month).
export const BUILD_CHANCE = 0.27;          // monthly chance an owner with water and power breaks ground
export const BUILD_MONTHS = 3;             // from breaking ground to moving in
export const ADD_MONTHS = 2;               // to enlarge a home
export const GROW_CHANCE = 0.012;          // monthly chance a happy home gets bigger (about 14% a year)
export const BUILD_VALUE = [110000, 180000, 280000, 420000]; // house value by size level, for a 0.4 acre lot
export const RESIDENTS = [3, 4, 4, 5];       // people in a home, by size level (Michael: 3 to 5)
export const MOVE_IN_SAT = 60, LEAVE_SAT = 45, GROW_SAT = 65, LEAVE_MONTHS = 3;
export const BANKRUPT_MONTHS = 3;          // cash below zero this many month-ends in a row ends the game (simple rule for now)
// ---- Asking prices (player controlled). The suggested price follows acreage; the player sets an asking price. ----
export const PRICE_FACTOR_MIN = 0.5; // all-lots control: share of the suggested price
export const PRICE_FACTOR_MAX = 1.75; // nobody buys at PRICE_STOP
export const PRICE_FACTOR_STEP = 0.05;
export const PRICE_ROUND = 500; // asking prices are whole multiples of this
export const PRICE_STEPS = [1000, 5000, 20000]; // the buttons on a lot's card, down and up
export const OFFER_SINGLE_FACTOR = 0.9, OFFER_BULK_FACTOR = 0.85, OFFER_MONTHS = 2; // buyer offers: share of the asking price paid at once, and months before the offer lapses
export const OFFER_TOP = 1.15; // an offer never counts the asking price as more than this many times the suggested price

// ---- Happiness, regular tasks, loans, assessments, grants and dam upkeep (milestone 4). ALL PLACEHOLDERS, from the game plan
// unless a line says otherwise. The rules are in mood.js and town.js.
/** False plays by the older rules only (water, power, rates and residents). Turning it on also upgrades older saves. */
export const TOWN_RULES_ON = true;
// Mood
export const TASTE_SPREAD = 10;            // each household's own taste: -10 to +10, so they do not all leave together
export const MOOD_FADE = 0.9;              // assessment and petition moods keep this share each month
export const DRAINED_MOOD = -25;           // while the lake is empty after a dam failure
// What residents want. Each lived-in home is one of these three, so no answer or rule can please everybody. ALL FIRST GUESSES.
// share: how many newcomers there are of each. rates, crowd, water: how strongly they feel about high rates, crowding and the water (1 is average).
export const SIDES = {
  lively: { name: 'Lively', wants: 'boats and events', share: 0.36, rates: 0.8, crowd: 0.7, water: 0.8 },
  quiet: { name: 'Quiet', wants: 'peace and clear water', share: 0.36, rates: 0.8, crowd: 1.3, water: 1.5 },
  thrifty: { name: 'Thrifty', wants: 'low bills', share: 0.28, rates: 1.5, crowd: 1, water: 0.6 },
};
export const SIDE_FADE = 0.93;                                 // share of that mood kept each month: half is gone in about 10 months
export const B_SIDE = { lively: 1, quiet: 0.7, thrifty: 1.6 }; // homes across the road: more who watch their bills
export const SIDE_MOOD_MIN = -26, SIDE_MOOD_MAX = 10;          // limits of the fading mood that answers leave with one side
export const SIDE_PULL = 0.08, SIDE_BUZZ = { lively: 0.05, quiet: -0.05 }; // how strongly the rules, and a lively or quiet name, draw one side and put off another
// Lake rules (rules.js). 'usual' changes nothing. sides: standing mood. mods: shares, as in choices.js. money: $ a month, [fixed, for each home].
export const RULE_REST_MONTHS = 12;        // a rule that was just changed stays this long
export const RULE_BACKLASH = 0.75;         // the side that loses by a change is sore by this much more, for a while
export const LAKE_RULES = {
  boats: { name: 'Boat rules', levels: [
    { id: 'open', name: 'No limits', mods: { traffic: 0.15, incidents: 0.1 }, sides: { lively: 5, quiet: -6 } },
    { id: 'usual', name: 'Usual rules' },
    { id: 'calm', name: 'No wakes after six', mods: { traffic: -0.12 }, sides: { lively: -4, quiet: 3 } },
    { id: 'small', name: 'Small motors only', mods: { traffic: -0.35, sales: -0.15 }, sides: { lively: -12, quiet: 6 } }] },
  shore: { name: 'Shore rules', levels: [
    { id: 'mown', name: 'Lawns to the water', mods: { runoff: 0.25, sales: 0.08 }, sides: { thrifty: 2, quiet: -4 } },
    { id: 'usual', name: 'Usual rules' },
    { id: 'strip', name: 'Reeds along the shore', mods: { runoff: -0.25 }, sides: { lively: -3, quiet: 3 }, money: [-100, -8] },
    { id: 'strict', name: 'No lawn chemicals', mods: { runoff: -0.5, sales: -0.1 }, sides: { lively: -2, quiet: 5, thrifty: -5 }, money: [-150, -12] }] },
  guests: { name: 'Visitors', levels: [
    { id: 'usual', name: 'Residents only' },
    { id: 'weekday', name: 'Weekday passes', mods: { traffic: 0.06 }, sides: { quiet: -3, thrifty: 2 }, money: [80, 9] },
    { id: 'open', name: 'Passes every day', mods: { traffic: 0.2, incidents: 0.15 }, sides: { lively: -2, quiet: -8, thrifty: 4 }, money: [200, 24] }] },
};
export const SERVICES = {                  // `sides`: mood by what a household wants; `mood`: the average. traffic: boats it brings. Costs are first guesses
  beach: { name: 'Beach', cost: 20000, upkeep: 75, mood: 2, sides: { lively: 5, quiet: -1, thrifty: 1 } },
  ramp: { name: 'Boat ramp', cost: 30000, upkeep: 75, mood: 1, sides: { lively: 6, quiet: -3 }, traffic: 0.08 },
  trail: { name: 'Trail', cost: 12000, upkeep: 50, mood: 2, sides: { lively: 1, quiet: 4, thrifty: -1 } },
  dock: { name: 'Community dock', cost: 18000, upkeep: 50, mood: 1, sides: { lively: 4, quiet: -1 }, traffic: 0.04 },
};
// Road wear (the plan gives only the mood range, 0 to -10; the rest are first guesses)
export const ROAD_WEAR_SPREAD = 0.35;     // each stretch wears this much faster or slower, so they do not all need work at once
export const ROAD_GOOD = 70, ROAD_BAD = 20; // no mood cost at ROAD_GOOD or better, the full cost at ROAD_BAD or worse
export const ROAD_MOOD = -10;
export const ROAD_TODO_BELOW = 60;         // a stretch worse than this joins the to-do list
// Petitions
export const PETITION_SHARE = 0.25;        // share of households with the same complaint
export const PETITION_MIN_HIT = 5;         // a cause counts as a complaint when it costs a household this much mood
export const PETITION_MIN_HOMES = 4;       // first guess: no petitions from a handful of homes
export const PETITION_MONTHS = 3, PETITION_MOOD = 5;
export const PETITION_REST_MONTHS = 12;    // first guess: months before the same complaint can come back as a petition
// Incidents, answered by sending a crew
export const INCIDENTS = {
  leak: { name: 'Pipe leak', weight: 3 },
  line: { name: 'Power line down', weight: 3 },
  washout: { name: 'Road washed out', weight: 2 },
  boat: { name: 'Boat stuck', weight: 2 },
};
export const INCIDENT_HOMES = 120;         // monthly chance = homes / this, so about one every 3 months at 40 homes
export const INCIDENT_MAX_CHANCE = 0.4, INCIDENT_MAX_OPEN = 2;
export const CREW_COST_MIN = 300, CREW_COST_MAX = 900;
export const INCIDENT_MOOD = -10, INCIDENT_GRACE_DAYS = 30; // affected homes, once it has been open this long
// Choices (choices.js): enough to keep the player busy, fewer when other things already ask for attention
export const ASKS_PER_MONTH = 1.2;         // aim for everything together: a month is 45 s at normal speed, so about one every 40 s
export const CHOICE_MIN_HOMES = 3, CHOICE_MAX_OPEN = 2, CHOICE_MONTHS = 2; // months to answer
export const DECIDED_KEEP = 12;            // answers and rule changes remembered, for the cards that say why a side feels as it does
export const CHOICE_MOOD_MIN = -10, CHOICE_MOOD_MAX = 8; // limits of the fading mood that answers leave behind
export const CHOICE_MONEY = 3, CHOICE_RENT = 2.5; // how much money is in an answer, paid once and paid monthly: enough to weigh against the mood it buys
export const BROKEN_PROMISE_MOOD = -8;     // raising rates after promising not to
export const REPAVE_ASK_SHARE = 0.1;       // the to-do list asks for repaving once this share of the road length is worn
// Boats, crowding and water quality. ALL FIRST GUESSES. Homes across the road (B lots) go out on the water about two thirds as often as
// lakefront homes, but add as much runoff. Crowding is what limits B lots: a big lake has room for them, a small one does not
// (tuned on 22 measured lakes with BLOTS=1 in tools/town-run.mjs).
export const BOATS_OUT = { A: 0.15, B: 0.1 }; // boats on the water per home at a busy time
export const EMPTY_HOME_BOATS = 0.5; // a home whose household left still sends out this share of its boats (weekend owners)
export const BOAT_ACRES_GOOD = 3, BOAT_ACRES_BAD = 1.25; // acres per boat: no harm at GOOD, all of it at BAD
export const CROWDED_MOOD = { A: -40, B: -30 };  // lakefront owners bought the lake, so they mind most
export const CROWDED_VALUE = { A: 0.4, B: 0.2 }; // share of property value and of buyer interest lost on a fully crowded lake
export const WATER_NATURAL = 70, WATER_RECOVERY = 0.01; // quality drifts back to natural
export const WATER_RUNOFF = 0.12, WATER_WAKES = 0.25; // points a month lost per home per acre, and to wakes on a fully crowded lake
export const WATER_VALUE = [[20, 0.75], [65, 1], [95, 1.05]]; // quality and what it does to property value and to buyers' interest: taking the money at the water's expense comes back in lower fees
export const WATER_MOOD = [[20, -10], [70, 0], [95, 5]]; // quality and the mood that goes with it
// Which lot sizes buyers want now (speeds sales up or slows them down; the range is a first guess)
export const LOT_SIZES = [{ id: 'small', name: 'Small', below: 0.3 }, { id: 'standard', name: 'Standard', below: 1 }, { id: 'large', name: 'Large', below: Infinity }]; // acres
export const DEMAND_MIN = 0.7, DEMAND_MAX = 1.3, DEMAND_MONTHS = 3;
// Special assessments
export const ASSESS_MAX = 0.02;            // of property value
export const ASSESS_MOOD_PER_PCT = -15, ASSESS_NEED_FACTOR = 0.5, ASSESS_REPEAT_FACTOR = 1.5, ASSESS_REPEAT_MONTHS = 24;
// Loans
export const LOAN_RATE = 0.07, LOAN_MONTHS = 240, LOAN_MIN = 10000;
export const LOAN_VALUE_SHARE = 0.03, LOAN_LOT_SHARE = 0.25; // most that can be owed: share of property value + share of unsold lots
export const FIRST_ROAD_SPARE = 20000;      // a day-one loan for the first road brings this much extra, for the first lots' work and running costs
export const FIRST_ROAD_WINDING = 2;       // before lots are laid out the first road is guessed at this many times the straight distance (measured: 0.2 to 8 times on 11 lakes)
// Expansion loan: the bank lends more for a bigger lake than for anything else, because the new lots pay it back
export const GROW_LOAN_FROM = 50;          // people living here before the bank offers it
export const GROW_LOAN_BILL = 0.8;         // most of the expansion's bill it covers
export const GROW_LOAN_LOTS = 0.6;         // and most of what the new lots should sell for
export const GROW_LOAN_PER_LOT = 2500, GROW_LOAN_SPARE_MAX = 500000; // the loan also brings this much a new lot, to get going
// Lot prices rise with the town: suggested price x (1 + people / TOWN_PRICE_PEOPLE), up to TOWN_PRICE_MAX times. They fall again if people leave.
export const TOWN_PRICE_PEOPLE = 400, TOWN_PRICE_MAX = 2.5;
// Grants, paid in equal parts (see grants() in town.js for the goals)
export const GRANT_HOMES_SHARE = 0.9;      // "homes on 90% of lots"
export const SETTLEMENT_GRANT = { opens: 50, total: 45000 };
export const EXPANSION_GRANT_SHARE = 0.6; // of the new dam's cost
export const EXPANSION_GRANTS = [{ opens: 40, max: 750000 }]; // one per expansion, paid whole when work starts; later expansions get none
export const RANKS = [{ pop: 0, name: 'New lake' }, { pop: 50, name: 'Settlement' }, { pop: 150, name: 'Village' }, { pop: 300, name: 'Town' }, { pop: 600, name: 'Lake city' }];
// Dam
export const DAM_START_RATING = 80, DAM_INSPECTION_COST = 2000;
export const DAM_UPKEEP = {                // yearly cost as a share of the dam's own cost, and rating points a year
  minimal: { name: 'Minimal', share: 0.003, rating: -5 },
  standard: { name: 'Standard', share: 0.01, rating: 0 },
  extra: { name: 'Extra', share: 0.02, rating: 5 },
};
export const DAM_GRADES = [                // best first; fail = chance of failure in a year
  { name: 'Good', from: 70, fail: 0.001, mood: 0 },
  { name: 'Fair', from: 40, fail: 0.005, mood: -3 },
  { name: 'Poor', from: 0, fail: 0.03, mood: -10 },
];
export const DAM_ORDER_SHARE = 0.05;       // repair order, share of the dam's cost
export const DAM_FAILURE_SHARE = 0.25, DAM_DRAINED_MONTHS = 6;
// ---- A bigger lake: a new dam downstream at the same water level (grow.js). ALL PLACEHOLDERS, none researched. ----
export const GROW_MIN_SHARE = 0.05;        // a new dam must make the lake at least this much bigger
export const GROW_SUGGEST_SHARE = 0.25;    // the spot suggested first makes it at least this much bigger, if the cash allows
export const LOT_FLOODED_SHARE = 0.2;      // a lot is lost when more than this share of its dry ground (or its middle) goes under
export const BUY_OUT_FACTOR = 1.25;        // paid for a sold lot or a home the lake takes: this many times what it is worth
export const GROW_LOT_REACH_M = 150;        // new lots may also fill open shore this close to the new water, so they meet the old lots
export const OLD_DAM_REMOVE_SHARE = 0.08;  // taking the old dam down, as a share of what it cost
export const GROW_TODO_SOLD = 0.7;         // the to-do list suggests a bigger lake once this share of the lakefront lots is sold
export const GROW_TODO_CASH = 300000;       // and there is this much cash
export const LAKE_FILL_MONTHS = 6;         // first guess: months for a bigger lake to fill behind a new dam
// What the lake becomes known for (story.js): hidden from the player. ALL FIRST GUESSES, tuned with STORY=1 in tools/town-run.mjs.
// Each is what a score at its very top gives; [a, b] is used when a good and a bad score differ.
export const STORY_FADE = 0.982;           // scores keep this share each month, so half is gone in about 3 years
export const STORY_NATURE = 0.35;          // how much one lake leans differently from another
export const STORY_VALUE = { fish: [0.08, 0.05], green: [0.045, 0.08], trust: [0.01, 0.05], buzz: [0, -0.08] }; // home values: quiet lakes gain some
export const STORY_SALES = { fish: 0.2, trust: 0.15, green: 0.1 };                   // buyer interest
export const STORY_SIZE_BUZZ = { small: 0.4, standard: 0.2, large: -0.25 };          // lively lakes sell small lots, quiet lakes large ones
export const STORY_TRAFFIC = { fish: 0.08, buzz: [0.15, 0.1] };                      // boats
export const EXTRA_BOATS_MAX = 0.4;        // extra boats from answers and fame level off below this share, however many offers are taken
export const STORY_SPENDING = { fish: [8, 0], buzz: [22, 0] };                      // $ a month per home that visitors to a well-known lake leave behind
export const STORY_INCIDENTS = { buzz: [0.35, 0.2], trust: -0.2 };                   // breakdowns
export const STORY_MOOD = { trust: 5, buzz: [-2, -1] };                         // mood points
export const STORY_WATER = { green: [10, 12] };                                      // points the natural water quality moves
export const STORY_FISH_WATER = 0.03;      // fishing gained or lost a month in very clear or murky water
export const FOLLOW_KEEP_MONTHS = 14;      // a follow-up question that finds no quiet month by then is dropped
// ---- The marina and the restaurant (marina.js). ALL FIRST GUESSES, tuned in simulations at an older town size: rerun when town sizes change. ----
export const MARINA = {
  opens: 150,                              // people the town must have had
  months: 6,                               // to build
  base: 120000, pierBase: 20000, perSlip: 6000, // building, ramp and parking; a later pier; each slip
  sizes: [10, 20, 40], perPier: 20, maxSlips: 200, // one lakefront lot holds one pier
  visitorSensitivity: 5, // the same for visitors, who can go to another lake
  rent: 125, rents: [0.67, 1, 1.4, 1.9], rentSensitivity: 2, // $ a month for 1; the player's choices; how fast demand falls as rent passes what people would pay
  worthBase: 0.25, worthStar: 0.25,        // what people would pay, as a share of `rent`: 1 at 3 stars, 1.5 at 5
  wreck: 1, sound: 2.2,                    // nobody rents at this rating however cheap; from this one on nobody is put off
  wantB: 0.4, wantA: 0.05,                 // share of homes that want a slip at the price they think it is worth
  visitorsPerAcre: 0.35, crowdPutsOff: 0.8, visitorsLike: { fish: 0.3, buzz: 0.2 }, // visitors who want one per lake acre; less when crowded; more or fewer by what the lake is known for
  fillShare: 0.25,                         // of the gap between wanted and rented slips closed each month
  store: 20, upkeep: 400, upkeepPerSlip: 12, // $ a month: bait, ice and snacks per rented slip; insurance, power and phone; the same per slip
  help: [{ pay: 0, slips: 12 }, { pay: 1400, slips: 40 }, { pay: 4200, slips: 110 }, { pay: 9800, slips: 260 }], // dock help: wages a month and the boats it can look after: nobody, part time, full time, a crew
  helpBest: 0.5, helpSlope: 1.25, helpWorst: 1.6, helpEasy: 0.6, // rating: all the help boaters could want; how it falls as each helper gets more boats
  care: { little: { pay: 3, to: 35 }, normal: { pay: 12, to: 78 }, thorough: { pay: 22, to: 96 } }, // pier upkeep: $ a slip a month, and the condition (0 to 100) it settles at
  carePace: 0.06, careGood: 70, careMoves: 1, // how fast condition moves; the condition that neither helps nor hurts; rating at 100, and twice that at the worst
  startRating: 3, ratingPace: 0.08, waterMoves: 0.4, crowdMoves: 0.9, // rating a new marina has; share of the gap closed a month; clear water; a crowded lake
  fuelCost: 60000, fuelBoat: 9, fuelStars: 0.25, fuelHomes: 0.5, // fuel dock: price; profit a boat a month; rating; share of lakefront homes that fill up there
  hireCost: 120000, hireBoats: 4, hireDays: 6, hirePrice: 220, hireKeep: 0.3, hireOut: 0.3, // boats to rent out: price for all; days each goes out a month at 3 stars; $ a day; share kept after fuel, repairs and insurance; out at a busy time
  residentBoats: 0.05, visitorBoats: 0.15, // boats out at a busy time per slip, on top of the home's own
  moodA: 1, moodB: 4, visitorMood: { A: -8, B: -3 }, // open marina at 3 stars (B: when everyone who wants a slip has one); every slip let to visitors
  valueB: 0.05, growB: 1.5,                // B homes: extra value, and how much faster they add people
};
export const MARINA_GRANT = { opens: MARINA.opens, share: 0.25, max: 90000, months: 12 };
// Checked against surveys of US restaurants (sources in the README): about $3,600 to build and $10,600 in yearly sales per seat, food 34% and wages 36% of sales.
export const RESTAURANT = {
  opens: 100, months: 6, seatCost: 3600, sizes: [40, 80], crews: [2, 3, 5], // people it takes; $ a seat; seats; crew a shift for 40 seats
  menus: {                                 // $ a guest, share of sales spent on food, guests one worker can look after a shift, appeal to residents and to outside guests, how much outside guests care about the rating
    grill: { price: 16, food: 0.32, perWorker: 17, near: 1.2, far: 1.05, farPower: 2 },
    family: { price: 22, food: 0.34, perWorker: 13, near: 0.95, far: 0.8, farPower: 2.6 },
    supper: { price: 36, food: 0.38, perWorker: 8, near: 0.4, far: 0.8, farPower: 3.6 },
  },
  days: { weekends: { days: 13, shifts: 1, reach: 0.7 }, dinners: { days: 26, shifts: 1, reach: 1 }, allday: { days: 30, shifts: 2, reach: 1.3 } }, // days a month, shifts a day, share of possible trade it catches
  visits: 2.2, visitsBoat: 3, outside: 400, outsideAcre: 0.8, outsideAcresMax: 600, farLikes: { buzz: 0.4, fish: 0.2 }, // meals a month per resident and per rented slip; outside guests, more on a bigger and better known lake
  nearPower: 1.7, turns: 1.6, stretch: 1.2, drainedTrade: 0.4, luck: 0.08, // how much residents care about the rating; times a seat fills a shift; how far a crew can be pushed; trade left when the lake is empty; swing from month to month
  shiftPay: 117, bills: 700, billsSeat: 8, billsShare: 0.14, // one worker for one shift (6.5 hours at $18 with taxes); power, insurance, supplies and repairs a month, per seat, and as a share of sales
  startRating: 3, ratingPace: 0.08, easyLoad: 0.6, serviceBest: 0.75, serviceSlope: 1.9, serviceWorst: 1.4, waitHurts: 0.5, waterMoves: 0.3, crowdMoves: 0.3, regulars: 0.3, regularMonths: 36, // what moves the rating
  rentShare: 0.06, rentLeast: 500, operatorNeeds: 300, closeYear: 0.12, quitAfter: 6, letMonths: 4, // rented out: share of sales as rent, profit an operator needs, chance a year of closing, losing months before giving up, months empty at least
  mood: 3, emptyMood: -2,                  // residents' mood at 3 stars, and while it stands empty
};
export const MARINA_STORY = { visitors: { buzz: 0.08, fish: -0.03 }, restaurant: { buzz: 0.03 } }; // pushes a month on what the lake is known for
// ---- From the sale to the home (deals.js), the monthly bills and rising costs. ALL PLACEHOLDERS, none researched; tuned in simulations. ----
export const DEPOSIT_SHARE = 0.1;          // paid when the buyer signs; the rest at closing, once the lot is ready
export const LOT_WORK = {                  // getting a lot ready; `ground` parts grow with the lot, `shore` only on the lakefront
  clear: { name: 'Clear the trees', cost: 3000, ground: true },
  grade: { name: 'Grade the ground', cost: 4500, ground: true },
  hookup: { name: 'Driveway and hookups', cost: 3000 },
  shore: { name: 'Shore protection', cost: 1500, shore: true },
};
export const LOT_WORK_ACRES = 0.45, LOT_WORK_B = 0.6, LOT_WORK_STEEP = 1.6; // lot size the costs are for; share for a lot across the road; ground work on a steep lot
export const FINISHES = {                  // cost and what the buyer adds at closing (shares), months, and the household's liking for the town
  basic: { name: 'Basic', cost: 0.65, back: 1, months: 1, taste: -4 },
  standard: { name: 'Standard', cost: 1, back: 1.1, months: 2, taste: 0 },
  premium: { name: 'Premium', cost: 1.7, back: 1.15, months: 3, taste: 4 },
};
export const DEAL_WAIT_MONTHS = 8;         // a buyer whose lot nobody has started on leaves, with the deposit
export const DEAL_FALLS = 0.05;            // chance that the buyer's loan falls through at closing
export const PERMITS = {                   // home sizes 1 to 4: what owners start with, may grow to, and how soon they break ground
  small: { name: 'Small only', start: 1, most: 1, pace: 1.6 },
  any: { name: 'Any size', start: 1, most: 4, pace: 1 },
  large: { name: 'Medium and up', start: 2, most: 4, pace: 0.6 },
};
// Surprises. The last answer is free and is what happens when nobody answers. cost: $; pays: share of the cost the buyer adds at closing;
// months: delay; taste: the household's liking; mood: the whole town's, fading; walks: chance that the buyer leaves.
export const SNAGS = {
  soil: { title: 'Soft ground', when: 'work', options: [{ label: 'Truck in gravel', cost: 4000, text: 'work goes on' }, { label: 'Let it settle', months: 2, text: '2 months later' }] },
  tile: { title: 'Old farm drain found', when: 'work', options: [{ label: 'Move the drain', cost: 2500, text: 'dry yard' }, { label: 'Cap it', taste: -6, text: 'wet yard, owner less happy' }] },
  seawall: { title: 'Buyer wants a seawall', when: 'work', shore: true, options: [{ label: 'Build it', cost: 6000, pays: 1.35, months: 1, text: 'buyer pays 35% on top, 1 month later' }, { label: 'Say no', walks: 0.25, text: '1 in 4 buyers walk away' }] },
  builder: { title: 'Builder is behind', when: 'build', options: [{ label: 'Pay a second crew', cost: 3000, text: 'on time' }, { label: 'Wait', months: 2, text: '2 months later' }] },
  setback: { title: 'House too close to neighbor', when: 'build', options: [{ label: 'Make them redraw', months: 1, text: '1 month later' }, { label: 'Allow it', mood: -2, text: 'neighbors less happy' }] },
};
export const SNAG_CHANCE = { work: 0.12, build: 0.06 }, SNAG_MAX_OPEN = 2, SNAG_MONTHS = 2; // a month on each lot; open at once; months to answer
export const BILLS_FROM_MONTH = 6;         // the first half year has no such bills
export const LOT_TAX_SHARE = 0.01;         // property tax and mowing on lots not sold yet, share of the suggested price a year
export const STAFF_PER_HOME = 20;          // office and grounds staff, $ a month per lived-in home
export const COST_RISE = 0.5;              // roads, lines and lot work get dearer half as fast as lot prices when the town grows
// ---- Wide lots (widelots.js): what their buyers expect. PLACEHOLDERS, tuned in simulations. ----
export const WIDE_FROM_ACRES = 1;          // a lot this size or smaller is an ordinary one (100 ft of waterfront is about 0.4 to 0.7, 200 ft about 1.7)
export const WIDE_PRICE_CUT = 0.5;         // with none of the wishes met, the land past the first half acre is worth this much less
export const WIDE_SLOWER = 0.5;            // and the lot is this much less likely to sell in a month
// ---- Loans that come and go (town.js): a way back for a town in trouble. PLACEHOLDERS, tuned in simulations. ----
export const GROW_LOAN_REST = 96;          // months a loan for a bigger lake asks for no payments: interest is added, and lot sales pay it down
export const LOAN_FROM_SALES = 0.4;        // share of every closing that pays loans down while there is one; the monthly payment falls with it
export const ROAD_LOAN_SHARE = 0.5;        // the bank also lends for a road, up to this share of what the lots it opens should sell for
export const BANK_HELP = { rest: 12, cushion: 60000, every: 60 }; // out of cash: months without payments, cash above zero it lends, months before it helps again
// ---- Looking after single lots (household.js) and lake event results (results.js). ALL FIRST GUESSES, checked in simulations. ----
export const CALLS_PER_MONTH = 4;          // house calls the player has time for: each visit or gift takes one
export const VISIT_WARM = 2;               // mood from sitting down with a household; it also shows what they like
export const GIFTS = {                     // things from the lake, not money. Mood when it does not match what they like (`warm`) and when it does (`liked`)
  pie: { name: 'Rhubarb pie', short: 'a rhubarb pie', warm: 3, likes: null, liked: 3 },
  map: { name: 'Fishing spots map', short: 'your map of the fishing spots', warm: 1.5, likes: 'fishing', liked: 8 },
  boat: { name: 'Afternoon on your boat', short: 'an afternoon on your boat', warm: 2.5, likes: 'boating', liked: 8 },
  raft: { name: 'Homemade swim raft', short: 'a homemade swim raft', warm: 2, likes: 'swimming', liked: 8 },
  oak: { name: 'Young oak to plant', short: 'a young oak', warm: 1.5, likes: 'gardening', liked: 8 },
  wood: { name: 'Load of firewood', short: 'a load of firewood', warm: 2, likes: 'cookouts', liked: 8 },
};
export const GIFT_REST_MONTHS = 12;        // months before the same household can get another gift
export const WARM_MAX = 12, WARM_MIN = -10, WARM_FADE = 0.94; // most mood that gifts and visits can add, and a broken promise can take; share kept each month (half gone in about 11 months)
export const FRIEND_WARM = 5, FRIEND_MOOD = 75, FRIEND_CHANCE = 0.08, FRIEND_REST_MONTHS = 36, FRIEND_TOWN_REST = 4; // goodwill and mood it takes to bring a friend; chance a month; months before the same household, or anybody, does so again
export const OPEN_HOUSE = { cost: 400, interest: 1.5, months: 3, rest: 9 }; // buyers come this much sooner, for this long; months between two on one lot
export const SHADE_TREES = { cost: 900, interest: 0.1, mood: 2, value: 2500 }; // for a 0.4 acre lot; for good
export const STORY_LINES = 8;              // lines kept of what happened on a lot
export const WINNER_WARM = 3;              // mood of a household that wins a tournament
export const VOW = { from: 4, months: 6, warm: 4, share: 0.5, kept: 3, broken: -12 }; // a promise to fix a complaint: mood it must cost, months to do it, goodwill at once, share of it that must go, goodwill when kept and when not
export const FAVORS = {                    // what a household does for the player, and the goodwill it uses up
  show: { cost: 4 },                       // shows buyers around the nearest lot for sale: an open house without the bill
  speak: { cost: 5, mood: 1.5, rest: 6 },  // speaks up for the player: mood of every home, fading; months between two in the town
};
export const PLANS = {                     // one change to a house going up. months: longer or shorter; liking: how the household feels about the place afterwards, for good
  bigger: { months: 2, liking: -4 },       // one size up, and a payment that stretches them
  keep: { months: 1 },                     // the crew works around the old trees, which stay (see SHADE_TREES)
  hurry: { months: -1, cost: 2500, liking: -3 }, // finished sooner, corners cut
};
// ---- Haggling over an offer below asking (haggle.js). FIRST GUESSES, checked in simulations. ----
// share: how much of the gap between the offer and the asking price the buyer could still cover; rounds: counters they will sit through
export const BUYERS = {
  love: { weight: 3, share: [0.55, 1], rounds: 3 }, cash: { weight: 3, share: [0.1, 0.45], rounds: 2 }, bank: { weight: 2, share: [0.25, 0.55], rounds: 2 }, rival: { weight: 2, share: [0.4, 0.85], rounds: 1 }, bulk: { weight: 0, share: [0.15, 0.6], rounds: 2 },
};
export const HAGGLE = { far: 0.35, step: 0.6, trees: 2, down: 0.3, downCut: 0.02 }; // a counter this share of the gap above their limit counts double; share of what is left they come up; what shade trees add to their limit, times the cost; bigger deposit, and what it takes off the price
