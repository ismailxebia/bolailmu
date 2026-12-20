import * as THREE from 'three';
import { RICE_GLSL } from './rice.js';

// Water for the kampung: the kali (small river) along the far side of the
// field and the flooded rice paddies.
//
// Shading (MeshStandardMaterial, patched):
//  * ripples: animated normals from two scrolling octaves of the shared noise
//    texture (the river's drift with the current, the paddies only shiver);
//  * a planar reflection of the scene (rendered from a mirrored camera at
//    reduced resolution, shared by all water surfaces),
//    distorted by the ripples and weighted with a Fresnel term;
//  * a murky body colour that gets deeper/greener with depth and lets the
//    river bed show through near the banks, foam flecks along the edges;
//  * real sun specular glints and shadows from the lit material itself;
//  * paddies: the rice canopy colour (from the rice mask) takes over with
//    distance, where the blades thin out, so planted plots read as green or
//    golden fields to the horizon instead of mirrors.
// Mobile reuses the last mirror and its projection between updates.
// The water shader, surface ripples and Fresnel still run every frame.

export const RIVER = {
  z: -18.6, // centre line (meanders around it)
  amp: 0.9,
  k: 0.07,
  phase: 0.6,
  water: 2.0, // half width of the water surface
  cut: 2.9, // half width of the cut in the ground (banks)
  level: -0.42, // water surface height
  bed: -0.98, // deepest point of the bed
};

export const riverZ = (x, R = RIVER) => R.z + R.amp * Math.sin(x * R.k + R.phase);

// ---- planar reflection -----------------------------------------------------------

export function createPlanarReflection(renderer, scene, { y = 0, scale = 0.5, interval = 1 } = {}) {
  const ext = renderer.extensions;
  const type = ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float')
    ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const rt = new THREE.WebGLRenderTarget(2, 2, { type, depthBuffer: true });
  rt.texture.generateMipmaps = false;
  rt.texture.minFilter = THREE.LinearFilter;
  const cam = new THREE.PerspectiveCamera();
  cam.layers.set(0); // no grass blades (2) or shadow-only cookies (1)
  const textureMatrix = new THREE.Matrix4();
  const normal = new THREE.Vector3(0, 1, 0);
  const planePoint = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const rot = new THREE.Matrix4();
  const lookAt = new THREE.Vector3();
  const view = new THREE.Vector3();
  const target = new THREE.Vector3();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const size = new THREE.Vector2();
  const hide = [];
  let frame = -1;
  let rendered = -1;

  function render(camera) {
    if (rendered === frame || camera === cam) return;
    // Match the active scene resolution, including the pixel grid.
    const sceneTarget = renderer.getRenderTarget();
    if (sceneTarget) size.set(sceneTarget.width, sceneTarget.height);
    else renderer.getDrawingBufferSize(size);
    const w = Math.max(2, Math.round(size.x * scale));
    const h = Math.max(2, Math.round(size.y * scale));
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    else if (rendered >= 0 && frame - rendered < interval) return;
    rendered = frame;

    camPos.setFromMatrixPosition(camera.matrixWorld);
    planePoint.set(camPos.x, y, camPos.z);
    view.subVectors(planePoint, camPos);
    if (view.dot(normal) > 0) return; // camera under the water
    view.reflect(normal).negate().add(planePoint);
    rot.extractRotation(camera.matrixWorld);
    lookAt.set(0, 0, -1).applyMatrix4(rot).add(camPos);
    target.subVectors(planePoint, lookAt).reflect(normal).negate().add(planePoint);
    cam.position.copy(view);
    cam.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
    cam.lookAt(target);
    cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);

    textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    textureMatrix.multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    // oblique near plane = the water plane (nothing under the water is drawn)
    plane.setFromNormalAndCoplanarPoint(normal, planePoint).applyMatrix4(cam.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = cam.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + pm[8]) / pm[0];
    q.y = (Math.sign(clip.y) + pm[9]) / pm[5];
    q.z = -1;
    q.w = (1 + pm[10]) / pm[14];
    clip.multiplyScalar(2 / clip.dot(q));
    pm[2] = clip.x;
    pm[6] = clip.y;
    pm[10] = clip.z + 1 - 0.003;
    pm[14] = clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    for (const m of hide) m.visible = false;
    const prevRT = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    const prevXR = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false; // keep this frame's shadow map
    renderer.setRenderTarget(rt);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, cam);
    renderer.xr.enabled = prevXR;
    renderer.shadowMap.autoUpdate = prevShadow;
    renderer.setRenderTarget(prevRT);
    if (camera.viewport !== undefined) renderer.state.viewport(camera.viewport);
    for (const m of hide) m.visible = true;
  }

  return {
    texture: rt.texture,
    textureMatrix,
    // water meshes: hidden while the reflection renders, and they trigger it
    attach(mesh) {
      hide.push(mesh);
      mesh.onBeforeRender = (r, s, camera) => render(camera);
    },
    setFrame(f) {
      frame = f;
    },
    dispose() {
      rt.dispose();
    },
  };
}

// ---- material ---------------------------------------------------------------------

const WATER_VERT_PARS = /* glsl */ `
attribute float aDepth;
uniform mat4 uTexMatrix;
varying vec3 vWPos;
varying vec4 vReflUv;
varying float vDepth;
`;
const WATER_VERT = /* glsl */ `
#include <worldpos_vertex>
{
  vec4 wp4 = modelMatrix * vec4(transformed, 1.0);
  vWPos = wp4.xyz;
  vReflUv = uTexMatrix * wp4;
  vDepth = aDepth;
}
`;

const WATER_FRAG_PARS = /* glsl */ `
uniform float uTime;
uniform float uPixel;
uniform sampler2D uNoise;
uniform sampler2D tReflect;
uniform float uReflOn;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec4 uFlow;    // octave A drift (xy), octave B drift (zw), m/s
uniform vec4 uWave;    // scale A, scale B, normal strength, reflection distortion
uniform vec4 uLook;    // alpha shallow, alpha deep, reflection base, fresnel gain
uniform float uFoam;
uniform float uNightW;
#ifdef RICE
uniform sampler2D uRiceMask;
uniform vec4 uRiceRect;
uniform vec2 uRiceFade;
${RICE_GLSL}
#endif
varying vec3 vWPos;
varying vec4 vReflUv;
varying float vDepth;

// slope of one scrolling noise octave (central differences)
vec2 wSlope(vec2 uv) {
  const float e = 1.5 / 256.0;
  float hx = texture2D(uNoise, uv + vec2(e, 0.0)).r - texture2D(uNoise, uv - vec2(e, 0.0)).r;
  float hz = texture2D(uNoise, uv + vec2(0.0, e)).g - texture2D(uNoise, uv - vec2(0.0, e)).g;
  return vec2(hx, hz) / (2.0 * e);
}
`;

const WATER_NORMAL = /* glsl */ `
  vec2 wp = vWPos.xz;
  vec2 uvA = (wp - uFlow.xy * uTime) * uWave.x;
  vec2 uvB = (mat2(0.8, -0.6, 0.6, 0.8) * wp - uFlow.zw * uTime) * uWave.y + 0.37;
  vec2 sl = wSlope(uvA) * uWave.x + wSlope(uvB) * uWave.y * 0.7;
  // fine shimmer that never repeats in sync with the big ripples
  vec2 uvC = (wp * 1.7 + vec2(uTime * 0.21, -uTime * 0.17)) * 0.5;
  sl += (vec2(texture2D(uNoise, uvC).b, texture2D(uNoise, uvC + 0.5).a) - 0.5) * 0.55;
  sl *= uWave.z;
  vec3 nW = normalize(vec3(-sl.x, 1.0, -sl.y));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
`;

const WATER_COLOR = /* glsl */ `
  float riceCover = 0.0;
  {
    float d = clamp(vDepth, 0.0, 1.0);
    float murk = texture2D(uNoise, vWPos.xz * 0.035 + vec2(uTime * 0.004, 0.0)).a;
    vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 0.85, d));
    body *= 0.88 + 0.24 * murk;
    diffuseColor.rgb = body;
    diffuseColor.a = mix(uLook.x, uLook.y, smoothstep(0.0, 0.6, d));
  }
#ifdef RICE
  {
    vec2 rsz = vec2(textureSize(uRiceMask, 0));
    vec4 rm = texture2D(uRiceMask, (vWPos.xz - uRiceRect.xy) * uRiceRect.z / rsz);
    if (rm.r > 0.0 && rm.b < 0.75) {
      float cover = rm.b > 0.25 ? 0.9 : 0.12 + 0.8 * smoothstep(0.15, 0.62, rm.r);
      float far = smoothstep(uRiceFade.x, uRiceFade.y, distance(cameraPosition, vWPos));
      riceCover = cover * mix(0.22, 1.0, far);
      vec3 rb;
      vec3 rt;
      ricePalette(rm.g, rb, rt);
      float rn = texture2D(uNoise, vWPos.xz * 0.11).g;
      vec3 canopy = mix(rb, rt, 0.55 + 0.2 * rn) * (0.85 + 0.25 * rn);
      diffuseColor.rgb = mix(diffuseColor.rgb, canopy, riceCover);
      diffuseColor.a = mix(diffuseColor.a, 1.0, riceCover);
    }
  }
#endif
`;

const WATER_OUT = /* glsl */ `
  {
    vec3 V = normalize(cameraPosition - vWPos);
    vec3 nWo = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float cosT = clamp(dot(nWo, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    float rAmt = clamp(uLook.z + F * uLook.w, 0.0, 1.0) * (1.0 - riceCover * 0.9);
    vec3 refl;
    if (uReflOn > 0.5) {
      vec2 ruv = vReflUv.xy / vReflUv.w + nWo.xz * uWave.w;
      refl = texture2D(tReflect, ruv).rgb;
    } else {
      vec3 R = reflect(-V, nWo);
      refl = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.55, R.y)) * 0.92;
    }
    vec3 diff = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
    vec3 spec = (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * (1.0 - riceCover);
    outgoingLight = mix(diff, refl, rAmt) + spec;
    if (uPixel > 0.5) {
      // Drift horizontally along a world-anchored, view-aligned ripple grid.
      vec2 right = normalize(vec2(viewMatrix[0].x, viewMatrix[2].x));
      vec2 across = vec2(-right.y, right.x);
      vec2 wave = vec2(dot(vWPos.xz, right), dot(vWPos.xz, across));
      float row = floor(wave.y * 7.0 + uTime * 1.4);
      float sparkle = texture2D(uNoise, vec2(wave.x * 0.14 - uTime * 0.038, row * 0.17)).r;
      float streak = step(0.72, sparkle) * step(0.68, fract(wave.y * 7.0 + uTime * 1.4));
      outgoingLight += streak * vec3(0.34, 0.46, 0.47) * (1.0 - riceCover) * (1.0 - 0.8 * uNightW);
    }
    diffuseColor.a = mix(diffuseColor.a, 1.0, rAmt * 0.85);
    // foam flecks: along the banks and drifting streaks
    float edge = 1.0 - smoothstep(0.0, 0.22, vDepth);
    vec2 fuv = (vWPos.xz - uFlow.xy * uTime * 1.2) * vec2(0.22, 0.6);
    float fn = texture2D(uNoise, fuv).b * 0.6 + texture2D(uNoise, fuv * 2.3 + 0.2).r * 0.4;
    float foam = smoothstep(0.62 - edge * 0.25, 0.8 - edge * 0.2, fn) * (0.25 + 0.75 * edge) * uFoam;
    vec3 foamCol = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(0.05)) * vec3(0.78, 0.77, 0.7);
    outgoingLight = mix(outgoingLight, foamCol, foam * 0.55);
    diffuseColor.a = max(diffuseColor.a, foam * 0.7);
  }
  #include <opaque_fragment>
`;

// rice: { texture, rect, fade: [near, far] } (paddies only)
export function createWaterMaterial({ shared, reflection, sky, kind = 'river', rice = null }) {
  const river = kind === 'river';
  const uniforms = {
    uTime: shared.uTime,
    uPixel: shared.uPixel,
    uNoise: shared.uNoise,
    tReflect: { value: reflection ? reflection.texture : null },
    uTexMatrix: { value: reflection ? reflection.textureMatrix : new THREE.Matrix4() },
    uReflOn: { value: reflection ? 1 : 0 },
    uSkyHorizon: sky.uHorizon,
    uSkyZenith: sky.uZenith,
    uShallow: { value: new THREE.Color(river ? '#8b8a5c' : '#6e6448') },
    uDeep: { value: new THREE.Color(river ? '#33503f' : '#4f5236') },
    uFlow: {
      value: river ? new THREE.Vector4(0.42, 0.02, 0.2, -0.05) : new THREE.Vector4(0.05, 0.03, -0.03, 0.04),
    },
    uWave: {
      value: river ? new THREE.Vector4(0.16, 0.33, 0.06, 0.035) : new THREE.Vector4(0.22, 0.45, 0.035, 0.02),
    },
    uLook: {
      value: river ? new THREE.Vector4(0.45, 0.94, 0.06, 2.0) : new THREE.Vector4(0.72, 0.86, 0.14, 1.9),
    },
    uFoam: { value: river ? 1 : 0.25 },
    uNightW: shared.uNight,
  };
  if (rice) {
    uniforms.uRiceMask = { value: rice.texture };
    uniforms.uRiceRect = { value: rice.rect };
    uniforms.uRiceFade = { value: new THREE.Vector2(rice.fade[0], rice.fade[1]) };
  }
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: river ? 0.09 : 0.14,
    metalness: 0,
    transparent: true,
    depthWrite: true,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WATER_VERT_PARS}`)
      .replace('#include <worldpos_vertex>', WATER_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WATER_FRAG_PARS}`)
      .replace('#include <normal_fragment_maps>', WATER_NORMAL)
      .replace('#include <color_fragment>', WATER_COLOR)
      .replace('#include <opaque_fragment>', WATER_OUT);
  };
  if (rice) mat.defines = { RICE: '' };
  mat.customProgramCacheKey = () => `kampung-water-v3-${rice ? 'rice' : 'plain'}`;
  mat.userData.uniforms = uniforms;
  return mat;
}

// ---- meshes -------------------------------------------------------------------------

// The river surface: a ribbon along the meandering centre line, a little wider
// than the water so its edges tuck under the banks.
export function createRiverWater(material, R = RIVER, x0 = -350, x1 = 350) {
  const across = [-1.08, -0.85, -0.6, -0.3, 0, 0.3, 0.6, 0.85, 1.08];
  const xs = [];
  for (let x = x0; x <= x1 + 1e-6; ) {
    xs.push(x);
    x += Math.abs(x) < 90 ? 0.75 : 3;
  }
  const n = across.length;
  const pos = new Float32Array(xs.length * n * 3);
  const depth = new Float32Array(xs.length * n);
  const idx = [];
  xs.forEach((x, i) => {
    const zc = riverZ(x, R);
    across.forEach((a, j) => {
      const k = i * n + j;
      pos.set([x, R.level, zc + a * R.water], k * 3);
      depth[k] = Math.max(0, 1 - Math.abs(a) * Math.abs(a));
    });
    if (i > 0) {
      for (let j = 0; j < n - 1; j++) {
        const a = (i - 1) * n + j;
        const b = i * n + j;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'river-water';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

// Flooded paddies: one quad per plot (rects [x0, z0, x1, z1]).
export function createPaddyWater(material, rects, y) {
  const pos = [];
  const depth = [];
  const idx = [];
  rects.forEach(([x0, z0, x1, z1], i) => {
    pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
    depth.push(0.3, 0.3, 0.3, 0.3);
    const b = i * 4;
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'paddy-water';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}
