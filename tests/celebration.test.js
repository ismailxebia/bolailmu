import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { createCharacter, createOpponentCharacter, createGoalkeeperCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Opponent } from '../src/game/opponent.js';
import { DuelSystem } from '../src/game/duel.js';
import { Ball } from '../src/game/ball.js';
import { Goalkeeper } from '../src/game/keeper.js';
import { GoalCelebration, CELEB_DURATION, CELEB_HERO_START, CELEB_RUN_END } from '../src/game/celebration.js';
import { ShotCamera } from '../src/camera/shotCamera.js';
import { computeBannerLayout, computeLetterState, REVEAL_TOTAL, HOLD_DUR, BANNER_CYCLE } from '../src/ui/goalBanner.js';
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

function makeRigStub(aspect, focus) {
  const camera = new PerspectiveCamera(34, aspect, 0.5, 1400);
  camera.position.set(12, 16, 26);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  return {
    camera,
    mode: 'side',
    follow: { pos: focus },
    cur: { pitch: 27, dist: 36.5, fov: 34 },
    shadowFocus: focus.clone(),
  };
}

test('extracted Lilita One typeface JSON parses cleanly into 3D TextGeometry', async () => {
  const raw = JSON.parse(await readFile(new URL('../src/assets/goooal-font.json', import.meta.url), 'utf8'));
  const font = new Font(raw);
  const geo = new TextGeometry('GOOOAL', { font, size: 1, depth: 0.3, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04 });
  geo.computeBoundingBox();
  assert.ok(geo.boundingBox.max.x - geo.boundingBox.min.x > 2);
  assert.ok(geo.attributes.position.count > 500);
  geo.dispose();
});

test('GoalCelebration progresses through beats, alternates styles, emits knee-slide stamps, and resets cleanly', async () => {
  const playerChar = await createCharacter(loader);
  const colliders = goalColliders([], parkMap.field);
  const player = new Player(playerChar, colliders, parkMap.bounds, { x: 18, z: 0, yaw: Math.PI / 2 });
  const ballMesh = new Object3D();
  ballMesh.position.set(25.6, BALL_R, 0.4);
  const ball = new Ball(ballMesh, colliders, parkMap.bounds, parkMap.field);
  const celeb = new GoalCelebration(player, parkMap.field, parkMap.bounds, colliders);

  assert.equal(celeb.trigger(ball.pos, true), true);
  assert.equal(celeb.style, 'knee_slide');
  assert.equal(celeb.trigger(ball.pos, true), false);

  const phases = new Set();
  let sawBanner = false;
  let sawStamps = false;
  let ended = null;
  const stamps = [];
  for (let i = 0; i < Math.ceil((CELEB_DURATION + 0.2) * 60); i++) {
    stamps.length = 0;
    const res = celeb.update(1 / 60, ball);
    if (celeb.active) {
      phases.add(celeb.phase);
      if (celeb.bannerProgress >= 0 && celeb.bannerProgress <= 1) sawBanner = true;
      celeb.stamps(stamps);
      if (stamps.length === 2) sawStamps = true;
    }
    if (res) {
      ended = res;
      break;
    }
  }
  assert.equal(ended, 'kickoff');
  assert.equal(celeb.active, false);
  for (const p of ['impact', 'run', 'knee_slide', 'hold']) assert.ok(phases.has(p), `missing phase ${p}`);
  assert.equal(sawBanner, true);
  assert.equal(sawStamps, true);
  assert.ok(player.pos.x < 12, `player should run toward midfield, got x=${player.pos.x.toFixed(2)}`);

  // Second goal alternates to fist_pump roar.
  player.place(17, 1, Math.PI / 2);
  assert.equal(celeb.trigger(ball.pos, true), true);
  assert.equal(celeb.style, 'fist_pump');
  assert.equal(celeb.skip(), true);
  assert.equal(celeb.active, false);
  assert.equal(celeb.bannerProgress, -1);
});

test('scorers turn once and never chase a passed landmark or swivel at the pose cut', () => {
  // Exercise the motion controller independently of the animation mixer.
  const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  for (const map of [parkMap, kampungMap]) {
    const f = map.field;
    const goal = new Vector3(f.halfLength + 0.4, BALL_R, 0);
    const colliders = goalColliders([], f);
    for (const [x, z] of [[0, 0], [10, 0], [9, 5], [12, -8], [f.halfLength - 1, 0], [16, f.halfWidth - 1]]) {
      for (const fps of [20, 60, 120]) {
        for (const speed of [0, 6.4]) {
          const stub = { root: new Object3D(), update() {}, snapFeet() {} };
          const yaw = Math.atan2(f.halfLength - x, -z);
          const player = new Player(stub, colliders, map.bounds, { x, z, yaw });
          const celeb = new GoalCelebration(player, f, map.bounds, colliders);
          for (const style of ['knee_slide', 'fist_pump']) {
            player.place(x, z, yaw);
            player.speedF = speed;
            player.vel.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
            celeb.trigger(goal);
            assert.equal(celeb.style, style);
            const heading = celeb.camYaw;
            let turned = 0;
            const mark = new Vector3();
            let planted = false;
            for (let i = 0; i < Math.floor((CELEB_DURATION - 0.01) * fps); i++) {
              const prev = player.yaw;
              celeb.update(1 / fps);
              const step = Math.abs(angle(player.yaw - prev));
              turned += step;
              assert.ok(step * fps < 6.1, 'turn rate stays bounded');
              if (celeb.age < CELEB_HERO_START) continue;
              assert.equal(celeb.camYaw, heading);
              assert.ok(Math.abs(angle(player.yaw - heading)) < 1e-6);
              if (celeb.age > CELEB_RUN_END + 0.45 && style === 'fist_pump') {
                if (!planted) mark.copy(player.pos);
                planted = true;
                assert.ok(player.pos.distanceTo(mark) < 1e-6, 'stance stays planted');
              }
            }
            assert.ok(turned <= Math.PI + 1e-6, 'only one shortest-path turn');
            celeb.skip();
            assert.equal(player.controlLock, 0);
          }
        }
      }
    }
  }
});

test('celebration poses ground knees on turf, open arms wide, and stay clear of underground clipping', async () => {
  const playerChar = await createCharacter(loader);
  const yaw = 0;
  const sample = (action) => {
    playerChar.root.position.set(0, 0, 0);
    playerChar.root.rotation.set(0, yaw, 0);
    playerChar.snapFeet();
    playerChar.update(1 / 60, { speed: action.type === 'celeb_run' ? 4.5 : 0, vel: new Vector3(), yawRate: 0, accelFwd: 0, accelSide: 0, look: null, action });
    playerChar.root.updateMatrixWorld(true);
    const p = (n) => playerChar.root.getObjectByName(n).getWorldPosition(new Vector3());
    return {
      hip: p('DEF-hips'),
      head: p('DEF-head'),
      kL: p('DEF-shinL'),
      kR: p('DEF-shinR'),
      fL: p('DEF-footL'),
      fR: p('DEF-footR'),
      hL: p('DEF-handL'),
      hR: p('DEF-handR'),
    };
  };

  const knee = sample({ type: 'celeb_knee_slide', phase: 0.55, weight: 1 });
  assert.ok(knee.hip.y >= 0.38 && knee.hip.y <= 0.50, `knee slide hip.y=${knee.hip.y.toFixed(2)}`);
  assert.ok(knee.kL.y >= 0.04 && knee.kL.y <= 0.16, `kL.y=${knee.kL.y.toFixed(2)}`);
  assert.ok(knee.kR.y >= 0.04 && knee.kR.y <= 0.16, `kR.y=${knee.kR.y.toFixed(2)}`);
  assert.ok(knee.fL.z < knee.kL.z - 0.25 && knee.fR.z < knee.kR.z - 0.25, 'shins should fold back behind knees');
  assert.ok(Math.abs(knee.hL.x - knee.hR.x) > 1.25, `arms should spread wide, span=${Math.abs(knee.hL.x - knee.hR.x).toFixed(2)}`);
  assert.ok(Math.min(knee.hip.y, knee.kL.y, knee.kR.y, knee.fL.y, knee.fR.y) > 0);

  const roar = sample({ type: 'celeb_roar', phase: 0.5, weight: 1 });
  assert.ok(roar.hip.y >= 0.65 && roar.hip.y <= 0.85, `roar hip.y=${roar.hip.y.toFixed(2)}`);
  assert.ok(roar.hL.y > roar.hip.y + 0.15 && roar.hR.y > roar.hip.y + 0.15, 'roar fists should lift above hips');
  assert.ok(Math.min(roar.fL.y, roar.fR.y) > 0);

  const run = sample({ type: 'celeb_run', phase: 0.35, variant: 'fist_pump', weight: 1 });
  assert.ok(run.hL.y > run.hip.y + 0.35 || run.hR.y > run.hip.y + 0.35, 'running fist-pump should lift arms');
  assert.ok(run.head.y > 1.25);
});

test('PES celebration camera stays safe, frames hero above bottom banner, and restores original pose', async () => {
  const playerChar = await createCharacter(loader);
  const shotCam = new ShotCamera();
  for (const map of [parkMap, kampungMap]) {
    const colliders = goalColliders([], map.field);
    const player = new Player(playerChar, colliders, map.bounds, { x: map.field.halfLength - 6, z: 0.5, yaw: Math.PI / 2 });
    const ballMesh = new Object3D();
    ballMesh.position.set(map.field.halfLength + 0.4, BALL_R, 0.2);
    const ball = new Ball(ballMesh, colliders, map.bounds, map.field);
    const celeb = new GoalCelebration(player, map.field, map.bounds, colliders);
    celeb.trigger(ball.pos, true);
    for (let i = 0; i < 230; i++) celeb.update(1 / 60, ball);
    for (const aspect of [16 / 9, 9 / 19, 844 / 390]) {
      const rig = makeRigStub(aspect, player.pos);
      const origPos = rig.camera.position.clone();
      const origFov = rig.camera.fov;
      assert.equal(shotCam.applyGoalCelebration(rig, celeb), true);
      assert.ok(rig.camera.position.y >= 0.55);
      assert.ok(rig.camera.position.x <= map.field.halfLength - 0.55);
      const projected = player.pos.clone().add(new Vector3(0, 0.7, 0)).project(rig.camera);
      assert.ok(projected.y > 0.02 && projected.y < 0.85, `hero ndcY=${projected.y.toFixed(2)} aspect=${aspect}`);
      shotCam.restore(rig.camera);
      assert.ok(rig.camera.position.distanceTo(origPos) < 1e-5);
      assert.equal(rig.camera.fov, origFov);
    }
  }
});

test('computeBannerLayout keeps GOOOAL nicely sized and safely above the cinema bar across viewports', () => {
  const wordW = 7.6;
  const wordH = 1.48 * 1.18;
  for (const [w, h] of [[1280, 720], [1440, 900], [900, 900], [390, 844], [844, 390]]) {
    const aspect = w / h;
    const layout = computeBannerLayout(aspect, h, wordW, wordH, 28);
    const paddedH = wordH * 1.18;
    const actualHFrac = paddedH / layout.visibleH;
    const actualWFrac = wordW / (layout.visibleH * aspect);
    const bottomEdge = layout.bottomFrac - actualHFrac * 0.5;
    assert.ok(actualHFrac <= layout.maxHeightFrac + 1e-4, `${w}x${h} hFrac=${actualHFrac}`);
    assert.ok(actualWFrac <= layout.targetWidthFrac + 1e-4, `${w}x${h} wFrac=${actualWFrac}`);
    assert.ok(bottomEdge >= 0.10 && bottomEdge <= 0.15, `${w}x${h} bottomEdge=${bottomEdge}`);
  }
});

test('GOOOAL letter animation matches Poptype HTML reveal, hold, and reverse-hide fade timings', () => {
  assert.ok(Math.abs(REVEAL_TOTAL - 1.52) < 1e-9);
  assert.ok(Math.abs(HOLD_DUR - 4.0) < 1e-9);
  assert.ok(Math.abs(BANNER_CYCLE - 6.59) < 1e-9);

  // Reveal staggers forward (0.14s per letter), fading in smoothly over r=0..0.34.
  const gStart = computeLetterState(0, 6, 0.10, 0);
  const lStart = computeLetterState(5, 6, 0.10, 0);
  assert.equal(gStart.visible, true);
  assert.ok(gStart.alpha > 0.3 && gStart.alpha < 0.4);
  assert.ok(gStart.dz < -1.2 && gStart.ry < 0);
  assert.equal(lStart.visible, false);

  // Mid-reveal: both G and L spin in the same -1 direction.
  const gMid = computeLetterState(0, 6, 0.35, 0);
  const lMid = computeLetterState(5, 6, 1.05, 0);
  assert.ok(gMid.ry < 0 && lMid.ry < 0);

  // Hold: all letters settled at r=1, opacity=1, dz=0.
  const midHold = computeLetterState(3, 6, 3.0, 2.0);
  assert.equal(midHold.r, 1);
  assert.equal(midHold.alpha, 1);
  assert.equal(midHold.dz, 0);

  // Reverse hide: L disappears FIRST (order 5 -> revIdx 0), G fades out LAST.
  const ht = REVEAL_TOTAL + HOLD_DUR + 0.30;
  const gHide = computeLetterState(0, 6, ht, 0);
  const lHide = computeLetterState(5, 6, ht, 0);
  assert.equal(gHide.r, 1);
  assert.ok(lHide.r < 0.6 && lHide.r > 0.4);
  assert.ok(lHide.dz < -0.1 && lHide.ry < 0);

  // Near end of reverse hide: G fades smoothly toward 0 while spinning backward.
  const gEnd = computeLetterState(0, 6, REVEAL_TOTAL + HOLD_DUR + 5 * 0.09 + 0.55, 0);
  assert.ok(gEnd.alpha > 0 && gEnd.alpha < 0.4);
  assert.ok(gEnd.dz < -1.5);
  assert.equal(computeLetterState(0, 6, BANNER_CYCLE + 0.01, 0).visible, false);
});

test('opponent clears the celebration lane on goal_right', async () => {
  const [pChar, oChar] = await Promise.all([createCharacter(loader), createOpponentCharacter(loader)]);
  const colliders = goalColliders([], parkMap.field);
  const player = new Player(pChar, colliders, parkMap.bounds, { x: 18, z: 0, yaw: Math.PI / 2 });
  const opponent = new Opponent(oChar, colliders, parkMap.bounds, parkMap.field);
  const ballMesh = new Object3D();
  ballMesh.position.set(parkMap.field.halfLength - 0.08, BALL_R, 0);
  const ball = new Ball(ballMesh, colliders, parkMap.bounds, parkMap.field);
  ball.vel.x = 10;
  ball.update(0.05);
  const duel = new DuelSystem(player, opponent, ball);
  const camera = new PerspectiveCamera();
  opponent.decisionT = 0;
  opponent.update(1 / 60, player, ball, camera, duel, ball.pos);
  assert.equal(opponent.state, 'goal');
  assert.ok(opponent.moveZ <= -4.5);
});

test('run-to-knee-slide transition is continuous, slides straight along facing, and enables smile uniform', async () => {
  const playerChar = await createCharacter(loader);
  assert.ok(playerChar.material.userData.uSmile, 'player material exposes uSmile');
  const colliders = goalColliders([], parkMap.field);
  const player = new Player(playerChar, colliders, parkMap.bounds, { x: 18, z: -1, yaw: Math.PI / 2 });
  const ballMesh = new Object3D();
  ballMesh.position.set(25.5, BALL_R, 0);
  const ball = new Ball(ballMesh, colliders, parkMap.bounds, parkMap.field);
  const celeb = new GoalCelebration(player, parkMap.field, parkMap.bounds, colliders);
  celeb.trigger(ball.pos, true);

  let prevHand = null;
  let prevHip = null;
  let maxHandJump = 0;
  let maxHipJump = 0;
  let maxYawDrift = 0;
  let peakSmile = 0;
  let lockedCamYaw = null;
  for (let i = 0; i < 340; i++) {
    celeb.update(1 / 60, ball);
    peakSmile = Math.max(peakSmile, celeb.smile);
    const hL = playerChar.root.getObjectByName('DEF-handL').getWorldPosition(new Vector3()).y;
    const hy = playerChar.root.getObjectByName('DEF-hips').getWorldPosition(new Vector3()).y;
    if (celeb.age >= 2.6 && celeb.age <= 3.5) {
      if (prevHand !== null) maxHandJump = Math.max(maxHandJump, Math.abs(hL - prevHand));
      if (prevHip !== null) maxHipJump = Math.max(maxHipJump, Math.abs(hy - prevHip));
    }
    if (celeb.phase === 'knee_slide') {
      if (lockedCamYaw === null) lockedCamYaw = celeb.camYaw;
      assert.equal(celeb.camYaw, lockedCamYaw, 'camYaw must stay locked during knee_slide');
      if (player.speed > 0.3) {
        const velYaw = Math.atan2(player.vel.x, player.vel.z);
        const diff = Math.abs(Math.atan2(Math.sin(player.yaw - velYaw), Math.cos(player.yaw - velYaw)));
        maxYawDrift = Math.max(maxYawDrift, diff);
      }
    }
    prevHand = hL;
    prevHip = hy;
  }
  assert.ok(maxHandJump < 0.08, `hand jump across run->slide too large: ${maxHandJump.toFixed(3)}m`);
  assert.ok(maxHipJump < 0.04, `hip jump across run->slide too large: ${maxHipJump.toFixed(3)}m`);
  assert.ok(maxYawDrift < 0.02, `body slid sideways by ${(maxYawDrift * 180 / Math.PI).toFixed(1)}°`);
  assert.ok(peakSmile > 0.95);
  celeb.reset();
  assert.equal(celeb.smile, 0);
});

test('each scorer uses the same template sequence, banner, smile and mirrored goal shot', async () => {
  const { field, bounds } = kampungMap;
  const colliders = goalColliders([], field);
  const home = new Player(await createCharacter(loader), colliders, bounds, { x: 10, z: 0, yaw: Math.PI / 2 });
  const away = new Opponent(await createOpponentCharacter(loader), colliders, bounds, field).player;
  const scene = new GoalCelebration(home, field, bounds, colliders);
  const cam = new ShotCamera();
  const dt = 1 / 60;
  for (const style of ['knee_slide', 'fist_pump']) {
    for (const side of [-1, 1]) {
      const scorer = side < 0 ? away : home;
      const other = side < 0 ? home : away;
      scorer.place(10 * side, 0, side * Math.PI / 2);
      const goal = new Vector3(side * (field.halfLength + 0.3), BALL_R, 0);
      const rig = makeRigStub(side < 0 ? 9 / 19 : 16 / 9, scorer.pos);
      assert.ok(scene.trigger(goal, true, { scorer, side }));
      assert.equal(scene.style, style);
      assert.equal(scene.player, scorer);
      assert.equal(scene.trigger(goal), false, 'a repeated event cannot steal the scene');
      assert.ok(cam.applyGoalCelebration(rig, scene));
      assert.ok(rig.camera.position.x * side > 0 && Math.abs(rig.camera.position.x) < field.halfLength);
      assert.ok(cam.focus.x * side > rig.camera.position.x * side);
      cam.restore(rig.camera);

      const root = scorer.character.root;
      const hands = ['L', 'R'].map(s => root.getObjectByName('DEF-hand' + s));
      const toes = ['L', 'R'].map(s => root.getObjectByName('DEF-toe' + s));
      const last = new Map();
      const head = root.getObjectByName('DEF-head');
      const settled = new Vector3();
      let stamps = false, ended = 0, peak = -Infinity, lateChange = 0;
      const marks = [];
      for (let frame = 1; frame <= 420; frame++) {
        if (scene.update(dt, { pos: goal }) === 'kickoff') ended++;
        if (!scene.active) continue;
        if (frame === 120) {
          assert.ok(scene.bannerProgress > 0);
          assert.ok(scorer.character.material.userData.uSmile.value > 0.95);
          assert.equal(other.character.material.userData.uSmile.value, 0);
          assert.ok(scorer.vel.x * side < 0, 'runs back into the field');
        }
        if (scene.age < CELEB_RUN_END - 0.05) continue;
        marks.length = 0;
        scene.stamps(marks);
        stamps ||= marks.length === 2;
        for (const joint of [...hands, ...toes]) {
          const point = joint.getWorldPosition(new Vector3());
          assert.ok(point.y >= 0.049, 'hand or toe below the turf');
          root.worldToLocal(point);
          const prior = last.get(joint);
          if (prior) {
            const velocity = point.distanceTo(prior) / dt;
            assert.ok(velocity < (hands.includes(joint) ? 6 : 11),
              `${style} ${joint.name} jumped at ${scene.age.toFixed(2)} s (${velocity.toFixed(2)} m/s)`);
          }
          last.set(joint, point);
        }
        if (frame === 333) settled.copy(last.get(hands[0]));
        if (frame > 333) lateChange = Math.max(lateChange, settled.distanceTo(last.get(hands[0])));
        if (frame % 6 === 0) {
          assert.ok(cam.applyGoalCelebration(rig, scene));
          for (const hand of hands) {
            const screen = hand.getWorldPosition(new Vector3()).project(rig.camera);
            assert.ok(Math.abs(screen.x) < 0.97 && screen.y < 0.86, 'hands remain in the hero shot');
          }
          cam.restore(rig.camera);
        }
        if (scene.age > CELEB_RUN_END + 0.55) {
          peak = Math.max(peak, last.get(hands[1]).y - head.getWorldPosition(new Vector3()).y);
        }
      }
      assert.equal(stamps, style === 'knee_slide');
      assert.ok(peak > (style === 'knee_slide' ? -0.08 : 0.16), `${style} wrist height above head joint ${peak}`);
      assert.ok(lateChange > 0.12, 'the scorer keeps moving during the banner exit');
      assert.equal(ended, 1);
      assert.equal(scorer.controlLock, 0);
      assert.equal(scorer.character.material.userData.uSmile.value, 0);
    }
  }
});

test('a keeper retrieves the goal without throwing a new ball into the scene', async () => {
  const { field, bounds } = kampungMap;
  const colliders = goalColliders([], field);
  const player = new Player(await createCharacter(loader), colliders, bounds, kampungMap.start);
  const keeper = new Goalkeeper(await createGoalkeeperCharacter(loader), colliders, bounds, field, { side: -1 });
  const ball = new Ball(new Object3D(), colliders, bounds, field);
  ball.pos.set(-field.halfLength + 0.08, BALL_R, field.goalHalfWidth - 0.35);
  ball.vel.set(-6, 0, 0);
  const prev = new Vector3();
  for (let i = 0; i < CELEB_DURATION * 60; i++) {
    prev.copy(ball.pos);
    if (!keeper.holdingBall) ball.update(1 / 60);
    keeper.update(1 / 60, ball, player, null, prev, null, ball.goalSide === -1);
  }
  assert.equal(keeper.stats.goals, 1);
  assert.equal(keeper.state, 'hold');
  assert.equal(keeper.stats.throws, 0);
  assert.equal(ball.goalSide, -1);
});

test('a volley lands before celebration takes the rig, avoids the defender and can be skipped', () => {
  let writes = 0;
  const actor = {
    root: new Object3D(), snapFeet() {},
    update(dt, st) {
      writes++;
      assert.ok(Math.abs(st.yawRate) < 6.1, 'a full turn must not leak into the next clip');
    },
    material: { userData: { uSmile: { value: 0 } } },
  };
  const { field, bounds } = kampungMap;
  const player = new Player(actor, [], bounds, { x: -10, z: 0, yaw: 1.5 * Math.PI });
  const scene = new GoalCelebration(player, field, bounds);
  const defender = { pos: new Vector3(-5, 0, 3), vel: new Vector3() };
  scene.trigger(new Vector3(-21, 1, 0), false, { scorer: player, side: -1, defender });
  assert.ok(scene.slideDir.z < 0, 'pick the unoccupied lane');
  for (let i = 0; i < 30; i++) scene.update(1 / 60, null, true);
  assert.equal(writes, 0);
  assert.ok(scene.bannerProgress > 0);
  player.yaw -= Math.PI * 2;
  for (let i = 0; i < 60; i++) scene.update(1 / 60);
  assert.equal(writes, 60);
  assert.ok(Math.abs(player.yaw - scene.camYaw) < 1e-6);
  assert.equal(new ShotCamera().applyGoalCelebration(makeRigStub(2, player.pos), scene), false);
  assert.ok(scene.skip());
  assert.equal(scene.bannerProgress, -1);
  assert.equal(actor.material.userData.uSmile.value, 0);
  assert.equal(player.controlLock, 0);
  assert.equal(scene.update(10), null);
});
