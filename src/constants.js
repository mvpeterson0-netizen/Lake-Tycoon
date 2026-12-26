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
