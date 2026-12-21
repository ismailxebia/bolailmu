import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createOpponentCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Opponent } from '../src/game/opponent.js';
import { Defense, STOMP_HIT, CAST_END, POOL_TIME, POOL_RADIUS, TRAP_CD, QUAKE_RADIUS, QUAKE_CD, QUAKE_TRAVEL, QUAKE_TIME } from '../src/game/defense.js';
import { ShotCamera } from '../src/camera/shotCamera.js';
import { DuelSystem } from '../src/game/duel.js';
import { Ball } from '../src/game/ball.js';
import { SharkShot } from '../src/game/sharkShot.js';
import { applyReaction } from '../src/game/reaction.js';
import { sweepCapsules } from '../src/game/contacts.js';
import { goalColliders } from '../src/game/colliders.js';
import { parkMap } from '../src/maps/park.js';
import { kampungMap } from '../src/maps/kampung.js';
import { BALL_R } from '../src/world/pitch.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = {
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
};
const idle = { x: 0, y: 0, sprint: false, charging: false };

async function createMatch(map = parkMap, hero = 'player') {
  const [playerChar, opponentChar] = await Promise.all([
    createCharacter(loader, hero),
    createOpponentCharacter(loader),
  ]);
  const colliders = goalColliders([], map.field);
  const player = new Player(playerChar, colliders, map.bounds, map.start);
  const opponent = new Opponent(opponentChar, colliders, map.bounds, map.field);
  const mesh = new Object3D();
  mesh.position.y = BALL_R;
  const ball = new Ball(mesh, colliders, map.bounds, map.field);
  const duel = new DuelSystem(player, opponent, ball);
  const shot = new SharkShot(player, ball, 1);
  const cancelShot = () => {
    if (shot.stage === 'windup' || shot.stage === 'idle') shot.cancel();
  };
  player.onReaction = cancelShot;
  player.onBallLost = cancelShot;
  const camera = new PerspectiveCamera();
  camera.position.set(0, 10, 20);
  camera.lookAt(0, 0, 0);
  const prev = new Vector3();

  function tick(dt = 1 / 60, input = idle) {
    duel.beginFrame();
    prev.copy(ball.pos);
    player.update(dt, input, camera, ball);
    opponent.update(dt, player, ball, camera, duel, prev);
    duel.resolveBodies();
    if (player.ballRadius > 0) ball.pushFrom(player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.ballRadius);
    if (opponent.ballRadius > 0) ball.pushFrom(opponent.pos.x, opponent.pos.z, opponent.vel.x, opponent.vel.z, opponent.ballRadius);
    if (!player.struck && !opponent.struck) ball.update(dt);
    duel.endFrame();
    shot.update(dt, dt);
  }
  return { player, opponent, ball, duel, shot, playerChar, opponentChar, camera, tick };
}

test('opponent has independent rig, kit materials, and distinct head parts', async () => {
  const { playerChar, opponentChar } = await createMatch();
  const pBody = playerChar.root.getObjectByName('player-body');
  const oBody = opponentChar.root.getObjectByName('player-body');
  assert.equal(opponentChar.root.name, 'opponent');
  assert.equal(oBody.skeleton.bones.length, 53);
  assert.notEqual(pBody.skeleton.bones[0], oBody.skeleton.bones[0]);
  assert.notEqual(pBody.material, oBody.material);
  assert.equal(opponentChar.root.getObjectByName('player-hair').visible, false);
  for (const name of ['Hair_Long', 'Eyebrows_Regular', 'Hair_Beard']) {
    assert.ok(opponentChar.root.getObjectByName(name), name);
  }
  assert.equal(opponentChar.getCapsules().length, 13);
});

test('opponent engagement radius selects goal-side pressure and returns outside it', async () => {
  const { player, opponent, ball, duel } = await createMatch();
  player.place(5, 0, Math.PI / 2);
  opponent.player.place(10, 0, -Math.PI / 2);
  ball.pos.set(5.6, BALL_R, 0);
  player.hasBall = true;
  duel.owner = player;
  opponent.update(1 / 60, player, ball, new PerspectiveCamera(), duel, ball.pos);
  assert.equal(opponent.state, 'chase');
  assert.ok(opponent.moveX > ball.pos.x);

  player.place(-15, 0, Math.PI / 2);
  ball.pos.set(-14.4, BALL_R, 0);
  opponent.engaged = false;
  opponent.decisionT = 0;
  opponent.update(1 / 60, player, ball, new PerspectiveCamera(), duel, ball.pos);
  assert.equal(opponent.state, 'return');
});

test('engagement radius has hysteresis on both maps', async () => {
  for (const map of [parkMap, kampungMap]) {
    const { player, opponent, ball, duel } = await createMatch(map);
    opponent.player.place(0, 0, -Math.PI / 2);
    player.place(opponent.engageRadius - 0.2, 0, Math.PI / 2);
    ball.pos.set(player.pos.x + 0.5, BALL_R, 0);
    player.hasBall = true;
    duel.owner = player;
    opponent.update(1 / 60, player, ball, new PerspectiveCamera(), duel, ball.pos);
    assert.equal(opponent.engaged, true);
    player.place(opponent.engageRadius * 1.2, 0, Math.PI / 2);
    player.hasBall = true;
    ball.pos.set(player.pos.x + 0.5, BALL_R, 0);
    opponent.decisionT = 0;
    opponent.update(1 / 60, player, ball, new PerspectiveCamera(), duel, ball.pos);
    assert.equal(opponent.engaged, true);
    player.place(opponent.engageRadius * 1.31, 0, Math.PI / 2);
    player.hasBall = true;
    ball.pos.set(player.pos.x + 0.5, BALL_R, 0);
    opponent.decisionT = 0;
    opponent.update(1 / 60, player, ball, new PerspectiveCamera(), duel, ball.pos);
    assert.equal(opponent.engaged, false);
  }
});

test('loose ball acquisition has only one owner', async () => {
  const { player, opponent, ball, duel, tick } = await createMatch();
  player.place(-0.55, 0, Math.PI / 2);
  opponent.player.place(0.55, 0, -Math.PI / 2);
  ball.pos.set(0, BALL_R, 0);
  tick();
  assert.equal(Number(player.hasBall) + Number(opponent.hasBall), 1);
  assert.ok(duel.owner === player || duel.owner === opponent.player);
});

for (const fps of [20, 60]) {
  test(`standing tackle resolves real boot contact at ${fps} fps`, async () => {
    const { player, opponent, ball, duel, tick } = await createMatch();
    opponent.player.place(0, 0, Math.PI / 2);
    player.place(1.0, 0, Math.PI / 2);
    ball.pos.set(0.66, BALL_R, 0);
    player.hasBall = true;
    duel.owner = player;
    opponent._startAction('standing_tackle', ball.pos, ball);
    for (let i = 0; i < Math.ceil(0.55 * fps); i++) tick(1 / fps);
    assert.equal(opponent.stats.steals, 1);
    assert.ok(ball.speed > 0.5);
    assert.equal(player.hasBall, false);
    assert.ok(!opponent.hasBall || duel.owner === opponent.player);
    assert.ok(Number.isFinite(ball.vel.x + ball.vel.y + ball.vel.z));
  });
}

test('slide contact is swept, causes a physical reaction, and recovers at 20 fps', async () => {
  const { player, opponent, ball, duel, tick } = await createMatch();
  opponent.player.place(0, 0, Math.PI / 2);
  opponent.vel.set(5.4, 0, 0);
  player.place(1.75, 0, -Math.PI / 2);
  player.vel.set(-4, 0, 0);
  ball.pos.set(1.25, BALL_R, 0);
  player.hasBall = true;
  duel.owner = player;
  opponent._startAction('slide', ball.pos, ball);
  let sawReaction = false;
  for (let i = 0; i < 40; i++) {
    tick(1 / 20);
    sawReaction ||= !!player.reaction;
    for (const value of [...opponent.pos.toArray(), ...player.pos.toArray(), ...ball.pos.toArray()]) {
      assert.ok(Number.isFinite(value));
    }
  }
  assert.equal(opponent.stats.slides, 1);
  assert.equal(opponent.stats.steals, 1);
  assert.equal(sawReaction, true);
  assert.equal(opponent.action, null);
});

test('body-first slide still deflects the ball without crediting a clean steal', async () => {
  const { player, opponent, ball, duel, tick } = await createMatch();
  opponent.player.place(0, 0, Math.PI / 2);
  opponent.vel.set(5.4, 0, 0);
  player.place(1.75, 0, Math.PI / 2);
  ball.pos.set(2.25, BALL_R, 0);
  player.hasBall = true;
  duel.owner = player;
  opponent._startAction('slide', ball.pos, ball);
  let sawReaction = false;
  let sawBallContact = false;
  for (let i = 0; i < 40; i++) {
    tick(1 / 20);
    sawReaction ||= !!player.reaction;
    sawBallContact ||= !!opponent.action?.hitBall;
  }
  assert.equal(sawBallContact, true);
  assert.equal(opponent.stats.steals, 0);
  assert.equal(sawReaction, true);
  assert.ok(ball.speed > 0.5);
});

test('fall reaction inherits momentum and returns control after getting up', async () => {
  const { player, ball, playerChar } = await createMatch();
  player.vel.set(3, 0, 0);
  applyReaction(player, 'fall', new Vector3(1, 0, 0.2), 1, true);
  assert.equal(player.hasBall, false);
  assert.equal(player.kickQueue, null);
  let minJointY = Infinity;
  const camera = new PerspectiveCamera();
  const probe = new Vector3();
  for (let i = 0; i < 130; i++) {
    player.update(1 / 60, idle, camera, ball);
    for (const name of ['DEF-head', 'DEF-footL', 'DEF-footR', 'DEF-toeL', 'DEF-toeR']) {
      playerChar.root.getObjectByName(name).getWorldPosition(probe);
      minJointY = Math.min(minJointY, probe.y);
    }
  }
  assert.equal(player.reaction, null);
  assert.ok(minJointY > 0);
  assert.equal(playerChar.root.getObjectByName('player-model').position.y, 0);
  assert.ok(player.controlLock <= 0.01);
});

test('a reaction before ultimate contact cancels windup and preserves energy', async () => {
  const { player, ball, duel, shot, tick } = await createMatch();
  player.place(13.4, 0, Math.PI / 2);
  ball.pos.set(14, BALL_R, 0);
  player.hasBall = true;
  duel.owner = player;
  assert.equal(shot.request(false), true);
  tick();
  assert.equal(shot.stage, 'windup');
  applyReaction(player, 'fall', new Vector3(-1, 0, 0), 1, true);
  assert.equal(shot.stage, 'idle');
  assert.equal(shot.energy, 1);
});

test('opponent turns a recovered ball into an attack toward the left goal', async () => {
  const { player, opponent, ball, duel, tick } = await createMatch();
  opponent.player.place(5, 0, -Math.PI / 2);
  player.place(-15, 5, Math.PI / 2);
  ball.pos.set(4.4, BALL_R, 0);
  opponent.hasBall = true;
  duel.owner = opponent.player;
  for (let i = 0; i < 60; i++) tick();
  assert.equal(opponent.state, 'attack');
  assert.ok(opponent.pos.x < 5);
  assert.ok(duel.owner === opponent.player || opponent.player.kickQueue || ball.vel.x < 0);
});

test('opponent reset clears action, reaction, and cooldowns', async () => {
  const { opponent, ball } = await createMatch();
  opponent._startAction('slide', ball.pos, ball);
  applyReaction(opponent.player, 'fall', new Vector3(1, 0, 0), 1, true);
  opponent.reset();
  assert.equal(opponent.action, null);
  assert.equal(opponent.reaction, null);
  assert.equal(opponent.tackleCD, 0);
  assert.equal(opponent.slideCD, 0);
  assert.equal(opponent.hasBall, false);
});


function score(ball, side) {
  ball.reset();
  ball.pos.set(side * (ball.goal.halfLength - 0.08), ball.R, 0);
  ball.vel.set(side * 10, 0, 0);
  ball.update(0.05);
}

test('goal, keeper possession and penalty coverage stop loose-ball pursuit', async () => {
  const { player, opponent, ball, duel } = await createMatch();
  const camera = new PerspectiveCamera();
  player.place(0, 0, Math.PI / 2);
  for (const [x, expected] of [[23, 'cover_box'], [25.4, 'goal'], [-25.4, 'goal']]) {
    opponent.player.place(18, 0, -Math.PI / 2);
    opponent.action = null;
    opponent.decisionT = 0;
    if (expected === 'goal') score(ball, Math.sign(x));
    else ball.pos.set(x, BALL_R, 0);
    opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
    assert.equal(opponent.state, expected);
  }
  ball.reset();
  duel.keeper = { holdingBall: true };
  ball.pos.set(18, BALL_R, 0);
  opponent.decisionT = 0;
  opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
  assert.equal(duel.playState, 'keeper_ball');
  assert.equal(opponent.state, 'cover');
});

test('both goals wait for the celebration to request kickoff', async () => {
  const { ball, duel } = await createMatch();
  for (const side of [-1, 1]) {
    score(ball, side);
    for (let i = 0; i < 14; i++) {
      assert.equal(duel.beginFrame(0.5), side < 0 ? 'goal_left' : 'goal_right');
      assert.equal(duel.owner, null);
    }
    ball.reset();
    assert.equal(duel.beginFrame(0), 'live');
  }
});

test('swept body capsules detect a crossing between frame endpoints', () => {
  const a = { ax: 0, ay: 0, az: 0, bx: 0, by: 1, bz: 0, r: 0.1, zone: 'leg', side: 1 };
  const b0 = { ...a, ax: -1, bx: -1, zone: 'foot' };
  const b1 = { ...a, ax: 1, bx: 1, zone: 'foot' };
  const hit = sweepCapsules([a], [a], [b0], [b1]);
  assert.ok(hit);
  assert.ok(hit.s > 0.3 && hit.s < 0.7);
});

test('every slide contact reads the rig from the same action substep', async () => {
  const { player, opponent, ball, duel, opponentChar, tick } = await createMatch();
  opponent.player.place(0, 0, Math.PI / 2);
  opponent.vel.set(5.4, 0, 0);
  player.place(1.75, 0, -Math.PI / 2);
  ball.pos.set(1.25, BALL_R, 0);
  player.hasBall = true;
  duel.owner = player;
  let poseT = -1;
  const checks = [];
  const update = opponentChar.update;
  opponentChar.update = (dt, st) => {
    poseT = opponent.action?.t ?? -1;
    update(dt, st);
  };
  const contacts = opponent._tryContacts;
  opponent._tryContacts = function (...args) {
    checks.push([this.action.t, poseT]);
    return contacts.apply(this, args);
  };
  opponent._startAction('slide', ball.pos, ball);
  for (let i = 0; i < 12; i++) tick(1 / 20);
  assert.ok(checks.length > 0);
  for (const [actionT, rigT] of checks) assert.equal(actionT, rigT);
});

test('get-up changes hip height and limb pose throughout the phase', async () => {
  const { player, ball, playerChar } = await createMatch();
  const camera = new PerspectiveCamera();
  const hips = playerChar.root.getObjectByName('DEF-hips');
  const samples = [];
  applyReaction(player, 'fall', new Vector3(1, 0, 0.2), 1, true);
  for (let i = 0; i < 110; i++) {
    player.update(1 / 60, idle, camera, ball);
    if (player.reaction?.phase === 'getup') {
      samples.push({ t: player.reaction.t, y: hips.getWorldPosition(new Vector3()).y, q: hips.quaternion.toArray() });
    }
  }
  assert.ok(samples.length >= 2);
  const heights = samples.map((s) => s.y);
  assert.ok(Math.max(...heights) - Math.min(...heights) > 0.15);
  assert.notDeepEqual(samples.at(-1).q, samples[0].q);
});

test('late recovery accepts gentle input before returning to full control', async () => {
  const { player, ball } = await createMatch();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 10, 20);
  camera.lookAt(0, 0, 0);
  applyReaction(player, 'fall', new Vector3(1, 0, 0), 1, true);
  let movedByInput = false;
  for (let i = 0; i < 105; i++) {
    player.update(1 / 60, { ...idle, y: 1 }, camera, ball);
    if (player.reaction?.phase === 'getup' && player.reaction.t > 0.65 && player.speed > 0.05) movedByInput = true;
  }
  assert.equal(movedByInput, true);
});

test('slide pose faces forward, hugs the grass, extends the lead boot, and joins get-up cleanly', async () => {
  const { opponentChar } = await createMatch();
  const loc = (boneName, yaw) => {
    const f = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const l = new Vector3(f.z, 0, -f.x);
    const w = opponentChar.root.getObjectByName(boneName).getWorldPosition(new Vector3());
    return { x: w.dot(l), y: w.y, z: w.dot(f) };
  };
  for (const yaw of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
    for (const side of [-1, 1]) {
      opponentChar.root.position.set(0, 0, 0);
      opponentChar.root.rotation.set(0, yaw, 0);
      opponentChar.snapFeet();
      opponentChar.update(1 / 60, {
        speed: 0,
        vel: new Vector3(),
        yawRate: 0,
        accelFwd: 0,
        accelSide: 0,
        look: null,
        action: { type: 'slide', phase: 0.5, side, weight: 1 },
      });
      opponentChar.root.updateMatrixWorld(true);
      const shL = loc('DEF-upper_armL', yaw);
      const shR = loc('DEF-upper_armR', yaw);
      const leftLen = Math.hypot(shL.x - shR.x, shL.z - shR.z);
      const chestFwdZ = (shL.x - shR.x) / leftLen;
      const hip = loc('DEF-hips', yaw);
      const leadFoot = loc(side > 0 ? 'DEF-footL' : 'DEF-footR', yaw);
      const handL = loc('DEF-handL', yaw);
      const handR = loc('DEF-handR', yaw);
      assert.ok(chestFwdZ > 0.85, `chestFwdZ=${chestFwdZ} yaw=${yaw} side=${side}`);
      assert.ok(hip.y >= 0.16 && hip.y <= 0.34, `hip.y=${hip.y} yaw=${yaw} side=${side}`);
      assert.ok(leadFoot.z > 0.65 && leadFoot.y < 0.30, `leadFoot=${JSON.stringify(leadFoot)}`);
      assert.ok(Math.min(hip.y, leadFoot.y, handL.y, handR.y) > 0);
    }
  }
  const yaw = Math.PI / 2;
  const sample = (action) => {
    opponentChar.root.position.set(0, 0, 0);
    opponentChar.root.rotation.set(0, yaw, 0);
    opponentChar.snapFeet();
    opponentChar.update(1 / 60, { speed: 0, vel: new Vector3(), yawRate: 0, accelFwd: 0, accelSide: 0, look: null, action });
    opponentChar.root.updateMatrixWorld(true);
    return {
      hip: loc('DEF-hips', yaw),
      hL: loc('DEF-handL', yaw),
      hR: loc('DEF-handR', yaw),
    };
  };
  const endSlide = sample({ type: 'slide', phase: 1, side: -1, weight: 1 });
  const startGetup = sample({ type: 'getup', mode: 'slide', phase: 0, side: -1, pitch: -0.96, roll: 0.28, weight: 1 });
  assert.ok(Math.abs(startGetup.hip.y - endSlide.hip.y) < 0.05);
  assert.ok(Math.hypot(startGetup.hL.y - endSlide.hL.y, startGetup.hL.z - endSlide.hL.z) < 0.08);
  assert.ok(Math.hypot(startGetup.hR.y - endSlide.hR.y, startGetup.hR.z - endSlide.hR.z) < 0.08);
});

test('penalty box outside the small box is actively contested unless keeper rushes, and settled NPC faces ball', async () => {
  const { player, opponent, ball, duel } = await createMatch();
  const camera = new PerspectiveCamera();
  camera.position.set(0, 10, 20);
  camera.lookAt(0, 0, 0);
  player.place(21.2, 0, -Math.PI / 2);
  opponent.player.place(15.5, 0, Math.PI / 2);
  ball.pos.set(19, BALL_R, 0);
  duel.keeper = { holdingBall: false, state: 'guard' };
  opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
  assert.equal(duel.inKeeperZone(ball.pos), false);
  assert.equal(opponent.state, 'chase_loose');

  duel.keeper = { holdingBall: false, state: 'rush' };
  opponent.decisionT = 0;
  opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
  assert.equal(duel.inKeeperZone(ball.pos), true);
  assert.equal(opponent.state, 'cover_box');

  // When settled in cover_box facing sideways, NPC smoothly turns to face the ball.
  duel.keeper = { holdingBall: false, state: 'guard' };
  ball.pos.set(23, BALL_R, 0);
  player.place(0, 0, Math.PI / 2);
  opponent.player.place(18.3, 0, 0);
  opponent.decisionT = 0;
  for (let i = 0; i < 60; i++) opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
  assert.equal(opponent.state, 'cover_box');
  assert.ok(Math.abs(opponent.player.yaw - Math.PI / 2) < 0.12);
});

test('glancing foot graze only stumbles a dribbler while a direct slide causes a fall', async () => {
  const runCase = async (x, zOff, pVx, oVx, inputX) => {
    const { player, opponent, ball, duel, tick } = await createMatch();
    player.place(x, zOff, Math.PI / 2);
    player.vel.set(pVx, 0, 0);
    player.speedF = Math.max(0, pVx);
    opponent.player.place(0, 0, Math.PI / 2);
    opponent.vel.set(oVx, 0, 0);
    opponent.player.speedF = oVx;
    ball.pos.set(x + 0.55, BALL_R, zOff);
    player.hasBall = true;
    duel.owner = player;
    opponent._startAction('slide', new Vector3(2.4, 0, 0), ball);
    let rxType = null;
    let keptBall = null;
    for (let i = 0; i < 40; i++) {
      tick(1 / 60, { x: inputX, y: 0, sprint: false, charging: false });
      if (player.reaction && !rxType) {
        rxType = player.reaction.type;
        keptBall = player.hasBall;
      }
    }
    return { rxType, keptBall, falls: opponent.stats.falls };
  };
  const grazeDribble = await runCase(1.25, -0.40, 2.0, 4.4, 0.5);
  assert.equal(grazeDribble.rxType, 'stumble');
  assert.equal(grazeDribble.keptBall, true);
  assert.equal(grazeDribble.falls, 0);

  const grazeStand = await runCase(1.75, -0.40, 0.0, 5.4, 0);
  assert.equal(grazeStand.rxType, 'stumble');
  assert.equal(grazeStand.falls, 0);

  const solid = await runCase(1.75, 0.0, 0.0, 5.4, 0);
  assert.equal(solid.rxType, 'fall');
  assert.equal(solid.keptBall, false);
  assert.equal(solid.falls, 1);
});

test('fall transitions cleanly into mode-matched get-up across back, front, and side falls', async () => {
  const { playerChar } = await createMatch();
  const yaw = Math.PI / 2;
  const sample = (action) => {
    playerChar.root.position.set(0, 0, 0);
    playerChar.root.rotation.set(0, yaw, 0);
    playerChar.snapFeet();
    playerChar.update(1 / 60, { speed: 0, vel: new Vector3(), yawRate: 0, accelFwd: 0, accelSide: 0, look: null, action });
    playerChar.root.updateMatrixWorld(true);
    const f = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const l = new Vector3(f.z, 0, -f.x);
    const loc = (n) => {
      const w = playerChar.root.getObjectByName(n).getWorldPosition(new Vector3());
      return { x: w.dot(l), y: w.y, z: w.dot(f) };
    };
    return {
      hip: loc('DEF-hips'),
      hL: loc('DEF-handL'),
      hR: loc('DEF-handR'),
      fL: loc('DEF-footL'),
      fR: loc('DEF-footR'),
    };
  };
  for (const [mode, pitch, roll] of [['back', -1.18, 0], ['front', 1.18, 0], ['side', 0, -0.42]]) {
    const endFall = sample({ type: 'fall', mode, phase: 1, pitch, roll, side: -1, weight: 1 });
    const startUp = sample({ type: 'getup', mode, phase: 0, pitch, roll, side: -1, weight: 1 });
    const midUp = sample({ type: 'getup', mode, phase: 0.45, pitch, roll, side: -1, weight: 1 });
    const endUp = sample({ type: 'getup', mode, phase: 0.96, pitch, roll, side: -1, weight: 0.1 });
    assert.ok(Math.abs(startUp.hip.y - endFall.hip.y) < 0.12, `${mode} hip jump`);
    assert.ok(Math.hypot(startUp.hL.y - endFall.hL.y, startUp.hL.z - endFall.hL.z) < 0.15, `${mode} hL jump`);
    assert.ok(Math.hypot(startUp.hR.y - endFall.hR.y, startUp.hR.z - endFall.hR.z) < 0.15, `${mode} hR jump`);
    assert.ok(midUp.hip.y > startUp.hip.y + 0.15 && endUp.hip.y > midUp.hip.y, `${mode} rise curve`);
    assert.ok(Math.min(endFall.hip.y, startUp.fL.y, startUp.fR.y, endFall.hL.y, endFall.hR.y) > 0);
  }
});

test('keeper plays a short ground pass to an unblocked NPC teammate and throws long when blocked', async () => {
  const { Goalkeeper } = await import('../src/game/keeper.js');
  const { createGoalkeeperCharacter } = await import('../src/game/character.js');
  const kChar = await createGoalkeeperCharacter(loader);
  const runCase = async (map, px, pz) => {
    const { player, opponent, ball } = await createMatch(map);
    const colliders = goalColliders([], map.field);
    const keeper = new Goalkeeper(kChar, colliders, map.bounds, map.field, { rng: () => 0.9 });
    const duel = new DuelSystem(player, opponent, ball, keeper);
    const camera = new PerspectiveCamera();
    const prev = new Vector3();
    player.place(px, pz, Math.PI / 2);
    opponent.player.place(map.field.halfLength - map.field.penaltyDepth - 0.5, -4.5, -Math.PI / 2);
    ball.pos.set(keeper.pos.x - 0.25, 1.18, 0);
    keeper._enterCatch(ball);
    let oppGotBall = false;
    for (let i = 0; i < 360; i++) {
      duel.beginFrame(1 / 60);
      prev.copy(ball.pos);
      if (opponent.ballRadius > 0 && !keeper.holdingBall) ball.pushFrom(opponent.pos.x, opponent.pos.z, opponent.vel.x, opponent.vel.z, opponent.ballRadius);
      if (!keeper.holdingBall) ball.update(1 / 60);
      opponent.update(1 / 60, player, ball, camera, duel, prev);
      keeper.update(1 / 60, ball, player, null, prev);
      duel.endFrame();
      if (opponent.hasBall) oppGotBall = true;
    }
    return { throwPass: keeper.throwPass, style: keeper.throwStyle, oppGotBall };
  };
  for (const map of [parkMap, kampungMap]) {
    const open = await runCase(map, 0, 6);
    assert.equal(open.throwPass, true, map.id);
    assert.equal(open.style, 'roll', map.id);
    assert.equal(open.oppGotBall, true, map.id);

    const blocked = await runCase(map, map.field.halfLength - 4.2, -2.1);
    assert.equal(blocked.throwPass, false, map.id);
    assert.equal(blocked.style, 'overarm', map.id);
  }
});

test('defender turns to face the ball before tackling and rejects a prediction behind him', async () => {
  const { player, opponent, ball, duel } = await createMatch();
  player.place(0.6, 0, Math.PI / 2);
  player.hasBall = true;
  opponent.player.place(2, 0, Math.PI / 2);
  ball.pos.set(1.15, ball.R, 0);
  opponent._decide(player, ball, duel);
  assert.equal(opponent.state, 'contain');
  assert.equal(opponent.action, null);
  opponent.player.place(2, 0, -Math.PI / 2);
  ball.vel.set(12, 0, 0);
  opponent._decide(player, ball, duel);
  assert.equal(opponent.action, null);
  ball.vel.set(0, 0, 0);
  opponent._decide(player, ball, duel);
  assert.equal(opponent.action.type, 'standing_tackle');
});

test('running into a tackle keeps the rig continuous at 60 and 120 Hz', async () => {
  for (const fps of [60, 120]) {
    const { player, opponent, ball, duel, tick } = await createMatch();
    player.place(1, 0, Math.PI / 2);
    player.hasBall = true;
    duel.owner = player;
    opponent.player.place(6, 0, -Math.PI / 2);
    ball.pos.set(1.5, ball.R, 0);
    const head = opponent.character.root.getObjectByName('DEF-head');
    const last = new Vector3(), next = new Vector3();
    let started = false;
    for (let i = 0; i < fps * 2; i++) {
      head.getWorldPosition(last);
      tick(1 / fps, { ...idle, x: 1, sprint: true });
      if (opponent.action && opponent.action.t <= 0.05) {
        const speed = head.getWorldPosition(next).distanceTo(last) * fps;
        assert.ok(speed < 12, `head jumped at ${fps} fps (${speed} m/s)`);
        started = true;
      }
    }
    assert.ok(started);
  }
});

test('keeper leaves a teammate in possession alone, even during a loose-ball rush', async () => {
  const { Goalkeeper } = await import('../src/game/keeper.js');
  const { createGoalkeeperCharacter } = await import('../src/game/character.js');
  for (const map of [parkMap, kampungMap]) {
    const { player, opponent, ball } = await createMatch(map);
    const keeper = new Goalkeeper(await createGoalkeeperCharacter(loader), goalColliders([], map.field), map.bounds, map.field);
    const duel = new DuelSystem(player, opponent, ball, keeper);
    player.place(0, 0);
    opponent.player.place(keeper.pos.x - 2, 0, -Math.PI / 2);
    opponent.hasBall = true;
    duel.owner = opponent.player;
    ball.pos.set(opponent.pos.x - 0.5, ball.R, 0);
    for (const state of ['guard', 'rush', 'knee_scoop']) {
      keeper._setState(state);
      for (let i = 0; i < 30; i++) {
        keeper.update(1 / 60, ball, player, null, ball.pos);
        assert.ok(['guard', 'brace'].includes(keeper.state), keeper.state);
      }
      assert.ok(opponent.hasBall);
    }
  }
});

test('recovery cannot reserve a loose ball and goals block new kick requests', async () => {
  const { player, opponent, ball, duel } = await createMatch();
  player.place(-0.7, 0, Math.PI / 2);
  opponent.player.place(0.45, 0, -Math.PI / 2);
  ball.pos.set(0, ball.R, 0);
  opponent.action = { type: 'slide_recover' };
  duel.beginFrame(1 / 60);
  assert.equal(duel.candidate, player);
  score(ball, 1);
  assert.equal(duel.beginFrame(1 / 60), 'goal_right');
  assert.equal(duel.canPlayBall(player), false);
  assert.equal(duel.candidate, null);
});

test('a kick already in progress cannot hit a ball claimed by the keeper', async () => {
  const { player, ball, duel, tick } = await createMatch();
  player.place(0, 0, Math.PI / 2);
  ball.pos.set(0.52, ball.R, 0);
  player.hasBall = true;
  duel.owner = player;
  let contacts = 0, misses = 0;
  player.requestKick({ onContact: () => contacts++, onMiss: () => misses++ });
  tick();
  assert.ok(player.character.kicking);
  duel.keeper = { holdingBall: true, pos: new Vector3(18, 0, 0), radius: 0.32, vel: new Vector3() };
  duel.endFrame();
  for (let i = 0; i < 30; i++) tick();
  assert.equal(contacts, 0);
  assert.equal(misses, 1);
  assert.equal(duel.owner, 'keeper');
});

test('player slide sweeps the ball once, triggers the NPC reaction and completes recovery', async () => {
  for (const fps of [20, 60, 120]) {
    const { player, opponent, duel, ball, shot, camera } = await createMatch();
    player.place(0, 0, Math.PI / 2);
    opponent.player.place(1.75, 0, -Math.PI / 2);
    opponent.vel.set(-4, 0, 0);
    ball.pos.set(1.25, BALL_R, 0);
    duel.owner = opponent.player;
    opponent.hasBall = true;
    const defense = new Defense(player, duel, shot);
    assert.ok(defense.requestSlide({ x: 1, y: 0 }, camera));
    assert.equal(player.ballRadius, 0);
    assert.equal(player.requestKick({}), false);
    assert.equal(defense.requestTrap(true), false);
    assert.equal(defense.requestSlide(idle, camera), false);
    let contacts = 0, reacts = false, recovery = false;
    const prev = new Vector3();
    for (let i = 0; i < fps * 1.75 && defense.action; i++) {
      duel.beginFrame(1 / fps);
      defense.tick(1 / fps);
      prev.copy(ball.pos);
      opponent.update(1 / fps, player, ball, camera, duel, prev);
      defense.slideStep(1 / fps, prev);
      duel.resolveBodies();
      if (player.struck) contacts++;
      else if (!opponent.struck) ball.update(1 / fps);
      duel.endFrame();
      reacts ||= !!opponent.reaction;
      recovery ||= defense.action?.type === 'slide_recover';
    }
    assert.equal(contacts, 1);
    assert.equal(defense.stats.steals, 1);
    assert.ok(reacts && recovery);
    assert.ok(!defense.busy && !player.defending && defense.slideCD > 0);
  }
});

test('a missed slide leaves the ball alone and expires on reset', async () => {
  const { player, duel, shot, ball, camera } = await createMatch();
  const defense = new Defense(player, duel, shot);
  player.place(0, 0, Math.PI / 2);
  ball.pos.set(0, BALL_R, -2);
  assert.ok(defense.requestSlide({ x: 1, y: 0 }, camera));
  for (let i = 0; i < 10; i++) defense.slideStep(0.05, ball.pos);
  assert.equal(ball.speed, 0);
  assert.equal(defense.stats.steals, 0);
  assert.ok(player.pos.x > 1.8);
  defense.reset();
  assert.equal(player.speed, 0);
  assert.equal(defense.slideCD, 0);
  assert.equal(defense.action, null);
});

test('the right knee drives forward, left boot plants and the pool stays where the boot struck', async () => {
  for (const fps of [20, 60]) {
    const { player, playerChar, duel, shot, opponent } = await createMatch();
    const defense = new Defense(player, duel, shot);
    let hits = 0;
    defense.onImpact = () => hits++;
    assert.ok(defense.requestTrap(true));
    assert.equal(defense.requestSlide(idle, null), false);
    assert.equal(player.requestKick({}), false);
    const support = new Vector3();
    const mark = new Vector3();
    let clock = 0;
    while (defense.casting) {
      const dt = 1 / fps;
      defense.tick(dt);
      defense.castStep(dt);
      clock += dt;
      if (clock > 0.48 && clock < 0.70) {
        assert.equal(defense.poolAge, -1);
        const thigh = playerChar.getCapsules().find(c => c.zone === 'leg' && c.side === -1);
        assert.ok(thigh.bx - thigh.ax > 0.2, 'right knee points forward');
        assert.ok(defense.rate > 0 && defense.rate < 0.3);
        assert.ok(defense.boot.y > 0.4);
        assert.ok(playerChar.getFootContact(1, support).y < 0.125);
      }
      if (defense.poolAge >= 0 && defense.poolAge < dt) {
        assert.ok(defense.boot.y < 0.13);
        assert.equal(defense.center.x, defense.boot.x);
        assert.equal(defense.center.z, defense.boot.z);
        mark.copy(defense.center);
      }
      assert.ok(clock < CAST_END + 0.1);
    }
    assert.equal(hits, 1);
    assert.equal(defense.rate, 1);
    assert.ok(Math.abs(defense.poolAge - (clock - STOMP_HIT)) < 0.0001);
    assert.equal(defense.requestTrap(true), false);
    player.pos.x += 5;
    assert.deepEqual(defense.center, mark);
    opponent.pos.copy(mark);
    assert.equal(defense.pace, 1);
    opponent.hasBall = true;
    duel.owner = opponent.player;
    assert.equal(defense.pace, 0.45);
    opponent.pos.x += POOL_RADIUS + 0.01;
    assert.equal(defense.pace, 1);
    opponent.pos.copy(mark);
    defense.tick(POOL_TIME - defense.poolAge - 0.01);
    assert.equal(defense.pace, 0.45);
    defense.tick(0.01);
    assert.equal(defense.pace, 1);
    assert.equal(defense.radius, 0);
    defense.tick(TRAP_CD);
    assert.equal(defense.requestTrap(true), true);
    defense.reset();
    assert.equal(defense.poolAge, -1);
    assert.equal(player.defending, false);
  }
});

test('only off-ball live play permits defense, and the temporary camera always restores the gameplay pose', async () => {
  const { player, duel, shot, camera, ball } = await createMatch(kampungMap);
  const defense = new Defense(player, duel, shot);
  player.hasBall = true;
  assert.equal(defense.requestTrap(true), false);
  assert.equal(defense.requestSlide(idle, camera), false);
  player.hasBall = false;
  shot.stage = 'windup';
  assert.equal(defense.requestTrap(true), false);
  shot.stage = 'idle';
  ball.pos.z = ball.goal.halfWidth + 1;
  assert.equal(defense.requestTrap(true), false);
  ball.reset();
  const rig = { camera, shadowFocus: new Vector3(), follow: true, mode: 'side' };
  const cine = new ShotCamera();
  const pos = camera.position.clone(), rotation = camera.quaternion.clone();
  for (const yaw of [Math.PI / 2, -Math.PI / 2, 0]) {
    player.place(0, 0, yaw);
    for (const aspect of [0.46, 1.78]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      assert.ok(defense.requestTrap(true));
      while (defense.casting) {
        defense.castStep(1 / 30);
        if (!defense.casting) break;
        assert.ok(cine.applyStomp(rig, defense));
        assert.ok(camera.position.distanceTo(player.pos) > 2.3);
        assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
        cine.restore(camera);
        assert.deepEqual(camera.position, pos);
        assert.ok(camera.quaternion.equals(rotation));
      }
      defense.reset();
    }
  }
  assert.ok(defense.requestTrap(false));
  assert.equal(cine.applyStomp(rig, defense), false);
  applyReaction(player, 'stumble', new Vector3(0, 0, 1));
  defense.tick(0.02);
  assert.ok(!defense.busy && defense.poolAge < 0);
});

test('the pool speed limit slows dribbling with the ball, then releases without changing kick velocity', async () => {
  const { player, duel, opponent, ball, shot, camera } = await createMatch();
  const defense = new Defense(player, duel, shot);
  player.place(-10, -6);
  opponent.player.place(5, 0, -Math.PI / 2);
  ball.pos.set(4.46, BALL_R, 0);
  duel.owner = opponent.player;
  opponent.hasBall = true;
  opponent.wasPossession = true;
  opponent.secureT = 1;
  defense.center.copy(opponent.pos);
  defense.poolAge = 1;
  const tick = () => {
    duel.beginFrame(1 / 60);
    opponent.update(1 / 60, player, ball, camera, duel, ball.pos, defense.pace);
    ball.pushFrom(opponent.pos.x, opponent.pos.z, opponent.vel.x, opponent.vel.z, opponent.ballRadius);
    ball.update(1 / 60);
    duel.endFrame();
  };
  for (let i = 0; i < 55; i++) tick();
  assert.equal(duel.owner, opponent.player);
  assert.ok(opponent.speed > 1 && opponent.speed < 3);
  defense.poolAge = -1;
  for (let i = 0; i < 45; i++) tick();
  assert.ok(opponent.speed > 4);
  ball.kick(-1, 0, 17, 3);
  opponent.hasBall = false;
  defense.poolAge = 2;
  defense.center.copy(opponent.pos);
  defense.tick(1 / 60);
  assert.equal(defense.pace, 1);
  assert.equal(ball.speed, 17);
});

test('Gempa propagates from the boot, topples once and frees only a carried ball', async () => {
  for (const [distance, carried, fps] of [[.42,true,24], [QUAKE_RADIUS,true,60], [QUAKE_RADIUS+.01,true,30], [2,false,30]]) {
    const {player, duel, opponent, shot, ball} = await createMatch(kampungMap,'ujang');
    const victim = opponent.player;
    const d = new Defense(player,duel,shot,'ujang');
    player.place(0,0,Math.PI/2);
    assert.ok(d.requestTrap(true));
    assert.equal(d.trapCD,QUAKE_CD);
    d.tick(STOMP_HIT);
    d.castStep(STOMP_HIT);
    assert.equal(d.poolAge,-1);
    assert.equal(d.quakeAge,0);
    assert.equal(d.pace,1);
    victim.place(d.center.x+distance,d.center.z,-Math.PI/2);
    victim.hasBall = carried;
    duel.owner = carried ? victim : null;
    ball.pos.copy(victim.pos).setY(ball.R);
    ball.vel.set(-2,0,1);
    const original = ball.vel.clone();
    let falls = 0;
    victim.onReaction = () => falls++;
    const hit = distance <= QUAKE_RADIUS;
    for (let frame=0; d.casting; frame++) {
      assert.ok(frame < fps*2);
      d.tick(1/fps);
      d.castStep(1/fps);
      if (d.quakeAge < QUAKE_TRAVEL*distance/QUAKE_RADIUS) assert.equal(falls,0);
    }
    assert.equal(falls,hit ? 1 : 0);
    assert.equal(duel.owner,hit ? null : victim);
    assert.equal(victim.hasBall,carried && !hit);
    if (hit) {
      assert.equal(victim.reaction.type,'fall');
      assert.ok(victim.controlLock>1);
    }
    if (hit && carried) assert.ok(ball.vel.y>1 && ball.speed>2);
    else assert.deepEqual(ball.vel,original);
    victim.pos.copy(d.center);
    d.tick(.5);
    assert.equal(falls,hit ? 1 : 0);
    assert.equal(d.pace,1);
    assert.ok(!d.requestTrap(true));
    d.tick(QUAKE_TIME);
    assert.equal(d.quakeAge,-1);
    d.tick(QUAKE_CD);
    assert.ok(d.requestTrap(false));
    d.tick(.35);
    d.castStep(.35);
    applyReaction(player,'fall',new Vector3(1,0,0));
    d.tick(.1);
    assert.ok(!d.casting && d.quakeAge<0);
  }
});
