import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { FoliageBuilder } from '../foliage.js';
import { Builder, addTube, addLeaf, createSwayMaterial, swayMesh } from '../kampung/plants.js';
import { LEAF, LEAF_SLOTS } from './textures.js';

// Trees of the abandoned village:
//  * kamboja (frangipani), the cemetery tree: a short trunk forking again
//    and again into thick, upturned grey branches, each tip a rosette of
//    long veined leaves with a cluster of white, yellow-throated flowers;
//  * a huge beringin (banyan): a trunk of fused, twisting cords standing on
//    buttress roots, long near-horizontal limbs under a dark dome, curtains
//    of aerial roots hanging (and swinging in the wind), a few of them grown
//    down into pillars;
//  * dead trees, bare and gnarled, and coconut trunks that lost their crowns.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const DEG = Math.PI / 180;
const GOLDEN = 2.39996;
const _c = new THREE.Color();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();

// two unit vectors perpendicular to d
function basis(d) {
  _u.set(0, 1, 0);
  if (Math.abs(d.y) > 0.9) _u.set(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(d, _u).normalize();
  const v = new THREE.Vector3().crossVectors(d, u).normalize();
  return [u, v];
}
function turn(d, spread, around) {
  const [u, v] = basis(d);
  _w.copy(u).multiplyScalar(Math.cos(around)).addScaledVector(v, Math.sin(around));
  return d.clone().multiplyScalar(Math.cos(spread)).addScaledVector(_w, Math.sin(spread)).normalize();
}

export class MakamTrees {
  constructor(density = 1) {
    this.density = density;
    this.smooth = new Builder(); // kamboja branches
    this.bark = new Builder(); // beringin, dead trees
    this.palm = new Builder(); // crownless coconut trunks
    this.leaves = new Builder(); // kamboja leaves (leaf atlas)
    this.flowers = new Builder(); // kamboja flowers
    this.roots = new Builder(); // hanging aerial roots
    this.crowns = new FoliageBuilder(77); // beringin canopy
    this.colliders = [];
    this.cookies = []; // canopy shadow discs (see canopyShadows.js)
  }

  // ---- kamboja -----------------------------------------------------------------------------
  kamboja({ x, z, h = 4.6, seed = 1, bloom = 0.75 }) {
    const rng = new RNG(seed);
    const ph = x * 0.37 + z * 0.21;
    const k = h / 4.6;
    const r0 = rng.range(0.15, 0.21) * k;
    const lean = V(rng.range(-0.2, 0.2), 1, rng.range(-0.2, 0.2)).normalize();
    this._kLimb(rng, V(x, -0.15, z), lean, rng.range(1.0, 1.5) * k, r0, 0, ph, bloom, k);
    this.colliders.push({ x, z, r: r0 * 1.4 });
    this.cookies.push({ x, z, canopyY: h * 0.78, canopyR: h * 0.52, lean: [0, 0] });
  }

  _kLimb(rng, p0, dir, len, r, depth, ph, bloom, k) {
    const pts = [];
    const N = 5;
    const d = dir.clone();
    const p = p0.clone();
    for (let i = 0; i <= N; i++) {
      pts.push(p.clone());
      d.lerp(UP, 0.07).normalize();
      p.addScaledVector(d, len / N);
    }
    const sway = (t) => 0.004 * Math.pow(depth + t, 1.7);
    const tone = rng.range(0.9, 1.05);
    addTube(this.smooth, pts, {
      radius: (t) => r * (1 - 0.2 * t) * (t > 0.82 ? 1 + (t - 0.82) * 0.9 : 1) * (depth === 0 && t < 0.12 ? 1.35 - t * 3 : 1),
      color: (t, c) => c.setScalar(tone * (0.9 + 0.1 * t)),
      seg: depth < 2 ? 8 : 6,
      vRepeat: 0.55,
      phase: ph,
      sway: (pp, t) => sway(t),
    });
    const end = pts[N];
    if (depth >= 4 || len < 0.28 * k) {
      this._rosette(rng, end, ph, sway(1.2), bloom);
      return;
    }
    const kids = rng.chance(depth < 1 ? 0.55 : depth < 3 ? 0.3 : 0.12) ? 3 : 2;
    const a0 = rng.range(0, Math.PI * 2);
    for (let i = 0; i < kids; i++) {
      // stubs where a branch broke off long ago
      if (depth > 1 && rng.chance(0.06)) continue;
      const a = a0 + (i / kids) * Math.PI * 2 + rng.range(-0.4, 0.4);
      const cd = turn(d, rng.range(0.42, 0.78), a).lerp(UP, 0.22).normalize();
      this._kLimb(rng, end, cd, len * rng.range(0.72, 0.86), r * 0.73, depth + 1, ph, bloom, k);
    }
  }

  _rosette(rng, tip, ph, amp, bloom) {
    const n = Math.max(6, Math.round(rng.int(10, 15) * Math.sqrt(this.density)));
    const S = 1 / LEAF_SLOTS;
    for (let i = 0; i < n; i++) {
      const yaw = i * GOLDEN + rng.range(-0.25, 0.25);
      const out = V(Math.cos(yaw), 0, Math.sin(yaw));
      const inner = i / n; // first leaves young and upright, outer ones spread
      const el = THREE.MathUtils.lerp(68, 18, inner) * DEG + rng.range(-0.15, 0.15);
      const L = rng.range(0.24, 0.36);
      const droop = rng.range(0.35, 0.95);
      const roll = rng.range(-0.4, 0.4);
      const mid = [];
      const side = [];
      const p = tip.clone().addScaledVector(out, 0.02);
      p.y -= 0.02;
      for (let s = 0; s <= 5; s++) {
        const t = s / 5;
        mid.push(p.clone());
        const e = el - t * t * droop;
        p.addScaledVector(out, (Math.cos(e) * L) / 5);
        p.y += (Math.sin(e) * L) / 5;
        side.push(V(-out.z, Math.sin(roll * t), out.x).normalize());
      }
      const slot = rng.chance(0.08) ? LEAF.KAMBOJA_OLD : LEAF.KAMBOJA;
      const shade = rng.range(0.86, 1.06);
      const lw = rng.range(0.04, 0.047);
      addLeaf(this.leaves, mid, side, {
        width: () => lw,
        drop: (t) => 0.006 + 0.018 * t,
        color: (t, c) => c.setScalar(shade),
        phase: ph,
        sway: (t) => amp + t * 0.03,
        vFlip: true,
        u0: slot * S,
        u1: (slot + 1) * S,
      });
    }
    if (rng.chance(bloom)) this._flowers(rng, tip, ph, amp);
  }

  _flowers(rng, tip, ph, amp) {
    const n = rng.int(4, 11);
    const ctr = tip.clone().add(V(rng.range(-0.03, 0.03), rng.range(0.1, 0.17), rng.range(-0.03, 0.03)));
    addTube(this.flowers, [tip.clone().add(V(0, 0.01, 0)), tip.clone().lerp(ctr, 0.6).add(V(0.01, 0, 0)), ctr], {
      radius: () => 0.007,
      color: (t, c) => c.set('#7a6a4a'),
      seg: 4,
      phase: ph,
      sway: () => amp,
    });
    const white = new THREE.Color('#f6f2e8');
    const yellow = new THREE.Color('#f0c040');
    const brown = new THREE.Color('#a58a5c');
    const B = this.flowers;
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const e = rng.range(0.2, 1.2);
      const off = V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(rng.range(0.03, 0.09));
      const c0 = ctr.clone().add(off);
      const nrm = off.clone().normalize().lerp(UP, 0.5).normalize();
      const [u, v] = basis(nrm);
      const R = rng.range(0.03, 0.038);
      const spin = rng.range(0, Math.PI * 2);
      const wilted = rng.chance(0.12);
      // the flower: 5 obovate petals overlapping like a pinwheel, cupped
      for (let k = 0; k < 5; k++) {
        const pa = spin + (k / 5) * Math.PI * 2;
        const dir = u.clone().multiplyScalar(Math.cos(pa)).addScaledVector(v, Math.sin(pa));
        const dir2 = u.clone().multiplyScalar(Math.cos(pa + 0.45)).addScaledVector(v, Math.sin(pa + 0.45));
        const side = dir2.clone().sub(dir).normalize();
        const base = c0.clone().addScaledVector(dir, 0.004);
        const mid = c0.clone().addScaledVector(dir.clone().lerp(dir2, 0.4).normalize(), R * 0.55).addScaledVector(nrm, 0.006);
        const tipP = c0.clone().addScaledVector(dir.clone().lerp(dir2, 0.7).normalize(), R).addScaledVector(nrm, wilted ? -0.012 : 0.002);
        const w = R * 0.42;
        const col0 = _c.copy(yellow);
        const i0 = B.vert(base.x, base.y, base.z, nrm.x, nrm.y, nrm.z, 0, 0, col0, ph, amp);
        const col1 = _c.copy(white).lerp(yellow, 0.25);
        if (wilted) col1.lerp(brown, 0.6);
        const i1 = B.vert(mid.x - side.x * w, mid.y - side.y * w, mid.z - side.z * w, nrm.x, nrm.y, nrm.z, 0, 0, col1, ph, amp);
        const i2 = B.vert(mid.x + side.x * w, mid.y + side.y * w, mid.z + side.z * w, nrm.x, nrm.y, nrm.z, 0, 0, col1, ph, amp);
        const col3 = _c.copy(white);
        if (wilted) col3.lerp(brown, 0.8);
        const i3 = B.vert(tipP.x, tipP.y, tipP.z, nrm.x, nrm.y, nrm.z, 0, 0, col3, ph, amp);
        B.tri(i0, i2, i1);
        B.tri(i1, i2, i3);
      }
    }
  }

  // ---- beringin ------------------------------------------------------------------------------
  beringin({ x, z, R = 9, seed = 1 }) {
    const rng = new RNG(seed);
    const ph = x * 0.23 + z * 0.31;
    const trunkR = 1.05;
    const branchY = 5.0;
    const barkCol = (t, c, k = 1) => c.setRGB(0.62, 0.6, 0.55).multiplyScalar(k * (0.9 + 0.12 * t));
    // a core, then 18 cords wound around it, flaring into buttress roots
    addTube(this.bark, [V(x, -0.3, z), V(x, 2, z), V(x + 0.1, branchY + 0.4, z)], {
      radius: (t) => trunkR * (0.92 - 0.12 * t),
      color: (t, c) => barkCol(t, c, 0.85),
      seg: 12,
      vRepeat: 1.4,
    });
    const nC = 18;
    for (let i = 0; i < nC; i++) {
      const a = (i / nC) * Math.PI * 2 + rng.range(-0.12, 0.12);
      const footR = trunkR + rng.range(0.5, 2.4);
      const twist = rng.range(0.08, 0.16) * (i % 2 ? 1 : -1);
      const cr = rng.range(0.14, 0.3);
      const pts = [];
      pts.push(V(x + Math.cos(a) * (footR + 0.4), -0.25, z + Math.sin(a) * (footR + 0.4)));
      pts.push(V(x + Math.cos(a) * footR, 0.12, z + Math.sin(a) * footR));
      pts.push(V(x + Math.cos(a) * (trunkR + 0.55), 0.7, z + Math.sin(a) * (trunkR + 0.55)));
      for (let y = 1.6; y <= branchY + 0.01; y += 0.85) {
        const aa = a + (y - 1.6) * twist;
        const rr = trunkR * (0.98 - 0.08 * (y / branchY));
        pts.push(V(x + Math.cos(aa) * rr, y, z + Math.sin(aa) * rr));
      }
      addTube(this.bark, pts, {
        radius: (t) => cr * (1.25 - 0.45 * t),
        color: (t, c) => barkCol(t, c, rng.range(0.9, 1.05)),
        seg: 6,
        vRepeat: 1.2,
      });
    }
    // limbs
    const nL = 7;
    const ends = [];
    const hangFrom = [];
    const a0 = rng.range(0, Math.PI * 2);
    for (let i = 0; i < nL; i++) {
      const a = a0 + (i / nL) * Math.PI * 2 + rng.range(-0.25, 0.25);
      const L = R * rng.range(0.62, 0.86);
      const rise = rng.range(1.6, 3.4);
      const start = V(x + Math.cos(a) * 0.5, branchY + rng.range(-0.4, 0.9), z + Math.sin(a) * 0.5);
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const wob = Math.sin(t * 5 + i) * 0.35;
        pts.push(V(
          start.x + Math.cos(a) * L * t + Math.cos(a + Math.PI / 2) * wob,
          start.y + rise * (t * 0.6 + 0.4 * t * t) + Math.sin(t * Math.PI) * 0.8,
          start.z + Math.sin(a) * L * t + Math.sin(a + Math.PI / 2) * wob
        ));
      }
      addTube(this.bark, pts, {
        radius: (t) => 0.42 * (1 - 0.72 * t) + 0.04,
        color: (t, c) => barkCol(t, c),
        seg: 7,
        vRepeat: 1.2,
        phase: ph,
        sway: (p, t) => t * t * 0.03,
      });
      ends.push(pts[8]);
      for (let k = 2; k <= 8; k++) hangFrom.push({ p: pts[k], r: 0.42 * (1 - 0.72 * (k / 8)) });
      // two or three sub-limbs off the outer half
      const subs = rng.int(2, 3);
      for (let s = 0; s < subs; s++) {
        const from = pts[rng.int(3, 6)];
        const sa = a + rng.range(-1.1, 1.1);
        const sl = rng.range(2.2, 3.6);
        const sp = [];
        for (let k = 0; k <= 4; k++) {
          const t = k / 4;
          sp.push(V(from.x + Math.cos(sa) * sl * t, from.y + rng.range(0.6, 1.4) * t + Math.sin(t * Math.PI) * 0.3, from.z + Math.sin(sa) * sl * t));
        }
        addTube(this.bark, sp, {
          radius: (t) => 0.16 * (1 - 0.7 * t) + 0.03,
          color: (t, c) => barkCol(t, c),
          seg: 5,
          vRepeat: 1.2,
          phase: ph,
          sway: (p, t) => 0.02 + t * t * 0.04,
        });
        ends.push(sp[4]);
        for (let k = 1; k <= 4; k++) hangFrom.push({ p: sp[k], r: 0.1 });
      }
    }
    // the dome: big dark clumps over the limb ends, one over the top
    const leaf = new THREE.Color('#2b4626');
    const tip = new THREE.Color('#61803e');
    const top = V(x, branchY + 5.2, z);
    const crownC = [top.x, top.y - 1, top.z];
    const all = [...ends, top];
    for (const e of all) {
      const r = e === top ? R * 0.42 : rng.range(2.3, 3.3);
      this.crowns.clump({
        cx: e.x,
        cy: e.y + (e === top ? 0 : 0.9),
        cz: e.z,
        r,
        squash: 0.7,
        n: Math.round(8.5 * r * r * this.density),
        sizeMin: (r * 0.5) / Math.sqrt(this.density),
        sizeMax: (r * 0.74) / Math.sqrt(this.density),
        leaf,
        tip,
        canopyCenter: crownC,
        canopyR: R,
        phase: ph,
        sway: 0.07,
        groundY: 0,
      });
    }
    // aerial roots: a curtain of thin strands, some grown into pillars
    const nRoots = Math.round(150 * this.density);
    let pillars = 0;
    for (let i = 0; i < nRoots; i++) {
      const h = hangFrom[rng.int(0, hangFrom.length - 1)];
      const p = h.p.clone().add(V(rng.range(-0.3, 0.3), -h.r * 0.8, rng.range(-0.3, 0.3)));
      if (pillars < 6 && p.y < 9 && Math.hypot(p.x - x, p.z - z) > 2.6) {
        // a prop root: a few strands that reached the ground years ago and
        // fused, twisting round each other, thickening and flaring at the foot
        pillars++;
        const top = p.y + 0.2;
        const lean = V(rng.range(-0.35, 0.35), 0, rng.range(-0.35, 0.35));
        const nS = rng.int(3, 5);
        const bw = rng.range(0.07, 0.11);
        const tw = rng.range(1.2, 2.6) * (rng.chance(0.5) ? 1 : -1);
        const s0 = rng.range(0, Math.PI * 2);
        for (let k = 0; k < nS; k++) {
          const sa = s0 + (k / nS) * Math.PI * 2;
          const sr = rng.range(0.045, 0.075);
          const pts = [];
          for (let j = 0; j <= 9; j++) {
            const t = j / 9; // 0 top .. 1 ground
            const y = top - (top + 0.15) * t;
            const spread = bw * (0.55 + 0.45 * t) + (t > 0.85 ? (t - 0.85) * 2.2 : 0);
            const aa = sa + t * tw;
            pts.push(V(
              p.x + lean.x * t + Math.sin(t * 4.3 + i) * 0.06 + Math.cos(aa) * spread,
              y,
              p.z + lean.z * t + Math.cos(t * 3.7 + i) * 0.06 + Math.sin(aa) * spread,
            ));
          }
          addTube(this.bark, pts, {
            radius: (t) => sr * (0.55 + 0.45 * t + (t > 0.88 ? (t - 0.88) * 3 : 0)),
            color: (t, c) => barkCol(1 - t, c, rng.range(0.86, 1.0)),
            seg: 5,
            vRepeat: 1.0,
          });
        }
        const foot = V(p.x + lean.x, 0, p.z + lean.z);
        this.colliders.push({ x: foot.x, z: foot.z, r: bw + 0.12 });
        continue;
      }
      const len = p.y * rng.range(0.2, rng.chance(0.3) ? 1.0 : 0.65);
      const pts = [];
      const segs = 6;
      const drift = V(rng.range(-0.2, 0.2), 0, rng.range(-0.2, 0.2));
      for (let k = 0; k <= segs; k++) {
        const t = k / segs;
        pts.push(V(p.x + drift.x * t * t + Math.sin(t * 7 + i) * 0.03, p.y - len * t, p.z + drift.z * t * t + Math.cos(t * 6 + i) * 0.03));
      }
      const rr = rng.range(0.008, 0.024);
      const shade = rng.range(0.8, 1.05);
      addTube(this.roots, pts, {
        radius: (t) => rr * (1 - 0.5 * t),
        color: (t, c) => c.setRGB(0.5, 0.42, 0.33).multiplyScalar(shade * (0.9 + 0.2 * t)),
        seg: 3,
        vRepeat: 1,
        phase: ph + i * 0.37,
        sway: (pp, t) => 0.01 + t * t * (0.05 + len * 0.025),
      });
    }
    this.colliders.push({ x, z, r: trunkR + 0.9 });
    this.cookies.push({ x, z, canopyY: branchY + 3.4, canopyR: R * 0.8, lean: [0, 0] });
  }

  // ---- dead tree ---------------------------------------------------------------------------
  deadTree({ x, z, h = 9, seed = 1 }) {
    const rng = new RNG(seed);
    const ph = x * 0.17 + z * 0.29;
    const r0 = rng.range(0.22, 0.32) * (h / 9);
    const lean = V(rng.range(-0.15, 0.15), 1, rng.range(-0.15, 0.15)).normalize();
    this._dLimb(rng, V(x, -0.2, z), lean, h * 0.36, r0, 0, ph);
    this.colliders.push({ x, z, r: r0 * 1.4 });
  }

  _dLimb(rng, p0, dir, len, r, depth, ph) {
    const pts = [];
    const N = 6;
    const d = dir.clone();
    const p = p0.clone();
    for (let i = 0; i <= N; i++) {
      pts.push(p.clone());
      d.add(V(rng.range(-0.14, 0.14), rng.range(-0.04, 0.08), rng.range(-0.14, 0.14))).normalize();
      p.addScaledVector(d, len / N);
    }
    const shade = rng.range(0.85, 1.05);
    addTube(this.bark, pts, {
      radius: (t) => Math.max(0.012, r * (1 - 0.45 * t)),
      color: (t, c) => c.setRGB(0.55, 0.52, 0.48).multiplyScalar(shade),
      seg: depth < 2 ? 7 : 4,
      vRepeat: 1.2,
      phase: ph,
      sway: (pp, t) => 0.003 * Math.pow(depth + t, 1.6),
    });
    if (depth >= 5 || r < 0.02) return;
    const end = pts[N];
    const kids = rng.chance(0.4) ? 3 : 2;
    for (let i = 0; i < kids; i++) {
      if (depth > 1 && rng.chance(0.18)) continue; // snapped off
      const from = i === 0 ? end : pts[rng.int(3, N - 1)];
      const cd = turn(d, rng.range(0.35, 0.9), rng.range(0, Math.PI * 2)).lerp(UP, 0.12).normalize();
      this._dLimb(rng, from, cd, len * rng.range(0.6, 0.8), r * (i === 0 ? 0.68 : 0.55), depth + 1, ph);
    }
  }

  // ---- a coconut trunk whose crown died and fell ----------------------------------------------
  palmStump({ x, z, h = 7, seed = 1 }) {
    const rng = new RNG(seed);
    const dir = rng.range(0, Math.PI * 2);
    const lean = rng.range(0.03, 0.12);
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const off = h * lean * (1.6 * t - 0.6 * t * t);
      pts.push(V(x + Math.cos(dir) * off, i === 0 ? -0.15 : h * t, z + Math.sin(dir) * off));
    }
    addTube(this.palm, pts, {
      radius: (t) => 0.16 + 0.03 * (1 - t) + 0.13 * Math.pow(Math.max(0, 1 - (t * h) / 0.7), 2) - (t > 0.97 ? (t - 0.97) * 3 : 0),
      color: (t, c) => c.setRGB(0.62, 0.6, 0.56).multiplyScalar(t > 0.93 ? 0.6 : 1),
      seg: 10,
      vRepeat: 1.15,
      phase: x,
      sway: (p, t) => t * t * 0.03,
    });
    this.colliders.push({ x, z, r: 0.3 });
  }

  build(shared, tex, foliageMats) {
    const out = new THREE.Group();
    out.name = 'makam-trees';
    if (!this.smooth.empty) out.add(swayMesh(this.smooth.build(), createSwayMaterial(shared, { map: tex.kambojaBark, key: 'kamboja-bark' }), { name: 'kamboja-branches' }));
    if (!this.bark.empty) out.add(swayMesh(this.bark.build(), createSwayMaterial(shared, { map: tex.bark, key: 'makam-bark', fade: true, fadeRange: [12, 20] }), { name: 'bark' }));
    if (!this.palm.empty) out.add(swayMesh(this.palm.build(), createSwayMaterial(shared, { map: tex.palmTrunk, key: 'palm-stump' }), { name: 'palm-trunks' }));
    if (!this.leaves.empty) {
      const m = createSwayMaterial(shared, { map: tex.leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide, flutter: 0.05, translucent: true, key: 'makam-leaves' });
      out.add(swayMesh(this.leaves.build(), m, { name: 'makam-leaves' }));
    }
    if (!this.flowers.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, translucent: true, key: 'kamboja-flowers' });
      out.add(swayMesh(this.flowers.build(), m, { name: 'flowers', cast: false }));
    }
    if (!this.roots.empty) out.add(swayMesh(this.roots.build(), createSwayMaterial(shared, { key: 'aerial-roots' }), { name: 'aerial-roots' }));
    if (this.crowns.count) {
      const crowns = this.crowns.build(foliageMats.material, foliageMats.depthMaterial);
      crowns.castShadow = false;
      crowns.receiveShadow = false;
      crowns.name = 'foliage';
      out.add(crowns);
    }
    return out;
  }
}
