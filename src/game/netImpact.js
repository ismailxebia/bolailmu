import { MathUtils, Vector3 } from 'three';
import { spinStreaks, stretchNet } from '../world/goalNet.js';

const { clamp, smoothstep } = MathUtils;
export const NET_SHOT_END = 1.55;
const RELEASE = 1.21;
// Behind the shark a whole wave runs into the cords. Hold the blow back until
// it has climbed the net, then let it all fall at its own pace.
const HEAVY = 0.34, HEAVY_FROM = 0.34, HEAVY_FADE = 0.5;
const HEAVY_LAG = (1 - HEAVY) * (HEAVY_FROM + HEAVY_FADE / 2);
export const WAVE_NET_END = NET_SHOT_END + HEAVY_LAG + 0.22; // the ball drops into the pool

// Only run after the glove and shield sweeps have accepted the goal. Preserve
// the incoming vector even if the physics step has already hit the back panel.
export function markUltimateGoal(ball, shot, fire) {
  const side = ball.goalSide;
  if (!side || !ball.goalEntry) return;
  const drive = shot.stage === 'flight' && shot.target.x * side > 0;
  ball.goalEntry.ultimate = drive || (fire.stage === 'flight' && fire.side === side);
  // The lens that followed the drive stays with it across the line.
  ball.goalEntry.carried = drive && shot.cinematic ? shot.kind ?? 'shark' : null;
  if (ball.goalEntry.carried) ball.goalEntry.entryRate = shot.rate;
}

// Find the first panel touched by the sphere. Village nets run straight
// from the bar to the bottom rail. The park also has a horizontal roof.
function netContact(ball, dir) {
  const { goal: f, goalSide: side, R } = ball;
  const start = ball.goalEntry.pos;
  const slope = (f.goalDepthBottom - (f.netDepthTop ?? f.goalDepthTop)) / f.goalHeight;
  const gap = f.goalDepthBottom - (side * start.x - f.halfLength) - slope * start.y;
  const normal = new Vector3(side, slope, 0).normalize();
  let distance = (gap - R * Math.hypot(1, slope)) / Math.max(.001, dir.x * side + dir.y * slope);
  if (dir.y > 0 && (f.goalHeight - R - start.y) / dir.y < distance) {
    distance = (f.goalHeight - R - start.y) / dir.y;
    normal.set(0, 1, 0);
  }
  const lateral = dir.z ? (f.goalHalfWidth - R - Math.sign(dir.z) * start.z) / Math.abs(dir.z) : Infinity;
  if (lateral < distance) {
    distance = lateral;
    normal.set(0, 0, Math.sign(dir.z));
  }
  const center = start.clone().addScaledVector(dir, Math.max(0, distance));
  center.y = Math.max(R, center.y);
  return { center, normal };
}

export class NetImpact {
  constructor(ball, mesh) {
    this.ball = ball;
    const { vel } = ball.goalEntry;
    const dir = vel.clone().normalize();
    const { center, normal } = netContact(ball, dir);
    this.center = center;
    this.axis = new Vector3(dir.z, dir.z * .55 + .22 * dir.x, -dir.x).normalize();
    this.speed = clamp(vel.length() * .73, 18, 30);
    this.offset = dir.clone().lerp(normal, .28).normalize().multiplyScalar(clamp(vel.length() * .019, .36, .76));
    // The bottom cord gives a low drive a little lift. High shots stay high.
    // Leave headroom for the first spring overshoot.
    this.offset.y = clamp(this.offset.y, (ball.R - center.y) / 1.25, (ball.goal.goalHeight - ball.R - center.y) / 1.25);
    this.cameraSide = Math.abs(center.z) > .18 ? Math.sign(center.z) : Math.sign(dir.z) || ball.goalSide;
    this.net = stretchNet(mesh, ball, center, normal);
    this.streaks = spinStreaks(ball, this.axis);
    this.dir = dir;
    this.normal = normal;
    this.wave = ball.goalEntry.carried === 'shark';
    this.end = this.wave ? WAVE_NET_END : NET_SHOT_END;
    this.age = 0; // seconds since the ball reached the cords, on their clock
    this.rate = 1; // of that clock
    this.spin = 0;
    // The ground drives keep one lens across the line. Complete the last
    // stretch at the incoming screen speed before loading the cords.
    this.arrival = 0;
    if (ball.goalEntry.carried && !ball.impact) {
      this.entry = ball.pos.clone();
      this.arrival = Math.min(this.wave ? .26 : .18, center.distanceTo(this.entry) / Math.max(1, vel.length() * ball.goalEntry.entryRate));
    }
    ball.goalEntry.held = true;
    if (!this.arrival) ball.pos.copy(center);
    ball.vel.set(0, 0, 0);
    ball.impact = this.arrival ? null : center;
  }

  update(t) {
    const b = this.ball;
    if (t < this.arrival) {
      b.pos.lerpVectors(this.entry, this.center, t / this.arrival);
      this.streaks.material.opacity = .64 * smoothstep(t, 0, this.arrival);
      const spin = this.speed * t;
      b.mesh.rotateOnWorldAxis(this.axis, spin - this.spin);
      this.spin = spin;
      this.rate = b.goalEntry.entryRate;
      return;
    }
    t -= this.arrival;
    if (this.wave) {
      const x = clamp((t - HEAVY_FROM) / HEAVY_FADE, 0, 1);
      this.rate = HEAVY + (1 - HEAVY) * x * x * (3 - 2 * x);
      // the integral of that rate, so every frame rate sees the same net
      t = HEAVY * t + (1 - HEAVY) * (HEAVY_FADE * (x * x * x - 0.5 * x ** 4) + Math.max(0, t - HEAVY_FROM - HEAVY_FADE));
    }
    this.age = t;
    // A fast initial stretch, two damped waves, then the elastic return.
    const tension = (1 - Math.exp(-9 * t) * Math.cos(16 * t)) * (1 - smoothstep(t, .67, RELEASE));
    this.streaks.material.opacity = .86 * (1 - smoothstep(t, .16, 1.07));
    if (b.goalEntry?.held) {
      b.impact = this.center;
      b.pos.copy(this.center).addScaledVector(this.offset, tension);
      this.net.update(t, tension, this.offset);
      const spin = this.speed * (this.arrival + (1 - Math.exp(-1.35 * t)) / 1.35);
      b.mesh.rotateOnWorldAxis(this.axis, spin - this.spin);
      this.spin = spin;
      if (t >= RELEASE) {
        b.goalEntry.held = false;
        b.impact = null;
        b.vel.copy(this.offset).multiplyScalar(-1.05);
        b.vel.y = Math.min(b.vel.y, -.14);
      }
    }
  }

  dispose() {
    this.net.dispose();
    this.streaks.removeFromParent();
    this.streaks.geometry.dispose();
    this.streaks.material.dispose();
    if (this.ball.goalEntry) this.ball.goalEntry.held = false;
  }
}
