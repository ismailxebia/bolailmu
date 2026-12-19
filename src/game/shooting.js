import { MathUtils, Vector3 } from 'three';
import { pitchInput } from './input.js';

const { clamp, lerp, smoothstep } = MathUtils;
const stick = new Vector3();
const SHOT = 0.2;

// Angular correction budget in radians. Fade between bands so crossing a
// distance threshold during a run can't flip the selected side of the goal.
function assist(distance) {
  return MathUtils.degToRad(100) * (0.85 - 0.10 * smoothstep(distance, 6, 11)
    - 0.30 * smoothstep(distance, 15, 22) - 0.30 * smoothstep(distance, 22, 28));
}

export function inReach(player, ball) {
  return !player.reaction && !player.character.kicking && !player.kickQueue &&
    ball.pos.y < 0.9 && Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z) < 2.4;
}

// Both the short turf guide and the release use this calculation. Only
// the controlled player attacks +X. Neither AI kicks nor Q pass through here.
export function planKick(player, ball, opponent, camera, input, power) {
  pitchInput(input, camera, stick);
  const facing = player.facing;
  const steering = stick.lengthSq() > 0.05 ** 2;
  if (steering) stick.normalize();
  else stick.set(facing.x, 0, facing.z);

  const sprint = input.sprint ? 1 : 0;
  const excess = smoothstep(power, 0.9, 1);
  const kick = {
    x: stick.x, z: stick.z, target: null, holdLane: false,
    speed: 9 + 12 * power + 2 * sprint,
    lift: 1.6 + 3.8 * power * power + 0.6 * sprint + 1.25 * excess,
  };
  const { pos, goal, R } = ball;
  const dx = goal.halfLength - pos.x;
  if (!inReach(player, ball) || dx <= R || Math.abs(pos.z) > goal.halfWidth ||
      pos.x < -goal.halfLength || stick.x <= 0.4) return kick;

  const distance = Math.hypot(dx, pos.z);
  const alignment = (dx * facing.x - pos.z * facing.z) / distance;
  const cone = smoothstep(dx / distance, 0.3, 0.6) * smoothstep(stick.x, 0.4, 0.67)
    * smoothstep(alignment, -0.15, 0.4);
  if (cone <= 0) return kick;
  // Reserve steering immediately. A simultaneous diagonal and Space
  // otherwise takes a dribble touch toward the touchline before 20%.
  kick.holdLane = steering && facing.x > 0.4;
  if (power < SHOT) return kick;

  // Forward favours the near post. A 45-degree diagonal selects a corner
  // on either wing, with continuous placement between them on the stick.
  const lateral = clamp(stick.z * Math.SQRT2, -1, 1);
  const usable = goal.goalHalfWidth - R - (goal.barR ?? 0.065);
  const near = 0.34 * clamp(pos.z / (goal.goalHalfWidth * 2), -1, 1);
  const placement = lerp(near, Math.sign(lateral) * 0.79, Math.abs(lateral));

  // A deliberate corner takes precedence over automatic placement.
  // A rushed or stretched strike can still miss beyond the selected post.
  const pressure = opponent ? 1 - smoothstep(opponent.pos.distanceTo(player.pos), 0.7, 2.4) : 0;
  const stretch = smoothstep(player.pos.distanceTo(pos), 0.8, 1.7);
  const error = 0.055 * sprint + 0.12 * pressure + 0.1 * stretch
    + 0.16 * (1 - alignment) + 0.25 * excess;
  // A straight shot is a placement zone. Ball position across the hips,
  // weight over the support leg, momentum and torso rotation account for
  // 70% of the offset. Fade the bias near the touchline or with explicit aim.
  const across = (pos.x - player.pos.x) * facing.z - (pos.z - player.pos.z) * facing.x;
  const moving = smoothstep(player.speedF ?? 0, 0.6, 3.8);
  // Smooth the natural-foot choice around stride changes to avoid a jumping arrow.
  const step = Math.sin(((player.character.gait?.phase ?? 0) + 0.075) * Math.PI * 2);
  const foot = lerp(Math.tanh(across * 8), step, moving * (1 - smoothstep(Math.abs(across), 0.10, 0.23)));
  const turn = clamp((player.yawRate ?? 0) / 5, -1, 1);
  const drift = clamp((player.vel?.z ?? 0) / 4, -1, 1);
  const body = clamp(0.50 * foot - 0.32 * Math.tanh(across * 5) + 0.42 * drift - 0.36 * turn, -1, 1);
  const spread = 0.15 + 0.20 * moving + 0.30 * sprint + 0.5 * Math.abs(turn)
    + 0.55 * pressure + 0.35 * stretch + 0.85 * excess;
  const automatic = (1 - smoothstep(Math.abs(lateral), 0, 1)) * (1 - smoothstep(Math.abs(pos.z), 0, 2 * goal.goalHalfWidth));
  const offset = (0.7 * body + 0.3 * (input.variation ?? 0)) * (0.45 * usable + spread);
  const targetZ = placement * (1 + error) * usable + offset * automatic;
  const raw = Math.atan2(stick.z, stick.x);
  const desired = Math.atan2(targetZ - pos.z, dx);
  const budget = assist(distance) * cone * (steering ? 1 : 0.18);
  const angle = raw + clamp(desired - raw, -budget, budget);
  kick.x = Math.cos(angle);
  kick.z = Math.sin(angle);
  kick.target = { x: goal.halfLength, z: pos.z + dx * Math.tan(angle) };
  return kick;
}

export function requestNormalKick(player, ball, opponent, camera, input, power) {
  const { x, z, target, speed, lift } = planKick(player, ball, opponent, camera, input, power);
  return player.requestKick({
    power, target,
    onContact() {
      // Lock the point on the goal line, but use the actual boot contact
      // position. Manual passes retain the released direction instead.
      if (target && target.x > ball.pos.x) ball.kick(target.x - ball.pos.x, target.z - ball.pos.z, speed, lift);
      else ball.kick(x, z, speed, lift);
    },
  });
}
