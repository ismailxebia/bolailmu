import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { WEAR } from '../makam/materials.js';
import { Builder } from '../kampung/plants.js';

// The fishing village: stilt houses of painted planks under corrugated zinc,
// fish drying on bamboo racks, nets hung out on poles, a plank jetty out past
// the surf, a beach warung under thatch, a lighthouse on the rocks and bagan
// (lift-net platforms) far out at sea. Everything goes into one WearParts
// (merged per material) except the fish, the nets and the washing.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const paint = (rng, age = 0.6, planks = 0) => [age * rng.range(0.75, 1.15), planks, WEAR.PAINT, rng.next()];
const wood = (rng, age = 0.8) => [age, 0, WEAR.WOOD, rng.next()];
const woodAlong = (rng, age = 0.8) => [age, 1, WEAR.WOOD, rng.next()];

export const WALL_PASTELS = ['#7cc7c0', '#e9a6a1', '#f1d77a', '#9fcf9a', '#a9c5e8', '#f2efe4', '#e6b98a', '#c8b3dd'];
export const TRIMS = ['#f4f1e8', '#2f6f9e', '#3f7c5a', '#c2493b', '#f1d77a'];

// corrugated sheet: origin p0, across u (corrugations run along v), size
export function corrugated(p0, uDir, vDir, uLen, vLen, period = 0.11, amp = 0.014) {
  const n = new THREE.Vector3().crossVectors(uDir, vDir).normalize();
  // wind the sheet so its face points up (the outside of a roof)
  const flip = n.y < 0;
  if (flip) n.negate();
  const cols = Math.max(2, Math.round((uLen / period) * 4));
  const rows = 2;
  const pos = [];
  const idx = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = (i / cols) * uLen;
      const v = (j / rows) * vLen;
      const w = Math.sin((u / period) * Math.PI * 2) * amp;
      pos.push(
        p0.x + uDir.x * u + vDir.x * v + n.x * w,
        p0.y + uDir.y * u + vDir.y * v + n.y * w,
        p0.z + uDir.z * u + vDir.z * v + n.z * w,
      );
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      if (flip) idx.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
      else idx.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// gable roof of zinc over a box (local: ridge along x), both faces
export function zincRoof(W, rng, w, d, y0, rise, over, color, age) {
  const hw = w / 2 + over;
  const hd = d / 2 + over;
  const slope = Math.hypot(hd, rise);
  for (const s of [-1, 1]) {
    // from the ridge down to the eave
    const p0 = V(-hw, y0 + rise, 0);
    const vDir = V(0, -rise, s * hd).normalize();
    const uDir = V(1, 0, 0);
    const g = corrugated(p0, uDir, vDir, hw * 2, slope);
    W.add('zinc', g, color, [age, 0, WEAR.RUST, rng.next()]);
  }
  // ridge cap
  W.box('zinc', hw * 2 + 0.04, 0.05, 0.3, 0, y0 + rise + 0.02, 0, 0, color, [age, 0, WEAR.RUST, rng.next()]);
}

// ---- stilt house --------------------------------------------------------------------------
// h: { x, z, rot, w, d, stilt, color, trim, seed }; clothes: Builder for washing
export function buildStiltHouse(W, clothes, h) {
  const rng = new RNG(h.seed);
  const out = { lamps: [], glows: [], nets: [] };
  const local = new THREE.Matrix4().makeRotationY(h.rot).setPosition(h.x, h.y ?? 0, h.z);
  const toW = (lx, ly, lz) => V(lx, ly, lz).applyMatrix4(local);
  const { w, d } = h;
  const st = h.stilt;
  const wallH = 2.55;
  const age = rng.range(0.45, 0.85);
  const doorX = rng.range(-w * 0.18, w * 0.18);
  W.frame(local, () => {
    // stilts on stone footings
    for (const ix of [-1, 0, 1]) {
      for (const iz of [-1, 0, 1, 2]) {
        const x = (ix * w) / 2;
        const z = iz === 2 ? d / 2 + 1.4 : (iz * d) / 2;
        W.box('wear', 0.3, 0.18, 0.3, x, 0.06, z, rng.range(0, 1), '#8d8a82', [0.7, 0, WEAR.STONE, rng.next()]);
        W.box('wear', 0.14, st, 0.14, x, st / 2 + 0.12, z, 0, '#6e5f4c', wood(rng));
      }
    }
    // floor beams, floor, veranda deck
    W.span('wear', -w / 2 - 0.1, w / 2 + 0.1, st, st + 0.14, -d / 2 - 0.1, d / 2 + 1.5, '#7b6a54', wood(rng));
    // walls (planks), front/back with the door and windows set into them
    const wc = h.color;
    W.span('wear', -w / 2, w / 2, st + 0.14, st + 0.14 + wallH, -d / 2, -d / 2 + 0.07, wc, paint(rng, age, 1));
    W.span('wear', -w / 2, -w / 2 + 0.07, st + 0.14, st + 0.14 + wallH, -d / 2, d / 2, wc, paint(rng, age, 1));
    W.span('wear', w / 2 - 0.07, w / 2, st + 0.14, st + 0.14 + wallH, -d / 2, d / 2, wc, paint(rng, age, 1));
    W.span('wear', -w / 2, w / 2, st + 0.14, st + 0.14 + wallH, d / 2 - 0.07, d / 2, wc, paint(rng, age, 1));
    // gable ends
    const rise = 1.0 + rng.range(-0.1, 0.25);
    const y0 = st + 0.14 + wallH;
    for (const s of [-1, 1]) {
      const pts = [V(s * (w / 2 - 0.03), y0, -d / 2), V(s * (w / 2 - 0.03), y0, d / 2), V(s * (w / 2 - 0.03), y0 + rise, 0)];
      W.poly('wear', s > 0 ? [pts[0], pts[2], pts[1]] : pts, wc, paint(rng, age, 1), V(0, 0, 1), V(0, 1, 0));
    }
    const y = st + 0.14;
    // door, windows: dark openings with painted frames and shutters
    const trim = h.trim;
    const front = d / 2 + 0.01;
    W.box('wear', 0.86, 1.95, 0.04, doorX, y + 0.98, front, 0, '#2a2622', wood(rng, 0.5));
    // the door stands open, pushed in
    W.box('wear', 0.82, 1.9, 0.05, doorX - 0.41 + Math.cos(1.1) * 0.41, y + 0.97, front - Math.sin(1.1) * 0.41, -1.1, trim, paint(rng, age, 0));
    for (const fx of [-1, 1]) {
      W.box('wear', 0.08, 2.05, 0.08, doorX + fx * 0.47, y + 1.02, front + 0.02, 0, trim, paint(rng, age));
    }
    W.box('wear', 1.02, 0.1, 0.08, doorX, y + 2.05, front + 0.02, 0, trim, paint(rng, age));
    const winXs = [doorX - w * 0.3, doorX + w * 0.3].filter((x) => Math.abs(x) < w / 2 - 0.6);
    for (const wx of winXs) {
      W.box('wear', 0.8, 0.9, 0.04, wx, y + 1.45, front, 0, '#1c2226', [0.2, 0.5, WEAR.TILE, rng.next()]);
      W.box('wear', 0.92, 0.08, 0.08, wx, y + 1.95, front + 0.02, 0, trim, paint(rng, age));
      W.box('wear', 0.98, 0.07, 0.14, wx, y + 0.97, front + 0.05, 0, trim, paint(rng, age));
      // shutters swung open
      for (const s of [-1, 1]) W.box('wear', 0.42, 0.88, 0.035, wx + s * 0.68, y + 1.45, front + 0.06, s * 0.2, trim, paint(rng, age, 0));
      out.glows.push(toW(wx, y + 1.45, front + 0.12));
    }
    // side window
    W.box('wear', 0.04, 0.8, 0.75, w / 2 + 0.01, y + 1.45, -d * 0.1, 0, '#1c2226', [0.2, 0.5, WEAR.TILE, rng.next()]);
    W.box('wear', 0.08, 0.92, 0.08, w / 2 + 0.03, y + 1.45, -d * 0.1 - 0.42, 0, trim, paint(rng, age));
    W.box('wear', 0.08, 0.92, 0.08, w / 2 + 0.03, y + 1.45, -d * 0.1 + 0.42, 0, trim, paint(rng, age));
    // veranda railing and steps
    for (let k = 0; k <= 6; k++) {
      const x = -w / 2 + (k / 6) * w;
      if (Math.abs(x - doorX) < 0.55) continue;
      W.box('wear', 0.07, 0.85, 0.07, x, y + 0.43, d / 2 + 1.45, 0, trim, paint(rng, age));
    }
    W.span('wear', -w / 2, doorX - 0.55, y + 0.8, y + 0.87, d / 2 + 1.41, d / 2 + 1.49, trim, paint(rng, age));
    W.span('wear', doorX + 0.55, w / 2, y + 0.8, y + 0.87, d / 2 + 1.41, d / 2 + 1.49, trim, paint(rng, age));
    for (let k = 0; k < 4; k++) {
      const sy = y - (k + 1) * (st / 4.4);
      W.box('wear', 0.95, 0.05, 0.26, doorX, sy, d / 2 + 1.62 + k * 0.24, 0, '#7b6a54', wood(rng));
    }
    for (const s of [-1, 1]) W.rod('wear', V(doorX + s * 0.48, y, d / 2 + 1.5), V(doorX + s * 0.48, 0.02, d / 2 + 2.6), 0.04, '#6e5f4c', wood(rng), 5);
    // veranda roof posts + roof
    for (const s of [-1, 1]) W.box('wear', 0.1, 2.4, 0.1, s * (w / 2 - 0.05), y + 1.2, d / 2 + 1.45, 0, trim, paint(rng, age));
    zincRoof(W, rng, w, d, y0 - 0.02, rise, 0.45, rng.pick(['#a6aaa8', '#9da3a2', '#b4ab98']), rng.range(0.4, 0.95));
    // a lean-to over the veranda
    const vr = corrugated(V(-w / 2 - 0.3, y + 2.45, d / 2 + 0.3), V(1, 0, 0), V(0, -0.3, 1.5).normalize(), w + 0.6, 1.6);
    W.add('zinc', vr, '#a6aaa8', [rng.range(0.5, 0.95), 0, WEAR.RUST, rng.next()]);
    // water drum and a bench in the yard
    W.cyl('wear', 0.29, 0.29, 0.88, 14, w / 2 + 0.6, 0.44, d / 2 + 0.5, rng.pick(['#2f6bb5', '#3a8f6a', '#d9d4c8']), [0.3, 0, WEAR.PAINT, rng.next()]);
    W.span('wear', -w / 2 + 0.3, -w / 2 + 1.9, 0.42, 0.47, d / 2 + 2.9, d / 2 + 3.25, '#7b6a54', woodAlong(rng));
    for (const s of [-1, 1]) W.box('wear', 0.06, 0.42, 0.3, -w / 2 + 1.1 + s * 0.65, 0.21, d / 2 + 3.07, 0, '#6e5f4c', wood(rng));
  });
  // washing line between two poles beside the house
  if (clothes && rng.chance(0.75)) {
    const a = toW(-w / 2 - 0.8, 0, d / 2 + 2.2);
    const b = toW(-w / 2 - 0.8, 0, -d / 2 + 0.5);
    W.rod('wear', a, a.clone().setY(2.0), 0.04, '#7b6a54', wood(rng), 5);
    W.rod('wear', b, b.clone().setY(2.0), 0.04, '#7b6a54', wood(rng), 5);
    hangWashing(clothes, a.clone().setY(1.95), b.clone().setY(1.95), rng);
  }
  out.lamps.push({ ...toW(0, 0, d / 2 + 1.2), s: 0.35 });
  out.porch = toW(doorX, st + 2.3, d / 2 + 1.0);
  return out;
}

// washing on a line: rectangles hanging from pegs, swaying
const CLOTH = ['#e8473f', '#f4f1e8', '#3f78c0', '#f1c84a', '#58a87a', '#e889b0', '#30353f', '#f0a050'];
export function hangWashing(B, a, b, rng) {
  const L = a.distanceTo(b);
  const dir = new THREE.Vector3().subVectors(b, a).normalize();
  const n = V(-dir.z, 0, dir.x);
  const c = new THREE.Color();
  let s = 0.25;
  while (s < L - 0.4) {
    const cw = rng.range(0.35, 0.8);
    const ch = rng.range(0.4, 0.9);
    const sag = 0.08 * Math.sin((Math.PI * (s + cw / 2)) / L);
    const p = a.clone().addScaledVector(dir, s);
    p.y -= sag;
    c.set(rng.pick(CLOTH)).multiplyScalar(rng.range(0.85, 1.05));
    const ph = rng.range(0, 6);
    const base = B.v;
    const cols = 3;
    const rows = 3;
    for (let r = 0; r <= rows; r++) {
      for (let i = 0; i <= cols; i++) {
        const q = p.clone().addScaledVector(dir, (i / cols) * cw);
        q.y -= (r / rows) * ch;
        const amp = 0.02 + (r / rows) * 0.12;
        B.vert(q.x, q.y, q.z, n.x, 0.2, n.z, i / cols, r / rows, c, ph, amp);
      }
    }
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < cols; i++) {
        const k = base + r * (cols + 1) + i;
        B.quad(k, k + 1, k + cols + 2, k + cols + 1);
      }
    }
    s += cw + rng.range(0.08, 0.3);
  }
}

// ---- fish drying racks (para-para ikan asin) ------------------------------------------------
export function buildFishRack(W, fish, { x, z, rot, len = 3.2, wid = 1.2, seed = 1 }) {
  const rng = new RNG(seed);
  const local = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
  const H = 0.85;
  W.frame(local, () => {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 0, 1]) {
        W.rod('wear', V((sx * wid) / 2, -0.1, (sz * len) / 2), V((sx * wid) / 2 + rng.range(-0.03, 0.03), H + 0.05, (sz * len) / 2), 0.03, '#c3ab72', wood(rng, 0.9), 5);
      }
      W.rod('wear', V((sx * wid) / 2, H, -len / 2 - 0.1), V((sx * wid) / 2, H, len / 2 + 0.1), 0.028, '#c3ab72', wood(rng, 0.9), 5);
    }
    for (let k = 0; k <= 5; k++) W.rod('wear', V(-wid / 2 - 0.05, H + 0.02, -len / 2 + (k / 5) * len), V(wid / 2 + 0.05, H + 0.02, -len / 2 + (k / 5) * len), 0.018, '#b39a62', wood(rng, 0.9), 4);
    // the woven tray
    W.span('wear', -wid / 2, wid / 2, H + 0.03, H + 0.05, -len / 2, len / 2, '#9c8a62', woodAlong(rng, 1));
  });
  // fish laid out in rows across the tray, side by side, the way they are
  // salted and turned on a para-para: lying on one flank, dark back, pale belly
  const FISH = [
    { back: '#4f5a5e', flank: '#c4c0ae', belly: '#e6dfcc' }, // kembung, fresh-salted
    { back: '#6e5a3a', flank: '#c7a96e', belly: '#e2cf9e' }, // sun-dried golden
    { back: '#5a5248', flank: '#b5ab96', belly: '#d9d0bc' }, // grey, crusted with salt
  ];
  const pal = FISH[seed % FISH.length];
  const cBack = new THREE.Color(pal.back);
  const cFlank = new THREE.Color(pal.flank);
  const cBelly = new THREE.Color(pal.belly);
  const fl = rng.range(0.15, 0.2);
  const cols = Math.floor((wid - 0.08) / (fl * 1.25));
  const pitch = fl * 0.42;
  const rows = Math.floor((len - 0.1) / pitch);
  const empty0 = rng.chance(0.5) ? rng.int(0, rows * 0.3) : 0; // one end left bare
  for (let ci = 0; ci < cols; ci++) {
    const lx = -wid / 2 + 0.04 + (ci + 0.5) * ((wid - 0.08) / cols);
    const flip = ci % 2 ? 1 : -1; // neighbouring columns head to tail
    for (let ri = empty0; ri < rows; ri++) {
      if (rng.chance(0.08)) continue;
      const lz = -len / 2 + 0.05 + (ri + 0.5) * pitch + rng.range(-0.008, 0.008);
      const p = V(lx + rng.range(-0.015, 0.015), H + 0.056, lz).applyMatrix4(local);
      const a = rot + (flip > 0 ? 0 : Math.PI) + rng.range(-0.12, 0.12);
      const L = fl * rng.range(0.88, 1.1);
      const shade = rng.range(0.86, 1.08);
      addFish(fish, p, a, L, rng.chance(0.5) ? 1 : -1, cBack, cFlank, cBelly, shade);
    }
  }
}

// one fish lying on its flank: a ridged body strip and a forked tail
const _fc = new THREE.Color();
function upTri(B, i, j, k) {
  const P = B.p;
  const ax = P[i * 3];
  const az = P[i * 3 + 2];
  const bx = P[j * 3] - ax;
  const bz = P[j * 3 + 2] - az;
  const cx = P[k * 3] - ax;
  const cz = P[k * 3 + 2] - az;
  if (bz * cx - bx * cz >= 0) B.tri(i, j, k);
  else B.tri(i, k, j);
}
function addFish(B, p, a, L, side, cBack, cFlank, cBelly, shade) {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const fw = L * 0.2;
  // u along the body (nose +), v across it; the back is on the +v side (or -v)
  const at = (u, v, y) => [p.x + ca * u - sa * v, p.y + y, p.z - sa * u - ca * v];
  const ST = [
    [0.5, 0.0],
    [0.38, 0.62],
    [0.18, 0.95],
    [-0.05, 1.0],
    [-0.25, 0.78],
    [-0.4, 0.42],
    [-0.47, 0.2],
  ];
  const nxS = -sa * side;
  const nzS = -ca * side;
  const rows = [];
  for (const [uf, wf] of ST) {
    const u = uf * L;
    const w = wf * fw;
    const ring = [];
    // back edge, ridge, belly edge
    for (const [vf, yf, col, nk] of [
      [1, 0, cBack, 1],
      [0.15, 0.32, cFlank, 0],
      [-1, 0, cBelly, -1],
    ]) {
      const [x, y, z] = at(u, vf * w * side, yf * w);
      _fc.copy(col).multiplyScalar(shade);
      const nx = nxS * nk * 0.6;
      const nz = nzS * nk * 0.6;
      const nl = Math.hypot(nx, 1, nz);
      ring.push(B.v);
      B.vert(x, y, z, nx / nl, 1 / nl, nz / nl, 0, 0, _fc, 0, 0);
    }
    rows.push(ring);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const r0 = rows[i];
    const r1 = rows[i + 1];
    for (let k = 0; k < 2; k++) {
      upTri(B, r0[k], r1[k], r1[k + 1]);
      upTri(B, r0[k], r1[k + 1], r0[k + 1]);
    }
  }
  // the forked tail, a shade darker and thin
  const t0 = B.v;
  _fc.copy(cFlank).lerp(cBack, 0.45).multiplyScalar(shade * 0.92);
  for (const [uf, vf] of [
    [-0.45, 0],
    [-0.66, 0.62],
    [-0.6, 0],
    [-0.66, -0.62],
  ]) {
    const [x, y, z] = at(uf * L, vf * fw * side, 0.003);
    B.vert(x, y, z, 0, 1, 0, 0, 0, _fc, 0, 0);
  }
  upTri(B, t0, t0 + 1, t0 + 2);
  upTri(B, t0, t0 + 2, t0 + 3);
}

// ---- nets hung out to dry on poles: returns drooping net panels ------------------------------
export function buildNetLine(W, { x0, z0, x1, z1, poles = 4, h = 1.9, seed = 1 }) {
  const rng = new RNG(seed);
  const panels = [];
  const P = [];
  for (let i = 0; i < poles; i++) {
    const t = i / (poles - 1);
    const p = V(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t);
    P.push(p);
    W.rod('wear', p.clone().setY(-0.2), p.clone().setY(h + 0.15), 0.045, '#8f7a58', wood(rng), 5);
  }
  for (let i = 0; i < poles - 1; i++) {
    const a = P[i];
    const b = P[i + 1];
    const seg = 6;
    const drop = rng.range(1.1, 1.6);
    for (let k = 0; k < seg; k++) {
      const t0 = k / seg;
      const t1 = (k + 1) / seg;
      const s0 = Math.sin(Math.PI * t0) * 0.35;
      const s1 = Math.sin(Math.PI * t1) * 0.35;
      const q0 = a.clone().lerp(b, t0);
      const q1 = a.clone().lerp(b, t1);
      const top0 = h - s0;
      const top1 = h - s1;
      panels.push([[q0.x, top0 - drop, q0.z], [q1.x, top1 - drop, q1.z], [q1.x, top1, q1.z], [q0.x, top0, q0.z], q0.distanceTo(q1) / 0.4, drop / 0.4]);
    }
  }
  return panels;
}

// ---- the jetty --------------------------------------------------------------------------------
// planks across two stringers on pairs of piles; a T-head with a shelter
export function buildJetty(W, { x, z0, z1, deck = 0.55, width = 1.8, seed = 4 }) {
  const rng = new RNG(seed);
  const piles = [];
  const lamps = [];
  const glows = [];
  const hw = width / 2;
  for (let z = z0; z >= z1; z -= 3) {
    for (const s of [-1, 1]) {
      const px = x + s * (hw + 0.05) + rng.range(-0.04, 0.04);
      const lean = rng.range(-0.04, 0.04);
      W.rod('wear', V(px, -4, z), V(px + lean, deck + 0.02, z), 0.12, '#5d5246', wood(rng, 1), 7);
      piles.push({ x: px, z, r: 0.12 });
    }
    W.span('wear', x - hw - 0.15, x + hw + 0.15, deck - 0.22, deck - 0.08, z - 0.08, z + 0.08, '#6a5c4c', woodAlong(rng));
  }
  for (const s of [-1, 1]) W.span('wear', x + s * hw - 0.07, x + s * hw + 0.07, deck - 0.12, deck - 0.02, z1 - 0.2, z0 + 0.2, '#6a5c4c', wood(rng));
  // planks with gaps, a few missing or replaced
  for (let z = z0; z > z1; z -= 0.24) {
    if (rng.chance(0.03)) continue;
    const fresh = rng.chance(0.08);
    W.box('wear', width + rng.range(0.05, 0.2), 0.045, 0.21, x + rng.range(-0.05, 0.05), deck + 0.02, z, rng.range(-0.02, 0.02), fresh ? '#a68a64' : '#8a7a66', fresh ? wood(rng, 0.3) : wood(rng, 0.9));
  }
  // railing on one side, lamp posts
  for (let z = z0 - 1.5; z > z1; z -= 2.5) W.box('wear', 0.07, 0.95, 0.07, x + hw, deck + 0.5, z, 0, '#6a5c4c', wood(rng));
  W.span('wear', x + hw - 0.04, x + hw + 0.04, deck + 0.9, deck + 0.96, z1 + 0.5, z0 - 1.5, '#6a5c4c', wood(rng));
  for (let z = z0 - 6; z > z1 + 2; z -= 15) {
    W.rod('wear', V(x - hw + 0.05, deck, z), V(x - hw + 0.05, deck + 2.6, z), 0.05, '#3c4a4e', [0.7, 0, WEAR.RUST, rng.next()], 6);
    W.box('wear', 0.2, 0.26, 0.2, x - hw + 0.05, deck + 2.7, z, 0, '#2d3436', [0.5, 0, WEAR.RUST, rng.next()]);
    glows.push({ x: x - hw + 0.05, y: deck + 2.64, z, color: '#ffe2a8', size: 1.4 });
    if (z > -48) lamps.push({ x: x - hw, z, s: 0.55 });
  }
  // T-head and its shelter
  const tz = z1;
  W.span('wear', x - 4.2, x + 4.2, deck - 0.02, deck + 0.04, tz - 2.2, tz + 1.4, '#857462', woodAlong(rng));
  for (const sx of [-4, -1.5, 1.5, 4]) for (const sz of [-2, 1.2]) W.rod('wear', V(x + sx, -4, tz + sz), V(x + sx, deck, tz + sz), 0.13, '#5d5246', wood(rng, 1), 7);
  for (const sx of [-1.4, 1.4]) for (const sz of [-1.6, 0.9]) W.box('wear', 0.1, 2.2, 0.1, x + sx, deck + 1.1, tz + sz, 0, '#6a5c4c', wood(rng));
  const roof = corrugated(V(x - 1.8, deck + 2.25, tz - 2.0), V(1, 0, 0), V(0, -0.25, 1).normalize(), 3.6, 3.3);
  W.add('zinc', roof, '#a8aaa6', [0.8, 0, WEAR.RUST, rng.next()]);
  W.span('wear', x - 1.2, x + 1.2, deck + 0.42, deck + 0.48, tz - 1.5, tz - 1.15, '#7b6a54', woodAlong(rng));
  glows.push({ x, y: deck + 2.05, z: tz - 0.4, color: '#ffe2a8', size: 1.6 });
  return { piles, lamps, glows };
}

// ---- warung pantai ----------------------------------------------------------------------------
export function buildWarung(W, { x, z, rot, seed = 7 }) {
  const rng = new RNG(seed);
  const local = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
  const toW = (lx, ly, lz) => V(lx, ly, lz).applyMatrix4(local);
  W.frame(local, () => {
    const w = 3.4;
    const d = 2.6;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) W.rod('wear', V((sx * w) / 2, -0.1, (sz * d) / 2), V((sx * w) / 2, 2.35, (sz * d) / 2), 0.06, '#c3ab72', wood(rng, 0.9), 6);
    // counter of planks with a painted front
    W.span('wear', -w / 2, w / 2, 0, 0.95, d / 2 - 0.35, d / 2 - 0.25, '#3f9a8c', paint(rng, 0.7, 1));
    W.span('wear', -w / 2 - 0.05, w / 2 + 0.05, 0.95, 1.0, d / 2 - 0.5, d / 2 - 0.15, '#8a7356', woodAlong(rng));
    W.span('wear', -w / 2, w / 2, 0, 1.6, -d / 2, -d / 2 + 0.06, '#d9c79a', woodAlong(rng, 0.9));
    // jars of crackers on the counter
    for (let k = 0; k < 4; k++) W.cyl('wear', 0.1, 0.1, 0.26, 10, -w / 2 + 0.6 + k * 0.38, 1.13, d / 2 - 0.33, '#e9e3cf', [0.3, 0, WEAR.PAINT, rng.next()]);
    // strings of sachets hanging at the front (shampoo, coffee, snacks)
    const SACH = ['#e94e3c', '#f2c63c', '#3a7fd0', '#43a36b', '#f08a3a', '#9a5fc6', '#ffffff'];
    for (let s = 0; s < 6; s++) {
      const sx = -w / 2 + 0.35 + s * 0.52;
      for (let k = 0; k < 5; k++) {
        W.box('wear', 0.12, 0.14, 0.012, sx, 2.05 - k * 0.15, d / 2 - 0.05, 0, rng.pick(SACH), [0.15, 0, WEAR.PAINT, rng.next()]);
      }
    }
    // thatched roof: three overlapping layers each side, ragged eaves
    for (const s of [-1, 1]) {
      for (let l = 0; l < 3; l++) {
        const y0 = 2.35 + 0.95 - l * 0.32;
        const zz = s * (0.15 + l * 0.75);
        W.box('thatch', w + 0.9, 0.12, 1.05, 0, y0 - 0.2, zz + s * 0.35, 0, rng.pick(['#9c7f50', '#a88a56', '#8c7048']), [1, 0, WEAR.WOOD, rng.next()], s * 0.42);
      }
    }
    W.box('thatch', w + 0.95, 0.16, 0.3, 0, 3.33, 0, 0, '#7f6540', [1, 0, WEAR.WOOD, rng.next()]);
    // stools and a long bench
    for (let k = 0; k < 3; k++) W.cyl('wear', 0.17, 0.14, 0.45, 12, -1 + k * 0.95, 0.22, d / 2 + 0.45, rng.pick(['#e94e3c', '#3a7fd0', '#43a36b']), [0.25, 0, WEAR.PAINT, rng.next()]);
    W.span('wear', -1.5, 1.5, 0.44, 0.49, d / 2 + 1.5, d / 2 + 1.85, '#7b6a54', woodAlong(rng));
    for (const sx of [-1.3, 1.3]) W.box('wear', 0.07, 0.44, 0.3, sx, 0.22, d / 2 + 1.68, 0, '#6e5f4c', wood(rng));
    // a crate of young coconuts
    W.span('wear', w / 2 + 0.2, w / 2 + 0.9, 0, 0.35, -0.3, 0.4, '#8a7356', woodAlong(rng));
    for (let k = 0; k < 5; k++) {
      const g = new THREE.SphereGeometry(0.13, 8, 6);
      g.scale(1, 1.15, 1);
      g.translate(w / 2 + 0.38 + (k % 3) * 0.22, 0.45, -0.15 + Math.floor(k / 3) * 0.3);
      W.add('wear', g, '#6f9a35', [0.2, 0, WEAR.PAINT, rng.next()]);
    }
  });
  return {
    lamps: [{ ...toW(0, 0, 1.2), s: 0.6 }],
    glows: [{ ...toW(0, 2.2, 0.6), color: '#ffd9a0', size: 1.5 }],
  };
}

// ---- lighthouse on its rocks -----------------------------------------------------------------
export function buildLighthouse(W, { x, z, seed = 9 }) {
  const rng = new RNG(seed);
  const rocks = [];
  // the rocks: rough boulders, some in the water
  for (let k = 0; k < 16; k++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0.5, 6.5);
    const rx = x + Math.cos(a) * r;
    const rz = z + Math.sin(a) * r * 0.8;
    const s = rng.range(0.9, 2.2) * (1.2 - r / 10);
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const f = 0.75 + 0.45 * Math.abs(Math.sin(p.getX(i) * 3.1 + k) * Math.cos(p.getZ(i) * 2.7 + k * 0.7));
      p.setXYZ(i, p.getX(i) * f * s * 1.3, p.getY(i) * f * s * 0.75, p.getZ(i) * f * s);
    }
    g.computeVertexNormals();
    g.rotateY(rng.range(0, 6));
    g.translate(rx, -0.7 + s * 0.35, rz);
    W.add('wear', g, rng.pick(['#5f5a52', '#6b655b', '#57534d']), [0.8, 0, WEAR.STONE, rng.next()]);
    rocks.push({ x: rx, z: rz, r: s * 1.1 });
  }
  W.cyl('wear', 3.2, 3.6, 1.6, 18, x, 0.4, z, '#8f8a80', [0.7, 0, WEAR.STONE, rng.next()]);
  // the tower: tapering, white with red bands
  const H = 17;
  const bands = 7;
  for (let b = 0; b < bands; b++) {
    const y0 = 1.2 + (b / bands) * H;
    const y1 = 1.2 + ((b + 1) / bands) * H;
    const r0 = 1.9 - (b / bands) * 0.75;
    const r1 = 1.9 - ((b + 1) / bands) * 0.75;
    W.cyl('wear', r1, r0, y1 - y0, 20, x, (y0 + y1) / 2, z, b % 2 ? '#c8372d' : '#f2efe6', [0.45, 0, WEAR.PAINT, rng.next()], true);
  }
  const top = 1.2 + H;
  W.cyl('wear', 1.75, 1.75, 0.2, 20, x, top + 0.1, z, '#3a3f42', [0.6, 0, WEAR.RUST, rng.next()]);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    W.rod('wear', V(x + Math.cos(a) * 1.65, top + 0.2, z + Math.sin(a) * 1.65), V(x + Math.cos(a) * 1.65, top + 1.1, z + Math.sin(a) * 1.65), 0.025, '#3a3f42', [0.6, 0, WEAR.RUST, rng.next()], 4);
  }
  W.cyl('wear', 0.9, 0.9, 1.6, 16, x, top + 1.0, z, '#20282c', [0.2, 0.5, WEAR.TILE, rng.next()]);
  const cone = new THREE.ConeGeometry(1.15, 1.1, 16);
  cone.translate(x, top + 2.35, z);
  W.add('wear', cone, '#b3332a', [0.5, 0, WEAR.PAINT, rng.next()]);
  W.box('wear', 0.9, 1.9, 0.1, x, 2.15, z + 1.86, 0, '#2f5f86', [0.6, 1, WEAR.PAINT, rng.next()]);
  return { rocks, lamp: V(x, top + 1.0, z) };
}

// ---- bagan: a lift-net platform on bamboo stilts far out at sea ------------------------------------
export function buildBagan(W, { x, z, seed = 3 }) {
  const rng = new RNG(seed);
  const s = 4.5;
  const deck = 1.6;
  const glows = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      W.rod('wear', V(x + sx * s, -6, z + sz * s), V(x + sx * s * 0.96, deck + 2.6, z + sz * s * 0.96), 0.09, '#b39a62', wood(rng, 1), 6);
    }
  }
  W.span('wear', x - s, x + s, deck - 0.08, deck, z - 1.2, z + 1.2, '#9c8a62', woodAlong(rng));
  for (const sz of [-1, 1]) W.rod('wear', V(x - s - 0.4, deck, z + sz * s), V(x + s + 0.4, deck, z + sz * s), 0.06, '#b39a62', wood(rng), 5);
  for (const sx of [-1, 1]) W.rod('wear', V(x + sx * s, deck, z - s - 0.4), V(x + sx * s, deck, z + s + 0.4), 0.06, '#b39a62', wood(rng), 5);
  // little hut
  W.span('wear', x - 1, x + 1, deck, deck + 1.6, z - 0.9, z + 0.9, '#a88f68', woodAlong(rng));
  W.box('thatch', 2.6, 0.1, 2.4, x, deck + 1.75, z, 0, '#8c7048', [1, 0, WEAR.WOOD, rng.next()], 0.12);
  for (const [lx, lz] of [[-s * 0.6, -s * 0.6], [s * 0.6, -s * 0.6], [-s * 0.6, s * 0.6], [s * 0.6, s * 0.6], [0, -s * 0.8], [0, s * 0.8]]) {
    glows.push({ x: x + lx, y: deck + 0.6, z: z + lz, color: '#f4ffe8', size: 3.2 });
  }
  return { glows };
}

// ---- goals: white-painted posts, a fishing net -----------------------------------------------------
export function buildBeachGoals(W, F, seed = 12) {
  const rng = new RNG(seed);
  const panels = [];
  const gw = F.goalHalfWidth;
  const gh = F.goalHeight;
  const db = F.goalDepthBottom;
  const white = () => [0.75, 0, WEAR.PAINT, rng.next()];
  for (const s of [-1, 1]) {
    const x0 = s * F.halfLength;
    const xb = s * (F.halfLength + db);
    for (const z of [-gw, gw]) {
      W.box('wear', 0.11, gh + 0.25, 0.11, x0, (gh + 0.25) / 2 - 0.12, z, 0, '#f2efe6', white());
      W.rod('wear', V(x0, gh - 0.02, z), V(xb, -0.1, z), 0.035, '#8f7a58', wood(rng), 5);
    }
    W.box('wear', 0.1, 0.11, 2 * gw + 0.32, x0, gh + 0.02, 0, 0, '#f2efe6', white());
    W.rod('wear', V(xb, 0.04, -gw), V(xb, 0.04, gw), 0.035, '#8f7a58', wood(rng), 5);
    const A = [x0, gh, -gw];
    const B = [x0, gh, gw];
    const C = [xb, 0, gw];
    const D = [xb, 0, -gw];
    const slope = Math.hypot(db, gh);
    panels.push([D, C, B, A, (2 * gw) / 0.12 / 8, slope / 0.12 / 8]);
    for (const z of [-gw, gw]) panels.push([[x0, 0, z], [xb, 0, z], [x0, gh, z], [x0, gh, z], db / 0.12 / 8, gh / 0.12 / 8]);
  }
  return panels;
}

// ---- odds and ends ----------------------------------------------------------------------------------
// coconut logs lying end to end (the far touchline's edge, a seat)
export function buildLogs(W, logs, seed = 21) {
  const rng = new RNG(seed);
  for (const l of logs) {
    const a = V(l.x0, l.y ?? 0.12, l.z0);
    const b = V(l.x1, l.y ?? 0.12, l.z1);
    W.rod('wear', a, b, l.r ?? 0.16, rng.pick(['#7d7366', '#857a6b', '#6e665b']), [0.9, 1, WEAR.WOOD, rng.next()], 9);
  }
}

// hammock: a striped sling between two posts / trunks
export function buildHammock(B, a, b, rng) {
  const cols = 20;
  const rows = 10;
  const dir = new THREE.Vector3().subVectors(b, a);
  const L = dir.length();
  dir.normalize();
  const side = V(-dir.z, 0, dir.x);
  const c = new THREE.Color();
  // woven stripes running the length, two rows of vertices to a stripe
  const STRIPES = ['#d8473b', '#f2c94a', '#2f7fbf', '#f2efe6', '#3d9a6a'];
  const s0 = rng.int(0, STRIPES.length - 1);
  const base = B.v;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows - 0.5;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const sag = Math.sin(Math.PI * u) * 0.95;
      // gathered at the ends, opening into a cradle in the middle
      const wid = Math.pow(Math.sin(Math.PI * u), 0.7) * 0.62 + 0.03;
      const p = a.clone().addScaledVector(dir, u * L).addScaledVector(side, v * wid);
      p.y -= sag - 4 * v * v * wid * 0.42;
      c.set(STRIPES[(s0 + (r >> 1)) % STRIPES.length]).multiplyScalar(0.92 + 0.08 * Math.cos(u * 40));
      B.vert(p.x, p.y, p.z, 0, 1, 0, u, r / rows, c, 0.3, 0.06 * Math.sin(Math.PI * u));
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      const k = base + r * (cols + 1) + i;
      // wound to face up: (side) x (dir) points +y
      B.quad(k, k + cols + 1, k + cols + 2, k + 1);
    }
  }
}

export function newClothBuilder() {
  return new Builder();
}
