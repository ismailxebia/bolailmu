import * as THREE from 'three';
import { RNG } from '../../core/random.js';

// Dry leaves and the odd kamboja flower drifting down around the camera
// focus: each one tumbles about its own axis, sways in the wind as it falls,
// and wraps around a box that follows the action (like the pollen motes).
// Lit like everything else (Lambert), so they glint in the low sun and go
// dark at night. One draw call, no per-frame CPU work besides two uniforms.

const VERT_PARS = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime;
uniform vec3 uFocus;
uniform vec3 uBox;
uniform vec4 uWind;
varying vec2 vLeafUv;
varying vec3 vLeafCol;
mat3 leafRot(vec3 axis, float a) {
  axis = normalize(axis);
  float s = sin(a);
  float c = cos(a);
  float oc = 1.0 - c;
  return mat3(oc * axis.x * axis.x + c, oc * axis.x * axis.y + axis.z * s, oc * axis.z * axis.x - axis.y * s,
              oc * axis.x * axis.y - axis.z * s, oc * axis.y * axis.y + c, oc * axis.y * axis.z + axis.x * s,
              oc * axis.z * axis.x + axis.y * s, oc * axis.y * axis.z - axis.x * s, oc * axis.z * axis.z + c);
}
`;
const NORMAL = /* glsl */ `
  vec3 lAxis = vec3(aSeed.x - 0.5, 0.6, aSeed.z - 0.5);
  float lSpin = uTime * (1.2 + 2.2 * aSeed.y) + aSeed.w * 40.0;
  mat3 lR = leafRot(lAxis, lSpin);
  vec3 objectNormal = lR * vec3(0.0, 0.0, 1.0);
  #ifdef USE_TANGENT
    vec3 objectTangent = vec3(1.0, 0.0, 0.0);
  #endif
`;
const BEGIN = /* glsl */ `
  vec3 transformed;
  {
    float fall = 0.55 + 0.5 * aSeed.y;
    float y = uBox.y - mod(uTime * fall + aSeed.w * uBox.y, uBox.y);
    vec3 p = vec3((aSeed.x - 0.5) * uBox.x, y, (aSeed.z - 0.5) * uBox.z);
    // drift with the wind as it falls, and the side-to-side flutter
    float tt = uTime + aSeed.w * 30.0;
    p.xz += uWind.xy * uWind.z * (uTime * 0.45 * (0.6 + aSeed.y));
    p.x += sin(tt * (0.9 + aSeed.x) ) * 0.6;
    p.z += cos(tt * (0.7 + aSeed.z)) * 0.6;
    vec3 rel = p - uFocus;
    rel.xz = mod(rel.xz + uBox.xz * 0.5, uBox.xz) - uBox.xz * 0.5;
    vec3 wp = vec3(uFocus.x + rel.x, p.y, uFocus.z + rel.z);
    float flower = step(0.86, aSeed.y);
    float size = mix(0.07 + 0.05 * aSeed.x, 0.055, flower);
    vec3 local = vec3(position.x * size * mix(1.0, 0.9, flower), position.y * size * mix(0.45, 0.9, flower), 0.0);
    // a gentle curl
    local.z += position.x * position.x * size * 0.25;
    transformed = wp + lR * local;
    // fade at the edges of the box (no popping) and near the ground
    float edge = 1.0 - smoothstep(0.38, 0.5, max(abs(rel.x) / uBox.x, abs(rel.z) / uBox.z));
    transformed = mix(wp, transformed, edge * smoothstep(0.0, 0.3, y));
    vLeafUv = position.xy * 0.5 + 0.5;
    vec3 brown = mix(vec3(0.45, 0.28, 0.13), vec3(0.72, 0.52, 0.24), aSeed.z);
    brown = mix(brown, vec3(0.75, 0.66, 0.3), step(0.7, aSeed.x) * 0.7);
    vLeafCol = mix(brown, vec3(0.97, 0.94, 0.86), flower);
    if (flower > 0.5) vLeafUv.y = -1.0 - vLeafUv.y; // flower flag
  }
`;
const FRAG = /* glsl */ `
#include <color_fragment>
  {
    vec2 q = vLeafUv;
    if (q.y < -0.5) {
      // flower: five lobes, yellow throat
      q = vec2(q.x, -1.0 - q.y) * 2.0 - 1.0;
      float r = length(q);
      float th = atan(q.y, q.x);
      float lobe = abs(cos(th * 2.5));
      if (r > 0.55 + 0.45 * pow(lobe, 0.6)) discard;
      diffuseColor.rgb = mix(vec3(0.96, 0.78, 0.25), vLeafCol, smoothstep(0.15, 0.5, r));
    } else {
      q = q * 2.0 - 1.0;
      float w = (1.0 - q.x * q.x) * (1.0 - 0.25 * q.x);
      if (abs(q.y) > w) discard;
      diffuseColor.rgb = vLeafCol * (0.8 + 0.25 * smoothstep(-w, w, q.y)) * (1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.08, abs(q.y))));
    }
  }
`;

export function createFallingLeaves(shared, quality) {
  const count = quality.tier === 'low' ? 70 : quality.tier === 'medium' ? 110 : 150;
  const rng = new RNG(4848);
  const base = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(base.index);
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('normal', base.attributes.normal);
  geo.setAttribute('uv', base.attributes.uv);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) seeds[i] = rng.next();
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = count;
  const uniforms = {
    uTime: shared.uTime,
    uWind: shared.uWind,
    uFocus: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(46, 11, 40) },
  };
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <beginnormal_vertex>', NORMAL)
      .replace('#include <begin_vertex>', BEGIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLeafUv;\nvarying vec3 vLeafCol;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);')
      .replace('#include <color_fragment>', FRAG);
  };
  mat.customProgramCacheKey = () => 'makam-falling-v1';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  // VSM also renders shadow receivers. Its depth pass would draw the
  // undeformed 2 m leaf quad at midfield. Layer 2 still receives sunlight.
  mesh.layers.set(2);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.name = 'pollen';
  return {
    mesh,
    update(dt, focus) {
      uniforms.uFocus.value.set(focus.x, 0, focus.z);
    },
    dispose() {
      base.dispose();
    },
  };
}
