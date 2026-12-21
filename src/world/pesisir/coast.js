// The shape of the beach and the waves, in one place, so the sea surface, the
// wet sand, the swash and the boats all agree.
//
// Beach profile (metres): flat land up to the dune, a low dune, then the
// beach face (1:12) down past the waterline, a gentler nearshore (1:28) and a
// flat sea floor. The beach bends seaward towards both ends (a shallow bay)
// and is scalloped into cusps where the swash runs up.
//
// Waves: a swell whose crests travel at the shallow-water speed sqrt(g d),
// so the time a crest still needs to reach the shore has a closed form for a
// linear slope, tau(d) = 2 sqrt(d) / (s sqrt(g)) (summed over the two
// slopes). The phase theta = (t + tau) / T is therefore exact everywhere:
// crest n reaches the waterline at t = n T, where the swash of wave n starts
// running up the sand. Heights shoal (Green's law, H ~ d^-1/4) until H = 0.78 d,
// where the wave breaks; each crest has its own height (wave groups) that
// also varies along the beach, and the same height drives its run-up.

export const COAST = {
  duneZ0: -22.4, // seaward foot of the dune (start of the beach)
  duneZ1: -14.6, // landward foot
  duneH: 0.2,
  s1: 1 / 12, // beach face
  h1: -1.7,
  s2: 1 / 28, // nearshore
  h2: -6.5,
  level: -1.0, // mean sea level
  tideAmp: 0.22,
  tidePeriod: 420, // s (a slow tide you can watch during a match)
  T: 7.5, // swell period
  H0: 0.52, // swell height over the flat floor
  T2: 4.9, // a second, smaller swell crossing it
  H2: 0.12,
  runup: 0.46, // vertical swash run-up of an average wave (m)
  G: 9.81,
};

const C = COAST;
const SQG = Math.sqrt(C.G);
const DA = (lv) => Math.max(0.02, lv - C.h1); // depth where the beach face ends
const DB = (lv) => Math.max(DA(lv) + 0.1, lv - C.h2);

export const bay = (x) => -9 * (1 - Math.cos(x * 0.0105));

// ground height without cusps (u = z - bay(x))
export function baseHeight(u) {
  if (u >= C.duneZ1) return 0;
  if (u >= C.duneZ0) {
    const s = Math.sin((Math.PI * (u - C.duneZ0)) / (C.duneZ1 - C.duneZ0));
    return C.duneH * s * s;
  }
  const a = C.duneZ0 - u;
  const a1 = -C.h1 / C.s1;
  if (a <= a1) return -a * C.s1;
  const a2 = a1 + (C.h1 - C.h2) / C.s2;
  if (a <= a2) return C.h1 - (a - a1) * C.s2;
  return C.h2;
}

// beach cusps: a ripple along the shore, only in the swash zone
export function cusp(x, hb) {
  const band = Math.exp(-(((hb + 0.75) / 0.45) ** 2));
  return 0.11 * Math.sin((x * Math.PI * 2) / 13.5 + 0.9 * Math.sin(x * 0.071)) * band;
}

export function groundHeight(x, z) {
  const hb = baseHeight(z - bay(x));
  return hb + cusp(x, hb);
}

export const tideLevel = (t) => C.level + C.tideAmp * Math.sin((t / C.tidePeriod) * Math.PI * 2 + 1.2);

// travel time of a crest from water depth d (base profile) to the shore;
// far: distance seaward of the end of the nearshore slope
export function travelTime(d, lv, far = 0) {
  const da = DA(lv);
  const db = DB(lv);
  if (d <= da) return (2 * Math.sqrt(Math.max(d, 0))) / (C.s1 * SQG);
  const ta = (2 * Math.sqrt(da)) / (C.s1 * SQG);
  if (d < db - 1e-3) return ta + (2 * (Math.sqrt(d) - Math.sqrt(da))) / (C.s2 * SQG);
  return ta + (2 * (Math.sqrt(db) - Math.sqrt(da))) / (C.s2 * SQG) + far / Math.sqrt(C.G * db);
}

const fract = (v) => v - Math.floor(v);
const hash1 = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);
function vnoise(x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash1(i) * (1 - u) + hash1(i + 1) * u;
}
// height factor of crest n at x (groups + variation along the crest)
export const crestGain = (n, x) => (0.62 + 0.7 * hash1(n * 1.37)) * (0.72 + 0.56 * vnoise(x * 0.028 + n * 1.73));
export const crestWiggle = (x) => 0.22 * Math.sin(x * 0.021) + 0.08 * Math.sin(x * 0.063 + 1.1);

// profile of one wave over its phase f in [0, 1) (crest at 0): a long gentle
// back, a steep front of width w, crests sharpened by `sharp`
function profile(f, w, sharp) {
  const g = f < 1 - w ? 0.5 + 0.5 * Math.cos((Math.PI * f) / (1 - w)) : 0.5 - 0.5 * Math.cos((Math.PI * (f - (1 - w))) / w);
  return Math.pow(g, sharp) - 0.42 / sharp;
}

// sea surface height at (x, z, t); also returns breaking / depth in out
export function seaHeight(x, z, t, out = null) {
  const lv = tideLevel(t);
  const u = z - bay(x);
  const hb = baseHeight(u);
  const d = Math.max(0, lv - hb);
  const farD = Math.max(0, C.duneZ0 - (-C.h1 / C.s1 + (C.h1 - C.h2) / C.s2) - u);
  const tau = travelTime(Math.min(d, DB(lv)), lv, farD);
  const theta = (t + tau) / C.T + crestWiggle(x);
  const n = Math.floor(theta);
  const f = theta - n;
  const gain = f < 0.5 ? crestGain(n, x) : crestGain(n + 1, x);
  const dd = Math.max(d, 0.05);
  const hs = C.H0 * gain * Math.pow(DB(lv) / dd, 0.25);
  const ratio = hs / (0.78 * dd);
  const H = Math.min(hs, 0.78 * dd) * Math.min(1, d / 0.08);
  const steep = Math.min(1, Math.max(0, (ratio - 0.3) / 0.7));
  const w = 0.5 - 0.36 * steep;
  const sharp = 1 + 1.3 * steep;
  let eta = H * profile(f, w, sharp);
  // second swell, from a few degrees to the side
  const th2 = (t + tau) / C.T2 + x * 0.009;
  eta += C.H2 * Math.min(1, d / 0.6) * Math.sin(th2 * Math.PI * 2);
  if (out) {
    out.depth = d;
    out.break = Math.min(1, Math.max(0, (ratio - 0.9) / 0.15));
    out.level = lv;
  }
  return lv + eta;
}

// ---- GLSL twin --------------------------------------------------------------------------------

const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

export const COAST_GLSL = /* glsl */ `
// uCoast: x time, y tide level, z -, w night
uniform vec4 uCoast;
const float C_DUNE0 = ${f(C.duneZ0)};
const float C_DUNE1 = ${f(C.duneZ1)};
const float C_DUNEH = ${f(C.duneH)};
const float C_S1 = ${f(C.s1)};
const float C_H1 = ${f(C.h1)};
const float C_S2 = ${f(C.s2)};
const float C_H2 = ${f(C.h2)};
const float C_T = ${f(C.T)};
const float C_H0 = ${f(C.H0)};
const float C_T2 = ${f(C.T2)};
const float C_HB2 = ${f(C.H2)};
const float C_RUNUP = ${f(C.runup)};
const float C_SQG = ${f(SQG)};

float cBay(float x) { return -9.0 * (1.0 - cos(x * 0.0105)); }
float cBase(float u) {
  if (u >= C_DUNE1) return 0.0;
  if (u >= C_DUNE0) {
    float s = sin(3.14159265 * (u - C_DUNE0) / (C_DUNE1 - C_DUNE0));
    return C_DUNEH * s * s;
  }
  float a = C_DUNE0 - u;
  float a1 = -C_H1 / C_S1;
  if (a <= a1) return -a * C_S1;
  float a2 = a1 + (C_H1 - C_H2) / C_S2;
  if (a <= a2) return C_H1 - (a - a1) * C_S2;
  return C_H2;
}
float cCusp(float x, float hb) {
  float q = (hb + 0.75) / 0.45;
  float band = exp(-q * q);
  return 0.11 * sin(x * 6.2831853 / 13.5 + 0.9 * sin(x * 0.071)) * band;
}
float cGround(vec2 p) {
  float hb = cBase(p.y - cBay(p.x));
  return hb + cCusp(p.x, hb);
}
float cDA(float lv) { return max(0.02, lv - C_H1); }
float cDB(float lv) { return max(cDA(lv) + 0.1, lv - C_H2); }
float cTravel(float d, float lv, float far) {
  float da = cDA(lv);
  float db = cDB(lv);
  if (d <= da) return 2.0 * sqrt(max(d, 0.0)) / (C_S1 * C_SQG);
  float ta = 2.0 * sqrt(da) / (C_S1 * C_SQG);
  if (d < db - 1e-3) return ta + 2.0 * (sqrt(d) - sqrt(da)) / (C_S2 * C_SQG);
  return ta + 2.0 * (sqrt(db) - sqrt(da)) / (C_S2 * C_SQG) + far / sqrt(9.81 * db);
}
float cHash1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float cNoise1(float x) {
  float i = floor(x);
  float fr = x - i;
  float u = fr * fr * (3.0 - 2.0 * fr);
  return mix(cHash1(i), cHash1(i + 1.0), u);
}
float cGain(float n, float x) {
  return (0.62 + 0.7 * cHash1(n * 1.37)) * (0.72 + 0.56 * cNoise1(x * 0.028 + n * 1.73));
}
float cWiggle(float x) { return 0.22 * sin(x * 0.021) + 0.08 * sin(x * 0.063 + 1.1); }
float cProfile(float fr, float w, float sharp) {
  float g = fr < 1.0 - w ? 0.5 + 0.5 * cos(3.14159265 * fr / (1.0 - w)) : 0.5 - 0.5 * cos(3.14159265 * (fr - (1.0 - w)) / w);
  return pow(max(g, 0.0), sharp) - 0.42 / sharp;
}
// the swell at p: returns the surface height; info = (theta, depth, breaking, crest gain)
float cSwell(vec2 p, out vec4 info) {
  float t = uCoast.x;
  float lv = uCoast.y;
  float u = p.y - cBay(p.x);
  float hb = cBase(u);
  float d = max(0.0, lv - hb);
  float farD = max(0.0, C_DUNE0 - (-C_H1 / C_S1 + (C_H1 - C_H2) / C_S2) - u);
  float tau = cTravel(min(d, cDB(lv)), lv, farD);
  float theta = (t + tau) / C_T + cWiggle(p.x);
  float n = floor(theta);
  float fr = theta - n;
  float gain = mix(cGain(n, p.x), cGain(n + 1.0, p.x), smoothstep(0.35, 0.65, fr));
  float dd = max(d, 0.05);
  float hs = C_H0 * gain * pow(cDB(lv) / dd, 0.25);
  float ratio = hs / (0.78 * dd);
  float H = min(hs, 0.78 * dd) * min(1.0, d / 0.08);
  float steep = clamp((ratio - 0.3) / 0.7, 0.0, 1.0);
  float eta = H * cProfile(fr, 0.5 - 0.36 * steep, 1.0 + 1.3 * steep);
  float th2 = (t + tau) / C_T2 + p.x * 0.009;
  eta += C_HB2 * min(1.0, d / 0.6) * sin(th2 * 6.2831853);
  info = vec4(theta, d, clamp((ratio - 0.9) / 0.15, 0.0, 1.0), gain);
  return lv + eta;
}

// ---- swash on the beach -----------------------------------------------------------
// e: height of the sand above the still water. Returns
//   x: water film over the sand (0..1), y: foam at the running edge,
//   z: gloss of freshly drained sand (fades in seconds), w: dampness
// and the edge distance (m of height, signed) in edge.
vec4 cSwash(vec2 p, float e, out float edge) {
  float t = uCoast.x;
  float base = t / C_T + cWiggle(p.x);
  float nowN = floor(base);
  float Ts = C_T * 1.05;
  vec4 res = vec4(0.0);
  edge = 1e3;
  // the last three waves (the one before dried in under half a minute;
  // its dampness is folded into the high-water damp)
  for (int k = 0; k < 3; k++) {
    float n = nowN - float(k);
    float ts = (base - n) * C_T; // time since crest n reached the waterline
    float R = C_RUNUP * cGain(n, p.x) * (0.85 + 0.3 * cNoise1(p.x * 0.11 + n * 3.1));
    float uu = ts / Ts;
    if (uu < 1.0) {
      // front: runs up (decelerating), then the backwash drains back down
      float ef = uu < 0.34 ? 1.0 - pow(1.0 - uu / 0.34, 2.0) : 1.0 - pow((uu - 0.34) / 0.66, 1.5) * 1.18;
      ef *= R;
      float dE = ef - e;
      if (abs(dE) < abs(edge)) edge = dE;
      float cover = smoothstep(-0.004, 0.012, dE);
      res.x = max(res.x, cover * smoothstep(0.0, 0.02, ts));
      // the bore's foam rides the edge on the way up, a lace of bubbles is
      // left behind as it drains
      float up = 1.0 - smoothstep(0.28, 0.42, uu);
      float band = exp(-abs(dE) / mix(0.012, 0.03, up)) * step(-0.02, dE);
      res.y = max(res.y, band * mix(0.55, 1.0, up));
    }
    // sand this wave reached, drying since the water left it
    if (e < R) {
      float back = 0.34 + 0.66 * pow(clamp((1.0 - e / R) / 1.18, 0.0, 1.0), 1.0 / 1.5);
      float age = ts - back * Ts;
      if (age > 0.0) {
        res.z = max(res.z, exp(-age / 2.6));
        res.w = max(res.w, exp(-age / 40.0));
      } else if (uu < 1.0) {
        res.z = max(res.z, 1.0);
        res.w = 1.0;
      }
    }
  }
  return res;
}
`;
