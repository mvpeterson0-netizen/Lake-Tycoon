// Real aerial photos of the chosen site, stitched into one picture that lines up with the survey grid.
// Source: The National Map's "USGS Imagery Only" tiles (USDA NAIP and other US government pictures).
// USGS: "free and in the public domain", https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map
// The game does not depend on them: when the tiles cannot be reached the drawn ground stays.
export const PHOTO_TILES = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';
export const PHOTO_CREDIT = 'Photos: USGS';
export const PHOTO_MIN_ZOOM = 9; // farther out the pictures are brown satellite mosaics; the shaded ground reads better
export const PHOTO_MAX_ZOOM = 16; // about 1.8 m a pixel in Iowa; the service has no closer tiles

const loadTile = (z, x, y) => new Promise((ok) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => ok(img);
  img.onerror = () => ok(null);
  img.src = PHOTO_TILES.replace('{z}', z).replace('{y}', y).replace('{x}', x);
});

/** Photo zoom for a survey of this many metres: the closest one whose picture fits `limit` pixels. */
export function photoZoom(sizeM, lat, limit) {
  let z = PHOTO_MAX_ZOOM;
  const width = (zoom) => sizeM / ((40075016.686 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom));
  while (z > 12 && width(z) > limit * 1.15) z--; // a slight squeeze is better than a whole zoom level less detail
  return z;
}

/** A square canvas covering the survey `dem`, or null when the photos cannot be had (or too many tiles are missing). */
export async function sitePhoto(dem, limit = 4096) {
  const z = photoZoom(dem.size, dem.lat, Math.min(limit, 4096)), world = 2 ** z;
  const lon1 = dem.lon0 + dem.size / dem.mPerLon, lat1 = dem.lat0 - dem.size / dem.mPerLat;
  const tx = (lon) => ((lon + 180) / 360) * world;
  const ty = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world; };
  const x0 = tx(dem.lon0), x1 = tx(lon1), y0 = ty(dem.lat0), y1 = ty(lat1);
  const first = await loadTile(z, Math.floor((x0 + x1) / 2), Math.floor((y0 + y1) / 2));
  if (!first) return null; // one try is enough to know the service is out of reach
  const size = Math.min(4096, limit, Math.round((x1 - x0) * 256)), c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), sx = size / (x1 - x0), sy = size / (y1 - y0);
  let missing = 0;
  const jobs = [];
  for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
      jobs.push(loadTile(z, x, y).then((img) => {
        if (!img) { missing++; return; }
        const l = Math.round((x - x0) * sx), t = Math.round((y - y0) * sy);
        g.drawImage(img, l, t, Math.round((x + 1 - x0) * sx) - l, Math.round((y + 1 - y0) * sy) - t);
      }));
    }
  }
  await Promise.all(jobs);
  return missing > jobs.length * 0.02 ? null : c;
}
