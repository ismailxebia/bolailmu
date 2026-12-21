import { MathUtils } from 'three';

const { clamp } = MathUtils;
const gravity = 9.8;
const airDrag = .55;
const turfDrag = 8.5;
const travel = (drag, seconds) => -Math.expm1(-drag * seconds) / drag;

// Metres and seconds for both ends, in the keeper's own frame. Hysteresis
// prevents a dribble tap from alternating the stance every other frame.
export function guardTier(previous, distance, playerDistance, incoming, urgent) {
  if (urgent || distance < 10 || (incoming > 6.5 && distance < 16)) return 'brace';
  if (previous === 'brace' && (distance <= 12.2 || incoming >= 4.5)) return 'brace';
  if (distance < 17 || playerDistance < 8.5 || (incoming > 3.5 && distance < 22)) return 'alert';
  if (previous !== 'relaxed' && (distance <= 19.5 || playerDistance <= 10.5 || incoming >= 2.2)) return 'alert';
  return 'relaxed';
}

// The gloves, not the pelvis, are the interception point. Solve lateral
// launch speed once. Also limit the total flight + skid, so a late shot
// cannot send the keeper sliding a second goal width past the ball.
export function pushOff(k, lane, seconds, ultimate) {
  const low = k.diveStyle === 'low_collapse';
  const vertical = k.diveStyle === 'two_high';
  const reach = vertical ? .14 : low ? .68 : k.diveStyle === 'mid_catch' ? .56 : .74;
  const t = clamp(seconds, .12, .52);
  const air = (k.diveVy + Math.sqrt(k.diveVy ** 2 + 2 * gravity * k.diveLift)) / gravity;
  const glide = travel(airDrag, air) + Math.exp(-airDrag * air) / turfDrag;
  const need = Math.max(0, Math.abs(lane) - reach);
  const speed = need / (low ? travel(turfDrag, t) : travel(airDrag, t));
  const limit = Math.min(vertical ? 1.5 : ultimate ? 7.4 : 6.6, (need + .37) / glide);
  // Absorb a preceding shuffle in the plant and push slightly *out* of goal.
  k.vel.set(-k.side * (vertical ? .12 : .48), 0,
    Math.sign(lane) * clamp(speed + k.vel.z * Math.sign(lane) * .13, 0, limit));
}

// Integrate the fraction of the frame on each surface. No airborne steering
// or bounce on landing. Return an effective interval for horizontal travel.
export function flightStep(k, dt) {
  const landing = (k.diveVy + Math.sqrt(k.diveVy ** 2 + 2 * gravity * k.diveLift)) / gravity;
  const air = Math.min(dt, Math.max(0, landing));
  const slide = dt - air;
  k.diveLift = Math.max(0, k.diveLift + air * (k.diveVy - .5 * gravity * air));
  k.diveVy -= gravity * air;
  if (landing <= dt) {
    k.diveFloorHit = true;
    k.diveLift = k.diveVy = 0;
  }
  const decay = Math.exp(-airDrag * air - turfDrag * slide);
  const distance = travel(airDrag, air) + Math.exp(-airDrag * air) * travel(turfDrag, slide);
  k.vel.multiplyScalar(decay);
  return distance / decay;
}
