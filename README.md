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

- **Scouting map**: Leaflet over hillshaded AWS Terrain Tiles ("Terrarium" encoding), Iowa only (coarse outline). Roads, towns and existing lakes are drawn on top from bundled files in `public/data/` (about 0.8 MB gzipped), so the map needs no third-party map-tile service.
- **Site**: "Scout this spot" fetches the zoom-14 elevation tiles for a 4 km square and resamples them to a 10 m grid. When the lake reaches the edge, or you pan/zoom past it, more terrain is fetched around the same centre (4 km more each time, up to 12 km for now; only new tiles are downloaded).
- **Dam**: tapping snaps to the nearest stream (flow accumulation after pit filling), places a wall across the valley, and fills everything upstream below the water level. Water spilling around the wall is flagged.
- **Numbers**: acres, shoreline (stair-step corrected), depth and volume come from the grid. Costs use placeholder prices in `src/constants.js`; they are not researched.

## Known limits

- Existing reservoirs show as flat land at their water level in the elevation data, so they are drawn as outlines plus a name and cannot be "dug".
- Roads shown are motorway/trunk/primary/secondary only; county and local roads are not included yet.
- The elevation grid is about 10 m, so small features (levees, culverts) are not modelled. The Iowa outline is coarse.
- The survey limit of 12 km square is a memory/speed choice, not a design rule.
- Map data comes from Overture Maps (derived from OpenStreetMap); see `tools/README.md`.
