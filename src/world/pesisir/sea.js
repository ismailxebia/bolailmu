import * as THREE from 'three';
import { COAST_GLSL, COAST, bay } from './coast.js';

// The sea in front of the fishing village.
//
// Surface (vertex): the shoaling swell from coast.js (exact phase, heights
// that grow in the shallows and break) + a crossing swell + four short wind
// waves; the normal comes from finite differences of the same function.
//
// Colour (fragment), all analytic, no depth buffer needed (opaque):
//  * the view ray is refracted into the water (n = 1.33) and meets the
//    known sand bottom, so the sea floor shifts with parallax as the camera
//    moves; the sand there has rippled bars and animated caustics focused by
//    the waves above, absorbed along the path through the water (Beer–Lambert,
//    red first: the shallows go turquoise, the deep water teal-blue) and
//    clouded by sand stirred up in the surf;
//  * Fresnel (Schlick) between that and the planar reflection of the scene,
//    distorted by the ripples; the sun's own highlight and glitter come from
//    the lit material (GGX) plus sparkling micro-facets;
//  * light through the thin, steep front of a wave about to break
//    (subsurface glow, strongest against a low sun);
//  * foam: the breaking crest, the turbulent roller that follows it to the
//    beach, a lace of bubbles that thins out between waves (coverage
//    thresholded against a bubble pattern, so it tears apart instead of
//    fading), rings around the jetty piles and rocks; at night the breaking
//    water glows blue (bioluminescent plankton);
//  * haze towards the horizon matched to the sky.

const VERT_PARS = /* glsl */ `
${COAST_GLSL}
uniform mat4 uTexMatrix;
uniform vec4 uChop[4]; // dir xz, wavelength, amplitude
varying vec3 vSeaPos;
varying vec4 vReflUv;
varying vec4 vSwell; // theta, depth, breaking, gain
varying float vEta; // height of the swell above the still level
varying vec3 vSeaN;

float seaChop(vec2 p, float t, float shallow) {
  float h = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 c = uChop[i];
    float k = 6.2831853 / c.z;
    float w = sqrt(9.81 * k);
    h += c.w * sin(dot(c.xy, p) * k - w * t + float(i) * 1.7);
  }
  return h * shallow;
}
float seaH(vec2 p, out vec4 info) {
  float y = cSwell(p, info);
  return y + seaChop(p, uCoast.x, smoothstep(0.05, 0.8, info.y));
}
`;
// (beginnormal comes first in the vertex shader: the swell is evaluated there)
const VERT_NORMAL = /* glsl */ `
  float sY;
  vec3 objectNormal;
  {
    vec4 info;
    float y = seaH(position.xz, info);
    vec4 i2;
    float e = 0.12;
    float yx = seaH(position.xz + vec2(e, 0.0), i2);
    float yz = seaH(position.xz + vec2(0.0, e), i2);
    sY = y;
    vSeaN = normalize(vec3(-(yx - y) / e, 1.0, -(yz - y) / e));
    objectNormal = vSeaN;
    vSwell = info;
    vEta = y - uCoast.y;
  }
  #ifdef USE_TANGENT
    vec3 objectTangent = vec3(1.0, 0.0, 0.0);
  #endif
`;
const VERT = /* glsl */ `
  vec3 transformed = vec3(position.x, sY, position.z);
`;
const VERT_WORLD = /* glsl */ `
#include <worldpos_vertex>
  {
    vec4 wp4 = modelMatrix * vec4(transformed, 1.0);
    vSeaPos = wp4.xyz;
    vReflUv = uTexMatrix * wp4;
  }
`;

const FRAG_PARS = /* glsl */ `
${COAST_GLSL}
uniform sampler2D uNoise;
uniform sampler2D tReflect;
uniform float uReflOn;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uSunCol;     // sun (or moon) colour x intensity
uniform vec3 uSunDirW;    // towards the sun
uniform vec3 uGlintDir;   // towards whatever the sea glitters under (sun / moon)
uniform vec3 uHemi;       // sky light on the sea floor
uniform vec4 uPiles[12];  // xz, radius, - : jetty piles, rocks (foam rings)
uniform vec4 uPileBox;    // x0, z0, x1, z1 around all of them
uniform vec4 uSeaLook;    // reflection distortion, glitter, sss, bio
varying vec3 vSeaPos;
varying vec4 vReflUv;
varying vec4 vSwell;
varying float vEta;
varying vec3 vSeaN;

vec2 sHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
// cell distance pair: x = F1, y = F2 - F1 (thin bright webs where small)
vec2 sCells(vec2 p) {
  vec2 n = floor(p);
  vec2 fr = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = sHash22(n + g);
      vec2 r = g + o - fr;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return vec2(sqrt(d1), sqrt(d2) - sqrt(d1));
}
// animated caustics: two drifting cell webs multiplied, sharpened
float sCaustic(vec2 p, float t) {
  vec2 a = sCells(p * 1.25 + vec2(t * 0.11, t * 0.07));
  vec2 b = sCells(p * 1.6 * mat2(0.8, -0.6, 0.6, 0.8) - vec2(t * 0.09, -t * 0.12) + 3.7);
  float ca = 1.0 - smoothstep(0.0, 0.18, a.y);
  float cb = 1.0 - smoothstep(0.0, 0.2, b.y);
  return ca * 0.6 + cb * 0.6 + ca * cb * 1.4;
}
vec2 sSlope(vec2 uv) {
  const float e = 1.5 / 256.0;
  float hx = texture2D(uNoise, uv + vec2(e, 0.0)).r - texture2D(uNoise, uv - vec2(e, 0.0)).r;
  float hz = texture2D(uNoise, uv + vec2(0.0, e)).g - texture2D(uNoise, uv - vec2(0.0, e)).g;
  return vec2(hx, hz) / (2.0 * e);
}
`;

// ripples on top of the swell (normals), and everything that needs them later
const FRAG_NORMAL = /* glsl */ `
  vec3 sN;
  float sDist;
  {
    float t = uCoast.x;
    vec2 wp = vSeaPos.xz;
    sDist = distance(cameraPosition, vSeaPos);
    float detail = 1.0 - smoothstep(25.0, 160.0, sDist);
    vec2 sl = sSlope(wp * 0.11 + vec2(t * 0.012, t * 0.02)) * 0.11;
    sl += sSlope(mat2(0.8, -0.6, 0.6, 0.8) * wp * 0.29 - vec2(t * 0.03, -t * 0.018) + 0.37) * 0.29 * 0.6;
    vec2 uvC = wp * 0.9 + vec2(t * 0.13, -t * 0.09);
    sl += (vec2(texture2D(uNoise, uvC).b, texture2D(uNoise, uvC + 0.5).a) - 0.5) * 0.35 * detail;
    // calmer in the foam, livelier in the open water
    sl *= mix(0.05, 0.1, detail) * (0.6 + 0.4 * smoothstep(0.3, 2.0, vSwell.y));
    sN = normalize(vSeaN + vec3(-sl.x, 0.0, -sl.y));
    normal = normalize((viewMatrix * vec4(sN, 0.0)).xyz);
  }
`;

// body colour: refracted view of the sand bottom, absorbed; foam
const FRAG_COLOR = /* glsl */ `
  float sFoam = 0.0;
  float sBio = 0.0;
  float sRoller = 0.0;
  float sCrest = 0.0;
  {
    float t = uCoast.x;
    float lv = uCoast.y;
    vec3 V = normalize(cameraPosition - vSeaPos);
    vec3 I = -V;
    float depth = max(vSwell.y + vEta, 0.0);
    // refracted ray to the floor (n = 1.33), the floor is (almost) level
    vec3 Rr = refract(I, sN, 1.0 / 1.33);
    float down = max(-Rr.y, 0.12);
    vec2 bed = vSeaPos.xz + Rr.xz / down * depth;
    float bedH = cGround(bed);
    float path = (max(vSeaPos.y - bedH, 0.0)) / down + max(lv - bedH, 0.0);
    // sand bottom: wet sand with ripple bars and the odd dark weed patch
    vec4 nb = texture2D(uNoise, bed * 0.07);
    // pale coral sand: under a metre of water it goes turquoise
    vec3 sand = vec3(0.52, 0.5, 0.44) * (0.82 + 0.3 * nb.r);
    float bars = sin(dot(bed, vec2(0.12, 1.0)) * 7.5 + nb.g * 5.0);
    sand *= 0.92 + 0.1 * bars;
    sand = mix(sand, vec3(0.24, 0.3, 0.16), smoothstep(0.66, 0.8, nb.b) * smoothstep(0.6, 1.6, vSwell.y) * 0.8);
    // caustics: focused by the waves, strongest a metre or so down, washed
    // out in the foam
    float cAmp = smoothstep(0.03, 0.4, depth) * (1.0 - smoothstep(1.2, 3.5, depth)) * (1.0 - smoothstep(60.0, 120.0, sDist));
    float cz = cAmp > 0.001 ? sCaustic(bed * 0.85 + sN.xz * 1.5, t) : 0.0;
    float sunUp = clamp(uSunDirW.y * 3.0, 0.0, 1.0);
    // irradiance / pi, like three's own Lambert term
    vec3 lightBed = (uSunCol * sunUp * 0.8 * (1.0 + cz * cAmp * 1.8) + uHemi) * 0.3183;
    // stirred sand in the surf zone clouds the water
    float surf = smoothstep(0.15, 0.95, vSwell.z) * (1.0 - smoothstep(1.4, 2.4, vSwell.y));
    vec3 sigma = vec3(0.85, 0.22, 0.14) + vec3(0.3, 0.26, 0.2) * surf;
    vec3 Tr = exp(-sigma * path);
    vec3 scatter = mix(vec3(0.025, 0.17, 0.24), vec3(0.3, 0.38, 0.3), surf) * (uHemi + uSunCol * sunUp * 0.35) * 0.3183;
    vec3 body = sand * lightBed * Tr + scatter * (1.0 - Tr);
    // the material lights diffuseColor again; divide out roughly so the
    // analytic light above is what shows
    vec3 lightNow = (uSunCol * max(dot(sN, uSunDirW), 0.0) + uHemi) * 0.3183;
    diffuseColor.rgb = body / max(lightNow, vec3(0.05));

    // ---- foam -----------------------------------------------------------
    float theta = vSwell.x;
    float fr = fract(theta);
    float brk = vSwell.z;
    // breaking crest and the roller that follows it in
    float crest = smoothstep(0.84, 0.985, fr) * (1.0 - smoothstep(0.985, 1.0, fr));
    float roller = brk * (crest * 1.0 + exp(-fr * 6.5) * 0.95 + exp(-fr * 2.2) * 0.22);
    // a wave about to break whitens at its tip
    float tip = smoothstep(0.55, 0.95, vSwell.z + 0.35 * smoothstep(0.6, 1.0, fr)) * crest * vSwell.w;
    // thin bubbly lace drifting in the surf zone, and at the waterline
    float lace = surf * (0.12 + 0.14 * exp(-fr * 1.6)) + (1.0 - smoothstep(0.0, 0.1, depth)) * 0.45;
    // around piles and rocks (all within uPileBox)
    if (all(greaterThan(vSeaPos.xz, uPileBox.xy)) && all(lessThan(vSeaPos.xz, uPileBox.zw)))
    for (int i = 0; i < 12; i++) {
      vec4 pl = uPiles[i];
      if (pl.z <= 0.0) continue;
      float dr = length(vSeaPos.xz - pl.xy) - pl.z;
      lace = max(lace, exp(-max(dr, 0.0) / (0.25 + pl.z * 0.5)) * (0.55 + 0.45 * sin(theta * 6.2831853 + dr * 2.0)));
    }
    float amount = clamp(max(max(roller, tip), lace), 0.0, 1.0);
    // bubble pattern travelling with the water towards the beach
    // sea foam is a lace: strands of bubbles round holes of clear water, the
    // holes of all sizes and never round (the cells are warped), opening up as
    // the foam thins
    float aaF = clamp(sDist / 90.0, 0.0, 1.0);
    if (amount > 0.004) {
      vec2 fp = vSeaPos.xz * vec2(1.0, 0.7) - vec2(0.0, t * 0.55 * brk);
      vec2 q = fp + (texture2D(uNoise, fp * 0.045).rg - 0.5) * 1.6;
      float blot = texture2D(uNoise, q * 0.13).r;
      // rounded holes round the cell centres, the foam between them (far
      // away the cells are below a pixel: the mean is enough)
      float strands = 0.5;
      if (aaF < 0.95) {
        vec2 c1 = sCells(q * 1.9);
        vec2 c2 = sCells(q * 4.7 + 1.7);
        strands = mix(smoothstep(0.12, 0.62, c1.x) * 0.62 + smoothstep(0.1, 0.55, c2.x) * 0.38, 0.5, aaF);
      }
      float tex = strands * 0.55 + blot * 0.5;
      sFoam = smoothstep(1.0 - amount, 1.0 - amount + mix(0.1, 0.5, aaF), tex);
      sFoam = mix(sFoam, amount * 0.85, aaF * 0.6);
    }
    sRoller = roller;
    // plankton flash where the water is churned right now: the bore, not the
    // foam left lying about
    sBio = sFoam * brk * (exp(-fr * 3.5) + crest);
    sCrest = tip + crest * smoothstep(0.4, 0.9, brk);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.9), sFoam);
    roughnessFactor = mix(0.06, 0.85, sFoam);
  }
`;

const FRAG_OUT = /* glsl */ `
  {
    vec3 V = normalize(cameraPosition - vSeaPos);
    float cosT = clamp(dot(sN, V), 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    vec3 refl;
    if (uReflOn > 0.5) {
      vec2 ruv = vReflUv.xy / vReflUv.w + sN.xz * uSeaLook.x;
      refl = texture2D(tReflect, ruv).rgb;
      // a rippled sea shows the viewer facets tilted towards it, which mirror
      // higher (bluer) sky than the flat mirror direction would
      vec3 Rm = reflect(-V, sN);
      float tilt = clamp(1.0 - Rm.y * 3.0, 0.0, 1.0) * smoothstep(8.0, 40.0, sDist);
      refl = mix(refl, uSkyZenith * 0.95, 0.38 * tilt * (1.0 - sFoam));
    } else {
      vec3 R = reflect(-V, sN);
      refl = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.55, R.y)) * 0.92;
    }
    vec3 diff = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
    vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float rAmt = F * (1.0 - sFoam);
    outgoingLight = mix(diff, refl, rAmt) + spec * (1.0 - sFoam * 0.8);
    // glitter: tiny facets each tilted its own way flash at the light
    {
      vec2 g = vSeaPos.xz * 7.0 + vec2(uCoast.x * 0.7, 0.0);
      vec2 cell = floor(g);
      vec2 rnd = sHash22(cell + floor(uCoast.x * 3.0));
      vec3 fn = normalize(sN + vec3(rnd.x - 0.5, 0.0, rnd.y - 0.5) * 0.36);
      vec3 Rg = reflect(-V, fn);
      float gl = pow(max(dot(Rg, uGlintDir), 0.0), 900.0) * step(0.55, rnd.x);
      float fade = 1.0 - smoothstep(60.0, 260.0, sDist);
      outgoingLight += uSunCol * gl * uSeaLook.y * fade * (1.0 - sFoam);
    }
    // light through the thin front of a steep wave
    {
      vec3 Ls = normalize(vec3(uSunDirW.x, max(uSunDirW.y, 0.0) * 0.5, uSunDirW.z));
      float back = pow(clamp(dot(-V, Ls), 0.0, 1.0), 3.0);
      float thin = sCrest * (1.0 - sFoam) * clamp(vEta * 2.5, 0.0, 1.0);
      outgoingLight += vec3(0.18, 0.62, 0.55) * uSunCol * 0.22 * thin * (0.35 + back * 2.0) * uSeaLook.z;
    }
    // bioluminescence where the water breaks, at night
    if (uSeaLook.w > 0.01) {
      float flick = 0.6 + 0.4 * texture2D(uNoise, vSeaPos.xz * 0.35 + uCoast.x * vec2(0.05, 0.11)).r;
      outgoingLight += vec3(0.1, 0.62, 1.0) * clamp(sBio, 0.0, 1.0) * flick * 0.9 * uSeaLook.w;
    }
  }
  #include <opaque_fragment>
`;

// ---- mesh: dense along the beach, sparse towards the horizon ---------------------------------

function seaGeometry() {
  const xs = [];
  for (let x = -1300; x <= 1300 + 1e-6; ) {
    xs.push(x);
    const a = Math.abs(x);
    x += a < 70 ? 0.8 : a < 160 ? 2 : a < 400 ? 8 : 30;
  }
  const zs = [];
  // from just up the beach (hidden under the sand) out to the horizon
  for (let z = -27; z >= -1300; ) {
    zs.push(z);
    const a = -27 - z;
    z -= a < 30 ? 0.45 : a < 70 ? 1.0 : a < 180 ? 3 : Math.max(8, a * 0.07);
  }
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  let k = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      // follow the bay so the dense rows stay on the surf
      const x = xs[i];
      pos[k++] = x;
      pos[k++] = COAST.level;
      pos[k++] = zs[j] + (Math.abs(x) < 400 ? bay(x) : bay(Math.sign(x) * 400));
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
      // rows run towards -z: this order faces up
      idx[k++] = a; idx[k++] = b; idx[k++] = c;
      idx[k++] = b; idx[k++] = d; idx[k++] = c;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nx * nz * 3).fill(0).map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -400), 1600);
  return g;
}

// piles: [{x, z, r}] (foam rings); reflection from createPlanarReflection
export function createSea({ shared, sky, reflection, coast, piles = [] }) {
  const chop = [
    [0.3, 0.95, 3.1, 0.035],
    [-0.55, 0.83, 4.7, 0.045],
    [0.85, 0.52, 2.3, 0.02],
    [-0.2, 0.98, 6.5, 0.05],
  ].map(([x, z, l, a]) => {
    const n = Math.hypot(x, z);
    return new THREE.Vector4(x / n, z / n, l, a);
  });
  const pileBox = new THREE.Vector4(1e5, 1e5, -1e5, -1e5);
  for (const p of piles) {
    pileBox.x = Math.min(pileBox.x, p.x - p.r - 4);
    pileBox.y = Math.min(pileBox.y, p.z - p.r - 4);
    pileBox.z = Math.max(pileBox.z, p.x + p.r + 4);
    pileBox.w = Math.max(pileBox.w, p.z + p.r + 4);
  }
  const pileU = [];
  for (let i = 0; i < 12; i++) {
    const p = piles[i];
    pileU.push(p ? new THREE.Vector4(p.x, p.z, p.r, 0) : new THREE.Vector4(0, 0, 0, 0));
  }
  const uniforms = {
    uCoast: coast,
    uNoise: shared.uNoise,
    tReflect: { value: reflection ? reflection.texture : null },
    uTexMatrix: { value: reflection ? reflection.textureMatrix : new THREE.Matrix4() },
    uReflOn: { value: reflection ? 1 : 0 },
    uSkyHorizon: sky.uHorizon,
    uSkyZenith: sky.uZenith,
    uSunCol: { value: new THREE.Color() },
    uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
    uGlintDir: { value: new THREE.Vector3(0, 1, 0) },
    uHemi: { value: new THREE.Color() },
    uChop: { value: chop },
    uPiles: { value: pileU },
    uPileBox: { value: pileBox },
    uSeaLook: { value: new THREE.Vector4(0.22, 3.0, 1.0, 0) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <beginnormal_vertex>', VERT_NORMAL)
      .replace('#include <begin_vertex>', VERT)
      .replace('#include <worldpos_vertex>', VERT_WORLD);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <opaque_fragment>', FRAG_OUT);
    // colour needs the final normal: move it after the normal chunk
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `${FRAG_COLOR}\n#include <emissivemap_fragment>`);
  };
  mat.customProgramCacheKey = () => 'pesisir-sea-v1';
  const mesh = new THREE.Mesh(seaGeometry(), mat);
  mesh.name = 'sea';
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  if (reflection) reflection.attach(mesh);

  const glint = new THREE.Vector3();
  return {
    mesh,
    uniforms,
    // s: environment state; moonDir: where the moon is in the sky
    update(s, moonDir) {
      const night = THREE.MathUtils.smoothstep(s.night, 0.3, 0.9);
      uniforms.uSunCol.value.copy(s.sunColor).multiplyScalar(s.sunIntensity);
      uniforms.uSunDirW.value.copy(s.sunDir);
      glint.copy(s.sunDir).lerp(moonDir, night).normalize();
      uniforms.uGlintDir.value.copy(glint);
      uniforms.uHemi.value.copy(s.hemiSky).lerp(s.hemiGround, 0.25).multiplyScalar(s.hemiIntensity);
      uniforms.uSeaLook.value.set(0.22, 3.0 * (1 - night * 0.4), 1.0, night);
    },
    dispose() {
      mesh.geometry.dispose();
      mat.dispose();
    },
  };
}
