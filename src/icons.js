// Line icons and the buoy signs that stand on the map. Strings of SVG, no state.
const PATHS = {
  lots: '<path d="M3 20 5.5 5h13L21 20ZM12 5v15M4.2 12.5h15.6"/>',
  people: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20c.3-4 2.6-6.2 6.2-6.2s5.9 2.2 6.2 6.2M15.5 5a3.2 3.2 0 0 1 0 6.2M17.5 14.2c2.2.7 3.5 2.6 3.7 5.8"/>',
  build: '<path d="m3.5 20.5 9.2-9.2M10.2 6.2l4-3 6.6 6.6-3 4ZM12.7 8.7l-2.2 2.2 2.6 2.6 2.2-2.2"/>',
  lake: '<path d="M2.5 9c1.6-1.5 3.2-1.5 4.8 0s3.1 1.5 4.7 0 3.2-1.5 4.8 0 3.1 1.5 4.7 0M2.5 14c1.6-1.5 3.2-1.5 4.8 0s3.1 1.5 4.7 0 3.2-1.5 4.8 0 3.1 1.5 4.7 0M2.5 19c1.6-1.5 3.2-1.5 4.8 0s3.1 1.5 4.7 0 3.2-1.5 4.8 0 3.1 1.5 4.7 0"/>',
  money: '<circle cx="12" cy="12" r="9"/><path d="M15 8.8c-.6-1.1-1.7-1.6-3-1.6-1.7 0-3 .8-3 2.3 0 3.3 6.2 1.5 6.2 4.9 0 1.5-1.4 2.4-3.2 2.4-1.5 0-2.7-.6-3.3-1.8M12 5.5v13"/>',
  map: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20ZM9 4v13.5M15 6.5V20"/>',
  layers: '<path d="m12 3.5 9 4.7-9 4.7-9-4.7ZM3.5 12.5l8.5 4.4 8.5-4.4M3.5 16.5l8.5 4.4 8.5-4.4"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3.6"/>',
  play: '<path d="M8 5.2v13.6L19 12Z" fill="currentColor"/>',
  ff: '<path d="M4 6v12l8-6ZM12.5 6v12l8-6Z" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6 6 18" stroke-width="2.8"/>',
  drop: '<path d="M12 3.5c3.5 4.2 5.5 7 5.5 10a5.5 5.5 0 0 1-11 0c0-3 2-5.8 5.5-10Z"/>',
  bolt: '<path d="M13.5 3 6 13.5h5L10 21l7.5-10.5h-5Z"/>',
  road: '<path d="M7 3 4 21M17 3l3 18M12 4v3M12 10.5v3M12 17v3"/>',
  dam: '<path d="M3 6h18l-3 14H6ZM5 12h14M9 6l1 6M14 12l-1 8"/>',
  boat: '<path d="M3 14.5h18l-2.5 5h-12ZM11 14V4l7 7.5h-7"/>',
  fish: '<path d="M3 12c3-4.6 9.5-6 14 0-4.5 6-11 4.6-14 0ZM17 12l4-3.8v7.6Z"/><circle cx="7.6" cy="11.2" r=".6" fill="currentColor"/>',
  home: '<path d="M3.5 11.5 12 4l8.5 7.5M6 10v10h12V10M10 20v-5.5h4V20"/>',
  fork: '<path d="M7 3v18M4 3v5c0 2 6 2 6 0V3M17 21V3c-2.5 1.5-3.5 4.5-3.5 9.5H17"/>',
  gift: '<path d="M4 11h16v9H4ZM3 7h18v4H3ZM12 7v13M12 7C9 7 7.5 6 7.5 4.6 7.5 2.5 11 2.7 12 7c1-4.3 4.5-4.5 4.5-2.4C16.5 6 15 7 12 7Z"/>',
  beach: '<path d="M12 8.5V20M4 20h16M4.5 10.5a7.7 7.7 0 0 1 15 0Z"/>',
  trail: '<path d="M6 21c0-5 11-4 11-9.5S7 8 8.5 3" stroke-dasharray="3.2 3"/>',
  arrow: '<path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>',
  up: '<path d="M12 19V6M6.5 11 12 5.5 17.5 11"/>',
  lock: '<path d="M6 11h12v9H6ZM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  anchor: '<circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V20.5M8.5 10.5h7M4 13.5c.4 4.3 3.5 7 8 7s7.6-2.7 8-7"/>',
  dock: '<path d="M3 9h14v3.5H3ZM6 12.5V18M14 12.5V18M2.5 20.5c1.6-1.2 3.2-1.2 4.8 0s3.1 1.2 4.7 0 3.2-1.2 4.8 0 3.1 1.2 4.7 0M19 5v6"/>',
  lines: '<path d="M7 3v18M4 7h6M17 3v18M14 7h6M4 7c4 4.5 9 4.5 13 0"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.3 14.2c1.8 2.4 5.6 2.4 7.4 0M9 9.3v.7M15 9.3v.7"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16 7l3 3"/>',
  back: '<path d="M15 5.5 8.5 12l6.5 6.5"/>',
  next: '<path d="M9 5.5 15.5 12 9 18.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};
export const icon = (name, size = 24) => `<svg class="ic" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || ''}</svg>`;

/** After the marker buoys on US lakes: now = diamond, it costs to wait; ask = circle, the player's call; know = square, no rush. */
const SHAPES = {
  now: '<path d="M20 2.5 37.5 20 20 37.5 2.5 20Z"/>',
  ask: '<circle cx="20" cy="20" r="16.5"/>',
  know: '<rect x="4.5" y="4.5" width="31" height="31" rx="3"/>',
};
export const sign = (kind, name, size = 34) => `<span class="sign" style="width:${size}px;height:${size}px"><svg aria-hidden="true" viewBox="0 0 40 40" width="${size}" height="${size}"><g fill="#fff" stroke="#FF6B1F" stroke-width="4.6" stroke-linejoin="round">${SHAPES[kind]}</g></svg>${icon(name, Math.round(size * (kind === 'now' ? 0.44 : 0.5)))}</span>`;
