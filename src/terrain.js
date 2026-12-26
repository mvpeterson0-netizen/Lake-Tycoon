// Elevation loading. Source: AWS "Terrarium" tiles (public, CORS-enabled),
// which decode as metres = R*256 + G + B/256 - 32768.
const BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

export const SITE_ZOOM = 14; // ~7 m/pixel at Iowa latitudes
export const SITE_SIZE_M = 4000; // 4 km square
export const CELL_M = 10; // site grid resolution

export function decodeTerrarium(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

export function tileUrl(z, x, y) {
  return `${BASE}/${z}/${x}/${y}.png`;
}

/** Load a Terrarium tile and return a Float32Array(256*256) of metres. */
export async function loadTileElevations(z, x, y) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise((ok, no) => {
    img.onload = ok;
    img.onerror = () => no(new Error(`Elevation tile failed: ${z}/${x}/${y}`));
    img.src = tileUrl(z, x, y);
  });
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, 256, 256).data;
  const out = new Float32Array(256 * 256);
  for (let i = 0; i < out.length; i++) {
    out[i] = decodeTerrarium(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  }
  return out;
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
 * Build a square DEM (north-up) centred on lat/lon.
 * Returns { n, cell, elev (Float32Array n*n, row 0 = north), lat, lon, min, max }.
 */
export async function buildDem(lat, lon, onProgress) {
  const n = Math.round(SITE_SIZE_M / CELL_M);
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const half = SITE_SIZE_M / 2;
  const lat0 = lat + half / mPerDegLat;
  const lon0 = lon - half / mPerDegLon;

  // Which tiles do we need?
  const [pxA, pyA] = lonLatToPixel(lon0, lat0, SITE_ZOOM);
  const [pxB, pyB] = lonLatToPixel(
    lon + half / mPerDegLon,
    lat - half / mPerDegLat,
    SITE_ZOOM,
  );
  const tx0 = Math.floor(pxA / 256) - 1;
  const tx1 = Math.floor(pxB / 256) + 1;
  const ty0 = Math.floor(pyA / 256) - 1;
  const ty1 = Math.floor(pyB / 256) + 1;
  const tiles = new Map();
  const jobs = [];
  let done = 0;
  const total = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      jobs.push(
        loadTileElevations(SITE_ZOOM, tx, ty).then((d) => {
          tiles.set(`${tx},${ty}`, d);
          onProgress?.(++done / total);
        }),
      );
    }
  }
  await Promise.all(jobs);

  const px = (gx, gy) => {
    const t = tiles.get(`${Math.floor(gx / 256)},${Math.floor(gy / 256)}`);
    return t ? t[(gy & 255) * 256 + (gx & 255)] : NaN;
  };

  const elev = new Float32Array(n * n);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const la = lat0 - ((i + 0.5) * CELL_M) / mPerDegLat;
    for (let j = 0; j < n; j++) {
      const lo = lon0 + ((j + 0.5) * CELL_M) / mPerDegLon;
      const [fx, fy] = lonLatToPixel(lo, la, SITE_ZOOM);
      const x0 = Math.floor(fx - 0.5);
      const y0 = Math.floor(fy - 0.5);
      const ax = fx - 0.5 - x0;
      const ay = fy - 0.5 - y0;
      const v =
        px(x0, y0) * (1 - ax) * (1 - ay) +
        px(x0 + 1, y0) * ax * (1 - ay) +
        px(x0, y0 + 1) * (1 - ax) * ay +
        px(x0 + 1, y0 + 1) * ax * ay;
      elev[i * n + j] = v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return { n, cell: CELL_M, elev, lat, lon, min, max };
}
