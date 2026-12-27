// The boats on the lake: who is out, where they are going and how they move. No screen code: lively.js draws them.
// Boats leave their own dock, take a trip and come home. How many are out is the number the crowding rule counts.
// Their dice are their own, so nothing here changes how the town plays.
import { makeNav, route, room, openNear, cellAt, middle, KEEP } from './nav.js';

const TAU = Math.PI * 2, turnTo = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
/** cells a second at normal speed, how fast it turns, share of ordinary boats */
export const KINDS = {
  runabout: { speed: 1.45, turn: 1.5, share: 0.36 }, pontoon: { speed: 0.72, turn: 0.9, share: 0.27 }, ski: { speed: 1.9, turn: 1.0, share: 0.1 },
  angler: { speed: 1.1, turn: 1.4, share: 0.17 }, sail: { speed: 0.5, turn: 0.7, share: 0.06 }, kayak: { speed: 0.3, turn: 1.4, share: 0.04 },
  patrol: { speed: 1.2, turn: 1.4 }, work: { speed: 0.6, turn: 1.1 }, bass: { speed: 1.9, turn: 1.5 },
};
const WAKE_POINTS = 16, WAKE_STEP = 0.32, WAKE_AGE = 5;

export function createFleet(seed = 7) {
  let s = seed;
  const r = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const f = { boats: [], docks: new Map(), nav: null, want: 0, slow: 1, time: 0, exits: [], next: 1 };
  let routes = 0; // worked out this step; spread over frames so none of them stutters

  /** The lake or its docks changed. `docks`: [{ id, x, y, a, dx, dy }] = where each home's boat lies, bow heading `a`; dx, dy = the way out.
   *  `exits`: [{ x, y }] = ends of the marina's piers. */
  f.setWater = (water, n, solid) => {
    f.nav = makeNav(water, n, solid);
    f.boats = f.boats.filter((b) => { b.path = null; return room(f.nav, b.x, b.y) > 1 || b.mode === 'leave'; });
    let best = -1; // the widest open water: where events are held
    for (const c of f.nav.parts[f.nav.main] || []) if (best < 0 || f.nav.far[c] > f.nav.far[best]) best = c;
    f.heart = best;
  };
  f.setDocks = (docks, exits = []) => {
    const out = new Set(f.boats.map((b) => b.dock)), now = new Map();
    for (const d of docks) now.set(d.id, { ...d, out: out.has(d.id), back: f.docks.get(d.id)?.back || false });
    f.docks = now;
    f.exits = exits.map((e) => openNear(f.nav, e.x, e.y, 6)).filter((c) => c >= 0);
    for (const b of f.boats) if (b.dock != null && !now.has(b.dock)) b.dock = null;
  };
  const kindFor = () => { let v = r(); for (const [k, d] of Object.entries(KINDS)) if ((v -= d.share || 0) < 0) return k; return 'runabout'; };
  const add = (b) => { f.boats.push(b = { id: f.next++, kind: 'runabout', tone: r(), a: r() * TAU, v: 0, trail: [], fade: 1, legs: 1, wait: 0, mode: 'go', path: null, at: 0, goal: -1, ...b }); return b; };
  f.add = add; f.random = r;
  /** Somewhere to go: open water for skiers, near the shore for anglers and kayaks. `within` cells of `about` when given. */
  f.somewhere = (kind, part = f.nav.main, about = -1, within = 0) => {
    const cells = f.nav.parts[part];
    if (!cells) return -1;
    const [ax, ay] = about >= 0 ? middle(f.nav, about) : [0, 0];
    let best = -1, bv = -Infinity;
    for (let k = 0; k < 10; k++) {
      const c = cells[Math.floor(r() * cells.length)], far = Math.min(12, f.nav.far[c]);
      let v = r() * 3 + (kind === 'ski' || kind === 'sail' ? far : kind === 'angler' || kind === 'kayak' || kind === 'bass' ? -far * 0.8 : far * 0.2);
      if (within) { const [x, y] = middle(f.nav, c); v -= Math.max(0, Math.hypot(x - ax, y - ay) - within) * 0.5; }
      if (v > bv) { bv = v; best = c; }
    }
    return best;
  };
  const partOf = (b) => { const c = openNear(f.nav, b.x, b.y, 6); return c < 0 ? -1 : f.nav.part[c]; };
  f.sail = (b, goal) => { // set off for a cell; false when there is no way
    if (routes > 0) return null;
    routes++;
    const path = route(f.nav, openNear(f.nav, b.x, b.y, 6), goal);
    if (!path) return false;
    b.path = path; b.at = 0; b.goal = goal; b.mode = 'go';
    return true;
  };
  f.turn = () => { routes = 0; }; // the boats of a show get a route of their own each step
  function launch() {
    const free = [...f.docks.values()].filter((d) => !d.out && !d.stuck);
    if (free.length && r() < (f.exits.length ? 0.7 : 1)) {
      const d = free[Math.floor(r() * free.length)], gate = openNear(f.nav, d.x + d.dx * 1.6, d.y + d.dy * 1.6, 6);
      if (gate < 0) { d.stuck = true; return; }
      d.out = true;
      const kind = kindFor();
      add({ kind: kind === 'kayak' || kind === 'sail' ? 'runabout' : kind, x: d.x, y: d.y, a: d.back ? d.a + Math.PI : d.a, tone: d.tone, dock: d.id, mode: 'leave', gate, legs: 1 + Math.floor(r() * 3) });
      return;
    }
    const from = f.exits.length ? f.exits[Math.floor(r() * f.exits.length)] : f.somewhere('runabout');
    if (from < 0) return;
    const [x, y] = middle(f.nav, from);
    add({ kind: kindFor(), x, y, fade: 0, legs: 1 + Math.floor(r() * 3) });
  }
  /** Put the right number of boats out at once, already under way, as when a saved game opens. */
  f.fill = () => {
    if (!f.nav) return;
    let tries = 0;
    while (f.boats.filter((b) => !b.role).length < f.want && tries++ < f.want * 2) {
      const n = f.boats.length;
      launch();
      const b = f.boats[n];
      if (!b) continue;
      const part = b.dock != null ? f.nav.part[b.gate] : f.nav.main, c = f.somewhere(b.kind, part);
      if (c < 0) { f.boats.length = n; continue; }
      [b.x, b.y] = middle(f.nav, c);
      Object.assign(b, { mode: 'go', fade: 1 });
      routes = 0;
      if (f.sail(b, f.somewhere(b.kind, part)) && b.path.length > 1) { b.a = Math.atan2(b.path[1][1] - b.path[0][1], b.path[1][0] - b.path[0][0]) - Math.PI / 2; b.v = KINDS[b.kind].speed; }
    }
    routes = 0;
  };
  f.settle = (seconds = 6) => { for (let t = 0; t < seconds; t += 0.1) f.step(0.1); };

  const face = (b) => [-Math.sin(b.a), Math.cos(b.a)]; // bow toward +y in its own frame, as marina-art.js draws it
  function steer(b, tx, ty, dt, top) {
    const K = KINDS[b.kind], want = Math.atan2(ty - b.y, tx - b.x) - Math.PI / 2, d = turnTo(b.a, want);
    b.a += Math.max(-K.turn * dt, Math.min(K.turn * dt, d));
    const speed = top * Math.max(0.12, 1 - Math.abs(d) * 0.75);
    b.v += Math.max(-1.6 * dt, Math.min(0.9 * dt, speed - b.v));
    const [dx, dy] = face(b), nx = b.x + dx * b.v * dt, ny = b.y + dy * b.v * dt, was = room(f.nav, b.x, b.y), now = room(f.nav, nx, ny);
    if (now >= KEEP - 0.6 || now >= was) { b.x = nx; b.y = ny; } else { b.v *= 0.5; b.a += Math.sign(d || 1) * K.turn * dt; } // turns on the spot rather than touch the bank
  }
  const near = (c, x, y) => { const [gx, gy] = middle(f.nav, c); return Math.hypot(gx - x, gy - y); };
  function arrive(b) {
    b.path = null;
    if (b.role) return;
    if (b.kind === 'angler' && b.legs > 0) b.wait = 14 + r() * 40;
    else if (b.kind === 'pontoon' && r() < 0.4) b.wait = 6 + r() * 16;
    b.legs--;
    if (b.legs >= 0) return;
    const d = f.docks.get(b.dock);
    if (!d) b.mode = 'gone';
    else if (b.goal === openNear(f.nav, d.x + d.dx * 1.6, d.y + d.dy * 1.6, 6) && near(b.goal, b.x, b.y) < 1.8) b.mode = 'park';
    else if ((b.lost = (b.lost || 0) + 1) > 3) b.mode = 'gone'; // held up on the way: try again, then give up
    else b.legs = 0;
  }
  function next(b) {
    const part = partOf(b);
    if (part < 0) { b.mode = 'gone'; return; }
    const surplus = f.boats.filter((x) => !x.role).length > f.want;
    if (surplus && b.legs > 0) b.legs = 0;
    const d = f.docks.get(b.dock), home = b.legs <= 0, goal = home && d ? openNear(f.nav, d.x + d.dx * 1.6, d.y + d.dy * 1.6, 6) : home && f.exits.length ? f.exits[0] : f.somewhere(b.kind, part);
    if (home) b.legs = 0;
    if (f.sail(b, goal) === false) b.mode = 'gone';
  }
  f.step = (dt) => {
    if (!f.nav || !f.nav.parts.length) { f.boats = []; return; }
    f.time += dt; routes = 0;
    const out = f.boats.filter((b) => !b.role && b.mode !== 'gone').length;
    if (out < f.want && r() < dt * (0.25 + (f.want - out) * 0.3)) launch();
    for (const b of f.boats) {
      const K = KINDS[b.kind], d = f.docks.get(b.dock);
      b.fade = b.mode === 'gone' ? b.fade - dt * 0.6 : Math.min(1, b.fade + dt * 0.8);
      const top = (b.top ?? K.speed) * (b.role ? 1 : f.slow);
      if (b.mode === 'leave') { // straight out along the dock, stern first if it came in bow first
        const [gx, gy] = middle(f.nav, b.gate), m = Math.hypot(gx - b.x, gy - b.y), clear = d ? (b.x - d.x) * d.dx + (b.y - d.y) * d.dy > 1.3 : true;
        if (m < 0.35 || !d) { b.mode = 'go'; continue; }
        b.v = Math.min(0.34, b.v + 0.2 * dt);
        const [ux, uy] = clear ? [(gx - b.x) / m, (gy - b.y) / m] : [d.dx, d.dy];
        b.x += ux * b.v * dt; b.y += uy * b.v * dt;
        if (clear && !d.back) b.a += Math.max(-0.8 * dt, Math.min(0.8 * dt, turnTo(b.a, Math.atan2(uy, ux) - Math.PI / 2)));
      } else if (b.mode === 'park') {
        if (!d) { b.mode = 'gone'; continue; }
        const along = (b.x - d.x) * d.dx + (b.y - d.y) * d.dy, side = Math.hypot(b.x - d.x - d.dx * along, b.y - d.y - d.dy * along), lined = side < 0.12 || along < 1.2;
        const tx = lined ? d.x : d.x + d.dx * 1.5, ty = lined ? d.y : d.y + d.dy * 1.5, m = Math.hypot(tx - b.x, ty - b.y);
        b.a += Math.max(-1.1 * dt, Math.min(1.1 * dt, turnTo(b.a, d.a + Math.PI)));
        b.v = Math.min(0.32, Math.max(0.05, m * 0.8));
        if (m > 0.04) { const k = Math.min(1, (b.v * dt) / m); b.x += (tx - b.x) * k; b.y += (ty - b.y) * k; }
        else if (lined && Math.abs(turnTo(b.a, d.a + Math.PI)) < 0.05) { d.out = false; d.back = true; d.tone = b.tone; b.done = true; }
      } else if (b.mode === 'go') {
        if (b.wait > 0) { b.wait -= dt; b.v = Math.max(0, b.v - 0.8 * dt); if (b.v) { const [dx, dy] = face(b); if (room(f.nav, b.x + dx * b.v * dt, b.y + dy * b.v * dt) > KEEP - 0.6) { b.x += dx * b.v * dt; b.y += dy * b.v * dt; } } b.a += Math.sin(f.time * 0.4 + b.id) * 0.02 * dt; }
        else if (b.path) {
          const P = b.path, look = 1.2 + b.v * 1.3;
          while (b.at < P.length - 1 && Math.hypot(P[b.at][0] - b.x, P[b.at][1] - b.y) < look) b.at++;
          const [tx, ty] = P[b.at], left = Math.hypot(tx - b.x, ty - b.y), last = b.at === P.length - 1;
          b.stuck = b.v < 0.05 ? (b.stuck || 0) + dt : 0;
          if ((last && left < 1.1) || b.stuck > 6) { b.stuck = 0; arrive(b); } else steer(b, tx, ty, dt, last ? Math.min(top, 0.25 + left * 0.45) : top);
        } else if (!b.role) next(b);
      }
      // the wake: where it has been, and when
      const T = b.trail, L = T[T.length - 1];
      if (!L || Math.hypot(L[0] - b.x, L[1] - b.y) > WAKE_STEP) T.push([b.x, b.y, f.time, b.v]);
      while (T.length && (T.length > WAKE_POINTS || f.time - T[0][2] > WAKE_AGE)) T.shift();
    }
    f.boats = f.boats.filter((b) => !b.done && b.fade > 0);
  };
  f.cell = (x, y) => cellAt(f.nav, x, y);
  f.middle = (c) => middle(f.nav, c);
  f.room = (x, y) => room(f.nav, x, y);
  f.openNear = (x, y, reach) => openNear(f.nav, x, y, reach);
  return f;
}
