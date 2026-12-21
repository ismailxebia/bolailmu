import * as THREE from 'three';
import { cutVertex, cutFragment } from '../shaders/cutIn.js';

import { roster } from './roster.js';
const titleUrl = new URL('../assets/sharky-shot.webp', import.meta.url).href;

// Render the slanted enamel wordmark once, then share the tear shader
// and animated highlight with the original cut-in.
function wordmark(name, snake) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  ctx.translate(540, 189);
  ctx.rotate(-0.09);
  ctx.transform(1, 0, -0.21, 1, 0, 0);
  ctx.font = '1000 172px "Arial Black", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.scale(890 / ctx.measureText(name).width, 1.24);
  const metal = ctx.createLinearGradient(0, -78, 0, 60);
  const stops = snake ? ['#fffdc5','#fff675','#ffc120','#ff8e09','#ffe95f'] : ['#fffbd9','#ffd683','#ff8c24','#ff3523','#ffb21e'];
  [0,.38,.47,.48,1].forEach((x,i) => metal.addColorStop(x, stops[i]));
  const rim = snake ? '#9dff67' : '#ffbc2f';
  for (const [dy, size, color] of [[18,39,rim],[18,34,'#071427'],[11,27,snake?'#03824e':'#9d1633'],[0,21,'#051529'],[-2,7,'#fffbd1']]) {
    ctx.lineWidth = size;
    ctx.strokeStyle = color;
    ctx.strokeText(name, 0, dy);
  }
  ctx.fillStyle = metal;
  ctx.fillText(name, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

// One transparent pass on the existing canvas. Upload both images while
// loading the map so the first held frame can show the face immediately.
export async function createCutIn(renderer, noise, hero = 'player') {
  const custom = hero !== 'player';
  const snake = hero === 'ujang';
  const loader = new THREE.TextureLoader();
  const [portrait, title] = await Promise.all([
    loader.loadAsync(roster[hero].portrait),
    custom ? wordmark(roster[hero].skill.toUpperCase(), snake) : loader.loadAsync(titleUrl),
  ]);
  title.premultiplyAlpha = true;
  renderer.initTexture(portrait);
  renderer.initTexture(title);
  const uniforms = {
    uNoise: { value: noise },
    uPortrait: { value: portrait },
    uCrop: { value: new THREE.Vector3(custom ? 0.54 : 0.62, custom ? 0.425 : 0.455, portrait.image.width / portrait.image.height) },
    uGlint: { value: new THREE.Vector3(...(snake ? [0.73,1,0.08] : custom ? [1,0.79,0.12] : [0.19,0.91,1])) },
    uBase: { value: new THREE.Vector3(...(snake ? [0.01,0.77,0.28] : custom ? [1,0.06,0.01] : [0.016,0.3,0.95])) },
    uTitle: { value: title },
    uProgress: { value: 0 },
    uAspect: { value: 1 },
    uLeft: { value: 0 },
    uWide: { value: false },
  };
  const material = new THREE.ShaderMaterial({
    name: roster[hero].skill,
    vertexShader: cutVertex,
    fragmentShader: cutFragment,
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
  });
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  panel.frustumCulled = false;

  return {
    compile: () => renderer.compileAsync(panel, camera),
    render(progress, left, wide) {
      if (progress < 0) return;
      uniforms.uProgress.value = progress;
      uniforms.uAspect.value = renderer.domElement.width / renderer.domElement.height;
      uniforms.uLeft.value = left ? 1 : 0;
      uniforms.uWide.value = wide;
      const autoClear = renderer.autoClear;
      try {
        renderer.autoClear = false;
        renderer.render(panel, camera);
      } finally {
        renderer.autoClear = autoClear;
      }
    },
    dispose() {
      portrait.dispose();
      title.dispose();
      material.dispose();
      panel.geometry.dispose();
    },
  };
}
