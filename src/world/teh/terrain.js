import * as THREE from 'three';

// Shape of the tea estate. The pitch sits on a flat plateau on top of a hill
// (y = 0). Around it the ground rolls down in long slopes into a valley that
// rings the hill, then climbs again: a steep hillside facing the pitch across
// the valley, lower hills at both ends, and a rise behind the near touchline.
//
// Two coordinates drive everything:
//  * F, the "row field": distance from the plateau's (rounded) edge, with a
//    slow warp that grows with distance so the contours never become a plain
//    rounded rectangle. The tea rows on our hill are its level lines, and the
//    slope only depends on it, so the rows follow the contours like a real
//    estate's.
//  * s, the contour coordinate of the hillside across the valley (it grows
//    away from the camera); its rows are drawn by the ground shader.
// Both exist in JS (geometry, placement) and GLSL (TERRAIN_GLSL, same numbers).

export const PLATEAU = { cx: 0, cz: 1.5, hx: 33.5, hz: 21.5, r: 11 };
export const VALLEY = { A: 14, L: 30 };
export const HILL = { s0: 68, span: 125, H: 62 };
export const ROWS = { first: 2.6, gap: 1.55, count: 30 };
export const HILL_ROWS = { s0: HILL.s0 + 7, gap: 1.6 };

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const sm01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function sdPlateau(x, z) {
  const P = PLATEAU;
  const qx = Math.abs(x - P.cx) - (P.hx - P.r);
  const qz = Math.abs(z - P.cz) - (P.hz - P.r);
  const ox = Math.max(qx, 0);
  const oz = Math.max(qz, 0);
  return Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0) - P.r;
}

// distance from the plateau edge (negative on it), warped away from it
export function rowField(x, z) {
  const f0 = sdPlateau(x, z);
  if (f0 <= 0) return f0;
  const k = sm01(f0 / 30);
  const wx = k * (2.4 * Math.sin(z * 0.045 + 1.3) + 1.1 * Math.sin(z * 0.11 + x * 0.03 + 0.4));
  const wz = k * (2.8 * Math.sin(x * 0.038 + 0.7) + 1.2 * Math.sin(x * 0.093 - z * 0.04 + 2.1));
  return sdPlateau(x + wx, z + wz);
}

// contour coordinate of the hillside across the valley
export function hillS(x, z) {
  return -(z + 6 * Math.sin(x * 0.011 + 0.5) + 3 * Math.sin(x * 0.027 + 2.0) + 1.5 * Math.sin(x * 0.061 + 1.1));
}

// flattened terraces (the factory yard, the houses' footings)
export const PADS = [];
export function addPad(p) {
  PADS.push({ rot: 0, soft: 3, ...p, c: Math.cos(p.rot || 0), s: Math.sin(p.rot || 0) });
}
function padMask(p, x, z) {
  const dx = x - p.x;
  const dz = z - p.z;
  const lx = Math.abs(dx * p.c - dz * p.s) - p.hx;
  const lz = Math.abs(dx * p.s + dz * p.c) - p.hz;
  const d = Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) + Math.min(Math.max(lx, lz), 0);
  return 1 - smooth(0, p.soft, d);
}

export function naturalHeight(x, z) {
  const F = rowField(x, z);
  let h = 0;
  if (F > 0) {
    const A = VALLEY.A * (1 - 0.55 * smooth(4, 32, z));
    const t = F / VALLEY.L;
    h = (-A * t * t) / (1 + t * t);
    // gentle swells away from the plateau
    h += smooth(12, 40, F) * (0.8 * Math.sin(x * 0.07 + z * 0.05) + 0.6 * Math.sin(x * 0.13 - z * 0.11 + 1.7));
  }
  const s = hillS(x, z);
  h += HILL.H * sm01((s - HILL.s0) / HILL.span) + Math.max(0, s - HILL.s0 - HILL.span) * 0.14;
  const ax = Math.abs(x);
  h += 36 * sm01((ax - 135) / 170) + Math.max(0, ax - 305) * 0.12;
  h += 24 * sm01((z - 72) / 130);
  return h;
}

export function heightAt(x, z) {
  let h = naturalHeight(x, z);
  for (const p of PADS) {
    const m = padMask(p, x, z);
    if (m > 0) h += (p.y - h) * m;
  }
  return h;
}

export function padAt(x, z) {
  let m = 0;
  for (const p of PADS) m = Math.max(m, padMask(p, x, z));
  return m;
}

// downhill direction of the row field (unit, xz)
export function rowNormal(x, z, out = { x: 0, z: 0 }) {
  const e = 0.25;
  const gx = rowField(x + e, z) - rowField(x - e, z);
  const gz = rowField(x, z + e) - rowField(x, z - e);
  const l = Math.hypot(gx, gz) || 1;
  out.x = gx / l;
  out.z = gz / l;
  return out;
}

export function groundNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.3;
  return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}

// ---- GLSL twin --------------------------------------------------------------------------------
const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
export const TERRAIN_GLSL = /* glsl */ `
float tehPlateau(vec2 p) {
  vec2 q = abs(p - vec2(${f(PLATEAU.cx)}, ${f(PLATEAU.cz)})) - vec2(${f(PLATEAU.hx - PLATEAU.r)}, ${f(PLATEAU.hz - PLATEAU.r)});
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${f(PLATEAU.r)};
}
float tehRowField(vec2 p) {
  float f0 = tehPlateau(p);
  if (f0 <= 0.0) return f0;
  float k = smoothstep(0.0, 1.0, f0 / 30.0);
  vec2 w = k * vec2(
    2.4 * sin(p.y * 0.045 + 1.3) + 1.1 * sin(p.y * 0.11 + p.x * 0.03 + 0.4),
    2.8 * sin(p.x * 0.038 + 0.7) + 1.2 * sin(p.x * 0.093 - p.y * 0.04 + 2.1));
  return tehPlateau(p + w);
}
float tehHillS(vec2 p) {
  return -(p.y + 6.0 * sin(p.x * 0.011 + 0.5) + 3.0 * sin(p.x * 0.027 + 2.0) + 1.5 * sin(p.x * 0.061 + 1.1));
}
// d s / d xz (for the row normals of the far hillside)
vec2 tehHillGrad(vec2 p) {
  return -vec2(6.0 * 0.011 * cos(p.x * 0.011 + 0.5) + 3.0 * 0.027 * cos(p.x * 0.027 + 2.0) + 1.5 * 0.061 * cos(p.x * 0.061 + 1.1), 1.0);
}
`;

// heights baked for the fog (it needs the height of the ground under any
// point of the air): half floats, ~2.5 m per texel
export function bakeHeightTexture(rect = { x0: -420, z0: -440, x1: 420, z1: 240 }, res = 2.5) {
  const W = Math.round((rect.x1 - rect.x0) / res);
  const H = Math.round((rect.z1 - rect.z0) / res);
  const data = new Uint16Array(W * H);
  for (let j = 0; j < H; j++) {
    const z = rect.z0 + (j + 0.5) * res;
    for (let i = 0; i < W; i++) {
      data[j * W + i] = THREE.DataUtils.toHalfFloat(heightAt(rect.x0 + (i + 0.5) * res, z));
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return { texture: tex, rect: new THREE.Vector4(rect.x0, rect.z0, 1 / (rect.x1 - rect.x0), 1 / (rect.z1 - rect.z0)) };
}
