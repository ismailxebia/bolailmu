import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Scene, Vector3, Vector4 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createOpponentCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Opponent } from '../src/game/opponent.js';
import { Ball } from '../src/game/ball.js';
import { DuelSystem } from '../src/game/duel.js';
import { goalColliders } from '../src/game/colliders.js';
import { CHARGE_COOLDOWN, CHARGE_RANGE, CHARGE_LOAD, TRACK_FLAME_TIME, TRACK_CHAR_TIME } from '../src/game/fireCharge.js';
import { createFireChargeEffect } from '../src/game/fireChargeEffect.js';
import { ringFragment } from '../src/shaders/fireTornado.js';
import { ShotCamera } from '../src/camera/shotCamera.js';
import { MAP_LIST } from '../src/maps/index.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = {
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
};

async function match(map = MAP_LIST[0]) {
  const colliders = goalColliders([], map.field);
  const player = new Player(await createCharacter(loader), colliders, map.bounds, map.start);
  const npc = new Opponent(await createOpponentCharacter(loader), colliders, map.bounds, map.field);
  const ball = new Ball(new Object3D(), colliders, map.bounds, map.field);
  const duel = new DuelSystem(player, npc, ball);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 10, 20);
  camera.lookAt(0, 0, 0);
  const prev = new Vector3();
  function place(distance = 4) {
    npc.reset();
    player.place(1, 0, Math.PI / 2);
    npc.player.place(1 + distance, 0, -Math.PI / 2);
    ball.reset();
    ball.pos.set(1.48, ball.R, 0);
    player.hasBall = true;
    duel.owner = player;
  }
  function tick(fps = 60, x = 0, y = 0) {
    const realDt = 1 / fps;
    const dt = Math.min(1 / 20, realDt) * npc.chargeRate;
    duel.beginFrame(realDt);
    prev.copy(ball.pos);
    player.update(dt, { x, y, sprint: true, charging: false }, camera, ball);
    npc.update(dt, player, ball, camera, duel, prev, 1, realDt);
    duel.resolveBodies();
    for (const a of [player, npc]) {
      if (a.ballRadius) ball.pushFrom(a.pos.x, a.pos.z, a.vel.x, a.vel.z, a.ballRadius);
    }
    if (!player.struck && !npc.struck) ball.update(dt, true, prev);
    duel.endFrame();
    assert.ok(!(player.hasBall && npc.hasBall));
  }
  place();
  return { player, npc, ball, duel, place, tick, camera };
}

test('Tubrukan Api requires a live dribbler in a clear forward lane, on every map', async () => {
  for (const map of MAP_LIST) {
    const { player, npc, ball, duel, place, tick } = await match(map);
    place(CHARGE_RANGE + 0.1);
    tick();
    assert.notEqual(npc.state, 'fire_charge');
    place();
    npc.player.place(5, 0, Math.PI / 2);
    tick();
    assert.notEqual(npc.state, 'fire_charge');
    place();
    npc.player.colliders.push({ ax: 3, az: 0, bx: 3, bz: 0, r: 0.15, h: 2 });
    tick();
    assert.notEqual(npc.state, 'fire_charge');
    npc.player.colliders.pop();
    place();
    player.hasBall = false;
    duel.owner = null;
    ball.pos.x = 3;
    tick();
    assert.notEqual(npc.state, 'fire_charge');
    place(CHARGE_RANGE);
    tick();
    assert.equal(npc.state, 'fire_charge');
    assert.equal(npc.chargeCD, CHARGE_COOLDOWN);
    npc.reset();
    assert.equal(npc.action, null);
    assert.equal(npc.chargeCD, 0);
  }
});

for (const fps of [20, 30, 60, 120]) {
  test(`Tubrukan Api hits a sprinter once, knocks them down and wins the ball at ${fps} fps`, async () => {
    const { player, npc, ball, duel, tick } = await match();
    player.vel.x = player.speedF = ball.vel.x = 5.5;
    let hits = 0, hitTime = 0, acquired = 0;
    let previousBall;
    npc.onChargeHit = () => {
      hits++;
      assert.equal(duel.owner, null);
      assert.equal(player.reaction.type, 'fall');
      assert.ok(player.reaction.fireOrigin.y > 0.7);
      assert.ok(player.vel.x < -5.5);
      assert.ok(ball.pos.equals(previousBall), 'impact cannot teleport the ball');
    };
    for (let i = 1; i <= fps * (CHARGE_LOAD + 2); i++) {
      previousBall = ball.pos.clone();
      tick(fps, 1);
      if ((i - 1) / fps < CHARGE_LOAD) {
        assert.equal(npc.pos.x, 5);
        assert.equal(npc.chargeTrail, null);
        assert.equal(hits, 0);
        assert.ok(npc.chargeRate > 0 && npc.chargeRate < 1);
        assert.equal(duel.owner, player);
      }
      if (hits && !hitTime) hitTime = i / fps;
      if (duel.owner === npc.player && !acquired) acquired = i / fps;
    }
    assert.equal(hits, 1);
    assert.ok(hitTime >= 2 && hitTime < CHARGE_LOAD + 0.29);
    assert.ok(acquired > hitTime && acquired < CHARGE_LOAD + 0.68);
    assert.equal(player.reaction, null);
    assert.equal(player.controlLock, 0);
    assert.equal(npc.stats.falls, 1);
  });
}

test('point-blank shoulder checks work even when the opponent starts facing away', async () => {
  const { player, npc, place, tick } = await match();
  for (const d of [npc.radius + player.radius, 1.2, 2.2]) {
    place(d);
    if (d < 2) npc.player.place(1 + d, 0, Math.PI / 2);
    tick();
    assert.equal(npc.state, 'fire_charge');
    for (let i = 1; i < 120; i++) {
      tick();
      assert.equal(npc.charge.travel, 0);
      assert.equal(player.reaction, null);
    }
    for (let i = 0; i < 26; i++) tick();
    assert.equal(player.reaction?.type, 'fall');
    assert.equal(npc.hasBall, true);
    assert.ok(npc.chargeTrail.length < d);
  }
});

test('a carrier running away can be hit beyond their position when the cast started', async () => {
  const { player, npc, ball, place, tick } = await match();
  for (const fps of [20, 60, 120]) {
    place(2.2);
    player.place(1, 0, -Math.PI / 2);
    player.hasBall = true;
    ball.pos.set(0.52, ball.R, 0);
    player.vel.x = ball.vel.x = -3.5;
    player.speedF = 3.5;
    tick(fps, -0.65);
    const charge = npc.charge;
    assert.ok(charge);
    for (let i = 0; i < 2.4 * fps && !charge.hitBody; i++) tick(fps, -0.65);
    assert.equal(charge.hitBody, true);
    assert.ok(charge.travel > 3 && charge.travel < CHARGE_RANGE);
    assert.ok(Math.abs(npc.chargeTrail.length - charge.travel) < 1e-6);
  }
});

test('unobstructed misses travel the same distance even when the carrier passes after launch', async () => {
  const { player, npc, ball, tick, place } = await match();
  for (const d of [2.6, 3.4, 4.5]) {
    place(d);
    player.place(1, 0, -Math.PI / 2);
    player.hasBall = true;
    ball.pos.set(0.52, ball.R, 0);
    player.vel.x = ball.vel.x = -5.8;
    player.speedF = 5.8;
    tick(60, -1);
    const charge = npc.charge;
    for (let i = 0; i < 130 && !charge.travel; i++) tick(60, -1);
    assert.ok(charge.travel > 0 && !charge.hitBody);
    if (d > 4) player.requestKick({ power: 0.4, target: new Vector3(-25, 0, 1), onContact() {} });
    for (let i = 0; i < 30 && npc.charge; i++) tick(60, -1);
    assert.equal(charge.hitBody, false);
    assert.equal(charge.travel, CHARGE_RANGE);
    assert.ok(Math.abs(npc.chargeTrail.length - CHARGE_RANGE) < 1e-6);
    assert.ok(Math.abs(npc.pos.distanceTo(npc.chargeTrail.origin) - CHARGE_RANGE) < 1e-6);
  }
});

test('a post behind the target does not veto a cast and a late passer still blocks the lane', async () => {
  const { player, npc, tick, place } = await match();
  place(1.4);
  npc.player.colliders.push({ ax: -1, az: 0, bx: -1, bz: 0, r: 0.15, h: 2 });
  tick();
  const charge = npc.charge;
  assert.ok(charge);
  for (let i = 0; i < 130 && !charge.travel; i++) tick();
  assert.ok(charge.travel && !charge.hitBody);
  player.requestKick({ power: 0.4, target: new Vector3(25, 0, 1), onContact() {} });
  for (let i = 0; i < 25 && npc.charge; i++) tick();
  assert.ok(charge.blocked && !charge.hitBody);
  assert.equal(player.reaction, null);
  assert.ok(npc.pos.x > player.pos.x);
  assert.ok(npc.chargeTrail.length < 1.4);
});

test('the body follows a crossing carrier through the yaw seam, then commits to the last bearing', async () => {
  const { player, npc, ball, tick } = await match();
  player.place(1, 0, Math.PI / 2);
  player.hasBall = true;
  player.vel.x = player.speedF = ball.vel.x = 4;
  npc.player.place(1.45, 2.5, Math.PI);
  let previous = npc.player.yaw;
  for (let i = 0; i < 120; i++) {
    tick(60, 0.75);
    assert.ok(npc.charge && !npc.charge.travel);
    assert.ok(Math.abs(npc.player.yaw - previous) < 0.09);
    previous = npc.player.yaw;
    if (i > 54) {
      const toPlayer = player.pos.clone().sub(npc.pos).normalize();
      const { x, z } = npc.facing;
      assert.ok(toPlayer.x * x + toPlayer.z * z > 0.999);
      assert.equal(npc.character.root.rotation.y, npc.player.yaw);
    }
  }
  assert.ok(npc.facing.x > 0.22);
  const last = npc.charge.dir.clone();
  for (let i = 0; i < 3 && !npc.chargeTrail; i++) tick(60, 0.75);
  assert.ok(npc.chargeTrail.dir.dot(last) > 0.999);
  const launch = npc.chargeTrail.dir.clone();
  for (let i = 0; i < 16; i++) {
    tick(60, 0.75);
    assert.ok(npc.charge.dir.angleTo(launch) <= 14 * Math.PI / 180 + 1e-6);
  }
  assert.ok(npc.chargeTrail.dir.equals(launch));
  assert.ok(Math.abs(npc.chargeTrail.bend) > 0.005);
});

test('a slight cut bends the shoulder and scorch together in both directions', async () => {
  const { player, npc, place, tick } = await match();
  for (const sign of [-1, 1]) {
    place(4.4);
    tick();
    for (let i = 0; i < CHARGE_LOAD * 60 + 25 && !player.reaction; i++) tick(60, 0, 0.43 * sign);
    const t = npc.chargeTrail;
    assert.ok(npc.action.turn * sign < -0.06);
    assert.ok(Math.abs(npc.action.turn) <= 14 * Math.PI / 180 + 1e-6);
    assert.equal(player.reaction?.type, 'fall');
    const endZ = t.origin.z + t.dir.z * t.length - t.dir.x * t.bend * t.length ** 2;
    assert.ok(Math.abs(endZ - npc.pos.z) < 0.1);
    assert.ok(endZ * sign < -0.15);
  }
});

test('a fast lateral sprint escapes the turn limit and a miss costs the full six seconds', async () => {
  const { player, npc, ball, duel, tick } = await match();
  player.place(1, 0, Math.PI);
  player.hasBall = true;
  player.vel.z = ball.vel.z = -5.2;
  player.speedF = 5.2;
  ball.pos.set(1, ball.R, -0.5);
  tick(60, 0, 1);
  assert.equal(npc.chargeCD, 6);
  for (let i = 0; i < CHARGE_LOAD * 60 + 35; i++) {
    tick(60, 0, 1);
    assert.equal(player.reaction, null);
  }
  assert.equal(npc.action, null);
  assert.equal(duel.owner, player);
  npc.player.place(player.pos.x + 4, player.pos.z, -Math.PI / 2);
  npc.tickCharge(npc.chargeCD - 0.02);
  npc._decide(player, ball, duel);
  assert.equal(npc.action, null);
  npc.tickCharge(0.04);
  npc._decide(player, ball, duel);
  assert.equal(npc.action.type, 'fire_charge');
});

test('a kick request, goal or keeper claim during the tell cancels the charge', async () => {
  const { npc, duel, ball, player, tick, place } = await match();
  for (const cancel of [
    () => player.requestKick({ power: 0.7, target: new Vector3(25, 0, 1), onContact() {} }),
    () => { ball.goalSide = 1; },
    () => { duel.keeper = { holdingBall: true, pos: new Vector3(24, 0, 0), radius: 0.3 }; },
  ]) {
    place();
    tick();
    assert.equal(npc.state, 'fire_charge');
    cancel();
    for (let i = 0; i < 14; i++) tick();
    assert.equal(npc.action, null);
    assert.ok(npc.pos.x > 4.9);
    assert.equal(npc.chargeTrail, null);
    assert.equal(player.reaction, null);
    assert.equal(npc.stats.falls, 0);
  }
});

test('defensive close-up fits the duel and restores the input camera on narrow and wide screens', async () => {
  const { player, npc, ball, camera, tick, place } = await match();
  const rig = { camera, mode: 'side', follow: player, shadowFocus: new Vector3() };
  const base = camera.position.clone(), rotation = camera.quaternion.clone(), fov = camera.fov;
  const shot = new ShotCamera();
  for (const [x, z] of [[4.78, 0], [0, 4], [0, -0.68]]) {
    place();
    npc.player.place(1 + x, z, Math.atan2(-x, -z));
    for (let i = 0; i < 90; i++) tick();
    assert.equal(npc.state, 'fire_charge');
    for (const aspect of [9 / 19, 16 / 9, 20 / 9]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      assert.equal(shot.applyFireCharge(rig, npc, player, ball, 1 / 60, true), true);
      for (const pos of [player.pos, npc.pos, ball.pos]) {
        for (const y of pos === ball.pos ? [ball.R] : [0, 1.8]) {
          const point = pos.clone().setY(y).project(camera);
          assert.ok(Math.abs(point.x) < 0.88 && Math.abs(point.y) < 0.9 && Math.abs(point.z) <= 1);
        }
      }
      shot.restore(camera);
      assert.deepEqual(camera.position, base);
      assert.ok(camera.quaternion.equals(rotation));
      assert.equal(camera.fov, fov);
    }
  }
  assert.equal(shot.applyFireCharge(rig, npc, player, ball, 1 / 60, false), false);
  rig.mode = 'free';
  assert.equal(shot.applyFireCharge(rig, npc, player, ball, 1 / 60, true), false);
});

test('a pass during slow motion cancels the windup once without starting a dash', async () => {
  const { player, npc, tick } = await match();
  const events = [];
  npc.onCharge = () => events.push('cast');
  npc.onChargeCancel = () => events.push('cancel');
  npc.onChargeLaunch = () => events.push('launch');
  const start = player.pos.x;
  for (let i = 0; i < 61; i++) tick(60, 1);
  assert.ok(Math.abs(npc.charge.t - 1) < 1e-6);
  assert.ok(player.pos.x > start && player.pos.x < start + 1.5);
  player.requestKick({ power: 0.4, target: new Vector3(25, 0, 1), onContact() {} });
  tick();
  assert.equal(npc.chargeRate, 1);
  for (let i = 0; i < 70; i++) tick();
  assert.deepEqual(events, ['cast', 'cancel']);
  assert.equal(npc.chargeTrail, null);
});

test('the same flame shader transfers to the falling rig and fades without changing pitch scorch', async () => {
  const { player, npc, tick } = await match();
  const scene = new Scene();
  const scorch = new Vector4(2, 3, 0.7, 0.3);
  const shared = {
    uScorch: { value: scorch },
    uChargeBend: { value: 0 },
    uChargePath: { value: new Vector4(0, 0, 0, 0) },
    uChargeBurn: { value: new Vector4(0, 0, 0, 0) },
  };
  const draw = createFireChargeEffect(scene, shared, {}, { tier: 'low' }, npc, player);
  const group = scene.getObjectByName('tubrukan-api');
  const [flames, track, sparks] = group.children;
  const { uniforms, fragmentShader } = flames.material;
  assert.equal(fragmentShader, ringFragment);
  let height = 0, drop = 0;
  for (let i = 0; i < CHARGE_LOAD * 60 + 68; i++) {
    tick();
    draw(1 / 60, 640, true);
    assert.equal(sparks.visible, false);
    if (player.reaction && flames.visible) {
      const hip = player.character.root.getObjectByName('DEF-hips').getWorldPosition(new Vector3());
      assert.ok(uniforms.uHips.value.distanceTo(hip) < 0.001);
      height ||= hip.y;
      drop = Math.max(drop, height - hip.y);
    }
  }
  assert.ok(drop > 0.45);
  assert.equal(flames.visible, false);
  assert.equal(track.visible, true);
  assert.equal(track.material.fragmentShader, ringFragment);
  const path = shared.uChargePath.value;
  const burn = shared.uChargeBurn.value;
  assert.deepEqual(path.toArray(), [5, 0, -1, 0]);
  assert.ok(burn.x > 3 && burn.x < 4, 'the burn must end at impact');
  const length = burn.x;
  const heat = burn.w;
  const advance = seconds => {
    for (let i = 0; i < seconds * 20; i++) {
      tick(20);
      draw(1 / 20, 640, false);
    }
  };
  advance(1);
  assert.equal(burn.x, length);
  assert.ok(burn.w > 0 && burn.w < heat);
  advance(TRACK_FLAME_TIME - 1.8);
  assert.equal(group.visible, false);
  assert.equal(burn.w, 0);
  assert.ok(burn.z > 0.8 && burn.z <= 1);
  advance(TRACK_CHAR_TIME - 1.4);
  assert.ok(burn.z > 0 && burn.z < 1);
  advance(1.5);
  assert.equal(npc.chargeTrail, null);
  assert.deepEqual(burn.toArray(), [0, 0, 0, 0]);
  assert.deepEqual(scorch.toArray(), [2, 3, 0.7, 0.3]);
});
