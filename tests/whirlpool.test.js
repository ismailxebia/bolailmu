import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Vector3, Vector4 } from 'three';
import { Ambience } from '../src/audio/ambience.js';
import { poolRadiusAt, POOL_TIME, STOMP_HIT } from '../src/game/defense.js';
import { createWhirlpool } from '../src/game/whirlpool.js';

test('Pusaran switches from gathering to spray to drainage without moving its footprint', () => {
  for (const tier of ['low', 'high']) {
    const scene = new Scene();
    const flood = new Vector4();
    const draw = createWhirlpool(scene, { uFlood: { value: flood } }, {}, { tier });
    const group = scene.getObjectByName('pusaran');
    const sheet = group.getObjectByName('sheet');
    const spray = group.getObjectByName('spray');
    const { aLaunch } = spray.geometry.attributes;
    const d = {
      casting: true, castTime: 0.55, poolAge: -1, pace: 1,
      center: new Vector3(3, 0, -2), boot: new Vector3(3, 0.55, -2),
      duel: { opponent: { pos: new Vector3() } },
      get radius() { return poolRadiusAt(this.poolAge); },
    };
    draw(d, 800);
    assert.equal(sheet.count, 2);
    assert.ok(spray.geometry.drawRange.count < aLaunch.count);

    d.poolAge = 0.23;
    draw(d, 800);
    assert.ok(sheet.count > 2);
    assert.equal(spray.geometry.drawRange.count, aLaunch.count);
    assert.equal(flood.z, d.radius);
    const origins = new Set();
    for (let i = 0; i < aLaunch.count; i++) {
      origins.add(aLaunch.getX(i));
      assert.ok(Math.abs(aLaunch.getZ(i) - poolRadiusAt(aLaunch.getY(i))) < 1e-6);
    }
    assert.ok(origins.has(-1), 'boot spray');
    assert.equal(origins.size, sheet.count + 1, 'each crest emits droplets');

    d.casting = false;
    d.poolAge = 2;
    draw(d, 800);
    assert.deepEqual(group.children.filter(c => c.visible).map(c => c.name), ['pool']);
    assert.equal(flood.w, 0);
    d.poolAge = POOL_TIME - 0.6;
    draw(d, 800);
    assert.ok(flood.w > 0 && flood.w < 1);
    assert.deepEqual([flood.x, flood.y, flood.z], [3, -2, d.radius]);

    d.poolAge = -1;
    draw(d, 800);
    assert.ok(!group.visible);
    assert.equal(flood.z, 0, 'stop wetting the grass when the trap expires');
  }
});

test('cast audio respects mute, decode latency, interruption and reset', async () => {
  const audio = new Ambience();
  const starts = [];
  const stops = [];
  const gain = {
    setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {},
  };
  audio.ctx = {
    currentTime: 2,
    createGain: () => ({ gain, connect() {} }),
    createBufferSource: () => ({
      connect: node => node,
      start: (time, offset) => starts.push({ time, offset }),
      stop: time => stops.push(time),
    }),
  };
  audio.castReady = Promise.resolve({});
  await audio.castSkill(STOMP_HIT);
  assert.equal(starts.length, 0);

  audio.on = true;
  const interrupted = audio.castSkill(STOMP_HIT);
  audio.stopCast();
  await interrupted;
  assert.equal(starts.length, 0);

  const play = audio.castSkill(STOMP_HIT);
  audio.ctx.currentTime += 0.08;
  await play;
  assert.equal(starts.length, 1);
  const { time, offset } = starts[0];
  assert.ok(Math.abs(time + 1.87 - offset - (2 + STOMP_HIT)) < 1e-6);
  audio.stopCast();
  assert.equal(stops.length, 1);
  const late = audio.castSkill(STOMP_HIT);
  audio.ctx.currentTime += 1;
  await late;
  assert.equal(starts.length, 1);
});
