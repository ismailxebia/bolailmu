import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ACTOR_ID, BALL_ID, TERRAIN_ID, TAG_STEP } from './tags.js';

// "Anime" art style: one cheap full-screen pass on the HDR scene image,
// before bloom and the colour grade.
//  * line art that follows object borders: every opaque material writes a tag
//    into the alpha channel (see tags.js), so a line is drawn where one
//    material meets another (roof/wall, shirt/skin, post/ground) and on the
//    silhouette of solid things against what is behind them. Grass, rice,
//    leaves and far hills are "soft" and never outlined, so the lines stay
//    clean instead of hatching every blade and leaflet;
//  * light: a warm haze from the sun's side of the sky, strongest on far
//    things, plus god rays through gaps in the foliage when the sun is ahead.
// uMix fades the whole effect in and out.

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uRes;
uniform float uNear;
uniform float uFar;
uniform float uLine;
uniform vec4 uSun;      // screen uv of the sun, in front (0/1), strength
uniform vec3 uSunView;  // towards the sun, view space
uniform vec2 uLensShift; // off-centre projection used to clear the goal banner
uniform vec2 uTan;      // tan of the half field of view (x, y)
uniform vec3 uSunColor;
uniform float uMix;
uniform float uNight;
uniform mat4 uViewToWorld;
uniform vec4 uContacts[CONTACT_COUNT]; // xy ground position, inverse radius, contact weight
uniform vec4 uCoolBounce, uWarmBounce, uHush;
uniform float uVenom;
uniform sampler2D uCloudNoise;
uniform float uTime;
#ifdef USE_ATMOS
uniform sampler2D tAtmos; // a map's volumetric fog: transmittance in alpha
#endif
varying vec2 vUv;

#define STEPS ${TAG_STEP}.0

float linZ(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
}
bool isSolid(float t) {
  // The smallest solid ID is the ground. Values below it are coverage
  // blends, e.g. blades over dirt. Don't draw black flecks around those.
  return t >= ${0.5 + (TERRAIN_ID - 0.4) / TAG_STEP} && t < 0.995;
}
// 1 for a clean tag, 0 for a blend of two tags (antialiased edge pixels)
float purity(float t) {
  return 1.0 - smoothstep(0.1, 0.25, abs(fract(t * STEPS + 0.5) - 0.5));
}

// line contribution of one neighbour n (tag tn, relative depth rel = its
// depth / ours - 1; relOpp: the opposite neighbour)
float edgeTo(float tag, float tn, float rel, float relOpp) {
  float h = 0.25 / STEPS;
  float diff = step(h, abs(tn - tag));
  // our object ends here and something else is behind it (any tag: grass,
  // sky, a wall): the outline of the object
  float objBorder = diff * smoothstep(0.006, 0.018, rel);
  // another solid material on the same surface (roof meets wall): drawn on
  // one side only
  float contact = (isSolid(tn) ? 1.0 : 0.0) * step(h, tn - tag) * (1.0 - smoothstep(0.02, 0.05, abs(rel))) * purity(tn);
  // the same material folding away (a roof edge over its own wall)
  float fold = (1.0 - diff) * smoothstep(0.05, 0.12, rel) * (1.0 - smoothstep(0.012, 0.03, abs(relOpp)));
  return max(max(objBorder, contact), fold);
}

// Evaluate light on the visible surface once, not on every overlapping
// grass blade. Terrain and grass have different alpha tags.
float contact(vec2 p, vec4 stamp) {
  vec2 d = (p - stamp.xy) * stamp.z;
  float f = max(0., 1. - dot(d, d));
  return stamp.w * f * f;
}
float bounce(vec3 p, vec4 source) {
  vec3 d = source.xyz - p;
  float falloff = max(0., 1. - dot(d, d) * 0.21);
  return source.w * falloff * falloff;
}

void main() {
  vec4 c0 = texture2D(tDiffuse, vUv);
  vec3 col = c0.rgb;
  float tag = c0.a;
  float zc = linZ(vUv);
#ifdef USE_ATMOS
  // things deep in the fog lose their ink and the ground effects
  // ink lines go before the colour does: an outline floating in thick fog
  // reads as a drawing, not as a figure in the mist
  float clear = smoothstep(0.38, 0.95, texture2D(tAtmos, vUv).a);
#else
  float clear = 1.0;
#endif

  // ---- line art ----------------------------------------------------------------
  float line = 0.0;
  if (isSolid(tag)) {
    // whole-pixel offsets (tags must not be interpolated): 1 px up to ~900 px
    // tall, 2 px at 1080p/1440p, more on bigger screens
    float T = max(1.0, floor(uRes.y / 600.0 + 0.5));
    vec2 ox = vec2(T / uRes.x, 0.0);
    vec2 oy = vec2(0.0, T / uRes.y);
    float zl = linZ(vUv - ox) / zc - 1.0;
    float zr = linZ(vUv + ox) / zc - 1.0;
    float zd = linZ(vUv - oy) / zc - 1.0;
    float zu = linZ(vUv + oy) / zc - 1.0;
    float tl = texture2D(tDiffuse, vUv - ox).a;
    float tr = texture2D(tDiffuse, vUv + ox).a;
    float td = texture2D(tDiffuse, vUv - oy).a;
    float tu = texture2D(tDiffuse, vUv + oy).a;
    // only inside a coherent region (stray pixels at leaf edges have random tags)
    float h = 0.25 / STEPS;
    float same = step(abs(tl - tag), h) + step(abs(tr - tag), h) + step(abs(td - tag), h) + step(abs(tu - tag), h);
    float e = max(max(edgeTo(tag, tl, zl, zr), edgeTo(tag, tr, zr, zl)), max(edgeTo(tag, td, zd, zu), edgeTo(tag, tu, zu, zd)));
    line = e * purity(tag) * step(1.5, same) * (1.0 - smoothstep(120.0, 280.0, zc)) * clear;
    // A rolling ball and the centre mark can be nearly coplanar. Keep a
    // fine silhouette even when the depth threshold misses the boundary.
    if (abs(tag - ${0.5 + BALL_ID / TAG_STEP}) < 0.4 / STEPS && same < 3.5
      && min(min(zl, zr), min(zd, zu)) > -0.012) // not where a drop of water lies over it
      col = mix(col, vec3(0.016, 0.022, 0.047), 0.84);
  }
  bool actor = tag >= ${0.5 + (ACTOR_ID - 0.4) / TAG_STEP} && isSolid(tag);
  // Leave a little light inside the ink stroke on the lit silhouette.
  float litEdge = actor ? smoothstep(0.18, 1.1, max(max(col.r, col.g), col.b)) : 0.;
  col = mix(col, col * vec3(0.26, 0.22, 0.3), line * uLine * (1. - 0.48 * litEdge));

  vec3 viewRay = vec3((vUv * 2.0 - 1.0 + uLensShift) * uTan, -1.0);
  vec3 world = (uViewToWorld * vec4(viewRay * zc, 1.)).xyz;
  float day = 1. - smoothstep(0.12, 0.86, uNight);
  if (world.y < 0.45 && tag < ${0.5 + (TERRAIN_ID + 0.4) / TAG_STEP}) {
    float shade = 0.;
    for (int i = 0; i < CONTACT_COUNT; ++i) shade = max(shade, contact(world.xz, uContacts[i]));
    shade *= clear;
    col *= 1. - shade * vec3(1., 0.94, 0.78);
    // Slow, world-anchored breaks in the cloud cover. Keep white chalk
    // and the bare centre spot legible even in the darkest band.
    vec2 uv = world.xz * vec2(0.015, 0.024) + uTime * vec2(-0.0024, 0.0012);
    float opening = smoothstep(0.36, 0.63, texture2D(uCloudNoise, uv).g);
    col *= mix(vec3(1.), mix(vec3(0.79, 0.855, 1.025), vec3(1.115, 1.065, 1.01), opening), day * clear);
    // Preserve the blade texture and the shadows at the soles.
    vec3 reflectance = min(col * 1.25 + 0.42, 1.3) * (1. - shade);
    if (uWarmBounce.w > 0.) col += reflectance * vec3(0.64, 0.135, 0.022) * bounce(world, uWarmBounce);
    if (uCoolBounce.w > 0.) col += reflectance * mix(vec3(0.02, 0.22, 0.43), vec3(0.18, 0.092, 0.014), uVenom) * bounce(world, uCoolBounce);
  }

  // ---- sun haze and god rays --------------------------------------------------------
  vec3 ray = normalize(viewRay);
  float sv = max(dot(ray, uSunView), 0.0);
  float far = smoothstep(20.0, 200.0, zc);
  float haze = (pow(sv, 3.0) * 0.2 + pow(sv, 14.0) * 0.32) * uSun.w;
  // Reduce veiling glare in front of the players and soften distant scenery.
  float distanceFog = smoothstep(9., 42., zc) * (1. - smoothstep(75., 220., zc));
  vec3 air = mix(vec3(0.255, 0.425, 0.66), uSunColor * 0.54, smoothstep(0.18, 0.86, sv));
  float horizon = 1. - smoothstep(0.02, 0.38, -ray.y);
  if (!actor) col = mix(col, air, 0.115 * distanceFog * horizon * day * clear);
  col += uSunColor * haze * (0.15 + 0.6 * far) * day * (actor ? 0.35 : 1.) * clear;
  if (uSun.z > 0.5 && sv > 0.2 && uSun.w * day > 0.01) {
    float aspect = uRes.x / uRes.y;
    vec2 toSun = (uSun.xy - vUv) * vec2(aspect, 1.0);
    float len = length(toSun);
    vec2 delta = toSun / max(len, 1e-4) * min(len, 0.5) / vec2(aspect, 1.0) / float(RAY_STEPS);
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 p = vUv + delta * jit;
    float acc = 0.0;
    float decay = 1.0;
    for (int i = 0; i < RAY_STEPS; i++) {
      acc += step(0.99999, texture2D(tDepth, clamp(p, 0.0, 1.0)).x) * decay;
      decay *= RAY_FALLOFF;
      p += delta;
    }
    float shafts = (acc / float(RAY_STEPS)) * uSun.w * day * 0.92 * smoothstep(0.2, 0.93, sv);
    col += uSunColor * shafts * (1. - 0.75 * far) * smoothstep(1., 8., zc);
  }

  // The pitch sinks back around a cast. Flames are brighter than the day,
  // so they and whoever stands in their light keep their colour.
  if (uHush.w > 0.) {
    float away = smoothstep(1.3, 7.5, distance(world, uHush.xyz));
    float own = smoothstep(0.82, 1.35, max(col.r, max(col.g, col.b)) - 0.8 * min(col.r, min(col.g, col.b)));
    col *= mix(vec3(1.), vec3(0.50, 0.49, 0.62), uHush.w * away * (1. - own));
  }

  gl_FragColor = vec4(mix(c0.rgb, col, uMix), 1.0);
#ifdef DEBUG_TAGS
  gl_FragColor = vec4(isSolid(tag) ? vec3(fract(tag * 9.7), fract(tag * 23.3), fract(tag * 41.1)) * purity(tag) : vec3(tag > 0.9 ? 0.15 : 0.0), 1.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.0, 0.0), line);
#endif
}
`;

export class AnimePass extends Pass {
  // atmos: optional { value: texture } with a fog transmittance in alpha;
  // depthRef: optional { value: depthTexture } to read the scene depth from
  // (when a pass before this one does not carry the depth on)
  constructor(camera, quality, shared, atmos = null, depthRef = null) {
    super();
    this.depthRef = depthRef;
    this.camera = camera;
    this.needsSwap = true;
    this.uniforms = {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uLine: { value: 0.9 },
      uSun: { value: new THREE.Vector4(0.5, 1.2, 0, 0) },
      uSunView: { value: new THREE.Vector3(0, 1, 0) },
      uTan: { value: new THREE.Vector2(1, 1) },
      uLensShift: { value: new THREE.Vector2() },
      uSunColor: { value: new THREE.Color(1, 0.8, 0.6) },
      uMix: { value: 1 },
      uNight: shared.uNight,
      uViewToWorld: { value: new THREE.Matrix4() },
      uContacts: shared.uContacts,
      uWarmBounce: shared.uWarmBounce,
      uVenom: shared.uVenom,
      uCoolBounce: shared.uCoolBounce,
      uHush: shared.uHush,
      uCloudNoise: shared.uNoise,
      uTime: shared.uTime,
    };
    if (atmos) this.uniforms.tAtmos = atmos;
    this.material = new THREE.ShaderMaterial({
      name: 'AnimeStyleShader',
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: {
        CONTACT_COUNT: shared.uContacts.value.length,
        RAY_STEPS: quality.tier === 'low' ? 6 : 12,
        RAY_FALLOFF: quality.tier === 'low' ? 0.80 : 0.895,
        ...(atmos ? { USE_ATMOS: 1 } : {}),
      },
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.sunStrength = 0;
  }

  setSize(w, h) {
    this.uniforms.uRes.value.set(w, h);
  }

  // dir: towards the sun; strength 0..1 (haze / rays)
  setSun(dir, color, strength) {
    this.sunDir.copy(dir);
    this.uniforms.uSunColor.value.copy(color);
    this.sunStrength = strength;
  }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depthRef?.value || readBuffer.depthTexture;
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    // the sun in view space, and where it is on screen (it may be off-screen:
    // rays still stream in from that side while it is in front)
    const cam = this.camera;
    u.uViewToWorld.value.copy(cam.matrixWorld);
    u.uSunView.value.copy(this.sunDir).transformDirection(cam.matrixWorldInverse);
    const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / (cam.zoom || 1);
    u.uTan.value.set(ty * cam.aspect, ty);
    const shift = u.uLensShift.value.set(cam.projectionMatrix.elements[8], cam.projectionMatrix.elements[9]);
    const sv = u.uSunView.value;
    const f = -sv.z;
    if (f > 0.02) {
      u.uSun.value.set((sv.x / f / u.uTan.value.x - shift.x) * 0.5 + 0.5, (sv.y / f / u.uTan.value.y - shift.y) * 0.5 + 0.5, 1, this.sunStrength);
    } else {
      u.uSun.value.set(0.5, 0.5, 0, this.sunStrength);
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
