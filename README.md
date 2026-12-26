# Lake Tycoon

Scout a real spot in Iowa, dam a valley, and watch the lake fill on real terrain.
This is milestone 1, "Scout and flood".

## Run it

    npm install
    npm run dev      # then open the printed URL (also reachable from a phone on the same network)
    npm test         # flood/dam logic tests
    npm run build    # static site in dist/

Open a site directly with `#site=lat,lon`, e.g. `/#site=40.84,-92.88`.

## How it works

- **Scouting map**: Leaflet over hillshaded AWS Terrain Tiles ("Terrarium" encoding). An optional OpenStreetMap layer helps you find your own neighbourhood. Only Iowa is selectable (coarse outline).
- **Site**: tapping "Scout this spot" fetches the zoom-14 elevation tiles for a 4 km square around the spot and resamples them to a 10 m grid (400 x 400). Nothing else is loaded.
- **Dam**: tapping the site snaps to the nearest stream (flow accumulation after pit filling), places a wall across the valley, and fills everything upstream that sits below the water level. Water spilling around the wall or off the site edge is flagged.
- **Numbers**: acres, shoreline (stair-step corrected), depth and volume come from the grid. Costs use placeholder prices in `src/constants.js`; they are not researched.

## Known limits

- Existing reservoirs and ponds show as flat land at their water level, so they are not terrain you can "dig".
- The elevation grid is about 10 m, so small features (levees, roads, culverts) are not modelled.
- The Iowa outline is coarse. The OpenStreetMap layer was not testable from the build environment.
