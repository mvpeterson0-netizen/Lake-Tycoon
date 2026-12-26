// The ground under the site view, drawn on the graphics chip so it stays sharp at every zoom: fields, woods, relief and
// water that read like an aerial picture. If a real aerial photo of the site is available (photo.js) it replaces the
// drawn fields and woods; relief and the player's lake are laid over it the same way.
// Everything is in cell coordinates (10 m), measured from the middle of the survey so nothing moves when it grows.
import { hydrology } from './flood.js';

const VERT = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
uniform vec2 uSize;      // canvas, device px
uniform vec2 uCentre;    // cell under the canvas middle, measured from the survey's middle
uniform float uScale;    // device px per cell
uniform float uN;        // survey width in cells
uniform float uRelief;   // strength of the hill shading
uniform float uPhoto;    // 0 = drawn ground, 1 = aerial photo, between = fading in
uniform sampler2D uLand; // R,G = slope east and south, B = woods, A = height
uniform sampler2D uLake; // R = water, G = depth, B = spill, A = 1
uniform sampler2D uNoise;
uniform sampler2D uPic;
uniform float uPicN;     // photo width in its own pixels

vec4 nz(vec2 p) { return texture2D(uNoise, p / 256.0); }
// how visible detail with this many cycles per cell is at the current zoom (fades out before it would shimmer)
float lod(float f) { return clamp(uScale / (f * 3.0) - 0.35, 0.0, 1.0); }
// four-tap smooth sampling hides the 10 m grid along the shore
vec4 smoothTex(sampler2D t, vec2 c) {
  vec2 st = c - 0.5, i = floor(st), f = st - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / uN, b = (i + 1.5 + w3 / g1) / uN;
  return (texture2D(t, vec2(a.x, a.y)) * g0.x + texture2D(t, vec2(b.x, a.y)) * g1.x) * g0.y
       + (texture2D(t, vec2(a.x, b.y)) * g0.x + texture2D(t, vec2(b.x, b.y)) * g1.x) * g1.y;
}
float fbm(vec2 p) {
  return nz(p * 0.07).r * 0.5 + nz(p * 0.19 + 31.0).g * 0.28 + nz(p * 0.53 + 57.0).b * 0.22;
}
// one tree crown per cell of a jittered grid: x = brightness (sunny side bright), y = height, z = tree id
vec3 crowns(vec2 p) {
  vec2 i = floor(p), best = vec2(0.0); float bd = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(float(x), float(y));
    vec4 h = texture2D(uNoise, (c + 0.5) / 256.0);
    vec2 d = p - (c + 0.15 + 0.7 * h.xy);
    float r = length(d) / (0.62 + 0.5 * h.z);
    if (r < bd) { bd = r; best = d; id = h.w; }
  }
  return vec3(clamp(0.5 - dot(best, vec2(0.55, 0.65)), 0.0, 1.0), 1.0 - clamp(bd, 0.0, 1.0), id);
}
// leaf mass seen from above: uneven clumps of several sizes, bent out of round, lit from the north-west. About -0.5 to 0.5
// Each size is turned a different way, so the square grid of the noise never shows.
float heap(vec2 p) {
  p += (nz(p * 0.31).rg - 0.5) * 2.2 + (nz(p.yx * 0.9 + 21.0).ba - 0.5) * 1.2;
  vec2 a = mat2(0.80, 0.60, -0.60, 0.80) * p, b = mat2(0.36, 0.93, -0.93, 0.36) * p, c = mat2(0.95, -0.31, 0.31, 0.95) * p;
  return nz(a * 0.66).r * 0.33 + nz(b * 1.31 + 13.0).g * 0.27 + nz(c * 2.7 + 37.0).b * 0.22 + nz(a * 5.6 + 71.0).a * 0.18;
}
float canopy(vec2 p) {
  float h = heap(p);
  return (h - heap(p - vec2(0.22, 0.25))) * -1.25 + (h - 0.5) * 0.7;
}
vec3 field(vec2 q) { // crops in the square-mile pattern, each parcel its own colour and row direction
  vec2 warp = (nz(q * 0.045).rg - 0.5) * 1.6;
  vec2 g = (q + warp) / vec2(40.0, 40.0), i = floor(g), f = g - i;
  vec4 h = texture2D(uNoise, (i + 0.5) / 256.0);
  float cutX = 0.3 + 0.4 * h.x, cutY = 0.3 + 0.4 * h.y;
  vec2 sub = vec2(step(cutX, f.x), h.z > 0.45 ? step(cutY, f.y) : 0.0);
  vec4 k = texture2D(uNoise, (i * 3.0 + sub + 7.5) / 256.0);
  vec3 c = k.x < 0.40 ? vec3(0.262, 0.312, 0.182) : k.x < 0.68 ? vec3(0.330, 0.376, 0.222)
         : k.x < 0.88 ? vec3(0.412, 0.424, 0.262) : vec3(0.520, 0.470, 0.330);
  c *= 0.93 + 0.14 * k.y;
  float rowA = k.z > 0.5 ? q.x : q.y;
  c *= 1.0 + 0.045 * sin(rowA * 6.2832 * 1.3) * lod(2.6);
  // grassy edges between parcels
  vec2 e = min(f, 1.0 - f) * 40.0;
  float ex = abs(f.x - cutX) * 40.0, ey = h.z > 0.45 ? abs(f.y - cutY) * 40.0 : 9.0;
  float edge = min(min(e.x, e.y), min(ex, ey));
  return mix(vec3(0.355, 0.385, 0.235), c, smoothstep(0.15, 0.75, edge));
}
// ---- making a photo of about 2 m a pixel hold up close to the houses. Same picture, only cleaner:
// smooth enlarging, edges drawn together, then a little local contrast and fine grass and leaf texture on top.
float luma(vec3 c) { return dot(c, vec3(0.25, 0.6, 0.15)); }
vec3 cubicPic(vec2 t) { // t in photo pixels
  vec2 st = t - 0.5, i = floor(st), f = st - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, a = (i - 0.5) / uPicN, b = (i + 0.5 + w2 / w12) / uPicN, c = (i + 2.5) / uPicN;
  vec4 r = vec4(texture2D(uPic, b).rgb, 1.0) * w12.x * w12.y
    + vec4(texture2D(uPic, vec2(b.x, a.y)).rgb, 1.0) * w12.x * w0.y + vec4(texture2D(uPic, vec2(b.x, c.y)).rgb, 1.0) * w12.x * w3.y
    + vec4(texture2D(uPic, vec2(a.x, b.y)).rgb, 1.0) * w0.x * w12.y + vec4(texture2D(uPic, vec2(c.x, b.y)).rgb, 1.0) * w3.x * w12.y;
  return r.rgb / r.a;
}
vec3 shot(vec2 t) { return texture2D(uPic, t / uPicN).rgb; }
vec3 clearPic(vec2 t, vec2 q, float big) {
  float close = clamp((big - 1.0) * 0.8, 0.0, 1.0), nearer = smoothstep(2.2, 4.5, big);
  float e = mix(1.0, 1.5, nearer);
  vec3 cxp = shot(t + vec2(e, 0.0)), cxm = shot(t - vec2(e, 0.0)), cyp = shot(t + vec2(0.0, e)), cym = shot(t - vec2(0.0, e));
  vec3 cpp = shot(t + vec2(e, e)), cpm = shot(t + vec2(e, -e)), cmp = shot(t + vec2(-e, e)), cmm = shot(t - vec2(e, e)), c0 = shot(t);
  float l0 = luma(c0), xp = luma(cxp), xm = luma(cxm), yp = luma(cyp), ym = luma(cym);
  float pp = luma(cpp), pm = luma(cpm), mp = luma(cmp), mm = luma(cmm);
  // edges: each spot takes its colour from its own side of the edge, which narrows the blur
  vec2 g = vec2(pp + 2.0 * xp + pm - mp - 2.0 * xm - mm, pp + 2.0 * yp + mp - pm - 2.0 * ym - mm) / 8.0;
  float lap = (xp + xm + yp + ym + 0.5 * (pp + pm + mp + mm)) / 6.0 - l0, m = length(g);
  vec2 to = m > 0.004 ? g / m * clamp(-lap / (m + 0.02) * 1.1, -0.6, 0.6) : vec2(0.0);
  float dark = smoothstep(0.50, 0.33, (l0 + xp + xm + yp + ym) / 5.0); // woods keep the photo's own soft shapes
  // and their edges are frayed by leaf-sized steps, so the photo's square pixels do not show through
  vec2 r = mat2(0.80, 0.60, -0.60, 0.80) * q;
  vec2 fray = (nz(r * 1.9 + 3.0).rg - 0.5) * 1.7 + (nz(r.yx * 4.7 + 29.0).ba - 0.5) * 1.1;
  vec3 c = cubicPic(t + to * close * (1.0 - dark * mix(0.45, 0.85, nearer)) + fray * close * mix(0.55, 1.0, nearer) * dark);
  // even ground: the picture file's own blocks and specks are smoothed away before texture goes on
  vec3 wide = (shot(t + vec2(3.2, 1.1)) + shot(t + vec2(-1.1, 3.2)) + shot(t - vec2(3.2, 1.1)) + shot(t + vec2(1.1, -3.2))) / 4.0;
  vec3 soft = (c0 * 4.0 + (cxp + cxm + cyp + cym) * 2.0 + cpp + cpm + cmp + cmm) / 16.0;
  float far = luma(wide), woods = smoothstep(0.40, 0.27, luma(mix(wide, soft, 0.5)));
  float even = (1.0 - smoothstep(0.02, 0.07, m)) * (1.0 - woods);
  c = mix(c, mix(soft, wide, 0.45), nearer * even * 0.9);
  c = mix(c, soft, nearer * woods * 0.2);
  float around = (xp + xm + yp + ym + pp + pm + mp + mm) / 8.0, now = luma(c);
  float up = clamp((now - around) * mix(0.9, 0.35, nearer) + (now - far) * 0.28, -0.09, 0.09);
  c *= 1.0 + up / max(now, 0.12);
  // fine texture that belongs to what the photo shows: leaves where it is dark and rough, grass elsewhere, little on roads
  float pale = smoothstep(0.52, 0.66, now);
  float leaf = nz(q * 3.1 + 3.0).r * 0.5 + nz(q * 6.3 + 9.0).g * 0.3 + nz(q * 12.7).b * 0.2 - 0.5;
  float blade = nz(q * 2.3 + 40.0).r * 0.2 + nz(q * 5.3 + 17.0).b * 0.3 + nz(q * 10.9 + 5.0).r * 0.3 + nz(q * 21.0).g * 0.2 - 0.5;
  float tex = leaf * mix(0.62, 0.5, nearer) * woods + blade * mix(0.30, 0.42, nearer) * (1.0 - woods) * (1.0 - 0.75 * pale);
  if (nearer * woods > 0.02) tex += nearer * woods * canopy(q * 1.15);
  return c * (1.0 + close * tex);
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 q = uCentre + (px - uSize * 0.5) / uScale; // from the middle
  vec2 c = q + uN * 0.5;                          // from the corner
  if (c.x < 0.0 || c.y < 0.0 || c.x > uN || c.y > uN) { gl_FragColor = vec4(0.075, 0.09, 0.085, 1.0); return; }
  vec4 land = smoothTex(uLand, c);
  vec4 lake = smoothTex(uLake, c);
  float n1 = fbm(q), n2 = fbm(q * 4.1 + 11.0), n3 = nz(q * 2.7 + 5.0).g, n4 = nz(q * 7.3).r;
  float light = -dot(land.rg - 0.5, vec2(0.66, 0.75)) * 2.0;

  vec3 col, pic;
  if (uPhoto > 0.0) {
    float big = uScale * uN / uPicN; // screen pixels per photo pixel
    pic = big > 1.0 ? clearPic(c / uN * uPicN, q, big) : texture2D(uPic, c / uN).rgb;
  }
  if (uPhoto < 1.0) {
    vec3 crop = field(q);
    vec3 pasture = mix(vec3(0.335, 0.375, 0.215), vec3(0.455, 0.445, 0.285), smoothstep(0.35, 0.7, n1));
    float slope = length(land.rg - 0.5) * 2.0;
    col = mix(crop, pasture, smoothstep(0.10, 0.24, slope + (n1 - 0.5) * 0.2));
    col *= 0.86 + 0.28 * n1;
    col *= 1.0 + (n2 - 0.5) * 0.30 * lod(1.2) + (n4 - 0.5) * 0.20 * lod(4.0);
    float wood = smoothstep(0.44, 0.56, land.b + (n1 - 0.5) * 0.55 + (n3 - 0.5) * 0.16);
    if (wood > 0.0) {
      vec3 t = crowns(q * 1.75 + (nz(q * 1.1).rg - 0.5) * 0.9);
      float near = lod(2.2);
      float shade = mix(0.52, 0.12 + t.x * (0.5 + 0.55 * t.y), near);
      vec3 tree = mix(vec3(0.105, 0.150, 0.080), vec3(0.330, 0.385, 0.190), shade);
      tree *= 0.84 + 0.32 * mix(n1, t.z, 0.55);
      tree = mix(tree, tree * vec3(1.10, 1.02, 0.86), step(0.86, t.z) * near);
      col = mix(col, tree, wood);
    }
  }
  col = uPhoto >= 1.0 ? pic : uPhoto > 0.0 ? mix(col, pic, uPhoto) : col;
  col *= clamp(1.0 + light * uRelief, 0.45, 1.6);

  // the lake: dark, a little green where shallow, with a narrow wet edge
  float w = lake.r + (n3 - 0.5) * 0.05 * lod(2.7);
  float inLake = smoothstep(0.40, 0.46, w);
  float bank = smoothstep(0.17, 0.36, w) * (1.0 - inLake);
  col = mix(col, vec3(0.430, 0.400, 0.300) * (0.85 + 0.3 * n2), bank * 0.75);
  if (inLake > 0.0) {
    float depth = clamp(lake.g / max(lake.r, 0.3), 0.0, 1.0);
    vec3 wat = mix(vec3(0.150, 0.205, 0.190), vec3(0.060, 0.100, 0.150), smoothstep(0.0, 0.55, depth + (w - 0.7) * 0.4));
    float rip = nz(vec2(q.x * 1.7 + q.y * 0.6, q.y * 3.9)).r - 0.5;
    wat *= 1.0 + rip * 0.16 * lod(3.0) + (n1 - 0.5) * 0.28;
    wat = mix(vec3(0.225, 0.250, 0.200), wat, smoothstep(0.43, 0.62, w));
    col = mix(col, wat, inLake);
  }
  col = mix(col, vec3(0.90, 0.47, 0.13), smoothstep(0.3, 0.6, lake.b) * 0.6);
  gl_FragColor = vec4(col, 1.0);
}`;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth01 = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Separable three-tap blur, `passes` times, inside a box of cells. Changes `a` in place. */
function blur(a, n, passes, box = [0, 0, n - 1, n - 1]) {
  const [x0, y0, x1, y1] = box, tmp = new Float32Array(Math.max(x1 - x0, y1 - y0) + 1);
  for (let k = 0; k < passes; k++) {
    for (let y = y0; y <= y1; y++) {
      const r = y * n;
      for (let x = x0; x <= x1; x++) tmp[x - x0] = (a[r + Math.max(x0, x - 1)] + 2 * a[r + x] + a[r + Math.min(x1, x + 1)]) / 4;
      for (let x = x0; x <= x1; x++) a[r + x] = tmp[x - x0];
    }
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) tmp[y - y0] = (a[Math.max(y0, y - 1) * n + x] + 2 * a[y * n + x] + a[Math.min(y1, y + 1) * n + x]) / 4;
      for (let y = y0; y <= y1; y++) a[y * n + x] = tmp[y - y0];
    }
  }
}

/** Slope, woods and height for the shader. Woods sit where Iowa keeps them: on steep valley sides and along creeks. */
export function landTexture(dem) {
  const { n, elev, min, max } = dem, out = new Uint8Array(n * n * 4), wood = new Float32Array(n * n);
  const acc = hydrology(dem).acc, range = Math.max(10, max - min);
  for (let i = 0; i < n * n; i++) wood[i] = acc[i] > 6000 ? 6 : acc[i] > 700 ? 3 : 0;
  blur(wood, n, 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x, xl = Math.max(x - 1, 0), xr = Math.min(x + 1, n - 1), yu = Math.max(y - 1, 0), yd = Math.min(y + 1, n - 1);
      const sx = (elev[y * n + xr] - elev[y * n + xl]) / ((xr - xl) * dem.cell);
      const sy = (elev[yd * n + x] - elev[yu * n + x]) / ((yd - yu) * dem.cell);
      const steep = smooth01(0.09, 0.24, Math.hypot(sx, sy));
      out[i * 4] = clamp(128 + sx * 255, 0, 255);
      out[i * 4 + 1] = clamp(128 + sy * 255, 0, 255);
      out[i * 4 + 2] = clamp((steep * 0.75 + Math.min(0.6, wood[i] * 0.4)) * 255, 0, 255);
      out[i * 4 + 3] = clamp(((elev[i] - min) / range) * 255, 0, 255);
    }
  }
  return out;
}

/** Water, depth and spill for the shader, softened so the shore is a smooth line. */
export function lakeTexture(dem, lake) {
  const { n, elev } = dem, out = new Uint8Array(n * n * 4);
  if (!lake) return out;
  let x0 = n, y0 = n, x1 = -1, y1 = -1;
  for (let i = 0; i < n * n; i++) {
    if (!lake.water[i] && !(lake.spill && lake.spill[i])) continue;
    const x = i % n, y = (i / n) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return out;
  const box = [Math.max(0, x0 - 4), Math.max(0, y0 - 4), Math.min(n - 1, x1 + 4), Math.min(n - 1, y1 + 4)];
  const w = new Float32Array(n * n), d = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) if (lake.water[i]) { w[i] = 1; d[i] = clamp((lake.level - elev[i]) / 12, 0, 1); }
  blur(w, n, 1, box); blur(d, n, 3, box);
  for (let y = box[1]; y <= box[3]; y++) {
    for (let x = box[0]; x <= box[2]; x++) {
      const i = y * n + x;
      out[i * 4] = w[i] * 255; out[i * 4 + 1] = d[i] * 255;
      out[i * 4 + 2] = lake.spill && lake.spill[i] ? 255 : 0; out[i * 4 + 3] = 255;
    }
  }
  return out;
}

function noisePixels() {
  let s = 20261226;
  const out = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < out.length; i++) {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    out[i] = (t ^ (t >>> 14)) & 255;
  }
  return out;
}

/** The ground layer on its own canvas. Returns null when the browser has no WebGL (site.js then paints a plain ground). */
export function createGround(canvas, onRestore) {
  let gl = null, prog = null, u = null, tex = null, photoOn = false;
  const kept = {}; // last data sent, so it can be sent again if the browser drops the graphics context
  const setTex = (unit, t, w, h, data, repeat) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (data instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  };
  const init = () => {
    gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false });
    if (!gl) return false;
    const make = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    prog = gl.createProgram();
    gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    u = {};
    for (const k of ['uSize', 'uCentre', 'uScale', 'uN', 'uRelief', 'uPhoto', 'uLand', 'uLake', 'uNoise', 'uPic', 'uPicN']) u[k] = gl.getUniformLocation(prog, k);
    tex = [0, 1, 2, 3].map(() => gl.createTexture());
    [u.uLand, u.uLake, u.uNoise, u.uPic].forEach((l, i) => gl.uniform1i(l, i));
    const blank = new Uint8Array([128, 128, 0, 0]);
    setTex(0, tex[0], 1, 1, blank); setTex(1, tex[1], 1, 1, new Uint8Array(4)); setTex(3, tex[3], 1, 1, blank);
    setTex(2, tex[2], 256, 256, noisePixels(), true);
    return true;
  };
  try { if (!init()) return null; } catch (e) { console.error('ground', e); return null; }

  const api = {
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    setLand(dem) { kept.land = [dem.n, landTexture(dem)]; kept.lake = null; setTex(0, tex[0], dem.n, dem.n, kept.land[1]); api.setLake(dem, null); },
    setLake(dem, lake) { kept.lake = [dem.n, lakeTexture(dem, lake)]; setTex(1, tex[1], dem.n, dem.n, kept.lake[1]); },
    /** `pic`: a canvas covering the whole survey square, or null for the drawn ground. */
    setPhoto(pic) { kept.pic = pic; photoOn = !!pic; if (pic) setTex(3, tex[3], 0, 0, pic); },
    get photo() { return photoOn; },
    /** `mix`: how far the photo has faded in, 0 to 1. */
    draw(view, box, n, relief, mix = 1) {
      if (gl.isContextLost()) return;
      // three device pixels per CSS pixel is more than this picture needs; two keeps older phones smooth
      const px = Math.min(box.px, 2), W = Math.round(box.w * px), H = Math.round(box.h * px);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      gl.viewport(0, 0, W, H);
      gl.uniform2f(u.uSize, W, H);
      gl.uniform2f(u.uCentre, view.x - n / 2, view.y - n / 2);
      gl.uniform1f(u.uScale, view.s * px);
      gl.uniform1f(u.uN, n);
      gl.uniform1f(u.uPicN, kept.pic ? kept.pic.width : 1);
      gl.uniform1f(u.uRelief, relief);
      gl.uniform1f(u.uPhoto, photoOn ? mix : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
  canvas.addEventListener('webglcontextlost', (ev) => ev.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    init();
    if (kept.land) setTex(0, tex[0], kept.land[0], kept.land[0], kept.land[1]);
    if (kept.lake) setTex(1, tex[1], kept.lake[0], kept.lake[0], kept.lake[1]);
    if (kept.pic) setTex(3, tex[3], 0, 0, kept.pic);
    onRestore?.();
  });
  return api;
}
