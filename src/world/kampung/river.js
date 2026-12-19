import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { makeValueNoise2D } from '../../core/noise.js';
import { RIVER, riverZ } from './water.js';
import { addTube } from './plants.js';

// The kali's earth: banks sloping down to the water and the bed under it
// (the ground plane is cut away over the river, see groundCommon.js), stones
// along the waterline, a bamboo footbridge and the net fence that keeps the
// ball out of the water.

const _c = new THREE.Color();
const _c2 = new THREE.Color();

export function bankProfile(a, R = RIVER, n = 0) {
  if (a >= R.cut) return -0.045 * Math.min(1, (a - R.cut) / 0.35);
  if (a >= R.water) {
    const t = (a - R.water) / (R.cut - R.water);
    return R.level * Math.pow(1 - t, 0.85) + n * 0.05 * Math.sin(Math.PI * t);
  }
  const u = a / R.water;
  return R.level + (R.bed - R.level) * (1 - u * u) + n * 0.04;
}

export function createRiverBanks(mudTex, R = RIVER, x0 = -350, x1 = 350) {
  const noise = makeValueNoise2D(41);
  const S = [];
  const edge = R.cut + 0.35;
  const half = [edge, R.cut, R.cut - 0.25, R.water + 0.55, R.water + 0.25, R.water, R.water * 0.75, R.water * 0.45, R.water * 0.18];
  for (const a of half) S.push(-a);
  S.push(0);
  for (const a of [...half].reverse()) S.push(a);
  const xs = [];
  for (let x = x0; x <= x1 + 1e-6; ) {
    xs.push(x);
    x += Math.abs(x) < 90 ? 0.5 : 2.5;
  }
  const n = S.length;
  const pos = new Float32Array(xs.length * n * 3);
  const col = new Float32Array(xs.length * n * 3);
  const uv = new Float32Array(xs.length * n * 2);
  const idx = [];
  const top = new THREE.Color('#8f6c49');
  const slope = new THREE.Color('#735a3f');
  const wet = new THREE.Color('#4a3c2b');
  const bed = new THREE.Color('#463f2e');
  const algae = new THREE.Color('#4c5633');
  const grassy = new THREE.Color('#6d7a3f');
  xs.forEach((x, i) => {
    const zc = riverZ(x, R);
    S.forEach((s, j) => {
      const a = Math.abs(s);
      const nz = noise(x * 0.35, s * 0.9 + (s < 0 ? 40 : 0)) * 2 - 1;
      const y = bankProfile(a, R, nz);
      const k = i * n + j;
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = zc + s;
      uv[k * 2] = x * 0.33;
      uv[k * 2 + 1] = (zc + s) * 0.33 + y * 0.6;
      const v = noise(x * 0.8 + 3, s * 2.1);
      if (a >= R.cut - 0.3) {
        _c.copy(top).lerp(grassy, Math.max(0, v - 0.45) * 1.2);
      } else if (a >= R.water) {
        const t = (a - R.water) / (R.cut - R.water);
        _c.copy(wet).lerp(slope, THREE.MathUtils.smoothstep(t, 0.05, 0.45)).lerp(grassy, Math.max(0, v - 0.62) * t * 1.5);
      } else {
        _c.copy(bed).lerp(algae, v * 0.8);
      }
      _c.multiplyScalar(0.9 + 0.2 * noise(x * 2.3, s * 3.7 + 9));
      col[k * 3] = _c.r;
      col[k * 3 + 1] = _c.g;
      col[k * 3 + 2] = _c.b;
    });
    if (i > 0) {
      for (let j = 0; j < n - 1; j++) {
        const a = (i - 1) * n + j;
        const b = i * n + j;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: mudTex, vertexColors: true }));
  mesh.receiveShadow = true;
  mesh.name = 'river-banks';
  return mesh;
}

// river stones along the waterline and a few on the bed
export function createStones(R = RIVER, x0 = -95, x1 = 95, seed = 3) {
  const rng = new RNG(seed);
  const items = [];
  for (let x = x0; x < x1; x += rng.range(0.15, 0.9)) {
    const side = rng.chance(0.5) ? 1 : -1;
    const a = R.water + rng.range(-0.35, 0.25);
    const zc = riverZ(x, R);
    const s = rng.range(0.07, 0.22) * (rng.chance(0.12) ? 1.8 : 1);
    items.push({ x: x + rng.range(-0.2, 0.2), z: zc + side * a, y: bankProfile(a, R) - s * 0.35, s, k: rng.range(0.75, 1.1) });
    if (rng.chance(0.12)) {
      const b = rng.range(0, R.water * 0.6);
      items.push({ x, z: zc + side * b, y: bankProfile(b, R) - 0.05, s: rng.range(0.12, 0.3), k: rng.range(0.6, 0.85) });
    }
  }
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  items.forEach((it, i) => {
    e.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
    q.setFromEuler(e);
    p.set(it.x, it.y, it.z);
    sc.set(it.s * rng.range(1, 1.5), it.s * rng.range(0.5, 0.8), it.s * rng.range(0.9, 1.3));
    mesh.setMatrixAt(i, m.compose(p, q, sc));
    _c.set(rng.pick(['#8a857a', '#6f6a60', '#9b9283', '#5f5b52'])).multiplyScalar(it.k);
    mesh.setColorAt(i, _c);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'river-stones';
  return mesh;
}

// reed / wild grass tuft placements along both banks
export function bankTufts(R = RIVER, x0 = -95, x1 = 95, seed = 8, skip = []) {
  const rng = new RNG(seed);
  const reeds = [];
  const tufts = [];
  for (let x = x0; x < x1; x += rng.range(0.25, 1.1)) {
    if (skip.some(([a, b]) => x > a && x < b)) continue;
    const side = rng.chance(0.5) ? 1 : -1;
    const zc = riverZ(x, R);
    if (rng.chance(0.55)) {
      const a = R.water + rng.range(-0.15, 0.45);
      reeds.push({ x, z: zc + side * a, y: bankProfile(a, R) - 0.05, rot: rng.range(0, 6.3), scale: rng.range(0.7, 1.25), tint: _c2.setScalar(rng.range(0.85, 1.1)).clone() });
    } else {
      const a = rng.range(R.water + 0.4, R.cut + 0.25);
      tufts.push({ x, z: zc + side * a, y: bankProfile(a, R) - 0.03, rot: rng.range(0, 6.3), scale: rng.range(0.6, 1.1), tint: _c2.setScalar(rng.range(0.85, 1.1)).clone() });
    }
  }
  return { reeds, tufts };
}

// ---- bamboo footbridge --------------------------------------------------------------------

export function buildBridge(BB, P, bx, R = RIVER) {
  const zc = riverZ(bx, R);
  const za = zc + R.cut + 0.6; // field side
  const zb = zc - R.cut - 0.6; // road side
  const deck = (z) => 0.2 + 0.26 * Math.sin((Math.PI * (z - zb)) / (za - zb));
  const col = (k) => (t, c) => c.set('#b7a66c').multiplyScalar(0.88 + (k % 4) * 0.05);
  const line = (x, dy, n = 12) => {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const z = zb + ((za - zb) * i) / n;
      pts.push(new THREE.Vector3(x, deck(z) + dy, z));
    }
    return pts;
  };
  // bearers
  [-0.55, -0.18, 0.18, 0.55].forEach((dx, k) => addTube(BB, line(bx + dx, -0.07), { radius: () => 0.065, color: col(k), seg: 6, vRepeat: 0.42, vOffset: k * 0.31 }));
  // deck slats (split bamboo across)
  let k = 0;
  for (let z = zb + 0.05; z < za; z += 0.12, k++) {
    const y = deck(z) + 0.01;
    addTube(BB, [new THREE.Vector3(bx - 0.78, y, z), new THREE.Vector3(bx + 0.78, y, z)], { radius: () => 0.04, color: col(k + 1), seg: 4, vRepeat: 0.42, vOffset: k * 0.17 });
  }
  // posts: two pairs in the water, one pair on each bank
  const posts = [zb + 0.3, zc - 0.9, zc + 0.9, za - 0.3];
  posts.forEach((z, i) => {
    for (const s of [-1, 1]) {
      const x = bx + s * 0.82;
      const yb = i === 0 || i === 3 ? -0.3 : R.bed + 0.1;
      addTube(BB, [new THREE.Vector3(x, yb, z), new THREE.Vector3(x, deck(z) + 1.02, z)], { radius: () => 0.055, color: col(i + 2), seg: 6, vRepeat: 0.42, vOffset: i * 0.2 + s });
    }
    if (i === 1 || i === 2) {
      // X brace under the deck
      addTube(BB, [new THREE.Vector3(bx - 0.82, R.level + 0.05, z), new THREE.Vector3(bx + 0.82, deck(z) - 0.1, z)], { radius: () => 0.035, color: col(i), seg: 5, vRepeat: 0.42 });
      addTube(BB, [new THREE.Vector3(bx + 0.82, R.level + 0.05, z), new THREE.Vector3(bx - 0.82, deck(z) - 0.1, z)], { radius: () => 0.035, color: col(i + 1), seg: 5, vRepeat: 0.42 });
    }
  });
  // hand rails
  for (const s of [-1, 1]) {
    addTube(BB, line(bx + s * 0.85, 0.98), { radius: () => 0.045, color: col(5), seg: 6, vRepeat: 0.42 });
    addTube(BB, line(bx + s * 0.85, 0.52), { radius: () => 0.035, color: col(6), seg: 5, vRepeat: 0.42, vOffset: 0.4 });
  }
  // rope lashings at the post tops (dark rings)
  for (const z of posts) for (const s of [-1, 1]) P.cyl('plain', 0.07, 0.07, 0.06, 7, bx + s * 0.82, deck(z) + 0.98, z, '#5b4a33');
  return { za, zb, x: bx };
}

// ---- net fence along the far touchline --------------------------------------------------------

export function buildNetFence(BB, { z, x0, x1, gap = null, h = 3.0, spacing = 3 }) {
  const quads = [];
  const segs = [];
  if (gap) segs.push([x0, gap[0]], [gap[1], x1]);
  else segs.push([x0, x1]);
  for (const [a, b] of segs) {
    const n = Math.max(1, Math.round((b - a) / spacing));
    for (let i = 0; i <= n; i++) {
      const x = a + ((b - a) * i) / n;
      const lean = (i % 3) * 0.02 - 0.02;
      addTube(BB, [new THREE.Vector3(x, -0.1, z), new THREE.Vector3(x + lean, h + 0.15, z - 0.03)], { radius: () => 0.05, color: (t, c) => c.set('#a89a62'), seg: 6, vRepeat: 0.42, vOffset: x });
    }
    addTube(BB, [new THREE.Vector3(a, h, z), new THREE.Vector3(b, h, z)], { radius: () => 0.025, color: (t, c) => c.set('#9a8c5a'), seg: 4, vRepeat: 0.42 });
    quads.push([a, b]);
  }
  return { quads, z, h };
}

// net panels (old fishing net) as one transparent mesh
export function createNetMesh(netTex, panels, color = '#33413a', opacity = 0.85) {
  const pos = [];
  const uv = [];
  const s = 1 / 1.0;
  for (const p of panels) {
    // p: [[x,y,z] a, b, c, d] (bottom-left, bottom-right, top-right, top-left) + uv size
    const [a, b, c, d, uw, vh] = p;
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(0, 0, uw * s, 0, uw * s, vh * s, 0, 0, uw * s, vh * s, 0, vh * s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({
    map: netTex,
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 2;
  mesh.name = 'nets';
  return mesh;
}
