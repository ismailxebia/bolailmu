import * as THREE from 'three';
import { CELEBRATION_TEMPLATES } from './celebrationTemplates.js';
import { resolveCollisions, clampToBounds } from './colliders.js';
import { NetImpact } from './netImpact.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;
const wrap = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

export const CELEB_DURATION = 6.8;
export const CELEB_IMPACT_END = 0.65;
export const CELEB_HERO_START = 0.95;
export const CELEB_RUN_END = 2.75;
export const CELEB_POSE_END = 5.55;
// Exact Poptype cycle length: reveal (1.52s) + hold (4.00s) + reverse hide (1.07s) = 6.59s.
export const BANNER_IN = 0.10;
export const BANNER_END = 6.69;

// The knee drop takes a little under half a second. Turf drag and the
// grass tracks start when the knees reach the pitch.
const KNEE_CONTACT = 0.39;

export function setPlayerSmile(player, amount) {
  const uniform = player.character.material?.userData?.uSmile;
  if (uniform) uniform.value = amount;
}

// The scorer turns during the net shot, before the cut to the run.
export class GoalCelebration {
  constructor(player, field, bounds, colliders = []) {
    this.defaultPlayer = player;
    this.player = player;
    this.side = 1;
    this.field = field;
    this.bounds = bounds;
    this.colliders = colliders;
    this.active = false;
    this.age = 0;
    this.nextTemplate = new WeakMap();
    this.template = CELEBRATION_TEMPLATES[0];
    this.landingTime = 0;
    this.cinematic = false;
    this.impact = null;
    this.ultimate = false;
    this.netEnd = 0; // when the net shot hands over to the scorer
    this.goalPos = new THREE.Vector3(field.halfLength, 0.5, 0);
    this.slideDir = new THREE.Vector3();
    this.startYaw = 0;
    this.turn = 0;
    this.startSpeed = 0;
    this.runYaw = 0;
    this.smile = 0;
    this.bannerProgress = -1;
    this.phase = 'idle';
    this._st = {
      speed: 0,
      vel: player.vel,
      yawRate: 0,
      accelFwd: 0,
      accelSide: 0,
      look: null,
      carrying: false,
      touching: false,
      action: null,
    };
  }

  get style() { return this.template.id; }
  get heroStart() { return Math.max(CELEB_HERO_START + this.landingTime, this.netEnd); }

  get camYaw() { return this.runYaw; }

  get slideProgress() {
    if (!this.active || this.age < CELEB_RUN_END) return 0;
    return clamp((this.age - CELEB_RUN_END) / (CELEB_POSE_END - CELEB_RUN_END), 0, 1);
  }

  // The scorer is an outfield Player, independent of kit or input source.
  // Each actor cycles through the same library on their own goals.
  trigger(ballPos, allowCinema = true, { scorer = this.defaultPlayer, side = 1, defender, ball, goalNet } = {}) {
    if (this.active) return false;
    this.player = scorer;
    this.side = side;
    const index = this.nextTemplate.get(scorer) ?? 0;
    this.template = CELEBRATION_TEMPLATES[index];
    this.nextTemplate.set(scorer, (index + 1) % CELEBRATION_TEMPLATES.length);
    this.active = true;
    this.age = 0;
    this.landingTime = 0;
    this.phase = 'impact';
    this.cinematic = !!allowCinema;
    this.goalPos.copy(ballPos);
    this.ultimate = !!(allowCinema && goalNet && ball?.goalSide === side && ball.goalEntry?.ultimate);
    if (this.ultimate) this.impact = new NetImpact(ball, goalNet);
    this.netEnd = this.impact?.end ?? 0;

    // Choose a lane once. A nearby point can be passed before the run
    // timer ends, which would make a steering controller keep turning back.
    const p = this.player;
    const { halfLength, halfWidth } = this.field;
    const runOut = 14; // space for the approach, run and knee slide, in metres
    const direction = side * p.pos.x < -halfLength + runOut + 1 ? side : -side;
    const lane = (targetZ) => {
      const z = clamp((targetZ - p.pos.z) / runOut, -0.8, 0.8);
      this.slideDir.set(direction * Math.sqrt(1 - z * z), 0, z);
    };
    lane(halfWidth * 0.54);
    if (defender) {
      // A chasing defender may coast to a stop directly in the shot.
      // Choose the clearer sideline once, before the scorer pivots.
      const dx = defender.pos.x - p.pos.x + defender.vel.x * 0.18;
      const dz = defender.pos.z - p.pos.z + defender.vel.z * 0.18;
      const clearance = () => {
        const along = clamp(dx * this.slideDir.x + dz * this.slideDir.z, 0, runOut);
        return Math.hypot(dx - along * this.slideDir.x, dz - along * this.slideDir.z);
      };
      const gap = clearance();
      if (gap < 2) {
        lane(-halfWidth * 0.54);
        if (clearance() <= gap) lane(halfWidth * 0.54);
      }
    }
    this.startYaw = p.yaw;
    this.startSpeed = Math.max(0, p.speedF);
    this.turn = wrap(Math.atan2(this.slideDir.x, this.slideDir.z) - this.startYaw);
    this.runYaw = this.startYaw + this.turn;
    this.smile = 0;

    this.player.struck = false;
    this.player.hasBall = false;
    this.player.touchPlan = null;
    this.player.kickQueue = null;
    this.player.reaction = null;
    this.player.controlLock = CELEB_DURATION;
    this.bannerProgress = -1;
    return true;
  }

  setSmile(amount) {
    this.smile = amount;
    setPlayerSmile(this.player, amount);
  }

  reset() {
    this.impact?.dispose();
    this.impact = null;
    this.ultimate = false;
    if (this.active) this.player.controlLock = 0;
    this.active = false;
    this.age = 0;
    this.phase = 'idle';
    this.cinematic = false;
    this.setSmile(0);
    this.bannerProgress = -1;
    this._st.action = null;
  }

  skip() {
    if (!this.active) return false;
    this.reset();
    return true;
  }

  update(dt, ball, landing = false) {
    if (!this.active) return null;
    this.age += dt;
    const t = this.age;
    const p = this.player;
    const st = this._st;
    if (this.impact) {
      this.impact.update(t);
      if (t >= this.heroStart) {
        this.impact.dispose();
        this.impact = null;
      }
    }

    if (t >= BANNER_IN && t <= BANNER_END) {
      this.bannerProgress = clamp((t - BANNER_IN) / (BANNER_END - BANNER_IN), 0, 1);
    } else {
      this.bannerProgress = -1;
    }
    this.setSmile(smooth(t, 0.2, 0.7) * (1 - smooth(t, CELEB_DURATION - 0.5, CELEB_DURATION)));
    // An airborne scorer finishes the volley during the net shot. The
    // banner keeps its original clock, the turn still gets its full time.
    if (landing) {
      this.landingTime += dt;
      return null;
    }
    const { slide: knee, entrySpeed, cruiseSpeed, brakeTime, actionType } = this.template;
    const oldYaw = p.yaw;
    const oldSpeed = p.speedF;
    let animSpeed;
    let action;
    if (t < CELEB_RUN_END) {
      this.phase = t < CELEB_IMPACT_END + this.landingTime ? 'impact' : 'run';
      // Carry the shot's momentum into a braking step. Turn through the
      // shortest arc while slow, then accelerate in the new direction.
      const runTime = t - this.landingTime;
      if (this.landingTime && runTime <= dt + 1e-8) {
        // The volley unwraps a full turn on landing. Use the new yaw so
        // the first running frame never interprets that as angular speed.
        this.startYaw = p.yaw;
        this.runYaw = p.yaw + this.turn;
      }
      const bend = smooth(Math.abs(this.turn), 0.25, Math.PI);
      const turnEnd = lerp(0.45, CELEB_HERO_START - 0.09, bend);
      p.yaw = this.startYaw + this.turn * smooth(runTime, 0.07, turnEnd);
      const pivotSpeed = lerp(3.25, 1.15, bend);
      const braking = lerp(this.startSpeed, pivotSpeed, smooth(runTime, 0, 0.29));
      const cruise = lerp(braking, cruiseSpeed, smooth(runTime, 0.26 + 0.23 * bend, turnEnd + 0.24));
      const approach = smooth(t, CELEB_RUN_END - brakeTime, CELEB_RUN_END);
      p.speedF = lerp(cruise, entrySpeed, approach);
      p.vel.set(Math.sin(p.yaw) * p.speedF, 0, Math.cos(p.yaw) * p.speedF);
      animSpeed = p.speedF;
      action = {
        type: 'celeb_run', variant: this.style,
        time: t - CELEB_RUN_END, weight: smooth(runTime, 0.24, 0.98),
      };
    } else {
      const elapsed = t - CELEB_RUN_END;
      const phase = this.slideProgress;
      this.phase = t < CELEB_POSE_END ? this.style : 'hold';
      // The plant, slide and camera all share the same axis. A standing
      // celebration brakes into its stance without pivoting on planted feet.
      p.yaw = this.runYaw;
      const slideTime = Math.max(0, elapsed - KNEE_CONTACT);
      p.speedF = knee
        ? entrySpeed * Math.exp(-elapsed * 0.37 - slideTime * 1.53) * (1 - smooth(elapsed, 1.8, 2.8))
        : entrySpeed * (1 - smooth(elapsed, 0, 0.39));
      p.vel.copy(this.slideDir).multiplyScalar(p.speedF);
      animSpeed = p.speedF * (1 - smooth(elapsed, 0.04, knee ? KNEE_CONTACT : 0.39));
      action = {
        type: actionType, time: elapsed,
        phase, enter: smooth(elapsed, 0, knee ? 0.53 : 0.52), weight: 1,
      };
    }

    const stepDist = p.speed * dt;
    const steps = Math.max(1, Math.ceil(stepDist / 0.12));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      p.pos.x += p.vel.x * h;
      p.pos.z += p.vel.z * h;
      resolveCollisions(p.pos, p.radius, this.colliders, p.vel, 0);
      clampToBounds(p.pos, p.radius, this.bounds, p.vel, 0);
    }

    p.character.root.rotation.y = p.yaw;
    st.speed = animSpeed;
    st.vel = p.vel;
    st.yawRate = dt > 0 ? (p.yaw - oldYaw) / dt : 0;
    st.accelFwd = dt > 0 ? (p.speedF - oldSpeed) / dt : 0;
    st.accelSide = -0.42 * p.speedF * st.yawRate;
    st.look = t < 0.18 ? ball?.pos : null;
    st.carrying = false;
    st.touching = false;
    st.action = action;
    p.character.update(dt, st);

    if (t >= CELEB_DURATION) {
      this.reset();
      return 'kickoff';
    }
    return null;
  }

  stamps(out) {
    if (this.impact && this.impact.ball.pos.y < .42) {
      const { x, z } = this.impact.ball.pos;
      out.push({ x, z, radius: 1.02, strength: 1, dx: this.side, dz: 0, outward: .85 });
    }
    if (!this.active || !this.template.slide || this.phase !== this.style) return out;
    if (this.age < CELEB_RUN_END + KNEE_CONTACT || this.player.speed < 0.25) return out;
    const sx = -this.slideDir.z;
    const sz = this.slideDir.x;
    for (const off of [-0.14, 0.14]) {
      out.push({
        x: this.player.pos.x + sx * off,
        z: this.player.pos.z + sz * off,
        radius: 0.24,
        strength: 0.92,
        dx: this.slideDir.x,
        dz: this.slideDir.z,
        outward: 0.65,
      });
    }
    return out;
  }
}
