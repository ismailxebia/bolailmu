import { guardTier, pushOff, flightStep } from './keeperMotion.js';
import * as THREE from 'three';
import { resolveCollisions, clampToBounds } from './colliders.js';
import { rollDistance, rollSpeedFor } from './ball.js';
import { SHARK_SPEED } from './sharkShot.js';

const G = 9.8;
// Air time for a freely aimed throw, shared with the projected guide.
export const throwDuration = d => Math.min(2.04, .82 + .055 * d);
export const throwProgress = (t, duration) => Math.expm1(-.05 * duration * t) / Math.expm1(-.05 * duration);
export const throwHeight = (t, duration, start, end) =>
  lerp(start, end, t) + .5 * G * duration * duration * t * (1 - t);
// Aim for the first bounce from the actual hand position, including air drag.
export function launchThrow(ball, target) {
  const dx = target.x - ball.pos.x, dz = target.z - ball.pos.z;
  const t = throwDuration(Math.hypot(dx, dz));
  const scale = .05 / -Math.expm1(-.05 * t);
  ball.vel.set(dx * scale, (ball.R - ball.pos.y) / t + .5 * G * t, dz * scale);
  ball.impact = null;
  return t;
}
const CRADLE_HEIGHT = 1.18;
const CRADLE_REACH = 0.235;
const THROW_RELEASE = 0.68;
const isSlowRoll = (ball) => ball.onGround && ball.speed < 2 && Math.abs(ball.vel.y) < 0.4;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

// Closest points between 3D segments p0->p1 and q0->q1.
// Returns { s, t, distSq, ax, ay, az, bx, by, bz } where s in [0,1] on p, t in [0,1] on q.
function closestSegments(p0x, p0y, p0z, p1x, p1y, p1z, q0x, q0y, q0z, q1x, q1y, q1z) {
  const d1x = p1x - p0x, d1y = p1y - p0y, d1z = p1z - p0z;
  const d2x = q1x - q0x, d2y = q1y - q0y, d2z = q1z - q0z;
  const rx = p0x - q0x, ry = p0y - q0y, rz = p0z - q0z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, t = 0;
  if (a <= 1e-8 && e <= 1e-8) {
    s = 0;
    t = 0;
  } else if (a <= 1e-8) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-8) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > 1e-8 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }
  const ax = p0x + d1x * s, ay = p0y + d1y * s, az = p0z + d1z * s;
  const bx = q0x + d2x * t, by = q0y + d2y * t, bz = q0z + d2z * t;
  const dx = ax - bx, dy = ay - by, dz = az - bz;
  return { s, t, distSq: dx * dx + dy * dy + dz * dz, ax, ay, az, bx, by, bz };
}

// Physically reactive NPC goalkeeper guarding either goal (+1 right, -1 left).
export class Goalkeeper {
  constructor(character, colliders, bounds, field, { side = 1, rng = Math.random } = {}) {
    this.character = character;
    this.colliders = colliders;
    this.bounds = bounds;
    this.field = field;
    this.side = side >= 0 ? 1 : -1;
    this.baseYaw = this.side > 0 ? -Math.PI / 2 : Math.PI / 2;
    this.rng = rng;
    this.radius = 0.34;
    this.pos = character.root.position;
    this.vel = new THREE.Vector3();
    this.yaw = this.baseYaw;
    this.yawRate = 0;
    this.accelFwd = 0;
    this.accelSide = 0;
    this.time = side < 0 ? 1.91 : 0;

    this.state = 'guard';
    this.stateTime = 0;
    this.goalClaimed = false;
    this.reactionTimer = 0;
    this.shotSig = '';
    this.impactCD = 0;
    this.throwCD = 0;
    this.saveCD = 0;
    this.kickCD = 0;

    // Dive / knockback / recovery physics.
    this.diveDir = new THREE.Vector3();
    this.diveSide = 1;
    this.diveStyle = 'full_parry';
    this.kneeSide = -1;
    this.diveTarget = new THREE.Vector3();
    this.diveLift = 0;
    this.diveVy = 0;
    this.diveFloorHit = false;
    this.securedDive = false;
    this.diveRecovery = false;
    this.parryTimer = this.catchReach = 0;
    this.parryDir = new THREE.Vector3(-this.side, 0, 0);
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.torsoYaw = 0;
    this.torsoPitch = 0;
    this.torsoRoll = 0;
    this.recoilSide = 0;
    this.recoilLegs = 0;
    this.recoilAmount = 0;
    this.standUp = 0;

    this.alertTier = 'relaxed';
    this.adjusting = false;

    // Player-matched kick steering state.
    this.kickAim = new THREE.Vector3(-this.side, 0, 0);
    this.kickSide = -1;
    this.kickStartYaw = this.baseYaw;
    this.kickPlayer = null;
    this.kickClose = false;

    // Pickup / hold / throw state.
    this.teammate = null;
    this.outletPlanner = null;
    this.humanDistribution = false;
    this.aiming = false;
    this.orderedThrow = null;
    this.outlet = null;
    this.throwTarget = new THREE.Vector3(0, 0, 0);
    this.holdSpot = new THREE.Vector3();
    this.settledTime = 0;
    this.throwReleased = false;
    this.throwPass = false;
    this.handTarget = new THREE.Vector3();
    this.hasHandTarget = false;
    this.grip = 0;
    this.lowCatch = false;

    // Events & counters (helpful for audio cues & testing).
    this.onImpact = null; // (kind, pos, speed) => void
    this.onGoal = null; // (pos) => void
    this.onSteal = null;
    this.onClear = null;
    this.onThrow = null;
    this.stats = {
      saves: 0,
      catches: 0,
      parries: 0,
      ultimateBlocks: 0,
      ultimateBreakthroughs: 0,
      ultimateGrazes: 0,
      goals: 0,
      steals: 0,
      clearances: 0,
      throws: 0,
    };

    this._capsules = [];
    this._handPos = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._catchStart = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
    this._ballSnap = new THREE.Vector3();
    this._rigState = {
      speed: 0,
      vel: this.vel,
      yawRate: 0,
      accelFwd: 0,
      accelSide: 0,
      look: null,
      mode: 'guard',
      time: 0,
      moveFactor: 0,
      bank: 0,
      bodyPitch: 0,
      bodyRoll: 0,
      bodyLift: 0,
      bodyRate: 14,
      torsoYaw: 0,
      torsoPitch: 0,
      torsoRoll: 0,
      recoilSide: 0,
      recoilLegs: 0,
      recoilAmount: 0,
      standUp: 0,
      diveSide: 1,
      diveStyle: 'full_parry',
      kneeSide: -1,
      parryPush: 0,
      parryDir: null,
      handTarget: null,
      throwPhase: -1,
      throwStyle: 'overarm',
      grip: 0,
      shieldPhase: 0,
    };

    this.reset();
  }

  get homeX() {
    return this.side * (this.field.halfLength - 0.85);
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  get holdingBall() {
    return this.securedDive || this.state === 'resist' || this.state === 'gather' || this.state === 'hold' || (this.state === 'throw' && !this.throwReleased) || (this.state === 'pickup' && this.stateTime > 0.22);
  }

  get inGoalZone() {
    return this.pos.x * this.side > this.field.halfLength - 0.1;
  }

  isBallInOwnGoal(ball) {
    return ball.goalSide === this.side;
  }

  isInSmallBox(x, z, marginX = 1.35, marginZ = 0.9) {
    const F = this.field;
    const sx = x * this.side;
    return sx >= F.halfLength - F.goalAreaDepth - marginX
      && sx <= F.halfLength + 0.05
      && Math.abs(z) <= F.goalAreaHalfWidth + marginZ;
  }

  reset() {
    this.outlet = null;
    this.orderedThrow = null;
    this.aiming = this.securedDive = this.diveRecovery = false;
    this.pos.set(this.homeX, 0, 0);
    this.vel.set(0, 0, 0);
    this.yaw = this.baseYaw;
    this.yawRate = 0;
    this.accelFwd = 0;
    this.accelSide = 0;
    this.state = 'guard';
    this.stateTime = 0;
    this.goalClaimed = false;
    this.reactionTimer = 0;
    this.shotSig = '';
    this.impactCD = 0;
    this.throwCD = 0;
    this.saveCD = 0;
    this.kickCD = 0;
    this.diveLift = 0;
    this.diveVy = 0;
    this.diveFloorHit = false;
    this.diveStyle = 'full_parry';
    this.kneeSide = -1;
    this.parryTimer = this.catchReach = 0;
    this.alertTier = 'relaxed';
    this.adjusting = false;
    this.bodyPitch = this.bodyRoll = 0;
    this.torsoYaw = this.torsoPitch = this.torsoRoll = 0;
    this.recoilSide = this.recoilLegs = this.recoilAmount = this.standUp = 0;
    this.throwReleased = false;
    this.throwPass = false;
    this.throwStyle = 'overarm';
    this.hasHandTarget = false;
    this.grip = 0;
    this.lowCatch = false;
    this._knockHeavy = false;
    this.drivenBack = false;
    this.followRebound = false;
    this.character.root.rotation.y = this.yaw;
    this.character.root.updateMatrixWorld(true);
    this.character.snapFeet();
  }

  // Dead balls and keeper choices allow breathing and gaze only. Never
  // run the predictor, sweep gloves, or change possession on this clock.
  watch(dt, ball, mode = 'relaxed') {
    if (this.state === 'dive' || this.state === 'knockback' || this.state === 'recover') {
      // A shot can miss while the keeper is still in the air.
      this.update(dt, ball, null, null, null, null, false, true);
      return;
    }
    this.time += dt;
    if (this.state === 'knee_scoop') {
      this.character.update(dt, { ...this._rigState, mode: 'knee_scoop', speed: 0, time: this.time, look: ball.pos, scoop: 1 });
    } else this.character.update(dt, { speed: 0, time: this.time, mode, look: ball.pos });
  }

  _setState(next) {
    if (this.state !== next) {
      this.state = next;
      this.stateTime = 0;
    }
  }

  // Navigate around the goalposts instead of walking through side nets or posts.
  _steerTarget(tx, tz, out) {
    const F = this.field;
    const s = this.side;
    const goalX = F.halfLength - 0.12;
    const safeZ = F.goalHalfWidth - 0.52;
    const goalMouthX = s * (F.halfLength - 0.52);
    const targetInside = tx * s > goalX;
    const meInside = this.pos.x * s > goalX;
    if (targetInside && !meInside && Math.abs(this.pos.z) > safeZ) {
      return out.set(goalMouthX, 0, clamp(tz, -safeZ, safeZ));
    }
    if (!targetInside && meInside) {
      if (Math.abs(this.pos.z) > safeZ) return out.set(this.pos.x - s * 0.3, 0, clamp(this.pos.z, -safeZ, safeZ));
      return out.set(goalMouthX, 0, clamp(this.pos.z, -safeZ, safeZ));
    }
    return out.set(tx, 0, tz);
  }

  _moveToward(tx, tz, maxSpeed, accel, dt, faceX = null, faceZ = null, maxTurnRate = 10, slowGain = 5.2) {
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    const wantSpeed = d > 0.05 ? Math.min(maxSpeed, d * slowGain) : 0;
    const vx = d > 1e-4 ? (dx / d) * wantSpeed : 0;
    const vz = d > 1e-4 ? (dz / d) * wantSpeed : 0;
    const dvx = vx - this.vel.x;
    const dvz = vz - this.vel.z;
    const dl = Math.hypot(dvx, dvz);
    const step = accel * dt;
    if (dl > step && dl > 1e-5) {
      this.vel.x += (dvx / dl) * step;
      this.vel.z += (dvz / dl) * step;
    } else {
      this.vel.x = vx;
      this.vel.z = vz;
    }
    const desiredYaw = faceX !== null && faceZ !== null
      ? Math.atan2(faceX - this.pos.x, faceZ - this.pos.z)
      : d > 0.1 ? Math.atan2(dx, dz) : this.yaw;
    const diff = wrap(desiredYaw - this.yaw);
    const turnRate = Math.min(maxTurnRate, 10);
    const turn = clamp(diff * (1 - Math.exp(-dt * Math.min(12, turnRate * 2.2))), -turnRate * dt, turnRate * dt);
    this.yaw = wrap(this.yaw + turn);
    this.yawRate = dt > 0 ? turn / dt : 0;
  }

  _predictGoalCross(ball, isShark, shot) {
    const F = this.field;
    const s = this.side;
    const planeX = s * (F.halfLength - 0.65);
    if (ball.pos.x * s > F.halfLength + 0.2) return null;
    // Anaconda ends its S on the original aim line. Extrapolating a
    // tangent mid-turn makes the keeper dive for a sideline. Once a
    // collision takes over, read the actual deflection as usual.
    const curve = isShark && shot?.kind === 'anaconda' && !shot.clash && !ball.impact;
    const velInto = (curve ? ball.speed * shot.dir.x : ball.vel.x) * s;
    if (velInto <= (isShark ? 4 : 7.5)) return null;
    const dx = (planeX - ball.pos.x) * s;
    if (dx < -0.25) return null;
    // Fast straight-line crossing for airborne/ultimate shots; ground decay for rollers.
    let t = Math.max(0, dx / velInto);
    if (t > (isShark ? 0.95 : 1.05)) return null;
    let z, y;
    if (isShark) {
      z = curve ? shot.origin.z + (planeX - shot.origin.x) * shot.dir.z / shot.dir.x
        : ball.pos.z + ball.vel.z * t;
      y = ball.R;
    } else if (ball.onGround && ball.vel.y <= 0.1) {
      // Grass slows both horizontal axes equally. Intersect the lane in
      // space first, then solve for arrival time using the ball's drag.
      const sp = ball.speed;
      const travel = t * sp;
      const goalZ = ball.pos.z + ball.vel.z * (F.halfLength - ball.pos.x * s) / velInto;
      if (Math.abs(goalZ) > F.goalHalfWidth + ball.R || rollDistance(sp, 1.05) < travel) return null;
      z = ball.pos.z + ball.vel.z * t;
      let end = 1.05;
      for (let i = 0; i < 10; i++) {
        const mid = (t + end) * 0.5;
        if (rollDistance(sp, mid) < travel) t = mid;
        else end = mid;
      }
      y = ball.R;
    } else {
      const drag = Math.exp(-0.05 * t);
      z = ball.pos.z + ball.vel.z * t * ((1 + drag) * 0.5);
      y = Math.max(ball.R, ball.pos.y + ball.vel.y * t - 0.5 * G * t * t);
    }
    // Only react to shots actually on frame (never flop flat for balls sailing wide past the post).
    if (Math.abs(z) > F.goalHalfWidth + 0.32 || y > F.goalHeight + 0.55) return null;
    return { t, dx, x: planeX, y, z };
  }

  _guardPosition(ball, out) {
    const F = this.field;
    const s = this.side;
    const hl = F.halfLength;
    const gw = F.goalHalfWidth;
    const bx = Math.min(ball.pos.x * s, hl - 0.5);
    const bz = ball.pos.z;
    const dist = Math.hypot(hl - bx, bz);
    // Angle-bisector offset scaled down when the ball is close or wide.
    const ratio = clamp(bz / Math.max(dist, 2.2), -1, 1);
    const z = clamp(ratio * (gw - 0.3), -(gw - 0.35), gw - 0.35);
    const stepOff = lerp(0.55, 1.35, smooth(24, 6, dist));
    return out.set(s * (hl - stepOff), 0, z);
  }

  _startDive(pred, isShark, ballSpeed = 16) {
    const dz = pred.z - this.pos.z;
    const dy = pred.y;
    const sideZ = dz >= 0 ? 1 : -1;
    const fX = Math.sin(this.yaw);
    const fZ = Math.cos(this.yaw);
    const lX = fZ;
    const lZ = -fX;
    const latDot = dz * lZ + (pred.x - this.pos.x) * lX;
    this.diveSide = latDot >= 0 ? 1 : -1;

    const absDz = Math.abs(dz);
    const isLow = dy < 0.58;
    const isCenterHigh = absDz <= 0.65 && dy >= 1.1;
    const isCatchableMid = !isShark && !isLow && !isCenterHigh && dy <= 1.38 && ballSpeed < 15.5;
    // Dispatch across all 4 dive styles matching the real goalkeeper poses:
    //  - 'two_high'     : vertical two-handed overhead W-parry;
    //  - 'low_collapse' : Photo 3 flat low ground smother/slide;
    //  - 'mid_catch'    : Photo 1 airborne diagonal two-handed catch (knees tucked);
    //  - 'full_parry'   : Photo 2 full-extension flying horizontal parry (legs scissored).
    this.diveStyle = isCenterHigh
      ? 'two_high'
      : isLow
        ? 'low_collapse'
        : isCatchableMid
          ? 'mid_catch'
          : 'full_parry';

    this.diveDir.set(0, 0, sideZ);
    this.diveTarget.set(pred.x, clamp(dy, 0.16, this.field.goalHeight - 0.1), pred.z);

    // Since applyBodyPivot now lowers resting floorHipY to 0.24m when horizontal,
    // diveLift is true height above the grass!
    const heightNeed = clamp(dy - 0.85, 0, 1.15);
    if (this.diveStyle === 'low_collapse') {
      // Photo 3: collapses straight ONTO the grass (hips ~0.24m), zero levitation!
      this.diveVy = 0.0;
      this.diveLift = 0.0;
      this.bodyPitch = 0.04;
      this.bodyRoll = -this.diveSide * clamp(1.34 + absDz * 0.08, 1.34, 1.44);
    } else if (this.diveStyle === 'mid_catch') {
      // Photo 1: crisp mid-air diagonal catch (~0.55-0.68m hip height, knees tucked).
      this.diveVy = clamp(1.85 + heightNeed * 0.85, 1.65, 2.45);
      this.diveLift = 0.08;
      this.bodyPitch = 0.06;
      this.bodyRoll = -this.diveSide * 1.12;
    } else if (this.diveStyle === 'two_high') {
      // Compact vertical overhead hop (~0.15-0.24m above standing hips).
      this.diveVy = clamp(1.0 + heightNeed * 1.15, 0.85, 2.05);
      this.diveLift = 0.04;
      this.bodyPitch = 0.05;
      this.bodyRoll = 0;
    } else {
      // Photo 2 ('full_parry'): flying horizontal stretch parallel to turf (~0.50-0.68m hip height).
      this.diveVy = clamp(1.85 + heightNeed * 1.1, 1.6, 2.75);
      this.diveLift = 0.08;
      this.bodyPitch = 0.05;
      this.bodyRoll = -this.diveSide * 1.44;
    }
    this.diveFloorHit = false;
    this.torsoYaw = 0;
    this.torsoPitch = 0;
    this.torsoRoll = 0;
    this.handTarget.copy(this.diveTarget);
    this.hasHandTarget = true;
    pushOff(this, dz, pred.t, isShark);
    this._setState('dive');
  }

  _startKnockback(dirX, dirZ, speed, sideBias, heavy = false) {
    const l = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / l;
    const nz = dirZ / l;
    this.vel.set(nx * speed, 0, nz * speed);
    this.diveVy = heavy ? 1.55 : 1.1;
    this.diveLift = Math.max(this.diveLift, 0.06);
    this.diveFloorHit = false;
    // Pitch back away from the hit vector (facing -X, hit toward +X tilts body backward: -pitch!).
    const fX = Math.sin(this.yaw);
    const fZ = Math.cos(this.yaw);
    const frontHit = -(nx * fX + nz * fZ); // +1 when hit straight in chest
    this.bodyPitch = heavy ? clamp(-0.92 * frontHit - 0.25, -1.35, -0.35) : -0.38 * frontHit;
    this.bodyRoll = heavy ? -sideBias * 0.55 : -sideBias * 0.24;
    this.torsoPitch = heavy ? -0.45 : -0.26;
    this.torsoYaw = sideBias * (heavy ? 0.42 : 0.26);
    this.torsoRoll = sideBias * (heavy ? 0.22 : 0.12);
    this.recoilSide = sideBias;
    this.recoilLegs = heavy ? 1 : 0.5;
    this.recoilAmount = heavy ? 1 : 0.72;
    this.standUp = 0;
    this.saveCD = heavy ? 0.65 : 0.35;
    this._setState('knockback');
    this._knockHeavy = heavy;
    this.drivenBack = false;
    this.followRebound = false;
  }

  // Allow time to lower the gloves before a roller arrives. Check the
  // actual ball lane and the last braking step of a keeper coming out.
  _canScoop(ball, controlled) {
    const speed = ball.speed;
    if (this.saveCD > 0 || this.throwCD > 0 || this.kickCD > 0 || speed >= 14.5) return false;
    if (controlled) return false;
    const dx = this.pos.x - ball.pos.x;
    const dz = this.pos.z - ball.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 5 || ball.vel.y > 1.2) return false;
    // Intercept a rolling pickup from the side as well as head-on.
    // Compare its position when the gloves arrive to our braking point.
    if (this.state === 'rush' && ball.onGround && speed < 4) {
      const next = ball.predict(0.25, this._tmp2);
      const x = next.x - this.pos.x - this.vel.x / 11;
      const z = next.z - this.pos.z - this.vel.z / 11;
      const reach = Math.hypot(x, z);
      const ahead = x * Math.sin(this.yaw) + z * Math.cos(this.yaw);
      return reach < 0.36 + 0.06 * Math.min(speed, 1) && ahead >= reach * 0.35;
    }
    if (dx * this.side < 0 || speed < 0.4) return false;
    const approach = (dx * ball.vel.x + dz * ball.vel.z) / Math.max(dist, 0.01);
    if (approach < -0.15) return false;
    if (Math.abs(dx * ball.vel.z - dz * ball.vel.x) > speed * 0.42) return false;
    const brake = Math.max(0, -(dx * this.vel.x + dz * this.vel.z) / Math.max(dist, 0.01)) / 11;
    // Delay the drop when closing a roller at a run. The gloves should
    // reach turf level as the ball arrives, while the last stride brakes.
    const lead = this.state === 'rush' && ball.onGround ? 0.26 : 0.35;
    const travel = ball.onGround ? rollDistance(approach, lead) : approach * lead;
    if (dist > 0.43 + travel + brake * 1.25) return false;
    const t = clamp((dist - brake - 0.4) / Math.max(approach, 0.01), 0, lead);
    return ball.pos.y + ball.vel.y * t - 0.5 * G * t * t < 0.5;
  }

  _enterCatch(ball) {
    // Keep the actual contact point while the keeper gathers the ball.
    this.lowCatch = this.state === 'knee_scoop' || ball.pos.y < 0.62;
    this._catchStart.copy(ball.pos);
    ball.vel.set(0, 0, 0);
    ball.impact = null;
    this.hasHandTarget = true;
    this.grip = 0.12;
    this.stats.saves++;
    this.stats.catches++;
    this.saveCD = 0.5;
    this._prepareThrowTarget();
    // Contact only arrests the ball. Keep integrating the keeper's jump
    // and slide, then rise from the actual landing side with both gloves.
    if (this.state === 'dive') {
      this.securedDive = true;
      this.caughtAt = this.time;
      return;
    }
    this._setState('gather');
    this.bodyPitch = this.bodyRoll = 0;
    this.torsoYaw = this.torsoPitch = this.torsoRoll = 0;
    this.diveLift = 0;
    this.diveVy = 0;
  }

  _prepareThrowTarget() {
    this.orderedThrow = null;
    this.aiming = false;
    this.outlet = null;
    const spread = (this.rng() - 0.5) * 3.4;
    this.throwTarget.set(0, 0, clamp(spread, -this.field.halfWidth * 0.25, this.field.halfWidth * 0.25));
    this.throwStyle = 'overarm';
    this.throwReleased = false;
    this.throwPass = false;
  }

  // Decide once, after settling. Prefer a crisp short pass to an unblocked
  // NPC teammate when the lane is open; otherwise clear toward midfield.
  _chooseThrow(player, teammate = this.teammate) {
    if (this.orderedThrow || this.outletPlanner) {
      const { receiver, target, style } = this.orderedThrow ?? this.outletPlanner(this);
      this.outlet = receiver;
      this.throwPass = !!receiver;
      this.throwStyle = style;
      this.throwTarget.copy(target);
      return;
    }
    const s = this.side;
    if (teammate && !teammate.reaction && !teammate.action) {
      const tx = s * clamp(teammate.pos.x * s - 0.35, 1.5, this.field.halfLength - 2.5);
      const tz = clamp(teammate.pos.z, -this.field.halfWidth + 1.8, this.field.halfWidth - 1.8);
      const pdx = tx - this.pos.x;
      const pdz = tz - this.pos.z;
      const pdist = Math.hypot(pdx, pdz);
      const inPlay = teammate.pos.x * s > 0 && teammate.pos.x * s < this.field.halfLength - 2.0
        && Math.abs(teammate.pos.z) < this.field.halfWidth - 1.5;
      const maxPass = Math.min(18, this.field.halfLength * 0.72);
      if (inPlay && pdist >= 4.0 && pdist <= maxPass) {
        const pfx = pdx / pdist;
        const pfz = pdz / pdist;
        let blocked = false;
        if (player) {
          const px = player.pos.x - this.pos.x;
          const pz = player.pos.z - this.pos.z;
          const along = clamp(px * pfx + pz * pfz, 0, pdist);
          const lane = Math.hypot(px - along * pfx, pz - along * pfz);
          const distToMate = Math.hypot(player.pos.x - tx, player.pos.z - tz);
          const distToKeeper = Math.hypot(px, pz);
          blocked = lane < 2.2 || distToMate < 3.0 || (distToKeeper < 3.5 && along > 0.2);
        }
        if (!blocked) {
          this.throwPass = true;
          this.throwStyle = pdist <= 14.5 ? 'roll' : 'overarm';
          this.throwTarget.set(tx, 0, tz);
          return;
        }
      }
    }
    const dx = this.throwTarget.x - this.pos.x;
    const dz = this.throwTarget.z - this.pos.z;
    const toCenter = Math.hypot(dx, dz);
    if (toCenter < 7) return;
    const exit = s * (this.field.halfLength - this.field.penaltyDepth);
    const distance = clamp(((this.pos.x - exit) * s + 3) * toCenter / Math.max(1, -dx * s), 6.5, 11.5);
    const fx = dx / toCenter, fz = dz / toCenter;
    let space = 1;
    if (player) {
      const x = player.pos.x - this.pos.x, z = player.pos.z - this.pos.z;
      const along = clamp(x * fx + z * fz, 0, distance);
      const lane = Math.hypot(x - along * fx, z - along * fz);
      space = smooth(3, 7, Math.hypot(x, z)) * smooth(1.6, 3.8, lane);
    }
    if (this.rng() < 0.45 * space) {
      this.throwStyle = 'roll';
      this.throwTarget.set(this.pos.x + fx * distance, 0, this.pos.z + fz * distance);
    }
  }

  _releaseThrow(ball) {
    ball.clearGoal();
    this.throwReleased = true;
    const dx = this.throwTarget.x - ball.pos.x;
    const dz = this.throwTarget.z - ball.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    this.flightTime = this.throwStyle === 'roll' ? 2.6 : 1.85;
    if (this.throwStyle === 'roll') {
      // Release just above the grass. Let gravity cover the last centimeters
      // and account for that free travel before grass friction takes over.
      const fallTime = Math.sqrt(2 * Math.max(0, ball.pos.y - ball.R) / G);
      const speed = rollSpeedFor(dist, this.throwPass ? 2.6 : 4) / (1 + 0.85 * fallTime);
      ball.vel.set(dx / dist * speed, 0, dz / dist * speed);
    } else if (this.orderedThrow) {
      // The manual marker denotes the first bounce. Solve from the actual
      // palm at release, including the airborne drag used by Ball.update.
      this.flightTime = launchThrow(ball, this.throwTarget);
    } else {
      // First landing ~74% of the way to center, with room for bounce and roll.
      const airDist = dist * 0.74;
      const T = clamp(airDist / 10.8, 0.9, 1.72);
      const vh = clamp(airDist / T, 7.5, 16.5);
      const vy = clamp((ball.R - ball.pos.y + 0.5 * G * T * T) / T, 4.2, 8.2);
      ball.vel.set(dx / dist * vh, vy, dz / dist * vh);
    }
    ball.impact = null;
    this.throwCD = 0.85;
    this.saveCD = 0.45;
    this.stats.throws++;
    this.onThrow?.(ball.pos, ball.vel);
  }

  _startClearanceKick(ball, player) {
    // Choose an open clearance lane away from the striker (angle wide past a close presser).
    const playerClose = player && Math.hypot(player.pos.x - ball.pos.x, player.pos.z - ball.pos.z) < 2.1;
    const dodgeSide = playerClose ? (player.pos.z >= ball.pos.z ? -1 : 1) : (this.rng() < 0.5 ? -1 : 1);
    let targetX = -this.side * 1.5;
    let targetZ = clamp((this.rng() - 0.5) * 4.5, -this.field.halfWidth * 0.45, this.field.halfWidth * 0.45);
    if (playerClose) {
      targetX = this.side * (this.field.halfLength - Math.min(this.field.halfLength, 14));
      targetZ = clamp(dodgeSide * this.field.halfWidth * 0.85, -this.field.halfWidth * 0.85, this.field.halfWidth * 0.85);
    }
    const dx = targetX - ball.pos.x;
    const dz = targetZ - ball.pos.z;
    const dl = Math.hypot(dx, dz) || 1;
    const aimX = dx / dl;
    const aimZ = dz / dl;
    // Choose natural kicking leg from ball lateral offset, identical to player.js.
    const fX = Math.sin(this.yaw);
    const fZ = Math.cos(this.yaw);
    const lateral = (ball.pos.x - this.pos.x) * fZ - (ball.pos.z - this.pos.z) * fX;
    const left = lateral > 0.03;
    this.kickAim.set(aimX, 0, aimZ);
    this.kickSide = left ? 1 : -1;
    this.kickStartYaw = this.yaw;
    this.kickPlayer = player;
    this.kickClose = !!playerClose;
    this.kickCD = 0.9;
    this.throwCD = 0.5;
    this._setState('kick_clear');

    const started = this.character.kick((contact) => {
      const dist = Math.hypot(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
      if ((contact || dist < 0.78) && ball.pos.y < 1.15) {
        if (player && player.hasBall) {
          player.hasBall = false;
          player.touchPlan = null;
          player.touchCD = 0.65;
        }
        const power = clamp(15.5 + (this.field.halfLength - 20) * 0.45, 14.5, 19.5);
        const lift = playerClose ? 5.9 : 4.35;
        ball.kick(aimX, aimZ, power, lift);
        this.stats.clearances++;
        this.onClear?.(ball.pos, ball.vel);
      }
    }, ball, { left, power: 0.92, speed: this.speed });

    if (!started) {
      this._setState('guard');
    }
  }

  // All three ultimates have the same contact beat. Remember the pose
  // *before* switching states so a flying save can never pop to a kneel.
  beginResistance(ball, clash) {
    clash.diving = this.state === 'dive';
    clash.low = !clash.diving && clash.point.y < .53;
    this._setState('resist');
    ball.pos.copy(clash.point);
    ball.impact = null; // Discard a later net hit from this same swept step.
    ball.vel.set(0, 0, 0);
    this.vel.set(0, 0, 0);
  }

  _resolveShark(ball, shot) {
    const { through, sideBias, relSpeed, isFingertipGraze, radius } = shot.clash;
    shot.clash.releasedAt = shot.clash.age;
    const contactPos = this._ballSnap.copy(ball.pos);
    // The nose stops at the compressed gloves even if the ball slips free.
    if (shot.kind === 'anaconda') shot.clash.releasePoint = contactPos.clone();
    if (through) {
      const power = (shot.breakthroughChance - 0.5) * 2;
      // Let it slip off one glove. The keeper rolls the other way,
      // leaving a lane for the ball instead of clipping through his hips.
      const dx = this.field.halfLength - this.side * contactPos.x;
      const crossZ = contactPos.z + dx * shot.dir.z / Math.max(Math.abs(shot.dir.x), 0.001);
      // Leave a shot already headed for a corner on its original line.
      const room = this.field.goalHalfWidth - Math.abs(crossZ);
      // The shark always slips past on the near side, so he is thrown clear of
      // the lens instead of falling in front of the ball it follows.
      const way = shot.kind === 'anaconda' ? Math.sign(shot.dir.z) || sideBias : 1;
      const slip = way * smooth(0.32, 1.2, room);
      // Restore the full ground drive, keeping its small sideways deflection.
      let line = shot.dir.z / Math.max(Math.abs(shot.dir.x), 0.001) + slip * 0.37;
      // Well inside the near upright, which would stand in front of it.
      if (shot.kind !== 'anaconda') line = Math.min(line, (this.field.goalHalfWidth * 0.48 - contactPos.z) / (dx + this.field.goalDepthBottom));
      ball.launch(shot.dir.x, line * Math.abs(shot.dir.x), shot.speed ?? SHARK_SPEED, 0.65);
      this.stats.ultimateBreakthroughs++;
      this._startKnockback(this.side * Math.max(0.6, Math.abs(shot.dir.x)), shot.dir.z * 0.52 - slip * 0.26,
        lerp(4.8, 7.6, power), sideBias, true);
      this.diveVy = lerp(1.8, 2.35, power);
      this.drivenBack = true;
      this.onImpact?.('ultimate_breakthrough', contactPos, relSpeed);
    } else if (isFingertipGraze) {
      // Ball blasts past/through stretched fingertips, losing power and deflecting slightly.
      const sp = shot.clash.speed * 0.62;
      const baseAngle = shot.clash.angle;
      const deflect = (contactPos.z >= this.pos.z ? 1 : -1) * 0.18;
      ball.vel.set(Math.cos(baseAngle + deflect) * sp, 1.35, Math.sin(baseAngle + deflect) * sp);
      ball.pos.copy(contactPos).addScaledVector(shot.dir, ball.R * 0.8);
      ball.impact = contactPos.clone();
      this.impactCD = 0.25;
      this.stats.ultimateGrazes++;
      this._startKnockback(shot.dir.x * 0.65, shot.dir.z + (contactPos.z >= this.pos.z ? 0.85 : -0.85), 4.2, sideBias, true);
      this.onImpact?.('ultimate_graze', contactPos, relSpeed);
    } else {
      // Absorb most of the impulse in the fall. The ball is still live:
      // it bounces out in front and either player can get there first.
      const sideKick = clamp((contactPos.z - this.pos.z) * 1.4, -0.7, 0.7);
      const parryDirX = -0.82 * this.side;
      const parryDirZ = sideKick + (Math.abs(sideKick) < 0.15 ? 0.28 * sideBias : 0);
      const pl = Math.hypot(parryDirX, parryDirZ);
      const parrySpeed = clamp(relSpeed * 0.095, 3.1, 3.8);
      ball.vel.set((parryDirX / pl) * parrySpeed, 1.8, (parryDirZ / pl) * parrySpeed);
      ball.pos.set(contactPos.x - this.side * (ball.R + radius + 0.06), Math.max(ball.R, contactPos.y), contactPos.z);
      ball.impact = contactPos.clone();
      this.impactCD = 0.35;
      this.parryTimer = 0.24;
      this.parryDir.copy(ball.vel).normalize();
      this.stats.saves++;
      this.stats.ultimateBlocks++;
      this._startKnockback(shot.dir.x, shot.dir.z * 0.6 + sideKick * 0.35, 3.25, sideBias, true);
      this.followRebound = true;
      this.onImpact?.('ultimate_block', contactPos, relSpeed);
    }
  }

  // Swept continuous collision test against every live skeleton bone capsule.
  _collideBall(dt, ball, shot, prevBallPos) {
    if (this.securedDive) return false;
    if (this.throwCD > 0 || this.impactCD > 0 || this.drivenBack) return false;
    if (this.state === 'gather' || this.state === 'hold' || this.state === 'pickup' || this.state === 'throw' || this.state === 'retrieve_goal' || this.state === 'slump') return false;
    if (this.state === 'kick_clear' && this.character.kicking) return false;
    if (shot && shot.stage === 'windup') return false;

    const isShark = !!(shot && shot.stage === 'flight');
    // Woodwork wins unless this step crossed the line. A swept save
    // in front of the line may precede a later net impact.
    if (isShark && ((ball.impact && !ball.goalSide) || shot.clash)) return false;
    // During a deliberate pickup a trailing boot may sweep through the
    // collision margin as the keeper plants. Only gloves can claim a
    // resting ball. Incoming rollers still collide with shins normally.
    const pickingUp = !isShark && isSlowRoll(ball)
      && (this.state === 'rush' || this.state === 'knee_scoop');
    if (pickingUp && this.state === 'rush') return false;
    const p0 = prevBallPos || ball.pos;
    const p1 = ball.pos;
    // Broad phase includes both endpoints so a fast shot cannot tunnel
    // through a diving keeper even if neither endpoint is within reach.
    if (Math.max(p0.x, p1.x) < this.pos.x - 3 || Math.min(p0.x, p1.x) > this.pos.x + 3
      || Math.max(p0.z, p1.z) < this.pos.z - 3 || Math.min(p0.z, p1.z) > this.pos.z + 3) return false;
    const capsules = this.character.getCapsules(this._capsules);
    let best = null;
    let bestCap = null;
    for (let i = 0; i < capsules.length; i++) {
      const c = capsules[i];
      if (pickingUp && c.zone !== 'glove') continue;
      // Use the palm for scooping. The larger dive capsules would otherwise
      // stop a slow ball before it got to the keeper's fingers.
      const palm = !isShark && c.zone === 'glove' && this.state === 'knee_scoop'
        ? this.character.getHandPos(c.side, this._handPos) : null;
      const hit = closestSegments(
        p0.x, p0.y, p0.z,
        p1.x, p1.y, p1.z,
        palm?.x ?? c.ax, palm?.y ?? c.ay, palm?.z ?? c.az,
        palm?.x ?? c.bx, palm?.y ?? c.by, palm?.z ?? c.bz,
      );
      const minD = ball.R + (palm ? 0.085 : c.r);
      // The wrist and palm often touch in the same tick, especially at 20 fps.
      if (hit.distSq <= minD * minD && (!best || hit.s < best.s || (palm && hit.s === best.s))) {
        best = hit;
        bestCap = c;
      }
    }
    if (!best || !bestCap || !ball.interceptAt(best.ax)) return false;

    // Contact point and outward surface normal.
    let nx = best.ax - best.bx;
    let ny = best.ay - best.by;
    let nz = best.az - best.bz;
    let nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-4) {
      nx = -Math.sign(ball.vel.x || 1);
      ny = 0.15;
      nz = 0;
      nl = Math.hypot(nx, ny, nz);
    }
    nx /= nl; ny /= nl; nz /= nl;

    // Ensure shots coming into the guarded goal reflect outward (-side) rather than popping behind the keeper.
    const s = this.side;
    if (ball.vel.x * s > 2 && nx * s > -0.2) {
      nx = -s * (Math.abs(nx) + 0.55);
      nl = Math.hypot(nx, ny, nz);
      nx /= nl; ny /= nl; nz /= nl;
    }

    const rvx = ball.vel.x - this.vel.x;
    const rvy = ball.vel.y;
    const rvz = ball.vel.z - this.vel.z;
    const relSpeed = Math.hypot(rvx, rvy, rvz);
    const contactPos = this._ballSnap.set(best.ax, Math.max(ball.R, best.ay), best.az);

    if (isShark) {
      const lateralOffset = Math.abs(contactPos.z - this.pos.z);
      const isFingertipGraze = (bestCap.zone === 'glove' || bestCap.zone === 'arm') && this.state === 'dive' && lateralOffset > 0.58;
      const sideBias = bestCap.side !== 0 ? bestCap.side : (contactPos.z >= this.pos.z ? -1 : 1);
      // One roll per contact. Save the incoming tangent for a glancing
      // deflection after the ball has been held still between the gloves.
      shot.clash = {
        point: contactPos.clone(), age: 0, releasedAt: null,
        through: this.rng() < shot.breakthroughChance,
        speed: ball.speed, angle: Math.atan2(ball.vel.z, ball.vel.x),
        sideBias, relSpeed, isFingertipGraze, radius: bestCap.r,
      };
      this.beginResistance(ball, shot.clash);
      this.onImpact?.('ultimate_contact', contactPos, relSpeed);
      return true;
    }

    // Normal shot or loose ball.
    const inFront = contactPos.x * s < ball.goalLine;
    const low = contactPos.y < 0.62;
    const glove = bestCap.zone === 'glove';
    const receiving = this.state === 'knee_scoop' || this.state === 'dive';
    // A leg block is a deflection. Only lowered gloves can secure a roller.
    const catchable = inFront && relSpeed < 14.5
      && (low ? receiving && glove && this.character.getHandPos(bestCap.side, this._handPos).y < contactPos.y + 0.20
        : glove || bestCap.zone === 'arm' || bestCap.zone === 'torso')
      && this.state !== 'knockback' && this.state !== 'recover';
    if (catchable && !this.isBallInOwnGoal(ball)) {
      ball.pos.copy(contactPos);
      this._enterCatch(ball);
      this.impactCD = 0.25;
      this.onImpact?.('catch', contactPos, relSpeed);
      return true;
    }

    // Physical parry / deflection (capped upward pop + active punch away from goal on front hits).
    const incomingInto = ball.vel.x * s;
    const vn = rvx * nx + rvy * ny + rvz * nz;
    const e = relSpeed > 12 ? 0.46 : 0.34;
    if (vn < 0) {
      ball.vel.x -= (1 + e) * vn * nx;
      ball.vel.y = Math.max(ball.vel.y - (1 + e) * vn * ny, relSpeed > 10 ? 1.8 : ball.vel.y);
      ball.vel.z -= (1 + e) * vn * nz;
    } else {
      ball.vel.x = nx * Math.max(6, relSpeed * 0.4);
      ball.vel.z = nz * Math.max(2, relSpeed * 0.35);
    }
    const dampOut = relSpeed > 15 ? 0.78 : 0.88;
    ball.vel.x *= dampOut;
    ball.vel.z *= dampOut;
    ball.vel.y = clamp(ball.vel.y, -2.5, 6.4);
    if (incomingInto > 4.5 && inFront && ball.vel.x * s > -3.5) {
      ball.vel.x = -s * clamp(relSpeed * 0.34, 4.2, 11.5);
    }
    ball.pos.set(
      best.bx + nx * (bestCap.r + ball.R + 0.025),
      Math.max(ball.R, best.by + ny * (bestCap.r + ball.R + 0.025)),
      best.bz + nz * (bestCap.r + ball.R + 0.025),
    );
    ball.impact = contactPos.clone();
    this.impactCD = 0.22;
    this.parryTimer = 0.22;
    this.parryDir.copy(ball.vel).normalize();
    this.stats.saves++;
    this.stats.parries++;

    const sideBias = bestCap.side !== 0 ? bestCap.side : (contactPos.z >= this.pos.z ? -1 : 1);
    if (relSpeed > 16.5 && this.state !== 'dive') {
      this._startKnockback(rvx, rvz, clamp(relSpeed * 0.16, 1.8, 3.6), sideBias, relSpeed > 24);
    } else if (this.state === 'dive') {
      // Mid-dive recoil nudges keeper slightly backward from ball impulse.
      this.vel.x += clamp(rvx * 0.1, -1.5, 2.2);
      this.torsoYaw = sideBias * 0.3;
    }
    this.onImpact?.('parry', contactPos, relSpeed);
    return true;
  }

  update(dt, ball, player, shot = null, prevBallPos = null, fire = null, awaitingKickoff = false, deadBall = false) {
    if (dt <= 0) return;
    this.time += dt;
    this.stateTime += dt;
    this.impactCD = Math.max(0, this.impactCD - dt);
    this.throwCD = Math.max(0, this.throwCD - dt);
    this.saveCD = Math.max(0, this.saveCD - dt);
    this.kickCD = Math.max(0, this.kickCD - dt);
    this.parryTimer = Math.max(0, this.parryTimer - dt);

    const s = this.side;
    const prevVx = this.vel.x;
    const prevVz = this.vel.z;
    const allowBallCollide = !deadBall && !fire?.attacking && !ball.goalEntry?.held;
    const fireFlight = fire?.stage === 'flight';
    const isSharkFlight = !!(shot && shot.stage === 'flight' && shot.dir.x * s > 0.2);
    const isSharkWindup = !!(shot && shot.stage === 'windup' && shot.dir.x * s > 0.2);

    // Judge the race before contact, including low balls slowing down
    // between the six-yard line and the edge of the penalty area.
    const goalX = this.field.halfLength;
    const edgeX = goalX - this.field.penaltyDepth;
    const rolling = ball.onGround && Math.abs(ball.vel.y) < 0.4;
    const ahead = rolling && ball.speed > 0.05 ? ball.predict(0.32, this._tmp2) : ball.pos;
    const inBox = ball.pos.x * s >= edgeX && ball.pos.x * s <= goalX
      && Math.abs(ball.pos.z) <= this.field.penaltyHalfWidth;
    const entering = ahead.x * s >= edgeX && ahead.x * s <= goalX
      && Math.abs(ahead.z) <= this.field.penaltyHalfWidth && ball.pos.x * s <= goalX;
    const strikerDist = player ? Math.hypot(player.pos.x - ball.pos.x, player.pos.z - ball.pos.z) : Infinity;
    // A defender carrying the ball out of our box is neither a striker nor a loose ball.
    const friendly = this.teammate?.hasBall
      && Math.hypot(this.teammate.pos.x - ball.pos.x, this.teammate.pos.z - ball.pos.z) < 1.8;
    const controlled = fire?.stage === 'windup' || friendly || (player?.hasBall && strikerDist < 1.8);
    if ((friendly || fire?.attacking) && (this.state === 'rush' || this.state === 'knee_scoop')) this._setState('guard');
    const slowRoll = isSlowRoll(ball);
    // Read the next stride at the box edge. Keep guarding if the attacker
    // will get there first, or a faster shot is due at the goal shortly.
    const slowing = rolling && ball.speed < 10.5
      && rollDistance(ball.speed, 1.05) < goalX - 0.65 - ball.pos.x * s;
    const loose = (inBox || entering) && !controlled && !ball.goalSide && (ball.speed < 7.5 || slowing)
      && ball.pos.y < 0.6 && ball.vel.y < 1.2
      && Math.hypot(ahead.x - this.pos.x, ahead.z - this.pos.z)
        < (player ? Math.hypot(ahead.x - player.pos.x, ahead.z - player.pos.z) : Infinity);
    if (loose && (this.state === 'guard' || this.state === 'brace') && !isSharkWindup && !isSharkFlight
      && this.saveCD <= 0 && this.kickCD <= 0 && this.throwCD <= 0) {
      this._setState('rush');
    }

    // 1. Check continuous ball <-> keeper contact right away (prevents 38 m/s tunneling).
    const fireContact = fire?.clash?.keeper === this && fire.resisting;
    if (this.state === 'resist') {
      if (!fireContact && !shot?.resisting) {
        this.torsoPitch = this.torsoRoll = 0;
        this._setState('guard');
      } else if (!fireContact && shot.pressure >= 1 - 1e-6) {
        this._resolveShark(ball, shot);
      }
    } else if (allowBallCollide) {
      this._collideBall(dt, ball, shot, prevBallPos);
    }

    // 2. Detect goal conceded in the guarded goal!
    const inOwnGoal = this.isBallInOwnGoal(ball);
    // Fire Tornado sweeps the newly posed gloves after this update.
    // Delay credit until that sweep has had a chance to stop the ball.
    if (!this.holdingBall && inOwnGoal && !fireFlight) {
      if (!this.goalClaimed) {
        this.goalClaimed = true;
        this.stats.goals++;
        this.onGoal?.(ball.pos);
      }
      if (
        !isSharkFlight
        && this.state !== 'slump'
        && this.state !== 'retrieve_goal'
        && this.state !== 'pickup'
        && this.state !== 'knockback'
        && this.state !== 'recover'
        && this.state !== 'dive'
      ) {
        this.vel.multiplyScalar(0.5);
        this.bodyPitch = this.bodyRoll = 0;
        this._setState('slump');
      }
    } else if (!inOwnGoal && !this.holdingBall && this.state !== 'retrieve_goal' && this.state !== 'slump') {
      this.goalClaimed = false;
    }

    const ballDist = Math.hypot(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
    let rigMode = 'relaxed';
    let throwPhase = -1;
    let handTarget = null;
    this.hasHandTarget = false;

    let scoop = 0;
    let fall = 0;
    let getUp = 0;
    let rise = 0;
    const secured = this.securedDive;
    if (this.followRebound && (controlled || isSharkWindup || inOwnGoal || ball.speed > 5
      || ball.pos.x * s < this.field.halfLength - this.field.penaltyDepth
      || Math.abs(ball.pos.z) > this.field.penaltyHalfWidth)) {
      this.followRebound = false;
    }
    if ((this.state === 'guard' || this.state === 'brace' || this.state === 'rush')
      && inBox && allowBallCollide && !isSharkWindup && !isSharkFlight && this._canScoop(ball, controlled)) {
      this.kneeSide = (ball.pos.z >= this.pos.z ? -1 : 1) * s;
      this.followRebound = false;
      this._setState('knee_scoop');
    }

    let moveTime = dt;
    let gloveReach = 0;
    // 3. State machine update.
    if (this.state === 'resist') {
      const { dir, clash } = fireContact ? fire : shot;
      const { point, sideBias, diving, low } = clash;
      const t = fireContact ? fire.clashPressure : shot.pressure;
      rigMode = diving ? 'dive' : low ? 'knee_scoop' : 'brace';
      scoop = low ? 1 : 0;
      gloveReach = !diving && !low ? 1 : 0;
      // Compress the last few centimetres into both gloves, then yield
      // under load. Keep the ball on the incoming line and outside the net.
      const gap = this._tmp.subVectors(this.pos, point).dot(dir);
      const room = (this.field.halfLength - this.side * point.x) / Math.max(.001, Math.abs(dir.x));
      const press = Math.min(Math.max(0, room), clamp(gap - .43, 0, .23) * smooth(0, .24, t)
        + .075 * smooth(.15, 1, t));
      ball.pos.copy(point).addScaledVector(dir, press);
      ball.pos.y = Math.max(ball.R, point.y + (low ? .075 * smooth(0, .3, t) : 0) + .012 * Math.sin(28 * t));
      if (!fireContact) ball.mesh.rotateOnWorldAxis(this._tmp.set(dir.z, 0, -dir.x), dt * (17 + 14 * t));
      if (!diving && gap > .1) {
        const yaw = Math.atan2(point.x - this.pos.x, point.z - this.pos.z);
        this.yaw = wrap(this.yaw + clamp(wrap(yaw - this.yaw), -4 * dt, 4 * dt));
      }
      this.vel.copy(dir).multiplyScalar(.32 * smooth(.3, 1, t));
      this.torsoPitch = 0.13 * Math.sin(t * Math.PI) - 0.12 * t;
      this.torsoRoll = sideBias * (0.058 * Math.sin(30 * t) + 0.08 * t);
      this.grip = lerp(diving && fireContact ? .85 : .28, .94, smooth(0, .45, t));
      this.hasHandTarget = true;
      handTarget = this.handTarget.copy(ball.pos);
    } else if (this.state === 'dive') {
      rigMode = 'dive';
      handTarget = this.handTarget;
      moveTime = flightStep(this, dt);
      // Track ball in dive lane (clamped so outstretched arm sweeps right onto the shot).
      if (!secured && !fireFlight && !this.diveFloorHit && ball.pos.x * s < this.field.halfLength + 0.5) {
        const yMax = this.diveStyle === 'low_collapse' ? 0.56 : this.field.goalHeight;
        const minX = this.pos.x - (s > 0 ? 0.55 : 0.45);
        const maxX = this.pos.x + (s > 0 ? 0.45 : 0.55);
        this.handTarget.lerp(
          this._tmp.set(
            clamp(ball.pos.x, minX, maxX),
            clamp(ball.pos.y, 0.16, yMax),
            clamp(ball.pos.z, this.pos.z - 1.3, this.pos.z + 1.3),
          ),
          clamp(dt * 12, 0, 1),
        );
      }
      if (this.diveFloorHit && this.diveLift === 0 && this.stateTime > .30 && (this.speed < 1.1 || this.stateTime > .64)) {
        this.diveRecovery = true;
        this.landingRoll = this.bodyRoll;
        this._setState('recover');
      }
    } else if (this.state === 'knee_scoop') {
      rigMode = 'knee_scoop';
      scoop = 1;
      this.vel.multiplyScalar(Math.exp(-dt * 11));
      // Stay facing the play if the ball has already passed the feet.
      if (slowRoll || ball.pos.x * s < this.pos.x * s - 0.22) {
        const yaw = Math.atan2(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
        this.yaw = wrap(this.yaw + clamp(wrap(yaw - this.yaw), -2 * dt, 2 * dt));
      }
      this.handTarget.set(
        slowRoll ? ball.pos.x : this.pos.x + s * clamp((ball.pos.x - this.pos.x) * s, -0.39, 0.1),
        clamp(ball.pos.y, ball.R, 0.47),
        clamp(ball.pos.z, this.pos.z - 0.42, this.pos.z + 0.42),
      );
      handTarget = this.handTarget;
      this.hasHandTarget = true;
      this.grip = 0.12;
      if (this.stateTime >= 0.8 || (!slowRoll && ball.pos.x * s > this.pos.x * s + 0.22) || (!isSharkFlight && !isSharkWindup && ballDist > 5)) {
        this._setState('guard');
      }
    } else if (this.state === 'knockback') {
      rigMode = 'knockback';
      this.diveVy -= G * dt;
      this.diveLift = Math.max(0, this.diveLift + this.diveVy * dt);
      this.diveFloorHit = this.diveLift === 0;
      this.vel.multiplyScalar(Math.exp(-dt * (this.diveFloorHit ? 6.2 : 0.85)));
      if (this._knockHeavy) {
        // On a breakthrough, rotate fastest as the gloves give way. The
        // regular rebound leaves the keeper time to brace before falling.
        const thrown = this.drivenBack && shot?.kind === 'anaconda';
        fall = thrown ? 1 - (1 - clamp((this.stateTime + dt) / .25, 0, 1)) ** 2
          : smooth(0, .36, this.stateTime + dt);
        this.bodyPitch = -0.20 - 1.24 * fall;
        this.bodyRoll = -this.recoilSide * (0.14 + 0.22 * Math.sin(fall * Math.PI));
        this.torsoPitch = 0.15 * fall;
        this.torsoYaw = this.recoilSide * 0.16 * (1 - fall);
        this.torsoRoll = 0;
        if (this.stateTime >= 0.75 && this.diveFloorHit) this._setState('recover');
      } else if (this.stateTime >= 0.48) {
        this.bodyPitch = this.bodyRoll = 0;
        this.torsoYaw = this.torsoPitch = this.torsoRoll = 0;
        this.recoilLegs = 0;
        this._setState('recover');
      }
    } else if (this.state === 'recover' && this.diveRecovery) {
      rigMode = 'rise';
      this.vel.multiplyScalar(Math.exp(-dt * 9));
      const high = this.diveStyle === 'two_high';
      rise = Math.min(1, this.stateTime / (high ? .46 : .95));
      const push = smooth(.15, .68, rise);
      const bend = push * (1 - smooth(.62, .98, rise));
      this.bodyRoll = this.landingRoll * (1 - push);
      this.bodyPitch = .05 * (1 - push);
      this.torsoPitch = (high ? .16 : .34) * bend;
      this.torsoYaw = this.diveSide * (high ? 0 : .21) * bend;
      this.kneeSide = this.diveSide;
      if (rise >= 1) {
        this.diveRecovery = this.securedDive = false;
        if (secured) {
          this.holdSpot.copy(this.pos);
          if (this.inGoalZone) this.holdSpot.x = s * (goalX - 1.6);
          this.settledTime = 0;
          this._setState('hold');
        } else this._setState(inOwnGoal ? 'slump' : this.followRebound ? 'rush' : 'guard');
      }
    } else if (this.state === 'recover') {
      rigMode = 'recover';
      this.vel.multiplyScalar(Math.exp(-dt * 8));
      this.diveLift *= Math.exp(-dt * 12);
      const duration = this._knockHeavy ? 1.22 : 0.44;
      if (this._knockHeavy) {
        fall = 1;
        getUp = Math.min(this.stateTime / duration, 1);
        const sit = smooth(0.04, 0.55, getUp);
        const push = smooth(0.38, 0.7, getUp);
        const rise = smooth(0.62, 0.98, getUp);
        this.bodyPitch = -1.44 * (1 - sit);
        this.bodyRoll = -this.recoilSide * (0.14 + 0.23 * sit) * (1 - push);
        this.torsoPitch = (0.15 + 0.41 * sit) * (1 - rise);
        this.torsoYaw = this.recoilSide * 0.35 * sit * (1 - push);
        this.recoilAmount = 1 - smooth(0.55, 0.92, getUp);
      } else {
        this.standUp = 0.45 * (1 - smooth(0, 0.42, this.stateTime));
        this.recoilAmount = 0.35 * (1 - smooth(0, 0.32, this.stateTime));
      }
      if (this.stateTime >= duration) {
        this.standUp = this.recoilAmount = this.recoilLegs = 0;
        this._knockHeavy = false;
        this.drivenBack = false;
        this._setState(inOwnGoal ? 'slump' : this.followRebound ? 'rush' : 'guard');
      }
    } else if (this.state === 'slump') {
      rigMode = 'slump';
      this.vel.multiplyScalar(Math.exp(-dt * 7));
      if (!this.isBallInOwnGoal(ball) && this.stateTime > 0.25) {
        this.goalClaimed = false;
        this._setState('guard');
      } else if (this.stateTime >= 0.5 && !ball.goalEntry?.held) {
        this._setState('retrieve_goal');
      }
    } else if (this.state === 'retrieve_goal') {
      rigMode = 'run';
      if (!this.isBallInOwnGoal(ball) && ball.pos.x * s < this.field.halfLength - 0.5) {
        // Ball was reset or bounced back out into play.
        this.goalClaimed = false;
        this._setState('guard');
      } else {
        const steer = this._steerTarget(ball.pos.x, ball.pos.z, this._tmp);
        this._moveToward(steer.x, steer.z, 4.4, 14, dt, ball.pos.x, ball.pos.z);
        if (ballDist < 0.58 && ball.pos.y < 0.95 && ball.speed < 4.5) {
          this.vel.multiplyScalar(0.2);
          ball.vel.set(0, 0, 0);
          ball.impact = null;
          this.grip = 0;
          this._catchStart.copy(ball.pos);
          this._setState('pickup');
        }
      }
    } else if (this.state === 'pickup' || this.state === 'gather') {
      const pickup = this.state === 'pickup';
      const low = pickup || this.lowCatch;
      rigMode = low ? 'pickup' : 'gather';
      this.vel.multiplyScalar(Math.exp(-dt * 13));
      const t = this.stateTime;
      if (pickup) {
        const pickYaw = Math.atan2(this._catchStart.x - this.pos.x, this._catchStart.z - this.pos.z);
        this.yaw = wrap(this.yaw + wrap(pickYaw - this.yaw) * (1 - Math.exp(-dt * 10)));
      }
      // Close both gloves first, tuck the ball in, then rise with it.
      const secure = pickup ? 0.36 : low ? 0.14 : 0.035;
      const end = secure + (low ? 0.70 : 0.32);
      const lift = smooth(secure, end, t);
      const tuck = smooth(pickup ? 0.28 : 0, secure + (low ? 0.14 : 0.24), t);
      scoop = low ? 1 - smooth(secure + 0.06, end - 0.12, t) : 0;
      this.grip = smooth(secure - 0.13, secure + 0.02, t);
      // Lift in an arc in front of the raised support knee. Pull the
      // gloves in toward the body only once the ball has cleared it.
      const clearance = low ? (0.15 + 0.135 * smooth(0, 0.16, lift)) * (1 - smooth(0.36, 0.94, lift)) : 0;
      const close = low ? smooth(0.42, 1, lift) : lift;
      const reach = lerp(0.30 + 0.06 * lift, CRADLE_REACH, close) + clearance;
      ball.pos.set(
        lerp(this._catchStart.x, this.pos.x + Math.sin(this.yaw) * reach, tuck),
        lerp(this._catchStart.y, CRADLE_HEIGHT, lift),
        lerp(this._catchStart.z, this.pos.z + Math.cos(this.yaw) * reach, tuck),
      );
      ball.vel.set(0, 0, 0);
      // Keep the palms on the actual point of contact throughout the
      // gather, including rollers caught at full reach on the last stride.
      this.handTarget.copy(ball.pos);
      handTarget = this.handTarget;
      this.hasHandTarget = true;
      if (t >= end) {
        if (pickup) this._prepareThrowTarget();
        this.settledTime = 0;
        // Come out of the net after a goal. In open play, take at most
        // one short step back, instead of jogging backwards across the box.
        if (pickup || this.inGoalZone) {
          this.holdSpot.set(s * (this.field.halfLength - Math.min(this.field.goalAreaDepth * 0.78, 2.75)),
            0, clamp(this.pos.z * 0.32, -1, 1));
        } else {
          this.holdSpot.copy(this.pos);
          this.holdSpot.x += s * clamp((this.homeX - this.pos.x) * s, 0, 0.55);
        }
        this._setState('hold');
      }
    } else if (this.state === 'hold') {
      rigMode = 'hold';
      const distSpot = this.pos.distanceTo(this.holdSpot);
      const exiting = (this.holdSpot.x - this.pos.x) * s < -0.12 || this.inGoalZone;
      if (distSpot > 0.10) {
        const steer = this._steerTarget(this.holdSpot.x, this.holdSpot.z, this._tmp);
        this._moveToward(steer.x, steer.z, exiting ? 1.9 : 0.95, 5, dt, this.throwTarget.x, this.throwTarget.z, 4);
      } else {
        this._moveToward(this.pos.x, this.pos.z, 0, 7, dt, this.throwTarget.x, this.throwTarget.z, 4);
      }
      ball.vel.set(0, 0, 0);
      ball.impact = null;
      handTarget = this.handTarget;
      this.hasHandTarget = true;
      this.grip = 1;
      const facingDiff = Math.abs(wrap(Math.atan2(this.throwTarget.x - this.pos.x, this.throwTarget.z - this.pos.z) - this.yaw));
      const planted = !this.inGoalZone && distSpot <= 0.12 && this.speed < 0.05 && facingDiff < 0.15;
      this.settledTime = planted ? this.settledTime + dt : 0;
      // Keep the pickup and walk out of the net visible in the background,
      // but never restart play with a throw during the scorer's close-up.
      const ready = this.humanDistribution
        ? (this.orderedThrow ? this.settledTime > .08 || this.stateTime > 1.8 : !this.aiming && this.stateTime > 3)
        : this.settledTime >= 0.52 || (this.outletPlanner && this.stateTime > 2.6);
      if (!awaitingKickoff && ready) {
        this.goalClaimed = false;
        this._chooseThrow(player);
        this._setState('throw');
      }
    } else if (this.state === 'throw') {
      rigMode = 'throw';
      // Recheck moving lanes before the arm commits to the release.
      if (!this.orderedThrow && this.outletPlanner && this.stateTime >= .24 && this.stateTime - dt < .24) this._chooseThrow(player);
      this.vel.multiplyScalar(Math.exp(-dt * 12));
      const targetYaw = Math.atan2(this.throwTarget.x - this.pos.x, this.throwTarget.z - this.pos.z);
      this.yaw = wrap(this.yaw + wrap(targetYaw - this.yaw) * clamp(dt * 14, 0, 1));
      const duration = this.throwStyle === 'roll' ? 1.04 : 1.12;
      // Sample the actual release pose even on a long frame.
      throwPhase = Math.min(this.stateTime / duration, this.throwReleased ? 1 : THROW_RELEASE);
      if (throwPhase >= 1) this._setState('guard');
    } else if (this.state === 'kick_clear') {
      rigMode = 'alert';
      const kt = this.character.kickTime;
      if (kt >= 0 && !this.character.kickFired) {
        // Match player.js lines 273-311: pivot onto the shot line and step behind the
        // predicted ball contact point so the instep genuinely strikes the ball!
        const tau = Math.max(dt, this.character.KICK_HIT - kt, 0.001);
        ball.predict(tau - dt, this._tmp);
        const ex = this._tmp.x - this.pos.x;
        const ez = this._tmp.z - this.pos.z;
        const shotYaw = Math.atan2(this.kickAim.x, this.kickAim.z);
        const swivel = smooth(0, 0.17, kt + dt);
        this.yaw = wrap(this.kickStartYaw + wrap(shotYaw - this.kickStartYaw) * swivel);
        const fx = Math.sin(shotYaw);
        const fz = Math.cos(shotYaw);
        let vx = (ex - fx * 0.33 - fz * this.kickSide * 0.1) / tau;
        let vz = (ez - fz * 0.33 + fx * this.kickSide * 0.1) / tau;
        const scale = 6.8 / Math.max(6.8, Math.hypot(vx, vz));
        vx *= scale;
        vz *= scale;
        const dx = vx - this.vel.x;
        const dz = vz - this.vel.z;
        const dl = Math.hypot(dx, dz);
        const lim = 24 * dt;
        const k = dl > lim ? lim / dl : 1;
        this.vel.x += dx * k;
        this.vel.z += dz * k;
      } else {
        // Catch weight on plant leg through follow-through.
        this.vel.multiplyScalar(Math.exp(-dt * 10));
      }
      if (kt < 0 && this.stateTime > 0.12) {
        this._setState('guard');
      }
    } else if (this.state === 'rush') {
      // Once committed, run with a normal arm swing all the way through
      // the braking stride. Ball speed changes the pace, never the stance.
      rigMode = 'run';
      const collect = !controlled && ball.pos.y < 0.68 && ball.speed < 14.5;
      const chase = collect && (loose || this.followRebound || slowRoll);
      if (isSharkWindup || isSharkFlight) {
        this._setState('brace');
      } else {
        const predBall = this._tmp2;
        ball.predict(0.18, predBall);
        const insideBox = loose || (inBox && (this.followRebound || this.isInSmallBox(ball.pos.x, ball.pos.z, 2.2, 1.5)));
        const pred = this._predictGoalCross(ball, false);
        if (pred && ball.vel.x * s > 10.5 && Math.abs(pred.z - this.pos.z) > 0.78 && pred.t <= 0.28) {
          this._startDive(pred, false, ball.speed);
        } else if (!insideBox || this.throwCD > 0) {
          this._setState('guard');
        } else {
          const limit = this.followRebound || loose ? this.field.penaltyDepth : this.field.goalAreaDepth + 1.5;
          const tx = s * clamp(predBall.x * s, this.field.halfLength - limit, this.field.halfLength - (chase ? 0 : 0.35));
          const tz = clamp(predBall.z, -this.field.penaltyHalfWidth, this.field.penaltyHalfWidth);
          const steer = this._steerTarget(tx, tz, this._tmp);
          // Brake over the last stride, leaving the ball in front of the gloves.
          const runSpeed = Math.min(4.8, Math.sqrt(16 * Math.max(0, ballDist - 0.33)),
            Math.max(0, ballDist - 0.29) * 6);
          const pace = chase ? runSpeed : collect ? 2.75 : 6.0;
          this._moveToward(steer.x, steer.z, pace, 17, dt, ball.pos.x, ball.pos.z);
          // A catch requires real contact. Leave incoming balls to the
          // gloves and only kick a ball that is actually within foot reach.
          if (ballDist < 0.86 && ball.pos.y <= 0.68 && this.kickCD <= 0 && !chase && (!collect || ball.vel.x * s < -0.15)) {
            if (player && player.hasBall) {
              player.hasBall = false;
              player.touchPlan = null;
              player.touchCD = 0.7;
              this.stats.steals++;
              this.onSteal?.(ball.pos);
            }
            this._startClearanceKick(ball, player);
          }
        }
      }
    } else {
      // 'guard' or 'brace' — 3 alertness tiers with hysteresis so posture never flickers!
      const ballGoalDist = Math.hypot(this.field.halfLength - ball.pos.x * s, ball.pos.z);
      const playerDist = player ? Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z) : Infinity;
      const urgent = fire?.attacking || isSharkWindup || isSharkFlight || !!(player && player.settingShot);
      // A short dribble touch can be as fast as a shot for a few frames.
      const incoming = controlled ? 0 : ball.vel.x * s;
      this.alertTier = guardTier(this.alertTier, ballGoalDist, playerDist, incoming, urgent);
      const danger = this.alertTier === 'brace';
      rigMode = this.alertTier;
      if (danger && this.state !== 'brace') this._setState('brace');
      else if (!danger && this.state !== 'guard') this._setState('guard');

      if (rigMode === 'relaxed') {
        // Settle where the last action finished. Watch the play with the head,
        // without turning the legs or picking a random patrol destination.
        this.adjusting = false;
        this._moveToward(this.pos.x, this.pos.z, 0, 9, dt, this.pos.x - s * 5, this.pos.z, 1.4);
      } else {
        const target = this._guardPosition(ball, this._tmp);
        const gap = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
        // Ignore the ball's movement from boot to boot. Once committed, finish
        // the adjustment before waiting for a new, meaningful change of angle.
        const start = danger ? 0.18 : 0.28;
        this.adjusting = gap > (this.adjusting ? 0.065 : start);
        const speed = isSharkWindup ? 3.2 : danger ? 5.1 : 2.3;
        this._moveToward(target.x, target.z, this.adjusting ? speed : 0,
          danger ? 16 : 7, dt, ball.pos.x, ball.pos.z, danger ? 6 : 2.6, danger ? 5.2 : 3.8);
      }

      // At close range there isn't enough flight time to get low. Read the
      // final backswing before the ball launches when already in its lane.
      if (isSharkWindup && shot.dir.x * this.side > 0.35 && player && this.saveCD <= 0) {
        const lane = ball.pos.z + (this.pos.x - ball.pos.x) * shot.dir.z / shot.dir.x;
        const untilKick = player.character.KICK_HIT - player.character.kickTime;
        if (Math.abs(lane - this.pos.z) < 0.38 && untilKick + ballDist / (shot.speed ?? SHARK_SPEED) < 0.29) {
          this.kneeSide = lane >= this.pos.z ? -1 : 1;
          this._setState('knee_scoop');
        }
      }

      // Detect incoming shot prediction + footwork-first decision before committing to a dive!
      const pred = controlled && !isSharkFlight ? null : this._predictGoalCross(ball, isSharkFlight, shot);
      if (pred && this.saveCD <= 0 && !isSharkWindup) {
        const absDz = Math.abs(pred.z - this.pos.z);
        const standReach = 0.58 + 4.4 * Math.max(0, pred.t - 0.08);
        const canStepOnFeet = !isSharkFlight
          && pred.y < 1.38
          && (absDz <= 0.78 || (ball.speed < 15.5 && absDz <= standReach));
        const diveWindow = isSharkFlight ? 0.36 : 0.28;
        const distLimit = isSharkFlight ? Infinity : 5.2;
        if (fireFlight && (fire.decision === 'pending' || fire.choosing || fire.resisting)) {
          // Track the incoming flight without starting a dive that would
          // have to teleport back to standing if the player calls the wall.
          this.shotSig = '';
          this.reactionTimer = 0;
        } else if (isSharkFlight && absDz < 0.42 && pred.y < 0.52) {
          // Stay square on a central Sharky Shot. Commit both hands low
          // before contact instead of diving sideways out of its path.
          if (pred.t <= 0.30) {
            this.kneeSide = pred.z >= this.pos.z ? -1 : 1;
            this._setState('knee_scoop');
          }
        } else if (fireFlight && absDz <= 0.62 && pred.y < 1.7) {
          // A chest-height drive calls for two raised gloves, not a low scoop.
          handTarget = this.handTarget.set(pred.x, pred.y, pred.z);
          gloveReach = 1 - smooth(0.04, 0.25, pred.t);
        } else if (fireFlight && pred.t < .24 && fire.decision !== 'accepted') {
          // The keeper already read this lane during the decision. Push
          // off on the first live frame, even for a shot beyond reach.
          this._startDive(pred, false, ball.speed);
          // Meet the high volley on a diagonal. A fully horizontal
          // collapse would lower both shoulders below its flight.
          this.bodyRoll = -this.diveSide * clamp(.62 + .22 * absDz + .45 * (1.3 - pred.y), .58, 1.22);
          this.handTarget.x = this.pos.x - s * .36;
          this.grip = 0;
        } else if (!isSharkFlight && absDz <= .56 && pred.y < 1.42 && pred.t <= .34) {
          // Set at the actual glove plane. Low drives get a knee barrier,
          // while waist/chest shots draw both hands together before contact.
          this.shotSig = '';
          this.reactionTimer = 0;
          if (pred.y < .53) {
            this.kneeSide = (pred.z >= this.pos.z ? -1 : 1) * s;
            this._setState('knee_scoop');
          } else {
            const ahead = clamp(((this.pos.x - ball.pos.x) * s - .43) / Math.max(1, ball.vel.x * s), 0, pred.t);
            const height = ball.pos.y + ball.vel.y * ahead - .5 * G * ahead * ahead;
            handTarget = this.handTarget.set(this.pos.x - s * .43, clamp(height, .49, 1.55), ball.pos.z + ball.vel.z * ahead);
            gloveReach = 1 - smooth(.05, .30, ahead);
            this.vel.multiplyScalar(Math.exp(-dt * 9));
          }
        } else if (canStepOnFeet) {
          // Stay upright on both feet and shuffle crisply into the ball's line!
          this._moveToward(this.homeX, clamp(pred.z, -(this.field.goalHalfWidth - 0.35), this.field.goalHalfWidth - 0.35), 5.6, 18, dt, ball.pos.x, ball.pos.z);
          this.shotSig = '';
          this.reactionTimer = 0;
        } else if (pred.t <= diveWindow && pred.dx <= distLimit) {
          const sig = isSharkFlight ? 'shark' : 'shot';
          if (this.shotSig !== sig) {
            this.shotSig = sig;
            this.reactionTimer = isSharkFlight ? 0.11 : 0.065;
          }
          this.reactionTimer -= dt;
          if (this.reactionTimer <= 0 || (!isSharkFlight && pred.t < 0.18)) {
            this.shotSig = '';
            this._startDive(pred, isSharkFlight, ball.speed);
          }
        }
      } else {
        this.shotSig = '';
        this.reactionTimer = 0;
        // Small-box rush / intercept / steal!
        if (
          allowBallCollide
          && !isSharkWindup
          && !isSharkFlight
          && this.throwCD <= 0
          && this.saveCD <= 0
          && this.kickCD <= 0
          && ball.pos.y < 1.3
          && inBox && !friendly && (!slowRoll || controlled)
          && this.isInSmallBox(ball.pos.x, ball.pos.z)
        ) {
          this._setState('rush');
        }
      }
    }

    // 4. Integrate horizontal motion & resolve static obstacles (goalposts, nets, trees).
    this.pos.x += this.vel.x * moveTime;
    this.pos.z += this.vel.z * moveTime;
    resolveCollisions(this.pos, this.radius, this.colliders, this.vel, 0);
    clampToBounds(this.pos, this.radius, this.bounds, this.vel, 0);

    // Extra safety: never let keeper clip past the back of the guarded goal net.
    // Leave room for the head behind the hips on the shallow Kampung net.
    const clearance = this._knockHeavy ? 1.03 : this.radius;
    const maxNet = this.field.halfLength + this.field.goalDepthBottom - clearance;
    if (this.pos.x * s > maxNet) {
      this.pos.x = s * maxNet;
      if (this.vel.x * s > 0) this.vel.x = 0;
    }

    // The walk to the throw spot moves the root after computing its target.
    // Keep the ball and the glove target in the same frame as the chest.
    if (rigMode === 'hold') {
      ball.pos.set(this.pos.x + Math.sin(this.yaw) * CRADLE_REACH, CRADLE_HEIGHT,
        this.pos.z + Math.cos(this.yaw) * CRADLE_REACH);
      this.handTarget.copy(ball.pos);
    }

    // Compute smoothed acceleration lean values for the locomotion rig.
    const fX = Math.sin(this.yaw);
    const fZ = Math.cos(this.yaw);
    const speedS = -this.vel.x * fZ + this.vel.z * fX;
    const aF = (this.vel.x - prevVx) * fX / dt + (this.vel.z - prevVz) * fZ / dt;
    const aS = -(this.vel.x - prevVx) * fZ / dt + (this.vel.z - prevVz) * fX / dt;
    this.accelFwd += (aF - this.accelFwd) * (1 - Math.exp(-dt * 10));
    this.accelSide += (aS - this.accelSide) * (1 - Math.exp(-dt * 10));

    // Update character rig.
    this.character.root.rotation.y = this.yaw;
    const rs = this._rigState;
    rs.rise = rise;
    rs.secure = secured ? smooth(0, .20, this.time - this.caughtAt) : 0;
    if (secured) {
      ball.vel.set(0, 0, 0);
      handTarget = ball.pos.copy(this._catchStart);
      this.grip = smooth(0, .14, this.time - this.caughtAt);
    }
    rs.speed = Math.hypot(this.vel.x, this.vel.z);
    rs.yawRate = this.yawRate;
    rs.accelFwd = clamp(this.accelFwd, -10, 10);
    rs.accelSide = clamp(this.accelSide, -10, 10);
    rs.look = rigMode === 'run' || rigMode === 'knee_scoop'
      ? ball.pos : this._chooseLookTarget(ball, player, isSharkFlight);
    rs.lookWeight = this.state === 'slump' ? 0 : this.state === 'dive' ? 0.5 : 1;
    rs.mode = rigMode;
    rs.cheer = this.cheer;
    rs.backstep = rigMode === 'hold' && (this.holdSpot.x - this.pos.x) * s >= 0 && !this.inGoalZone;
    rs.time = this.time;
    rs.moveFactor = clamp(rs.speed / 4.5, 0, 1);
    rs.bank = this.state === 'dive' || this.state === 'knockback' ? 0 : clamp(-speedS * 0.045, -0.16, 0.16);
    rs.bodyPitch = this.bodyPitch;
    rs.bodyRoll = this.bodyRoll;
    rs.bodyLift = this.diveLift;
    rs.bodyRate = this.state === 'dive' || this.state === 'knockback' ? 18 : 11;
    rs.torsoYaw = this.torsoYaw;
    rs.torsoPitch = this.torsoPitch + (rigMode === 'hold' ? 0.065 : 0);
    rs.torsoRoll = this.torsoRoll;
    rs.recoilSide = this.recoilSide;
    rs.recoilLegs = this.recoilLegs;
    rs.recoilAmount = this.recoilAmount;
    rs.standUp = this.standUp;
    rs.diveSide = this.diveSide;
    rs.diveStyle = this.diveStyle;
    rs.kneeSide = this.kneeSide;
    rs.parryPush = this.parryTimer > 0 ? Math.sin((this.parryTimer / 0.24) * Math.PI) : 0;
    rs.parryDir = this.parryDir;
    // Let the catch retain the incoming reach as the elbows cushion the ball.
    this.catchReach = rigMode === 'gather' ? this.catchReach * Math.exp(-dt * 9) : gloveReach;
    rs.gloveReach = this.catchReach;
    rs.resistGrip = this.state === 'resist' && !scoop ? this.grip
      : fireFlight && rigMode === 'dive' ? smooth(0, .095, this.stateTime) : 0;
    rs.cushion = rigMode === 'gather' ? Math.sin(Math.PI * clamp(this.stateTime / .36, 0, 1)) : 0;
    rs.handTarget = handTarget;
    rs.throwPhase = throwPhase;
    rs.throwStyle = this.throwStyle;
    rs.grip = this.grip;
    rs.scoop = scoop;
    rs.fall = fall;
    rs.getUp = getUp;
    rs.shieldPhase = 0;
    this.character.update(dt, rs);

    // The pose already blends from the cradle. A second interpolation of
    // the ball would pull it through the rotating palm during the wind-up.
    if (rigMode === 'throw' && !this.throwReleased) {
      this.character.rig.getThrowBallPos(ball.pos);
      ball.vel.set(0, 0, 0);
      if (throwPhase >= THROW_RELEASE) this._releaseThrow(ball);
    }
    // Gloves can also reach a nearly stationary ball between physics ticks.
    if (allowBallCollide && (this.state === 'dive' || this.state === 'knee_scoop' || gloveReach > .1)) {
      this._collideBall(dt, ball, shot, ball.pos);
    }
  }

  // Real-time casting animation for the ally goalkeeper's Water Shield skill while
  // the rest of the pitch slows into cinematic bullet time.
  updateWaterShieldPose(realDt, phase, ball) {
    if (realDt <= 0) return;
    this.time += realDt;
    this.vel.multiplyScalar(Math.exp(-realDt * 14));
    this.bodyPitch = this.bodyRoll = 0;
    this.diveLift = this.diveVy = 0;
    this.torsoYaw = this.torsoPitch = this.torsoRoll = 0;
    this.recoilAmount = this.recoilLegs = this.standUp = 0;
    // Plant squarely in front of the guarded mouth and face out toward the play.
    const wantX = this.homeX;
    const wantZ = clamp(this.pos.z, -(this.field.goalHalfWidth - 0.55), this.field.goalHalfWidth - 0.55);
    this.pos.x = lerp(this.pos.x, wantX, clamp(realDt * 8, 0, 1));
    this.pos.z = lerp(this.pos.z, wantZ, clamp(realDt * 6, 0, 1));
    const faceX = this.pos.x - this.side * 8;
    const faceZ = ball ? clamp(ball.pos.z * 0.35, -3.5, 3.5) : 0;
    const wantYaw = Math.atan2(faceX - this.pos.x, faceZ - this.pos.z);
    this.yaw = wrap(this.yaw + wrap(wantYaw - this.yaw) * clamp(realDt * 12, 0, 1));
    this.character.root.rotation.y = this.yaw;

    const rs = this._rigState;
    rs.rise = rs.secure = 0;
    rs.speed = 0;
    rs.yawRate = 0;
    rs.accelFwd = 0;
    rs.accelSide = 0;
    rs.look = ball ? ball.pos : null;
    rs.lookWeight = 1;
    rs.mode = 'water_shield';
    rs.gloveReach = rs.cushion = 0;
    rs.backstep = false;
    rs.time = this.time;
    rs.moveFactor = 0;
    rs.bank = 0;
    rs.bodyPitch = 0;
    rs.bodyRoll = 0;
    rs.bodyLift = 0;
    rs.bodyRate = 16;
    rs.torsoYaw = 0;
    rs.torsoPitch = 0;
    rs.torsoRoll = 0;
    rs.recoilAmount = 0;
    rs.standUp = 0;
    rs.handTarget = null;
    rs.throwPhase = -1;
    rs.grip = 0;
    rs.scoop = 0;
    rs.fall = 0;
    rs.getUp = 0;
    rs.shieldPhase = clamp(phase, 0, 1);
    this.character.update(realDt, rs);
  }

  // Pick a natural gaze target: meet a nearby player's eyes when facing them,
  // watch the throw target when holding/throwing, otherwise track the ball.
  // Anatomical forward-cone clamping happens inside keeperRig.
  _chooseLookTarget(ball, player, isSharkFlight) {
    if (this.state === 'hold' || this.state === 'throw') {
      return this._lookTarget.set(this.throwTarget.x, 1.45, this.throwTarget.z);
    }
    if (this.state === 'slump') return null;
    if (this.state === 'retrieve_goal' || this.state === 'pickup' || this.state === 'knee_scoop' || this.state === 'gather') return ball.pos;
    if (player && !isSharkFlight && ball.speed < 7.5 && !player.settingShot) {
      const dx = player.pos.x - this.pos.x;
      const dz = player.pos.z - this.pos.z;
      const dp = Math.hypot(dx, dz);
      const fX = Math.sin(this.yaw);
      const fZ = Math.cos(this.yaw);
      const fwdDot = dp > 1e-4 ? (dx * fX + dz * fZ) / dp : 0;
      if (dp < 7.5 && fwdDot > 0.12) {
        return this._lookTarget.set(player.pos.x, 1.48, player.pos.z);
      }
    }
    if (this.alertTier === 'relaxed' && ball.speed < 1.2) {
      // Calm gentle scan across the park pitch when standing far away with nothing threatening.
      const scanZ = Math.sin(this.time * 0.72) * 5.0;
      return this._lookTarget.set(0, 1.48, scanZ);
    }
    return ball.pos;
  }

  stamps(out) {
    const sp = this.speed;
    if (this.state === 'dive' || this.state === 'knockback') {
      if (this.diveLift < 0.18) {
        out.push({
          x: this.pos.x,
          z: this.pos.z,
          radius: 0.72,
          strength: 0.95,
          dx: sp > 0.1 ? this.vel.x / sp : 0,
          dz: sp > 0.1 ? this.vel.z / sp : 0,
          outward: 1,
        });
      }
      return out;
    }
    const moving = Math.min(sp / 2, 1);
    const dx = sp > 0.05 ? (this.vel.x / sp) * moving : 0;
    const dz = sp > 0.05 ? (this.vel.z / sp) * moving : 0;
    out.push({ x: this.pos.x, z: this.pos.z, radius: 0.44, strength: 0.72, dx, dz, outward: 0.9 });
    for (const ft of this.character.feet) {
      if (!ft.planted) continue;
      out.push({
        x: ft.pos.x + Math.sin(ft.yaw) * 0.04,
        z: ft.pos.z + Math.cos(ft.yaw) * 0.04,
        radius: 0.2,
        strength: 0.9,
        dx: dx * 0.5,
        dz: dz * 0.5,
        outward: 0.75,
      });
    }
    return out;
  }
}
