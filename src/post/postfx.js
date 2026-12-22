import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { DEFAULT_STYLE, STYLE_NAMES } from '../core/styles.js';
import { WaterPass } from './water.js';

// Colour grade in linear HDR, done inside the output pass right before tone
// mapping (one full-screen pass instead of two): cool shadows, warm
// highlights, a small blue lift in the darks, contrast and a soft vignette.
// The watercolour painting (watercolor.js) runs in this same pass, after the
// tone mapping, when that style is on.
const GRADE_PARS = /* glsl */ `
uniform vec3 uShadowTint;
uniform vec3 uHighTint;
uniform vec3 uLift;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;

vec3 gradeColor(vec3 c, vec2 uv) {
  c = max(c, 0.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(uShadowTint, uHighTint, smoothstep(0.03, 0.55, l));
  c += uLift * (1.0 - smoothstep(0.0, 0.32, l));
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, uSaturation), 0.0);
  c = 0.18 * pow(c / 0.18, vec3(uContrast));
  vec2 d = (uv - 0.5) * vec2(1.0, 1.12);
  return c * (1.0 - smoothstep(0.32, 0.92, length(d)) * uVignette);
}

`;
const PAINT_PARS = /* glsl */ `
// grade + tone mapping + output encoding of any HDR sample
vec3 wcPresent(vec3 c, vec2 uv) {
  c = gradeColor(c, uv);
#if defined( LINEAR_TONE_MAPPING )
  c = LinearToneMapping(c);
#elif defined( REINHARD_TONE_MAPPING )
  c = ReinhardToneMapping(c);
#elif defined( CINEON_TONE_MAPPING )
  c = CineonToneMapping(c);
#elif defined( ACES_FILMIC_TONE_MAPPING )
  c = ACESFilmicToneMapping(c);
#elif defined( AGX_TONE_MAPPING )
  c = AgXToneMapping(c);
#elif defined( NEUTRAL_TONE_MAPPING )
  c = NeutralToneMapping(c);
#endif
#ifdef SRGB_TRANSFER
  c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
#endif
  return c;
}
`;

// (the scene's alpha holds object tags, post/tags.js, not opacity)
const GRADE_MAIN = /* glsl */ `gl_FragColor = vec4(gradeColor(texture2D(tDiffuse, vUv).rgb, vUv), 1.0);`;
const WATER_MAIN = /* glsl */ `
  if (uWMix > 0.001) gl_FragColor.rgb = watercolor(gl_FragColor.rgb);
`;

class GradeOutputPass extends OutputPass {
  constructor(camera, watercolor) {
    super();
    Object.assign(this.uniforms, {
      uShadowTint: { value: new THREE.Vector3(0.9, 1.0, 1.07) },
      uHighTint: { value: new THREE.Vector3(1.05, 1.02, 0.95) },
      uLift: { value: new THREE.Vector3(0.01, 0.016, 0.019) },
      uSaturation: { value: 1.0 },
      uContrast: { value: 1.05 },
      uVignette: { value: 0.32 },
      ...(watercolor ? watercolor.createWaterUniforms(camera) : {}),
    });
    const fs = this.material.fragmentShader;
    const pars = 'varying vec2 vUv;';
    const main = 'gl_FragColor = texture2D( tDiffuse, vUv );';
    const end = fs.lastIndexOf('}');
    if (fs.includes(pars) && fs.includes(main) && end > 0) {
      this.material.fragmentShader = (watercolor ? fs.slice(0, end) + WATER_MAIN + fs.slice(end) : fs)
        .replace(pars, pars + GRADE_PARS + (watercolor ? PAINT_PARS + watercolor.WATER_PARS : ''))
        .replace(main, GRADE_MAIN);
      // OutputPass is a raw shader (GLSL ES 1.0); the painting needs GLSL 3
      // (dFdx, textureLod, modf), so convert it the way three does for its own
      const m = this.material;
      m.glslVersion = THREE.GLSL3;
      m.vertexShader = m.vertexShader.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, 'out');
      m.fragmentShader = m.fragmentShader
        .replace(/\bvarying\b/g, 'in')
        .replace(
          'precision highp float;',
          'precision highp float;\nlayout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\n#define texture2D texture\n'
        );
      m.name = 'GradeOutputShader';
      this.ok = m.fragmentShader.includes('pc_fragColor');
    } else {
      console.warn('[post] OutputShader layout changed; colour grade and watercolour disabled');
      this.ok = false;
    }
  }
}

// Exactly one pipeline owns the targets, shaders and auxiliary textures.
// A style change is a cut, with no hidden warm-up or cross-rendering.
// atmosphere (optional, from the map): { createPass(camera, quality) } — a pass
// run right after the scene render, before the style passes (the tea estate's
// volumetric fog). It needs the scene depth, so the targets get a depth texture.
export async function createPost(renderer, scene, camera, quality, env, shared, initial, atmosphere = null) {
  const ext = renderer.extensions;
  const type = ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float')
    ? THREE.HalfFloatType : THREE.UnsignedByteType;
  let active;
  let generation = 0;
  async function setStyle(name) {
    const id = ++generation;
    const style = STYLE_NAMES.includes(name) ? name : DEFAULT_STYLE;
    if (active?.style === style) return false;
    const bloom = style === 'anime' ? quality.tier === 'high' : style === 'normal' && quality.bloom;
    // Keep the current frame loop alive during downloads. A later selection
    // or a map teardown invalidates this request before it can allocate.
    const [effect, glow] = await Promise.all([
      style === 'pixel' ? import('./pixel.js')
        : style === 'anime' ? import('./anime.js')
          : style === 'watercolor' ? import('./watercolor.js') : null,
      bloom ? import('three/addons/postprocessing/UnrealBloomPass.js') : null,
    ]);
    if (id !== generation) return false;
    const next = style === 'pixel'
      ? effect.createPixelRenderer(renderer, scene, camera, quality, env, shared, type)
      : createComposer(renderer, scene, camera, quality, style, type, effect, glow, shared, atmosphere);
    active?.dispose();
    active = next;
    env.setStyle(style);
    return true;
  }
  try {
    await setStyle(initial);
  } catch (error) {
    // A failed optional download must not prevent the match from starting.
    console.warn('[post] Could not load initial style, using Normal', error);
    await setStyle('normal');
  }
  return {
    get style() { return active.style; },
    get target() { return active.target; },
    get scale() { return active.scale; },
    get composer() { return active.composer; },
    setStyle,
    setSize() { active.setSize(); },
    render(dt, focus) { active.render(dt, focus, env.state); },
    dispose() { generation++; active.dispose(); },
  };
}

function createComposer(renderer, scene, camera, quality, style, type, effect, glow, shared, atmosphere) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const ink = style === 'anime';
  const paint = style === 'watercolor';
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
    type, samples: quality.msaa, depthTexture: new THREE.DepthTexture(size.x, size.y),
  });
  const composer = new EffectComposer(renderer, rt);
  // Only the scene has edges to smooth. The passes after it fill the screen,
  // so they hand their picture on in buffers without samples of their own. A
  // pass may still read the depth of the one before last, never write to it.
  composer.renderTarget2.samples = 0;
  const spare = composer.renderTarget2.clone();
  const chain = [composer.renderTarget2, spare, rt];
  let turn = 0;
  composer.swapBuffers = () => {
    composer.readBuffer = composer.writeBuffer;
    composer.writeBuffer = chain[++turn % 3];
  };
  // Use the actual integer drawing buffer size even at fractional DPR.
  composer.setPixelRatio(1);
  composer.addPass(new RenderPass(scene, camera));
  // Before the fog, the ink lines and the bloom, which treat it as part of
  // the scene. Skipped while the pitch is dry.
  const water = new WaterPass(camera, quality, shared, type);
  composer.addPass(water);
  const air = atmosphere ? atmosphere.createPass(camera, quality, { writeDepth: paint }) : null;
  if (air) composer.addPass(air);
  const anime = ink ? new effect.AnimePass(camera, quality, shared, air?.transmittance, air?.sceneDepth) : null;
  const glowDir = new THREE.Vector3();
  if (anime) {
    anime.uniforms.uMix.value = 1;
    composer.addPass(anime);
  }
  let bloom;
  if (glow) {
    bloom = new glow.UnrealBloomPass(size, ...(ink ? [0.24, 0.62, 1] : [0.16, 0.6, 0.95]));
    const fullSetSize = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => fullSetSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    composer.addPass(bloom);
  }
  const grade = new GradeOutputPass(camera, paint ? effect : null);
  const u = grade.uniforms;
  u.uContrast.value = ink ? 1.08 : paint ? 1.03 : 1.05;
  u.uVignette.value = ink ? 0.24 : paint ? 0 : 0.32;
  if (paint && grade.ok) {
    u.uWMix.value = 1;
    u.uGaps.value = quality.tier === 'low' ? 0 : 1;
    composer.addPass(new effect.WatercolorPrep(camera, u));
  }
  composer.addPass(grade);

  return {
    style, composer, target: rt, scale: 1,
    setSize() {
      renderer.getDrawingBufferSize(size);
      composer.setSize(size.x, size.y);
      spare.setSize(size.x, size.y);
    },
    render(dt, focus, s) {
      if (anime) {
        glowDir.set(s.sunDir.x, Math.max(s.sunDir.y, 0.2), -Math.abs(s.sunDir.z)).normalize();
        anime.setSun(glowDir, s.sunColor, s.haze);
      }
      u.uShadowTint.value.copy(s.shadowTint);
      u.uHighTint.value.copy(s.highTint);
      u.uLift.value.copy(s.lift);
      u.uSaturation.value = s.saturation;
      if (paint) u.uNight.value = s.night;
      water.enabled = water.active;
      turn = 0;
      composer.readBuffer = rt;
      composer.writeBuffer = chain[0];
      composer.render(dt);
    },
    dispose() {
      // Three r187's bloom cleanup omits the luminosity extraction material.
      bloom?.materialHighPassFilter.dispose();
      for (const pass of composer.passes) pass.dispose();
      composer.dispose();
      spare.dispose();
    },
  };
}
