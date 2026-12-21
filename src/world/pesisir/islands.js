import * as THREE from 'three';
import { RNG } from '../../core/random.js';

// Far islands across the strait and the hills inland, as hazy silhouettes
// (like the kampung's mountains) that take the horizon colour at their feet.
// Islands are humps whose skyline is broken by tree crowns. In the midday heat
// their feet shimmer: a mirage lifts the shore off the sea in a thin bright
// band and wobbles it sideways, strongest just above the water.

const VERT = /* glsl */ `
uniform vec3 uSunDir;
uniform float uTime;
uniform float uHeat;
uniform float uSea;
varying float vH;
varying float vShade;
varying float vMirage;
void main() {
  vec3 p = position;
  vH = p.y - uSea;
  // mirage: the lowest few metres are lifted and shimmer
  float low = 1.0 - smoothstep(0.0, 9.0, vH);
  float wob = sin(p.x * 0.11 + uTime * 2.3) * 0.6 + sin(p.x * 0.37 - uTime * 3.7) * 0.4;
  vec4 wp0 = modelMatrix * vec4(p, 1.0);
  p.y += uHeat * low * (2.2 + 0.9 * wob);
  p.x += uHeat * low * 1.6 * sin(wp0.z * 0.05 + uTime * 1.9 + p.x * 0.07);
  vMirage = uHeat * low;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vShade = clamp(dot(n, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const FRAG = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uBase;
uniform float uTop;
uniform float uNight;
uniform float uHaze;
varying float vH;
varying float vShade;
varying float vMirage;
void main() {
  float h = clamp(vH / uTop, 0.0, 1.0);
  vec3 lit = uBase * mix(0.58, 1.12, vShade) + uSunColor * 0.05 * vShade;
  lit = mix(lit, lit * vec3(0.3, 0.36, 0.55), uNight);
  float haze = clamp(uHaze * (0.97 - 0.5 * pow(h, 0.6)), 0.0, 0.98);
  vec3 col = mix(lit, uHorizon * mix(1.02, 0.96, h), haze);
  // the lifted band of the mirage reads as bright sky-coloured air
  col = mix(col, uHorizon * 1.04, clamp(vMirage * 0.55, 0.0, 0.6));
  gl_FragColor = vec4(col, 1.0);
}
`;

// a forested island: a hump with crowns along its skyline
function island(L, D, H, seed, sea) {
  const rng = new RNG(seed);
  const nx = 90;
  const nz = 14;
  const pos = [];
  const idx = [];
  const bumps = [];
  for (let k = 0; k < 40; k++) bumps.push([rng.range(-1, 1), rng.range(0.5, 1.4), rng.range(0.025, 0.06)]);
  const ph = rng.range(0, 6);
  for (let j = 0; j <= nz; j++) {
    const v = -1 + (2 * j) / nz;
    for (let i = 0; i <= nx; i++) {
      const u = -1 + (2 * i) / nx;
      const edge = Math.max(0, 1 - u * u);
      const side = Math.max(0, 1 - v * v);
      // asymmetric hump with a saddle, plus a lumpy skyline
      let h = H * Math.pow(edge, 0.55) * Math.pow(side, 0.7) * (0.75 + 0.25 * Math.sin(u * 2.6 + ph) + 0.12 * Math.sin(u * 7.1 + ph * 2));
      let crowns = 0;
      for (const [bu, bw, bs] of bumps) crowns = Math.max(crowns, Math.max(0, 1 - ((u - bu) / bs) ** 2) * bw);
      h += H * 0.08 * Math.sqrt(crowns) * Math.pow(side, 0.4) * Math.min(1, edge * 4);
      pos.push(u * L, sea - 1.5 + Math.max(0, h), v * D);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function cone(R, H, seed, sea) {
  const rings = 22;
  const segs = 64;
  const pos = [];
  const idx = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const r = R * (0.04 + 0.96 * t);
      let h = H * Math.pow(1 - t, 1.6);
      h *= 1 + 0.06 * Math.sin(a * 3 + seed) * t + 0.05 * Math.sin(a * 19 + seed) * t * (1 - t) * 4;
      pos.push(Math.cos(a) * r, sea - 2 + Math.max(0, h), Math.sin(a) * r * 0.7);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j;
      const b = i * segs + ((j + 1) % segs);
      const c = (i + 1) * segs + j;
      const d = (i + 1) * segs + ((j + 1) % segs);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ridge(x0, x1, z, H, seed) {
  const pos = [];
  const idx = [];
  const N = 120;
  for (let i = 0; i <= N; i++) {
    const x = x0 + ((x1 - x0) * i) / N;
    const u = x * 0.004;
    const h = H * (0.55 + 0.25 * Math.sin(u * 3.1 + seed) + 0.15 * Math.sin(u * 7.3 + seed * 2) + 0.08 * Math.sin(u * 17 + seed * 3));
    pos.push(x, -4, z - 30, x, h * 0.6, z - 8, x, h, z);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createIslands(env, shared, sea = -1) {
  const group = new THREE.Group();
  group.name = 'mountains';
  const heat = { value: 0 };
  const mats = [];
  const mk = (geo, base, top, haze, isSea = true) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uHorizon: env.skyUniforms.uHorizon,
        uSunColor: env.skyUniforms.uSunColor,
        uSunDir: env.skyUniforms.uSunDir,
        uNight: shared.uNight,
        uTime: shared.uTime,
        uHeat: isSea ? heat : { value: 0 },
        uSea: { value: isSea ? sea : 0 },
        uBase: { value: new THREE.Color(base) },
        uTop: { value: top },
        uHaze: { value: haze },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: false,
    });
    mats.push(mat);
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = -5;
    m.frustumCulled = false;
    return m;
  };
  // across the strait: a long island, two small ones, a far volcano
  const add = (m, x, z, ry = 0) => {
    m.position.set(x, 0, z);
    m.rotation.y = ry;
    group.add(m);
  };
  add(mk(island(170, 40, 34, 11, sea), '#4a6a52', 36, 0.66), -170, -640, 0.06);
  add(mk(island(60, 22, 18, 12, sea), '#4d6c54', 20, 0.6), 95, -520, -0.1);
  add(mk(island(26, 12, 11, 13, sea), '#507058', 12, 0.52), 150, -430, 0.2);
  add(mk(island(90, 30, 22, 14, sea), '#54705e', 24, 0.74), 330, -760, -0.05);
  add(mk(cone(260, 120, 2.3, sea), '#5b7490', 120, 0.8), 40, -1000);
  // inland, behind the village
  group.add(mk(ridge(-900, 900, 520, 60, 3.3), '#557064', 60, 0.7, false));
  group.add(mk(ridge(-900, 900, 640, 95, 6.1), '#5d7286', 95, 0.8, false));
  return {
    group,
    // heat: 0..1, how strong the midday mirage is
    setHeat(h) {
      heat.value = h;
    },
    dispose() {
      group.traverse((o) => o.geometry?.dispose());
      for (const m of mats) m.dispose();
    },
  };
}
