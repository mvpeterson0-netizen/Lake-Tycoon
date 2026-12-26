"""Cut /tmp/ov_local.json (from extract_local.py) into per-tile files in public/data/local/.
Tile = 0.2 degrees. File = [[id, cls, x0, y0, dx, dy, dx, dy, ...], ...] in 1e-5 degree integers (deltas after the first point).
A line that crosses tiles is written to each of them with the same id; the game keeps one copy."""
import json, math, os
D = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'local') + '/'
os.makedirs(D, exist_ok=True)
for f in os.listdir(D): os.remove(D + f)
T = 0.2
tiles = {}
for i, (cls, pts) in enumerate(json.load(open('/tmp/ov_local.json'))):
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    row = [i, cls, pts[0][0], pts[0][1]]
    for a, b in zip(pts, pts[1:]): row += [b[0] - a[0], b[1] - a[1]]
    tx0, tx1 = math.floor((min(xs) / 1e5 + 97) / T), math.floor((max(xs) / 1e5 + 97) / T)
    ty0, ty1 = math.floor((min(ys) / 1e5 - 40) / T), math.floor((max(ys) / 1e5 - 40) / T)
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1): tiles.setdefault((tx, ty), []).append(row)
tot = 0
for (tx, ty), rows in tiles.items():
    s = json.dumps(rows, separators=(',', ':')); tot += len(s)
    open(f'{D}{tx}_{ty}.json', 'w').write(s)
print(len(tiles), 'tiles', round(tot / 1e6, 1), 'MB raw')
