import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Vector3, Vector4 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createGoalkeeperCharacter, createOpponentCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Opponent } from '../src/game/opponent.js';
import { Goalkeeper } from '../src/game/keeper.js';
import { DuelSystem } from '../src/game/duel.js';
import { Ball } from '../src/game/ball.js';
import { WaterShield, SHIELD_ERUPT } from '../src/game/waterShield.js';
import { castPose, FireTornado, FIRE_ANIM_END, FIRE_COIL, FIRE_HIT, FIRE_LEAP, FIRE_OUTRO, FIRE_SETTLE, FIRE_SPEED } from '../src/game/fireTornado.js';
import { createFireTornadoEffect } from '../src/game/fireTornadoEffect.js';
import * as fireShaders from '../src/shaders/fireTornado.js';
import { ShotCamera } from '../src/camera/shotCamera.js';
import { Foreground } from '../src/camera/foreground.js';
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

async function makeMatch(map = parkMap, rng = () => 0.9) {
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
  const keeper = new Goalkeeper(kChar, colliders, map.bounds, map.field, { side: 1, rng });
  const allyKeeper = new Goalkeeper(allyChar, colliders, map.bounds, map.field, { side: -1, rng });
  const duel = new DuelSystem(player, opponent, ball, keeper, allyKeeper);
  const shield = new WaterShield(allyKeeper, duel, map.field);
  const fire = new FireTornado(opponent, ball, duel, map.field, { energy: 1, rng });
  return { player, opponent, ball, keeper, allyKeeper, duel, shield, fire };
}

test('Fire Tornado shaders are valid balanced GLSL ES 1.00', () => {
  const keys = Object.keys(fireShaders).filter(k => /(Vertex|Fragment)$/.test(k));
  assert.equal(keys.length, 16);
  for (const k of keys) {
    const src = fireShaders[k];
    assert.equal((src.match(/\{/g) || []).length, (src.match(/\}/g) || []).length, `${k} braces`);
    assert.equal((src.match(/\(/g) || []).length, (src.match(/\)/g) || []).length, `${k} parens`);
    assert.equal(/\binverse\s*\(|\btexture\s*\(|\bround\s*\(/.test(src), false, `${k} non-GLSL1 built-in`);
  }
});

test('opponent Fire Tornado leaps into aerial spin-kick, slows time, launches blazing rocket, and lands grounded', async () => {
  const { opponent, ball, duel, fire } = await makeMatch(parkMap, () => 0.5);
  opponent.player.place(-10, 0, -Math.PI / 2);
  opponent.player.hasBall = true;
  duel.owner = opponent.player;
  ball.pos.set(-10.5, BALL_R, 0);

  let windupCalled = 0;
  let strikeCalled = 0;
  fire.onWindup = () => windupCalled++;
  fire.onStrike = () => strikeCalled++;

  assert.equal(fire.ready, true);
  assert.equal(fire.maybeTrigger(true), true);
  assert.equal(windupCalled, 1);

  let peakHipY = 0;
  let minRate = 1;
  let minFootY = Infinity;
  let totalYawTravel = 0;
  let prevYaw = opponent.player.yaw;
  let launchSpeed = 0;

  for (let i = 0; i < Math.ceil((FIRE_ANIM_END + 0.05) * 60); i++) {
    minRate = Math.min(minRate, fire.rate);
    if (fire.animating) fire.castStep(1 / 60);
    const hy = opponent.character.root.getObjectByName('DEF-hips').getWorldPosition(new Vector3()).y;
    const fL = opponent.character.root.getObjectByName('DEF-footL').getWorldPosition(new Vector3()).y;
    const fR = opponent.character.root.getObjectByName('DEF-footR').getWorldPosition(new Vector3()).y;
    peakHipY = Math.max(peakHipY, hy);
    minFootY = Math.min(minFootY, fL, fR);
    let dy = opponent.player.yaw - prevYaw;
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    totalYawTravel += Math.abs(dy);
    prevYaw = opponent.player.yaw;
    if (fire.stage === 'flight' && launchSpeed === 0) launchSpeed = Math.hypot(ball.vel.x, ball.vel.z);
    fire.update(1 / 60, 1 / 60);
  }

  assert.equal(strikeCalled, 1);
  assert.ok(peakHipY > 1.75, `expected high aerial tornado leap, got peakHipY=${peakHipY.toFixed(2)}m`);
  assert.ok(totalYawTravel > Math.PI * 1.8 && totalYawTravel < Math.PI * 3.0, `expected smooth single 360° spin, got ${(totalYawTravel / Math.PI).toFixed(2)}pi`);
  assert.ok(minRate < 0.25, `expected bullet-time slow-mo, got minRate=${minRate.toFixed(2)}`);
  assert.ok(minFootY > 0.015, `striker feet must stay clear of underground clipping, minFootY=${minFootY.toFixed(3)}`);
  assert.ok(launchSpeed >= FIRE_SPEED * 0.95, `expected blazing launch speed, got ${launchSpeed.toFixed(2)} m/s`);
  assert.ok(ball.vel.x < -FIRE_SPEED * 0.9, 'Fire Tornado should blast toward left goal (-X)');
});

test('Fire Tornado parried by ally keeper deflects cleanly with dying flame trail and keeper knockback', async () => {
  // rng = 0.95 ensures breakthrough roll does not win -> heroic bare-glove parry!
  const { opponent, ball, allyKeeper, fire } = await makeMatch(parkMap, () => 0.95);
  opponent.player.place(-12, 0, -Math.PI / 2);
  ball.pos.set(-12.5, BALL_R, 0);
  assert.equal(fire.request(true, true), true);
  fire.target.set(-parkMap.field.halfLength, 1.05, 0);

  let impactKind = null;
  fire.onImpact = (kind) => { impactKind = kind; };

  // Advance through windup -> flight -> glove resist -> parry deflection!
  const prev = new Vector3();
  for (let i = 0; i < 240; i++) {
    prev.copy(ball.pos);
    if (fire.animating) fire.castStep(1 / 60);
    if (fire.stage === 'flight' && !fire.justStruck && !fire.resisting) {
      ball.update(1 / 60, false);
      fire.collideKeeper(allyKeeper, prev);
    }
    fire.update(1 / 60, 1 / 60);
    if (impactKind === 'parry') break;
  }

  assert.equal(impactKind, 'parry', `expected bare-glove parry deflection, got ${impactKind}`);
  assert.equal(fire.stats.parries, 1);
  assert.ok(ball.vel.x > 5, `parried fireball must ricochet outward (+X), got vx=${ball.vel.x.toFixed(2)}`);
  assert.ok(fire.deflectDir.x > 0.5, 'dying flame trail must align along deflected direction');
  assert.equal(allyKeeper.state, 'knockback');

  // Verify deflected flame continues following the ricocheted ball during outro.
  ball.update(1 / 60);
  fire.update(1 / 60, 1 / 60);
  assert.ok(fire.position.distanceTo(ball.pos) < 1e-4, 'parried flame trail should follow deflected ball');
});

test('Fire Tornado vs Water Shield triggers boiling elemental steam clash and safe hydro deflection', async () => {
  const { opponent, ball, allyKeeper, shield, fire } = await makeMatch(parkMap, () => 0.5);
  opponent.player.place(-11, 0, -Math.PI / 2);
  ball.pos.set(-11.5, BALL_R, 0);

  // Erect Water Shield first!
  assert.equal(shield.request(false, false), true);
  for (let i = 0; i < Math.ceil((SHIELD_ERUPT + 0.15) * 60); i++) {
    shield.tick(1 / 60);
    if (shield.casting) shield.castStep(1 / 60, ball);
  }
  assert.equal(shield.barrierUp, true);

  // Launch Fire Tornado straight into the active Water Shield!
  let sawSteamClash = false;
  let impactKind = null;
  fire.onClash = (kind) => { if (kind === 'steam') sawSteamClash = true; };
  fire.onImpact = (kind) => { impactKind = kind; };
  assert.equal(fire.request(true, true), true);
  fire.target.set(-parkMap.field.halfLength, 1.1, 0);

  const prev = new Vector3();
  for (let i = 0; i < 240; i++) {
    prev.copy(ball.pos);
    shield.tick(1 / 60);
    if (fire.animating) fire.castStep(1 / 60);
    if (fire.stage === 'flight' && !fire.justStruck && !fire.resisting) {
      ball.update(1 / 60, false);
      fire.collideWaterShield(shield, prev);
    }
    fire.update(1 / 60, 1 / 60);
    if (impactKind) break;
  }

  assert.equal(sawSteamClash, true, 'Fire Tornado hitting Water Shield must trigger elemental steam clash');
  assert.equal(impactKind, 'steam');
  assert.equal(fire.stats.steamBlocks, 1);
  assert.equal(fire.steamAmount, 1);
  assert.ok(ball.vel.x > 6, `Water Shield must blast extinguished ball back +X, got vx=${ball.vel.x.toFixed(2)}`);
  assert.equal(allyKeeper.isBallInOwnGoal(ball), false);
});

test('ShotCamera.applyFireTornado frames windup and flight safely across viewports and restores original pose', async () => {
  const shotCam = new ShotCamera();
  for (const map of [parkMap, kampungMap]) {
    const { player, opponent, ball, fire } = await makeMatch(map, () => 0.5);
    opponent.player.place(-9, 0.5, -Math.PI / 2);
    ball.pos.set(-9.5, BALL_R, 0.5);
    fire.request(true, true);

    for (const stepCount of [56, 128]) {
      while (fire.animTime >= 0 && fire.animTime < stepCount / 60) {
        fire.castStep(1 / 60);
        if (fire.stage === 'flight' && !fire.justStruck) ball.update(1 / 60, false);
        fire.update(1 / 60, 1 / 60);
      }
      for (const aspect of [16 / 9, 9 / 19, 844 / 390]) {
        const camera = new PerspectiveCamera(34, aspect, 0.5, 1400);
        camera.position.set(-4, 16, 26);
        camera.lookAt(player.pos);
        camera.updateMatrixWorld();
        const rig = { camera, mode: 'side', follow: { pos: player.pos }, cur: { pitch: 27, dist: 36.5, fov: 34 }, shadowFocus: player.pos.clone() };
        const origPos = camera.position.clone();
        const origFov = camera.fov;
        assert.equal(shotCam.applyFireTornado(rig, fire), true);
        assert.ok(camera.position.y >= 0.8, `camera y=${camera.position.y}`);
        assert.ok(Number.isFinite(camera.position.x + camera.position.y + camera.position.z));
        shotCam.restore(camera);
        assert.ok(camera.position.distanceTo(origPos) < 1e-5);
        assert.equal(camera.fov, origFov);
      }
    }
  }
});

// Sample the dressed, skinned boot. The midpoint of ankle and toe bones
// is inside the shoe and cannot detect a ball clipping the toe box.
function bootVertices(character, side) {
  const body = character.meshes.find(mesh => mesh.name === 'player-body');
  const { skinIndex, skinWeight } = body.geometry.attributes;
  const ids = ['foot', 'toe'].map(name => body.skeleton.bones.findIndex(b => b.name === 'DEF-' + name + side));
  const vertices = [];
  for (let i = 0; i < skinIndex.count; i++) {
    for (let j = 0; j < 4; j++) {
      if (skinWeight.getComponent(i, j) > 0.2 && ids.includes(skinIndex.getComponent(i, j))) {
        vertices.push(i);
        break;
      }
    }
  }
  assert.ok(vertices.length > 0);
  return { body, vertices };
}

function makeBootGapSampler(character, ball, side) {
  const { body, vertices } = bootVertices(character, side);
  const p = new Vector3();
  return () => {
    let nearest = Infinity;
    for (const i of vertices) {
      body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld);
      nearest = Math.min(nearest, p.distanceToSquared(ball.pos));
    }
    return Math.sqrt(nearest) - ball.R;
  };
}

test('the orbit stays level through the turn and meets the right instep at strike', async () => {
  const { opponent, fire, ball } = await makeMatch();
  opponent.player.place(-10, 2, -2.3);
  opponent.vel.set(-4, 0, -1);
  opponent.player.hasBall = true;
  ball.pos.set(-10.45, ball.R, 1.7);
  assert.ok(fire.maybeTrigger());
  const prev = ball.pos.clone();
  const orientation = ball.mesh.quaternion.clone();
  const mark = new Vector3();
  let samples = 0;
  for (let i = 0; i < FIRE_HIT * 60 + 1 && fire.stage === 'windup'; i++) {
    fire.castStep(1 / 60);
    assert.ok(prev.distanceTo(ball.pos) < 0.2, 'continuous gather and release');
    assert.ok(orientation.angleTo(ball.mesh.quaternion) > 0.01, 'spin must be visible on the real mesh');
    orientation.copy(ball.mesh.quaternion);
    const pose = castPose(fire.animTime);
    if (pose > 0.79) {
      assert.ok(Math.abs(ball.pos.y - fire.volleyMark.y) <= 0.11, 'stay near contact height');
      assert.ok(Math.abs(ball.pos.y - prev.y) * 60 < 0.2, 'no late drop to the foot');
    }
    prev.copy(ball.pos);
    if (pose > 0.77 && pose < 1.36) {
      opponent.character.getThighCenter(-1, mark);
      const yaw = opponent.player.yaw;
      mark.x += Math.sin(yaw) * 0.48;
      mark.z += Math.cos(yaw) * 0.48;
      mark.y = ball.pos.y;
      assert.ok(mark.distanceTo(ball.pos) < 0.01);
      samples++;
    }
    fire.update(1 / 60, 1 / 60);
  }
  assert.ok(samples > 14);
  assert.equal(fire.stage, 'flight');
  opponent.character.getFootContact(-1, mark);
  const rightGap = makeBootGapSampler(opponent.character, ball, 'R');
  assert.ok(Math.abs(rightGap()) < 0.005);
  assert.ok(mark.y > 1, 'strike happens in mid-air');
});

test('the leading boot opens toward goal without tipping down or rolling during the turn', async () => {
  const { opponent, ball, fire } = await makeMatch(parkMap, () => 0.5);
  const { body, vertices } = bootVertices(opponent.character, 'L');
  // Select patches of the sole in bind space. Ankle-to-toe points down
  // even on a level boot and cannot measure twist around the foot.
  const bind = body.geometry.attributes.position;
  const sole = vertices.filter(i => bind.getY(i) < 0.04);
  const front = sole.filter(i => bind.getZ(i) > 0.167);
  const heel = sole.filter(i => bind.getZ(i) < -0.062);
  const wide = sole.filter(i => bind.getZ(i) > 0.04 && bind.getZ(i) < 0.12);
  const inside = wide.filter(i => bind.getX(i) < 0.05);
  const outside = wide.filter(i => bind.getX(i) > 0.132);
  const point = new Vector3();
  function centre(ids) {
    assert.ok(ids.length > 0);
    const sum = new Vector3();
    for (const i of ids) sum.add(body.getVertexPosition(i, point));
    return sum.divideScalar(ids.length).applyMatrix4(body.matrixWorld);
  }
  const cam = new ShotCamera();
  for (const [fps, x, z, aspect] of [[20, -10, 5, 9 / 19], [60, -10, 0, 16 / 9], [120, -17, -5, 16 / 9]]) {
    const player = opponent.player;
    const camera = new PerspectiveCamera(34, aspect, 0.5, 1400);
    const rig = { camera, mode: 'side', follow: player };
    fire.reset(1);
    player.place(x, z, -Math.PI / 2);
    opponent.vel.set(-4, 0, 0);
    ball.pos.set(x - 0.5, ball.R, z);
    player.hasBall = true;
    assert.ok(fire.maybeTrigger());
    let checked = 0;
    for (let i = 1; castPose(i / fps) <= 1.7; i++) {
      fire.castStep(1 / fps);
      fire.update(1 / fps, 1 / fps);
      if (castPose(i / fps) < 1.36) continue;
      const label = fps + ' fps at ' + fire.animTime.toFixed(3);
      const toe = centre(front), back = centre(heel);
      const axis = toe.clone().sub(back).normalize();
      assert.ok(axis.y > 0.04 && axis.y < 0.27, 'slight toe lift ' + label);
      assert.ok(axis.dot(fire.dir) > 0.75, 'boot leads toward goal ' + label);
      assert.ok(Math.abs(centre(outside).sub(centre(inside)).normalize().y) < 0.14, 'level across sole ' + label);
      assert.ok(cam.applyFireTornado(rig, fire));
      const delta = toe.project(camera).sub(back.project(camera));
      const screenPitch = Math.atan2(delta.y, delta.x * aspect);
      assert.ok(screenPitch > 0 && screenPitch < 0.3, 'visible toe lift ' + label);
      cam.restore(camera);
      checked++;
    }
    assert.ok(checked >= fps * 0.35);
  }
});

test('the cast breathes, coils and explodes, with both boots honest on the grass and the ball', async () => {
  const { opponent, ball, fire } = await makeMatch(parkMap, () => 0.5);
  const player = opponent.player;
  const bone = (name, out) => opponent.character.root.getObjectByName('DEF-' + name).getWorldPosition(out);
  const hip = new Vector3(), foot = new Vector3(), planted = new Vector3(), start = new Vector3();
  for (const [fps, speed, gap] of [[60, 3, 0.55], [120, 6.5, 1.5], [30, 0, 0.5]]) {
    fire.reset(1);
    player.place(-9, 1, -Math.PI / 2 + 0.5);
    opponent.vel.set(-speed, 0, 0);
    ball.pos.set(-9 - gap, ball.R, 1.1);
    ball.vel.set(-speed, 0, 0);
    player.hasBall = true;
    assert.ok(fire.maybeTrigger());
    start.copy(ball.pos);
    const breath = [], rise = [];
    let low = Infinity, peak = 0, peakAt = 0, slide = 0, rolling = 0;
    planted.set(0, 0, 0);
    const prev = ball.pos.clone();
    while (fire.animTime < FIRE_HIT - 1e-9) {
      fire.castStep(1 / fps);
      const t = fire.animTime;
      bone('hips', hip);
      if (t > 0.45 && t < 0.62) breath.push(hip.y);
      if (t < FIRE_LEAP && hip.y < low) low = hip.y;
      if (hip.y > peak) { peak = hip.y; peakAt = t; }
      if (t > FIRE_LEAP + 0.02 && t < FIRE_LEAP + 0.2) rise.push(hip.y);
      if (t > 0.27 && t < FIRE_COIL) {
        // the standing boot holds one mark while the body moves over it
        bone('footL', foot);
        if (planted.lengthSq()) slide = Math.max(slide, Math.hypot(foot.x - planted.x, foot.z - planted.z));
        else planted.copy(foot);
      }
      if (t < FIRE_COIL) {
        const step = Math.hypot(ball.pos.x - prev.x, ball.pos.z - prev.z);
        assert.equal(ball.pos.y, ball.R);
        if (t > 0.34 && step > 0.003 * 60 / fps) {
          // once trapped the ball only moves under the sole
          bone('footR', foot);
          assert.ok(Math.hypot(foot.x - ball.pos.x, foot.z - ball.pos.z) < 0.17, 'the sole is on the rolling ball at ' + t.toFixed(3));
          assert.ok(foot.y > 2 * ball.R, 'the boot rests on top of it');
          rolling++;
        }
      }
      prev.copy(ball.pos);
      fire.update(1 / fps, 1 / fps);
    }
    const stand = breath.reduce((a, b) => a + b) / breath.length;
    assert.ok(stand - low > 0.2, 'a real crouch, ' + (stand - low).toFixed(2));
    assert.ok(slide < 0.03, 'planted boot slid ' + slide.toFixed(3));
    assert.ok((rise.at(-1) - rise[0]) / ((rise.length - 1) / fps) > 2.6, 'he leaves the ground at speed');
    assert.ok(peakAt > 1.4 && peakAt < FIRE_SETTLE, 'and hangs before the strike');
    if (gap > 1) assert.ok(rolling > 0);
  }
});

test('no limb snaps during the cast, whichever stride he starts it from', async () => {
  const { opponent, ball, fire } = await makeMatch(parkMap, () => 0.5);
  const root = opponent.character.root, fps = 120;
  // most a joint may change speed in one frame, and its top speed (m/s)
  const limits = { hips: [2.6, 7], head: [3.4, 12], handL: [4.8, 18], handR: [4.8, 14] };
  const bones = Object.keys(limits).map(name => root.getObjectByName('DEF-' + name));
  const boots = ['footL', 'footR'].map(name => root.getObjectByName('DEF-' + name));
  const now = new Vector3(), v = new Vector3();
  for (const [speed, warm] of [[5, 20], [5, 45], [7, 47], [2, 40], [0, 30]]) {
    fire.reset(1);
    opponent.player.place(-9, 1, -Math.PI / 2 + 0.4);
    opponent.vel.set(-speed, 0, 0);
    ball.pos.set(-9.6, ball.R, 1.1);
    ball.vel.set(-speed, 0, 0);
    opponent.player.hasBall = true;
    for (let i = 0; i < warm; i++) opponent.character.update(1 / fps, { speed });
    assert.ok(fire.request(true, true));
    const track = bones.map(() => ({ at: new Vector3(), v: new Vector3(), n: 0 }));
    while (fire.animating) {
      const t = fire.animTime;
      fire.castStep(1 / fps);
      bones.forEach((bone, i) => {
        const b = track[i], [jolt, top] = limits[bone.name.slice(4)];
        bone.getWorldPosition(now);
        v.subVectors(now, b.at).multiplyScalar(fps);
        if (b.n++ > 1) {
          assert.ok(v.distanceTo(b.v) < jolt, `${bone.name} jolts by ${v.distanceTo(b.v).toFixed(1)} at ${t.toFixed(2)}`);
          assert.ok(v.length() < top, `${bone.name} moves at ${v.length().toFixed(1)} at ${t.toFixed(2)}`);
        }
        b.at.copy(now);
        b.v.copy(v);
      });
      for (const boot of boots) assert.ok(boot.getWorldPosition(now).y > 0.06, 'boots stay out of the ground at ' + t.toFixed(2));
    }
  }
});

test('the scissor holds the ball still on screen until the right boot arrives, including a close sprint', async () => {
  const { opponent, ball, fire, shield } = await makeMatch(parkMap, () => 0.5);
  const player = opponent.player;
  const leftGap = makeBootGapSampler(opponent.character, ball, 'L');
  const rightGap = makeBootGapSampler(opponent.character, ball, 'R');
  const cam = new ShotCamera();
  const joint = name => opponent.character.root.getObjectByName('DEF-' + name).getWorldPosition(new Vector3());
  for (const [fps, x, z, aspect] of [[20, -10, -5, 16 / 9], [60, -10, 5, 9 / 19], [120, -20.54, 0, 16 / 9]]) {
    const dt = 1 / fps;
    const camera = new PerspectiveCamera(34, aspect, 0.5, 1400);
    const rig = { camera, mode: 'side', follow: player };
    fire.reset(1);
    player.place(x, z, -Math.PI / 2);
    opponent.vel.set(-6, 0, 0);
    ball.pos.set(x - 0.5, ball.R, z);
    player.hasBall = true;
    assert.ok(fire.maybeTrigger());
    const forward = fire.dir.clone();
    let fixed, screen, strikes = 0;
    fire.onStrike = () => strikes++;
    for (let i = 0; i < (FIRE_HIT + 0.3) * fps; i++) {
      fire.stepDefense(dt, shield, false);
      const held = fire.stage === 'windup';
      const step = dt * fire.rate;
      fire.castStep(dt);
      if (!held) ball.update(step, false);
      fire.update(dt, step);
      if (fire.animTime < FIRE_SETTLE) continue;
      if (!fixed) {
        fixed = ball.pos.clone();
        const hips = joint('hips');
        const shin = joint('footL').sub(joint('shinL'));
        const kneeFlex = shin.angleTo(joint('shinL').sub(joint('thighL')));
        assert.ok(kneeFlex > 0.25 && kneeFlex < 0.49, 'flexed lead knee');
        assert.ok(joint('footL').sub(hips).dot(forward) > 0.45, 'left foot leads');
        assert.ok(joint('footR').sub(hips).dot(forward) < -0.35, 'right heel loads behind the hips');
      }
      assert.ok(leftGap() > 0.04, 'the left boot clears the ball');
      if (held) {
        assert.ok(cam.applyFireTornado(rig, fire));
        const projected = ball.pos.clone().project(camera);
        screen ??= projected.clone();
        // The lens creeps in along the sightline, so only depth may change.
        assert.ok(Math.hypot(screen.x - projected.x, screen.y - projected.y) < 1e-6, 'camera must not anticipate the strike');
        assert.ok(projected.z <= screen.z + 1e-9);
        cam.restore(camera);
        assert.ok(ball.pos.equals(fixed), 'no drift during the final swing');
        if (fire.animTime < FIRE_HIT) {
          assert.equal(strikes, 0);
          assert.equal(ball.vel.length(), 0);
          assert.ok(rightGap() > 0);
        } else {
          assert.equal(fire.travel, 0);
          assert.equal(fire.flightTime, 0);
          assert.ok(Math.abs(rightGap()) < 0.005, 'release within 5 mm of the boot surface');
        }
      } else {
        assert.ok(rightGap() > 0, 'ball clears the follow-through');
        assert.ok(ball.pos.clone().sub(fixed).dot(forward) > 0);
      }
    }
    assert.equal(strikes, 1);
  }
});

// Exercise the same order as the match loop, including the unscaled input
// countdown, current glove pose, and the frame reserved for boot contact.
async function playShot(map, { dt = 1 / 60, choice, cooldown = 0, wing = 0, cinema = true } = {}) {
  const { opponent, allyKeeper, ball, fire, shield } = await makeMatch(map, () => 0.53);
  opponent.player.place(-9, wing, -Math.PI / 2);
  opponent.player.hasBall = true;
  ball.pos.set(-9.54, ball.R, wing);
  shield.cd = cooldown;
  assert.ok(fire.maybeTrigger(cinema));
  const prev = new Vector3();
  const rotation = ball.mesh.quaternion.clone();
  let frames = 0;
  let distance = 0;
  let spin = 0;
  let resistTime = 0;
  for (let i = 0; i < 10 / dt && fire.attacking; i++) {
    shield.tick(dt);
    const accept = fire.decision === 'pending' || (choice === 'late' && fire.remaining < dt * 2.1);
    fire.stepDefense(dt, shield, accept, choice === 'decline');
    const step = dt * fire.rate;
    prev.copy(ball.pos);
    rotation.copy(ball.mesh.quaternion);
    const held = fire.stage === 'windup' || fire.resisting;
    if (fire.animating) fire.castStep(dt);
    if (!held) {
      ball.update(step, false);
      fire.collideWaterShield(shield, prev);
    }
    if (shield.casting) shield.castStep(dt, ball);
    else allyKeeper.update(step, ball, opponent.player, null, prev, fire);
    if (!held) fire.collideKeeper(allyKeeper, prev);
    if (fire.clash?.kind === 'glove') resistTime += dt;
    fire.update(dt, step);
    if (fire.choosing) {
      if (!frames) {
        assert.ok(fire.travel > 1.5);
        assert.ok(ball.pos.distanceTo(allyKeeper.pos) < 10);
      }
      assert.equal(step, 0);
      distance += prev.distanceTo(ball.pos);
      spin += rotation.angleTo(ball.mesh.quaternion);
      frames++;
    }
  }
  if (fire.decision === 'ordinary') assert.ok(Math.abs(resistTime - .4) < 1e-6);
  else assert.equal(resistTime, 0);
  return { fire, shield, duration: frames * dt, distance, spin };
}

test('early presses are ignored, the ball spins in place for 3s, then the keeper saves normally', async () => {
  const { fire, shield, duration, distance, spin } = await playShot(parkMap);
  assert.equal(duration, 3);
  assert.ok(distance === 0 && spin > 2 * Math.PI);
  assert.equal(fire.decision, 'ordinary');
  assert.equal(fire.impactKind, 'parry');
  assert.equal(shield.casts, 0);
});

test('a last-moment shield still intercepts an angled shot exactly once at 20 fps on both pitches', async () => {
  for (const map of [parkMap, kampungMap]) {
    const { fire, shield, duration } = await playShot(map, {
      dt: 0.05, choice: 'late', wing: 3, cinema: map === parkMap,
    });
    assert.ok(duration > 2.9 && duration < 3);
    assert.equal(fire.decision, 'accepted');
    assert.equal(shield.casts, 1);
    assert.equal(shield.blocks, 1);
    assert.equal(fire.impactKind, 'steam');
    assert.equal(fire.stats.parries, 0);
  }
});

test('decline ends the offer immediately, cooldown skips it entirely', async () => {
  for (const cooldown of [0, 15]) {
    const { fire, shield, duration } = await playShot(kampungMap, { choice: 'decline', cooldown });
    assert.equal(duration, cooldown ? 0 : 1 / 60);
    assert.equal(fire.decision, 'ordinary');
    assert.equal(shield.casts, 0);
    assert.equal(fire.impactKind, 'parry');
  }
});

test('grass retains flames for five seconds after release, then char fades away over the next five', async () => {
  const { opponent, fire, ball } = await makeMatch();
  const scene = new Object3D();
  const scorch = new Vector4();
  const render = createFireTornadoEffect(scene, { uScorch: { value: scorch } }, {}, { tier: 'low' });
  opponent.player.place(-10, 2, -Math.PI / 2);
  ball.pos.set(-10.5, ball.R, 2);
  fire.request(true, true);
  fire.castStep(FIRE_HIT);
  fire.update(0.01, 0.01);
  fire.reset(0.65, true); // A goal and kickoff must not clear the residual burn.
  const advance = elapsed => {
    fire.update(0.05, 0.05, elapsed);
    render(fire, 0.05, 600);
  };
  advance(4.2);
  assert.deepEqual([scorch.x, scorch.y], [-10, 2]);
  assert.ok(scorch.w > 0 && scorch.z > 0);
  advance(0.8);
  assert.equal(scorch.w, 0);
  assert.equal(scorch.z, 1);
  assert.equal(scene.getObjectByName('fire-tornado').visible, false);
  advance(4);
  assert.ok(scorch.z > 0 && scorch.z < 1);
  advance(1);
  assert.equal(scorch.z, 0);
  assert.equal(fire.burnAge, -1);
});

test('nobody stands between the lens and the caster, and nobody leaves or returns in view', async () => {
  for (const [aspect, dx, dz] of [[16 / 9, 0.7, 3.1], [16 / 9, 1.4, 1.6], [16 / 9, -1.2, 3.8], [9 / 16, 0.4, 4]]) {
    const { player, opponent, keeper, allyKeeper, ball, fire } = await makeMatch(parkMap, () => 0.5);
    opponent.player.place(-4, 2, -Math.PI / 2);
    opponent.player.hasBall = true;
    ball.pos.set(-4.5, ball.R, 2);
    assert.ok(fire.request(true, true));
    const camera = new PerspectiveCamera(40, aspect, 0.1, 300);
    const rig = { camera, mode: 'side', follow: new Vector3() };
    const lens = new ShotCamera(), set = new Foreground();
    const people = [player, opponent, keeper, allyKeeper];
    // The lens looks at the right of his body, so that is where the marker stands.
    player.place(-4 - dx, 2 - dz, 0);
    const seen = player.character.root;
    const eye = new Vector3();
    let first = true, shown = true, cleared = 0;
    for (let i = 0; i < 170 && fire.active; i++) {
      assert.ok(lens.applyFireTornado(rig, fire));
      eye.copy(camera.position);
      set.update(camera, people, opponent.character, fire.stage === 'windup' ? opponent.pos : null, allyKeeper,
        visit => lens.fireLenses(camera, fire, visit));
      assert.ok(eye.distanceTo(camera.position) < 1e-9 && opponent.character.root.visible);
      const inFrame = set.place(camera, player, fire.stage === 'windup' ? opponent.pos : null);
      if (inFrame === 2) { assert.equal(seen.visible, false); cleared++; }
      if (!first && seen.visible !== shown) assert.equal(inFrame, 0, 'only changes outside the frame');
      if (fire.stage === 'flight') assert.ok(allyKeeper.character.root.visible);
      shown = seen.visible;
      first = false;
      lens.restore(camera);
      fire.castStep(1 / 60);
      fire.update(1 / 60, 1 / 60);
      if (fire.stage === 'flight') ball.pos.addScaledVector(ball.vel, fire.rate / 60);
    }
    set.reset();
    assert.ok(seen.visible);
    if (dx === 0.7) assert.ok(cleared > 5, 'the marker really was in the way');
  }
});
