import * as THREE from 'three';
import { RNG } from '../core/random.js';
import { spectatorModel } from './spectatorModel.js';

// Signed touchline, longitudinal fraction, then each spectator's offset
// within the group, shirt, outfit, hair and age. Keep the corners clear.
const GROUPS = [
  [-1, -.62, [
    [0, 0x418071, 3],
    [.89, 0xffbd36, 0, 'cap', true],
    [1.63, 0xeee1c1, 2, 'long'],
  ]],
  [-1, -.19, [
    [0, 0xe45d3e, 2],
    [.86, 0x57b5ca, 1, 'long', true],
    [1.64, 0xffca45, 0, 'short', true],
    [2.66, 0x355789, 3, 'cap'],
  ]],
  [-1, .49, [
    [0, 0xd9d5aa, 2, 'long'],
    [.92, 0xdf6046, 1, 'cap'],
  ]],
  [1, .18, [
    [0, 0x8b5477, 3, 'cap'],
    [1.04, 0x3c9392, 0, 'short', true],
    [1.88, 0xf4a737, 1, 'long'],
  ]],
];
const smooth = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;
// Pose a single reference arm. In its bind frame +X points to the fingers,
// +Z to the thumb. Mirror the complete rotation across the YZ plane by
// keeping rotations around X and reversing rotations around Y and Z.
// Each row gives shoulder lift, spread and roll, elbow bend, forearm roll,
// wrist extension and deviation (radians), then finger curl.
const RELAX = [-.12, .18, .26, .47, .06, -.07, 0, .265];
const WAIST = [-.20, .52, .89, 1.27, -.74, .40, .12, .26];
const WAIT = [.13, .18, .60, 1.38, -.18, .32, -.28, .36];
const CALL = [.87, .235, .70, 2.19, -.48, .41, -.20, .11];
const WAVE = [1.85, .46, .22, 1.16, .86, .10, 0, .07];
const APART = [.69, .26, .45, 1.68, -.19, .28, -.34, .12];
const CLAP = [.72, .14, .83, 1.83, -.18, .79, -.18, .02];
const PUMP = [1.91, .32, .11, 1.36, .04, .04, .08, .99];
const REACH = [2.58, .35, .08, .36, .83, 0, -.03, .14];
const ROLL_AXIS = new THREE.Vector3(1, 0, 0);
const roll = new THREE.Quaternion();
const poseValues = new Float64Array(RELAX.length);

function blend(from, to, weight) {
  for (let i = 0; i < poseValues.length; i++) poseValues[i] = mix(from[i], to[i], weight);
}

function overlay(from, to, phase, weight) {
  for (let i = 0; i < poseValues.length; i++) {
    poseValues[i] = mix(poseValues[i], mix(from[i], to[i], phase), weight);
  }
}

function arm(fan, rig, idle, energy, beat, t) {
  const { side, upper, elbow, hand, knuckles, fingers, thumb } = rig;
  const lead = side === fan.lead;
  const swing = Math.sin(t * 2.1 + side);
  blend(RELAX, WAIST, lead && fan.atWaist ? .85 + .13 * Math.sin(t) : 0);
  poseValues[0] += .065 * swing;
  poseValues[1] += fan.stance;
  poseValues[3] += fan.rest + .09 * Math.sin(t * 1.53 + side);
  poseValues[7] += .033 * swing;

  if (idle > 0) {
    const phase = fan.idleTime;
    switch (fan.action) {
      case 'clap':
        overlay(APART, CLAP, .5 - .5 * Math.cos(phase * 15), idle);
        break;
      case 'wave':
        if (lead) {
          overlay(WAVE, REACH, .25 + .17 * Math.sin(phase * 6), idle);
          poseValues[5] += idle * .36 * Math.sin(phase * 10);
        }
        break;
      case 'call':
        overlay(CALL, CALL, 0, idle);
        break;
      case 'watch':
        overlay(WAIT, WAIT, 0, idle);
        break;
      case 'chat':
        if (lead) overlay(WAIT, APART, .28 + .2 * Math.sin(phase * 7), idle);
        break;
    }
  }
  if (energy > 0) {
    if (fan.gesture === 0) {
      overlay(APART, CLAP, beat, energy);
    } else if (fan.gesture === 1 || lead) {
      overlay(PUMP, REACH, beat, energy);
      poseValues[1] += energy * (.10 + .08 * side * Math.sin(t * 5));
    } else {
      overlay(WAIT, WAIT, 0, energy * .67);
    }
  }
  const [lift, spread, twist, flex, spin, extend, tilt, curl] = poseValues;
  upper.rotation.set(-lift, 0, side * (spread - Math.PI / 2));
  upper.quaternion.multiply(roll.setFromAxisAngle(ROLL_AXIS, twist));
  // Bend in the upper arm's frame. Pronation rotates around the forearm
  // after flexion, so the elbow can never turn inside out.
  elbow.rotation.set(spin, -side * flex, 0, 'YXZ');
  hand.rotation.set(0, side * tilt, side * extend);
  knuckles.rotation.z = -side * curl;
  fingers.rotation.z = -side * curl * 1.15;
  thumb.rotation.set(.08, side * (.31 + .18 * curl), side * (.48 - .31 * curl));
}

const ADULT = ['watch', 'clap', 'chat', 'call', 'watch', 'wave'];
const CHILD = ['wave', 'watch', 'clap', 'call', 'chat'];
function advanceIdle(fan, dt) {
  fan.idleTime += dt * fan.tempo;
  if (fan.idleTime >= fan.idleLength) {
    const actions = fan.child ? CHILD : ADULT;
    fan.action = actions[fan.nextAction];
    fan.nextAction = (fan.nextAction + 1) % actions.length;
    fan.idleTime = -fan.rng.range(.75, fan.child ? 2.1 : 3.1);
    fan.idleLength = fan.action === 'watch' ? fan.rng.range(2.6, 4.1) : fan.rng.range(1.7, 2.38);
  }
  return smooth(fan.idleTime, 0, .52) * (1 - smooth(fan.idleTime, fan.idleLength - .58, fan.idleLength));
}

function pose(fan, time, age, dt, target, reduced) {
  const [root, torso, head] = fan.bones;
  const t = time * fan.tempo + fan.phase;
  const since = age - fan.delay;
  const energy = smooth(since, 0, .38) * (1 - smooth(since, fan.duration - .88, fan.duration));
  const beat = .5 - .5 * Math.cos(since * fan.tempo * (fan.gesture === 0 ? 16 : 9));
  const wave = Math.sin(t * 4.6);
  const breath = Math.sin(t * 2.7) * .024;
  const idle = advanceIdle(fan, dt) * (reduced ? 0 : 1);
  const action = idle * (1 - energy);
  const chat = fan.action === 'chat' ? action : 0;
  const calling = fan.action === 'call' ? action : 0;
  const excited = fan.child && (fan.action === 'wave' || fan.action === 'clap') ? action : 0;
  const dx = target.x - fan.x, dz = target.z - fan.z;
  const gaze = Math.atan2(dx, dz) - fan.yaw;
  const turn = THREE.MathUtils.clamp(Math.atan2(Math.sin(gaze), Math.cos(gaze)), -1.28, 1.28);
  const interest = 1 - smooth(Math.hypot(dx, dz), 3, 12);
  fan.turn = THREE.MathUtils.damp(fan.turn, mix(turn, fan.neighbour, chat), 6, dt);
  fan.lean = THREE.MathUtils.damp(fan.lean, interest, 4, dt);
  const watch = fan.action === 'watch' ? action : 0;
  const shift = Math.sin(t * 1.45) * (reduced ? .016 : .056);
  const lean = (.065 * fan.lean + .12 * watch + .09 * calling) * (1 - energy);
  torso.rotation.set(.053 + breath * .46 + lean - energy * (.10 + .04 * wave),
    fan.turn * .35 + shift, shift + .039 * energy * wave);
  head.rotation.set(.015 + breath - lean * .55 - .16 * calling - .14 * energy + .12 * chat * Math.sin(t * 8),
    fan.turn * .65 + breath, -shift * .7 - .09 * chat);

  // Shift the hips over the supporting leg and counter-rotate both thighs.
  // Children bend their knees while waving and leave the turf only for goals.
  const jumping = fan.child && !reduced && fan.gesture !== 0;
  const cycle = Math.max(0, since) * fan.tempo * 1.8;
  const phase = cycle % 1;
  const hop = jumping && cycle < 3 ? smooth(since, 0, .085) * (1 - smooth(cycle, 2.78, 3)) : 0;
  const air = Math.max(0, 1 - ((phase - .53) / .33) ** 2);
  const load = Math.sin(phase * Math.PI) ** 2;
  const bend = .11 + .075 * energy * beat + hop * (.31 * (1 - load) + .08 * air)
    + .5 * lean + excited * .16 * (1 + Math.sin(t * 10));
  const sway = shift * (1 - energy);
  root.position.set(fan.x + Math.cos(fan.yaw) * sway * fan.width * fan.scale,
    fan.scale * (.82 * (Math.cos(bend) - 1) + .29 * air * hop),
    fan.z - Math.sin(fan.yaw) * sway * fan.width * fan.scale);
  for (let j = 0; j < fan.arms.length; j++) {
    const rig = fan.arms[j], side = rig.side;
    const leg = 6 + j * 6;
    const spread = side * (.083 + fan.stance) - sway / .82;
    fan.bones[leg].rotation.set(-bend + .07 * side, 0, spread);
    fan.bones[leg + 1].rotation.x = 2 * bend;
    fan.bones[leg + 2].rotation.set(-bend - .07 * side + .32 * air * hop, side * .13, -spread);
    arm(fan, rig, idle, energy, beat, t);
  }
}

export async function createSpectators(source, field, low = false) {
  const batch = await spectatorModel(source, low);
  const rng = new RNG(924);
  const group = new THREE.Group();
  group.name = 'touchline';
  const fans = [];
  for (const [side, anchor, members] of GROUPS) {
    const cluster = members.map(([gap, color, kit, hair, child = false], index) => {
      const x = field.halfLength * anchor + gap;
      const z = side * (field.halfWidth + (child ? 1.04 : 1.43) + rng.range(-.14, .16));
      const fan = {
        x, z, child, yaw: Math.atan2(-x, -z) + rng.range(-.18, .18),
        scale: child ? rng.range(.61, .74) : rng.range(.87, 1.02),
        width: child ? rng.range(.84, .93) : rng.range(.87, 1.09), tint: rng.range(.66, 1.15),
        color, kit, cap: hair === 'cap', longHair: hair === 'long',
        atWaist: kit === 2 || (kit === 1 && !child),
        rest: rng.range(-.10, .19), stance: rng.range(-.025, .06),
        rng: new RNG(317 + fans.length * 47), lean: 0,
        neighbour: side * (index === members.length - 1 ? 1 : -1) * .96,
        idleTime: 0, idleLength: 0, nextAction: fans.length % (child ? CHILD : ADULT).length,
        tempo: rng.range(.82, 1.14), phase: rng.range(0, 6.28), turn: 0,
        lead: rng.pick([-1, 1]), delay: 0, duration: 0, gesture: 0,
      };
      advanceIdle(fan, 0);
      fan.idleTime = fan.rng.range(-2.2, 1.1);
      fans.push(fan);
      return fan;
    });
    group.add(batch(cluster));
  }

  const cheer = group.children[0].material.userData.cheer;
  let time = 0, age = 6, elapsed = 0, lastGoal = 0;
  const center = new THREE.Vector3();
  for (const fan of fans) pose(fan, time, age, 0, center, false);
  return {
    group, fans,
    // The duel has already resolved the keeper and any shield. React once
    // per confirmed crossing, including the short away-goal kickoff.
    observeGoal(side) {
      if (side === lastGoal) return false;
      lastGoal = side;
      if (!side) return false;
      age = 0;
      for (const fan of fans) {
        fan.gesture = fan.child ? rng.pick([1, 2]) : rng.pick([0, 0, 1, 2]);
        fan.delay = rng.range(.09, .48) + Math.abs(field.halfLength * side - fan.x) * .005;
        fan.duration = rng.range(2.8, 4.6);
      }
      return true;
    },
    update(dt, target, reduced = false) {
      elapsed += dt;
      if (elapsed < 1 / (low ? 24 : 36)) return;
      time += elapsed;
      age = Math.min(6, age + elapsed);
      cheer.value = smooth(age, .24, .53) * (1 - smooth(age, 3.1, 4.2));
      for (const fan of fans) pose(fan, time, age, elapsed, target, reduced);
      elapsed = 0;
    },
    reset() {
      lastGoal = 0;
      age = 6;
      cheer.value = 0;
      for (const fan of fans) pose(fan, time, age, 0, center, false);
    },
  };
}
