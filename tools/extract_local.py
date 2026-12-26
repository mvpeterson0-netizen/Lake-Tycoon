"""Local roads (county, residential) from Overture, written as small per-tile files so the game only
downloads the few tiles around the chosen site. Build-time only.
  python3 tools/extract_local.py        # reads Overture over HTTP, writes /tmp/ov_local.json
  python3 tools/split_local.py          # writes public/data/local/<tx>_<ty>.json
"""
import os, sys, json, time; sys.path.insert(0, os.path.dirname(__file__))
from ovlib import *
import pyarrow.compute as pc
import shapely
from shapely.geometry import Polygon

IOWA = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'src', 'iowa-outline.json')))
poly = Polygon(IOWA).buffer(0.04)
BOX = (-96.7, 40.33, -90.08, 43.55)
# 4 = county/collector-like (tertiary, unclassified), 5 = residential street
CL = {"tertiary": 4, "unclassified": 4, "residential": 5}
t0 = time.time()
out = []
for tb in read_box("transportation", "segment", BOX, ["subtype", "class", "geometry"]):
    tb = tb.filter(pc.and_(pc.equal(tb["subtype"], "road"), pc.is_in(tb["class"], value_set=pa.array(list(CL)))))
    for row, g in zip(tb.to_pylist(), tb["geometry"].to_pylist()):
        ln = shapely.from_wkb(g)
        if not ln.intersects(poly): continue
        ln = ln.simplify(0.00012)
        for p in ([ln] if ln.geom_type == "LineString" else list(ln.geoms)):
            c = [(round(x * 1e5), round(y * 1e5)) for x, y in p.coords]
            if len(c) >= 2: out.append([CL[row["class"]], c])
    print(len(out), 'lines', round(time.time() - t0), 's', flush=True)
json.dump(out, open('/tmp/ov_local.json', 'w'), separators=(',', ':'))
print('done', len(out))
