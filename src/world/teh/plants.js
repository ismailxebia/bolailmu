import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { FoliageBuilder } from '../foliage.js';
import { Builder, PlantFactory, addTube, createSwayMaterial, swayMesh } from '../kampung/plants.js';
import { heightAt } from './terrain.js';

// Trees and ferns of the highland estate:
//  * shade trees left standing in the tea (an albizia-like legume): a slim
//    trunk forking high into a few rising limbs and a wide, flat, airy crown of
//    layered leaf clumps with sky between them. Their canopy cookies go into
//    the shadow map, so the dappled light reaches the ground and the fog;
//  * tall eucalyptus along the roads: pale, straight, a sparse crown up high;
//  * mountain casuarinas (cemara gunung): narrow ragged spires;
//  * tree ferns (pakis haji) by the paths and the saung: a dark fibrous stem
//    and a ring of long arching fronds with their leaflets;
//  * ground ferns along the edges.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;

// One fern frond: a rachis arching out and down, and two rows of flat pinnae
// square to it, longest in the middle of the frond; every pinna is cut into
// lobes down to its midrib (lacy, not a palm's strap leaflets). Geometry, so
// the sky shows between the lobes from every side.
function fernFrond(B, rng, base, fd, o) {
  const S = V(-fd.z, 0, fd.x);
  const M = 16;
  const pts = [];
  const tans = [];
  const p = base.clone();
  for (let k = 0; k <= M; k++) {
    const t = k / M;
    pts.push(p.clone());
    const el = o.el0 - o.bend * Math.pow(t, 1.4);
    const T = fd.clone().multiplyScalar(Math.cos(el)).setY(Math.sin(el));
    tans.push(T);
    p.addScaledVector(T, o.L / M);
  }
  const swayAt = (t) => 0.06 + t * t * o.swayGain;
  addTube(B, pts, {
    radius: (t) => 0.022 * (1 - t) + 0.004,
    color: (t, c) => c.copy(o.colRachis),
    seg: 3,
    phase: o.ph,
    sway: (pp, t) => swayAt(t),
  });
  const gap = 0.068 * Math.max(0.7, Math.min(1, o.L / 2));
  const K = Math.max(4, Math.round(((1 - o.stipe) * o.L) / gap));
  const N = o.lobes;
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const U = new THREE.Vector3();
  const D = new THREE.Vector3();
  const q = new THREE.Vector3();
  const n = new THREE.Vector3();
  const c0 = new THREE.Color();
  for (const side of [-1, 1]) {
    for (let k = 0; k < K; k++) {
      const tp = (k + (side > 0 ? 0.25 : 0.75) + rng.range(-0.15, 0.15)) / K;
      const t = o.stipe + (1 - o.stipe) * Math.min(0.99, tp);
      const f = t * M;
      const i0 = Math.min(M - 1, Math.floor(f));
      P.lerpVectors(pts[i0], pts[i0 + 1], f - i0);
      T.lerpVectors(tans[i0], tans[Math.min(M, i0 + 1)], f - i0).normalize();
      U.crossVectors(S, T).normalize();
      // square to the rachis at the base, swept forward towards the tip, a
      // little raised so the frond is a shallow trough
      const a = (82 - 26 * tp + rng.range(-4, 4)) * DEG;
      const v = (6 + rng.range(-3, 3)) * DEG;
      const sa = Math.sin(a);
      D.copy(T).multiplyScalar(Math.cos(a)).addScaledVector(S, side * Math.cos(v) * sa).addScaledVector(U, Math.sin(v) * sa).normalize();
      // leaf plane: spanned by D and the rachis
      n.crossVectors(D, T).normalize();
      if (n.y < 0) n.negate();
      n.y += 0.5;
      n.normalize();
      const env = Math.pow(Math.sin(Math.PI * (0.1 + 0.9 * tp)), 0.75) * (1 - 0.25 * tp);
      const len = o.Pmax * (0.18 + 0.82 * env) * rng.range(0.9, 1.08);
      const lobeW = len * 0.13;
      const droop = len * 0.22;
      c0.copy(o.colLeaf).multiplyScalar(rng.range(0.9, 1.07));
      const amp0 = swayAt(t);
      const at = (u) => {
        q.copy(P).addScaledVector(D, u * len);
        q.y -= droop * u * u;
        return q;
      };
      // midrib points 0..N, a lobe tip between each pair on both sides
      const base0 = B.v;
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        at(u);
        B.vert(q.x, q.y, q.z, n.x, n.y, n.z, 0.5, u, c0, o.ph, amp0 + u * 0.04);
      }
      const W = new THREE.Vector3().crossVectors(n, D).normalize();
      for (let i = 0; i < N; i++) {
        const u = (i + 0.72) / N;
        const w = lobeW * (1 - 0.55 * Math.pow(u, 1.3));
        at(u);
        for (const sd of [-1, 1]) {
          const tip = B.vert(q.x + W.x * w * sd, q.y + W.y * w * sd, q.z + W.z * w * sd, n.x, n.y, n.z, sd < 0 ? 0 : 1, u, c0, o.ph, amp0 + u * 0.05);
          B.tri(base0 + i, base0 + i + 1, tip);
        }
      }
    }
  }
}

export class HighlandPlants {
  constructor(density = 1) {
    this.density = density;
    this.bark = new Builder();
    this.ferns = new PlantFactory(); // only its frond builder is used
    this.crowns = new FoliageBuilder(5150);
    this.colliders = [];
    this.cookies = [];
  }

  shade({ x, z, h = 13, seed = 1, spread = 1 }) {
    const rng = new RNG(seed);
    const y0 = heightAt(x, z);
    const ph = x * 0.17 + z * 0.11;
    const lean = V(rng.range(-0.05, 0.05), 0, rng.range(-0.05, 0.05));
    const fork = h * rng.range(0.46, 0.56);
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      pts.push(V(x + lean.x * fork * t + Math.sin(t * 3 + seed) * 0.12, y0 - 0.15 + fork * t, z + lean.z * fork * t + Math.cos(t * 2.4 + seed) * 0.1));
    }
    const bark = (t, c) => c.setRGB(0.5 - 0.08 * t, 0.47 - 0.06 * t, 0.42 - 0.05 * t);
    addTube(this.bark, pts, { radius: (t) => 0.26 * (1 - 0.35 * t) + (t < 0.08 ? 0.12 * (1 - t / 0.08) : 0), color: bark, seg: 8, vRepeat: 0.8, phase: ph });
    const top = pts[6];
    const R = h * 0.46 * spread;
    const crownY = y0 + h * 0.86;
    const limbs = rng.int(3, 4);
    const a0 = rng.range(0, Math.PI * 2);
    const ends = [];
    for (let i = 0; i < limbs; i++) {
      const a = a0 + (i / limbs) * Math.PI * 2 + rng.range(-0.35, 0.35);
      const d = R * rng.range(0.42, 0.62);
      const end = V(x + Math.cos(a) * d, crownY + rng.range(-0.6, 0.4), z + Math.sin(a) * d);
      const mid = top.clone().lerp(end, 0.5);
      mid.y += 0.9;
      const lp = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        const p = top.clone().lerp(mid, t).lerp(mid.clone().lerp(end, t), t);
        lp.push(p);
      }
      addTube(this.bark, lp, { radius: (t) => 0.15 * (1 - 0.65 * t) + 0.02, color: bark, seg: 6, vRepeat: 0.8, phase: ph, sway: (p, t) => t * t * 0.05 });
      // twigs out to the clumps
      for (let k = 0; k < 2; k++) {
        const b = a + rng.range(-0.8, 0.8);
        const tw = end.clone().add(V(Math.cos(b) * R * 0.3, rng.range(0.2, 0.7), Math.sin(b) * R * 0.3));
        addTube(this.bark, [end.clone(), end.clone().lerp(tw, 0.5).add(V(0, 0.25, 0)), tw], { radius: (t) => 0.05 * (1 - 0.6 * t) + 0.01, color: bark, seg: 4, phase: ph, sway: (p, t) => 0.05 + t * 0.06 });
        ends.push(tw);
      }
      ends.push(end);
    }
    // the crown: flat, layered, open
    const leaf = new THREE.Color('#47702f');
    const tip = new THREE.Color('#a8c462');
    const center = [x, crownY + 0.6, z];
    for (const e of ends) {
      const r = R * rng.range(0.3, 0.42);
      this.crowns.clump({
        cx: e.x,
        cy: e.y + 0.5,
        cz: e.z,
        r,
        squash: 0.34,
        n: Math.round((7 * r * r + 4) * this.density),
        sizeMin: r * 0.45,
        sizeMax: r * 0.72,
        leaf,
        tip,
        canopyCenter: center,
        canopyR: R,
        phase: ph,
        sway: 0.1,
        groundY: y0,
      });
    }
    this.colliders.push({ x, z, r: 0.35 });
    this.cookies.push({ x, z, canopyY: crownY + 0.3, canopyR: R * 0.82, lean: [0, 0] });
  }

  eucalyptus({ x, z, h = 22, seed = 1 }) {
    const rng = new RNG(seed);
    const y0 = heightAt(x, z);
    const ph = x * 0.21 + z * 0.07;
    const bend = V(rng.range(-0.04, 0.04), 0, rng.range(-0.04, 0.04));
    const pts = [];
    for (let i = 0; i <= 9; i++) {
      const t = i / 9;
      pts.push(V(x + bend.x * h * t * t + Math.sin(t * 5 + seed) * 0.1, y0 - 0.15 + h * t, z + bend.z * h * t * t));
    }
    // pale, peeling bark: grey-cream with pinkish patches
    addTube(this.bark, pts, {
      radius: (t) => 0.32 * (1 - 0.75 * t) + 0.04,
      color: (t, c) => c.setRGB(0.72 - 0.1 * t + 0.05 * Math.sin(t * 23 + seed), 0.69 - 0.1 * t, 0.62 - 0.08 * t),
      seg: 8,
      vRepeat: 1.2,
      phase: ph,
      sway: (p, t) => t * t * 0.12,
    });
    const leaf = new THREE.Color('#4a6347');
    const tip = new THREE.Color('#9aae88');
    const n = rng.int(5, 7);
    for (let k = 0; k < n; k++) {
      const t = 0.55 + (k / (n - 1)) * 0.42;
      const c = pts[Math.min(9, Math.round(t * 9))];
      const a = rng.range(0, Math.PI * 2);
      const r = h * rng.range(0.08, 0.13);
      const off = h * rng.range(0.06, 0.14);
      const end = V(c.x + Math.cos(a) * off, c.y + rng.range(0, 1.2), c.z + Math.sin(a) * off);
      addTube(this.bark, [c.clone(), c.clone().lerp(end, 0.5).add(V(0, 0.6, 0)), end], { radius: (u) => 0.08 * (1 - 0.7 * u) + 0.01, color: (u, cc) => cc.setRGB(0.62, 0.58, 0.52), seg: 4, phase: ph, sway: (p, u) => 0.08 + u * 0.08 });
      this.crowns.clump({
        cx: end.x,
        cy: end.y + r * 0.4,
        cz: end.z,
        r,
        squash: 0.7,
        n: Math.round((6 * r * r + 3) * this.density),
        sizeMin: r * 0.45,
        sizeMax: r * 0.75,
        leaf,
        tip,
        canopyCenter: [x, y0 + h * 0.8, z],
        canopyR: h * 0.2,
        phase: ph,
        sway: 0.14,
        groundY: y0,
      });
    }
    this.colliders.push({ x, z, r: 0.4 });
  }

  cemara({ x, z, h = 13, seed = 1 }) {
    const rng = new RNG(seed);
    const y0 = heightAt(x, z);
    const ph = x * 0.19 + z * 0.13;
    const bend = V(rng.range(-0.07, 0.07), 0, rng.range(-0.07, 0.07));
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(V(x + bend.x * h * t * t, y0 - 0.1 + h * t, z + bend.z * h * t * t));
    }
    addTube(this.bark, pts, { radius: (t) => 0.2 * (1 - 0.8 * t), color: (t, c) => c.setRGB(0.36, 0.3, 0.27), seg: 7, vRepeat: 0.7, phase: ph, sway: (p, t) => t * t * 0.05 });
    const leaf = new THREE.Color('#2f4a33');
    const tip = new THREE.Color('#6f8a62');
    for (let k = 0; k < 9; k++) {
      const t = 0.28 + (k / 8) * 0.7;
      if (rng.chance(0.12)) continue;
      const c = pts[Math.min(8, Math.round(t * 8))];
      const r = (1 - t) * h * 0.22 + 0.45;
      const a = rng.range(0, 6.3);
      this.crowns.clump({
        cx: c.x + Math.cos(a) * r * 0.3,
        cy: c.y,
        cz: c.z + Math.sin(a) * r * 0.3,
        r,
        squash: 0.55,
        n: Math.round((6 * r * r + 6) * this.density),
        sizeMin: 0.55,
        sizeMax: 1.0,
        leaf,
        tip,
        canopyCenter: [x, y0 + h * 0.65, z],
        canopyR: h * 0.33,
        phase: ph,
        sway: 0.12,
        groundY: y0,
      });
    }
    this.colliders.push({ x, z, r: 0.3 });
  }

  // tree fern: fibrous stem, a ring of arching fronds, fiddleheads in the middle
  treeFern({ x, z, h = 2.6, seed = 1 }) {
    const rng = new RNG(seed);
    const y0 = heightAt(x, z);
    const ph = x * 0.3 + z * 0.2;
    const lean = V(rng.range(-0.12, 0.12), 0, rng.range(-0.12, 0.12));
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      pts.push(V(x + lean.x * h * t * t, y0 - 0.1 + h * t, z + lean.z * h * t * t));
    }
    addTube(this.bark, pts, {
      radius: (t) => 0.13 + 0.04 * (1 - t) + 0.015 * Math.sin(t * 40),
      color: (t, c) => c.setRGB(0.2 + 0.05 * t, 0.16 + 0.04 * t, 0.11),
      seg: 7,
      vRepeat: 0.4,
      phase: ph,
      sway: (p, t) => t * t * 0.03,
    });
    const top = pts[6];
    // the crown: old fronds arching out flat and drooping at the tips, a couple
    // of young ones rising from the middle, the oldest hanging brown below
    const F = rng.int(14, 18);
    const scale = h > 2 ? 1 : 0.82;
    for (let i = 0; i < F; i++) {
      const r = i / (F - 1);
      const yaw = i * 2.39996 + rng.range(-0.2, 0.2);
      const fd = V(Math.cos(yaw), 0, Math.sin(yaw));
      const b = top.clone().addScaledVector(fd, 0.12);
      const young = r < 0.12;
      const dead = r > 0.88;
      const colLeaf = new THREE.Color(young ? '#8fb64e' : rng.pick(['#5f9136', '#679a3a', '#58893a'])).multiplyScalar(rng.range(0.92, 1.06));
      if (dead) colLeaf.lerp(new THREE.Color('#7d6a3a'), 0.75);
      fernFrond(this.ferns.fronds, rng, b, fd, {
        L: (young ? 0.9 : 2.1 + 0.5 * r) * rng.range(0.9, 1.08) * scale,
        el0: (young ? 74 : dead ? -10 : 46 - 34 * r + rng.range(-6, 6)) * DEG,
        bend: (young ? 10 : dead ? 40 : 62 + 26 * r + rng.range(-8, 8)) * DEG,
        Pmax: (young ? 0.14 : 0.42) * scale * rng.range(0.92, 1.08),
        stipe: young ? 0.3 : 0.16,
        lobes: 5,
        colLeaf,
        colRachis: new THREE.Color(dead ? '#5a4a2e' : '#6b5a32'),
        ph,
        swayGain: 0.22,
      });
    }
    this.colliders.push({ x, z, r: 0.25 });
  }

  // a clump of ground ferns
  fern({ x, z, s = 1, seed = 1 }) {
    const rng = new RNG(seed);
    const y0 = heightAt(x, z);
    const F = rng.int(6, 9);
    const ph = x * 0.4 + z * 0.3;
    for (let i = 0; i < F; i++) {
      const yaw = i * 2.39996 + rng.range(-0.3, 0.3);
      const fd = V(Math.cos(yaw), 0, Math.sin(yaw));
      const b = V(x, y0 + 0.02, z).addScaledVector(fd, 0.05);
      fernFrond(this.ferns.fronds, rng, b, fd, {
        L: rng.range(0.6, 0.95) * s,
        el0: rng.range(50, 72) * DEG,
        bend: rng.range(70, 100) * DEG,
        Pmax: 0.17 * s,
        stipe: 0.22,
        lobes: 3,
        colLeaf: new THREE.Color(rng.pick(['#5a8a34', '#67963c', '#4f7d31'])),
        colRachis: new THREE.Color('#4f5a2a'),
        ph,
        swayGain: 0.2,
      });
    }
  }

  build(shared, tex, foliageMats) {
    const out = new THREE.Group();
    out.name = 'highland-plants';
    if (!this.bark.empty) out.add(swayMesh(this.bark.build(), createSwayMaterial(shared, { map: tex.bark, key: 'teh-bark', fade: true, fadeRange: [4, 8] }), { name: 'bark' }));
    if (!this.ferns.fronds.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, flutter: 0.04, translucent: true, key: 'teh-ferns' });
      out.add(swayMesh(this.ferns.fronds.build(), m, { name: 'fern-fronds', cast: false }));
    }
    if (this.crowns.count) {
      const crowns = this.crowns.build(foliageMats.material, foliageMats.depthMaterial);
      // the canopy cookies cast the shade (cheaper than the cards)
      crowns.castShadow = false;
      crowns.receiveShadow = false;
      crowns.name = 'foliage';
      out.add(crowns);
    }
    return out;
  }
}

// ---- far trees -----------------------------------------------------------------------------------
// Hundreds of trees across the valley and on the hills: instanced, a trunk and
// a few lumpy blobs (flat umbrella for shade trees, a tall plume for
// eucalyptus and rasamala, a spire for casuarinas). Lit like everything else
// (they sink into the fog with the hillside).
function blob(geo, x, y, z, sx, sy, sz, seed) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  const nrm = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i);
    const b = p.getY(i);
    const c = p.getZ(i);
    const k = 1 + 0.2 * Math.sin(a * 4.1 + seed) * Math.sin(b * 3.7 + seed * 1.3) + 0.12 * Math.sin(c * 5.3 + seed * 0.7) + 0.08 * Math.sin((a + c) * 9.1 + seed * 2.1);
    p.setXYZ(i, x + a * sx * k, y + b * sy * k, z + c * sz * k);
    // smooth ellipsoid normals, tipped up a little (lit like a crown)
    const nx = a / sx;
    const ny = b / sy + 0.35 / sy;
    const nz = c / sz;
    const l = Math.hypot(nx, ny, nz) || 1;
    nrm[i * 3] = nx / l;
    nrm[i * 3 + 1] = ny / l;
    nrm[i * 3 + 2] = nz / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.push(g);
}

function farTreeGeometry(kind) {
  const parts = [];
  const tg = [];
  // unit space: x/z are scaled by the crown width (13-18 m), y by the height,
  // so a trunk radius of 0.02 is ~30 cm
  const limb = (x0, y0, z0, x1, y1, z1, r0, r1) => {
    const a = new THREE.Vector3(x0, y0, z0);
    const b = new THREE.Vector3(x1, y1, z1);
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate(x0, y0, z0);
    tg.push(g);
  };
  if (kind === 'shade') {
    // sengon/albizia: a bare stem, a few limbs fanning out, a wide layered crown
    limb(0, 0, 0, 0.01, 0.5, 0, 0.026, 0.017);
    const arms = [
      [0.2, 0.7, 0.06],
      [-0.17, 0.72, 0.11],
      [0.03, 0.76, -0.19],
      [-0.06, 0.7, -0.05],
    ];
    for (const [x, y, z] of arms) limb(0.01, 0.48, 0, x * 0.8, y - 0.03, z * 0.8, 0.014, 0.007);
    // the crown: a flat, broken disc of clumps at a few heights, sky between
    const cr = new RNG(41);
    for (let i = 0; i < 12; i++) {
      const a = i * 2.39996 + cr.range(-0.3, 0.3);
      const d = i === 0 ? 0 : 0.1 + 0.2 * Math.sqrt(i / 11) + cr.range(-0.03, 0.03);
      const r = cr.range(0.075, 0.12) * (1 - 0.25 * d);
      blob(parts, Math.cos(a) * d, 0.73 + 0.11 * (1 - d / 0.32) + cr.range(-0.03, 0.03), Math.sin(a) * d, r, r * cr.range(0.5, 0.68), r * cr.range(0.85, 1.1), i + 11);
    }
  } else if (kind === 'tall') {
    limb(0, 0, 0, 0, 0.62, 0, 0.022, 0.012);
    blob(parts, 0, 0.8, 0, 0.11, 0.17, 0.11, 4);
    blob(parts, 0.05, 0.66, 0.03, 0.09, 0.11, 0.09, 5);
    blob(parts, -0.04, 0.93, -0.02, 0.07, 0.08, 0.07, 6);
  } else {
    limb(0, 0, 0, 0, 0.3, 0, 0.03, 0.02);
    blob(parts, 0, 0.55, 0, 0.12, 0.42, 0.12, 7);
  }
  const toColored = (g, col) => {
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const y = g.attributes.position.getY(i);
      const ao = kind === 'shade' ? 0.7 + 0.3 * Math.min(1, Math.max(0, (y - 0.68) / 0.15)) : 0.65 + 0.35 * Math.min(1, y);
      c[i * 3] = col[0] * ao;
      c[i * 3 + 1] = col[1] * ao;
      c[i * 3 + 2] = col[2] * ao;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const ni = g.index ? g.toNonIndexed() : g;
    return ni;
  };
  const all = [...tg.map((g) => toColored(g, [0.42, 0.38, 0.33])), ...parts.map((g) => toColored(g, [1, 1, 1]))];
  for (const g of all) {
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  }
  const merged = mergeSimple(all);
  return merged;
}

function mergeSimple(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// list: [{ x, z, h, kind: 'shade' | 'tall' | 'spire', tint }]
// leafy mottling for the far crowns: clumps of light and dark in world space
// (lit side picks out the clumps, the shade side stays deep), trunks untouched
const FAR_VERT = /* glsl */ `
#include <worldpos_vertex>
  vFarW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  vFarLeaf = step(0.5, color.g - color.r + 0.5);
`;
const FAR_FRAG = /* glsl */ `
#include <color_fragment>
  {
    float px = length(fwidth(vFarW));
    float k = vFarLeaf * (1.0 - smoothstep(0.6, 2.5, px));
    float n1 = texture2D(uNoise, vFarW.xz * 0.21 + vFarW.y * 0.17).r;
    float n2 = texture2D(uNoise, vFarW.zx * 0.63 + vFarW.y * 0.41 + 0.3).g;
    float clump = smoothstep(0.3, 0.75, n1 * 0.6 + n2 * 0.4);
    diffuseColor.rgb *= mix(1.0, mix(0.5, 1.22, clump), k);
  }
`;

export function createFarTrees(list, shared = null) {
  const group = new THREE.Group();
  group.name = 'far-trees';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (shared) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNoise = shared.uNoise;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFarW;\nvarying float vFarLeaf;')
        .replace('#include <worldpos_vertex>', FAR_VERT);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise;\nvarying vec3 vFarW;\nvarying float vFarLeaf;')
        .replace('#include <color_fragment>', FAR_FRAG);
    };
    mat.customProgramCacheKey = () => 'teh-far-trees-v1';
  }
  const geos = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  for (const kind of ['shade', 'tall', 'spire']) {
    const items = list.filter((t) => t.kind === kind);
    if (!items.length) continue;
    const geo = farTreeGeometry(kind);
    geos.push(geo);
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((t, i) => {
      p.set(t.x, heightAt(t.x, t.z) - 0.3, t.z);
      q.setFromAxisAngle(up, (t.x * 12.9898 + t.z * 78.233) % (Math.PI * 2));
      const w = t.w ?? t.h;
      s.set(w, t.h, w);
      mesh.setMatrixAt(i, m.compose(p, q, s));
      mesh.setColorAt(i, c.set(t.tint || '#4a6f35'));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.name = 'far-trees';
    group.add(mesh);
  }
  return {
    group,
    dispose() {
      for (const g of geos) g.dispose();
      mat.dispose();
    },
  };
}
