// Scouting map: Leaflet over hillshaded Terrarium tiles, Iowa-only.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import iowa from './iowa-outline.json'; // [lon, lat] ring, coarse outline

export const IOWA_BOUNDS = L.latLngBounds([40.37, -96.65], [43.51, -90.13]);

export function insideIowa(lat, lon) {
  let inside = false;
  for (let i = 0, j = iowa.length - 1; i < iowa.length; j = i++) {
    const [xi, yi] = iowa[i], [xj, yj] = iowa[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Elevation colour ramp (metres): low green -> tan -> brown.
const RAMP = [
  [150, [34, 94, 80]], [230, [74, 140, 90]], [300, [150, 180, 100]],
  [380, [214, 200, 130]], [460, [190, 150, 100]], [560, [150, 110, 80]],
];
function colour(e) {
  if (e <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) {
    if (e <= RAMP[i][0]) {
      const [e0, c0] = RAMP[i - 1], [e1, c1] = RAMP[i];
      const t = (e - e0) / (e1 - e0);
      return [0, 1, 2].map((k) => c0[k] + (c1[k] - c0[k]) * t);
    }
  }
  return RAMP[RAMP.length - 1][1];
}

function loadImage(url) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => ok(img);
    img.onerror = no;
    img.src = url;
  });
}

const TerrainLayer = L.GridLayer.extend({
  createTile(coords, done) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 256;
    const { x, y, z } = coords;
    const maxTile = 2 ** z;
    if (y < 0 || y >= maxTile) { setTimeout(() => done(null, tile), 0); return tile; }
    const tx = ((x % maxTile) + maxTile) % maxTile;
    loadImage(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${y}.png`)
      .then((img) => {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const cx = c.getContext('2d', { willReadFrequently: true });
        cx.drawImage(img, 0, 0);
        const px = cx.getImageData(0, 0, 256, 256).data;
        const e = new Float32Array(65536);
        for (let i = 0; i < 65536; i++) e[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
        const mpp = (40075016.686 * Math.cos((42 * Math.PI) / 180)) / (256 * 2 ** z);
        const exag = 5;
        const out = tile.getContext('2d').createImageData(256, 256);
        for (let r = 0; r < 256; r++) {
          for (let q = 0; q < 256; q++) {
            const l = e[r * 256 + Math.max(q - 1, 0)], rt = e[r * 256 + Math.min(q + 1, 255)];
            const u = e[Math.max(r - 1, 0) * 256 + q], d = e[Math.min(r + 1, 255) * 256 + q];
            const dzdx = ((rt - l) / (2 * mpp)) * exag, dzdy = ((d - u) / (2 * mpp)) * exag;
            // light from the north-west
            const shade = (0.7 * dzdx + 0.7 * dzdy) * -1;
            const k = Math.max(0.45, Math.min(1.5, 1 / Math.sqrt(1 + dzdx * dzdx + dzdy * dzdy) * 0.9 + 0.35 + shade * 0.35));
            const [rr, gg, bb] = colour(e[r * 256 + q]);
            const o = (r * 256 + q) * 4;
            out.data[o] = Math.min(255, rr * k);
            out.data[o + 1] = Math.min(255, gg * k);
            out.data[o + 2] = Math.min(255, bb * k);
            out.data[o + 3] = 255;
          }
        }
        tile.getContext('2d').putImageData(out, 0, 0);
        done(null, tile);
      })
      .catch((err) => done(err, tile));
    return tile;
  },
});

/** Create the map. onPick(lat, lon) fires when the player taps a valid Iowa spot. */
export function createScoutMap(el, { onPick, onInvalid }) {
  const map = L.map(el, {
    center: [42.0, -93.4], zoom: 8, minZoom: 7, maxZoom: 14,
    maxBounds: IOWA_BOUNDS.pad(0.15), zoomControl: true,
  });
  const terrain = new TerrainLayer({ attribution: 'Elevation: USGS 3DEP et al. via AWS Terrain Tiles', maxNativeZoom: 13, maxZoom: 14 });
  const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors', maxZoom: 17,
  });
  terrain.addTo(map);
  L.control.layers({ Terrain: terrain, Streets: streets }, null, { position: 'topright' }).addTo(map);

  // Dim everything outside Iowa.
  const ring = iowa.map(([lon, lat]) => [lat, lon]);
  const world = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
  L.polygon([world, ring], { stroke: false, fillColor: '#0e2029', fillOpacity: 0.7, interactive: false }).addTo(map);
  L.polygon(ring, { color: '#ffffff', weight: 1.5, fill: false, interactive: false }).addTo(map);

  let marker = null;
  const pick = (lat, lon) => {
    if (!insideIowa(lat, lon)) { onInvalid?.(); return; }
    if (marker) marker.setLatLng([lat, lon]);
    else marker = L.circleMarker([lat, lon], { radius: 9, color: '#fff', weight: 3, fillColor: '#2fa3d6', fillOpacity: 1 }).addTo(map);
    onPick(lat, lon);
  };
  map.on('click', (e) => pick(e.latlng.lat, e.latlng.lng));

  const Me = L.Control.extend({
    onAdd() {
      const b = L.DomUtil.create('div', 'me-btn');
      b.title = 'Use my location';
      b.textContent = '◎';
      L.DomEvent.disableClickPropagation(b);
      L.DomEvent.on(b, 'click', () => {
        navigator.geolocation?.getCurrentPosition(
          (p) => {
            const { latitude: la, longitude: lo } = p.coords;
            if (insideIowa(la, lo)) { map.setView([la, lo], 12); pick(la, lo); } else onInvalid?.('You appear to be outside Iowa. Version one only covers Iowa.');
          },
          () => onInvalid?.('Could not get your location.'),
        );
      });
      return b;
    },
  });
  new Me({ position: 'topleft' }).addTo(map);
  return map;
}
