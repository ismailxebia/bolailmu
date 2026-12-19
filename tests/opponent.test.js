import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createOpponentCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Opponent } from '../src/game/opponent.js';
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

async function createMatch(map = parkMap) {
  const [playerChar, opponentChar] = await Promise.all([
    createCharacter(loader),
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
  return { player, opponent, ball, duel, shot, playerChar, opponentChar, tick };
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


test('goal, keeper possession and penalty coverage stop loose-ball pursuit', async () => {
  const { player, opponent, ball, duel } = await createMatch();
  const camera = new PerspectiveCamera();
  player.place(0, 0, Math.PI / 2);
  for (const [x, expected] of [[23, 'cover_box'], [25.4, 'goal'], [-25.4, 'goal']]) {
    opponent.player.place(18, 0, -Math.PI / 2);
    opponent.action = null;
    opponent.decisionT = 0;
    ball.pos.set(x, BALL_R, 0);
    opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
    assert.equal(opponent.state, expected);
  }
  duel.keeper = { holdingBall: true };
  ball.pos.set(18, BALL_R, 0);
  opponent.decisionT = 0;
  opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
  assert.equal(duel.playState, 'keeper_ball');
  assert.equal(opponent.state, 'cover');
});

test('left goal produces one kickoff and then returns to live play', async () => {
  const { ball, duel } = await createMatch();
  ball.pos.set(-25.4, BALL_R, 0);
  assert.equal(duel.beginFrame(0.6), 'goal_left');
  assert.equal(duel.beginFrame(0.6), 'kickoff');
  ball.reset();
  assert.equal(duel.beginFrame(0), 'live');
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
