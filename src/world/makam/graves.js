import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { WEAR } from './materials.js';
import { addTube, addMesh } from '../kampung/plants.js';

// Graves of a kampung cemetery (makam desa), all oriented north-south with
// the head to the north (-z): raised tombs (kijing) faced with ceramic tiles
// or whitewashed cement around a bed of earth, plain earth mounds with wooden
// or stone headstones, old andesite graves with Demak-style "kurawal"
// headstones on stepped bases, an Aceh-style pillar, broken and fallen
// headstones. Plus the cemetery furniture: wall and gate, a cungkup (roofed
// shrine with a white kelambu over a revered grave) and the shed where the
// village keeps its keranda (bier).

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

export const TILE_COLORS = ['#e8e5dc', '#e8e5dc', '#c3d9c8', '#b8cddd', '#e6dbc0', '#7a3434', '#3c3d40', '#d9dfe4'];
const CEMENT = ['#d9d6cc', '#cfcabd', '#e2ded2', '#c8c4b8'];
const SOIL = ['#5a4431', '#4f3c2b', '#63503a'];
const WOOD = ['#8a7a64', '#77695a', '#9a8a70', '#6f5f4c'];
const ANDESITE = ['#77776f', '#6c6d66', '#83817a'];
const PAINT = ['#e9e6db', '#e9e6db', '#d8dccf', '#2f5d4a'];

// ---- headstone outlines (x across, y up, base at y = 0) ---------------------------------

function shapeRound(w, h) {
  const s = new THREE.Shape();
  const r = w / 2;
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, h - r);
  s.absarc(0, h - r, r, 0, Math.PI, false);
  s.lineTo(-r, 0);
  return s;
}
// onion dome with a small knob: a typical "kubah" nisan
function shapeKubah(w, h) {
  const s = new THREE.Shape();
  const r = w / 2;
  const body = h * 0.55;
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, body);
  s.lineTo(r * 0.86, body + h * 0.04);
  s.bezierCurveTo(r * 1.08, body + h * 0.2, r * 0.3, body + h * 0.3, r * 0.08, h * 0.95);
  s.lineTo(0, h);
  s.lineTo(-r * 0.08, h * 0.95);
  s.bezierCurveTo(-r * 0.3, body + h * 0.3, -r * 1.08, body + h * 0.2, -r * 0.86, body + h * 0.04);
  s.lineTo(-r, body);
  s.lineTo(-r, 0);
  return s;
}
// Demak-Troloyo "kurawal": wings at the shoulders, waisted, flame-like top
function shapeKurawal(w, h) {
  const s = new THREE.Shape();
  const r = w / 2;
  s.moveTo(-r * 0.78, 0);
  s.lineTo(r * 0.78, 0);
  s.lineTo(r * 0.78, h * 0.32);
  s.quadraticCurveTo(r * 1.08, h * 0.36, r, h * 0.48);
  s.quadraticCurveTo(r * 0.56, h * 0.52, r * 0.62, h * 0.64);
  s.bezierCurveTo(r * 0.8, h * 0.78, r * 0.3, h * 0.84, 0, h);
  s.bezierCurveTo(-r * 0.3, h * 0.84, -r * 0.8, h * 0.78, -r * 0.62, h * 0.64);
  s.quadraticCurveTo(-r * 0.56, h * 0.52, -r, h * 0.48);
  s.quadraticCurveTo(-r * 1.08, h * 0.36, -r * 0.78, h * 0.32);
  s.lineTo(-r * 0.78, 0);
  return s;
}
// wooden plank with a pointed "roof" head and two notches
function shapePlank(w, h) {
  const s = new THREE.Shape();
  const r = w / 2;
  const sh = h * 0.74;
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, sh);
  s.lineTo(r * 0.7, sh + h * 0.04);
  s.lineTo(r * 0.92, sh + h * 0.09);
  s.lineTo(0, h);
  s.lineTo(-r * 0.92, sh + h * 0.09);
  s.lineTo(-r * 0.7, sh + h * 0.04);
  s.lineTo(-r, sh);
  s.lineTo(-r, 0);
  return s;
}
function shapeFlat(w, h) {
  const s = new THREE.Shape();
  const r = w / 2;
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, h * 0.9);
  s.quadraticCurveTo(0, h * 1.08, -r, h * 0.9);
  s.lineTo(-r, 0);
  return s;
}
const SHAPES = { round: shapeRound, kubah: shapeKubah, kurawal: shapeKurawal, plank: shapePlank, flat: shapeFlat };

const _geoCache = new Map();
function headstoneGeo(kind, w, h, t) {
  const key = `${kind}|${w.toFixed(2)}|${h.toFixed(2)}|${t.toFixed(3)}`;
  let g = _geoCache.get(key);
  if (!g) {
    const bevel = Math.min(0.012, t * 0.15);
    g = new THREE.ExtrudeGeometry(SHAPES[kind](w, h), {
      depth: t - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
      curveSegments: kind === 'plank' ? 1 : 7,
    });
    g.translate(0, bevel, -(t - bevel * 2) / 2);
    _geoCache.set(key, g);
  }
  return g.clone();
}
export function clearGraveCache() {
  for (const g of _geoCache.values()) g.dispose();
  _geoCache.clear();
}

// place a geometry in the grave frame: local position, tilt (rx toward +z,
// rz sideways), yaw
function posed(geo, x, y, z, rx = 0, ry = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _m.compose(V(x, y, z), _q, V(1, 1, 1));
  geo.applyMatrix4(_m);
  return geo;
}

// mound of earth: a squashed half-ellipsoid with a slightly sagging crest
function moundGeo(w, l, h, rng) {
  const g = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = g.attributes.position;
  const ph = rng.range(0, 6);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const bump = 1 + 0.08 * Math.sin(x * 5 + ph) * Math.sin(z * 4 + ph * 1.3);
    p.setXYZ(i, x * w * 0.5, y * h * bump - 0.02, z * l * 0.5);
  }
  g.computeVertexNormals();
  return g;
}

// ---- one grave ----------------------------------------------------------------------------
// g: { x, z, rot, kind, age, seed, tilt, fresh, broken }
// W: WearParts (keys 'wear' and 'sign'), petals: list of { x, y, z, ... } for
// flower petals strewn on the bed; returns the footprint (half sizes) for
// the ground bake.
export function buildGrave(W, g, petals) {
  const rng = new RNG(g.seed);
  const age = g.age;
  const seed = () => rng.next();
  const local = new THREE.Matrix4().makeRotationY(g.rot).setPosition(g.x, 0, g.z);
  let foot = { w: 0.5, l: 1.1 };
  W.frame(local, () => {
    if (g.kind === 'tile' || g.kind === 'cement') {
      const tile = g.kind === 'tile';
      const L = rng.range(1.9, 2.15);
      const Wd = rng.range(0.82, 0.98);
      const H = rng.range(0.26, 0.42);
      const tc = tile ? rng.pick(TILE_COLORS) : rng.pick(CEMENT);
      const type = tile ? WEAR.TILE : WEAR.PLASTER;
      const wr = [age, 0, type, seed()];
      // plinth (cement, always) then the tomb box, open on top over an earth bed
      W.span('wear', -Wd / 2 - 0.06, Wd / 2 + 0.06, -0.05, 0.08, -L / 2 - 0.06, L / 2 + 0.06, rng.pick(CEMENT), [age, 0, WEAR.PLASTER, seed()]);
      const t = 0.11;
      const sink = g.broken ? rng.range(0.04, 0.12) : 0;
      W.span('wear', -Wd / 2, Wd / 2, 0.08, H, -L / 2, -L / 2 + t, tc, wr);
      W.span('wear', -Wd / 2, Wd / 2, 0.08, H - sink * 0.5, L / 2 - t, L / 2, tc, wr);
      W.span('wear', -Wd / 2, -Wd / 2 + t, 0.08, H, -L / 2 + t, L / 2 - t, tc, wr);
      if (g.broken) {
        // one long side has cracked and slumped outward
        W.box('wear', t, H - 0.12, L * 0.55, Wd / 2 - t / 2 + 0.05, 0.08 + (H - 0.12) / 2, L * 0.18, 0, tc, wr, 0, 0, -0.32);
        W.span('wear', Wd / 2 - t, Wd / 2, 0.08, H * 0.7, -L / 2 + t, -L * 0.08, tc, wr);
      } else {
        W.span('wear', Wd / 2 - t, Wd / 2, 0.08, H, -L / 2 + t, L / 2 - t, tc, wr);
      }
      // the earth bed inside
      const bedY = H - rng.range(0.04, 0.09);
      W.span('wear', -Wd / 2 + t, Wd / 2 - t, 0.08, bedY, -L / 2 + t, L / 2 - t, rng.pick(SOIL), [age, 0, WEAR.EARTH, seed()]);
      // headstone (tiled or cement) at the north end, a smaller one at the foot
      const kind = rng.pick(['round', 'kubah', 'round', 'flat', 'kubah']);
      const hw = Wd * rng.range(0.5, 0.62);
      const hh = rng.range(0.55, 0.85);
      const tilt = g.tilt ?? 0;
      W.add('wear', posed(headstoneGeo(kind, hw, hh, 0.1), 0, H - 0.02, -L / 2 + t / 2 + 0.02, tilt, 0, rng.range(-0.03, 0.03)), tc, wr);
      // name plaque of black granite on the face of the headstone
      const plaque = new THREE.BoxGeometry(hw * 0.62, hh * 0.32, 0.012);
      W.add('wear', posed(plaque, 0, H + hh * 0.38, -L / 2 + t / 2 + 0.078, tilt, 0, 0), '#202225', [age * 0.6, 1, WEAR.TILE, seed()]);
      const fh = hh * rng.range(0.55, 0.7);
      W.add('wear', posed(headstoneGeo(kind, hw * 0.85, fh, 0.09), 0, H - 0.02, L / 2 - t / 2 - 0.02, -tilt * 0.5, 0, rng.range(-0.04, 0.04)), tc, wr);
      foot = { w: Wd / 2 + 0.1, l: L / 2 + 0.1 };
      strewPetals(petals, g, rng, Wd - 2 * t, L - 2 * t, bedY);
    } else if (g.kind === 'mound' || g.kind === 'mound-stone') {
      const L = rng.range(1.7, 2.0);
      const Wd = rng.range(0.6, 0.8);
      const H = rng.range(0.14, 0.26);
      W.add('wear', moundGeo(Wd, L, H, rng), rng.pick(SOIL), [age, 0, WEAR.EARTH, seed()]);
      const wooden = g.kind === 'mound';
      for (const end of [-1, 1]) {
        const head = end < 0;
        const tilt = (g.tilt ?? 0) * (head ? 1 : -0.6) + rng.range(-0.05, 0.05);
        if (wooden) {
          const hgt = (head ? rng.range(0.6, 0.85) : rng.range(0.45, 0.6));
          W.add('wear', posed(headstoneGeo('plank', rng.range(0.16, 0.22), hgt, 0.035), 0, -0.25, end * (L / 2 - 0.12), tilt, rng.range(-0.08, 0.08), rng.range(-0.06, 0.06)), rng.pick(PAINT), [Math.min(1, age + 0.2), 0, WEAR.WOOD, seed()]);
        } else {
          const kind = rng.pick(['round', 'kurawal', 'flat']);
          const hgt = head ? rng.range(0.42, 0.6) : rng.range(0.3, 0.42);
          W.add('wear', posed(headstoneGeo(kind, rng.range(0.24, 0.32), hgt, 0.08), 0, -0.12, end * (L / 2 - 0.1), tilt, 0, rng.range(-0.05, 0.05)), rng.pick(ANDESITE), [age, 0, WEAR.STONE, seed()]);
        }
      }
      // a ring of half-buried stones on some
      if (rng.chance(0.45)) {
        const n = rng.int(10, 16);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const sx = Math.cos(a) * (Wd / 2 + 0.06);
          const sz = Math.sin(a) * (L / 2 + 0.06);
          const st = new THREE.IcosahedronGeometry(rng.range(0.06, 0.1), 0);
          st.scale(1, 0.6, 1.2);
          W.add('wear', posed(st, sx, 0.01, sz, rng.range(0, 3), rng.range(0, 3), 0), rng.pick(ANDESITE), [age, 0, WEAR.STONE, seed()]);
        }
      }
      foot = { w: Wd / 2 + 0.12, l: L / 2 + 0.12 };
      strewPetals(petals, g, rng, Wd * 0.6, L * 0.75, H * 0.7, true);
    } else if (g.kind === 'kuno') {
      // stepped andesite base (jirat) with a kurawal headstone
      const L = rng.range(1.9, 2.3);
      const Wd = rng.range(0.85, 1.05);
      const st = [age, 0, WEAR.STONE, seed()];
      const col = rng.pick(ANDESITE);
      W.span('wear', -Wd / 2 - 0.1, Wd / 2 + 0.1, -0.05, 0.16, -L / 2 - 0.1, L / 2 + 0.1, col, st);
      W.span('wear', -Wd / 2, Wd / 2, 0.16, 0.34, -L / 2, L / 2, col, st);
      W.span('wear', -Wd / 2 + 0.12, Wd / 2 - 0.12, 0.34, 0.46, -L / 2 + 0.12, L / 2 - 0.12, col, st);
      const tilt = (g.tilt ?? 0) + rng.range(-0.04, 0.04);
      W.add('wear', posed(headstoneGeo('kurawal', Wd * 0.62, rng.range(0.75, 0.95), 0.16), 0, 0.42, -L / 2 + 0.22, tilt, 0, rng.range(-0.05, 0.05)), col, st);
      W.add('wear', posed(headstoneGeo('kurawal', Wd * 0.52, rng.range(0.55, 0.7), 0.14), 0, 0.42, L / 2 - 0.22, -tilt * 0.6, 0, rng.range(-0.05, 0.05)), col, st);
      foot = { w: Wd / 2 + 0.15, l: L / 2 + 0.15 };
    } else if (g.kind === 'aceh') {
      // octagonal pillars with a bulb top on a stone base
      const st = [age, 0, WEAR.STONE, seed()];
      const col = rng.pick(ANDESITE);
      W.span('wear', -0.55, 0.55, -0.05, 0.3, -1.15, 1.15, col, st);
      for (const end of [-1, 1]) {
        const z = end * 0.85;
        const h = end < 0 ? 0.95 : 0.75;
        W.cyl('wear', 0.11, 0.13, h, 8, 0, 0.3 + h / 2, z, col, st);
        W.cyl('wear', 0.15, 0.15, 0.06, 8, 0, 0.3 + 0.03, z, col, st);
        const bulb = new THREE.SphereGeometry(0.15, 8, 6);
        bulb.scale(1, 1.3, 1);
        W.add('wear', posed(bulb, 0, 0.3 + h + 0.12, z), col, st);
        W.add('wear', posed(new THREE.ConeGeometry(0.06, 0.16, 8), 0, 0.3 + h + 0.36, z), col, st);
      }
      foot = { w: 0.65, l: 1.25 };
    } else if (g.kind === 'fallen') {
      // a sunken, forgotten grave: low ridge, headstone fallen flat in the grass
      const L = rng.range(1.7, 1.9);
      W.add('wear', moundGeo(0.65, L, 0.08, rng), rng.pick(SOIL), [age, 0, WEAR.EARTH, seed()]);
      const kind = rng.pick(['round', 'plank', 'kubah']);
      const wood = kind === 'plank';
      const geo = headstoneGeo(kind, wood ? 0.2 : 0.4, wood ? 0.7 : 0.6, wood ? 0.035 : 0.09);
      W.add('wear', posed(geo, rng.range(-0.3, 0.3), wood ? 0.02 : 0.05, -L / 2 - 0.2, -Math.PI / 2 + rng.range(-0.1, 0.1), rng.range(-0.6, 0.6), 0), wood ? rng.pick(WOOD) : rng.pick(CEMENT), [1, 0, wood ? WEAR.WOOD : WEAR.PLASTER, seed()]);
      foot = { w: 0.45, l: L / 2 + 0.3 };
    }
  });
  return foot;
}

// rose petals, kamboja flowers and strips of pandan leaf on the earth bed;
// most of it long dried out
function strewPetals(petals, g, rng, w, l, y, mound = false) {
  if (!g.fresh && !rng.chance(0.3)) return;
  const n = g.fresh ? rng.int(70, 110) : rng.int(12, 30);
  const cs = Math.cos(g.rot);
  const sn = Math.sin(g.rot);
  for (let i = 0; i < n; i++) {
    const lx = rng.range(-0.5, 0.5) * w;
    const lz = rng.range(-0.5, 0.5) * l;
    let ly = y + 0.006;
    if (mound) ly = y * Math.max(0, 1 - (lx * lx) / ((w / 1.2) ** 2) - (lz * lz) / ((l / 1.5) ** 2)) + 0.01;
    const r = rng.next();
    let kind;
    if (!g.fresh) kind = 'dry';
    else kind = r < 0.5 ? 'rose' : r < 0.75 ? 'kamboja' : r < 0.9 ? 'pandan' : 'rose-white';
    petals.push({ x: g.x + lx * cs + lz * sn, y: ly, z: g.z - lx * sn + lz * cs, rot: rng.range(0, Math.PI * 2), kind, s: rng.range(0.8, 1.2) });
  }
}

const PETAL_COLORS = {
  rose: ['#b3122a', '#c81d38', '#9a0f25'],
  'rose-white': ['#f1ebe1', '#ead9d2'],
  kamboja: ['#f4efe2', '#f2e7c4'],
  pandan: ['#3f7a2e', '#4f8a34'],
  dry: ['#6e4a2c', '#5a3c26', '#7b5a3a', '#4a3424'],
};

// one instanced mesh for all petals (tiny curled quads)
export function createPetals(list) {
  const geo = new THREE.PlaneGeometry(1, 1, 2, 1);
  geo.rotateX(-Math.PI / 2);
  // cup the petal a little
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.abs(p.getX(i)) * 0.35);
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const c = new THREE.Color();
  const rng = new RNG(616);
  list.forEach((it, i) => {
    const pandan = it.kind === 'pandan';
    s.set(pandan ? 0.012 : 0.03 * it.s, 1, pandan ? 0.09 * it.s : 0.024 * it.s);
    _e.set(rng.range(-0.25, 0.25), it.rot, rng.range(-0.25, 0.25));
    q.setFromEuler(_e);
    pos.set(it.x, it.y, it.z);
    mesh.setMatrixAt(i, m.compose(pos, q, s));
    c.set(rng.pick(PETAL_COLORS[it.kind])).multiplyScalar(rng.range(0.85, 1.08));
    mesh.setColorAt(i, c);
  });
  mesh.count = list.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = 'flowers';
  return mesh;
}

// ---- an umbrella left open over a grave (payung jenazah), faded and torn -------------
export function buildUmbrella(W, x, z, rot, seed) {
  const rng = new RNG(seed);
  const local = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
  W.frame(local, () => {
    const lean = rng.range(0.1, 0.22);
    const top = V(Math.sin(lean) * 1.25, 1.25 * Math.cos(lean), 0);
    W.rod('wear', V(0, -0.2, 0), top, 0.012, '#3a3a3a', [0.8, 0, WEAR.RUST, rng.next()]);
    const R = 0.55;
    const ribs = 8;
    const color = rng.pick(['#2a2a2e', '#203d33', '#3a2a4a']);
    for (let i = 0; i < ribs; i++) {
      if (rng.chance(0.15)) continue; // a torn panel
      const a0 = (i / ribs) * Math.PI * 2;
      const a1 = ((i + 1) / ribs) * Math.PI * 2;
      const tip = top.clone().add(V(0, 0.12, 0));
      const p0 = top.clone().add(V(Math.cos(a0) * R, -0.18, Math.sin(a0) * R));
      const p1 = top.clone().add(V(Math.cos(a1) * R, -0.18 - rng.range(0, 0.06), Math.sin(a1) * R));
      const g = new THREE.BufferGeometry().setFromPoints([tip, p0, p1, tip, p1, p0]);
      g.computeVertexNormals();
      W.add('cloth', g, color, [1, 0, WEAR.PLASTER, rng.next()]);
    }
  });
}

// ---- cemetery wall (pagar tembok) -------------------------------------------------------------
// along x at z, from x0 to x1, with gaps where it fell; returns rubble spots
export function buildCemeteryWall(W, { z, x0, x1, gate, gaps = [], h = 1.05, seed = 5 }) {
  const rng = new RNG(seed);
  const rubble = [];
  const t = 0.2;
  const step = 2.6;
  for (let x = x0; x < x1 - 0.01; x += step) {
    const xa = x;
    const xb = Math.min(x1, x + step);
    const mid = (xa + xb) / 2;
    const inGate = gate && xb > gate[0] && xa < gate[1];
    const gap = gaps.some(([g0, g1]) => mid > g0 && mid < g1);
    // pilaster at every joint
    if (!(gate && Math.abs(xa - gate[0]) < step && xa > gate[0] - 0.3 && xa < gate[1])) {
      const ph = h + 0.18;
      W.span('wear', xa - 0.16, xa + 0.16, -0.05, ph, z - 0.16, z + 0.16, '#d6d2c6', [rng.range(0.75, 1), rng.range(0.2, 0.55), WEAR.PLASTER, rng.next()]);
      W.span('wear', xa - 0.2, xa + 0.2, ph, ph + 0.07, z - 0.2, z + 0.2, '#cfcbbf', [0.9, 0, WEAR.PLASTER, rng.next()]);
    }
    if (inGate) continue;
    if (gap) {
      // a broken stub and a heap of bricks
      const sh = rng.range(0.15, 0.45);
      W.span('wear', xa + 0.16, xb - 0.16, -0.05, sh, z - t / 2, z + t / 2, '#d2cec2', [1, 0.85, WEAR.PLASTER, rng.next()]);
      rubble.push({ x: mid, z: z + rng.range(-0.3, 0.6), r: 0.9, n: rng.int(14, 24) });
      continue;
    }
    // jagged top where bricks have dropped out: the wall in short columns
    const cols = Math.max(3, Math.round((xb - xa - 0.32) / 0.32));
    const cw = (xb - xa - 0.32) / cols;
    const broken = rng.chance(0.35);
    const reveal = rng.range(0.25, 0.7);
    const age = rng.range(0.7, 1);
    const s0 = rng.next();
    for (let k = 0; k < cols; k++) {
      const cx0 = xa + 0.16 + k * cw;
      const drop = broken ? Math.max(0, Math.sin((k / cols) * Math.PI) * rng.range(0.25, 0.6) + rng.range(-0.15, 0.1)) : rng.chance(0.08) ? rng.range(0.05, 0.12) : 0;
      const top = h - drop;
      W.span('wear', cx0, cx0 + cw + 0.002, -0.05, top, z - t / 2, z + t / 2, '#dcd8cc', [age, reveal + drop * 0.6, WEAR.PLASTER, s0]);
      if (drop < 0.02) W.span('wear', cx0 - 0.002, cx0 + cw + 0.004, top, top + 0.05, z - t / 2 - 0.03, z + t / 2 + 0.03, '#d2cec2', [age, 0, WEAR.PLASTER, s0]);
    }
    if (broken) rubble.push({ x: mid, z: z + (rng.chance(0.5) ? -0.5 : 0.5), r: 0.6, n: rng.int(6, 12) });
  }
  return rubble;
}

// gate: two tall pillars with stepped caps and a rusty iron arch with a sign
export function buildGate(W, x0, x1, z, signGeoOut) {
  const rng = new RNG(91);
  for (const x of [x0, x1]) {
    const wr = [0.95, 0.35, WEAR.PLASTER, rng.next()];
    W.span('wear', x - 0.28, x + 0.28, -0.05, 2.1, z - 0.28, z + 0.28, '#dcd8cb', wr);
    W.span('wear', x - 0.34, x + 0.34, 2.1, 2.2, z - 0.34, z + 0.34, '#d0ccc0', wr);
    W.span('wear', x - 0.24, x + 0.24, 2.2, 2.34, z - 0.24, z + 0.24, '#d0ccc0', wr);
    const cap = new THREE.ConeGeometry(0.22, 0.4, 4);
    cap.rotateY(Math.PI / 4);
    W.add('wear', posed(cap, x, 2.54, z), '#cdc9bd', wr);
  }
  // iron arch with the sign hanging from it
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push(V(x0 + (x1 - x0) * t, 2.55 + Math.sin(Math.PI * t) * 0.45, z));
  }
  for (let i = 0; i < pts.length - 1; i++) W.rod('wear', pts[i], pts[i + 1], 0.03, '#2f4a3c', [0.95, 0, WEAR.RUST, 0.3]);
  for (const s of [-1, 1]) W.rod('wear', V((x0 + x1) / 2 + s * 0.7, 2.86, z), V((x0 + x1) / 2 + s * 0.7, 2.42, z), 0.01, '#3a3a3a', [1, 0, WEAR.RUST, 0.6]);
  // the board hangs a little askew
  const board = new THREE.BoxGeometry(1.7, 0.42, 0.03);
  posed(board, (x0 + x1) / 2, 2.2, z, 0, 0, -0.06);
  signGeoOut.push(board);
}

// rubble: brick and tile fragments in heaps
export function buildRubble(W, spots, seed = 3) {
  const rng = new RNG(seed);
  for (const s of spots) {
    for (let i = 0; i < s.n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const d = Math.sqrt(rng.next()) * s.r;
      const brick = rng.chance(0.75);
      const sz = brick ? [0.22, 0.06, 0.11] : [0.2, 0.015, 0.16];
      W.box('wear', sz[0] * rng.range(0.5, 1), sz[1], sz[2] * rng.range(0.6, 1), s.x + Math.cos(a) * d, sz[1] / 2 + rng.range(0, 0.12) * (1 - d / s.r), s.z + Math.sin(a) * d, rng.range(0, 3), brick ? rng.pick(['#9a4a2c', '#a85a36', '#c9c4b8']) : '#9c4f30', [0.9, brick ? 0 : 0, brick ? WEAR.STONE : WEAR.STONE, rng.next()], rng.range(-0.4, 0.4), rng.range(-0.4, 0.4));
    }
  }
}

// ---- cungkup: a small roofed shrine over a revered grave ------------------------------------
// R: roof builder (key 'roof'), cloth: Builder for the swaying kelambu
export function buildCungkup(W, cloth, { x, z, rot = 0, seed = 17 }) {
  const rng = new RNG(seed);
  const local = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
  const hw = 1.7;
  const hd = 2.0;
  const postH = 2.35;
  W.frame(local, () => {
    const age = 0.95;
    // raised floor with tiled top
    W.span('wear', -hw - 0.25, hw + 0.25, -0.05, 0.3, -hd - 0.25, hd + 0.25, '#cdc8bb', [age, 0.3, WEAR.PLASTER, rng.next()]);
    W.span('wear', -hw - 0.15, hw + 0.15, 0.3, 0.34, -hd - 0.15, hd + 0.15, '#2c4c3e', [age, 0, WEAR.TILE, rng.next()]);
    // posts
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        W.span('wear', sx * hw - 0.08, sx * hw + 0.08, 0.34, postH, sz * hd - 0.08, sz * hd + 0.08, '#6c5a46', [0.9, 0, WEAR.WOOD, rng.next()]);
        W.span('wear', sx * hw - 0.12, sx * hw + 0.12, 0.34, 0.55, sz * hd - 0.12, sz * hd + 0.12, '#d5d1c5', [age, 0, WEAR.PLASTER, rng.next()]);
      }
    }
    // ring beams
    for (const sz of [-1, 1]) W.span('wear', -hw - 0.15, hw + 0.15, postH - 0.14, postH, sz * hd - 0.07, sz * hd + 0.07, '#6c5a46', [0.9, 1, WEAR.WOOD, rng.next()]);
    for (const sx of [-1, 1]) W.span('wear', sx * hw - 0.07, sx * hw + 0.07, postH - 0.14, postH, -hd - 0.15, hd + 0.15, '#6c5a46', [0.9, 1, WEAR.WOOD, rng.next()]);
    // low rusty railing around it, one panel bent over
    const rail = [0.95, 0, WEAR.RUST, rng.next()];
    const railCol = '#2f5a48';
    for (const sz of [-1, 1]) {
      for (let k = -6; k <= 6; k++) {
        if (sz > 0 && Math.abs(k) < 2) continue; // the opening
        const xx = (k / 6) * (hw + 0.1);
        W.rod('wear', V(xx, 0.34, sz * (hd + 0.1)), V(xx, 0.95, sz * (hd + 0.1)), 0.012, railCol, rail, 4);
      }
      W.rod('wear', V(-hw - 0.1, 0.95, sz * (hd + 0.1)), V(sz > 0 ? -0.5 : hw + 0.1, 0.95, sz * (hd + 0.1)), 0.016, railCol, rail, 4);
      if (sz > 0) W.rod('wear', V(0.5, 0.95, hd + 0.1), V(hw + 0.1, 0.95, hd + 0.1), 0.016, railCol, rail, 4);
    }
    for (const sx of [-1, 1]) {
      for (let k = -7; k <= 7; k++) {
        const zz = (k / 7) * (hd + 0.1);
        const bend = sx > 0 && k > 2 ? (k - 2) * 0.12 : 0;
        W.rod('wear', V(sx * (hw + 0.1), 0.34, zz), V(sx * (hw + 0.1 + bend * 0.6), 0.95 - bend * 0.4, zz), 0.012, railCol, rail, 4);
      }
      W.rod('wear', V(sx * (hw + 0.1), 0.95, -hd - 0.1), V(sx * (hw + 0.1), 0.95, hd + 0.1), 0.016, railCol, rail, 4);
    }
    // hip roof (limasan) of genteng with gaps, ridge and a little mustaka
    const eave = postH;
    const over = 0.45;
    const ridgeY = eave + 1.25;
    const ex = hw + over;
    const ez = hd + over;
    const rx = 0.35;
    const rcol = (x, y, zz, c) => c.set('#c98b6a').multiplyScalar(0.92 + 0.08 * Math.sin(x * 3 + zz * 2));
    const roofW = [0.95, 0.22, WEAR.PLASTER, rng.next()];
    const up = V(0, 1, 0);
    // front / back trapezoids, side triangles
    for (const s of [-1, 1]) {
      const a = V(-ex, eave, s * ez);
      const b = V(ex, eave, s * ez);
      const c = V(rx, ridgeY, 0);
      const d = V(-rx, ridgeY, 0);
      const pts = s > 0 ? [a, b, c, d] : [b, a, d, c];
      const vAxis = new THREE.Vector3().subVectors(c, b).setX(0).normalize();
      W.poly('roof', pts, rcol, roofW, V(1, 0, 0), vAxis, 1.6);
      const e = V(s * ex, eave, -ez);
      const f = V(s * ex, eave, ez);
      const gp = V(s * rx, ridgeY, 0);
      const tri = s > 0 ? [e, gp, f] : [f, gp, e];
      const va = new THREE.Vector3().subVectors(gp, V(s * ex, eave, 0)).setZ(0).normalize();
      W.poly('roof', tri, rcol, roofW, V(0, 0, 1), va, 1.6);
    }
    void up;
    W.rod('wear', V(-rx - 0.05, ridgeY + 0.02, 0), V(rx + 0.05, ridgeY + 0.02, 0), 0.05, '#8c5a40', [0.9, 0, WEAR.STONE, rng.next()]);
    W.add('wear', posed(new THREE.ConeGeometry(0.12, 0.5, 6), 0, ridgeY + 0.3, 0), '#7a5a40', [1, 0, WEAR.STONE, rng.next()]);
    // rafters under the eaves (visible through the missing tiles)
    for (let k = -4; k <= 4; k++) {
      const xx = (k / 4) * ex * 0.9;
      for (const s of [-1, 1]) W.rod('wear', V(xx, eave + 0.03, s * ez), V(xx * 0.3, ridgeY - 0.08, 0), 0.025, '#5c4c3c', [1, 0, WEAR.WOOD, rng.next()], 4);
    }
    // a tiled kijing with a dark granite headstone inside
    W.span('wear', -0.5, 0.5, 0.34, 0.75, -1.05, 1.05, '#e9e6dc', [0.6, 0, WEAR.TILE, rng.next()]);
    W.add('wear', posed(headstoneGeo('kubah', 0.56, 0.85, 0.1), 0, 0.73, -0.9), '#26282b', [0.5, 0.5, WEAR.TILE, rng.next()]);
    W.add('wear', posed(headstoneGeo('kubah', 0.46, 0.6, 0.09), 0, 0.73, 0.9), '#26282b', [0.5, 0.5, WEAR.TILE, rng.next()]);
  });
  // kelambu: white cloth hanging from the ring beams, dirty at the hem, torn
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  const toW = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const hang = (ax, az, bx, bz) => {
    const [x0, z0] = toW(ax, az);
    const [x1, z1] = toW(bx, bz);
    clothSheet(cloth, V(x0, postH - 0.15, z0), V(x1, postH - 0.15, z1), postH - 0.55, rng);
  };
  const ci = 0.25;
  hang(-hw + ci, -hd + ci, hw - ci, -hd + ci);
  hang(-hw + ci, hd - ci, -0.35, hd - ci);
  hang(0.6, hd - ci, hw - ci, hd - ci);
  hang(-hw + ci, -hd + ci, -hw + ci, hd - ci);
  hang(hw - ci, -hd + ci, hw - ci, 0.2);
  return { hw: hw + 0.3, hd: hd + 0.3 };
}

// a cloth sheet between two points along the top, hanging height h, with a
// ragged hem, gathered in folds; sway grows towards the hem
export function clothSheet(B, a, b, h, rng, color = '#e4dccb') {
  const cols = Math.max(4, Math.round(a.distanceTo(b) / 0.12));
  const rows = 7;
  const across = new THREE.Vector3().subVectors(b, a);
  const out = V(-across.z, 0, across.x).normalize();
  const c = new THREE.Color();
  const hem = [];
  for (let i = 0; i <= cols; i++) hem.push(h * (1 - (rng.chance(0.18) ? rng.range(0.15, 0.5) : rng.range(0, 0.08))));
  const base = B.v;
  const ph = rng.range(0, 10);
  // u in metres along the sheet so the cloth texture keeps its scale
  const len = a.distanceTo(b);
  const u0 = rng.range(0, 1);
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const fold = Math.sin(u * cols * 1.4 + ph) * 0.05 * (0.4 + t);
      const p = a.clone().lerp(b, u).addScaledVector(out, fold);
      p.y -= hem[i] * t;
      const dirt = THREE.MathUtils.smoothstep(t, 0.55, 1);
      c.set(color).lerp(new THREE.Color('#8e8270'), dirt * 0.7).multiplyScalar(0.92 + 0.08 * Math.sin(u * 9 + ph));
      B.vert(p.x, p.y, p.z, out.x, 0.25, out.z, u0 + u * len, t, c, ph + u * 2.0, 0.02 + t * t * 0.12);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < cols; i++) {
      const k = base + r * (cols + 1) + i;
      B.quad(k, k + 1, k + cols + 2, k + cols + 1);
    }
  }
}

// ---- the keranda shed (rumah keranda) -------------------------------------------------------
export function buildKerandaShed(W, { x, z, rot = 0, seed = 23 }) {
  const rng = new RNG(seed);
  const local = new THREE.Matrix4().makeRotationY(rot).setPosition(x, 0, z);
  W.frame(local, () => {
    const hw = 1.5;
    const hd = 1.0;
    const H = 2.2;
    const wood = () => [1, 0, WEAR.WOOD, rng.next()];
    W.span('wear', -hw - 0.1, hw + 0.1, -0.05, 0.18, -hd - 0.1, hd + 0.1, '#bdb8ac', [1, 0, WEAR.PLASTER, rng.next()]);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) W.span('wear', sx * hw - 0.06, sx * hw + 0.06, 0.18, H + (sz < 0 ? 0.3 : 0), sz * hd - 0.06, sz * hd + 0.06, '#6f604e', wood());
    // back and side walls of planks, some missing
    for (let k = 0; k < 9; k++) {
      if (rng.chance(0.25)) continue;
      const y = 0.3 + k * 0.24;
      W.span('wear', -hw, hw, y, y + 0.2, -hd - 0.03, -hd + 0.01, '#776650', [1, 1, WEAR.WOOD, rng.next()]);
    }
    // sloping zinc roof, rusty
    const ry0 = H + 0.3;
    const ry1 = H;
    const pts = [V(-hw - 0.3, ry1, hd + 0.4), V(hw + 0.3, ry1, hd + 0.4), V(hw + 0.3, ry0 + 0.04, -hd - 0.3), V(-hw - 0.3, ry0 + 0.04, -hd - 0.3)];
    W.poly('wear', pts, '#9a9a94', [1, 0, WEAR.RUST, rng.next()], V(1, 0, 0), V(0, 0, 1), 1);
    W.poly('wear', [pts[3], pts[2], pts[1], pts[0]], '#8a8a84', [1, 0, WEAR.RUST, rng.next()], V(1, 0, 0), V(0, 0, 1), 1);
    // the bier: a long frame with carrying poles and an arched cage on top
    const ky = 0.62;
    const iron = () => [1, 0, WEAR.RUST, rng.next()];
    const green = '#2f5a3e';
    W.span('wear', -0.95, 0.95, ky - 0.04, ky, -0.32, 0.32, '#5d5140', [1, 1, WEAR.WOOD, rng.next()]);
    for (const sz of [-1, 1]) W.rod('wear', V(-1.45, ky - 0.02, sz * 0.3), V(1.45, ky - 0.02, sz * 0.3), 0.025, '#4f4434', wood(), 5);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) W.rod('wear', V(sx * 0.85, 0.18, sz * 0.3), V(sx * 0.85, ky, sz * 0.3), 0.02, green, iron(), 4);
    for (let k = 0; k <= 5; k++) {
      const xx = -0.9 + k * 0.36;
      let prev = null;
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * Math.PI;
        const p = V(xx, ky + Math.sin(a) * 0.4, Math.cos(a) * 0.32);
        if (prev) W.rod('wear', prev, p, 0.012, green, iron(), 4);
        prev = p;
      }
    }
    W.rod('wear', V(-0.9, ky + 0.4, 0), V(0.9, ky + 0.4, 0), 0.014, green, iron(), 4);
  });
}

// ---- iron goal frames, rusted ----------------------------------------------------------------
export function buildRustyGoals(W, F) {
  const gw = F.goalHalfWidth;
  const gh = F.goalHeight;
  const db = F.goalDepthBottom;
  const panels = [];
  const rng = new RNG(4040);
  for (const s of [-1, 1]) {
    const x0 = s * F.halfLength;
    const xb = s * (F.halfLength + db);
    const paint = () => [rng.range(0.75, 0.95), 0, WEAR.RUST, rng.next()];
    for (const z of [-gw, gw]) {
      W.rod('wear', V(x0, -0.1, z), V(x0, gh, z), 0.055, '#e4e2da', paint(), 10);
      W.rod('wear', V(x0, gh, z), V(xb, 0.02, z), 0.025, '#e4e2da', paint(), 6);
    }
    W.rod('wear', V(x0, gh, -gw - 0.05), V(x0, gh - 0.025, gw + 0.05), 0.055, '#e4e2da', paint(), 10);
    W.rod('wear', V(xb, 0.03, -gw), V(xb, 0.03, gw), 0.025, '#e4e2da', paint(), 6);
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

// a torn old net: the kampung net texture with ragged holes and a sagging hem
export function createTornNet(netTex, panels, shared) {
  const pos = [];
  const uv = [];
  for (const p of panels) {
    const [a, b, c, d, uw, vh] = p;
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(0, 0, uw, 0, uw, vh, 0, 0, uw, vh, 0, vh);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ map: netTex, color: '#4a4a42', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = shared.uNoise;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNoise;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
  {
    float n = texture2D(uNoise, vMapUv * 0.09).r * 0.65 + texture2D(uNoise, vMapUv * 0.31 + 0.4).g * 0.35;
    if (n > 0.6) discard;
    diffuseColor.a *= 1.0 - smoothstep(0.5, 0.6, n) * 0.7;
  }`
      );
  };
  mat.customProgramCacheKey = () => 'makam-net-v1';
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 2;
  mesh.name = 'nets';
  return mesh;
}

export { addTube, addMesh };
