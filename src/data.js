// Bundled Iowa map data (built once by tools/extract.py from Overture Maps; see README).
// All geometry is converted to normalised web-mercator (0..1 across the world) so both
// the Leaflet map and the site view can draw it with the same cheap maths.
const BASE = `${import.meta.env.BASE_URL}data/`;
const BUCKET = 0.0005; // spatial index cell, ~14 km

const mx = (lon) => (lon + 180) / 360;
const my = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

async function getJson(name) {
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.json();
}

/** Lines indexed by bucket for fast viewport queries. */
function indexLines(raw) {
  const lines = raw.map(([cls, flat]) => {
    const n = flat.length / 2;
    const xs = new Float64Array(n), ys = new Float64Array(n);
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (let i = 0; i < n; i++) {
      xs[i] = mx(flat[2 * i]);
      ys[i] = my(flat[2 * i + 1]);
      if (xs[i] < x0) x0 = xs[i];
      if (xs[i] > x1) x1 = xs[i];
      if (ys[i] < y0) y0 = ys[i];
      if (ys[i] > y1) y1 = ys[i];
    }
    return { cls, xs, ys, x0, x1, y0, y1 };
  });
  const grid = new Map();
  lines.forEach((l, id) => {
    for (let bx = Math.floor(l.x0 / BUCKET); bx <= Math.floor(l.x1 / BUCKET); bx++) {
      for (let by = Math.floor(l.y0 / BUCKET); by <= Math.floor(l.y1 / BUCKET); by++) {
        const k = bx * 100000 + by;
        (grid.get(k) || grid.set(k, []).get(k)).push(id);
      }
    }
  });
  return { lines, grid };
}

function query(index, x0, y0, x1, y1) {
  const seen = new Set();
  const out = [];
  for (let bx = Math.floor(x0 / BUCKET); bx <= Math.floor(x1 / BUCKET); bx++) {
    for (let by = Math.floor(y0 / BUCKET); by <= Math.floor(y1 / BUCKET); by++) {
      for (const id of index.grid.get(bx * 100000 + by) || []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const l = index.lines[id];
        if (l.x1 >= x0 && l.x0 <= x1 && l.y1 >= y0 && l.y0 <= y1) out.push(l);
      }
    }
  }
  return out;
}

let loading = null;
export const data = { ready: false, major: null, minor: null, places: [], lakes: [], query };

/** Load everything once (about 0.8 MB gzipped). Resolves to `data`. */
export function loadData() {
  loading ||= Promise.all(['roads-major.json', 'roads-minor.json', 'places.json', 'lakes.json'].map(getJson))
    .then(([major, minor, places, lakes]) => {
      data.major = indexLines(major);
      data.minor = indexLines(minor);
      // places: [name, lon, lat, pop, class], already sorted by population
      data.places = places.map(([name, lon, lat, pop, cls]) => ({ name, x: mx(lon), y: my(lat), pop, cls }));
      // lakes: [name, acres, lon, lat, subtype, rings]
      data.lakes = lakes
        .map(([name, acres, lon, lat, subtype, rings]) => ({
          name, acres, x: mx(lon), y: my(lat), subtype,
          rings: rings.map((flat) => {
            const n = flat.length / 2;
            const xs = new Float64Array(n), ys = new Float64Array(n);
            for (let i = 0; i < n; i++) { xs[i] = mx(flat[2 * i]); ys[i] = my(flat[2 * i + 1]); }
            return { xs, ys };
          }),
        }))
        .sort((a, b) => b.acres - a.acres);
      data.ready = true;
      return data;
    });
  return loading;
}
