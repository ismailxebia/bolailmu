import * as THREE from 'three';
import { resolveCollisions, clampToBounds } from './colliders.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;
const _dir = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

export function applyReaction(actor, type, dir, strength = 1, loseBall = true) {
  const charged = type === 'fire_charge';
  const fall = type === 'fall' || charged;
  if (actor.reaction && actor.reaction.strength > strength && actor.reaction.type === 'fall') return actor.reaction;
  _dir.set(dir.x, 0, dir.z);
  if (_dir.lengthSq() < 1e-6) _dir.set(Math.sin(actor.yaw), 0, Math.cos(actor.yaw));
  _dir.normalize();
  const facing = actor.facing;
  const fwd = _dir.x * facing.x + _dir.z * facing.z;
  const side = _dir.x * facing.z - _dir.z * facing.x;
  const s = clamp(strength, 0.25, 1.35);
  const keepVel = fall ? 0.62 : lerp(0.92, 0.76, clamp(s, 0, 1));
  // A shoulder charge reverses even a head-on sprint. Retain a little side drift.
  if (charged) actor.vel.multiplyScalar(0.1).addScaledVector(_dir, 7.6);
  else actor.vel.multiplyScalar(keepVel).addScaledVector(_dir, (fall ? 1.9 : 0.72) * s);
  const maxSpeed = charged ? 8 : fall ? 6.2 : 5.4;
  if (actor.vel.length() > maxSpeed) actor.vel.setLength(maxSpeed);
  // He goes down the way he was hit: the nearest of the three falls, turned by
  // whatever angle is left over.
  const near = side >= 0 ? 1 : -1;
  const mode = Math.abs(side) > Math.abs(fwd) ? 'side' : fwd > 0 ? 'front' : 'back';
  const turn = mode === 'side' ? Math.atan2(-near * fwd, near * side) : mode === 'front' ? Math.atan2(side, fwd) : Math.atan2(-side, -fwd);
  actor.reaction = {
    type: fall ? 'fall' : 'stumble',
    phase: fall ? 'fall' : 'stumble',
    mode,
    t: 0,
    duration: charged ? 0.50 : fall ? 0.68 : lerp(0.30, 0.48, clamp(s, 0, 1)),
    strength: s,
    dirX: _dir.x,
    dirZ: _dir.z,
    pitch: clamp(fwd, -1, 1) * (fall ? 1.18 : 0.28),
    roll: -clamp(side, -1, 1) * (fall ? 0.42 : 0.30),
    side: near,
    turn,
    marks: null,
  };
  if (loseBall) {
    actor.hasBall = false;
    actor.kickQueue = null;
  }
  actor.touchPlan = null;
  actor.controlLock = Math.max(actor.controlLock || 0, fall ? 1.15 : loseBall ? 0.28 : 0.14);
  if (fall && actor.character.kicking) actor.character.snapFeet();
  // The grass under his boots at the moment of the hit.
  if (fall) actor.reaction.marks = actor.character.feet?.map((foot) => ({ x: foot.pos.x, z: foot.pos.z })) ?? null;
  actor.onReaction?.(actor.reaction);
  return actor.reaction;
}

export function updateReaction(actor, dt, ball, input = null, camera = null) {
  const r = actor.reaction;
  if (!r) return false;
  r.t += dt;
  const stumbleDur = r.duration || 0.48;
  const drag = Math.exp(-dt * (r.phase === 'fall' ? 4.6 : r.phase === 'stumble' ? lerp(3.2, 6.2, clamp(r.strength, 0, 1)) : 7.5));
  actor.vel.multiplyScalar(drag);
  const distance = actor.vel.length() * dt;
  const steps = Math.max(1, Math.ceil(distance / 0.095));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    actor.pos.x += actor.vel.x * h;
    actor.pos.z += actor.vel.z * h;
    resolveCollisions(actor.pos, actor.radius, actor.colliders, actor.vel, 0);
    clampToBounds(actor.pos, actor.radius, actor.bounds, actor.vel, 0);
  }
  const recovery = r.phase === 'stumble' ? r.t / stumbleDur : r.phase === 'getup' ? r.t / 0.95 : 0;
  if (input && camera && recovery > 0.35) {
    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() > 1e-6) {
      _fwd.normalize();
      _right.set(-_fwd.z, 0, _fwd.x);
      const amount = Math.min(1, Math.hypot(input.x, input.y));
      if (amount > 0.05) {
        const blend = smooth(recovery, 0.35, 0.85);
        const wx = _right.x * input.x + _fwd.x * input.y;
        const wz = _right.z * input.x + _fwd.z * input.y;
        actor.vel.x += wx * amount * blend * dt * 4;
        actor.vel.z += wz * amount * blend * dt * 4;
        if (actor.vel.length() > (r.phase === 'stumble' ? 4.6 : 2.2)) actor.vel.setLength(r.phase === 'stumble' ? 4.6 : 2.2);
      }
    }
  }
  actor.speedF = Math.max(0, actor.vel.x * actor.facing.x + actor.vel.z * actor.facing.z);
  actor.character.root.rotation.y = actor.yaw;

  let action;
  if (r.phase === 'stumble') {
    const phase = clamp(r.t / stumbleDur, 0, 1);
    const amp = clamp(r.strength, 0.35, 1);
    action = {
      type: 'stumble',
      phase,
      strength: amp,
      pitch: r.pitch * amp,
      roll: r.roll * amp,
      side: r.side,
      weight: amp * (1 - smooth(phase, 0.68, 1)),
    };
    if (phase >= 1) {
      actor.reaction = null;
      if (r.strength >= 0.7) actor.vel.multiplyScalar(0.82);
    }
  } else if (r.phase === 'fall') {
    const phase = clamp(r.t / r.duration, 0, 1);
    action = { type: 'fall', mode: r.mode, phase, pitch: r.pitch, roll: r.roll, side: r.side, turn: r.turn, marks: r.marks, weight: smooth(r.t, 0, 0.12) };
    if (phase >= 1) {
      r.phase = 'getup';
      r.t = 0;
      actor.vel.set(0, 0, 0);
      actor.speedF = 0;
      action = { type: 'getup', mode: r.mode, phase: 0, pitch: r.pitch, roll: r.roll, side: r.side, turn: r.turn, weight: 1 };
    }
  } else {
    const phase = clamp(r.t / 0.95, 0, 1);
    action = { type: 'getup', mode: r.mode, phase, pitch: r.pitch, roll: r.roll, side: r.side, turn: r.turn, weight: 1 - smooth(phase, 0.86, 1) };
    if (phase >= 1) {
      actor.reaction = null;
      actor.vel.set(0, 0, 0);
      actor.speedF = 0;
      action = null;
    }
  }

  if (actor.reaction || action) {
    actor.character.update(dt, {
      speed: actor.speedF,
      vel: actor.vel,
      yawRate: 0,
      accelFwd: 0,
      accelSide: 0,
      look: ball?.pos || null,
      carrying: false,
      touching: false,
      action,
    });
  }
  return true;
}
