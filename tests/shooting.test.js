import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { Ball } from '../src/game/ball.js';
import { createInput } from '../src/game/input.js';
import { planKick, requestNormalKick } from '../src/game/shooting.js';
import { parkMap } from '../src/maps/park.js';
import { kampungMap } from '../src/maps/kampung.js';

function setup(map = parkMap, distance = 15, z = -6) {
  const camera = new PerspectiveCamera();
  const ball = new Ball(new Object3D(), [], map.bounds, map.field);
  ball.pos.set(map.field.halfLength - distance, ball.R, z);
  const player = {
    pos: new Vector3(ball.pos.x - 0.6, 0, z), facing: { x: 1, z: 0 }, character: {},
    requestKick(kick) { this.pending = kick; return true; },
  };
  const plan = (x, y, power = 0.6, sprint = false, opponent = null) =>
    planKick(player, ball, opponent, camera, { x, y, sprint }, power);
  return { plan, player, ball, camera };
}

test('a forward run favours the near side, diagonals select posts and analog placement is continuous', () => {
  for (const map of [parkMap, kampungMap]) for (const wing of [-1, 1]) {
    const { plan } = setup(map, 15, 6 * wing);
    const half = map.field.goalHalfWidth;
    const forward = plan(1, 0).target.z;
    assert.ok(forward * wing > 0 && Math.abs(forward) < half * 0.5);
    const placements = [1, 0.5, 0, -0.5, -1].map(y => plan(1, y).target.z);
    assert.ok(placements[0] < -half * 0.6 && placements.at(-1) > half * 0.6);
    assert.ok(placements.every((z, i) => Math.abs(z) < half && (!i || z > placements[i - 1])));
  }
});

test('manual tap locks the original direction and does not fire before contact', () => {
  const { plan, player, ball, camera } = setup();
  const input = { x: 1, y: -1 };
  assert.equal(plan(1, 0, 0.199).target, null);
  assert.ok(plan(1, 0, 0.2).target);
  assert.ok(requestNormalKick(player, ball, null, camera, input, 0.1));
  input.y = 1;
  camera.rotation.y = Math.PI;
  assert.equal(ball.speed, 0);
  player.pending.onContact();
  assert.ok(ball.vel.x > 0 && Math.abs(ball.vel.x - ball.vel.z) < 1e-6);
});

test('respect camera axes, manual angles, neutral input, limited range and pressure', () => {
  const { plan, camera, player } = setup();
  assert.equal(plan(-1, 0).target, null);
  assert.equal(plan(0, 1).target, null);
  assert.ok(plan(0, 0).z > 0 && plan(0, 0).z < plan(1, 0).z);
  assert.equal(setup(parkMap, 1).plan(1, 0).target, null);
  assert.ok(setup(parkMap, 30, -10).plan(1, 1).target.z < -parkMap.field.goalHalfWidth);
  const defender = { pos: player.pos.clone().addScalar(0.4) };
  const corner = plan(1, -1);
  assert.ok(plan(1, -1, 0.6, true).target.z > corner.target.z);
  assert.ok(plan(1, -1, 0.6, false, defender).target.z > corner.target.z);
  camera.rotation.y = -Math.PI / 2;
  assert.ok(Math.abs(plan(1, 1).target.z - corner.target.z) < 1e-6);
  player.facing.x = -1;
  assert.equal(plan(0, 1).target, null);
});

test('a controlled drive stays below the bar and an overhit strike can sail over', () => {
  for (const map of [parkMap, kampungMap]) for (const power of [0.4, 0.7, 1]) {
    const { plan, ball } = setup(map, 13, 0);
    const kick = plan(1, 0, power);
    ball.kick(kick.x, kick.z, kick.speed, kick.lift);
    for (let i = 0; i < 600 && ball.pos.x < map.field.halfLength; i++) ball.update(1 / 120);
    assert.ok(ball.pos.x >= map.field.halfLength);
    assert.equal(ball.pos.y > map.field.goalHeight, power === 1);
  }
});

test('a simultaneous stick and shoot release keeps the aim, without moving the player', (t) => {
  const original = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  });
  const joyEl = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    setPointerCapture() {}, classList: { toggle() {} },
  });
  const kickBtn = new EventTarget();
  const input = createInput(new EventTarget(), { joyEl, kickBtn, ultimateBtn: new EventTarget() });
  const pointer = (type) => Object.assign(new Event(type), { pointerId: 1, clientX: 75, clientY: 25 });
  joyEl.dispatchEvent(pointer('pointerdown'));
  kickBtn.dispatchEvent(new Event('pointerdown'));
  joyEl.dispatchEvent(pointer('pointerup'));
  kickBtn.dispatchEvent(new Event('pointerup'));
  const { x, y, kickInput } = input.poll();
  assert.equal(x, 0);
  assert.equal(y, 0);
  assert.ok(kickInput.analog && kickInput.x > 0.7 && kickInput.y > 0.7);
  assert.equal(input.consume('kick'), true);
  assert.equal(input.consume('kick'), false);
  kickBtn.dispatchEvent(new Event('pointerdown'));
  kickBtn.dispatchEvent(new Event('pointerup'));
  assert.equal(input.poll().kickInput.x, 0);
});
