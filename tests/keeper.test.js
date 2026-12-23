import { flightStep } from '../src/game/keeperMotion.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createGoalkeeperCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Goalkeeper } from '../src/game/keeper.js';
import { Ball } from '../src/game/ball.js';
import { goalColliders } from '../src/game/colliders.js';
import { SharkShot, SHARK_SPEED } from '../src/game/sharkShot.js';
import { AnacondaShot } from '../src/game/anacondaShot.js';
import { createSharkEffect } from '../src/game/sharkEffect.js';
import { createWater } from '../src/game/water.js';
import { parkMap } from '../src/maps/park.js';
import { kampungMap } from '../src/maps/kampung.js';
import { BALL_R } from '../src/world/pitch.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = {
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
};

function createMatch(map = parkMap, energy = 0, rng = () => 0.5) {
  return createCharacter(loader).then(async (playerChar) => {
    const keeperChar = await createGoalkeeperCharacter(loader);
    const colliders = goalColliders([], map.field);
    const player = new Player(playerChar, colliders, map.bounds, map.start);
    const mesh = new Object3D();
    mesh.position.y = BALL_R;
    const ball = new Ball(mesh, colliders, map.bounds, map.field);
    const keeper = new Goalkeeper(keeperChar, colliders, map.bounds, map.field, { rng });
    const shot = new SharkShot(player, ball, energy, 1);
    const camera = new PerspectiveCamera();
    const prev = new Vector3();

    function tick(fps = 60, inp = { x: 0, y: 0, sprint: false, charging: false }) {
      const dt = shot.stepTime(1 / fps);
      prev.copy(ball.pos);
      if (dt > 0) {
        player.update(dt, inp, camera, ball);
        if (player.ballRadius > 0 && !keeper.holdingBall) {
          ball.pushFrom(player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.ballRadius);
        }
        if (!player.struck && !keeper.holdingBall) ball.update(dt);
        keeper.update(dt, ball, player, shot, prev);
      }
      shot.update(1 / fps, dt);
    }

    return { player, keeper, ball, shot, playerChar, keeperChar, tick };
  });
}

test('goalkeeper reuses the 53-bone Quaternius rig with distinct kit and gloves', async () => {
  const { keeperChar, playerChar, keeper } = await createMatch(parkMap);
  const kBody = keeperChar.root.getObjectByName('player-body');
  const pBody = playerChar.root.getObjectByName('player-body');
  assert.equal(kBody.skeleton.bones.length, 53);
  assert.deepEqual(
    kBody.skeleton.bones.map((b) => b.name),
    pBody.skeleton.bones.map((b) => b.name),
  );
  // Extra 6 padded glove meshes (pad, back, cuff x L/R) attached to hand frames,
  // plus buzzed hair/beard/brows replacing default parted hair.
  assert.equal(keeperChar.meshes.length, 9);
  assert.ok(keeperChar.root.getObjectByName('keeper-hair'));
  assert.equal(keeperChar.root.getObjectByName('player-hair').visible, false);
  assert.ok(keeperChar.root.getObjectByName('keeper-glove-frame-L'));
  assert.ok(keeperChar.root.getObjectByName('keeper-glove-frame-R'));
  const caps = keeperChar.getCapsules();
  assert.ok(caps.some((c) => c.zone === 'glove' && c.side === 1));
  assert.ok(caps.some((c) => c.zone === 'glove' && c.side === -1));
  assert.ok(caps.some((c) => c.zone === 'torso'));
  assert.ok(keeper.pos.x > 20);
});

test('goalkeeper keeps head level, mirrors guard gloves, and only turns head toward players in front', async () => {
  const { keeper, keeperChar, ball, player, tick } = await createMatch(parkMap);
  const hf = keeperChar.root.getObjectByName('head-frame');
  const dir = new Vector3();

  player.place(0, 0, Math.PI / 2);
  for (let i = 0; i < 60; i++) tick(60);
  hf.getWorldDirection(dir);
  const pitchDeg = Math.asin(dir.y) * 180 / Math.PI;
  assert.ok(pitchDeg >= -8 && pitchDeg <= 8, `expected level guard gaze, got ${pitchDeg.toFixed(1)}°`);

  // Symmetric gloved hands in guard pose (zero scratch-vector aliasing).
  const gl = keeperChar.root.getObjectByName('DEF-handL').getWorldPosition(new Vector3()).sub(keeper.pos);
  const gr = keeperChar.root.getObjectByName('DEF-handR').getWorldPosition(new Vector3()).sub(keeper.pos);
  assert.ok(Math.abs(gl.z + gr.z) < 0.05 && Math.abs(gl.y - gr.y) < 0.04, `asymmetric guard hands L=${gl.toArray()} R=${gr.toArray()}`);

  // Player close in front-left (+Z): head turns toward player.
  player.place(21.0, 2.5, Math.PI / 2);
  ball.pos.set(16, ball.R, 0);
  for (let i = 0; i < 60; i++) keeper.update(1 / 60, ball, player, null, ball.pos);
  hf.getWorldDirection(dir);
  const frontYawDeg = Math.atan2(dir.z, -dir.x) * 180 / Math.PI;
  assert.ok(frontYawDeg > 25, `expected head turn toward front-left player, got ${frontYawDeg.toFixed(1)}°`);

  // Target directly behind keeper (+X): viewing cone keeps head facing forward.
  for (let i = 0; i < 60; i++) keeperChar.update(1 / 60, { mode: 'guard', look: new Vector3(26.5, 1.48, 1.5), speed: 0 });
  hf.getWorldDirection(dir);
  const behindYawDeg = Math.atan2(dir.z, -dir.x) * 180 / Math.PI;
  assert.ok(Math.abs(behindYawDeg) < 8, `head should not twist behind back, got ${behindYawDeg.toFixed(1)}°`);
});

test('goalkeeper overarm throw stays clear of head with natural elbow bend and overhead release', async () => {
  const { keeper, keeperChar, ball, player } = await createMatch(parkMap, 0, () => 0.5);
  ball.pos.set(22.25, 1.04, 0);
  keeper._enterCatch(ball);
  keeper.pos.set(22.25, 0, 0);
  keeper.yaw = -Math.PI / 2;
  for (let i = 0; i < 15; i++) keeper.update(1 / 60, ball, player, null, ball.pos);
  keeper._setState('throw');

  let minHeadGap = Infinity;
  let maxLeftHandR = -Infinity;
  let minElbow = Infinity;
  let maxElbow = 0;
  let releaseHandY = 0;
  for (let i = 0; i < 90 && keeper.state === 'throw'; i++) {
    keeper.update(1 / 60, ball, null, null, ball.pos);
    keeperChar.root.updateMatrixWorld(true);
    const local = (name) => {
      const p = keeperChar.root.getObjectByName(name).getWorldPosition(new Vector3()).sub(keeper.pos);
      return new Vector3(p.z, p.y, -p.x); // [left, up, fwd]
    };
    const s = local('DEF-upper_armR');
    const e = local('DEF-forearmR');
    const h = local('DEF-handR');
    const hd = local('DEF-head');
    const elbowDeg = s.clone().sub(e).angleTo(h.clone().sub(e)) * 180 / Math.PI;
    minHeadGap = Math.min(minHeadGap, h.distanceTo(hd), e.distanceTo(hd));
    if (!keeper.throwReleased) maxLeftHandR = Math.max(maxLeftHandR, h.x);
    if (keeper.throwReleased && releaseHandY === 0) releaseHandY = h.y;
    minElbow = Math.min(minElbow, elbowDeg);
    maxElbow = Math.max(maxElbow, elbowDeg);
  }
  assert.ok(minHeadGap >= 0.22, `arm came too close to head: ${minHeadGap.toFixed(3)}m`);
  assert.ok(maxLeftHandR < -0.1, `right hand crossed skull midline: left=${maxLeftHandR.toFixed(3)}m`);
  assert.ok(minElbow >= 75 && maxElbow <= 165, `unnatural elbow range: ${minElbow.toFixed(0)}°..${maxElbow.toFixed(0)}°`);
  assert.ok(releaseHandY >= 1.6, `expected overhead release, got y=${releaseHandY.toFixed(2)}m`);
  assert.equal(keeper.state, 'guard');
});

test('keeper chooses a delivery once at the end of the hold and avoids rolling into pressure', async () => {
  for (const [roll, ahead, offset, expected] of [
    [0.44, 16, 0, 'roll'],
    [0.46, 16, 0, 'overarm'],
    [0.01, 1, 2, 'overarm'],
    [0.01, 7, 0, 'overarm'],
    [0.10, 7, 5, 'roll'],
  ]) {
    let draws = 0;
    const { keeper, player, ball, tick } = await createMatch(parkMap, 0, () => ++draws === 1 ? 0.5 : roll);
    player.place(keeper.pos.x - ahead, offset, Math.PI / 2);
    ball.pos.set(keeper.pos.x - 0.25, 1.18, 0);
    keeper._enterCatch(ball);
    for (let i = 0; i < 180 && keeper.state !== 'throw'; i++) tick();
    assert.equal(keeper.state, 'throw');
    assert.equal(keeper.throwStyle, expected);
    const target = keeper.throwTarget.clone();
    player.place(keeper.pos.x - 3, 0, Math.PI / 2);
    for (let i = 0; i < 90 && keeper.state === 'throw'; i++) {
      tick();
      assert.equal(keeper.throwStyle, expected);
      assert.deepEqual(keeper.throwTarget, target);
    }
    assert.equal(draws, 2, 'one spread and one decision per possession');
    assert.equal(keeper.stats.throws, 1);
    keeper.reset();
    assert.equal(keeper.throwStyle, 'overarm');
    assert.equal(keeper.throwReleased, false);
  }
});

test('both deliveries step, follow the right glove through release and travel on distinct paths', async () => {
  for (const map of [parkMap, kampungMap]) {
    for (const fps of [20, 60, 120]) {
      for (const low of [false, true]) {
        const label = `${map.id} ${fps}fps ${low ? 'roll' : 'overarm'}`;
        const { keeper, keeperChar, ball, player, tick } = await createMatch(map, 0, () => low ? 0.1 : 0.8);
        player.place(0, 5, Math.PI / 2);
        keeper.pos.z = low ? -1.8 : 1.8;
        ball.pos.set(keeper.pos.x - 0.25, 1.18, keeper.pos.z);
        keeper._enterCatch(ball);
        const local = name => keeperChar.root.worldToLocal(
          keeperChar.root.getObjectByName('DEF-' + name).getWorldPosition(new Vector3()));
        let releases = 0, backswing = 0, guide = 0, peak = 0;
        keeper.onThrow = () => { releases++; };
        for (let i = 0; i < fps * 4 && !keeper.throwReleased; i++) {
          tick(fps);
          if (keeper._rigState.mode !== 'throw') continue;
          assert.equal(keeper.throwStyle, low ? 'roll' : 'overarm', label);
          const inGlove = keeperChar.rig.getThrowBallPos(new Vector3());
          assert.ok(inGlove.distanceTo(ball.pos) < 1e-5, label + ' lost palm contact');
          assert.ok(ball.pos.y >= ball.R, label + ' buried the ball');
          backswing = Math.min(backswing, keeperChar.root.worldToLocal(ball.pos.clone()).z);
          guide = Math.max(guide, local('handL').y);
          if (!keeper.throwReleased) {
            assert.ok(keeper.holdingBall && ball.vel.lengthSq() === 0, label);
          }
        }
        assert.equal(releases, 1, label);
        assert.ok(!keeper.holdingBall && ball.vel.x < -5, label);
        assert.ok(backswing < -0.08, label + ' missing backswing');
        assert.ok(local('footL').z > local('footR').z + 0.29, label + ' missing left step');
        if (low) {
          assert.ok(local('hips').y < 0.6, label + ' must bend to roll');
          assert.ok(ball.pos.y < ball.R + 0.05 && ball.vel.y === 0, label);
        } else {
          assert.ok(guide > 1.32, label + ' missing guide arm');
          assert.ok(ball.pos.y > 1.65 && ball.vel.y > 4, label);
        }
        for (let i = 0; i < fps * 4; i++) {
          tick(fps);
          peak = Math.max(peak, ball.pos.y);
          if (low) assert.ok(ball.vel.y <= 0, label + ' bounced');
        }
        assert.equal(releases, 1, label);
        if (low) {
          assert.ok(peak < ball.R + 0.05, label);
          assert.ok(ball.pos.x < map.field.halfLength - map.field.penaltyDepth, label);
          assert.ok(ball.pos.x > 1 && ball.pos.distanceTo(keeper.throwTarget) < 0.55, label);
        } else {
          assert.ok(peak > 2.5 && ball.pos.x < map.field.halfLength * 0.5, label);
        }
      }
    }
  }
});

test('goalkeeper shifts posture across relaxed idle, alert, and brace tiers based on threat distance', async () => {
  const { keeper, keeperChar, ball, player } = await createMatch(parkMap, 0, () => 0.75);
  const hipY = () => keeperChar.root.getObjectByName('DEF-hips').getWorldPosition(new Vector3()).y;

  // Far idle stays at the same spot through several former pacing intervals.
  player.place(0, 0, Math.PI / 2);
  ball.pos.set(0, ball.R, 0);
  const start = keeper.pos.clone();
  for (let i = 0; i < 60 * 15; i++) {
    ball.pos.z = Math.sin(i / 40) * 8;
    keeper.update(1 / 60, ball, player, null, ball.pos);
    assert.ok(keeper.pos.distanceTo(start) < 0.001);
    assert.equal(keeper.speed, 0);
  }
  const relaxedHip = hipY();
  assert.equal(keeper._rigState.mode, 'relaxed');
  assert.ok(relaxedHip >= 0.79, `relaxed keeper should stand tall, got hips.y=${relaxedHip.toFixed(2)}`);

  // Mid range: alert light knee bend.
  player.place(11, 0, Math.PI / 2);
  ball.pos.set(12, ball.R, 0);
  for (let i = 0; i < 60; i++) keeper.update(1 / 60, ball, player, null, ball.pos);
  const alertHip = hipY();
  assert.equal(keeper._rigState.mode, 'alert');
  assert.ok(alertHip < relaxedHip - 0.02, `alert should bend knees slightly vs relaxed (${alertHip.toFixed(2)} vs ${relaxedHip.toFixed(2)})`);

  // Close danger: full low set stance (brace).
  player.place(17, 0, Math.PI / 2);
  ball.pos.set(18, ball.R, 0);
  for (let i = 0; i < 60; i++) keeper.update(1 / 60, ball, player, null, ball.pos);
  const braceHip = hipY();
  assert.equal(keeper._rigState.mode, 'brace');
  assert.ok(braceHip < alertHip - 0.05, `brace should drop lower than alert (${braceHip.toFixed(2)} vs ${alertHip.toFixed(2)})`);
});

test('short dribble touches do not trigger foot lifts, stance flicker or running splits', async () => {
  for (const fps of [20, 60, 120]) {
    const { keeper, keeperChar, ball, player } = await createMatch();
    const boots = ['L', 'R'].map((s) => keeperChar.root.getObjectByName('DEF-foot' + s));
    const previous = boots.map(() => new Vector3());
    const pos = new Vector3();
    player.hasBall = true;
    let maxSpeed = 0;
    for (let i = 0; i < fps * 6; i++) {
      const t = i / fps;
      const x = 11.5 + (t < 2 ? 0 : 1.8 * Math.sin(2 * t));
      ball.pos.set(x, ball.R, Math.sin(t * 3) * (t < 2 ? 0.45 : 2.8));
      ball.vel.x = (t * 3) % 1 < 0.25 ? 8.5 : 1.2;
      player.pos.set(x - 0.6, 0, ball.pos.z);
      keeper.update(1 / fps, ball, player, null, ball.pos);
      assert.equal(keeper._rigState.mode, 'alert');
      boots.forEach((boot, j) => {
        boot.getWorldPosition(pos);
        if (t > 0.5 && t < 2) assert.ok(pos.y < 0.11, 'boot lifted on a tiny correction');
        if (t > 0.5) maxSpeed = Math.max(maxSpeed, pos.distanceTo(previous[j]) * fps);
        previous[j].copy(pos);
      });
    }
    assert.ok(maxSpeed < 4, `sudden guard step at ${fps} fps: ${maxSpeed} m/s`);
  }
});

test('goalkeeper dives and saves naturally across all 5 styles (mid_catch, full_parry, low_collapse, knee_scoop, two_high)', async () => {
  const scenarios = [
    { style: 'mid_catch', state: 'dive', pos: [19.5, 0.9, 0.5], vel: [13, 1.5, 2.2], maxHipY: 0.85, minKneeL: 70, maxKneeL: 135 },
    { style: 'full_parry', state: 'dive', pos: [18.5, 0.9, -0.5], vel: [20, 3.2, -3.5], maxHipY: 0.75, minKneeL: 135, maxKneeL: 180 },
    { style: 'low_collapse', state: 'dive', pos: [19.2, 0.22, 0.6], vel: [17, 0.4, 3.2], maxHipY: 0.42, expectSave: true },
    { style: 'knee_scoop', state: 'knee_scoop', pos: [19.5, 0.13, 0.0], vel: [11, 0, 0.4], maxHipY: 0.65, expectSave: true },
    { style: 'two_high', state: 'dive', pos: [19.2, 1.15, 0], vel: [18, 3.3, 0], maxHipY: 1.15, expectSave: true },
  ];
  for (const sc of scenarios) {
    const { keeper, keeperChar, ball, player } = await createMatch(parkMap, 0, () => 0.5);
    player.place(0, 0, Math.PI / 2);
    ball.pos.set(...sc.pos);
    ball.vel.set(...sc.vel);
    const prev = ball.pos.clone();
    let matched = false;
    let settledHipY = Infinity;
    let lastKneeL = 0;
    let minLeadElbow = 180;
    for (let i = 0; i < 42; i++) {
      prev.copy(ball.pos);
      ball.update(1 / 60);
      keeper.update(1 / 60, ball, player, null, prev);
      const active = sc.state === 'knee_scoop'
        ? keeper.state === 'knee_scoop'
        : keeper.state === 'dive' && keeper.diveStyle === sc.style;
      if (active) {
        matched = true;
        keeperChar.root.updateMatrixWorld(true);
        const hipY = keeperChar.root.getObjectByName('DEF-hips').getWorldPosition(new Vector3()).y;
        if (keeper.stateTime > 0.12) settledHipY = Math.min(settledHipY, hipY);
        const tL = keeperChar.root.getObjectByName('DEF-thighL').getWorldPosition(new Vector3());
        const kL = keeperChar.root.getObjectByName('DEF-shinL').getWorldPosition(new Vector3());
        const fL = keeperChar.root.getObjectByName('DEF-footL').getWorldPosition(new Vector3());
        lastKneeL = tL.sub(kL).angleTo(fL.sub(kL)) * 180 / Math.PI;
        const s = keeper.diveSide > 0 ? 'L' : 'R';
        const pS = keeperChar.root.getObjectByName(`DEF-upper_arm${s}`).getWorldPosition(new Vector3());
        const pE = keeperChar.root.getObjectByName(`DEF-forearm${s}`).getWorldPosition(new Vector3());
        const pH = keeperChar.root.getObjectByName(`DEF-hand${s}`).getWorldPosition(new Vector3());
        if (keeper.stateTime > 0.08) {
          minLeadElbow = Math.min(minLeadElbow, pS.sub(pE).angleTo(pH.sub(pE)) * 180 / Math.PI);
        }
      }
      if (sc.expectSave && keeper.stats.saves > 0) break;
    }
    assert.ok(matched, `expected pose ${sc.style}`);
    if (settledHipY < Infinity) {
      assert.ok(settledHipY <= sc.maxHipY, `${sc.style} hip too high (levitating?): ${settledHipY.toFixed(2)}m`);
    }
    if (sc.minKneeL !== undefined) {
      assert.ok(lastKneeL >= sc.minKneeL && lastKneeL <= sc.maxKneeL, `${sc.style} kneeL=${lastKneeL.toFixed(0)}° outside [${sc.minKneeL},${sc.maxKneeL}]`);
    }
    assert.ok(minLeadElbow >= 60, `${sc.style} lead elbow collapsed: ${minLeadElbow.toFixed(0)}°`);
    if (sc.expectSave) assert.ok(keeper.stats.saves >= 1, `${sc.style} should save incoming shot`);
  }
});

test('goalkeeper stays on feet for slightly wide / slow balls and wide misses instead of diving early', async () => {
  const cases = [
    { pos: [19, ballR(), 0], vel: [5, 0, 0.3], label: 'slow slightly side pass' },
    { pos: [16, ballR(), 0], vel: [10, 0, 0.5], label: 'moderate slightly side shot' },
    { pos: [15, ballR(), 0], vel: [14, 0, 4.9], label: 'wide miss sailing past post' },
  ];
  function ballR() {
    return 0.13;
  }
  for (const c of cases) {
    const { keeper, ball, player } = await createMatch(parkMap, 0, () => 0.5);
    player.place(0, 0, Math.PI / 2);
    ball.pos.set(...c.pos);
    ball.vel.set(...c.vel);
    let dove = false;
    for (let i = 0; i < 120; i++) {
      const prev = ball.pos.clone();
      ball.update(1 / 60);
      keeper.update(1 / 60, ball, player, null, prev);
      if (keeper.state === 'dive') {
        dove = true;
        break;
      }
    }
    assert.equal(dove, false, `keeper should not flop/dive for: ${c.label}`);
  }
});

test('focus-mode lateral shuffle uses symmetric side-steps without forward splits or foot snaps', async () => {
  const { keeper, keeperChar, ball, player } = await createMatch(parkMap, 0, () => 0.5);
  let prevFL = null;
  let prevFR = null;
  let maxSnap = 0;
  let maxFwdStride = 0;
  let minSideGap = Infinity;
  let stoppedCheck = null;

  for (let i = 0; i < 240; i++) {
    const t = i / 60;
    const bz = Math.sin(t * 2.1) * 5.5;
    ball.pos.set(17.0, ball.R, bz);
    player.place(16.5, bz, Math.PI / 2);
    keeper.update(1 / 60, ball, player, null, ball.pos);
    keeperChar.root.updateMatrixWorld(true);
    const fl = keeperChar.root.getObjectByName('DEF-footL').getWorldPosition(new Vector3());
    const fr = keeperChar.root.getObjectByName('DEF-footR').getWorldPosition(new Vector3());
    if (prevFL && i > 10) {
      maxSnap = Math.max(maxSnap, fl.distanceTo(prevFL) * 60, fr.distanceTo(prevFR) * 60);
    }
    prevFL = fl.clone();
    prevFR = fr.clone();
    if (i > 10) {
      const fx = Math.sin(keeper.yaw);
      const fz = Math.cos(keeper.yaw);
      const dx = fl.x - fr.x;
      const dz = fl.z - fr.z;
      maxFwdStride = Math.max(maxFwdStride, Math.abs(dx * fx + dz * fz));
      minSideGap = Math.min(minSideGap, Math.abs(-dx * fz + dz * fx));
      if (keeper.speed < 0.01 && !stoppedCheck) {
        stoppedCheck = { flY: fl.y, frY: fr.y, sideStride: Math.abs(-dx * fz + dz * fx) };
      }
    }
  }
  assert.ok(maxSnap < 7.0, `foot teleport snap detected: ${maxSnap.toFixed(2)} m/s`);
  assert.ok(maxFwdStride < 0.15, `forward running split during sideways shuffle: ${maxFwdStride.toFixed(2)} m`);
  assert.ok(minSideGap >= 0.2, `feet crossed too closely: ${minSideGap.toFixed(2)} m`);
  assert.ok(stoppedCheck && stoppedCheck.flY < 0.115 && stoppedCheck.frY < 0.115, `floating foot when stopped: ${JSON.stringify(stoppedCheck)}`);
  assert.ok(stoppedCheck.sideStride > 0.4, `narrow asymmetric stance when stopped: ${stoppedCheck.sideStride.toFixed(2)} m`);
});

for (const map of [parkMap, kampungMap]) {
  test(`${map.id}: goalkeeper understands a goal, picks up the ball, and throws it back toward center`, async () => {
    const { keeper, ball, player, tick } = await createMatch(map, 0, () => 0.5);
    const { halfLength, goalHalfWidth } = map.field;
    player.place(0, 0, Math.PI / 2);
    // Cross the line inside the far post, past the goalkeeper.
    ball.pos.set(halfLength - 0.08, ball.R, goalHalfWidth - 0.35);
    ball.vel.set(6, 0, 0);

    const seen = new Set();
    let maxThrowX = Infinity;
    for (let i = 0; i < 60 * 9; i++) {
      tick(60);
      seen.add(keeper.state);
      if (keeper.stats.throws > 0 && ball.pos.x < maxThrowX) {
        maxThrowX = ball.pos.x;
      }
      assert.ok(Number.isFinite(keeper.pos.x) && Number.isFinite(keeper.pos.z));
      assert.ok(Number.isFinite(ball.pos.x) && Number.isFinite(ball.pos.y) && Number.isFinite(ball.pos.z));
      if (keeper.stats.throws > 0 && keeper.state === 'guard' && ball.pos.x < halfLength * 0.45) break;
    }
    assert.equal(keeper.stats.goals, 1);
    assert.ok(seen.has('slump'), 'shows brief reaction to conceded goal');
    assert.ok(seen.has('retrieve_goal'), 'enters goal to retrieve');
    assert.ok(seen.has('pickup'), 'bends to pick up ball');
    assert.ok(seen.has('hold'), 'carries ball out');
    assert.ok(seen.has('throw'), 'executes overarm throw');
    assert.equal(keeper.stats.throws, 1);
    assert.ok(maxThrowX < halfLength * 0.5, `throw should reach midfield, got x=${maxThrowX.toFixed(2)}`);
  });

  test(`${map.id}: goalkeeper rushes out around the small box, steals from the player, and clears it`, async () => {
    const { keeper, ball, player, tick } = await createMatch(map, 0, () => 0.5);
    const { halfLength, goalAreaDepth } = map.field;
    const boxX = halfLength - goalAreaDepth + 0.25;
    player.place(boxX - 0.35, 0.25, Math.PI / 2);
    ball.pos.set(boxX, ball.R, 0.25);
    ball.vel.set(0.4, 0, 0);
    player.hasBall = true;

    let stole = false;
    let cleared = false;
    let minBallX = ball.pos.x;
    for (let i = 0; i < 60 * 4; i++) {
      tick(60);
      if (keeper.stats.steals > 0) stole = true;
      if (keeper.stats.clearances > 0) cleared = true;
      minBallX = Math.min(minBallX, ball.pos.x);
      if (cleared && ball.pos.x < halfLength - goalAreaDepth - 3) break;
    }
    assert.ok(stole, `expected keeper to steal in small box (state=${keeper.state}, stats=${JSON.stringify(keeper.stats)})`);
    assert.ok(cleared, 'expected keeper to execute clearance kick');
    assert.equal(player.hasBall, false);
    assert.ok(minBallX < halfLength - goalAreaDepth - 3, `expected clearance out of box, got minBallX=${minBallX.toFixed(2)}`);
  });
}

test('a slow roller reaches lowered gloves before a continuous lift to the chest', async () => {
  for (const map of [parkMap, kampungMap]) {
    for (const fps of [20, 60, 120]) {
      for (const [distance, speed] of [[6, 5], [5.5, 11]]) {
        const { keeper, keeperChar, ball, tick } = await createMatch(map);
        ball.pos.set(map.field.halfLength - distance, ball.R, 0);
        ball.vel.set(speed, 0, 0);
        const hip = keeperChar.root.getObjectByName('DEF-hips');
        let kneeling = false;
        let securedAt = -1;
        let lastY = ball.pos.y;
        const label = `${map.id} ${speed} m/s at ${fps} fps`;
        for (let i = 0; i < 3 * fps; i++) {
          tick(fps);
          if (keeper.state === 'knee_scoop') kneeling = true;
          if (keeper.holdingBall && securedAt < 0) {
            assert.ok(kneeling, label);
            assert.ok(hip.getWorldPosition(new Vector3()).y < 0.6, label);
            const palm = Math.min(...[1, -1].map((s) => keeperChar.getHandPos(s).distanceTo(ball.pos)));
            assert.ok(palm < 0.23, label);
            securedAt = i;
          }
          if (keeper.state === 'gather' && ball.pos.y > 0.2 && ball.pos.y < 0.65) {
            const knee = keeperChar.root.getObjectByName(keeper.kneeSide === 1 ? 'DEF-shinR' : 'DEF-shinL');
            const kneePos = knee.getWorldPosition(new Vector3());
            assert.ok(kneePos.distanceTo(ball.pos) > ball.R + 0.09, 'ball crossed support knee ' + label);
            assert.ok(kneePos.distanceTo(keeperChar.getHandPos(-keeper.kneeSide)) > 0.12, 'glove crossed knee ' + label);
          }
          assert.ok(Math.abs(ball.pos.y - lastY) * fps < 2.6, 'ball snapped vertically ' + label);
          if (securedAt >= 0 && i - securedAt < fps * 0.1) assert.ok(ball.pos.y < ball.R + 0.01, label);
          lastY = ball.pos.y;
          if (keeper.state === 'hold') break;
        }
        assert.equal(keeper.stats.catches, 1, label);
        assert.equal(keeper.state, 'hold', label);
        assert.ok(ball.pos.y > 1, label);
      }
    }
  }
});

test('a ball hitting a standing shin cannot become a catch', async () => {
  const { keeper, keeperChar, ball } = await createMatch();
  const shin = keeperChar.getCapsules().find((c) => c.zone === 'leg' && c.by < 0.2);
  ball.pos.set(shin.bx - 0.12, ball.R, shin.bz);
  ball.vel.set(3, 0, 0);
  keeper.update(1 / 60, ball, null, null, ball.pos.clone());
  assert.equal(keeper.holdingBall, false);
  assert.equal(keeper.stats.catches, 0);
  assert.equal(keeper.stats.parries, 1);
  assert.equal(ball.pos.y, ball.R);
});

test('moderate shot is caught cleanly and thrown back toward center', async () => {
  const { keeper, ball, player, tick } = await createMatch(parkMap, 0, () => 0.5);
  player.place(0, 0, Math.PI / 2);
  ball.pos.set(16, ball.R, 0);
  ball.kick(1, 0, 11.5, 2.5);
  for (let i = 0; i < 60 * 6 && keeper.stats.throws < 1; i++) {
    tick(60);
  }
  assert.ok(keeper.stats.catches >= 1, `expected catch, got ${JSON.stringify(keeper.stats)}`);
  assert.ok(keeper.stats.throws >= 1, `expected throw after catch, got ${JSON.stringify(keeper.stats)}`);
  assert.ok(ball.vel.x < -5, 'ball should be thrown back toward midfield');
});

test('hard shot triggers physical parry/deflection away from the goal', async () => {
  const { keeper, ball, player, tick } = await createMatch(parkMap, 0, () => 0.5);
  player.place(0, 0, Math.PI / 2);
  ball.pos.set(14, ball.R, 0.45);
  ball.kick(1, -0.02, 22, 3.8);
  let parried = false;
  for (let i = 0; i < 120; i++) {
    tick(60);
    if (keeper.stats.parries > 0) {
      parried = true;
      break;
    }
  }
  assert.ok(parried, `expected parry on hard shot, got ${JSON.stringify(keeper.stats)}`);
  assert.ok(ball.vel.x < 0, `parry should deflect ball outward, vel.x=${ball.vel.x.toFixed(2)}`);
  assert.ok(ball.impact !== null, 'ball.impact recorded at glove/body contact');
});

test('Sharky Shot ultimate: keeper braces in windup, blocks solidly with knockback at 20 fps (no tunneling)', async () => {
  const { keeper, ball, player, shot, tick } = await createMatch(parkMap, 1, () => 0.99);
  const { halfLength } = parkMap.field;
  // Straight long-range shot from near activation limit (20m out).
  const startX = halfLength - 18.5;
  player.place(startX - 0.6, 0, Math.PI / 2);
  ball.pos.set(startX, ball.R, 0);
  assert.ok(shot.request(true));

  let bracedDuringWindup = false;
  let blockSplashX = null;
  const startKeeperX = keeper.pos.x;
  let maxKeeperX = startKeeperX;
  for (let i = 0; i < 20 * 8; i++) {
    tick(20); // harsh 20 fps to prove swept CCD prevents 38 m/s tunneling!
    if (shot.stage === 'windup') {
      assert.equal(keeper.stats.steals, 0); // keeper does NOT steal during cut-in
      if (keeper.state === 'brace') bracedDuringWindup = true;
    }
    maxKeeperX = Math.max(maxKeeperX, keeper.pos.x);
    if (shot.stage === 'outro' && blockSplashX === null) {
      blockSplashX = shot.position.x;
    }
    if (shot.stage === 'idle' && i > 60) break;
  }
  assert.ok(bracedDuringWindup, 'keeper should drop into brace stance during Sharky Shot windup');
  assert.ok(keeper.stats.ultimateBlocks + keeper.stats.ultimateGrazes >= 1, `expected ultimate reaction, got ${JSON.stringify(keeper.stats)}`);
  assert.ok(blockSplashX !== null && blockSplashX < halfLength - 0.1, `splash should trigger at keeper, got x=${blockSplashX}`);
  assert.ok(maxKeeperX > startKeeperX + 0.35, `expected knockback push, startX=${startKeeperX.toFixed(2)}, maxX=${maxKeeperX.toFixed(2)}`);
});

test('Sharky Shot ultimate: close-range dead-corner shot can beat the keeper cleanly', async () => {
  const { keeper, ball, player, shot, tick } = await createMatch(parkMap, 1, () => 0.5);
  const { halfLength, goalHalfWidth } = parkMap.field;
  // Tight close-range angle near post where reaction + dive speed cannot cover 2.3m in <0.25s.
  ball.pos.set(halfLength - 6.5, ball.R, -(goalHalfWidth - 0.3));
  player.place(ball.pos.x - 0.6, ball.pos.z, Math.PI / 2);
  ball.vel.set(0, 0, 0);
  // Launch directly at the far corner programmatically as a 38 m/s Sharky Shot.
  shot.stage = 'flight';
  shot.origin.copy(ball.pos);
  shot.dir.set(halfLength - ball.pos.x, 0, (goalHalfWidth - 0.25) - ball.pos.z).normalize();
  ball.kick(shot.dir.x, shot.dir.z, SHARK_SPEED, 0);

  for (let i = 0; i < 60 * 3; i++) {
    tick(60);
    if (keeper.stats.goals > 0) break;
  }
  assert.ok(keeper.stats.goals >= 1 || keeper.stats.ultimateGrazes >= 1, `expected corner rocket to beat or graze keeper, got ${JSON.stringify(keeper.stats)}`);
});

test('the gloves cup the ball during the lift and carry it through the release', async () => {
  const { keeper, keeperChar: body, ball, player, tick } = await createMatch();
  player.place(0, 0, Math.PI / 2);
  ball.pos.set(19.5, ball.R, 0);
  ball.vel.set(11, 0, 0.4);
  const poses = new Set();
  for (let i = 0; i < 360 && !keeper.throwReleased; i++) {
    tick();
    const lifting = keeper.state === 'gather' && ball.pos.y > 0.35;
    const throwing = keeper._rigState.mode === 'throw';
    if (!lifting && keeper.state !== 'hold' && !throwing) continue;
    poses.add(keeper._rigState.mode);
    for (const side of throwing ? [-1] : [1, -1]) {
      const suffix = side > 0 ? 'L' : 'R';
      const frame = body.root.getObjectByName('keeper-glove-frame-' + suffix);
      const normal = new Vector3(0, -1, 0).transformDirection(frame.matrixWorld);
      const toBall = ball.pos.clone().sub(body.getHandPos(side));
      assert.ok(toBall.length() >= ball.R && toBall.length() < ball.R + 0.065, 'glove missed or penetrated ball');
      assert.ok(normal.dot(toBall.normalize()) > 0.84, 'palm should face ball');
      if (throwing) continue;
      const [a, b, c] = ['01', '02', '03'].map(n =>
        body.root.getObjectByName('DEF-f_middle' + n + suffix).getWorldPosition(new Vector3()));
      const curl = c.sub(b).normalize().sub(b.sub(a).normalize());
      assert.ok(curl.dot(normal) > 0.15, 'finger joints should curve toward the ball');
    }
  }
  assert.deepEqual([...poses], ['pickup', 'hold', 'throw']);
  assert.equal(keeper.stats.throws, 1);
});

test('a central Sharky Shot knocks the keeper down before a supported rise and a live rebound pickup', async () => {
  for (const map of [parkMap, kampungMap]) {
    for (const fps of [20, 60, 120]) {
      const { keeper, keeperChar, ball, player, shot, tick } = await createMatch(map, 1, () => 0.99);
      const label = map.id + ' at ' + fps + ' fps';
      const start = map.field.halfLength - 15;
      player.place(start - 0.6, 0, Math.PI / 2);
      ball.pos.set(start, ball.R, 0);
      assert.ok(shot.request(true));
      const head = keeperChar.root.getObjectByName('DEF-head');
      const path = [];
      let lowestHead = Infinity;
      let lastY;
      let supported = false;
      for (let i = 0; i < 12 * fps && !keeper.stats.throws; i++) {
        tick(fps);
        if (!keeper.stats.ultimateBlocks) continue;
        if (path.at(-1) !== keeper.state) path.push(keeper.state);
        const y = head.getWorldPosition(new Vector3()).y;
        if (keeper.state === 'knockback' || keeper.state === 'recover') {
          assert.equal(keeper.holdingBall, false, label);
          lowestHead = Math.min(lowestHead, y);
          if (keeper.state === 'recover') {
            assert.ok(Math.abs(y - lastY) * fps < 4.5, 'abrupt stand up ' + label);
            const handY = Math.min(keeperChar.getHandPos(1).y, keeperChar.getHandPos(-1).y);
            if (y > 0.65 && handY < 0.2) supported = true;
          }
        }
        if (keeper.state === 'rush') assert.ok(y > 1.18, label);
        lastY = y;
      }
      assert.ok(lowestHead < 0.56 && supported, label);
      assert.deepEqual(path, ['knockback', 'recover', 'rush', 'knee_scoop', 'gather', 'hold', 'throw'], label);
      assert.equal(keeper.stats.catches, 1, label);
      assert.equal(keeper.stats.throws, 1, label);
    }
  }
});

test('the keeper gives up a blocked rebound claimed by the striker', async () => {
  const { keeper, ball, player, shot, tick } = await createMatch(parkMap, 1, () => 0.99);
  player.place(9.4, 0, Math.PI / 2);
  ball.pos.set(10, ball.R, 0);
  assert.ok(shot.request(true));
  for (let i = 0; i < 360 && keeper.state !== 'recover'; i++) tick();
  assert.ok(keeper.followRebound);
  player.place(ball.pos.x - 0.55, ball.pos.z, Math.PI / 2);
  player.hasBall = true;
  keeper.update(1 / 60, ball, player, shot, ball.pos);
  assert.equal(keeper.followRebound, false);
  assert.equal(keeper.holdingBall, false);
});

test('Sharky Shot locks the radial chance on activation and resolves one contest per save', async () => {
  for (const map of [parkMap, kampungMap]) {
    for (const [ratio, chance] of [[1, 0.5], [0.75, 0.625], [0.5, 0.75], [0.25, 0.875]]) {
      for (const roll of [chance - 0.001, chance + 0.001]) {
        let rolls = 0;
        const { keeper, ball, player, shot, tick } = await createMatch(map, 1, () => {
          rolls++;
          return roll;
        });
        const x = map.field.halfLength - shot.radius * ratio;
        player.place(x, 0, Math.PI / 2);
        ball.pos.set(x + 0.6, ball.R, 0);
        assert.ok(shot.request(true));
        assert.equal(shot.breakthroughChance, chance);
        const through = roll < chance;
        let launchSpeed = 0;
        for (let i = 0; i < 60 * 5; i++) {
          tick();
          if (shot.stage === 'flight') assert.equal(shot.breakthroughChance, chance);
          if (!launchSpeed && keeper.state === 'knockback') {
            launchSpeed = keeper.speed;
            assert.equal(keeper.stats.goals, 0, 'the contact itself is not a goal');
            assert.equal(ball.vel.x > 0, through);
          }
          if (keeper.state === 'recover') break;
        }
        assert.equal(rolls, 1);
        assert.equal(keeper.stats.ultimateBlocks, Number(!through));
        assert.equal(keeper.stats.ultimateBreakthroughs, Number(through));
        assert.equal(keeper.stats.goals, Number(through));
        if (through) assert.ok(launchSpeed > 4.5 + (1 - ratio) * 2.5);
        shot.cancel();
        assert.equal(shot.activationDistance, null);
      }
    }
  }
});

test('a planted keeper pins the fin briefly while water flows, then releases at full speed or parries', async () => {
  for (const map of [parkMap, kampungMap]) {
    for (const fps of [20, 60, 120]) {
      for (const through of [false, true]) {
        const { keeper, keeperChar, ball, player, shot, tick } = await createMatch(map, 1, () => through ? 0 : 0.99);
        const water = createWater({}, {}, { goal: map.field });
        const draw = createSharkEffect(water);
        const fin = water.scenes.surface.getObjectByName('fin');
        const { uTime, uBurst, uLoad } = fin.material.uniforms;
        const x = map.field.halfLength - shot.radius * 0.55;
        player.place(x, 0, Math.PI / 2);
        ball.pos.set(x + 0.6, ball.R, 0);
        const splashes = [];
        shot.onSplash = () => splashes.push(shot.position.x);
        assert.ok(shot.request(true));
        let held = 0;
        let previousWaterTime = 0;
        let thrown = 0;
        let released = false;
        for (let i = 0; i < 6 * fps; i++) {
          tick(fps);
          draw(shot, 1 / fps);
          water.update(water.rate / fps, { people: [player, keeper], ball });
          if (keeper.state === 'resist') {
            held++;
            assert.equal(shot.stage, 'flight');
            assert.ok(keeper.holdingBall && fin.visible);
            assert.equal(splashes.length, 0);
            assert.equal(keeper.stats.goals, 0);
            assert.equal(uBurst.value, 0);
            assert.ok(uTime.value > previousWaterTime && uLoad.value > 0);
            previousWaterTime = uTime.value;
            thrown = water.drops.count + water.spray.count;
            assert.ok(shot.position.distanceTo(shot.clash.point) < 0.35);
            if (held / fps > 0.18) {
              for (const side of [-1, 1]) assert.ok(keeperChar.getHandPos(side).distanceTo(ball.pos) < 0.23);
            }
          } else if (held && !released) {
            assert.equal(keeper.state, 'knockback');
            assert.equal(keeper.holdingBall, false);
            // the ball crosses the line in slow motion, a parry plays on at once
            assert.equal(shot.rate, through ? 0.25 : 1);
            assert.equal(uLoad.value, 0);
            assert.ok(thrown > 200, 'water breaks off the gloves all along');
            if (through) {
              assert.ok(Math.abs(ball.speed - SHARK_SPEED) < 1e-6);
              assert.equal(shot.stage, 'flight');
              assert.equal(splashes.length, 0);
            } else {
              assert.ok(ball.vel.x < 0);
            }
            released = true;
          }
          if (released && shot.stage === 'idle') break;
        }
        assert.ok(Math.abs(held / fps - 0.4) < 0.001 && released);
        assert.equal(splashes.length, 1);
        assert.equal(splashes[0] > map.field.halfLength, through);
        assert.equal(keeper.stats.goals, Number(through));
        assert.equal(shot.clash, null);
        assert.ok(!fin.visible && !water.busy && water.active, 'the fin is gone, its water is not');
        water.dispose();
      }
    }
  }
});

test('Anaconda leaves the serpent at the gloves on either outcome of the same contest', async () => {
  for (const fps of [20, 60]) {
    for (const through of [false, true]) {
      const { keeper, ball, player } = await createMatch(kampungMap, 1, () => through ? .01 : .99);
      const shot = new AnacondaShot(player, ball, 1);
      player.place(0, 0, Math.PI / 2);
      ball.pos.set(.48, ball.R, 0);
      shot.origin.copy(ball.pos);
      shot.dir.set(1, 0, 0);
      shot.strike();
      shot.cinematic = true;
      let lastGrip;
      const prev = new Vector3();
      for (let i = 0; i < 3 * fps && !shot.clash?.releasePoint; i++) {
        const dt = shot.stepTime(1 / fps);
        prev.copy(ball.pos);
        if (!keeper.holdingBall) {
          shot.steer(dt);
          ball.update(dt);
        }
        keeper.update(dt, ball, player, shot, prev);
        shot.update(1 / fps, dt);
        if (shot.resisting) lastGrip = ball.pos.clone();
      }
      assert.ok(lastGrip && shot.clash.releasePoint.equals(lastGrip));
      assert.ok(Math.abs(shot.clash.releasedAt - .4) < 1e-6);
      assert.equal(keeper.drivenBack, through);
      assert.equal(ball.vel.x > 0, through);
      ball.update(shot.stepTime(1 / fps));
      assert.ok(shot.clash.releasePoint.equals(lastGrip));
      assert.ok(ball.pos.distanceTo(lastGrip) > .1);
    }
  }
});

test('a breakthrough from either wing keeps playing to the net and the keeper retrieves the goal', async () => {
  for (const map of [parkMap, kampungMap]) {
    for (const side of [-1, 1]) {
      const { keeper, ball, player, shot, tick } = await createMatch(map, 1, () => 0.7);
      const d = shot.radius / 2;
      const x = map.field.halfLength - d * 0.8;
      player.place(x, side * d * 0.6, Math.atan2(0.8, -side * 0.6));
      ball.pos.set(x + 0.48, ball.R, side * (d - 0.6) * 0.6);
      assert.ok(shot.request(true));
      assert.equal(shot.breakthroughChance, 0.75);
      let splashX = null;
      shot.onSplash = () => { splashX = shot.position.x; };
      let entry;
      const path = new Set();
      for (let i = 0; i < 20 * 12 && !keeper.stats.throws; i++) {
        tick(20);
        path.add(keeper.state);
        if (keeper.state === 'knockback' && ball.goalEntry) entry ??= ball.goalEntry.vel.clone().setLength(1);
      }
      // It passes on the side of the lens (+Z), but clear of that upright.
      // From the near wing it bends back, from the far one it goes no wider.
      assert.ok(entry && (side > 0 ? entry.z > -.45 : entry.z > .3 && entry.z < .62));
      assert.equal(keeper.stats.ultimateBreakthroughs, 1);
      assert.equal(keeper.stats.goals, 1);
      assert.equal(keeper.stats.saves, 0);
      assert.ok(splashX > map.field.halfLength);
      for (const state of ['knockback', 'recover', 'retrieve_goal', 'pickup', 'throw']) assert.ok(path.has(state), state);
    }
  }
});

test('keeper runs to a free ball, brakes, gathers, takes a short step back and settles before throwing', async () => {
  for (const map of [parkMap, kampungMap]) {
    for (const fps of [20, 60, 120]) {
      for (const side of [-1, 1]) {
        const { keeper, keeperChar, player, ball, tick } = await createMatch(map);
        player.place(0, 0, Math.PI / 2);
        const { halfLength, penaltyDepth } = map.field;
        ball.pos.set(halfLength - penaltyDepth + 0.45, ball.R, side * 2.5);
        const start = ball.pos.clone();
        const steps = [];
        let peak = 0;
        let pickupX;
        let pause = 0;
        for (let i = 0; i < 7 * fps && !keeper.stats.throws; i++) {
          tick(fps);
          if (steps.at(-1) !== keeper.state) steps.push(keeper.state);
          if (keeper.state === 'rush') {
            assert.equal(keeper._rigState.mode, 'run');
            if (keeper.speed > 4) assert.ok(keeperChar.rig.gait.cad > 2.5);
            peak = Math.max(peak, keeper.speed);
          }
          if (keeper.state === 'knee_scoop') {
            assert.ok(keeper.speed < 1.65, 'must slow down before dropping a knee');
            assert.ok(ball.pos.distanceTo(start) < 0.001, 'boot moved the ball before pickup');
          }
          if (keeper.state === 'hold') {
            pickupX ??= keeper.pos.x;
            if (keeper.speed < 0.05) pause += 1 / fps;
            else pause = 0;
          }
          if (keeper.state === 'throw') {
            assert.ok(pause >= 0.45, 'throw started before both feet settled');
            assert.ok(keeper.pos.x - pickupX > 0.25 && keeper.pos.x - pickupX < 0.65);
          }
        }
        assert.ok(peak > 4);
        assert.deepEqual(steps, ['rush', 'knee_scoop', 'gather', 'hold', 'throw']);
        assert.equal(keeper.stats.parries, 0);
        assert.equal(keeper.stats.throws, 1);
      }
    }
  }
});

test('a nearby striker or a ball outside the penalty area rules out an uncontested pickup', async () => {
  for (const map of [parkMap, kampungMap]) {
    const { keeper, player, ball, tick } = await createMatch(map);
    const edge = map.field.halfLength - map.field.penaltyDepth;
    for (const inside of [false, true]) {
      ball.pos.set(edge + (inside ? 0.3 : -0.3), ball.R, 0);
      player.place(inside ? edge - 1.2 : 0, 0, Math.PI / 2);
      for (let i = 0; i < 90; i++) {
        tick();
        assert.notEqual(keeper.state, 'rush');
        assert.equal(keeper.holdingBall, false);
      }
    }
  }
});

test('keeper runs onto loose rollers between the two boxes before the ball stops', async () => {
  for (const map of [parkMap, kampungMap]) {
    const { halfLength, penaltyDepth, goalAreaDepth } = map.field;
    for (const fps of [20, 60, 120]) {
      for (const side of [-1, 1]) {
        const { keeper, keeperChar, player, ball, tick } = await createMatch(map);
        player.place(0, 0, Math.PI / 2);
        const depth = side < 0 ? (goalAreaDepth + penaltyDepth) / 2 : goalAreaDepth + 0.5;
        ball.pos.set(halfLength - depth, ball.R, side * 2.8);
        ball.vel.set(side < 0 ? 1.5 : 0.6, 0, -side * 0.7);
        let ran = false;
        for (let i = 0; i < 5 * fps && !keeper.holdingBall; i++) {
          tick(fps);
          if (i === 0) assert.equal(keeper.state, 'rush', 'waited for the roller to stop');
          if (keeper.state !== 'rush') continue;
          assert.equal(keeper._rigState.mode, 'run');
          if (keeper.speed > 4) {
            assert.ok(keeperChar.rig.gait.cad > 2.5);
            ran = true;
          }
        }
        assert.ok(ran);
        assert.equal(keeper.stats.catches, 1);
        assert.equal(keeper.stats.parries, 0);
        assert.equal(keeper.stats.clearances, 0);
      }
    }
  }
});

test('both gloves stay loosely closed through the run, then cradle the ball against the chest', async () => {
  const { keeper, keeperChar, player, ball, tick } = await createMatch();
  player.place(2, 0, Math.PI / 2);
  ball.pos.set(16.5, ball.R, 0);
  const joint = (name) => keeperChar.root.getObjectByName('DEF-' + name).getWorldPosition(new Vector3());
  let runningFrames = 0;
  let holdingFrames = 0;
  for (let i = 0; i < 300 && keeper.state !== 'throw'; i++) {
    tick();
    if (keeper.state === 'rush' && keeper.speed > 4 && keeper.stateTime > 0.28) {
      const curls = ['L', 'R'].map((side) => {
        const [a, b, c] = ['01', '02', '03'].map((n) => joint('f_middle' + n + side));
        const wrist = joint('hand' + side);
        const arm = wrist.clone().sub(joint('forearm' + side));
        assert.ok(arm.angleTo(a.clone().sub(wrist)) < 0.1, 'wrist bent during arm swing');
        return b.clone().sub(a).angleTo(c.sub(b));
      });
      assert.ok(curls.every((angle) => angle > 0.9 && angle < 1.15));
      assert.ok(Math.abs(curls[0] - curls[1]) < 0.04, 'one hand opened mid-stride');
      runningFrames++;
    }
    if (keeper.state === 'hold' && keeper.stateTime > 0.5) {
      const chest = joint('spine003');
      assert.ok(Math.abs(ball.pos.y - chest.y) < 0.09);
      assert.ok(ball.pos.distanceTo(chest) < 0.33, 'arms held the ball away from the chest');
      for (const side of ['L', 'R']) {
        const wristDistance = joint('hand' + side).distanceTo(ball.pos);
        assert.ok(wristDistance > ball.R && wristDistance < ball.R + 0.085);
      }
      holdingFrames++;
    }
  }
  assert.ok(runningFrames > 30 && holdingFrames > 10);
});

test('a lateral catch preserves roll through landing, then rises with the ball between the gloves', async () => {
  const { keeper, keeperChar, ball, player } = await createMatch();
  const hip = keeperChar.root.getObjectByName('DEF-hips');
  const v = new Vector3();
  for (const fps of [20, 60]) {
    keeper.reset();
    ball.reset();
    player.place(-10, 0);
    ball.pos.set(19.5, .9, .5);
    ball.vel.set(13, 1.5, 2.2);
    let lastY, caught, rose = false;
    for (let i = 0; i < fps * 3; i++) {
      const before = ball.pos.clone();
      if (!keeper.holdingBall) ball.update(1 / fps);
      keeper.update(1 / fps, ball, player, null, before);
      if (!keeper.holdingBall) {
        assert.equal(caught, undefined);
        continue;
      }
      const y = hip.getWorldPosition(v).y;
      if (caught === undefined) {
        assert.equal(keeper.state, 'dive');
        assert.ok(Math.abs(keeper.bodyRoll) > .8);
        caught = i;
      } else assert.ok(Math.abs(y - lastY) * fps < 3.2, 'hip snapped upright');
      lastY = y;
      if (keeper.state === 'recover') rose = true;
      if (i - caught > fps * .25) {
        for (const hand of [-1, 1]) assert.ok(keeperChar.getHandPos(hand, v).distanceTo(ball.pos) < .24);
      }
      if (keeper.state === 'hold') break;
    }
    assert.ok(rose);
    assert.equal(keeper.state, 'hold');
  }
});

test('a lateral push-off accounts for arm reach and caps the skid at different frame rates', async () => {
  const { keeper } = await createMatch();
  for (const y of [.18, 1, 1.65]) {
    const results = [];
    for (const fps of [20, 30, 60, 120]) {
      keeper.reset();
      keeper._startDive({ t: .2, x: keeper.homeX, z: 1.65, y }, false, 17);
      for (let i = 0; i < fps; i++) {
        const dt = flightStep(keeper, 1 / fps);
        keeper.pos.addScaledVector(keeper.vel, dt);
        assert.ok(keeper.diveLift >= 0);
        assert.ok(keeper.pos.z <= 1.65);
      }
      assert.ok(keeper.diveFloorHit && keeper.diveLift === 0);
      assert.ok(keeper.pos.z > .60);
      results.push(keeper.pos.z);
    }
    assert.ok(Math.max(...results) - Math.min(...results) < .001);
  }
});

test('a central chest shot brings the gloves together before contact without a lateral dive', async () => {
  for (const fps of [20, 60]) {
    const { keeper, keeperChar, ball, player } = await createMatch();
    player.place(0, 0);
    ball.pos.set(keeper.homeX - 5.4, 1.0, 0);
    ball.vel.set(13, 2.2, 0);
    const point = ball.pos.clone();
    let reach = 0;
    for (let i = 0; i < fps; i++) {
      const before = ball.pos.clone();
      if (!keeper.holdingBall) ball.update(1 / fps);
      keeper.update(1 / fps, ball, player, null, before);
      assert.notEqual(keeper.state, 'dive');
      if (!keeper.holdingBall) reach = Math.max(reach, keeper._rigState.gloveReach);
    }
    assert.ok(reach > .75);
    assert.ok(keeper.holdingBall);
    for (const side of [1,-1]) assert.ok(keeperChar.getHandPos(side, point).distanceTo(ball.pos) < .22);
  }
});
