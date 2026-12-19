import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter } from '../src/game/character.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = {
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
};
const player = await createCharacter(loader);
const classic = await createCharacter(loader, 'classic');
const rig = (character) => character.root.getObjectByName('player-body').skeleton;

test('Universal meshes share the original bind pose and have valid skin weights', () => {
  const { bones, boneInverses } = rig(player);
  assert.equal(bones.length, 53);
  assert.deepEqual(boneInverses, rig(classic).boneInverses);
  assert.deepEqual(bones.map((b) => b.name), rig(classic).bones.map((b) => b.name));
  assert.deepEqual(player.meshes.map((m) => m.name), ['player-body', 'player-hair', 'player-eyes']);
  for (const mesh of player.meshes) {
    assert.equal(mesh.skeleton, rig(player));
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      let sum = 0;
      for (let j = 0; j < 4; j++) {
        assert.ok(skinIndex.getComponent(i, j) < bones.length);
        sum += skinWeight.getComponent(i, j);
      }
      assert.ok(Math.abs(sum - 1) < 1e-5);
    }
  }
});

test('both players have identical joint transforms from idle through sprint and kick', () => {
  const characters = [classic, player];
  const hits = [];
  for (const c of characters) c.snapFeet();
  for (let frame = 0; frame < 144; frame++) {
    const speed = frame < 80 ? Math.min(6.4, frame / 10) : 0;
    for (const c of characters) {
      if (frame === 80) c.kick(() => hits.push([frame, c.kickTime]), null, { speed: 6.4 });
      c.root.position.z += speed / 60;
      c.update(1 / 60, { speed, vel: new Vector3(0, 0, speed), accelFwd: 0, accelSide: 0, yawRate: 0, look: null });
      c.root.updateMatrixWorld(true);
    }
    const reference = rig(classic).bones;
    for (const [i, joint] of rig(player).bones.entries()) {
      assert.ok(joint.matrixWorld.equals(reference[i].matrixWorld), joint.name + ' at frame ' + frame);
    }
  }
  assert.equal(hits.length, 2);
  assert.deepEqual(hits[0], hits[1]);
  assert.equal(hits[0][1], classic.KICK_HIT);
});
