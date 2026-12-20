import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';

const fontUrl = new URL('../assets/goooal-font.json', import.meta.url).href;
const clamp = THREE.MathUtils.clamp;

// Exact Poptype export constants from goooal-transparent (1).html (mode: helix, preset: candy):
//   revealDur = 0.82, revealStagger = 0.14  -> revealTotal = 5*0.14 + 0.82 = 1.52 s
//   hold = 4.00 s                           -> hideStart   = 5.52 s
//   hideDur = 0.62, hideStagger = 0.09      -> hideTotal   = 5*0.09 + 0.62 = 1.07 s
//   active animation span = 1.52 + 4.00 + 1.07 = 6.59 s
export const REVEAL_DUR = 0.82;
export const REVEAL_STAGGER = 0.14;
export const HOLD_DUR = 4.0;
export const HIDE_DUR = 0.62;
export const HIDE_STAGGER = 0.09;
export const BANNER_TEXT = 'GOOOAL';
export const REVEAL_TOTAL = (BANNER_TEXT.length - 1) * REVEAL_STAGGER + REVEAL_DUR;
export const HIDE_TOTAL = (BANNER_TEXT.length - 1) * HIDE_STAGGER + HIDE_DUR;
export const BANNER_CYCLE = REVEAL_TOTAL + HOLD_DUR + HIDE_TOTAL;

const LOOP_SEC = 8;
// Matches the HTML export's non-mutating Nc(34117) output (0.3517811...) so all letters
// share the exact same direction (-1), subtle baseline lift, and gentle dynamic tilt.
const HTML_SEED = 0.35178111610002816;
const HTML_DIRECTION = HTML_SEED > 0.5 ? 1 : -1;
const HTML_BASE_LIFT = (HTML_SEED - 0.5) * 0.075;
const HTML_BASE_TILT = (HTML_SEED - 0.5) * 0.13;

// Proper mulberry32 PRNG for the radial reveal burst so particles sparkle evenly in 360°.
function makeRng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pure per-letter animation state matching Poptype's Vr() / np() / helix equations 1:1.
export function computeLetterState(order, count, tSec, time = 0) {
  let r;
  if (tSec < REVEAL_TOTAL) {
    r = clamp((tSec - order * REVEAL_STAGGER) / REVEAL_DUR, 0, 1);
  } else if (tSec < REVEAL_TOTAL + HOLD_DUR) {
    r = 1;
  } else if (tSec < BANNER_CYCLE) {
    const ht = tSec - REVEAL_TOTAL - HOLD_DUR;
    const revIdx = count - 1 - order;
    r = 1 - clamp((ht - revIdx * HIDE_STAGGER) / HIDE_DUR, 0, 1);
  } else {
    r = 0;
  }
  const visible = r > 0;
  const alpha = visible ? clamp(r / 0.34, 0, 1) : 0;
  const u = 1 - Math.pow(1 - r, 3);
  const f = 1 - u;
  const helix = f * Math.PI * 1.4;
  const rad = f * 1.45;
  const settled = clamp((r - 0.92) / 0.08, 0, 1);
  const phase = (((time % LOOP_SEC) + LOOP_SEC) % LOOP_SEC) / LOOP_SEC * Math.PI * 2;
  const floatY = Math.sin(phase + order * 0.72) * 0.026 * settled;
  const sway = Math.sin(phase + order * 0.53) * 0.009 * settled;
  const scale = 0.54 + u * 0.46 + Math.sin(Math.PI * r) * 0.025;
  const dir = HTML_DIRECTION;
  return {
    r,
    visible,
    alpha,
    scale,
    dx: dir * Math.sin(helix) * rad,
    dy: HTML_BASE_LIFT + (Math.cos(helix) - 1) * f * 0.55 - f * 0.18 + floatY,
    dz: -2.6 * f + Math.sin(helix) * f * 0.35,
    rx: 0.65 * f,
    ry: dir * Math.PI * 1.5 * f,
    rz: HTML_BASE_TILT - dir * 0.4 * f + sway,
  };
}

// Pure responsive layout math (shared with unit tests): positions GOOOAL with
// its BOTTOM EDGE (including outline & shadow) safely above the #cinema 7% bar,
// sized cleanly across desktop, tablet, mobile portrait, and short landscape.
export function computeBannerLayout(aspect, viewportH, wordW, wordH, fovDeg = 28) {
  const wide = aspect >= 1.23;
  const portrait = aspect < 0.9;
  const shortLandscape = viewportH < 500 && aspect >= 1.23;
  const targetWidthFrac = portrait ? 0.78 : shortLandscape ? 0.44 : wide ? 0.42 : 0.56;
  const maxHeightFrac = shortLandscape ? 0.175 : portrait ? 0.13 : wide ? 0.16 : 0.15;
  const bottomEdgeFrac = portrait ? 0.135 : shortLandscape ? 0.105 : 0.115;

  const halfFovTan = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
  const paddedH = wordH * 1.18; // include lavender outline + shadow margin
  const distByHeight = (paddedH * 0.5) / (maxHeightFrac * halfFovTan);
  const distByWidth = (wordW * 1.08 * 0.5) / (targetWidthFrac * halfFovTan * Math.max(aspect, 0.35));
  const dist = Math.max(distByHeight, distByWidth);
  const visibleH = 2 * dist * halfFovTan;
  const actualHFrac = paddedH / visibleH;
  const bottomFrac = bottomEdgeFrac + actualHFrac * 0.5;
  const camY = (0.5 - bottomFrac) * visibleH;
  return { dist, camY, bottomFrac, bottomEdgeFrac, actualHFrac, targetWidthFrac, maxHeightFrac, visibleH };
}

function makeCandyFaceMaterial(topColor, bottomColor, sharedPhase) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.22,
    metalness: 0.03,
    clearcoat: 1,
    clearcoatRoughness: 0.13,
    emissive: new THREE.Color('#eef4ff'),
    emissiveIntensity: 0.26,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const uniforms = {
    uTopColor: { value: topColor.clone() },
    uBottomColor: { value: bottomColor.clone() },
    uPhase: sharedPhase,
  };
  mat.userData.candyUniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCandyPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCandyPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uTopColor;\nuniform vec3 uBottomColor;\nuniform float uPhase;\nvarying vec3 vCandyPos;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float candyGrad = smoothstep(-0.78, 0.82, vCandyPos.y);
        vec3 candyBase = mix(uBottomColor, uTopColor, candyGrad);
        float glossBand = pow(0.5 + 0.5 * sin(vCandyPos.x * 1.35 + vCandyPos.y * 2.4 - uPhase * 2.0), 22.0);
        float upperGlow = smoothstep(0.1, 0.9, candyGrad) * 0.055;
        diffuseColor.rgb = candyBase + glossBand * 0.09 + upperGlow;`,
      );
  };
  mat.customProgramCacheKey = () => 'goooal-candy-face-v2';
  return mat;
}

// 3D Candy Pop "GOOOAL" banner using the extracted Lilita One TTF font and the
// exact Poptype helix reveal, hold, reverse-hide fade, and radial reveal particles,
// rendered in a transparent overlay pass after post.render().
export async function createGoalBanner(renderer) {
  const font = await new FontLoader().loadAsync(fontUrl);

  const scene = new THREE.Scene();
  const fov = 28;
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 80);

  // Soft studio lighting so clearcoat bevels gleam white and purple extrusions pop.
  scene.add(new THREE.HemisphereLight('#ffffff', '#6d4c9c', 1.75));
  const key = new THREE.DirectionalLight('#ffffff', 2.0);
  key.position.set(2, 5, 10);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#e3d4ff', 1.15);
  rim.position.set(-5, -2, 6);
  scene.add(rim);

  // Exact Poptype candy palette derived from color1 = #eef4ff and side1 = #58258f.
  const baseColor = new THREE.Color('#eef4ff');
  const sideColor = new THREE.Color('#58258f');
  const topColor = baseColor.clone().lerp(new THREE.Color('#fff8ee'), 0.52);
  const bottomColor = baseColor.clone();
  bottomColor.offsetHSL(0.015, 0.015, -0.16);
  bottomColor.lerp(sideColor, 0.12);
  const sharedPhase = { value: 0 };

  const size = 1.48; // role 0 height in goooal-transparent (1).html
  const depth = 0.36;
  const bevel = 0.06;
  const outlineScale = 1.115;
  const outlineDepth = 0.38;
  const shadowScale = 1.19;
  const tracking = size * 0.055;

  const letters = [];
  const wordGroup = new THREE.Group();
  scene.add(wordGroup);
  const allMaterials = [];

  let cursor = 0;
  for (let i = 0; i < BANNER_TEXT.length; i++) {
    const ch = BANNER_TEXT[i];
    const geo = new TextGeometry(ch, {
      font,
      size,
      depth,
      curveSegments: 7,
      bevelEnabled: true,
      bevelThickness: bevel * 0.8,
      bevelSize: bevel,
      bevelSegments: 4,
    });
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const lw = Math.max(0.2, bb.max.x - bb.min.x);
    // Keep z pivot at 0 (back face), matching HTML Or() translate(-(min+max)/2, ..., 0).
    geo.translate(-(bb.min.x + bb.max.x) * 0.5, -(bb.min.y + bb.max.y) * 0.5, 0);

    const faceMat = makeCandyFaceMaterial(topColor, bottomColor, sharedPhase);
    const sideMat = new THREE.MeshPhysicalMaterial({
      color: '#58258f',
      roughness: 0.22,
      metalness: 0.03,
      clearcoat: 1,
      clearcoatRoughness: 0.13,
      emissive: '#210b3c',
      emissiveIntensity: 0.18,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    const outlineMat = new THREE.MeshPhysicalMaterial({
      color: '#cbb0f4',
      roughness: 0.22,
      metalness: 0.03,
      clearcoat: 1,
      clearcoatRoughness: 0.13,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    const shadowMat = new THREE.MeshBasicMaterial({
      color: '#210b3c',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    const materials = [faceMat, sideMat, outlineMat, shadowMat];
    allMaterials.push(...materials);

    const group = new THREE.Group();
    const shadMesh = new THREE.Mesh(geo, shadowMat);
    shadMesh.scale.set(shadowScale, shadowScale, 1);
    shadMesh.position.z = -depth * 0.78;
    shadMesh.renderOrder = 1;
    group.add(shadMesh);

    const outMesh = new THREE.Mesh(geo, outlineMat);
    outMesh.scale.set(outlineScale, outlineScale, 1);
    outMesh.position.z = -depth * outlineDepth;
    outMesh.renderOrder = 2;
    group.add(outMesh);

    const frontMesh = new THREE.Mesh(geo, [faceMat, sideMat]);
    frontMesh.renderOrder = 3;
    group.add(frontMesh);

    const advance = lw + tracking;
    const baseX = cursor + advance * 0.5;
    cursor += advance;
    group.position.set(baseX, HTML_BASE_LIFT, 0);
    wordGroup.add(group);
    letters.push({
      group,
      geometry: geo,
      materials,
      baseX,
      baseY: 0,
      order: i,
      start: i * REVEAL_STAGGER,
    });
  }
  const totalW = Math.max(3.2, cursor);
  const wordH = size * 1.18;
  for (const L of letters) {
    L.baseX -= totalW * 0.5;
    L.group.position.x = L.baseX;
  }

  // Exact Poptype reveal burst particles (HT(): 11 lavender/gold sparks per letter).
  const rng = makeRng(982451);
  const pPos = [];
  const pVel = [];
  const pStart = [];
  const pSeed = [];
  for (const L of letters) {
    for (let k = 0; k < 11; k++) {
      const a = rng() * Math.PI * 2;
      const spd = 0.65 + rng() * 1.35;
      pPos.push(L.baseX, L.baseY + HTML_BASE_LIFT, 0.55);
      pVel.push(Math.cos(a) * spd, Math.sin(a) * spd + 0.45, 0.15 + rng() * 0.55);
      pStart.push(L.start);
      pSeed.push(rng());
    }
  }
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  sparkGeo.setAttribute('aVelocity', new THREE.Float32BufferAttribute(pVel, 3));
  sparkGeo.setAttribute('aStart', new THREE.Float32BufferAttribute(pStart, 1));
  sparkGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(pSeed, 1));
  const sparkMat = new THREE.ShaderMaterial({
    uniforms: {
      uRevealTime: { value: 0 },
      uPixelRatio: { value: Math.max(1, renderer.getPixelRatio?.() || 1) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      attribute vec3 aVelocity;
      attribute float aStart;
      attribute float aSeed;
      uniform float uRevealTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        float age = uRevealTime - aStart;
        float life = 0.62;
        float alive = step(0.0, age) * step(age, life);
        float t = clamp(age, 0.0, life);
        vec3 p = position + aVelocity * t;
        p.y -= 2.1 * t * t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (7.0 + aSeed * 9.0) * uPixelRatio * (12.0 / max(-mv.z, 0.5)) * (1.0 - t / life) * alive;
        vAlpha = (1.0 - t / life) * alive;
        vSeed = aSeed;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float core = smoothstep(0.48, 0.06, d);
        vec3 warm = mix(vec3(0.78, 0.62, 1.0), vec3(1.0, 0.74, 0.24), step(0.55, vSeed));
        gl_FragColor = vec4(warm, core * vAlpha * 0.9);
      }
    `,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  sparks.renderOrder = 8;
  scene.add(sparks);

  const compile = () => renderer.compileAsync(scene, camera);

  function render(progress, time = 0) {
    if (progress < 0 || progress > 1) return;
    const w = Math.max(1, renderer.domElement.clientWidth || renderer.domElement.width);
    const h = Math.max(1, renderer.domElement.clientHeight || renderer.domElement.height);
    const aspect = w / h;
    const layout = computeBannerLayout(aspect, h, totalW, wordH, fov);
    camera.aspect = aspect;
    camera.position.set(0, layout.camY, layout.dist);
    camera.lookAt(0, layout.camY, 0);
    camera.updateProjectionMatrix();

    const tSec = progress * BANNER_CYCLE;
    sharedPhase.value = (((time % LOOP_SEC) + LOOP_SEC) % LOOP_SEC) / LOOP_SEC * Math.PI * 2;
    sparkMat.uniforms.uPixelRatio.value = Math.max(1, renderer.getPixelRatio?.() || 1);
    sparkMat.uniforms.uRevealTime.value = Math.min(tSec, REVEAL_TOTAL);
    sparks.visible = tSec < REVEAL_TOTAL;

    for (const L of letters) {
      const s = computeLetterState(L.order, letters.length, tSec, time);
      L.group.visible = s.visible;
      if (!s.visible) continue;
      const write = s.alpha >= 0.999;
      for (let m = 0; m < L.materials.length; m++) {
        const mat = L.materials[m];
        mat.opacity = m === 3 ? s.alpha * 0.36 : s.alpha;
        mat.depthWrite = m === 3 ? false : write;
      }
      L.group.scale.setScalar(s.scale);
      L.group.position.set(L.baseX + s.dx, L.baseY + s.dy, s.dz);
      L.group.rotation.set(s.rx, s.ry, s.rz);
    }

    const autoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
    } finally {
      renderer.autoClear = autoClear;
    }
  }

  function dispose() {
    for (const L of letters) L.geometry.dispose();
    for (const mat of allMaterials) mat.dispose();
    sparkGeo.dispose();
    sparkMat.dispose();
  }

  return { compile, render, dispose, totalW, wordH };
}
