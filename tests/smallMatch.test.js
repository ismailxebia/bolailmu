import { resolvePlayerBodies } from '../src/game/duel.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createGoalkeeperCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Goalkeeper } from '../src/game/keeper.js';
import { Ball } from '../src/game/ball.js';
import { goalColliders } from '../src/game/colliders.js';
import { createInput } from '../src/game/input.js';
import { idle } from '../src/game/passing.js';
import { SmallMatch, closeClaim } from '../src/game/smallMatch.js';
import { kampungMap } from '../src/maps/kampung.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = { async loadAsync(url) {
  return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
} };
const { field, bounds } = kampungMap;
const obstacles = goalColliders([], field);
const players = await Promise.all(['player','partner','opponent','rivalPartner'].map(async role =>
  new Player(await createCharacter(loader, role), obstacles, bounds)));
const keepers = await Promise.all([-1, 1].map(async side =>
  new Goalkeeper(await createGoalkeeperCharacter(loader, side === -1 ? 'ally' : undefined), obstacles, bounds, field,
    { side, rng: () => .5 })));
const camera = new PerspectiveCamera();
const ball = new Ball(new Object3D(), obstacles, bounds, field);
const match = new SmallMatch(players.slice(0, 2), players.slice(2), keepers, ball);
const [first, partner, red, wing] = players;
function tick(fps = 60, input = idle) {
  match.step(1/fps, input, camera);
  const claims = players.filter(a => a.hasBall).length + keepers.filter(k => k.holdingBall).length;
  assert.ok(claims <= 1);
  if (match.flight || match.retry) assert.equal(claims, 0);
  assert.ok(match.team.includes(match.active));
}

function until(condition, fps = 60, seconds = 2) {
  for (let i = 0; i < fps * seconds; i++) {
    tick(fps);
    if (condition()) return;
  }
  assert.fail('Timed out at ' + fps + ' fps, ' + match.message);
}

test('two stable teams start with four independent outfield rigs and two keepers', () => {
  match.reset();
  assert.equal(new Set(match.actors.map(a => a.character.root)).size, 6);
  assert.equal(match.owner, first);
  assert.equal(match.mate, partner);
  assert.equal(red.mate, wing);
  assert.equal(match.switchPlayer(), false);
  for (let i = 0; i < 60; i++) tick();
  assert.equal(match.started, false);
  assert.equal(ball.speed, 0);
  tick(60, { ...idle, x: 1 });
  assert.equal(partner.job, 'support');
  assert.deepEqual(match.rivals.map(a => a.job).sort(), ['cover', 'press']);
});

test('a support run keeps its side when both passing lanes are equally open', () => {
  for (const side of [1, -1]) {
    match.reset();
    red.place(12, 5);
    wing.place(12, -5);
    partner.place(-2, 0);
    partner.job = 'support';
    const scale = field.halfWidth / 12;
    partner.destination.set(first.pos.x + 4.6 * scale, 0, side * 4.3 * scale);
    match.decide();
    assert.equal(Math.sign(partner.destination.z), side);
  }
});

test('an equal loose claim is independent of iteration order and stays stable between boots', () => {
  match.reset();
  match.clearPlay();
  match.started = true;
  first.place(-.4, 0, Math.PI / 2);
  red.place(.4, 0, -Math.PI / 2);
  assert.equal(closeClaim(players, ball, .05), first);
  assert.equal(closeClaim([...players].reverse(), ball, .05), first);
  for (let i = 0; i < 10; i++) {
    tick();
    assert.equal(match.owner, first);
  }
});

for (const fps of [20, 30, 60]) {
  test('oper and terobos hand control over at boot contact at ' + fps + ' fps', () => {
    for (const kind of ['pass','through']) {
      match.reset();
      assert.ok(match.request(camera, kind, idle, .1));
      assert.equal(match.active, first);
      assert.equal(match.owner, first);
      until(() => match.flight, fps);
      assert.equal(first.character.kickTime, first.character.KICK_HIT);
      assert.equal(match.active, partner);
      assert.equal(match.owner, null);
      assert.equal(match.defending, false);
      until(() => match.completed === 1, fps);
      assert.equal(match.owner, partner);
      assert.equal(match.active, partner);
      assert.ok(match.request(camera, 'pass', idle, .1));
      until(() => match.flight?.receiver === first, fps);
      assert.equal(match.active, first);
    }
  });

  test('defenders can tackle, win a loose ball and counter at ' + fps + ' fps', () => {
    match.reset();
    const steals = red.tackle.stats.steals + wing.tackle.stats.steals;
    match.request(camera, 'through', idle, .2);
    until(() => match.owner === partner, fps);
    until(() => red.tackle.stats.steals + wing.tackle.stats.steals > steals, fps, 3);
    assert.equal(match.defending, true);
    assert.equal(match.buffer, null);
    until(() => match.rivals.includes(match.owner), fps, 4);
    assert.equal(match.request(camera, 'shot', idle, 1), false);
    until(() => match.flight?.actor.attack === -1 || match.pending?.kind === 'shot', fps, 5);
    assert.ok(match.team.includes(match.active));
  });

  test('both keepers secure a roller and distribute to their own side at ' + fps + ' fps', () => {
    for (const k of keepers) {
      match.reset();
      match.clearPlay();
      match.started = true;
      ball.pos.set(16 * k.side, ball.R, 0);
      ball.vel.x = k.side * .8;
      const throws = k.stats.throws;
      until(() => k.holdingBall, fps, 3);
      assert.equal(match.owner, k);
      assert.equal(match.switchPlayer(), false);
      assert.equal(match.request(camera, 'pass', idle, 1), false);
      assert.equal(match.challenge(match.active), false);
      until(() => k.stats.throws > throws, fps, 5);
      const receiver = match.flight?.receiver;
      assert.equal(receiver?.attack, -k.side);
      if (k.side < 0) assert.equal(match.active, receiver);
      assert.equal(match.owner, null);
      assert.ok(ball.vel.x * k.side < 0);
      until(() => match.owner === receiver, fps, 3);
    }
  });
}

test('keeper considers both blockers and changes a covered roll to a clearance', () => {
  match.reset();
  const k = keepers[0];
  first.place(-11, -4);
  partner.place(-11, 4);
  red.place(-12, -4);
  wing.place(0, 0);
  k._chooseThrow();
  assert.equal(k.outlet, partner);
  assert.equal(k.throwStyle, 'roll');
  wing.place(-14, 2.5);
  k._chooseThrow();
  assert.equal(k.outlet, null);
  assert.equal(k.throwStyle, 'overarm');
});

test('manual switch keeps its selection, standing reach and slide have independent recovery', () => {
  match.reset();
  match.kickoff(-1);
  assert.ok(match.switchPlayer());
  for (let i = 0; i < 12; i++) tick();
  assert.equal(match.active, partner);
  for (const slide of [false, true]) {
    match.kickoff(-1);
    first.place(slide ? -1.7 : -.66, 0, Math.PI / 2);
    assert.ok(match.challenge(first, slide));
    assert.equal(first.tackle.action.type, slide ? 'slide' : 'standing_tackle');
    assert.equal(match.challenge(first, slide), false);
    until(() => first.tackle.contact, 60, .6);
    assert.equal(red.hasBall, false);
    assert.ok(ball.speed > .5);
    assert.ok(first.defending);
    match.reset();
    assert.equal(first.defending, false);
    assert.equal(first.tackle.action, null);
    assert.equal(first.tackle.slideCD, 0);
  }
});

test('a real goal counts once, and the conceding team takes the restart', () => {
  for (const sign of [-1, 1]) {
    match.reset();
    match.clearPlay();
    match.started = true;
    keepers[sign > 0 ? 1 : 0].pos.z = 5;
    ball.pos.set(16 * sign, ball.R, 0);
    ball.launch(sign, 0, 23, 0);
    until(() => match.retry);
    assert.equal(ball.goalSide, sign);
    until(() => !match.retry);
    assert.deepEqual(match.score, sign > 0 ? [1,0] : [0,1]);
    assert.equal(match.owner.attack, -sign);
    assert.equal(ball.pos.x, 0);
    assert.equal(ball.goalSide, 0);
  }
});

test('a blocked pass cancels the intended return without granting remote possession', () => {
  match.reset();
  match.request(camera, 'pass', idle, .35);
  until(() => match.flight && match.flight.remaining < .22);
  assert.ok(match.request(camera, 'pass', idle, .1));
  const p = ball.predict(.05, first.destination.clone());
  red.place(p.x,p.z,0);
  until(() => !match.flight);
  assert.equal(match.buffer, null);
  assert.equal(match.pending, null);
  assert.equal(partner.hasBall, false);
  assert.equal(match.completed, 0);
});

test('charge, pressure and touch release stay bound to the input mode on press', t => {
  const old = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => { if (old === undefined) delete globalThis.window; else globalThis.window = old; });
  const passBtn = new EventTarget(), throughBtn = new EventTarget(), kickBtn = new EventTarget();
  const passing = { pairs: true, passBtn, throughBtn, active: first, defending: false };
  const input = createInput(new EventTarget(), { passing, kickBtn });
  const fire = (target, type, data) => target.dispatchEvent(Object.assign(new Event(type), data));
  fire(window,'keydown',{key:'j'});
  passing.defending = true;
  fire(window,'keyup',{key:'j'});
  assert.equal(input.poll().kick, false);
  assert.equal(input.state.challenge, false);
  fire(passBtn,'pointerdown',{pointerId:1});
  fire(passBtn,'pointerup',{pointerId:1});
  assert.equal(input.consume('challenge'),true);
  fire(throughBtn,'pointerdown',{pointerId:2});
  assert.equal(input.consume('switchPlayer'),true);
  fire(kickBtn,'pointerdown',{pointerId:3});
  assert.equal(input.consume('slide'), true);
  fire(passBtn,'pointerdown',{pointerId:4});
  fire(passBtn,'pointercancel',{pointerId:4});
  fire(passBtn,'pointerup',{pointerId:4});
  assert.equal(input.consume('challenge'),false);
  fire(window,'keydown',{key:'j'});
  passing.defending = false;
  fire(window,'keyup',{key:'j'});
  assert.equal(input.poll().kick, false);
  assert.equal(input.state.challenge, false);
});

test('square shoulder contact yields a short recoil and two separate running lanes', () => {
  for (const fps of [20, 30, 60]) {
    match.reset();
    match.clearPlay();
    first.place(-1.25, 0, Math.PI / 2);
    red.place(1.25, 0, -Math.PI / 2);
    ball.pos.z = 8;
    first.controlAllowed = red.controlAllowed = false;
    let lean = 0, gap = Infinity;
    for (let i = 0; i < fps * 1.5; i++) {
      const dt = 1 / fps;
      first.update(dt, { ...idle, x: 1 }, camera, ball);
      red.update(dt, { ...idle, x: -1 }, camera, ball);
      resolvePlayerBodies([first, red], null, null, dt);
      lean = Math.max(lean, Math.abs(red.contactPose.pitch) * red.contactPose.weight);
      gap = Math.min(gap, first.pos.distanceTo(red.pos));
      assert.ok(first.bump.length() <= 1.351);
      assert.ok(Math.abs(first.pos.z + red.pos.z) < .01);
    }
    assert.ok(lean > .05 && lean <= .12);
    assert.ok(gap > .50);
    assert.ok(first.pos.x > red.pos.x, 'face-off stayed locked at ' + fps);
    assert.equal(red.contactPose.weight, 0);
  }
});
