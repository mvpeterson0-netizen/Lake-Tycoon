// Elevation loading. Source: AWS "Terrarium" tiles (public, CORS-enabled),
// which decode as metres = R*256 + G + B/256 - 32768.
const BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

export const SITE_ZOOM = 14; // ~7 m/pixel at Iowa latitudes
export const SITE_SIZE_M = 4000; // first survey: 4 km square
export const SITE_STEP_M = 4000; // each expansion adds 2 km on every side
export const SITE_MAX_M = 12000; // survey limit for now (memory/speed)
export const CELL_M = 10; // site grid resolution

export function decodeTerrarium(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

export function tileUrl(z, x, y) {
  return `${BASE}/${z}/${x}/${y}.png`;
}

const tileCache = new Map(); // "z/x/y" -> Promise<Float32Array>

/** Load a Terrarium tile (cached) as a Float32Array(256*256) of metres. */
export function loadTileElevations(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (!tileCache.has(key)) {
    const p = (async () => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((ok, no) => {
        img.onload = ok;
        img.onerror = () => no(new Error(`Elevation tile failed: ${key}`));
        img.src = tileUrl(z, x, y);
      });
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, 256, 256).data;
      const out = new Float32Array(256 * 256);
      for (let i = 0; i < out.length; i++) out[i] = decodeTerrarium(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
      return out;
    })();
    p.catch(() => tileCache.delete(key)); // allow retry
    tileCache.set(key, p);
  }
  return tileCache.get(key);
}

// Web-mercator world pixel at zoom z (256 px tiles).
export function lonLatToPixel(lon, lat, z) {
  const s = 256 * 2 ** z;
  const x = ((lon + 180) / 360) * s;
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s;
  return [x, y];
}

/**
 * Build a square DEM (north-up) of sizeM metres centred on lat/lon.
 * Returns { n, cell, elev (row 0 = north), lat, lon, size, lat0, lon0, mPerLat, mPerLon, min, max }.
 * Tiles are cached, so growing a survey only downloads the new ring.
 */
export async function buildDem(lat, lon, sizeM = SITE_SIZE_M, onProgress, { zoom = SITE_ZOOM, cell = CELL_M, tight = false } = {}) {
  const CELL_M_ = cell; // the quick site grade uses coarser tiles and cells (grade.js)
  const n = Math.round(sizeM / CELL_M_);
  const mPerLat = 111320;
  const mPerLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const half = sizeM / 2;
  const lat0 = lat + half / mPerLat;
  const lon0 = lon - half / mPerLon;

  // Mercator is separable: pixel x depends only on lon, pixel y only on lat.
  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    fx[k] = lonLatToPixel(lon0 + ((k + 0.5) * CELL_M_) / mPerLon, lat, zoom)[0] - 0.5;
    fy[k] = lonLatToPixel(lon, lat0 - ((k + 0.5) * CELL_M_) / mPerLat, zoom)[1] - 0.5;
  }
  const pad = tight ? 0 : 1; // tight: fetch only the tiles the grid touches (the quick grade wants few downloads)
  const tx0 = Math.floor(fx[0] / 256) - pad, tx1 = Math.floor((fx[n - 1] + (tight ? 1 : 0)) / 256) + pad;
  const ty0 = Math.floor(fy[0] / 256) - pad, ty1 = Math.floor((fy[n - 1] + (tight ? 1 : 0)) / 256) + pad;
  const tiles = new Map();
  const total = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);
  let done = 0;
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(loadTileElevations(zoom, tx, ty).then((d) => {
        tiles.set(`${tx},${ty}`, d);
        onProgress?.(++done / total);
      }));
    }
  }
  await Promise.all(jobs);

  const px = (gx, gy) => {
    const t = tiles.get(`${Math.floor(gx / 256)},${Math.floor(gy / 256)}`);
    return t ? t[(gy & 255) * 256 + (gx & 255)] : NaN;
  };
  const elev = new Float32Array(n * n);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < n; i++) {
    const y0 = Math.floor(fy[i]), ay = fy[i] - y0;
    for (let j = 0; j < n; j++) {
      const x0 = Math.floor(fx[j]), ax = fx[j] - x0;
      const v =
        px(x0, y0) * (1 - ax) * (1 - ay) + px(x0 + 1, y0) * ax * (1 - ay) +
        px(x0, y0 + 1) * (1 - ax) * ay + px(x0 + 1, y0 + 1) * ax * ay;
      elev[i * n + j] = v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return { n, cell: CELL_M_, elev, lat, lon, size: sizeM, lat0, lon0, mPerLat, mPerLon, min, max };
}
