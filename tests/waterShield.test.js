import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createGoalkeeperCharacter, createOpponentCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Opponent } from '../src/game/opponent.js';
import { Goalkeeper } from '../src/game/keeper.js';
import { DuelSystem } from '../src/game/duel.js';
import { Ball } from '../src/game/ball.js';
import { WaterShield, SHIELD_ACTIVE, SHIELD_CAST, SHIELD_CD, SHIELD_COLLAPSE, SHIELD_ERUPT } from '../src/game/waterShield.js';
import { ShotCamera } from '../src/camera/shotCamera.js';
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

async function makeMatch(map = parkMap) {
  const [pChar, oChar, kChar, allyChar] = await Promise.all([
    createCharacter(loader),
    createOpponentCharacter(loader),
    createGoalkeeperCharacter(loader, 'enemy'),
    createGoalkeeperCharacter(loader, 'ally'),
  ]);
  const colliders = goalColliders([], map.field);
  const player = new Player(pChar, colliders, map.bounds, map.start);
  const opponent = new Opponent(oChar, colliders, map.bounds, map.field);
  const ballMesh = new Object3D();
  const ball = new Ball(ballMesh, colliders, map.bounds, map.field);
  const keeper = new Goalkeeper(kChar, colliders, map.bounds, map.field, { side: 1, rng: () => 0.5 });
  const allyKeeper = new Goalkeeper(allyChar, colliders, map.bounds, map.field, { side: -1, rng: () => 0.5 });
  const duel = new DuelSystem(player, opponent, ball, keeper, allyKeeper);
  const shield = new WaterShield(allyKeeper, duel, map.field);
  return { player, opponent, ball, keeper, allyKeeper, duel, shield };
}

test('both keepers read rollers at the box edge and collect only with lowered gloves', async () => {
  for (const map of [parkMap, kampungMap]) {
    const { ball, player, opponent, keeper, allyKeeper } = await makeMatch(map);
    const edge = map.field.halfLength - map.field.penaltyDepth;
    const prev = new Vector3();
    player.place(0, 0, 0);
    opponent.player.place(0, 0, 0);
    for (const k of [keeper, allyKeeper]) {
      const attacker = k === keeper ? player : opponent.player;
      for (const fps of [20, 60, 120]) for (const speed of [1.3, 5, 8, 9, 11]) {
        k.reset();
        ball.reset();
        ball.pos.set(k.side * (edge - 0.28), ball.R, 1);
        ball.vel.set(k.side * speed, 0, -1);
        const label = [map.id, k.side, fps, speed].join(' ');
        let kneeling = false;
        for (let i = 0; i < fps * 4 && !k.holdingBall; i++) {
          prev.copy(ball.pos);
          ball.update(1 / fps);
          k.update(1 / fps, ball, attacker, null, prev);
          if (i === 0 && speed === 5) assert.equal(k.state, 'rush', label);
          if (k.state === 'knee_scoop') kneeling = true;
          assert.ok(k.pos.x * k.side >= edge - 0.02, 'stays in the area ' + label);
          assert.notEqual(k.state, 'dive', label);
        }
        assert.ok(kneeling && k.holdingBall, label);
        assert.ok(ball.pos.y <= ball.R + 0.01, 'no instant chest catch ' + label);
        const gap = Math.min(...[1, -1].map(s => k.character.getHandPos(s).distanceTo(ball.pos)));
        assert.ok(gap < 0.23, 'real palm contact ' + label);
      }
    }
  }
});

test('a roller must reach the predicted lane and a teammate yields immediately to a pickup', async () => {
  const { ball, player, opponent, keeper, duel } = await makeMatch();
  ball.pos.set(14, ball.R, 0);
  ball.vel.set(9, 0, 0);
  assert.equal(keeper._predictGoalCross(ball, false), null, 'a dying ball stops short');
  ball.pos.set(19, ball.R, 0);
  ball.vel.set(12, 0, 2);
  const pred = keeper._predictGoalCross(ball, false);
  assert.ok(pred.t > pred.dx / 12, 'friction delays arrival');
  assert.ok(ball.predict(pred.t, new Vector3()).distanceTo(pred) < 0.02);
  player.place(0, 0, 0);
  opponent.player.place(13, 1, 0);
  ball.pos.set(15.7, ball.R, 0);
  ball.vel.set(4, 0, 0);
  opponent.state = 'chase_loose';
  opponent.decisionT = 0.11;
  keeper.update(1 / 60, ball, player, null, ball.pos);
  assert.equal(keeper.state, 'rush');
  opponent.update(1 / 60, player, ball, new PerspectiveCamera(), duel, ball.pos);
  assert.equal(opponent.state, 'cover_box');
  assert.ok(Math.abs(opponent.moveZ - ball.pos.z) > 1);
});

test('neither keeper concedes or goes to retrieve a ball that arrives over or behind the net', async () => {
  const { keeper, allyKeeper, ball, duel, opponent, player } = await makeMatch();
  const f = ball.goal;
  const prev = new Vector3();
  for (const k of [keeper, allyKeeper]) {
    let goals = 0;
    k.onGoal = () => goals++;
    for (const [x, y, vx, vy] of [[-0.38, f.goalHeight + 0.43, 4.2, -1.2], [f.goalDepthBottom + 1, ball.R, -12, 0]]) {
      k.reset();
      ball.reset();
      ball.pos.set(k.side * (f.halfLength + x), y, 0);
      ball.vel.set(k.side * vx, vy, 0);
      for (let i = 0; i < 120; i++) {
        prev.copy(ball.pos);
        ball.update(1 / 60);
        k.update(1 / 60, ball, k === keeper ? player : opponent.player, null, prev);
        assert.ok(!['slump', 'retrieve_goal', 'pickup', 'rush'].includes(k.state), k.state);
        assert.ok(!duel.beginFrame(1 / 60).startsWith('goal'));
      }
    }
    assert.equal(goals, 0);
    assert.equal(k.stats.goals, 0);
  }
});

test('ally goalkeeper guards the left goal, faces +X, catches shots, and distributes toward player', async () => {
  const { player, opponent, ball, allyKeeper, duel } = await makeMatch(parkMap);
  assert.ok(allyKeeper.pos.x < -parkMap.field.halfLength + 1.2, `ally keeper home x=${allyKeeper.pos.x}`);
  assert.ok(Math.abs(allyKeeper.yaw - Math.PI / 2) < 0.05, `ally keeper faces +X, got yaw=${allyKeeper.yaw}`);
  assert.equal(allyKeeper.teammate, player);

  // Place player open in our half, fire a moderate shot straight at the ally keeper.
  player.place(-10, 2.5, Math.PI / 2);
  opponent.player.place(-6, -4, -Math.PI / 2);
  ball.pos.set(-16, 0.85, 0.05);
  ball.vel.set(-10.5, 0.5, 0);
  const prev = ball.pos.clone();
  let caught = false;
  let thrownOut = false;
  for (let i = 0; i < 240; i++) {
    prev.copy(ball.pos);
    duel.beginFrame(1 / 60);
    if (!allyKeeper.holdingBall) ball.update(1 / 60);
    allyKeeper.update(1 / 60, ball, opponent.player, null, prev);
    duel.endFrame();
    if (allyKeeper.holdingBall) caught = true;
    if (allyKeeper.stats.throws > 0 && ball.vel.x > 3) {
      thrownOut = true;
      break;
    }
  }
  assert.equal(caught, true, 'ally keeper should catch moderate shot to left goal');
  assert.equal(thrownOut, true, 'ally keeper should throw/roll ball back out toward +X');
  assert.equal(allyKeeper.isBallInOwnGoal(ball), false);
});

test('Water Shield runs bullet-time cast pose (crossed gather -> double-palm thrust), erupts, and deflects fast shots cleanly', async () => {
  const { opponent, ball, allyKeeper, shield } = await makeMatch(parkMap);
  let castCalled = 0;
  let eruptCalled = 0;
  let blockCalled = 0;
  let collapseCalled = 0;
  shield.onCast = () => castCalled++;
  shield.onErupt = () => eruptCalled++;
  shield.onBlock = () => blockCalled++;
  shield.onCollapse = () => collapseCalled++;

  assert.equal(shield.available, true);
  assert.equal(shield.request(true, false), true);
  assert.equal(castCalled, 1);
  assert.equal(shield.cd, SHIELD_CD);

  const handL = new Vector3();
  const handR = new Vector3();
  let gatherSpan = Infinity;
  let burstSpan = 0;
  let minRate = 1;
  let minFootY = Infinity;

  // Step through the cast & eruption.
  for (let i = 0; i < Math.ceil((SHIELD_CAST + 0.05) * 60); i++) {
    shield.tick(1 / 60);
    minRate = Math.min(minRate, shield.rate);
    if (shield.casting) {
      shield.castStep(1 / 60, ball);
      allyKeeper.character.getHandPos(1, handL);
      allyKeeper.character.getHandPos(-1, handR);
      const span = Math.abs(handL.z - handR.z);
      if (shield.castTime > 0.25 && shield.castTime < 0.52) gatherSpan = Math.min(gatherSpan, span);
      if (shield.castTime > 0.78 && shield.castTime < 1.15) burstSpan = Math.max(burstSpan, span);
      const fL = allyKeeper.character.root.getObjectByName('DEF-footL').getWorldPosition(new Vector3()).y;
      minFootY = Math.min(minFootY, fL);
    }
  }
  assert.equal(eruptCalled, 1);
  assert.ok(minRate < 0.25, `expected bullet-time slow-mo, got minRate=${minRate.toFixed(2)}`);
  assert.ok(gatherSpan < 0.28, `hands should gather close/crossed, got span=${gatherSpan.toFixed(2)}m`);
  assert.ok(burstSpan > 0.65, `hands should thrust wide on eruption, got span=${burstSpan.toFixed(2)}m`);
  assert.ok(minFootY > 0.02, `keeper feet must stay grounded above grass, minFootY=${minFootY.toFixed(3)}`);
  assert.equal(shield.barrierUp, true);

  // Blast a 38 m/s rocket straight through the curved water wall — must NOT tunnel!
  const wallX = shield.surfaceX(0.3);
  ball.pos.set(wallX + 0.5, 1.1, 0.3);
  ball.vel.set(-38, 0.2, 0.5);
  const prev = ball.pos.clone();
  ball.update(1 / 60);
  const blocked = shield.collideBall(ball, prev, opponent.player);
  assert.equal(blocked, true, '38 m/s shot must be deflected by swept Water Shield collision');
  assert.equal(blockCalled, 1);
  assert.equal(shield.blocks, 1);
  assert.ok(ball.vel.x > 6, `deflected ball should bounce outward +X, got vx=${ball.vel.x.toFixed(2)}`);
  assert.ok(ball.pos.x > wallX, 'ball must stay outside the curved water wall');
  assert.ok(shield.impactAge < 0.05 && shield.impactStrength > 0.8);

  // Advance until shield collapses cleanly.
  for (let i = 0; i < Math.ceil((SHIELD_ACTIVE + SHIELD_COLLAPSE + 0.2) * 60); i++) {
    shield.tick(1 / 60);
  }
  assert.equal(collapseCalled, 1);
  assert.equal(shield.active, false);
});

test('Water Shield smart auto-trigger activates on dangerous shots at left goal and ignores harmless rollers', async () => {
  const { ball, shield } = await makeMatch(parkMap);
  // Slow/harmless roller far away should NOT waste Water Shield.
  ball.pos.set(-14, BALL_R, 0);
  ball.vel.set(-4.0, 0, 0);
  assert.equal(shield.maybeAutoTrigger(ball, true), false);

  // Off-target blast wide of the post should NOT waste Water Shield.
  ball.pos.set(-16, 0.8, 4.5);
  ball.vel.set(-16.0, 0.4, 2.0);
  assert.equal(shield.maybeAutoTrigger(ball, true), false);

  // Dangerous fast on-frame shot toward the left corner MUST trigger Water Shield automatically!
  ball.pos.set(-16, 1.15, 0.9);
  ball.vel.set(-17.0, 1.8, 0.6);
  assert.equal(shield.maybeAutoTrigger(ball, true), true);
  assert.equal(shield.casting, true);
  assert.equal(shield.autoTriggered, true);
  // Cooldown prevents double trigger.
  assert.equal(shield.maybeAutoTrigger(ball, true), false);
});

test('ShotCamera.applyWaterShield frames the left-goal hydro wall safely and restores original pose', async () => {
  const shotCam = new ShotCamera();
  for (const map of [parkMap, kampungMap]) {
    const { player, ball, shield } = await makeMatch(map);
    shield.request(true, false);
    for (let i = 0; i < Math.ceil(SHIELD_ERUPT * 60) + 12; i++) {
      shield.tick(1 / 60);
      if (shield.casting) shield.castStep(1 / 60, ball);
    }
    assert.equal(shield.cinemaActive, true);
    for (const aspect of [16 / 9, 9 / 19, 844 / 390]) {
      const camera = new PerspectiveCamera(34, aspect, 0.5, 1400);
      camera.position.set(-10, 16, 26);
      camera.lookAt(player.pos);
      camera.updateMatrixWorld();
      const rig = { camera, mode: 'side', follow: { pos: player.pos }, cur: { pitch: 27, dist: 36.5, fov: 34 }, shadowFocus: player.pos.clone() };
      const origPos = camera.position.clone();
      const origFov = camera.fov;
      assert.equal(shotCam.applyWaterShield(rig, shield), true);
      assert.ok(camera.position.y >= 0.8, `camera y=${camera.position.y}`);
      assert.ok(camera.position.x > -map.field.halfLength + 1.0, `camera must stay pitch-side of left goal, got x=${camera.position.x}`);
      const projected = shield.center.clone().setY(1.1).project(camera);
      assert.ok(Math.abs(projected.x) < 0.85 && Math.abs(projected.y) < 0.85, `shield center out of frame: (${projected.x.toFixed(2)}, ${projected.y.toFixed(2)})`);
      shotCam.restore(camera);
      assert.ok(camera.position.distanceTo(origPos) < 1e-5);
      assert.equal(camera.fov, origFov);
    }
  }
});
