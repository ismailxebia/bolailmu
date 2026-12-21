import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Object3D, PerspectiveCamera } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacter, createGoalkeeperCharacter } from '../src/game/character.js';
import { Player } from '../src/game/player.js';
import { Goalkeeper, throwDuration, throwHeight } from '../src/game/keeper.js';
import { Ball } from '../src/game/ball.js';
import { goalColliders } from '../src/game/colliders.js';
import { idle } from '../src/game/passing.js';
import { SmallMatch } from '../src/game/smallMatch.js';
import { kampungMap } from '../src/maps/kampung.js';

import { TeamSkills } from '../src/game/teamSkills.js';
import { GoalCelebration } from '../src/game/celebration.js';
import { Opponent } from '../src/game/opponent.js';
import { SharkShot } from '../src/game/sharkShot.js';
import { AnacondaShot } from '../src/game/anacondaShot.js';
import { FireTornado } from '../src/game/fireTornado.js';
import { WaterShield } from '../src/game/waterShield.js';
import { Defense } from '../src/game/defense.js';
import { teams, aimThrow } from '../src/game/squads.js';

globalThis.ProgressEvent ??= class extends Event {};
const loader = { async loadAsync(url) {
  return new GLTFLoader().parseAsync(await readFile(new URL(url), 'utf8'), '');
} };
const { field, bounds } = kampungMap;
const obstacles = goalColliders([], field);
const camera = new PerspectiveCamera();
async function setup(home) {
  const away = home === 'red' ? 'yellow' : 'red';
  const side = kit => Promise.all(kit.numbers.slice(0, 4).map(async (number, index) =>
    new Player(await createCharacter(loader, index ? kit.partner : kit.captain, number), obstacles, bounds)));
  const keepers = await Promise.all([-1, 1].map(async side =>
    new Goalkeeper(await createGoalkeeperCharacter(loader, side === -1 ? 'ally' : undefined), obstacles, bounds,
      field, { side, rng: () => .25 })));
  const ball = new Ball(new Object3D(), obstacles, bounds, field);
  const m = new SmallMatch(await side(teams[home]), await side(teams[away]), keepers, ball, home);
  const p = m.team[0], cpu = m.rivals[0], red = home === 'red';
  const npc = new Opponent(cpu.character, obstacles, bounds, field, null, cpu);
  const shield = new WaterShield(keepers[0], m, field);
  const fire = new FireTornado(red ? p : npc, ball, m, field, { side: red ? 1 : -1, energy: 1, rng: () => .4 });
  const shot = home === 'green' ? new AnacondaShot(p, ball, 1) : new SharkShot(red ? cpu : p, ball, 1, red ? -1 : 1);
  shot.player.ultimate = shot;
  const defense = new Defense(p, m, red ? fire : shot, teams[home].captain);
  const skills = new TeamSkills(m, npc, shot, fire, defense, shield);
  function frame(key, dt = 1 / 60, input = idle) {
    skills.begin(dt, dt, { consume: k => k === key, cancelCharge() {} }, true);
    skills.advance(dt, dt, input, camera);
  }
  return { m, p, cpu, ball, skills, frame };
}

for (const home of Object.keys(teams)) {
  test(home + ' captain charges while dribbling, keeps energy across a pass and launches the original shot', async () => {
    const { m, p, ball, skills, frame } = await setup(home);
    assert.deepEqual([...m.team, m.allyKeeper].map(a => a.role), ['ST','CM','FB','CB','GK']);
    assert.deepEqual([...m.team, m.allyKeeper].map(a => a.number), teams[home].numbers);
    assert.equal(new Set(m.actors.map(a => a.character.root)).size, 10);
    skills.home.energy = 0;
    skills.opponent.chargeCD = 100;
    for (const a of m.rivals) a.place(18,11);
    for (let i = 0; i < 240 && !skills.home.ready; i++) frame(null, 1 / 60, { ...idle, x: 1, sprint: true });
    assert.equal(skills.home.energy, 1);
    m.reset();
    assert.ok(m.request(camera, 'pass', idle, .12));
    for (let i = 0; i < 120 && m.completed === 0; i++) frame();
    assert.equal(m.active.role, 'CM');
    frame('ultimate');
    assert.equal(skills.home.energy, 1);
    assert.equal(skills.home.stage, 'idle');

    m.reset();
    p.place(6, 0, Math.PI / 2);
    p.hasBall = true;
    ball.pos.set(6.48, ball.R, 0);
    frame('ultimate');
    assert.equal(skills.home.stage, 'windup');
    for (let i = 0; i < 500 && skills.home.stage === 'windup'; i++) frame();
    assert.equal(skills.home.stage, 'flight');
    assert.equal(skills.home.energy, 0);
    assert.ok(ball.vel.x > 35);
    for (let i = 0; i < 180 && !m.retry && skills.striking; i++) frame();
    assert.ok(m.retry || !skills.striking);
    if (ball.goalSide) assert.ok(ball.goalEntry.ultimate);
    m.reset();
    assert.equal(skills.locked, false);
  });
}

test('Gempa knocks down multiple nearby rivals and dislodges a midfielder’s ball', async () => {
  const { m, skills, ball, frame } = await setup('green');
  m.clearPlay();
  m.started = true;
  const [, a, far, b] = m.rivals;
  a.place(2, 0, -Math.PI / 2);
  b.place(-1.5, 1);
  a.hasBall = true;
  ball.pos.set(1.53, ball.R, 0);
  for (let i = 0; i < 76; i++) frame(i ? null : 'trap');
  assert.ok(skills.defense.quakeAge > 0);
  assert.equal(a.reaction?.type, 'fall');
  assert.equal(b.reaction?.type, 'fall');
  assert.equal(far.reaction, null);
  assert.equal(a.hasBall, false);
  assert.ok(ball.vel.y > 0);
});

test('red CPU charges the actual carrier and offers a timed keeper counter during Fire Tornado', async () => {
  const { m, cpu, skills, ball, frame } = await setup('yellow');
  m.clearPlay();
  m.started = true;
  const target = m.active = m.team[1];
  target.place(0, 0, Math.PI / 2);
  target.hasBall = true;
  ball.pos.set(.4, ball.R, 0);
  cpu.place(2, 0, -Math.PI / 2);
  frame();
  assert.equal(skills.opponent.victim, target);
  assert.ok(skills.opponent.charge);
  for (let i = 0; i < 160 && !target.reaction; i++) frame();
  assert.ok(target.reaction?.fireOrigin);
  m.reset();
  m.clearPlay();
  m.started = true;
  cpu.place(-7, 0, -Math.PI / 2);
  cpu.hasBall = true;
  ball.pos.set(-7.47, ball.R, 0);
  for (let i = 0; i < 360 && !skills.fire.choosing; i++) frame();
  assert.equal(skills.fire.remaining, 3);
  frame('shield');
  assert.equal(skills.fire.decision, 'accepted');
  for (let i = 0; i < 180 && !skills.shield.blocks; i++) frame();
  assert.equal(skills.shield.blocks, 1);
  assert.deepEqual(m.score, [0, 0]);
});

test('ordinary Fire Tornado saves hold the live ball before a parry, a diving graze or a breakthrough', async () => {
  const { m, cpu, ball, skills, frame } = await setup('green');
  const { fire } = skills;
  const k = m.allyKeeper;
  for (const fps of [20, 60]) for (const outcome of ['parry', 'graze', 'breakthrough']) {
    m.reset();
    m.clearPlay();
    m.started = true;
    cpu.place(-7, 0, -Math.PI / 2);
    cpu.hasBall = true;
    ball.pos.set(-7.47, ball.R, 0);
    fire.energy = 1;
    const rolls = [outcome === 'graze' ? .15 : .5, .46, outcome === 'breakthrough' ? 0 : .99];
    fire.rng = () => rolls.shift() ?? .99;
    let contacts = 0;
    fire.onClash = kind => {
      assert.equal(kind, 'glove');
      contacts++;
    };
    const tick = key => frame(key, 1 / fps);
    for (let i = 0; i < fps * 5 && !fire.choosing; i++) tick();
    assert.ok(fire.choosing);
    tick('ordinary');
    for (let i = 0; i < fps && !fire.resisting; i++) tick();
    assert.equal(contacts, 1);
    assert.equal(fire.decision, 'ordinary');
    const contact = ball.pos.clone();
    const spin = fire.spin;
    let held = 0;
    while (fire.resisting && held < fps) {
      assert.equal(k.state, 'resist');
      assert.equal(ball.goalSide, 0);
      assert.equal(ball.speed, 0);
      assert.ok(contact.distanceTo(ball.pos) < .34);
      if (fire.clash.age >= .25) {
        assert.equal(k._rigState.mode, outcome === 'graze' ? 'dive' : 'brace');
        for (const side of [-1, 1]) assert.ok(k.character.getHandPos(side).distanceTo(ball.pos) < .24);
      }
      held++;
      tick();
    }
    assert.equal((held + 1) / fps, .4);
    assert.ok(fire.spin > spin + 1);
    assert.equal(contacts, 1);
    assert.equal(k.state, 'knockback');
    assert.equal(k.drivenBack, outcome === 'breakthrough');
    if (outcome !== 'breakthrough') assert.equal(fire.impactKind, outcome);
    assert.ok(ball.speed > 5);
  }
});

test('a diving Sharky Shot save retains its pose through resistance and keeps the incoming speed for a graze', async () => {
  const { m, skills, frame, ball } = await setup('yellow');
  const { shot } = skills;
  for (const lateral of [1, 1.8]) {
    m.reset();
    m.clearPlay();
    m.started = true;
    m.keeper.rng = () => .99;
    shot.stage = 'flight';
    ball.pos.set(10, ball.R, 0);
    shot.origin.copy(ball.pos);
    shot.dir.set(10, 0, lateral).normalize();
    ball.launch(shot.dir.x, shot.dir.z, shot.speed, 0);
    let held = 0;
    for (let i = 0; i < 80 && shot.stage === 'flight'; i++) {
      frame();
      if (!shot.resisting) continue;
      held++;
      assert.equal(m.keeper._rigState.mode, 'dive');
      assert.equal(ball.speed, 0);
    }
    assert.equal(held, 24);
    assert.equal(m.keeper.state, 'knockback');
    assert.equal(shot.clash.isFingertipGraze, lateral === 1.8);
    if (shot.clash.isFingertipGraze) assert.ok(Math.abs(ball.speed - shot.clash.speed * .62) < 1e-6);
    else assert.ok(ball.vel.x < 0);
  }
});

test('manual throws land at a free point while the quick roll selects a teammate', async () => {
  const { m, ball } = await setup('yellow');
  for (const fps of [20, 30, 60]) {
    m.reset();
    m.clearPlay();
    m.started = true;
    ball.pos.set(-16, ball.R, 0);
    ball.vel.x = -.8;
    const tick = () => m.step(1 / fps, idle, camera);
    for (let i = 0; i < 4 * fps && !m.directing; i++) tick();
    assert.equal(m.directing, true);
    const k = m.allyKeeper;
    const quick = m.aimKeeper(camera, idle, 0, true);
    assert.ok(quick.receiver);
    assert.equal(quick.style, 'roll');
    const aim = { x: 1, y: -.32 };
    const plan = m.aimKeeper(camera, aim, .63);
    assert.equal(plan.receiver, null);
    assert.ok(Math.abs(k.pos.distanceTo(plan.target) - 16.86) < 1e-5);
    assert.ok(throwHeight(.5, throwDuration(16.86), ball.pos.y, ball.R) > 4);
    m.team[0].place(plan.target.x + .6, plan.target.z + .6);
    assert.deepEqual(aimThrow(k, camera, aim, .63).target, plan.target);
    assert.ok(m.request(camera, 'throw', aim, .63));
    for (let i = 0; i < 4 * fps && k.holdingBall; i++) tick();
    assert.equal(k.throwStyle, 'overarm');
    assert.equal(k.outlet, null);
    assert.deepEqual(k.throwTarget, plan.target);
    for (let i = 0; i < 3 * fps; i++) {
      ball.update(1 / fps);
      if (ball.vel.y < 0 && ball.pos.y < ball.R + .06) break;
      if (ball.vel.y > 0 && i > fps) break;
    }
    assert.ok(Math.hypot(ball.pos.x - plan.target.x, ball.pos.z - plan.target.z) < .6);
  }
});

test('5v5 touchline crossings keep rolling through the cut, then restart with both hands at the crossing', async () => {
  const { m, ball, frame } = await setup('green');
  for (const fps of [20, 30, 60]) for (const side of [-1, 1]) {
    const tick = () => frame(null, 1 / fps);
    m.reset();
    m.clearPlay();
    m.started = true;
    m.lastTouch = -side;
    const sq = side > 0 ? m.team : m.rivals;
    sq[1].place(2, (field.halfWidth - 3) * side, side > 0 ? 0 : Math.PI);
    ball.pos.set(2, ball.R, side * (field.halfWidth - .06));
    ball.vel.set(.9, 0, side * 5);
    for (let i = 0; i < fps && !m.restart; i++) tick();
    const r = m.restart;
    assert.equal(r.kind, 'touch');
    assert.equal(r.side, side);
    assert.equal(r.taker, sq[1]);
    const z = ball.pos.z, playerZ = r.taker.pos.z;
    for (let i = 0; i < fps / 2; i++) tick();
    assert.ok((ball.pos.z - z) * side > 1);
    assert.ok((r.taker.pos.z - playerZ) * side > .25);
    assert.equal(m.owner, null);
    let maxFade = 0;
    for (let i = 0; i < fps * 2 && r.phase !== 'ready'; i++) {
      tick();
      maxFade = Math.max(maxFade, r.fade);
    }
    assert.equal(maxFade, 1);
    assert.equal(r.fade, 0);
    assert.equal(r.phase, 'ready');
    assert.ok(Math.abs(r.taker.pos.x - 2) < .1);
    assert.ok(r.taker.pos.z * side > field.halfWidth);
    assert.equal(m.directing, side > 0);
    for (const hand of ['L', 'R']) {
      const wrist = r.taker.character.root.getObjectByName('DEF-hand' + hand);
      const gap = wrist.getWorldPosition(ball.pos.clone()).distanceTo(ball.pos);
      assert.ok(gap > .09 && gap < .23, 'wrist distance ' + gap);
    }
    if (side > 0) assert.ok(m.request(camera, 'throw', {x: 0, y: -1}, .48));
    const root = r.taker.character.root;
    const local = point => root.worldToLocal(point.clone());
    const point = name => root.getObjectByName('DEF-' + name).getWorldPosition(ball.pos.clone());
    let loaded = false;
    for (let i = 0; i < fps * 2 && m.restart; i++) {
      tick();
      if (!m.restart) break;
      const center = local(ball.pos);
      if (r.motion > .14 && r.motion < .23) {
        assert.ok(center.z < -.16 && center.y > 1.66);
        assert.ok(local(point('forearmL')).x > .26 && local(point('forearmR')).x < -.26);
        loaded = true;
      }
      for (const suffix of ['L', 'R']) {
        const finger = point('f_middle01' + suffix);
        const thumb = point('thumb03' + suffix);
        assert.ok(Math.abs(finger.distanceTo(ball.pos) - ball.R) < .037);
        assert.ok(Math.abs(thumb.distanceTo(ball.pos) - ball.R) < .043);
      }
    }
    assert.ok(loaded && r.motion >= .37 && r.motion < .37 + 1 / fps);
    assert.ok(local(ball.pos).y > 1.76 && local(ball.pos).z > .15);
    assert.equal(m.restart, null);
    assert.equal(m.lastTouch, side);
    assert.ok(ball.vel.z * side < -1);
    // At the old forward-extension pose the fingers should trail the ball.
    for (let t = r.motion; t < .45 - 1e-8; t += 1 / fps) tick();
    for (const suffix of ['L', 'R']) {
      const tip = point('f_middle03' + suffix);
      assert.ok(local(tip).z > .25);
      assert.ok(ball.pos.distanceTo(tip) > ball.R + .12);
    }
    for (let i = 0; i < fps / 3; i++) tick();
    assert.ok(Math.abs(ball.pos.z) < field.halfWidth);
    assert.deepEqual(m.score, [0, 0]);
    assert.equal(m.retry, 0);
  }
});

test('both squads celebrate only their own goals and reset on kickoff or skip', async () => {
  const { m, p, ball, skills, frame } = await setup('green');
  const scene = skills.celebration = new GoalCelebration(p, field, bounds, obstacles);
  const smile = a => a.character.material.userData.uSmile.value;
  const handHeight = a => Math.max(...['L', 'R'].map(s =>
    a.character.root.getObjectByName('DEF-hand' + s).getWorldPosition(ball.pos.clone()).y));
  for (const side of [1, -1]) for (const ultimate of [false, true]) {
    m.reset();
    m.clearPlay();
    m.started = true;
    const team = side > 0 ? m.team : m.rivals;
    const keeper = side > 0 ? m.allyKeeper : m.keeper;
    const other = m.actors.filter(a => !team.includes(a) && a !== keeper);
    const scorer = ultimate ? team[0] : team[1];
    const mates = team.filter(a => a !== scorer);
    const yaw = side * Math.PI / 2;
    scorer.place(side * 5, 0, yaw);
    mates[0].place(side, -4, yaw);
    mates[1].place(-2 * side, 5, yaw);
    mates[2].place(-9 * side, 2, yaw);
    other.slice(0, 4).forEach((a, i) => a.place(side * (9 + 2*i), i % 2 ? -4 : 3, -yaw));
    m.lastKicker = scorer;
    ball.pos.set(side * (field.halfLength - .15), ball.R, 0);
    m.before.copy(ball.pos);
    ball.launch(side, 0, 18, 0);
    ball.update(.025);
    assert.equal(ball.goalSide, side);
    if (ultimate) {
      ball.goalEntry.ultimate = true;
      scene.trigger(ball.pos, true, { scorer, side, ball });
    }
    m.finishFrame();
    assert.equal(!!scorer.cheer, !ultimate);
    assert.equal(new Set(mates.map(a => a.cheer.variant)).size, 3);
    let staggered = false;
    for (let i = 0; i < 27; i++) {
      frame(null, 1/30);
      if (smile(mates[0]) > smile(mates[2]) + .15) staggered = true;
      assert.ok(other.every(a => !a.cheer && smile(a) === 0));
    }
    assert.ok(staggered);
    assert.ok([...team, keeper].every(a => smile(a) > .95));
    assert.ok(mates.some(a => handHeight(a) > 1.65));
    assert.ok(handHeight(keeper) > 1.65);
    if (ultimate) {
      assert.equal(scene.player, scorer);
      const runners = mates.filter(a => a.cheer.lane);
      assert.equal(runners.length, 2);
      const previous = runners.map(a => a.pos.clone());
      for (let i = 0; i < 120; i++) {
        frame(null, 1/30);
        runners.forEach((a, j) => {
          assert.ok(a.pos.distanceTo(previous[j]) < .22);
          previous[j].copy(a.pos);
        });
      }
      assert.ok(runners.every(a => a.pos.distanceTo(scorer.pos) < 3));
      assert.ok(runners[0].pos.distanceTo(runners[1].pos) > 1.6);
      if (side < 0) frame('ultimate');
    }
    for (let i = 0; i < 90 && m.retry; i++) frame(null, 1/30);
    assert.equal(m.retry, 0);
    assert.ok(m.actors.every(a => !a.cheer && smile(a) === 0));
    assert.equal(m.owner.attack, -side);
  }
});

test('crossing the end line wide awards a corner or goal kick and never a phantom goal', async () => {
  const { m, ball, frame } = await setup('yellow');
  for (const sign of [-1, 1]) for (const side of [-1, 1]) {
    m.reset();
    m.clearPlay();
    m.started = true;
    m.lastTouch = -side;
    ball.pos.set((field.halfLength - .1) * sign, ball.R, 7);
    ball.vel.set(12 * sign, 0, 0);
    for (let i = 0; i < 150 && m.restart?.phase !== 'ready'; i++) frame();
    assert.equal(m.restart.kind, sign === side ? 'corner' : 'goalKick');
    if (side > 0) assert.ok(m.request(camera, 'outlet', idle, .25));
    for (let i = 0; i < 120 && !m.flight; i++) frame();
    assert.equal(m.restart, null);
    assert.equal(m.flight?.actor.attack, side);
    assert.ok(ball.speed > 1);
    assert.deepEqual(m.score, [0, 0]);
  }
});

test('ordinary shots arrive at full pace with no keeper prompt for any team', async () => {
  for (const home of Object.keys(teams)) {
    const { m, ball, frame, skills } = await setup(home);
    m.clearPlay();
    m.started = true;
    m.lastTouch = -1;
    ball.pos.set(-13, 1, 0);
    ball.vel.set(-16, 1, 0);
    for (let i = 0; i < 36; i++) {
      frame();
      assert.ok(!skills.choice.choosing && !skills.fire.choosing);
      if (i === 11) assert.ok(ball.pos.x < -16);
    }
    assert.equal(skills.shield.casts, 0);
  }
});

test('only the incoming Sharky Shot pauses for a single three-second keeper decision', async () => {
  const { m, ball, frame, skills } = await setup('red');
  for (const key of [null, 'ordinary', 'shield']) {
    m.reset();
    m.clearPlay();
    m.started = true;
    m.lastTouch = -1;
    ball.pos.set(-13, ball.R, 0);
    ball.vel.set(-38, 0, 0);
    skills.shot.dir.set(-1, 0, 0);
    skills.shot.origin.set(-8, ball.R, 0);
    skills.shot.stage = 'flight';
    const start = ball.pos.clone(), velocity = ball.vel.clone();
    const q = ball.mesh.quaternion.clone(), t = m.allyKeeper.time;
    const n = key ? 25 : 180;
    for (let i = 0; i < n; i++) {
      frame();
      assert.ok(skills.choice.choosing);
      assert.ok(ball.pos.equals(start) && ball.vel.equals(velocity));
      assert.ok(m.allyKeeper.character.root.getObjectByName('DEF-handL').matrixWorld.elements.every(Number.isFinite));
    }
    assert.ok(m.allyKeeper.time > t + .36);
    assert.ok(q.angleTo(ball.mesh.quaternion) > .05);
    frame(key);
    assert.ok(!skills.choice.choosing);
    if (key === 'shield') {
      for (let i = 0; i < 125 && !skills.shield.blocks; i++) frame();
      assert.equal(skills.shield.blocks, 1);
    } else {
      assert.ok(ball.pos.x < start.x);
      for (let i = 0; i < 12; i++) {
        frame();
        assert.ok(!skills.choice.choosing);
      }
      assert.equal(skills.shield.casts, 0);
    }
  }
});

test('a fence bounce in the crossing frame cannot bring an out ball back into play', async () => {
  const { m, ball, frame } = await setup('yellow');
  m.clearPlay();
  m.started = true;
  m.lastTouch = -1;
  ball.bounds = { ...bounds, z1: field.halfWidth + .56, bounce: .85 };
  ball.pos.set(3, ball.R, field.halfWidth - .05);
  ball.vel.set(0, 0, 33);
  frame(null, .05);
  assert.ok(ball.vel.z < 0 && ball.pos.z < field.halfWidth);
  assert.equal(m.restart.kind, 'touch');
  assert.equal(m.restart.side, 1);
  assert.equal(m.restart.spot.z, field.halfWidth);
});

test('a CPU Sharky Shot also gives Tim Merah a stationary keeper decision', async () => {
  const { m, ball, cpu, skills, frame } = await setup('red');
  m.clearPlay();
  m.started = true;
  cpu.place(-7, 0, -Math.PI / 2);
  cpu.hasBall = true;
  ball.pos.set(-7.48, ball.R, 0);
  for (let i = 0; i < 450 && !skills.choice.choosing; i++) frame();
  assert.equal(skills.shot.stage, 'flight');
  assert.equal(skills.choice.remaining, 3);
  const pos = ball.pos.clone();
  for (let i = 0; i < 12; i++) frame();
  assert.ok(ball.pos.equals(pos));
  frame('shield');
  for (let i = 0; i < 140 && !skills.shield.blocks; i++) frame();
  assert.equal(skills.shield.blocks, 1);
  assert.equal(m.lastTouch, 1);
});
