import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { createCharacter, createOpponentCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Opponent } from '../src/game/opponent.js';
import { DuelSystem } from '../src/game/duel.js';
import { Ball } from '../src/game/ball.js';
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
