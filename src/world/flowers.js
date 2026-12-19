import * as THREE from 'three';
import { RNG } from '../core/random.js';
import { FIELD, PARK } from '../config.js';
import { makeValueNoise2D } from '../core/noise.js';

// Little flower heads peeking out of the grass (instanced, gently swaying).
const COLORS = {
  white: '#f7f4ea',
  yellow: '#f6cf45',
  pink: '#f19ab6',
  purple: '#b58ad9',
  blue: '#9ccaf2',
  orange: '#f39b4b',
};

export function createFlowers(layout, shared, density = 1) {
  const rng = new RNG(555);
  const noise = makeValueNoise2D(91);
  const items = [];
  const add = (x, z, color, scale = 1, h = null) => {
    items.push({ x, z, color, scale, h: h ?? rng.range(0.16, 0.34) });
  };
  const onPath = (x, z) => {
    for (const p of [PARK.farPath, PARK.nearPath, PARK.endPathL, PARK.endPathR]) {
      if (x > p.x0 - 0.15 && x < p.x1 + 0.15 && z > p.z0 - 0.15 && z < p.z1 + 0.15) return true;
    }
    return z < PARK.farSidewalk.z1 + 0.2;
  };

  // wildflower beds along the promenade
  for (const bed of layout.flowerBeds) {
    const palette = rng.chance(0.5)
      ? [COLORS.white, COLORS.yellow, COLORS.pink, COLORS.purple]
      : [COLORS.yellow, COLORS.white, COLORS.orange, COLORS.blue];
    const n = Math.round(bed.rx * 34 * density);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next());
      const x = bed.x + Math.cos(a) * r * bed.rx;
      const z = bed.z + Math.sin(a) * r * bed.rz * 1.6;
      if (onPath(x, z)) continue;
      add(x, z, rng.pick(palette), rng.range(0.9, 1.3), rng.range(0.22, 0.42));
    }
  }

  // scattered daisies & buttercups across the park (clustered by noise)
  const hl = FIELD.halfLength;
  const hw = FIELD.halfWidth;
  let tries = Math.round(26000 * density);
  while (tries-- > 0) {
    const x = rng.range(-62, 62);
    const z = rng.range(-26, 34);
    if (onPath(x, z)) continue;
    const inField = Math.abs(x) < hl + 0.5 && Math.abs(z) < hw + 0.5;
    const n = noise(x * 0.12, z * 0.12);
    const p = inField ? (n > 0.62 ? 0.06 : 0.004) : n > 0.55 ? 0.12 : 0.02;
    if (!rng.chance(p)) continue;
    const col = inField ? (rng.chance(0.7) ? COLORS.white : COLORS.yellow) : rng.pick([COLORS.white, COLORS.white, COLORS.yellow, COLORS.pink, COLORS.purple]);
    add(x, z, col, inField ? rng.range(0.7, 0.95) : rng.range(0.85, 1.15), inField ? rng.range(0.12, 0.2) : null);
  }

  // rings of flowers around tree bases
  for (const t of layout.trees) {
    if (t.z < PARK.farSidewalk.z1) continue;
    const n = Math.round(rng.range(6, 16) * density);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = rng.range(0.6, 2.4);
      const x = t.x + Math.cos(a) * r;
      const z = t.z + Math.sin(a) * r;
      if (onPath(x, z)) continue;
      add(x, z, rng.pick([COLORS.white, COLORS.yellow, COLORS.purple]), rng.range(0.8, 1.1));
    }
  }

  // geometry: a tiny 5-petal star (flat-ish) — reads as a dot of colour
  const geo = new THREE.CylinderGeometry(1, 0.55, 0.45, 6, 1);
  geo.translate(0, 0, 0);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { uTime: shared.uTime, uWind: shared.uWind };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec4 uWind;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
  vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
    vec3 iw = instanceMatrix[3].xyz;
    float sw = sin(uTime * 2.0 + iw.x * 0.8 + iw.z * 0.6) * 0.5 + 0.5;
    mvPosition.xz += uWind.xy * (0.02 + 0.05 * sw) * uWind.z * clamp(iw.y * 3.0, 0.0, 1.0);
  #endif
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;
`
      );
  };
  mat.customProgramCacheKey = () => 'park-flowers-v1';

  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  items.forEach((it, i) => {
    const r = 0.055 * it.scale;
    q.setFromEuler(new THREE.Euler(rng.range(-0.3, 0.3), rng.range(0, 6.28), rng.range(-0.3, 0.3)));
    s.set(r, r, r);
    p.set(it.x, it.h, it.z);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
    c.set(it.color);
    mesh.setColorAt(i, c);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = 'flowers';
  mesh.layers.set(2);
  return mesh;
}
