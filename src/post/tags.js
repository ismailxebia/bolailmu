import * as THREE from 'three';

// Object tags for the anime line art, written into the alpha channel of the
// scene's colour target (no extra render pass): every opaque material writes
//   0              "soft": grass, rice, leaves, crowns, far hills — never outlined
//   0.5 + id/128   a solid material (id 1..63): outlines on its silhouette and
//                  where it meets a different material (roof/wall, shirt/skin)
// The sky writes 1. Transparent materials keep their alpha (it is blended), and
// so do alpha-to-coverage leaves (their alpha is the coverage): that alpha is
// ~1 inside a leaf, which the line pass treats like sky (no lines).
export const TAG_STEP = 128;

const SOFT = new Set([
  'grass',
  'rice',
  'bamboo-leaves',
  'foliage',
  'far-trees',
  'palm-fronds',
  'garden-plants',
  'tufts',
  'reeds',
  'flowers',
  'mountains',
  'pollen',
  // Lapangan Desa Penari
  'makam-leaves',
  'kelambu',
  'aerial-roots',
  // Pesisir
  'pandan-leaves',
  'ketapang-leaves',
  'katang',
  'katang-flowers',
  'washing',
  'drying-nets',
  'ikan-asin',
  'sea',
  // Kebun Teh
  'tea',
  'fern-fronds',
]);
// one shared id, so terrain pieces never outline each other
const TERRAIN = new Set(['ground', 'quake-terrain', 'river-banks', 'dikes', 'paving', 'sidewalk', 'street-ground']);
export const TERRAIN_ID = 1;
// Reserve the top of the solid range for gameplay silhouettes. Watercolour
// can protect them from wet edges without another mask texture or draw.
export const ACTOR_ID = 48;
export const BALL_ID = 63;
const ACTORS = new Set(['player', 'ujang', 'opponent', 'keeper', 'ally-keeper']);

const PATCHED = new WeakMap(); // material -> tag uniform

function classify(obj, root) {
  for (let o = obj; o && o !== root; o = o.parent) {
    if (o.name === 'ball') return 'ball';
    if (ACTORS.has(o.name)) return 'actor';
    if (SOFT.has(o.name)) return 'soft';
    if (TERRAIN.has(o.name)) return 'terrain';
  }
  return 'solid';
}

function patch(material, value) {
  const prevOBC = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  // the default key is the source of onBeforeCompile: keep the original one,
  // or every material wrapped here would share one key
  const usesDefault = prevKey === THREE.Material.prototype.customProgramCacheKey;
  const baseKey = usesDefault ? prevOBC.toString() : null;
  const uniform = { value };
  material.onBeforeCompile = function (shader, renderer) {
    prevOBC.call(this, shader, renderer);
    const fs = shader.fragmentShader;
    const end = fs.lastIndexOf('}');
    if (end < 0) return;
    shader.uniforms.uObjTag = uniform;
    shader.fragmentShader = 'uniform float uObjTag;\n' + fs.slice(0, end) + '  gl_FragColor.a = uObjTag;\n' + fs.slice(end);
  };
  material.customProgramCacheKey = function () {
    return (usesDefault ? baseKey : prevKey.call(this)) + '|objtag';
  };
  material.needsUpdate = true;
  PATCHED.set(material, uniform);
}

// Transparent things (water, nets, glows, pollen) blend their colour as before
// but leave the alpha channel — the tags of what is behind them — untouched.
function keepAlpha(m) {
  if (m.blending === THREE.NormalBlending && !m.premultipliedAlpha) {
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.SrcAlphaFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
  } else if (m.blending === THREE.AdditiveBlending && !m.premultipliedAlpha) {
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.SrcAlphaFactor;
    m.blendDst = THREE.OneFactor;
  } else if (m.blending !== THREE.CustomBlending) {
    return;
  }
  m.blendEquation = THREE.AddEquation;
  m.blendEquationAlpha = THREE.AddEquation;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
}

// Tags every opaque material in the scene; safe to call again (new objects).
export function tagScene(scene) {
  const ids = new Map();
  let next = 2, actor = ACTOR_ID;
  scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine && !o.isSprite) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (o.isPoints || o.isLine || o.isSprite) {
      for (const m of mats) if (m?.transparent) keepAlpha(m);
      return;
    }
    const cls = classify(o, scene);
    for (const m of mats) {
      if (!m) continue;
      if (m.transparent) {
        keepAlpha(m);
        continue;
      }
      if (m.alphaToCoverage || m.isRawShaderMaterial || m.depthWrite === false) continue;
      let value;
      if (cls === 'soft') value = 0;
      else if (cls === 'terrain') value = 0.5 + TERRAIN_ID / TAG_STEP;
      else if (cls === 'ball') value = 0.5 + BALL_ID / TAG_STEP;
      else {
        if (!ids.has(m)) {
          if (cls === 'actor') {
            ids.set(m, actor++);
            if (actor === BALL_ID) actor = ACTOR_ID;
          } else {
            ids.set(m, next++);
            if (next === ACTOR_ID) next = 2;
          }
        }
        value = 0.5 + ids.get(m) / TAG_STEP;
      }
      const u = PATCHED.get(m);
      if (u) u.value = value;
      else patch(m, value);
    }
  });
}
