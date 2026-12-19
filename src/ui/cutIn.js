import * as THREE from 'three';
import { cutVertex, cutFragment } from '../shaders/cutIn.js';

const portraitUrl = new URL('../assets/hiu-air.jpg', import.meta.url).href;
const titleUrl = new URL('../assets/sharky-shot.webp', import.meta.url).href;

// One transparent pass on the existing canvas. Upload both images while
// loading the map so the first held frame can show the face immediately.
export async function createCutIn(renderer, noise) {
  const loader = new THREE.TextureLoader();
  const [portrait, title] = await Promise.all([
    loader.loadAsync(portraitUrl),
    loader.loadAsync(titleUrl),
  ]);
  title.premultiplyAlpha = true;
  renderer.initTexture(portrait);
  renderer.initTexture(title);
  const uniforms = {
    uNoise: { value: noise },
    uPortrait: { value: portrait },
    uTitle: { value: title },
    uProgress: { value: 0 },
    uAspect: { value: 1 },
    uLeft: { value: 0 },
    uWide: { value: false },
  };
  const material = new THREE.ShaderMaterial({
    name: 'SharkyShot',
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
