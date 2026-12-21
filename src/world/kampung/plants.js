import * as THREE from 'three';
import { RNG } from '../../core/random.js';

// Tropical plants for the kampung: banana plants, coconut palms and instanced
// clumps of blades (young rice, reeds, wild grass). Everything that moves in
// the wind uses the same sway as the park foliage, so leaves, fronds and the
// bamboo culms they hang on stay together.

// ---- geometry builder ------------------------------------------------------------

export class Builder {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.s = [];
    this.i = [];
    this.v = 0;
  }
  vert(x, y, z, nx, ny, nz, u, v, col, ph = 0, amp = 0) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.uv.push(u, v);
    this.c.push(col.r, col.g, col.b);
    this.s.push(ph, amp);
    return this.v++;
  }
  tri(a, b, c) {
    this.i.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.i.push(a, b, c, a, c, d);
  }
  get empty() {
    return this.v === 0;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 2));
    g.setIndex(this.v > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const _t = new THREE.Vector3();
const _n = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Vector3();
const _col = new THREE.Color();
const _side = new THREE.Vector3();

// Tube along a polyline. radius(t), color(t, out), sway(p, t) -> amp; v in
// texture repeats = arc length / vRepeat.
export function addTube(B, pts, { radius, color, seg = 6, vRepeat = 1, phase = 0, sway = () => 0, uOffset = 0, vOffset = 0 }) {
  const n = pts.length;
  const len = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const L = len[n - 1] || 1;
  // parallel-transport frame
  _t.subVectors(pts[1], pts[0]).normalize();
  _n.set(0, 0, 1);
  if (Math.abs(_t.z) > 0.9) _n.set(1, 0, 0);
  _b.crossVectors(_t, _n).normalize();
  _n.crossVectors(_b, _t).normalize();
  let prev = -1;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    _q.subVectors(b, a).normalize();
    // rotate the frame onto the new tangent
    _n.addScaledVector(_q, -_n.dot(_q)).normalize();
    _b.crossVectors(_q, _n).normalize();
    const t = len[i] / L;
    const r = radius(t);
    color(t, _col);
    const amp = sway(pts[i], t);
    const ring = B.v;
    for (let k = 0; k <= seg; k++) {
      const ang = (k / seg) * Math.PI * 2;
      const cs = Math.cos(ang);
      const sn = Math.sin(ang);
      const nx = _n.x * cs + _b.x * sn;
      const ny = _n.y * cs + _b.y * sn;
      const nz = _n.z * cs + _b.z * sn;
      const p = pts[i];
      B.vert(p.x + nx * r, p.y + ny * r, p.z + nz * r, nx, ny, nz, k / seg + uOffset, len[i] / vRepeat + vOffset, _col, phase, amp);
    }
    if (prev >= 0) {
      for (let k = 0; k < seg; k++) B.quad(prev + k, prev + k + 1, ring + k + 1, ring + k);
    }
    prev = ring;
  }
  return L;
}

// Leaf strip along a midrib (left edge, midrib, right edge per row). side[i]
// is a unit vector across the leaf, width(t) the half width, drop(t) how far
// the edges hang below the midrib. u: u0..u1 across (an atlas slot), v: 0..1
// along.
// lift: tilts the shading normal upward (thin, hanging leaves catch the sky)
export function addLeaf(B, pts, side, { width, drop, color, phase = 0, sway = (t) => t * t * 0.1, vFlip = false, u0 = 0, u1 = 1, lift = 0 }) {
  const n = pts.length;
  let prev = -1;
  // the lit (front) face must be the upper one: double-sided materials flip
  // the normal on back faces, so winding and normal have to agree
  const m = Math.floor(n / 2);
  _t.subVectors(pts[Math.min(n - 1, m + 1)], pts[Math.max(0, m - 1)]);
  const flip = _n.crossVectors(side[m], _t).y < 0 ? -1 : 1;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const p = pts[i];
    const s = _side.copy(side[i]).multiplyScalar(flip);
    const w = width(t);
    const d = drop(t);
    _t.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    _n.crossVectors(s, _t).normalize();
    if (_n.y < 0) _n.negate();
    if (lift) {
      _n.y += lift;
      _n.normalize();
    }
    color(t, _col);
    const amp = sway(t);
    const v = vFlip ? 1 - t : t;
    const row = B.v;
    B.vert(p.x - s.x * w, p.y - s.y * w - d, p.z - s.z * w, _n.x, _n.y, _n.z, u0, v, _col, phase, amp);
    B.vert(p.x, p.y, p.z, _n.x, _n.y, _n.z, (u0 + u1) / 2, v, _col, phase, amp);
    B.vert(p.x + s.x * w, p.y + s.y * w - d, p.z + s.z * w, _n.x, _n.y, _n.z, u1, v, _col, phase, amp);
    if (prev >= 0) {
      B.quad(prev, prev + 1, row + 1, row);
      B.quad(prev + 1, prev + 2, row + 2, row + 1);
    }
    prev = row;
  }
}

// ---- wind-swayed materials --------------------------------------------------------

const SWAY_PARS = /* glsl */ `
attribute vec2 aSway; // phase, amplitude (m at full wind)
uniform float uTime;
uniform vec4 uWind;
uniform float uFlutter;
`;
const SWAY_BEGIN = /* glsl */ `
  vec3 transformed = vec3(position);
  {
    float ph = aSway.x;
    float s1 = sin(uTime * 1.15 + ph);
    float s2 = sin(uTime * 1.9 + ph * 1.3 + 1.7);
    float amp = aSway.y * uWind.z;
    transformed.xz += uWind.xy * (s1 * 0.6 + s2 * 0.4 + 0.6) * amp;
    transformed.y += s2 * amp * 0.12;
    transformed.y += sin(uTime * 4.3 + ph * 3.1 + position.x * 1.7 + position.z * 1.3) * aSway.y * uFlutter * uWind.z;
  }
`;
const FADE_VERT = /* glsl */ `
#include <project_vertex>
  {
    vec3 fwp = (modelMatrix * vec4(transformed, 1.0)).xyz;
    float below = smoothstep(1.0, 4.0, cameraPosition.y - fwp.y);
    vCamFade = max(smoothstep(uFade.x, uFade.y, distance(cameraPosition, fwp)), 1.0 - below);
  }
`;
const FADE_FRAG = /* glsl */ `
#include <clipping_planes_fragment>
  if (vCamFade < 0.999) {
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (ign > vCamFade) discard;
  }
`;

// Lambert + vertex colours + sway (+ optional dissolve near the camera, like
// the park's tree trunks). Returns the material and its shadow depth material.
export function createSwayMaterial(shared, { map = null, alphaTest = 0, side = THREE.FrontSide, flutter = 0, fade = false, fadeRange = [14, 24], translucent = false, key }) {
  const uniforms = {
    uTime: shared.uTime,
    uWind: shared.uWind,
    uFlutter: { value: flutter },
    uFade: { value: new THREE.Vector2(fadeRange[0], fadeRange[1]) },
  };
  const patch = (withFade) => (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let vs = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SWAY_PARS}${withFade ? 'uniform vec2 uFade;\nvarying float vCamFade;\n' : ''}`)
      .replace('#include <begin_vertex>', SWAY_BEGIN);
    if (withFade) vs = vs.replace('#include <project_vertex>', FADE_VERT);
    shader.vertexShader = vs;
    if (translucent && !shader.isDepth) {
      // thin leaves: the underside glows with the light coming through, so it
      // is lit like the top instead of being flipped into darkness
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\n  normal = normalize(vNormal);'
      );
    }
    if (withFade) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vCamFade;')
        .replace('#include <clipping_planes_fragment>', FADE_FRAG);
    }
  };
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest, side });
  if (side === THREE.DoubleSide) material.shadowSide = THREE.DoubleSide;
  material.onBeforeCompile = patch(fade);
  material.customProgramCacheKey = () => `kampung-sway-${key}-${fade ? 1 : 0}-${translucent ? 1 : 0}`;
  const depthMaterial = new THREE.MeshDepthMaterial({ map, alphaTest: alphaTest || 0 });
  const depthPatch = patch(false);
  depthMaterial.onBeforeCompile = (shader) => {
    shader.isDepth = true;
    depthPatch(shader);
  };
  depthMaterial.customProgramCacheKey = () => `kampung-sway-depth-${key}`;
  return { material, depthMaterial };
}

export function swayMesh(geo, mats, { cast = true, receive = true, name = '' } = {}) {
  const mesh = new THREE.Mesh(geo, mats.material);
  mesh.customDepthMaterial = mats.depthMaterial;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.name = name;
  return mesh;
}

// ---- banana plants & coconut palms ----------------------------------------------------

const DEG = Math.PI / 180;
const GOLDEN = 2.39996;
const lerp = THREE.MathUtils.lerp;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SLOT = 1 / 4; // banana leaf atlas: fresh, torn, shredded, dead

export class PlantFactory {
  constructor() {
    this.stems = new Builder(); // banana pseudostems, petioles, rolled young leaves
    this.leaves = new Builder(); // banana blades (atlas)
    this.trunks = new Builder(); // palm trunks
    this.fronds = new Builder(); // palm rachises + leaflets (vertex colours)
    this.fruit = new Builder(); // banana bunches, coconuts (plain vertex colours)
    this.colliders = [];
  }

  // A banana clump member: a tapering pseudostem, leaves on petioles that
  // spiral out of its top (the youngest still rolled up, the oldest torn into
  // strips and hanging), dry leaves and sheaths clinging to the stem.
  banana({ x, z, h = 2.6, seed = 1, leaves = 8, bunch = false, scale = 1 }) {
    const rng = new RNG(seed);
    h *= scale;
    const lx = rng.range(-0.15, 0.15);
    const lz = rng.range(-0.15, 0.15);
    const ph = x * 0.37 + z * 0.23;
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      pts.push(V(x + lx * t * t, -0.08 + (h + 0.08) * t, z + lz * t * t));
    }
    const top = pts[6];
    const r0 = rng.range(0.12, 0.16) * scale;
    addTube(this.stems, pts, {
      radius: (t) => r0 * (1.12 - 0.42 * t) * (t < 0.05 ? 1.1 : 1),
      color: (t, c) => c.setScalar(0.9 + 0.12 * t),
      seg: 10,
      vRepeat: h + 0.08,
      phase: ph,
      sway: (p, t) => t * t * 0.05,
    });
    // the newest leaf, still rolled into a pale spike
    {
      const L = rng.range(0.6, 1.05) * scale;
      const a = rng.range(0, Math.PI * 2);
      const cp = [];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        cp.push(V(top.x + Math.cos(a) * 0.12 * t * t, top.y - 0.1 + L * t, top.z + Math.sin(a) * 0.12 * t * t));
      }
      addTube(this.stems, cp, {
        radius: (t) => 0.045 * scale * (1 - t * 0.85),
        color: (t, c) => c.setRGB(1.15, 1.2, 0.95),
        seg: 6,
        vRepeat: L / 0.5,
        vOffset: 0.45,
        phase: ph,
        sway: (p, t) => 0.05 + t * 0.06,
      });
    }
    const tint = rng.range(0.92, 1.06);
    for (let i = 0; i < leaves; i++) {
      const r = leaves > 1 ? i / (leaves - 1) : 0.5; // 0 young (upright) .. 1 old (low, drooping)
      const yaw = i * GOLDEN + rng.range(-0.3, 0.3);
      const dir = V(Math.cos(yaw), 0, Math.sin(yaw));
      const sideV = V(-dir.z, 0, dir.x);
      // petiole
      const pel = lerp(72, 36, r) * DEG + rng.range(-0.12, 0.12);
      const plen = rng.range(0.3, 0.55) * scale;
      const pb = top.clone().add(V(dir.x * r0 * 0.45, -0.04 - r * 0.32 * scale, dir.z * r0 * 0.45));
      const pe = pb.clone().addScaledVector(dir, Math.cos(pel) * plen);
      pe.y += Math.sin(pel) * plen;
      addTube(this.stems, [pb, pb.clone().lerp(pe, 0.5), pe], {
        radius: (t) => (0.034 - 0.012 * t) * scale,
        color: (t, c) => c.setScalar(1.06),
        seg: 5,
        vRepeat: plen / 0.5,
        vOffset: 0.45,
        phase: ph,
        sway: (p, t) => 0.05 + t * 0.03,
      });
      // blade
      const hang = r > 0.8 && rng.chance(0.6);
      const L = lerp(1.35, 2.3, Math.min(1, r * 1.7)) * rng.range(0.9, 1.1) * scale;
      const el0 = hang ? rng.range(-8, 12) * DEG : pel - rng.range(0, 14) * DEG;
      const bend = (hang ? rng.range(70, 105) : lerp(28, 95, r) + rng.range(-10, 10)) * DEG;
      const roll = rng.range(-0.35, 0.35);
      const mid = [];
      const side = [];
      const p = pe.clone();
      const N = 12;
      for (let k = 0; k < N; k++) {
        const t = k / (N - 1);
        mid.push(p.clone());
        const el = el0 - bend * Math.pow(t, 1.6);
        const s = sideV.clone();
        s.y = Math.sin(roll * t);
        side.push(s.normalize());
        p.addScaledVector(dir, (Math.cos(el) * L) / (N - 1));
        p.y += (Math.sin(el) * L) / (N - 1);
      }
      const slot = r < 0.2 ? 0 : r < 0.55 ? rng.pick([0, 1, 1]) : rng.pick([1, 2, 2]);
      const yellow = hang ? rng.range(0.4, 0.9) : r > 0.85 && rng.chance(0.4) ? rng.range(0.2, 0.5) : 0;
      const young = r < 0.15;
      addLeaf(this.leaves, mid, side, {
        width: () => 0.3 * scale * (young ? 0.8 : 1),
        drop: (t) => (0.03 + 0.13 * t) * scale * (young ? 0.5 : 1),
        color: (t, c) => {
          if (young) c.setRGB(1.1, 1.12, 0.9);
          else c.setRGB(1, 1, 0.96);
          c.multiplyScalar(tint * rng.range(0.98, 1.02));
          if (yellow) c.lerp(_tmpC.setRGB(1.3, 1.12, 0.55), yellow * (0.4 + 0.6 * t));
        },
        phase: ph,
        sway: (t) => 0.06 + t * t * 0.22,
        vFlip: true,
        u0: slot * SLOT,
        u1: (slot + 1) * SLOT,
      });
    }
    // dead leaves: the petiole snapped and the dry blade hangs down,
    // twisting a little
    const dead = rng.int(0, 2);
    for (let i = 0; i < dead; i++) {
      const yaw = rng.range(0, Math.PI * 2);
      const dir = V(Math.cos(yaw), 0, Math.sin(yaw));
      const twist = rng.range(-0.9, 0.9);
      const L = rng.range(1.0, 1.6) * scale;
      const mid = [];
      const side = [];
      const p = top.clone().addScaledVector(dir, r0 + 0.05);
      p.y -= rng.range(0.15, 0.4) * scale;
      for (let k = 0; k < 9; k++) {
        const t = k / 8;
        mid.push(p.clone());
        const a = yaw + Math.PI / 2 + twist * t;
        side.push(V(Math.cos(a), 0, Math.sin(a)));
        p.addScaledVector(dir, k < 2 ? 0.12 : 0.03);
        p.y -= k < 2 ? 0.08 : L / 7;
      }
      const shade = rng.range(0.9, 1.1);
      addLeaf(this.leaves, mid, side, {
        width: (t) => 0.22 * scale * (1 - 0.3 * t) * Math.min(1, 0.4 + t * 4),
        drop: (t) => 0.05 * t,
        lift: 0.9,
        color: (t, c) => c.setScalar(shade),
        phase: ph,
        sway: (t) => 0.03 + t * 0.05,
        vFlip: true,
        u0: 3 * SLOT,
        u1: 4 * SLOT,
      });
    }
    // dry sheath strips peeling off the foot of the stem
    const strips = rng.int(2, 4);
    for (let i = 0; i < strips; i++) {
      const a = rng.range(0, Math.PI * 2);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const y0 = rng.range(0.45, 0.95) * scale;
      const mid = [];
      const side = [];
      for (let k = 0; k < 5; k++) {
        const t = k / 4;
        const rr = r0 * 1.1 * (1.04 + 0.5 * (1 - t) * (1 - t));
        mid.push(V(x + ca * rr, y0 * (1 - t) - 0.02, z + sa * rr));
        side.push(V(-sa, 0, ca));
      }
      addLeaf(this.leaves, mid, side, {
        width: () => 0.06 * scale,
        drop: () => 0,
        lift: 0.6,
        color: (t, c) => c.setScalar(rng.range(0.85, 1.0)),
        phase: ph,
        sway: () => 0.01,
        vFlip: true,
        u0: 3.3 * SLOT,
        u1: 3.7 * SLOT,
      });
    }
    if (bunch) this._bunch(top, rng, scale);
    this.colliders.push({ x, z, r: r0 * 1.3 });
  }

  _bunch(top, rng, scale) {
    const yaw = rng.range(0, Math.PI * 2);
    const dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const pts = [];
    const p = top.clone();
    p.y -= 0.1;
    for (let i = 0; i <= 6; i++) {
      pts.push(p.clone());
      const t = i / 6;
      p.addScaledVector(dir, 0.13 * (1 - t));
      p.y += 0.05 - 0.2 * t * 1.3;
    }
    addTube(this.fruit, pts, { radius: () => 0.03 * scale, color: (t, c) => c.set('#7d8a4a'), seg: 5 });
    // hands of fingers spiralling round the upper stalk
    const g = new THREE.CylinderGeometry(0.022, 0.03, 0.17, 5);
    for (let k = 0; k < 6; k++) {
      const c = pts[2 + Math.min(3, Math.floor(k / 2))];
      const yb = c.y - (k % 2) * 0.09;
      for (let f = 0; f < 9; f++) {
        const a = (f / 9) * Math.PI * 2 + k;
        addMesh(this.fruit, g, {
          x: c.x + Math.cos(a) * 0.09,
          y: yb,
          z: c.z + Math.sin(a) * 0.09,
          rx: Math.sin(a) * 0.9,
          rz: -Math.cos(a) * 0.9,
          color: _tmpC.set('#7f9a3c').multiplyScalar(rng.range(0.85, 1.1)),
        });
      }
    }
    g.dispose();
    const heart = new THREE.ConeGeometry(0.07, 0.24, 7);
    heart.rotateX(Math.PI);
    const end = pts[6];
    addMesh(this.fruit, heart, { x: end.x, y: end.y - 0.1, z: end.z, color: _tmpC.set('#6a2638') });
    heart.dispose();
  }

  // A coconut palm: slender grey trunk with a swollen foot that leans out
  // and curves back up, a fibrous crown, 20+ arching fronds whose leaflets
  // hang from the rachis in a V, dead fronds hanging under the crown and
  // bunches of coconuts.
  // Optional (coast map): crown scales the fronds, young (0..1) gives a
  // short palm with an upright crown and no nuts, sweep bends the crown
  // towards sweepYaw like a palm that has grown in the sea wind.
  palm({ x, z, h = 10, seed = 1, lean = 0.12, yaw = 0, crown = 1, young = 0, sweep = 0, sweepYaw = 0 }) {
    const rng = new RNG(seed);
    const dir = V(Math.cos(yaw), 0, Math.sin(yaw));
    const across = V(-dir.z, 0, dir.x);
    const wob = rng.range(-0.035, 0.035);
    const pts = [];
    const N = 18;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const off = h * lean * (1.7 * t - 0.7 * t * t);
      const s = h * wob * Math.sin(Math.PI * t * 1.3);
      pts.push(V(x + dir.x * off + across.x * s, i === 0 ? -0.15 : h * t, z + dir.z * off + across.z * s));
    }
    const top = pts[N];
    const ph = x * 0.29 + z * 0.41;
    const foot = 0.7 / h;
    const base = rng.range(0.92, 1.05);
    addTube(this.trunks, pts, {
      radius: (t) => 0.15 + 0.035 * (1 - t) + 0.15 * Math.pow(Math.max(0, 1 - t / foot), 2),
      color: (t, c) => {
        c.setRGB(0.6, 0.55, 0.49).lerp(_tmpC.setRGB(0.84, 0.8, 0.74), Math.min(1, t * 2.2));
        if (t > 0.9) c.lerp(_tmpC.setRGB(0.78, 0.68, 0.52), (t - 0.9) * 10);
        c.multiplyScalar(base);
      },
      seg: 10,
      vRepeat: 1.15,
      phase: ph,
      sway: (p, t) => t * t * t * 0.08,
    });
    // fibrous crown shaft where the frond bases wrap the trunk
    addTube(this.trunks, [top.clone().add(V(0, -0.65, 0)), top.clone().add(V(0, -0.25, 0)), top.clone().add(V(0, 0.1, 0)), top.clone().add(V(0, 0.3, 0))], {
      radius: (t) => 0.16 + 0.1 * Math.sin(Math.PI * Math.min(1, t * 1.1)),
      color: (t, c) => c.setRGB(0.62, 0.52, 0.36),
      seg: 10,
      vRepeat: 0.35,
      phase: ph,
      sway: () => 0.08,
    });

    const F = rng.int(22, 28);
    const mature = new THREE.Color('#5f8f35');
    for (let i = 0; i < F; i++) {
      const r = (i / (F - 1)) * (1 - 0.4 * young);
      const spear = r < 0.05;
      let fyaw = i * GOLDEN + rng.range(-0.25, 0.25);
      if (sweep) fyaw += sweep * Math.sin(sweepYaw - fyaw);
      const fd = V(Math.cos(fyaw), 0, Math.sin(fyaw));
      const b = top.clone().addScaledVector(fd, 0.08 + 0.14 * r);
      b.y += 0.2 - 0.5 * r;
      const tone = rng.range(0.9, 1.08);
      const yel = r > 0.86 ? (r - 0.86) / 0.14 : 0;
      const colLeaf = new THREE.Color();
      if (r < 0.14) colLeaf.set('#a3bd55').lerp(mature, r / 0.14);
      else colLeaf.copy(mature).lerp(_tmpC2.set('#6d9a3c'), rng.next());
      if (yel) colLeaf.lerp(_tmpC2.set('#b7a54e'), yel * rng.range(0.5, 1));
      colLeaf.multiplyScalar(tone);
      const colRachis = new THREE.Color(r < 0.14 ? '#c4c47a' : '#a9a35c').lerp(_tmpC2.set('#b8a05a'), yel);
      this._frond(rng, b, fd, {
        L: (spear ? 2.0 : lerp(3.3, 4.7, Math.min(1, r * 2))) * rng.range(0.92, 1.06) * crown,
        el0: (spear ? 84 : lerp(64, -16, (r - 0.05) / 0.95) + rng.range(-8, 8)) * DEG,
        bend: (spear ? 6 : lerp(32, 88, r) + rng.range(-10, 10)) * DEG,
        vAng: (spear ? -60 : lerp(6, 50, r) + rng.range(-5, 5)) * DEG,
        aFwd: spear ? [10, 6] : [68, 34],
        Lmax: (spear ? 0.6 : 0.95) * rng.range(0.92, 1.08) * Math.sqrt(crown),
        droop: lerp(0.08, 0.42, r),
        colLeaf,
        colRachis,
        miss: 0.02 + r * 0.07,
        ph,
        swayGain: 0.3,
      });
    }
    // dead fronds hanging under the crown
    const dead = Math.round(rng.int(2, 4) * (1 - young));
    for (let i = 0; i < dead; i++) {
      const fyaw = rng.range(0, Math.PI * 2);
      const fd = V(Math.cos(fyaw), 0, Math.sin(fyaw));
      const b = top.clone().addScaledVector(fd, 0.2);
      b.y -= rng.range(0.25, 0.45);
      this._frond(rng, b, fd, {
        L: rng.range(2.4, 3.3),
        el0: -rng.range(66, 80) * DEG,
        bend: rng.range(-4, 8) * DEG,
        vAng: 72 * DEG,
        aFwd: [16, 8],
        Lmax: rng.range(0.5, 0.65),
        droop: 0.15,
        colLeaf: new THREE.Color(rng.pick(['#8a6d4a', '#7d6a52', '#9a7c52'])).multiplyScalar(rng.range(0.85, 1.05)),
        colRachis: new THREE.Color('#7f6a4c'),
        miss: 0.18,
        ph,
        swayGain: 0.05,
        leafW: 0.02,
      });
    }
    // bunches of coconuts between the frond bases
    const nut = new THREE.SphereGeometry(0.135, 8, 6);
    nut.scale(1, 1.15, 1);
    const bunches = young > 0.5 ? 0 : rng.int(2, 3);
    for (let k = 0; k < bunches; k++) {
      const a = rng.range(0, Math.PI * 2);
      const cx = top.x + Math.cos(a) * 0.36;
      const cy = top.y - rng.range(0.3, 0.5);
      const cz = top.z + Math.sin(a) * 0.36;
      const kind = rng.next();
      const n = rng.int(3, 7);
      for (let i = 0; i < n; i++) {
        const b = rng.range(0, Math.PI * 2);
        const rr = rng.range(0.05, 0.17);
        const col = kind < 0.6 ? '#58782a' : kind < 0.75 ? '#c49a3c' : '#7b5a34';
        addMesh(this.fruit, nut, {
          x: cx + Math.cos(b) * rr,
          y: cy + rng.range(-0.12, 0.08),
          z: cz + Math.sin(b) * rr,
          rx: rng.range(-0.4, 0.4),
          rz: rng.range(-0.4, 0.4),
          s: rng.range(0.85, 1.08),
          color: _tmpC2.set(col).multiplyScalar(rng.range(0.85, 1.08)),
          phase: ph,
          amp: 0.08,
        });
      }
    }
    nut.dispose();
    this.colliders.push({ x, z, r: 0.3 });
  }

  // One frond: a tapering rachis with two rows of leaflets that slant toward
  // the tip and hang below it in a V (geometry, not a card, so it reads from
  // every side and lets the sky through).
  _frond(rng, base, fd, o) {
    const B = this.fronds;
    const S = V(-fd.z, 0, fd.x);
    const M = 14;
    const pts = [];
    const tans = [];
    const p = base.clone();
    for (let k = 0; k <= M; k++) {
      const t = k / M;
      pts.push(p.clone());
      const el = o.el0 - o.bend * Math.pow(t, 1.5);
      const T = fd.clone().multiplyScalar(Math.cos(el)).setY(Math.sin(el));
      tans.push(T);
      p.addScaledVector(T, o.L / M);
    }
    const swayAt = (t) => 0.08 + t * t * o.swayGain;
    addTube(B, pts, {
      radius: (t) => 0.05 * (1 - t) + 0.008,
      color: (t, c) => c.copy(o.colRachis),
      seg: 4,
      phase: o.ph,
      sway: (pp, t) => swayAt(t),
    });
    const K = Math.round(o.L / 0.085);
    const leafW = o.leafW ?? 0.026;
    const P = new THREE.Vector3();
    const T = new THREE.Vector3();
    const U = new THREE.Vector3();
    const D = new THREE.Vector3();
    const Nl = new THREE.Vector3();
    const Wd = new THREE.Vector3();
    const q = new THREE.Vector3();
    const n = new THREE.Vector3();
    const c0 = new THREE.Color();
    const c1 = new THREE.Color();
    for (const side of [-1, 1]) {
      for (let k = 0; k < K; k++) {
        if (rng.chance(o.miss)) continue;
        const t = Math.min(0.995, 0.13 + (0.86 * (k + 0.5 + rng.range(-0.3, 0.3))) / K);
        const f = t * M;
        const i0 = Math.min(M - 1, Math.floor(f));
        P.lerpVectors(pts[i0], pts[i0 + 1], f - i0);
        T.lerpVectors(tans[i0], tans[Math.min(M, i0 + 1)], f - i0).normalize();
        U.crossVectors(S, T).normalize();
        const a = (lerp(o.aFwd[0], o.aFwd[1], t) + rng.range(-5, 5)) * DEG;
        const v = o.vAng + rng.range(-6, 6) * DEG;
        const sa = Math.sin(a);
        D.copy(T).multiplyScalar(Math.cos(a))
          .addScaledVector(S, side * Math.cos(v) * sa)
          .addScaledVector(U, -Math.sin(v) * sa)
          .normalize();
        Nl.copy(U).multiplyScalar(Math.cos(v)).addScaledVector(S, side * Math.sin(v)).normalize();
        Wd.crossVectors(Nl, D).normalize();
        const len = o.Lmax * (0.3 + 0.7 * Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.12 + 0.88 * t)), 0.7)) * rng.range(0.88, 1.08);
        const g = o.droop * len * rng.range(0.8, 1.2);
        // thin leaves are lit from both sides: keep the shading normal upward
        n.copy(Nl);
        if (n.y < 0) n.negate();
        n.y += 0.6;
        n.normalize();
        c0.copy(o.colLeaf).multiplyScalar(rng.range(0.88, 1.08));
        c1.copy(c0).multiplyScalar(0.82);
        const amp0 = swayAt(t);
        const ring = B.v;
        const at = (u, w, col) => {
          q.copy(P).addScaledVector(S, side * 0.025).addScaledVector(D, u * len);
          q.y -= g * u * u;
          const amp = amp0 + u * 0.05;
          if (w > 0) {
            B.vert(q.x - Wd.x * w, q.y - Wd.y * w, q.z - Wd.z * w, n.x, n.y, n.z, 0, u, col, o.ph, amp);
            B.vert(q.x + Wd.x * w, q.y + Wd.y * w, q.z + Wd.z * w, n.x, n.y, n.z, 1, u, col, o.ph, amp);
          } else {
            B.vert(q.x, q.y, q.z, n.x, n.y, n.z, 0.5, u, col, o.ph, amp);
          }
        };
        at(0, leafW * 0.4, c1);
        at(0.45, leafW, c0);
        c0.multiplyScalar(1.06);
        c0.g *= 1.03;
        at(1, 0, c0);
        B.tri(ring, ring + 1, ring + 3);
        B.tri(ring, ring + 3, ring + 2);
        B.tri(ring + 2, ring + 3, ring + 4);
      }
    }
  }

  build(shared, tex) {
    const out = new THREE.Group();
    out.name = 'plants';
    if (!this.stems.empty) {
      const m = createSwayMaterial(shared, { map: tex.bananaStem, key: 'banana-stem' });
      out.add(swayMesh(this.stems.build(), m, { name: 'banana-stems' }));
    }
    if (!this.leaves.empty) {
      const m = createSwayMaterial(shared, { map: tex.bananaLeaf, alphaTest: 0.5, side: THREE.DoubleSide, flutter: 0.06, translucent: true, key: 'banana' });
      out.add(swayMesh(this.leaves.build(), m, { name: 'banana-leaves' }));
    }
    if (!this.trunks.empty) {
      const m = createSwayMaterial(shared, { map: tex.palmTrunk, key: 'palm-trunk' });
      out.add(swayMesh(this.trunks.build(), m, { name: 'palm-trunks' }));
    }
    if (!this.fronds.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, flutter: 0.05, translucent: true, key: 'frond-geo' });
      out.add(swayMesh(this.fronds.build(), m, { name: 'palm-fronds' }));
    }
    if (!this.fruit.empty) {
      const m = createSwayMaterial(shared, { key: 'fruit' });
      out.add(swayMesh(this.fruit.build(), m, { name: 'fruit' }));
    }
    return out;
  }
}

const _tmpC = new THREE.Color();
const _tmpC2 = new THREE.Color();
const _m4 = new THREE.Matrix4();
const _e = new THREE.Euler();
const _qq = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();

// Bake a small (indexed or not) geometry into a builder at a pose.
export function addMesh(B, geo, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, color, phase = 0, amp = 0 }) {
  _e.set(rx, ry, rz);
  _qq.setFromEuler(_e);
  _p.set(x, y, z);
  _s.setScalar(s);
  _m4.compose(_p, _qq, _s);
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const base = B.v;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i).applyMatrix4(_m4);
    _n.fromBufferAttribute(nrm, i).applyQuaternion(_qq);
    B.vert(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0, color, phase, amp);
  }
  if (geo.index) {
    const a = geo.index.array;
    for (let i = 0; i < a.length; i += 3) B.tri(base + a[i], base + a[i + 1], base + a[i + 2]);
  } else {
    for (let i = 0; i < pos.count; i += 3) B.tri(base + i, base + i + 1, base + i + 2);
  }
}

// ---- instanced blade clumps (young rice, reeds, wild grass) ---------------------------

const CLUMP_PARS = /* glsl */ `
attribute float aH;
uniform float uTime;
uniform vec4 uWind;
uniform float uClumpSway;
`;
const CLUMP_BEGIN = /* glsl */ `
#include <begin_vertex>
  {
    vec3 ip = vec3(0.0);
    mat3 im = mat3(1.0);
    #ifdef USE_INSTANCING
      ip = instanceMatrix[3].xyz;
      im = mat3(instanceMatrix);
    #endif
    float ph = dot(ip.xz, vec2(0.31, 0.17));
    float s1 = sin(uTime * 1.7 + ph);
    float s2 = sin(uTime * 2.9 + ph * 1.3 + 1.1);
    vec2 w = uWind.xy * (s1 * 0.6 + s2 * 0.4 + 0.5) * uWind.z * uClumpSway * aH * aH;
    transformed += transpose(im) * vec3(w.x, 0.0, w.y) / max(dot(im[0], im[0]), 1e-4);
  }
`;

export function clumpGeometry({ blades = 7, height = 0.5, spread = 0.35, width = 0.022, seed = 1, base = '#4f7a2e', tip = '#a3c45c', curl = 0.25 }) {
  const rng = new RNG(seed);
  const pos = [];
  const nrm = [];
  const col = [];
  const hh = [];
  const idx = [];
  const cb = new THREE.Color(base);
  const ct = new THREE.Color(tip);
  const c = new THREE.Color();
  let v = 0;
  const ROWS = 4;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const lean = rng.range(0.25, 1) * spread;
    const H = height * rng.range(0.7, 1.05);
    const w0 = width * rng.range(0.8, 1.2);
    const r0 = rng.range(0.005, 0.03);
    const tipShade = rng.range(0.85, 1.1);
    for (let r = 0; r < ROWS; r++) {
      const t = r / (ROWS - 1);
      const out = r0 + lean * H * (t * t * (1 + curl));
      const y = H * (t - curl * 0.35 * t * t * t);
      const w = w0 * (1 - t * 0.92);
      const px = dx * out;
      const pz = dz * out;
      c.copy(cb).lerp(ct, t).multiplyScalar(t > 0.6 ? tipShade : 1);
      // blade faces sideways (across its lean)
      pos.push(px - dz * w, y, pz + dx * w, px + dz * w, y, pz - dx * w);
      for (let k = 0; k < 2; k++) {
        nrm.push(dx * 0.35, 0.9, dz * 0.35);
        col.push(c.r, c.g, c.b);
        hh.push(t);
      }
      if (r > 0) {
        const p0 = v - 2;
        idx.push(p0, p0 + 1, v + 1, p0, v + 1, v);
      }
      v += 2;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function createClumpMaterial(shared, sway = 0.08, key = 'clump') {
  const uniforms = { uTime: shared.uTime, uWind: shared.uWind, uClumpSway: { value: sway } };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CLUMP_PARS}`)
      .replace('#include <begin_vertex>', CLUMP_BEGIN);
    // both faces lit like the top (thin blades let light through)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n  normal = normalize(vNormal);'
    );
  };
  mat.customProgramCacheKey = () => `kampung-${key}-v1`;
  return mat;
}

// items: [{x, y?, z, rot?, scale?, tint?}]
export function createClumps(geo, material, items, { layer = 0, name = '' } = {}) {
  const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, items.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  items.forEach((it, i) => {
    q.setFromAxisAngle(up, it.rot || 0);
    s.setScalar(it.scale || 1);
    p.set(it.x, it.y || 0, it.z);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    c.setScalar(1);
    if (it.tint) c.copy(it.tint);
    mesh.setColorAt(i, c);
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.layers.set(layer);
  mesh.name = name;
  return mesh;
}
