import * as THREE from 'three';
import { curve } from '../core/curve.js';
import { closestSegments } from './contacts.js';
import { SHIELD_CURVE, SHIELD_ERUPT, SHIELD_OFFSET, SHIELD_RISE, SHIELD_SPAN, SHIELD_THICKNESS } from './waterShield.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smoothstep = THREE.MathUtils.smoothstep;
const wrap = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

// The cast on the real-time clock (seconds): he traps the ball, breathes in,
// coils, explodes off the grass, hangs at the top and whips through it.
export const FIRE_COIL = 0.92; // deepest point of the crouch
export const FIRE_LEAP = 1.04; // the boot leaves the ground
export const FIRE_SETTLE = 1.84; // the ball hangs on its mark, the scissor opens
export const FIRE_HIT = 2.08;
export const FIRE_STOP = 0.07; // boot and ball stay locked in the blow
export const FIRE_ANIM_END = 3.10;
// The pose has its own clock. Negative time is the trap and the breath, 0.23
// the coil, 0.40 toe-off, 1.39 the apex and 1.90 the calibrated contact. It
// runs quickly off the ground, slows at the top and snaps into the strike.
export const POSE_SETTLE = 1.63;
export const POSE_HIT = 1.90;
const POSE_END = 2.98;
export const castPose = curve([
  [0, -0.60], [0.30, -0.29], [0.64, 0.0], [0.86, 0.205], [FIRE_COIL, 0.232], [FIRE_LEAP, 0.41], [1.20, 0.74],
  [1.38, 1.12], [1.54, 1.39], [FIRE_SETTLE, POSE_SETTLE], [1.915, 1.675],
  [FIRE_HIT, POSE_HIT], [FIRE_HIT + FIRE_STOP, POSE_HIT], [2.30, 2.09], [2.55, 2.40], [2.70, 2.55], [FIRE_ANIM_END, POSE_END],
]);
// One full turn. He leaves the ground slowly, spins fastest while the limbs
// are pulled in and slows again as they open for the kick.
const castTurn = curve([[0.30, 0], [0.42, 0.035], [0.62, 0.20], [0.92, 0.56], [1.20, 0.835], [1.45, 0.96], [1.72, 1]]);
export const FIRE_SPEED = 38; // m/s at the instep
export const FIRE_RANGE = 28;
export const FIRE_OUTRO = 1.10;
export const FIRE_CD = 16.0;
export const FIRE_CLASH_TIME = 0.40;
export const FIRE_REACTION_TIME = 3;
export const FIRE_RESIDUAL = 5;
export const FIRE_CHAR = 5;
const REACTION_RANGE = 6.8;
const BOOT_CLEARANCE = 0.50;
const FEET_REACH = 0.56; // the ball in front of the hips before the scoop
const WALL_FRONT = SHIELD_OFFSET + SHIELD_CURVE + SHIELD_THICKNESS * 0.5;
const FULL_DRIBBLE_DIST = 8.5;

// The striker and VFX run on the cast clock. The ball, keeper and match
// advance together on the scaled clock. Only the reaction countdown uses
// uncapped elapsed time, including on devices below 20 fps.
export class FireTornado {
  constructor(opponent, ball, duel, field, { energy = 0.65, rng = Math.random, side = -1 } = {}) {
    this.opponent = opponent;
    this.side = side;
    this.actor = opponent.player ?? opponent;
    this.ball = ball;
    this.duel = duel;
    this.field = field;
    this.rng = rng;
    this.target = new THREE.Vector3(side * field.halfLength, 1.15, 0);
    this.radius = Math.max(16.5, field.halfLength * 0.82);

    this.runIn = new THREE.Vector3();
    this.gatherPos = new THREE.Vector3();
    this.rollIn = new THREE.Vector3();
    this.plant = new THREE.Vector3();
    this.volleyMark = new THREE.Vector3();
    this.thigh = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.launchPos = new THREE.Vector3();
    this.position = new THREE.Vector3();
    this.burstPos = new THREE.Vector3();
    this.dir = new THREE.Vector3(-1, 0, 0);
    this.deflectDir = new THREE.Vector3(1, 0, 0);
    this.strikeAimZ = 0;

    this.onWindup = null;
    this.onCancelWindup = null;
    this.onStrike = null;
    this.onClash = null;   // ('steam' | 'glove', pos)
    this.onImpact = null;  // ('steam' | 'parry' | 'graze' | 'breakthrough' | 'net', pos)

    this._capsules = [];
    this._spinAxis = new THREE.Vector3();
    this._st = {
      speed: 0,
      vel: opponent.vel,
      yawRate: 0,
      accelFwd: 0,
      accelSide: 0,
      look: null,
      carrying: false,
      touching: false,
      action: null,
    };

    this.reset(energy);
  }

  reset(energy = 0.65, keepScorch = false) {
    if (this.stage === 'windup') this.onCancelWindup?.();
    this.energy = clamp(energy, 0, 1);
    this.cd = 0;
    if (!keepScorch) this.burnAge = -1;
    this.spin = 0;
    this.justStruck = false;
    this.stage = 'idle'; // 'idle' | 'windup' | 'flight' | 'outro'
    this._resetDecision();
    this.age = 0;
    this.animTime = -1;
    this.flightTime = 0;
    this.travel = 0;
    this.cinematic = false;
    this.clash = null; // { kind: 'steam'|'glove', point, age, duration, keeper?, shield?, through?, sideBias?, radius? }
    this.impactKind = null;
    this.steamAmount = 0;
    this.startYaw = -Math.PI / 2;
    this.targetYaw = -Math.PI / 2;
    this.activationDistance = null;
    this.stats = this.stats ?? { casts: 0, parries: 0, steamBlocks: 0, breakthroughs: 0, grazes: 0, netHits: 0 };
  }

  get active() {
    return this.stage !== 'idle';
  }

  get animating() {
    return this.animTime >= 0 && this.animTime < FIRE_ANIM_END;
  }

  get visible() {
    return this.stage !== 'idle' || this.animating;
  }

  get resisting() {
    return !!this.clash && this.clash.age < this.clash.duration;
  }

  get clashPressure() {
    return this.clash ? clamp(this.clash.age / this.clash.duration, 0, 1) : 0;
  }

  get distanceToGoal() {
    return Math.hypot(this.target.x - this.opponent.pos.x, this.opponent.pos.z);
  }

  get inRange() {
    // Leave room for the leap, the instep and an actual flight in front
    // of the barrier. In the goalmouth the AI can still finish normally.
    const forward = this.side * this.actor.pos.x;
    return forward > -3.5 && forward < this.field.halfLength - (this.side > 0 ? 1.7 : WALL_FRONT + 1.9)
      && this.distanceToGoal <= this.radius;
  }

  get breakthroughChance() {
    const d = this.activationDistance ?? this.distanceToGoal;
    // Beatable by bare gloves from range (~25% breakthrough), terrifying inside the box (~72%).
    return clamp(0.76 - 0.52 * clamp(d / this.radius, 0, 1), 0.18, 0.78);
  }

  get showMeter() { return this.stage === 'idle'; }

  get canReachBall() {
    const p = this.actor;
    const b = this.ball;
    return b.onGround && p.hasBall && Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z) < 2.15;
  }

  get cutIn() {
    if (this.stage !== 'windup' || !this.cinematic || this.animTime < 0.12 || this.animTime > 1.36) return -1;
    return (this.animTime - 0.12) / 1.24;
  }

  get ready() {
    const opp = this.opponent;
    return this.stage === 'idle'
      && !this.animating
      && this.cd <= 0
      && this.energy >= 1
      && this.inRange
      && opp.hasBall
      && (this.side < 0 || (this.canReachBall && !opp.defending && !opp.kickQueue))
      && !this.actor.reaction
      && !opp.action
      && !opp.character.kicking
      && this.duel.playState === 'live';
  }

  get attacking() {
    return this.stage === 'windup' || this.stage === 'flight';
  }

  _resetDecision() {
    this.decision = this.side > 0 ? 'attack' : 'pending';
    this.remaining = 0;
    this.approachRate = 1;
    this.castRate = 1;
  }

  get choosing() {
    return this.stage === 'flight' && !this.clash && this.decision === 'offered';
  }

  // Called once before physics. An early key press is never buffered, and
  // accepting or declining closes this shot's offer permanently.
  stepDefense(elapsed, shield, activate, decline = false) {
    if (this.stage !== 'flight' || this.clash) return;
    if (this.decision === 'accepted') {
      const rise = shield.casting ? smoothstep(shield.castTime, SHIELD_ERUPT + SHIELD_RISE, SHIELD_ERUPT + SHIELD_RISE + 0.18) : 1;
      this.approachRate = lerp(this.castRate, 1, rise);
      return;
    }
    if (this.decision === 'offered') {
      this.remaining = Math.max(0, this.remaining - elapsed);
      if (this.remaining <= 1e-8 || decline || !shield.available) {
        this.decision = 'ordinary';
        this.remaining = 0;
      } else if (activate && shield.request(false, false)) {
        // The fire camera and clock already own this sequence. Keep the
        // ball moving while both gloves rise, even on a last-frame save.
        this.decision = 'accepted';
        this.remaining = 0;
        const runway = this._secondsToWall();
        this.castRate = this.approachRate = runway * 0.86 / (SHIELD_ERUPT + SHIELD_RISE);
      }
      return;
    }
    if (this.decision !== 'pending' || this.ball.vel.x >= 0) return;
    // Leave some runway for the wall even on the shortest legal shot.
    // Limit the actual tick, so the ball can still outrun the boot at 120 Hz.
    const runway = this._secondsToWall();
    this.approachRate = runway > 0 ? Math.min(1, 0.90 * runway / Math.max(1e-5, elapsed)) : 1;
    if (this.travel < clamp(runway * this.ball.speed * 0.30, BOOT_CLEARANCE, 1.6)) return;
    const dx = this.ball.pos.x - shield.keeper.pos.x;
    if (Math.hypot(dx, this.ball.pos.z - shield.keeper.pos.z) > REACTION_RANGE && runway > 0.08) return;
    if (runway <= 0 || !shield.available) {
      this.decision = 'ordinary';
      return;
    }
    this.decision = 'offered';
    this.remaining = FIRE_REACTION_TIME;
    // Only translation pauses. Preserve the incident velocity for a
    // normal save, including the first physics frame after timeout.
    this.approachRate = 0;
  }

  _secondsToWall() {
    const dx = this.ball.pos.x + this.field.halfLength - WALL_FRONT - this.ball.R;
    return Math.max(0, dx) / Math.max(0.01, -this.ball.vel.x);
  }

  _flightRate() {
    // Accelerate continuously out of the impact frame. The separate
    // keeper decision clock still guards the full three-second choice.
    // Boot and ball stay together for a beat first, so the blow has weight.
    // The ball parts first. The boot must never run into it at a low frame rate.
    if (this.animating && this.flightTime < FIRE_STOP && this.animTime - FIRE_HIT < FIRE_STOP * 0.65) return 0.02;
    const t = Math.max(0, this.flightTime - FIRE_STOP * 0.65);
    return 0.34 + 0.41 * smoothstep(t, 0, 0.32) + 0.25 * smoothstep(t, 0.32, 0.78);
  }

  get rate() {
    if (this.stage === 'flight' && !this.clash) {
      if (this.choosing || this.decision === 'accepted') return this.approachRate;
      if (this.decision === 'pending') {
        return Math.min(this.cinematic ? this._flightRate() : 1, this.approachRate);
      }
    }
    if (!this.cinematic) return 1;
    if (this.stage === 'windup') {
      const slow = smoothstep(this.age, 0.06, 0.26) * (1 - smoothstep(this.age, FIRE_HIT - 0.06, FIRE_HIT));
      return 1 - 0.84 * slow;
    }
    if (this.stage === 'flight') {
      if (this.resisting) return 0.22;
      if (this.decision === 'ordinary') return 1;
      return this._flightRate();
    }
    if (this.stage === 'outro') {
      return lerp(0.55, 1, smoothstep(this.age, 0, 0.42));
    }
    return 1;
  }

  get worldRate() {
    return this.cinematic && this.stage === 'windup' ? Math.max(0.18, this.rate) : this.rate;
  }

  request(cinematic = true, force = false) {
    if (!force && !this.ready) return false;
    if (this.stage !== 'idle') return false;
    const opp = this.opponent;
    this._resetDecision();
    this.stage = 'windup';
    this.burnAge = 0;
    this.spin = 0;
    this.cinematic = !!cinematic;
    this.age = 0;
    this.animTime = 0;
    this.flightTime = 0;
    this.travel = 0;
    this.clash = null;
    this.impactKind = null;
    this.steamAmount = 0;
    this.energy = 0;
    this.cd = FIRE_CD;
    this.activationDistance = this.distanceToGoal;

    // Vary the aim inside the defending goal mouth.
    const corner = (this.rng() * 2 - 1) * (this.field.goalHalfWidth - 0.55);
    this.strikeAimZ = clamp(corner, -this.field.goalHalfWidth + 0.5, this.field.goalHalfWidth - 0.5);
    this.target.set(this.side * this.field.halfLength, 1.05 + this.rng() * 0.48, this.strikeAimZ);

    // The ball rolls on until the sole comes down on it.
    this.gatherPos.copy(this.ball.pos);
    this.rollIn.copy(this.ball.vel).setY(0).multiplyScalar(0.075).clampLength(0, 0.34);
    // Preserve the final stride of the dribble while braking, and finish
    // it within reach of the ball.
    this.runIn.copy(opp.vel).setY(0).multiplyScalar(0.085).clampLength(0, 0.36);
    this.launchPos.copy(this.gatherPos).add(this.rollIn).sub(opp.pos).sub(this.runIn).setY(0);
    const reach = this.launchPos.length();
    if (reach > 0.72) this.runIn.addScaledVector(this.launchPos, Math.min(0.76, reach - 0.72) / reach);
    this.launchPos.copy(opp.pos).setY(0).add(this.runIn);
    const dx = this.target.x - this.launchPos.x;
    const dz = this.target.z - this.launchPos.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.dir.set(dx / dl, 0, dz / dl);
    this.deflectDir.copy(this.dir);
    // Fix the strike point in field space before the cast. The leg swings
    // into it while the ball spins freely, independent of the moving root.
    this.volleyMark.copy(this.launchPos).addScaledVector(this.dir, 0.765 + this.ball.R);
    this.volleyMark.x -= this.dir.z * 0.147;
    this.volleyMark.z += this.dir.x * 0.147;
    this.volleyMark.y = 1.26;
    this.startYaw = this.actor.yaw;
    this.targetYaw = Math.atan2(this.dir.x, this.dir.z);
    this.origin.set(opp.pos.x + this.dir.x * 0.65, 1.55, opp.pos.z + this.dir.z * 0.65);
    this.position.copy(this.ball.pos);
    this.burstPos.copy(this.origin);

    this.actor.hasBall = false;
    this.actor.touchPlan = null;
    this.actor.kickQueue = null;
    this.actor.struck = false;
    this.actor.speedF = 0;
    this.actor.vel.multiplyScalar(0.15);
    if (opp.player) {
      opp.action = null;
      opp.state = 'fire_tornado';
    }
    this.stats.casts++;
    this.onWindup?.(this.launchPos);
    return true;
  }

  maybeTrigger(cinematic = true) {
    if (!this.ready) return false;
    return this.request(cinematic, false);
  }

  // Run the aerial choreography on its own real-time clock.
  castStep(realDt) {
    if (!this.animating) return;
    const opp = this.opponent;
    const prev = this.animTime;
    this.animTime = Math.min(FIRE_ANIM_END, prev + realDt);
    const hit = prev < FIRE_HIT && this.animTime >= FIRE_HIT - 1e-8;
    if (hit) this.animTime = FIRE_HIT;
    const t = castPose(this.animTime);
    const before = castPose(prev);
    const phase = clamp(this.animTime / FIRE_ANIM_END, 0, 1);

    // Line up on the ground. The take-off always makes one full turn,
    // independent of the initial dribbling direction and the ±PI seam.
    const align = smoothstep(t, -0.60, -0.06);
    const alignedYaw = this.startYaw + wrap(this.targetYaw - this.startYaw) * align;
    // The leg carries the hips on past the ball before he comes down.
    this.actor.yaw = alignedYaw + 2 * Math.PI * castTurn(t) + 0.46 * smoothstep(t, POSE_HIT + 0.02, 2.34);
    opp.character.root.rotation.y = this.actor.yaw;
    const brake = Math.max(0, 1 - this.animTime / 0.36);
    opp.pos.copy(this.launchPos).addScaledVector(this.runIn, -(brake ** 3))
      .addScaledVector(this.dir, 0.345 * smoothstep(t, 0.34, 2.24));
    opp.vel.multiplyScalar(Math.exp(-realDt * 10));
    this.actor.speedF = 0;

    const weight = smoothstep(this.animTime, 0, 0.24) * (1 - smoothstep(t, 2.66, POSE_END));
    // Clear stale locomotion foot locks while the pose is fully airborne.
    // Resetting after the landing would move both feet on the final frame.
    if (before < 2.20 && t >= 2.20) opp.character.snapFeet();
    this._st.speed = this.runIn.length() * 8 * brake * brake;
    // The braking boot comes down where he will stand and stays there
    // while the body arrives over it.
    this.plant.copy(this.launchPos).addScaledVector(this.dir, 0.04);
    this.plant.x += this.dir.z * 0.16;
    this.plant.z -= this.dir.x * 0.16;
    const goal = wrap(this.targetYaw - this.actor.yaw);
    if (this.stage === 'windup' && t < 0.30) this._gatherBall(t);
    this._st.action = { type: 'fire_tornado', phase, time: t, hitTime: POSE_HIT, weight, plant: this.plant, ball: this.ball.pos, goal };
    opp.character.update(realDt, this._st);

    if (this.stage === 'windup') {
      // Follow the turning thigh in the horizontal plane only. The jump
      // peaks above the strike, so the ball needs its own shallow arc.
      const b = this.ball;
      const loft = smoothstep(t, 0.28, 0.76);
      const release = smoothstep(t, 1.36, POSE_SETTLE);
      if (t < 0.30) {
        // still on the grass, under the sole
      } else if (t < POSE_SETTLE) {
        const thigh = opp.character.getThighCenter(-1, this.thigh);
        const yaw = this.actor.yaw;
        const sx = Math.sin(yaw), sz = Math.cos(yaw);
        // Keep the rising ball just beyond the scooping toe at takeoff.
        const reach = FEET_REACH + 0.105 * smoothstep(t, 0.24, 0.36);
        b.pos.set(opp.pos.x + sx * reach - sz * 0.17, b.R, opp.pos.z + sz * reach + sx * 0.17);
        thigh.x += sx * 0.48;
        thigh.z += sz * 0.48;
        thigh.y = this.volleyMark.y + 0.05 * (1 - smoothstep(t, 0.76, POSE_SETTLE));
        b.pos.lerp(thigh, loft);
        // Pass outside the leading left shin before settling on the right.
        b.pos.x += (this.volleyMark.x - b.pos.x) * release;
        b.pos.z += (this.volleyMark.z - b.pos.z) * release;
        const outside = 0.96 * release * (1 - release);
        b.pos.x -= this.dir.z * outside;
        b.pos.z += this.dir.x * outside;
      } else {
        // The panels keep spinning but the centre stays put through contact.
        b.pos.copy(this.volleyMark);
      }
      b.vel.set(0, 0, 0);
      b.impact = null;
      this._spinBall(realDt * (2 + 9 * loft + 6 * release));
      this.position.copy(b.pos);
      if (hit) this._launchBall();
    }
    if (this.animTime >= FIRE_ANIM_END - 1e-8) {
      this.animTime = -1;
      if (opp.state === 'fire_tornado') opp.state = 'return';
    }
  }

  // Until the scoop the ball only goes where a boot takes it: it rolls into
  // the sole, then the sole draws it in front of the hips.
  _gatherBall(t) {
    const b = this.ball;
    const roll = 1 - (1 - clamp(this.animTime / 0.24, 0, 1)) ** 2;
    b.pos.copy(this.gatherPos).addScaledVector(this.rollIn, roll);
    const drag = smoothstep(t, -0.32, -0.06);
    const reach = FEET_REACH + 0.105 * smoothstep(t, 0.24, 0.36);
    b.pos.x += (this.launchPos.x + this.dir.x * reach - this.dir.z * 0.17 - b.pos.x) * drag;
    b.pos.z += (this.launchPos.z + this.dir.z * reach + this.dir.x * 0.17 - b.pos.z) * drag;
    b.pos.y = b.R;
  }

  // This is an airborne topspin strike. Rolling at speed / radius would
  // alias at low frame rates and make the black panels appear stationary.
  _spinBall(angle) {
    this.spin += angle;
    this._spinAxis.set(this.dir.z, 0.38, -this.dir.x).normalize();
    this.ball.mesh.rotateOnWorldAxis(this._spinAxis, angle);
  }

  _launchBall() {
    const b = this.ball;
    const dx = this.target.x - b.pos.x;
    const dz = this.target.z - b.pos.z;
    const hDist = Math.hypot(dx, dz) || 1;
    this.dir.set(dx / hDist, 0, dz / hDist);
    this.deflectDir.copy(this.dir);
    this.origin.copy(b.pos);
    this.position.copy(b.pos);
    this.burstPos.copy(b.pos);
    // Compute gentle aerodynamic drop so the aerial fireball slices straight into the target height!
    const tFlight = -Math.log(1 - Math.min(0.95, hDist * 0.05 / FIRE_SPEED)) / 0.05;
    const vy = clamp((this.target.y - b.pos.y + 0.5 * 9.8 * tFlight * tFlight) / tFlight, -6.0, 4.8);
    b.vel.set(this.dir.x * FIRE_SPEED, vy, this.dir.z * FIRE_SPEED);
    b.impact = null;
    this.stage = 'flight';
    this.justStruck = true;
    this.age = 0;
    this.flightTime = 0;
    this.travel = 0;
    this.onStrike?.(this.origin);
  }

  // Swept Fire Tornado vs Water Shield elemental clash!
  collideWaterShield(waterShield, prevBallPos) {
    if (this.stage !== 'flight' || this.clash || !waterShield?.barrierUp) return false;
    const b = this.ball;
    const p0 = prevBallPos || b.pos;
    const p1 = b.pos;
    const out = waterShield.outDir; // +1 for left goal
    const halfSpan = SHIELD_SPAN * 0.5 + b.R + 0.15;
    const maxH = waterShield.currentHeight + b.R + 0.15;
    const steps = Math.max(1, Math.ceil(p0.distanceTo(p1) / 0.16));
    let hit = null;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const x = p0.x + (p1.x - p0.x) * f;
      const y = p0.y + (p1.y - p0.y) * f;
      const z = p0.z + (p1.z - p0.z) * f;
      if (y > maxH || Math.abs(z - waterShield.center.z) > halfSpan) continue;
      const wallX = waterShield.surfaceX(z);
      const signed = (x - wallX) * out;
      if (signed <= b.R + SHIELD_THICKNESS * 0.5 && signed >= -(SHIELD_THICKNESS + 0.7)) {
        hit = { x: wallX + out * (b.R + 0.08), y: Math.max(b.R, y), z, wallX };
        break;
      }
    }
    if (!hit || !b.interceptAt(hit.x)) return false;

    b.pos.set(hit.x, hit.y, hit.z);
    b.vel.set(0, 0, 0);
    this.position.copy(b.pos);
    this.burstPos.set(hit.wallX, hit.y, hit.z);
    this.steamAmount = 1;
    this.clash = {
      kind: 'steam',
      point: this.burstPos.clone(),
      ballCenter: b.pos.clone(),
      age: 0,
      duration: FIRE_CLASH_TIME,
      shield: waterShield,
    };
    // Trigger immediate shockwave ripple on the Water Shield!
    waterShield.impactPos.copy(this.burstPos);
    waterShield.impactAge = 0;
    waterShield.impactStrength = 1.5;
    this.onClash?.('steam', this.burstPos);
    return true;
  }

  // Swept Fire Tornado vs Ally Goalkeeper bare-glove interception!
  collideKeeper(allyKeeper, prevBallPos) {
    if (this.stage !== 'flight' || this.clash || !allyKeeper) return false;
    if ((this.ball.impact && !this.ball.goalSide) || allyKeeper.holdingBall || allyKeeper.impactCD > 0 || allyKeeper.drivenBack) return false;
    const b = this.ball;
    const p0 = prevBallPos || b.pos;
    const p1 = b.pos;
    if (Math.max(p0.x, p1.x) < allyKeeper.pos.x - 3 || Math.min(p0.x, p1.x) > allyKeeper.pos.x + 3
      || Math.max(p0.z, p1.z) < allyKeeper.pos.z - 3 || Math.min(p0.z, p1.z) > allyKeeper.pos.z + 3) return false;

    const capsules = allyKeeper.character.getCapsules(this._capsules);
    let best = null;
    let bestCap = null;
    for (let i = 0; i < capsules.length; i++) {
      const c = capsules[i];
      const hit = closestSegments(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, c.ax, c.ay, c.az, c.bx, c.by, c.bz);
      const minD = b.R + c.r + 0.04;
      if (hit.distSq <= minD * minD && (!best || hit.s < best.s)) {
        best = hit;
        bestCap = c;
      }
    }
    if (!best || !bestCap || !b.interceptAt(best.ax)) return false;

    const contactPos = new THREE.Vector3(best.ax, Math.max(b.R, best.ay), best.az);
    const lateral = Math.abs(contactPos.z - allyKeeper.pos.z);
    const isGraze = (bestCap.zone === 'glove' || bestCap.zone === 'arm') && allyKeeper.state === 'dive' && lateral > 0.56;
    const sideBias = bestCap.side !== 0 ? bestCap.side : (contactPos.z >= allyKeeper.pos.z ? 1 : -1);
    const through = !isGraze && this.rng() < this.breakthroughChance;

    this.burstPos.copy(contactPos);
    this.position.copy(contactPos);
    this.clash = {
      kind: 'glove',
      point: contactPos.clone(),
      age: 0,
      duration: FIRE_CLASH_TIME,
      keeper: allyKeeper,
      through,
      isGraze,
      sideBias,
      radius: bestCap.r,
    };

    // Declining the shield skips only the wall. Keep the real contact
    // on screen even when the shot will overpower a diving keeper.
    allyKeeper.beginResistance(b, this.clash);
    this.onClash?.('glove', contactPos);
    return true;
  }

  _resolveClash() {
    const c = this.clash;
    if (!c) return;
    const b = this.ball;
    this.clash = null;

    if (c.kind === 'steam') {
      // Water Shield extinguishes & deflects Fire Tornado in a booming steam explosion!
      const ws = c.shield;
      const { nx, nz } = ws.surfaceNormal(c.point.z);
      const outSpeed = 12.2;
      b.vel.set(nx * outSpeed, 3.6, nz * outSpeed + (this.rng() - 0.5) * 2.2);
      b.pos.copy(c.ballCenter);
      b.impact = c.point.clone();
      this.deflectDir.copy(b.vel).setY(0).normalize();
      ws.impactPos.copy(c.point);
      ws.impactAge = 0;
      ws.impactStrength = 1.65;
      ws.blockCD = 0.35;
      ws.blocks++;
      ws.onBlock?.(c.point, FIRE_SPEED);
      this.stats.steamBlocks++;
      this._enterOutro('steam', c.point);
      return;
    }

    // Release from the compressed glove position, never back at the
    // initial sweep point from four tenths of a second earlier.
    c.point.copy(b.pos);
    const k = c.keeper;
    const out = -k.side; // +1 for left keeper
    if (c.through) {
      // Blazing breakthrough through bare gloves into the net!
      b.vel.set(this.dir.x * FIRE_SPEED * 0.92, 0.85, this.dir.z * FIRE_SPEED * 0.92 + c.sideBias * 2.4);
      k._startKnockback(this.dir.x, this.dir.z * 0.5 - c.sideBias * 0.35, 6.2, c.sideBias, true);
      k.drivenBack = true;
      k.impactCD = 0.5;
      k.stats.ultimateBreakthroughs++;
      this.stats.breakthroughs++;
      this.onImpact?.('breakthrough', c.point);
      // Keep flying in 'flight' so the ball still detonates in the net!
      return;
    }

    if (c.isGraze) {
      // Diving fingertip graze: splits fire spray sideways and weakens/curves the rocket!
      const baseAng = Math.atan2(this.dir.z, this.dir.x);
      const deflect = (c.point.z >= k.pos.z ? 1 : -1) * 0.24;
      const sp = FIRE_SPEED * 0.56;
      b.vel.set(Math.cos(baseAng + deflect) * sp, 1.9, Math.sin(baseAng + deflect) * sp);
      b.pos.copy(c.point).addScaledVector(this.dir, b.R * 0.8);
      b.impact = c.point.clone();
      this.deflectDir.set(Math.cos(baseAng + deflect), 0, Math.sin(baseAng + deflect));
      k.impactCD = 0.35;
      k._startKnockback(this.dir.x * 0.65, this.dir.z + (c.point.z >= k.pos.z ? 0.9 : -0.9), 4.4, c.sideBias, true);
      k.stats.ultimateGrazes++;
      this.stats.grazes++;
      this._enterOutro('graze', c.point);
      return;
    }

    // Heroic glove parry deflection ("terkena tepisan")!
    const sideKick = clamp((c.point.z - k.pos.z) * 1.5, -0.78, 0.78);
    const pz = sideKick + (Math.abs(sideKick) < 0.2 ? 0.42 * c.sideBias : 0);
    const px = out * 0.84;
    const pl = Math.hypot(px, pz) || 1;
    const parrySpeed = 12.8;
    b.vel.set((px / pl) * parrySpeed, 3.1, (pz / pl) * parrySpeed);
    b.pos.copy(c.point);
    b.impact = c.point.clone();
    this.deflectDir.set(px / pl, 0, pz / pl);
    k.impactCD = 0.42;
    k.parryTimer = 0.24;
    k.parryDir.copy(b.vel).normalize();
    k.stats.saves++;
    k.stats.ultimateBlocks++;
    k._startKnockback(this.dir.x, this.dir.z * 0.55 + sideKick * 0.35, 3.8, c.sideBias, true);
    k.followRebound = true;
    this.stats.parries++;
    this._enterOutro('parry', c.point);
  }

  _enterOutro(kind, point) {
    this.remaining = 0;
    this.stage = 'outro';
    this.age = 0;
    this.impactKind = kind;
    this.steamAmount = kind === 'steam' ? 1 : 0;
    this.position.copy(this.ball.pos);
    this.burstPos.copy(point);
    this.onImpact?.(kind, point);
  }

  update(realDt, dt, elapsed = realDt) {
    this.cd = Math.max(0, this.cd - realDt);
    // main.js has reserved this frame for the posed boot and ball.
    // Do not pan the flight camera or spin the mesh a second time yet.
    if (this.justStruck) {
      this.justStruck = false;
      this.burnAge = FIRE_HIT;
      return;
    }
    if (this.burnAge >= 0) {
      if (this.stage === 'windup') this.burnAge = this.animTime;
      else this.burnAge += elapsed;
      if (this.burnAge >= FIRE_HIT + FIRE_RESIDUAL + FIRE_CHAR - 1e-8) this.burnAge = -1;
    }
    const opp = this.opponent;
    const b = this.ball;

    if (this.stage === 'idle') {
      // Charge opponent's Fire Tornado gauge while carrying the ball forward.
      if (this.energy < 1 && opp.hasBall && !opp.action && !opp.character.kicking && b.onGround && opp.speed > 0.45) {
        this.energy = Math.min(1, this.energy + (opp.speed * dt) / FULL_DRIBBLE_DIST);
      }
      return;
    }

    this.age += realDt;
    if (this.stage === 'windup') {
      if (this.duel.playState !== 'live') {
        this.onCancelWindup?.();
        this.stage = 'idle';
        this.animTime = -1;
        this.burnAge = -1;
        this.cinematic = false;
      }
      return;
    }

    if (this.stage === 'flight') {
      this.flightTime += realDt;
      if (this.clash) {
        this.clash.age += realDt;
        const p = this.clashPressure;
        // The keeper poses both gloves and ball together. Only the
        // static shield needs its own impact displacement here.
        if (this.clash.kind === 'steam') {
          b.pos.copy(this.clash.ballCenter);
          b.pos.x += (Math.sin(this.clash.age * 70) * 0.03) * (1 - 0.3 * p);
          b.pos.y += Math.cos(this.clash.age * 55) * 0.025;
        }
        b.vel.set(0, 0, 0);
        this._spinBall(realDt * lerp(14, 4, p));
        this.position.copy(b.pos);
        if (this.clash.kind === 'steam' && this.clash.shield) {
          this.clash.shield.impactPos.copy(this.clash.point);
          this.clash.shield.impactStrength = 1.45;
        }
        if (this.clash.age >= this.clash.duration - 1e-8) {
          this._resolveClash();
        }
        return;
      }

      // Roaring aerial spin + live flight position tracking.
      this._spinBall(this.choosing ? realDt * 19 : realDt * 6 + dt * 13);
      this.position.copy(b.impact || b.pos);
      this.travel = this.position.distanceTo(this.origin);

      const inGoal = b.goalSide === this.side;
      if (b.impact || inGoal || this.travel >= FIRE_RANGE || b.vel.dot(this.dir) < 2) {
        this.stats.netHits++;
        this._enterOutro('net', b.impact || b.pos);
      }
      return;
    }

    // Outro: if parried/grazed, keep trailing the deflected ball as its flames cool & shed sparks!
    if (this.impactKind === 'parry' || this.impactKind === 'graze') {
      this.position.copy(b.pos);
      if (b.speed > 0.5) this.deflectDir.set(b.vel.x, 0, b.vel.z).normalize();
    }
    if (this.age >= FIRE_OUTRO) {
      this.stage = 'idle';
      this.cinematic = false;
      this.clash = null;
      this.impactKind = null;
      this.steamAmount = 0;
    }
  }

  stamps(out) {
    if (!this.visible) return out;
    if (this.stage === 'windup' || (this.animating && this.animTime < FIRE_HIT + 0.35)) {
      const s = smoothstep(this.animTime, 0, 0.35) * (1 - smoothstep(this.animTime, FIRE_HIT + 0.05, FIRE_HIT + 0.35));
      if (s > 0.02) {
        out.push({ x: this.launchPos.x, z: this.launchPos.z, radius: 2.4, strength: 0.95 * s, outward: 1 });
      }
    }
    if (this.stage === 'flight') {
      out.push({ x: this.position.x, z: this.position.z, radius: 1.15, strength: 0.9, outward: 1 });
    } else if (this.stage === 'outro' && this.age < 0.65) {
      const r = 1.1 + this.age * 2.8;
      out.push({ x: this.burstPos.x, z: this.burstPos.z, radius: r, strength: 1 - this.age / 0.65, outward: 1 });
    }
    return out;
  }
}
