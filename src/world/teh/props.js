import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { WEAR } from '../makam/materials.js';
import { corrugated, zincRoof } from '../pesisir/village.js';

// Built things of the estate: the pickers' saung with its weighing post, the
// old tea factory (white walls, rows of louvred withering lofts under a rusty
// roof with a raised vent, a brick chimney), lamp posts, benches, and the
// pickers themselves among the rows.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const wood = (rng, age = 0.8) => [age, 0, WEAR.WOOD, rng.next()];
const woodAlong = (rng, age = 0.8) => [age, 1, WEAR.WOOD, rng.next()];
const paint = (rng, age = 0.6, planks = 0) => [age * rng.range(0.75, 1.15), planks, WEAR.PAINT, rng.next()];
const plaster = (rng, age = 0.7) => [age, 0, WEAR.PLASTER, rng.next()];
const BAMBOO = '#b9a066';
const BAMBOO_OLD = '#9d8a5c';

// ---- saung ------------------------------------------------------------------------------------
// open hut on bamboo posts, a raised bamboo floor, a steep thatched roof;
// local: ridge along x, front (+z) open towards the pitch
export function buildSaung(W, { x, z, y = 0, rot = 0, seed = 3 }) {
  const rng = new RNG(seed);
  const out = { glows: [], lamps: [] };
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z);
  const toW = (lx, ly, lz) => V(lx, ly, lz).applyMatrix4(m);
  const w = 3.6;
  const d = 2.7;
  const floor = 0.55;
  const eave = 2.15;
  const ridge = 3.35;
  W.frame(m, () => {
    // posts on stone footings
    for (const sx of [-1, 0, 1]) {
      for (const sz of [-1, 1]) {
        const px = (sx * w) / 2;
        const pz = (sz * d) / 2;
        W.box('wear', 0.28, 0.16, 0.28, px, 0.04, pz, rng.range(0, 1), '#8d8a82', [0.8, 0, WEAR.STONE, rng.next()]);
        W.rod('wear', V(px, 0.1, pz), V(px + rng.range(-0.02, 0.02), eave + 0.05, pz), 0.065, BAMBOO_OLD, wood(rng, 0.6), 7);
      }
    }
    // floor frame and slats
    for (const sz of [-1, 1]) W.rod('wear', V(-w / 2 - 0.15, floor, (sz * d) / 2), V(w / 2 + 0.15, floor, (sz * d) / 2), 0.06, BAMBOO_OLD, wood(rng, 0.7), 6);
    for (const sx of [-1, 0, 1]) W.rod('wear', V((sx * w) / 2, floor - 0.02, -d / 2 - 0.1), V((sx * w) / 2, floor - 0.02, d / 2 + 0.1), 0.055, BAMBOO_OLD, wood(rng, 0.7), 6);
    for (let k = 0; k < 24; k++) {
      const zz = -d / 2 + 0.06 + (k / 23) * (d - 0.12);
      W.rod('wear', V(-w / 2 + 0.05, floor + 0.06, zz), V(w / 2 - 0.05, floor + 0.06, zz + rng.range(-0.01, 0.01)), 0.045, k % 5 === 0 ? BAMBOO_OLD : BAMBOO, woodAlong(rng, 0.5), 5);
    }
    // a low back wall of woven bamboo (bilik)
    W.span('wear', -w / 2, w / 2, floor + 0.1, floor + 0.95, -d / 2 - 0.02, -d / 2 + 0.03, '#b89f6a', [0.6, 1, WEAR.WOOD, rng.next()]);
    // eave beams, ridge
    for (const sz of [-1, 1]) W.rod('wear', V(-w / 2 - 0.4, eave, (sz * d) / 2), V(w / 2 + 0.4, eave, (sz * d) / 2), 0.06, BAMBOO_OLD, wood(rng), 6);
    W.rod('wear', V(-w / 2 - 0.5, ridge, 0), V(w / 2 + 0.5, ridge, 0), 0.07, BAMBOO_OLD, wood(rng), 6);
    for (const sx of [-1, 1]) {
      W.rod('wear', V((sx * w) / 2, eave, -d / 2), V((sx * w) / 2, ridge, 0), 0.05, BAMBOO_OLD, wood(rng), 5);
      W.rod('wear', V((sx * w) / 2, eave, d / 2), V((sx * w) / 2, ridge, 0), 0.05, BAMBOO_OLD, wood(rng), 5);
    }
    // thatch: layered slabs down each side, a little ragged at the eaves
    const pitch = Math.atan2(ridge - eave, d / 2);
    const slopeL = Math.hypot(ridge - eave, d / 2) + 0.75;
    for (const sz of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const t = k / 3;
        const len = slopeL * (0.42 + 0.0 * t);
        const cy = ridge - (Math.sin(pitch) * slopeL * (0.18 + 0.27 * t)) + 0.16 - 0.04 * k;
        const cz = sz * Math.cos(pitch) * slopeL * (0.2 + 0.27 * t);
        const col = new THREE.Color('#7a6a4a').multiplyScalar(0.9 + 0.12 * rng.next() - 0.05 * k);
        W.box('wear', w + 1.1 + rng.range(-0.06, 0.06), 0.16, len, rng.range(-0.04, 0.04), cy, cz, 0, col, [0.85, 1, WEAR.EARTH, rng.next()], -sz * pitch);
      }
    }
    W.box('wear', w + 1.15, 0.22, 0.45, 0, ridge + 0.12, 0, 0, '#5a4c36', [0.9, 1, WEAR.EARTH, rng.next()]);
    // on the floor: baskets, a kettle and glasses, a folded sarong
    for (let k = 0; k < 3; k++) {
      const bx = -w / 2 + 0.6 + k * 0.62;
      W.cyl('wear', 0.25, 0.2, 0.46, 12, bx, floor + 0.32, -d / 2 + 0.45, '#b48f55', [0.6, 1, WEAR.WOOD, rng.next()], true);
    }
    W.cyl('wear', 0.1, 0.12, 0.18, 10, 0.9, floor + 0.18, 0.2, '#3a3d40', [0.6, 0, WEAR.RUST, rng.next()]);
    W.box('wear', 0.5, 0.08, 0.35, 1.2, floor + 0.12, -0.3, 0.3, '#7a3c3a', paint(rng, 0.3));
    // caping hats hanging from the eave beam
    for (const cx of [-1.2, -0.7, 1.4]) {
      const g = new THREE.ConeGeometry(0.34, 0.17, 14, 1, true);
      g.translate(cx, eave - 0.2, d / 2 + 0.02);
      W.add('wear', g, '#d6bf8a', [0.5, 1, WEAR.WOOD, rng.next()]);
    }
    out.glows.push(toW(0.4, eave - 0.25, 0.2));
  });
  out.lamps.push({ ...toW(0, 0, 0.8), s: 0.4 });
  return out;
}

// the weighing post where the pickers bring their baskets: a bamboo tripod,
// a hanging scale, sacks of leaf waiting for the truck
export function buildWeighing(W, { x, z, y = 0, rot = 0, seed = 4 }) {
  const rng = new RNG(seed);
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z);
  W.frame(m, () => {
    const top = V(0, 2.5, 0);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + 0.4;
      W.rod('wear', V(Math.cos(a) * 1.0, -0.05, Math.sin(a) * 1.0), top.clone().add(V(Math.cos(a) * 0.08, 0.15, Math.sin(a) * 0.08)), 0.045, BAMBOO_OLD, wood(rng), 6);
    }
    W.rod('wear', V(0, 2.45, 0), V(0, 1.75, 0), 0.008, '#3b3b3b', [0.5, 0, WEAR.RUST, rng.next()], 4);
    W.cyl('wear', 0.07, 0.07, 0.26, 10, 0, 1.62, 0, '#9a9c98', [0.7, 0, WEAR.RUST, rng.next()]);
    W.cyl('wear', 0.26, 0.2, 0.36, 12, 0, 1.24, 0, '#b48f55', [0.6, 1, WEAR.WOOD, rng.next()], true);
    // leaf sacks (karung)
    for (let k = 0; k < 6; k++) {
      const g = new THREE.SphereGeometry(1, 10, 7);
      g.scale(0.36, 0.3, 0.5);
      g.rotateY(rng.range(-0.4, 0.4));
      g.translate(1.5 + (k % 3) * 0.7 + rng.range(-0.05, 0.05), 0.26 + Math.floor(k / 3) * 0.48, -0.3 + rng.range(-0.1, 0.1));
      W.add('wear', g, rng.pick(['#e9e4d6', '#ddd6c2', '#e4ddca']), [0.4, 1, WEAR.PLASTER, rng.next()]);
    }
  });
}

// ---- lamp post / bench ---------------------------------------------------------------------------
export function buildLampPost(W, { x, z, y = 0, rot = 0, seed = 5 }) {
  const rng = new RNG(seed);
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z);
  const toW = (lx, ly, lz) => V(lx, ly, lz).applyMatrix4(m);
  W.frame(m, () => {
    W.box('wear', 0.16, 4.3, 0.16, 0, 2.1, 0, 0, '#5e4c3a', wood(rng, 0.85));
    W.box('wear', 0.08, 0.08, 0.8, 0, 4.05, 0.36, 0, '#5e4c3a', wood(rng, 0.85));
    W.rod('wear', V(0, 3.55, 0.05), V(0, 4.0, 0.55), 0.03, '#5e4c3a', wood(rng), 4);
    const g = new THREE.ConeGeometry(0.22, 0.16, 12, 1, true);
    g.translate(0, 3.9, 0.72);
    W.add('wear', g, '#2f5a46', paint(rng, 0.7));
  });
  return { glow: toW(0, 3.8, 0.72), lamp: { ...toW(0, 0, 0.7), s: 0.85 } };
}

export function buildBench(W, { x, z, y = 0, rot = 0, seed = 6, len = 1.8 }) {
  const rng = new RNG(seed);
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z);
  W.frame(m, () => {
    for (let k = 0; k < 4; k++) W.rod('wear', V(-len / 2, 0.44, -0.12 + k * 0.08), V(len / 2, 0.44, -0.12 + k * 0.08), 0.035, k % 2 ? BAMBOO : BAMBOO_OLD, woodAlong(rng, 0.6), 5);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) W.rod('wear', V(sx * (len / 2 - 0.15), -0.05, sz * 0.14), V(sx * (len / 2 - 0.15), 0.42, sz * 0.12), 0.035, BAMBOO_OLD, wood(rng), 5);
    }
  });
}

// ---- the tea factory ---------------------------------------------------------------------------
// local: long axis x, front +z; returns glows (windows at night) and lamps
export function buildFactory(W, { x, z, y = 0, rot = 0, seed = 8 }) {
  const rng = new RNG(seed);
  const out = { glows: [], lamps: [], chimney: null };
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z);
  const toW = (lx, ly, lz) => V(lx, ly, lz).applyMatrix4(m);
  const L = 30;
  const D = 12;
  const g0 = 4.4; // ground floor
  const loft = 3.0;
  const H = g0 + loft * 2;
  const white = '#ece8dc';
  const green = '#2e5440';
  W.frame(m, () => {
    // stone plinth, walls
    W.span('wear', -L / 2 - 0.15, L / 2 + 0.15, -0.6, 0.55, -D / 2 - 0.15, D / 2 + 0.15, '#8a867c', [0.8, 0, WEAR.STONE, rng.next()]);
    W.span('wear', -L / 2, L / 2, 0.55, H, -D / 2, D / 2, white, plaster(rng, 0.75));
    // a darker band where the rain splashes, a cornice between the floors
    W.span('wear', -L / 2 - 0.02, L / 2 + 0.02, 0.55, 1.05, -D / 2 - 0.02, D / 2 + 0.02, '#c9c2b0', plaster(rng, 0.9));
    for (const yy of [g0, g0 + loft]) W.span('wear', -L / 2 - 0.08, L / 2 + 0.08, yy - 0.08, yy + 0.08, -D / 2 - 0.08, D / 2 + 0.08, '#d9d3c4', plaster(rng, 0.6));
    // ground floor: tall windows with white frames and green shutters, a big door
    const bays = 9;
    for (const side of [1, -1]) {
      const fz = side * (D / 2 + 0.01);
      for (let k = 0; k < bays; k++) {
        const wx = -L / 2 + 1.8 + (k * (L - 3.6)) / (bays - 1);
        if (side > 0 && k === 4) {
          // the loading door
          W.box('wear', 2.6, 3.2, 0.06, wx, 0.55 + 1.6, fz, 0, '#1e2422', [0.3, 0.5, WEAR.TILE, rng.next()]);
          W.box('wear', 1.3, 3.1, 0.05, wx - 1.9, 0.55 + 1.55, fz + side * 0.06, 0, green, paint(rng, 0.8, 1));
          out.glows.push(toW(wx, 2.0, fz + side * 0.2));
          continue;
        }
        W.box('wear', 1.15, 1.9, 0.05, wx, 2.55, fz, 0, '#1b2326', [0.2, 0.5, WEAR.TILE, rng.next()]);
        W.box('wear', 1.3, 0.1, 0.1, wx, 3.55, fz + side * 0.03, 0, white, paint(rng, 0.5));
        W.box('wear', 1.35, 0.08, 0.16, wx, 1.57, fz + side * 0.05, 0, white, paint(rng, 0.5));
        W.box('wear', 0.04, 1.9, 0.06, wx, 2.55, fz + side * 0.03, 0, white, paint(rng, 0.5));
        if (side > 0 && rng.chance(0.55)) out.glows.push(toW(wx, 2.5, fz + side * 0.2));
      }
      // withering lofts: long louvred bands
      for (const ly of [g0 + 0.5, g0 + loft + 0.5]) {
        const lh = loft - 1.0;
        W.box('wear', L - 1.6, lh, 0.05, 0, ly + lh / 2, fz, 0, '#1a2220', [0.2, 0.5, WEAR.TILE, rng.next()]);
        for (let k = 0; k < 7; k++) W.box('wear', L - 1.6, 0.05, 0.16, 0, ly + 0.15 + k * (lh - 0.25) / 6, fz + side * 0.06, 0, green, paint(rng, 0.85), side * 0.5);
        for (let k = 0; k <= 12; k++) W.box('wear', 0.1, lh + 0.1, 0.12, -L / 2 + 0.8 + (k * (L - 1.6)) / 12, ly + lh / 2, fz + side * 0.05, 0, white, paint(rng, 0.6));
        if (side > 0 && ly > g0 + 1) for (let k = 0; k < 4; k++) out.glows.push(toW(-L / 2 + 4 + k * 7.3 + rng.range(-1, 1), ly + lh / 2, fz + 0.2));
      }
    }
    // gable ends: small windows
    for (const side of [-1, 1]) {
      const fx = side * (L / 2 + 0.01);
      for (const wz of [-3, 0, 3]) W.box('wear', 0.05, 1.6, 0.9, fx, 2.6, wz, 0, '#1b2326', [0.2, 0.5, WEAR.TILE, rng.next()]);
      W.box('wear', 0.05, 1.4, 3.2, fx, g0 + loft + 1.4, 0, 0, '#1a2220', [0.2, 0.5, WEAR.TILE, rng.next()]);
      // the gable itself
      const rise = 3.0;
      const pts = [V(fx, H, -D / 2), V(fx, H, D / 2), V(fx, H + rise, 0)];
      W.poly('wear', side > 0 ? [pts[0], pts[2], pts[1]] : pts, white, plaster(rng, 0.8), V(0, 0, 1), V(0, 1, 0));
    }
    // the roof: rusty zinc, and a raised ventilator along the ridge
    zincRoof(W, rng, L, D, H - 0.02, 3.0, 0.7, '#8a5a40', 0.95);
    const vy = H + 3.0 - 0.3;
    W.span('wear', -L / 2 + 2, L / 2 - 2, vy, vy + 1.0, -1.1, 1.1, '#1a2220', [0.3, 0.5, WEAR.TILE, rng.next()]);
    for (let k = 0; k < 4; k++) for (const s of [-1, 1]) W.box('wear', L - 4, 0.05, 0.14, 0, vy + 0.15 + k * 0.24, s * 1.14, 0, '#6f5a48', [0.8, 0, WEAR.RUST, rng.next()], s * 0.5);
    W.frame(new THREE.Matrix4().makeTranslation(0, vy + 1.0, 0), () => zincRoof(W, rng, L - 4, 2.2, 0, 0.7, 0.35, '#7d533c', 0.95));
    // brick chimney at the back corner
    const cx = L / 2 - 3;
    const cz = -D / 2 - 1.6;
    W.span('wear', cx - 1.1, cx + 1.1, -0.6, 1.2, cz - 1.1, cz + 1.1, '#7d746a', [0.8, 0, WEAR.STONE, rng.next()]);
    W.cyl('wear', 0.62, 0.95, 19, 18, cx, 1.2 + 9.5, cz, '#8e5a45', [0.85, 0, WEAR.STONE, rng.next()]);
    W.cyl('wear', 0.72, 0.72, 0.4, 18, cx, 1.2 + 19, cz, '#6e4636', [0.9, 0, WEAR.STONE, rng.next()]);
    out.chimney = toW(cx, 20.6, cz);
    // a lean-to shed at the end with sacks and crates
    const sx = -L / 2 - 3.5;
    for (const pz of [-3, 3]) for (const px of [sx - 3, sx + 3]) W.box('wear', 0.16, 3.2, 0.16, px, 1.6, pz, 0, '#5e4c3a', wood(rng));
    W.add('zinc', corrugated(V(sx - 3.4, 3.4, -3.6), V(1, 0, 0), V(0, -0.14, 1).normalize(), 7.0, 7.3), '#9da3a2', [0.8, 0, WEAR.RUST, rng.next()]);
    for (let k = 0; k < 8; k++) {
      const g = new THREE.SphereGeometry(1, 10, 7);
      g.scale(0.4, 0.33, 0.55);
      g.translate(sx - 2 + (k % 4) * 0.85, 0.3 + Math.floor(k / 4) * 0.55, 1.5 + rng.range(-0.1, 0.1));
      W.add('wear', g, '#e3dcc8', [0.5, 1, WEAR.PLASTER, rng.next()]);
    }
    for (let k = 0; k < 3; k++) W.box('wear', 0.9, 0.7, 0.9, sx + 1 - k * 1.0, 0.35 + (k === 1 ? 0.7 : 0), -1.5, rng.range(-0.2, 0.2), '#8a6a48', wood(rng, 0.9));
    out.glows.push(toW(sx, 3.0, 0));
    // yard lamps
    for (const px of [-L / 2 + 4, L / 2 - 4]) {
      W.box('wear', 0.14, 5.2, 0.14, px, 2.6, D / 2 + 3.5, 0, '#4a4f4a', [0.8, 0, WEAR.RUST, rng.next()]);
      out.glows.push(toW(px, 5.1, D / 2 + 3.3));
      out.lamps.push({ ...toW(px, 0, D / 2 + 3.5), s: 1.1 });
    }
  });
  out.lamps.push({ ...toW(0, 0, D / 2 + 1.5), s: 0.8 });
  return out;
}

// ---- pickers -----------------------------------------------------------------------------------
// Women picking among the rows: sarong, long-sleeved kebaya, a scarf under the
// wide caping, the basket slung on the back, both hands on the plucking table
// (they move: a little plucking motion in the vertex shader).
const KEBAYA = ['#d9577a', '#3f78c0', '#7b5aa6', '#3a9a7a', '#e0a33c', '#c24a3a', '#e8e2d0', '#5a8fd0'];
const SARONG = ['#6a4a35', '#3d4a6a', '#5a3a4a', '#4a5a3a', '#7a5a3a'];
const SCARF = ['#f2efe6', '#e8b3c4', '#a9c5e8', '#f1d77a', '#d0d6c8'];

class PickBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.pick = [];
  }
  add(geo, matrix, color, pick = [0, 0, 0, 0]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(matrix);
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const c = new THREE.Color(color);
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(c.r, c.g, c.b);
      // weight grows towards the hands
      const w = pick[3] ? Math.min(1, Math.max(0, (p.getY(i) - pick[4]) / (pick[5] - pick[4]))) : 0;
      this.pick.push(pick[0], pick[1], pick[2], pick[3] * (pick[3] > 0 ? 1 - w : 0));
    }
    if (g !== geo) g.dispose();
    geo.dispose();
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPick', new THREE.Float32BufferAttribute(this.pick, 4));
    g.computeBoundingSphere();
    return g;
  }
}

function addPicker(B, p, rng) {
  const base = new THREE.Matrix4().makeRotationY(p.yaw).setPosition(p.x, p.y, p.z);
  const lean = p.lean ?? 0.32;
  const M = (fn) => fn(new THREE.Matrix4()).premultiply(base);
  const kebaya = rng.pick(KEBAYA);
  const sarong = rng.pick(SARONG);
  const skin = new THREE.Color('#8a5a3e').multiplyScalar(rng.range(0.85, 1.1));
  const phase = rng.range(0, 6.28);
  const fwd = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
  // sarong (hips down)
  B.add(new THREE.CylinderGeometry(0.17, 0.23, 0.86, 10), M((m) => m.makeTranslation(0, 0.43, 0)), sarong);
  // torso, bent forward from the hips
  const hip = new THREE.Matrix4().makeTranslation(0, 0.86, 0).multiply(new THREE.Matrix4().makeRotationX(lean));
  const T = (fn) => fn(new THREE.Matrix4()).premultiply(hip).premultiply(base);
  B.add(new THREE.CylinderGeometry(0.14, 0.17, 0.5, 10), T((m) => m.makeTranslation(0, 0.25, 0)), kebaya);
  // head with a scarf, the caping on top
  B.add(new THREE.SphereGeometry(0.105, 10, 8), T((m) => m.makeTranslation(0, 0.63, 0.02)), skin);
  B.add(new THREE.SphereGeometry(0.115, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), T((m) => m.makeTranslation(0, 0.635, 0.0).multiply(new THREE.Matrix4().makeRotationX(-0.35))), rng.pick(SCARF));
  B.add(new THREE.ConeGeometry(0.36, 0.2, 16), T((m) => m.makeTranslation(0, 0.77, 0.01).multiply(new THREE.Matrix4().makeRotationX(-lean * 0.6))), '#d8c08a');
  // basket on the back
  B.add(new THREE.CylinderGeometry(0.21, 0.17, 0.46, 12, 1, true), T((m) => m.makeTranslation(0, 0.3, -0.25).multiply(new THREE.Matrix4().makeRotationX(0.15))), '#b48f55');
  B.add(new THREE.CircleGeometry(0.2, 12).rotateX(-Math.PI / 2), T((m) => m.makeTranslation(0, 0.5, -0.22)), '#6f9a3a');
  // arms reaching for the table
  for (const s of [-1, 1]) {
    const sh = new THREE.Vector3(s * 0.16, 0.44, 0.02).applyMatrix4(hip).applyMatrix4(base);
    const hand = new THREE.Vector3(p.x, p.table, p.z).addScaledVector(fwd, 0.5).add(new THREE.Vector3(Math.cos(p.yaw) * s * 0.18, 0, -Math.sin(p.yaw) * s * 0.18));
    const dir = hand.clone().sub(sh);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(0.045, 0.055, len, 6);
    g.translate(0, -len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
    const m = new THREE.Matrix4().compose(sh, q, new THREE.Vector3(1, 1, 1));
    B.add(g, m, kebaya, [fwd.x, fwd.z, phase + s * 0.9, 1, hand.y, sh.y]);
    B.add(new THREE.SphereGeometry(0.045, 6, 5), new THREE.Matrix4().makeTranslation(hand.x, hand.y, hand.z), skin, [fwd.x, fwd.z, phase + s * 0.9, 1, hand.y + 1, hand.y + 2]);
  }
}

export function createPickers(list, shared, seed = 9) {
  const rng = new RNG(seed);
  const B = new PickBuilder();
  for (const p of list) addPicker(B, p, rng);
  const geo = B.build();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uTime = shared.uTime;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPick;\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  {
    float k = aPick.w;
    float t = uTime * 2.3 + aPick.z;
    // reach in, pinch, draw back: two quick plucks then a pause
    float pl = max(sin(t), 0.0) * (0.6 + 0.4 * sin(t * 0.37));
    transformed.xz += aPick.xy * pl * 0.07 * k;
    transformed.y += (pl - 0.4) * 0.04 * k;
  }`
      );
  };
  mat.customProgramCacheKey = () => 'teh-pickers-v1';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'pickers';
  return {
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
