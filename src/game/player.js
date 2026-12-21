import * as THREE from 'three';
import { resolveCollisions, clampToBounds } from './colliders.js';
import { rollSpeedFor } from './ball.js';
import { pitchInput } from './input.js';
import { updateReaction } from './reaction.js';
import { THROW_IN_END, throwInPhase } from './throwIn.js';

const _move = new THREE.Vector3();
const _bp = new THREE.Vector3();
const _bp2 = new THREE.Vector3();
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const wrap = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
const toward = (a, b, step) => (a < b ? Math.min(a + step, b) : Math.max(a - step, b));
const fract = (x) => x - Math.floor(x);
const BRAKE_TURN = 15; // m/s2 slowing down, the stick held (to turn, or go slower)
const BRAKE_STOP = 9; // ... the stick let go
const SETOFF_V = 1.6; // slower than this with the ball closer than SETOFF_D: setting off
const SETOFF_D = 0.6;
const TURN_HOLD = 0.5; // after a drag-back: s of stopping to turn round over the ball
const TURN_SPEED = 0.4; // ... at no more than this

// Runner physics: the body always runs where it faces. Input sets a wanted
// direction and speed; the facing turns toward it at a rate that drops with
// speed (tight turns when walking, wide arcs when sprinting), a sharp change
// of direction at speed brakes first, speed builds up with momentum. It also
// owns ball control: a kick that steps in to plant beside the ball, and close
// control while dribbling, where the ball only ever changes course when a foot
// plays it: each touch is timed to a swinging foot and aimed so the ball is
// waiting for the next one, a step or two later, where the runner is going.
export class Player {
  constructor(character, colliders, bounds, start = { x: -1.6, z: 0.35, yaw: Math.PI / 2 }) {
    this.character = character;
    this.colliders = colliders;
    this.bounds = bounds;
    this.radius = 0.32; // the body, against trees and walls
    this.pos = character.root.position;
    this.pos.set(start.x, 0, start.z);
    this.vel = new THREE.Vector3();
    this.bump = new THREE.Vector3();
    this.contactPose = { age: 1, pitch: 0, roll: 0, weight: 0 };
    this.yaw = start.yaw;
    this.walkSpeed = 4.0; // default run (keyboard / full joystick)
    this.sprintSpeed = 6.4;
    this.speedF = 0; // speed along the facing
    this.yawRate = 0;
    this.accelFwd = 0;
    this.accelSide = 0;
    this.kickQueue = null;
    this.reaction = null;
    this.controlAllowed = true;
    this.controlLock = 0;
    this.defending = false;
    this.onReaction = null;
    this.touchCD = 0;
    this.hasBall = false; // close control
    this.touchPlan = null; // a touch on its way: { foot, wait, trap }
    this.touchC = new THREE.Vector3(); // where that foot is to meet the ball
    this.trap = false;
    this.cut = false; // the stick asks for a new way: the next touch turns the ball
    this.cutT = 0;
    this.dragT = 0; // a drag-back: the ball rolls back past the runner's legs
    this.turnT = 0; // ... while he stops and turns over it
    this.touchedT = 0; // s since the last touch is under 0.4
    this.lastKind = null;
    this.wantNow = 0;
    this.misses = 0;
    this.wish = new THREE.Vector2(); // wanted direction (unit) * input amount
    this.wantSpeed = 0;
    character.root.rotation.y = this.yaw;
    character.root.updateMatrixWorld(true);
    character.snapFeet();
    this._st = { speed: 0, vel: this.vel, yawRate: 0, accelFwd: 0, accelSide: 0, look: null };
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  get facing() {
    return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) };
  }

  // the legs, as the ball sees them (none while stepping in to strike it)
  get ballRadius() {
    const ch = this.character;
    return this.defending || this.reaction || (ch.kicking && ch.kickTime < ch.KICK_HIT + 0.055) || this.dragT > 0 ? 0 : 0.22;
  }

  // teleport (tests, restored state): stand still on the spot
  place(x, z, yaw = this.yaw) {
    this.throwFollow = 0;
    this.bump.set(0, 0, 0);
    this.contactPose.age = 1;
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.speedF = 0;
    this.hasBall = false;
    this.touchPlan = null;
    this.touchCD = this.touchedT = 0;
    this.kickQueue = null;
    this.reaction = null;
    this.controlAllowed = true;
    this.controlLock = 0;
    this.yawRate = this.accelFwd = this.accelSide = 0;
    this.cutT = 0;
    this.dragT = 0;
    this.turnT = 0;
    this.yaw = yaw;
    this.character.root.rotation.y = yaw;
    this.character.root.updateMatrixWorld(true);
    this.character.snapFeet();
  }

  braceAgainst(normal, sign, speed) {
    const pose = this.contactPose;
    if (pose.age < .18 || this.character.kicking) return;
    const f = this.facing;
    const strength = sign * clamp(speed / 6, .22, 1);
    pose.age = 0;
    pose.pitch = (normal.x * f.x + normal.z * f.z) * strength * .115;
    pose.roll = (normal.z * f.x - normal.x * f.z) * strength * .155;
  }

  // kick on the next chance: runs onto a ball that is a step or two ahead
  requestKick(opts) {
    if (this.defending || this.reaction || this.character.kicking || this.kickQueue) return false;
    this.kickQueue = { wait: 0.55, dribbling: this.hasBall, ...opts };
    return true;
  }

  update(dt, input, camera, ball, aiming = false, pace = 1) {
    const ch = this.character;
    this.struck = false;
    this.controlLock = Math.max(0, this.controlLock - dt);
    if (this.reaction) {
      this.bump.set(0, 0, 0);
      this.contactPose.age = 1;
      updateReaction(this, dt, ball, input, camera);
      return;
    }
    pitchInput(input, camera, _move);
    const amount = Math.min(1, _move.length());
    if (amount > 1e-3) _move.normalize();
    // Once charging a shot, lateral input places the strike. Carry on
    // along the approach instead of cutting the ball away from the boot.
    if (aiming && this.hasBall && amount > 0.05) _move.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const { x: wx, z: wz } = _move;
    this.wish.set(wx * amount, wz * amount);
    let wantSpeed = amount * pace * (input.sprint ? this.sprintSpeed : this.walkSpeed);
    this.settingShot = input.charging;
    this.wantSpeed = wantSpeed; // what the stick asks for (before ball control)
    let wantDir = amount > 0.05 ? Math.atan2(wx, wz) : null;
    const bx = ball.pos.x - this.pos.x;
    const bz = ball.pos.z - this.pos.z;
    const bd = Math.hypot(bx, bz) || 1e-3;

    // Run onto the *future* position of a rolling ball. After a long sprint
    // touch, wait for a catchable stride instead of swinging at empty air.
    const f0 = this.facing;
    let approaching = false;
    if (this.kickQueue && !ch.kicking) {
      const q = this.kickQueue;
      q.wait -= dt;
      const t = ch.KICK_HIT;
      ball.predict(t, _bp);
      const aimX = q.target ? q.target.x - _bp.x : (amount > 0.05 ? wx : f0.x);
      const aimZ = q.target ? q.target.z - _bp.z : (amount > 0.05 ? wz : f0.z);
      const dx = _bp.x - this.pos.x;
      const dz = _bp.z - this.pos.z;
      const distance = Math.hypot(dx, dz);
      // On a cross-body strike the runner must get alongside the ball
      // before planting. Only the forward part of the boot adds reach.
      const alignment = q.target ? (aimX * f0.x + aimZ * f0.z) / (Math.hypot(aimX, aimZ) || 1) : 1;
      const reach = 0.38 * alignment + t * Math.min(6.95, this.speedF + 1.7);
      // A cut can leave the ball right in front now but well outside the
      // swing by contact. Turn into its path before locking the hips.
      const along = dx * f0.x + dz * f0.z;
      const lateral = dx * f0.z - dz * f0.x;
      const canApproach = bd < 2.4 && (q.dribbling || bx * f0.x + bz * f0.z > 0.15 * bd) && ball.pos.y < 0.9;
      if (canApproach && q.wait > 0 && (distance > reach || along <= 0 || Math.abs(lateral) > 0.32)) {
        approaching = true;
        wantDir = Math.atan2(dx, dz);
        wantSpeed = clamp((distance - 0.25) / t, 1, this.sprintSpeed + 0.7);
      } else {
        // On the run let the next landing foot support the shot. From a
        // standstill favour the foot on the ball's side.
        const naturalLeft = Math.abs(lateral) > 0.22 || this.speedF < 1.5
          ? lateral > 0.03
          : fract(ch.gait.phase + 0.075) < 0.5;
        const left = q.foot ? q.foot === 'left' : naturalLeft;
        this.strikeSide = left ? 1 : -1;
        this.strikeTarget = q.target;
        this.strikeYaw = this.yaw;
        this.touchPlan = null;
        q.onStart?.(aimX, aimZ);
        ch.kick((contact) => {
          this.hasBall = false;
          this.touchCD = 0.5;
          this.struck = contact && (this.canStrike?.() ?? true);
          if (this.struck) q.onContact?.(aimX, aimZ);
          else q.onMiss?.();
        }, ball, { left, power: q.power ?? 1, speed: this.speedF });
        this.kickQueue = null;
      }
    }

    // ---- with the ball: the runner goes where the stick points ---------------------
    // The ball only changes course when a foot plays it. When the stick asks for
    // a new way, the runner first gets to the ball (a quick step or two), the
    // first foot that can reach it turns it that way (inside or outside of the
    // foot, or the sole to drag it back for a U-turn), then he follows it. He
    // never chases a ball off the other way for long: the touch comes within a
    // step, and a ball left behind is fetched with the next one.
    this.trap = false;
    this.cut = false;
    if (this.hasBall && !ch.kicking && !approaching && bd < 1.8) {
      const yb = Math.atan2(bx, bz);
      const along = bx * f0.x + bz * f0.z;
      const bAlong = ball.vel.x * f0.x + ball.vel.z * f0.z;
      if (wantDir !== null) {
        const bs = ball.speed;
        // already going (or lying) the way the stick points?
        const course = bs > 0.6 ? (ball.vel.x * wx + ball.vel.z * wz) / bs : (bx * wx + bz * wz) / bd;
        // or it has been left behind (the runner past it, the way he wants to go)
        const behind = bx * wx + bz * wz < 0.05 && bd < 1.1 && this.turnT <= 0;
        if ((course < Math.cos(0.4) || behind) && bd > 0.15 && this.cutT < 1.1) {
          // the next touch turns it: get to the ball first, a quick step or
          // two, so a foot can reach it (no turning away from it, no waiting
          // for it to roll back)
          this.cut = true;
          this.cutT += dt;
        }
        if (this.cut) {
          const tP = 0.22;
          ball.predict(tP, _bp);
          const px = _bp.x - this.pos.x;
          const pz = _bp.z - this.pos.z;
          const pd = Math.hypot(px, pz);
          wantDir = Math.atan2(px, pz);
          const reach = 0.3 + 0.05 * this.speedF; // ball this far ahead: a foot gets it
          wantSpeed = clamp((pd - reach) / tP, 0.9, this.sprintSpeed + 0.6);
        } else {
          if (course >= Math.cos(0.4)) this.cutT = 0;
          // the ball goes the right way: run onto its line (the runner adjusts,
          // never the ball), no more than a little off the stick
          ball.predict(0.3, _bp);
          const px = _bp.x - this.pos.x;
          const pz = _bp.z - this.pos.z;
          if (px * wx + pz * wz > 0.3) wantDir += clamp(wrap(Math.atan2(px, pz) - wantDir), -0.5, 0.5);
          // setting off with the ball at the feet: the first step plays it
          // (not the shins running into it)
          if (this.speedF < SETOFF_V && along < SETOFF_D && !this.touchPlan && this._settingOff(ball)) wantSpeed = Math.min(wantSpeed, 0.8);
          // a ball running away from the runner: go after it, a little quicker
          if (along > 1.05 + 0.06 * this.speedF && bAlong > this.speedF && !this.touchPlan) wantSpeed = Math.max(wantSpeed, Math.min(bAlong + 0.5, this.sprintSpeed));
        }
      } else {
        // stick let go: stop it with the next touch; run after it if it is
        // getting away first
        this.trap = true;
        this.cutT = 0;
        if (along > 0.62 + 0.05 * this.speedF || bAlong > 0.6) {
          wantDir = yb;
          wantSpeed = clamp(bAlong + (along - 0.55) * 3, 0, 4.5);
        }
      }
    } else this.cutT = 0;
    // after a drag-back: stop, turn round over the ball, then go
    this.turnT -= dt;
    if (this.turnT > 0 && wantDir !== null && Math.abs(wrap(wantDir - this.yaw)) > 0.6) wantSpeed = Math.min(wantSpeed, TURN_SPEED);

    // A slowed carrier may chase a long touch, within the pool's speed limit.
    if (pace < 1 && !approaching) wantSpeed = Math.min(wantSpeed, this.sprintSpeed * pace);

    // ---- facing: turn toward the wanted direction (slower at speed) ---------------
    const s = this.speedF;
    let turn = 0;
    if (wantDir !== null && !ch.kicking) {
      const diff = wrap(wantDir - this.yaw);
      const maxRate = lerp(13, 4.8, clamp(s / this.sprintSpeed, 0, 1));
      turn = clamp(diff * (1 - Math.exp(-dt * 16)), -maxRate * dt, maxRate * dt);
      this.yaw = wrap(this.yaw + turn);
      // a sharp change of direction at speed: brake, then go
      const sharp = clamp(1 - (Math.abs(diff) - 0.55) / 1.35, 0, 1);
      wantSpeed *= lerp(1, sharp, clamp((s - 1.2) / 2.5, 0, 1));
    }
    this.yawRate = dt > 0 ? turn / dt : 0;

    this.wantNow = wantSpeed;

    // ---- speed: momentum ------------------------------------------------------------
    let f = this.facing;
    const kt = ch.kickTime;
    if (ch.kicking && !ch.kickFired && kt >= 0) {
      // Leave room for the instep. The character advances before the ball
      // in this frame, so the ball has one less tick left before contact.
      const tau = Math.max(dt, ch.KICK_HIT - kt, 0.001);
      ball.predict(tau - dt, _bp);
      const ex = _bp.x - this.pos.x;
      const ez = _bp.z - this.pos.z;
      let vx, vz, forward;
      if (this.strikeTarget) {
        // Pivot through the shortest arc during the plant step. Finish
        // facing the goal before the held pose, regardless of stick input.
        const shotYaw = Math.atan2(this.strikeTarget.x - _bp.x, this.strikeTarget.z - _bp.z);
        const swivel = THREE.MathUtils.smoothstep(kt + dt, 0, 0.17);
        this.yaw = wrap(this.strikeYaw + wrap(shotYaw - this.strikeYaw) * swivel);
        f = this.facing;
        // Carry the incoming momentum through the turn. Step behind the
        // predicted contact point in the final shot's coordinate frame.
        const fx = Math.sin(shotYaw), fz = Math.cos(shotYaw);
        vx = (ex - fx * 0.33 - fz * this.strikeSide * 0.1) / tau;
        vz = (ez - fz * 0.33 + fx * this.strikeSide * 0.1) / tau;
        const scale = 7.1 / Math.max(7.1, Math.hypot(vx, vz));
        vx *= scale;
        vz *= scale;
        forward = vx * f.x + vz * f.z;
      } else {
        const al = ex * f.x + ez * f.z;
        const sd = -ex * f.z + ez * f.x;
        const reachable = al > 0 && al < 2.85 && Math.abs(sd) < 0.9;
        forward = reachable ? clamp((al - 0.33) / tau, 0, 7.1) : this.speedF * 0.5;
        const side = reachable ? clamp((sd + this.strikeSide * 0.1) / tau, -2.7, 2.7) : 0;
        vx = f.x * forward - f.z * side;
        vz = f.z * forward + f.x * side;
      }
      const dx = vx - this.vel.x;
      const dz = vz - this.vel.z;
      const dl = Math.hypot(dx, dz);
      const limit = (forward < this.speedF ? 29 : 19) * dt;
      const k = dl > limit ? limit / dl : 1;
      this.vel.x += dx * k;
      this.vel.z += dz * k;
      this.speedF = Math.max(0, this.vel.x * f.x + this.vel.z * f.z);
    } else {
      let accel;
      if (wantSpeed > s) accel = this.cut ? 12 : lerp(9.5, 4.2, clamp((s - 2) / (this.sprintSpeed - 2), 0, 1));
      else accel = amount > 0.05 ? BRAKE_TURN : BRAKE_STOP;
      if (ch.kicking) {
        // Catch the weight on the plant leg, then step through into the run.
        const release = THREE.MathUtils.smoothstep(kt, 0.36, 0.56);
        wantSpeed = Math.min(wantSpeed, lerp(1.8, this.sprintSpeed, release));
        accel = wantSpeed < s ? 22 : 8;
      }
      this.speedF = toward(s, wantSpeed, accel * dt);
      this.vel.set(f.x * this.speedF, 0, f.z * this.speedF);
    }

    if (this.bump.lengthSq() > .00001) {
      const decay = Math.exp(-7 * dt);
      this.pos.addScaledVector(this.bump, (1 - decay) / 7);
      this.bump.multiplyScalar(decay);
    }
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    if (resolveCollisions(this.pos, this.radius, this.colliders, this.vel, 0) | clampToBounds(this.pos, this.radius, this.bounds, this.vel, 0)) {
      // blocked: keep only the part of the speed that still goes forward
      this.speedF = Math.max(0, this.vel.x * f.x + this.vel.z * f.z);
    }

    // accelerations for the body lean (smoothed)
    const aF = dt > 0 ? (this.speedF - s) / dt : 0;
    this.accelFwd += (aF - this.accelFwd) * (1 - Math.exp(-dt * 10));
    const aS = -this.speedF * this.yawRate; // + = toward the runner's right
    this.accelSide += (aS - this.accelSide) * (1 - Math.exp(-dt * 10));

    // ---- ball control ------------------------------------------------------------
    this.touchCD -= dt;
    this.touchedT -= dt;
    this.dragT -= dt;
    this._control(dt, ball, f, amount, wx, wz);

    // ---- animate ----------------------------------------------------------------------
    ch.root.rotation.y = this.yaw;
    const st = this._st;
    st.speed = this.speedF;
    st.yawRate = this.yawRate;
    st.accelFwd = this.accelFwd;
    st.accelSide = this.accelSide;
    st.look = ball.pos;
    st.carrying = this.hasBall;
    st.touching = !!this.touchPlan;
    st.action = this.strikeTarget && this.strikeTarget === this.ultimate?.target
      && this.ultimate.kind === 'anaconda' && ch.kicking
      && this.ultimate.cinematic ? this.ultimate.summonPose : null;
    if (this.throwFollow > 0 && !st.action && !ch.kicking) {
      this.throwFollow = Math.max(0, this.throwFollow - dt);
      st.action = { type: 'throwIn', phase: throwInPhase(THROW_IN_END - this.throwFollow) };
    } else if (this.cheer?.weight && !st.action && !ch.kicking) {
      st.action = this.cheer;
      st.look = this.cheer.look;
    }
    const pose = this.contactPose;
    pose.age += dt;
    pose.weight = THREE.MathUtils.smoothstep(pose.age, 0, .07) * (1 - THREE.MathUtils.smoothstep(pose.age, .07, .36));
    st.contact = pose.weight && !st.action && !ch.kicking ? pose : null;
    ch.update(dt, st);
  }

  // Close control, by touches only. Possession starts when the ball is at the
  // feet. A touch is planned for a swinging foot, timed to the end of its
  // swing (where it meets the ball, the rig bends the swing onto it), and only
  // when it is needed: the runner would catch the ball up before the next
  // chance, the ball is off the line or going the wrong way, or the stick was
  // let go (a trap). The touch aims the ball at where the runner will want it a
  // step or two later.
  _control(dt, ball, f, amount, wx, wz) {
    const ch = this.character;
    const bx = ball.pos.x - this.pos.x;
    const bz = ball.pos.z - this.pos.z;
    const r = Math.hypot(bx, bz) || 1e-4;
    const rx = -f.z; // the runner's right
    const rz = f.x;
    const along = bx * f.x + bz * f.z;
    const side = bx * rx + bz * rz;
    const rel = Math.hypot(ball.vel.x - this.vel.x, ball.vel.z - this.vel.z);
    const low = ball.pos.y < ball.R + 0.12;

    if (this.hasBall) {
      // (a ball just played away hard is still his: it is meant to go there)
      if (!low || r > 1.8 || (rel > 7.5 && this.touchedT <= 0)) this.hasBall = false;
    } else if (this.controlAllowed !== false && this.controlLock <= 0 && this.touchCD <= 0 && !ch.kicking && low && r < 0.9 && along > 0.05 && Math.abs(side) < 0.6 && rel < 7) {
      this.hasBall = true;
    }
    if (!this.hasBall || ch.kicking || this.kickQueue) {
      this.touchPlan = null;
      return;
    }

    // a touch on its way: keep the foot's mark on the ball
    const hx = amount > 0.05 ? wx : f.x;
    const hz = amount > 0.05 ? wz : f.z;
    if (this.touchPlan) {
      const P = this.touchPlan;
      P.wait -= dt;
      P.kind = this._kind(hx, hz, f);
      this._mark(ball, P.kind, hx, hz);
      if (P.wait < -0.25) this.touchPlan = null; // the foot never got there
      return;
    }

    const v = this.speedF;
    if (v < 0.3 && ball.speed < 0.25 && !this.cut) return; // standing over a still ball
    const g = ch.gait;
    const step = 1 / g.cad;
    const footA = 0.2 + 0.05 * v; // where a swinging foot comes down, ahead of the hips
    const natural = footA + 0.17; // the ball there: the foot is right behind it
    // what kind of touch: on the way (laces, inside or outside of the foot), a
    // drag back with the sole for a U-turn, or a sole trap to stop it
    const kind = this._kind(hx, hz, f);
    // where the foot has to be, from the ball's centre (along, side)
    const off = kind === 'push' ? -(ball.R + 0.08) : 0;
    const offA = off * (hx * f.x + hz * f.z);
    const offS = off * (hx * rx + hz * rz);
    const quick = this.cut || (!this.trap && v < SETOFF_V && along < SETOFF_D && this._settingOff(ball));
    let foot = -1;
    let at = 0;
    for (let i = 0; i < 2; i++) {
      if (ch.feet[i].planted) continue;
      // time left in this foot's swing (to just before it strikes the ground)
      const tS = fract((i === 0 ? 0 : 0.5) - 0.07 - g.phase) * 2 * step;
      const hipS = i === 0 ? -0.1 : 0.1;
      if (quick) {
        // turning the ball (or setting off with it): the first moment in the
        // swing the foot can get to it, in front of the hips (a quick inside /
        // outside / sole touch; the foot then lands as it would)
        if (tS < 0.06) continue;
        for (let tt = Math.min(0.08, tS); ; tt = Math.min(tt + 0.03, tS)) {
          ball.predict(tt, _bp);
          const dh = this._hipsRun(tt);
          const ex = _bp.x - (this.pos.x + f.x * dh);
          const ez = _bp.z - (this.pos.z + f.z * dh);
          const dA = ex * f.x + ez * f.z + offA;
          const dS = ex * rx + ez * rz + offS - hipS;
          if (dA > -0.05 && dA < (kind === 'push' ? 0.6 : 0.45) && Math.abs(dS) < 0.35) {
            if (foot < 0 || tt < at) {
              foot = i;
              at = tt;
            }
            break;
          }
          if (tt >= tS) break;
        }
        continue;
      }
      // on the run: the foot meets the ball just before it strikes the ground
      const tau = tS;
      if (tau < 0.06 || tau > 0.22) continue;
      ball.predict(tau, _bp);
      const dh = this._hipsRun(tau);
      const ex = _bp.x - (this.pos.x + f.x * dh);
      const ez = _bp.z - (this.pos.z + f.z * dh);
      const relA = ex * f.x + ez * f.z;
      const relS = ex * rx + ez * rz;
      // how far the foot has to reach from where it would come down
      const reachS = relS + offS - hipS;
      {
        // (a ball close in is played with a shorter reach; one that has
        // rolled out ahead waits for the next step)
        // (the sole on top of it, for a trap, reaches less far)
        if (relA < 0.2 || relA - natural > (kind === 'trap' ? 0.1 : 0.3) || Math.abs(reachS) > 0.24) continue;
        // and is it needed now, or can it wait a step?
        ball.predict(tau + step, _bp2);
        const dh2 = this._hipsRun(tau + step);
        const ex2 = _bp2.x - (this.pos.x + f.x * dh2);
        const ez2 = _bp2.z - (this.pos.z + f.z * dh2);
        const relA2 = ex2 * f.x + ez2 * f.z;
        const relS2 = ex2 * rx + ez2 * rz;
        // a touch when the ball is right at the foot, when the next chance would
        // come too late (the runner on top of it), or when it drifts off the
        // line; not while it is still rolling out ahead
        const need = this.trap
          ? rel > 0.35 || relA - natural > 0.3
          : Math.abs(relA - natural) < 0.1 || relA2 < natural - 0.08 || Math.abs(relS2) > 0.2;
        if (!need) continue;
      }
      foot = i;
      at = tau;
      break;
    }
    if (foot < 0) return;
    this._mark(ball, kind, hx, hz);
    // (the kind of touch follows the stick right up to the contact)
    const P = { foot, wait: at, kind };
    if (ch.touch(foot, this.touchC, at, () => this._play(ball, P.kind))) this.touchPlan = P;
  }

  // how far the hips go in t s: speeding up or braking as they are now, until
  // they reach the speed asked for
  _hipsRun(t) {
    const v = this.speedF;
    const a = clamp(this.accelFwd, -BRAKE_TURN, 10);
    if (Math.abs(a) < 0.5) return v * t;
    const W = a > 0 ? Math.max(v, this.wantNow) : Math.min(v, Math.max(0, this.wantNow));
    const tc = clamp((W - v) / a, 0, t);
    return v * tc + 0.5 * a * tc * tc + W * (t - tc);
  }

  // the ball at rest at the feet (stopped there, or not played for a while)
  _settingOff(ball) {
    return ball.speed < 1.2 && (this.touchedT <= 0 || this.lastKind === 'trap');
  }

  // on the way (laces, inside or outside of the foot), the sole dragging it
  // back for a U-turn, or a sole trap to stop it
  _kind(hx, hz, f) {
    return this.trap ? 'trap' : hx * f.x + hz * f.z < Math.cos(1.75) ? 'drag' : 'push';
  }

  // where the foot meets the ball: behind it along the way it is to go (on top
  // of it with the sole, for a trap or a drag-back)
  _mark(ball, kind, hx, hz) {
    const c = this.touchC;
    if (kind === 'push') c.set(ball.pos.x - hx * (ball.R + 0.08), 0.075, ball.pos.z - hz * (ball.R + 0.08));
    else c.set(ball.pos.x, 0.24, ball.pos.z);
  }

  // the touch itself: a new course for the ball, to where the runner will want
  // it a step or two later
  _play(ball, kind) {
    this.touchPlan = null;
    if (!this.hasBall || this.kickQueue) return;
    // the foot has to be there (no touch from out of reach)
    if (Math.hypot(this.touchC.x - this.pos.x, this.touchC.z - this.pos.z) > (kind === 'push' ? 0.8 : 0.72)) {
      this.misses++; // (the foot went for it, the ball rolled on)
      return;
    }
    const ch = this.character;
    const f = this.facing;
    const v = this.speedF;
    const step = 1 / ch.gait.cad;
    const w = this.wish;
    const wl = Math.hypot(w.x, w.y);
    const trap = kind === 'trap';
    // where to: the stick (now), or straight on
    let hx = f.x;
    let hz = f.z;
    if (!trap && wl > 0.05) {
      hx = w.x / wl;
      hz = w.y / wl;
    }
    const turned = hx * f.x + hz * f.z < Math.cos(0.3);
    // Keep a sprint touch within the next two steps so a tap can turn
    // into a shot without waiting for the ball to slow down.
    const n = trap || turned || this.settingShot ? 1.3 : v > 5 ? 1.7 : 2;
    const T = n * step + 0.03;
    // the runner by then: braking to a stop for a trap or a drag-back (then
    // turning); otherwise along the arc the body will actually run, turning
    // onto the new way at its own rate
    let tx, tz, vEnd;
    if (trap) {
      // (the stick let go: he stops as update() brakes him)
      const run = Math.min(v * T, (v * v) / (2 * BRAKE_STOP));
      vEnd = 0;
      tx = this.pos.x + f.x * run;
      tz = this.pos.z + f.z * run;
    } else {
      // (a drag-back: braking and turning round first, as update() will)
      this._runAhead(T, hx, hz, _bp2, kind === 'drag' ? TURN_HOLD : 0);
      vEnd = _bp2.y;
      tx = _bp2.x;
      tz = _bp2.z;
    }
    const lead = 0.2 + 0.05 * vEnd + 0.17 + (trap ? 0.12 : kind === 'drag' ? 0.06 : -0.04);
    tx += hx * lead;
    tz += hz * lead;
    let dx = tx - ball.pos.x;
    let dz = tz - ball.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-3) {
      ball.vel.x = 0;
      ball.vel.z = 0;
      return;
    }
    dx /= dist;
    dz /= dist;
    // (a sole drag rolls it back gently: no more than ~3 m/s)
    const sp = Math.min(rollSpeedFor(dist, T), kind === 'drag' ? 3 : v + 5);
    ball.vel.x = dx * sp;
    ball.vel.z = dz * sp;
    this.touchCD = 0.1;
    this.touchedT = 0.4;
    this.lastKind = kind;
    this.cutT = 0;
    // dragged back: it rolls back under the runner while he turns
    if (kind === 'drag') {
      this.dragT = 0.45;
      this.turnT = TURN_HOLD;
    }
  }

  // where the runner will be T s from now heading for (hx, hz): the same turn
  // and speed rules as update(), stepped ahead. out = (x, speed then, z)
  _runAhead(T, hx, hz, out, hold = 0) {
    const want = Math.atan2(hx, hz);
    const vWant = this.wantSpeed;
    let yaw = this.yaw;
    let s = this.speedF;
    let x = this.pos.x;
    let z = this.pos.z;
    const n = Math.max(1, Math.ceil(T / 0.02));
    const h = T / n;
    for (let k = 0; k < n; k++) {
      const diff = wrap(want - yaw);
      const maxRate = lerp(13, 4.8, clamp(s / this.sprintSpeed, 0, 1));
      yaw += clamp(diff * (1 - Math.exp(-h * 16)), -maxRate * h, maxRate * h);
      const sharp = clamp(1 - (Math.abs(diff) - 0.55) / 1.35, 0, 1);
      let ws = vWant * lerp(1, sharp, clamp((s - 1.2) / 2.5, 0, 1));
      if (k * h < hold && Math.abs(diff) > 0.6) ws = Math.min(ws, TURN_SPEED);
      const accel = ws > s ? lerp(9.5, 4.2, clamp((s - 2) / (this.sprintSpeed - 2), 0, 1)) : BRAKE_TURN;
      s = toward(s, ws, accel * h);
      x += Math.sin(yaw) * s * h;
      z += Math.cos(yaw) * s * h;
    }
    return out.set(x, s, z);
  }

  // where the grass gets pressed this frame: the body, plus each planted foot
  stamps(out) {
    const sp = this.speed;
    const moving = Math.min(sp / 2, 1);
    const dx = sp > 0.05 ? (this.vel.x / sp) * moving : 0;
    const dz = sp > 0.05 ? (this.vel.z / sp) * moving : 0;
    out.push({ x: this.pos.x, z: this.pos.z, radius: 0.42, strength: 0.75, dx, dz, outward: 0.9 });
    for (const ft of this.character.feet) {
      if (!ft.planted) continue;
      out.push({ x: ft.pos.x + Math.sin(ft.yaw) * 0.04, z: ft.pos.z + Math.cos(ft.yaw) * 0.04, radius: 0.2, strength: 1, dx: dx * 0.6, dz: dz * 0.6, outward: 0.8 });
    }
    return out;
  }
}
