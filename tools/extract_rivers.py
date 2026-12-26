"""Rivers with the land that drains to them, for Iowa -> public/data/rivers.json (build-time only).

Source: NHDPlus Version 2.1 (US EPA and USGS, public domain), regions 07, 10L and 10U, public S3 bucket.
    pip install py7zr pyshp dbfread
    python3 tools/extract_rivers.py <scratch folder>
Each row: [square miles drained at the downstream end, lon0, lat0, dlon, dlat, ...] with coordinates in 1e-4 degrees (about 10 m).
Only streams that drain MIN_SQMI or more are kept; smaller ones cost nothing extra in the game.
"""
import json, os, sys, urllib.request
import py7zr, shapefile
from dbfread import DBF

BASE = 'https://dmap-data-commons-ow.s3.amazonaws.com/NHDPlusV21/Data/NHDPlusMS/'
FILES = {
    '07': ['NHDPlusV21_MS_07_NHDPlusAttributes_10.7z', 'NHDPlusV21_MS_07_NHDSnapshot_08.7z'],
    '10L': ['NHDPlusV21_MS_10L_NHDPlusAttributes_12.7z', 'NHDPlusV21_MS_10L_NHDSnapshot_06.7z'],
    '10U': ['NHDPlusV21_MS_10U_NHDPlusAttributes_10.7z', 'NHDPlusV21_MS_10U_NHDSnapshot_07.7z'],
}
BOX = (-96.75, 40.3, -90.05, 43.6)  # lon0, lat0, lon1, lat1: Iowa with a small margin
MIN_SQMI = 20
KM2_PER_SQMI = 2.589988
TOL = 40e-5  # simplification, degrees (about 40 m)


def simplify(p):
    if len(p) < 3:
        return p
    (x0, y0), (x1, y1) = p[0], p[-1]
    dx, dy = x1 - x0, y1 - y0
    d2 = dx * dx + dy * dy
    best, at = 0, 0
    for i in range(1, len(p) - 1):
        t = max(0, min(1, ((p[i][0] - x0) * dx + (p[i][1] - y0) * dy) / d2)) if d2 else 0
        d = ((p[i][0] - x0 - t * dx) ** 2 + (p[i][1] - y0 - t * dy) ** 2) ** 0.5
        if d > best:
            best, at = d, i
    if best < TOL:
        return [p[0], p[-1]]
    return simplify(p[:at + 1])[:-1] + simplify(p[at:])


def fetch(region, name, folder):
    path = os.path.join(folder, name)
    if not os.path.exists(path):
        urllib.request.urlretrieve(f'{BASE}NHDPlus{region}/{name}', path + '.part')
        os.rename(path + '.part', path)
    want = ('plusflowlinevaa.dbf',) if 'Attributes' in name else ('nhdflowline.shp', 'nhdflowline.dbf', 'nhdflowline.shx')
    out = os.path.join(folder, region)
    with py7zr.SevenZipFile(path) as z:
        members = [n for n in z.getnames() if n.lower().endswith(want)]
        if not all(os.path.exists(os.path.join(out, m)) for m in members):
            z.extract(path=out, targets=members)
    return [os.path.join(out, m) for m in members]


def main(folder):
    rows = []
    for region, (attrs, snap) in FILES.items():
        vaa = fetch(region, attrs, folder)[0]
        area = {}
        for r in DBF(vaa, load=False):
            r = {k.lower(): v for k, v in r.items()}
            a = (r['totdasqkm'] or 0) / KM2_PER_SQMI
            if a >= MIN_SQMI:
                area[int(r['comid'])] = a
        shp = [f for f in fetch(region, snap, folder) if f.lower().endswith('.shp')][0]
        with shapefile.Reader(shp) as rd:
            names = [f[0].lower() for f in rd.fields if f[0] != 'DeletionFlag']
            ci = names.index('comid')
            for i, shape in enumerate(rd.iterShapes(bbox=list(BOX))):
                a = area.get(int(rd.record(shape.oid)[ci]))
                if a is None:
                    continue
                pts = simplify([(p[0], p[1]) for p in shape.points])
                q = [(round(x * 1e4), round(y * 1e4)) for x, y in pts]
                row = [round(a), q[0][0], q[0][1]]
                for (x0, y0), (x1, y1) in zip(q, q[1:]):
                    row += [x1 - x0, y1 - y0]
                rows.append(row)
        print(region, 'kept so far', len(rows))
    dest = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'rivers.json')
    with open(dest, 'w') as f:
        json.dump(rows, f, separators=(',', ':'))
    print(os.path.getsize(dest), 'bytes')


if __name__ == '__main__':
    main(sys.argv[1])
