import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { applyReaction } from '../src/game/reaction.js';
import { parkMap } from '../src/maps/park.js';

globalThis.ProgressEvent ??= class extends Event {};
const character = await createCharacter({
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
}, 'player');
const camera = new PerspectiveCamera();
camera.position.set(0, 10, 20);
camera.lookAt(0, 0, 0);
const idle = { x: 0, y: 0, sprint: false, charging: false };
const JOINTS = ['hips', 'spine003', 'head', 'upper_armL', 'upper_armR', 'forearmL', 'forearmR', 'handL', 'handR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR'];
// Flesh round each joint: what touches the grass when the joint is this high.
const FLESH = [0.11, 0.105, 0.115, 0.06, 0.06, 0.042, 0.042, 0.035, 0.035, 0.052, 0.052, 0.05, 0.05, 0.012, 0.012];
const joint = (name) => character.root.getObjectByName('DEF-' + name).getWorldPosition(new Vector3());

// angle: where the push goes, in degrees to the left of the way he faces.
function knock(angle, speed, fps, type = 'fall') {
  const player = new Player(character, [], parkMap.bounds, parkMap.start);
  player.place(0, 0, 0.4);
  const { facing } = player;
  player.vel.set(facing.x * speed, 0, facing.z * speed);
  player.speedF = speed;
  character.root.position.copy(player.pos);
  for (let i = 0; i < fps * 0.7; i++) character.update(1 / fps, { speed, vel: player.vel });
  const a = angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const dir = new Vector3(facing.x * c + facing.z * s, 0, facing.z * c - facing.x * s);
  const reaction = applyReaction(player, type, dir, 1);
  const { mode, side } = reaction;
  const ball = { pos: new Vector3(3, 0.1, 3), vel: new Vector3(), R: 0.11, speed: 0 };
  const frames = [];
  for (let i = 1; i <= 2 * fps; i++) {
    const phase = player.reaction?.phase ?? 'done';
    player.update(1 / fps, idle, camera, ball);
    frames.push({ t: i / fps, phase, at: JOINTS.map(joint), root: player.pos.clone() });
  }
  return { frames, dir, mode, side };
}
const CASES = [[90, 0], [-90, 0], [90, 4], [-60, 6], [120, 3], [-130, 3], [0, 0], [0, 5], [-30, 5], [180, 0], [180, 4], [-140, 6]];

test('a knock to the ground never floats, sinks in or snaps, whatever the angle and speed', () => {
  for (const [angle, speed] of CASES) {
    const fps = 120;
    const { frames } = knock(angle, speed, fps);
    const name = `${angle}° at ${speed} m/s`;
    for (let i = 0; i < frames.length; i++) {
      const { at, t } = frames[i];
      const low = Math.min(...at.map((p, k) => p.y - FLESH[k]));
      assert.ok(low > -0.035, `${name}: ${low} m into the grass at ${t}`);
      // A runner is off the ground for a moment in any stride.
      if (t > 0.3) assert.ok(low < 0.08, `${name}: floats ${low} m at ${t}`);
      if (i < 3 || i === frames.length - 1) continue;
      for (let k = 0; k < JOINTS.length; k++) {
        const jolt = frames[i - 1].at[k].clone().add(frames[i + 1].at[k]).addScaledVector(at[k], -2).length() * fps * fps;
        assert.ok(jolt < 1700, `${name}: ${JOINTS[k]} snaps (${jolt | 0} m/s²) at ${t}`);
      }
    }
  }
});

test('he falls the way he was pushed, hip before shoulder, and lies on that side', () => {
  const [HIPS, SPINE, HEAD] = [0, 1, 2];
  for (const [angle, speed] of CASES) {
    const { frames, dir, mode, side } = knock(angle, speed, 60);
    const name = `${angle}°`;
    const apart = Math.abs(((angle % 360) + 540) % 360 - 180);
    assert.equal(mode, apart < 45 ? 'front' : apart > 135 ? 'back' : 'side', name);
    const down = frames.filter((f) => f.phase === 'fall').at(-1);
    const body = down.at[HEAD].clone().sub(down.at[HIPS]);
    // On his back he comes to rest propped on his elbows.
    assert.ok(Math.hypot(body.x, body.z) > 0.4 && body.y < (mode === 'back' ? 0.48 : 0.3), `${name} lies down: ${body.y}`);
    body.setY(0).normalize();
    assert.ok(body.dot(dir) > 0.85, `${name} head points along the push: ${body.dot(dir)}`);
    if (mode !== 'side') continue;
    const [near, far] = side > 0 ? [3, 4] : [4, 3];
    assert.ok(down.at[near].y + 0.12 < down.at[far].y, `${name} on the pushed side`);
    const touches = (k, height) => frames.find((f) => f.at[k].y < height).t;
    assert.ok(touches(HIPS, 0.19) < touches(near, 0.12), `${name} hip lands before the shoulder`);
    assert.ok(down.at[SPINE].y > 0.1);
  }
});

test('the boots hold the grass under a standing man and carry him back up', () => {
  const foot = { L: JOINTS.indexOf('footL'), R: JOINTS.indexOf('footR') };
  for (const angle of [90, -90, 0, 180]) {
    const { frames, side } = knock(angle, 0, 120);
    const near = side > 0 ? 'L' : 'R', far = side > 0 ? 'R' : 'L';
    // The pushed-on boot stays put while the body goes over it.
    const planted = frames.filter((f) => f.t > 0.12 && f.t < (angle === 0 ? 0.15 : 0.22)).map((f) => f.at[foot[near]]);
    for (const p of planted) assert.ok(p.distanceTo(planted[0]) < 0.05, `${angle}: near boot slides ${p.distanceTo(planted[0])}`);
    // Coming up, the front boot is down before the hips leave the ground and
    // does not move again until he stands.
    const rise = frames.filter((f) => f.phase === 'getup');
    const from = rise[0].t;
    const push = rise.filter((f) => f.t > from + 0.43 && f.t < from + 0.78).map((f) => f.at[foot[far]]);
    assert.ok(push.length > 30);
    for (const p of push) assert.ok(p.distanceTo(push[0]) < 0.03 && p.y < 0.14, `${angle}: front boot moves`);
    // From the kneel on the hips only ever go up.
    let last = 0;
    for (const f of rise.filter((r) => r.t > from + 0.3)) {
      assert.ok(f.at[0].y > last - 0.012, `${angle}: hips drop at ${f.t}`);
      last = Math.max(last, f.at[0].y);
    }
    assert.ok(last > 0.74);
  }
});

test('a fire charge knockdown and the end of a slide use the same way up', () => {
  const { frames } = knock(90, 3, 120, 'fire_charge');
  const hips = frames.map((f) => f.at[0].y);
  assert.ok(Math.min(...hips) < 0.2 && hips.at(-1) > 0.74);
  let last = null;
  for (let i = 0; i <= 114; i++) {
    character.root.position.set(0, 0, 0);
    character.update(1 / 120, { speed: 0, action: { type: 'getup', mode: 'slide', phase: i / 114, side: -1, weight: 1 } });
    character.root.updateMatrixWorld(true);
    const at = JOINTS.map(joint);
    if (last) at.forEach((p, k) => assert.ok(p.distanceTo(last[k]) < 0.16, `${JOINTS[k]} jumps ${p.distanceTo(last[k])} at ${i}`));
    assert.ok(Math.min(...at.map((p, k) => p.y - FLESH[k])) < 0.09, `floats at ${i}`);
    last = at;
  }
});
