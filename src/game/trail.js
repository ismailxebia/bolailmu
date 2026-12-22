import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { waterLevel } from '../shaders/whirlpool.js';
import { CELL } from './waterField.js';

// Trampling field for the grass: a small ping-pong render target over the
// playable area. Every frame the old values relax towards upright grass and
// the player/ball "stamp" where they are. Stored per texel:
//   rg = direction the blades are pushed * amount, b = amount (0..1),
//   a = remaining moisture (0..1), independent of footsteps.
// The grass and ground shaders read it through shared.uTrail / uTrailRect.
export function createTrail(renderer, shared, { rect, texel = 0.125, recover = 3.4, maxStamps = 8 }) {
  const MAX_STAMPS = maxStamps;
  const ext = renderer.extensions;
  if (!(ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float'))) {
    console.warn('[trail] half-float render targets unsupported; grass trampling disabled');
    return { enabled: false, update() {}, stamps: [] };
  }
  const w = Math.round((rect.x1 - rect.x0) / texel);
  const h = Math.round((rect.z1 - rect.z0) / texel);
  const opts = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  };
  let read = new THREE.WebGLRenderTarget(w, h, opts);
  let write = new THREE.WebGLRenderTarget(w, h, opts);

  // start with upright grass everywhere
  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  for (const rt of [read, write]) {
    renderer.setRenderTarget(rt);
    renderer.clear(true, false, false);
  }
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClear, prevAlpha);

  const stampPos = Array.from({ length: MAX_STAMPS }, () => new THREE.Vector4());
  const stampDir = Array.from({ length: MAX_STAMPS }, () => new THREE.Vector4());
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uPrev: { value: read.texture },
      uRect: { value: new THREE.Vector4(rect.x0, rect.z0, rect.x1 - rect.x0, rect.z1 - rect.z0) },
      uDecay: { value: 1 },
      uDryStep: { value: 0 },
      uFlood: shared.uFlood,
      uNoise: shared.uNoise,
      uStamp: { value: stampPos },
      uDir: { value: stampDir },
      // the sheets of shallow water (water.js): texture, origin and direction
      tPool: { value: [null, null] },
      uPool: { value: [new THREE.Vector4(), new THREE.Vector4()] },
      uPoolGrid: { value: [new THREE.Vector3(), new THREE.Vector3()] }, // cells along, across, behind. 0: dry
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPrev;
      uniform vec4 uRect;
      ${waterLevel}
      uniform float uDecay, uDryStep;
      uniform vec4 uStamp[${MAX_STAMPS}]; // x, z, radius, strength
      uniform vec4 uDir[${MAX_STAMPS}];   // unit direction xz, outward weight, swept length
      uniform sampler2D tPool[2];
      uniform vec4 uPool[2];
      uniform vec3 uPoolGrid[2];
      varying vec2 vUv;
      float levelAt(sampler2D tex, vec2 uv, vec2 size) {
        vec2 p = uv * size - 0.5;
        ivec2 i = ivec2(floor(p));
        vec2 f = fract(p);
        return mix(mix(texelFetch(tex, i, 0).r, texelFetch(tex, i + ivec2(1, 0), 0).r, f.x),
          mix(texelFetch(tex, i + ivec2(0, 1), 0).r, texelFetch(tex, i + 1, 0).r, f.x), f.y);
      }
      // Blades lie down under the water that is really there, combed by it.
      void flood(sampler2D tex, vec4 at, vec3 grid, vec2 world, inout vec3 acc, inout float wet) {
        vec2 d = world - at.xy;
        vec2 c = vec2(dot(d, at.zw) / ${CELL} + grid.z, (d.y * at.z - d.x * at.w) / ${CELL} + 0.5 * grid.y) / grid.xy;
        if (c.x <= 0.01 || c.y <= 0.01 || c.x >= 0.99 || c.y >= 0.99) return;
        float level = levelAt(tex, c, grid.xy);
        if (level < -0.0299) return;
        wet = max(wet, 0.42 * smoothstep(-0.03, 0.004, level));
        float press = 0.96 * smoothstep(-0.006, 0.007, level);
        if (press > acc.b) {
          vec2 e = vec2(1.6 / grid.x, 0.);
          vec2 slope = vec2(texture2D(tex, c - e.xy).r - texture2D(tex, c + e.xy).r,
            texture2D(tex, c - e.yx * grid.x / grid.y).r - texture2D(tex, c + e.yx * grid.x / grid.y).r);
          slope = mat2(at.z, at.w, -at.w, at.z) * slope + acc.rg * 0.02 + 0.0015 * (texture2D(uNoise, world * 0.21).rg - 0.5);
          acc = vec3(normalize(slope + 1e-6) * press, press);
        }
      }
      void main() {
        vec4 prev = texture2D(uPrev, vUv);
        float wet = max(0., prev.a - uDryStep);
        // Water releases bent blades sooner than dry foot tracks.
        vec3 acc = prev.rgb * uDecay * (1. - prev.a * uDryStep * 1.9);
        vec2 world = uRect.xy + vUv * uRect.zw;
        for (int i = 0; i < ${MAX_STAMPS}; i++) {
          vec4 s = uStamp[i];
          if (s.w <= 0.0) continue;
          vec2 d = world - s.xy;
          if (uDir[i].w > 0.) d -= uDir[i].xy * clamp(dot(d,uDir[i].xy),-uDir[i].w,0.);
          float r = length(d);
          float k = s.w * (1.0 - smoothstep(s.z * 0.4, s.z, r));
          if (k > acc.b) {
            vec2 outward = r > 1e-4 ? d / r : vec2(0.0);
            vec2 dir = uDir[i].xy + outward * uDir[i].z;
            float l = length(dir);
            dir = l > 1e-4 ? dir / l : outward;
            acc = vec3(dir * k, k);
          }
        }
        if (uFlood.z > 0.) {
          vec2 d = world - uFlood.xy;
          float r = length(d);
          if (r < uFlood.z + 0.95) {
            float level = waterLevel(world, r);
            wet = max(wet, smoothstep(-0.48, 0.25, level));
            float press = smoothstep(-0.21, 0.35, level);
            if (press > acc.b) {
              vec2 flow = 0.8 * d + 0.6 * vec2(-d.y, d.x);
              acc = vec3(flow * (press / max(r, 0.001)), press);
            }
          }
        }
        if (uPoolGrid[0].x > 0.) flood(tPool[0], uPool[0], uPoolGrid[0], world, acc, wet);
        if (uPoolGrid[1].x > 0.) flood(tPool[1], uPool[1], uPoolGrid[1], world, acc, wet);
        gl_FragColor = vec4(acc, wet);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new FullScreenQuad(material);

  shared.uTrail.value = read.texture;
  shared.uTrailRect.value.set(rect.x0, rect.z0, 1 / (rect.x1 - rect.x0), 1 / (rect.z1 - rect.z0));

  // stamps: [{ x, z, radius, strength, dx, dz, outward }], up to MAX_STAMPS
  let idle = 0;
  function update(dt, stamps, realDt = dt) {
    let flooded = false;
    const pool = material.uniforms;
    shared.water?.pools.forEach(({ field, surface }, i) => {
      if (field.wet) {
        flooded = true;
        pool.tPool.value[i] = surface;
        pool.uPool.value[i].set(field.x, field.z, field.dx, field.dz);
        pool.uPoolGrid.value[i].set(field.nx, field.nz, field.behind);
      } else pool.uPoolGrid.value[i].x = 0;
    });
    const any = flooded || shared.uFlood.value.z > 0 || stamps.some((s) => s && s.strength > 0);
    idle = any ? 0 : idle + dt;
    if (idle > 12) return; // everything has recovered: nothing to do
    for (let i = 0; i < MAX_STAMPS; i++) {
      const s = stamps[i];
      if (s && s.strength > 0) {
        stampPos[i].set(s.x, s.z, s.radius, s.strength);
        stampDir[i].set(s.dx || 0, s.dz || 0, s.outward ?? 1, s.span || 0);
      } else {
        stampPos[i].set(0, 0, 0, 0);
      }
    }
    material.uniforms.uDryStep.value = Math.min(0.5, realDt / 2.8);
    material.uniforms.uDecay.value = Math.exp(-dt / recover);
    material.uniforms.uPrev.value = read.texture;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(write);
    quad.render(renderer);
    renderer.setRenderTarget(prev);
    [read, write] = [write, read];
    shared.uTrail.value = read.texture;
  }

  return {
    enabled: true,
    update,
    size: [w, h],
    // current field (for debugging / tests)
    get target() {
      return read;
    },
  };
}
