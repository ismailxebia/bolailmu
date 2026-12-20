import { MathUtils, Vector3 } from 'three';
import { copyCapsules, sweepCapsules } from './contacts.js';
import { applyReaction } from './reaction.js';

export const CHARGE_RANGE = 4.8;
export const CHARGE_COOLDOWN = 6;
// Seconds on the unscaled clock. Even a point-blank check gives the
// carrier the full warning. Only the actual tackle uses simulation time.
export const CHARGE_LOAD = 2;
export const TRACK_FLAME_TIME = 3.2;
export const TRACK_CHAR_TIME = 2.6;
const SPEED = 23;
const PIVOT_RATE = MathUtils.degToRad(540); // per simulation second while braced
const MAX_TURN = MathUtils.degToRad(14);
const TURN_RATE = MathUtils.degToRad(110);
const BRAKE = 0.21;
const { smoothstep } = MathUtils;
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const target = new Vector3();
const impulse = new Vector3();

function contestable(human, ball, duel) {
  return duel.playState === 'live' && duel.owner === human && human.hasBall
    && !human.reaction && !human.defending && !human.character.kicking && !human.kickQueue
    && ball.pos.y < ball.R + 0.12 && !duel.inKeeperZone();
}

export function chargeRate(a) {
  if (!a || a.brake || a.t >= CHARGE_LOAD) return 1;
  // Ease into bullet time, keeping the ball and the surrounding match live.
  return 0.13 + 0.20 * (1 - smoothstep(a.t, 0, 0.24))
    + 0.12 * smoothstep(a.t, CHARGE_LOAD - 0.28, CHARGE_LOAD);
}

// At arm's length the opponent can plant and turn into a shoulder
// check. Leave long lunges facing forward and keep a hard cut viable.
export function tryFireCharge(npc, human, ball, duel, distance) {
  if (distance > CHARGE_RANGE || npc.chargeCD > 0 || npc.tackleCD > 0
    || npc.controlLock > 0 || npc.character.kicking || npc.kickQueue || !contestable(human, ball, duel)) return false;
  target.subVectors(human.pos, npc.pos);
  target.y = 0;
  const f = npc.facing;
  if (target.lengthSq() < 1e-6) target.set(f.x, 0, f.z);
  const alignment = (target.x * f.x + target.z * f.z) / target.length();
  if (distance > 1.8 && alignment < 0.68) return false;
  // Check access to the carrier. A post behind them must not veto a
  // point-blank cast. Collision resolution still stops a missed charge.
  if (!npc._pathClear(human.pos)) return false;
  const dir = target.normalize().clone();

  const startYaw = npc.player.yaw;
  npc._settled = false;
  npc.touchPlan = null;
  npc.chargeCD = CHARGE_COOLDOWN;
  npc.state = 'fire_charge';
  npc.action = {
    type: npc.state, t: 0, startSpeed: npc.speedF, startYaw,
    dir, yaw: startYaw + wrap(Math.atan2(dir.x, dir.z) - startYaw), turn: 0,
    travel: 0, brake: 0, hitBody: false, blocked: false, load: 0, drive: 0, weight: 0,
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

// Pivot towards the carrier's body until push-off. Keep yaw continuous
// when the carrier crosses the +/-pi seam behind the planted defender.
function faceCarrier(npc, human, dt) {
  const a = npc.action;
  const dx = human.pos.x - npc.pos.x, dz = human.pos.z - npc.pos.z;
  if (dx * dx + dz * dz < 1e-6) return;
  const delta = wrap(Math.atan2(dx, dz) - a.yaw);
  if (Math.abs(delta) < 1e-7) return;
  a.yaw += MathUtils.clamp(delta, -PIVOT_RATE * dt, PIVOT_RATE * dt);
  a.dir.set(Math.sin(a.yaw), 0, Math.cos(a.yaw));
}

// After push-off the launch bearing stays fixed. Lead a moving shoulder
// slightly, but never reverse or extend the run to chase a late cut.
function steer(npc, human, dt) {
  const a = npc.action;
  const dx = human.pos.x - npc.pos.x, dz = human.pos.z - npc.pos.z;
  const ahead = dx * a.dir.x + dz * a.dir.z;
  if (ahead < 0.56) return;
  const lead = Math.min(0.12, ahead / SPEED);
  const delta = Math.atan2(dx + human.vel.x * lead, dz + human.vel.z * lead) - a.yaw;
  const desired = MathUtils.clamp(wrap(delta), -MAX_TURN, MAX_TURN);
  const turn = a.turn + MathUtils.clamp(desired - a.turn, -TURN_RATE * dt, TURN_RATE * dt);
  if (Math.abs(turn - a.turn) < 1e-6) return;
  const x = Math.sin(a.yaw + turn), z = Math.cos(a.yaw + turn);
  target.set(x, 0, z).multiplyScalar(CHARGE_RANGE - a.travel).add(npc.pos);
  if (!npc._pathClear(target)) return;
  a.turn = turn;
  a.dir.set(x, 0, z);
}

export function stepFireCharge(npc, dt, human, ball, duel, targetPrev, targetCurr) {
  const a = npc.action;
  npc.controlLock = Math.max(0, npc.controlLock - dt);
  npc.player.touchCD = Math.max(0, npc.player.touchCD - dt);
  const progress = Math.min(1, a.t / CHARGE_LOAD);
  a.load = 0.68 * smoothstep(progress, 0, 0.48) + 0.32 * smoothstep(progress, 0.52, 1);
  // Once launched, losing possession makes this a miss, not a short dash.
  const liveTarget = contestable(human, ball, duel);
  const braking = a.brake > 0 || a.hitBody || a.blocked || a.travel >= CHARGE_RANGE
    || duel.playState !== 'live' || (!a.travel && !liveTarget);
  if (!braking && !a.travel) faceCarrier(npc, human, dt);
  let step = 0;
  if (braking) {
    if (!a.brake && !a.travel) npc.onChargeCancel?.();
    a.brake = Math.min(1, a.brake + dt / BRAKE);
    if (a.hitBody) step = 1.7 * (1 - a.brake) * dt;
  } else if (a.t >= CHARGE_LOAD) {
    step = Math.min(CHARGE_RANGE - a.travel, SPEED * dt);
    if (!a.travel) {
      // Ordinary body separation can move the planted player during the cast.
      // Leave the burn at the actual launch boot, never at the old marker.
      npc.chargeTrail = { origin: npc.pos.clone(), dir: a.dir.clone(), age: 0 };
      npc.onChargeLaunch?.();
    }
    if (liveTarget) steer(npc, human, dt);
    a.travel += step;
    a.drive = smoothstep(a.travel, 0, 0.85);
  }
  npc.player.yaw = a.startYaw + (a.yaw - a.startYaw) * smoothstep(progress, 0, 0.42) + a.turn;
  npc.character.root.rotation.y = npc.player.yaw;
  npc.vel.copy(a.dir).multiplyScalar(dt > 0 ? step / dt : 0);
  const fromX = npc.pos.x, fromZ = npc.pos.z;
  npc._moveAction(dt);
  if (!braking && step > 0) {
    const moved = (npc.pos.x - fromX) * a.dir.x + (npc.pos.z - fromZ) * a.dir.z;
    a.blocked = moved < step - 1e-5;
    // Fit the short arc through the measured endpoint. The CPU and both
    // grass shaders use the same signed lateral offset per metre squared.
    const trail = npc.chargeTrail;
    const dx = npc.pos.x - trail.origin.x, dz = npc.pos.z - trail.origin.z;
    trail.length = MathUtils.clamp(dx * trail.dir.x + dz * trail.dir.z, 0, CHARGE_RANGE);
    trail.bend = (dx * trail.dir.z - dz * trail.dir.x) / Math.max(0.01, trail.length ** 2);
  }
  a.weight = smoothstep(progress, 0, 0.27) * (1 - smoothstep(a.brake, 0.12, 1));
  npc._st.speed = a.startSpeed * (1 - a.load) + 1.6 * a.brake;
  npc._st.look = ball.pos;
  npc._st.action = a;
  npc.character.update(dt, npc._st);
  if (!braking) {
    if (step > 0 && !a.blocked) {
      const hit = torsoHit(npc, targetPrev, targetCurr);
      if (hit && liveTarget) {
        knockDown(npc, human, ball, duel, hit);
        npc.vel.copy(a.dir).multiplyScalar(1.7);
      } else if (hit) {
        // A player who passed after launch can still block the lane.
        // Don't run through them or take the ball back from a new owner.
        a.blocked = true;
        npc.vel.set(0, 0, 0);
      }
    } else npc.character.getCapsules(npc._selfCapsules);
    copyCapsules(npc._selfCapsules, npc._prevSelfCapsules);
  }
  // Glancing past the carrier must not feed the supernatural dash
  // speed into the ordinary body separation impulse.
  if (a.blocked || a.travel >= CHARGE_RANGE || npc.pos.distanceToSquared(human.pos) < (npc.radius + human.radius) ** 2) {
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
