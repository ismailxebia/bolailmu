import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { WEAR, WearParts } from '../makam/materials.js';
import { seaHeight } from './coast.js';

// Perahu cadik (outrigger canoes) of the village: a lofted hull, pointed at
// both ends with a rocker and a sheer that sweeps up into a carved prow;
// painted in bands (bottom, body, two stripes at the gunwale) with the paint
// chipped by years of beaching; a light-blue painted inside with thwarts; two
// bamboo floats on curved arms; some with a mast and a furled sail.
// Boats in the water float on the same waves as the sea shader (coast.js):
// their height, pitch and roll follow the surface under the bow, stern and
// floats.

export const PALETTES = [
  { bottom: '#7a3b2a', body: '#f0ede2', s1: '#c8372d', s2: '#2c5f9e', inside: '#8cc4c8', prow: '#c8372d' },
  { bottom: '#2b4a6e', body: '#3e9a8c', s1: '#f2d14b', s2: '#f0ede2', inside: '#e8e2cf', prow: '#f2d14b' },
  { bottom: '#33302c', body: '#f0ede2', s1: '#3aa0c8', s2: '#e06a3a', inside: '#9fd0b8', prow: '#3aa0c8' },
  { bottom: '#7a3b2a', body: '#2f6fb0', s1: '#f0ede2', s2: '#e14a3c', inside: '#e8e2cf', prow: '#f0ede2' },
  { bottom: '#3a4a2a', body: '#e7c94c', s1: '#2c7c4a', s2: '#c8372d', inside: '#a7cfd8', prow: '#2c7c4a' },
];

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// hull loft: s along the boat (0 stern .. 1 bow), a around the section
// (0 keel .. 1 gunwale); returns local position (x forward, y up, z side)
function hullPoint(s, a, side, o, inner = 0) {
  const L = o.len;
  const end = Math.abs(2 * s - 1);
  const w = o.beam * 0.5 * Math.pow(Math.max(0, Math.sin(Math.PI * s)), 0.58) * (1 - inner * 0.12);
  const keel = 0.1 * end * end + inner * 0.05;
  const top = o.depth + 0.32 * Math.pow(end, 2.6);
  const ang = a * Math.PI * 0.5;
  const lat = w * Math.sin(ang);
  const y = keel + (top - keel) * (1 - Math.cos(ang));
  return V((s - 0.5) * L, y, side * lat);
}

function loftBand(o, a0, a1, inner = false, rows = 3, cols = 26) {
  const pos = [];
  const idx = [];
  let v = 0;
  for (const side of [-1, 1]) {
    const base = v;
    for (let j = 0; j <= rows; j++) {
      const a = a0 + ((a1 - a0) * j) / rows;
      for (let i = 0; i <= cols; i++) {
        const p = hullPoint(i / cols, a, side, o, inner ? 1 : 0);
        pos.push(p.x, p.y, p.z);
        v++;
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = base + j * (cols + 1) + i;
        const a = k;
        const b = k + 1;
        const c = k + cols + 1;
        const d = c + 1;
        // outward winding flips with the side (and again for the inside)
        const flip = (side > 0) !== inner;
        if (flip) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// gunwale cap between the outer and inner top edges
function gunwale(o, cols = 26) {
  const pos = [];
  const idx = [];
  let v = 0;
  for (const side of [-1, 1]) {
    const base = v;
    for (let i = 0; i <= cols; i++) {
      const s = i / cols;
      const p = hullPoint(s, 1, side, o, 0);
      const q = hullPoint(s, 1, side, o, 1);
      pos.push(p.x, p.y + 0.012, p.z, q.x, q.y + 0.012, q.z);
      v += 2;
    }
    for (let i = 0; i < cols; i++) {
      const k = base + i * 2;
      if (side > 0) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      else idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// carved prow board: a swept hook
function prowGeo(h, flip) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.12, h * 0.45, 0.06, h * 0.82);
  s.quadraticCurveTo(0.02, h * 1.02, 0.2, h * 1.05);
  s.quadraticCurveTo(0.26, h * 0.98, 0.17, h * 0.9);
  s.quadraticCurveTo(0.26, h * 0.5, 0.18, 0.0);
  s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.045, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -0.0225);
  if (flip) g.scale(-1, 1, 1);
  return g;
}

// one jukung in the current W frame (keel at y = 0, bow towards +x)
export function buildJukung(W, { len = 6.5, beam = 0.72, depth = 0.55, seed = 1, palette = PALETTES[0], mast = false, gear = true, age = 0.6 }) {
  const rng = new RNG(seed);
  const o = { len, beam, depth };
  const paint = (c, planks = 0) => [age * rng.range(0.8, 1.1), planks, WEAR.PAINT, rng.next()];
  // outside in bands: bottom, body, stripes
  W.add('wear', loftBand(o, 0, 0.42), palette.bottom, paint(palette.bottom, 1));
  W.add('wear', loftBand(o, 0.42, 0.84), palette.body, paint(palette.body, 1));
  W.add('wear', loftBand(o, 0.84, 0.93, false, 1), palette.s1, paint(palette.s1));
  W.add('wear', loftBand(o, 0.93, 1, false, 1), palette.s2, paint(palette.s2));
  W.add('wear', loftBand(o, 0.05, 1, true), palette.inside, paint(palette.inside, 1));
  W.add('wear', gunwale(o), palette.s2, paint(palette.s2));
  // prow and stern posts
  const bowTop = hullPoint(1, 1, 1, o);
  const sternTop = hullPoint(0, 1, 1, o);
  W.add('wear', prowGeo(0.75, false).translate(bowTop.x - 0.16, bowTop.y - 0.25, 0), palette.prow, paint(palette.prow));
  W.add('wear', prowGeo(0.45, true).translate(sternTop.x + 0.16, sternTop.y - 0.2, 0), palette.prow, paint(palette.prow));
  // thwarts
  for (const s of [0.36, 0.62]) {
    const p = hullPoint(s, 1, 1, o, 1);
    W.box('wear', 0.16, 0.035, p.z * 2 + 0.04, p.x, p.y - 0.06, 0, 0, '#7d6b55', [age, 0, WEAR.WOOD, rng.next()]);
  }
  // outriggers: floats + two curved arms each side
  const bamboo = '#c3ab72';
  const bw = () => [Math.min(1, age + 0.2), 0, WEAR.WOOD, rng.next()];
  const off = beam * 0.5 + 1.55;
  for (const side of [-1, 1]) {
    W.rod('wear', V(-len * 0.38, 0.12, side * off), V(len * 0.38, 0.12, side * off), 0.065, bamboo, bw(), 7);
    // pointed float ends
    for (const e of [-1, 1]) {
      const g = new THREE.ConeGeometry(0.065, 0.3, 7);
      g.rotateZ(-e * Math.PI / 2);
      g.translate(e * (len * 0.38 + 0.15), 0.12, side * off);
      W.add('wear', g, bamboo, bw());
    }
    for (const s of [0.3, 0.68]) {
      const g0 = hullPoint(s, 1, side, o);
      const x = g0.x;
      const pts = [V(x, g0.y + 0.08, 0), V(x, g0.y + 0.16, side * (off * 0.45)), V(x, g0.y + 0.06, side * (off * 0.82)), V(x, 0.2, side * (off + 0.02))];
      for (let i = 0; i < pts.length - 1; i++) W.rod('wear', pts[i], pts[i + 1], 0.045, bamboo, bw(), 6);
      // lashing stick down to the float
      W.rod('wear', V(x + 0.08, 0.13, side * off), V(x + 0.08, 0.32, side * off * 0.97), 0.02, '#8a7650', bw(), 4);
    }
  }
  if (mast) {
    const m0 = hullPoint(0.64, 0.1, 1, o, 1);
    const mh = rng.range(3.0, 3.8);
    W.rod('wear', V(m0.x, m0.y, 0), V(m0.x, mh, 0), 0.04, '#8f7a58', bw(), 6);
    // furled sail on its yard, slanted
    const a = V(m0.x - 1.6, 0.9, 0.0);
    const b = V(m0.x + 0.4, mh - 0.1, 0.0);
    W.rod('wear', a, b, 0.03, '#8f7a58', bw(), 5);
    W.rod('wear', a.clone().add(V(0.05, -0.06, 0.06)), b.clone().add(V(0.02, -0.08, 0.06)), 0.075, rng.pick(['#e7dcc2', '#d8c8a4', '#c9573f']), [age, 0, WEAR.PLASTER, rng.next()], 7);
  }
  if (gear) {
    // coil of rope, a jerrycan, a polystyrene float box
    const s0 = hullPoint(0.22, 0.2, 1, o, 1);
    const coil = new THREE.TorusGeometry(0.16, 0.035, 6, 14);
    coil.rotateX(Math.PI / 2);
    coil.translate(s0.x, s0.y + 0.07, 0);
    W.add('wear', coil, '#c9b47c', [0.5, 0, WEAR.WOOD, rng.next()]);
    const s1 = hullPoint(0.5, 0.25, 1, o, 1);
    W.box('wear', 0.26, 0.3, 0.18, s1.x, s1.y + 0.15, rng.range(-0.08, 0.08), rng.range(-0.4, 0.4), rng.pick(['#2f6bb5', '#e1c13d', '#e8e6df']), [0.3, 0, WEAR.PAINT, rng.next()]);
    if (rng.chance(0.5)) {
      const s2 = hullPoint(0.78, 0.25, 1, o, 1);
      W.box('wear', 0.42, 0.24, 0.32, s2.x, s2.y + 0.12, 0, 0.1, '#ecebe5', [0.5, 0, WEAR.PLASTER, rng.next()]);
    }
  }
  // tiny flag at the stern
  if (rng.chance(0.7)) {
    const st = hullPoint(0.06, 1, 1, o);
    W.rod('wear', V(st.x, st.y, 0), V(st.x, st.y + 0.9, 0), 0.012, '#7d6b55', bw(), 4);
    W.box('wear', 0.22, 0.07, 0.006, st.x + 0.11, st.y + 0.85, 0, 0, '#d62b2b', [0.2, 0, WEAR.PAINT, rng.next()]);
    W.box('wear', 0.22, 0.07, 0.006, st.x + 0.11, st.y + 0.78, 0, 0, '#f2efe8', [0.2, 0, WEAR.PAINT, rng.next()]);
  }
  return { off, len };
}

// boats moored offshore: their own little meshes, moved every frame
export function createFloatingBoats(list, material) {
  const group = new THREE.Group();
  group.name = 'boats-afloat';
  const boats = list.map((b) => {
    const W = new WearParts();
    const info = buildJukung(W, b);
    const mesh = W.build({ wear: material }, { wear: { name: 'boat' } });
    group.add(mesh);
    return { b, mesh, info, y: b.y ?? -1, pitch: 0, roll: 0, ready: false };
  });
  const tmp = {};
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YZX');
  return {
    group,
    // t: the sea's clock (the same as uCoast.x)
    update(t, dt) {
      for (const B of boats) {
        const { x, z, rot } = B.b;
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        const hl = B.info.len * 0.4;
        // local (forward, side) -> world: forward = (cos rot, -sin rot), side = (sin rot, cos rot)
        const at = (f, sd) => seaHeight(x + f * c + sd * s, z - f * s + sd * c, t, tmp);
        const bow = at(hl, 0);
        const stern = at(-hl, 0);
        const port = at(0, -B.info.off);
        const stb = at(0, B.info.off);
        const mid = at(0, 0);
        const y = (bow + stern + port + stb + mid * 2) / 6 - 0.16;
        const pitch = Math.atan2(bow - stern, 2 * hl) * 0.85;
        const roll = Math.atan2(stb - port, 2 * B.info.off) * 0.7;
        const k = B.ready ? 1 - Math.exp(-dt * 3.5) : 1;
        B.ready = true;
        B.y += (y - B.y) * k;
        B.pitch += (pitch - B.pitch) * k;
        B.roll += (roll - B.roll) * k;
        e.set(-B.roll, rot, B.pitch);
        q.setFromEuler(e);
        B.mesh.position.set(x, B.y, z);
        B.mesh.quaternion.copy(q);
      }
    },
    dispose() {
      group.traverse((o) => o.geometry?.dispose());
    },
  };
}
