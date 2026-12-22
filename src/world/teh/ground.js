import * as THREE from 'three';
import { GROUND_PARS } from '../../shaders/groundCommon.js';
import { pickUniforms, GROUND_UNIFORM_NAMES } from '../shared.js';
import { WEAR_GLSL } from '../makam/materials.js';
import { TERRAIN_GLSL, heightAt, HILL, HILL_ROWS, ROWS } from './terrain.js';

// Ground of the tea estate (terrain.js gives its shape):
//  * the plateau: the shared pitch grass;
//  * red-earth paths (laterite): ruts and puddles that mirror the sky, the
//    footprints and the tyre marks darker and wetter;
//  * between our hedges (tea.js): dark volcanic soil, leaf litter and moss;
//  * across the valley the hillside is tea too, drawn here: every row a
//    rounded hedge with a lit table and a shaded face (normal tilted by the
//    profile, ambient occlusion in the gaps), blocks of different age in a
//    patchwork (fresh flush, older dark leaf, the odd block pruned to grey-
//    brown sticks), footpaths straight up the slope, an estate road along the
//    contour and one zigzagging up; it fades to its average colour where
//    rows get smaller than a few pixels;
//  * the valley bottom: wet meadow, scrub and a stream; forest above the tea
//    and on the side hills;
//  * dew on the grass catching the sun (one random facet per cell, like the
//    tea leaves).

const GROUND_GLSL = /* glsl */ `
uniform sampler2D uTehMap;   // R red earth, G ruts / puddles, B packed yard, A lawn outside the plateau
uniform vec4 uTehRect;
uniform sampler2D uDetail;
uniform vec3 uZenithC;
uniform vec3 uHorizonC;
uniform float uDew;
uniform float uWet;
float gPuddle;
float gWater;
vec3 gHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float gHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;

const VERT_PARS = /* glsl */ `
varying vec3 vGroundPos;
`;
const VERT = /* glsl */ `
#include <worldpos_vertex>
  vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const FRAG_COLOR = /* glsl */ `
  float gH = 0.0;
  float gRough = 1.0;
  gPuddle = 0.0;
  gWater = 0.0;
  vec3 gTilt = vec3(0.0);
  {
    vec2 p = vGroundPos.xz;
    float y = vGroundPos.y;
    float aa = max(length(fwidth(p)), 1e-4);
    float fine = 1.0 - smoothstep(0.015, 0.05, aa);
    vec2 tuv = (p - uTehRect.xy) * uTehRect.zw;
    vec4 tm = (tuv.x > 0.0 && tuv.y > 0.0 && tuv.x < 1.0 && tuv.y < 1.0) ? texture(uTehMap, tuv) : vec4(0.0);
    vec4 n1 = texture(uNoise, p * 0.021);
    vec4 n2 = texture(uNoise, p * 0.13 + 0.3);
    vec4 n3 = texture(uNoise, p * 0.9 + 0.6);
    float F = tehRowField(p);
    float s = tehHillS(p);

    // ---- grass: the plateau and the lawn behind the near touchline ----------------
    float lawn = max(1.0 - smoothstep(0.2, 1.2, F), tm.a);
    vec3 grassC = vec3(0.0);
    float wear = 0.0;
    vec4 pm = vec4(0.0);
    float det = 0.5;
    if (lawn > 0.002) {
      grassC = grassAlbedo(p, wear, pm);
      det = texture(uDetail, p * 0.43).r * 0.6 + texture(uDetail, vec2(p.y, -p.x) * 0.29 + 0.5).r * 0.4;
      grassC *= mix(0.72, 1.12, det);
      // outside the plateau, rougher and with more clover / moss
      grassC = mix(grassC, grassC * vec3(0.86, 0.98, 0.8), smoothstep(0.5, 3.0, F) * 0.6);
    }

    // ---- soil between our hedges --------------------------------------------------
    vec3 soil = vec3(0.105, 0.072, 0.05) * (0.8 + 0.4 * n2.r);
    float litter = smoothstep(0.45, 0.7, n3.g * 0.6 + n2.b * 0.4);
    soil = mix(soil, vec3(0.2, 0.15, 0.08), litter * 0.55);
    soil = mix(soil, vec3(0.1, 0.14, 0.05), smoothstep(0.6, 0.8, n2.a) * 0.45);
    // darker right under the hedge rows (phase of the row field)
    if (F > 1.8 && F < 52.0) {
      float ph = fract((F - ${ROWS.first.toFixed(2)} + 0.5) / ${ROWS.gap.toFixed(2)} + 0.5);
      soil *= mix(0.55, 1.0, smoothstep(0.08, 0.36, abs(ph - 0.5)));
    }

    // ---- the hillside across the valley: tea drawn in the shader --------------------
    float hs0 = ${HILL_ROWS.s0.toFixed(1)};
    float hs1 = ${(HILL.s0 + HILL.span + 32).toFixed(1)};
    float onHill = smoothstep(hs0 - 1.5, hs0 + 1.5, s) * (1.0 - smoothstep(hs1 - 6.0, hs1 + 6.0, s + (n1.r - 0.5) * 26.0));
    // side hills: forest
    onHill *= 1.0 - smoothstep(150.0, 190.0, abs(p.x) + (n1.g - 0.5) * 40.0);
    vec3 hill = vec3(0.0);
    if (onHill > 0.002) {
      float rs = (s - hs0) / ${HILL_ROWS.gap.toFixed(2)} + (n1.b - 0.5) * 0.6;
      float fw = fwidth(rs);
      float ph = fract(rs);
      float rowId = floor(rs);
      // along the row: bushes and the odd thin place, so no line runs unbroken
      float along = texture(uNoise, vec2(p.x * 0.11 + rowId * 0.37, rowId * 0.13)).r;
      float wid = 0.6 + 0.12 * (along - 0.5) * 2.0;
      // seen up the slope at a low angle, each row hides the gap above it
      vec3 gN = normalize(cross(dFdx(vGroundPos), dFdy(vGroundPos)));
      float cosV = abs(dot(gN, normalize(cameraPosition - vGroundPos)));
      wid = mix(0.96, wid, smoothstep(0.12, 0.55, cosV));
      float hedge = smoothstep(0.0, 0.16, ph) * (1.0 - smoothstep(wid - 0.12, wid + 0.06, ph));
      // patchwork of blocks of different age, with ragged edges
      vec2 blk = vec2((p.x + 14.0 * sin(s * 0.031) + (n1.a - 0.5) * 18.0) / 42.0, (s + (n1.g - 0.5) * 10.0) / 27.0);
      float bh = gHash(floor(blk));
      vec3 leafC = mix(vec3(0.06, 0.13, 0.04), vec3(0.11, 0.21, 0.06), n2.g * 0.7 + along * 0.3);
      vec3 flushC = vec3(0.22, 0.34, 0.085);
      float flushAmt = 0.22 + 0.12 * n2.b;
      if (bh < 0.22) flushAmt = 0.5;
      else if (bh < 0.36) { leafC *= 0.78; flushAmt = 0.08; }
      vec3 topC = mix(leafC, flushC, flushAmt * smoothstep(0.35, 0.65, along + n3.g * 0.3));
      // lit table in the middle of the hedge, darker flanks, shadowed gap
      vec3 hedgeC = mix(leafC * 0.8, topC, smoothstep(0.12, 0.3, ph) * (1.0 - smoothstep(wid - 0.25, wid - 0.05, ph)));
      if (bh > 0.93) hedgeC = mix(vec3(0.17, 0.14, 0.1), vec3(0.22, 0.2, 0.14), n3.r);
      vec3 gapC = mix(vec3(0.06, 0.05, 0.035), vec3(0.05, 0.08, 0.035), n2.a) * (0.8 + 0.4 * n2.r);
      vec3 rowC = mix(gapC, hedgeC, hedge);
      vec3 avgC = mix(gapC, mix(leafC, topC, 0.45), 0.66);
      float aaR = smoothstep(0.2, 0.5, fw);
      hill = mix(rowC, avgC, aaR);
      // tilt the normal a little with the hedge's faces
      float dh = smoothstep(0.0, 0.16, ph + 0.03) - smoothstep(0.0, 0.16, ph - 0.03) - (smoothstep(wid - 0.12, wid + 0.06, ph + 0.03) - smoothstep(wid - 0.12, wid + 0.06, ph - 0.03));
      vec2 gs = normalize(tehHillGrad(p));
      gTilt = vec3(-gs.x, 0.0, -gs.y) * dh * 0.6 * (1.0 - aaR) * onHill;
      // pickers' footpaths straight up the slope, and the estate roads
      float px = p.x + 7.0 * sin(s * 0.05 + p.x * 0.01);
      float foot = abs(fract(px / 57.0) - 0.5) * 57.0;
      float footM = (1.0 - smoothstep(0.45, 0.9, foot)) * step(hs0 + 2.0, s);
      float roadC = abs(s - (hs0 + 44.0 + 4.0 * sin(p.x * 0.02))) ;
      float zig = abs(p.x + 80.0 - 26.0 * abs(fract((s - hs0) / 46.0) * 2.0 - 1.0));
      float roadM = max(1.0 - smoothstep(1.4, 2.0, roadC), (1.0 - smoothstep(1.3, 1.9, zig)) * step(s, hs0 + 120.0));
      vec3 laterite = vec3(0.42, 0.17, 0.08) * (0.85 + 0.3 * n2.r);
      hill = mix(hill, laterite, max(footM * 0.85, roadM) * (1.0 - aaR * 0.4));
      gTilt *= 1.0 - max(footM, roadM);
    }
    // forest: dark crowns, lit tops
    float crown = texture(uNoise, p * 0.045).r * 0.6 + texture(uNoise, p * 0.12 + 0.4).g * 0.4;
    vec3 forest = mix(vec3(0.03, 0.06, 0.03), vec3(0.11, 0.18, 0.07), smoothstep(0.35, 0.72, crown));
    forest = mix(forest, vec3(0.16, 0.2, 0.09), smoothstep(0.7, 0.85, crown) * 0.5);
    // valley bottom: wet meadow and scrub, the stream
    vec3 meadow = mix(vec3(0.16, 0.22, 0.08), vec3(0.26, 0.29, 0.13), n2.g);
    meadow = mix(meadow, vec3(0.07, 0.12, 0.05), smoothstep(0.55, 0.75, n1.r) * 0.8);

    // ---- what is where -----------------------------------------------------------------
    float teaZone = smoothstep(0.8, 2.2, F) * (1.0 - smoothstep(48.0, 54.0, F));
    vec3 c = mix(meadow, soil, teaZone);
    float hillW = onHill;
    c = mix(c, hill, hillW);
    float forestW = max(smoothstep(hs1 - 6.0, hs1 + 6.0, s + (n1.r - 0.5) * 26.0) * smoothstep(hs0, hs0 + 20.0, s), smoothstep(150.0, 190.0, abs(p.x) + (n1.g - 0.5) * 40.0) * smoothstep(40.0, 80.0, F));
    c = mix(c, forest, forestW);
    // the stream along the valley bottom
    float sv = s - ${(HILL.s0 - 7).toFixed(1)} - 5.0 * sin(p.x * 0.035 + 1.0) - 2.0 * sin(p.x * 0.09);
    float stream = (1.0 - smoothstep(0.7, 1.3, abs(sv))) * (1.0 - forestW) * step(abs(p.x), 160.0);
    c = mix(c, vec3(0.05, 0.07, 0.07), stream);
    gWater = stream;
    c = mix(c, grassC, lawn);

    // ---- red earth paths, yards ----------------------------------------------------------
    float path = tm.r;
    if (path > 0.002 || tm.b > 0.002) {
      vec3 lat = mix(vec3(0.46, 0.18, 0.08), vec3(0.56, 0.27, 0.13), n2.g) * (0.85 + 0.3 * n3.r);
      // compacted middle, loose crumbs at the edges, stones
      lat = mix(lat, lat * vec3(0.75, 0.7, 0.66), smoothstep(0.6, 0.85, n3.b) * 0.5);
      // pebbles: a few per square metre, scattered (not a tiled pattern)
      vec2 pc0 = floor(p / 0.22);
      vec3 ph3 = gHash3(vec3(pc0, 3.0));
      vec2 pcen = (pc0 + 0.2 + 0.6 * ph3.xy) * 0.22;
      float pr = 0.018 + 0.03 * ph3.z;
      float stone = step(0.86, fract(ph3.z * 13.7)) * (1.0 - smoothstep(pr * 0.6, pr, length(p - pcen))) * fine;
      lat = mix(lat, lat * vec3(0.78, 0.74, 0.72) + vec3(0.03), stone * 0.8);
      gH += stone * 0.008;
      vec3 yard = mix(vec3(0.33, 0.24, 0.17), vec3(0.4, 0.31, 0.22), n2.r);
      vec3 pc = mix(yard, lat, path / max(path + tm.b, 1e-3));
      float m = max(path, tm.b) * smoothstep(0.1, 0.5, max(path, tm.b) + (n3.g - 0.5) * 0.4);
      c = mix(c, pc, m);
      // ruts and puddles: wet and dark, mirror-smooth where the water stands
      float wet = tm.g * m;
      float pud = smoothstep(0.5, 0.68, wet + (n2.b - 0.5) * 0.5 + (n3.g - 0.5) * 0.22) * uWet;
      c = mix(c, c * vec3(0.55, 0.5, 0.48), wet * 0.8);
      // muddy water: dark, the sky only where the angle makes it a mirror
      c = mix(c, c * vec3(0.4, 0.36, 0.33), pud);
      gPuddle = pud;
      gH -= wet * 0.006;
    }
    vec4 tr = trailSample(p);
    c *= 1.0 + 0.3 * tr.b;
    c *= actorShade(p);
    // pitch lines
    float ld = fieldLineDist(p);
    float laa = fwidth(ld) * 1.2 + 0.012;
    float lmk = 1.0 - smoothstep(-laa, laa, ld);
    lmk *= clamp(uField.z * 3.6 / (laa * 2.0), 0.0, 1.0);
    lmk *= 0.75 + 0.25 * smoothstep(0.3, 0.7, texture(uNoise, p * 0.9).g);
    lmk *= 1.0 - wear * 0.4;
    lmk *= lineFade(p);
    c = mix(c, uLineColor * (0.92 + 0.08 * det), lmk * 0.9);
    c *= mix(vec3(1.0), vec3(0.36, 0.54, 0.71), tr.a);
    /*SCORCH*/
    // (a narrow step: a band of half-rough ground round a puddle would catch
    // the sun as a bright ring)
    gRough = mix(1.0, 0.1, smoothstep(0.55, 0.62, max(gPuddle, gWater)));
    gH *= fine;
    diffuseColor.rgb = c;
  }
`;

// (no dew glints on the ground: a sparkle per pixel read as noise on the
// paths and the lawn; the dew lives on the tea leaves)
const FRAG_LIGHT = /* glsl */ `
#include <lights_physical_pars_fragment>
`;

const FRAG_OUT = /* glsl */ `
  {
    // standing water mirrors the sky (there is no scene reflection here)
    float wm = max(gPuddle, gWater);
    if (wm > 0.01) {
      vec3 V = normalize(cameraPosition - vGroundPos);
      vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
      vec3 sky = mix(uHorizonC, uZenithC, smoothstep(0.0, 0.6, R.y));
      float Fr = 0.02 + 0.98 * pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0);
      // a muddy puddle shows the sky only at a glancing angle (and then pale)
      float isStream = gWater / max(wm, 1e-3);
      float refl = mix(Fr * 0.8, 0.25 + Fr * 0.75, isStream);
      vec3 skyR = mix(vec3(dot(sky, vec3(0.3, 0.5, 0.2))), sky, 0.5 + 0.5 * isStream);
      outgoingLight = mix(outgoingLight, skyR * 0.85, wm * clamp(refl, 0.0, 1.0));
    }
  }
  #include <opaque_fragment>
`;

// ---- mesh -------------------------------------------------------------------------------------
function axis(min, max, fineMin, fineMax, fine, mid, coarse, midW) {
  const out = [];
  for (let v = min; v <= max + 1e-6; ) {
    out.push(v);
    const inFine = v >= fineMin && v < fineMax;
    const inMid = v >= fineMin - midW && v < fineMax + midW;
    v += inFine ? fine : inMid ? mid : coarse;
  }
  return out;
}

function groundGeometry() {
  const xs = axis(-760, 760, -96, 96, 0.7, 2.4, 9, 170);
  const zs = axis(-640, 280, -96, 46, 0.7, 2.4, 9, 170);
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  let k = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      pos[k++] = xs[i];
      pos[k++] = heightAt(xs[i], zs[j]);
      pos[k++] = zs[j];
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  k = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b;
      idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function createTehGround({ shared, detailTex, tehMap, sky }) {
  const scorch = GROUND_PARS.includes('scorchTurf') ? 'c = mix(scorchTurf(c, p, 0.0, tr.a), c, 1.0 - lawn);' : '';
  const uniforms = {
    ...pickUniforms(shared, GROUND_UNIFORM_NAMES),
    uDetail: { value: detailTex },
    uTehMap: { value: tehMap.texture },
    uTehRect: { value: tehMap.rect },
    uZenithC: sky.uZenith,
    uHorizonC: sky.uHorizon,
    uDew: { value: 1 },
    uWet: { value: 1 },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <worldpos_vertex>', VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGroundPos;
#define GSAMPLE(t, uv) texture(t, uv)
${GROUND_PARS}
${WEAR_GLSL}
${TERRAIN_GLSL}
${GROUND_GLSL}`
      )
      .replace('#include <color_fragment>', FRAG_COLOR.replace('/*SCORCH*/', scorch))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = gRough;')
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\n  normal = normalize(normal + (viewMatrix * vec4(gTilt, 0.0)).xyz);\n  normal = wBump(-vViewPosition, normal, gH, faceDirection);'
      )
      .replace('#include <lights_physical_pars_fragment>', FRAG_LIGHT)
      .replace('#include <opaque_fragment>', FRAG_OUT);
  };
  mat.customProgramCacheKey = () => 'teh-ground-v1' + (scorch ? '-s' : '');
  const mesh = new THREE.Mesh(groundGeometry(), mat);
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  return {
    mesh,
    uniforms,
    dispose() {
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}
