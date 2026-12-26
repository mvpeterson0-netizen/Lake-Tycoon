# Map data tools (build-time only)

`public/data/*.json` (roads, towns, existing lakes for Iowa) come from Overture Maps
(release 2026-12-16.0, public S3 bucket). To rebuild:

    pip install pyarrow requests shapely
    python3 tools/extract.py places && python3 tools/extract.py lakes && python3 tools/extract.py roads
    python3 tools/split.py

`ovlib.py` reads the GeoParquet over HTTP range requests and skips row groups outside Iowa.
Overture's base/transportation data derives from OpenStreetMap (ODbL); the divisions theme has its own
licence terms. Please check Overture's current licence page before publishing the game widely.
