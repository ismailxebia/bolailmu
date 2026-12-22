import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { mulberry32 } from '../../core/random.js';

// Volumetric mountain fog for the tea estate, done as a post pass right after
// the scene render (before the anime pass, which then sees fogged colours and
// fades its lines with the fog).
//
//  1. March (low resolution, ~0.35 MPix): along every pixel's view ray, from
//     the camera to the scene depth, through three media:
//      * the valley's sea of cloud: dense, with a rolling, billowy top that
//        rises and sinks over the minutes and creeps up the slopes;
//      * ground mist hugging the terrain (a baked height texture), thicker
//        down the slopes, torn into wisps by tileable 3D noise drifting with
//        the wind and slowly rising;
//      * thin aerial haze, denser low down;
//     and the "fog bank" event that rolls in over the pitch from one side.
//     Each sample is lit by the sun (dual-lobe Henyey-Greenstein: a bright
//     glow looking into the sun, a softer back lobe), shadowed by the real
//     shadow map (VSM), so trees and players cut light shafts into the fog,
//     self-shadowed by the fog above it (bright tops, blue-grey depths), plus
//     sky and ground ambient and, at night, the lamps (the lamp light map).
//     Integration is energy-conserving per step; samples are spaced
//     quadratically (fine near the camera) with interleaved-gradient jitter.
//     Beyond the march range the haze and the cloud sea are integrated
//     analytically, so far hills and the volcano rise out of a flat sea.
//  2. Composite (full resolution): joint-bilateral upsampling against the
//     full-resolution depth (falling back to the nearest-depth sample at
//     silhouettes), colour = scene * transmittance + in-scattered light. The
//     alpha tags pass through and the depth is copied (gl_FragDepth) so the
//     anime pass behind it still has its depth.

// ---- tileable 3D noise -------------------------------------------------------------------------
// R: value-noise fBm; G: inverted Worley (billows)
export function createNoise3D(size = 64, seed = 7) {
  const rand = mulberry32(seed);
  const N = size;
  const fbm = new Float32Array(N * N * N);
  const fade = (t) => t * t * (3 - 2 * t);
  for (const [cells, amp] of [[4, 0.55], [8, 0.28], [16, 0.17]]) {
    const lat = new Float32Array(cells * cells * cells);
    for (let i = 0; i < lat.length; i++) lat[i] = rand();
    const L = (x, y, z) => lat[((z % cells) * cells + (y % cells)) * cells + (x % cells)];
    for (let z = 0; z < N; z++) {
      const w = (z / N) * cells;
      const z0 = Math.floor(w);
      const fz = fade(w - z0);
      for (let y = 0; y < N; y++) {
        const v = (y / N) * cells;
        const y0 = Math.floor(v);
        const fy = fade(v - y0);
        for (let x = 0; x < N; x++) {
          const u = (x / N) * cells;
          const x0 = Math.floor(u);
          const fx = fade(u - x0);
          const a = L(x0, y0, z0) + (L(x0 + 1, y0, z0) - L(x0, y0, z0)) * fx;
          const b = L(x0, y0 + 1, z0) + (L(x0 + 1, y0 + 1, z0) - L(x0, y0 + 1, z0)) * fx;
          const c = L(x0, y0, z0 + 1) + (L(x0 + 1, y0, z0 + 1) - L(x0, y0, z0 + 1)) * fx;
          const d = L(x0, y0 + 1, z0 + 1) + (L(x0 + 1, y0 + 1, z0 + 1) - L(x0, y0 + 1, z0 + 1)) * fx;
          const ab = a + (b - a) * fy;
          const cd = c + (d - c) * fy;
          fbm[(z * N + y) * N + x] += (ab + (cd - ab) * fz) * amp;
        }
      }
    }
  }
  const worley = new Float32Array(N * N * N);
  for (const [cells, amp] of [[4, 0.62], [9, 0.38]]) {
    const pts = new Float32Array(cells * cells * cells * 3);
    for (let i = 0; i < pts.length; i++) pts[i] = rand();
    const cs = N / cells;
    const maxD = 0.9;
    for (let z = 0; z < N; z++) {
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const gx = (x + 0.5) / cs;
          const gy = (y + 0.5) / cs;
          const gz = (z + 0.5) / cs;
          const cx = Math.floor(gx);
          const cy = Math.floor(gy);
          const cz = Math.floor(gz);
          let best = 9;
          for (let k = -1; k <= 1; k++) {
            for (let j = -1; j <= 1; j++) {
              for (let i = -1; i <= 1; i++) {
                const ix = cx + i;
                const iy = cy + j;
                const iz = cz + k;
                const w = ((((iz % cells) + cells) % cells) * cells + (((iy % cells) + cells) % cells)) * cells + (((ix % cells) + cells) % cells);
                const dx = ix + pts[w * 3] - gx;
                const dy = iy + pts[w * 3 + 1] - gy;
                const dz = iz + pts[w * 3 + 2] - gz;
                const dd = dx * dx + dy * dy + dz * dz;
                if (dd < best) best = dd;
              }
            }
          }
          worley[(z * N + y) * N + x] += (1 - Math.min(1, Math.sqrt(best) / maxD)) * amp;
        }
      }
    }
  }
  const data = new Uint8Array(N * N * N * 2);
  for (let i = 0; i < N * N * N; i++) {
    data[i * 2] = Math.max(0, Math.min(255, Math.round(fbm[i] * 255)));
    data[i * 2 + 1] = Math.max(0, Math.min(255, Math.round(worley[i] * 255)));
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

// ---- shaders ------------------------------------------------------------------------------------
const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MARCH = /* glsl */ `
precision highp sampler3D;
uniform sampler2D tDepth;
uniform sampler3D tNoise3;
uniform sampler2D tHeight;
uniform sampler2D tShadow;
uniform sampler2D tLamp;
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec4 uHeightRect;
uniform vec4 uLampRect;
uniform mat4 uShadowMat;
uniform float uShadowOn;
uniform float uShadowBias;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyCol;
uniform vec3 uGroundCol;
uniform vec3 uLampCol;
uniform float uLamps;
uniform vec4 uValley;  // top, density, soft depth of the top, roll amplitude
uniform vec4 uMist;    // density at the ground, scale height, patchiness, pooling
uniform vec4 uAir;     // density, scale height, base height, -
uniform vec4 uEvent;   // cover 0..1, layer top above the ground, front position, density
uniform vec4 uEvent2;  // direction the bank comes from (xz), -, -
uniform vec4 uPhase;   // g forward, g back, back-lobe weight, multiple scattering
uniform float uTime;
uniform vec2 uWind;
uniform float uMaxDist;
varying vec2 vUv;

float hgN(float g, float c) {
  float d = 1.0 + g * g - 2.0 * g * c;
  return (1.0 - g * g) / (d * sqrt(d));
}
float phase(float c) {
  return mix(hgN(uPhase.x, c), hgN(uPhase.y, c), uPhase.z);
}

float sunVis(vec3 p) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMat * vec4(p, 1.0);
  vec3 s = sc.xyz / sc.w;
  vec2 e = min(s.xy, 1.0 - s.xy);
  if (min(e.x, e.y) <= 0.0 || s.z > 1.0) return 1.0;
  vec2 m = texture2D(tShadow, s.xy).rg;
  float z = s.z + uShadowBias;
  float vis = 1.0;
  if (z > m.x) {
    float v = max(m.y * m.y, 1e-7);
    float d = z - m.x;
    vis = clamp((v / (v + d * d) - 0.3) / 0.65, 0.0, 1.0);
  }
  // no hard edge where the shadow map ends
  return mix(1.0, vis, smoothstep(0.0, 0.08, min(e.x, e.y)));
}

// mean of exp(-(y - base) / H) along a straight piece from height y0 to y1
float meanExp(float y0, float y1, float base, float H) {
  float a = clamp(-(y0 - base) / H, -30.0, 3.0);
  float b = clamp(-(y1 - base) / H, -30.0, 3.0);
  float d = b - a;
  return abs(d) > 1e-3 ? (exp(b) - exp(a)) / d : exp(a);
}

struct Medium { float sea; float mist; float mistK; float air; float bank; float top; };

Medium medium(vec3 p, out float hG) {
  Medium m;
  hG = texture2D(tHeight, (p.xz - uHeightRect.xy) * uHeightRect.zw).r;
  float ah = p.y - hG;
  // billows drift with the wind and rise slowly up the slopes
  vec3 q = p * vec3(0.021, 0.034, 0.021) + vec3(uWind.x * uTime * 0.0045, -uTime * 0.0032, uWind.y * uTime * 0.0045);
  vec2 n1 = texture(tNoise3, q).rg;
  vec2 n2 = texture(tNoise3, q * 2.9 + vec3(0.31, 0.17, 0.53)).rg;
  float bill = n1.g * 0.62 + n2.g * 0.38;
  float wisp = n1.r * 0.65 + n2.r * 0.35;
  // the sea's top rolls: a slow swell running up the valley plus the billows
  float far = 1.0 - smoothstep(260.0, 420.0, length(p.xz));
  float roll = (sin(p.x * 0.031 + p.z * 0.017 - uTime * 0.11) * 0.55 + (bill - 0.45) * 1.6) * uValley.w * far;
  m.top = uValley.x + roll;
  // near the top: smaller puffs heaped on the swell, so it reads as cloud
  if (abs(m.top - p.y) < 9.0) {
    float puff = texture(tNoise3, q * 7.3 + vec3(0.71, 0.23, 0.41)).g;
    m.top += (puff - 0.5) * 2.6 * far;
  }
  float inSea = smoothstep(0.0, uValley.z, m.top - p.y);
  m.sea = uValley.y * inSea * mix(0.3, 1.25, smoothstep(0.2, 0.75, bill));
  // near the ground: wisps a few metres across, drifting faster than the big
  // shapes and curled by them (the coarse noise warps where they are read)
  bool bankOn = uEvent.x > 0.001 && ah < uEvent.y + 3.0;
  float det = 0.5;
  float fib = 0.5;
  if (bankOn || ah < uMist.y * 2.5) {
    vec3 qd = p * vec3(0.13, 0.2, 0.13) + vec3(n1.r - 0.5, 0.0, n2.g - 0.5) * 1.1
            + vec3(uWind.x, 0.12, uWind.y) * uTime * 0.035;
    vec2 d1 = texture(tNoise3, qd).rg;
    det = d1.g;
    fib = d1.r;
    if (bankOn) fib = fib * 0.5 + texture(tNoise3, qd * 2.7 + vec3(0.37, 0.61, 0.13)).r * 0.5;
  }
  // ground mist: patchy, pooling down the slopes towards the valley, combed
  // into drifting wisps
  float pool = 1.0 + uMist.w * smoothstep(-1.0, -11.0, hG);
  float patchy = mix(1.0 - uMist.z, 1.0 + uMist.z, smoothstep(0.32, 0.68, wisp));
  patchy *= mix(0.55, 1.45, smoothstep(0.3, 0.72, det * 0.55 + fib * 0.45));
  m.mistK = uMist.x * pool * patchy;
  m.mist = m.mistK * exp(-max(ah, 0.0) / uMist.y);
  m.air = uAir.x * exp(-clamp((p.y - uAir.z) / uAir.y, -3.0, 30.0));
  // the fog bank: rolls in from one side, thick on the ground and thinning
  // upwards, its top eaten into billows and torn wisps
  m.bank = 0.0;
  if (bankOn) {
    float ahead = dot(p.xz, uEvent2.xy) - uEvent.z;
    float cover = smoothstep(-16.0, 10.0, ahead + (bill - 0.5) * 14.0 + (det - 0.5) * 6.0) * uEvent.x;
    float h01 = clamp(max(ah, 0.0) / uEvent.y, 0.0, 1.4);
    float shape = bill * 0.35 + det * 0.4 + fib * 0.25;
    // erosion: low down nearly everything is fog, higher up only the dense cores
    float dens = smoothstep(h01 * 0.62 - 0.08, h01 * 0.62 + 0.22, shape) * mix(0.45, 1.3, smoothstep(0.28, 0.74, shape));
    m.bank = uEvent.w * cover * dens * exp(-h01 * 0.9) * 1.6;
  }
  return m;
}

// the sea's top for a light sample (one tap, the big swell only)
float seaTopAt(vec3 p) {
  vec3 q = p * vec3(0.021, 0.034, 0.021) + vec3(uWind.x * uTime * 0.0045, -uTime * 0.0032, uWind.y * uTime * 0.0045);
  float bill = texture(tNoise3, q).g;
  float far = 1.0 - smoothstep(260.0, 420.0, length(p.xz));
  return uValley.x + (sin(p.x * 0.031 + p.z * 0.017 - uTime * 0.11) * 0.55 + (bill - 0.45) * 1.6) * uValley.w * far;
}

void main() {
  float d = texture2D(tDepth, vUv).x;
  vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vp.xyz /= vp.w;
  vec3 wp = (uCamWorld * vec4(vp.xyz, 1.0)).xyz;
  vec3 ro = uCamPos;
  vec3 rd = wp - ro;
  float dist = length(rd);
  rd /= max(dist, 1e-4);
  bool sky = d >= 0.999999;
  if (sky) dist = 4000.0;

  float c = dot(rd, uSunDir);
  float ph = phase(c);
  vec3 sunPh = uSunCol * ph;
  vec3 T = vec3(1.0);
  vec3 S = vec3(0.0);
  float trans = 1.0;

  // ---- the volume worth marching: below yClip, up to uMaxDist ----------------------------
  float yClip = max(max(uValley.x + uValley.w * 1.4 + 3.5, uMist.y * 3.0), uEvent.x > 0.001 ? uEvent.y + 3.5 : 0.0);
  float tEnd = min(dist, uMaxDist);
  // leaving the layer upwards: the rest is thin air
  if (rd.y > 1e-4 && ro.y < yClip) tEnd = min(tEnd, (yClip - ro.y) / rd.y);
  float tStart = 0.0;
  if (ro.y > yClip) tStart = rd.y < -1e-4 ? (ro.y - yClip) / -rd.y : tEnd;
  tStart = min(tStart, tEnd);
  // from inside the layer the steps grow with distance; looking down into it
  // from above they are more even (the cloud is all at the far end)
  float curve = tStart > 0.0 ? 0.35 : 1.0;

  // thin air above it, analytically
  vec3 airL = uSkyCol * 0.95 + sunPh * 0.22;
  {
    float od = uAir.x * tStart * meanExp(ro.y, ro.y + rd.y * tStart, uAir.z, uAir.y);
    float tr = exp(-od);
    S += airL * (1.0 - tr);
    trans *= tr;
  }

  // ---- march --------------------------------------------------------------------------------
  float span = tEnd - tStart;
  if (span > 0.05) {
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float inv = 1.0 / float(STEPS);
    // height above the ground at the start of the segment (carried along)
    vec3 pa = ro + rd * tStart;
    float ahA = pa.y - texture2D(tHeight, (pa.xz - uHeightRect.xy) * uHeightRect.zw).r;
    for (int i = 0; i < STEPS; i++) {
      float a0 = float(i) * inv;
      float a1 = a0 + inv;
      float t0 = tStart + span * mix(a0, a0 * a0, curve);
      float t1 = tStart + span * mix(a1, a1 * a1, curve);
      float t = mix(t0, t1, jit);
      float dt = t1 - t0;
      vec3 p = ro + rd * t;
      float hG;
      Medium m = medium(p, hG);
      // the ground mist is a layer a metre or two thick and the far steps are
      // tens of metres long: integrate its height profile over the segment
      vec3 pb = ro + rd * t1;
      float ahB = pb.y - texture2D(tHeight, (pb.xz - uHeightRect.xy) * uHeightRect.zw).r;
      m.mist = m.mistK * meanExp(max(ahA, 0.0), max(ahB, 0.0), 0.0, uMist.y);
      ahA = ahB;
      float sig = m.sea + m.mist + m.air + m.bank;
      if (sig < 1e-5) continue;
      // light reaching the sample: through the cloud above it towards the sun
      float sunY = max(uSunDir.y, 0.14);
      float od = m.mist * uMist.y / sunY;
      // the bank shades itself: what lies above this sample, towards the sun
      float inBank = max(uEvent.y - (p.y - hG), 0.0);
      od += m.bank * inBank * 0.8 / sunY;
      if (uValley.y > 0.0 && p.y < m.top + 5.0) {
        // two samples towards the sun: a swell between us and the sun shades
        // this side of the billow (the lit tops, the dim hollows)
        vec3 p1 = p + uSunDir * 3.5;
        vec3 p2 = p + uSunDir * 11.0;
        float d1 = smoothstep(0.0, uValley.z, seaTopAt(p1) - p1.y);
        float d2 = smoothstep(0.0, uValley.z, seaTopAt(p2) - p2.y);
        od += uValley.y * (d1 * 3.5 + d2 * 7.5);
        // and deep inside, the whole column above
        od += max(m.top - p.y - 4.0, 0.0) * uValley.y * 0.7 / sunY;
      }
      float beer = mix(exp(-od), exp(-od * 0.22), uPhase.w);
      float vis = sunVis(p);
      float amb = exp(-max(m.top - p.y, 0.0) * uValley.y * 0.28) * exp(-m.bank * inBank * 0.35);
      float ah = p.y - hG;
      vec3 L = sunPh * vis * beer + (uSkyCol * mix(0.55, 1.0, amb) + uGroundCol * exp(-max(ah, 0.0) * 0.25));
      if (uLamps > 0.001) {
        float lamp = texture2D(tLamp, (p.xz - uLampRect.xy) * uLampRect.zw).r;
        L += uLampCol * lamp * uLamps * exp(-max(ah, 0.0) * 0.32) * 2.2;
      }
      float tr = exp(-sig * dt);
      S += trans * L * (1.0 - tr);
      trans *= tr;
      if (trans < 0.008) break;
    }
  }

  // ---- beyond the march: haze and a flat sea of cloud, analytically ----------------------
  if (dist > tEnd && trans > 0.008) {
    float len = min(dist, 4000.0) - tEnd;
    float y0 = ro.y + rd.y * tEnd;
    float y1 = ro.y + rd.y * (tEnd + len);
    float od = uAir.x * len * meanExp(y0, y1, uAir.z, uAir.y);
    // the part of the ray below the sea's mean top
    float top = uValley.x;
    float below = 0.0;
    if (abs(rd.y) < 1e-4) below = y0 < top ? len : 0.0;
    else {
      float tc = (top - y0) / rd.y;
      below = rd.y < 0.0 ? max(len - max(tc, 0.0), 0.0) : clamp(tc, 0.0, len);
    }
    float odSea = below * uValley.y * 0.75;
    float trA = exp(-od);
    S += trans * airL * (1.0 - trA);
    trans *= trA;
    float trS = exp(-odSea);
    vec3 seaL = sunPh * 0.75 + uSkyCol * 1.05;
    S += trans * seaL * (1.0 - trS);
    trans *= trS;
  }
  gl_FragColor = vec4(S, trans);
}
`;

const COMPOSITE = /* glsl */ `
#include <packing>
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D tFog;
uniform vec2 uLowRes;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;

float linZ(float d) {
  return -perspectiveDepthToViewZ(d, uNear, uFar);
}

void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float d = texture2D(tDepth, vUv).x;
  float zc = linZ(d);
  vec2 lp = vUv * uLowRes - 0.5;
  vec2 b = floor(lp);
  vec2 f = lp - b;
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  float bestD = 1e9;
  vec4 best = vec4(0.0, 0.0, 0.0, 1.0);
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 cell = clamp(b + vec2(float(i), float(j)), vec2(0.0), uLowRes - 1.0);
      float zs = linZ(texture2D(tDepth, (cell + 0.5) / uLowRes).x);
      float rel = abs(zs - zc) / zc;
      vec4 v = texelFetch(tFog, ivec2(cell), 0);
      float wb = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
      float w = wb / (0.02 + rel * 14.0);
      acc += v * w;
      wsum += w;
      if (rel < bestD) { bestD = rel; best = v; }
    }
  }
  vec4 fog = acc / max(wsum, 1e-6);
  // no sample on our surface (a thin post in front of the valley): take the closest
  fog = mix(fog, best, smoothstep(0.04, 0.12, bestD) * step(0.04, bestD));
  gl_FragColor = vec4(c.rgb * fog.a + fog.rgb, c.a);
#ifdef WRITE_DEPTH
  gl_FragDepth = d;
#endif
}
`;

// a 5x5 depth-aware tent over the low-res fog: smooths the march's dither
// without bleeding the fog across the edge of a near object
const BLUR = /* glsl */ `
#include <packing>
uniform sampler2D tFog;
uniform sampler2D tDepth;
uniform vec2 uLowRes;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;
float linZ(float d) {
  return -perspectiveDepthToViewZ(d, uNear, uFar);
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 hi = ivec2(uLowRes) - 1;
  float z0 = linZ(texture2D(tDepth, (vec2(c) + 0.5) / uLowRes).x);
  vec4 acc = vec4(0.0);
  float ws = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      ivec2 cc = clamp(c + ivec2(i, j), ivec2(0), hi);
      float z = linZ(texture2D(tDepth, (vec2(cc) + 0.5) / uLowRes).x);
      float tent = (3.0 - abs(float(i))) * (3.0 - abs(float(j)));
      // lenient across the small steps of a far slope, strict at a real edge
      float w = tent / (0.1 + abs(z - z0) / z0 * 9.0);
      acc += texelFetch(tFog, cc, 0) * w;
      ws += w;
    }
  }
  gl_FragColor = acc / ws;
}
`;

// ---- pass ---------------------------------------------------------------------------------------
class AtmospherePass extends Pass {
  // writeDepth: copy the scene's depth on into the output target (for passes
  // that read readBuffer.depthTexture); otherwise they take sceneDepth
  constructor(fog, camera, quality, { writeDepth = false } = {}) {
    super();
    this.sceneDepth = { value: null };
    this.fog = fog;
    this.camera = camera;
    this.needsSwap = true;
    const target = quality.tier === 'low' ? 0.22e6 : quality.tier === 'medium' ? 0.3e6 : 0.38e6;
    this.target = target;
    this.low = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    this.low.texture.name = 'teh-fog';
    this.soft = this.low.clone();
    this.soft.texture.name = 'teh-fog-soft';
    this.march = new THREE.ShaderMaterial({
      name: 'TehFogMarch',
      uniforms: { ...fog.uniforms, tDepth: { value: null } },
      vertexShader: VERT,
      fragmentShader: MARCH,
      defines: { STEPS: quality.tier === 'low' ? 7 : quality.tier === 'medium' ? 10 : 12 },
      depthTest: false,
      depthWrite: false,
    });
    this.blurU = {
      tFog: { value: this.low.texture },
      tDepth: { value: null },
      uLowRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
    };
    this.blur = new THREE.ShaderMaterial({
      name: 'TehFogBlur',
      uniforms: this.blurU,
      vertexShader: VERT,
      fragmentShader: BLUR,
      depthTest: false,
      depthWrite: false,
    });
    this.quadBlur = new FullScreenQuad(this.blur);
    this.compositeU = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      tFog: { value: this.soft.texture },
      uLowRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
    };
    this.composite = new THREE.ShaderMaterial({
      name: 'TehFogComposite',
      uniforms: this.compositeU,
      vertexShader: VERT,
      fragmentShader: COMPOSITE,
      defines: writeDepth ? { WRITE_DEPTH: 1 } : {},
      depthTest: writeDepth,
      depthWrite: writeDepth,
      depthFunc: THREE.AlwaysDepth,
    });
    this.quadMarch = new FullScreenQuad(this.march);
    this.quadComp = new FullScreenQuad(this.composite);
    // read by the anime pass: transmittance in alpha (lines fade in the fog)
    this.transmittance = { value: this.soft.texture };
  }

  setSize(w, h) {
    const D = Math.max(2, Math.ceil(Math.sqrt((w * h) / this.target)));
    const lw = Math.max(1, Math.ceil(w / D));
    const lh = Math.max(1, Math.ceil(h / D));
    this.low.setSize(lw, lh);
    this.soft.setSize(lw, lh);
    this.compositeU.uLowRes.value.set(lw, lh);
    this.blurU.uLowRes.value.set(lw, lh);
  }

  render(renderer, writeBuffer, readBuffer) {
    const cam = this.camera;
    const u = this.march.uniforms;
    u.tDepth.value = readBuffer.depthTexture;
    this.sceneDepth.value = readBuffer.depthTexture;
    u.uProjInv.value.copy(cam.projectionMatrixInverse);
    u.uCamWorld.value.copy(cam.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
    this.fog.bindShadow();
    renderer.setRenderTarget(this.low);
    this.quadMarch.render(renderer);
    const b = this.blurU;
    b.tDepth.value = readBuffer.depthTexture;
    b.uNear.value = cam.near;
    b.uFar.value = cam.far;
    renderer.setRenderTarget(this.soft);
    this.quadBlur.render(renderer);

    const c = this.compositeU;
    c.tDiffuse.value = readBuffer.texture;
    c.tDepth.value = readBuffer.depthTexture;
    c.uNear.value = cam.near;
    c.uFar.value = cam.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quadComp.render(renderer);
  }

  dispose() {
    this.low.dispose();
    this.soft.dispose();
    this.blur.dispose();
    this.quadBlur.dispose();
    this.march.dispose();
    this.composite.dispose();
    this.quadMarch.dispose();
    this.quadComp.dispose();
  }
}

// ---- moods and the fog bank -------------------------------------------------------------------
// valley: [top, density, soft, roll]; mist: [density, scale height, patchy,
// pooling]; air: [density, scale height, base]; phase: [g fwd, g back, back
// weight, multiple scattering]; sun: share of the sun's light in the fog
export const FOG_MOODS = {
  day: { valley: [-6.8, 0.15, 2.4, 3.0], mist: [0.0042, 1.7, 0.75, 3.2], air: [0.00032, 120, -10], phase: [0.48, -0.18, 0.3, 0.35], sun: 0.12, sky: 0.56, ground: 0.12 },
  golden: { valley: [-6, 0.13, 2.8, 3.4], mist: [0.008, 2.0, 0.75, 3.4], air: [0.0008, 110, -10], phase: [0.55, -0.2, 0.26, 0.4], sun: 0.14, sky: 0.5, ground: 0.1 },
  night: { valley: [-6.5, 0.12, 2.8, 3.0], mist: [0.011, 2.2, 0.7, 3.0], air: [0.0008, 90, -10], phase: [0.5, -0.15, 0.35, 0.45], sun: 0.3, sky: 0.75, ground: 0.08 },
};

const EVENT = { rise: 13, hold: 20, fall: 17, top: 5, density: 0.026, firstMin: 30, firstMax: 45, gapMin: 120, gapMax: 180 };
const FROM = [[0, -1], [0.92, -0.38], [-0.92, -0.38], [1, 0], [-1, 0]];

export function createTehFog({ shared, env, quality, height, lampMap, params }) {
  const noise3 = createNoise3D(64, 11);
  const m0 = FOG_MOODS.day;
  const uniforms = {
    tNoise3: { value: noise3 },
    tHeight: { value: height.texture },
    uHeightRect: { value: height.rect },
    tShadow: { value: null },
    uShadowMat: { value: new THREE.Matrix4() },
    uShadowOn: { value: 0 },
    uShadowBias: { value: -0.0004 },
    tLamp: shared.uLampMap,
    uLampRect: shared.uLampRect,
    uLampCol: { value: new THREE.Color() },
    uLamps: { value: 0 },
    uProjInv: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color() },
    uSkyCol: { value: new THREE.Color() },
    uGroundCol: { value: new THREE.Color() },
    uValley: { value: new THREE.Vector4(...m0.valley) },
    uMist: { value: new THREE.Vector4(...m0.mist) },
    uAir: { value: new THREE.Vector4(...m0.air, 0) },
    uEvent: { value: new THREE.Vector4(0, EVENT.top, 80, EVENT.density) },
    uEvent2: { value: new THREE.Vector4(0, -1, 0, 0) },
    uPhase: { value: new THREE.Vector4(...m0.phase) },
    uTime: shared.uTime,
    uWind: { value: new THREE.Vector2(0.8, -0.6) },
    uMaxDist: { value: quality.tier === 'low' ? 260 : 340 },
  };
  const vsm = quality.shadowType === 'vsm';
  const sun = env.sun;
  const cur = {
    valley: new THREE.Vector4(...m0.valley),
    mist: new THREE.Vector4(...m0.mist),
    air: new THREE.Vector3(...m0.air),
    phase: new THREE.Vector4(...m0.phase),
    sun: m0.sun,
    sky: m0.sky,
    ground: m0.ground,
    ready: false,
  };
  const tgt = { valley: new THREE.Vector4(), mist: new THREE.Vector4(), air: new THREE.Vector3(), phase: new THREE.Vector4() };
  const tmp = new THREE.Color();
  const rand = mulberry32(((Date.now() / 1000) | 0) ^ 0x5eed);
  const forced = params?.get?.('fog');
  const ev = {
    t: -1, // time into the event, -1 = none
    next: forced === 'event' ? 3 : EVENT.firstMin + rand() * (EVENT.firstMax - EVENT.firstMin),
    from: FROM[0],
    cover: 0,
  };
  const off = forced === 'off';

  function trigger() {
    ev.t = 0;
    ev.from = FROM[Math.floor(rand() * FROM.length)];
    uniforms.uEvent2.value.set(ev.from[0], ev.from[1], 0, 0);
  }

  return {
    uniforms,
    get event() {
      return { active: ev.t >= 0, t: ev.t, cover: ev.cover, next: ev.next, from: ev.from };
    },
    trigger,
    createPass(camera, q, opts) {
      return new AtmospherePass(this, camera, q || quality, opts);
    },
    bindShadow() {
      const map = sun.shadow.map;
      if (vsm && map && sun.castShadow) {
        uniforms.tShadow.value = map.texture;
        uniforms.uShadowMat.value.copy(sun.shadow.matrix);
        uniforms.uShadowOn.value = 1;
      } else {
        uniforms.uShadowOn.value = 0;
      }
    },
    update(dt, preset, s, time) {
      const m = FOG_MOODS[preset] || FOG_MOODS.day;
      tgt.valley.fromArray(m.valley);
      tgt.mist.fromArray(m.mist);
      tgt.air.fromArray(m.air);
      tgt.phase.fromArray(m.phase);
      const k = cur.ready ? 1 - Math.exp(-dt * 1.2) : 1;
      cur.ready = true;
      cur.valley.lerp(tgt.valley, k);
      cur.mist.lerp(tgt.mist, k);
      cur.air.lerp(tgt.air, k);
      cur.phase.lerp(tgt.phase, k);
      cur.sun += (m.sun - cur.sun) * k;
      cur.sky += (m.sky - cur.sky) * k;
      cur.ground += (m.ground - cur.ground) * k;

      // the sea of cloud breathes: up and down a couple of metres over minutes
      const breathe = 1.6 * Math.sin(time * 0.043) + 0.9 * Math.sin(time * 0.117 + 1.3);

      // the fog bank
      if (!off) {
        if (ev.t < 0) {
          ev.next -= dt;
          if (ev.next <= 0) trigger();
        }
        if (ev.t >= 0) {
          ev.t += dt;
          const { rise, hold, fall } = EVENT;
          const e = (x) => x * x * (3 - 2 * x);
          let cover;
          let front;
          if (ev.t < rise) {
            const a = e(ev.t / rise);
            cover = Math.min(1, a * 1.6);
            front = 70 - 130 * a;
          } else if (ev.t < rise + hold) {
            cover = 1;
            front = -60 - 8 * Math.sin((ev.t - rise) * 0.3);
          } else if (ev.t < rise + hold + fall) {
            const a = e((ev.t - rise - hold) / fall);
            cover = 1 - a;
            front = -60 + 120 * a;
          } else {
            cover = 0;
            front = 80;
            ev.t = -1;
            ev.next = EVENT.gapMin + rand() * (EVENT.gapMax - EVENT.gapMin);
          }
          ev.cover = cover;
          uniforms.uEvent.value.set(cover, EVENT.top, front, EVENT.density);
        } else {
          ev.cover = 0;
          uniforms.uEvent.value.x = 0;
        }
      }
      // while the bank is in, the sea of cloud wells up the slopes too
      uniforms.uValley.value.set(cur.valley.x + breathe + ev.cover * 4.5, cur.valley.y, cur.valley.z, cur.valley.w);
      uniforms.uMist.value.copy(cur.mist);
      uniforms.uAir.value.set(cur.air.x, cur.air.y, cur.air.z, 0);
      uniforms.uPhase.value.copy(cur.phase);

      uniforms.uSunDir.value.copy(s.sunDir);
      uniforms.uSunCol.value.copy(s.sunColor).multiplyScalar(s.sunIntensity * cur.sun);
      // ambient: the sky's light from above, a little of the green ground's from below
      uniforms.uSkyCol.value.copy(s.hemiSky).multiplyScalar(s.hemiIntensity * cur.sky).add(tmp.copy(s.horizon).multiplyScalar(cur.sky * 0.55));
      uniforms.uGroundCol.value.copy(s.hemiGround).multiplyScalar(s.hemiIntensity * cur.ground);
      uniforms.uLamps.value = shared.uLamps.value;
      uniforms.uLampCol.value.copy(shared.uLampColor.value).multiplyScalar(0.12);
      const w = shared.uWind.value;
      uniforms.uWind.value.set(w.x, w.y);
    },
    dispose() {
      noise3.dispose();
      height.texture.dispose();
    },
  };
}
