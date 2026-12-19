import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AnimePass } from './anime.js';
import { WatercolorPrep, WATER_PARS, createWaterUniforms } from './watercolor.js';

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
${WATER_PARS}
`;

// (the scene's alpha holds object tags, post/tags.js, not opacity)
const GRADE_MAIN = /* glsl */ `gl_FragColor = vec4(gradeColor(texture2D(tDiffuse, vUv).rgb, vUv), 1.0);`;
const WATER_MAIN = /* glsl */ `
  if (uWMix > 0.001) gl_FragColor.rgb = watercolor(gl_FragColor.rgb);
`;

class GradeOutputPass extends OutputPass {
  constructor(camera) {
    super();
    Object.assign(this.uniforms, {
      uShadowTint: { value: new THREE.Vector3(0.9, 1.0, 1.07) },
      uHighTint: { value: new THREE.Vector3(1.05, 1.02, 0.95) },
      uLift: { value: new THREE.Vector3(0.01, 0.016, 0.019) },
      uSaturation: { value: 1.0 },
      uContrast: { value: 1.05 },
      uVignette: { value: 0.32 },
      ...createWaterUniforms(camera),
    });
    const fs = this.material.fragmentShader;
    const pars = 'varying vec2 vUv;';
    const main = 'gl_FragColor = texture2D( tDiffuse, vUv );';
    const end = fs.lastIndexOf('}');
    if (fs.includes(pars) && fs.includes(main) && end > 0) {
      this.material.fragmentShader = (fs.slice(0, end) + WATER_MAIN + fs.slice(end))
        .replace(pars, pars + GRADE_PARS)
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

// style: 'normal', 'anime' (line art on object borders, sun haze, bloom) or
// 'watercolor' (painted on paper, inside the grade pass, see watercolor.js);
// the switch fades over ~0.6 s and a style's passes are skipped when off.
export const STYLE_NAMES = ['normal', 'anime', 'watercolor'];
export function createPost(renderer, scene, camera, quality) {
  const size = renderer.getSize(new THREE.Vector2());
  const ext = renderer.extensions;
  const halfFloat = ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float');
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    samples: quality.msaa,
    // the anime pass reads scene depth (line art, sky mask for sun rays)
    depthTexture: new THREE.DepthTexture(size.x, size.y),
  });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(size.x, size.y);

  const scenePass = new RenderPass(scene, camera);
  // remember which target the scene went into: the watercolour painting reads
  // its depth and object tags in the grade pass
  const sceneRef = { target: null };
  const renderScene = scenePass.render.bind(scenePass);
  scenePass.render = (r, w, read, ...rest) => {
    sceneRef.target = read;
    renderScene(r, w, read, ...rest);
  };
  composer.addPass(scenePass);
  const anime = new AnimePass(camera, quality);
  anime.enabled = false;
  composer.addPass(anime);
  let bloom = null;
  // normal style: optional subtle bloom (quality.bloom); anime style: a
  // stronger, wider bloom on the high tier only
  const animeBloom = quality.tier === 'high';
  if (quality.bloom || animeBloom) {
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.16, 0.6, 0.95);
    bloom.enabled = !!quality.bloom;
    // a soft glow needs no detail: run the bloom chain at half resolution
    const fullSetSize = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => fullSetSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    bloom.setSize(size.x, size.y);
    composer.addPass(bloom);
  }
  const grade = new GradeOutputPass(camera);
  // watercolour: a quarter-resolution blur before the grade; the painting
  // itself is part of the grade pass (no extra full-screen pass)
  const prep = new WatercolorPrep(camera, sceneRef, grade.uniforms);
  prep.enabled = false;
  composer.addPass(prep);
  composer.addPass(grade);
  grade.uniforms.uGaps.value = quality.tier === 'low' ? 0 : 1;
  // the uniforms of the watercolour look (art direction, night)
  const water = { uniforms: grade.uniforms, prep };

  let style = 'normal';
  // fade of each special style (0..1); they cross-fade, so mix + wmix <= 1
  let mix = 0;
  let wmix = 0;
  // render the anime passes (invisibly) for the first frames so their shaders
  // are compiled before the player first switches style
  let warm = 2;
  const BLOOM = {
    normal: { strength: 0.16, radius: 0.6, threshold: 0.95 },
    anime: { strength: 0.24, radius: 0.62, threshold: 1.0 },
  };
  function applyMix() {
    anime.uniforms.uMix.value = mix;
    anime.enabled = mix > 0.001;
    water.uniforms.uWMix.value = wmix;
    prep.enabled = wmix > 0.001 && grade.ok;
    // the paint has its own contrast and margins: no vignette under it
    grade.uniforms.uContrast.value = 1.05 + 0.03 * mix - 0.02 * wmix;
    grade.uniforms.uVignette.value = 0.32 - 0.08 * mix - 0.32 * wmix;
    if (bloom) {
      const a = BLOOM.normal;
      const b = BLOOM.anime;
      // watercolour has no glow
      const k = mix / Math.max(1e-6, 1 - wmix);
      bloom.strength = THREE.MathUtils.lerp(quality.bloom ? a.strength : 0, animeBloom ? b.strength : 0, Math.min(1, k)) * (1 - wmix);
      bloom.enabled = bloom.strength > 0.001;
      bloom.radius = THREE.MathUtils.lerp(a.radius, b.radius, mix);
      bloom.threshold = THREE.MathUtils.lerp(a.threshold, b.threshold, mix);
    }
    // the object tags in the scene image survive unless the bloom is drawn
    // onto that very image (with the anime pass on, it goes onto the copy)
    water.uniforms.uTags.value = anime.enabled || !bloom?.enabled ? 1 : 0;
  }

  return {
    composer,
    grade,
    bloom,
    anime,
    water,
    get style() {
      return style;
    },
    setStyle(name, instant = false) {
      style = STYLE_NAMES.includes(name) ? name : 'normal';
      if (instant) {
        mix = style === 'anime' ? 1 : 0;
        wmix = style === 'watercolor' ? 1 : 0;
        applyMix();
      }
    },
    setSize(w, h, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(w, h);
    },
    render(dt) {
      const goal = style === 'anime' ? 1 : 0;
      const wgoal = style === 'watercolor' ? 1 : 0;
      if (mix !== goal || wmix !== wgoal) {
        const step = dt / 0.6;
        mix += Math.sign(goal - mix) * Math.min(Math.abs(goal - mix), step);
        wmix += Math.sign(wgoal - wmix) * Math.min(Math.abs(wgoal - wmix), step);
        applyMix();
      }
      if (warm > 0) {
        warm--;
        anime.enabled = true;
        prep.enabled = true;
        if (bloom && animeBloom) bloom.enabled = true;
        composer.render(dt);
        applyMix();
        return;
      }
      composer.render(dt);
    },
    dispose() {
      anime.dispose();
      prep.dispose();
      bloom?.dispose();
      grade.dispose();
      composer.dispose();
      rt.depthTexture?.dispose();
    },
  };
}
