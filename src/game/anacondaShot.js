import { MathUtils } from 'three';
import { CAST } from './serpentPath.js';
import { SharkShot } from './sharkShot.js';

const { smoothstep, clamp } = MathUtils;
export const CONTACT_HOLD = .62;

// Share the run-up, queued right-foot contact and glove contest with
// Sharky Shot. Only the approach, strike tempo and flight profile differ.
export class AnacondaShot extends SharkShot {
  constructor(player, ball, energy) {
    super(player, ball, energy);
    this.kind = 'anaconda';
    this.radius = Math.hypot(ball.goal.halfLength, ball.goal.halfWidth);
    this.range = this.radius + 3;
    this.speed = 41;
    this.holdDuration = CAST.seal + CAST.hold;
    this.castOrigin = this.origin.clone();
    this.contactTime = null;
  }

  // The right-foot IK has already confirmed contact. Keep the ball and
  // boot together until the energy has converged, before starting flight.
  strike() {
    if (!this.cinematic) return super.strike();
    this.ball.vel.set(0, 0, 0);
    this.ball.impact = null;
    this.contactTime = 0;
    this.onCompress?.(CONTACT_HOLD);
  }

  cancel() {
    this.contactTime = null;
    super.cancel();
  }

  get compression() {
    return this.contactTime === null ? 0 : this.contactTime / CONTACT_HOLD;
  }

  get castTime() {
    if (this.cinematic) return this.windTime-CAST.seal;
    if (this.stage !== 'windup') return CAST.strike;
    const rig=this.player.character;
    return CAST.strike*Math.min(1,rig.kickTime/rig.KICK_HIT);
  }

  get summonPose() {
    const time=this.castTime;
    // The lens slows down to follow the snake. Finish the strike on
    // the player's own clock without speeding up locomotion or physics.
    const recoveryRate = this.stage === 'flight' ? 1 / this.rate : 1;
    return { type:'anaconda', time, backswing: smoothstep(time,CAST.lift,CAST.ready), recoveryRate };
  }

  // Finish the portrait before the mouth close-up, leaving the boot
  // completely unobstructed on the return to the player.
  get cutIn() {
    if (!this.cinematic || this.stage !== 'windup' || this.castTime < CAST.portrait || this.castTime >= CAST.inspect) return -1;
    return (this.castTime - CAST.portrait) / (CAST.inspect - CAST.portrait);
  }

  update(realDt, dt) {
    // Fix the opening under the projected plant, even when the last
    // sprint touch is still rolling. Physics continues to own the ball.
    if (this.stage === 'windup' && this.windTime === 0) {
      const rig = this.player.character;
      this.ball.predict(Math.max(0, rig.KICK_HIT - rig.kickTime), this.castOrigin);
      if (this.cinematic && realDt > 0) this.onSummon?.();
    }
    const before=this.castTime;
    super.update(realDt,dt);
    if (this.contactTime !== null) {
      // The contact frame itself belonged to the forward swing.
      if (dt === 0) this.contactTime += realDt;
      if (!this.cinematic || this.contactTime >= CONTACT_HOLD) {
        this.contactTime = null;
        super.strike();
      }
      return;
    }
    if (this.cinematic && this.stage === 'windup') {
      if (before<0 && this.castTime>=0) this.onFracture?.();
      if (before<CAST.inspect && this.castTime>=CAST.inspect) this.onHiss?.();
    }
  }

  get inRange() {
    return this.player.pos.x >= -0.001 && super.inRange;
  }

  get casting() {
    return this.cinematic && this.stage === 'windup';
  }

  // The seal, backswing and compression have their own real-time cues.
  // Bystanders share the wind and crowd clock even when the boot stops.
  get worldRate() {
    if (!this.casting) return super.worldRate;
    return .52 - .34 * smoothstep(this.age, 0, .30);
  }

  get rate() {
    if (this.contactTime !== null) return 0;
    if (this.cinematic && this.stage === 'flight') {
      // Reserve the short impact beat for an actual breakthrough. Until
      // contact the last metres use the same acceleration as open turf.
      if (this.clash) {
        if (this.resisting || !this.clash.through) return 1;
        return .42 + .58 * smoothstep(this.releaseAge, .12, .39);
      }
      // Clear the real-time follow-through before the slow tracking shot.
      const clearance = .26 * (1 - smoothstep(this.travel, .3, 1.05));
      const cruise = clearance + .16 + .17 * smoothstep(this.age, .12, .49) + .67 * smoothstep(this.age, .77, 1.55);
      // A close-range drive can reach the gloves during the boot shot.
      // Skip the slow tracking phase when there is no room for the weave.
      const remaining = this.origin.distanceTo(this.target) - this.travel;
      return Math.max(cruise, .53 * (1 - smoothstep(remaining, 2, 8.5)));
    }
    if (this.cinematic && this.stage === 'windup' && this.holdTime >= this.holdDuration) {
      // Give the loaded knee time to lead, then accelerate the instep.
      // This clock advances the approaching ball and both legs together.
      const rig = this.player.character;
      return .21 + .79 * smoothstep(rig.kickTime, rig.KICK_HIT - .038, rig.KICK_HIT - .009);
    }
    return super.rate;
  }

  stepTime(dt) {
    if (this.contactTime !== null) return 0;
    if (this.cinematic && this.stage === 'windup' && this.holdTime >= this.holdDuration) {
      const rig = this.player.character;
      return Math.min(dt * this.rate, rig.KICK_HIT - rig.kickTime);
    }
    if (this.cinematic && this.stage === 'windup' && this.holdTime > 0 && this.holdTime < this.holdDuration) {
      // Keep loading the hip through the portrait. Use the same time for
      // the rolling ball and foot solver so their contact point stays true.
      return Math.min(dt, this.holdDuration - this.holdTime) * 0.024 / this.holdDuration;
    }
    return super.stepTime(dt);
  }

  steer(dt) {
    const b = this.ball;
    if (this.stage !== 'flight' || this.clash || b.impact || b.goalSide || dt <= 0) return;
    const dx = b.pos.x - this.origin.x, dz = b.pos.z - this.origin.z;
    const speed = b.speed;
    const along = dx * this.dir.x + dz * this.dir.z;
    const cross = dz * this.dir.x - dx * this.dir.z;
    const length = this.origin.distanceTo(this.target) - 3.8;
    // Turn the velocity along an S, returning to the original aim line
    // before the keeper. Posts, interceptions and rebounds own all motion
    // from first contact. No positional corrections or homing after launch.
    if (length < 5 || speed < 5 || along > length + speed * dt) return;
    // Aim each step at a point on the curve at the actual travel
    // distance. Previewing the full step along X cuts the apex off
    // every turn at low frame rates. Keep a straight run into the net.
    // Give the head a straight line through the first boot clearance.
    // Start the weave after that lunge, ending on a complete half-wave.
    const straight = Math.min(1.78, length * .21);
    const weave = length - straight;
    const turns = Math.max(1, Math.round(weave / 4.35) * .5);
    const amplitude = Math.min(1.04, weave / turns * .112);
    const step = speed * dt;
    let forward = speed;
    let lateral = 0;
    for (let i = 0; i < 4; i++) {
      const u = clamp((along + forward * dt - straight) / weave, 0, 1);
      const wave = amplitude * Math.sin(2*Math.PI*turns*u)
        * smoothstep(u,0,.19/turns) * (1-smoothstep(u,1-.21/turns,1));
      lateral = clamp(wave-cross, -.62*step, .62*step) / dt;
      forward = Math.sqrt(speed*speed - lateral*lateral);
    }
    b.vel.x = this.dir.x * forward - this.dir.z * lateral;
    b.vel.z = this.dir.z * forward + this.dir.x * lateral;
  }
}
