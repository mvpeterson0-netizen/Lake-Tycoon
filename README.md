# Lake Tycoon

Scout a real spot in Iowa, dam a valley, and watch the lake fill on real terrain.
Then plan lots and roads, sell them, run water and power, and grow a town.

## Run it

    npm install
    npm run dev      # then open the printed URL (also reachable from a phone on the same network)
    npm test         # flood/dam logic tests
    npm run build    # static site in dist/

Open a site directly with `#site=lat,lon`, e.g. `/#site=40.84,-92.88`.

## How it works

- **Scouting map**: Leaflet over hillshaded AWS Terrain Tiles ("Terrarium" encoding), Iowa only (coarse outline). Zooming in switches to real aerial photos (Hills/Photo button). Roads, towns and existing lakes are drawn on top from bundled files in `public/data/` (about 0.8 MB gzipped).
- **Site**: "Scout this spot" fetches the zoom-14 elevation tiles for a 4 km square and resamples them to a 10 m grid. When the lake reaches the edge, or you pan/zoom past it, more terrain is fetched around the same centre (4 km more each time, up to 12 km for now; only new tiles are downloaded).
- **Ground**: `src/photo.js` loads USGS "Imagery Only" tiles (about 1.8 m a pixel at best) and `src/ground.js` draws them with the lake in WebGL. If the photos or WebGL are missing, the ground is drawn from the elevation data instead. Close up, the shader cleans and sharpens the same photo and adds fine leaf and grass texture. Homes, streets and price tags are drawn by `src/art.js`; `src/docks.js` places docks and boats so that all of each one is on the water.
- **Layout**: the map fills the screen, with the key figures above it, the clock on it and five buttons below: Lots, People, Build, Lake, Money. Those pages cover the whole screen (Lots sits beside the map on wide screens) and the middle button turns into Map. What needs the player stands on the map as a buoy sign: diamond = costs to wait, circle = their call with a deadline, square = no rush. "Take me there" flies to each place in turn and shows the issue under the map. The clock holds while an issue or a page is open.
- **Dam**: tapping snaps to the nearest stream (flow accumulation after pit filling), places a wall across the valley, and fills everything upstream below the water level. Water spilling around the wall is flagged.
- **Numbers**: acres, shoreline (stair-step corrected), depth and volume come from the grid. Costs use placeholder prices in `src/constants.js`; they are not researched.

## A bigger lake

- "Plan a dam downstream" (Lake page, or Bigger lake in Build) pauses the clock and reuses the dam and lot screens. The new dam holds the same water level, so it is taller; a lake can grow several times.
- `src/grow.js` holds the rules: suggested spot, what goes under, the old dam, moved roads, the bill, filling. `plan.js` keeps new lots and roads as drafts (`batch` = expansion number) until the player pays, so leaving puts everything back.
- Homes and sold lots under the new water are bought out at `BUY_OUT_FACTOR` times their value. The old dam is always taken down. Short flooded stretches of road are led round; a road over the old dam is taken up and everyone who used it gets another way out (`reconnect`), built with the works. A dam that cuts lots off or stands on them is refused.
- New lots also fill open shore within `GROW_LOT_REACH_M` of the new water and start where the old lots end, and the lake road is joined up (`closeRing`).
- Upper dam: where the lake would run up a river past the largest survey, a second wall ends it (`dam.up`, `upperDam` in `grow.js`). It is placed by itself, can be dragged, moved or removed, and stays when the lake grows again (`built`, not paid for twice). `growDam` turns a dam to the narrowest way across where the stream bends, and `facing` puts the water on the side of today's lake, because a flat river does not show which way it runs.
- Roads at a dam run along its top (`src/damroad.js`), also in games saved before that (`mendDamRoads`).
- Outside the survey the map shows plain aerial photos (`aroundPhoto`).
- The lake fills over `LAKE_FILL_MONTHS`; new lots sell once it is full. `game.filling` is saved; older saves open without them.
- Paying for it: the first expansion gets a grant the day work starts (`EXPANSION_GRANTS`, once enough people have lived here), and from `GROW_LOAN_FROM` people the bank lends up to `GROW_LOAN_BILL` of the bill or `GROW_LOAN_LOTS` of what the new lots should sell for, whichever is less (`growLoanRoom`).
- All `GROW_*`, `OLD_DAM_*` and buy-out numbers are placeholders.

## Known limits

- Existing reservoirs show as flat land at their water level in the elevation data, so they are drawn as outlines plus a name and cannot be "dug".
- Roads shown are motorway/trunk/primary/secondary only; county and local roads are not included yet.
- The elevation grid is about 10 m, so small features (levees, culverts) are not modelled. The Iowa outline is coarse.
- The survey limit of 12 km square is a memory/speed choice, not a design rule.
- Photos: map services and data available from U.S. Geological Survey, National Geospatial Program (free, public domain).
- A photo shows what is there today, so real roads and trees can sit a few metres off the drawn ones.
- Map data comes from Overture Maps (derived from OpenStreetMap); see `tools/README.md`.

## Site grade (Iowa map)

Tapping a spot shows a quick grade card (src/grade.js, gradecalc.js, gradecard.js). It uses the game's own dam, flood,
cost and 4-lane-road rules on zoom-13 elevation tiles (4 tiles, about 400 KB; a lake that outgrows the 4 km square is
looked at again in an 8 km one). Checked against the same rules on full-detail (zoom 14) terrain at 27 random Iowa
spots plus 3 known ones: verdict agreed at 25 of 27, acres the grant buys were within 25% at 14 of 16 lake sites
(median error +2%), lots about -7%. Against the real site screen at the grade's dam height: lots about -5% median,
cost of the real purchase about 10% under the estimate. Misses happen where a coarse valley floor sits in a slightly
different place. All grade numbers (minimum 10 acres, 10% reserve, lot share of shoreline) are placeholders in gradecalc.js.

Growth later: the grade also tries taller dams (up to 60 ft) and a second dam 0.6 to 1.8 km downstream, takes the biggest lake
either makes, and shows it as Limited (<200 ac), Some (<800) or High. Each tier raises the lots counted for the grade word by 25%.
These growth numbers are rough (the same site can land one tier apart between quick and full-detail terrain; 8 of 11 sites
matched). Earthwork (digging) growth is not estimated.

Growth options on the card: taller dam (up to 60 ft), up to three stages of a new dam downstream that holds the same water level (so each is built taller than the first, as the ground is lower), and digging out low shore ground (rough, placeholder price $8/yd3). Each stage's cost is what it adds over the stage before.

## Town rules (happiness, tasks, loans, grants, dam upkeep)

- `src/simbase.js` shared readers and the ledger, `src/mood.js` why households are happy or not, `src/town.js` everything else (dam, road wear, incidents, petitions, demand, assessments, loans, grants, expansions). `src/sim.js` runs the month and calls them. All state is plain data in `sim.town` and is saved with the game.
- `src/townui.js` writes the parts of the People, Lake and Money pages.
- `TOWN_RULES_ON` in `src/constants.js` turns the rules on. With it off the town plays by the older rules only. Saves from before the rules are upgraded when opened.
- `src/deals.js` takes a lot from the contract (10% down) through lot work, closing and permit to the owner's home, with finishes, home sizes and surprises; `src/dealui.js` draws it. `src/widelots.js` holds what buyers of lots over an acre expect: land past the first half acre sells for less, and for half of that without sidewalks, beach, dock and trail.
- Loans (`town.js`): a bigger lake's loan asks for no payments for 8 years while 40% of every closing pays it down; the bank also lends on the lots a road opens, and helps a town out of cash once in 5 years.
- `src/choices.js` holds the questions the town asks (weeds, tournaments, rentals, docks and so on), each with two to four answers. `town.js` paces them: everything that asks for the player in a month counts first, and questions fill what is left up to `ASKS_PER_MONTH`. It also tracks boats per acre and water quality.
- Lot prices rise with the town (`townPrice`, `priceLot`): `lot.base` is the layout's own price, `lot.suggested` is that times the town's size factor, set every month.
- Prices and rates are in `src/constants.js`; what each answer does is in `src/choices.js`.
- Crowding (`BOATS_OUT`, `BOAT_ACRES_*`, `CROWDED_*`): homes put boats on the lake, empty ones half as many. Fewer acres per boat costs mood, property value, buyer interest and water quality, most of all for A lots. `BLOTS=1 node tools/town-run.mjs lakes.json 15 15` compares no, half and every B lot on lakes measured with their B lots.
- `ANSWERS=all node tools/town-run.mjs lakes.json 20` compares the answers to each question, one at a time.
- `node tools/town-run.mjs lakes.json [games] [years]` plays measured lakes for many years under different choices.

## What residents want, and lake rules

- Every lived-in home is lively, quiet or thrifty (`home.side`, `SIDES` in `src/constants.js`). They weigh rates, crowding and water differently, and answers, lake rules and the beach, ramp, trail and dock please one kind and cost another.
- `src/rules.js` holds the lake rules (boats, shore, visitors): each level lasts until it is changed, at most once in `RULE_REST_MONTHS`. They also decide who moves in next. `wishes` in `town.js` lists what residents ask for, with homes for and against; `rulePreview` says how many homes a change may drive out.
- Every answer in `src/choices.js` must show a gain and a cost. `src/effects.js` puts them in words, `test/choices.test.js` checks it.
- Murky water lowers property value and buyers' interest (`WATER_VALUE`).

## Tap a value to see the sum behind it

- `src/explain.js` is the shared part: wrap a value in `tap(key, text)` and register `explain(key, () => ({ title, lines, total, note, go }))` once. Its header comment lists the fields. `src/why.js` holds the cards for the site budget, lots, monthly table, status row, loans and a bigger lake.
- `spend()` and `earn()` in `src/simbase.js` take what an amount was for and how it was worked out. They are kept in `sim.log`, then in each month's report for the last 12 months, and saved. Parts must add up to the amount (`test/explain.test.js`).
- `src/flows.js` works out what repeats every month. The month step books water and power from it, and the Rates tab on the Money page shows the same numbers. Standing conditions go there, not on the map signs, which holds only things the player can finish.

## Road surfaces
- `src/roads.js` holds the rules, `src/roadui.js` the screens, `SURFACES` in `constants.js` the numbers: gravel, chip seal (also called tar and chip), asphalt, concrete, concrete with sidewalks. `game.surface` is what the next road is built of; a finished road's own surface is in `sim.town.roads[key].surface`.
- The surface in front of a lot moves its price and its household's mood. Each surface is made for so many homes; every home on the way out counts (`lot.way`), and past that number the road wears up to 3 times as fast and gravel gets dustier. A worn stretch bothers everyone who drives over it.
- Upgrading costs the difference plus 15%. Buying land only needs cash or a loan for a first gravel road.
- Older saves: every road becomes asphalt, and roads that had curbs and lights become concrete with sidewalks.
- Numbers are first guesses. Order and rough spread follow [AsphaPro's cost guide](https://asphapro.com/blog/how-much-does-it-cost-to-pave-a-private-road.html) and the chip seal facts of [Grays Harbor County](https://www.graysharbor.us/departments/public_services/public_works_division/chip_sealing_facts.php); effects on prices, mood and traffic are made up for the game.

## Main road, drawn roads and names

- `src/lots.js` fills every stretch of shore it can: ordinary lots first, then whole folds and points, then odd-shaped lots in what is left (`ODD_LOT_MIN_SIZE`). `apart` lists the gaps its road does not cross.
- `src/roadtool.js`: closes short gaps in the main road (`CLOSE_GAP_*`), lets the player draw a road between two roads (bridges up to `DRAW_BRIDGE_MAX_M`), and `rehang()` keeps each group of lots on its cheapest way out.
- `src/names.js`, `nameui.js`, `namesmap.js`: the lake's name and its main road's name, asked once after buying, kept in `game.names` and in saves.

## Marina and restaurant

- `src/marina.js` holds the rules, `src/marinaplan.js` the forecast (the same rules run on a copy), `src/marinaui.js` the cards on a lakefront lot, `src/marina-art.js` the drawing, and `pierSpot` in `src/docks.js` where a pier fits over open water. State is `sim.town.marina` and `sim.town.rest`, saved with the game; older saves open without them.
- One lakefront lot holds one pier of 10 or 20 slips; a first marina of 40 takes two lots near each other. Lots can be held off the market (`lot.held`) or bought back at `BUY_OUT_FACTOR` times their value. A lot that is built on has `lot.site` and is out of the lot business but still counts as in use when the lake grows.
- Residents get slips before visitors. Slips add boats to the crowding rule; visitors also cost mood, most for A lots, and push what the lake is known for (`MARINA_STORY`). Eight questions in `src/choices.js` need a marina or restaurant.
- Nothing about the result is picked. The marina (`m.rating`) and the restaurant (`r.rating`, `src/restaurant.js`) each have a rating from 1 to 5 that drifts toward a goal made of reasons: pier condition, dock staff, water, crowding and fuel for one; service, waiting, water, crowding and regulars for the other; answers to questions for both. The rating sets how many people come and what they would pay. The player picks rent, visitors, dock staff and pier care, or seats, menu, days and crew.
- Books come as named parts (`marinaMonth`, `restParts`) that add up to the ledger amounts, and the cards explain them with `tap`.
- Where the numbers come from. Restaurant: a 2018 survey of 350+ independent owners by RestaurantOwner.com ($3,586 to open and $10,567 of yearly sales a seat, 5.5% median profit); National Restaurant Association on 2024 (food about 34% of sales in small places, wages about 36%); BLS 2024 (about $3,900 a household eating out). Marinas: median operating profit 41% and 52% for the top quarter (Frye/IMBC, 2019). Menu prices, guests from outside, dock wages, fuel and rental boat figures are guesses.
- Every price, size, unlock and grant is in `MARINA`, `MARINA_GRANT`, `RESTAURANT` and `MARINA_STORY` in `src/constants.js`. They are placeholders.

## What moves on the map
- Canvas order in the stage: ground (WebGL), water (boats and lake events), the map itself, air (crews, cars, people, fireworks). `src/lively.js` runs the two moving ones; they stop with the clock and hold still for people who ask for reduced motion.
- Boats: `src/nav.js` finds water deep enough and routes; `src/fleet.js` moves boats from their own docks and back. A hull never touches land (test/fleet.test.js). How many are out follows `acresPerBoat`.
- Building takes time: `lot.build = { from, until, level }` in days for a new home (3 months), `lot.home.work` for an addition (2 months). `delayWork` holds a job up. `src/works.js` says how far along roads, dams, water and shore buildings are; `src/worksart.js` and `src/shoreworks.js` draw the stages.
- Lake events: `src/shows.js` lists what each answer to a question puts on the map and for how long (saved as `town.shows`).
- Additions: `src/amenities.js` finds a real spot once and keeps it in `town.places`; `src/amenityart.js` draws it. A new answer that builds something needs an entry in both, and in `SHOWS`.
- None of this uses the simulation's dice, so it cannot change a game.
- Test hooks: `window.__hold = true` stops the clock, `window.__tick(seconds)` steps it.

## Households, house calls and reports

- `src/household.js` gives every buyer and household a name, a kind and something they like, all from the town's seed and never from its dice. It also holds what the player does for them, limited by house calls a month: sit down with them, bring a gift (a thing from the lake, no price), promise to fix their biggest complaint, ask a favor that uses up goodwill, change the plans of a house going up, and for lots plant trees or hold an open house. Goodwill (`fam.warm`) counts in the mood, fades, and can go below zero. Each lot keeps its own short story (`lot.story`).
- `src/visitui.js` is the visit card: the map comes in close on the lot, the clock waits, and the card lists who is there and what can be done. `src/homeui.js` draws the household on the lot card.
- `src/haggle.js` is the talk about an offer below asking: the buyer has a hidden limit, a number of counters they will hear, and a true hint about both. `src/haggleui.js` draws it under the map sign and on the lot card.
- `tell(sim, type, more)` in `src/simbase.js` records that something happened. It goes to `sim.events` for the news line and to `sim.news`, which becomes `news` in the month's report (kept for 12 months, saved). Use it for anything a report should mention, and give it a line in `src/reportui.js`.
- `src/report.js` sorts a month or a year into plain data, `src/reportui.js` writes the page. A year keeps a few extra lines in `sim.town.years`. How often reports open is `sim.town.reports` ('month', 'year' or 'off').
- `src/results.js` decides how events on the lake turned out. Fish are bigger when the lake is known for fishing.

## Look and screens

- `src/shell.js` holds the screens together: the header, the clock, the map signs, the tour of issues, the sheets under the map and the full pages. `src/todo.js` turns everything waiting into signs and issue sheets, `src/pages.js` writes People, Lake, Money and Build, `src/charts.js` the charts, `src/icons.js` the icons and signs.
- The mark (`src/lakemark.js`) is a depth chart of the player's own lake, drawn from the elevation data. `src/lakemark.json` is a sample for a first visit.
- Style: one white sheet, 1px rules, no cards or shadows, square corners, short rows, few captions. Orange is only for what needs the player. The font is National Park (open license), one family for everything. Charts carry an axis, dates and values.

## Lot colours and the Lots table

- `src/lotstate.js` decides what is happening on a lot (no road, held back, for sale, sold, building, home, empty home) and its colour. The map, the legend, the lot card and the table all read it; what kind of lot it is (point, view, ravine) is only written, never coloured. Planned lots are white.
- `src/lotstable.js` draws the table: tap a header to sort, again to reverse; tap a coloured count to show only those lots.
- Lot prices are written and typed in thousands (`priceText`, `parsePrice` in `src/economy.js`): 28k, 28.5k, 28000 and a bare 28 are all understood.
