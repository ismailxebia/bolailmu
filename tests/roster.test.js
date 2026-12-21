import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NormalBlending, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { roster, rivalOf } from '../src/ui/roster.js';
import { createCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Ball } from '../src/game/ball.js';
import { goalColliders } from '../src/game/colliders.js';
import { CAST, SerpentPath } from '../src/game/serpentPath.js';
import { AnacondaShot, CONTACT_HOLD } from '../src/game/anacondaShot.js';
import { createAnacondaEffect } from '../src/game/anacondaEffect.js';
import { createAnacondaContact } from '../src/game/anacondaContact.js';
import { createBall } from '../src/world/pitch.js';
import { FireTornado, FIRE_SPEED, FIRE_HIT } from '../src/game/fireTornado.js';
import { parkMap } from '../src/maps/park.js';
import { kampungMap } from '../src/maps/kampung.js';
import { makamMap } from '../src/maps/makam.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = {
  async loadAsync(url) {
    return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
  },
};
const camera = new PerspectiveCamera();
const idle = { x: 0, y: 0, sprint: false, charging: false };
async function setup(map, id, x, z) {
  const colliders = goalColliders([], map.field);
  const ch = await createCharacter(loader, id);
  const player = new Player(ch, colliders, map.bounds, map.start);
  const ball = new Ball(new Object3D(), colliders, map.bounds, map.field);
  const yaw = Math.atan2(map.field.halfLength - x, -z);
  player.place(x, z, yaw);
  player.hasBall = true;
  ball.pos.set(x + 0.49 * Math.sin(yaw), ball.R, z + 0.49 * Math.cos(yaw));
  return { ch, player, ball };
}

test('the roster assigns a distinct CPU and all three local portraits exist', async () => {
  assert.deepEqual(Object.keys(roster), ['player', 'opponent', 'ujang']);
  for (const [id, card] of Object.entries(roster)) {
    assert.equal(rivalOf(id), id === 'opponent' ? 'player' : 'opponent');
    const jpg = await readFile(new URL(card.portrait));
    assert.equal(jpg.readUInt16BE(), 0xffd8);
  }
});

for (const [map, fps, wing] of [[kampungMap, 20, 0], [parkMap, 60, -1], [makamMap, 30, 1]]) {
  test('Anaconda launches from halfway and rejoins the aim line on ' + map.id + ' at ' + fps + ' fps', async () => {
    const z = wing * (map.field.halfWidth - 0.42);
    const { player, ch, ball } = await setup(map, 'ujang', 0, z);
    assert.ok(ch.root.getObjectByName('ujang-headband'));
    const shot = new AnacondaShot(player, ball, 1);
    player.ultimate = shot;
    player.pos.x = -0.2;
    assert.equal(shot.request(true), false);
    player.pos.x = 0;
    let launches = 0, portrait = false, min = 0, max = 0, hiss = 0, held = 0;
    const cues = [];
    shot.onSummon = () => cues.push('earth');
    shot.onFracture = () => cues.push('fracture');
    shot.onTear = () => cues.push('growl');
    shot.onHiss = () => { assert.equal(shot.cutIn,-1); hiss++; };
    shot.onCompress = duration => {
      assert.equal(duration, CONTACT_HOLD);
      assert.equal(ch.kickTime, ch.KICK_HIT);
      assert.equal(ball.speed, 0);
      cues.push('contact');
    };
    shot.onLaunch = () => {
      assert.ok(held >= CONTACT_HOLD - 1e-6 && held < CONTACT_HOLD + 1 / fps + 1e-6);
      assert.equal(player.strikeSide, -1);
      assert.equal(ch.kickTime, ch.KICK_HIT);
      assert.ok(ch.getFootContact(-1).distanceTo(ball.pos) < ball.R + .05, 'right instep at launch');
      assert.equal(ball.pos.distanceTo(shot.origin), 0);
      assert.ok(Math.abs(ball.speed - 41) < 1e-6);
      launches++;
    };
    assert.ok(shot.request(true));
    const scene = new Scene();
    const draw = createAnacondaEffect(scene, { uNoise: { value: null } }, { tier: fps < 30 ? 'low' : 'high' });
    const snake = scene.getObjectByName('anaconda');
    const mark = scene.getObjectByName('anaconda-fracture');
    const head = scene.getObjectByName('anaconda-head');
    const at = name => ch.root.worldToLocal(ch.root.getObjectByName('DEF-'+name).getWorldPosition(new Vector3()));
    let sealFrames=0, risingFrames=0, loadedFrames=0, driveFrames=0, followHeight=0;
    let fracture, lastMeter = false, sampled = 0;
    let approachRate = 0;
    const offset = new Vector3();
    for (let i = 0; i < fps * (9.7 + CAST.seal + CONTACT_HOLD); i++) {
      const dt = shot.stepTime(1 / fps);
      if (shot.casting && shot.age >= .3) {
        assert.ok(Math.abs(shot.worldRate - .18) < 1e-6, 'surroundings move throughout the cast');
      }
      if (shot.contactTime !== null) {
        assert.equal(dt, 0);
        assert.ok(shot.worldRate > 0, 'the environment keeps moving');
        assert.ok(ball.pos.equals(shot.origin) && ball.speed === 0 && shot.travel === 0);
        assert.ok(ch.getFootContact(-1).distanceTo(ball.pos) < ball.R + .05);
        held += 1 / fps;
      }
      const beforeKick = ch.kickTime;
      const recovering = shot.stage === 'flight' && beforeKick >= ch.KICK_HIT && beforeKick < .45;
      if (dt > 0) {
        player.update(dt, idle, camera, ball);
        if (recovering) assert.ok(Math.abs(ch.kickTime - beforeKick - 1 / fps) < 1e-6,
          'the boot recovers at normal speed during slow flight');
        if (player.struck) {
          const elbow = at('forearmL');
          const wrist = at('handL');
          assert.ok(wrist.x < elbow.x - .15 && wrist.y > elbow.y + .04,
            'guide arm has folded in toward the chest by contact');
        }
        if (player.ballRadius) ball.pushFrom(player.pos.x, player.pos.z, player.vel.x, player.vel.z, player.ballRadius);
        if (!player.struck) {
          const speed = ball.speed;
          shot.steer(dt);
          assert.ok(Math.abs(ball.speed - speed) < 1e-6, 'steering conserves speed');
          ball.update(dt);
        }
      }
      shot.update(1 / fps, dt);
      draw(shot, 720);
      if (shot.stage==='windup') {
        const t=shot.castTime, height=at('footR').y;
        if(t>-.22 && t<1.77) {
          const gaze = ch.root.getObjectByName('head-frame').getWorldDirection(new Vector3())
            .applyQuaternion(ch.root.quaternion.clone().invert());
          assert.ok(Math.abs(gaze.x) < .015 && gaze.y < -.59 && gaze.z > .68, 'bow straight down over the sign');
          assert.ok(height<.112 && at('toeL').y<.035, 'both boots planted for the sign');
          const index=at('f_index03L'), thumb=at('thumb03L');
          assert.ok(index.distanceTo(at('f_index03R'))<.052 && thumb.distanceTo(at('thumb03R'))<.077);
          assert.ok(index.y>thumb.y+.085 && thumb.z>.28,'fingers above thumbs, clear of chest');
          sealFrames++;
        }
        if (t>CAST.lift && t<CAST.ready && height>.19 && height<.49) risingFrames++;
        if (t > CAST.ready && t < CAST.load) {
          const hip = at('hips');
          const trunk = at('neck').sub(hip);
          assert.ok(height > hip.y + .19 && at('footR').z < hip.z - .4, 'heel high and behind the hip');
          assert.ok(Math.atan2(trunk.z, trunk.y) > .55 && at('toeL').y < .035, 'lean over the planted left boot');
          assert.ok(at('handR').distanceTo(at('footR')) > .32, 'back arm clears the heel');
          const shoulder = at('upper_armL'), elbow = at('forearmL'), wrist = at('handL');
          assert.ok(elbow.y < shoulder.y && wrist.y < shoulder.y && wrist.y > shoulder.y - .09,
            'guide arm rests slightly below shoulder height at full load');
          assert.ok(wrist.z > elbow.z + .21 && wrist.x < elbow.x && elbow.x > shoulder.x,
            'elbow leads outside and the forearm bends forward');
          loadedFrames++;
        }
        if (ch.kickTime > .205) driveFrames++;
      }
      if (shot.cutIn >= 0) {
        portrait = true;
        assert.ok(mark.visible);
        fracture = mark.position.clone();
      }
      if (mark.visible && fracture) assert.ok(mark.position.equals(fracture), 'fracture stays at cast');
      if (shot.stage !== 'flight' || ball.goalSide) continue;
      assert.equal(shot.worldRate, shot.rate, 'the scene rejoins the flight clock on release');
      if (shot.travel > 5) {
        assert.ok(shot.rate >= approachRate, 'no cinematic braking before contact');
        approachRate = shot.rate;
      }
      if (ch.kickTime > ch.KICK_HIT && ch.kickTime < .41) followHeight = Math.max(followHeight, at('footR').y);
      offset.subVectors(ball.pos, shot.origin);
      const lateral = offset.z * shot.dir.x - offset.x * shot.dir.z;
      if (shot.travel < 1.72) assert.ok(Math.abs(lateral) < 0.001, 'straight through boot clearance');
      min = Math.min(min, lateral);
      max = Math.max(max, lateral);
      if (shot.travel > 1.72) {
        const nose = new Vector3(0,0.028,0.617);
        head.localToWorld(nose);
        const gap = nose.distanceTo(ball.pos) - ball.R;
        assert.ok(gap >= -0.01 && gap < 0.065, 'snout clearance in metres ' + gap);
        sampled++;
      }
      if (ball.pos.distanceTo(shot.target) < 2) {
        lastMeter = true;
        assert.ok(shot.rate > .85, 'the last few metres stay fast');
        assert.ok(Math.abs(lateral) < 0.045, 'back on target near goal, offset ' + lateral);
      }
      assert.ok(snake.visible);
      assert.equal(snake.position.x, ball.pos.x);
      snake.traverse(node => {
        if (node.isMesh && node.geometry.getAttribute('position').count > 650) {
          assert.ok(node.geometry.getAttribute('position').array.every(Number.isFinite));
        }
      });
    }
    assert.ok(sealFrames>fps && risingFrames>fps*.21,'sustained seal, gradual lift');
    assert.ok(loadedFrames > fps * .7 && driveFrames >= fps * .13, 'visible preload and forward swing');
    assert.ok(followHeight > .60, 'right boot follows through after contact');
    assert.ok(portrait && launches === 1 && hiss === 1);
    assert.deepEqual(cues, ['earth', 'fracture', 'growl', 'contact']);
    assert.ok(sampled > 4 && lastMeter);
    assert.equal(mark.visible,false);
    assert.ok(min < -0.45 && max > 0.45);
    assert.equal(ball.goalSide, 1);
    assert.equal(shot.energy, 0);
    assert.equal(shot.stage, 'idle');
    assert.equal(snake.visible, false);
  });
}

test('Anaconda compression follows the shot axis after a roll and clears on interruption', async () => {
  const { player } = await setup(kampungMap, 'ujang', 0, 0);
  const mesh = createBall();
  const ball = new Ball(mesh, [], kampungMap.bounds, kampungMap.field);
  const shot = new AnacondaShot(player, ball, 1);
  const scene = new Scene(), draw = createAnacondaContact(scene, true);
  const { position, normal } = mesh.geometry.attributes;
  const rest = position.array.slice(), normals = normal.array.slice();
  const v = new Vector3();
  let launches = 0;
  shot.onLaunch = () => launches++;
  mesh.rotation.set(1.2, -.7, 2.5);
  shot.dir.set(.8, 0, .6);
  shot.cinematic = true;
  shot.stage = 'windup';
  shot.strike();
  shot.update(CONTACT_HOLD / 2, 0);
  draw(shot);
  let middle = 0, edges = 0, nose = 0, top = 0;
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyQuaternion(mesh.quaternion).divideScalar(ball.R);
    const axial = v.dot(shot.dir);
    const radial = Math.hypot(v.y - .035, v.x * shot.dir.z - v.z * shot.dir.x);
    if (radial < .22) middle = Math.min(middle, axial);
    if (radial > .32 && radial < .57) edges = Math.min(edges, axial);
    nose = Math.max(nose, axial);
    top = Math.max(top, v.y);
  }
  assert.ok(middle > edges + .012 && middle < edges + .08, 'only a shallow instep pocket');
  assert.ok(nose - edges > 1.72 && nose - edges < 1.9 && top < 1.09, 'retain the round leading face');
  shot.cancel();
  draw(shot);
  assert.equal(shot.worldRate, 1, 'cancelling the seal restores match time');
  assert.deepEqual(position.array, rest);
  assert.deepEqual(normal.array, normals);
  assert.equal(scene.getObjectByName('anaconda-contact').visible, false);
  assert.equal(launches, 0);
  shot.strike();
  assert.equal(launches, 1, 'non-cinematic shots bypass compression');
  assert.ok(Math.abs(ball.speed - 41) < 1e-6);
});

test('Anaconda rises at full scale and leads the coil out of the opening head first', () => {
  const scene = new Scene();
  const draw = createAnacondaEffect(scene, { uNoise: { value: null } }, { tier: 'high' });
  const skin = scene.getObjectByName('anaconda-skin');
  const head = scene.getObjectByName('anaconda-head');
  const { position, uv } = skin.geometry.attributes;
  const shot = {
    stage: 'windup', cinematic: true, windTime: 0, flightTime: 0, pressure: 0,
    ball: { R: .13 }, position: new Vector3(0,.13,0), dir: new Vector3(0,0,1),
    origin: new Vector3(), castOrigin: new Vector3(),
  };
  // Measure actual centres between opposite vertices in world space.
  const stride = uv.array.findIndex((v,i) => i%2 === 0 && i > 0 && v === 0) / 2;
  function centre(i) {
    const a = new Vector3().fromBufferAttribute(position,i);
    const b = new Vector3().fromBufferAttribute(position,i+(stride-1)/2);
    return skin.localToWorld(a.lerp(b,.5));
  }
  const middle = uv.array.findIndex((v,i) => i%2 === 1 && v === .5) >> 1;
  draw(shot,720);
  const scale = head.scale.clone();
  for (let i=0; i<position.count; i++) assert.ok(position.getY(i) < .002, 'starts buried');
  shot.windTime = .62;
  draw(shot,720);
  assert.ok(head.position.y > 0 && centre(middle).y < 0);
  assert.ok(head.scale.equals(scale));
  const jaw = scene.getObjectByName('anaconda-jaw');
  const tongue = scene.getObjectByName('anaconda-tongue');
  const eye = scene.getObjectByName('anaconda-eye').material.uniforms;
  const turf = scene.getObjectByName('anaconda-turf').geometry;
  assert.ok(turf.attributes.position.array.every(Number.isFinite));
  assert.ok(eye.uOpen.value<.05);
  const tail = position.count-stride;
  const nape = uv.array.findIndex((v,i) => i%2 === 1 && v === 0) >> 1;
  const entry = centre(nape);
  let angle=0, last=0;
  for (let frame=0; frame<=72; frame++) {
    shot.windTime = .62+(CAST.lap-.62)*frame/72;
    draw(shot,720);
    const p=centre(nape), yaw=Math.atan2(p.x,p.z+.9);
    if (frame) angle+=Math.atan2(Math.sin(yaw-last),Math.cos(yaw-last));
    last=yaw;
    assert.ok(jaw.rotation.x<.1, 'jaw relaxed during the lap');
    if (frame===24) assert.ok(centre(middle).y<0, 'middle still underground');
    if (frame===40) assert.ok(centre(middle).y>0 && centre(tail).y<0, 'belly before tail');
    if (frame===72) {
      assert.ok(centre(tail).y>0);
      assert.ok(Math.hypot(p.x-entry.x,p.z-entry.z)<.25,'returns to the breach');
    }
  }
  assert.ok(Math.abs(angle)>6,'full circuit around the player');
  const fixed = centre(middle);
  assert.ok(fixed.y > 0);
  shot.windTime = CAST.portrait+.46;
  draw(shot,720);
  assert.ok(eye.uOpen.value>.15 && eye.uOpen.value<.92);
  for (let i=1; i<=20; i++) {
    shot.windTime = CAST.inspect+(CAST.gape-CAST.inspect)*i/20;
    draw(shot,720);
    assert.equal(eye.uOpen.value,1);
    if(jaw.rotation.x>.09) {
      assert.ok(tongue.visible);
      const base=tongue.children[0].geometry.attributes.position;
      const root=new Vector3().fromBufferAttribute(base,0).lerp(new Vector3().fromBufferAttribute(base,4),.5);
      const floor=new Vector3(0,.004,.191).sub(jaw.position).applyQuaternion(jaw.quaternion).add(jaw.position);
      assert.ok(root.distanceTo(floor)<.001, 'tongue moves with lower jaw');
    }
  }
  assert.ok(jaw.rotation.x>.65, 'mouth opens during close-up');
  shot.windTime = CAST.strike;
  draw(shot,720);
  assert.ok(fixed.distanceTo(centre(middle)) < .001, 'coil holds while the head loads');
  const before = head.getWorldPosition(new Vector3());
  shot.stage = 'flight';
  for (let i=0; i<=6; i++) {
    shot.position.z = i*.25;
    shot.flightTime = i/24;
    draw(shot,720);
    let nearest = Infinity;
    // The thinner tail sits lower. Measure across the pitch.
    for (let j=0; j<position.count; j+=stride) {
      const p = centre(j);
      nearest = Math.min(nearest, Math.hypot(fixed.x - p.x, fixed.z - p.z));
    }
    assert.ok(nearest < .08, 'body follows the opening instead of sweeping, gap ' + nearest);
  }
  assert.ok(jaw.rotation.x<.1 && !tongue.visible, 'tongue retracts and jaw closes on launch');
  assert.ok(head.getWorldPosition(new Vector3()).z > before.z + 2);
  const track = scene.getObjectByName('anaconda-furrow');
  const wake = scene.getObjectByName('anaconda-trail-dust');
  const stamps=[];
  shot.position.set(.36,.13,3.1);
  shot.flightTime+=.05;
  draw(shot,720,stamps);
  assert.ok(track.visible && stamps.length===1 && stamps[0].span>1, 'swept path presses turf between frames');
  const count=track.geometry.drawRange.count;
  const pos=track.geometry.attributes.position;
  assert.ok(wake.visible && wake.geometry.attributes.position === pos, 'dust emits on the actual furrow');
  const normals = wake.geometry.attributes.outward;
  const end = wake.geometry.drawRange.count - 1;
  assert.ok(Math.abs(normals.getX(end) + normals.getX(end - 1)) < 1e-6);
  assert.ok(Math.abs(normals.getY(end) + normals.getY(end - 1)) < 1e-6);
  assert.ok(Math.hypot(normals.getX(end), normals.getY(end)) > .99, 'opposite banks push dust apart');
  const first=new Vector3().fromBufferAttribute(pos,0);
  stamps.length=0;
  shot.flightTime+=.3;
  draw(shot,720,stamps);
  assert.equal(stamps.length,0, 'no further emission during hold');
  assert.equal(track.geometry.drawRange.count,count);
  assert.ok(first.equals(new Vector3().fromBufferAttribute(pos,0)),'track stays anchored');
  shot.flightTime+=.7;
  draw(shot,720,stamps);
  assert.ok(track.visible && !wake.visible, 'air clears before the groove heals');
  shot.stage='idle';
  draw(shot,720);
  assert.equal(track.visible,false);
  assert.ok(head.scale.equals(scale));
});

test('close-range Anaconda shots clear the boot without lingering in slow motion', () => {
  const ball = { goal: kampungMap.field, speed: 38 };
  const shot = new AnacondaShot({}, ball);
  shot.cinematic = true;
  shot.stage = 'flight';
  shot.origin.copy(shot.target).add(new Vector3(-6, 0, 0));
  shot.age = .26;
  shot.travel = 3.6;
  assert.ok(shot.rate * ball.speed > 18);
  shot.clash = { age: .12, releasedAt: null, through: true };
  assert.equal(shot.rate, 1, 'resistance still uses the contest clock');
  shot.clash.releasedAt = .12;
  assert.ok(shot.rate >= .4);
  shot.cinematic = false;
  assert.equal(shot.rate, 1);
});

test('glove and goal throw dirt independently and clear on reset', () => {
  const scene = new Scene();
  const draw = createAnacondaEffect(scene, { uNoise: { value: null } }, { tier: 'low' });
  const glove = scene.getObjectByName('anaconda-impact-glove');
  const ground = scene.getObjectByName('anaconda-impact-ground');
  const snake = scene.getObjectByName('anaconda');
  const contact = scene.getObjectByName('anaconda-contact');
  const shot = {
    stage: 'flight', cinematic: true, windTime: CAST.strike, flightTime: 1, pressure: .3,
    ball: { R:.13 }, position: new Vector3(0,.13,14), dir: new Vector3(0,0,1),
    origin: new Vector3(), clash: { point: new Vector3(0,.18,14) },
  };
  const stamps = [];
  draw(shot,720,stamps);
  assert.ok(glove.visible && !ground.visible);
  const scuff = glove.getObjectByName('impact-scrape');
  const dust = glove.getObjectByName('impact-dust');
  assert.equal(scuff.material.blending, NormalBlending);
  assert.ok(dust.isPoints && dust.visible);
  assert.ok(stamps.some(s => s.span > 1 && s.dz === 1), 'bend grass along the incoming lane');
  assert.equal(scene.getObjectByName('anaconda-shadow').material.blending, NormalBlending);
  shot.flightTime += .24;
  draw(shot,720);
  assert.ok(Math.abs(dust.material.uniforms.uAge.value - .24) < .001);
  const matrices = glove.getObjectByName('impact-clods').instanceMatrix.array;
  assert.ok(matrices.some((v,i) => i%16 === 13 && v > .6), 'clods lift off the grass');
  shot.stage = 'outro';
  shot.age = 0;
  draw(shot,720);
  assert.ok(!ground.visible, 'no second hit if held');
  shot.clash.through = true;
  shot.clash.releasePoint = new Vector3(0,.22,14.2);
  shot.releaseAge = .08;
  shot.position.z = 17;
  shot.ball.pos = shot.position;
  shot.ball.goalEntry = { vel: new Vector3(3, 0, 4) };
  stamps.length = 0;
  draw(shot,720,stamps);
  assert.ok(stamps.some(s => Math.abs(s.dx-.6) < 1e-6 && Math.abs(s.dz-.8) < 1e-6),
    'the second mark uses the deflected trajectory');
  assert.equal(snake.position.z,14.2, 'the head stays at the last glove position');
  assert.ok(contact.visible && contact.position.equals(shot.ball.pos), 'energy follows the ball into the net');
  assert.ok(glove.visible && ground.visible);
  assert.equal(glove.position.z,14);
  assert.equal(ground.position.z,17);
  shot.age = shot.releaseAge = .7;
  draw(shot,720);
  assert.ok(!snake.visible && !contact.visible, 'both the head and the wake dissipate');
  shot.age = 1;
  draw(shot,720);
  assert.ok(!glove.visible && !ground.visible, 'both scuffs heal without needing a reset');
  shot.stage = 'idle';
  shot.clash = null;
  draw(shot,720);
  assert.ok(!glove.visible && !ground.visible);
});

test('human Merah uses the right boot toward +X without an enemy shield prompt or a second slowdown', async () => {
  const map = kampungMap;
  const { player, ball } = await setup(map, 'opponent', 7, -4);
  const fire = new FireTornado(player, ball, { playState: 'live' }, map.field, {
    side: 1, energy: 1, rng: () => 0.5,
  });
  assert.ok(fire.request(true));
  assert.equal(fire.request(true), false);
  let portrait = false;
  for (let i = 0; i < 60 && fire.stage === 'windup'; i++) {
    fire.castStep(1 / 24);
    if (fire.cutIn >= 0) portrait = true;
    if (fire.stage === 'windup') assert.equal(ball.speed, 0);
  }
  assert.ok(portrait);
  assert.equal(fire.animTime, FIRE_HIT);
  assert.equal(fire.stage, 'flight');
  assert.ok(ball.vel.x > 0);
  assert.ok(Math.abs(ball.speed - FIRE_SPEED) < 1e-6 && FIRE_SPEED === 38);
  assert.equal(fire.energy, 0);
  let rate = 0;
  for (let i = 0; i < 60; i++) {
    fire.flightTime = i / 60;
    assert.equal(fire.choosing, false);
    assert.ok(fire.rate >= rate);
    rate = fire.rate;
  }
  assert.equal(rate, 1);
});

test('serpent turns on the precise ball track in shot space and holds that path during a save', () => {
  const route = new SerpentPath();
  const p = new Vector3();
  route.reset(new Vector3(0,0,5),new Vector3(1,0,0));
  for (const x of [1,3,7,13,15]) route.advance(new Vector3(x,.13,5));
  route.advance(new Vector3(15,.13,7));
  route.advance(new Vector3(18,.13,7));
  // The buffer has wrapped. A point 4 metres back should be on the bend.
  assert.ok(route.sample(4,p).distanceTo(new Vector3(1,0,-3)) < .01);
  for (let i=0; i<60; i++) route.advance(new Vector3(18,.16,7));
  assert.ok(route.sample(6,p).distanceTo(new Vector3(2,0,-4)) < .01);
  route.reset(new Vector3(8,.13,2),new Vector3(0,0,1));
  assert.ok(route.sample(6,p).equals(new Vector3(0,0,-6)));
});
