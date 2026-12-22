import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { Ball } from '../src/game/ball.js';
import { goalColliders } from '../src/game/colliders.js';
import { GoalCelebration, CELEB_HERO_START } from '../src/game/celebration.js';
import { markUltimateGoal, NET_SHOT_END } from '../src/game/netImpact.js';
import { ShotCamera } from '../src/camera/shotCamera.js';
import { AnacondaShot } from '../src/game/anacondaShot.js';
import { SharkShot } from '../src/game/sharkShot.js';
import { createPitchProps } from '../src/world/pitch.js';
import { parkMap } from '../src/maps/park.js';

const { field, bounds } = parkMap;
function setup(side, y, z, vz) {
  const { ball: mesh, net } = createPitchProps(null);
  const ball = new Ball(mesh, goalColliders([], field), bounds, field);
  ball.pos.set(side * (field.halfLength - .12), y, z);
  ball.vel.set(40 * side, 0, vz);
  ball.update(.05);
  assert.equal(ball.goalSide, side);
  const player = {
    vel: new Vector3(), pos: new Vector3(), yaw: side * Math.PI / 2, speedF: 0, speed: 0, radius: .22,
    character: { root: new Object3D(), update() {} },
  };
  return { ball, net, scene: new GoalCelebration(player, field, bounds) };
}

for (const side of [-1, 1]) {
  for (const high of [false, true]) {
    test('goal camera follows the incoming ' + (high ? 'volley' : 'drive') + ' at end ' + side, () => {
      const height = high ? 1.55 : .13;
      const { ball, net, scene } = setup(side, height, .42, 7);
      const original = net.geometry;
      // This tick has already bounced. Direction must come from line entry.
      assert.ok(ball.vel.x * side < 0 && ball.goalEntry.vel.x * side > 39);
      assert.ok(Math.abs(ball.goalEntry.pos.x * side - ball.goalLine) < 1e-6);
      markUltimateGoal(ball, { stage: high ? 'idle' : 'flight', target: { x: side } },
        { stage: high ? 'flight' : 'idle', side });
      scene.trigger(ball.pos, true, { ball, goalNet: net, side });
      assert.equal(scene.heroStart, NET_SHOT_END);
      const { center } = scene.impact;
      assert.ok(Math.abs(center.y - height) < .04);
      assert.ok(center.z > ball.goalEntry.pos.z && center.x * side > ball.goalLine);
      const before = ball.mesh.quaternion.clone();
      scene.update(.18, ball);
      assert.ok(ball.goalEntry.held && scene.bannerProgress > 0);
      assert.ok(ball.mesh.quaternion.angleTo(before) > .3);
      assert.ok((ball.pos.x - center.x) * side > .5 && ball.pos.z > center.z);
      const { position } = net.geometry.attributes;
      const v = new Vector3();
      let back = 0, other = 0;
      for (let i = 0; i < position.count; i++) {
        v.fromBufferAttribute(position, i);
        back = Math.max(back, v.x * side);
        other = Math.max(other, -v.x * side);
        assert.ok(v.distanceTo(ball.pos) > ball.R - .001, 'net wraps the moving ball');
      }
      assert.ok(back > ball.pos.x * side + .08);
      assert.ok(Math.abs(other - field.halfLength - field.goalDepthBottom) < .00001);
      const cam = new ShotCamera();
      for (const aspect of [390 / 844, 16 / 9]) {
        const camera = new PerspectiveCamera(34, aspect, .5, 1400);
        const rig = { camera, follow: {}, mode: 'side' };
        assert.ok(cam.applyGoalCelebration(rig, scene));
        const screen = ball.pos.clone().project(camera);
        assert.ok(Math.abs(screen.x) < .01 && screen.y > 0 && screen.y < .25);
        cam.restore(camera);
        assert.equal(camera.fov, 34);
      }
      for (let i = 0; i < 32; i++) {
        scene.update(.05, ball);
        if (!ball.goalEntry.held) ball.update(.05);
      }
      assert.equal(ball.goalEntry.held, false);
      assert.equal(scene.impact, null);
      assert.equal(net.geometry, original);
      assert.equal(ball.mesh.children.length, 0);
      assert.equal(ball.goalSide, side);
      assert.equal(scene.phase, 'run');
      assert.ok(ball.pos.y < center.y || ball.onGround);
    });
  }
}

test('side net receives an angled drive and skip restores the original batch', () => {
  const { ball, scene, net } = setup(1, .52, field.goalHalfWidth - .43, 18);
  const original = net.geometry;
  markUltimateGoal(ball, { stage: 'flight', target: { x: 1 } }, {});
  scene.trigger(ball.pos, true, { ball, goalNet: net });
  scene.update(.2, ball);
  assert.ok(ball.pos.z > field.goalHalfWidth);
  assert.notEqual(net.geometry, original);
  scene.skip();
  assert.equal(net.geometry, original);
  assert.equal(ball.mesh.children.length, 0);
  assert.equal(ball.goalEntry.held, false);
  ball.reset();
  assert.equal(ball.goalEntry, null);
});

test('Anaconda follows a breakthrough from the gloves to the cords without a cut or early impact', () => {
  for (const aspect of [390 / 844, 16 / 9]) {
    for (const side of [-1, 1]) {
      const { ball, net, scene } = setup(1, .22, side * .6, side * 12);
      const camera = new PerspectiveCamera(34, aspect, .5, 1400);
      camera.position.set(0, 8, 12);
      const origin = camera.position.clone();
      const rig = { camera, mode: 'side', follow: true, cur: { pitch: 17 }, shadowFocus: new Vector3() };
      const lens = new ShotCamera();
      const shot = new AnacondaShot(scene.player, ball);
      // Start on the crossing frame before the physical mesh has rebounded.
      ball.pos.copy(ball.goalEntry.pos);
      ball.vel.copy(ball.goalEntry.vel);
      ball.impact = null;
      shot.cinematic = true;
      shot.stage = 'flight';
      shot.dir.set(1, 0, side * .18).normalize();
      shot.position.copy(ball.pos);
      shot.origin.set(0, ball.R, -side * .18 * field.halfLength);
      shot.travel = shot.origin.distanceTo(ball.pos);
      shot.age = shot.flightTime = 2;
      shot.clash = { age: .64, releasedAt: .40, through: true };
      markUltimateGoal(ball, shot, {});
      assert.ok(lens.apply(rig, shot));
      const entry = ball.pos.clone(), eye = camera.position.clone(), turn = camera.quaternion.clone();
      const fov = camera.fov;
      lens.restore(camera);
      scene.trigger(ball.pos, true, { ball, goalNet: net });
      assert.ok(scene.impact.arrival > 0 && ball.pos.equals(entry));
      assert.ok(lens.applyGoalCelebration(rig, scene));
      assert.ok(camera.position.distanceTo(eye) < 1e-6 && camera.quaternion.angleTo(turn) < 1e-6);
      assert.ok(Math.abs(camera.fov - fov) < 1e-6);
      lens.restore(camera);
      const { arrival, center } = scene.impact;
      assert.ok(Math.abs(arrival * ball.goalEntry.vel.length() * shot.rate - entry.distanceTo(center)) < 1e-6,
        'the net uses the incoming cinematic speed');
      scene.update(arrival / 2, ball);
      shot.update(arrival / 2, arrival / 2);
      assert.equal(shot.stage, 'flight');
      assert.equal(ball.impact, null);
      assert.ok(ball.pos.distanceTo(entry.lerp(center, .5)) < 1e-6);
      scene.update(arrival / 2, ball);
      shot.update(arrival / 2, arrival / 2);
      assert.equal(shot.stage, 'outro');
      assert.ok(ball.pos.equals(center));
      for (let i = 0; i < 60; i++) {
        scene.update(1 / 60, ball);
        lens.applyGoalCelebration(rig, scene);
        const screen = ball.pos.clone().project(camera);
        assert.ok(Math.abs(screen.x) < .77 && Math.abs(screen.y) < .78);
        assert.ok(camera.position.distanceTo(ball.pos) > camera.near + ball.R);
        lens.restore(camera);
        assert.ok(camera.position.equals(origin));
      }
      scene.skip();
    }
  }
});

test('Sharky Shot hands one continuous lens from the gloves to the net on either wing', () => {
  for (const aspect of [390 / 844, 16 / 9]) {
    for (const side of [-1, 1]) {
      for (const wing of [-1, 1]) {
        const { ball, net, scene } = setup(side, .22, wing * .6, wing * 12);
        const camera = new PerspectiveCamera(34, aspect, .5, 1400);
        camera.position.set(0, 8, 12);
        const rig = { camera, mode: 'side', follow: true, cur: { pitch: 17 }, shadowFocus: new Vector3() };
        const lens = new ShotCamera();
        const shot = new SharkShot(scene.player, ball, 0, side);
        ball.vel.copy(ball.goalEntry.vel);
        ball.impact = null;
        shot.cinematic = true;
        shot.stage = 'flight';
        shot.dir.set(side, 0, -wing * .3).normalize();
        shot.travel = 11;
        shot.age = shot.flightTime = 1.2;

        // Pressed against the gloves the whole fin has to fit between the
        // lens and the ball without touching the near plane.
        const gloves = new Vector3(side * (field.halfLength - 1.5), .2, wing * .3);
        ball.pos.copy(gloves);
        shot.position.copy(gloves);
        shot.origin.copy(gloves).addScaledVector(shot.dir, -11);
        shot.clash = { age: .36, releasedAt: null, through: true, point: gloves.clone() };
        assert.ok(lens.apply(rig, shot));
        const tip = gloves.clone().addScaledVector(shot.dir, -1.5).setY(2.2);
        assert.ok(camera.position.distanceTo(tip) > 1.6, 'the lens stays clear of the fin');
        const toBall = ball.pos.clone().sub(camera.position).setY(0).normalize();
        assert.ok(toBall.dot(shot.dir) < .84, 'the fin never stands between the lens and the ball');
        lens.restore(camera);

        ball.pos.copy(ball.goalEntry.pos);
        shot.position.copy(ball.pos);
        shot.clash.age = .8;
        shot.clash.releasedAt = .4;
        markUltimateGoal(ball, shot, {});
        assert.equal(ball.goalEntry.carried, 'shark');
        assert.ok(lens.apply(rig, shot));
        const eye = camera.position.clone(), turn = camera.quaternion.clone(), fov = camera.fov;
        lens.restore(camera);
        scene.trigger(ball.pos, true, { ball, goalNet: net, side });
        assert.ok(lens.applyGoalCelebration(rig, scene));
        assert.ok(camera.position.distanceTo(eye) < 1e-6 && camera.quaternion.angleTo(turn) < 1e-6);
        assert.ok(Math.abs(camera.fov - fov) < 1e-6);
        lens.restore(camera);
        const last = eye.clone(), from = ball.pos.clone();
        for (let i = 0; i < 84; i++) {
          scene.update(1 / 60, ball);
          if (scene.age >= scene.heroStart) break;
          lens.applyGoalCelebration(rig, scene);
          const screen = ball.pos.clone().project(camera);
          assert.ok(Math.abs(screen.x) < .8 && Math.abs(screen.y) < .8, 'the ball stays in the frame');
          // It may run along with the ball, but never cut away from it.
          assert.ok(camera.position.distanceTo(last) < ball.pos.distanceTo(from) + .12, 'the lens glides');
          last.copy(camera.position);
          from.copy(ball.pos);
          lens.restore(camera);
        }
        scene.skip();
      }
    }
  }
});

test('saves, stale effects, normal goals and reduced motion leave net physics alone', () => {
  const { ball, scene, net } = setup(-1, .18, 0, 0);
  const original = net.geometry;
  markUltimateGoal(ball, { stage: 'outro' }, { stage: 'flight', side: 1 });
  scene.trigger(ball.pos, true, { ball, goalNet: net, side: -1 });
  assert.equal(scene.heroStart, CELEB_HERO_START);
  assert.equal(scene.impact, null);
  scene.reset();
  markUltimateGoal(ball, { stage: 'idle' }, { stage: 'flight', side: -1 });
  scene.trigger(ball.pos, false, { ball, goalNet: net, side: -1 });
  assert.equal(net.geometry, original);
  assert.equal(scene.impact, null);
  assert.ok(ball.interceptAt(-field.halfLength + .1));
  assert.equal(ball.goalEntry, null);
  assert.equal(ball.goalSide, 0);
});
