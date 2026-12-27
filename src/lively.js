// Everything that moves on the map: boats, crews at work, cars, and what the player's answers bring to the lake (shows.js).
// Two canvases of their own, so the map itself is not redrawn for them: `water` lies under the docks and houses, `air` over them.
// Motion runs on its own clock, which site.js moves on only while the game runs, faster at 2x and 4x. It never touches the rules.
import { game, buildings, dockOf, shorePath, additions, trailLines, surfaceAt } from './plan.js';
import { lotFrame, houseAt, houseHalf, chainRoads, rng, inPoly, STREET } from './art.js';
import { dockParts, dockPoints, pierPoints } from './docks.js';
import { createFleet } from './fleet.js';
import { KEEP } from './nav.js';
import { showsNow } from './shows.js';
import { jobShare, population } from './simbase.js';
import { drained } from './town.js';
import { acresPerBoat } from './mood.js';
import { slipsRented } from './marina.js';
import { roadShare, siteShare, firstDamShare, newDamShare } from './works.js';
import { reachOf } from './shoreworks.js';
import { drawRoadWorks, partOf, pointAt, lineLength, machine, person, dust, STAGES } from './worksart.js';
import { drawBoat, drawWake, drawSkier, drawFishing, drawPatch, drawBarge, drawFireworks, buoy, tent } from './boatart.js';
import { ROAD_WIDTH_M } from './constants.js';

const BOATS_MAX = 160, CARS_MAX = 36, PEOPLE_A_CAR = 9;
const HATS = ['rgb(206,72,52)', 'rgb(240,232,210)', 'rgb(72,112,168)', 'rgb(90,140,80)', 'rgb(226,176,64)', 'rgb(180,110,160)'];
const HARD_HATS = ['rgb(244,196,48)', 'rgb(244,196,48)', 'rgb(240,120,40)', 'rgb(244,244,240)'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SPEED = { 0: 0, 1: 1, 2: 1.6, 4: 2.6 }; // how much faster things move at each game speed: less than the calendar, so it stays readable

export function createLively(water, air) {
  const wx = water.getContext('2d'), ax = air.getContext('2d');
  let fleet = null, t = 0, cars = [], scenes = new Map(), seen = {}, box = { w: 1, h: 1 }, px = 1, dusk = 0, puffs = [], chains = [], lastCheck = -1;
  const reset = () => { fleet = null; cars = []; scenes = new Map(); seen = {}; puffs = []; chains = []; dusk = 0; lastCheck = -1; };

  const running = () => game.phase === 'sell' && !!game.sim;
  // ---------- keeping up with the town ----------
  function sync() {
    const sim = game.sim, town = sim.town, { water: cells } = game.net, n = game.dem.n;
    if (seen.sim !== sim) { reset(); seen.sim = sim; }
    const piers = town ? buildings().filter((b) => !b.ghost) : [], homes = game.lots.filter((l) => l.active && l.home);
    const extra = town ? additions().filter((a) => a.p) : [];
    const sig = `${extra.map((a) => a.id)}/${n}.${homes.map((l) => `${l.id}:${l.home.level}`)}|${piers.map((b) => `${b.l.id}${b.kind}${b.slips}`)}`;
    const fresh = !fleet;
    if (fresh) fleet = createFleet(11 + homes.length);
    if (seen.cells !== cells || seen.sig !== sig) {
      seen.cells = cells; seen.sig = sig;
      const docks = [], solid = piers.flatMap((b) => pierPoints(b.spot, b.kind === 'rest'));
      for (const l of homes) {
        const d = dockOf(l, l.home.level);
        if (!d) continue;
        solid.push(...dockPoints(d).filter((p) => p.kind !== 'boat'));
        const b = dockParts(d).find((p) => p.kind === 'boat')?.box;
        if (!b) continue;
        const u = (b[0] + b[2]) / 2, v = b[1] + 0.5;
        docks.push({ id: l.id, x: d.x + d.dx * v - d.dy * u, y: d.y + d.dy * v + d.dx * u, a: Math.atan2(-d.dx, d.dy), dx: d.dx, dy: d.dy, tone: rng(l.id + 77)(), empty: !l.home.occupied });
      }
      for (const { id, p } of extra) if (['beach', 'ramp', 'dock', 'dock2'].includes(id)) for (let v = 0; v < (id === 'beach' ? 1.7 : id === 'ramp' ? 1.4 : 3.2); v += 0.5) for (let u = -p.size; u <= p.size; u += 0.5) solid.push({ x: p.x + p.dx * v - p.dy * u, y: p.y + p.dy * v + p.dx * u });
      fleet.setWater(cells, n, solid);
      fleet.setDocks(docks, [...piers.filter((b) => b.kind === 'marina' && b.usable > 0).map(({ spot }) => ({ x: spot.x + spot.dx * (spot.len + 1.6), y: spot.y + spot.dy * (spot.len + 1.6) })),
        ...extra.filter((a) => a.id === 'ramp').map(({ p }) => ({ x: p.x + p.dx * 2.2, y: p.y + p.dy * 2.2 }))]); // the ramp puts boats on the lake too
      for (const s of scenes.values()) s.stale = true;
    }
    const dry = !town || drained(sim), each = dry ? Infinity : acresPerBoat(sim);
    fleet.want = Number.isFinite(each) ? Math.min(BOATS_MAX, Math.round(town.acres / each)) : 0;
    if (dry) fleet.boats = [];
    const month = Math.floor(sim.day / 30.4);
    if (fresh || (calm.matches && seen.month !== month)) { if (!fresh) fleet.boats = fleet.boats.filter((b) => b.role); fleet.fill(); if (!calm.matches) { fleet.settle(4); } }
    seen.month = month;
    fleet.dry = dry;
    // finished roads for the cars
    const roads = [...game.links.filter((l) => !l.stub), ...game.segs].filter((r) => r.active && r.built && roadShare(sim, r) >= 1), key = roads.length + roads.reduce((a, r) => a + r.pts.length, 0) * 1000 + n * 1e8;
    if (seen.roads !== key) { seen.roads = key; chains = chainRoads(roads).map((pts) => ({ pts, len: lineLength(pts) })).filter((c) => c.len > 6); cars = []; }
    seen.going = roadsGoing();
    // shows
    const now = dry ? [] : showsNow(town, sim.day), keys = new Set(now.map((s) => s.key));
    for (const [k, s] of scenes) if (!keys.has(k)) { for (const b of s.boats || []) { b.role = null; b.legs = 0; b.wait = 0; b.path = null; b.kind = b.home || 'angler'; if (b.temp) b.mode = 'gone'; } scenes.delete(k); }
    for (const s of now) {
      const old = scenes.get(s.key);
      if (!old || old.stale) { if (old) for (const b of old.boats || []) b.mode = 'gone'; scenes.set(s.key, setUp(s, !old && s.share < 0.12)); } else Object.assign(old, { share: s.share });
    }
    fleet.slow = [...scenes.values()].some((s) => s.slow) ? 0.6 : 1;
  }
  function roadsGoing() { // stretches paid for on the same day are one job, laid from end to end
    const days = new Map();
    for (const r of [...game.links.filter((l) => !l.stub), ...game.segs]) if (r.active && r.built && roadShare(game.sim, r) < 1) (days.get(r.laid) || days.set(r.laid, []).get(r.laid)).push(r);
    return [...days.values()].flatMap((list) => chainRoads(list).map((pts) => ({ pts, len: lineLength(pts), of: list[0] })));
  }

  // ---------- shows ----------
  const heart = () => fleet.heart;
  function shorePoints(count, seed, spread = 3) { // spots in the shallows, near homes first
    const { water: cells } = game.net, n = game.dem.n, r = rng(seed), edge = [], out = [], lots = game.lots.filter((l) => l.active && l.row !== 'B');
    for (let i = n; i < n * n - n; i++) if (cells[i] && (!cells[i - 1] || !cells[i + 1] || !cells[i - n] || !cells[i + n])) edge.push(i);
    if (!edge.length) return out;
    for (let k = 0; k < count * 14 && out.length < count; k++) {
      const i = edge[Math.floor(r() * edge.length)], x = (i % n) + 0.5, y = ((i / n) | 0) + 0.5;
      if (out.some((p) => Math.hypot(p.x - x, p.y - y) < spread) || (k < count * 10 && lots.length && !lots.some((l) => Math.hypot(l.cx - x, l.cy - y) < 9))) continue;
      const blobs = [];
      for (let j = 0; j < 9; j++) { const a = r() * 6.28, d = Math.sqrt(r()) * 1.3; blobs.push([Math.cos(a) * d, Math.sin(a) * d, 0.12 + r() * 0.3]); }
      out.push({ x, y, blobs });
    }
    return out;
  }
  /** Room ashore for tents: the restaurant when asked for, else an unsold lakefront lot near the widest water. */
  function ground(at) {
    const rest = game.sim.town.rest;
    if (at === 'rest' && rest?.done) return game.lots[rest.lot];
    if (heart() < 0) return null;
    const [hx, hy] = fleet.middle(heart()), free = game.lots.filter((l) => l.active && !l.sold && l.row !== 'B' && l.roadOk);
    return free.sort((a, b) => Math.hypot(a.cx - hx, a.cy - hy) - Math.hypot(b.cx - hx, b.cy - hy))[0] || green();
  }
  function green() { // every lot is sold: the open grass amenities.js keeps for this
    const p = additions().find((a) => a.id === 'green')?.p, r = 1.5;
    return p ? { cx: p.x, cy: p.y, poly: [[-r, r], [-r, -r], [r, -r], [r, r]].map(([u, v]) => [p.x - p.dy * u + p.dx * v, p.y + p.dx * u + p.dy * v]) } : null;
  }
  function inside(l, count, seed) { // spots on a lot, away from its edges
    const r = rng(seed), out = [], xs = l.poly.map((p) => p[0]), ys = l.poly.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    for (let k = 0; k < count * 30 && out.length < count; k++) { const x = x0 + r() * w, y = y0 + r() * h; if ([[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]].every(([u, v]) => inPoly(x + u, y + v, l.poly))) out.push([x, y, r()]); }
    return out;
  }
  const spotsRound = (c, count, from, seed) => { // open water in rings round a cell
    const [cx, cy] = fleet.middle(c), out = [], r = rng(seed);
    for (let ring = from; ring < from + 14 && out.length < count; ring += 1.7) for (let k = 0, m = Math.floor(ring * 3.4), a0 = r() * 6; k < m && out.length < count; k++) {
      const a = a0 + (k / m) * 6.283, x = cx + Math.cos(a) * ring, y = cy + Math.sin(a) * ring * 0.8;
      if (fleet.room(x, y) >= KEEP - 0.2) out.push([x, y]);
    }
    return out;
  };
  const boatFor = (s, more) => { const b = fleet.add({ role: s.scene, fade: 0, temp: true, wait: 0, ...more }); s.boats.push(b); return b; };
  function setUp(show, early) {
    const s = { ...show, boats: [], seed: Math.round(show.key.length * 131 + game.sim.lots.length * 7 + (parseInt(show.key.replace(/\D/g, ''), 10) % 9973)) }, h = heart(), rnd = rng(s.seed);
    if (h < 0) return s;
    const acres = game.sim.town.acres || 20, some = (most) => Math.max(3, Math.round(Math.min(1, 0.5 + acres / 120) * most * s.size));
    if (s.scene === 'tournament' || s.scene === 'festival') {
      const many = some(s.scene === 'tournament' ? 26 : 22), spots = spotsRound(h, many, s.scene === 'tournament' ? 3.4 : 4.2, s.seed);
      s.at = fleet.middle(h);
      spots.forEach(([x, y], i) => {
        const kind = s.scene === 'tournament' ? 'bass' : ['pontoon', 'runabout', 'pontoon', 'kayak'][Math.floor(rnd() * 4)], away = !early && s.scene === 'tournament' && s.share < 0.8 ? fleet.somewhere('bass', fleet.nav.main, h, 45) : -1;
        const from = early && s.scene === 'festival' ? fleet.somewhere('runabout', fleet.nav.main, h, 40) : away, [bx, by] = from >= 0 ? fleet.middle(from) : [x, y];
        const a = s.scene === 'tournament' ? rnd() * 6.28 : Math.atan2(s.at[1] - y, s.at[0] - x) - Math.PI / 2;
        boatFor(s, { kind, home: kind === 'bass' ? 'angler' : kind, x: bx, y: by, a, spot: [x, y], there: !(early && s.scene === 'festival'), wait: away >= 0 ? 3 + rnd() * 14 : 0 });
      });
      if (s.ashore) s.lot = ground();
    } else if (s.scene === 'party') { s.lot = ground(s.at); s.at = s.lot ? [s.lot.cx, s.lot.cy] : fleet.middle(h); s.afloat = !s.lot; } else if (s.scene === 'stand') { s.lot = ground(); if (s.lot) s.at = [s.lot.cx, s.lot.cy]; } else if (s.scene === 'patrol') {
      const [x, y] = fleet.middle(fleet.somewhere('runabout')); boatFor(s, { kind: 'patrol', x, y });
    } else if (['weeds', 'cutter', 'sprayer', 'treat', 'scum', 'reeds'].includes(s.scene)) {
      s.patches = shorePoints(Math.min(46, 12 + Math.round(acres / 4)), 5 + game.lots.length, s.scene === 'reeds' ? 2.2 : 3).map((p) => ({ ...p, cell: fleet.openNear(p.x, p.y, 7) }));
      if (['cutter', 'sprayer', 'treat'].includes(s.scene)) {
        const reach = s.patches.filter((p) => p.cell >= 0 && fleet.nav.part[p.cell] === fleet.nav.main);
        const start = reach[0], [x, y] = start ? fleet.middle(start.cell) : fleet.middle(h);
        for (let i = 0; i < (acres > 60 ? 2 : 1); i++) boatFor(s, { kind: 'work', tone: s.scene === 'cutter' ? 0.1 : 0.35, x: x + i, y, top: s.scene === 'cutter' ? 0.7 : 0.9 });
      }
    } else if (s.scene === 'stocking') {
      const [x, y] = fleet.middle(h); s.drops = []; boatFor(s, { kind: 'work', tone: 0.6, x, y, top: 0.8 });
    } else if (s.scene === 'buoys') {
      s.points = [];
      for (const c of fleet.nav.parts[fleet.nav.main]) { const f = fleet.nav.far[c]; if (f < 3 || f >= 4 || s.points.length > 90) continue; const [x, y] = fleet.middle(c); if (s.points.every((p) => Math.hypot(p[0] - x, p[1] - y) > 7)) s.points.push([x, y]); }
    } else if (s.scene === 'wreck') {
      const [x, y] = fleet.middle(h); s.at = [x, y];
      boatFor(s, { kind: 'runabout', x: x - 0.25, y, a: 0.7, tone: 0.1, still: true }); boatFor(s, { kind: 'ski', x: x + 0.32, y: y + 0.2, a: 2.2, tone: 0.6, still: true }); boatFor(s, { kind: 'patrol', x: x + 1.6, y: y - 0.8, a: 1.2, still: true });
    } else if (['slick', 'boom', 'boatshow'].includes(s.scene)) {
      const pier = buildings().find((b) => b.kind === 'marina' && !b.ghost), c = pier ? fleet.openNear(pier.spot.x + pier.spot.dx * (pier.spot.len + 3), pier.spot.y + pier.spot.dy * (pier.spot.len + 3), 7) : h;
      s.at = fleet.middle(c < 0 ? h : c);
      if (s.scene !== 'boatshow') s.patches = [{ x: s.at[0], y: s.at[1], blobs: Array.from({ length: 13 }, () => { const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 1.5; return [Math.cos(a) * d, Math.sin(a) * d, 0.2 + rnd() * 0.5]; }) }];
      if (s.scene === 'boom') boatFor(s, { kind: 'work', tone: 0.35, x: s.at[0] + 1.9, y: s.at[1], a: 1.6, still: true });
      if (s.scene === 'boatshow') spotsRound(c < 0 ? h : c, 14, 1.4, s.seed).forEach(([x, y], i) => boatFor(s, { kind: s.wood ? 'wood' : ['runabout', 'ski', 'pontoon', 'sail'][i % 4], x, y, a: 0.4, tone: (i % 4) / 4 + 0.05, still: true }));
    }
    return s;
  }
  function direct(s) { // tell the boats of a show what to do next
    for (const b of s.boats) {
      if (b.still || b.path || b.wait > 0) continue;
      const go = (c) => c >= 0 && fleet.sail(b, c) === true; // false when it has to wait its turn
      if (s.scene === 'patrol') go(fleet.somewhere('runabout'));
      else if (s.scene === 'festival') { if (!b.there) { const c = fleet.openNear(b.spot[0], b.spot[1], 2); if (Math.hypot(b.x - b.spot[0], b.y - b.spot[1]) < 1.8) b.there = true; else go(c); } } else if (s.scene === 'tournament') {
        if (s.share < 0.1) continue; // lined up for the start
        if (s.share > 0.8) { if (Math.hypot(b.x - b.spot[0], b.y - b.spot[1]) > 1.9) go(fleet.openNear(b.spot[0], b.spot[1], 2)); continue; }
        if (b.fished) b.fished = !go(fleet.somewhere('bass', fleet.nav.main, heart(), 45)); else if (b.sent) { b.fished = true; b.wait = 9 + fleet.random() * 16; } else b.sent = go(fleet.somewhere('bass', fleet.nav.main, heart(), 45));
      } else if (s.scene === 'stocking') {
        if (b.sent) { s.drops.push({ x: b.x, y: b.y, t }); b.sent = false; b.wait = 4; } else b.sent = go(fleet.somewhere('kayak'));
      } else if (s.patches) {
        const left = s.patches.filter((p) => !p.done && p.cell >= 0 && fleet.nav.part[p.cell] === fleet.nav.main && !s.boats.some((o) => o !== b && o.target === p)).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0];
        b.target = left; if (left && !go(left.cell)) b.target = null;
      }
    }
    if (['cutter', 'sprayer', 'treat'].includes(s.scene)) {
      const quota = Math.floor(s.patches.length * Math.min(1, s.share * 1.15)); // never behind the calendar
      s.patches.forEach((p, i) => { if (!p.done && (i < quota && !s.boats.some((b) => b.target === p) || s.boats.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < 3.2))) p.done = t || 0.01; });
    }
  }

  // ---------- the clock ----------
  /** Move everything on by `dt` real seconds at this game speed. */
  function step(dt, speed) {
    if (!running()) return;
    if (t - lastCheck > 0.4 || lastCheck < 0 || seen.sim !== game.sim || seen.cells !== game.net.water) { lastCheck = t; sync(); }
    const d = Math.min(0.12, dt) * (SPEED[speed] ?? speed);
    if (calm.matches) { t += d; return; } // nothing travels, blinks or flashes; stages of building still show
    t += d;
    fleet.turn();
    for (const s of scenes.values()) direct(s);
    fleet.step(d);
    // cars
    const want = chains.length ? Math.min(CARS_MAX, Math.round(population(game.sim) / PEOPLE_A_CAR) + (game.sim.lots.some((l) => l.build) ? 1 : 0)) : 0;
    if (cars.length < want && Math.random() < d * 1.2) { const total = chains.reduce((a, c) => a + c.len, 0); let v = Math.random() * total; const c = chains.find((x) => (v -= x.len) < 0) || chains[0]; cars.push({ c, at: Math.random() < 0.5 ? 0 : 1, dir: 0, tone: Math.random(), v: 0.9 + Math.random() * 0.5, fade: 0, end: 0.35 + Math.random() * 0.65 }); }
    for (const c of cars) { c.dir ||= c.at ? -1 : 1; c.at += (c.dir * c.v * d) / c.c.len; c.gone = (c.gone || 0) + (c.v * d) / c.c.len; c.fade = c.gone >= c.end || c.at < 0 || c.at > 1 ? c.fade - d * 1.4 : Math.min(1, c.fade + d * 1.4); }
    cars = cars.filter((c) => c.fade > 0 || !c.gone);
    for (const p of puffs) p.age += d / 1.8;
    puffs = puffs.filter((p) => p.age < 1);
    const show = [...scenes.values()].find((s) => s.fireworks && s.share > 0.5 && s.share < 0.97);
    dusk += ((show ? 1 : 0) - dusk) * Math.min(1, d * 0.9);
  }
  const puff = (x, y, size = 1) => { if (puffs.length < 90) puffs.push({ x, y, size, age: 0 }); };

  // ---------- drawing ----------
  function resize(b) {
    box = b; px = Math.min(2, b.px);
    for (const c of [water, air]) { c.width = Math.round(b.w * px); c.height = Math.round(b.h * px); }
  }
  function draw(toScreen, s) {
    for (const c of [wx, ax]) { c.setTransform(px, 0, 0, px, 0, 0); c.clearRect(0, 0, box.w, box.h); }
    if (!running()) return;
    if (!fleet || seen.sim !== game.sim || seen.cells !== game.net.water) sync();
    const seenAt = (x, y, m = 40) => { const [X, Y] = toScreen(x, y); return X > -m && Y > -m && X < box.w + m && Y < box.h + m; };
    drawWater(toScreen, s, seenAt);
    drawAir(toScreen, s, seenAt);
  }
  function drawWater(toScreen, s, seenAt) {
    const list = [...scenes.values()], patchy = list.filter((q) => q.patches);
    if (patchy.length && !game.flatGround) { // plants and scum stay inside the drawn shoreline
      const [x, y] = toScreen(0, 0);
      wx.save(); wx.translate(x, y); wx.scale(s, s); wx.clip(shorePath(), 'evenodd'); wx.scale(1 / s, 1 / s); wx.translate(-x, -y);
      for (const q of patchy) for (const p of q.patches) {
        if (!seenAt(p.x, p.y, 3 * s)) continue;
        if (q.scene === 'slick' || q.scene === 'boom') { drawSlick(toScreen, p, s, q.scene === 'boom' ? 1 - q.share : 1); continue; }
        const gone = p.done ? Math.min(1, (t - p.done) / 5) : 0;
        if (gone >= 1) continue;
        const look = { reeds: 'reeds', scum: 'scum', treat: 'scum' }[q.scene] || (q.scene === 'sprayer' && p.done ? 'dying' : 'weeds');
        wx.globalAlpha = 1 - gone; drawPatch(wx, toScreen, p, s, look, (q.scene === 'reeds' ? 0.75 + 0.35 * Math.min(1, q.share * 4) : 1) * (1 - gone * 0.4) * (look === 'scum' ? 1.35 : 1)); wx.globalAlpha = 1;
      }
      wx.restore();
    }
    for (const q of list) {
      if (q.points && s > 1.6) q.points.forEach(([x, y], i) => { if (seenAt(x, y)) { const [X, Y] = toScreen(x, y); buoy(wx, X, Y, s, i % 2 ? 'rgb(240,122,40)' : 'rgb(240,240,234)', t, i); } });
      if (q.scene === 'boom' && q.at) for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283, [X, Y] = toScreen(q.at[0] + Math.cos(a) * 2.1, q.at[1] + Math.sin(a) * 1.8); wx.fillStyle = 'rgb(238,112,36)'; wx.beginPath(); wx.arc(X, Y, Math.max(1, s * 0.09), 0, 7); wx.fill(); }
      for (const d of q.drops || []) { const age = (t - d.t) / 7; if (age >= 0 && age < 1) for (let i = 0; i < 12; i++) { const a = i * 2.4 + d.t, r = age * (0.8 + (i % 5) * 0.35), [X, Y] = toScreen(d.x + Math.cos(a) * r, d.y + Math.sin(a) * r); wx.fillStyle = `rgba(214,230,238,${0.75 * (1 - age)})`; wx.beginPath(); wx.ellipse(X, Y, Math.max(0.9, s * 0.09), Math.max(0.4, s * 0.03), a, 0, 7); wx.fill(); } }
    }
    if (s < 1) return;
    const big = Math.max(1.15, Math.min(2.6, 7.5 / (0.84 * s))); // boats stay large enough to see from further out
    if (!fleet.dry) for (const d of fleet.docks.values()) if (!d.out && s > 2.5 && seenAt(d.x, d.y)) { const [X, Y] = toScreen(d.x, d.y); drawBoat(wx, X, Y, d.back ? d.a + Math.PI : d.a, 'runabout', d.tone, s, 1.15, px); }
    const near = (b) => { const k = Math.max(0, Math.min(1, (fleet.room(b.x, b.y) - KEEP) / 1.5)); return b.mode === 'leave' || b.mode === 'park' ? 1.15 : 1.15 + (big - 1.15) * k; };
    const boats = fleet.boats.filter((b) => seenAt(b.x, b.y, 60));
    if (!calm.matches) for (const b of boats) drawWake(wx, toScreen, b, fleet.time, s, near(b));
    for (const b of boats) {
      const [X, Y] = toScreen(b.x, b.y), k = near(b);
      if (b.kind === 'ski' && !b.still) drawSkier(wx, toScreen, b, fleet.time, s, k);
      wx.globalAlpha = Math.max(0, b.fade);
      if ((b.kind === 'angler' || b.kind === 'bass') && b.v < 0.12 && s > 2.2 && !b.still) drawFishing(wx, X, Y, b.a, calm.matches ? b.id : t, b.id, s, k);
      drawBoat(wx, X, Y, b.a, b.kind, b.tone, s, k, px);
      if (b.role === 'sprayer' && b.v > 0.1) { wx.fillStyle = 'rgba(226,236,240,0.22)'; for (let i = 0; i < 3; i++) { const g = (t * 0.7 + i / 3) % 1; for (const side of [-1, 1]) { const [mx, my] = toScreen(b.x + Math.cos(b.a) * side * (0.4 + g), b.y + Math.sin(b.a) * side * (0.4 + g)); wx.beginPath(); wx.arc(mx, my, s * (0.12 + g * 0.3) * k, 0, 7); wx.fill(); } } }
      if (b.kind === 'patrol' && !calm.matches) { const on = Math.sin(t * 5) > 0; for (const [side, c] of [[-1, '80,130,255'], [1, '255,70,60']]) { const lit = on === (side > 0); wx.fillStyle = `rgba(${c},${lit ? 0.95 : 0.35})`; wx.beginPath(); wx.arc(X + Math.cos(b.a) * side * s * 0.09 * k, Y + Math.sin(b.a) * side * s * 0.09 * k, Math.max(0.9, s * 0.045 * k), 0, 7); wx.fill(); } }
      wx.globalAlpha = 1;
    }
    for (const q of list) {
      if (!['tournament', 'festival'].includes(q.scene) && !q.afloat || !q.at) continue;
      const [X, Y] = toScreen(...q.at), k = Math.max(1, Math.min(2, 16 / (2.4 * s)));
      drawBarge(wx, X, Y, s * k, q.scene === 'festival' ? 'stage' : 'tent', calm.matches ? 1 : t, dusk > 0.3);
      if (q.scene === 'tournament') for (let i = 0; i < 8; i++) { const a = i * 0.785, [bx, by] = toScreen(q.at[0] + Math.cos(a) * 2.5 * k, q.at[1] + Math.sin(a) * 2 * k); buoy(wx, bx, by, s, 'rgb(240,122,40)', t, i); }
    }
    drawBargeCrew(toScreen, s);
  }
  function drawSlick(toScreen, p, s, k) {
    const C = ['120,90,170', '70,130,150', '190,160,90'];
    p.blobs.forEach(([u, v, q], i) => { const [X, Y] = toScreen(p.x + u, p.y + v); wx.fillStyle = `rgba(${C[i % 3]},${0.24 * k})`; wx.beginPath(); wx.ellipse(X, Y, q * s, q * s * 0.6, 0.5, 0, 7); wx.fill(); });
  }
  function drawBargeCrew(toScreen, s) { // the pile driver at the head of a pier that is still growing
    for (const b of buildings()) if (!b.ghost && b.kind === 'marina' && (b.wait || b.adding) && b.share > 0.12 && b.share < 0.86) {
      const old = b.adding ? Math.min(b.spot.len, (b.slips - b.adding) * 0.25 + 0.7) : 0, out = reachOf(b.spot.len, b.share, old) + 0.75;
      machine(wx, toScreen, s, 'barge', b.spot.x + b.spot.dx * out, b.spot.y + b.spot.dy * out, Math.atan2(b.spot.dy, b.spot.dx) + Math.PI, calm.matches ? 1 : t);
    }
  }
  /** A thin bar under something being built: how far along it is. */
  function bar(X, Y, w, share) {
    ax.fillStyle = 'rgba(12,16,14,0.72)'; ax.fillRect(X - w / 2 - 1, Y - 1, w + 2, 5);
    ax.fillStyle = 'rgba(255,255,255,0.28)'; ax.fillRect(X - w / 2, Y, w, 3);
    ax.fillStyle = '#ffb52e'; ax.fillRect(X - w / 2, Y, w * share, 3);
  }
  function crew(toScreen, s, x, y, halfW, halfD, dx, dy, share, seed, count = 3) { // people walking round a building site
    const tx = -dy, ty = dx, now = calm.matches ? seed : t;
    for (let i = 0; i < count; i++) {
      const lap = now * (0.05 + 0.012 * i) + i / count + seed * 0.13, stop = Math.floor(lap * 4) + Math.min(1, ((lap * 4) % 1) * 2.2), a = (stop / 4) * 6.283, u = Math.cos(a) * (halfW + 0.24), v = Math.sin(a) * (halfD + 0.24);
      person(ax, toScreen, s, x + tx * u + dx * v, y + ty * u + dy * v, HARD_HATS[(i + seed) % 4]);
    }
  }
  function drawAir(toScreen, s, seenAt) {
    const sim = game.sim, now = calm.matches ? 1 : t, moving = !calm.matches;
    const rw = Math.max(1.8, (ROAD_WIDTH_M / 10) * s);
    // roads being laid, with their crew
    for (const g of seen.going || []) {
      const share = roadShare(sim, g.of);
      if (share >= 1) continue;
      drawRoadWorks(ax, toScreen, g.pts, rw, s, share, surfaceAt(g.of) === 'asphalt' ? undefined : STREET[surfaceAt(g.of)]);
      const at = (v) => pointAt(g.pts, v), k = Math.max(1, 9 / (0.5 * s) / 2.2);
      if (share < 0.45) { const [x, y, a] = at(share / 0.45); machine(ax, toScreen, s, 'dozer', x, y, a, now, k); if (moving && Math.random() < 0.12) puff(x, y, 1.1); }
      if (share > 0.2 && share < 0.7) { const [x, y, a] = at((share - 0.2) / 0.5); machine(ax, toScreen, s, 'tipper', x, y, a + Math.PI, now, k); }
      if (share > 0.45) { const v = (share - 0.45) / 0.55, [x, y, a] = at(v), [rx, ry, ra] = at(Math.max(0, v - (1.2 + 0.5 * Math.sin(now * 0.9)) / g.len)); machine(ax, toScreen, s, 'roller', rx, ry, ra, now, k); machine(ax, toScreen, s, 'paver', x, y, a, now, k); }
      const [bx, by] = at(share < 0.45 ? share / 0.45 : (share - 0.45) / 0.55), [X, Y] = toScreen(bx, by);
      if (seenAt(bx, by)) bar(X, Y - Math.max(12, s * 1.1), 26, share);
    }
    // the dam
    const filling = game.filling?.dam, dam = filling || window.__site?.ends?.(), ds = filling ? newDamShare(sim) : firstDamShare(sim);
    if (dam && ds < 1) {
      const len = Math.hypot(dam.b.x - dam.a.x, dam.b.y - dam.a.y), a = Math.atan2(dam.b.y - dam.a.y, dam.b.x - dam.a.x), k = Math.max(1, 5 / s), n = Math.min(6, 2 + Math.floor(len / 12));
      const lift = Math.min(1, ds < 0.4 ? ds / 0.4 : ds < 0.62 ? (ds - 0.22) / 0.4 : (ds - 0.45) / 0.37);
      for (let i = 0; i < n; i++) { // trucks bring earth from the banks to where the lift ends, dozers spread it
        const side = i % 2, head = Math.max(0.06, 0.5 * lift), c = (now * (0.05 + 0.01 * i) + i * 0.37) % 1, out = c < 0.5, v = Math.max(0.01, head * (out ? c * 2 : 2 - c * 2)), w = side ? 1 - v : v, x = dam.a.x + (dam.b.x - dam.a.x) * w, y = dam.a.y + (dam.b.y - dam.a.y) * w;
        machine(ax, toScreen, s, i < 2 ? 'dozer' : 'tipper', x + Math.sin(a) * (out ? 0.3 : -0.3), y - Math.cos(a) * (out ? 0.3 : -0.3), a + (side === 1) * Math.PI + (out ? 0 : Math.PI), now, k, out ? 1 : 0);
        if (moving && ds < 0.85 && Math.random() < 0.05) puff(x, y, 1.6);
      }
      const [X, Y] = toScreen((dam.a.x + dam.b.x) / 2, (dam.a.y + dam.b.y) / 2);
      bar(X, Y - Math.max(16, s * 1.8), 44, ds);
    }
    // lots being cleared and graded
    if (s > 3.6) for (const l of game.lots) if (l.active && l.work > 0 && seenAt(l.cx, l.cy, 6 * s)) {
      const f = lotFrame(l), u = 0.8 * Math.sin(now * 0.35 + l.id), a = Math.atan2(f.dx, -f.dy) + (Math.cos(now * 0.35 + l.id) < 0 ? Math.PI : 0);
      machine(ax, toScreen, s, 'dozer', l.cx - f.dy * u, l.cy + f.dx * u, a, now + l.id, 1.3);
      if (moving && Math.random() < 0.04) puff(l.cx - f.dy * u, l.cy + f.dx * u, 0.9);
    }
    // homes going up and being enlarged
    if (s > 2.2) for (const l of game.lots) {
      const job = l.active && (l.build || l.home?.work);
      if (!job || !seenAt(l.cx, l.cy, 6 * s)) continue;
      const f = lotFrame(l), share = jobShare(sim, job), [hx, hy] = houseAt(l, f), [hw, hd] = houseHalf(l, f), tx = -f.dy, ty = f.dx, away = Math.atan2(f.dy, f.dx), side = l.id % 2 ? 1 : -1, fresh = !!l.build;
      const place = (u, v) => [hx + tx * u + f.dx * v, hy + ty * u + f.dy * v], keep = (u, v) => { for (let k = 1; k > 0.3; k -= 0.15) { const p = place(u * k, v * k); if (inPoly(p[0], p[1], l.poly)) return p; } return null; };
      if (s > 3.6) {
        const stage = Math.floor(share * STAGES);
        if (fresh && stage <= 2) { const p = keep(side * (hw + 0.05), hd + 0.45); if (p) { machine(ax, toScreen, s, 'digger', p[0], p[1], away + Math.PI + side * 0.5, now + l.id, 1.35); if (moving && Math.random() < 0.05) puff(...p, 0.8); } }
        if (fresh && stage >= 5 && stage <= 9) { const p = keep(side * (hw + 0.5), hd + 0.2); if (p) machine(ax, toScreen, s, 'crane', p[0], p[1], away + Math.PI, now + l.id, 1.05); }
        const truck = keep(-side * (hw * 0.4), -hd - 1.15); if (truck) machine(ax, toScreen, s, 'pickup', truck[0], truck[1], away + Math.PI / 2, now, 1.1, ((l.id * 7) % 10) / 10);
        crew(toScreen, s, hx, hy, hw, hd, f.dx, f.dy, share, l.id, fresh ? 4 : 2);
      }
      const [X, Y] = toScreen(hx, hy);
      bar(X, Y - Math.max(9, s * 1.5), Math.max(16, Math.min(34, s * 2.2)), share);
    }
    // the marina and the restaurant
    for (const b of buildings()) {
      if (b.ghost || !(b.wait || b.adding)) continue;
      const { l, spot } = b, f = lotFrame(l), a = Math.atan2(spot.dy, spot.dx);
      if (b.wait && s > 3) {
        if (b.share < 0.4) { machine(ax, toScreen, s, 'digger', l.cx + 0.4, l.cy, a, now, 1.3); if (moving && Math.random() < 0.06) puff(l.cx, l.cy); } else if (b.share < 0.85) machine(ax, toScreen, s, 'crane', l.cx - spot.dy * -0.9, l.cy + spot.dx * -0.9, a, now, 1.2);
        machine(ax, toScreen, s, 'tipper', l.cx - f.dx * 1.5, l.cy - f.dy * 1.5, a, now, 1.1);
        crew(toScreen, s, l.cx, l.cy, 0.9, 0.9, f.dx, f.dy, b.share, l.id, 5);
      }
      const [X, Y] = toScreen(b.wait ? l.cx : spot.x + spot.dx * spot.len * 0.5, b.wait ? l.cy : spot.y + spot.dy * spot.len * 0.5);
      bar(X, Y - Math.max(14, s * 2), 36, b.share);
    }
    for (const p of puffs) dust(ax, toScreen, s, p.x, p.y, p.age, p.size);
    // cars
    if (s > 2.2) for (const c of cars) {
      const [x, y, a] = pointAt(c.c.pts, c.at), dir = a + (c.dir < 0 ? Math.PI : 0), k = Math.max(0.8, Math.min(1.4, 5 / s));
      if (!seenAt(x, y)) continue;
      ax.globalAlpha = Math.max(0, Math.min(1, c.fade)); machine(ax, toScreen, s, 'pickup', x - Math.sin(dir) * 0.19, y + Math.cos(dir) * 0.19, dir, now, k, c.tone); ax.globalAlpha = 1;
    }
    drawVisitors(toScreen, s, now, seenAt);
    const list = [...scenes.values()];
    for (const q of list) if (q.lot && !q.lot.gone) drawAshore(q, toScreen, s, now);
    if (dusk > 0.01) { // evening for the fireworks: lights come on in the houses
      ax.fillStyle = `rgba(8,12,34,${0.42 * dusk})`; ax.fillRect(0, 0, box.w, box.h);
      ax.save(); ax.globalCompositeOperation = 'lighter';
      for (const l of game.lots) if (l.active && l.home?.occupied && seenAt(l.cx, l.cy)) { const [X, Y] = toScreen(...houseAt(l, lotFrame(l))), r = Math.max(5, s * 1.1), g = ax.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, `rgba(255,206,120,${0.55 * dusk})`); g.addColorStop(1, 'rgba(255,190,90,0)'); ax.fillStyle = g; ax.fillRect(X - r, Y - r, 2 * r, 2 * r); }
      ax.restore();
      const show = list.find((q) => q.fireworks && q.at);
      if (show && dusk > 0.35) { const [X, Y] = toScreen(...show.at); drawFireworks(ax, X, Y, s, t, Math.min(1, (dusk - 0.35) * 2.5)); }
    }
    for (const q of list) if (q.name && q.at || q.name && q.boats[0]) { // what is going on, written once beside it
      const [X, Y] = toScreen(...(q.at || [q.boats[0].x, q.boats[0].y]));
      if (X < -40 || Y < -20 || X > box.w + 40 || Y > box.h + 20) continue;
      ax.font = '600 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'; ax.textAlign = 'center'; ax.textBaseline = 'middle';
      const w = ax.measureText(q.name).width + 12, up = Math.max(22, s * (q.at ? 2 : 1.2) + 12);
      ax.fillStyle = 'rgba(14,20,18,0.78)'; ax.fillRect(X - w / 2, Y - up - 8, w, 16); ax.fillStyle = '#fff'; ax.fillText(q.name, X, Y - up + 0.5); ax.textAlign = 'start';
    }
  }
  /** People at the beach, on the dock and the playground, walking the trail; crews while those are being built. */
  function drawVisitors(toScreen, s, now, seenAt) {
    if (s < 3) return;
    const pop = population(game.sim), dry = drained(game.sim), at = (p, u, v) => [p.x + p.dx * v - p.dy * u, p.y + p.dy * v + p.dx * u];
    for (const { id, p, share } of additions()) {
      if (!p || !seenAt(p.x, p.y)) continue;
      if (share < 1 && (id === 'gate' || id === 'billboard')) continue; // up in a day, beside the road
      if (share < 1) { const [X, Y] = toScreen(p.x, p.y); crew(toScreen, s, p.x - p.dx * 0.8, p.y - p.dy * 0.8, p.size * 0.6, 0.6, p.dx, p.dy, share, 5, 4); machine(ax, toScreen, s, 'digger', ...at(p, p.size * 0.5, -0.9), 0.6, now, 1.2); bar(X, Y - Math.max(14, s * 2), 30, share); continue; }
      const r = rng(Math.round(p.x * 13 + p.y * 7)), some = (most) => Math.min(most, 2 + Math.round((pop / 120) * most));
      if (id === 'beach') for (let i = 0, k = some(16); i < k; i++) {
        const swims = i % 3 === 0 && !dry, u = (r() - 0.5) * p.size * 1.5, v = swims ? 0.6 + r() * 0.6 : -r() * p.back * 0.7 + 0.1, q = r() * 9, [x, y] = at(p, u + (swims ? 0.2 : 0.07) * Math.sin(now * 0.4 + q), v + (swims ? 0.12 : 0.05) * Math.cos(now * 0.33 + q));
        if (swims) { const [X, Y] = toScreen(x, y); ax.strokeStyle = 'rgba(224,236,240,0.5)'; ax.lineWidth = 0.7; ax.beginPath(); ax.arc(X, Y, s * (0.1 + 0.05 * ((now * 0.6 + q) % 1)), 0, 7); ax.stroke(); }
        person(ax, toScreen, s, x, y, HATS[i % HATS.length], 0.8);
      }
      if (id === 'dock' || id === 'dock2') for (let i = 0, k = some(5); i < k; i++) { const lap = Math.abs(((now * 0.03 + r()) % 2) - 1); person(ax, toScreen, s, ...at(p, i % 2 ? (r() - 0.5) * 1 : 0.04, i % 2 ? 1.9 * Math.min(1, p.size) : lap * 1.6), HATS[(i + 2) % HATS.length], 0.85); }
      if (id === 'playground') for (let i = 0; i < 6; i++) person(ax, toScreen, s, ...at(p, 0.75 * Math.sin(now * (0.5 + i * 0.07) + i * 2), 0.6 * Math.cos(now * (0.42 + i * 0.09) + i)), HATS[i % HATS.length], 0.7);
    }
    const line = trailLines();
    if (line.length) { const len = line.map(lineLength), all = len.reduce((a, v) => a + v, 0); for (let i = 0, k = Math.min(26, 3 + Math.round(pop / 25)); i < k; i++) { let v = ((i * 0.618) % 1) * all; const j = Math.max(0, len.findIndex((l) => (v -= l) < 0)), dir = i % 2 ? 1 : -1, w = ((((i * 0.37 + (now * dir * (i % 4 ? 0.13 : 0.3)) / len[j]) % 1) + 1) % 1), [x, y] = pointAt(line[j], w); if (seenAt(x, y)) person(ax, toScreen, s, x, y, HATS[i % HATS.length], 0.8); } }
  }
  function drawAshore(q, toScreen, s, now) {
    const l = q.lot, f = lotFrame(l), rest = l.site === 'rest';
    q.people ||= inside(l, q.scene === 'stand' ? 6 : Math.round(12 + 18 * (q.size || 0.5)), q.seed + 3); q.tents ||= rest ? [] : inside(l, q.scene === 'stand' ? 1 : 3, q.seed + 5);
    ax.save();
    for (let i = 0; i < q.tents.length; i++) {
      const [X, Y] = toScreen(q.tents[i][0], q.tents[i][1]);
      ax.save(); ax.translate(X, Y); ax.rotate(f.ang); ax.scale(s, s);
      if (q.scene === 'stand') { ax.fillStyle = 'rgba(0,0,0,0.35)'; ax.fillRect(-0.33, -0.23, 0.8, 0.6); for (let k = 0; k < 6; k++) { ax.fillStyle = k % 2 ? 'rgb(206,72,52)' : 'rgb(242,238,228)'; ax.fillRect(-0.4 + k * 0.133, -0.3, 0.134, 0.6); } } else tent(ax, 0, 0, 0.42, ...[['rgb(240,240,234)', 'rgb(206,208,204)'], ['rgb(206,72,52)', 'rgb(160,50,38)'], ['rgb(60,104,156)', 'rgb(42,76,120)']][i % 3]);
      ax.restore();
    }
    q.people.forEach(([x, y, r], i) => person(ax, toScreen, s, x + 0.28 * Math.sin(now * (0.3 + r * 0.3) + r * 20), y + 0.24 * Math.cos(now * (0.26 + r * 0.25) + r * 31), HATS[i % HATS.length], 0.95));
    ax.restore();
  }

  /** Changes whenever the map underneath should be drawn again: something reached its next stage, or was finished. */
  function stage() {
    if (!running()) return '';
    const sim = game.sim;
    let k = '';
    for (const l of game.lots) if (l.work > 0) k += `w${l.id} `;
    for (const l of game.lots) { const job = l.active && (l.build || l.home?.work); if (job) k += `${l.id}.${Math.floor(jobShare(sim, job) * STAGES)} `; }
    for (const p of sim.town?.marina?.piers || []) if (p.build > 0) k += `p${p.lot}.${Math.floor(siteShare(sim, p.build) * 40)} `;
    const r = sim.town?.rest;
    if (r && !r.done) k += `r${Math.floor(siteShare(sim, r.build, true) * 30)} `;
    k += (seen.going || []).filter((g) => roadShare(sim, g.of) < 1).length;
    if (sim.town) k += additions().filter((a) => a.share < 1).map((a) => `${a.id}${Math.floor(a.share * 20)}`);
    return `${k}d${Math.floor((game.filling ? newDamShare(sim) : firstDamShare(sim)) * 40)}`;
  }
  return { step, draw, resize, reset, stage, get fleet() { return fleet; }, get scenes() { return scenes; }, get cars() { return cars; }, get time() { return t; } };
}
