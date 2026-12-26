// Quick site grade: tap a spot on the Iowa map and see, before scouting, whether it can make a lake the starter
// grant can pay for. It reuses the game's own rules (valley snapping, dam placement, flooding, costs, 4-lane road
// moves, see gradecalc.js) on coarse elevation tiles (zoom 13, 4 tiles) instead of the full-detail ones the site view
// uses, so it is quick and light on a phone. The result is an estimate; the real numbers come after scouting.
// It grades the one spot the player tapped. It never ranks or suggests places.
import { buildDem, SITE_SIZE_M } from './terrain.js';
import { gradeDem, GRADE_ZOOM } from './gradecalc.js';
import { data, riversFor } from './data.js';
import { STARTER_GRANT } from './constants.js';

export * from './gradecalc.js';

const EARTH_C = 40075016.686;

const latToMy = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

/** Existing lakes (no-build mask) and major roads in cell coordinates, from the already loaded map data. */
function attachMapData(d) {
  d.mercX0 = (d.lon0 + 180) / 360;
  d.mercY0 = latToMy(d.lat0);
  d.noBuild = null;
  d.roads = [];
  d.rivers = riversFor(d);
  if (!data.ready) return;
  const mercPerCell = d.cell / (EARTH_C * Math.cos((d.lat * Math.PI) / 180));
  const lim = d.n * mercPerCell;
  const c = document.createElement('canvas');
  c.width = c.height = d.n;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000';
  let any = false;
  for (const l of data.lakes) {
    if (Math.abs(l.x - d.mercX0 - lim / 2) > lim || Math.abs(l.y - d.mercY0 - lim / 2) > lim) continue;
    for (const r of l.rings) {
      g.beginPath();
      for (let i = 0; i < r.xs.length; i++) {
        const x = (r.xs[i] - d.mercX0) / mercPerCell, y = (r.ys[i] - d.mercY0) / mercPerCell;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.closePath();
      g.fill();
      any = true;
    }
  }
  if (any) {
    const px = g.getImageData(0, 0, d.n, d.n).data;
    const mask = new Uint8Array(d.n * d.n);
    for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > 127 ? 1 : 0;
    d.noBuild = mask;
  }
  // Only motorway/trunk roads cost money to move, and they are all in the main road file.
  for (const l of data.query(data.major, d.mercX0, d.mercY0, d.mercX0 + lim, d.mercY0 + lim)) {
    if (l.cls > 1) continue;
    const xs = new Float64Array(l.xs.length), ys = new Float64Array(l.ys.length);
    for (let i = 0; i < xs.length; i++) { xs[i] = (l.xs[i] - d.mercX0) / mercPerCell; ys[i] = (l.ys[i] - d.mercY0) / mercPerCell; }
    d.roads.push({ cls: l.cls, xs, ys });
  }
}

/** Survey sizes tried in turn: a lake that outgrows the first square is looked at again in a bigger one. */
export const GRADE_SIZES_M = [SITE_SIZE_M, 2 * SITE_SIZE_M];

/** Download terrain around a tapped spot (coarse tiles) and grade it. */
export async function gradeSite(lat, lon, { grant = STARTER_GRANT, zoom = GRADE_ZOOM, onProgress, sizes = GRADE_SIZES_M } = {}) {
  let g = null;
  for (const sizeM of sizes) {
    const dem = await buildDem(lat, lon, sizeM, onProgress, { zoom, tight: true });
    attachMapData(dem);
    const t0 = performance.now();
    g = gradeDem(dem, grant);
    g.ms = Math.round(performance.now() - t0);
    g.sizeM = sizeM;
    // Only look wider when it could change the answer: the lake reaches the edge while still affordable.
    if (!(g.open && g.status !== 'too-costly' && g.status !== 'existing-lake')) break;
  }
  g.lat = lat; g.lon = lon;
  return g;
}

