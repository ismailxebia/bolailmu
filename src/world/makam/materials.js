import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Weathered surfaces of the abandoned village, all in one physically based
// material (one shader, one draw call per mesh): whitewashed cement and
// plaster, earth, old wood, andesite stone, rusty iron and ceramic tiles.
// Every vertex carries aWear = (age, reveal, type, seed):
//   age     0 new .. 1 decades of neglect: grime, moss, lichen, cracks
//   reveal  plaster: how much has fallen off the brickwork behind it;
//           wood: grain direction (0 vertical, 1 along the face);
//           roof: how many tiles are missing
//   type    see WEAR below
//   seed    decorrelates the noise between pieces
// All patterns are procedural in world space (tri-planar-ish: tops use xz,
// sides run along the wall), so pieces of any size and rotation line up, and
// they fade out before they would shimmer in the distance.

// PAINT: painted wood (reveal > .5: horizontal planks with seams)
export const WEAR = { PLASTER: 0, EARTH: 0.125, WOOD: 0.25, PAINT: 0.42, STONE: 0.5, RUST: 0.75, TILE: 1 };

// GLSL helpers shared with the ground shader
export const WEAR_GLSL = /* glsl */ `
float wHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 wHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
// x: distance to the nearest feature point, y: distance to the nearest cell
// edge, z: random id of the cell
vec3 wVoronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  vec2 mg = vec2(0.0);
  vec2 mr = vec2(0.0);
  float md = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + wHash22(n + g) - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  float ed = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 r = g + wHash22(n + g) - f;
      vec2 dr = r - mr;
      if (dot(dr, dr) > 1e-5) ed = min(ed, dot(0.5 * (mr + r), normalize(dr)));
    }
  }
  return vec3(sqrt(md), ed, wHash12(n + mg));
}
// bump mapping from a height in metres (three's perturbNormalArb)
vec3 wBump(vec3 surfPos, vec3 nrm, float h, float faceDir) {
  vec3 dpdx = dFdx(surfPos);
  vec3 dpdy = dFdy(surfPos);
  vec3 r1 = cross(dpdy, nrm);
  vec3 r2 = cross(nrm, dpdx);
  float det = dot(dpdx, r1) * faceDir;
  vec3 grad = det * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * nrm - grad);
}
`;

const VERT_PARS = /* glsl */ `
attribute vec4 aWear;
varying vec4 vWear;
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec2 vWUv;
`;
const VERT = /* glsl */ `
#include <worldpos_vertex>
  vWear = aWear;
  vWUv = uv;
  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vWNrm = normalize(mat3(modelMatrix) * objectNormal);
`;

const FRAG_PARS = /* glsl */ `
varying vec4 vWear;
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec2 vWUv;
uniform sampler2D uNoise;
uniform float uMossAmt;
${WEAR_GLSL}
`;

// albedo, roughness and a bump height for every kind of surface
const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
  float wH = 0.0;
  float wRough = 0.88;
  {
    vec3 P = vWPos;
    vec3 N = normalize(vWNrm);
    float up = N.y;
    vec2 tng = normalize(vec2(-N.z, N.x) + vec2(1e-4, 0.0));
    // flat faces: along the face, so rotated walls keep square bricks;
    // curved faces (pillars, domes) would swirl that way, so they take the
    // nearest axis plane instead
    vec2 uvT = vec2(dot(P.xz, tng), P.y);
    vec2 uvA = abs(N.x) > abs(N.z) ? P.zy : P.xy;
    vec2 uv = abs(up) > 0.72 ? P.xz : (length(fwidth(N)) > 1e-3 ? uvA : uvT);
    float px = max(length(fwidth(uv)), 1e-4);
    float age = vWear.x;
    float ty = vWear.z;
    vec2 so = vec2(fract(vWear.w * 7.13), fract(vWear.w * 3.71));
    vec4 nA = texture2D(uNoise, uv * 0.09 + so);
    vec4 nB = texture2D(uNoise, uv * 0.37 + so.yx);
    vec4 nC = texture2D(uNoise, uv * 1.9 + so);
    vec3 alb = diffuseColor.rgb;
    float fine = 1.0 - smoothstep(0.006, 0.02, px);
    bool earth = false;
    bool glossy = false;

    if (ty < 0.06) {
      // ---- whitewashed cement / plaster ----------------------------------
      alb *= 0.9 + 0.14 * nB.r + 0.06 * nC.g;
      float peel = smoothstep(0.6, 0.64, nB.g * 0.7 + nC.b * 0.3 + age * 0.2);
      alb = mix(alb, vec3(0.5, 0.49, 0.45) * (0.85 + 0.3 * nC.r), peel * 0.8);
      wH -= peel * 0.0015;
      float reveal = vWear.y;
      if (reveal > 0.001 && abs(up) < 0.72) {
        float rf = nA.b * 0.62 + nB.b * 0.38 + (nC.r - 0.5) * 0.06;
        float th = 1.0 - reveal * 0.6;
        float m = smoothstep(th - 0.012, th + 0.012, rf);
        float rim = smoothstep(th - 0.06, th - 0.012, rf) * (1.0 - m);
        alb *= 1.0 + rim * 0.14;
        wH += rim * 0.004;
        if (m > 0.0) {
          vec2 bsz = vec2(0.235, 0.068);
          vec2 bp = uv / bsz;
          float row = floor(bp.y);
          bp.x += mod(row, 2.0) * 0.5;
          vec2 cell = floor(bp);
          vec2 f = fract(bp) * bsz;
          float dm = min(min(f.x, bsz.x - f.x), min(f.y, bsz.y - f.y));
          float det = 1.0 - smoothstep(0.008, 0.022, px);
          float joint = (1.0 - smoothstep(0.004, 0.0075, dm)) * det;
          float bh = wHash12(cell + so * 31.0);
          vec3 brick = mix(vec3(0.5, 0.2, 0.11), vec3(0.7, 0.34, 0.19), bh) * (0.78 + 0.36 * nC.g);
          brick *= mix(1.0, 0.62, step(0.82, wHash12(cell * 1.7 + 3.1)));
          vec3 mortar = vec3(0.5, 0.48, 0.43) * (0.85 + 0.25 * nC.b);
          vec3 bc = mix(brick, mortar, joint);
          bc = mix(bc, mix(brick, mortar, 0.28), 1.0 - det);
          alb = mix(alb, bc, m);
          wH += (1.0 - m) * 0.012 - joint * m * 0.006;
          wRough = mix(wRough, 0.96, m);
        } else {
          wH += 0.012;
        }
      }
    } else if (ty < 0.19) {
      // ---- earth (grave mounds) ------------------------------------------
      earth = true;
      alb *= 0.78 + 0.34 * nC.r + 0.1 * nB.g;
      if (fine > 0.0) {
        vec3 vo = wVoronoi(uv * 11.0 + so * 13.0);
        float peb = (1.0 - smoothstep(0.16, 0.24, vo.x)) * step(0.7, vo.z) * fine;
        alb = mix(alb, vec3(0.46, 0.44, 0.4) * (0.7 + 0.5 * fract(vo.z * 9.1)), peb);
        wH += peb * 0.005;
      }
      wH += (nC.r - 0.5) * 0.012;
      wRough = 1.0;
    } else if (ty < 0.37) {
      // ---- old wood: grain, splits, silvered by the sun ---------------------
      vec2 ac = vWear.y > 0.5 ? uv : uv.yx;
      float gr = texture2D(uNoise, vec2(ac.x * 0.07, ac.y * 2.3) + so).r;
      float stripes = mix(0.5, sin(ac.y * 70.0 + gr * 16.0) * 0.5 + 0.5, fine);
      alb *= 0.74 + 0.36 * gr + 0.1 * stripes;
      alb = mix(alb, vec3(0.4, 0.38, 0.35) * (0.8 + 0.4 * gr), age * 0.6);
      float split = smoothstep(0.72, 0.78, texture2D(uNoise, vec2(ac.x * 0.13, ac.y * 6.0) + so.yx).g) * fine;
      alb *= 1.0 - split * 0.6;
      wH += stripes * 0.0012 - split * 0.004;
      wRough = 0.93;
    } else if (ty < 0.46) {
      // ---- painted wood: sun-faded, chalky paint chipped along the grain
      // down to silvered wood; planks with dark seams (reveal > .5)
      float gr = texture2D(uNoise, vec2(uv.x * 0.06, uv.y * 1.9) + so).r;
      float gx = texture2D(uNoise, vec2(uv.x * 2.2, uv.y * 0.07) + so.yx).g;
      vec3 paint = alb * (0.92 + 0.12 * nB.r);
      paint = mix(paint, paint * 0.78 + vec3(0.17, 0.17, 0.16), age * (0.35 + 0.3 * nA.g));
      float chipN = gx * 0.55 + nC.b * 0.3 + nB.g * 0.25;
      float th = 0.95 - age * 0.42;
      float chip = smoothstep(th, th + 0.025, chipN);
      float rim = smoothstep(th - 0.05, th, chipN) * (1.0 - chip);
      vec3 wood = vec3(0.46, 0.42, 0.36) * (0.75 + 0.4 * gr);
      alb = mix(paint * (1.0 - rim * 0.25), wood, chip);
      wH += (1.0 - chip) * 0.0012 - chip * 0.0008;
      wRough = mix(0.62, 0.93, chip);
      if (vWear.y > 0.5 && fine > 0.0) {
        float pf = fract(uv.y / 0.19);
        float seam = 1.0 - smoothstep(0.0, 0.06 + px * 6.0, min(pf, 1.0 - pf) * 1.6);
        alb *= 1.0 - seam * 0.45;
        wH -= seam * 0.004;
        // each board a little lower than the one above (lap)
        wH += pf * 0.003;
      }
    } else if (ty < 0.62) {
      // ---- andesite: grainy, porous -----------------------------------------
      float gr = nC.r * 0.6 + texture2D(uNoise, uv * 7.3 + so).g * 0.4;
      alb *= 0.7 + 0.52 * gr;
      if (fine > 0.0) {
        vec3 vo = wVoronoi(uv * 24.0 + so * 9.0);
        float pore = (1.0 - smoothstep(0.04, 0.1, vo.x)) * step(0.6, vo.z) * fine;
        alb *= 1.0 - pore * 0.3;
        wH -= pore * 0.002;
      }
      wH += (gr - 0.5) * 0.004;
      wRough = 0.94;
    } else if (ty < 0.87) {
      // ---- iron: flaking paint over rust ------------------------------------
      float rs = nB.r * 0.55 + nC.g * 0.45;
      float rust = smoothstep(0.58 - age * 0.5, 0.64 - age * 0.5, rs);
      vec3 rc = mix(vec3(0.24, 0.1, 0.045), vec3(0.55, 0.25, 0.1), nC.b) * (0.7 + 0.45 * texture2D(uNoise, uv * 11.0 + so).r);
      alb = mix(alb, rc, rust);
      wRough = mix(0.5, 0.96, rust);
      wH += rust * 0.002 * nC.r - (1.0 - rust) * 0.0005;
    } else if (vWear.y > 0.25) {
      // ---- polished black granite (reveal > .75: a name plaque, lettered) --
      glossy = true;
      float spk = texture2D(uNoise, uv * 9.7 + so).r;
      alb *= 0.85 + 0.35 * smoothstep(0.55, 0.9, spk);
      wRough = 0.2;
      if (vWear.y > 0.75) {
        // engraved lines of lettering on the face (box uv 0..1), the gold
        // paint in them mostly gone; rows: a short line, name, bin, dates
        vec2 q = vWUv;
        vec2 dq = fwidth(q);
        float rowsN = 5.0;
        float row = floor(q.y * rowsN);
        float fy = fract(q.y * rowsN);
        float rw = wHash12(vec2(row, vWear.w * 91.0));
        float lineLen = row > 3.5 ? 0.42 : (row < 0.5 ? 0.5 : 0.56 + 0.26 * rw);
        float u = (q.x - 0.5) / lineLen + 0.5;
        float gn = 9.0 + floor(rw * 6.0);
        float gx = u * gn;
        float gi = floor(gx);
        vec2 g = vec2(fract(gx), (fy - 0.22) / 0.56);
        float gh = wHash12(vec2(gi, row + vWear.w * 37.0));
        float on = step(0.0, u) * step(u, 1.0) * step(0.0, g.y) * step(g.y, 1.0) * step(gh, 0.86);
        // each glyph: two or three strokes picked by the hash
        float sw = 0.16;
        float v1 = step(abs(g.x - (0.25 + 0.5 * fract(gh * 5.1))), sw * 0.5);
        float v2 = step(abs(g.x - (0.25 + 0.5 * fract(gh * 9.7))), sw * 0.5) * step(0.4, fract(gh * 3.3));
        float h1 = step(abs(g.y - (0.15 + 0.7 * fract(gh * 7.9))), sw * 0.5) * step(abs(g.x - 0.5), 0.36);
        float letter = max(max(v1, v2), h1) * on;
        // too small to resolve: fade to a faint average tone
        float res = 1.0 - smoothstep(0.012, 0.03, max(dq.x, dq.y));
        letter = mix(on * 0.22, letter, res);
        vec3 ink = mix(vec3(0.58, 0.5, 0.33), vec3(0.42, 0.43, 0.42), smoothstep(0.3, 0.7, nB.g + age * 0.3));
        alb = mix(alb, ink, letter * 0.85);
        wRough = mix(wRough, 0.85, letter);
        wH -= letter * 0.0008;
      }
      // dust and lime run-off dull it with the years
      float dull = smoothstep(0.45, 0.85, nB.a * 0.7 + age * 0.4);
      alb = mix(alb, vec3(0.34, 0.33, 0.3), dull * 0.45);
      wRough = mix(wRough, 0.8, dull);
    } else {
      // ---- ceramic tiles: grout, chipped and missing tiles ------------------
      glossy = true;
      vec2 tsz = vec2(0.2);
      vec2 tp = uv / tsz;
      vec2 cell = floor(tp);
      vec2 f = fract(tp) * tsz;
      float dm = min(min(f.x, tsz.x - f.x), min(f.y, tsz.y - f.y));
      float det = 1.0 - smoothstep(0.006, 0.02, px);
      float grout = (1.0 - smoothstep(0.0022, 0.0042, dm)) * det;
      float th = wHash12(cell + so * 17.0);
      vec3 tc = alb * (0.93 + 0.1 * th);
      float gone = step(th, age * 0.18) * det;
      tc = mix(tc, vec3(0.47, 0.46, 0.43) * (0.8 + 0.3 * nC.r), gone);
      vec3 gc = mix(vec3(0.52, 0.51, 0.47), vec3(0.2, 0.23, 0.15), age * 0.75);
      alb = mix(tc, gc, grout * (1.0 - gone));
      alb = mix(alb, mix(tc, gc, 0.12), 1.0 - det);
      alb *= mix(vec3(1.0), vec3(0.84, 0.78, 0.63), smoothstep(0.48, 0.9, nB.a) * age);
      wRough = mix(0.26, 0.92, max(grout, gone));
      wRough = mix(wRough, 0.85, smoothstep(0.5, 0.9, nB.a) * age);
      wH -= grout * 0.0025 + gone * 0.007;
    }

    // ---- what time does to everything -----------------------------------
    float vert = 1.0 - abs(up);
    if (!earth) {
      // rain grime running down the faces: runs of a few centimetres to a
      // hand's width, gathered where water came off a ledge, fading out low
      float stk = texture2D(uNoise, vec2(uv.x * 0.42, uv.y * 0.035) + so.yx).g;
      stk += (texture2D(uNoise, vec2(uv.x * 1.3, uv.y * 0.09) + so).b - 0.5) * 0.35;
      float runs = smoothstep(0.42, 0.7, nA.r * 0.7 + texture2D(uNoise, vec2(uv.x * 0.11, 0.3) + so).a * 0.5);
      float streak = smoothstep(0.56, 0.82, stk) * runs * vert * age;
      alb *= 1.0 - 0.3 * streak;
      alb = mix(alb, alb * vec3(0.92, 0.94, 0.86), streak * 0.5);
      wRough = mix(wRough, 0.95, streak * (glossy ? 0.6 : 0.0));
    }
    // splash-back and rising damp at the foot
    float foot = 1.0 - smoothstep(0.0, 0.3 + 0.32 * nB.r, P.y);
    alb *= mix(1.0, 0.62, foot * (0.35 + 0.65 * age));
    alb *= mix(vec3(1.0), vec3(0.93, 0.96, 0.82), foot * age);
    // moss on the tops and in the damp low down
    float mn = nA.g * 0.55 + nC.g * 0.45;
    float mossTop = smoothstep(0.3, 0.75, up) * smoothstep(0.64 - age * 0.38, 0.74 - age * 0.38, mn);
    float mossLow = foot * smoothstep(0.58 - age * 0.24, 0.66 - age * 0.24, nB.a * 0.6 + nC.b * 0.4);
    float moss = max(mossTop, mossLow) * smoothstep(0.05, 0.35, age) * uMossAmt;
    if (earth) moss *= 0.6;
    vec3 mc = mix(vec3(0.16, 0.23, 0.085), vec3(0.4, 0.48, 0.16), nC.r) * (0.78 + 0.44 * texture2D(uNoise, uv * 8.1 + so).b);
    alb = mix(alb, mc, moss);
    wRough = mix(wRough, 1.0, moss);
    wH += moss * 0.004 * nC.g;
    // crustose lichen: colonies in a few places, each a cluster of rosettes
    // with ragged lobed edges (the cells are warped by noise so none is a
    // round dot), pale grey-green and now and then a yellow-orange one, with a
    // lighter growing rim and a darker, older centre
    if (!earth && age > 0.2 && fine > 0.0) {
      float colony = smoothstep(0.6, 0.74, nB.b * 0.65 + nA.r * 0.35 + age * 0.12) * min(1.0, uMossAmt * 3.0);
      if (colony > 0.0) {
        vec2 lq = uv * 6.0 + so * 21.0 + (texture2D(uNoise, uv * 0.8 + so).rg - 0.5) * 1.1;
        vec3 lv = wVoronoi(lq);
        float lobe = texture2D(uNoise, uv * 5.3 + lv.z).r - 0.5;
        float lr = 0.2 + 0.26 * fract(lv.z * 13.7) + lobe * 0.16;
        float body = 1.0 - smoothstep(lr - 0.05, lr + 0.01, lv.x);
        float lich = body * step(0.35, fract(lv.z * 7.31)) * colony * (1.0 - moss) * fine * (glossy ? 0.3 : 1.0);
        float rimL = smoothstep(lr - 0.1, lr - 0.02, lv.x);
        vec3 lc = fract(lv.z * 3.1) < 0.8 ? vec3(0.6, 0.63, 0.53) : vec3(0.68, 0.5, 0.2);
        lc *= (0.8 + 0.25 * nC.r) * mix(0.86, 1.1, rimL);
        alb = mix(alb, lc, lich * 0.6);
        wRough = mix(wRough, 0.98, lich);
        wH += lich * 0.0012;
      }
    }
    // cracks through plaster, stone and tiles
    if (age > 0.3 && !earth && (ty < 0.06 || (ty > 0.46 && ty < 0.62) || ty > 0.87)) {
      vec3 cv = wVoronoi(uv * 1.5 + so * 5.0 + (nC.rg - 0.5) * 0.3);
      float keep = step(0.7, texture2D(uNoise, uv * 0.21 + so).a + (age - 0.6) * 0.3);
      float cw = 0.0013 + px * 0.6;
      float crack = (1.0 - smoothstep(cw * 0.4, cw * 1.6, cv.y / 1.5)) * keep;
      alb *= 1.0 - crack * 0.72;
      wH -= crack * 0.006;
      wRough = mix(wRough, 1.0, crack);
    }
    wH *= 1.0 - smoothstep(0.01, 0.04, px);
    diffuseColor.rgb = alb;
  }
`;

const FRAG_ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
  roughnessFactor = wRough;
`;
const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
  normal = wBump(-vViewPosition, normal, wH, faceDirection);
`;

export function createWearMaterial(shared, { side = THREE.FrontSide, key = 'wear' } = {}) {
  const uniforms = { uNoise: shared.uNoise, uMossAmt: { value: 1 } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side });
  if (side === THREE.DoubleSide) mat.shadowSide = THREE.DoubleSide;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <worldpos_vertex>', VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL);
  };
  mat.customProgramCacheKey = () => `makam-${key}-v3`;
  mat.userData.wear = uniforms;
  return mat;
}

// ---- roof tiles (genteng) with missing tiles ------------------------------------------------
// The kampung genteng texture holds 6 x 8 tiles per repeat (odd rows offset by
// half a tile). Whole tiles are missing where the roof has given way: more of
// them in noisy patches, so holes cluster the way a rotten batten drops a
// row. Old tiles go black with soot-like lichen and grow moss in the laps.

const ROOF_VERT_PARS = /* glsl */ `
attribute vec4 aWear;
varying vec4 vWear;
varying vec3 vRoofPos;
`;
const ROOF_VERT = /* glsl */ `
#include <worldpos_vertex>
  vWear = aWear;
  vRoofPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const ROOF_HOLES = /* glsl */ `
  {
    vec2 tuv = vMapUv * vec2(6.0, 8.0);
    float row = floor(tuv.y);
    tuv.x += mod(row, 2.0) * 0.5;
    vec2 cell = floor(tuv);
    float h = rHash(cell + vWear.w * 37.0);
    float patchN = texture2D(uNoise, vRoofPos.xz * 0.21 + vWear.w).r;
    float holes = vWear.y * (0.35 + 1.3 * smoothstep(0.35, 0.75, patchN));
    if (h < holes) discard;
  }
`;
const ROOF_FRAG_PARS = /* glsl */ `
varying vec4 vWear;
varying vec3 vRoofPos;
uniform sampler2D uNoise;
float rHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;
const ROOF_COLOR = /* glsl */ `
#include <color_fragment>
${ROOF_HOLES}
  {
    float age = vWear.x;
    vec4 n1 = texture2D(uNoise, vRoofPos.xz * 0.17 + vWear.w);
    vec4 n2 = texture2D(uNoise, vRoofPos.xz * 0.9 + vWear.w * 3.0);
    // years of sun bleach the clay to a dusty brown-orange
    float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(1.18, 0.95, 0.76), (0.3 + 0.25 * n2.b) * age);
    // black crust of old genteng, in blotches
    float black = smoothstep(0.42, 0.7, n1.g * 0.6 + n2.r * 0.4) * age;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.32, 0.3, 0.28), black * 0.85);
    // moss in the laps between rows
    float lap = smoothstep(0.75, 0.98, fract(vMapUv.y * 8.0));
    float moss = smoothstep(0.55 - age * 0.3, 0.7 - age * 0.3, n1.b) * (0.4 + 0.6 * lap) * age;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.27, 0.1) * (0.8 + 0.4 * n2.g), moss * 0.85);
  }
`;

export function createRoofMaterial(shared, map) {
  const uniforms = { uNoise: shared.uNoise };
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide });
  material.shadowSide = THREE.DoubleSide;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ROOF_VERT_PARS}`)
      .replace('#include <worldpos_vertex>', ROOF_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROOF_FRAG_PARS}`)
      .replace('#include <color_fragment>', ROOF_COLOR);
  };
  material.customProgramCacheKey = () => 'makam-roof-v2';
  const depthMaterial = new THREE.MeshDepthMaterial({ map });
  depthMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${ROOF_VERT_PARS}`)
      .replace('#include <worldpos_vertex>', ROOF_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROOF_FRAG_PARS}`)
      .replace('#include <map_fragment>', ROOF_HOLES);
  };
  depthMaterial.customProgramCacheKey = () => 'makam-roof-depth-v1';
  return { material, depthMaterial };
}

// ---- builder: pieces merged per material, each with colour + wear -----------------------------

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const KEEP = ['position', 'normal', 'uv', 'color', 'aWear'];

export class WearParts {
  constructor() {
    this.lists = {};
    this.matrix = null;
  }

  // color: hex/Color, or (x, y, z, out) => out per vertex (after the transform)
  add(key, geo, color, wear) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (this.matrix) g.applyMatrix4(this.matrix);
    const pos = g.attributes.position;
    const n = pos.count;
    const col = new Float32Array(n * 3);
    const w = new Float32Array(n * 4);
    const fn = typeof color === 'function' ? color : null;
    if (!fn) _c.set(color);
    for (let i = 0; i < n; i++) {
      if (fn) fn(pos.getX(i), pos.getY(i), pos.getZ(i), _c);
      col[i * 3] = _c.r;
      col[i * 3 + 1] = _c.g;
      col[i * 3 + 2] = _c.b;
      w[i * 4] = wear[0];
      w[i * 4 + 1] = wear[1];
      w[i * 4 + 2] = wear[2];
      w[i * 4 + 3] = wear[3];
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aWear', new THREE.BufferAttribute(w, 4));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const name of Object.keys(g.attributes)) if (!KEEP.includes(name)) g.deleteAttribute(name);
    (this.lists[key] ||= []).push(g);
    return g;
  }

  // box centred at (x, y, z), turned by ry about its centre
  box(key, w, h, d, x, y, z, ry, color, wear, rx = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx || rz || ry) g.applyMatrix4(_m.makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
    g.translate(x, y, z);
    return this.add(key, g, color, wear);
  }

  // axis-aligned box from min / max corners (in the current frame)
  span(key, x0, x1, y0, y1, z0, z1, color, wear) {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return this.add(key, g, color, wear);
  }

  cyl(key, rTop, rBot, h, seg, x, y, z, color, wear, open = false) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
    g.translate(x, y, z);
    return this.add(key, g, color, wear);
  }

  // round bar between two points
  rod(key, a, b, r, color, wear, seg = 6) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) return null;
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    g.translate(a.x, a.y, a.z);
    return this.add(key, g, color, wear);
  }

  // convex planar polygon; uv = projections on uAxis / vAxis divided by scale
  poly(key, pts, color, wear, uAxis, vAxis, scale = 1) {
    const pos = [];
    const uv = [];
    const o = pts[0];
    const d = new THREE.Vector3();
    for (let i = 1; i < pts.length - 1; i++) {
      for (const p of [pts[0], pts[i], pts[i + 1]]) {
        pos.push(p.x, p.y, p.z);
        d.subVectors(p, o);
        uv.push(d.dot(uAxis) / scale, d.dot(vAxis) / scale);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return this.add(key, g, color, wear);
  }

  // run fn with an extra local transform (relative to the current one)
  frame(local, fn) {
    const prev = this.matrix;
    this.matrix = prev ? prev.clone().multiply(local) : local.clone();
    fn();
    this.matrix = prev;
  }

  build(materials, opts = {}) {
    const group = new THREE.Group();
    for (const [key, list] of Object.entries(this.lists)) {
      const mat = materials[key];
      if (!mat || !list.length) continue;
      const merged = mergeGeometries(list);
      for (const g of list) g.dispose();
      merged.computeBoundingSphere();
      const isPair = mat.material !== undefined;
      const mesh = new THREE.Mesh(merged, isPair ? mat.material : mat);
      if (isPair && mat.depthMaterial) mesh.customDepthMaterial = mat.depthMaterial;
      const o = opts[key] || {};
      mesh.castShadow = o.cast ?? true;
      mesh.receiveShadow = o.receive ?? true;
      mesh.name = o.name ?? `makam-${key}`;
      group.add(mesh);
    }
    this.lists = {};
    return group;
  }
}

// wear tuple helper: (type, age, reveal, seed)
export const wear = (type, age, reveal = 0, seed = Math.random()) => [age, reveal, type, seed];
