import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { WEAR_GLSL } from '../makam/materials.js';
import { PLATEAU, ROWS, HILL, rowField, rowNormal, heightAt, hillS, padAt } from './terrain.js';

// The tea hedges on our hill: one long clipped hedge along every level line of
// the row field (terrain.js), from just below the plateau edge down towards the
// valley. Each hedge is a swept profile: a level plucking table on top (the
// pickers keep it at waist height, so on the slope the uphill side is shorter),
// rounded shoulders, sides bulging a little and tucked into the ground. Along
// the row it is a chain of merged bushes: the table rises a little over each
// bush, the width and height wander, now and then a bush is young or missing,
// and every row stops for the paths and ends in a rounded cap.
//
// The leaves are a material, not geometry (MeshStandard, patched):
//  * three scales of world-space noise (bush, leaf cluster, leaf) projected
//    from above on the table and from the side on the flanks: deep glossy
//    old leaves, darker cavities between the clusters, and on the table the
//    pale yellow-green flush of new shoots (pucuk);
//  * the clusters bump the normal, the leaves are glossy (camellia leaves
//    shine), so the sun glints across the rows;
//  * thin leaves let the light through: when the sun is behind the hedge the
//    flush glows (inside the light loop, so it respects the real shadows);
//  * dew: tiny droplets on the leaves flash when they catch the sun (one random
//    facet per cell, scaled with the pixel footprint so they twinkle instead
//    of aliasing), strongest in the morning;
//  * the tops stir a little in the wind.

// the clipped hedge across the row: u across (x the hedge width), t up (x the
// hedge height). A flat plucking table, firm shoulders, steep flanks that
// tuck in at the foot.
const PROFILE0 = [
  [-0.42, 0],
  [-0.5, 0.3],
  [-0.55, 0.6],
  [-0.565, 0.79],
  [-0.52, 0.92],
  [-0.36, 0.985],
  [0, 1],
  [0.36, 0.985],
  [0.52, 0.92],
  [0.565, 0.79],
  [0.55, 0.6],
  [0.5, 0.3],
  [0.42, 0],
];
const PROFILE1 = [0, 2, 4, 6, 8, 10, 12].map((k) => PROFILE0[k]);

// smooth 3D value noise for the lumps (deterministic, no allocation)
function vhash(i, j, k) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise3(x, y, z) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const fx = x - i;
  const fy = y - j;
  const fz = z - k;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(vhash(i, j, k), vhash(i + 1, j, k), u), l(vhash(i, j + 1, k), vhash(i + 1, j + 1, k), u), v),
    l(l(vhash(i, j, k + 1), vhash(i + 1, j, k + 1), u), l(vhash(i, j + 1, k + 1), vhash(i + 1, j + 1, k + 1), u), v),
    w,
  );
}

// level line F = level as a closed loop, sampled every `step` metres
export function traceLevel(level, step) {
  const M = 2600;
  const cx = PLATEAU.cx;
  const cz = PLATEAU.cz;
  const raw = [];
  for (let i = 0; i < M; i++) {
    const a = (i / M) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let lo = 0;
    let hi = 420;
    for (let k = 0; k < 26; k++) {
      const mid = (lo + hi) / 2;
      if (rowField(cx + dx * mid, cz + dz * mid) < level) lo = mid;
      else hi = mid;
    }
    const r = (lo + hi) / 2;
    raw.push([cx + dx * r, cz + dz * r]);
  }
  // resample by arc length
  const out = [];
  let acc = 0;
  let next = 0;
  for (let i = 0; i < M; i++) {
    const a = raw[i];
    const b = raw[(i + 1) % M];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (next <= acc + L) {
      const t = L > 0 ? (next - acc) / L : 0;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      next += step;
    }
    acc += L;
  }
  return out;
}

function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}
export function pathDist(paths, x, z) {
  let d = 1e9;
  for (const p of paths) {
    for (let i = 0; i < p.pts.length - 1; i++) d = Math.min(d, segDist(x, z, ...p.pts[i], ...p.pts[i + 1]) - p.w / 2);
  }
  return d;
}

// where hedges may grow (not on the lawn behind the near touchline, not in the
// valley bottom, not on the terraces, the paths, or round the tree trunks)
export function teaAllowed(x, z, paths, keepOut) {
  if (z > 16.5 && Math.abs(x) < 39) return false;
  if (hillS(x, z) > HILL.s0 - 3) return false;
  if (padAt(x, z) > 0.02) return false;
  if (pathDist(paths, x, z) < 0.55) return false;
  for (const k of keepOut) if ((x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r) return false;
  return true;
}

// ---- geometry ----------------------------------------------------------------------------------
const SECTORS = 14;

class HedgeBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.t = [];
    this.idx = [];
  }
  get count() {
    return this.pos.length / 3;
  }
}

// rows: [{ level, lod }]; returns { meshes geometry per sector & lod, stats }
export function buildHedges({ paths = [], keepOut = [], density = 1, rows = null, seed = 5 } = {}) {
  const rng = new RNG(seed);
  const builders = new Map();
  const getB = (sector, lod) => {
    const k = sector * 2 + lod;
    if (!builders.has(k)) builders.set(k, new HedgeBuilder());
    return builders.get(k);
  };
  const list = rows || Array.from({ length: ROWS.count }, (_, k) => ({ level: ROWS.first + k * ROWS.gap, lod: k < 9 ? 0 : 1 }));
  const nrm = { x: 0, z: 0 };
  const tint = new THREE.Color();
  const spots = []; // gap centres between rows, for the pickers
  let total = 0;
  for (let r = 0; r < list.length; r++) {
    const { level, lod } = list[r];
    const step = lod === 0 ? 0.3 : 0.85;
    const prof = lod === 0 ? PROFILE0 : PROFILE1;
    const loop = traceLevel(level, step);
    const n = loop.length;
    const ok = loop.map(([x, z]) => teaAllowed(x, z, paths, keepOut));
    // random missing bushes: short gaps every few tens of metres
    const bushLen = 1.05 + rng.range(-0.08, 0.08);
    const phase = rng.range(0, 1);
    for (let i = 0; i < n; i++) {
      if (ok[i] && rng.next() < (lod === 0 ? 0.006 : 0.004) / density) {
        const len = rng.int(2, 4);
        for (let k = 0; k < len && i + k < n; k++) ok[i + k] = false;
      }
    }
    // find a start index that is a gap (or the loop is all hedge)
    let start = ok.indexOf(false);
    const closed = start < 0;
    if (closed) start = 0;
    let i = 0;
    while (i < n) {
      const i0 = (start + i) % n;
      if (!ok[i0]) {
        i++;
        continue;
      }
      // a run of hedge
      const run = [];
      while (i < n && ok[(start + i) % n]) {
        run.push(loop[(start + i) % n]);
        i++;
      }
      if (run.length < 3) continue;
      if (closed) run.push(run[0]);
      // sector by the run's middle
      const mid = run[run.length >> 1];
      const ang = Math.atan2(mid[1] - PLATEAU.cz, mid[0] - PLATEAU.cx);
      const sector = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * SECTORS) % SECTORS;
      const B = getB(sector, lod);
      const base = B.count;
      const P = prof.length;
      const m = run.length;
      let s = 0;
      for (let j = 0; j < m; j++) {
        const [x, z] = run[j];
        if (j > 0) s += Math.hypot(x - run[j - 1][0], z - run[j - 1][1]);
        rowNormal(x, z, nrm);
        const w = 0.55;
        const gC = heightAt(x, z);
        const gU = heightAt(x - nrm.x * w, z - nrm.z * w);
        const gD = heightAt(x + nrm.x * w, z + nrm.z * w);
        // bushes along the row: the table domes a little over each
        const bp = s / bushLen + phase;
        const bu = 1 - (2 * (bp - Math.floor(bp)) - 1) ** 2;
        const wander = Math.sin(s * 0.21 + r * 1.7) * 0.5 + Math.sin(s * 0.57 + r * 0.3) * 0.3 + Math.sin(s * 1.9 + r) * 0.2;
        let H = 0.86 + 0.06 * wander + 0.05 * bu;
        let W = 1.08 + 0.06 * wander + 0.05 * bu;
        // rounded ends
        const e = Math.min(j, m - 1 - j);
        if (!closed && e < 3) {
          const f = [0.5, 0.8, 0.95][e];
          H *= 0.6 + 0.4 * f;
          W *= f;
        }
        const top = gC + H;
        const bushId = Math.floor(bp);
        const hsh = Math.sin(bushId * 12.9898 + r * 78.233) * 43758.5453;
        const rnd = hsh - Math.floor(hsh);
        // vertex colour: a bush's own tint (some yellower, some bluer) and
        // ambient occlusion down the flanks
        tint.setRGB(0.92 + 0.14 * rnd, 0.95 + 0.08 * (1 - rnd), 0.9 + 0.08 * Math.sin(bushId * 3.1 + r));
        let arc = 0;
        let pu = 0;
        let py = 0;
        for (let k = 0; k < P; k++) {
          const [u0, t] = prof[k];
          const u = u0 * W;
          const g = u < 0 ? gC + (gU - gC) * (-u / w) : gC + (gD - gC) * (u / w);
          let y = t === 0 ? g - 0.12 : g + (top - g) * t;
          // lumps: the bush is many rounded clumps, pushed out along the
          // profile's outward direction (sideways on the flanks, up on the table)
          let ox = 0;
          if (t > 0) {
            const dx = u0;
            const dy = (t - 0.45) * 0.9;
            const dl = Math.hypot(dx, dy) || 1;
            const px = x + nrm.x * u;
            const pz = z + nrm.z * u;
            const lump = (vnoise3(px * 2.1, y * 2.1, pz * 2.1) - 0.5) * (lod === 0 ? 0.17 : 0.12) + (lod === 0 ? (vnoise3(px * 4.7 + 9, y * 4.7, pz * 4.7) - 0.5) * 0.07 : 0);
            const d = lump * Math.min(1, t / 0.3);
            ox = (dx / dl) * d;
            y += (dy / dl) * d;
          }
          const xx = x + nrm.x * (u + ox);
          const zz = z + nrm.z * (u + ox);
          if (k > 0) arc += Math.hypot(u + ox - pu, y - py);
          pu = u + ox;
          py = y;
          B.pos.push(xx, y, zz);
          B.nor.push(0, 1, 0);
          const ao = 0.42 + 0.58 * Math.min(1, t * 1.15);
          B.col.push(tint.r * ao, tint.g * ao, tint.b * ao);
          B.uv.push(s, arc);
          B.t.push(t);
        }
      }
      for (let j = 0; j < m - 1; j++) {
        for (let k = 0; k < P - 1; k++) {
          const a = base + j * P + k;
          const b = a + P;
          B.idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      // end caps: close the tube with a fan at each end
      if (!closed) {
        for (const [j, dir] of [[0, -1], [m - 1, 1]]) {
          const [x, z] = run[j];
          const [x2, z2] = run[j + (dir < 0 ? 1 : -1)];
          const tx = (x - x2) / step;
          const tz = (z - z2) / step;
          const g = heightAt(x, z);
          const c = B.count;
          B.pos.push(x + tx * 0.18, g + 0.4, z + tz * 0.18);
          B.nor.push(0, 1, 0);
          B.col.push(0.7, 0.72, 0.68);
          B.uv.push(j === 0 ? 0 : s, 1.2);
          B.t.push(0.5);
          const ring = base + j * P;
          for (let k = 0; k < P - 1; k++) {
            if (dir < 0) B.idx.push(c, ring + k + 1, ring + k);
            else B.idx.push(c, ring + k, ring + k + 1);
          }
        }
      }
      total += m;
      // picking spots in the gap below this row (for the pickers)
      if (lod === 0 || r < 16) {
        for (let j = 4; j < m - 4; j += 9) spots.push({ x: run[j][0], z: run[j][1], row: r });
      }
    }
  }
  const geos = [];
  for (const [key, B] of builders) {
    if (!B.idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
    g.setAttribute('teaT', new THREE.Float32BufferAttribute(B.t, 1));
    g.setIndex(B.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    geos.push({ geo: g, lod: key % 2 });
  }
  return { geos, spots, samples: total };
}

// ---- material ----------------------------------------------------------------------------------
const VERT_PARS = /* glsl */ `
uniform float uTime;
uniform vec4 uWind;
attribute float teaT;
varying vec3 vTeaW;
varying vec3 vTeaN;
varying vec2 vTeaUv;
varying float vTeaT;
`;
const VERT_BEGIN = /* glsl */ `
#include <begin_vertex>
  vTeaT = teaT;
  vTeaUv = uv;
  {
    // the table stirs: a slow push with the wind and a little shiver
    vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
    float k = teaT * teaT;
    float gust = sin(uTime * 0.9 + wp.x * 0.13 + wp.z * 0.11) * 0.5 + 0.5;
    float sh = sin(uTime * 3.7 + wp.x * 1.9 + wp.z * 2.3);
    transformed.xz += uWind.xy * k * uWind.z * (0.018 * gust + 0.006 * sh);
    vTeaW = wp;
  }
`;
const VERT_NORMAL = /* glsl */ `
#include <defaultnormal_vertex>
  vTeaN = normalize(mat3(modelMatrix) * objectNormal);
`;

const FRAG_PARS = /* glsl */ `
uniform sampler2D uNoise;
uniform float uDew;
uniform float uTeaNight;
varying vec3 vTeaW;
varying vec3 vTeaN;
varying vec2 vTeaUv;
varying float vTeaT;
float teaThin;
float teaGlint;
vec3 teaGlintN;
float teaGloss;
vec3 teaHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// overlapping round clumps over the hedge's own surface (along the row, round
// the profile): every cell holds a dome of random radius, the highest dome
// wins, so the outlines are arcs, not polygons. x = height of the dome here
// (0 at its rim, 1 at its top), y = that clump's random value
vec2 teaClumps(vec2 x, float seed) {
  vec2 n = floor(x);
  vec2 f = x - n;
  float best = -1.0;
  float id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec3 h = teaHash3(vec3(n + g, seed));
      vec2 o = g + 0.1 + 0.8 * h.xy - f;
      float r = 0.62 + 0.4 * h.z;
      float d = 1.0 - dot(o, o) / (r * r);
      if (d > best) { best = d; id = h.z; }
    }
  }
  return vec2(clamp(best, 0.0, 1.0), fract(id * 7.31));
}
${WEAR_GLSL}
`;

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
  float teaH = 0.0;
  {
    vec3 p = vTeaW;
    vec3 nW = normalize(vTeaN);
    float up = smoothstep(0.45, 0.92, nW.y);
    vec2 q = vTeaUv;
    float px = max(length(fwidth(p)), 1e-4);
    // the clumps read down to ~2 px, the single leaves to ~2 px of their own
    float nearC = 1.0 - smoothstep(0.035, 0.09, px);
    float nearL = 1.0 - smoothstep(0.012, 0.03, px);
    vec4 a = texture2D(uNoise, vec2(q.x * 0.21, q.y * 0.3 + p.y * 0.05));
    vec4 b = texture2D(uNoise, q * vec2(0.9, 1.1) + 0.3);
    // clumps of leaves, ~25 cm, and the leaves on them
    vec2 cl = nearC > 0.0 ? teaClumps(q * vec2(4.0, 3.7), 3.0) : vec2(0.55, 0.5);
    vec2 lf = nearL > 0.0 ? teaClumps(q * vec2(14.0, 12.0) + cl.y * 7.0, 9.0) : vec2(0.55, 0.5);
    float dome = mix(0.55, pow(cl.x, 0.7), nearC);
    float leafD = mix(0.55, pow(lf.x, 0.7), nearL);
    // colour: deep old leaves, a bush's own tint, the clump tops a little lighter
    vec3 deep = vec3(0.046, 0.1, 0.034);
    vec3 mid = vec3(0.1, 0.198, 0.056);
    // one bush (~1 m along the row) differs a little from the next
    // (the bush's random tint rides in the vertex colour: read it back from r/g)
    float bushR = clamp((vColor.r / max(vColor.g, 1e-3) - 0.893) / 0.223, 0.0, 1.0);
    float tone = a.r * 0.25 + b.g * 0.15 + bushR * 0.2 + (cl.y - 0.5) * 0.12 * nearC + dome * 0.3;
    vec3 col = mix(deep, mid, smoothstep(0.15, 0.95, tone));
    col *= mix(1.0, mix(0.86, 1.1, lf.y) * mix(0.8, 1.0, leafD), nearL * 0.7);
    // the flush on the table: pale yellow-green new shoots on the clump tops,
    // more of it in patches
    float flushN = bushR * 0.55 + b.b * 0.2 + (dome - 0.55) * 0.4 + (lf.y - 0.5) * 0.15 * nearL;
    float flush = up * smoothstep(0.3, 0.8, flushN) * smoothstep(0.8, 0.96, vTeaT);
    col = mix(col, vec3(0.29, 0.43, 0.1) * mix(0.92, 1.08, lf.y), flush * 0.7);
    // a few bronze young leaves
    col = mix(col, vec3(0.25, 0.17, 0.06), up * step(0.95, lf.y) * step(0.3, lf.x) * nearL * 0.4 * (1.0 - flush));
    // shade deep between the clumps
    // (broken up by the leaves, so the creases do not draw a cobblestone net)
    float cavity = (1.0 - smoothstep(0.0, 0.45, dome)) * mix(0.35, 1.0, lf.y) * mix(0.6, 1.0, nearL) * mix(0.25, 1.0, smoothstep(0.3, 0.7, b.r));
    col *= mix(1.0, 0.6, cavity);
    diffuseColor.rgb = col * diffuseColor.rgb;
    teaH = (dome * 0.04 * nearC + leafD * 0.009 * nearL);
    teaThin = (0.4 + 0.6 * flush) * (1.0 - cavity * 0.6);
    teaGloss = mix(0.68, 0.58, up) + cavity * 0.15 - flush * 0.05 - nearL * smoothstep(0.3, 0.9, lf.x) * 0.1;
    // dew: a droplet on one leaf in fifty, only where single leaves read
    vec3 h = teaHash3(floor(vec3(q * vec2(15.0, 13.0), 1.0)) + cl.y * 13.0);
    float drop = step(1.0 - 0.022 * uDew, h.x) * (1.0 - cavity) * nearL;
    vec3 gn = normalize(nW + (h - 0.5) * vec3(1.4, 0.8, 1.4));
    teaGlintN = normalize((viewMatrix * vec4(gn, 0.0)).xyz);
    teaGlint = drop * uDew * (0.5 + 0.5 * h.y) * mix(1.0, 0.35, uTeaNight) * smoothstep(0.4, 0.8, lf.x);
  }
`;

const FRAG_LIGHT = /* glsl */ `
#include <lights_physical_pars_fragment>
void RE_Direct_Tea(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  // light through the leaves when the sun is behind them
  float back = pow(clamp(dot(-geometryViewDir, directLight.direction), 0.0, 1.0), 3.0);
  float wrap = clamp(0.6 - dot(geometryNormal, directLight.direction) * 0.4, 0.0, 1.0);
  reflectedLight.directDiffuse += directLight.color * material.diffuseColor * teaThin * (back * 1.4 + 0.06) * wrap;
  // dew droplets catching the light
  vec3 hv = normalize(directLight.direction + geometryViewDir);
  float g = pow(clamp(dot(teaGlintN, hv), 0.0, 1.0), 300.0);
  reflectedLight.directSpecular += directLight.color * g * teaGlint * 5.0;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Tea
`;

export function createTeaMaterial(shared, { key = 'tea' } = {}) {
  const uniforms = {
    uTime: shared.uTime,
    uWind: shared.uWind,
    uNoise: shared.uNoise,
    uDew: { value: 1 },
    uTeaNight: { value: 0 },
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', VERT_BEGIN)
      .replace('#include <defaultnormal_vertex>', VERT_NORMAL);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = teaGloss;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = wBump(-vViewPosition, normal, teaH, faceDirection);')
      .replace('#include <lights_physical_pars_fragment>', FRAG_LIGHT);
  };
  mat.customProgramCacheKey = () => `teh-${key}-v7`;
  return { material: mat, uniforms };
}

export function createHedges(shared, opts) {
  const { geos, spots, samples } = buildHedges(opts);
  const { material, uniforms } = createTeaMaterial(shared);
  const group = new THREE.Group();
  group.name = 'tea';
  for (const { geo, lod } of geos) {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = lod ? 'tea-far' : 'tea-near';
    group.add(m);
  }
  return {
    group,
    spots,
    samples,
    uniforms,
    dispose() {
      for (const { geo } of geos) geo.dispose();
      material.dispose();
    },
  };
}
