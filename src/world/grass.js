import { quakeProfile } from '../shaders/quake.js';
import * as THREE from 'three';
import { GROUND_PARS, GRASS_MASK_PARS } from '../shaders/groundCommon.js';
import { pickUniforms, GROUND_UNIFORM_NAMES } from './shared.js';
import { RNG } from '../core/random.js';
import { noGrassRects } from '../config.js';

const TILE = 8;
// More prefix sizes share the same buffers. A tile needing 51% of its
// blades no longer submits 100% and then collapses half in the shader.
const LOD_FRACTIONS = [1, 0.875, 0.75, 0.625, 0.5, 0.375, 0.25, 0.15];

// Instanced grass blades in 8x8 m tiles. All tiles share one instance buffer
// (positions are local to the tile; colour/height come from world position).
// Distant tiles draw a prefix of the (randomly ordered) instances and the
// shader fades blades by rank, so density falls off smoothly without popping.
// opts: noGrass (bare rectangles, skipped tiles), area (x0,x1,z0,z1 of tiles),
// blade (field / verge heights)
export function createGrass(shared, quality, opts = {}) {
  const noGrass = opts.noGrass || noGrassRects();
  const area = opts.area || quality.grassArea;
  const bladeH = opts.blade || [0.145, 0.25];
  const N = quality.bladesPerTile;
  const rng = new RNG(77);

  const position = new THREE.BufferAttribute(
    new Float32Array([-1, 0, 0, 1, 0, 0, -0.62, 0.5, 0, 0.62, 0.5, 0, 0, 1, 0]),
    3
  );
  const normal = new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3);
  const index = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3, 2, 3, 4]), 1);

  const offsets = new Float32Array(N * 4);
  const params = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    offsets[i * 4] = rng.range(-TILE / 2, TILE / 2);
    offsets[i * 4 + 1] = rng.range(-TILE / 2, TILE / 2);
    offsets[i * 4 + 2] = rng.next();
    offsets[i * 4 + 3] = (i + 0.5) / N;
    params[i * 4] = rng.next();
    params[i * 4 + 1] = rng.next();
    params[i * 4 + 2] = rng.next();
    params[i * 4 + 3] = rng.next();
  }
  const aOffset = new THREE.InstancedBufferAttribute(offsets, 4);
  const aParams = new THREE.InstancedBufferAttribute(params, 4);

  const lods = LOD_FRACTIONS.map((f) => {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(index);
    g.setAttribute('position', position);
    g.setAttribute('normal', normal);
    g.setAttribute('aOffset', aOffset);
    g.setAttribute('aParams', aParams);
    g.instanceCount = Math.ceil(N * f);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.3, 0), TILE * 0.75);
    g.boundingBox = new THREE.Box3(
      new THREE.Vector3(-TILE / 2 - 0.6, 0, -TILE / 2 - 0.6),
      new THREE.Vector3(TILE / 2 + 0.6, 1, TILE / 2 + 0.6)
    );
    return g;
  });

  const uniforms = {
    ...pickUniforms(shared, [...GROUND_UNIFORM_NAMES, 'uNoGrass', 'uNoGrassCount', 'uTime', 'uWind', 'uPaint']),
    // width, field height, park height, widen-at-distance
    uBlade: { value: new THREE.Vector4(quality.bladeWidth, bladeH[0], bladeH[1], 1.7) },
    // near, far, min density, rank multiplier
    uLod: { value: new THREE.Vector4(quality.lodNear, quality.lodFar, 0.1, 1) },
  };

  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aOffset;
attribute vec4 aParams;
uniform float uTime;
uniform vec4 uWind;
uniform vec4 uBlade;
uniform vec4 uLod;
uniform float uPaint;
varying vec3 vGrassColor;
#ifdef PIXEL_TUFTS
  varying vec2 vTuft;
#endif
#define QUAKE_PROFILE
${quakeProfile}
#define GSAMPLE(t, uv) textureLod(t, uv, 0.0)
${GROUND_PARS}
${GRASS_MASK_PARS}`
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
  vec3 bladeLocal;
  #ifdef PIXEL_TUFTS
    vec3 tuftBase;
  #endif
  vec3 objectNormal;
  {
    vec3 tileOrigin = modelMatrix[3].xyz;
    vec2 root = tileOrigin.xz + aOffset.xy;
    float dist = distance(cameraPosition, vec3(root.x, 0.0, root.y));
    float density = clamp(1.0 - (dist - uLod.x) / (uLod.y - uLod.x), uLod.z, 1.0);
    // All vertices of this blade share the same rank. Skip the noise,
    // line tests and lighting only when it has completely faded away.
    float rank = aOffset.w * uLod.w;
    if (rank >= density + 0.05) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float wear;
    vec4 pm;
    vec3 albedo = grassAlbedo(root, wear, pm);
    // watercolour (uPaint): blades gather into clumps (~0.4 m) that lean one
    // way and share one tint, so the lawn reads as brush strokes, not blades
    vec4 clump = vec4(0.0);
    float mask = grassMask(root) * smoothstep(0.25, 0.65, pm.a) * step(0.2, riverDist(root));
    float inField = step(abs(root.x), uField.x + 1.2) * step(abs(root.y), uField.y + 1.2);
    // pitch: an even carpet of standing blades; verges: longer wild grass
    float hBase = mix(uBlade.z * (0.75 + pm.b * 0.9), uBlade.y, inField);
    float lineD = fieldLineDist(root);
    float onLine = 1.0 - smoothstep(-0.01, 0.06, lineD);
    float hgt = hBase * (0.55 + 0.9 * aParams.x) * mask * (1.0 - wear * 0.6) * (1.0 - onLine * 0.55 * lineFade(root));

    vec3 rupture = vec3(0.);
    vec2 delta = root-uQuake.xy;
    if (uQuake.w > 0. && dot(delta,delta) < 4.14*4.14) {
      rupture = quakeSurface(delta);
      float remaining = smoothstep(.46,.78,GSAMPLE(uNoise,root*.83).g)*.58;
      hgt *= 1. - rupture.y*(1.-remaining);
    }
    hgt *= 1.0 - smoothstep(density, density + 0.05, rank);
    float widen = 1.0 + (1.0 - density) * uBlade.w;

    vec2 toCam = cameraPosition.xz - root;
    float yaw = atan(toCam.y, toCam.x) + (aOffset.z - 0.5) * 2.0;
    vec2 f = vec2(cos(yaw), sin(yaw));
    vec2 wv = vec2(f.y, -f.x);
    // collapse fully when height is ~0 so no flat slivers z-fight the ground
    float width = uBlade.x * (0.7 + 0.6 * aParams.y) * widen * smoothstep(0.0, 0.03, hgt) * (1.0 + 0.5 * uPaint);

    float bAng = hash12(root * 3.17) * 6.2831;
    vec2 bendDir = vec2(cos(bAng), sin(bAng));
    float bend = 0.12 + 0.4 * aParams.z;
    if (uPaint > 0.0) {
      clump = GSAMPLE(uNoise, root * 0.6 + 0.37);
      float cAng = clump.g * 12.566 + clump.a * 3.0;
      bendDir = normalize(mix(bendDir, vec2(cos(cAng), sin(cAng)), uPaint * 0.85));
      bend = mix(bend, 0.26 + 0.3 * clump.b + 0.08 * aParams.z, uPaint);
    }

    vec2 wdir = uWind.xy;
    float gust = GSAMPLE(uNoise, (root - wdir * uTime * 2.6) * 0.031).r;
    gust = smoothstep(0.38, 0.78, gust);
    float sway = sin(uTime * 2.1 + dot(root, vec2(0.83, 0.57)) * 1.7 + aParams.w * 6.2831);
    float windAmt = uWind.z * (0.1 + 0.55 * gust + 0.08 * sway);
    vec2 lean = bendDir * bend + wdir * windAmt;

    // trampled by the player / ball: pushed over along the stored direction
    vec4 tr = trailSample(root);
    float press = clamp(tr.b, 0.0, 1.0);
    vec2 pdir = tr.rg / max(tr.b, 1e-3);
    lean = mix(lean, pdir * 0.985, press);
    hgt *= 1.0 - press * 0.4;

    float t = position.y;
    float across = position.x;
    #ifdef PIXEL_TUFTS
      // The first two triangles form a billboard. Each tuft receives light
      // at its root, and shares the normal of the ground beneath it.
      t *= 2.0;
      across = sign(across);
      vTuft = vec2(0.5 + 0.5 * across * sign(aParams.z - 0.5), t);
      tuftBase = vec3(root.x, 0.012, root.y);
      wv = normalize(vec2(viewMatrix[0].x, viewMatrix[2].x));
      width = 0.115 * (0.74 + 0.52 * aParams.y) * sqrt(widen) * smoothstep(0.0, 0.04, hgt);
      lean = mix(lean * 0.52, lean, press);
    #endif
    float t2 = t * t;
    // keep the blade length roughly constant while it leans over
    float L = min(length(lean), 0.985);
    lean *= L / max(length(lean), 1e-4);
    vec3 pos;
    pos.xz = root + wv * (across * width) + lean * (hgt * t2);
    pos.y = hgt * t * mix(1.0, sqrt(1.0 - L * L), t);
    pos.y += rupture.x;
    bladeLocal = pos - tileOrigin;

    objectNormal = normalize(vec3(0.0, 1.0, 0.0) + vec3(f.x, 0.0, f.y) * 0.25 * (1.0 - 0.7 * uPaint) + vec3(lean.x, 0.0, lean.y) * 0.35 * (1.0 - 0.6 * uPaint));

    float lm = (1.0 - smoothstep(-0.01, 0.025, lineD)) * (1.0 - wear * 0.5) * lineFade(root);
    vec3 col = mix(albedo, uLineColor, lm * mix(0.92, 0.72, density));
    #ifdef PIXEL_TUFTS
      objectNormal = vec3(0.0, 1.0, 0.0);
      col *= mix(0.83, 1.08, t) * (0.94 + 0.12 * aParams.w);
    #else
    col *= 0.8 + 0.4 * mix(aParams.w, smoothstep(0.2, 0.8, clump.r), uPaint * 0.85);
    // flattened blades are lit along their whole length: a lighter, silvery path
    // (painted: a lighter root, the blades merge into one wash)
    col *= mix(mix(mix(0.42, 0.74, uPaint), 1.0, smoothstep(0.0, 0.95, t)), 1.0, press);
    col *= mix(vec3(1.0), vec3(1.16, 1.12, 0.86), t2 * (1.0 - lm));
    #endif
    col *= 1.0 + gust * 0.14 * t * uWind.z;
    col *= mix(vec3(1.0), vec3(1.5, 1.45, 1.14), press);
    // Soaked blades darken at the base, with a cool sheen on exposed tips.
    col *= mix(vec3(1.), vec3(0.32, 0.49, 0.66), tr.a);
    col += vec3(0.04, 0.11, 0.14) * (tr.a * t2 * aParams.w);
    col *= actorShade(root);
    float burn;
    vGrassColor = scorchTurf(col, root, t, tr.a, burn);
    // Scorched blades curl and lose height. Use the colour mask so the
    // grass rises again with the same ragged edge, without a second fetch.
    bladeLocal.y -= pos.y * burn * (0.48 + 0.32 * aParams.w);
    bladeLocal.xz += bendDir * (hgt * t2 * burn * 0.25);
  }
`
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = bladeLocal;')
      .replace('#include <shadowmap_vertex>', `
        #if defined(PIXEL_TUFTS) && defined(USE_SHADOWMAP)
          worldPosition.xyz = tuftBase;
        #elif defined(USE_SHADOWMAP)
          worldPosition.y = max(0.,worldPosition.y);
        #endif
        #include <shadowmap_vertex>`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGrassColor;
        #ifdef PIXEL_TUFTS
          varying vec2 vTuft;
        #endif`)
      .replace('#include <color_fragment>', `
        #ifdef PIXEL_TUFTS
          // Eight by six cutout, mirrored per instance. No alpha blending.
          const int mask[6] = int[6](126, 126, 119, 181, 36, 4);
          ivec2 cell = clamp(ivec2(vTuft * vec2(8, 6)), ivec2(0), ivec2(7, 5));
          if ((mask[cell.y] & (1 << cell.x)) == 0) discard;
        #endif
        diffuseColor.rgb = vGrassColor;`);
  };
  mat.customProgramCacheKey = () => 'park-grass-v13';

  // Keep one set of buffers and only change the submitted prefix and
  // triangle range. Other styles compile without the cutout/discard.
  let tufts = false;
  function setTufts(enabled) {
    if (tufts === enabled) return;
    tufts = enabled;
    const count = enabled ? Math.min(N, quality.tier === 'low' ? 960 : 1600) : N;
    uniforms.uLod.value.w = N / count;
    for (let i = 0; i < lods.length; i++) {
      lods[i].setDrawRange(0, enabled ? 6 : 9);
      lods[i].instanceCount = Math.ceil(count * LOD_FRACTIONS[i]);
    }
    mat.defines = enabled ? { PIXEL_TUFTS: 1 } : {};
    mat.needsUpdate = true;
  }

  // ---- tiles -------------------------------------------------------------
  const group = new THREE.Group();
  group.name = 'grass';
  const rects = noGrass;
  const insideNoGrass = (x0, z0, x1, z1) =>
    rects.some((r) => x0 >= r[0] && z0 >= r[1] && x1 <= r[2] && z1 <= r[3]);

  const tiles = [];
  const { x0, x1, z0, z1 } = area;
  for (let x = x0; x < x1; x += TILE) {
    for (let z = z0; z < z1; z += TILE) {
      if (insideNoGrass(x, z, x + TILE, z + TILE)) continue;
      const m = new THREE.Mesh(lods[0], mat);
      m.position.set(x + TILE / 2, 0, z + TILE / 2);
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      m.receiveShadow = true;
      m.castShadow = false;
      // layer 2 = visible to the camera but skipped by the shadow pass
      // (VSM would otherwise draw every receiver into the shadow map)
      m.layers.set(2);
      group.add(m);
      tiles.push(m);
    }
  }

  const near = quality.lodNear;
  const far = quality.lodFar;
  function update(camera) {
    setTufts(shared.uPixel.value === 1);
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    for (const m of tiles) {
      const dx = Math.max(Math.abs(cx - m.position.x) - TILE / 2, 0);
      const dz = Math.max(Math.abs(cz - m.position.z) - TILE / 2, 0);
      const d = Math.sqrt(dx * dx + dz * dz + cy * cy);
      if (d > far + 25) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      const density = Math.min(1, Math.max(0.1, 1 - (d - near) / (far - near)));
      let li = 0;
      for (let i = LOD_FRACTIONS.length - 1; i >= 0; i--) {
        if (LOD_FRACTIONS[i] >= Math.min(1, density + 0.05)) {
          li = i;
          break;
        }
      }
      m.geometry = lods[li];
    }
  }

  return { group, update, uniforms, tileCount: tiles.length };
}
