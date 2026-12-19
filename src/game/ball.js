import * as THREE from 'three';
import { FIELD } from '../config.js';
import { BALL_R } from '../world/pitch.js';
import { resolveCollisions, clampToBounds } from './colliders.js';

const G = 9.8;
// rolling on grass: dv/dt = -ROLL_K v - 0.25 (see update)
const ROLL_K = 0.85;
const ROLL_C = 0.25 / ROLL_K;

// how far a ball rolled at speed v0 gets in time t (it may stop before)
export function rollDistance(v0, t) {
  if (v0 <= 0 || t <= 0) return 0;
  const tt = Math.min(t, Math.log((v0 + ROLL_C) / ROLL_C) / ROLL_K);
  return ((v0 + ROLL_C) * (1 - Math.exp(-ROLL_K * tt))) / ROLL_K - ROLL_C * tt;
}

// the speed to roll a ball so it covers dist in time t (or comes to rest there)
export function rollSpeedFor(dist, t) {
  if (dist <= 0) return 0;
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (rollDistance(m, t) < dist) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();

// Simple ball physics: gravity + bounce, rolling friction on grass, spin that
// matches the roll, obstacles (trees, posts, nets...), crossbar and the
// inside of the goal net, and pushes/kicks from the player.
export class Ball {
  // goal: field dimensions of this map's goals (halfLength, goalHalfWidth, ...)
  constructor(mesh, colliders, bounds, goal = FIELD) {
    this.mesh = mesh;
    this.goal = goal;
    this.R = BALL_R;
    this.pos = mesh.position;
    this.vel = new THREE.Vector3();
    this.colliders = colliders;
    this.bounds = bounds;
    this.home = mesh.position.clone();
    this.impact = null;
    this._point = new THREE.Vector3();
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  get onGround() {
    return this.pos.y <= this.R + 0.02;
  }

  reset() {
    this.impact = null;
    this.pos.copy(this.home);
    this.vel.set(0, 0, 0);
  }

  // where the ball will be in t seconds (on the ground; the air is ignored)
  predict(t, out) {
    out.copy(this.pos);
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 1e-4 || t <= 0) return out;
    const d = rollDistance(sp, t);
    out.x += (this.vel.x / sp) * d;
    out.z += (this.vel.z / sp) * d;
    return out;
  }

  kick(dirX, dirZ, power = 13, lift = 3.2) {
    const l = Math.hypot(dirX, dirZ) || 1;
    this.impact = null;
    this.vel.set((dirX / l) * power, lift, (dirZ / l) * power);
  }

  // a dribble touch: rolls the ball on at a given speed (keeps its height)
  touch(dirX, dirZ, speed, lift = 0.3) {
    const l = Math.hypot(dirX, dirZ) || 1;
    this.vel.x = (dirX / l) * speed;
    this.vel.z = (dirZ / l) * speed;
    this.vel.y = Math.max(this.vel.y, lift);
  }

  // the player's legs as a moving circle: the ball never passes through them
  // and mostly drops dead at the feet (soft contact) instead of bouncing away
  pushFrom(px, pz, pvx, pvz, radius) {
    if (this.pos.y > this.R + 0.6) return false;
    const dx = this.pos.x - px;
    const dz = this.pos.z - pz;
    const min = radius + this.R;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) return false;
    const d = Math.sqrt(d2) || 1e-4;
    const nx = dx / d;
    const nz = dz / d;
    this.pos.x = px + nx * min;
    this.pos.z = pz + nz * min;
    const rel = (this.vel.x - pvx) * nx + (this.vel.z - pvz) * nz;
    if (rel < 0) {
      const e = 0.25;
      this.vel.x -= (1 + e) * rel * nx;
      this.vel.z -= (1 + e) * rel * nz;
    }
    return true;
  }

  // Retain the first impact point even if substeps carry the ball away.
  _impact() {
    if (!this.impact) this.impact = this._point.copy(this.pos);
  }

  _goalFrame(dt) {
    const R = this.R;
    const G = this.goal;
    const hl = G.halfLength;
    const gw = G.goalHalfWidth;
    const gh = G.goalHeight;
    const barR = G.barR ?? 0.065;
    const p = this.pos;
    const v = this.vel;
    for (const side of [-1, 1]) {
      // crossbar: segment along z at (side*hl, gh)
      if (Math.abs(p.z) < gw + R) {
        const dx = p.x - side * hl;
        const dy = p.y - gh;
        const min = R + barR;
        const d2 = dx * dx + dy * dy;
        if (d2 < min * min) {
          const d = Math.sqrt(d2) || 1e-4;
          const nx = dx / d;
          const ny = dy / d;
          p.x = side * hl + nx * min;
          p.y = gh + ny * min;
          const vn = v.x * nx + v.y * ny;
          if (vn < 0) {
            this._impact();
            v.x -= 1.55 * vn * nx;
            v.y -= 1.55 * vn * ny;
          }
        }
      }
      // inside the goal: the net soaks up the ball's speed
      const inX = side * (p.x - side * hl);
      if (inX > 0 && inX < G.goalDepthBottom + R && Math.abs(p.z) < gw && p.y < gh + R) {
        const back = G.goalDepthBottom - (G.goalDepthBottom - G.goalDepthTop) * THREE.MathUtils.clamp(p.y / gh, 0, 1);
        if (inX > back - R) {
          p.x = side * (hl + back - R);
          this._impact();
          if (side * v.x > 0) v.x = -v.x * (G.netRebound ?? 0.12);
          v.z *= 0.6;
          v.y = Math.min(v.y, 0.5);
        }
        if (p.y > gh - R && p.y < gh + R && inX > 0.12) {
          p.y = gh - R;
          if (v.y > 0) v.y = -v.y * 0.1;
        }
        const k = Math.exp(-dt * 2.2);
        v.x *= k;
        v.z *= k;
      }
    }
  }

  update(dt) {
    const R = this.R;
    const p = this.pos;
    const v = this.vel;
    this.impact = null;
    // sub-steps keep fast kicks from tunnelling through posts
    const steps = Math.min(22, Math.max(1, Math.ceil((Math.hypot(v.x, v.y, v.z) * dt) / 0.095)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (p.y > R + 1e-4 || v.y > 0) v.y -= G * h;
      p.addScaledVector(v, h);
      if (p.y < R) {
        p.y = R;
        if (v.y < -1.1) {
          v.y = -v.y * 0.46;
          v.x *= 0.88;
          v.z *= 0.88;
        } else {
          v.y = 0;
        }
      }
      if (p.y <= R + 1e-3) {
        // rolling resistance on grass (+ a little constant drag to stop)
        const k = Math.exp(-h * ROLL_K);
        v.x *= k;
        v.z *= k;
        const sp = Math.hypot(v.x, v.z);
        if (sp < 0.05) {
          v.x = 0;
          v.z = 0;
        } else {
          const dec = Math.min(sp, 0.25 * h);
          v.x -= (v.x / sp) * dec;
          v.z -= (v.z / sp) * dec;
        }
      } else {
        const k = Math.exp(-h * 0.05);
        v.x *= k;
        v.z *= k;
      }
      if (resolveCollisions(p, R, this.colliders, v, 0.55, p.y - R)) this._impact();
      this._goalFrame(h);
      if (clampToBounds(p, R, this.bounds, v, this.bounds.bounce ?? 0.45)) this._impact();
    }

    // spin to match the roll (or keep spinning a little in the air)
    const sp = Math.hypot(v.x, v.z);
    if (sp > 1e-3) {
      _axis.set(v.z, 0, -v.x).normalize();
      _q.setFromAxisAngle(_axis, (sp * dt) / R);
      this.mesh.quaternion.premultiply(_q);
    }
  }
}
