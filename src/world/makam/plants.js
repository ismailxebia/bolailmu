import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { Builder, addLeaf, addTube, createSwayMaterial, swayMesh } from '../kampung/plants.js';
import { LEAF, LEAF_SLOTS } from './textures.js';

// Undergrowth of the abandoned village:
//  * alang-alang (Imperata): stiff arching blades and silky white plumes
//    that glow when the low sun is behind them;
//  * the plants Javanese families set on graves: puring (croton) in its
//    loud variegations and hanjuang (Cordyline) with wine-red strap leaves;
//  * ferns (pakis) in the damp shade of walls and the banyan.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;
const GOLDEN = 2.39996;
const S = 1 / LEAF_SLOTS;

// ---- alang-alang ---------------------------------------------------------------------------
// One clump: blades + flower stalks with plumes. Group 0 = blades (vertex
// colours), group 1 = plumes (procedural silk, see PLUME_* shaders).
export function alangGeometry({ seed = 3, blades = 16, height = 0.95, plumes = 4 }) {
  const rng = new RNG(seed);
  const pos = [];
  const nrm = [];
  const col = [];
  const hh = [];
  const uv = [];
  const idx = [];
  const base = new THREE.Color('#5d6b30');
  const tip = new THREE.Color('#c8b878');
  const c = new THREE.Color();
  let v = 0;
  const ROWS = 5;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const lean = rng.range(0.15, 0.55);
    const H = height * rng.range(0.55, 1.0);
    const w0 = rng.range(0.012, 0.02);
    const r0 = rng.range(0.0, 0.05);
    const dry = rng.chance(0.35);
    for (let r = 0; r < ROWS; r++) {
      const t = r / (ROWS - 1);
      const out = r0 + lean * H * t * t * 1.3;
      const y = H * (t - 0.28 * t * t * t * lean);
      const w = w0 * (1 - t * 0.9);
      const px = dx * out;
      const pz = dz * out;
      c.copy(base).lerp(tip, Math.pow(t, dry ? 0.6 : 1.4));
      if (dry) c.lerp(new THREE.Color('#b9a878'), 0.5);
      pos.push(px - dz * w, y, pz + dx * w, px + dz * w, y, pz - dx * w);
      for (let k = 0; k < 2; k++) {
        nrm.push(dx * 0.4, 0.9, dz * 0.4);
        col.push(c.r, c.g, c.b);
        hh.push(y / height);
        uv.push(k, t);
      }
      if (r > 0) {
        const p0 = v - 2;
        idx.push(p0, p0 + 1, v + 1, p0, v + 1, v);
      }
      v += 2;
    }
  }
  const bladeCount = idx.length;
  // stalks and plumes
  for (let s = 0; s < plumes; s++) {
    const a = rng.range(0, Math.PI * 2);
    const lean = rng.range(0.02, 0.12);
    const H = height * rng.range(1.0, 1.3);
    const top = V(Math.cos(a) * lean * H, H, Math.sin(a) * lean * H);
    // stalk: a thin ribbon
    const sc = new THREE.Color('#8a8252');
    for (let r = 0; r <= 3; r++) {
      const t = r / 3;
      const p = top.clone().multiplyScalar(t * 0.82);
      pos.push(p.x - 0.003, p.y, p.z, p.x + 0.003, p.y, p.z);
      for (let k = 0; k < 2; k++) {
        nrm.push(0, 1, 0);
        col.push(sc.r, sc.g, sc.b);
        hh.push(p.y / height);
        uv.push(-1, 0); // marks stalk: no silk shader cut
      }
      if (r > 0) {
        const p0 = v - 2;
        idx.push(p0, p0 + 1, v + 1, p0, v + 1, v);
      }
      v += 2;
    }
    // plume: two crossed ribbons from 0.78 H to H + 0.04
    const L = rng.range(0.14, 0.22);
    const p0 = top.clone().multiplyScalar(0.82);
    const p1 = top.clone().add(V(Math.cos(a) * 0.02, 0.04, Math.sin(a) * 0.02));
    p1.sub(p0).setLength(L).add(p0);
    const w = rng.range(0.022, 0.03);
    for (let k = 0; k < 2; k++) {
      const ang = a + k * Math.PI / 2;
      const sx = Math.cos(ang) * w;
      const sz = Math.sin(ang) * w;
      const pc = new THREE.Color('#f2efe6');
      for (let r = 0; r <= 4; r++) {
        const t = r / 4;
        const p = p0.clone().lerp(p1, t);
        pos.push(p.x - sx, p.y, p.z - sz, p.x + sx, p.y, p.z + sz);
        for (let q = 0; q < 2; q++) {
          nrm.push(Math.cos(ang + Math.PI / 2) * 0.5, 0.7, Math.sin(ang + Math.PI / 2) * 0.5);
          col.push(pc.r, pc.g, pc.b);
          hh.push(p.y / height);
          uv.push(q, t);
        }
        if (r > 0) {
          const q0 = v - 2;
          idx.push(q0, q0 + 1, v + 1, q0, v + 1, v);
        }
        v += 2;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.addGroup(0, bladeCount, 0);
  g.addGroup(bladeCount, idx.length - bladeCount, 1);
  g.computeBoundingSphere();
  return g;
}

const SWAY_PARS = /* glsl */ `
attribute float aH;
uniform float uTime;
uniform vec4 uWind;
uniform float uClumpSway;
varying float vH;
`;
const SWAY = /* glsl */ `
#include <begin_vertex>
  {
    vec3 ip = vec3(0.0);
    mat3 im = mat3(1.0);
    #ifdef USE_INSTANCING
      ip = instanceMatrix[3].xyz;
      im = mat3(instanceMatrix);
    #endif
    float ph = dot(ip.xz, vec2(0.31, 0.17));
    float s1 = sin(uTime * 1.6 + ph);
    float s2 = sin(uTime * 2.7 + ph * 1.3 + 1.1);
    float gust = texture2D(uNoise, (ip.xz - uWind.xy * uTime * 2.6) * 0.031).r;
    gust = smoothstep(0.38, 0.78, gust);
    vec2 w = uWind.xy * (s1 * 0.5 + s2 * 0.3 + 0.4 + gust * 1.2) * uWind.z * uClumpSway * aH * aH;
    transformed += transpose(im) * vec3(w.x, -0.25 * dot(w, w) / max(aH, 0.2), w.y) / max(dot(im[0], im[0]), 1e-4);
    vH = aH;
  }
`;

// sunlit silk: the plume is a soft spindle of hairs; seen against the sun it
// lights up (strong forward scattering through the fine hairs)
const PLUME_FRAG = /* glsl */ `
#include <color_fragment>
  if (vUv.x >= 0.0) {
    float t = vUv.y;
    float across = abs(vUv.x - 0.5) * 2.0;
    float spindle = pow(sin(3.14159 * clamp(t * 0.92 + 0.04, 0.0, 1.0)), 0.55);
    float hair = texture2D(uNoise, vec2(vUv.x * 0.9 + t * 0.15, t * 3.1) + vH).r;
    float edge = spindle * (0.72 + 0.5 * hair);
    if (across > edge) discard;
    diffuseColor.rgb *= 0.86 + 0.22 * hair;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.76, 0.72), 1.0 - t);
  }
`;
const PLUME_LIGHT = /* glsl */ `
#include <lights_fragment_end>
  {
    vec3 vdir = normalize(vViewPosition);
    float back = pow(max(dot(vdir, uSunView), 0.0), 3.0);
    reflectedLight.directDiffuse += uSunCol * back * 0.45 * diffuseColor.rgb;
    reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.08;
  }
`;

export function createAlangMaterials(shared, sun) {
  const uniforms = {
    uTime: shared.uTime,
    uWind: shared.uWind,
    uNoise: shared.uNoise,
    uClumpSway: { value: 0.16 },
    uSunView: sun.view,
    uSunCol: sun.color,
  };
  const patch = (plume) => (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uNoise;\n${SWAY_PARS}`)
      .replace('#include <begin_vertex>', SWAY);
    let fs = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uNoise;\nuniform vec3 uSunView;\nuniform vec3 uSunCol;\nvarying float vH;`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');
    if (plume) fs = fs.replace('#include <color_fragment>', PLUME_FRAG).replace('#include <lights_fragment_end>', PLUME_LIGHT);
    shader.fragmentShader = fs;
  };
  const blades = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  blades.onBeforeCompile = patch(false);
  blades.customProgramCacheKey = () => 'makam-alang-blades-v1';
  // the uv attribute only reaches the shader with a map: give it a 1x1 one
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const plumes = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map: white });
  plumes.onBeforeCompile = (shader) => {
    patch(true)(shader);
    shader.fragmentShader = shader.fragmentShader.replace(/vUv\b/g, 'vMapUv');
  };
  plumes.customProgramCacheKey = () => 'makam-alang-plumes-v1';
  return [blades, plumes];
}

// items: [{x, z, rot, scale, tint}]
export function createAlang(geo, materials, items) {
  const mesh = new THREE.InstancedMesh(geo, materials, Math.max(1, items.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  items.forEach((it, i) => {
    q.setFromAxisAngle(up, it.rot || 0);
    s.set(it.scale, it.scale * (it.sy ?? 1), it.scale);
    p.set(it.x, 0, it.z);
    mesh.setMatrixAt(i, m.compose(p, q, s));
    mesh.setColorAt(i, c.setScalar(1).multiplyScalar(it.tint ?? 1));
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = 'reeds';
  return mesh;
}

// ---- grave plants and ferns (leaf atlas) ---------------------------------------------------

export class Shrubs {
  constructor() {
    this.leaves = new Builder();
    this.stems = new Builder();
  }

  // puring: a few woody stems, leaves crowded along their upper half
  croton({ x, z, h = 0.9, seed = 1 }) {
    const rng = new RNG(seed);
    const slot = rng.pick([LEAF.CROTON_A, LEAF.CROTON_B, LEAF.CROTON_C, LEAF.CROTON_B]);
    const ph = x * 0.5 + z * 0.3;
    const stems = rng.int(3, 5);
    for (let s = 0; s < stems; s++) {
      const a = rng.range(0, Math.PI * 2);
      const H = h * rng.range(0.6, 1.05);
      const top = V(x + Math.cos(a) * rng.range(0.05, 0.22), H, z + Math.sin(a) * rng.range(0.05, 0.22));
      const pts = [V(x + rng.range(-0.04, 0.04), -0.05, z + rng.range(-0.04, 0.04)), V((x + top.x) / 2, H * 0.5, (z + top.z) / 2), top];
      addTube(this.stems, pts, { radius: (t) => 0.014 * (1 - 0.5 * t), color: (t, c) => c.set('#6a5a3e'), seg: 4, phase: ph, sway: (p, t) => t * 0.02 });
      const n = rng.int(8, 14);
      for (let i = 0; i < n; i++) {
        const t = 0.35 + 0.65 * (i / n);
        const p = pts[0].clone().lerp(top, t);
        const yaw = i * GOLDEN + s;
        const out = V(Math.cos(yaw), 0, Math.sin(yaw));
        const el = THREE.MathUtils.lerp(-10, 45, t) * DEG + rng.range(-0.2, 0.2);
        this._leaf(rng, p, out, rng.range(0.14, 0.24), rng.range(0.022, 0.03), el, rng.range(0.2, 0.7), slot, ph, 0.02 + t * 0.03);
      }
    }
  }

  // hanjuang: a cane with a tuft of strap leaves on top
  cordyline({ x, z, h = 1.4, seed = 1 }) {
    const rng = new RNG(seed);
    const ph = x * 0.4 + z * 0.6;
    const canes = rng.int(1, 3);
    for (let s = 0; s < canes; s++) {
      const H = h * rng.range(0.7, 1.1);
      const lean = V(rng.range(-0.12, 0.12), 0, rng.range(-0.12, 0.12));
      const top = V(x + lean.x * H + rng.range(-0.1, 0.1), H, z + lean.z * H + rng.range(-0.1, 0.1));
      addTube(this.stems, [V(x, -0.05, z), V((x + top.x) / 2, H / 2, (z + top.z) / 2), top], {
        radius: (t) => 0.02 * (1 - 0.3 * t),
        color: (t, c) => c.set('#7a6656'),
        seg: 5,
        phase: ph,
        sway: (p, t) => t * t * 0.03,
      });
      const n = rng.int(14, 22);
      for (let i = 0; i < n; i++) {
        const r = i / n;
        const yaw = i * GOLDEN + rng.range(-0.2, 0.2);
        const out = V(Math.cos(yaw), 0, Math.sin(yaw));
        const el = THREE.MathUtils.lerp(75, 10, r) * DEG;
        this._leaf(rng, top.clone().add(V(0, -r * 0.12, 0)), out, rng.range(0.35, 0.55), rng.range(0.035, 0.05), el, THREE.MathUtils.lerp(0.3, 1.4, r), LEAF.CORDYLINE, ph, 0.04 + r * 0.06);
      }
    }
  }

  // pakis: a rosette of arching fronds
  fern({ x, z, s = 1, seed = 1 }) {
    const rng = new RNG(seed);
    const ph = x * 0.7 + z * 0.4;
    const n = rng.int(7, 12);
    for (let i = 0; i < n; i++) {
      const yaw = i * GOLDEN + rng.range(-0.3, 0.3);
      const out = V(Math.cos(yaw), 0, Math.sin(yaw));
      const el = rng.range(35, 70) * DEG;
      const L = rng.range(0.5, 0.85) * s;
      this._leaf(rng, V(x, 0.02, z), out, L, L * 0.16, el, rng.range(1.2, 2.0), LEAF.FERN, ph, 0.02 + 0.05 * s, 9);
    }
  }

  _leaf(rng, base, out, L, hw, el, droop, slot, ph, amp, rows = 6) {
    const mid = [];
    const side = [];
    const p = base.clone();
    const roll = rng.range(-0.5, 0.5);
    for (let k = 0; k <= rows; k++) {
      const t = k / rows;
      mid.push(p.clone());
      const e = el - t * t * droop;
      p.addScaledVector(out, (Math.cos(e) * L) / rows);
      p.y += (Math.sin(e) * L) / rows;
      side.push(V(-out.z, Math.sin(roll * t), out.x).normalize());
    }
    const shade = rng.range(0.85, 1.08);
    addLeaf(this.leaves, mid, side, {
      width: () => hw,
      drop: (t) => hw * 0.35 * t,
      color: (t, c) => c.setScalar(shade),
      phase: ph,
      sway: (t) => amp + t * t * 0.06,
      vFlip: true,
      u0: slot * S,
      u1: (slot + 1) * S,
    });
  }

  build(shared, tex) {
    const out = new THREE.Group();
    out.name = 'shrubs';
    if (!this.stems.empty) out.add(swayMesh(this.stems.build(), createSwayMaterial(shared, { key: 'shrub-stems' }), { name: 'shrub-stems' }));
    if (!this.leaves.empty) {
      const m = createSwayMaterial(shared, { map: tex.leafAtlas, alphaTest: 0.5, side: THREE.DoubleSide, flutter: 0.06, translucent: true, key: 'makam-shrubs' });
      out.add(swayMesh(this.leaves.build(), m, { name: 'makam-leaves' }));
    }
    return out;
  }
}
