import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter } from '../src/game/character.js';
import { ShotCamera } from '../src/camera/shotCamera.js';
import { planKick, requestNormalKick } from '../src/game/shooting.js';
import { Player } from '../src/game/player.js';
import { Ball } from '../src/game/ball.js';
import { goalColliders } from '../src/game/colliders.js';
import { createSharkEffect } from '../src/game/sharkEffect.js';
import { FIN_LENGTH } from '../src/game/sharkGeometry.js';
import { createWater } from '../src/game/water.js';
import { SharkShot, SHARK_RANGE, SHARK_SPEED, CUT_IN_TIME } from '../src/game/sharkShot.js';
import { parkMap } from '../src/maps/park.js';
import { kampungMap } from '../src/maps/kampung.js';
import { BALL_R } from '../src/world/pitch.js';

// Load the actual skeleton and animation clips without a browser or WebGL.
globalThis.ProgressEvent ??= class extends Event {};
const character = await createCharacter({
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
});
const camera = new PerspectiveCamera();

function match(map = parkMap, energy = 0, attackSide = 1) {
  const colliders = goalColliders([], map.field);
  const player = new Player(character, colliders, map.bounds, map.start);
  const mesh = new Object3D();
  mesh.position.y = BALL_R;
  const ball = new Ball(mesh, colliders, map.bounds, map.field);
  const shot = new SharkShot(player, ball, energy, attackSide);
  function tick(fps, x = 0, sprint = false, y = 0, charging = false, aiming = false) {
    const dt = shot.stepTime(1 / fps);
    if (dt > 0) {
      player.update(dt, { x, y, sprint, charging }, camera, ball, aiming);
      if (player.ballRadius) ball.pushFrom(player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.ballRadius);
      if (!player.struck) ball.update(dt);
    }
    shot.update(1 / fps, dt);
  }
  return { player, ball, shot, tick };
}

function stationaryShot() {
  const game = match(parkMap, 1);
  game.ball.pos.x = 14;
  game.player.place(13.4, 0);
  return game;
}

test('only controlled travel with the ball earns energy', () => {
  const { player, ball, shot } = match();
  player.hasBall = true;
  shot.update(1, 1);
  player.vel.x = 4;
  shot.update(1, 1);
  ball.vel.x = -4;
  shot.update(1, 1);
  ball.vel.x = 5;
  player.hasBall = false;
  shot.update(1, 1);
  assert.equal(shot.energy, 0);
  player.hasBall = true;
  shot.update(1, 1);
  assert.equal(shot.energy, 1 / 3);
  assert.equal(shot.request(true), false);
});

test('dribble into a pass or shot across running and sprinting strides', () => {
  const head = character.root.getObjectByName('head-frame');
  const forward = new Vector3();
  const feet = new Set();
  for (const fps of [20, 30, 60, 120]) {
    for (const sprint of [false, true]) {
      for (let i = 0; i < 22; i++) {
        const { player, ball, tick } = match();
        player.place(-0.6, 0, Math.PI / 2);
        for (let k = 0; k < fps * (0.5 + i * 0.123); k++) tick(fps, 1, sprint);
        assert.ok(player.hasBall);
        assert.ok(head.getWorldDirection(forward).y > -0.5, 'head tilted more than 30°');
        let hits = 0;
        player.requestKick({ power: i % 2, onContact(x, z) {
          hits++;
          feet.add(player.strikeSide);
          assert.equal(character.kickTime, character.KICK_HIT);
          ball.kick(x, z, 21, 5.4);
        } });
        for (let k = 0; k < fps; k++) tick(fps, 1, sprint);
        assert.equal(hits, 1, JSON.stringify({ fps, sprint, i }));
        assert.ok(ball.pos.y > ball.R, 'normal shots retain lift');
      }
    }
  }
  assert.equal(feet.size, 2);
});

test('charge across a sprint stride, lock either post and strike once from the moving ball', () => {
  for (const map of [parkMap, kampungMap]) {
    for (const fps of [20, 60, 120]) for (const wing of [-1, 1]) for (const side of [-1, 0, 1]) {
      const { player, ball, tick } = match(map);
      const x = map.field.halfLength - 22;
      ball.pos.set(x, ball.R, wing * 6);
      player.place(x - 0.6, wing * 6, Math.PI / 2);
      for (let i = 0; i < fps; i++) tick(fps, 1, true);
      const input = { x: side ? Math.SQRT1_2 : 1, y: side * Math.SQRT1_2, sprint: true };
      for (let i = 0; i < 0.48 * fps; i++) {
        const preview = planKick(player, ball, null, camera, input, i / fps / 0.8);
        tick(fps, input.x, true, input.y, true, preview.holdLane);
      }
      const start = ball.pos.clone();
      assert.ok(Math.abs(start.z - wing * 6) < 0.35);
      const expected = planKick(player, ball, null, camera, input, 0.6).target;
      assert.ok(expected && expected.z * (side ? -side : wing) > 0);
      assert.ok(Math.abs(expected.z) < map.field.goalHalfWidth - ball.R);
      assert.ok(requestNormalKick(player, ball, null, camera, input, 0.6));
      let hits = 0;
      for (let i = 0; i < fps; i++) {
        tick(fps, -1, false); // reverse immediately after releasing Space
        if (!player.struck) continue;
        hits++;
        assert.equal(character.kickTime, character.KICK_HIT);
        assert.ok(ball.pos.distanceTo(start) > 0.2);
        const atGoal = ball.pos.z + (expected.x - ball.pos.x) * ball.vel.z / ball.vel.x;
        assert.ok(Math.abs(atGoal - expected.z) < 1e-6);
        const f = player.facing;
        assert.ok((f.x * ball.vel.x + f.z * ball.vel.z) / ball.speed > 0.99);
      }
      assert.equal(hits, 1, JSON.stringify({ map: map.id, fps, wing, side }));
    }
  }
});

test('a sprint tap during a cut turns into the path of the ball before the swing', () => {
  // At 20 Hz the last touch can send the ball across the runner one
  // frame before Space goes up. The ball is still in front on that frame.
  for (const fps of [20, 30, 60, 120]) {
    for (const turn of [-1, 1]) {
      const { player, ball, tick } = match();
      const release = Math.round(1.75 * fps);
      for (let k = 0; k < release; k++) {
        const cutting = k >= release - Math.round(0.3 * fps);
        tick(fps, cutting ? 0 : 1, true, cutting ? turn : 0, k === release - 1);
      }
      assert.ok(player.hasBall);
      let hits = 0;
      assert.ok(player.requestKick({
        power: 0.06,
        onContact(x, z) {
          hits++;
          assert.equal(character.kickTime, character.KICK_HIT);
          assert.ok(-turn * z > 0.99);
          ball.kick(x, z, 11, 2.2);
        },
      }));
      for (let k = 0; k < fps; k++) tick(fps, 0, true, turn);
      assert.equal(hits, 1, JSON.stringify({ fps, turn }));
      assert.ok(-turn * ball.vel.z > 7);
    }
  }
});

test('Sharky Shot always strikes with the right boot across sprint strides', () => {
  const joint = name => character.root.getObjectByName('DEF-' + name).getWorldPosition(new Vector3());
  for (const side of [-1, 1]) {
    for (const timing of [0, 6, 12, 18, 24, 30]) {
      const { player, ball, shot, tick } = match(parkMap, 1, side);
      player.place(-1.6 * side, 0.35, side * Math.PI / 2);
      for (let i = 0; i < 138 + timing; i++) tick(60, side, true);
      assert.ok(player.hasBall);
      const cinematic = timing % 12 === 0;
      assert.ok(shot.request(cinematic));
      for (let i = 0; i < 200 && shot.stage !== 'flight'; i++) {
        tick(60, side, true);
        if (shot.cutIn >= 0) {
          assert.ok(joint('footR').y > 0.45);
          assert.ok(joint('footL').y < 0.13);
        }
      }
      assert.equal(shot.stage, 'flight');
      assert.equal(player.strikeSide, -1);
      const instep = joint('footR').lerp(joint('toeR'), 0.65);
      assert.ok(instep.distanceTo(ball.pos) < ball.R + 0.115);
      assert.ok(side * ball.vel.x > 37.9);
      assert.equal(shot.energy, 0);
    }
  }
});

test('a controlled drag-back can queue the ultimate, a loose ball behind cannot', () => {
  const { player, ball, shot, tick } = match(parkMap, 1);
  ball.pos.x = 14;
  player.place(14.65, 0, Math.PI / 2);
  assert.equal(shot.request(true), false);
  ball.reset();
  player.place(-1.6, 0.35);
  for (let i = 0; i < 130; i++) tick(60, 1, true);
  for (let i = 0; i < 60 && player.dragT <= 0; i++) tick(60, -1, true);
  assert.ok(player.hasBall && player.dragT > 0);
  assert.ok(shot.request(true));
  for (let i = 0; i < 200 && shot.stage !== 'flight'; i++) tick(60, -1, true);
  assert.equal(shot.stage, 'flight');
  assert.equal(player.strikeSide, -1);
  assert.ok(ball.vel.x > 37.9, 'a drag-back cannot retarget the shot at the home goal');
});

for (const map of [parkMap, kampungMap]) {
  test(map.id + ' shows Hiu Air everywhere but only activates it within the opponent goal radius', () => {
    for (const side of [-1, 1]) {
      const { player, ball, shot } = match(map, 1, side);
      const { halfLength } = map.field;
      const radius = map === parkMap ? 20 : 16;
      assert.equal(shot.radius, radius);
      const edge = halfLength - radius;
      const lineUp = (x, z) => {
        player.place(side * x, z, side * Math.PI / 2);
        ball.pos.set(side * (x + 0.6), ball.R, z);
      };
      lineUp(edge, 0);
      assert.ok(shot.showMeter && shot.ready);
      for (const [x, z] of [[edge, 0.2], [edge - 0.01, 0], [-halfLength + 2, 0], [halfLength + 1, 0]]) {
        lineUp(x, z);
        assert.ok(shot.showMeter);
        assert.equal(shot.ready, false);
        assert.equal(shot.request(true), false);
        assert.equal(player.kickQueue, null);
        assert.equal(shot.energy, 1);
      }
      lineUp(edge + 1, 0);
      assert.ok(shot.request(true));
      assert.equal(shot.request(true), false);
      shot.cancel();
      assert.equal(player.kickQueue, null);
      assert.ok(shot.ready);
      ball.reset();
      assert.equal(shot.request(false), false);
    }
  });

  test(map.id + ' the fin reaches the net from the new activation limit', () => {
    const { player, ball, shot, tick } = match(map, 1);
    const edge = map.field.halfLength - shot.radius;
    player.place(edge, 0, Math.PI / 2);
    ball.pos.set(edge + 0.6, ball.R, 0);
    assert.ok(shot.request(false));
    for (let k = 0; k < 120 && shot.stage !== 'outro'; k++) tick(60);
    assert.equal(shot.stage, 'outro');
    assert.ok(shot.position.x > map.field.halfLength);
    assert.deepEqual(shot.position, ball.impact);
  });

  test(map.id + ' a sprint from either wing turns the player and the shot to goal despite opposite input', () => {
    for (const wing of [-1, 1]) for (const fps of [20, 60, 120]) {
      const { player, ball, shot, tick } = match(map, 1);
      const { halfLength, halfWidth } = map.field;
      const z = wing * halfWidth * 0.76;
      ball.pos.set(halfLength - 17, ball.R, z);
      player.place(ball.pos.x - 0.6, z, Math.PI / 2);
      for (let i = 0; i < fps * 2; i++) tick(fps, 1, true);
      assert.ok(player.hasBall && player.speed > 6);
      let launches = 0;
      shot.onLaunch = () => launches++;
      assert.ok(shot.request(fps !== 20));
      for (let i = 0; i < fps * 4 && shot.stage !== 'flight'; i++) {
        tick(fps, 0, true, -wing);
        if (shot.cutIn >= 0) {
          const face = player.facing;
          assert.ok(face.x * shot.dir.x + face.z * shot.dir.z > 0.999);
        }
      }
      assert.equal(launches, 1);
      assert.equal(player.strikeSide, -1);
      const aim = new Vector3(halfLength - ball.pos.x, 0, -ball.pos.z).normalize();
      assert.ok(shot.dir.distanceTo(aim) < 1e-6);
      assert.ok(player.facing.x * aim.x + player.facing.z * aim.z > 0.999);
      assert.ok(ball.vel.distanceTo(aim.multiplyScalar(SHARK_SPEED)) < 1e-6);
      for (let i = 0; i < fps * 2 && shot.stage === 'flight'; i++) tick(fps);
      assert.ok(ball.impact && ball.impact.x > halfLength);
    }
  });

  test(map.id + ' dribble from spawn, launch along the ground, splash once at the net', () => {
    const { ball, shot, tick } = match(map);
    let splashes = 0;
    shot.onSplash = () => splashes++;
    for (let i = 0; i < 240; i++) tick(60, 1);
    assert.equal(shot.energy, 1);
    assert.ok(shot.request(true));
    tick(60, 1);
    assert.equal(shot.energy, 1, 'the windup is free');
    for (let i = 0; i < 260 && shot.stage !== 'flight'; i++) tick(60, 1);
    assert.equal(shot.stage, 'flight');
    assert.equal(shot.energy, 0);
    assert.ok(Math.abs(ball.speed - 38) < 1e-6);
    for (let i = 0; i < 180 && shot.stage === 'flight'; i++) {
      tick(60);
      assert.equal(ball.pos.y, ball.R);
    }
    assert.equal(shot.stage, 'outro');
    assert.ok(shot.position.x > map.field.halfLength);
    assert.deepEqual(shot.position, ball.impact);
    const impact = shot.position.clone();
    for (let i = 0; i < 24; i++) tick(60);
    assert.deepEqual(shot.position, impact);
    for (let i = 0; i < 45; i++) tick(60);
    assert.equal(shot.stage, 'idle');
    assert.equal(shot.rate, 1);
    assert.equal(splashes, 1);
  });
}

test('a tight wing angle can still hit the near post and deflect the ball at 20 fps', () => {
  for (const wing of [-1, 1]) {
    const { player, ball, shot, tick } = match(parkMap, 1);
    const { halfLength, goalHalfWidth } = parkMap.field;
    ball.pos.set(halfLength - 0.5, ball.R, wing * 10);
    player.place(ball.pos.x, wing * 10.6, wing > 0 ? Math.PI : 0);
    let splashes = 0;
    shot.onSplash = () => splashes++;
    assert.ok(shot.request(false));
    for (let k = 0; k < 50 && shot.stage !== 'outro'; k++) tick(20);
    assert.equal(shot.stage, 'outro');
    assert.equal(splashes, 1);
    const post = new Vector3(halfLength, ball.R, wing * goalHalfWidth);
    assert.ok(Math.abs(shot.position.distanceTo(post) - (ball.R + 0.07)) < 1e-6);
    assert.deepEqual(shot.position, ball.impact);
    assert.ok(shot.dir.x > 0 && ball.vel.x < 0);
  }
});

test('water stops at max range while the ball keeps rolling', () => {
  // Isolate the in-flight range cap from the shorter activation radius.
  const { ball, shot, tick } = match();
  shot.stage = 'flight';
  shot.dir.set(1, 0, 0);
  shot.origin.copy(ball.pos);
  ball.kick(1, 0, SHARK_SPEED, 0);
  for (let k = 0; k < 50 && shot.stage === 'flight'; k++) tick(20);
  assert.equal(shot.stage, 'outro');
  assert.equal(shot.travel, SHARK_RANGE);
  assert.equal(shot.position.x, SHARK_RANGE);
  tick(20);
  assert.ok(ball.pos.x > shot.position.x);
});

// The fin and the pair that circles the ball, with the water they throw.
function sharkWater(map = parkMap) {
  const water = createWater({}, {}, { goal: map.field });
  const draw = createSharkEffect(water);
  const [fin, school] = ['fin', 'kawanan'].map(name => water.scenes.surface.getObjectByName(name));
  return { water, draw, fin, school };
}

test('the whole dorsal rises out of the launch splash and clears the sprinting player', () => {
  const { player, ball, shot, tick } = match();
  const { water, draw, fin } = sharkWater();
  assert.equal(fin.visible, false);
  for (let k = 0; k < 175; k++) tick(60, 1, true);
  assert.ok(shot.request(true));
  let lastRise = 0;
  let surfacedInSpray = false;
  for (let k = 0; k < 460; k++) {
    tick(60, 1, true);
    draw(shot, 1 / 60);
    water.update(water.rate / 60, { people: [player], ball });
    if (shot.stage !== 'flight') continue;
    const { uRise } = fin.material.uniforms;
    assert.ok(uRise.value >= lastRise && uRise.value - lastRise < 0.25);
    lastRise = uRise.value;
    if (!fin.visible) continue;
    if (shot.travel < 1 && water.drops.count > 100) surfacedInSpray = true;
    assert.ok(fin.position.distanceTo(new Vector3(shot.position.x, 0, shot.position.z)) < 1e-6);
    const gap = fin.position.clone().sub(player.pos).dot(shot.dir);
    assert.ok(gap - FIN_LENGTH * uRise.value >= 0.4, 'the fin never cuts through the runner');
  }
  assert.ok(surfacedInSpray);
  assert.equal(lastRise, 1);
  assert.equal(fin.visible, false);
  water.dispose();
});

test('the held backswing, face reveal and release stay in order at different rates', () => {
  const bone = name => character.root.getObjectByName('DEF-' + name).getWorldPosition(new Vector3());
  for (const fps of [20, 30, 60, 120]) {
    const { player, ball, shot, tick } = match(parkMap, 1);
    for (let i = 0; i < 3.5 * fps; i++) tick(fps, 1);
    const events = [];
    shot.onTear = () => events.push('tear');
    shot.onLaunch = () => events.push('launch');
    assert.ok(shot.request(true));
    for (let i = 0; i < fps * 2 && shot.rate !== 0; i++) tick(fps, 1);
    assert.equal(shot.rate, 0);
    const front = bone('handL');
    const rear = bone('handR');
    const hips = bone('hips');
    const stance = bone('footL');
    assert.ok(front.x > hips.x + 0.25 && rear.x < hips.x - 0.25);
    assert.ok(rear.y < front.y && hips.y < 0.76);
    assert.ok(stance.y < 0.125 && bone('footR').y > 0.45);
    const parked = ball.pos.clone();
    assert.deepEqual(events, ['tear']);
    assert.ok(shot.cutIn >= 0 && shot.cutIn <= 1 / (fps * CUT_IN_TIME) + 1e-6);
    let held = 0;
    while (shot.rate === 0 && held < fps * 4) {
      assert.ok(shot.cutIn >= 0 && shot.cutIn < 1, 'every held frame shows the portrait');
      assert.equal(shot.charge, shot.cutIn);
      assert.equal(shot.worldRate, 0.22);
      assert.equal(shot.stepTime(1 / fps), 0);
      assert.equal(shot.energy, 1);
      assert.deepEqual(parked, ball.pos);
      assert.deepEqual(stance, bone('footL'));
      assert.deepEqual(rear, bone('handR'));
      tick(fps);
      held++;
    }
    assert.ok(Math.abs(held / fps - CUT_IN_TIME) <= 1 / fps + 1e-6);
    assert.equal(shot.cutIn, -1);
    assert.deepEqual(events, ['tear']);
    for (let i = 0; i < fps && shot.stage !== 'flight'; i++) tick(fps);
    assert.deepEqual(events, ['tear', 'launch']);
    assert.equal(shot.energy, 0);
    assert.equal(ball.vel.y, 0);
  }
});

test('the pair closes in, the boot sends one fin off and the water plays out in order at any frame rate', () => {
  for (const fps of [20, 60, 120]) {
    const { water, draw, fin, school } = sharkWater();
    const { player, ball, shot, tick } = stationaryShot();
    const step = () => {
      tick(fps);
      draw(shot, 1 / fps);
      water.update(water.rate / fps, { people: [player], ball });
    };
    assert.equal(school.count, 2);
    assert.ok(shot.request(true));
    const phases = new Set();
    let calm = 0, reach = Infinity;
    for (let k = 0; k < fps * 5; k++) {
      step();
      if (shot.stage === 'windup' && shot.charge > 0) {
        assert.equal(fin.visible, false);
        assert.ok(water.busy);
        if (school.visible) {
          phases.add('pair');
          const { x, y } = school.material.uniforms.uSchool.value[0];
          assert.ok(Math.hypot(x, y) < reach + 1e-6, 'never drifts back out');
          reach = Math.hypot(x, y);
          calm = water.drops.count;
        } else phases.add('merge');
      } else if (shot.stage === 'flight') {
        assert.equal(school.visible, false);
        if (!phases.has('strike')) assert.ok(water.drops.count > calm + 100, 'the boot throws the spring up');
        phases.add('strike');
        if (fin.visible) phases.add('fin');
      } else if (phases.has('fin') && !fin.visible) {
        phases.add('gone');
        break;
      }
    }
    assert.deepEqual([...phases], ['pair', 'merge', 'strike', 'fin', 'gone']);
    shot.cancel();
    draw(shot, 1 / fps);
    assert.ok(!fin.visible && !school.visible && !water.busy);
    assert.equal(water.rate, 1);
    // What is left falls down, drains and lets the pass rest.
    let seconds = 0;
    for (; water.active && seconds < 40; seconds += 1 / 30) water.update(1 / 30, {});
    assert.ok(seconds > 3 && seconds < 32, `wet for ${seconds} s`);
    water.dispose();
  }
});

test('the portrait leaves room for the full backswing and ball in either direction', () => {
  const joints = ['head-frame', 'DEF-handL', 'DEF-handR', 'DEF-toeL', 'DEF-toeR'];
  const shotCamera = new ShotCamera();
  for (const side of [-1, 1]) {
    const { player, ball, shot, tick } = match(parkMap, 1, side);
    player.place(-1.6 * side, 0.35, side * Math.PI / 2);
    for (let i = 0; i < 240; i++) tick(60, side);
    assert.ok(shot.request(true));
    for (let i = 0; i < 120 && shot.cutIn < 0; i++) tick(60, side);
    assert.ok(shot.cutIn >= 0);
    const points = joints.map(name => character.root.getObjectByName(name).getWorldPosition(new Vector3()));
    points.push(ball.pos);
    for (const aspect of [390 / 844, 1, 1.23, 16 / 9]) {
      const cam = new PerspectiveCamera(44, aspect, 0.5, 1400);
      cam.position.set(0, 3, 12);
      const rig = { camera: cam, mode: 'low', follow: true, shadowFocus: player.pos, cur: { pitch: 17 } };
      const projection = cam.projectionMatrix.clone();
      assert.ok(shotCamera.apply(rig, shot));
      for (const point of points) {
        const { x, y } = point.clone().project(cam);
        assert.ok(Math.abs(x) < 1 && Math.abs(y) < 0.86, 'inside the letterbox');
        const screenX = 0.5 + side * x * 0.5;
        const screenY = 0.5 - y * 0.5;
        // The leading corner has a tapered art strip and the wordmark
        // below it. In portrait the strip spans the entire top edge.
        const artBottom = shotCamera.wide ? (screenX < 0.45 ? 0 : screenX < 0.62 ? 0.34 : 0.45) : 0.395;
        assert.ok(screenY > artBottom, JSON.stringify({ side, aspect, screenX, screenY }));
      }
      shotCamera.restore(cam);
      assert.deepEqual(cam.projectionMatrix, projection);
    }
    for (let i = 0; i < 240; i++) tick(60);
  }
});

test('reduced motion bypasses the hold and a reset clears the portrait', () => {
  for (const cinematic of [false, true]) {
    const { shot, tick } = stationaryShot();
    assert.ok(shot.request(cinematic));
    for (let i = 0; i < 190 && shot.stage !== 'flight' && shot.cutIn < 0; i++) tick(60);
    if (cinematic) {
      assert.ok(shot.cutIn >= 0);
      shot.cancel();
      assert.equal(shot.energy, 1);
    } else {
      assert.equal(shot.stage, 'flight');
    }
    assert.equal(shot.rate, 1);
    assert.equal(shot.worldRate, 1);
    assert.equal(shot.charge, 0);
    assert.equal(shot.cutIn, -1);
  }
});

test('missing or cancelling before contact preserves energy', () => {
  for (const cancel of [true, false]) {
    const { ball, shot, tick } = stationaryShot();
    assert.ok(shot.request(true));
    tick(60);
    assert.equal(shot.stage, 'windup');
    if (cancel) shot.cancel();
    else ball.pos.x += 5;
    for (let i = 0; i < 300; i++) tick(60);
    assert.equal(shot.stage, 'idle');
    assert.equal(shot.energy, 1);
    assert.equal(ball.speed, 0);
  }
});
