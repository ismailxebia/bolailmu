// Draws the water into the finished picture of the scene: first what lies
// behind it, then the drops joined into one skin, then every surface on top,
// refracting and mirroring the scene. Only runs while there is water, and
// hands on a depth that includes it for the ink lines and the fog.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import * as shader from '../shaders/water.js';

const REACH = [0.05, 0.03]; // metres smoothed over, one round after the other

export class WaterPass extends Pass {
  constructor(camera, quality, shared, type) {
    super();
    this.camera = camera;
    this.shared = shared;
    this.needsSwap = true;
    this.low = quality.tier === 'low';
    this.size = new THREE.Vector2(1, 1);
    this.half = new THREE.Vector2(1, 1);
    const map = (name, extra = {}) => {
      const rt = new THREE.WebGLRenderTarget(1, 1, {
        type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...extra,
      });
      rt.texture.name = 'air-' + name;
      return rt;
    };
    // Distances are never blended with the empty space next to them.
    const exact = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.behind = map('behind');
    this.blobs = map('blobs', { ...exact, depthBuffer: true });
    this.thick = map('thick');
    this.soft = [map('soft-a', exact), map('soft-b', exact)];
    this.skin = map('skin');
    this.targets = [this.behind, this.blobs, this.thick, ...this.soft, this.skin];
    this.quad = null;
    this.warm = false;
    this.clear = new THREE.Color();
  }

  get active() {
    return !!this.shared.water && (!this.warm || this.shared.water.active);
  }

  setSize(w, h) {
    this.size.set(w, h);
    const s = this.low ? 0.4 : 0.5;
    this.half.set(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
    for (const rt of [this.behind, this.blobs, ...this.soft, this.skin]) rt.setSize(this.half.x, this.half.y);
    this.thick.setSize(Math.max(1, this.half.x >> 1), Math.max(1, this.half.y >> 1));
  }

  build(water) {
    const u = water.uniforms;
    const make = (name, uniforms, defines = {}) => new THREE.ShaderMaterial({
      name: 'Air-' + name, vertexShader: shader.screenVertex, fragmentShader: shader[name + 'Fragment'],
      uniforms: { ...u, ...uniforms }, defines, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.mats = {
      behind: make('behind'),
      smooth: make('smooth', { tFluid: { value: null }, uAxis: { value: new THREE.Vector2() }, uReach: { value: 0 } }, { TAPS: this.low ? 5 : 8 }),
      skin: make('skin', { tFluid: { value: this.soft[1].texture } }),
    };
    this.quad = new FullScreenQuad(this.mats.behind);
    this.water = water;
  }

  draw(renderer, material, target) {
    renderer.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(renderer);
  }

  render(renderer, writeBuffer, readBuffer) {
    const water = this.shared.water;
    if (this.water !== water) this.build(water);
    const { camera, mats, half } = this;
    const u = water.uniforms;
    const w = readBuffer.width, h = readBuffer.height;
    if (this.size.x !== w || this.size.y !== h) this.setSize(w, h);
    const first = !this.warm;
    this.warm = true;
    const auto = renderer.autoClear;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    // The anime pass restores nothing: read the projection as it is now,
    // shifted lens and all.
    camera.updateMatrixWorld();
    u.uProj.value.copy(camera.projectionMatrix);
    u.uCamera.value.copy(camera.matrixWorld);
    u.tScene.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    u.tBehind.value = this.behind.texture;
    u.tSkin.value = this.skin.texture;
    u.tThick.value = this.thick.texture;

    // The half-size picture under the water. The shallow water is part of it
    // for whatever stands in front.
    u.uSize.value.copy(half);
    this.draw(renderer, mats.behind, this.behind);

    const joined = first || water.drops.count > 0;
    if (joined) {
      renderer.setRenderTarget(this.blobs);
      renderer.clear(true, true, false);
      renderer.render(water.scenes.blobs, camera);
      u.uSize.value.set(this.thick.width, this.thick.height);
      renderer.setRenderTarget(this.thick);
      renderer.clear(true, false, false);
      renderer.render(water.scenes.thick, camera);
      u.uSize.value.copy(half);
      let from = this.blobs;
      const s = mats.smooth.uniforms;
      for (const reach of this.low ? [REACH[0]] : REACH) {
        s.uReach.value = reach;
        for (let k = 0; k < 2; k++) {
          s.tFluid.value = from.texture;
          s.uAxis.value.set(k ? 0 : 1, k ? 1 : 0);
          this.draw(renderer, mats.smooth, this.soft[k]);
          from = this.soft[k];
        }
      }
      this.draw(renderer, mats.skin, this.skin);
    }

    u.uSize.value.set(w, h);
    water.show(joined, first);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    renderer.clear(true, true, false);
    renderer.render(water.scenes.surface, camera);
    renderer.autoClear = auto;
    renderer.setClearColor(this.clear, alpha);
  }

  dispose() {
    for (const rt of this.targets) rt.dispose();
    for (const m of Object.values(this.mats ?? {})) m.dispose();
    this.quad?.dispose();
  }
}
