import * as THREE from 'three';
import { resolveCollisions, clampToBounds } from './colliders.js';

const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;
const _dir = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

export function applyReaction(actor, type, dir, strength = 1, loseBall = true) {
  const fall = type === 'fall';
  if (actor.reaction && actor.reaction.strength > strength && actor.reaction.type === 'fall') return actor.reaction;
  _dir.set(dir.x, 0, dir.z);
  if (_dir.lengthSq() < 1e-6) _dir.set(Math.sin(actor.yaw), 0, Math.cos(actor.yaw));
  _dir.normalize();
  const facing = actor.facing;
  const fwd = _dir.x * facing.x + _dir.z * facing.z;
  const side = _dir.x * facing.z - _dir.z * facing.x;
  actor.vel.multiplyScalar(fall ? 0.62 : 0.78).addScaledVector(_dir, (fall ? 1.9 : 0.85) * strength);
  const maxSpeed = fall ? 6.2 : 4.5;
  if (actor.vel.length() > maxSpeed) actor.vel.setLength(maxSpeed);
  actor.reaction = {
    type: fall ? 'fall' : 'stumble',
    phase: fall ? 'fall' : 'stumble',
    t: 0,
    strength,
    dirX: _dir.x,
    dirZ: _dir.z,
    pitch: clamp(fwd, -1, 1) * (fall ? 1.18 : 0.28),
    roll: clamp(side, -1, 1) * (fall ? 0.42 : 0.30),
    side: side >= 0 ? 1 : -1,
  };
  actor.hasBall = loseBall ? false : actor.hasBall;
  actor.touchPlan = null;
  actor.kickQueue = null;
  actor.controlLock = Math.max(actor.controlLock || 0, fall ? 1.15 : 0.32);
  if (fall && actor.character.kicking) actor.character.snapFeet();
  actor.onReaction?.(actor.reaction);
  return actor.reaction;
}

export function updateReaction(actor, dt, ball, input = null, camera = null) {
  const r = actor.reaction;
  if (!r) return false;
  r.t += dt;
  const drag = Math.exp(-dt * (r.phase === 'fall' ? 4.6 : 7.5));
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
  const recovery = r.phase === 'stumble' ? r.t / 0.48 : r.phase === 'getup' ? r.t / 0.88 : 0;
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
        if (actor.vel.length() > 2.2) actor.vel.setLength(2.2);
      }
    }
  }
  actor.speedF = Math.max(0, actor.vel.x * actor.facing.x + actor.vel.z * actor.facing.z);
  actor.character.root.rotation.y = actor.yaw;

  let action;
  if (r.phase === 'stumble') {
    const phase = clamp(r.t / 0.48, 0, 1);
    action = { type: 'stumble', phase, pitch: r.pitch, roll: r.roll, side: r.side, weight: 1 - smooth(phase, 0.72, 1) };
    if (phase >= 1) {
      actor.reaction = null;
      actor.vel.multiplyScalar(0.35);
    }
  } else if (r.phase === 'fall') {
    const phase = clamp(r.t / 0.68, 0, 1);
    action = { type: 'fall', phase, pitch: r.pitch, roll: r.roll, side: r.side, weight: smooth(r.t, 0, 0.10) };
    if (phase >= 1) {
      r.phase = 'getup';
      r.t = 0;
      actor.vel.set(0, 0, 0);
      actor.speedF = 0;
      action = { type: 'getup', phase: 0, pitch: r.pitch, roll: r.roll, side: r.side, weight: 1 };
    }
  } else {
    const phase = clamp(r.t / 0.88, 0, 1);
    action = { type: 'getup', phase, pitch: r.pitch, roll: r.roll, side: r.side, weight: 1 - smooth(phase, 0.78, 1) };
    if (phase >= 1) {
      actor.reaction = null;
      actor.vel.set(0, 0, 0);
      actor.speedF = 0;
      actor.character.snapFeet();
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
