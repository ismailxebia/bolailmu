import * as THREE from 'three';
import { Player } from './player.js';
import { closestSegments, copyCapsules, interpolateCapsules, sweepCapsules } from './contacts.js';
import { applyReaction } from './reaction.js';
import { resolveCollisions, clampToBounds } from './colliders.js';

const clamp = THREE.MathUtils.clamp;
const smooth = THREE.MathUtils.smoothstep;
const wrap = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _input = { x: 0, y: 0, sprint: false, charging: false };
const _idleInput = { x: 0, y: 0, sprint: false, charging: false };

export class Opponent {
  constructor(character, colliders, bounds, field, start = null) {
    this.field = field;
    this.bounds = bounds;
    this.start = start || { x: field.halfLength * 0.35, z: -3, yaw: -Math.PI / 2 };
    this.player = new Player(character, colliders, bounds, this.start);
    this.character = character;
    this.state = 'return';
    this.action = null;
    this.decisionT = 0;
    this.tackleCD = 0;
    this.slideCD = 0;
    this.kickCD = 0;
    this.contact = false;
    this.moveX = this.start.x;
    this.moveZ = this.start.z;
    this.sprint = false;
    this.throttle = 0.65;
    this.secureT = 0;
    this.wasPossession = false;
    this.engaged = false;
    this._settled = false;
    this.engageRadius = field.halfLength * 0.28;
    this.looseRadius = field.halfLength * 0.32;
    this.attackTarget = new THREE.Vector3(-field.halfLength, 0, 0);
    this.stats = { steals: 0, standingTackles: 0, slides: 0, falls: 0 };
    this._foot = new THREE.Vector3();
    this._prevFoot = new THREE.Vector3();
    this._selfCapsules = [];
    this._prevSelfCapsules = [];
    this._targetCapsules = [];
    this._prevTargetCapsules = [];
    this._targetFrom = [];
    this._targetTo = [];
    this._st = { speed: 0, vel: this.vel, yawRate: 0, accelFwd: 0, accelSide: 0, look: null, carrying: false, touching: false };
  }

  get pos() { return this.player.pos; }
  get vel() { return this.player.vel; }
  get radius() { return this.player.radius; }
  get speed() { return this.player.speed; }
  get facing() { return this.player.facing; }
  get reaction() { return this.player.reaction; }
  get hasBall() { return this.player.hasBall; }
  set hasBall(v) { this.player.hasBall = v; }
  get ballRadius() { return this.action || this.player.reaction ? 0 : this.player.ballRadius; }
  get struck() { return this.contact || this.player.struck; }
  get controlAllowed() { return this.player.controlAllowed; }
  set controlAllowed(v) { this.player.controlAllowed = v; }
  get controlLock() { return this.player.controlLock; }
  set controlLock(v) { this.player.controlLock = v; }
  get touchPlan() { return this.player.touchPlan; }
  set touchPlan(v) { this.player.touchPlan = v; }
  get kickQueue() { return this.player.kickQueue; }
  set kickQueue(v) { this.player.kickQueue = v; }
  get speedF() { return this.player.speedF; }
  set speedF(v) { this.player.speedF = v; }
  get onBallLost() { return this.player.onBallLost; }
  set onBallLost(v) { this.player.onBallLost = v; }

  reset() {
    this.player.place(this.start.x, this.start.z, this.start.yaw);
    this.state = 'return';
    this.action = null;
    this.decisionT = 0;
    this.engaged = false;
    this._settled = false;
    this.secureT = 0;
    this.wasPossession = false;
    this.throttle = 0.65;
    this.tackleCD = this.slideCD = this.kickCD = 0;
    this.contact = false;
    this._prevTargetCapsules.length = 0;
    this.character.getCapsules(this._prevSelfCapsules);
  }

  _worldInput(x, z, camera) {
    camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1);
    _fwd.normalize();
    _right.set(-_fwd.z, 0, _fwd.x);
    _input.x = (x * _right.x + z * _right.z) * this.throttle;
    _input.y = (x * _fwd.x + z * _fwd.z) * this.throttle;
    _input.sprint = this.sprint;
    _input.charging = false;
    return _input;
  }

  _pathClear(target) {
    _v.copy(this.pos);
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.35));
    for (let i = 1; i <= steps; i++) {
      _v.set(this.pos.x + dx * i / steps, 0, this.pos.z + dz * i / steps);
      if (resolveCollisions(_v, this.radius, this.player.colliders, null, 0) || clampToBounds(_v, this.radius, this.bounds, null, 0)) return false;
    }
    return true;
  }

  _startAction(type, target, ball) {
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len, dirZ = dz / len;
    const previousFacing = this.facing;
    const side = dx * previousFacing.z - dz * previousFacing.x >= 0 ? 1 : -1;
    const yaw = Math.atan2(dirX, dirZ);
    const startYaw = this.player.yaw;
    this.player.kickQueue = null;
    this.player.touchPlan = null;
    this._settled = false;
    const slide = type === 'slide';
    const speed = slide ? clamp(this.speed + 1.8, 6.2, 7.2) : Math.max(1.2, this.speed * 0.45);
    this.action = {
      type, t: 0, dirX, dirZ, side, speed,
      startYaw, targetYaw: yaw, startSpeed: this.speedF,
      hitBall: false, hitBody: false,
    };
    this.character.getFootContact(side, this._prevFoot);
    this.character.getCapsules(this._prevSelfCapsules);
    this.player.struck = false;
    this.state = type;
    if (slide) {
      this.slideCD = 2;
      this.stats.slides++;
    } else {
      this.tackleCD = 0.9;
      this.stats.standingTackles++;
    }
    this.vel.set(dirX * speed, 0, dirZ * speed);
    this.moveX = target.x;
    this.moveZ = target.z;
  }

  _facingTarget(target) {
    const dx = target.x - this.pos.x, dz = target.z - this.pos.z;
    const f = this.facing;
    return dx * f.x + dz * f.z > 0.55 * Math.hypot(dx, dz);
  }

  _canSlide(human, ball) {
    if (this.slideCD > 0 || human.speed < 3.8) return false;
    const dx = ball.pos.x - this.pos.x;
    const dz = ball.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.35 || d > 2.65) return false;
    const alignment = (dx * this.facing.x + dz * this.facing.z) / Math.max(d, 1e-4);
    if (alignment < 0.5) return false;
    const toNpcX = this.pos.x - human.pos.x;
    const toNpcZ = this.pos.z - human.pos.z;
    if (toNpcX * human.facing.x + toNpcZ * human.facing.z < -0.25) return false;
    ball.predict(0.28, _v2);
    return this._facingTarget(_v2) && this._pathClear(_v2);
  }

  _decide(human, ball, duel) {
    this.sprint = false;
    const play = duel.playState;
    if (play !== 'live') {
      this.state = play.startsWith('goal') ? 'goal' : 'cover';
      this.engaged = false;
      if (play === 'keeper_ball') {
        // Open an unblocked short-pass angle slightly outside the penalty box away from the striker.
        this.throttle = 0.65;
        const passX = this.field.halfLength - this.field.penaltyDepth - 0.5;
        const sideSign = human.pos.z >= 0 ? -1 : 1;
        const wideZ = sideSign * Math.min(4.8, this.field.halfWidth * 0.36);
        this.moveX = clamp(passX, 2, this.field.halfLength - 2);
        this.moveZ = clamp(wideZ, -this.field.halfWidth + 2, this.field.halfWidth - 2);
      } else {
        this.throttle = 0.5;
        this.moveX = this.field.halfLength * 0.35;
        this.moveZ = clamp(ball.pos.z * 0.2, -4, 4);
      }
      return;
    }
    if (duel.inKeeperZone(ball.pos) && !this.hasBall) {
      this.state = 'cover_box';
      this.engaged = false;
      this.throttle = 0.55;
      const edgeX = this.field.halfLength - Math.min(this.field.penaltyDepth, this.field.goalAreaDepth + 3.2);
      this.moveX = clamp(edgeX, -this.field.halfLength + 1, this.field.halfLength - 1);
      this.moveZ = clamp(ball.pos.z * 0.65, -this.field.goalAreaHalfWidth, this.field.goalAreaHalfWidth);
      return;
    }
    if (this.hasBall) {
      const humanDistance = Math.hypot(human.pos.x - this.pos.x, human.pos.z - this.pos.z);
      if (this.secureT < 0.4) {
        this.state = 'secure';
        this.throttle = 0.45;
        this.moveX = this.pos.x - 1.2;
        this.moveZ = clamp(this.pos.z + (human.pos.z > this.pos.z ? -0.8 : 0.8), -this.field.halfWidth + 2, this.field.halfWidth - 2);
        return;
      }
      this.state = 'attack';
      this.throttle = 0.9;
      this.moveX = -this.field.halfLength + 1.5;
      this.moveZ = clamp(this.pos.z * 0.6 + (this.pos.z > 0 ? -1.2 : 1.2), -this.field.halfWidth + 2, this.field.halfWidth - 2);
      this.sprint = humanDistance > 2.2;
      const pressured = humanDistance < 1.35;
      const shootingRange = this.pos.x < -this.field.halfLength + 12;
      if (this.kickCD <= 0 && !this.player.kickQueue && !this.character.kicking && (pressured || shootingRange)) {
        const queued = this.player.requestKick({
          power: pressured ? 0.55 : 0.85,
          target: this.attackTarget,
          onContact: (x, z) => ball.kick(x, z, pressured ? 12 : 17, pressured ? 1.8 : 3.1),
        });
        if (queued) this.kickCD = 1.2;
      }
      return;
    }

    const ballDistance = Math.hypot(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
    const humanDistance = Math.hypot(human.pos.x - this.pos.x, human.pos.z - this.pos.z);
    if (!human.hasBall || humanDistance > this.engageRadius * 1.3) this.engaged = false;
    else if (humanDistance <= this.engageRadius && (human.pos.x > -2 || humanDistance < 4.5)) this.engaged = true;
    if (human.hasBall && this.engaged) {
      const exposed = Math.hypot(ball.pos.x - human.pos.x, ball.pos.z - human.pos.z) > 0.38 || human.speed > 4.5 || human.character.kicking;
      // A short poke should turn into the current lane, never spin to chase a ball
      // that has already crossed behind us by the predicted contact time.
      if (this.tackleCD <= 0 && exposed && ballDistance >= 0.48 && ballDistance <= 1.05 && this._facingTarget(ball.pos)) {
        ball.predict(0.10, _v2);
        if (this._facingTarget(_v2)) {
          this._startAction('standing_tackle', _v2, ball);
          return;
        }
      }
      if (this._canSlide(human, ball)) {
        this._startAction('slide', _v2, ball);
        return;
      }
      ball.predict(0.24, _v2);
      this.state = ballDistance < 2.1 ? 'contain' : 'chase';
      this.throttle = this.state === 'contain' ? 0.38 : 0.85;
      this.moveX = clamp(_v2.x + 0.55, -this.field.halfLength + 1, this.field.halfLength - 1);
      this.moveZ = clamp(_v2.z, -this.field.halfWidth + 1, this.field.halfWidth - 1);
      this.sprint = ballDistance > 4.5;
      return;
    }

    if (!human.hasBall && ballDistance <= this.looseRadius) {
      this.state = 'chase_loose';
      this.throttle = 0.9;
      ball.predict(0.22, _v2);
      this.moveX = _v2.x;
      this.moveZ = _v2.z;
      this.sprint = ballDistance > 4;
      return;
    }

    this.state = 'return';
    this.throttle = 0.6;
    this.moveX = this.field.halfLength * 0.35;
    this.moveZ = clamp(ball.pos.z * 0.3, -4, 4);
  }

  _moveAction(dt) {
    const distance = this.speed * dt;
    const steps = Math.max(1, Math.ceil(distance / 0.095));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.pos.x += this.vel.x * h;
      this.pos.z += this.vel.z * h;
      resolveCollisions(this.pos, this.radius, this.player.colliders, this.vel, 0);
      clampToBounds(this.pos, this.radius, this.bounds, this.vel, 0);
    }
    this.speedF = Math.max(0, this.vel.x * this.facing.x + this.vel.z * this.facing.z);
  }

  _applyBallContact(hit, human, ball, duel, dt) {
    const a = this.action;
    if (a.hitBall) return;
    a.hitBall = true;
    this.contact = true;
    let nx = hit.bx - hit.ax;
    let nz = hit.bz - hit.az;
    let len = Math.hypot(nx, nz);
    if (len < 1e-4) {
      nx = a.dirX;
      nz = a.dirZ;
      len = 1;
    }
    nx = nx / len * 0.65 + a.dirX * 0.35;
    nz = nz / len * 0.65 + a.dirZ * 0.35;
    len = Math.hypot(nx, nz) || 1;
    nx /= len;
    nz /= len;
    const footSpeed = dt > 0 ? Math.hypot(this._foot.x - this._prevFoot.x, this._foot.z - this._prevFoot.z) / dt : 0;
    const relative = Math.hypot(ball.vel.x - footSpeed * a.dirX, ball.vel.z - footSpeed * a.dirZ);
    const slide = a.type === 'slide';
    const speed = slide ? clamp(3.2 + relative * 0.18, 3.2, 6.5) : clamp(1.8 + relative * 0.14, 1.8, 4.2);
    ball.vel.x = nx * speed;
    ball.vel.z = nz * speed;
    ball.vel.y = Math.max(ball.vel.y, slide ? 0.65 : 0.25);
    if (human.hasBall) {
      this.stats.steals++;
      duel.releaseBall(human, this.player, 0.35);
    } else duel.releaseBall(null, this.player, 0);
  }

  _applyBodyContact(hit, human, duel) {
    const a = this.action;
    if (a.hitBody) return;
    a.hitBody = true;
    const relative = Math.hypot(this.vel.x - human.vel.x, this.vel.z - human.vel.z);
    if (relative < 1.8) return;
    const closing = (this.vel.x - human.vel.x) * a.dirX + (this.vel.z - human.vel.z) * a.dirZ;
    const slide = a.type === 'slide';
    // Project closest center-to-center pass along the swept relative velocity so
    // entry-frame capsule overlap (always ~0 at first touch) doesn't disguise a full hit.
    const rvx = this.vel.x - human.vel.x;
    const rvz = this.vel.z - human.vel.z;
    const rv2 = rvx * rvx + rvz * rvz;
    const dpx = human.pos.x - this.pos.x;
    const dpz = human.pos.z - this.pos.z;
    const tca = rv2 > 1e-4 ? clamp((dpx * rvx + dpz * rvz) / rv2, 0, 0.35) : 0;
    const passDist = Math.hypot(dpx - rvx * tca, dpz - rvz * tca);
    const lat = hit.lat ?? passDist;
    const tipFoot = hit.zone === 'foot';
    const glancing = hit.zone !== 'torso' && (
      passDist > 0.31
      || (tipFoot && lat > 0.27)
      || (hit.zone === 'leg' && passDist > 0.29 && relative < 4.6)
    );
    const solidHit = slide && !glancing && relative >= 3.2 && closing >= 1.8
      && (hit.zone === 'torso' || hit.zone === 'leg' || passDist <= 0.26);
    const fall = solidHit;
    const ultraLight = !fall && human.hasBall && !a.hitBall && relative < 5.8 && (passDist > 0.34 || (tipFoot && lat > 0.28));
    const loseBall = !ultraLight;
    const strength = fall
      ? clamp(relative / 4.8, 0.72, 1.35)
      : clamp((relative / 5.5) * (glancing ? 0.52 : 0.82), 0.30, 0.72);
    _v.set(a.dirX, 0, a.dirZ);
    applyReaction(human, fall ? 'fall' : 'stumble', _v, strength, loseBall);
    if (fall) this.stats.falls++;
    if (loseBall) duel.releaseBall(human, this.player, fall ? 1.2 : 0.28);
    this.vel.multiplyScalar(fall ? 0.56 : glancing ? 0.86 : 0.72);
  }

  _tryContacts(human, ball, duel, prevBallPos, dt, targetPrev, targetCurr) {
    const a = this.action;
    this.character.getFootContact(a.side, this._foot);
    let ballHit = null;
    if (!a.hitBall) {
      const hit = closestSegments(
        this._prevFoot.x, this._prevFoot.y, this._prevFoot.z,
        this._foot.x, this._foot.y, this._foot.z,
        prevBallPos.x, prevBallPos.y, prevBallPos.z,
        ball.pos.x, ball.pos.y, ball.pos.z,
      );
      const minD = ball.R + 0.12;
      if (hit.distSq <= minD * minD) ballHit = hit;
    }
    let bodyHit = null;
    if (!a.hitBody && !human.reaction) {
      let best = Infinity;
      for (let i = 0; i < this._selfCapsules.length; i++) {
        const s1 = this._selfCapsules[i];
        if (s1.side !== a.side || (s1.zone !== 'foot' && s1.zone !== 'leg')) continue;
        const s0 = this._prevSelfCapsules[i] || s1;
        for (let j = 0; j < targetCurr.length; j++) {
          const t1 = targetCurr[j];
          if (t1.zone !== 'foot' && t1.zone !== 'leg' && t1.zone !== 'torso') continue;
          const t0 = targetPrev[j] || t1;
          const hit = sweepCapsules([s0], [s1], [t0], [t1]);
          if (hit && hit.s < best) {
            best = hit.s;
            const depth = (s1.r + t1.r) - Math.sqrt(hit.distSq);
            const rx = -a.dirZ;
            const rz = a.dirX;
            const lat = Math.abs((hit.bx - human.pos.x) * rx + (hit.bz - human.pos.z) * rz);
            bodyHit = { ...hit, zone: t1.zone, selfZone: s1.zone, depth, lat };
          }
        }
      }
    }
    if (ballHit && (!bodyHit || ballHit.s <= bodyHit.s)) {
      this._applyBallContact(ballHit, human, ball, duel, dt);
      if (bodyHit) this._applyBodyContact(bodyHit, human, duel);
    } else if (bodyHit) {
      this._applyBodyContact(bodyHit, human, duel);
      if (ballHit) this._applyBallContact(ballHit, human, ball, duel, dt);
    } else if (ballHit) this._applyBallContact(ballHit, human, ball, duel, dt);
    this._prevFoot.copy(this._foot);
    copyCapsules(this._selfCapsules, this._prevSelfCapsules);
  }

  _updateAction(dt, human, ball, duel, prevBallPos, targetPrev, targetCurr) {
    const a = this.action;
    a.t += dt;
    this.player.controlLock = Math.max(0, this.player.controlLock - dt);
    if (a.type === 'slide' || a.type === 'standing_tackle') {
      const turnW = smooth(a.t, 0, 0.12);
      this.player.yaw = wrap(a.startYaw + wrap(a.targetYaw - a.startYaw) * turnW);
      this.character.root.rotation.y = this.player.yaw;
    }
    let pose;
    let active = false;
    let finished = false;
    let transition = false;
    if (a.type === 'standing_tackle') {
      const phase = clamp(a.t / 0.48, 0, 1);
      const speed = Math.max(0.25, a.speed * Math.sin(phase * Math.PI));
      this.vel.set(a.dirX * speed, 0, a.dirZ * speed);
      this._moveAction(dt);
      pose = { type: 'standing_tackle', phase, side: a.side, weight: smooth(a.t, 0, 0.10) * (1 - smooth(phase, 0.72, 1)) };
      active = a.t >= 0.10 && a.t <= 0.30;
      finished = phase >= 1;
    } else if (a.type === 'slide') {
      const phase = clamp(a.t / 0.58, 0, 1);
      a.speed = Math.max(0, a.speed - 7.5 * dt);
      this.vel.set(a.dirX * a.speed, 0, a.dirZ * a.speed);
      this._moveAction(dt);
      pose = { type: 'slide', phase, side: a.side, weight: smooth(a.t, 0, 0.15) };
      active = a.t >= 0.08;
      transition = phase >= 1 || a.speed <= 0.2;
    } else {
      const phase = clamp(a.t / 0.95, 0, 1);
      this.vel.multiplyScalar(Math.exp(-dt * 8));
      this._moveAction(dt);
      pose = {
        type: 'getup',
        mode: 'slide',
        phase,
        side: a.side,
        pitch: -0.96,
        roll: -a.side * 0.28,
        weight: 1 - smooth(phase, 0.62, 1),
      };
      finished = phase >= 1;
    }
    // The physical impulse is immediate. Let the gait blend out of the
    // preceding stride instead of switching clips in a single substep.
    const gait = a.type === 'slide_recover' ? 1 : smooth(a.t, 0, 0.14);
    this._st.speed = a.startSpeed + (this.speedF - a.startSpeed) * gait;
    this._st.look = ball.pos;
    this._st.action = pose;
    this.character.update(dt, this._st);
    if (a.type !== 'slide_recover') this.character.getCapsules(this._selfCapsules);
    if (active && this.action && duel.playState === 'live') this._tryContacts(human, ball, duel, prevBallPos, dt, targetPrev, targetCurr);
    else if (a.type !== 'slide_recover') {
      this.character.getFootContact(a.side, this._prevFoot);
      copyCapsules(this._selfCapsules, this._prevSelfCapsules);
    }
    if (transition && this.action) {
      a.type = 'slide_recover';
      a.t = 0;
      this.state = 'slide_recover';
    }
    if (finished) {
      const recovering = a.type === 'slide_recover';
      this.action = null;
      this.decisionT = 0;
      this.state = recovering ? 'return' : 'contain';
      if (recovering) {
        this.vel.set(0, 0, 0);
        this.speedF = 0;
      }
    }
    this.player.struck = this.contact;
  }

  _runActionFrame(dt, human, ball, duel, prevBallPos) {
    if (this.action.type === 'slide_recover') {
      this._updateAction(dt, human, ball, duel, prevBallPos);
      this._savePoses(human);
      return;
    }
    human.character.getCapsules(this._targetCapsules);
    if (!this._prevTargetCapsules.length) copyCapsules(this._targetCapsules, this._prevTargetCapsules);
    const steps = Math.min(6, Math.max(1, Math.ceil(dt / (1 / 120))));
    const h = dt / steps;
    for (let i = 0; i < steps && this.action; i++) {
      interpolateCapsules(this._prevTargetCapsules, this._targetCapsules, i / steps, this._targetFrom);
      interpolateCapsules(this._prevTargetCapsules, this._targetCapsules, (i + 1) / steps, this._targetTo);
      this._updateAction(h, human, ball, duel, prevBallPos, this._targetFrom, this._targetTo);
    }
    copyCapsules(this._targetCapsules, this._prevTargetCapsules);
  }

  _savePoses(human) {
    // Our own pose is sampled on action start. Only the target's previous pose
    // is needed across frames, and only within reach of a new tackle.
    if (this.pos.distanceToSquared(human.pos) < 36) human.character.getCapsules(this._prevTargetCapsules);
    else this._prevTargetCapsules.length = 0;
  }

  update(dt, human, ball, camera, duel, prevBallPos = ball.pos) {
    this.contact = false;
    if (this.hasBall) {
      if (!this.wasPossession) this.secureT = 0;
      this.secureT += dt;
      this.wasPossession = true;
    } else {
      this.secureT = 0;
      this.wasPossession = false;
    }
    this.tackleCD = Math.max(0, this.tackleCD - dt);
    this.slideCD = Math.max(0, this.slideCD - dt);
    this.kickCD = Math.max(0, this.kickCD - dt);
    if (this.player.reaction) {
      this.state = 'reaction';
      this.action = null;
      this.player.update(dt, _idleInput, camera, ball);
      this._savePoses(human);
      return;
    }
    if (this.action) {
      this._runActionFrame(dt, human, ball, duel, prevBallPos);
      return;
    }
    this.decisionT -= dt;
    if (this.decisionT <= 0) {
      this.decisionT = 0.12;
      this._decide(human, ball, duel);
    }
    if (this.action) {
      this._runActionFrame(dt, human, ball, duel, prevBallPos);
      return;
    }
    const dx = this.moveX - this.pos.x;
    const dz = this.moveZ - this.pos.z;
    const d = Math.hypot(dx, dz);
    const stopDist = this.state === 'contain' ? 0.18 : 0.25;
    if (this._settled) {
      if (d > stopDist + 0.18) this._settled = false;
    } else if (d <= stopDist) {
      this._settled = true;
    }
    if (this._settled && !this.hasBall) {
      const bx = ball.pos.x - this.pos.x;
      const bz = ball.pos.z - this.pos.z;
      if (Math.hypot(bx, bz) > 0.25) {
        const wantYaw = Math.atan2(bx, bz);
        const diff = wrap(wantYaw - this.player.yaw);
        const maxTurn = 6 * dt;
        this.player.yaw = wrap(this.player.yaw + clamp(diff * (1 - Math.exp(-dt * 9)), -maxTurn, maxTurn));
        this.character.root.rotation.y = this.player.yaw;
      }
    }
    const input = !this._settled && d > 0.05 ? this._worldInput(dx / d, dz / d, camera) : _idleInput;
    this.player.update(dt, input, camera, ball);
    this._savePoses(human);
  }

  stamps(out) {
    this.player.stamps(out);
    if (this.action?.type === 'slide') {
      out.push({ x: this.pos.x, z: this.pos.z, radius: 0.68, strength: 1, dx: this.action.dirX, dz: this.action.dirZ, outward: 0.8 });
    }
    return out;
  }
}
