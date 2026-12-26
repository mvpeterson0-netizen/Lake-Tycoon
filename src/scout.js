// Scouting map: Leaflet over hillshaded Terrarium tiles, Iowa-only.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import iowa from './iowa-outline.json'; // [lon, lat] ring, coarse outline
import { loadData } from './data.js';
import { drawOverlays } from './overlay.js';
import { PHOTO_TILES, PHOTO_CREDIT, PHOTO_MIN_ZOOM, PHOTO_MAX_ZOOM } from './photo.js';

export const IOWA_BOUNDS = L.latLngBounds([40.37, -96.65], [43.51, -90.13]);

export function insideIowa(lat, lon) {
  let inside = false;
  for (let i = 0, j = iowa.length - 1; i < iowa.length; j = i++) {
    const [xi, yi] = iowa[i], [xj, yj] = iowa[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Ground colours by height (metres), kept to what farmland and woods look like from the air.
const RAMP = [
  [150, [62, 78, 48]], [230, [84, 98, 58]], [300, [104, 114, 68]],
  [380, [126, 126, 80]], [460, [138, 130, 90]], [560, [140, 126, 94]],
];
const WOODS = [46, 60, 34]; // steep valley sides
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
            const wood = Math.max(0, Math.min(0.6, (Math.hypot(dzdx, dzdy) / exag - 0.05) * 9));
            const [rr, gg, bb] = colour(e[r * 256 + q]).map((v, i) => v + (WOODS[i] - v) * wood);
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

/** A canvas over the map that draws roads, lakes and town names (no pointer events). */
const OverlayLayer = L.Layer.extend({
  onAdd(map) {
    this._map = map;
    this._c = L.DomUtil.create('canvas', 'overlay-canvas');
    map.getContainer().appendChild(this._c);
    this._redraw = () => {
      cancelAnimationFrame(this._raf);
      this._raf = requestAnimationFrame(() => this._draw());
    };
    map.on('move zoom resize', this._redraw);
    this._redraw();
  },
  onRemove(map) {
    map.off('move zoom resize', this._redraw);
    this._c.remove();
  },
  _draw() {
    const map = this._map, c = this._c;
    const size = map.getSize(), px = window.devicePixelRatio || 1;
    if (c.width !== size.x * px || c.height !== size.y * px) {
      c.width = size.x * px; c.height = size.y * px;
      c.style.width = `${size.x}px`; c.style.height = `${size.y}px`;
    }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    const s = 256 * 2 ** map.getZoom();
    const tl = map.getPixelBounds().min;
    drawOverlays(ctx, { mx0: tl.x / s, my0: tl.y / s, s, w: size.x, h: size.y, px });
  },
  refresh() { this._redraw(); },
});

/** Create the map. onPick(lat, lon) fires when the player taps a valid Iowa spot. */
export function createScoutMap(el, { onPick, onInvalid }) {
  const map = L.map(el, {
    zoomSnap: 0.25, zoomAnimation: false, minZoom: 6, maxZoom: 14,
    maxBounds: IOWA_BOUNDS.pad(0.6), zoomControl: true,
  });
  map.fitBounds(IOWA_BOUNDS, { padding: [4, 4] });
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  new TerrainLayer({
    attribution: 'USGS, AWS, Overture, &copy; OpenStreetMap',
    maxNativeZoom: 13, maxZoom: 14,
  }).addTo(map);

  // Aerial photos over the shaded ground. Tiles that do not load simply leave the ground showing.
  const photos = L.tileLayer(PHOTO_TILES, { attribution: PHOTO_CREDIT, minZoom: PHOTO_MIN_ZOOM, maxNativeZoom: PHOTO_MAX_ZOOM, maxZoom: 14, opacity: 0.85 });
  photos.on('tileload', (e) => { e.tile.style.width = e.tile.style.height = '256.6px'; }); // hides hairlines between tiles at part zoom steps
  let photosOn = false;
  const showPhotos = (on, button) => {
    photosOn = on;
    if (on) photos.addTo(map); else photos.remove();
    button.textContent = on ? 'Hills' : 'Photo';
    button.title = on ? 'Show the hills' : 'Show aerial photos';
  };

  // Dim everything outside Iowa.
  const ring = iowa.map(([lon, lat]) => [lat, lon]);
  const world = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
  L.polygon([world, ring], { stroke: false, fillColor: '#10140f', fillOpacity: 0.7, interactive: false }).addTo(map);
  L.polygon(ring, { color: '#ffffff', weight: 1, fill: false, interactive: false }).addTo(map);

  const overlay = new OverlayLayer().addTo(map);
  loadData().then(() => overlay.refresh()).catch((e) => console.error('map data', e));

  let marker = null;
  const clear = () => { marker?.remove(); marker = null; };
  const pick = (lat, lon) => {
    if (!insideIowa(lat, lon)) { clear(); onInvalid?.(); return; }
    if (marker) marker.setLatLng([lat, lon]);
    else marker = L.circleMarker([lat, lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#e08a1e', fillOpacity: 1 }).addTo(map);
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
  const Layers = L.Control.extend({
    onAdd() {
      const b = L.DomUtil.create('div', 'lay-btn');
      b.setAttribute('role', 'button');
      L.DomEvent.disableClickPropagation(b);
      L.DomEvent.on(b, 'click', () => showPhotos(!photosOn, b));
      showPhotos(true, b);
      const useful = () => { b.style.visibility = map.getZoom() >= PHOTO_MIN_ZOOM ? '' : 'hidden'; };
      map.on('zoomend', useful);
      useful();
      return b;
    },
  });
  new Layers({ position: 'topright' }).addTo(map);
  return map;
}
