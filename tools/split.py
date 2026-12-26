"""Turn the extract.py outputs in /tmp into the files the app loads (public/data/)."""
import json, os
D = os.path.join(os.path.dirname(__file__), '..', 'public', 'data') + '/'
os.makedirs(D, exist_ok=True)
R = json.load(open('/tmp/ov_roads.json'))
places = [p for p in json.load(open('/tmp/ov_places.json')) if p[4] in ('city', 'town', 'village')]
out = {
    'roads-major.json': [r for r in R if r[0] <= 2],  # motorway, trunk, primary
    'roads-minor.json': [r for r in R if r[0] == 3],  # secondary
    'places.json': places,
    'lakes.json': json.load(open('/tmp/ov_lakes.json')),
}
for name, obj in out.items():
    open(D + name, 'w').write(json.dumps(obj, separators=(',', ':'), ensure_ascii=False))
    print(name, len(obj))
