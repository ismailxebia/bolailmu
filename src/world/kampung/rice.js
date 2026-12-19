import * as THREE from 'three';
import { RNG } from '../../core/random.js';

// Rice paddies and the grass on their dikes, as instanced blades in 8 x 8 m
// tiles (like the pitch grass). Every instance is one rice hill on a 25 cm
// planting grid (gl_InstanceID -> grid cell, so there is no per-instance
// buffer); a baked mask says what grows at each spot:
//   R  blade height (m)          G  growth stage 0 seedling .. 0.5 lush .. 1 ripe
//   B  0 rice hills, 0.5 seedbed (dense), 1 dike grass (scattered)
//   A  ground height (0..0.4 m: the dike profile)
// Distant tiles draw fewer blades per hill and the shader thins them by
// rank, so density falls off without popping. Beyond the last tiles the
// paddy water takes over the canopy colour (see water.js).

const TILE = 8;
const HILL = 0.25;
const PER = TILE / HILL; // hills per tile side
export const RICE_TPM = 8; // mask texels per metre
const GOLDEN = 2.39996;

export const RICE_GLSL = /* glsl */ `
// rice colour by growth stage s: 0 seedling .. 0.5 lush .. 0.72 heading .. 1 ripe
void ricePalette(float s, out vec3 base, out vec3 tip) {
  vec3 b0 = vec3(0.13, 0.27, 0.05), t0 = vec3(0.46, 0.68, 0.16);
  vec3 b1 = vec3(0.05, 0.17, 0.025), t1 = vec3(0.24, 0.47, 0.08);
  vec3 b2 = vec3(0.10, 0.19, 0.035), t2 = vec3(0.44, 0.52, 0.15);
  vec3 b3 = vec3(0.22, 0.23, 0.04), t3 = vec3(0.82, 0.58, 0.13);
  if (s < 0.5) {
    float k = smoothstep(0.0, 0.5, s);
    base = mix(b0, b1, k); tip = mix(t0, t1, k);
  } else if (s < 0.72) {
    float k = smoothstep(0.5, 0.72, s);
    base = mix(b1, b2, k); tip = mix(t1, t2, k);
  } else {
    float k = smoothstep(0.72, 1.0, s);
    base = mix(b2, b3, k); tip = mix(t2, t3, k);
  }
}
`;

// one hill: `blades` blades in golden-angle order (any prefix is spread all
// round), 3 segments + tip each, laid out like the pitch grass blade
function hillGeometry(blades, seed) {
  const rng = new RNG(seed);
  const pos = [];
  const nrm = [];
  const bl = [];
  const idx = [];
  // ribbon-like rice leaves: nearly even width, pointed only at the end
  const rows = [
    [0, 0.8],
    [0.36, 0.85],
    [0.7, 0.6],
  ];
  for (let b = 0; b < blades; b++) {
    const ang = b * GOLDEN + rng.range(-0.25, 0.25);
    // the first blades (kept at every LOD) stand fairly upright
    const lean = b < 2 ? rng.range(0.15, 0.45) : rng.range(0.4, 1);
    const hf = b < 2 ? rng.range(0.95, 1.05) : rng.range(0.72, 1.05);
    const rank = (b + 0.5) / blades;
    const v0 = pos.length / 3;
    for (const [t, w] of rows) {
      pos.push(-w, t, 0, w, t, 0);
      nrm.push(0, 1, 0, 0, 1, 0);
      bl.push(ang, lean, hf, rank, ang, lean, hf, rank);
    }
    pos.push(0, 1, 0);
    nrm.push(0, 1, 0);
    bl.push(ang, lean, hf, rank);
    idx.push(v0, v0 + 1, v0 + 2, v0 + 2, v0 + 1, v0 + 3, v0 + 2, v0 + 3, v0 + 4, v0 + 4, v0 + 3, v0 + 5, v0 + 4, v0 + 5, v0 + 6);
  }
  return {
    position: new THREE.Float32BufferAttribute(pos, 3),
    normal: new THREE.Float32BufferAttribute(nrm, 3),
    aBlade: new THREE.Float32BufferAttribute(bl, 4),
    index: new THREE.Uint16BufferAttribute(idx, 1),
  };
}

const TIERS = {
  high: { blades: 8, near: 22, far: 105, width: 0.025 },
  medium: { blades: 7, near: 18, far: 90, width: 0.029 },
  low: { blades: 5, near: 14, far: 70, width: 0.035 },
};

// mask: { texture, data, w, h, rect: Vector4(x0, z0, tpm, -) }
export function createRiceField(shared, quality, mask) {
  const T = TIERS[quality.tier] || TIERS.high;
  const attrs = hillGeometry(T.blades, 91);
  // A hill has only 5–8 blades. Share geometry and issue the exact
  // visible prefix, including the last blade still fading out.
  const lods = Array.from({ length: T.blades }, (_, index) => {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(attrs.index);
    g.setAttribute('position', attrs.position);
    g.setAttribute('normal', attrs.normal);
    g.setAttribute('aBlade', attrs.aBlade);
    g.instanceCount = PER * PER;
    g.setDrawRange(0, (index + 1) * 15);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), TILE * 0.75);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-TILE / 2 - 0.8, 0, -TILE / 2 - 0.8), new THREE.Vector3(TILE / 2 + 0.8, 1.2, TILE / 2 + 0.8));
    return g;
  });

  const uniforms = {
    uTime: shared.uTime,
    uWind: shared.uWind,
    uNoise: shared.uNoise,
    uRiceMask: { value: mask.texture },
    uRiceRect: { value: mask.rect },
    // near, far, min density, widen
    uRiceLod: { value: new THREE.Vector4(T.near, T.far, 0.12, 1.8) },
    uRiceW: { value: T.width },
  };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
attribute vec4 aBlade; // angle round the hill, lean, height factor, rank
uniform float uTime;
uniform vec4 uWind;
uniform sampler2D uNoise;
uniform sampler2D uRiceMask;
uniform vec4 uRiceRect;
uniform vec4 uRiceLod;
uniform float uRiceW;
varying vec3 vRiceColor;
${RICE_GLSL}
float rHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec4 riceMask(vec2 p) {
  ivec2 sz = textureSize(uRiceMask, 0);
  vec2 f = (p - uRiceRect.xy) * uRiceRect.z;
  if (f.x < 0.0 || f.y < 0.0 || f.x >= float(sz.x) || f.y >= float(sz.y)) return vec4(0.0);
  return texelFetch(uRiceMask, ivec2(f), 0);
}`
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
  vec3 riceLocal;
  vec3 objectNormal;
  {
    vec3 tileOrigin = modelMatrix[3].xyz;
    float id = float(gl_InstanceID);
    vec2 cell = vec2(mod(id, ${PER.toFixed(1)}), floor(id / ${PER.toFixed(1)}));
    vec2 hill = tileOrigin.xz - ${(TILE / 2).toFixed(1)} + (cell + 0.5) * ${HILL.toFixed(3)};
    vec4 m = riceMask(hill);
    float kind = m.b;
    float r1 = rHash(hill * 1.37 + aBlade.x * 3.1);
    float r2 = rHash(hill * 2.71 + aBlade.x * 5.3 + 1.7);
    float hr = rHash(hill * 0.93 + 0.5);
    vec2 root;
    if (kind < 0.25) {
      // a hill, slightly off the planting grid
      root = hill + (vec2(rHash(hill + 3.1), rHash(hill + 7.7)) - 0.5) * 0.05;
    } else {
      // seedbed / dike grass: spread over the whole cell
      root = hill + (vec2(r1, r2) - 0.5) * ${HILL.toFixed(3)};
      m = riceMask(root);
      kind = m.b;
    }
    if (m.r == 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float H = m.r;
    float stage = m.g;
    float gy = m.a * 0.4;
    float ang = aBlade.x + hr * 6.2831;
    vec2 outDir = vec2(cos(ang), sin(ang));
    float hgt = H * aBlade.z;
    vec2 lean;
    if (kind > 0.75) {
      hgt *= 0.5 + 0.75 * r1;
      lean = outDir * (0.12 + 0.4 * aBlade.y);
    } else if (kind > 0.25) {
      hgt *= 0.75 + 0.45 * r1;
      lean = outDir * 0.18 * aBlade.y;
    } else {
      // inner blades upright, outer ones arching out; ripe heads droop
      root += outDir * 0.012;
      float spread = mix(0.32, 0.6, smoothstep(0.0, 0.5, stage)) + 0.16 * smoothstep(0.75, 1.0, stage);
      lean = outDir * spread * aBlade.y;
    }

    float dist = distance(cameraPosition, vec3(root.x, gy, root.y));
    float density = clamp(1.0 - (dist - uRiceLod.x) / (uRiceLod.y - uRiceLod.x), uRiceLod.z, 1.0);
    hgt *= 1.0 - smoothstep(density, density + 0.06, aBlade.w);
    float widen = 1.0 + (1.0 - density) * uRiceLod.w;

    vec2 toCam = cameraPosition.xz - root;
    float yaw = atan(toCam.y, toCam.x) + (r2 - 0.5) * 1.6;
    vec2 f = vec2(cos(yaw), sin(yaw));
    vec2 wv = vec2(f.y, -f.x);
    float width = uRiceW * (0.75 + 0.5 * r1) * widen * smoothstep(0.0, 0.03, hgt) * (kind > 0.75 ? 1.35 : 1.0);

    // wind: broad gusts rolling across the paddies, plus a little sway
    vec2 wdir = uWind.xy;
    float gust = textureLod(uNoise, (root - wdir * uTime * 2.2) * 0.026, 0.0).r;
    gust = smoothstep(0.35, 0.8, gust);
    float sway = sin(uTime * 1.9 + dot(root, vec2(0.71, 0.53)) * 1.3 + r1 * 6.2831);
    lean += wdir * uWind.z * (0.07 + 0.45 * gust + 0.06 * sway);

    float t = position.y;
    float t2 = t * t;
    float L = min(length(lean), 0.95);
    lean *= L / max(length(lean), 1e-4);
    vec3 pos;
    pos.xz = root + wv * (position.x * width) + lean * (hgt * t2);
    pos.y = gy + hgt * t * mix(1.0, sqrt(1.0 - L * L), t);
    riceLocal = pos - tileOrigin;

    objectNormal = normalize(vec3(0.0, 1.0, 0.0) + vec3(f.x, 0.0, f.y) * 0.25 + vec3(lean.x, 0.0, lean.y) * 0.35);

    vec3 base;
    vec3 tip;
    if (kind > 0.75) {
      float dry = smoothstep(0.5, 0.85, textureLod(uNoise, root * 0.07, 0.0).a);
      base = vec3(0.06, 0.13, 0.03);
      tip = mix(vec3(0.25, 0.4, 0.09), vec3(0.5, 0.46, 0.17), dry * 0.75);
    } else {
      ricePalette(stage, base, tip);
    }
    vec3 col = mix(base, tip, smoothstep(0.0, 1.0, t));
    col *= 0.86 + 0.28 * hr;
    col *= mix(0.5, 1.0, smoothstep(0.0, 0.85, t));
    // a silvery sheen where the gust lays the leaves over
    col *= 1.0 + gust * 0.24 * t * uWind.z;
    vRiceColor = col;
  }
`
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = riceLocal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRiceColor;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vRiceColor;');
  };
  mat.customProgramCacheKey = () => `kampung-rice-v2-${quality.tier}`;

  // tiles only where something grows
  const group = new THREE.Group();
  group.name = 'rice';
  const tiles = [];
  const { data, w, h } = mask;
  const [mx0, mz0, tpm] = [mask.rect.x, mask.rect.y, mask.rect.z];
  const tx0 = Math.floor(mx0 / TILE) * TILE;
  const tz0 = Math.floor(mz0 / TILE) * TILE;
  const tx1 = mx0 + w / tpm;
  const tz1 = mz0 + h / tpm;
  for (let x = tx0; x < tx1; x += TILE) {
    for (let z = tz0; z < tz1; z += TILE) {
      let any = false;
      const i0 = Math.max(0, Math.floor((x - mx0) * tpm));
      const i1 = Math.min(w, Math.ceil((x + TILE - mx0) * tpm));
      const j0 = Math.max(0, Math.floor((z - mz0) * tpm));
      const j1 = Math.min(h, Math.ceil((z + TILE - mz0) * tpm));
      for (let j = j0; j < j1 && !any; j += 2) {
        for (let i = i0; i < i1; i += 2) {
          if (data[(j * w + i) * 4] > 0) {
            any = true;
            break;
          }
        }
      }
      if (!any) continue;
      const m = new THREE.Mesh(lods[T.blades - 1], mat);
      m.position.set(x + TILE / 2, 0, z + TILE / 2);
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      m.receiveShadow = true;
      m.castShadow = false;
      m.layers.set(2);
      m.frustumCulled = true;
      group.add(m);
      tiles.push(m);
    }
  }

  const { near, far } = T;
  function update(camera) {
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    for (const m of tiles) {
      const dx = Math.max(Math.abs(cx - m.position.x) - TILE / 2, 0);
      const dz = Math.max(Math.abs(cz - m.position.z) - TILE / 2, 0);
      const dy = Math.max(0, cy - 0.4); // highest dike in the mask
      const d = Math.sqrt(dx * dx + dz * dz + dy * dy);
      if (d > far + 18) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      const density = Math.min(1, Math.max(0.12, 1 - (d - near) / (far - near)));
      // Rank of blade b is (b + 0.5) / T.blades.
      const count = Math.ceil((density + 0.06) * T.blades - 0.5);
      m.geometry = lods[Math.min(count, T.blades) - 1];
    }
  }

  return {
    group,
    update,
    far,
    tileCount: tiles.length,
    dispose() {
      for (const g of lods) g.dispose();
      mat.dispose();
    },
  };
}
