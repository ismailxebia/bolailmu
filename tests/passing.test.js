import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Ball } from '../src/game/ball.js';
import { createInput } from '../src/game/input.js';
import { entryTime } from '../src/game/passing.js';
import { PassingLab } from '../src/game/passingLab.js';
import { kampungMap } from '../src/maps/kampung.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = { async loadAsync(url) {
  return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
} };
const actors = await Promise.all(['player','partner','opponent'].map(async role =>
  new Player(await createCharacter(loader, role), [], kampungMap.bounds)));
const camera = new PerspectiveCamera();
const idle = { x: 0, y: 0, sprint: false, charging: false };
const ball = new Ball(new Object3D(), [], kampungMap.bounds, kampungMap.field);
const lab = new PassingLab(...actors, ball);
const right = { ...idle, x: 1 };
const [first, partner] = actors;
function waitFor(done, fps = 60, input = idle, seconds = 2.8) {
  for (let i = 0; i < fps * seconds; i++) {
    lab.step(1/fps, input, camera);
    assert.ok(actors.filter(a => a.hasBall).length <= 1);
    if (done()) return;
  }
  assert.fail('Timed out in ' + lab.drill + ' at ' + fps + ' fps, ' + lab.message);
}

for (const fps of [20, 30, 60]) {
  test('cursor follows real boot contact, then control and return at ' + fps + ' fps', () => {
    lab.reset(0);
    let kicks = 0;
    ball.onKick = () => kicks++;
    assert.ok(lab.request(camera, 'pass', idle, 0));
    assert.equal(lab.active, first);
    assert.equal(ball.speed, 0);
    waitFor(() => lab.flight, fps);
    assert.equal(kicks, 1);
    assert.equal(first.character.kickTime, first.character.KICK_HIT);
    assert.equal(lab.active, partner);
    assert.equal(lab.owner, null);
    assert.equal(ball.vel.y, 0);
    assert.ok(ball.speed > 10);
    assert.equal(lab.request(camera, 'pass', idle, 0), false, 'too early to buffer');
    waitFor(() => lab.flight?.remaining < .21, fps);
    assert.ok(lab.request(camera, 'pass', idle, 0));
    waitFor(() => lab.completed === 1, fps);
    assert.equal(lab.owner, partner);
    assert.ok(partner.character.getFootContact(lab.cushion.side).distanceTo(ball.pos) < ball.R + .11);
    assert.equal(ball.speed, 0);
    waitFor(() => lab.completed === 2, fps);
    assert.equal(kicks, 2);
    assert.equal(lab.owner, first);
    ball.onKick = null;
  });

  test('run, through ball and marked lane at ' + fps + ' fps', () => {
    for (const drill of [0, 1, 2]) {
      for (const kind of ['pass', 'through']) {
        lab.reset(drill);
        const startX = first.pos.x, partnerX = partner.pos.x;
        assert.ok(lab.request(camera, kind, idle, 0));
        const blocked = drill === 2 && kind === 'pass';
        assert.equal(lab.pending.risky, blocked);
        waitFor(() => lab.completed || lab.retry, fps);
        if (blocked) {
          assert.equal(lab.message, 'Dipotong lawan');
          assert.equal(lab.completed, 0);
          assert.equal(lab.owner, null);
          assert.equal(lab.flight, null);
          waitFor(() => lab.retry === 0, fps);
          assert.equal(lab.active, first);
          assert.equal(lab.owner, first);
        } else {
          assert.equal(lab.owner, partner);
          assert.equal(lab.completed, 1);
          if (kind === 'through' || drill === 1) assert.ok(partner.pos.x > partnerX + .9);
          if (drill === 1) assert.ok(first.pos.x > startX + .5);
        }
      }
    }
  });

  test('sprint into a pass without losing the queued kick at ' + fps + ' fps', () => {
    for (const delay of [.19, .36, .54]) {
      lab.reset(0);
      const sprint = { ...right, sprint:true };
      for (let i = 0; i < fps * delay; i++) lab.step(1/fps, sprint, camera);
      assert.ok(lab.request(camera, 'pass', sprint, .15));
      waitFor(() => lab.flight, fps, sprint, 1.1);
      assert.equal(lab.active, partner);
      assert.ok(ball.speed > 4);
    }
  });

  test('receiver opens up during braking for a full-power sprint through ball at ' + fps + ' fps', () => {
    lab.reset(0);
    const sprint = { ...right, sprint: true };
    for (let i = 0; i < .65 * fps; i++) lab.step(1/fps, { ...sprint, charging: true }, camera);
    assert.ok(lab.request(camera, 'through', sprint, 1));
    waitFor(() => lab.completed === 1, fps, sprint);
    assert.equal(lab.owner, partner);
    assert.equal(lab.message, 'Kontrol arah');
  });
}

test('a held pass travels faster and a shot never assigns the partner', () => {
  const speeds = [];
  for (const power of [0, 1]) {
    lab.reset(0);
    lab.request(camera, 'pass', idle, power);
    waitFor(() => lab.flight);
    speeds.push(ball.speed);
  }
  assert.ok(speeds[1] > speeds[0]);
  lab.reset(0);
  assert.ok(lab.request(camera, 'shot', right, 0));
  waitFor(() => first.struck);
  assert.ok(ball.vel.y > 0);
  assert.equal(lab.flight, null);
  assert.equal(lab.active, first);
});

test('late stick opens the touch, sprint puts the ball further ahead', () => {
  for (const sprint of [false, true]) {
    lab.reset(0);
    lab.request(camera, 'pass', idle, .3);
    waitFor(() => lab.flight?.remaining < .2);
    waitFor(() => lab.completed, 60, { ...right, sprint });
    assert.equal(lab.active, partner);
    assert.equal(lab.owner, partner);
    assert.ok(ball.vel.x > (sprint ? 4 : 2));
    assert.ok(Math.abs(ball.vel.z) < .001);
  }
});

test('manual aim and a rotating camera never retarget the pass in flight', () => {
  lab.reset(0);
  const aim = { ...idle, x: -1 };
  assert.equal(lab.preview(camera, 'pass', aim, .2).receiver, null);
  const rotated = new PerspectiveCamera();
  rotated.rotation.y = Math.PI;
  assert.equal(lab.preview(rotated, 'pass', aim, .2).receiver, partner);
  lab.request(camera, 'pass', aim, .1);
  waitFor(() => lab.flight);
  assert.equal(lab.active, first);
  assert.ok(ball.vel.x < 0);
  assert.ok(Math.abs(ball.vel.z) < .001);
  lab.reset();
  lab.request(camera, 'pass', idle, 0);
  waitFor(() => lab.flight);
  const original = ball.vel.clone().normalize();
  partner.place(1, -7, 0);
  for (let n = 0; n < 20; n++) lab.step(1/60, idle, rotated);
  assert.ok(original.dot(ball.vel.clone().normalize()) > .9999);
  assert.equal(lab.owner, null);
});

test('reset cancels a kick already planted, and clears a buffered return', () => {
  lab.reset(0);
  lab.request(camera, 'pass', idle, 0);
  waitFor(() => first.character.kicking);
  lab.reset(0);
  for (let n = 0; n < 40; n++) lab.step(1/60, idle, camera);
  assert.equal(ball.speed, 0);
  lab.request(camera, 'pass', idle, 0);
  waitFor(() => lab.flight?.remaining < .2);
  lab.request(camera, 'pass', idle, 0);
  assert.ok(lab.buffer);
  lab.reset(1);
  assert.equal(lab.buffer, null);
  assert.equal(lab.active, first);
  assert.equal(lab.flight, null);
});

test('swept reach catches a fast ball even if it starts and ends beyond the boot', () => {
  const a = {x:-1,z:0}, b = {x:1,z:0};
  assert.equal(entryTime(a,b,{x:0,z:0},.2).toFixed(2), '0.40');
  assert.equal(entryTime(a,b,{x:0,z:.21},.2), Infinity);
  assert.equal(entryTime(a,a,{x:0,z:0},.2), Infinity);
});

test('keyboard and multi-touch preserve action ownership and discard stale input', t => {
  const old = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => { if (old === undefined) delete globalThis.window; else globalThis.window = old; });
  const passBtn = new EventTarget(), throughBtn = new EventTarget();
  const passing = { passBtn, throughBtn, active: first };
  const input = createInput(new EventTarget(), { passing });
  const fire = (target, type, data) => target.dispatchEvent(Object.assign(new Event(type), data));
  fire(window, 'keydown', {key:'d'});
  fire(window, 'keydown', {key:'j'});
  fire(window, 'keyup', {key:'d'});
  fire(window, 'keyup', {key:'j'});
  assert.equal(input.poll().kickKind, 'pass');
  assert.equal(input.state.kickInput.x, 1);
  assert.ok(input.consume('kick'));
  fire(throughBtn, 'pointerdown', {pointerId:2});
  fire(passBtn, 'pointerdown', {pointerId:3});
  fire(passBtn, 'pointerup', {pointerId:3});
  assert.equal(input.poll().charging, true);
  fire(throughBtn, 'pointerup', {pointerId:2});
  fire(throughBtn, 'lostpointercapture', {pointerId:2});
  assert.equal(input.poll().kickKind, 'through');
  assert.ok(input.consume('kick'));
  fire(passBtn, 'pointerdown', {pointerId:4});
  fire(passBtn, 'pointercancel', {pointerId:4});
  assert.equal(input.poll().kick, false);
  fire(window, 'keydown', {key:'j'});
  passing.active = partner;
  fire(window, 'keyup', {key:'j'});
  assert.equal(input.poll().kick, false);
  fire(window, 'keydown', {key:'k'});
  fire(window, 'blur', {});
  fire(window, 'keyup', {key:'k'});
  assert.equal(input.poll().kick, false);
});
