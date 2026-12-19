import * as THREE from 'three';
import { mulberry32 } from './random.js';

// Tileable fBm value noise, baked into an RGBA texture (4 independent fields).
// Sampled by the ground and grass shaders at several scales — much cheaper
// than evaluating noise per vertex/fragment.
const DEFAULT_OCTAVES = [
  { cells: 4, amp: 1.0 },
  { cells: 8, amp: 0.55 },
  { cells: 16, amp: 0.3 },
  { cells: 32, amp: 0.16 },
  { cells: 64, amp: 0.08 },
];

// returns size*size values in 0..1; octaves: [{ cells, amp }] (cells divide size)
export function tileableFbm(size, seed, octaves = DEFAULT_OCTAVES) {
  const rand = mulberry32(seed);
  const out = new Float32Array(size * size);
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  for (const { cells, amp } of octaves) {
    const lattice = new Float32Array(cells * cells);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rand();
    for (let y = 0; y < size; y++) {
      const v = (y / size) * cells;
      const y0 = Math.floor(v);
      const fy = fade(v - y0);
      const r0 = (y0 % cells) * cells;
      const r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const u = (x / size) * cells;
        const x0 = Math.floor(u);
        const fx = fade(u - x0);
        const c0 = x0 % cells;
        const c1 = (x0 + 1) % cells;
        const a = lattice[r0 + c0] + (lattice[r0 + c1] - lattice[r0 + c0]) * fx;
        const b = lattice[r1 + c0] + (lattice[r1 + c1] - lattice[r1 + c0]) * fx;
        out[y * size + x] += (a + (b - a) * fy) * amp;
      }
    }
  }
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < out.length; i++) {
    mn = Math.min(mn, out[i]);
    mx = Math.max(mx, out[i]);
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mn) / (mx - mn);
  return out;
}

export function createNoiseTexture(size = 256) {
  const channels = [11, 23, 37, 51].map((s) => tileableFbm(size, s));
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(channels[c][i] * 255);
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// Cheap CPU value noise for placement decisions (not tileable).
export function makeValueNoise2D(seed = 7) {
  const rand = mulberry32(seed);
  const perm = new Float32Array(512);
  for (let i = 0; i < 512; i++) perm[i] = rand();
  const h = (x, y) => perm[(((x * 73856093) ^ (y * 19349663)) >>> 0) & 511];
  const s = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = s(x - x0);
    const fy = s(y - y0);
    const a = h(x0, y0) + (h(x0 + 1, y0) - h(x0, y0)) * fx;
    const b = h(x0, y0 + 1) + (h(x0 + 1, y0 + 1) - h(x0, y0 + 1)) * fx;
    return a + (b - a) * fy;
  };
  return (x, y) => noise(x, y) * 0.6 + noise(x * 2.3 + 17, y * 2.3 + 5) * 0.4;
}
