import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { Builder, addTube, addLeaf, createSwayMaterial, swayMesh } from '../kampung/plants.js';
import { FoliageBuilder } from '../foliage.js';
import { groundHeight } from './coast.js';

// Shore plants, all real geometry:
//  * pandan laut: a ringed trunk on stilt roots, forking into branches that
//    end in screw-like spirals of long keeled strap leaves (old ones yellow,
//    dead ones hanging in a skirt), sometimes an orange fruit;
//  * katang-katang: runners crawling over the dune with folded, notched
//    leaves on short stalks and purple trumpet flowers;
//  * ketapang: the pagoda tree, whorls of level branches ending in rosettes
//    of big leaves, a few gone red;
//  * bakau (mangrove): a dark dense crown on arching stilt roots in the water;
//  * cemara laut (casuarina): tall, thin, wispy, behind the village.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const GOLDEN = 2.39996;
const _c = new THREE.Color();
const _c2 = new THREE.Color();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();

function basis(d) {
  const a = Math.abs(d.y) < 0.9 ? UP : V(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(d, a).normalize();
  const v = new THREE.Vector3().crossVectors(d, u).normalize();
  return [u, v];
}
function turn(d, spread, around) {
  const [u, v] = basis(d);
  _w.copy(u).multiplyScalar(Math.cos(around)).addScaledVector(v, Math.sin(around));
  return d.clone().multiplyScalar(Math.cos(spread)).addScaledVector(_w, Math.sin(spread)).normalize();
}

export class CoastPlants {
  constructor(density = 1) {
    this.density = density;
    this.ringed = new Builder(); // pandan trunks (ringed palm-trunk texture)
    this.bark = new Builder(); // ketapang, mangrove, casuarina wood
    this.straps = new Builder(); // pandan leaves + fruit (vertex colour)
    this.leaves = new Builder(); // ketapang leaves (atlas)
    this.creepers = new Builder(); // katang-katang runners and leaves
    this.flowers = new Builder();
    this.crowns = new FoliageBuilder(4242); // mangrove + casuarina canopies
    this.colliders = [];
    this.cookies = [];
  }

  // ---- pandan laut ------------------------------------------------------------------------
  pandan({ x, z, h = 3.4, seed = 1 }) {
    const rng = new RNG(seed);
    const y0 = groundHeight(x, z);
    const ph = x * 0.31 + z * 0.23;
    const lean = V(rng.range(-0.25, 0.25), 1, rng.range(-0.25, 0.25)).normalize();
    const root = V(x, y0 + rng.range(0.7, 1.1), z);
    // stilt roots from the trunk's base into the sand
    const nr = rng.int(5, 8);
    for (let i = 0; i < nr; i++) {
      const a = (i / nr) * Math.PI * 2 + rng.range(-0.3, 0.3);
      const top = root.clone().addScaledVector(lean, rng.range(-0.35, 0.1));
      const rr = rng.range(0.45, 0.85);
      const foot = V(x + Math.cos(a) * rr, 0, z + Math.sin(a) * rr);
      foot.y = groundHeight(foot.x, foot.z) - 0.08;
      const mid = top.clone().lerp(foot, 0.5);
      mid.x += Math.cos(a) * 0.12;
      mid.z += Math.sin(a) * 0.12;
      const tone = rng.range(0.85, 1.05);
      addTube(this.ringed, [top, mid, foot], {
        radius: (t) => 0.035 + 0.012 * t,
        color: (t, c) => c.setRGB(0.66, 0.6, 0.52).multiplyScalar(tone * (0.85 + 0.15 * t)),
        seg: 5,
        vRepeat: 0.35,
      });
    }
    this._pandanLimb(rng, V(x, y0 - 0.1, z), lean, h * rng.range(0.5, 0.62), 0.085, 0, ph);
    this.colliders.push({ x, z, r: 0.55 });
  }

  _pandanLimb(rng, p0, dir, len, r, depth, ph) {
    const pts = [];
    const N = 5;
    const d = dir.clone();
    const p = p0.clone();
    for (let i = 0; i <= N; i++) {
      pts.push(p.clone());
      d.lerp(UP, 0.05).normalize();
      p.addScaledVector(d, len / N);
    }
    const tone = 0.95;
    const sway = (t) => 0.006 * Math.pow(depth + t, 1.6);
    addTube(this.ringed, pts, {
      radius: (t) => r * (1 - 0.18 * t),
      color: (t, c) => c.setRGB(0.68, 0.63, 0.56).multiplyScalar(tone),
      seg: depth ? 6 : 8,
      vRepeat: 0.5,
      phase: ph,
      sway: (pp, t) => sway(t),
    });
    const end = pts[N];
    if (depth >= 2 || (depth === 1 && rng.chance(0.4))) {
      this._screwTuft(rng, end, d, ph, sway(1.1));
      return;
    }
    const kids = rng.chance(0.5) ? 3 : 2;
    const a0 = rng.range(0, Math.PI * 2);
    for (let i = 0; i < kids; i++) {
      const cd = turn(d, rng.range(0.45, 0.8), a0 + (i / kids) * Math.PI * 2 + rng.range(-0.3, 0.3));
      this._pandanLimb(rng, end, cd, len * rng.range(0.55, 0.75), r * 0.72, depth + 1, ph);
    }
  }

  // a spiral tuft of long strap leaves; dead ones hang below
  _screwTuft(rng, tip, dir, ph, amp) {
    const n = Math.max(12, Math.round(rng.int(22, 30) * Math.sqrt(this.density)));
    const green = new THREE.Color(rng.pick(['#4f7a32', '#58823a', '#466f30']));
    const yellow = new THREE.Color('#c2b25a');
    const dead = new THREE.Color('#9a7a4e');
    for (let i = 0; i < n + 5; i++) {
      const isDead = i >= n;
      const yaw = i * GOLDEN * 1.02 + rng.range(-0.1, 0.1);
      const out = V(Math.cos(yaw), 0, Math.sin(yaw));
      const age = isDead ? 1 : i / n; // inner leaves young and upright
      const L = isDead ? rng.range(0.7, 1.0) : rng.range(0.85, 1.35) * (0.7 + 0.3 * age);
      const el0 = isDead ? -1.25 + rng.range(-0.2, 0.2) : THREE.MathUtils.lerp(1.25, 0.35, age) + rng.range(-0.1, 0.1);
      const droop = isDead ? 0.1 : THREE.MathUtils.lerp(0.4, 1.7, age) * rng.range(0.8, 1.2);
      const mid = [];
      const side = [];
      const p = tip.clone().addScaledVector(out, 0.03);
      p.y -= 0.04 + (isDead ? 0.08 : age * 0.08);
      const N = 7;
      for (let s = 0; s <= N; s++) {
        const t = s / N;
        mid.push(p.clone());
        const e = el0 - t * t * droop;
        p.addScaledVector(out, (Math.cos(e) * L) / N);
        p.y += (Math.sin(e) * L) / N;
        // a slight twist along the strap
        const tw = t * rng.range(-0.5, 0.5);
        side.push(V(-out.z, tw, out.x).normalize());
      }
      const w0 = rng.range(0.032, 0.042);
      const shade = rng.range(0.85, 1.08);
      const yell = isDead ? 1 : Math.max(0, age - 0.78) * 3.5 * rng.range(0.3, 1);
      addLeaf(this.straps, mid, side, {
        width: (t) => w0 * (t < 0.1 ? 0.7 + t * 3 : 1 - Math.pow(Math.max(0, t - 0.55) / 0.45, 1.6) * 0.95),
        // keeled: the edges fold down from the midrib
        drop: (t) => 0.012 * (1 - t * 0.6),
        color: (t, c) => {
          if (isDead) c.copy(dead).multiplyScalar(0.8 + 0.3 * t);
          else {
            c.copy(green).lerp(_c2.set('#a9bf62'), 0.25 * (1 - t) * (1 - age));
            c.lerp(yellow, Math.min(1, yell * (0.4 + t)));
            // dry brown tip
            if (t > 0.9) c.lerp(dead, (t - 0.9) * 6);
          }
          c.multiplyScalar(shade);
        },
        phase: ph,
        sway: (t) => amp + t * t * 0.07,
        lift: 0.25,
      });
    }
    // fruit: a heavy orange cone of wedges on a stalk, now and then
    if (rng.chance(0.3)) {
      const c0 = tip.clone().add(V(rng.range(-0.1, 0.1), -0.32, rng.range(-0.1, 0.1)));
      const g = new THREE.IcosahedronGeometry(0.15, 2);
      const pos = g.attributes.position;
      const ripe = rng.range(0, 1);
      for (let i = 0; i < pos.count; i++) {
        _u.fromBufferAttribute(pos, i);
        const bump = 1 + 0.08 * Math.abs(Math.sin(_u.x * 60) * Math.sin(_u.y * 60) * Math.sin(_u.z * 60));
        _u.multiplyScalar(bump);
        _u.y *= 1.25;
        pos.setXYZ(i, _u.x, _u.y, _u.z);
      }
      g.computeVertexNormals();
      const ng = g.index ? g.toNonIndexed() : g;
      const P = ng.attributes.position;
      const Nn = ng.attributes.normal;
      const base = this.straps.v;
      for (let i = 0; i < P.count; i++) {
        _c.set('#7a9a3a').lerp(_c2.set('#e0782c'), ripe * (0.6 + 0.4 * Math.max(0, -P.getY(i) / 0.18)));
        this.straps.vert(c0.x + P.getX(i), c0.y + P.getY(i), c0.z + P.getZ(i), Nn.getX(i), Nn.getY(i), Nn.getZ(i), 0, 0, _c, ph, amp);
      }
      for (let i = 0; i < P.count; i += 3) this.straps.tri(base + i, base + i + 1, base + i + 2);
      g.dispose();
      if (ng !== g) ng.dispose();
    }
  }

  // ---- katang-katang ----------------------------------------------------------------------
  // a runner over the sand from (x, z) heading `dir` (radians), length len
  creeper({ x, z, dir = 0, len = 4, seed = 1, flowers = 0.18, branch = true }) {
    if (len < 0.5) return;
    const rng = new RNG(seed);
    const pts = [];
    let a = dir;
    let px = x;
    let pz = z;
    const step = 0.12;
    const n = Math.round(len / step);
    for (let i = 0; i <= n; i++) {
      pts.push(V(px, groundHeight(px, pz) + 0.012, pz));
      a += rng.range(-0.3, 0.3);
      px += Math.cos(a) * step;
      pz += Math.sin(a) * step;
    }
    const ph = x * 0.5 + z * 0.3;
    addTube(this.creepers, pts, {
      radius: (t) => 0.007 * (1 - 0.4 * t),
      color: (t, c) => c.set('#93704e').lerp(_c2.set('#86a04a'), t),
      seg: 4,
      vRepeat: 1,
      phase: ph,
    });
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const t = i / pts.length;
      const fwd = _u.subVectors(pts[i], pts[i - 1]).normalize().clone();
      // leaves alternate sides, standing up off the runner
      const sd = i % 2 ? 1 : -1;
      const la = Math.atan2(fwd.z, fwd.x) + sd * rng.range(0.5, 1.4);
      const size = rng.range(0.06, 0.095) * (1.1 - 0.45 * t);
      const stalk = rng.range(0.03, 0.08) * (1.1 - 0.5 * t);
      this._katangLeaf(rng, p, la, size, stalk, ph);
      // a second, younger leaf at many nodes: the runners make a carpet
      if (rng.chance(0.55)) this._katangLeaf(rng, p, la - sd * rng.range(1.2, 2.2), size * rng.range(0.6, 0.85), stalk * 0.7, ph);
      if (rng.chance(flowers * (1 - t * 0.5))) this._trumpet(rng, p, la + sd * 1.2, ph);
      if (branch && i > 6 && rng.chance(0.04)) {
        this.creeper({ x: p.x, z: p.z, dir: Math.atan2(fwd.z, fwd.x) + sd * rng.range(0.6, 1.1), len: len * (1 - t) * rng.range(0.4, 0.7), seed: rng.int(1, 1e6), flowers, branch: false });
      }
    }
  }

  // notched, folded, glossy: a fan of rim points round the base of the blade
  _katangLeaf(rng, p, a, R, stalk, ph) {
    const B = this.creepers;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const base = V(p.x + ca * stalk * 0.35, p.y + stalk, p.z + sa * stalk * 0.35);
    // petiole
    addTube(B, [p, base], { radius: () => 0.003, color: (t, c) => c.set('#6f8a3a'), seg: 3, phase: ph, sway: (pp, t) => t * 0.004 });
    const tilt = rng.range(0.02, 0.32); // blade tips up from horizontal
    const fold = rng.range(0.25, 0.5);
    const tone = rng.range(0.85, 1.08);
    const K = 10;
    const ctr = B.vert(base.x + ca * R * 0.5, base.y + Math.sin(tilt) * R * 0.5, base.z + sa * R * 0.5, 0, 1, 0, 0, 0, _c.set('#4e7a2c').multiplyScalar(tone), ph, 0.008);
    const rim = [];
    for (let k = 0; k <= K; k++) {
      const th = -Math.PI + (k / K) * Math.PI * 2;
      // round, notched at the tip (th = 0), heart-shaped at the base
      let r = R * (0.62 + 0.12 * Math.cos(th));
      r *= 1 - 0.38 * Math.exp(-((th / 0.32) ** 2));
      r *= 1 - 0.2 * Math.exp(-(((Math.abs(th) - Math.PI) / 0.4) ** 2));
      const lx = 0.5 * R + Math.cos(th) * r; // along the leaf
      const ly = Math.sin(th) * r; // across
      const wx = base.x + ca * lx - sa * ly;
      const wz = base.z + sa * lx + ca * ly;
      const wy = base.y + Math.sin(tilt) * lx + Math.abs(ly) * fold;
      _c.set('#5f8f36').lerp(_c2.set('#86ad4a'), 0.4 + 0.3 * Math.sin(th * 3)).multiplyScalar(tone);
      // normal: up, tipped across by the fold
      const nside = Math.sign(ly) * fold;
      rim.push(B.vert(wx, wy, wz, sa * nside, 1, -ca * nside, 0, 0, _c, ph, 0.01));
    }
    for (let k = 0; k < K; k++) B.tri(ctr, rim[k + 1], rim[k]);
  }

  // a purple morning-glory trumpet, open to the sky
  _trumpet(rng, p, a, ph) {
    const B = this.flowers;
    const off = rng.range(0.04, 0.1);
    const o = V(p.x + Math.cos(a) * off, p.y + 0.01, p.z + Math.sin(a) * off);
    const dir = V(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize();
    const [u, v] = basis(dir);
    const H = rng.range(0.04, 0.055);
    const R = rng.range(0.03, 0.04);
    const S = 10;
    const rings = [
      [0, 0.004, '#f2e6c8'],
      [0.55, 0.008, '#6a1f5c'],
      [0.85, 0.55, '#b04a9a'],
      [1, 1, '#d17ac0'],
    ];
    const rows = [];
    for (const [ty, tr, col] of rings) {
      const row = [];
      for (let k = 0; k <= S; k++) {
        const th = (k / S) * Math.PI * 2;
        // five pleats in the rim
        const pr = tr === 1 ? 1 + 0.08 * Math.cos(th * 5) : 1;
        const r = (tr < 0.1 ? tr : R * tr) * pr;
        _w.copy(u).multiplyScalar(Math.cos(th) * r).addScaledVector(v, Math.sin(th) * r).addScaledVector(dir, H * ty);
        _c.set(col).multiplyScalar(rng.range(0.92, 1.05));
        // star of paler bands along the pleats
        if (ty >= 0.85) _c.lerp(_c2.set('#e8b4dc'), 0.3 * Math.max(0, Math.cos(th * 5)));
        const n = _u.copy(_w).normalize().multiplyScalar(0.5).addScaledVector(dir, 0.8).normalize();
        row.push(B.vert(o.x + _w.x, o.y + _w.y, o.z + _w.z, n.x, n.y, n.z, 0, 0, _c, ph, 0.006));
      }
      rows.push(row);
    }
    for (let r = 0; r < rows.length - 1; r++) {
      for (let k = 0; k < S; k++) B.quad(rows[r][k], rows[r][k + 1], rows[r + 1][k + 1], rows[r + 1][k]);
    }
  }

  // ---- ketapang ------------------------------------------------------------------------------
  // Ketapang grows in storeys: the leader stops, throws out a whorl of level
  // branches and grows on; each branch runs out flat, forks sideways and
  // turns its tips up. The crown ends up wider than it is tall, a stack of
  // leafy shelves with air between them (an umbrella, not a cone).
  ketapang({ x, z, h = 8, seed = 1, red = 0.12 }) {
    const rng = new RNG(seed);
    const y0 = groundHeight(x, z);
    const ph = x * 0.27 + z * 0.33;
    const lean = V(rng.range(-0.05, 0.05), 1, rng.range(-0.05, 0.05)).normalize();
    const H = h * 0.8; // the leader ends in the top storey
    const trunk = [];
    for (let i = 0; i <= 8; i++) trunk.push(V(x + lean.x * H * (i / 8), y0 - 0.15 + H * (i / 8), z + lean.z * H * (i / 8)));
    const r0 = 0.28 * (h / 8);
    addTube(this.bark, trunk, {
      radius: (t) => r0 * (1 - 0.65 * t) * (t < 0.08 ? 1.6 - t * 7.5 : 1),
      color: (t, c) => c.setRGB(0.44, 0.39, 0.34),
      seg: 9,
      vRepeat: 0.9,
      phase: ph,
      sway: (p, t) => t * t * 0.01,
    });
    // widest in the middle storeys: a low dome of shelves, not a cone
    const storeys = [
      [0.3, 0.5, 6],
      [0.43, 0.54, 5],
      [0.56, 0.5, 5],
      [0.68, 0.42, 5],
      [0.79, 0.3, 4],
    ];
    const yaw0 = rng.range(0, 6);
    storeys.forEach(([fy, fr, nb], k) => {
      const y = (fy + rng.range(-0.025, 0.025)) * h;
      const base = V(x + lean.x * y, y0 + y, z + lean.z * y);
      for (let b = 0; b < nb; b++) {
        // no tree keeps a perfect whorl: some limbs lost, some stunted
        if (k > 0 && rng.chance(0.14)) continue;
        const yaw = yaw0 + k * 0.7 + (b / nb) * Math.PI * 2 + rng.range(-0.4, 0.4);
        const d = V(Math.cos(yaw), rng.range(-0.03, 0.08), Math.sin(yaw)).normalize();
        this._ketaBranch(rng, base, d, fr * h * rng.range(0.66, 1.1), r0 * 0.45 * (1 - k * 0.13), 0, ph, red);
      }
    });
    // the leader's own tuft: a few short shoots fanning up from the top
    this._ketaRosette(rng, trunk[8], ph, 0.03, red, 1);
    for (let i = 0; i < 4; i++) {
      const a = yaw0 + i * 1.6;
      const tip = trunk[8].clone().add(V(Math.cos(a) * 0.7, 0.35, Math.sin(a) * 0.7));
      addTube(this.bark, [trunk[8], tip], { radius: (t) => r0 * 0.12 * (1 - 0.5 * t), color: (t, c) => c.setRGB(0.45, 0.4, 0.35), seg: 4, vRepeat: 0.4, phase: ph, sway: () => 0.03 });
      this._ketaRosette(rng, tip, ph, 0.04, red, 0.9);
    }
    this.colliders.push({ x, z, r: r0 * 1.3 });
    this.cookies.push({ x, z, canopyY: y0 + h * 0.6, canopyR: h * 0.48, lean: [0, 0] });
  }

  _ketaBranch(rng, p0, dir, len, r, depth, ph, red) {
    const S = 5;
    const pts = [p0.clone()];
    const d = dir.clone();
    const p = p0.clone();
    for (let i = 1; i <= S; i++) {
      // level, sagging a touch under the leaves, the tip turning up
      d.y += i < S - 1 ? -0.015 : 0.16;
      d.normalize();
      p.addScaledVector(d, len / S);
      pts.push(p.clone());
    }
    const sway = (t) => 0.008 * Math.pow(depth + t + 0.5, 1.5);
    addTube(this.bark, pts, {
      radius: (t) => r * (1 - 0.6 * t),
      color: (t, c) => c.setRGB(0.43, 0.38, 0.33),
      seg: depth ? 4 : 6,
      vRepeat: 0.8,
      phase: ph,
      sway: (pp, t) => sway(t),
    });
    // leaves only on the outer part: rosettes at the nodes and on short twigs
    const side = V(-d.z, 0, d.x);
    const from = depth ? 1 : 2;
    for (let i = from; i <= S; i++) {
      const t = i / S;
      this._ketaRosette(rng, pts[i], ph, sway(t), red, 0.8 + 0.25 * t);
      if (i < S && rng.chance(0.65)) {
        const s = i % 2 ? 1 : -1;
        const tl = Math.min(0.85, len * rng.range(0.15, 0.22));
        // twigs climb: each shelf gets some thickness
        const tip = pts[i].clone().addScaledVector(d, tl * 0.45).addScaledVector(side, s * tl * 0.75).add(V(0, tl * rng.range(0.3, 0.6), 0));
        addTube(this.bark, [pts[i], pts[i].clone().lerp(tip, 0.5).add(V(0, 0.02, 0)), tip], {
          radius: (tt) => r * 0.3 * (1 - 0.5 * tt),
          color: (tt, c) => c.setRGB(0.45, 0.4, 0.35),
          seg: 4,
          vRepeat: 0.5,
          phase: ph,
          sway: () => sway(t) + 0.01,
        });
        this._ketaRosette(rng, tip, ph, sway(t) + 0.01, red, 0.9);
      }
    }
    // fork sideways (both ways on the long lower branches) to fill the shelf
    if (depth < 1 && len > 1.2) {
      for (const s of [-1, 1]) {
        if (!rng.chance(len > 2.6 ? 0.9 : 0.55)) continue;
        const cd = d.clone().applyAxisAngle(UP, s * rng.range(0.6, 0.95));
        cd.y = 0.02;
        const at = rng.chance(0.5) ? 2 : 3;
        this._ketaBranch(rng, pts[at], cd.normalize(), len * (at === 2 ? 0.55 : 0.42), r * 0.6, depth + 1, ph, red);
      }
    }
  }

  // a rosette of big leaves splayed nearly flat round the twig tip. The leaf
  // outline is geometry (obovate: narrow at the stalk, broad and blunt at the
  // tip), so the crown is drawn without alpha testing and keeps early-z.
  _ketaRosette(rng, tip, ph, amp, red, scale = 1) {
    const n = Math.max(6, Math.round(rng.int(7, 10) * Math.min(1, scale) * Math.sqrt(this.density)));
    const yaw0 = rng.range(0, 6.3);
    for (let i = 0; i < n; i++) {
      const yaw = yaw0 + i * GOLDEN + rng.range(-0.2, 0.2);
      const out = V(Math.cos(yaw), 0, Math.sin(yaw));
      const inner = i / n;
      // the newest leaves in the middle stand up a little, older ones lie
      // out flat and the outermost droop
      const el = THREE.MathUtils.lerp(0.55, -0.05, inner) + rng.range(-0.1, 0.1);
      const L = rng.range(0.38, 0.5) * scale;
      const droop = THREE.MathUtils.lerp(0.1, 0.55, inner) * rng.range(0.7, 1.2);
      const mid = [];
      const side = [];
      const p = tip.clone().addScaledVector(out, 0.03);
      for (let s = 0; s <= 3; s++) {
        const t = s / 3;
        mid.push(p.clone());
        const e = el - t * t * droop;
        p.addScaledVector(out, (Math.cos(e) * L) / 3);
        p.y += (Math.sin(e) * L) / 3;
        side.push(V(-out.z, rng.range(-0.1, 0.1), out.x).normalize());
      }
      const isRed = rng.chance(red * 0.45 * (0.3 + inner));
      const shade = rng.range(0.84, 1.08);
      const lw = L * rng.range(0.27, 0.31);
      const base = isRed ? _c.set(rng.chance(0.5) ? '#b8401f' : '#cf6a24') : _c.set(inner < 0.25 ? '#6aa63a' : '#3f7d2a').lerp(_c2.set('#4f8f30'), rng.next() * 0.5);
      const col = base.clone().multiplyScalar(shade);
      const tipCol = col.clone().multiplyScalar(0.86);
      const OUTLINE = [0.12, 0.78, 1.0, 0.42];
      addLeaf(this.leaves, mid, side, {
        width: (t) => lw * OUTLINE[Math.round(t * 3)],
        drop: (t) => 0.012 + 0.02 * t,
        color: (t, c) => c.copy(col).lerp(tipCol, t),
        phase: ph,
        sway: (t) => amp + t * 0.03,
      });
    }
  }

  // ---- mangrove -------------------------------------------------------------------------------
  // Rhizophora: a crooked trunk held clear of the mud by prop roots that leave
  // it at many heights, knee outwards and plunge in (some forking again), limbs
  // carrying a dense dark dome, and a few drop roots hanging from the limbs.
  mangrove({ x, z, h = 5, seed = 1 }) {
    const rng = new RNG(seed);
    const y0 = groundHeight(x, z);
    const ph = x * 0.21 + z * 0.17;
    const lean = V(rng.range(-0.14, 0.14), 1, rng.range(-0.14, 0.14)).normalize();
    const base = V(x, y0 + 0.55, z);
    const trunkH = h * 0.5;
    const crook = rng.range(0, 6.3);
    const trunk = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const w = Math.sin(t * Math.PI) * 0.12;
      trunk.push(base.clone().addScaledVector(lean, trunkH * t).add(V(Math.cos(crook) * w, 0, Math.sin(crook) * w)));
    }
    const at = (t) => {
      const f = THREE.MathUtils.clamp(t, 0, 1) * 6;
      const i = Math.min(5, Math.floor(f));
      return trunk[i].clone().lerp(trunk[i + 1], f - i);
    };
    const r0 = 0.12 + h * 0.012;
    const barkTone = (c, tone) => c.setRGB(0.5, 0.45, 0.4).multiplyScalar(tone);
    addTube(this.bark, trunk, {
      radius: (t) => r0 * (1 - 0.4 * t) * (t < 0.1 ? 0.75 + t * 2.5 : 1),
      color: (t, c) => barkTone(c, 1),
      seg: 8,
      vRepeat: 0.8,
      phase: ph,
      sway: (p, t) => t * t * 0.006,
    });
    // prop roots: a cubic arch from the trunk out and down into the mud
    const bez = (p0, p1, p2, p3, t) => {
      const u = 1 - t;
      return p0.clone().multiplyScalar(u * u * u).addScaledVector(p1, 3 * u * u * t).addScaledVector(p2, 3 * u * t * t).addScaledVector(p3, t * t * t);
    };
    const root = (start, out, reach, lift, rad, tone, fork) => {
      const end = start.clone().addScaledVector(out, reach);
      end.y = groundHeight(end.x, end.z) - 0.2;
      const p1 = start.clone().addScaledVector(out, reach * 0.42).add(V(0, lift, 0));
      const p2 = start.clone().addScaledVector(out, reach * 0.9);
      p2.y = THREE.MathUtils.lerp(start.y + lift * 0.6, end.y, 0.25);
      const pts = [];
      for (let k = 0; k <= 8; k++) pts.push(bez(start, p1, p2, end, k / 8));
      addTube(this.bark, pts, {
        radius: (t) => rad * (1 - 0.35 * t),
        // darker and muddy where it meets the water
        color: (t, c) => barkTone(c, tone).lerp(_c2.setRGB(0.27, 0.25, 0.21), Math.max(0, t - 0.65) * 2.6),
        seg: 5,
        vRepeat: 0.6,
      });
      if (fork) {
        // a second root forking off the arch, reaching further
        const k = rng.int(3, 4);
        const side = out.clone().applyAxisAngle(UP, rng.range(-0.6, 0.6));
        root(pts[k], side, reach * rng.range(0.45, 0.7), rng.range(0.05, 0.2), rad * 0.7, tone * 0.95, false);
      }
    };
    const nr = rng.int(12, 16);
    const a0 = rng.range(0, 6.3);
    for (let i = 0; i < nr; i++) {
      const a = a0 + i * GOLDEN + rng.range(-0.2, 0.2);
      const out = V(Math.cos(a), 0, Math.sin(a));
      const s = Math.pow(rng.next(), 1.4) * 0.5;
      const start = at(s).addScaledVector(out, r0 * 0.6);
      const reach = rng.range(1.0, 1.9) * (0.8 + s * 1.6);
      root(start, out, reach, rng.range(0.25, 0.6), 0.045 + 0.035 * (1 - s), rng.range(0.85, 1.05), rng.chance(0.4));
    }
    // the crown: a dome of clumps, each carried by its own limb
    const R = h * 0.5;
    const top = trunk[6];
    const C = top.clone().add(V(0, R * 0.3, 0));
    const leaf = new THREE.Color(rng.pick(['#2c5228', '#30582a', '#284c26']));
    const tipC = new THREE.Color('#6a9a3e');
    const clump = (cx, cy, cz, r) =>
      this.crowns.clump({
        cx,
        cy,
        cz,
        r,
        squash: 0.66,
        n: Math.round((8 * r * r + 8) * this.density),
        sizeMin: 0.5,
        sizeMax: 0.85,
        leaf,
        tip: tipC,
        canopyCenter: [C.x, C.y, C.z],
        canopyR: R,
        phase: ph,
        sway: 0.05,
        groundY: y0,
      });
    clump(C.x, C.y + R * 0.22, C.z, R * 0.58);
    const nl = rng.int(5, 6);
    const b0 = rng.range(0, 6.3);
    for (let i = 0; i < nl; i++) {
      const a = b0 + (i / nl) * Math.PI * 2 + rng.range(-0.25, 0.25);
      const out = V(Math.cos(a), 0, Math.sin(a));
      const target = C.clone().addScaledVector(out, R * rng.range(0.55, 0.72)).add(V(0, R * rng.range(-0.2, 0.08), 0));
      const from = at(rng.range(0.62, 0.95));
      const mid = from.clone().lerp(target, 0.5).add(V(0, rng.range(0.1, 0.35), 0));
      const pts = [];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        const q = from.clone().lerp(mid, t).lerp(mid.clone().lerp(target, t), t);
        pts.push(q);
      }
      addTube(this.bark, pts, {
        radius: (t) => r0 * 0.55 * (1 - 0.65 * t),
        color: (t, c) => barkTone(c, 0.95),
        seg: 5,
        vRepeat: 0.7,
        phase: ph,
        sway: (p, t) => 0.006 + t * 0.012,
      });
      clump(target.x, target.y, target.z, R * rng.range(0.42, 0.55));
      // a drop root hanging from the limb, some already in the mud
      if (rng.chance(0.55)) {
        const hang = pts[2].clone();
        const gy = groundHeight(hang.x, hang.z);
        const reach = rng.chance(0.5) ? hang.y - gy + 0.15 : (hang.y - gy) * rng.range(0.35, 0.6);
        const drop = [];
        for (let k = 0; k <= 4; k++) drop.push(hang.clone().add(V(Math.sin(k * 1.3 + a) * 0.03, -reach * (k / 4), Math.cos(k * 1.1 + a) * 0.03)));
        addTube(this.bark, drop, { radius: (t) => 0.018 * (1 - 0.3 * t), color: (t, c) => barkTone(c, 0.9), seg: 4, vRepeat: 0.5, phase: ph, sway: (p, t) => 0.012 });
      }
    }
    this.colliders.push({ x, z, r: 1.6 });
    this.cookies.push({ x, z, canopyY: C.y, canopyR: R, lean: [0, 0] });
  }

  // ---- cemara laut ------------------------------------------------------------------------------
  casuarina({ x, z, h = 13, seed = 1 }) {
    const rng = new RNG(seed);
    const y0 = groundHeight(x, z);
    const ph = x * 0.19 + z * 0.13;
    const bend = V(rng.range(-0.08, 0.08), 0, rng.range(-0.08, 0.08));
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(V(x + bend.x * h * t * t, y0 - 0.1 + h * t, z + bend.z * h * t * t));
    }
    addTube(this.bark, pts, { radius: (t) => 0.2 * (1 - 0.8 * t), color: (t, c) => c.setRGB(0.48, 0.42, 0.38), seg: 7, vRepeat: 0.7, phase: ph, sway: (p, t) => t * t * 0.05 });
    // narrow, ragged cone of wispy grey-green clumps with gaps
    const leaf = new THREE.Color('#3f5a3c');
    const tip = new THREE.Color('#7f9a6c');
    for (let k = 0; k < 9; k++) {
      const t = 0.3 + (k / 8) * 0.68;
      if (rng.chance(0.15)) continue;
      const c = pts[Math.min(8, Math.round(t * 8))];
      const r = (1 - t) * h * 0.24 + 0.5;
      const a = rng.range(0, 6.3);
      this.crowns.clump({
        cx: c.x + Math.cos(a) * r * 0.35,
        cy: c.y,
        cz: c.z + Math.sin(a) * r * 0.35,
        r,
        squash: 0.55,
        n: Math.round((6 * r * r + 6) * this.density),
        sizeMin: 0.6,
        sizeMax: 1.1,
        leaf,
        tip,
        canopyCenter: [x, y0 + h * 0.65, z],
        canopyR: h * 0.35,
        phase: ph,
        sway: 0.12,
        groundY: y0,
      });
    }
    this.colliders.push({ x, z, r: 0.3 });
  }

  build(shared, tex, foliageMats) {
    const out = new THREE.Group();
    out.name = 'coast-plants';
    if (!this.ringed.empty) out.add(swayMesh(this.ringed.build(), createSwayMaterial(shared, { map: tex.palmTrunk, key: 'pandan-trunk' }), { name: 'pandan-trunks' }));
    if (!this.bark.empty) out.add(swayMesh(this.bark.build(), createSwayMaterial(shared, { map: tex.bark, key: 'pesisir-bark', fade: true, fadeRange: [4, 8] }), { name: 'bark' }));
    if (!this.straps.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, flutter: 0.05, translucent: true, key: 'pandan-leaves' });
      out.add(swayMesh(this.straps.build(), m, { name: 'pandan-leaves' }));
    }
    if (!this.leaves.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, flutter: 0.05, translucent: true, key: 'ketapang-leaves' });
      // like the kampung crowns: the painted canopy cookie shades the ground
      out.add(swayMesh(this.leaves.build(), m, { name: 'ketapang-leaves', cast: false }));
    }
    if (!this.creepers.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, translucent: true, key: 'katang' });
      out.add(swayMesh(this.creepers.build(), m, { name: 'katang', cast: false }));
    }
    if (!this.flowers.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, translucent: true, key: 'katang-flowers' });
      out.add(swayMesh(this.flowers.build(), m, { name: 'katang-flowers', cast: false }));
    }
    if (this.crowns.count) {
      const crowns = this.crowns.build(foliageMats.material, foliageMats.depthMaterial);
      crowns.castShadow = true;
      crowns.receiveShadow = false;
      crowns.name = 'foliage';
      out.add(crowns);
    }
    return out;
  }
}

// lift everything a builder received since `from` by dy (palms built by the
// kampung factory stand at y = 0)
export function liftSince(B, from, dy) {
  for (let i = from; i < B.v; i++) B.p[i * 3 + 1] += dy;
}
