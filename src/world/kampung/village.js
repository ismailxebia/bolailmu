import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { V3, X, Y, Z, setFrame, inFrame } from './kit.js';
import { addTube, addMesh } from './plants.js';

// Kampung buildings and street furniture, built into the shared kit:
//   P  (Parts)        — static pieces merged per material
//   S  (Builder)      — wind-swayed small things (clothes, sachets, cages)
//   F  (FoliageBuilder) — potted plants, bougainvillea, hedges
//   BB (Builder)      — static bamboo (culm material): benches, posts, fences
// Every building is made in a local frame: facade at z = 0 facing +z.

const DEG = Math.PI / 180;
const _c = new THREE.Color();
const rotY = (a) => new THREE.Matrix4().makeRotationY(a);
const at = (x, y, z, a = 0) => new THREE.Matrix4().makeRotationY(a).setPosition(x, y, z);

// ---- roofs ---------------------------------------------------------------------------

// gable: ridge along x over a w x d footprint (z 0..-d), eaves at height y1
function gableRoof(P, { w, d, y1, pitch, key, color, trim, oe = 0.55, os = 0.45, ridge, wallKey = 'wall', wallCol }) {
  const tp = Math.tan(pitch);
  const zc = -d / 2;
  const yr = y1 + (d / 2) * tp;
  const ye = y1 - oe * tp;
  const xa = -w / 2 - os;
  const xb = w / 2 + os;
  const slopeF = V3(0, -tp, 1).normalize();
  const slopeB = V3(0, -tp, -1).normalize();
  const sc = key === 'tile' ? [1.4, 2.0] : [1.6, 1.6];
  P.poly(key, [V3(xa, ye, oe), V3(xb, ye, oe), V3(xb, yr, zc), V3(xa, yr, zc)], color, X, slopeF.clone().negate(), sc);
  P.poly(key, [V3(xb, ye, -d - oe), V3(xa, ye, -d - oe), V3(xa, yr, zc), V3(xb, yr, zc)], color, X, slopeB.clone().negate(), sc);
  // gable walls
  P.poly(wallKey, [V3(w / 2, y1, 0), V3(w / 2, y1, -d), V3(w / 2, yr, zc)], wallCol, Z, Y, 2.5);
  P.poly(wallKey, [V3(-w / 2, y1, -d), V3(-w / 2, y1, 0), V3(-w / 2, yr, zc)], wallCol, Z, Y, 2.5);
  // fascia boards
  for (const x of [xa, xb]) {
    P.rod('plain', V3(x, ye - 0.04, oe), V3(x, yr - 0.02, zc), 0.05, trim, 4);
    P.rod('plain', V3(x, ye - 0.04, -d - oe), V3(x, yr - 0.02, zc), 0.05, trim, 4);
  }
  P.rod('plain', V3(xa, ye - 0.06, oe), V3(xb, ye - 0.06, oe), 0.05, trim, 4);
  P.rod('plain', V3(xa, ye - 0.06, -d - oe), V3(xb, ye - 0.06, -d - oe), 0.05, trim, 4);
  // ridge cap
  P.rod(key, V3(xa - 0.05, yr + 0.02, zc), V3(xb + 0.05, yr + 0.02, zc), 0.13, ridge || color, 4);
  return { yr, ye };
}

// hip (limasan): ridge along x, sloped ends
function hipRoof(P, { w, d, y1, pitch, key, color, trim, o = 0.55, ridge }) {
  const tp = Math.tan(pitch);
  const zc = -d / 2;
  const A = w / 2 + o;
  const Bh = d / 2 + o;
  const ye = y1 - o * tp;
  const yr = ye + Bh * tp;
  const rl = Math.max(0.05, A - Bh);
  const sc = key === 'tile' ? [1.4, 2.0] : [1.6, 1.6];
  const up = (dx, dz) => V3(dx, tp, dz).normalize();
  // front / back trapezoids, end triangles
  P.poly(key, [V3(-A, ye, zc + Bh), V3(A, ye, zc + Bh), V3(rl, yr, zc), V3(-rl, yr, zc)], color, X, up(0, -1), sc);
  P.poly(key, [V3(A, ye, zc - Bh), V3(-A, ye, zc - Bh), V3(-rl, yr, zc), V3(rl, yr, zc)], color, X, up(0, 1), sc);
  P.poly(key, [V3(A, ye, zc + Bh), V3(A, ye, zc - Bh), V3(rl, yr, zc)], color, Z, up(-1, 0), sc);
  P.poly(key, [V3(-A, ye, zc - Bh), V3(-A, ye, zc + Bh), V3(-rl, yr, zc)], color, Z, up(1, 0), sc);
  // hips and ridge
  const rc = ridge || color;
  P.rod(key, V3(-rl, yr + 0.02, zc), V3(rl, yr + 0.02, zc), 0.12, rc, 4);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    P.rod(key, V3(sx * A, ye + 0.02, zc + sz * Bh), V3(sx * rl, yr + 0.02, zc), 0.1, rc, 4);
  }
  // eave boards
  P.rod('plain', V3(-A, ye - 0.06, zc + Bh), V3(A, ye - 0.06, zc + Bh), 0.05, trim, 4);
  P.rod('plain', V3(-A, ye - 0.06, zc - Bh), V3(A, ye - 0.06, zc - Bh), 0.05, trim, 4);
  P.rod('plain', V3(-A, ye - 0.06, zc - Bh), V3(-A, ye - 0.06, zc + Bh), 0.05, trim, 4);
  P.rod('plain', V3(A, ye - 0.06, zc - Bh), V3(A, ye - 0.06, zc + Bh), 0.05, trim, 4);
  return { yr, ye };
}

// pyramid frustum (for the musholla's tiered roof); half sizes a0 -> a1
function frustum(P, { a0, a1, y0, y1, key, color }) {
  const sc = [1.6, 1.6];
  const c = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = c[i];
    const [x1, z1] = c[(i + 1) % 4];
    const pts = [V3(x0 * a0, y0, z0 * a0), V3(x1 * a0, y0, z1 * a0)];
    if (a1 > 0.01) pts.push(V3(x1 * a1, y1, z1 * a1), V3(x0 * a1, y1, z0 * a1));
    else pts.push(V3(0, y1, 0));
    const along = V3(x1 - x0, 0, z1 - z0).normalize();
    P.poly(key, pts, color, along, Y, sc);
  }
}

// ---- facade elements --------------------------------------------------------------------

// window centred at (xc, yb = sill height) on a facade facing +z
function windowAt(P, xc, yb, { w = 0.95, h = 1.2, trim, curtain, lit, vent = true, ventCol }) {
  P.box('plain', xc - w / 2 - 0.08, xc + w / 2 + 0.08, yb - 0.08, yb + h + 0.08, 0, 0.045, trim);
  P.box(lit ? 'glassLit' : 'glassDark', xc - w / 2, xc + w / 2, yb, yb + h, 0.045, 0.055, curtain);
  P.box('plain', xc - 0.025, xc + 0.025, yb, yb + h, 0.055, 0.07, trim);
  P.box('plain', xc - w / 2, xc + w / 2, yb + h * 0.72, yb + h * 0.72 + 0.045, 0.055, 0.07, trim);
  P.box('plain', xc - w / 2 - 0.12, xc + w / 2 + 0.12, yb - 0.13, yb - 0.07, 0, 0.13, trim);
  if (vent) {
    // roster: ventilation blocks above the window
    P.box('plain', xc - w / 2, xc + w / 2, yb + h + 0.2, yb + h + 0.42, 0, 0.03, ventCol);
    for (let k = 0; k < 4; k++) {
      const x = xc - w / 2 + (k + 0.5) * (w / 4);
      P.box('plain', x - 0.08, x + 0.08, yb + h + 0.25, yb + h + 0.37, 0.03, 0.032, '#3b3833');
    }
  }
}

function doorAt(P, xc, y0, { w = 0.9, h = 2.05, trim, color }) {
  P.box('plain', xc - w / 2 - 0.08, xc + w / 2 + 0.08, y0, y0 + h + 0.08, 0, 0.04, trim);
  P.box('plain', xc - w / 2, xc + w / 2, y0, y0 + h, 0.04, 0.07, color);
  // panels
  for (const yy of [0.25, 1.15]) P.box('plain', xc - w / 2 + 0.1, xc + w / 2 - 0.1, y0 + yy, y0 + yy + 0.7, 0.07, 0.08, _c.set(color).multiplyScalar(0.82).getStyle());
  P.box('plain', xc + w / 2 - 0.16, xc + w / 2 - 0.1, y0 + 1.0, y0 + 1.06, 0.08, 0.11, '#c9b37a');
}

// ---- houses ------------------------------------------------------------------------------

export const WALL_COLORS = ['#d9e8d3', '#cfe0ea', '#f1e3c4', '#efd3cf', '#e5ecc2', '#f3efe4', '#d5e4e0', '#f2dcb4', '#c9dccb'];
export const TRIM_COLORS = ['#f4f1e8', '#6b4a32', '#3f6c57', '#2f5f86', '#8a3b2e'];
export const DOOR_COLORS = ['#7a4f2e', '#5a3d27', '#3f6c57', '#2f5f86', '#8f6a3e'];
const CURTAINS = ['#d8c08a', '#b9d0e6', '#e2a98d', '#cfd9a4', '#efe6d6', '#c6a0c8'];

export function buildHouse(P, S, F, BB, h) {
  const rng = new RNG(h.seed);
  const M = setFrame(P, h.x, h.z, h.rot);
  const { w, d } = h;
  const y0 = h.plinth;
  const y1 = y0 + h.wallH;
  const T = h.terrace;
  const floorCol = '#bdb6a6';
  // plinth / floor slab, terrace tiles, step
  P.box('plain', -w / 2 - 0.06, w / 2 + 0.06, 0, y0, -d - 0.06, T, floorCol);
  P.box('plain', -w / 2 + 0.02, w / 2 - 0.02, y0, y0 + 0.012, 0.02, T - 0.03, h.tileCol);
  P.box('plain', h.doorX - 0.75, h.doorX + 0.75, 0, y0 * 0.5, T, T + 0.32, floorCol);
  // walls + darker dado on the front
  P.box('wall', -w / 2, w / 2, y0, y1, -d, 0, h.wall, 2.5);
  P.box('wall', -w / 2 - 0.015, w / 2 + 0.015, y0, y0 + 0.8, -d + 0.2, 0.02, _c.set(h.wall).multiplyScalar(0.8).getStyle(), 2.5);
  // front: door + windows
  doorAt(P, h.doorX, y0, { trim: h.trim, color: h.door });
  for (const wx of h.windows) {
    windowAt(P, wx, y0 + 0.9, { trim: h.trim, curtain: rng.pick(CURTAINS), lit: rng.chance(0.65), ventCol: _c.set(h.wall).multiplyScalar(0.9).getStyle() });
  }
  // side windows
  for (const s of [-1, 1]) {
    if (rng.chance(0.3)) continue;
    inFrame(P, at((s * w) / 2, 0, -d * 0.55, s * 90 * DEG), () => {
      windowAt(P, 0, y0 + 0.95, { w: 0.8, h: 1.05, trim: h.trim, curtain: rng.pick(CURTAINS), lit: rng.chance(0.5), vent: false });
    });
  }
  // back door block / kitchen lean-to
  if (rng.chance(0.6)) {
    const kw = Math.min(w * 0.55, 3.4);
    const kx = rng.chance(0.5) ? -w / 2 + kw / 2 : w / 2 - kw / 2;
    P.box('wall', kx - kw / 2, kx + kw / 2, 0, y1 - 0.6, -d - 2.2, -d, _c.set(h.wall).multiplyScalar(0.92).getStyle(), 2.5);
    const yb = y1 - 0.5;
    P.poly('zinc', [V3(kx - kw / 2 - 0.2, yb - 0.55, -d - 2.5), V3(kx + kw / 2 + 0.2, yb - 0.55, -d - 2.5), V3(kx + kw / 2 + 0.2, yb, -d + 0.1), V3(kx - kw / 2 - 0.2, yb, -d + 0.1)], '#b8b2a6', X, Z, [1.6, 1.6]);
  }

  // roof
  const pitch = h.pitch;
  const roofCol = h.roofKey === 'tile' ? _c.set('#ffffff').multiplyScalar(h.roofShade).getStyle() : h.zincCol;
  const ridge = h.roofKey === 'tile' ? '#8c4a2c' : '#8f8f8a';
  if (h.roof === 'hip') hipRoof(P, { w, d, y1, pitch, key: h.roofKey, color: roofCol, trim: h.trim, ridge });
  else gableRoof(P, { w, d, y1, pitch, key: h.roofKey, color: roofCol, trim: h.trim, ridge, wallCol: h.wall });

  // terrace: lean-to roof on posts
  const tY = y1 - 0.42;
  const tz = T + 0.35;
  const tY2 = tY - tz * Math.tan(13 * DEG);
  const tKey = h.terraceZinc ? 'zinc' : h.roofKey;
  const tCol = tKey === 'zinc' ? h.zincCol : roofCol;
  P.poly(tKey, [V3(-w / 2 - 0.15, tY2, tz), V3(w / 2 + 0.15, tY2, tz), V3(w / 2 + 0.15, tY, 0.02), V3(-w / 2 - 0.15, tY, 0.02)], tCol, X, Z, [1.4, 2.0]);
  P.box('plain', -w / 2 - 0.15, w / 2 + 0.15, tY2 - 0.16, tY2 - 0.02, tz - 0.42, tz - 0.3, h.trim);
  const posts = w > 7 ? [-w / 2 + 0.2, h.doorX < 0 ? 0.6 : -0.6, w / 2 - 0.2] : [-w / 2 + 0.2, w / 2 - 0.2];
  for (const px of posts) P.box('plain', px - 0.07, px + 0.07, y0, tY2 - 0.1, tz - 0.43, tz - 0.29, h.trim);

  // porch bulb
  const bx = h.porchLocal.x;
  P.box('plain', bx - 0.06, bx + 0.06, h.porchLocal.y + 0.07, h.porchLocal.y + 0.14, 0, 0.12, '#e8e4da');
  P.box('glassLit', bx - 0.045, bx + 0.045, h.porchLocal.y - 0.06, h.porchLocal.y + 0.07, 0.03, 0.12, '#fff3d6');

  // terrace furniture: chairs, a table, potted plants, a bird cage
  const chairCol = rng.pick(['#3e8d5a', '#c2443a', '#2f6fb0', '#e0d7c4', '#6b4a32']);
  const cx0 = h.doorX < 0 ? 1.0 : -w / 2 + 1.0;
  for (let k = 0; k < (rng.chance(0.7) ? 2 : 1); k++) {
    const cx = cx0 + k * 1.15;
    if (Math.abs(cx - h.doorX) < 0.8) continue;
    P.box('plain', cx - 0.22, cx + 0.22, y0 + 0.4, y0 + 0.45, 0.45, 0.9, chairCol);
    P.box('plain', cx - 0.22, cx + 0.22, y0 + 0.45, y0 + 0.9, 0.4, 0.45, chairCol);
    for (const [lx, lz] of [[-0.19, 0.48], [0.19, 0.48], [-0.19, 0.87], [0.19, 0.87]]) P.box('plain', cx + lx - 0.02, cx + lx + 0.02, y0, y0 + 0.4, lz - 0.02, lz + 0.02, chairCol);
  }
  const pots = rng.int(2, 4);
  for (let k = 0; k < pots; k++) {
    const px = -w / 2 + 0.35 + rng.next() * (w - 0.7);
    if (Math.abs(px - h.doorX) < 0.7) continue;
    const pz = T - 0.25;
    P.cyl('plain', 0.17, 0.12, 0.3, 8, px, y0 + 0.15, pz, rng.pick(['#a65a38', '#8f4a2f', '#d9d2c4', '#3d5f4a']));
    const lc = new THREE.Color(rng.pick(['#3d6b30', '#4c7d36', '#2f5a2d']));
    const flower = rng.chance(0.4) ? rng.pick(['#e05a8a', '#f2c84b', '#e8533d', '#f4f1ea']) : null;
    const pw = new THREE.Vector3(px, y0 + 0.55, pz).applyMatrix4(M);
    F.clump({ cx: pw.x, cy: pw.y, cz: pw.z, r: 0.3, squash: 0.9, n: 9, sizeMin: 0.26, sizeMax: 0.36, leaf: lc, tip: lc.clone().offsetHSL(0.02, 0.05, 0.12), phase: px, sway: 0.02, groundY: y0 + 0.2, flower, flowerRatio: flower ? 0.3 : 0, shade: 0.95 });
  }
  if (h.cage) {
    const cx = h.doorX + (h.doorX < 0 ? 1.4 : -1.4);
    const cz = tz - 0.6;
    const yTop = tY + ((tY2 - tY) * (cz - 0.02)) / (tz - 0.02) - 0.04;
    const wp = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(M);
    const a = wp(cx, yTop, cz);
    const b = wp(cx, yTop - 0.45, cz);
    addTube(S, [a, b], { radius: () => 0.008, color: (t, c) => c.set('#3b3631'), seg: 3, phase: 2, sway: (p, t) => t * 0.03 });
    const cage = new THREE.CylinderGeometry(0.17, 0.19, 0.34, 10, 1, false);
    addMesh(S, cage, { x: b.x, y: b.y - 0.17, z: b.z, color: _c.set('#c49a5a'), phase: 2, amp: 0.035 });
    cage.dispose();
    const top = new THREE.ConeGeometry(0.19, 0.12, 10);
    addMesh(S, top, { x: b.x, y: b.y + 0.06, z: b.z, color: _c.set('#8a6a3e'), phase: 2, amp: 0.03 });
    top.dispose();
  }

  // front yard: bamboo fence / low wall with a gap at the gate, a motorbike
  const fz = h.yard;
  if (h.fence === 'bamboo' || h.fence === 'wall') {
    const gate = [h.doorX - 0.75, h.doorX + 0.75];
    for (const [a, b] of [[-w / 2 - 0.6, gate[0]], [gate[1], w / 2 + 0.6]]) {
      if (b - a < 0.3) continue;
      if (h.fence === 'bamboo') {
        P.poly('fence', [V3(a, 0, fz), V3(b, 0, fz), V3(b, 1.0, fz), V3(a, 1.0, fz)], '#ffffff', X, Y, [2.0, 1.0]);
        for (const x of [a, b]) {
          const p0 = V3(x, -0.05, fz).applyMatrix4(M);
          const p1 = V3(x, 1.1, fz).applyMatrix4(M);
          addTube(BB, [p0, p1], { radius: () => 0.04, color: (t, c) => c.set('#a89a62'), seg: 5, vRepeat: 0.42 });
        }
      } else {
        P.box('wall', a, b, 0, 0.75, fz - 0.07, fz + 0.07, h.wall, 2.5);
        P.box('plain', a - 0.02, b + 0.02, 0.75, 0.8, fz - 0.1, fz + 0.1, h.trim);
      }
    }
  }
  if (h.bike) motorbike(P, h.bike.x, h.bike.z, h.bike.rot, h.bike.color);

  // behind: water tank tower, antenna, satellite dish, clothesline
  if (h.toren) {
    const tx = h.toren.x;
    const tzz = -d - 0.9;
    const legH = y1 + 0.4;
    for (const [lx, lz] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      P.rod('plain', V3(tx + lx, 0, tzz + lz), V3(tx + lx * 0.8, legH, tzz + lz * 0.8), 0.035, '#5e5f5c', 4);
    }
    P.box('plain', tx - 0.55, tx + 0.55, legH, legH + 0.08, tzz - 0.55, tzz + 0.55, '#5e5f5c');
    P.cyl('plain', 0.52, 0.52, 1.15, 14, tx, legH + 0.66, tzz, h.toren.color);
    P.cyl('plain', 0.12, 0.52, 0.2, 14, tx, legH + 1.33, tzz, _c.set(h.toren.color).multiplyScalar(0.85).getStyle());
    P.cyl('plain', 0.53, 0.53, 0.05, 14, tx, legH + 0.5, tzz, _c.set(h.toren.color).multiplyScalar(0.8).getStyle());
  }
  if (h.antenna) {
    const ax = h.antenna;
    const top = y1 + 4.6;
    P.rod('plain', V3(ax, y1 - 0.5, -d * 0.7), V3(ax, top, -d * 0.7), 0.025, '#8a8a86', 4);
    P.rod('plain', V3(ax - 0.9, top - 0.1, -d * 0.7), V3(ax + 0.9, top - 0.1, -d * 0.7), 0.012, '#9a9a96', 3);
    for (let k = 0; k < 7; k++) {
      const x = ax - 0.8 + k * 0.26;
      const half = 0.38 - k * 0.03;
      P.rod('plain', V3(x, top - 0.1, -d * 0.7 - half), V3(x, top - 0.1, -d * 0.7 + half), 0.008, '#9a9a96', 3);
    }
  }
  if (h.dish) {
    const g = new THREE.SphereGeometry(0.45, 12, 6, 0, Math.PI * 2, 0, 0.9);
    g.rotateX(-1.1);
    g.translate(h.dish, y1 + 1.2, -d * 0.25);
    P.add('plain', colorizeKeep(g, '#e6e4de'));
    P.rod('plain', V3(h.dish, y1, -d * 0.25), V3(h.dish, y1 + 1.0, -d * 0.25), 0.03, '#77776f', 4);
  }
  if (h.clothes) {
    const side = h.clothes;
    const lx = side * (w / 2 + 0.9);
    const z0 = -0.8;
    const z1 = -4.4;
    const yl = 1.95;
    const p0 = V3(lx, 0, z0).applyMatrix4(M);
    const p1 = V3(lx, 0, z1).applyMatrix4(M);
    for (const p of [p0, p1]) addTube(BB, [p.clone().setY(-0.05), p.clone().setY(yl + 0.1)], { radius: () => 0.035, color: (t, c) => c.set('#a89a62'), seg: 5, vRepeat: 0.42 });
    P.wire('plain', V3(lx, yl, z0), V3(lx, yl, z1), 0.08, 0.006, '#d9d6cc', 6);
    const n = rng.int(3, 6);
    let zc = z0 - 0.35;
    for (let k = 0; k < n && zc > z1 + 0.4; k++) {
      const cw = rng.range(0.35, 0.7);
      const ch = rng.range(0.45, 0.95);
      const col = _c.set(rng.pick(['#e8e4da', '#3f6fb0', '#d9534a', '#f2c84b', '#5f9e6e', '#d88fb2', '#2f2f35', '#9cc7e0'])).clone();
      const a = V3(lx, yl - 0.02, zc).applyMatrix4(M);
      const b = V3(lx, yl - 0.02, zc - cw).applyMatrix4(M);
      clothPiece(S, a, b, ch, col, h.seed + k);
      zc -= cw + rng.range(0.1, 0.3);
    }
  }
  P.matrix = null;
}

function colorizeKeep(g, color) {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  const n = out.attributes.position.count;
  const col = new Float32Array(n * 3);
  _c.set(color);
  for (let i = 0; i < n; i++) col.set([_c.r, _c.g, _c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// a hanging garment: grid that sways more at the bottom
function clothPiece(S, a, b, h, col, seed) {
  const rng = new RNG(seed);
  const nu = 3;
  const nv = 3;
  const base = S.v;
  const nrm = Y.clone().cross(new THREE.Vector3().subVectors(b, a)).normalize();
  const ph = rng.range(0, 6);
  for (let j = 0; j <= nv; j++) {
    const t = j / nv;
    for (let i = 0; i <= nu; i++) {
      const p = new THREE.Vector3().lerpVectors(a, b, i / nu);
      p.y -= h * t;
      S.vert(p.x, p.y, p.z, nrm.x, nrm.y, nrm.z, 0, 0, col, ph, 0.02 + t * t * 0.12);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const k = base + j * (nu + 1) + i;
      S.quad(k, k + 1, k + nu + 2, k + nu + 1);
    }
  }
}

export function motorbike(P, x, z, rot, color) {
  const M = at(x, 0, z, rot);
  inFrame(P, M, () => {
    for (const wx of [-0.62, 0.62]) {
      const g = new THREE.TorusGeometry(0.26, 0.07, 6, 14);
      g.translate(wx, 0.33, 0);
      P.add('plain', colorizeKeep(g, '#222226'));
      P.cyl('plain', 0.1, 0.1, 0.06, 8, wx, 0.33, 0, '#8d8d88');
    }
    P.box('plain', -0.35, 0.45, 0.45, 0.75, -0.14, 0.14, color);
    P.box('plain', -0.55, 0.05, 0.75, 0.86, -0.15, 0.15, '#26262a');
    P.box('plain', 0.35, 0.55, 0.55, 1.0, -0.12, 0.12, color);
    P.box('plain', -0.8, -0.35, 0.62, 0.72, -0.1, 0.1, color);
    P.rod('plain', V3(0.52, 0.95, -0.32), V3(0.52, 0.95, 0.32), 0.018, '#2a2a2a', 4);
    P.rod('plain', V3(0.62, 0.33, 0), V3(0.5, 0.95, 0), 0.025, '#9a9a96', 4);
    P.box('plain', 0.6, 0.68, 0.85, 0.95, -0.07, 0.07, '#e9e6d8');
  });
}

// ---- warung ------------------------------------------------------------------------------

export function buildWarung(P, S, BB, wg) {
  const M = setFrame(P, wg.x, wg.z, wg.rot);
  const w = 4.4;
  const d = 3.4;
  const H = 2.9;
  const wall = '#cfe3cf';
  const trim = '#3f6c57';
  P.box('plain', -w / 2 - 0.05, w / 2 + 0.05, 0, 0.2, -d - 0.05, 1.4, '#b9b2a2');
  // back + sides
  P.box('wall', -w / 2, w / 2, 0.2, H, -d, -d + 0.12, wall, 2.5);
  P.box('wall', -w / 2, -w / 2 + 0.12, 0.2, H, -d, 0, wall, 2.5);
  P.box('wall', w / 2 - 0.12, w / 2, 0.2, H, -d, 0, wall, 2.5);
  // front: counter + header, open in between
  P.box('wall', -w / 2, w / 2, 0.2, 1.05, -0.15, 0, wall, 2.5);
  P.box('plain', -w / 2 - 0.03, w / 2 + 0.03, 1.05, 1.1, -0.25, 0.12, '#8a5a36');
  P.box('wall', -w / 2, w / 2, 2.25, H, -0.15, 0, wall, 2.5);
  // dark interior + shelves of goods
  P.box('plain', -w / 2 + 0.12, w / 2 - 0.12, 0.2, H, -d + 0.12, -d + 0.13, '#3a3530');
  const rng = new RNG(77);
  for (const sy of [1.2, 1.6, 2.0]) {
    P.box('plain', -w / 2 + 0.15, w / 2 - 0.15, sy - 0.03, sy, -d + 0.12, -d + 0.5, '#7a5a3a');
    for (let x = -w / 2 + 0.25; x < w / 2 - 0.3; x += rng.range(0.14, 0.24)) {
      const hgt = rng.range(0.14, 0.3);
      P.box('plain', x, x + 0.11, sy, sy + hgt, -d + 0.18, -d + 0.42, rng.pick(['#e8533d', '#f2c84b', '#2f6fb0', '#e9e6d8', '#5f9e6e', '#d36a2a', '#8a3b8e']));
    }
  }
  // kerupuk jars on the counter
  for (let k = 0; k < 4; k++) {
    const x = -1.4 + k * 0.5;
    P.cyl('plain', 0.15, 0.15, 0.36, 10, x, 1.28, -0.05, '#efe3b5');
    P.cyl('plain', 0.12, 0.12, 0.06, 10, x, 1.49, -0.05, '#c2443a');
  }
  // roof: zinc lean-to sloping back, front overhang
  const yF = H + 0.35;
  const yB = H - 0.05;
  P.poly('zinc', [V3(-w / 2 - 0.3, yB, -d - 0.4), V3(w / 2 + 0.3, yB, -d - 0.4), V3(w / 2 + 0.3, yF, 1.1), V3(-w / 2 - 0.3, yF, 1.1)], '#c7c2b6', X, Z, [1.6, 1.6]);
  // propped shutter (awning) over the counter
  P.poly('plain', [V3(-w / 2 + 0.1, 2.05, 1.05), V3(w / 2 - 0.1, 2.05, 1.05), V3(w / 2 - 0.1, 2.25, 0.05), V3(-w / 2 + 0.1, 2.25, 0.05)], '#9a6a40', X, Z, 1);
  P.poly('plain', [V3(w / 2 - 0.1, 2.04, 1.05), V3(-w / 2 + 0.1, 2.04, 1.05), V3(-w / 2 + 0.1, 2.24, 0.05), V3(w / 2 - 0.1, 2.24, 0.05)], '#6e4c2e', X, Z, 1);
  for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) P.rod('plain', V3(x, 1.1, 0.1), V3(x, 2.07, 1.0), 0.02, '#6b4a32', 4);
  // sign board
  P.box('plain', -1.3, 1.3, yF - 0.05, yF + 0.55, 1.05, 1.12, '#e9e3d2');
  P.box('sign', -1.25, 1.25, yF, yF + 0.5, 1.12, 1.13, '#ffffff');
  // posts for the overhang
  for (const x of [-w / 2 - 0.2, w / 2 + 0.2]) P.box('plain', x - 0.05, x + 0.05, 0, yF, 1.0, 1.1, '#6b4a32');
  // sachet strips hanging from the header
  for (let k = 0; k < 7; k++) {
    const x = -1.9 + k * 0.62;
    const top = new THREE.Vector3(x, 2.22, 0.15).applyMatrix4(M);
    const col = new THREE.Color(rng.pick(['#e8533d', '#f2c84b', '#2f6fb0', '#e05a8a', '#5f9e6e', '#f08a24']));
    const nrm = new THREE.Vector3(0, 0, 1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(M)).normalize();
    const ax = new THREE.Vector3(1, 0, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(M)).normalize();
    for (let j = 0; j < 6; j++) {
      const y = top.y - j * 0.13;
      const c2 = col.clone().multiplyScalar(j % 2 ? 0.85 : 1.05);
      const b = S.v;
      const amp = 0.02 + j * 0.012;
      for (const [u, v] of [[-1, 0], [1, 0], [1, -1], [-1, -1]]) {
        S.vert(top.x + ax.x * u * 0.07, y + v * 0.12, top.z + ax.z * u * 0.07, nrm.x, nrm.y, nrm.z, 0, 0, c2, k * 1.7, amp);
      }
      S.quad(b, b + 3, b + 2, b + 1);
    }
  }
  // bench (lincak) in front, gallon bottles, a cooler
  const bench = (x0, x1, z0) => {
    for (const x of [x0 + 0.05, x1 - 0.05]) {
      for (const z of [z0, z0 + 0.5]) {
        const a = new THREE.Vector3(x, 0, z).applyMatrix4(M);
        addTube(BB, [a, a.clone().setY(0.45)], { radius: () => 0.035, color: (t, c) => c.set('#b5a26a'), seg: 5, vRepeat: 0.42 });
      }
    }
    for (let k = 0; k < 6; k++) {
      const z = z0 - 0.02 + k * 0.1;
      const a = new THREE.Vector3(x0 - 0.05, 0.47, z).applyMatrix4(M);
      const b = new THREE.Vector3(x1 + 0.05, 0.47, z).applyMatrix4(M);
      addTube(BB, [a, b], { radius: () => 0.035, color: (t, c) => c.set('#c3ae72'), seg: 5, vRepeat: 0.42, vOffset: k * 0.3 });
    }
  };
  bench(-1.9, 0.2, 1.75);
  for (let k = 0; k < 3; k++) P.cyl('plain', 0.14, 0.14, 0.42, 10, w / 2 + 0.35, 0.21 + k * 0.42 * 0, 0.4 - k * 0.32, '#5a9bd4');
  P.box('plain', w / 2 + 0.15, w / 2 + 0.75, 0, 0.75, -1.3, -0.7, '#c2443a');
  P.matrix = null;
}

// ---- musholla -------------------------------------------------------------------------------

export function buildMusholla(P, ms) {
  setFrame(P, ms.x, ms.z, ms.rot);
  const a = 3.6; // half size of the prayer hall
  const y0 = 0.55;
  const y1 = y0 + 3.5;
  const white = '#f3f1e8';
  const green = '#3f8a5c';
  const trim = '#2f6b4a';
  P.box('plain', -a - 0.1, a + 0.1, 0, y0, -2 * a - 0.1, 2.6, '#cfc9bb');
  P.box('plain', -a + 0.05, a - 0.05, y0, y0 + 0.012, 0.05, 2.55, '#e9e5da');
  P.box('plain', -1.3, 1.3, 0, y0 * 0.5, 2.6, 2.95, '#cfc9bb');
  // hall
  P.box('wall', -a, a, y0, y1, -2 * a, 0, white, 2.5);
  P.box('wall', -a - 0.015, a + 0.015, y0, y0 + 0.9, -2 * a - 0.015, 0.015, '#8fc0a0', 2.5);
  // double door + tall windows
  P.box('plain', -0.95, 0.95, y0, y0 + 2.35, 0, 0.05, trim);
  P.box('plain', -0.85, -0.02, y0, y0 + 2.25, 0.05, 0.08, '#7a4f2e');
  P.box('plain', 0.02, 0.85, y0, y0 + 2.25, 0.05, 0.08, '#7a4f2e');
  const rng = new RNG(5);
  for (const x of [-2.4, 2.4]) {
    windowAt(P, x, y0 + 0.85, { w: 0.85, h: 1.6, trim, curtain: '#efe6d6', lit: true, vent: true, ventCol: '#d7e8dc' });
  }
  for (const s of [-1, 1]) {
    for (const z of [-1.5, -3.6, -5.7]) {
      inFrame(P, at(s * a, 0, z, s * 90 * DEG), () => windowAt(P, 0, y0 + 0.85, { w: 0.8, h: 1.6, trim, curtain: '#efe6d6', lit: rng.chance(0.8), vent: true, ventCol: '#d7e8dc' }));
    }
  }
  // terrace: columns + lean-to
  const ty = y1 - 0.3;
  const ty2 = ty - 2.7 * Math.tan(12 * DEG);
  for (const x of [-a + 0.2, -1.3, 1.3, a - 0.2]) P.box('plain', x - 0.13, x + 0.13, y0, ty2, 2.2, 2.46, white);
  P.poly('zinc', [V3(-a - 0.2, ty2, 2.7), V3(a + 0.2, ty2, 2.7), V3(a + 0.2, ty, 0.02), V3(-a - 0.2, ty, 0.02)], green, X, Z, [1.6, 1.6]);
  P.box('plain', -a - 0.2, a + 0.2, ty2 - 0.2, ty2, 2.3, 2.5, trim);
  // tiered roof (tajug) + finial
  const zc = -a;
  inFrame(P, at(0, 0, zc), () => {
    frustum(P, { a0: a + 0.75, a1: 1.7, y0: y1 - 0.15, y1: y1 + 1.75, key: 'zinc', color: green });
    P.box('wall', -1.7, 1.7, y1 + 1.6, y1 + 2.35, -1.7, 1.7, white, 2.5);
    for (const s of [-1, 1]) {
      for (const k of [-0.8, 0, 0.8]) {
        P.box('plain', k - 0.2, k + 0.2, y1 + 1.8, y1 + 2.15, s * 1.7 - 0.01, s * 1.7 + 0.01, '#5d6b62');
        P.box('plain', s * 1.7 - 0.01, s * 1.7 + 0.01, y1 + 1.8, y1 + 2.15, k - 0.2, k + 0.2, '#5d6b62');
      }
    }
    frustum(P, { a0: 2.3, a1: 0, y0: y1 + 2.25, y1: y1 + 4.0, key: 'zinc', color: green });
    const g = new THREE.SphereGeometry(0.32, 12, 8);
    g.scale(1, 1.25, 1);
    g.translate(0, y1 + 4.25, 0);
    P.add('plain', colorizeKeep(g, '#d9b75a'));
    P.rod('plain', V3(0, y1 + 4.4, 0), V3(0, y1 + 5.2, 0), 0.03, '#d9b75a', 5);
    P.cyl('plain', 0.07, 0.07, 0.14, 8, 0, y1 + 5.25, 0, '#d9b75a');
  });
  // loudspeaker pole with two horns
  const sx = a + 1.2;
  const sz = -1.0;
  P.rod('plain', V3(sx, 0, sz), V3(sx, 8.6, sz), 0.06, '#9a9a96', 6);
  for (const ang of [0.4, 2.3]) {
    const cone = new THREE.CylinderGeometry(0.28, 0.08, 0.55, 10, 1, true);
    cone.rotateZ(-Math.PI / 2);
    cone.rotateY(ang);
    cone.translate(sx + Math.cos(ang) * 0.25, 8.2, sz - Math.sin(ang) * 0.25);
    P.add('plain', colorizeKeep(cone, '#e6e4dc'));
  }
  // sandals at the steps
  for (let k = 0; k < 7; k++) {
    const x = -1.1 + rng.range(0, 2.2);
    const z = 2.75 + rng.range(-0.1, 0.12);
    P.boxAt('plain', 0.11, 0.025, 0.26, x, y0 * 0.5 + 0.012, z, rng.range(-0.4, 0.4), rng.pick(['#2f6fb0', '#2b2b2b', '#c2443a', '#e8e4da', '#5f9e6e']));
  }
  P.matrix = null;
}

// ---- pos ronda (night-watch hut on stilts) ------------------------------------------------

export function buildPosRonda(P, BB, pr) {
  const M = setFrame(P, pr.x, pr.z, pr.rot);
  const w = 2.6;
  const d = 2.0;
  const fy = 0.5;
  const post = (x, z, y1, r = 0.055) => {
    const a = new THREE.Vector3(x, -0.05, z).applyMatrix4(M);
    const b = new THREE.Vector3(x, y1, z).applyMatrix4(M);
    addTube(BB, [a, b], { radius: () => r, color: (t, c) => c.set('#a89a62'), seg: 6, vRepeat: 0.42, vOffset: x * 3 + z });
  };
  for (const x of [-w / 2, w / 2]) for (const z of [0, -d]) post(x, z, 2.35);
  for (const x of [-w / 2 + 0.9, w / 2 - 0.9]) for (const z of [0, -d]) post(x, z, fy);
  // floor slats (split bamboo) along x
  for (let k = 0; k < 16; k++) {
    const z = -0.06 - k * 0.12;
    const a = new THREE.Vector3(-w / 2 - 0.05, fy, z).applyMatrix4(M);
    const b = new THREE.Vector3(w / 2 + 0.05, fy, z).applyMatrix4(M);
    addTube(BB, [a, b], { radius: () => 0.04, color: (t, c) => c.set('#c3ae72').multiplyScalar(0.9 + (k % 3) * 0.05), seg: 5, vRepeat: 0.42, vOffset: k * 0.37 });
  }
  // half walls (woven bamboo) on the back and one side
  P.poly('fence', [V3(w / 2, fy, -d), V3(-w / 2, fy, -d), V3(-w / 2, fy + 0.85, -d), V3(w / 2, fy + 0.85, -d)], '#e8dcc0', X, Y, [2.0, 0.85]);
  P.poly('fence', [V3(-w / 2, fy, -d), V3(-w / 2, fy, 0), V3(-w / 2, fy + 0.85, 0), V3(-w / 2, fy + 0.85, -d)], '#e8dcc0', Z, Y, [2.0, 0.85]);
  // roof (zinc gable)
  gableRoof(P, { w, d, y1: 2.3, pitch: 24 * DEG, key: 'zinc', color: '#b9b4a8', trim: '#6b5a3e', oe: 0.4, os: 0.35, ridge: '#8f8f8a', wallKey: 'plain', wallCol: '#a89a62' });
  // kentongan (slit drum) hanging at the front post
  P.cyl('plain', 0.09, 0.09, 0.55, 8, w / 2 + 0.14, 1.45, 0.05, '#6b4a32');
  P.box('plain', w / 2 + 0.12, w / 2 + 0.235, 1.3, 1.6, 0.03, 0.07, '#2b2018');
  P.matrix = null;
}

// ---- road, gutter, utility poles & wires ------------------------------------------------------

export function buildRoad(P, { z0, z1, x0 = -330, x1 = 330, gutterZ = null }) {
  // jalan cor: panels 3 m long with joints (texture), very slightly raised
  const g = new THREE.BufferGeometry();
  const pos = [x0, 0.035, z1, x1, 0.035, z1, x1, 0.035, z0, x0, 0.035, z0];
  const w = Math.abs(z1 - z0);
  const uv = [0, x0 / 3, 0, x1 / 3, w / 3, x1 / 3, w / 3, x0 / 3];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  const ng = g.toNonIndexed();
  g.dispose();
  const n = ng.attributes.position.count;
  ng.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  P.add('concrete', ng);
  // edges
  P.box('concrete', x0, x1, 0, 0.035, Math.min(z0, z1) - 0.02, Math.min(z0, z1), '#9a978d');
  P.box('concrete', x0, x1, 0, 0.035, Math.max(z0, z1), Math.max(z0, z1) + 0.02, '#9a978d');
  if (gutterZ !== null) {
    // open concrete gutter (got): two low walls and a dark wet bottom
    P.box('concrete', x0, x1, -0.05, 0.08, gutterZ - 0.28, gutterZ - 0.2, '#b2afa6', 0);
    P.box('concrete', x0, x1, -0.05, 0.08, gutterZ + 0.2, gutterZ + 0.28, '#b2afa6', 0);
    P.box('plain', x0, x1, 0.0, 0.012, gutterZ - 0.2, gutterZ + 0.2, '#3a3a30');
  }
}

export function buildPoles(P, poles, houses) {
  const tops = [];
  for (const p of poles) {
    const H = 8.6;
    P.cyl('plain', 0.085, 0.13, H, 8, p.x, H / 2, p.z, '#b5b2aa');
    // cross arm + insulators
    P.box('plain', p.x - 0.75, p.x + 0.75, H - 0.35, H - 0.25, p.z - 0.05, p.z + 0.05, '#6c6c66');
    for (const dx of [-0.6, 0, 0.6]) P.cyl('plain', 0.035, 0.045, 0.12, 6, p.x + dx, H - 0.19, p.z, '#cfc8b4');
    // street lamp arm over the road
    const s = p.dir;
    P.rod('plain', V3(p.x, 6.2, p.z), V3(p.x, 6.5, p.z + s * 0.6), 0.035, '#8d8d88', 5);
    P.rod('plain', V3(p.x, 6.5, p.z + s * 0.6), V3(p.x, 6.45, p.z + s * 1.5), 0.03, '#8d8d88', 5);
    P.box('plain', p.x - 0.12, p.x + 0.12, 6.33, 6.47, p.z + s * 1.35, p.z + s * 1.65, '#e1ded4');
    P.box('glassLit', p.x - 0.09, p.x + 0.09, 6.3, 6.34, p.z + s * 1.38, p.z + s * 1.62, '#ffffff');
    if (p.transformer) {
      P.box('plain', p.x - 0.35, p.x + 0.35, 5.0, 5.9, p.z - 0.55, p.z - 0.15, '#8e928c');
      P.cyl('plain', 0.03, 0.03, 0.3, 6, p.x - 0.2, 6.05, p.z - 0.35, '#5a5a56');
    }
    // a meter box / sign plate
    P.box('plain', p.x - 0.13, p.x + 0.13, 2.2, 2.5, p.z + 0.1, p.z + 0.14, '#d9d5c8');
    tops.push(p);
  }
  // power + telephone cables between poles
  for (let i = 1; i < tops.length; i++) {
    const a = tops[i - 1];
    const b = tops[i];
    if (Math.abs(a.x - b.x) > 40) continue;
    const span = Math.hypot(a.x - b.x, a.z - b.z);
    for (const dx of [-0.6, 0, 0.6]) P.wire('plain', V3(a.x + dx, 8.42, a.z), V3(b.x + dx, 8.42, b.z), 0.012 * span, 0.009, '#2b2b2b', 12);
    P.wire('plain', V3(a.x, 6.9, a.z + 0.1), V3(b.x, 6.9, b.z + 0.1), 0.015 * span, 0.011, '#1f1f1f', 12);
  }
  // service drops to the houses (from the nearest pole)
  for (const h of houses) {
    // only the houses along the lane (the poles stand on its field side)
    if (!h.drop || h.z > -20) continue;
    let best = null;
    for (const p of tops) if (!best || Math.abs(p.x - h.drop.x) < Math.abs(best.x - h.drop.x)) best = p;
    if (!best || Math.abs(best.x - h.drop.x) > 20) continue;
    P.wire('plain', V3(best.x, 7.2, best.z), V3(h.drop.x, h.drop.y, h.drop.z), 0.5, 0.008, '#262626', 10);
  }
}
