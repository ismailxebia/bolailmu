import { MathUtils, Vector3 } from 'three';
import { rollSpeedFor } from './ball.js';
import { pitchInput } from './input.js';

const { clamp, smoothstep } = MathUtils;
export const idle = { x: 0, y: 0, sprint: false, charging: false };
export const pitchAxes = { getWorldDirection: out => out.set(0, 0, -1) };
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const mark = new Vector3(), boot = new Vector3();

export function face(actor, point, dt, turnSpeed = .55) {
  if (actor.speedF > turnSpeed || actor.character.kicking) return;
  const delta = Math.atan2(point.x - actor.pos.x, point.z - actor.pos.z) - actor.yaw;
  actor.yaw += clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -9 * dt, 9 * dt);
}

export function runTo(actor, point, pace) {
  const x = point.x - actor.pos.x, z = point.z - actor.pos.z;
  const d = Math.hypot(x, z);
  if (d < .12) return idle;
  const sprint = pace > actor.walkSpeed;
  const scale = Math.min(pace, Math.sqrt(20 * d), 5 * d) / (sprint ? actor.sprintSpeed : actor.walkSpeed) / d;
  return { x: x * scale, y: -z * scale, sprint, charging: false };
}

// Time at which a moving ball first meets a grounded contact circle, as a
// fraction of this step. This also catches passes crossing a boot at 20 fps.
export function entryTime(start, end, center, radius) {
  const x = start.x - center.x, z = start.z - center.z;
  const dx = end.x - start.x, dz = end.z - start.z;
  const c = x*x + z*z - radius*radius;
  if (c <= 0) return 0;
  const a = dx*dx + dz*dz, b = dx*x + dz*z;
  const discriminant = b*b - a*c;
  if (b >= 0 || discriminant < 0) return Infinity;
  const t = (-b - Math.sqrt(discriminant)) / a;
  return t <= 1 ? t : Infinity;
}

// Weight the pass for a controllable arrival. Release position is the actual
// point of contact, which can be several strides beyond the initial preview.
export function passPace(metres, power, through) {
  const time = (0.25 + 0.072 * metres + (through ? 0.12 : 0)) * (1 - power * 0.12);
  return { time, speed: Math.min(23, rollSpeedFor(metres, time)) };
}

// Each pair has one teammate. A clear aim outside the cone always plays a
// manual ball. Keep a world-space destination from release until impact.
export function planPass(player, mate, blocker, ball, camera, aim, power, through, runAhead = false, attack = 1) {
  const origin = ball.predict(player.character.KICK_HIT, new Vector3());
  const dir = pitchInput(aim, camera, new Vector3());
  const directed = dir.lengthSq() > 0.0025;
  const toMate = mate.pos.clone().sub(origin).setY(0);
  const range = toMate.length();
  toMate.normalize();
  if (directed) dir.normalize();
  else dir.copy(toMate);
  const assisted = range > 0.6 && !mate.reaction && !mate.character.kicking &&
    dir.dot(toMate) >= Math.cos((aim.analog ? 35 : 45) * Math.PI / 180) - 1e-6;
  const target = origin.clone();
  const f = ball.goal;
  if (!assisted) {
    if (!directed) dir.set(player.facing.x, 0, player.facing.z);
    target.addScaledVector(dir, (through ? 7 : 4) + power * 13);
  } else {
    // Lead a moving teammate, or offer space toward goal when stationary.
    const run = mate.vel.clone().setY(0);
    const speed = run.length();
    if (speed < 0.45 || runAhead) run.set(attack, 0, 0);
    else run.normalize();
    if (through && directed && dir.dot(run) > 0) run.lerp(dir, .48).normalize();
    let time = passPace(range, power, through).time;
    for (let i = 0; i < 2; i++) {
      const lead = through ? 2.05 + power * 1.95 : 0;
      const stride = runAhead ? Math.max(2.1, speed) * time : speed > 0.45 ? speed * (time + player.character.KICK_HIT) : 0;
      // A runner needs time to turn and accelerate. Don't target a point
      // a stationary receiver cannot reach by the time a short pass arrives.
      const reachable = Math.max(0, Math.min((time - .15) * mate.sprintSpeed,
        (time + .12) * (2.35 + speed * .48)));
      target.copy(mate.pos).addScaledVector(run, Math.min(stride + lead, reachable));
      if (!through) target.addScaledVector(toMate, -0.32);
      target.x = clamp(target.x, -f.halfLength + .55, f.halfLength - .55);
      target.z = clamp(target.z, -f.halfWidth + .55, f.halfWidth - .55);
      time = passPace(distance(origin, target), power, through).time;
    }
  }
  const direction = target.clone().sub(origin).setY(0).normalize();
  return {
    x: direction.x, z: direction.z, target, receiver: assisted ? mate : null, through, power,
    risky: (Array.isArray(blocker) ? blocker : [blocker]).some(b => Number.isFinite(entryTime(origin, target, b.pos, .49))),
  };
}

// Use the real gait and braking distance for runs. Leave the passer's
// direction behind at the handoff so a held key won't run past the ball.
export function approach(actor, plan, ball, dt) {
  const d = distance(actor.pos, plan.target);
  // Start opening the hips during the final braking step. Waiting until
  // the runner is stationary can leave both boots beyond a driven pass.
  if (d < (plan.through ? .46 : .58)) {
    face(actor, ball.pos, dt, 2.1);
    return idle;
  }
  return runTo(actor, plan.target, plan.through ? 6.1 : 4.2);
}

// Reach with one boot before impact. No teleport or ownership change
// here. The swept collision below must still find the posed instep.
function prepareTouch(actor, ball) {
  const d = distance(actor.pos, ball.pos);
  const rel = Math.hypot(ball.vel.x - actor.vel.x, ball.vel.z - actor.vel.z);
  if (actor.character.kicking || actor.touchCD > 0 || d > 2.6 || rel < .2) return null;
  const eta = Math.max(0, d - .42) / rel;
  if (eta > .17) return null;
  ball.predict(eta, mark);
  const f = actor.facing;
  const lateral = (mark.x - actor.pos.x) * f.z - (mark.z - actor.pos.z) * f.x;
  const side = lateral > 0 ? 1 : -1;
  actor.character.receive(side, Math.abs(lateral), 1 - smoothstep(eta, .01, .17), 0);
  return { actor, side, lateral: Math.abs(lateral), rel };
}

// Choose the first posed boot or leg along a swept path. Resolve ties by
// the stable shirt ID when multiple players arrive together.
export function firstContact(actors, before, ball, eligible) {
  let hit = null, earliest = Infinity;
  for (const actor of actors) {
    if (!eligible(actor)) continue;
    const earlier = t => t < earliest || (t === earliest && hit && actor.matchId < hit.actor.matchId);
    const touch = prepareTouch(actor, ball);
    if (touch) {
      for (const side of [touch.side, -touch.side]) {
        actor.character.getFootContact(side, boot);
        const r = ball.R + .105;
        const dy = boot.y - ball.pos.y;
        if (Math.abs(dy) > r) continue;
        const t = entryTime(before, ball.pos, boot, Math.sqrt(r*r - dy*dy));
        if (earlier(t)) {
          earliest = t;
          hit = { ...touch, side };
        }
      }
    }
    const t = entryTime(before, ball.pos, actor.pos, ball.R + actor.ballRadius);
    if (actor.ballRadius && earlier(t)) {
      earliest = t;
      hit = { actor, body: true };
    }
  }
  if (hit) ball.pos.lerpVectors(before, ball.pos, earliest);
  return hit;
}
