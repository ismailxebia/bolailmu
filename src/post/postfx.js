import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AnimePass } from './anime.js';

// Colour grade in linear HDR, done inside the output pass right before tone
// mapping (one full-screen pass instead of two): cool shadows, warm
// highlights, a small blue lift in the darks, contrast and a soft vignette.
const GRADE_PARS = /* glsl */ `
uniform vec3 uShadowTint;
uniform vec3 uHighTint;
uniform vec3 uLift;
uniform float uSaturation;
uniform float uContrast;
uniform float uVignette;
`;

const GRADE_MAIN = /* glsl */ `
  gl_FragColor = texture2D( tDiffuse, vUv );
  {
    vec3 c = max( gl_FragColor.rgb, 0.0 );
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c *= mix( uShadowTint, uHighTint, smoothstep( 0.03, 0.55, l ) );
    c += uLift * ( 1.0 - smoothstep( 0.0, 0.32, l ) );
    l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = max( mix( vec3( l ), c, uSaturation ), 0.0 );
    c = 0.18 * pow( c / 0.18, vec3( uContrast ) );
    vec2 d = ( vUv - 0.5 ) * vec2( 1.0, 1.12 );
    c *= 1.0 - smoothstep( 0.32, 0.92, length( d ) ) * uVignette;
    gl_FragColor.rgb = c;
    // the scene's alpha holds object tags (post/tags.js), not opacity
    gl_FragColor.a = 1.0;
  }
`;

class GradeOutputPass extends OutputPass {
  constructor() {
    super();
    Object.assign(this.uniforms, {
      uShadowTint: { value: new THREE.Vector3(0.9, 1.0, 1.07) },
      uHighTint: { value: new THREE.Vector3(1.05, 1.02, 0.95) },
      uLift: { value: new THREE.Vector3(0.01, 0.016, 0.019) },
      uSaturation: { value: 1.0 },
      uContrast: { value: 1.05 },
      uVignette: { value: 0.32 },
    });
    const fs = this.material.fragmentShader;
    const pars = 'uniform sampler2D tDiffuse;';
    const main = 'gl_FragColor = texture2D( tDiffuse, vUv );';
    if (fs.includes(pars) && fs.includes(main)) {
      this.material.fragmentShader = fs.replace(pars, pars + GRADE_PARS).replace(main, GRADE_MAIN);
      this.material.name = 'GradeOutputShader';
    } else {
      console.warn('[post] OutputShader layout changed; colour grade disabled');
    }
  }
}

// style: 'normal' or 'anime' (line art on object borders, sun haze, bloom);
// the switch fades over ~0.6 s and the anime passes are skipped when off.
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

  composer.addPass(new RenderPass(scene, camera));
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
  const grade = new GradeOutputPass();
  composer.addPass(grade);

  let style = 'normal';
  let mix = 0;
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
    grade.uniforms.uContrast.value = 1.05 + 0.03 * mix;
    grade.uniforms.uVignette.value = 0.32 - 0.08 * mix;
    if (bloom) {
      const a = BLOOM.normal;
      const b = BLOOM.anime;
      bloom.strength = THREE.MathUtils.lerp(quality.bloom ? a.strength : 0, animeBloom ? b.strength : 0, mix);
      bloom.enabled = bloom.strength > 0.001;
      bloom.radius = THREE.MathUtils.lerp(a.radius, b.radius, mix);
      bloom.threshold = THREE.MathUtils.lerp(a.threshold, b.threshold, mix);
    }
  }

  return {
    composer,
    grade,
    bloom,
    anime,
    get style() {
      return style;
    },
    setStyle(name, instant = false) {
      style = name === 'anime' ? 'anime' : 'normal';
      if (instant) {
        mix = style === 'anime' ? 1 : 0;
        applyMix();
      }
    },
    setSize(w, h, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(w, h);
    },
    render(dt) {
      const goal = style === 'anime' ? 1 : 0;
      if (mix !== goal) {
        mix += Math.sign(goal - mix) * Math.min(Math.abs(goal - mix), dt / 0.6);
        applyMix();
      }
      if (warm > 0) {
        warm--;
        anime.enabled = true;
        if (bloom && animeBloom) bloom.enabled = true;
        composer.render(dt);
        applyMix();
        return;
      }
      composer.render(dt);
    },
    dispose() {
      anime.dispose();
      bloom?.dispose();
      grade.dispose();
      composer.dispose();
      rt.depthTexture?.dispose();
    },
  };
}
