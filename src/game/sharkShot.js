import * as THREE from 'three';

// Leave room beyond the activation radius for the last stride and net depth.
export const SHARK_RANGE = 24;
export const SHARK_SPEED = 38; // m/s, ground drive
const RESIST_TIME = 0.40; // real seconds from glove contact to release
// Times on the real-time clock. Stop the kick at the top of the backswing
// before the instep starts travelling toward the ball (animation seconds).
const POSE_TIME = 0.18;
const HOLD_RATE = 0.22;
// The portrait occupies the whole pause, starting on the first held frame.
export const CUT_IN_TIME = 1.4;
const FULL_DISTANCE = 12; // metres travelled together, excluding loose-ball chases
const { smoothstep, lerp, clamp } = THREE.MathUtils;

// Gameplay and the real-time clock of the shot, independent of rendering.
export class SharkShot {
  constructor(player, ball, energy = 0, attackSide = 1) {
    this.player = player;
    this.ball = ball;
    // The human attacks +X. As the CPU, the same striker attacks -X
    // independently of the current runner, stick or camera direction.
    this.target = new THREE.Vector3(attackSide * ball.goal.halfLength, 0, 0);
    this.radius = ball.goal.halfLength * 0.8; // 20 m in Taman, 16 m in Kampung
    this.speed = SHARK_SPEED;
    this.holdDuration = CUT_IN_TIME;
    this.range = SHARK_RANGE;
    this.energy = clamp(energy, 0, 1);
    this.activationDistance = null;
    this.dir = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.position = new THREE.Vector3();
    this.stage = 'idle';
    this.age = 0;
    this.holdTime = 0;
    this.windTime = 0;
    this.flightTime = 0;
    this.travel = 0;
    this.clash = null;
    this.cinematic = false;
  }

  get distanceToGoal() {
    const { x, z } = this.player.pos;
    return Math.hypot(this.target.x - x, z);
  }

  // Use the same radial distance as the activation check, even during a
  // sprint or a long cut-in. Only a real keeper contact uses this chance.
  get breakthroughChance() {
    const distance = this.activationDistance ?? this.distanceToGoal;
    return 1 - 0.5 * clamp(distance / this.radius, 0, 1);
  }

  get inRange() {
    return (this.target.x - this.player.pos.x) * this.target.x > 0 && this.distanceToGoal <= this.radius;
  }

  get showMeter() {
    return this.stage === 'idle';
  }

  get ready() {
    return this.stage === 'idle' && this.energy >= 1 && this.inRange && this.canReachBall
      && !this.player.defending && !this.player.kickQueue && !this.player.character.kicking;
  }

  get canReachBall() {
    const { player, ball } = this;
    if (!this.ballInPlay) return false;
    const dx = ball.pos.x - player.pos.x;
    const dz = ball.pos.z - player.pos.z;
    // The ball can pass under the hips during a controlled drag-back.
    const forward = player.facing;
    return Math.hypot(dx, dz) <= 2.15 && (player.hasBall || dx * forward.x + dz * forward.z >= 0.05);
  }

  get ballInPlay() {
    const { ball } = this;
    return ball.onGround && Math.abs(ball.pos.x) < ball.goal.halfLength && Math.abs(ball.pos.z) <= ball.goal.halfWidth;
  }

  get cutIn() {
    if (!this.cinematic || this.stage !== 'windup' || this.holdTime <= 0 || this.holdTime >= this.holdDuration) return -1;
    return this.holdTime / this.holdDuration;
  }

  // Clamp the last moving frame so even a long frame lands on the same pose.
  stepTime(realDt) {
    const dt = realDt * this.rate;
    if (this.cinematic && this.stage === 'windup' && this.holdTime < this.holdDuration) {
      return clamp(POSE_TIME - this.player.character.kickTime, 0, dt);
    }
    return dt;
  }

  // The boot and ball lock together, but the world keeps the speed it
  // reached on the way into the pose. Use real time for the water and art.
  get worldRate() {
    return this.cinematic && this.stage === 'windup' ? Math.max(HOLD_RATE, this.rate) : this.rate;
  }

  // 0..1 is the orbit. Follow the actual swing from 1 to 1.1 so the
  // converging water stays attached even when the frame rate changes.
  get charge() {
    if (!this.cinematic || this.stage !== 'windup' || !this.holdTime) return 0;
    const { kickTime, KICK_HIT } = this.player.character;
    return this.holdTime / this.holdDuration + 0.1 * clamp((kickTime - POSE_TIME) / (KICK_HIT - POSE_TIME), 0, 1);
  }

  // Keep the same flight and real-time shader clock through the save.
  // Only the ball is constrained. The keeper and the release run at 1x.
  get resisting() {
    return this.clash?.releasedAt === null;
  }

  get pressure() {
    return this.resisting ? Math.min(1, this.clash.age / RESIST_TIME) : 0;
  }

  get releaseAge() {
    return this.clash && !this.resisting ? this.clash.age - this.clash.releasedAt : 0;
  }

  // Metres of the shot left before the goal line.
  get remaining() {
    return (this.target.x - this.position.x) / (this.dir.x || Math.sign(this.target.x));
  }

  // 0..1 as the wave gathers in front of the goal.
  get swell() {
    if (this.stage !== 'flight' && !this.flightTime) return 0;
    return (1 - smoothstep(this.remaining, 2.4, 7.5)) * smoothstep(this.travel, 0.9, 3.6);
  }

  get rate() {
    if (!this.cinematic) return 1;
    // A breakthrough crosses the line in a tenth of a second. Hold that
    // beat long enough to see the ball beat the keeper and reach the net.
    if (this.clash) return this.resisting || !this.clash.through ? 1 : lerp(0.25, 1, smoothstep(this.releaseAge, 0.2, 0.5));
    if (this.stage === 'windup') {
      if (this.holdTime >= this.holdDuration) return 0.48;
      const t = this.player.character.kickTime;
      return t >= POSE_TIME ? 0 : lerp(0.52, HOLD_RATE, smoothstep(t, 0.07, POSE_TIME));
    }
    if (this.stage === 'flight') {
      // Creep off the boot, tear past the lens across the open grass, then
      // draw breath in front of the gloves. The line is crossed as slowly.
      const cruise = 0.17 + 0.41 * smoothstep(this.age, 0.12, 0.62) + 0.34 * smoothstep(this.age, 0.95, 1.4);
      return lerp(cruise, Math.min(cruise, 0.3), 1 - smoothstep(this.remaining, 2.6, 6.4));
    }
    if (this.stage === 'outro') return lerp(this.exitRate, 1, smoothstep(this.age, 0, 0.45));
    return 1;
  }

  request(cinematic) {
    if (!this.ready) return false;
    const { player, ball } = this;
    const queued = player.requestKick({
      power: 1,
      foot: 'right',
      target: this.target,
      onStart: (x, z) => {
        this.stage = 'windup';
        this.cinematic = cinematic;
        this.age = this.flightTime = 0;
        this.holdTime = this.windTime = 0;
        this.tearPlayed = false;
        this.dir.set(x, 0, z).normalize();
      },
      onContact: () => {
        if (this.stage !== 'windup') return;
        if (!this.ballInPlay) return this.finish();
        // Use the exact point of contact even if the ball rolled during
        // the plant step. The camera, fin and shot share this direction.
        this.dir.set(this.target.x - ball.pos.x, 0, -ball.pos.z).normalize();
        this.energy = 0;
        ball.pos.y = ball.R;
        this.origin.copy(ball.pos);
        this.position.copy(ball.pos);
        this.strike();
      },
      onMiss: () => {
        if (this.stage === 'windup') this.finish();
      },
    });
    if (queued) {
      this.activationDistance = this.distanceToGoal;
      if (player.hasBall && ball.speed > 0) this.settleDribble();
    }
    return queued;
  }

  strike() {
    this.stage = 'flight';
    this.age = 0;
    this.ball.launch(this.dir.x, this.dir.z, this.speed, 0);
    this.onLaunch?.();
  }

  // Cushion the last controlled touch when cutting in from the wing. Leave
  // a straight run intact and keep the ball rolling on its original line
  // until the boot actually redirects it. Never pull in a loose ball.
  settleDribble() {
    const { pos, vel, speed, goal, R } = this.ball;
    const dx = this.target.x - pos.x;
    const alignment = Math.max(0, (dx * vel.x - pos.z * vel.z) / (Math.hypot(dx, pos.z) * speed));
    const stride = this.player.character.KICK_HIT * 2;
    const roomX = goal.halfLength - R - Math.sign(vel.x) * pos.x;
    const roomZ = goal.halfWidth - R - Math.sign(vel.z) * pos.z;
    let roll = lerp(0.15, 1, alignment * alignment);
    if (vel.x) roll = Math.min(roll, roomX / (Math.abs(vel.x) * stride));
    if (vel.z) roll = Math.min(roll, roomZ / (Math.abs(vel.z) * stride));
    vel.x *= Math.max(0, roll);
    vel.z *= Math.max(0, roll);
  }

  finish() {
    this.exitRate = this.rate;
    this.stage = 'outro';
    this.age = 0;
  }

  cancel() {
    if (this.player.kickQueue?.target === this.target) this.player.kickQueue = null;
    this.stage = 'idle';
    this.cinematic = false;
    this.clash = null;
    this.activationDistance = null;
    this.age = this.flightTime = this.travel = 0;
    this.holdTime = this.windTime = 0;
  }

  update(realDt, dt) {
    const { player, ball } = this;
    if (this.stage === 'idle') {
      // Range is checked when the user presses the button. A valid sprint
      // can finish its last step, unless the ball has gone out of play.
      if (player.kickQueue?.target === this.target && !this.ballInPlay) this.cancel();
      if (this.energy < 1 && player.hasBall && !player.character.kicking && ball.onGround && player.speed > 0.45) {
        // Count only motion shared along the dribble. Parking a ball against
        // a wall, standing on it, or sending it ahead earns no extra energy.
        const along = (player.vel.x * ball.vel.x + player.vel.z * ball.vel.z) / player.speed;
        const distance = clamp(along, 0, player.speed) * dt;
        this.energy = Math.min(1, this.energy + distance / FULL_DISTANCE);
      }
      return;
    }
    this.age += realDt;
    if (this.clash) this.clash.age += realDt;
    if (this.stage === 'windup') {
      this.position.copy(ball.pos);
      this.windTime = this.age;
      if (this.cinematic && player.character.kickTime >= POSE_TIME && this.holdTime < this.holdDuration && realDt > 0) {
        const first = this.holdTime === 0;
        this.holdTime = Math.min(this.holdDuration, this.holdTime + realDt);
        if (first) this.onHold?.();
        if (this.cutIn >= 0 && !this.tearPlayed) {
          this.tearPlayed = true;
          this.onTear?.();
        }
      }
    } else if (this.stage === 'flight') {
      this.flightTime = this.age;
      this.position.copy(ball.impact || ball.pos);
      this.travel = this.position.distanceTo(this.origin);
      if (this.resisting || (ball.goalEntry?.held && !ball.impact)) return;
      // Leave the splash where the water stopped. The ball keeps rolling.
      if (ball.impact || this.travel >= this.range || ball.vel.dot(this.dir) < 1) {
        if (this.travel > this.range) {
          this.position.copy(this.origin).addScaledVector(this.dir, this.range);
          this.travel = this.range;
        }
        this.finish();
        this.onSplash?.();
      }
    } else if (this.age >= 1.02) {
      this.cancel();
    }
  }
}
