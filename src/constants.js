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
export const PREMIUM_PENINSULA = 1.6; // lot with water on several sides
export const PREMIUM_VIEW = 1.4; // gentle rise above the water with a view
export const ROAD_COST_PER_FT = 90; // building a two-lane lot road along the back of the lots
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
export const RAVINE_MAX_UNITS = 8;     // a gap up to this many lot widths can be sold whole as a ravine lot
export const RAVINE_PRICE_FACTOR = 0.7; // ravine lots sell for this share of the ordinary price per acre
export const RAVINE_MIN_SIZE = 1.3;    // and must be at least this many times an ordinary lot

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
export const BUILD_CHANCE = 0.15;          // monthly chance an owner with water and power starts a home
export const GROW_CHANCE = 0.012;          // monthly chance a happy home gets bigger (about 14% a year)
export const BUILD_VALUE = [110000, 180000, 280000, 420000]; // house value by size level, for a 0.4 acre lot
export const RESIDENTS = [2, 3, 3, 4];
export const MOVE_IN_SAT = 60, LEAVE_SAT = 45, GROW_SAT = 65, LEAVE_MONTHS = 3;
export const BANKRUPT_MONTHS = 3;          // cash below zero this many month-ends in a row ends the game (simple rule for now)
// ---- Asking prices (player controlled). The suggested price follows acreage; the player sets an asking price. ----
export const PRICE_FACTOR_MIN = 0.5; // all-lots control: share of the suggested price
export const PRICE_FACTOR_MAX = 2;
export const PRICE_FACTOR_STEP = 0.05;
export const PRICE_ROUND = 500; // asking prices are whole multiples of this
export const OFFER_SINGLE_FACTOR = 0.9, OFFER_BULK_FACTOR = 0.85, OFFER_MONTHS = 2; // buyer offers: share of the asking price paid at once, and months before the offer lapses
