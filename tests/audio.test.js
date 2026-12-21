import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D } from 'three';
import { Ambience } from '../src/audio/ambience.js';
import { Ball } from '../src/game/ball.js';
import { parkMap } from '../src/maps/park.js';

function makeAudio() {
  const audio = new Ambience();
  const starts = [];
  function param() {
    return {
      value: 1, cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {},
      linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    };
  }
  function node() {
    return {
      gain: param(), frequency: param(), Q: param(), playbackRate: param(),
      connect(next) { this.output = next; return next; },
      start(t, offset = 0) { this.startTime = t; this.offset = offset; starts.push(this); },
      stop(t) { this.stopTime = t; },
    };
  }
  audio.ctx = {
    currentTime: 3, createBufferSource: node, createGain: node,
    createBiquadFilter: node, createOscillator: node,
  };
  audio.master = node();
  audio.noise = {};
  audio.kick = {};
  audio.fireCast = {};
  return { audio, starts };
}

test('ordinary kicks follow the contact impulse, respect mute and scale with power', () => {
  const { audio, starts } = makeAudio();
  const ball = new Ball(new Object3D(), [], parkMap.bounds, parkMap.field);
  ball.onKick = speed => audio.kickBall(speed);
  ball.kick(1, 0, 17);
  audio.on = true;
  ball.touch(1, 0, 6);
  ball.launch(1, 0, 38, 0);
  assert.equal(starts.length, 0);
  ball.kick(1, 0, 9);
  audio.ctx.currentTime += 1;
  ball.kick(1, 0, 23);
  assert.deepEqual(starts.map(s => s.startTime), [3, 4]);
  assert.ok(starts.every(s => s.buffer === audio.kick));
  assert.ok(starts[0].output.gain.value < starts[1].output.gain.value);
});

test('Fire Tornado plays one recorded cast, fades it at release and strikes once', () => {
  const { audio, starts } = makeAudio();
  audio.fireTornadoWindup();
  assert.equal(starts.length, 0);
  audio.on = true;
  audio.fireTornadoWindup();
  assert.equal(starts.length, 1);
  assert.equal(starts[0].buffer, audio.fireCast);
  audio.ctx.currentTime += 1.9;
  audio.fireTornadoStrike();
  assert.equal(starts[0].stopTime, audio.ctx.currentTime + .045);
  assert.equal(audio.fireVoice, null);
  const contacts = starts.filter(s => s.buffer === audio.kick);
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].startTime, audio.ctx.currentTime);
});

test('Anaconda times the rupture, layers the growl and clears the cast for one boot hit', async () => {
  const { audio, starts } = makeAudio();
  const earth = { duration: 7.32 }, growl = { duration: 3.144 };
  audio.anacondaSamples = { earth: Promise.resolve(earth), growl: Promise.resolve(growl) };
  await audio.anacondaCue('earth');
  assert.equal(starts.length, 0);
  audio.on = true;
  const pending = audio.anacondaCue('earth');
  audio.ctx.currentTime += .2;
  await pending;
  assert.equal(starts[0].buffer, earth);
  assert.ok(Math.abs(starts[0].offset - 1.36) < 1e-6);
  audio.anacondaFracture();
  assert.equal(starts.length, 1, 'no duplicate synthesized fracture');
  audio.ctx.currentTime = 6.59;
  await audio.anacondaCue('growl');
  assert.equal(starts[1].buffer, growl);
  starts[0].onended();
  audio.ctx.currentTime += 1.17;
  audio.anacondaHiss();
  audio.stopAnacondaCast();
  assert.ok(starts.slice(1).every(s => s.stopTime <= audio.ctx.currentTime + .04));
  audio.anaconda();
  assert.equal(starts.filter(s => s.buffer === audio.kick).length, 1);
});

test('Anaconda compression builds to the boot hit and the shout respects cancellation', async () => {
  const { audio, starts } = makeAudio();
  audio.on = true;
  const shout = { duration: 2.184 };
  audio.anacondaSamples = { shout: Promise.resolve(shout) };
  audio.anacondaCompress(.62);
  assert.equal(starts[0].stopTime, audio.ctx.currentTime + .62);
  audio.ctx.currentTime += .62;
  audio.stopAnacondaCast();
  audio.anaconda();
  await audio.anacondaCue('shout');
  const voice = starts.find(s => s.buffer === shout);
  assert.equal(voice.startTime, starts.find(s => s.buffer === audio.kick).startTime);
  assert.equal(voice.offset, .067);
  assert.ok(voice.stopTime > voice.startTime + 1.5);
  const pending = audio.anacondaCue('shout');
  audio.setEnabled(false);
  await pending;
  assert.equal(starts.filter(s => s.buffer === shout).length, 1);
  assert.ok(voice.stopTime <= audio.ctx.currentTime + .04);
});

test('Anaconda ignores late decodes on mute and uses a fallback for missing earth audio', async () => {
  const { audio, starts } = makeAudio();
  audio.on = true;
  audio.anacondaSamples = { earth: Promise.resolve(null), growl: Promise.resolve({duration: 3.144}) };
  await audio.anacondaCue('earth');
  audio.anacondaFracture();
  assert.ok(starts.length > 0);
  const count = starts.length;
  const pending = audio.anacondaCue('growl');
  audio.setEnabled(false);
  await pending;
  assert.equal(starts.length, count);
  assert.equal(audio.anacondaVoices.size, 0);
});

test('mute and cancellation also silence the loading fallback and ignore stale completions', () => {
  const { audio, starts } = makeAudio();
  audio.on = true;
  audio.fireCast = null;
  audio.fireTornadoWindup();
  assert.equal(starts.length, 2);
  audio.stopFireCast();
  assert.ok(starts.every(s => s.stopTime < 3.05));
  audio.fireCast = {};
  audio.fireTornadoWindup();
  starts[0].onended();
  assert.ok(audio.fireVoice);
  audio.setEnabled(false);
  assert.equal(audio.fireVoice, null);
  assert.ok(starts.at(-1).stopTime < 3.05);
});
