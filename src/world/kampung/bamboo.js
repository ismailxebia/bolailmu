import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { FoliageBuilder, createFoliageMaterials } from '../foliage.js';
import { SHADOW_ONLY_LAYER } from '../canopyShadows.js';
import { Builder, addTube, createSwayMaterial, swayMesh } from './plants.js';
import { bambooCookieTexture } from './textures.js';

// Bamboo clumps (rumpun bambu): a few dozen culms rising from one base, the
// outer ones leaning out and all of them arching over at the tip, with sprays
// of narrow leaves along the upper half. Culms are curved tubes with node
// rings; leaves are camera-facing cards (same material family as the park
// trees). Culms and their leaves share the wind sway, so the sprays move
// with the culm they hang on. Shadows: culms cast real shadows, the leafy
// canopy casts a painted "cookie" (see canopyShadows.js).

const AGES = [
  { c: '#a6c460', w: 0.32 }, // young, fresh green
  { c: '#94ae54', w: 0.34 }, // mature
  { c: '#b5b06a', w: 0.22 }, // olive, older
  { c: '#cdbd8e', w: 0.06 }, // dry
];
const YELLOW = '#d7c25c';
const _c = new THREE.Color();
const _c2 = new THREE.Color();

function pickAge(rng) {
  let r = rng.next();
  for (const a of AGES) {
    if ((r -= a.w) <= 0) return a;
  }
  return AGES[0];
}

export class BambooFactory {
  constructor(seed = 1, density = 1) {
    this.rng = new RNG(seed);
    this.density = density;
    this.culms = new Builder();
    this.leaves = new FoliageBuilder(seed + 7);
    this.clumps = [];
  }

  // x, z: centre of the base; r: base radius; n: culms; h: typical height;
  // lean: [dx, dz] bias of the whole clump (toward open space / water)
  clump({ x, z, r = 1.1, n = 18, h = 12, lean = [0, 0], yellow = false, seed }) {
    const rng = seed ? new RNG(seed) : this.rng;
    const phase0 = rng.range(0, 100);
    const leafBase = new THREE.Color(yellow ? '#74983a' : '#5c8833');
    const leafTip = new THREE.Color(yellow ? '#c4d46c' : '#b3cd66');
    let reach = 0;
    let cx = 0;
    let cz = 0;
    let cnt = 0;
    const culmsN = Math.max(4, Math.round(n));
    for (let j = 0; j < culmsN; j++) {
      const a = rng.range(0, Math.PI * 2);
      const rr = r * Math.sqrt(rng.next());
      const bx = x + Math.cos(a) * rr;
      const bz = z + Math.sin(a) * rr;
      // outward direction (+ clump bias)
      let dx = Math.cos(a) * (0.35 + rr / r) + lean[0] + rng.range(-0.35, 0.35);
      let dz = Math.sin(a) * (0.35 + rr / r) + lean[1] + rng.range(-0.35, 0.35);
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const outer = rr / r;
      const H = h * rng.range(0.68, 1.08) * (1.06 - 0.16 * outer);
      const th = 0.05 + 0.3 * outer + rng.range(0, 0.1) + Math.hypot(lean[0], lean[1]) * 0.15;
      const arch = rng.range(0.2, 0.36);
      const droop = rng.range(0.16, 0.26);
      const dead = rng.chance(0.05);
      const age = dead ? AGES[3] : pickAge(rng);
      const baseCol = new THREE.Color(yellow && !dead ? YELLOW : age.c).multiplyScalar(rng.range(0.92, 1.06));
      const r0 = rng.range(0.045, 0.07) * Math.min(1.25, H / 11);
      const N = 14;
      const pts = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const s = H * (Math.sin(th) * t + arch * t * t * t);
        const y = H * Math.cos(th) * (t - droop * t * t * t * t);
        pts.push(new THREE.Vector3(bx + dx * s, y - 0.05, bz + dz * s));
      }
      const ph = phase0 + rng.range(0, 0.5);
      const swayA = 0.4 * Math.min(1.3, H / 11);
      const L = addTube(this.culms, pts, {
        radius: (t) => r0 * (1 - 0.78 * t),
        color: (t, c) => {
          c.copy(baseCol);
          // brown sheaths and dirt on the lowest internodes
          if (t < 0.12) c.lerp(_c2.set('#6d5a3c'), (1 - t / 0.12) * 0.7);
        },
        seg: 5,
        vRepeat: 0.42,
        phase: ph,
        sway: (p, t) => swayA * t * t,
        uOffset: rng.next(),
        vOffset: rng.next(),
      });
      const tipOff = H * (Math.sin(th) + arch);
      reach = Math.max(reach, tipOff * 0.8 + 0.8);
      cx += dx * tipOff * 0.55;
      cz += dz * tipOff * 0.55;
      cnt++;
      if (dead) continue;

      // leaf sprays along the upper culm: one node every ~0.5 m
      const centre = [x, H * 0.62, z];
      const t0 = rng.range(0.27, 0.37);
      const steps = Math.max(3, Math.round(((1 - t0) * L) / 0.5));
      const perNode = 1.55 * this.density;
      for (let k = 0; k <= steps; k++) {
        const t = t0 + ((1 - t0) * k) / steps;
        const fi = t * N;
        const i0 = Math.min(N - 1, Math.floor(fi));
        const p = new THREE.Vector3().lerpVectors(pts[i0], pts[i0 + 1], fi - i0);
        let cards = Math.floor(perNode + rng.next());
        if (t > 0.85) cards++;
        for (let c = 0; c < cards; c++) {
          const ang = rng.range(0, Math.PI * 2);
          const off = rng.range(0.15, 0.5) * (1.1 - 0.4 * t);
          const x1 = p.x + Math.cos(ang) * off + dx * off * 0.3;
          const z1 = p.z + Math.sin(ang) * off + dz * off * 0.3;
          const y1 = p.y - rng.range(0.05, 0.35);
          let nx = x1 - centre[0];
          let ny = (y1 - centre[1]) * 0.8 + H * 0.25;
          let nz = z1 - centre[2];
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl;
          ny /= nl;
          nz /= nl;
          const top = THREE.MathUtils.clamp((y1 / H - 0.35) / 0.65, 0, 1);
          _c.copy(leafBase).lerp(leafTip, THREE.MathUtils.clamp(top * 0.7 + outer * 0.2 + rng.range(-0.15, 0.2), 0, 1));
          _c.multiplyScalar((0.7 + 0.3 * top) * rng.range(0.88, 1.08));
          const size = rng.range(0.95, 1.5) * (1.05 - 0.3 * t) / Math.sqrt(this.density);
          const sway = swayA * (y1 / (H * Math.cos(th))) ** 2;
          this.leaves._card(x1, y1, z1, nx, ny, nz, _c, size, rng.range(0, Math.PI * 2), ph, sway);
        }
      }
    }
    this.clumps.push({ x, z, r, h, reach, cx: x + cx / cnt, cz: z + cz / cnt });
  }

  build(shared, tex, quality) {
    const group = new THREE.Group();
    group.name = 'bamboo';
    const culmMats = createSwayMaterial(shared, { map: tex.culm, key: 'culm', fade: true, fadeRange: [6, 11] });
    group.add(swayMesh(this.culms.build(), culmMats, { name: 'bamboo-culms' }));
    const leafMats = createFoliageMaterials(shared, tex.bambooLeaf, { alphaToCoverage: quality.msaa > 0 });
    const leaves = this.leaves.build(leafMats.material, leafMats.depthMaterial);
    leaves.castShadow = false;
    leaves.receiveShadow = false;
    leaves.name = 'bamboo-leaves';
    group.add(leaves);
    group.add(this._cookies());
    return group;
  }

  // painted canopy shadows: one disc per clump at ~60% of its height
  _cookies() {
    const g = new THREE.Group();
    g.name = 'bamboo-shadows';
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const V = 3;
    const rng = new RNG(919);
    const buckets = Array.from({ length: V }, () => []);
    for (const c of this.clumps) buckets[rng.int(0, V - 1)].push(c);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    buckets.forEach((list, vi) => {
      if (!list.length) return;
      const mat = new THREE.MeshBasicMaterial({ alphaMap: bambooCookieTexture(301 + vi * 53), alphaTest: 0.5, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((c, i) => {
        const d = c.reach * 2;
        p.set(c.cx, c.h * 0.6, c.cz);
        q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
        s.set(d * rng.range(0.9, 1.1), 1, d * rng.range(0.9, 1.1));
        mesh.setMatrixAt(i, m.compose(p, q, s));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.layers.set(SHADOW_ONLY_LAYER);
      g.add(mesh);
    });
    return g;
  }
}
