import os, sys, json, time; sys.path.insert(0, os.path.dirname(__file__))
from ovlib import *
import pyarrow.compute as pc
import shapely
from shapely.geometry import Polygon, Point, shape

IOWA = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'src', 'iowa-outline.json')))
poly = Polygon(IOWA).buffer(0.04)
BOX = (-96.7, 40.33, -90.08, 43.55)
which = sys.argv[1]
t0 = time.time()
r4 = lambda v: round(float(v), 4)

if which == "places":
    out = []
    for tb in read_box("divisions", "division", BOX, ["names.primary","subtype","class","region","country","population","geometry","bbox.xmin"]):
        tb = tb.filter(pc.and_(pc.equal(tb["subtype"], "locality"), pc.equal(tb["region"], "US-IA")))
        for row, g in zip(tb.to_pylist(), tb["geometry"].to_pylist()):
            pt = shapely.from_wkb(g)
            if pt.geom_type != "Point" or not poly.contains(pt): continue
            out.append([row["names"]["primary"], r4(pt.x), r4(pt.y), row["population"] or 0, row["class"]])
    out.sort(key=lambda r: -r[3])
    json.dump(out, open('/tmp/ov_places.json','w'), separators=(',',':'))
    print(len(out), 'places', out[:5])

if which == "roads":
    CL = {"motorway":0,"trunk":1,"primary":2,"secondary":3}
    out = []
    for tb in read_box("transportation", "segment", BOX, ["names.primary","subtype","class","geometry"]):
        tb = tb.filter(pc.and_(pc.equal(tb["subtype"], "road"), pc.is_in(tb["class"], value_set=pa.array(list(CL)))))
        for row, g in zip(tb.to_pylist(), tb["geometry"].to_pylist()):
            ln = shapely.from_wkb(g)
            if not ln.intersects(poly): continue
            ln = ln.simplify(0.0002)
            parts = [ln] if ln.geom_type == "LineString" else list(ln.geoms)
            for p in parts:
                flat = [r4(v) for xy in p.coords for v in xy]
                out.append([CL[row["class"]], flat])
    json.dump(out, open('/tmp/ov_roads.json','w'), separators=(',',':'))
    print(len(out), 'road lines')

if which == "lakes":
    out = []
    for tb in read_box("base", "water", BOX, ["names.primary","subtype","class","is_intermittent","geometry"]):
        tb = tb.filter(pc.is_in(tb["subtype"], value_set=pa.array(["lake","reservoir","pond"])))
        for row, g in zip(tb.to_pylist(), tb["geometry"].to_pylist()):
            geom = shapely.from_wkb(g)
            if geom.geom_type not in ("Polygon", "MultiPolygon"): continue
            c = geom.representative_point()
            if not poly.contains(c): continue
            # acres: project roughly (degrees -> metres at 42N)
            acres = geom.area * (111320*111320*0.743) / 4046.856
            name = row["names"]["primary"] if row["names"] else None
            if acres < 12 and not name: continue
            if acres < 5: continue
            geom = geom.simplify(0.00015)
            polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
            rings = [[r4(v) for xy in p.exterior.coords for v in xy] for p in polys if not p.is_empty]
            out.append([name, round(acres,1), r4(c.x), r4(c.y), row["subtype"], rings])
    json.dump(out, open('/tmp/ov_lakes.json','w'), separators=(',',':'))
    print(len(out), 'lakes')
print('done', round(time.time()-t0))
