import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createOpponentCharacter } from '../src/game/character.js';
import { createSpectators } from '../src/game/spectators.js';
import { createEnvironment } from '../src/world/environment.js';
import { createFallingLeaves } from '../src/world/makam/falling.js';
import { parkMap } from '../src/maps/park.js';
import { kampungMap } from '../src/maps/kampung.js';
import { makamMap } from '../src/maps/makam.js';

globalThis.ProgressEvent ??= class extends Event {};
const { root } = await createOpponentCharacter({
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
});

test('Desa Penari keeps its map URL and excludes the leaf template from the VSM pass', () => {
  assert.equal(makamMap.id, 'makam');
  assert.equal(makamMap.label, 'Lapangan Desa Penari');
  const quality = { tier: 'high', shadowType: 'vsm', shadowMapSize: 2048, shadowExtent: 50, shadowRadius: 4 };
  const { sun } = createEnvironment(new Scene(), quality, {}, makamMap.presets);
  const leaves = createFallingLeaves({}, quality);
  assert.ok(leaves.mesh.layers.isEnabled(2));
  assert.ok(leaves.mesh.receiveShadow);
  assert.equal(leaves.mesh.layers.test(sun.shadow.camera.layers), false);
  leaves.dispose();
});

test('spectators stay off the pitch on all maps and share batches without altering the source rig', async () => {
  const body = root.getObjectByName('player-body');
  const before = body.geometry.index.array.slice();
  const bone = body.skeleton.bones[1];
  const pose = bone.quaternion.clone();
  for (const map of [parkMap, kampungMap, makamMap]) {
    const low = map === kampungMap;
    const c = await createSpectators(root, map.field, low);
    assert.equal(c.group.children.length, 4);
    assert.equal(c.fans.length, 12);
    assert.equal(c.fans.filter(f => f.child).length, 4);
    for (const fan of c.fans) {
      assert.ok(Math.abs(fan.z) > map.field.halfWidth + .75);
      assert.ok(fan.z >= map.bounds.z0 && fan.z <= map.bounds.z1);
      assert.ok(Math.abs(fan.x) < map.field.halfLength);
      assert.equal(fan.scale < .8, fan.child);
    }
    c.group.updateMatrixWorld(true);
    let triangles = 0;
    for (const batch of c.group.children) {
      assert.ok(batch.isSkinnedMesh && batch.castShadow);
      assert.equal(batch.material, c.group.children[0].material);
      triangles += batch.geometry.index.count / 3;
      batch.skeleton.update();
      assert.ok(batch.skeleton.boneMatrices.every(Number.isFinite));
      assert.ok(batch.geometry.attributes.skinIndex.array.every(i => i < batch.skeleton.bones.length));
    }
    assert.ok(triangles < (low ? 22000 : 38000));
  }
  assert.deepEqual(body.geometry.index.array, before);
  assert.ok(bone.quaternion.equals(pose));
});

test('both goals trigger staggered reactions once, while reset, reduced motion and recovery settle the crowd', async () => {
  const c = await createSpectators(root, parkMap.field);
  const target = new Vector3(12, .13, 3);
  const cheer = c.group.children[0].material.userData.cheer;
  const kids = c.fans.filter(f => f.child);
  const jump = () => Math.max(...kids.map(f => f.bones[0].position.y));
  const run = (steps, reduced = false) => {
    let peak = 0;
    for (let i = 0; i < steps; i++) {
      c.update(1 / 30, target, reduced);
      peak = Math.max(peak, jump());
    }
    return peak;
  };

  assert.equal(c.observeGoal(0), false);
  run(30);
  assert.ok(c.fans.some(f => f.turn > .1));
  for (const side of [-1, 1]) {
    assert.equal(c.observeGoal(side), true);
    assert.equal(c.observeGoal(side), false);
    assert.equal(new Set(kids.map(f => f.delay)).size, kids.length);
    assert.ok(run(33) > .1);
    assert.equal(cheer.value, 1);
    assert.equal(c.observeGoal(0), false);
    assert.ok(run(10) > .1);
    run(136);
    assert.equal(cheer.value, 0);
    assert.ok(jump() <= 0);
  }

  c.observeGoal(1);
  assert.equal(run(40, true), 0);
  assert.equal(cheer.value, 1);
  c.reset();
  assert.equal(cheer.value, 0);
  assert.ok(jump() <= 0);
  assert.equal(c.observeGoal(1), true);
});

test('idle gestures vary independently and the elbow stays within its bend through a goal', async () => {
  const c = await createSpectators(root, parkMap.field);
  const target = new Vector3(0, .13, 0);
  const seen = c.fans.map(() => new Set());
  const previous = c.fans.map(f => f.arms.map(r => r.elbow.quaternion.clone()));
  for (let frame = 0; frame < 720; frame++) {
    if (frame === 540) c.observeGoal(1);
    c.update(1 / 30, target);
    for (const [i, fan] of c.fans.entries()) {
      if (frame < 540 && fan.idleTime > .55) seen[i].add(fan.action);
      for (const [j, { elbow, hand }] of fan.arms.entries()) {
        // The right forearm previously twisted as much as 171 degrees at rest.
        assert.ok(Math.abs(elbow.quaternion.w) > Math.cos(135 * Math.PI / 360));
        assert.ok(Math.abs(hand.quaternion.w) > Math.cos(55 * Math.PI / 360));
        assert.ok(elbow.quaternion.angleTo(previous[i][j]) < .55);
        previous[i][j].copy(elbow.quaternion);
      }
    }
  }
  assert.ok(seen.every(actions => actions.size >= 3));
  assert.deepEqual(new Set(seen.flatMap(actions => [...actions])), new Set(['watch', 'wave', 'call', 'chat', 'clap']));
});

test('both hands meet without crossing on a clap and the thumb and fingers relax separately', async () => {
  for (const low of [false, true]) {
    const c = await createSpectators(root, parkMap.field, low);
    const mesh = c.group.children[0];
    const fan = c.fans[0];
    const { position, skinIndex } = mesh.geometry.attributes;
    const target = new Vector3();
    const v = new Vector3();
    fan.action = 'clap';
    fan.idleLength = 3;
    fan.idleTime = Math.PI / 3 - .05 * fan.tempo;
    c.update(.05, target);
    c.group.updateMatrixWorld(true);
    const toChest = fan.bones[1].matrixWorld.clone().invert();
    const gap = [Infinity, Infinity];
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      if (Math.abs(x) < .74 || skinIndex.getX(i) >= fan.bones.length) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(toChest);
      const side = x > 0 ? 0 : 1;
      gap[side] = Math.min(gap[side], Math.sign(x) * v.x);
    }
    assert.ok(gap.every(d => d > -.005 && d < .01));
    for (const arm of fan.arms) assert.ok(Math.abs(arm.fingers.rotation.z) < .05);
    c.update(.05, target, true);
    for (const { elbow, fingers, thumb, side } of fan.arms) {
      assert.ok(Math.abs(elbow.quaternion.w) > .8);
      assert.ok(fingers.rotation.z * side < -.15);
      assert.ok(thumb.rotation.z * side > .15);
    }
  }
});
