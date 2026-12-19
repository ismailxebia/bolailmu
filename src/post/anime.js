import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { BALL_ID, TAG_STEP } from './tags.js';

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
uniform vec2 uTan;      // tan of the half field of view (x, y)
uniform vec3 uSunColor;
uniform float uMix;
varying vec2 vUv;

#define STEPS ${TAG_STEP}.0

float linZ(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
}
bool isSolid(float t) {
  return t > 0.25 && t < 0.995;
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

void main() {
  vec4 c0 = texture2D(tDiffuse, vUv);
  vec3 col = c0.rgb;
  float tag = c0.a;
  float zc = linZ(vUv);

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
    line = e * purity(tag) * step(1.5, same) * (1.0 - smoothstep(120.0, 280.0, zc));
    // A rolling ball and the centre mark can be nearly coplanar. Keep a
    // fine silhouette even when the depth threshold misses the boundary.
    if (abs(tag - ${0.5 + BALL_ID / TAG_STEP}) < 0.4 / STEPS && same < 3.5)
      col = mix(col, vec3(0.016, 0.022, 0.047), 0.84);
  }
  col = mix(col, col * vec3(0.26, 0.22, 0.3), line * uLine);

  // ---- sun haze and god rays --------------------------------------------------------
  vec3 ray = normalize(vec3((vUv * 2.0 - 1.0) * uTan, -1.0));
  float sv = max(dot(ray, uSunView), 0.0);
  float far = smoothstep(20.0, 200.0, zc);
  float haze = (pow(sv, 3.0) * 0.2 + pow(sv, 14.0) * 0.32) * uSun.w;
  col += uSunColor * haze * (0.45 + 0.55 * far);
#if RAYS
  if (uSun.z > 0.5 && uSun.w > 0.01) {
    float aspect = uRes.x / uRes.y;
    vec2 toSun = (uSun.xy - vUv) * vec2(aspect, 1.0);
    float len = length(toSun);
    vec2 delta = toSun / max(len, 1e-4) * min(len, 0.5) / vec2(aspect, 1.0) / 16.0;
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 p = vUv + delta * jit;
    float acc = 0.0;
    float decay = 1.0;
    for (int i = 0; i < 16; i++) {
      acc += step(0.99999, texture2D(tDepth, clamp(p, 0.0, 1.0)).x) * decay;
      decay *= 0.92;
      p += delta;
    }
    col += uSunColor * (acc / 16.0) * uSun.w * 0.55 * pow(sv, 2.0) * (1.0 - 0.6 * far);
  }
#endif

  gl_FragColor = vec4(mix(c0.rgb, col, uMix), 1.0);
#ifdef DEBUG_TAGS
  gl_FragColor = vec4(isSolid(tag) ? vec3(fract(tag * 9.7), fract(tag * 23.3), fract(tag * 41.1)) * purity(tag) : vec3(tag > 0.9 ? 0.15 : 0.0), 1.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.0, 0.0), line);
#endif
}
`;

export class AnimePass extends Pass {
  constructor(camera, quality) {
    super();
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
      uSunColor: { value: new THREE.Color(1, 0.8, 0.6) },
      uMix: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({
      name: 'AnimeStyleShader',
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { RAYS: quality.tier === 'low' ? 0 : 1 },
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
    u.tDepth.value = readBuffer.depthTexture;
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    // the sun in view space, and where it is on screen (it may be off-screen:
    // rays still stream in from that side while it is in front)
    const cam = this.camera;
    u.uSunView.value.copy(this.sunDir).transformDirection(cam.matrixWorldInverse);
    const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) / (cam.zoom || 1);
    u.uTan.value.set(ty * cam.aspect, ty);
    const sv = u.uSunView.value;
    const f = -sv.z;
    if (f > 0.02) {
      u.uSun.value.set((sv.x / f / u.uTan.value.x) * 0.5 + 0.5, (sv.y / f / u.uTan.value.y) * 0.5 + 0.5, 1, this.sunStrength);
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
