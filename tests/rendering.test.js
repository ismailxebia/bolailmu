import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { displayLimits } from '../src/core/quality.js';
import { pixelGrid, snapView } from '../src/post/pixel.js';
import { createPost } from '../src/post/postfx.js';
import { MATCH_STYLES, matchStyle, STYLE_NAMES } from '../src/core/styles.js';
import { createSharedUniforms } from '../src/world/shared.js';
import { createAnimeLighting } from '../src/world/animeLighting.js';
import { MAP_LIST, MAPS } from '../src/maps/index.js';
import { createSharkEffect } from '../src/game/sharkEffect.js';
import { createWater } from '../src/game/water.js';
import { createWaterShieldEffect } from '../src/game/waterShieldEffect.js';
import { createWhirlpool } from '../src/game/whirlpool.js';

test('kickoff leaves the centre turf intact before any quake effect exists', () => {
  for (const map of MAP_LIST) {
    const shared = createSharedUniforms({ ...map.ground, parkMap: {}, lampMap: {} });
    assert.equal(shared.uQuake.value.w, 0, map.id);
  }
});

test('Kampung opens first and the other map IDs are still selectable', () => {
  assert.equal(MAP_LIST[0], MAPS.kampung);
  assert.deepEqual(MAP_LIST.map(map => map.id), ['kampung', 'park', 'makam', 'pesisir', 'teh']);
});

test('match controls expose only Anime and Normal and old URLs fall back to Anime', () => {
  assert.deepEqual(MATCH_STYLES, ['anime', 'normal']);
  for (const style of MATCH_STYLES) assert.equal(matchStyle(style), style);
  for (const style of [undefined, null, 'pixel', 'watercolor', 'unknown']) assert.equal(matchStyle(style), 'anime');
});

test('anime contacts follow the posed boots and ball, and local light expires with its source', () => {
  const shared = createSharedUniforms({ parkMap: {}, lampMap: {} });
  const actors = Array.from({ length: 4 }, (_, i) => {
    const root = new THREE.Group();
    root.position.x = i * 2;
    for (const name of ['footL', 'toeL', 'footR', 'toeR']) {
      const bone = new THREE.Bone();
      bone.name = 'DEF-' + name;
      root.add(bone);
    }
    return { root, meshes: [] };
  });
  const ball = { pos: new THREE.Vector3(0, 0.13, 3), R: 0.13, mesh: new THREE.Mesh() };
  const update = createAnimeLighting(shared, {}, actors, ball);
  const shot = { stage: 'idle' }, shield = { visible: false };
  const opponent = { pos: actors[1].root.position, charge: null };
  const contacts = shared.uContacts.value;
  const cool = shared.uCoolBounce.value, warm = shared.uWarmBounce.value;
  update(shot, shield, opponent);
  assert.equal(contacts.length, 9);
  assert.equal(contacts[6].x, 6);
  assert.ok(contacts.every(s => s.w > 0));
  assert.equal(cool.w + warm.w, 0);
  ball.pos.y = 2;
  actors[2].root.position.y = 1;
  shared.uFlood.value.set(5, 2, 3, 0);
  opponent.charge = { load: 1, brake: 0 };
  update(shot, shield, opponent);
  assert.equal(contacts[4].w + contacts[5].w + contacts[8].w, 0);
  assert.ok(contacts[0].w > 0);
  assert.ok(cool.w > 0 && warm.w > 0);
  assert.equal(cool.x, 5);
  assert.equal(warm.x, opponent.pos.x);
  opponent.charge = null;
  shared.uFlood.value.z = 0;
  shared.uFireGlow.value.set(-3, 1, 1, 1);
  Object.assign(shot, { stage: 'flight', position: new THREE.Vector3(4, 0.13, -1) });
  update(shot, shield, opponent);
  assert.equal(cool.x, 4);
  assert.equal(warm.x, -3);
  shared.uFireGlow.value.w = 0;
  shot.stage = 'idle';
  update(shot, shield, opponent);
  assert.equal(cool.w + warm.w, 0);
});

test('water skills retain desktop shaders, geometry and spray budgets on mobile', () => {
  function parts(tier) {
    const scene = new THREE.Scene();
    const water = createWater({}, {});
    createSharkEffect(water);
    scene.add(...Object.values(water.scenes));
    for (const build of [createWhirlpool, createWaterShieldEffect]) build(scene, {}, {}, { tier });
    const result = [];
    scene.traverse(obj => {
      if (!obj.geometry) return;
      const { vertexShader, fragmentShader } = obj.material;
      result.push([obj.name, obj.geometry.attributes.position.count, obj.count, vertexShader, fragmentShader]);
    });
    return result;
  }
  const low = parts('low');
  assert.deepEqual(low, parts('high'));
  assert.ok(low.some(([name, count]) => name === 'spray' && count === 1680));
});

const desktop = { automatic: true, isMobile: false, maxPixelRatio: 2, minPixelRatio: 1, msaa: 4 };

test('automatic desktop sizing budgets Retina pixels while mobile and explicit settings stay independent', () => {
  const limits = (q, w, h, dpr, query = '') => displayLimits(q, w, h, dpr, new URLSearchParams(query));
  const { ratio, msaa } = limits(desktop, 1440, 900, 2);
  assert.ok(Math.abs(1440 * 900 * ratio ** 2 - 3_240_000) < 1);
  assert.equal(msaa, 2);
  assert.equal(limits(desktop, 1920, 1080, 2).ratio, 1.25);
  assert.equal(limits(desktop, 1280, 720, 1).msaa, 4);
  const mobile = { ...desktop, isMobile: true, maxPixelRatio: 1.5, minPixelRatio: 0.75 };
  assert.deepEqual(limits(mobile, 390, 844, 3), { ratio: 1.5, maxPR: 1.5, msaa: 4 });
  assert.equal(limits({ ...desktop, automatic: false }, 1440, 900, 2).ratio, 2);
  const forced = limits(desktop, 1440, 900, 2, 'pr=2&msaa=4');
  assert.equal(forced.ratio, 2);
  assert.equal(forced.msaa, 4);
});

test('world point on the focus plane keeps its screen location across snapping, portrait, zoom and pan', () => {
  for (const [w, h] of [[2276, 1423], [585, 1266], [800, 600], [3840, 2160]]) {
    const output = new THREE.Vector2(w, h);
    const grid = pixelGrid(w, h);
    assert.ok(Number.isInteger(grid.scale) && grid.scale >= 1);
    for (const x of [-12.131, -4.327, 0.013, 2.445]) {
      const camera = new THREE.PerspectiveCamera(34, w / h, 0.5, 1400);
      const focus = new THREE.Vector3(x, 0.8, -2.5);
      camera.position.set(x + 6, 12, 23);
      camera.lookAt(focus);
      camera.zoom = 1.32;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      const point = new THREE.Vector3(1, 0.5, 0).applyQuaternion(camera.quaternion).add(focus);
      const desired = point.clone().project(camera);
      const offset = new THREE.Vector2();
      snapView(camera, focus, grid, output, offset);
      const projected = point.project(camera);
      for (const [axis, size] of [['x', grid.width], ['y', grid.height]]) {
        const shift = offset[axis];
        assert.ok(Math.abs(shift) <= 0.5);
        assert.ok(size - output[axis] / grid.scale >= 2 - 1e-8);
        const px = (projected[axis] * size / 2 - shift) * grid.scale;
        assert.ok(Math.abs(px - desired[axis] * output[axis] / 2) < 1e-6);
      }
    }
  }
});

async function fixture(initial) {
  const size = new THREE.Vector2(2276, 1423);
  const camera = new THREE.PerspectiveCamera(34, size.x / size.y, 0.5, 1400);
  camera.position.set(4.2, 12.3, 29.1);
  camera.lookAt(0, 0, 0);
  const scene = new THREE.Scene();
  const env = {
    sun: new THREE.DirectionalLight(), state: { sunDir: new THREE.Vector3(1, 1, 0).normalize() },
    setStyle(name) { this.style = name; },
  };
  const renderer = {
    extensions: { has: () => true },
    getDrawingBufferSize: (out) => out.copy(size), getPixelRatio: () => 1.58,
    setRenderTarget(t) { this.target = t; },
    render() {},
  };
  const shared = createSharedUniforms({ parkMap: {}, lampMap: {} });
  const post = await createPost(renderer, scene, camera, { tier: 'high', msaa: 2, shadowType: 'vsm' }, env, shared, initial);
  return { post, camera, env, size, renderer };
}

test('switching styles disposes the previous target and owns only the required passes', async () => {
  const { post, env } = await fixture('normal');
  const passes = {
    normal: ['RenderPass', 'WaterPass', 'GradeOutputPass'],
    anime: ['RenderPass', 'WaterPass', 'AnimePass', 'UnrealBloomPass', 'GradeOutputPass'],
    watercolor: ['RenderPass', 'WaterPass', 'WatercolorPrep', 'GradeOutputPass'],
    pixel: [],
  };
  for (const style of [...STYLE_NAMES, 'normal']) {
    const old = post.target;
    const changed = style !== post.style;
    let disposals = 0;
    old.addEventListener('dispose', () => disposals++);
    await post.setStyle(style);
    assert.equal(disposals, changed ? 1 : 0);
    assert.equal(post.style, env.style);
    assert.equal(post.style, style);
    assert.deepEqual(post.composer?.passes.map(p => p.constructor.name) ?? [], passes[style]);
    assert.equal(post.target.samples, style === 'pixel' ? 0 : 2);
    const grade = post.composer?.passes.at(-1);
    assert.equal(!!grade?.uniforms.tPaper, style === 'watercolor');
    assert.equal(!!grade?.material.fragmentShader.includes('vec3 watercolor('), style === 'watercolor');
  }
  post.dispose();
});

test('pixel render restores the gameplay camera and handles resize without a second scene draw', async () => {
  const { camera, post, size, renderer } = await fixture('pixel');
  const original = camera.clone();
  size.set(585, 1266);
  post.setSize();
  assert.equal(post.target.width, pixelGrid(size.x, size.y).width);
  let sceneDraws = 0;
  renderer.render = (object) => { if (object.isScene) sceneDraws++; };
  post.render(1 / 60, new THREE.Vector3());
  assert.equal(sceneDraws, 1);
  assert.ok(camera.position.equals(original.position));
  assert.ok(camera.projectionMatrix.equals(original.projectionMatrix));
  assert.ok(camera.projectionMatrixInverse.equals(original.projectionMatrixInverse));
  assert.equal(renderer.target, null);
  post.dispose();
});

test('stale style imports cannot override a later selection or revive a disposed map', async () => {
  const { post, env } = await fixture('normal');
  const pending = post.setStyle('anime');
  await post.setStyle('pixel');
  assert.equal(await pending, false);
  assert.equal(post.style, 'pixel');
  const cancelled = post.setStyle('watercolor');
  post.dispose();
  assert.equal(await cancelled, false);
  assert.equal(env.style, 'pixel');
});

test('a fresh match starts in Anime and explicit style choices still work', async () => {
  const { post, env } = await fixture();
  assert.equal(post.style, 'anime');
  assert.equal(env.style, 'anime');
  await post.setStyle('normal');
  assert.equal(post.style, 'normal');
  post.dispose();
});
