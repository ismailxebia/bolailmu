import * as THREE from 'three';
import { resolveCollisions, clampToBounds } from './colliders.js';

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

// The scorer turns during the net shot, before the cut to the run.
export class GoalCelebration {
  constructor(player, field, bounds, colliders = []) {
    this.player = player;
    this.field = field;
    this.bounds = bounds;
    this.colliders = colliders;
    this.active = false;
    this.age = 0;
    this.goalCount = 0;
    this.style = 'knee_slide';
    this.cinematic = false;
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

  get camYaw() { return this.runYaw; }

  get slideProgress() {
    if (!this.active || this.age < CELEB_RUN_END) return 0;
    return clamp((this.age - CELEB_RUN_END) / (CELEB_POSE_END - CELEB_RUN_END), 0, 1);
  }

  trigger(ballPos, allowCinema = true) {
    if (this.active) return false;
    this.active = true;
    this.age = 0;
    this.phase = 'impact';
    this.style = this.goalCount % 2 === 0 ? 'knee_slide' : 'fist_pump';
    this.goalCount++;
    this.cinematic = !!allowCinema;
    this.goalPos.copy(ballPos);

    // Choose a lane once. A nearby point can be passed before the run
    // timer ends, which would make a steering controller keep turning back.
    const p = this.player;
    const { halfLength, halfWidth } = this.field;
    const runOut = 14; // space for the approach, run and knee slide, in metres
    const z = clamp((halfWidth * 0.54 - p.pos.z) / runOut, -0.72, 0.8);
    const x = (p.pos.x < -halfLength + runOut + 1 ? 1 : -1) * Math.sqrt(1 - z * z);
    this.slideDir.set(x, 0, z);
    this.startYaw = p.yaw;
    this.startSpeed = Math.max(0, p.speedF);
    this.turn = wrap(Math.atan2(x, z) - this.startYaw);
    this.runYaw = this.startYaw + this.turn;
    this.smile = 0;

    this.player.hasBall = false;
    this.player.touchPlan = null;
    this.player.kickQueue = null;
    this.player.reaction = null;
    this.player.controlLock = CELEB_DURATION;
    this.bannerProgress = -1;
    return true;
  }

  reset() {
    if (this.active) this.player.controlLock = 0;
    this.active = false;
    this.age = 0;
    this.phase = 'idle';
    this.cinematic = false;
    this.smile = 0;
    this.bannerProgress = -1;
    this._st.action = null;
  }

  skip() {
    if (!this.active) return false;
    this.reset();
    return true;
  }

  update(dt, ball) {
    if (!this.active) return null;
    this.age += dt;
    const t = this.age;
    const p = this.player;
    const st = this._st;

    if (t >= BANNER_IN && t <= BANNER_END) {
      this.bannerProgress = clamp((t - BANNER_IN) / (BANNER_END - BANNER_IN), 0, 1);
    } else {
      this.bannerProgress = -1;
    }
    this.smile = smooth(t, 0.2, 0.7) * (1 - smooth(t, CELEB_DURATION - 0.5, CELEB_DURATION));

    const knee = this.style === 'knee_slide';
    const entrySpeed = knee ? 4.7 : 2.2;
    const oldYaw = p.yaw;
    const oldSpeed = p.speedF;
    let animSpeed;
    let action;
    if (t < CELEB_RUN_END) {
      this.phase = t < CELEB_IMPACT_END ? 'impact' : 'run';
      // Carry the shot's momentum into a braking step. Turn through the
      // shortest arc while slow, then accelerate in the new direction.
      const bend = smooth(Math.abs(this.turn), 0.25, Math.PI);
      const turnEnd = lerp(0.45, CELEB_HERO_START - 0.09, bend);
      p.yaw = this.startYaw + this.turn * smooth(t, 0.07, turnEnd);
      const pivotSpeed = lerp(3.25, 1.15, bend);
      const braking = lerp(this.startSpeed, pivotSpeed, smooth(t, 0, 0.29));
      const cruise = lerp(braking, knee ? 5.2 : 4.9, smooth(t, 0.26 + 0.23 * bend, turnEnd + 0.24));
      const approach = smooth(t, CELEB_RUN_END - (knee ? 0.48 : 0.68), CELEB_RUN_END);
      p.speedF = lerp(cruise, entrySpeed, approach);
      p.vel.set(Math.sin(p.yaw) * p.speedF, 0, Math.cos(p.yaw) * p.speedF);
      animSpeed = p.speedF;
      action = {
        type: 'celeb_run', variant: this.style,
        weight: smooth(t, 0.24, 0.98),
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
        type: knee ? 'celeb_knee_slide' : 'celeb_roar',
        phase, enter: smooth(elapsed, 0, knee ? 0.53 : 0.52), weight: 1,
        holdBreath: clamp((t - CELEB_POSE_END) / (CELEB_DURATION - CELEB_POSE_END), 0, 1),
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
    if (!this.active || this.style !== 'knee_slide' || this.phase !== 'knee_slide') return out;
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
