import * as THREE from 'three';
import { GROUND_PARS } from '../shaders/groundCommon.js';
import { pickUniforms, GROUND_UNIFORM_NAMES } from './shared.js';

// Big ground plane. Its colour comes from the same function as the grass
// blades, plus painted field markings (analytic SDF => crisp at any zoom).
export function createGroundMaterial(shared, detailTex) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { ...pickUniforms(shared, GROUND_UNIFORM_NAMES), uDetail: { value: detailTex } };

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundPos;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n  vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGroundPos;
uniform sampler2D uDetail;
#define GSAMPLE(t, uv) texture(t, uv)
${GROUND_PARS}`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
  {
    vec2 p = vGroundPos.xz;
    float rd = riverDist(p);
    if (rd < 0.0) discard; // the river cut (its banks are their own mesh)
    float wear;
    vec4 pm;
    vec3 alb = grassAlbedo(p, wear, pm);
    float det = texture(uDetail, p * 0.43).r * 0.6 + texture(uDetail, vec2(p.y, -p.x) * 0.29 + 0.5).r * 0.4;
    alb *= mix(0.7, 1.12, det);
    alb *= mix(0.8, 0.95, wear); // blades on top carry the highlights
    vec4 tr = trailSample(p);
    alb *= 1.0 + 0.3 * tr.b; // gaps between flattened blades
    alb *= actorShade(p);
    alb *= mix(0.62, 1.0, smoothstep(0.0, 0.9, rd)); // damp soil at the bank edge
    float ld = fieldLineDist(p);
    float aa = fwidth(ld) * 1.2 + 0.012;
    float lm = 1.0 - smoothstep(-aa, aa, ld);
    lm *= clamp(uField.z * 3.6 / (aa * 2.0), 0.0, 1.0);
    float lw = texture(uNoise, p * 0.9).g;
    lm *= 0.72 + 0.28 * smoothstep(0.3, 0.7, lw);
    lm *= 1.0 - wear * 0.45;
    lm *= lineFade(p);
    alb = mix(alb, uLineColor * (0.9 + 0.1 * det), lm * 0.9);
    alb *= mix(vec3(1.), vec3(0.36, 0.54, 0.71), tr.a);
    diffuseColor.rgb = scorchTurf(alb, p, 0.0, tr.a);
  }
`
      );
  };
  mat.customProgramCacheKey = () => 'park-ground-v8';
  return mat;
}

export function createGround(shared, detailTex) {
  const geo = new THREE.PlaneGeometry(700, 700, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, createGroundMaterial(shared, detailTex));
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return mesh;
}
