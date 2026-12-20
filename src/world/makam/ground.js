import * as THREE from 'three';
import { GROUND_PARS } from '../../shaders/groundCommon.js';
import { pickUniforms, GROUND_UNIFORM_NAMES } from '../shared.js';
import { WEAR_GLSL } from './materials.js';

// Ground of the abandoned village: the shared grass / dirt colour (so blades
// and ground agree), plus what years of nobody sweeping leave behind, drawn
// procedurally per pixel from a baked mask (uLitter, same rect as the park
// map): R fallen leaves, G fallen kamboja flowers, B moss and damp, A packed
// bare earth (paths, the yards of the empty houses) that dries and cracks.
// Leaves and flowers are real shapes scattered in cells (each with its own
// size, angle, colour and curl), with a small bump so they catch the light.

const LITTER_GLSL = /* glsl */ `
uniform sampler2D uLitter;
vec4 gHash44(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
// one layer of fallen leaves in cells of s metres; rgb colour, a coverage,
// h: bump height out
vec4 leafLayer(vec2 p, float s, float dens, float seed, float aa, inout float h) {
  vec2 g = p / s;
  vec2 c = floor(g);
  vec2 f = g - c;
  vec4 acc = vec4(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec4 r = gHash44(c + o + seed);
      if (r.w > dens) continue;
      vec2 d = (o + 0.15 + 0.7 * r.xy - f) * s;
      float a = r.z * 6.2831;
      float cs = cos(a);
      float sn = sin(a);
      vec2 q = vec2(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
      float L = s * (0.36 + 0.3 * r.x);
      float W = L * (0.3 + 0.2 * r.y);
      float x = clamp(q.x / L, -1.0, 1.0);
      float hw = W * (1.0 - x * x) * (1.0 - 0.3 * x);
      float sd = max(abs(q.y) - hw, abs(q.x) - L);
      float cov = 1.0 - smoothstep(-aa, aa, sd);
      if (cov <= 0.0) continue;
      vec3 col = mix(vec3(0.33, 0.2, 0.1), vec3(0.6, 0.41, 0.19), r.y);
      col = mix(col, vec3(0.64, 0.55, 0.25), step(0.86, r.x) * 0.85);
      col = mix(col, vec3(0.28, 0.26, 0.22), step(0.9, fract(r.z * 7.0)) * 0.85);
      float rib = 1.0 - smoothstep(0.0, aa + 0.0025, abs(q.y));
      col *= 1.0 - rib * 0.28 * step(abs(q.x), L * 0.9);
      // a curled edge: one half lit, the other in its own shade
      float curl = smoothstep(-hw, hw, q.y * (fract(r.w * 13.0) > 0.5 ? 1.0 : -1.0));
      col *= 0.78 + 0.32 * curl;
      acc = vec4(mix(acc.rgb, col, cov), max(acc.a, cov));
      h = max(h, cov * (0.002 + 0.003 * curl));
    }
  }
  return acc;
}
// fallen kamboja flowers: five overlapping petals, yellow throat
vec4 flowerLayer(vec2 p, float s, float dens, float seed, float aa, inout float h) {
  vec2 g = p / s;
  vec2 c = floor(g);
  vec2 f = g - c;
  vec4 acc = vec4(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec4 r = gHash44(c + o + seed);
      if (r.w > dens) continue;
      vec2 d = (o + 0.2 + 0.6 * r.xy - f) * s;
      float R = 0.026 + 0.014 * r.x;
      float rr = length(d);
      if (rr > R * 1.2) continue;
      float th = atan(d.y, d.x) + r.z * 6.2831;
      // pinwheel: each lobe skewed a little
      float lobe = abs(cos(th * 2.5 + 0.35 * sin(th * 2.5)));
      float pr = R * (0.5 + 0.5 * pow(lobe, 0.6));
      float cov = 1.0 - smoothstep(-aa, aa, rr - pr);
      if (cov <= 0.0) continue;
      vec3 col = mix(vec3(0.96, 0.8, 0.28), vec3(0.97, 0.95, 0.88), smoothstep(R * 0.18, R * 0.55, rr));
      col = mix(col, vec3(0.62, 0.48, 0.3), step(0.62, r.y) * 0.75 * smoothstep(R * 0.3, R, rr));
      col *= 0.85 + 0.15 * lobe;
      acc = vec4(mix(acc.rgb, col, cov), max(acc.a, cov));
      h = max(h, cov * 0.004);
    }
  }
  return acc;
}
`;

export function createMakamGround(shared, detailTex, litter) {
  const geo = new THREE.PlaneGeometry(700, 700, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { ...pickUniforms(shared, GROUND_UNIFORM_NAMES), uDetail: { value: detailTex }, uLitter: { value: litter.texture } };
  const scorch = GROUND_PARS.includes('scorchTurf') ? 'alb = scorchTurf(alb, p, 0.0, tr.a);' : '';

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGroundPos;
uniform sampler2D uDetail;
#define GSAMPLE(t, uv) texture(t, uv)
${GROUND_PARS}
${WEAR_GLSL}
${LITTER_GLSL}`
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
  float gH = 0.0;
  {
    vec2 p = vGroundPos.xz;
    float wear;
    vec4 pm;
    vec3 alb = grassAlbedo(p, wear, pm);
    vec4 lm = GSAMPLE(uLitter, (p - uParkRect.xy) * uParkRect.zw);
    float aa = max(length(fwidth(p)), 1e-4);
    float det = texture(uDetail, p * 0.43).r * 0.6 + texture(uDetail, vec2(p.y, -p.x) * 0.29 + 0.5).r * 0.4;
    alb *= mix(0.7, 1.12, det);
    alb *= mix(0.8, 0.95, wear);
    vec4 n1 = texture(uNoise, p * 0.11);
    vec4 n2 = texture(uNoise, p * 0.57 + 0.3);

    // packed, dry earth: crazed into plates, a few pebbles
    float packed = lm.a * smoothstep(0.35, 0.8, 1.0 - pm.a + lm.a * 0.6);
    if (packed > 0.01 && aa < 0.05) {
      vec3 cv = wVoronoi(p * 3.1 + (n2.rg - 0.5) * 0.35);
      float cw = 0.0016 + aa * 0.7;
      float crack = (1.0 - smoothstep(cw * 0.4, cw * 1.8, cv.y / 3.1)) * smoothstep(0.35, 0.7, n1.b + packed * 0.4);
      crack *= 1.0 - smoothstep(0.015, 0.05, aa);
      alb *= mix(1.0, 0.85 + 0.25 * fract(cv.z * 5.3), packed * 0.6);
      alb *= 1.0 - crack * 0.55 * packed;
      gH -= crack * packed * 0.006;
      vec3 pv = wVoronoi(p * 14.0 + 7.1);
      float peb = (1.0 - smoothstep(0.14, 0.24, pv.x)) * step(0.82, pv.z) * packed * (1.0 - smoothstep(0.006, 0.02, aa));
      alb = mix(alb, vec3(0.48, 0.46, 0.42) * (0.75 + 0.4 * fract(pv.z * 11.0)), peb);
      gH += peb * 0.005;
    }
    // moss and damp in the shade
    float moss = lm.b * smoothstep(0.35, 0.65, n1.g * 0.6 + n2.b * 0.4);
    alb = mix(alb, vec3(0.16, 0.23, 0.09) * (0.75 + 0.5 * n2.r), moss * 0.75);
    alb *= 1.0 - lm.b * 0.18;
    gH += moss * 0.003 * n2.g;

    // leaf litter, then fallen flowers on top
    float lit = lm.r * (0.75 + 0.5 * n1.r);
    if (lit > 0.02) {
      if (aa < 0.03) {
        vec4 l1 = leafLayer(p, 0.16, lit * 0.95, 3.1, aa, gH);
        vec4 l2 = leafLayer(p + 0.37, 0.1, lit * 0.8, 17.3, aa, gH);
        vec4 l = vec4(mix(l1.rgb, l2.rgb, l2.a), max(l1.a, l2.a));
        float fade = 1.0 - smoothstep(0.012, 0.03, aa);
        vec3 avg = vec3(0.42, 0.29, 0.15);
        alb = mix(alb, mix(avg, l.rgb, fade), mix(lit * 0.62, l.a, fade));
      } else {
        alb = mix(alb, vec3(0.42, 0.29, 0.15), lit * 0.62);
      }
    }
    float fl = lm.g * (0.6 + 0.8 * n2.a);
    if (fl > 0.03) {
      if (aa < 0.02) {
        vec4 fw = flowerLayer(p, 0.11, fl * 0.75, 41.7, aa, gH);
        float fade = 1.0 - smoothstep(0.008, 0.02, aa);
        alb = mix(alb, fw.rgb, fw.a * fade);
        alb = mix(alb, vec3(0.92, 0.86, 0.66), fl * 0.25 * (1.0 - fade));
      } else {
        alb = mix(alb, vec3(0.92, 0.86, 0.66), fl * 0.25);
      }
    }

    vec4 tr = trailSample(p);
    alb *= 1.0 + 0.3 * tr.b;
    alb *= actorShade(p);
    float ld = fieldLineDist(p);
    float laa = fwidth(ld) * 1.2 + 0.012;
    float lmk = 1.0 - smoothstep(-laa, laa, ld);
    lmk *= clamp(uField.z * 3.6 / (laa * 2.0), 0.0, 1.0);
    float lw = texture(uNoise, p * 0.9).g;
    lmk *= 0.72 + 0.28 * smoothstep(0.3, 0.7, lw);
    lmk *= 1.0 - wear * 0.45;
    lmk *= lineFade(p);
    alb = mix(alb, uLineColor * (0.9 + 0.1 * det), lmk * 0.9);
    alb *= mix(vec3(1.), vec3(0.36, 0.54, 0.71), tr.a);
    ${scorch}
    gH *= 1.0 - smoothstep(0.01, 0.035, aa);
    diffuseColor.rgb = alb;
  }
`
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = wBump(-vViewPosition, normal, gH, faceDirection);');
  };
  mat.customProgramCacheKey = () => 'makam-ground-v1' + (scorch ? '-s' : '');

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return mesh;
}
