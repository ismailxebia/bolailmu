import { MathUtils, Vector3 } from 'three';
import { copyCapsules, sweepCapsules } from './contacts.js';
import { applyReaction } from './reaction.js';

export const CHARGE_RANGE = 4.8;
export const CHARGE_COOLDOWN = 6;
export const CHARGE_LOAD = 0.26;
export const TRACK_FLAME_TIME = 3.2;
export const TRACK_CHAR_TIME = 2.6;
const SPEED = 23;
const MAX_TURN = MathUtils.degToRad(14);
const TURN_RATE = MathUtils.degToRad(110);
const BRAKE = 0.21;
const { smoothstep } = MathUtils;
const target = new Vector3();
const impulse = new Vector3();

function contestable(human, ball, duel) {
  return duel.playState === 'live' && duel.owner === human && human.hasBall
    && !human.reaction && !human.defending && !human.character.kicking && !human.kickQueue
    && ball.pos.y < ball.R + 0.12 && !duel.inKeeperZone();
}

// At arm's length the opponent can plant and turn into a shoulder
// check. Leave long lunges facing forward and keep a hard cut viable.
export function tryFireCharge(npc, human, ball, duel, distance) {
  if (distance > CHARGE_RANGE || npc.chargeCD > 0 || npc.tackleCD > 0
    || npc.controlLock > 0 || npc.character.kicking || npc.kickQueue || !contestable(human, ball, duel)) return false;
  const far = smoothstep(distance, 0.85, 3.4);
  target.copy(human.pos).addScaledVector(human.vel, 0.15 * far).sub(npc.pos);
  target.y = 0;
  const f = npc.facing;
  if (target.lengthSq() < 1e-6) target.set(f.x, 0, f.z);
  const alignment = (target.x * f.x + target.z * f.z) / target.length();
  if (distance > 1.8 && alignment < 0.68) return false;
  const loadTime = Math.max(0.13 + (CHARGE_LOAD - 0.13) * far, alignment < 0 ? 0.24 : 0);
  const reach = Math.min(CHARGE_RANGE, target.length() + 0.36);
  const dir = target.normalize().clone();
  target.copy(npc.pos).addScaledVector(dir, reach);
  if (!npc._pathClear(target)) return false;

  npc._settled = false;
  npc.touchPlan = null;
  npc.chargeCD = CHARGE_COOLDOWN;
  npc.state = 'fire_charge';
  npc.action = {
    type: npc.state, t: 0, startSpeed: npc.speedF, startYaw: npc.player.yaw,
    origin: npc.pos.clone(), dir, yaw: Math.atan2(dir.x, dir.z), turn: 0,
    loadTime, reach, travel: 0, brake: 0, hitBody: false, load: 0, drive: 0, weight: 0,
  };
  npc.character.getCapsules(npc._prevSelfCapsules);
  npc.onCharge?.();
  return true;
}

// Both actors move. Test the posed trunk and shoulder bar against one
// another on the same 120 Hz tackle substeps, never the displayed flames.
function torsoHit(npc, targetPrev, targetCurr) {
  npc.character.getCapsules(npc._selfCapsules);
  for (const [i, s] of npc._selfCapsules.entries()) {
    if (s.zone !== 'torso') continue;
    for (const [j, t] of targetCurr.entries()) {
      if (t.zone !== 'torso') continue;
      const hit = sweepCapsules([npc._prevSelfCapsules[i]], [s], [targetPrev[j]], [t]);
      if (hit) return hit;
    }
  }
  return null;
}

function knockDown(npc, human, ball, duel, hit) {
  const a = npc.action;
  a.hitBody = true;
  const { x, z } = a.dir;
  const side = (human.pos.x - npc.pos.x) * z - (human.pos.z - npc.pos.z) * x >= 0 ? 1 : -1;
  impulse.set(x + 0.36 * side * z, 0, z - 0.36 * side * x).normalize();
  const fall = applyReaction(human, 'fire_charge', impulse, 1.35);
  fall.fireOrigin = new Vector3(hit.bx, hit.by, hit.bz);
  duel.releaseBall(human, npc.player, 1.2);
  npc.stats.falls++;
  // Cushion a nearby ball towards the free boot during the braking
  // step. A long touch stays loose. DuelSystem awards possession as usual.
  if (Math.hypot(ball.pos.x - npc.pos.x, ball.pos.z - npc.pos.z) <= 1.15) {
    impulse.copy(npc.pos).addScaledVector(a.dir, 0.66).sub(ball.pos);
    impulse.y = 0;
    impulse.x -= side * z * 0.24;
    impulse.z += side * x * 0.24;
    ball.vel.copy(impulse).multiplyScalar(4.2).clampLength(0, 5.2);
    npc.contact = true;
    npc.stats.steals++;
  }
  npc.onChargeHit?.();
}

// Track the dribbler a little after launch. Bound both turn rate and
// total change, so a sharp sidestep still wins and the dash never reverses.
function steer(npc, human, dt) {
  const a = npc.action;
  const dx = human.pos.x - npc.pos.x, dz = human.pos.z - npc.pos.z;
  if (dx * a.dir.x + dz * a.dir.z < 0.56) return;
  const yaw = Math.atan2(dx + human.vel.x * 0.06, dz + human.vel.z * 0.06) - a.yaw;
  const desired = MathUtils.clamp(Math.atan2(Math.sin(yaw), Math.cos(yaw)), -MAX_TURN, MAX_TURN);
  const turn = a.turn + MathUtils.clamp(desired - a.turn, -TURN_RATE * dt, TURN_RATE * dt);
  if (Math.abs(turn - a.turn) < 1e-6) return;
  target.set(Math.sin(a.yaw + turn), 0, Math.cos(a.yaw + turn));
  target.multiplyScalar(a.reach - a.travel).add(npc.pos);
  if (!npc._pathClear(target)) return;
  a.turn = turn;
  a.dir.set(Math.sin(a.yaw + turn), 0, Math.cos(a.yaw + turn));
}

export function stepFireCharge(npc, dt, human, ball, duel, targetPrev, targetCurr) {
  const a = npc.action;
  const prev = a.t;
  a.t += dt;
  npc.controlLock = Math.max(0, npc.controlLock - dt);
  npc.player.touchCD = Math.max(0, npc.player.touchCD - dt);
  a.load = smoothstep(a.t, 0, a.loadTime);
  const braking = a.brake > 0 || a.hitBody || a.travel >= a.reach || !contestable(human, ball, duel);
  let step = 0;
  if (braking) {
    a.brake = Math.min(1, a.brake + dt / BRAKE);
    if (a.travel > 0) step = (a.hitBody ? 1.7 : 2.5) * (1 - a.brake) * dt;
  } else if (a.t > a.loadTime) {
    const travelDt = a.t - Math.max(prev, a.loadTime);
    step = Math.min(a.reach - a.travel, SPEED * travelDt);
    if (!a.travel) npc.chargeTrail = { origin: a.origin, dir: a.dir.clone(), age: 0 };
    steer(npc, human, travelDt);
    a.travel += step;
    a.drive = smoothstep(a.travel, 0, Math.min(0.85, a.reach * 0.32));
  }
  const yaw = a.yaw - a.startYaw;
  npc.player.yaw = a.startYaw + Math.atan2(Math.sin(yaw), Math.cos(yaw)) * a.load + a.turn;
  npc.character.root.rotation.y = npc.player.yaw;
  npc.vel.copy(a.dir).multiplyScalar(dt > 0 ? step / dt : 0);
  npc._moveAction(dt);
  if (!braking && step > 0) {
    // Fit the short arc through the measured endpoint. The CPU and both
    // grass shaders use the same signed lateral offset per metre squared.
    const trail = npc.chargeTrail;
    const dx = npc.pos.x - trail.origin.x, dz = npc.pos.z - trail.origin.z;
    trail.length = MathUtils.clamp(dx * trail.dir.x + dz * trail.dir.z, 0, CHARGE_RANGE);
    trail.bend = (dx * trail.dir.z - dz * trail.dir.x) / Math.max(0.01, trail.length ** 2);
  }
  a.weight = smoothstep(a.t, 0, 0.13) * (1 - smoothstep(a.brake, 0.12, 1));
  npc._st.speed = a.startSpeed * (1 - a.load) + 1.6 * a.brake;
  npc._st.look = ball.pos;
  npc._st.action = a;
  npc.character.update(dt, npc._st);
  if (!braking) {
    if (step > 0) {
      const hit = torsoHit(npc, targetPrev, targetCurr);
      if (hit) {
        knockDown(npc, human, ball, duel, hit);
        npc.vel.copy(a.dir).multiplyScalar(1.7);
      }
    } else npc.character.getCapsules(npc._selfCapsules);
    copyCapsules(npc._selfCapsules, npc._prevSelfCapsules);
  }
  // Glancing past the carrier must not feed the supernatural dash
  // speed into the ordinary body separation impulse.
  if (a.travel >= a.reach || npc.pos.distanceToSquared(human.pos) < (npc.radius + human.radius) ** 2) {
    npc.vel.clampLength(0, 2.5);
  }
  npc.speedF = npc.speed;
  npc.player.struck = npc.contact;
  if (a.brake >= 1) {
    npc.action = null;
    npc._st.action = null;
    npc.decisionT = 0;
    npc.state = 'return';
  }
}
