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
      start(t) { this.startTime = t; starts.push(this); },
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
