import * as THREE from 'three';
import { chargeRate, stepFireCharge, tryFireCharge, TRACK_FLAME_TIME, TRACK_CHAR_TIME } from './fireCharge.js';
import { Player } from './player.js';
import { TackleController } from './tackle.js';
import { resolveCollisions, clampToBounds } from './colliders.js';

const clamp = THREE.MathUtils.clamp;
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

export class Opponent extends TackleController {
  constructor(character, colliders, bounds, field, start = null, actor = null) {
    start ??= { x: field.halfLength * 0.35, z: -3, yaw: -Math.PI / 2 };
    super(actor ?? new Player(character, colliders, bounds, start));
    this.field = field;
    this.start = start;
    this.state = 'return';
    this.decisionT = 0;
    this.kickCD = this.chargeCD = 0;
    this.chargeTrail = null;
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
  }

  get charge() { return this.action?.type === 'fire_charge' ? this.action : null; }

  get chargeRate() { return chargeRate(this.charge); }

  reset() {
    if (this.charge) this.onChargeCancel?.();
    this.player.place(this.start.x, this.start.z, this.start.yaw);
    this.state = 'return';
    this.action = null;
    this.decisionT = 0;
    this.engaged = false;
    this._settled = false;
    this.secureT = 0;
    this.wasPossession = false;
    this.throttle = 0.65;
    this.tackleCD = this.slideCD = this.kickCD = this.chargeCD = 0;
    this.chargeTrail = null;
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
      } else if (play === 'goal_right') {
        // Stay calmly out of the player's celebration lane & hero shot.
        this.throttle = 0.35;
        this.moveX = clamp(this.field.halfLength * 0.45, 4, this.field.halfLength - 3);
        this.moveZ = -Math.min(5.2, this.field.halfWidth * 0.38);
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
      const covering = duel.keeper?.state === 'rush' || duel.keeper?.state === 'knee_scoop';
      const lane = covering ? (this.pos.z >= ball.pos.z ? 1.6 : -1.6) : 0;
      this.moveZ = clamp(ball.pos.z * 0.65 + lane, -this.field.goalAreaHalfWidth, this.field.goalAreaHalfWidth);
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
    // Once the seal is held, close down the shooting lane and face the
    // ball. Extra animation time must not create a new tackle on a held boot.
    const shot = human.ultimate;
    if (shot?.kind === 'anaconda' && shot.casting && shot.holdTime > 0) {
      const step = Math.max(0, 1 - 1.9 / Math.max(.01, ballDistance));
      this.state = 'contain';
      this.throttle = .55;
      this.moveX = this.pos.x + (ball.pos.x - this.pos.x) * step;
      this.moveZ = this.pos.z + (ball.pos.z - this.pos.z) * step;
      return;
    }
    if (!human.hasBall || humanDistance > this.engageRadius * 1.3) this.engaged = false;
    else if (humanDistance <= this.engageRadius && (human.pos.x > -2 || humanDistance < 4.5)) this.engaged = true;
    if (human.hasBall && this.engaged) {
      if (this.fireChargeEnabled !== false && tryFireCharge(this, human, ball, duel, humanDistance)) return;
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

  tickCharge(dt) {
    this.chargeCD = Math.max(0, this.chargeCD - dt);
    if (!this.chargeTrail) return;
    this.chargeTrail.age += dt;
    if (this.chargeTrail.age >= TRACK_FLAME_TIME + TRACK_CHAR_TIME) this.chargeTrail = null;
  }

  _updateAction(dt, human, ball, duel, prevBallPos, targetPrev, targetCurr) {
    if (this.action.type === 'fire_charge') {
      stepFireCharge(this, dt, human, ball, duel, targetPrev, targetCurr);
      return;
    }
    super._updateAction(dt, human, ball, duel, prevBallPos, targetPrev, targetCurr);
  }

  update(dt, human, ball, camera, duel, prevBallPos = ball.pos, pace = 1, realDt = dt) {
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
    this.tickCharge(dt);
    this.kickCD = Math.max(0, this.kickCD - dt);
    if (this.player.reaction) {
      if (this.charge) this.onChargeCancel?.();
      this.state = 'reaction';
      this.action = null;
      this.player.update(dt, _idleInput, camera, ball);
      this._savePoses(human);
      return;
    }
    // Advance once per frame, before subdividing contact physics. A new
    // decision below starts at zero, after the previous frame has elapsed.
    if (this.charge && !this.action.brake) this.action.t += realDt;
    if (this.action) {
      this._runActionFrame(dt, human, ball, duel, prevBallPos);
      return;
    }
    this.decisionT -= dt;
    // Yield on the keeper's first stride, even between AI decisions.
    if (this.state === 'chase_loose' && duel.inKeeperZone()) this.decisionT = 0;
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
    this.player.update(dt, input, camera, ball, false, pace);
    this._savePoses(human);
  }
}
