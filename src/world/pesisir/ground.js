import * as THREE from 'three';
import { GROUND_PARS } from '../../shaders/groundCommon.js';
import { pickUniforms, GROUND_UNIFORM_NAMES } from '../shared.js';
import { WEAR_GLSL } from '../makam/materials.js';
import { COAST_GLSL, groundHeight } from './coast.js';

// Ground of the fishing village: the shared grass on the pitch and the
// village, sand everywhere else, shaped by coast.js (dune, beach face,
// cusps, the sea floor under the water).
//
// The sand, per pixel:
//  * dry: warm cream with darker bands of heavy minerals, wind ripples
//    (asymmetric: long windward slope, steep lee; warped so they fork and
//    end like real ones), streamers of sand blowing over it in the gusts,
//    sparkling grains, ghost-crab burrows with their spoil of sand pellets,
//    shells, and the strandline of the last high tide (seaweed, twigs,
//    husk fibre, shells);
//  * the swash, from coast.js in step with the waves offshore: the sheet of
//    water running up (a foam edge on the way up, a lace of bubbles left as
//    it drains), sand that stays mirror-wet for a few seconds after (it
//    reflects the scene through the same planar reflection as the sea) and
//    then dries to matte damp; everything below the high-tide line is
//    darker; at night the running edge glows blue.
// Material: MeshStandard (roughness per pixel) so the wet sand gets the
// sun's real highlight and shadows.

const SAND_GLSL = /* glsl */ `
uniform sampler2D uCoastMap; // R sand, G path, B village debris, A damp shade
uniform sampler2D uDetail;
uniform sampler2D tReflect;
uniform float uReflOn;
uniform vec3 uSunCol;
uniform vec3 uSunDirW;
uniform vec4 uWindG; // wind dir xz, gust 0..1, -
vec4 sHash4(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
// scattered small things in cells of s metres: returns coverage, cell rand in r
float sScatter(vec2 p, float s, float dens, float seed, float rad, out vec4 r, out vec2 d) {
  vec2 g = p / s;
  vec2 c = floor(g);
  vec2 fr = g - c;
  float best = 0.0;
  r = vec4(0.0);
  d = vec2(9.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec4 h = sHash4(c + o + seed);
      if (h.w > dens) continue;
      vec2 dd = (o + 0.2 + 0.6 * h.xy - fr) * s;
      if (dot(dd, dd) < dot(d, d)) { d = dd; r = h; }
    }
  }
  return length(d) < rad * 3.0 ? 1.0 : 0.0;
}
`;

const VERT_PARS = /* glsl */ `
uniform mat4 uTexMatrix;
varying vec3 vGroundPos;
varying vec4 vReflUv;
`;
const VERT = /* glsl */ `
#include <worldpos_vertex>
  {
    vec4 wp4 = modelMatrix * vec4(transformed, 1.0);
    vGroundPos = wp4.xyz;
    vReflUv = uTexMatrix * wp4;
  }
`;

const FRAG_COLOR = /* glsl */ `
  float gH = 0.0;
  float gGloss = 0.0;   // 0 matte .. 1 mirror-wet
  float gFilm = 0.0;    // water running over the sand
  float gRough = 1.0;
  float gBio = 0.0;
  {
    vec2 p = vGroundPos.xz;
    float y = vGroundPos.y;
    #ifdef QUAKE_PATCH
      // The crack depth is local relief. Do not interpret it as a tidal pool.
      y = cGround(p);
    #endif
    float t = uCoast.x;
    float lv = uCoast.y;
    float u = p.y - cBay(p.x);
    float aa = max(length(fwidth(p)), 1e-4);
    float fine = 1.0 - smoothstep(0.012, 0.035, aa);
    vec4 cm = texture(uCoastMap, (p - uParkRect.xy) * uParkRect.zw);
    vec4 n1 = texture(uNoise, p * 0.045);
    vec4 n2 = texture(uNoise, p * 0.31 + 0.3);
    vec4 n3 = texture(uNoise, p * 1.7 + 0.6);

    float beach = 1.0 - smoothstep(C_DUNE1 - 2.0, C_DUNE1 + 0.6, u);
    float sandy = clamp(max(cm.r, beach), 0.0, 1.0);
    #ifdef QUAKE_PATCH
      quakeSand = sandy;
    #endif

    // ---- grass (pitch, village) -------------------------------------------
    float wear = 0.0;
    vec4 pm = vec4(0.0);
    vec3 grassC = vec3(0.0);
    float det = 0.5;
    if (sandy < 0.998) {
      grassC = grassAlbedo(p, wear, pm);
      det = texture(uDetail, p * 0.43).r * 0.6 + texture(uDetail, vec2(p.y, -p.x) * 0.29 + 0.5).r * 0.4;
      grassC *= mix(0.72, 1.12, det);
    }

    // ---- sand (only where there is any) -------------------------------------
    float dryness = 1.0;
    float wet = 0.0;
    vec3 sand = vec3(0.0);
    if (sandy > 0.002) {
    sand = vec3(0.65, 0.55, 0.39);
    sand *= 0.9 + 0.16 * n1.r + 0.08 * n2.g;
    sand = mix(sand, vec3(0.71, 0.64, 0.51), smoothstep(0.55, 0.85, n1.b) * 0.5);
    // heavy-mineral laminae: dark bands along the shore, mostly low down
    float lam = texture(uNoise, vec2(p.x * 0.012 + n2.r * 0.03, u * 0.42)).g;
    float lamBand = smoothstep(0.6, 0.78, lam) * smoothstep(0.1, -0.9, y);
    sand = mix(sand, vec3(0.42, 0.38, 0.36), lamBand * 0.45);

    // ---- the sea's edge: high-tide damp, swash, drying ----------------------
    float e = y - lv;
    vec4 sw = vec4(0.0);
    float edge = 9.0;
    // the highest wave of a group runs up ~0.9 m above the still water
    if (e < 0.95) {
      sw = cSwash(p, e, edge);
      // below the strandline the sand never quite dries between tides
      float hw = (-1.0 + 0.22) - lv + C_RUNUP * 1.05;
      float damp = smoothstep(hw + 0.05, hw - 0.12, e) * 0.55;
      damp = max(damp, sw.w * 0.9);
      dryness = 1.0 - damp;
      gGloss = max(sw.z * 0.85, damp * 0.08);
      gFilm = sw.x;
    }
    // wind ripples on dry sand
    vec2 wd = normalize(uWindG.xy + vec2(1e-4, 0.0));
    float rip = 0.0;
    if (fine > 0.0) {
      float r = dot(p, wd) / 0.105 + n2.b * 3.2 + n3.r * 0.7 + n1.g * 9.0;
      float fr = fract(r);
      rip = fr < 0.78 ? fr / 0.78 : (1.0 - fr) / 0.22;
      float amp = fine * dryness * smoothstep(0.25, 0.55, n2.a + 0.15) * (1.0 - cm.g * 0.85);
      gH += (rip - 0.5) * 0.0045 * amp;
      sand *= 1.0 + (rip - 0.5) * 0.1 * amp;
    }
    // sand blowing over the dry beach in the gusts
    {
      vec2 wp = vec2(dot(p, vec2(-wd.y, wd.x)), dot(p, wd));
      float st = texture(uNoise, vec2(wp.x * 0.55, wp.y * 0.05 - t * 0.55)).r * 0.6 + texture(uNoise, vec2(wp.x * 1.3, wp.y * 0.11 - t * 1.1)).g * 0.4;
      float streamer = smoothstep(0.6, 0.78, st) * uWindG.z * dryness * smoothstep(-0.4, 0.05, y);
      sand *= 1.0 + 0.09 * streamer;
    }
    // paths: trampled, pocked with footprints
    if (cm.g > 0.02) {
      vec4 fr4;
      vec2 fd;
      sScatter(p, 0.32, 0.8, 5.1, 0.08, fr4, fd);
      float pit = (1.0 - smoothstep(0.05, 0.1, length(fd * vec2(1.0, 0.65)))) * fine;
      sand *= 1.0 - cm.g * (0.08 + 0.12 * pit);
      gH -= cm.g * pit * 0.006;
    }
    // ghost-crab burrows with their pellets, on the dry upper beach
    float crabZone = smoothstep(-0.55, -0.35, y) * (1.0 - smoothstep(0.02, 0.12, y)) * beach * (1.0 - cm.g);
    if (crabZone > 0.01 && aa < 0.03) {
      vec4 hr;
      vec2 hd;
      sScatter(p, 1.9, 0.32 * crabZone, 11.3, 0.1, hr, hd);
      float hl = length(hd);
      float hole = 1.0 - smoothstep(0.014, 0.022, hl);
      // pellets on the side the crab digs out to
      vec2 pg = hd * 70.0;
      float pel = step(0.72, sHash4(floor(pg)).x) * (1.0 - smoothstep(0.25, 0.45, length(fract(pg) - 0.5)));
      float ring = smoothstep(0.03, 0.045, hl) * (1.0 - smoothstep(0.08, 0.16, hl)) * step(0.0, dot(hd, vec2(cos(hr.z * 6.28), sin(hr.z * 6.28))) + 0.04);
      sand = mix(sand, vec3(0.2, 0.17, 0.13), hole);
      sand *= 1.0 - ring * pel * 0.22 * fine;
      gH += ring * pel * 0.003 - hole * 0.012;
    }
    // shells: more along the strandline and on the lower beach
    float hwLine = (-1.0 + 0.22) + C_RUNUP * 1.1;
    float sq = (y - hwLine - (n2.r - 0.5) * 0.06) / 0.035;
    float strand = exp(-sq * sq) * beach * smoothstep(0.35, 0.55, n1.a + 0.2);
    float shellD = (0.05 + 0.35 * strand + 0.08 * (1.0 - dryness)) * beach;
    if (shellD > 0.02 && aa < 0.02) {
      vec4 sr;
      vec2 sd;
      sScatter(p, 0.22, shellD, 23.7, 0.02, sr, sd);
      float ang = sr.z * 6.2831;
      vec2 q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * sd;
      float L = 0.012 + 0.014 * sr.x;
      float sh = 1.0 - smoothstep(0.8, 1.05, length(q / vec2(L, L * (0.55 + 0.3 * sr.y))));
      float ribs = 0.85 + 0.15 * sin(atan(q.y, q.x + L) * 18.0);
      vec3 sc = sr.y < 0.5 ? vec3(0.95, 0.93, 0.88) : sr.y < 0.75 ? vec3(0.93, 0.78, 0.72) : vec3(0.62, 0.55, 0.5);
      sand = mix(sand, sc * ribs, sh * fine);
      gH += sh * 0.0025 * fine;
    }
    // the strandline itself: dark weed strands, twigs, husk fibre
    if (strand > 0.02) {
      float wv = texture(uNoise, vec2(p.x * 0.35, u * 2.6) + n3.rg * 0.08).b;
      float weed = smoothstep(0.56, 0.62, wv) * strand;
      float twig = smoothstep(0.7, 0.72, texture(uNoise, vec2(p.x * 0.9 + u * 0.4, u * 3.1)).r) * strand;
      sand = mix(sand, vec3(0.2, 0.15, 0.09) * (0.8 + 0.4 * n3.g), weed * 0.85);
      sand = mix(sand, vec3(0.5, 0.38, 0.24), twig * 0.7);
      gH += (weed + twig) * 0.002;
    }
    // under the stilt houses: shade-loving damp and village debris
    sand *= 1.0 - cm.a * 0.22;
    sand = mix(sand, sand * vec3(0.8, 0.76, 0.7), cm.b * 0.5);

    // wet sand: darker, cooler, the ripples smoothed out
    wet = 1.0 - dryness;
    sand = mix(sand, sand * vec3(0.56, 0.55, 0.53), wet);
    sand = mix(sand, sand * vec3(0.92, 0.95, 1.0), gGloss * 0.5);
    gH *= 1.0 - wet * 0.8;
    // water running over it
    if (gFilm > 0.0) {
      sand = mix(sand, sand * vec3(0.78, 0.9, 0.92) + vec3(0.0, 0.02, 0.025), gFilm);
      // the running edge: foam on the way up, bubbles left behind
      vec2 fp = p * vec2(1.0, 1.4) + vec2(t * 0.02, 0.0);
      vec4 fr4;
      vec2 fd;
      sScatter(fp, 0.07, 0.75, 31.1, 0.02, fr4, fd);
      float bub = 1.0 - smoothstep(0.008, 0.02, length(fd));
      float lace = smoothstep(0.35, 0.75, texture(uNoise, fp * 0.6).r * 0.6 + bub * 0.6);
      float foam = clamp(sw.y * (0.55 + 0.6 * lace), 0.0, 1.0);
      sand = mix(sand, vec3(0.92, 0.93, 0.91), foam);
      gFilm *= 1.0 - foam;
      gBio = foam * sw.y;
      gGloss = max(gGloss, gFilm);
    }

    }
    vec3 alb = mix(grassC, sand, sandy);
    // shared ground marks: trampling, player shade, lines
    vec4 tr = trailSample(p);
    alb *= 1.0 + 0.3 * tr.b;
    alb *= actorShade(p);
    float ld = fieldLineDist(p);
    float laa = fwidth(ld) * 1.2 + 0.012;
    float lmk = 1.0 - smoothstep(-laa, laa, ld);
    lmk *= clamp(uField.z * 3.6 / (laa * 2.0), 0.0, 1.0);
    lmk *= 0.75 + 0.25 * smoothstep(0.3, 0.7, texture(uNoise, p * 0.9).g);
    lmk *= 1.0 - wear * 0.4;
    lmk *= lineFade(p);
    alb = mix(alb, uLineColor * (0.92 + 0.08 * det), lmk * 0.9);
    alb *= mix(vec3(1.0), vec3(0.36, 0.54, 0.71), tr.a);
    /*SCORCH*/
    gRough = mix(1.0, mix(0.55, 0.06, gGloss), sandy * max(gGloss, wet * 0.6));
    gH *= 1.0 - smoothstep(0.012, 0.04, aa);
    diffuseColor.rgb = alb;
  }
`;

const FRAG_OUT = /* glsl */ `
  {
    vec3 V = normalize(cameraPosition - vGroundPos);
    vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float cosT = clamp(dot(nW, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    if (gGloss > 0.01) {
      vec3 refl;
      if (uReflOn > 0.5) {
        // the film is never flat: the sand under it breaks the image up
        vec2 jit = (texture2D(uNoise, vGroundPos.xz * 0.9).rg - 0.5) * 0.014 * (1.0 - gFilm * 0.5);
        vec2 ruv = vReflUv.xy / vReflUv.w + nW.xz * 0.03 + jit;
        refl = texture2D(tReflect, ruv).rgb;
      } else {
        refl = vec3(0.6, 0.7, 0.8);
      }
      // a film of water reflects like the sea; drained sand only at grazing angles
      float rAmt = gGloss * mix(F * 0.55, 0.05 + F * 0.72, gFilm);
      outgoingLight = mix(outgoingLight, refl, clamp(rAmt, 0.0, 1.0));
    }
    // sparkling grains on dry sand
    {
      vec2 g = vGroundPos.xz * 55.0;
      vec2 cell = floor(g);
      vec4 h = sHash4(cell);
      vec3 fn = normalize(nW + vec3(h.x - 0.5, 0.0, h.y - 0.5) * 1.6);
      float sp = pow(max(dot(reflect(-V, fn), uSunDirW), 0.0), 60.0) * step(0.93, h.z) * (1.0 - smoothstep(0.004, 0.012, length(fwidth(vGroundPos.xz))));
      outgoingLight += uSunCol * sp * 0.05 * (1.0 - gGloss);
    }
    if (uCoast.w > 0.01) outgoingLight += vec3(0.1, 0.62, 1.0) * gBio * 0.7 * uCoast.w;
  }
  #include <opaque_fragment>
`;

// ---- mesh -------------------------------------------------------------------------------------

function groundGeometry() {
  const xs = [];
  for (let x = -350; x <= 350 + 1e-6; ) {
    xs.push(x);
    const a = Math.abs(x);
    x += a < 90 ? 0.6 : a < 200 ? 2 : 6;
  }
  const zs = [];
  for (let z = -72; z <= 350 + 1e-6; ) {
    zs.push(z);
    z += z < -48 ? 1.2 : z < -13 ? 0.35 : z < 40 ? 2 : 8;
  }
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  let k = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      pos[k++] = xs[i];
      pos[k++] = groundHeight(xs[i], zs[j]);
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

export function createCoastGround({ shared, detailTex, coastMap, coast, reflection }) {
  const scorch = GROUND_PARS.includes('scorchTurf') ? 'alb = mix(scorchTurf(alb, p, 0.0, tr.a), alb, sandy);' : '';
  const uniforms = {
    ...pickUniforms(shared, GROUND_UNIFORM_NAMES),
    uCoast: coast,
    uDetail: { value: detailTex },
    uCoastMap: { value: coastMap },
    tReflect: { value: reflection ? reflection.texture : null },
    uTexMatrix: { value: reflection ? reflection.textureMatrix : new THREE.Matrix4() },
    uReflOn: { value: reflection ? 1 : 0 },
    uSunCol: { value: new THREE.Color() },
    uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
    uWindG: { value: new THREE.Vector4(0.8, -0.6, 0.5, 0) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const elevation = shader.defines?.QUAKE_PATCH ? `${COAST_GLSL}
      #define QUAKE_HEIGHT(p) cGround(p)
    ` : '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}${elevation}`)
      .replace('#include <worldpos_vertex>', VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGroundPos;
varying vec4 vReflUv;
#define GSAMPLE(t, uv) texture(t, uv)
${GROUND_PARS}
${WEAR_GLSL}
${COAST_GLSL}
${SAND_GLSL}`
      )
      .replace('#include <color_fragment>', FRAG_COLOR.replace('/*SCORCH*/', scorch))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = wBump(-vViewPosition, normal, gH, faceDirection);')
      .replace('#include <opaque_fragment>', FRAG_OUT);
  };
  mat.customProgramCacheKey = () => 'pesisir-ground-v1' + (scorch ? '-s' : '');
  const mesh = new THREE.Mesh(groundGeometry(), mat);
  mesh.receiveShadow = true;
  mesh.name = 'ground';
  mesh.userData.excludeFromReflection = !!reflection;
  // Wet sand reads the sea mirror. Exclude it while rendering that same target.
  reflection?.attach(mesh);
  return {
    mesh,
    uniforms,
    update(s) {
      uniforms.uSunCol.value.copy(s.sunColor).multiplyScalar(s.sunIntensity);
      uniforms.uSunDirW.value.copy(s.sunDir);
      const w = shared.uWind.value;
      uniforms.uWindG.value.set(w.x, w.y, 0.35 + 0.65 * Math.max(0, Math.sin(shared.uTime.value * 0.23) * Math.sin(shared.uTime.value * 0.071 + 1)), 0);
    },
    dispose() {
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}
