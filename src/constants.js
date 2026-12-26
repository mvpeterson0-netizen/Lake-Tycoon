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

export const COST_PER_YD3_FILL = 15; // $ per cubic yard of embankment
export const SPILLWAY_FRACTION = 0.15; // extra on top of embankment cost
export const LAND_COST_PER_ACRE = 12000; // $ per flooded acre
export const SITE_FIXED_COST = 25000; // surveys, permits, etc.

// ---- Lots and roads (milestone 2). ALL PLACEHOLDERS: easy to tune, none researched. ----
export const STARTER_GRANT = 3000000; // never repaid. Meant to cover land + a small dam, with a little left over
export const RING_LAND_COST_PER_ACRE = 12000; // buying the shore land that becomes lots (same as flooded land for now)
export const LOT_PRICE_PER_ACRE = 60000; // sale price follows acreage only (Michael's rule), times a premium for exceptional lots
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

// ---- Asking prices (player controlled). The suggested price follows acreage; the player sets an asking price. ----
export const PRICE_FACTOR_MIN = 0.5; // all-lots control: share of the suggested price
export const PRICE_FACTOR_MAX = 2;
export const PRICE_FACTOR_STEP = 0.05;
export const PRICE_ROUND = 500; // asking prices are whole multiples of this
