import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { tileableFbm } from '../core/noise.js';
import { mulberry32 } from '../core/random.js';
import { ACTOR_ID, BALL_ID, TAG_STEP, TERRAIN_ID } from './tags.js';

// "Cat air" (watercolour) art style, after the effects of real-time watercolour
// rendering (Montesdeoca et al.). It costs one small pass and no full-screen
// one: WatercolorPrep blurs a quarter-resolution copy of the HDR image (and of
// the depth), and the painting itself runs inside the colour-grade/output pass
// (postfx.js), on tone-mapped display colours where pigment maths behave like
// paint. Each pixel is compared with the blur:
//  * pigment density: washes get transmittance^density (Beer–Lambert), so more
//    pigment darkens and saturates the way paint does; the density wanders in
//    world-locked blotches (pigment turbulence);
//  * edge darkening: pigment pools where a wash ends (colour or depth differs
//    from its blurred neighbourhood), a soft gradient into each region;
//  * colour bleeding: in wet blotches the colours run into each other;
//  * abstraction: grass, leaves, sky and far things are simplified into washes,
//    while the solid things (players, ball, houses) keep their shapes;
//  * paper: a cold-press sheet that sticks to the surfaces (self-similar, so
//    its grain keeps one size on screen) distorts the image a little, catches
//    pigment in its valleys (granulation) and is lit from the top left;
//  * hand tremor: edges wobble along world-locked noise;
//  * gaps and overlaps along the outlines of solid things;
//  * dry brush on some light edges, and the margins of the sheet left
//    unpainted in an uneven wash border (a static frame).
// Everything but that frame is locked to the world, never to the screen.

const PAPER_SIZE = 512;

// R: paper height (cold-press grain + fibres), G/B: two smooth fields used as
// world-space noise (pigment blotches, wet areas, tremor), A: a third field.
function paperTexture() {
  const N = PAPER_SIZE;
  const grain = tileableFbm(N, 101, [
    { cells: 16, amp: 0.22 },
    { cells: 32, amp: 0.45 },
    { cells: 64, amp: 0.8 },
    { cells: 128, amp: 1.0 },
    { cells: 256, amp: 0.35 },
  ]);
  const f1 = tileableFbm(N, 202);
  const f2 = tileableFbm(N, 303);
  const f3 = tileableFbm(N, 404, [
    { cells: 8, amp: 1.0 },
    { cells: 16, amp: 0.6 },
    { cells: 32, amp: 0.35 },
    { cells: 64, amp: 0.2 },
  ]);
  // fibres: short, slightly curved strands pressed into the sheet
  const fib = new Float32Array(N * N);
  const rand = mulberry32(505);
  for (let i = 0; i < 900; i++) {
    let x = rand() * N;
    let y = rand() * N;
    let a = rand() * Math.PI * 2;
    const len = 6 + rand() * 26;
    const s = (rand() < 0.5 ? -1 : 1) * (0.25 + rand() * 0.5);
    const bend = (rand() - 0.5) * 0.08;
    for (let t = 0; t < len; t++) {
      const ix = ((Math.round(x) % N) + N) % N;
      const iy = ((Math.round(y) % N) + N) % N;
      fib[iy * N + ix] += s * (1 - Math.abs(t / len - 0.5) * 1.4);
      x += Math.cos(a);
      y += Math.sin(a);
      a += bend;
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const h = Math.min(1, Math.max(0, grain[i] * 0.88 + fib[i] * 0.1 + 0.06));
    data[i * 4] = Math.round(h * 255);
    data[i * 4 + 1] = Math.round(f1[i] * 255);
    data[i * 4 + 2] = Math.round(f2[i] * 255);
    data[i * 4 + 3] = Math.round(f3[i] * 255);
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DEPTH_PARS = /* glsl */ `
#include <packing>
uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
float linZ(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
}
// depth code kept with the blurred colour: fine near the camera, coarse far away
float zCode(float z) {
  return z / (z + 18.0);
}
`;

// full -> quarter resolution: four bilinear taps = the 4x4 average, + depth code
const DOWN_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform vec2 uTexel; // one full-resolution pixel
${DEPTH_PARS}
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tColor, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tColor, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tColor, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tColor, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c * 0.25, zCode(linZ(vUv)));
}
`;

// separable 9-tap Gaussian (colour and depth code)
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uStep;
varying vec2 vUv;
void main() {
  vec4 s = texture2D(tSrc, vUv) * 0.2270;
  s += (texture2D(tSrc, vUv + uStep) + texture2D(tSrc, vUv - uStep)) * 0.1945;
  s += (texture2D(tSrc, vUv + uStep * 2.0) + texture2D(tSrc, vUv - uStep * 2.0)) * 0.1216;
  s += (texture2D(tSrc, vUv + uStep * 3.0) + texture2D(tSrc, vUv - uStep * 3.0)) * 0.0540;
  s += (texture2D(tSrc, vUv + uStep * 4.0) + texture2D(tSrc, vUv - uStep * 4.0)) * 0.0162;
  gl_FragColor = s;
}
`;

// Injected into the output pass. Needs, defined before it: tDiffuse (the HDR
// image) and vec3 wcPresent(vec3 hdr, vec2 uv) (grade + tone map + encode).
// watercolor(orig) takes the presented pixel and returns the painted one.
export const WATER_PARS = /* glsl */ `
uniform sampler2D tBlur;   // quarter res: blurred HDR colour, depth code in alpha
uniform sampler2D tPaper;
${DEPTH_PARS}
uniform vec2 uRes;
uniform vec2 uTan;
uniform mat4 uCamWorld;
uniform float uPx;
uniform float uGaps;
uniform float uNight;
uniform float uWMix;
uniform vec3 uPaper;
// art direction
uniform float uBase;
uniform float uTurb;
uniform float uRelief;
uniform float uGrain;
uniform float uDry;
uniform float uGap;
uniform float uDilute;
uniform float uEdge;
uniform float uBleed;
uniform float uGran;
uniform float uDistort;
uniform float uTremor;
uniform float uBorder;
uniform float uStroke;

#define STEPS ${TAG_STEP}.0
#define TERRAIN ${0.5 + TERRAIN_ID / TAG_STEP}
#define ACTOR ${0.5 + ACTOR_ID / TAG_STEP}
#define BALL ${0.5 + BALL_ID / TAG_STEP}

// 1 for a clean tag, 0 for a blend of two tags (antialiased edge pixels)
float purity(float t) {
  return 1.0 - smoothstep(0.1, 0.25, abs(fract(t * STEPS + 0.5) - 0.5));
}

float wcLum(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 watercolor(vec3 orig) {
  vec2 px = 1.0 / uRes;

  // ---- world position: everything painted is locked to the world, not the screen --
  float dRaw = texture2D(tDepth, vUv).x;
  float sky = step(0.99999, dRaw);
  float z = mix(-perspectiveDepthToViewZ(dRaw, uNear, uFar), 380.0, sky);
  vec3 ray = vec3((vUv * 2.0 - 1.0) * uTan, -1.0) * z;
  // the sky is infinitely far: it turns with the camera but never slides with it
  vec3 wp = sky > 0.5 ? mat3(uCamWorld) * ray : (uCamWorld * vec4(ray, 1.0)).xyz;

  // ---- paper --------------------------------------------------------------------
  // The grain sticks to the surfaces it lies on (triplanar, normal from the
  // depth), yet keeps the same size on screen at any distance: two octaves of
  // the sheet, picked by the size of a pixel there and cross-faded (a
  // self-similar "fractal" texture), so nothing slides when the camera moves.
  vec3 surface = cross(dFdx(wp), dFdy(wp));
  vec3 nrm = sky > 0.5 ? -normalize(ray) : surface * inversesqrt(max(dot(surface, surface), 1e-18));
  vec3 tw = nrm * nrm;
  tw *= tw;
  tw /= max(tw.x + tw.y + tw.z, 1e-6);
  float texel = z * 2.0 * uTan.y / uRes.y * uGrain;
  float lv = log2(texel);
  float oct = floor(lv);
  float fo = lv - oct;
  vec2 sc = vec2(1.0 / (exp2(oct) * ${PAPER_SIZE}.0), 1.0 / (exp2(oct + 1.0) * ${PAPER_SIZE}.0));
  vec2 hp = tw.x * vec2(texture2D(tPaper, wp.zy * sc.x).r, texture2D(tPaper, wp.zy * sc.y + 0.5).r);
  hp += tw.y * vec2(texture2D(tPaper, wp.xz * sc.x).r, texture2D(tPaper, wp.xz * sc.y + 0.5).r);
  hp += tw.z * vec2(texture2D(tPaper, wp.xy * sc.x).r, texture2D(tPaper, wp.xy * sc.y + 0.5).r);
  // cross-fading two unrelated grains halves their contrast: restore it
  float ph = 0.5 + (mix(hp.x, hp.y, fo) - 0.5) / length(vec2(1.0 - fo, fo));
  float pdx = clamp(dFdx(ph), -0.25, 0.25);
  float pdy = clamp(dFdy(ph), -0.25, 0.25);
  vec2 w = wp.xz * 0.021 + wp.y * vec2(0.017, -0.014);
  vec4 nA = texture2D(tPaper, w);
  vec4 nB = texture2D(tPaper, w * 2.9 + vec2(0.37, 0.71));
  vec4 nC = texture2D(tPaper, w * 9.0 + vec2(0.13, 0.52));
  float far = smoothstep(25.0, 160.0, z);

  // ---- hand tremor + paper distortion -----------------------------------------
  vec2 off = ((nC.gb - 0.5) * uTremor - vec2(pdx, pdy) * uDistort) * px * uPx * (1.0 - 0.6 * far);
  // Read unwarped coverage first. Keep the ball panels, hands and boots
  // legible even when their width approaches a single brush stroke.
  float tag = texture2D(tDiffuse, vUv).a;
  float subject = step(ACTOR - 0.4 / STEPS, tag) * (1.0 - step(0.995, tag));
  float ball = 1.0 - step(0.4 / STEPS, abs(tag - BALL));
  vec2 uv = vUv + off * (1.0 - 0.8 * subject) * (1.0 - ball);
  vec3 C = wcPresent(texture2D(tDiffuse, uv).rgb, uv);
  vec4 Bz = texture2D(tBlur, uv);
  vec3 B = wcPresent(Bz.rgb, uv);
  float ground = 1.0 - step(0.4 / STEPS, abs(tag - TERRAIN));
  float soft = max(ground, 1.0 - step(0.25, tag));
  float open = max(soft, max(step(0.995, tag), sky)); // soft things and sky

  // ---- edges: where a wash differs from its blurred surroundings -------------------
  vec3 dC = C - B;
  float e = max(max(abs(dC.r), abs(dC.g)), abs(dC.b));
  float ez = abs(zCode(min(z, 1e4)) - Bz.a);
  float edge = smoothstep(0.035, 0.2, e * mix(1.0, 0.3, soft));
  edge = max(edge, smoothstep(0.015, 0.09, ez) * (1.0 - 0.6 * soft) * (1.0 - sky));
  edge *= 1.0 - 0.7 * far;

  // ---- wet areas: colours run together, edges go soft -----------------------------
  // (solid things — players, ball, houses — keep most of their shape)
  float wet = smoothstep(0.58, 0.74, nB.b) * uBleed * mix(0.3, 1.0, open);
  // simplify grass, leaves, sky and the distance into washes; keep solid shapes
  float abstr = max(open * 0.6 + far * 0.25, wet * 0.85);
  float chalk = soft * smoothstep(0.69, 0.88, wcLum(C)) * (1.0 - smoothstep(0.08, 0.2, abs(C.g - C.b)));
  vec3 col = mix(C, B, abstr * (1.0 - 0.70 * chalk) * (1.0 - subject));
  edge *= 1.0 - 0.75 * wet;

  // ---- pigment density ------------------------------------------------------------
  float turb = (nA.g - 0.5) * 1.3 + (nB.a - 0.5) * 0.7;
  float d = uBase + turb * uTurb * mix(1.0, 1.4, open);
  d += edge * uEdge * (1.0 - 0.58 * subject);
  // Wet-on-wet blooms. Reuse the world-locked paper fields for a dilute
  // interior and narrow pigment ring, preserving the white pitch markings.
  float pool = nB.g * 0.64 + nA.a * 0.29 + nC.a * 0.07;
  float wash = soft * (1.0 - chalk) * (1.0 - uNight) * smoothstep(0.0, 0.22, col.g - col.b);
  float rim = 1.0 - smoothstep(0.0, 0.029, abs(pool - 0.57));
  d += wash * (0.088 * rim - 0.105 * smoothstep(0.57, 0.69, pool));
  col *= mix(vec3(1.0), mix(vec3(0.89, 1.0, 1.12), vec3(1.04, 1.0, 0.95), smoothstep(0.3, 0.7, nA.a)), wash);
  // granulation: pigment settles in the valleys of the paper, most in mid tones
  float l = wcLum(col);
  d += (0.5 - ph) * uGran * (0.4 + 1.2 * l * (1.0 - l));

  // ---- gaps and overlaps along the outline of solid things ---------------------------
  if (uGaps > 0.5 && far < 0.99 && subject < 0.5) {
    float r = (1.6 + 1.4 * nC.r) * uPx;
    float h = 0.25 / STEPS;
    float g = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = (i == 0 ? vec2(r, 0.0) : i == 1 ? vec2(-r, 0.0) : i == 2 ? vec2(0.0, r) : vec2(0.0, -r)) * px;
      float tn = textureLod(tDiffuse, uv + o, 0.0).a;
      float zn = -perspectiveDepthToViewZ(textureLod(tDepth, uv + o, 0.0).x, uNear, uFar);
      // a solid neighbour in front of us (or touching us with a different material);
      // antialiased pixels blend two tags into a fake one: only clean tags count;
      // the ground never counts: it shows between grass blades closer than they are
      float solid = step(0.25, tn) * (1.0 - step(ACTOR - h, tn)) * purity(tn) * step(h, abs(tn - TERRAIN));
      float front = smoothstep(0.02, 0.06, 1.0 - zn / z);
      float contact = step(h, tn - tag) * (1.0 - step(0.25, abs(zn / z - 1.0))) * (1.0 - soft) * 0.6;
      g = max(g, solid * step(h, abs(tn - tag)) * max(front, contact));
    }
    g *= (1.0 - far) * (soft > 0.5 || tag > 0.995 ? 1.0 : purity(tag));
    float pick = nC.a;
    float gap = g * smoothstep(0.56, 0.64, pick);
    float overlap = g * (1.0 - smoothstep(0.34, 0.42, pick));
    d += overlap * 0.55 * uGap;
    col = mix(col, vec3(1.0), gap * 0.8 * uGap * (1.0 - 0.6 * uNight));
  }

  col = pow(max(col, 0.0), vec3(clamp(d, 0.45, 2.6)));

  // ---- dry brush: on some light edges pigment only touches the paper's peaks ---------
  float dry = edge * smoothstep(0.6, 0.72, nA.b) * smoothstep(0.35, 0.65, l) * (1.0 - smoothstep(0.3, 0.5, ph));
  col = mix(col, vec3(1.0), dry * uDry * (1.0 - 0.7 * uNight));

  // ---- the sheet: paper colour, lit from the top left; a little of the white
  // paper always shines through the transparent washes ----------------------------
  float shade = 1.0 + clamp((pdy - pdx) * uRelief, -0.08, 0.05);
  vec3 paper = uPaper * shade;
  col = mix(col, vec3(1.0), uDilute * smoothstep(0.1, 0.9, wcLum(col)) * (1.0 - uNight));
  // Keep pigment at the silhouettes, even over chalk. Treat all skin,
  // hair and kit tags as one shape so every seam doesn't get inked.
  col = mix(col, orig, subject * (0.43 + ball * 0.4));
  // Lift middle tones on kits passing under the long evening shadows.
  col += subject * (1.0 - 0.6 * uNight) * col * (1.0 - col) * 0.44;
  if (subject > 0.5) {
    vec2 r = px * max(1.0, uPx * mix(1.35, 1.2, ball));
    vec4 tags = vec4(textureLod(tDiffuse, vUv + vec2(r.x, 0.0), 0.0).a,
                     textureLod(tDiffuse, vUv - vec2(r.x, 0.0), 0.0).a,
                     textureLod(tDiffuse, vUv + vec2(0.0, r.y), 0.0).a,
                     textureLod(tDiffuse, vUv - vec2(0.0, r.y), 0.0).a);
    bool rim = ball > 0.5
      ? any(greaterThan(abs(tags - BALL), vec4(0.45 / STEPS)))
      : any(lessThan(tags, vec4(ACTOR - 0.45 / STEPS))) ||
        any(greaterThan(tags, vec4(BALL - 0.55 / STEPS)));
    if (rim) col = mix(col, vec3(0.085, 0.105, 0.21), mix(0.70, 0.82, ball));
  }
  col *= paper;

  // ---- unpainted margins: an uneven wash border with pigment pooled at its rim --------
  // (distance to the nearest side of the sheet, in screen heights)
  vec2 sd2 = min(vUv, 1.0 - vUv) * vec2(uRes.x / uRes.y, 1.0);
  float side = min(sd2.x, sd2.y);
  if (side < 0.1 && uBorder > 0.0) {
    vec2 bq = vUv * vec2(uRes.x / uRes.y, 1.0);
    float m = side + (textureLod(tPaper, bq * 2.2, 0.0).a - 0.5) * 0.05
      + (textureLod(tPaper, bq * 6.0, 0.0).g - 0.5) * 0.006 + (ph - 0.5) * 0.004;
    float border = (1.0 - smoothstep(0.01, 0.019, m)) * uBorder;
    float pool = smoothstep(0.012, 0.022, m) * (1.0 - smoothstep(0.022, 0.06, m)) * uBorder;
    col = pow(col, vec3(1.0 + pool * 0.35));
    col = mix(col, paper * mix(1.0, 0.42, uNight), border);
  }

  return mix(orig, col, uWMix);
}
`;

// the watercolour uniforms, merged into the output pass's
export function createWaterUniforms(camera) {
  return {
    tBlur: { value: null },
    tPaper: { value: paperTexture() },
    tDepth: { value: null },
    uNear: { value: camera.near },
    uFar: { value: camera.far },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTan: { value: new THREE.Vector2(1, 1) },
    uCamWorld: { value: new THREE.Matrix4() },
    uPx: { value: 1 },
    uGaps: { value: 1 },
    uNight: { value: 0 },
    uWMix: { value: 0 },
    uPaper: { value: new THREE.Color(0.985, 0.965, 0.915) },
    uBase: { value: 0.92 },
    uTurb: { value: 0.5 },
    uEdge: { value: 0.85 },
    uBleed: { value: 1 },
    uGran: { value: 0.55 },
    uDistort: { value: 2.5 },
    uRelief: { value: 0.9 },
    // paper texel size in pixels (set from the screen height)
    uGrain: { value: 1.1 },
    uDry: { value: 0.55 },
    uGap: { value: 1 },
    uDilute: { value: 0.1 },
    uTremor: { value: 2.6 },
    uBorder: { value: 1 },
    uStroke: { value: 1 },
  };
}

// Quarter-resolution blurred copy of the HDR image (+ depth code), for the
// watercolour painting in the output pass. Draws nothing on the chain itself.
export class WatercolorPrep extends Pass {
  // No other pass swaps targets in this style, so the read buffer still
  // holds both the opaque tags and scene depth.
  constructor(camera, u) {
    super();
    this.camera = camera;
    this.u = u;
    this.needsSwap = false;
    const opts = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, opts);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, opts);
    u.tBlur.value = this.rtA.texture;
    this.downMat = new THREE.ShaderMaterial({
      name: 'WatercolorDown',
      uniforms: {
        tColor: { value: null },
        uTexel: { value: new THREE.Vector2() },
        tDepth: u.tDepth,
        uNear: u.uNear,
        uFar: u.uFar,
      },
      vertexShader: VERT,
      fragmentShader: DOWN_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      name: 'WatercolorBlur',
      uniforms: { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } },
      vertexShader: VERT,
      fragmentShader: BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.downMat);
    this.blurStep = 1;
  }

  setSize(w, h) {
    const u = this.u;
    u.uRes.value.set(w, h);
    // offsets and paper grain scale with the screen, not with the pixel count
    const s = THREE.MathUtils.clamp(h / 1000, 0.75, 3);
    u.uPx.value = s;
    u.uGrain.value = 1.1 * s;
    this.downMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    const qw = Math.max(1, Math.round(w / 4));
    const qh = Math.max(1, Math.round(h / 4));
    this.rtA.setSize(qw, qh);
    this.rtB.setSize(qw, qh);
    // ~3.4 screen pixels per tap (of a 1000 px tall screen)
    this.blurStep = 0.85 * s;
  }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.u;
    const cam = this.camera;
    u.tDepth.value = readBuffer.depthTexture;
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / (cam.zoom || 1);
    u.uTan.value.set(ty * cam.aspect, ty);
    u.uCamWorld.value.copy(cam.matrixWorld);

    this.downMat.uniforms.tColor.value = readBuffer.texture;
    this.fsQuad.material = this.downMat;
    renderer.setRenderTarget(this.rtA);
    this.fsQuad.render(renderer);
    const bu = this.blurMat.uniforms;
    this.fsQuad.material = this.blurMat;
    bu.tSrc.value = this.rtA.texture;
    bu.uStep.value.set(this.blurStep / this.rtA.width, 0);
    renderer.setRenderTarget(this.rtB);
    this.fsQuad.render(renderer);
    bu.tSrc.value = this.rtB.texture;
    bu.uStep.value.set(0, this.blurStep / this.rtA.height);
    renderer.setRenderTarget(this.rtA);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.downMat.dispose();
    this.blurMat.dispose();
    this.rtA.dispose();
    this.rtB.dispose();
    this.u.tPaper.value?.dispose();
    this.fsQuad.dispose();
  }
}
