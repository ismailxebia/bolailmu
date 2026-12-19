import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { V3, X, Y, Z, setFrame } from './kit.js';
import { addTube, addMesh } from './plants.js';
import { RICE_TPM } from './rice.js';

// Rice paddies (sawah) east of the field: flooded plots separated by grassy
// dikes (pematang), rice at different stages (just planted, young, lush,
// heading, golden), a hut on stilts (saung), a scarecrow and a few egrets.
//
// Layout: long main dikes run east-west; the cross dikes of each row are
// offset from the next row's, like brickwork, and every dike wobbles a
// little. The same dike shape drives the mesh, the grass growing on it and
// where the rice stops (see bakeRiceMask).

// growth stages: blade height (m), colour stage (see RICE_GLSL)
export const STAGES = {
  flooded: null,
  seedling: { H: 0.22, col: 0.06 },
  young: { H: 0.42, col: 0.24 },
  lush: { H: 0.68, col: 0.5 },
  heading: { H: 0.84, col: 0.7 },
  ripe: { H: 0.8, col: 0.95 },
  seedbed: { H: 0.17, col: 0.02, bed: true },
};
const STAGE_WEIGHTS = [
  ['flooded', 0.07],
  ['seedling', 0.13],
  ['young', 0.2],
  ['lush', 0.28],
  ['heading', 0.14],
  ['ripe', 0.18],
];

export const DIKE = {
  path: { wt: 0.45, wb: 0.74, h: 0.26, wob: 0.5 },
  main: { wt: 0.2, wb: 0.42, h: 0.24, wob: 1 },
  cross: { wt: 0.14, wb: 0.32, h: 0.2, wob: 1 },
};

function makeDike(kind, axis, c, a0, a1, seed, o = {}) {
  return { kind, axis, c, a0, a1, seed, ...DIKE[kind], ...o };
}

const smooth01 = (t) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

// centre line, width and height scale of a dike at s (its own axis)
const _da = { c: 0, ws: 1, hs: 1 };
export function dikeAt(d, s, out = _da) {
  out.c = d.c + d.wob * (0.05 * Math.sin(s * 0.31 + d.seed) + 0.03 * Math.sin(s * 0.83 + d.seed * 1.7));
  out.ws = 1 + 0.12 * Math.sin(s * 0.47 + d.seed) * Math.sin(s * 0.13 + d.seed * 2.1);
  let hs = 1 + 0.08 * Math.sin(s * 0.61 + d.seed * 3.3);
  if (d.capA) hs *= smooth01((s - d.a0) / (d.cap ?? 0.7));
  if (d.capB) hs *= smooth01((d.a1 - s) / (d.cap ?? 0.7));
  out.hs = hs;
  return out;
}

// cross-section: rounded crown, steeper upper bank, gentle wet foot
function profile(d, u) {
  const k = d.wt + 0.4 * (d.wb - d.wt);
  if (u <= d.wt) return d.h * (1 - 0.07 * (u / d.wt) ** 2);
  if (u <= k) return d.h * (0.93 - (0.31 * (u - d.wt)) / (k - d.wt));
  const f = (u - k) / (d.wb - k);
  return d.h * 0.62 * (1 - f) - 0.03 * f;
}
const sectionU = (d) => {
  const k = d.wt + 0.4 * (d.wb - d.wt);
  return [-d.wb, -k, -d.wt, -d.wt * 0.5, 0, d.wt * 0.5, d.wt, k, d.wb];
};

// height of the dike at (x, z) and how far outside its foot the point is
// (m < 0: on the dike)
const _pr = { y: -1, m: 99, u: 99 };
function probe(d, x, z) {
  const s = d.axis === 'x' ? x : z;
  _pr.y = -1;
  _pr.m = 99;
  _pr.u = 99;
  if (s < d.a0 - 0.05 || s > d.a1 + 0.05) return _pr;
  const q = d.axis === 'x' ? z : x;
  const { c, ws, hs } = dikeAt(d, s);
  const u = Math.abs(q - c) / ws;
  _pr.u = u;
  _pr.m = (u - d.wb) * ws;
  if (_pr.m < 0) _pr.y = profile(d, u) * hs;
  return _pr;
}

export function layoutSawah({ x0 = 27.2, x1 = 150, z0 = -14.2, z1 = 46, seed = 61 } = {}) {
  const rng = new RNG(seed);
  // main dikes (rows)
  const zs = [z0];
  for (let z = z0; z < z1 - 4; ) {
    z += rng.range(6, 9.5);
    zs.push(Math.min(z, z1));
  }
  if (zs[zs.length - 1] < z1) zs.push(z1);
  if (zs[zs.length - 1] - zs[zs.length - 2] < 3.5) zs.splice(zs.length - 2, 1);
  const pick = () => {
    let r = rng.next();
    for (const [k, w] of STAGE_WEIGHTS) {
      if ((r -= w) < 0) return k;
    }
    return 'lush';
  };
  const path = makeDike('path', 'z', x0, z0 - 0.6, z1 + 0.6, rng.range(0, 50), { capA: true, capB: true });
  const mains = zs.map((z, j) => makeDike('main', 'x', z, x0, x1, rng.range(0, 50), { capB: true }));
  const rows = [];
  const crosses = [];
  const plots = [];
  for (let j = 0; j < zs.length - 1; j++) {
    const za = zs[j];
    const zb = zs[j + 1];
    const xs = [x0];
    let x = x0 + rng.range(2.5, 7);
    while (x < x1 - 4) {
      xs.push(x);
      x += rng.range(5.5, 11);
    }
    xs.push(x1);
    const row = { j, za, zb, xs, crosses: [], plots: [] };
    for (let k = 1; k < xs.length - 1; k++) {
      const d = makeDike('cross', 'z', xs[k], za, zb, rng.range(0, 50));
      row.crosses.push(d);
      crosses.push(d);
    }
    let prev = null;
    for (let k = 0; k < xs.length - 1; k++) {
      // neighbours were often planted the same week
      const stage = prev && rng.chance(0.5) ? prev : pick();
      prev = stage;
      const left = k === 0 ? path : row.crosses[k - 1];
      const right = k === xs.length - 2 ? null : row.crosses[k];
      const p = {
        row: j,
        col: k,
        x0: xs[k],
        x1: xs[k + 1],
        z0: za,
        z1: zb,
        // water: from just inside the dike crowns
        wx0: xs[k] + left.wt,
        wx1: right ? xs[k + 1] - right.wt : xs[k + 1],
        wz0: za + mains[j].wt,
        wz1: zb - mains[j + 1].wt,
        stage,
        H: STAGES[stage] ? STAGES[stage].H * rng.range(0.9, 1.08) : 0,
        col: STAGES[stage] ? Math.min(1, Math.max(0, STAGES[stage].col + rng.range(-0.04, 0.04))) : 0,
        bed: false,
      };
      row.plots.push(p);
      plots.push(p);
    }
    rows.push(row);
  }
  return { x0, x1, z0, z1, zs, rows, plots, path, mains, crosses, pads: [], dikes: [path, ...mains, ...crosses] };
}

// helpers to place things on the layout
export function rowAt(S, z) {
  for (const r of S.rows) if (z >= r.za && z < r.zb) return r;
  return null;
}
export function plotAt(S, x, z) {
  const r = rowAt(S, z);
  if (!r) return null;
  return r.plots.find((p) => x >= p.x0 && x < p.x1) || null;
}
export function setPlot(p, stage) {
  p.stage = stage;
  p.H = STAGES[stage] ? STAGES[stage].H : 0;
  p.col = STAGES[stage] ? STAGES[stage].col : 0;
  p.bed = !!(STAGES[stage] && STAGES[stage].bed);
}
// a raised, grassy pad in a plot corner (for the saung): returns its centre
export function addPad(S, p, { w = 3.4, d = 3.2 } = {}) {
  const cx = p.x0 + w / 2;
  const cz = p.z0 + d / 2;
  const pad = makeDike('main', 'x', cz, p.x0, p.x0 + w, 7, { wt: d / 2 - 0.25, wb: d / 2 + 0.05, h: 0.26, wob: 0.4, capB: true, cap: 0.5 });
  pad.kind = 'pad';
  S.pads.push(pad);
  S.dikes.push(pad);
  return { x: cx, z: cz };
}

// ---- dike mesh -------------------------------------------------------------------------------

export function createDikeMesh(S, mudTex) {
  const pos = [];
  const col = [];
  const uv = [];
  const idx = [];
  const top = new THREE.Color('#7c9444');
  const side = new THREE.Color('#68713f');
  const wet = new THREE.Color('#544a36');
  const bare = new THREE.Color('#9a8460');
  const c = new THREE.Color();
  for (const d of S.dikes) {
    const us = sectionU(d);
    const n = us.length;
    const L = d.a1 - d.a0;
    const steps = Math.max(2, Math.ceil(L / 0.35));
    let prev = -1;
    for (let i = 0; i <= steps; i++) {
      const s = d.a0 + (L * i) / steps;
      const { c: cl, ws, hs } = dikeAt(d, s);
      const row = pos.length / 3;
      for (const u of us) {
        const q = cl + u * ws;
        const y = profile(d, Math.abs(u)) * hs;
        const x = d.axis === 'x' ? s : q;
        const z = d.axis === 'x' ? q : s;
        pos.push(x, y, z);
        uv.push(x * 0.55, z * 0.55);
        const fr = y / (d.h * Math.max(hs, 0.2));
        if (fr > 0.8) c.copy(top);
        else if (fr > 0.35) c.copy(side).lerp(top, (fr - 0.35) / 0.45);
        else c.copy(wet).lerp(side, Math.max(0, fr) / 0.35);
        // trodden footpath along the wide dike
        if (d.kind === 'path' && Math.abs(u) < 0.26) c.lerp(bare, 0.8);
        const nz = 0.5 + 0.5 * Math.sin(x * 1.7 + z * 2.3) * Math.sin(x * 0.37 - z * 0.91);
        c.multiplyScalar(0.84 + 0.28 * nz);
        col.push(c.r, c.g, c.b);
      }
      if (prev >= 0) {
        for (let k = 0; k < n - 1; k++) {
          if (d.axis === 'x') idx.push(prev + k, prev + k + 1, row + k + 1, prev + k, row + k + 1, row + k);
          else idx.push(prev + k, row + k, row + k + 1, prev + k, row + k + 1, prev + k + 1);
        }
      }
      prev = row;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: mudTex, vertexColors: true }));
  mesh.name = 'dikes';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

// ---- rice / dike-grass mask --------------------------------------------------------------------

export function bakeRiceMask(S, { keepOut = [] } = {}) {
  const tpm = RICE_TPM;
  const x0 = Math.floor(S.x0 - 1.5);
  const z0 = Math.floor(S.z0 - 1.5);
  const x1 = Math.ceil(S.x1 + 0.5);
  const z1 = Math.ceil(S.z1 + 1.5);
  const w = (x1 - x0) * tpm;
  const h = (z1 - z0) * tpm;
  const data = new Uint8Array(w * h * 4);
  const zs = S.zs;
  const nearMains = (z) => {
    let best = 0;
    for (let j = 1; j < zs.length; j++) if (Math.abs(zs[j] - z) < Math.abs(zs[best] - z)) best = j;
    const out = [S.mains[best]];
    if (best > 0) out.push(S.mains[best - 1]);
    if (best < zs.length - 1) out.push(S.mains[best + 1]);
    return out;
  };
  for (let j = 0; j < h; j++) {
    const z = z0 + (j + 0.5) / tpm;
    const mains = nearMains(z);
    const row = rowAt(S, z);
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + 0.5) / tpm;
      let gy = -1;
      let margin = 99;
      let onPath = 99;
      const test = (d) => {
        const r = probe(d, x, z);
        if (r.y > gy) gy = r.y;
        if (r.m < margin) margin = r.m;
        if (d.kind === 'path' && r.m < 0) onPath = r.u;
      };
      test(S.path);
      for (const d of mains) test(d);
      for (const d of S.pads) test(d);
      if (row) {
        // the two nearest cross dikes
        let a = null;
        let b = null;
        for (const d of row.crosses) {
          const dx = Math.abs(d.c - x);
          if (!a || dx < Math.abs(a.c - x)) {
            b = a;
            a = d;
          } else if (!b || dx < Math.abs(b.c - x)) b = d;
        }
        if (a) test(a);
        if (b) test(b);
      }
      const o = (j * w + i) * 4;
      if (gy > -0.5) {
        // grass on the dike; short and sparse on the trodden path
        const nz = 0.5 + 0.5 * Math.sin(x * 0.9 + z * 1.3) * Math.sin(x * 0.23 - z * 0.71);
        let gh = 0.17 + 0.16 * nz;
        if (onPath < 0.3) gh *= 0.25 + onPath;
        data[o] = Math.round(Math.min(1, gh) * 255);
        data[o + 1] = 0;
        data[o + 2] = 255;
        data[o + 3] = Math.round(Math.min(1, Math.max(0, gy) / 0.4) * 255);
        continue;
      }
      if (!row || x < S.x0 || x > S.x1 || margin < 0.02) continue;
      if (keepOut.some((r) => x > r[0] && x < r[2] && z > r[1] && z < r[3])) continue;
      const p = row.plots.find((pp) => x >= pp.x0 && x < pp.x1);
      if (!p || !p.H) continue;
      data[o] = Math.round(Math.min(1, p.H) * 255);
      data[o + 1] = Math.round(p.col * 255);
      data[o + 2] = p.bed ? 128 : 0;
      data[o + 3] = 0;
    }
  }
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, data, w, h, rect: new THREE.Vector4(x0, z0, tpm, 0) };
}

// ---- saung (hut on stilts) ---------------------------------------------------------------

export function buildSaung(P, BB, { x, z, rot = 0 }) {
  const M = setFrame(P, x, z, rot);
  const w = 2.4;
  const d = 2.2;
  const fy = 0.95;
  const wp = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyMatrix4(M);
  const col = (k) => (t, c) => c.set('#ab9a63').multiplyScalar(0.9 + (k % 3) * 0.06);
  [[-w / 2, 0], [w / 2, 0], [-w / 2, -d], [w / 2, -d]].forEach(([lx, lz], k) => {
    addTube(BB, [wp(lx, -0.1, lz), wp(lx, 2.55, lz)], { radius: () => 0.06, color: col(k), seg: 6, vRepeat: 0.42, vOffset: k * 0.3 });
  });
  for (let k = 0; k < 18; k++) {
    const lz = -0.06 - k * 0.12;
    addTube(BB, [wp(-w / 2 - 0.05, fy, lz), wp(w / 2 + 0.05, fy, lz)], { radius: () => 0.042, color: col(k), seg: 5, vRepeat: 0.42, vOffset: k * 0.23 });
  }
  for (const lz of [0, -d]) addTube(BB, [wp(-w / 2, fy - 0.08, lz), wp(w / 2, fy - 0.08, lz)], { radius: () => 0.05, color: col(1), seg: 5, vRepeat: 0.42 });
  // ladder
  for (const lx of [-0.25, 0.25]) addTube(BB, [wp(lx, 0, 0.75), wp(lx, fy, 0.05)], { radius: () => 0.035, color: col(2), seg: 5, vRepeat: 0.42 });
  for (let k = 1; k < 4; k++) {
    const t = k / 4;
    addTube(BB, [wp(-0.25, fy * t, 0.75 - 0.7 * t), wp(0.25, fy * t, 0.75 - 0.7 * t)], { radius: () => 0.025, color: col(k), seg: 4, vRepeat: 0.42 });
  }
  // thatched gable roof
  const y1 = 2.45;
  const tp = Math.tan(38 * (Math.PI / 180));
  const yr = y1 + (d / 2) * tp;
  const o = 0.5;
  const ye = y1 - o * tp;
  const zc = -d / 2;
  const xa = -w / 2 - 0.45;
  const xb = w / 2 + 0.45;
  P.poly('thatch', [V3(xa, ye, o), V3(xb, ye, o), V3(xb, yr, zc), V3(xa, yr, zc)], '#ffffff', X, V3(0, -tp, 1).normalize().negate(), [1.2, 1.2]);
  P.poly('thatch', [V3(xb, ye, -d - o), V3(xa, ye, -d - o), V3(xa, yr, zc), V3(xb, yr, zc)], '#ffffff', X, V3(0, -tp, -1).normalize().negate(), [1.2, 1.2]);
  P.rod('thatch', V3(xa, yr + 0.03, zc), V3(xb, yr + 0.03, zc), 0.1, '#c9b48a', 4);
  // a mat and a kettle on the floor
  P.box('plain', -0.7, 0.5, fy + 0.04, fy + 0.055, -1.5, -0.5, '#c9a86a');
  P.cyl('plain', 0.09, 0.11, 0.16, 8, 0.75, fy + 0.13, -1.6, '#5c6b70');
  P.matrix = null;
}

// ---- scarecrow (orang-orangan sawah) ---------------------------------------------------------

export function buildScarecrow(P, BB, S, { x, z, rot = 0 }) {
  const M = setFrame(P, x, z, rot);
  const wp = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyMatrix4(M);
  addTube(BB, [wp(0, -0.2, 0), wp(0, 1.95, 0)], { radius: () => 0.04, color: (t, c) => c.set('#a89a62'), seg: 5, vRepeat: 0.42 });
  addTube(BB, [wp(-0.75, 1.45, 0), wp(0.75, 1.45, 0)], { radius: () => 0.03, color: (t, c) => c.set('#a89a62'), seg: 5, vRepeat: 0.42 });
  // shirt + sleeves, trousers
  P.box('plain', -0.24, 0.24, 0.95, 1.55, -0.12, 0.12, '#b8473c');
  P.box('plain', -0.68, -0.24, 1.38, 1.53, -0.09, 0.09, '#a8423a');
  P.box('plain', 0.24, 0.68, 1.38, 1.53, -0.09, 0.09, '#a8423a');
  P.box('plain', -0.2, 0.2, 0.55, 0.97, -0.1, 0.1, '#3b4a6b');
  // straw head + caping hat
  const head = new THREE.SphereGeometry(0.16, 8, 6);
  head.translate(0, 1.72, 0);
  P.add('plain', paint(head, '#cdb27a'));
  const hat = new THREE.ConeGeometry(0.42, 0.2, 14, 1, true);
  hat.translate(0, 1.92, 0);
  P.add('plain', paint(hat, '#d9c38a'));
  // plastic strips on strings fluttering from the arms
  for (const s of [-1, 1]) {
    const a = wp(s * 0.72, 1.45, 0);
    for (let k = 0; k < 3; k++) {
      const col = new THREE.Color(['#e8e4da', '#3f6fb0', '#d9534a'][k]);
      const b = S.v;
      const nrm = new THREE.Vector3(0, 0, 1);
      for (const [u, v] of [[0, 0], [0.04, 0], [0.04, -0.45], [0, -0.45]]) {
        S.vert(a.x + u + k * 0.05 * s, a.y + v, a.z, nrm.x, nrm.y, nrm.z, 0, 0, col, k * 2 + s, 0.05 - v * 0.4);
      }
      S.quad(b, b + 3, b + 2, b + 1);
    }
  }
  P.matrix = null;
}

function paint(g, color) {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  const n = out.attributes.position.count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// ---- egrets (kuntul) wading in the paddies ---------------------------------------------------

export function createEgrets(spots) {
  const group = new THREE.Group();
  group.name = 'egrets';
  const white = new THREE.MeshLambertMaterial({ color: '#f4f2ea' });
  const yellow = new THREE.MeshLambertMaterial({ color: '#d9a53a' });
  const dark = new THREE.MeshLambertMaterial({ color: '#2b2a28' });
  const bodyG = new THREE.SphereGeometry(0.16, 10, 8);
  bodyG.scale(1.7, 0.95, 0.9);
  const neckG = new THREE.CylinderGeometry(0.035, 0.045, 0.36, 6);
  neckG.translate(0, 0.18, 0);
  const headG = new THREE.SphereGeometry(0.055, 8, 6);
  const beakG = new THREE.ConeGeometry(0.018, 0.16, 5);
  beakG.rotateZ(-Math.PI / 2);
  beakG.translate(0.1, 0, 0);
  const legG = new THREE.CylinderGeometry(0.012, 0.012, 0.42, 4);
  legG.translate(0, -0.21, 0);
  const birds = [];
  for (const s of spots) {
    const b = new THREE.Group();
    b.position.set(s.x, 0.5, s.z);
    b.rotation.y = s.rot;
    const body = new THREE.Mesh(bodyG, white);
    body.rotation.z = 0.35;
    b.add(body);
    for (const lz of [-0.05, 0.05]) {
      const leg = new THREE.Mesh(legG, dark);
      leg.position.set(-0.02, -0.08, lz);
      b.add(leg);
    }
    const neck = new THREE.Group();
    neck.position.set(0.2, 0.06, 0);
    const nm = new THREE.Mesh(neckG, white);
    neck.add(nm);
    const head = new THREE.Group();
    head.position.set(0, 0.37, 0);
    head.add(new THREE.Mesh(headG, white));
    head.add(new THREE.Mesh(beakG, yellow));
    neck.add(head);
    neck.rotation.z = -0.35;
    b.add(neck);
    b.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    group.add(b);
    birds.push({ b, neck, head, phase: s.rot * 3, t: 0, x: s.x, z: s.z, ox: s.x, oz: s.z, yaw: s.rot });
  }
  return {
    group,
    update(dt, time) {
      for (const e of birds) {
        // keep to their plot: turn back toward where they started
        const hx = e.ox - e.x;
        const hz = e.oz - e.z;
        if (hx * hx + hz * hz > 4) e.yaw = Math.atan2(-hz, hx);
        // slow wade, now and then a quick stab at the water
        const cyc = (time * 0.18 + e.phase) % 6;
        const stab = cyc < 0.6 ? Math.sin((cyc / 0.6) * Math.PI) : 0;
        e.neck.rotation.z = -0.35 - stab * 1.5;
        e.head.rotation.z = -stab * 0.4;
        const walk = cyc > 2 && cyc < 4.5 ? 1 : 0;
        e.yaw += Math.sin(time * 0.1 + e.phase) * dt * 0.15;
        e.x += Math.cos(e.yaw) * walk * dt * 0.12;
        e.z -= Math.sin(e.yaw) * walk * dt * 0.12;
        e.b.position.set(e.x, 0.5 + Math.abs(Math.sin(time * 4 + e.phase)) * 0.01 * walk, e.z);
        e.b.rotation.y = e.yaw;
      }
    },
  };
}
