import { MathUtils, Vector3 } from 'three';
import { pitchInput } from './input.js';
import { TackleController } from './tackle.js';
import { applyReaction } from './reaction.js';

export const STOMP_HIT = 0.96;
export const CAST_END = 1.56;
export const POOL_TIME = 6;
export const POOL_RADIUS = 3.8;
export const TRAP_CD = 2;
export const QUAKE_RADIUS = 4;
export const QUAKE_TRAVEL = 0.28;
export const QUAKE_TIME = 3.6;
export const QUAKE_CD = 6;
const { smoothstep } = MathUtils;

export function poolRadiusAt(age) {
  return age < 0 ? 0 : POOL_RADIUS * (0.14 + 0.86 * smoothstep(age, 0, 0.42));
}

const dir = new Vector3();
const target = new Vector3();

// The cast and its pool have separate lifetimes. The defender can run,
// slide, or regain possession while the pool stays planted on the field.
export class Defense extends TackleController {
  constructor(player, duel, shot, hero = 'player') {
    super(player);
    this.quake = hero === 'ujang';
    this.duel = duel;
    this.shot = shot;
    this.center = new Vector3();
    this.boot = new Vector3();
    this.reset();
  }

  reset() {
    this.onCancelCast?.();
    if (this.busy) {
      this.vel.set(0, 0, 0);
      this.speedF = 0;
      this.character.snapFeet();
    }
    this.castTime = -1;
    this.poolAge = -1;
    this.quakeAge = -1;
    this.quakeSpent = false;
    this.cinematic = false;
    this.action = null;
    this.contact = false;
    this.slideCD = this.trapCD = 0;
    this._prevTargetCapsules.length = 0;
    this.player.defending = false;
  }

  get castEnd() { return this.quake ? 2.13 : CAST_END; }
  get casting() { return this.castTime >= 0; }
  get busy() { return this.casting || !!this.action; }
  get available() {
    return !this.busy && !this.hasBall && this.duel.owner !== this.player && !this.player.reaction &&
      !this.character.kicking && !this.kickQueue && this.shot.stage === 'idle' && this.duel.playState === 'live';
  }
  get rate() {
    if (!this.casting) return 1;
    return 1 - 0.8 * smoothstep(this.castTime, 0, 0.24) * (1 - smoothstep(this.castTime, STOMP_HIT, CAST_END));
  }
  get radius() {
    if (this.quake) return QUAKE_RADIUS * MathUtils.clamp(this.quakeAge / QUAKE_TRAVEL, 0, 1);
    return poolRadiusAt(this.poolAge);
  }
  get pace() {
    if (this.poolAge < 0) return 1;
    const npc = this.duel.opponent.player;
    if (!npc.hasBall || this.duel.owner !== npc) return 1;
    const d = Math.hypot(npc.pos.x - this.center.x, npc.pos.z - this.center.z);
    return 0.45 + 0.55 * smoothstep(d, this.radius * 0.82, this.radius);
  }

  _commit() {
    this.player.defending = true;
    this.player.touchPlan = null;
    this.player.yawRate = this.player.accelFwd = this.player.accelSide = 0;
    this.player.dragT = this.player.turnT = this.player.cutT = 0;
    this.player.struck = false;
  }

  requestSlide(input, camera) {
    if (!this.available || this.slideCD > 0) return false;
    pitchInput(input, camera, dir);
    const neutral = dir.lengthSq() < 0.01;
    if (neutral) dir.set(this.facing.x, 0, this.facing.z);
    else dir.normalize();
    // Assist a nearby ball in the chosen lane. Once sliding, never home in.
    this.duel.ball.predict(0.22, target).sub(this.pos);
    target.y = 0;
    const distance = target.length();
    if (distance > 0.1 && distance < 3.4 && target.dot(dir) > distance * (neutral ? 0.25 : 0.82)) {
      dir.lerp(target.normalize(), neutral ? 1 : 0.7).normalize();
    }
    this._commit();
    this._startAction('slide', target.copy(this.pos).add(dir));
    this.duel.opponent.character.getCapsules(this._prevTargetCapsules);
    return true;
  }

  requestTrap(cinematic) {
    if (!this.available || this.trapCD > 0) return false;
    this._commit();
    this.castTime = 0;
    this.trapCD = this.quake ? QUAKE_CD : TRAP_CD;
    this.quakeSpent = false;
    this.quakeHits = new Set();
    this.cinematic = cinematic;
    this.center.copy(this.pos);
    this.character.getFootContact(-1, this.boot);
    this.onCast?.();
    return true;
  }

  tick(realDt) {
    this.slideCD = Math.max(0, this.slideCD - realDt);
    this.trapCD = Math.max(0, this.trapCD - realDt);
    if (this.quakeAge >= 0 && !this.casting) {
      this.quakeAge += realDt;
      if (this.quakeAge >= QUAKE_TIME) this.quakeAge = -1;
    }
    if (this.poolAge >= 0) {
      this.poolAge += realDt;
      if (this.poolAge >= POOL_TIME - 1e-8) this.poolAge = -1;
    }
    if (this.busy && (this.player.reaction || this.duel.playState !== 'live')) {
      if (this.casting && this.castTime < STOMP_HIT) this.onCancelCast?.();
      this.character.snapFeet();
      this.action = null;
      this.castTime = -1;
      this.cinematic = this.player.defending = false;
    }
  }

  slideStep(dt, previousBall) {
    this.contact = false;
    this._runActionFrame(dt, this.duel.opponent.player, this.duel.ball, this.duel, previousBall);
    this.player.defending = !!this.action;
  }

  // One outward pulse per stomp. The broken pitch left behind is cosmetic.
  _quakeImpact() {
    const targets = this.duel.rivals ?? [this.duel.opponent.player];
    for (const victim of targets) {
      if (!this.quakeHits.has(victim)) this._quakeHit(victim);
    }
    this.quakeSpent = this.quakeHits.size === targets.length || this.quakeAge >= QUAKE_TRAVEL;
  }

  _quakeHit(victim) {
    dir.subVectors(victim.pos, this.center);
    dir.y = 0;
    const distance = dir.length();
    const reached = distance <= this.radius;
    if (!reached || victim.reaction?.type === 'fall' || this.duel.playState !== 'live') return;
    this.quakeHits.add(victim);
    if (distance < .001) dir.set(this.facing.x, 0, this.facing.z);
    else dir.divideScalar(distance);
    const carrying = this.duel.owner === victim || (!this.duel.owner && victim.hasBall);
    const force = 1.32 - .5 * distance / QUAKE_RADIUS;
    victim.vel.multiplyScalar(.24);
    if (victim.tackle?.action) {
      victim.tackle.action = null;
      victim.defending = false;
    }
    applyReaction(victim, 'fall', dir, force);
    victim.controlAllowed = false;
    if (!carrying) return;
    this.duel.releaseBall(victim, this.player, 1.25);
    // Pop the ball off the near boot, to one side of the falling player.
    // Never redirect a loose pass or a shot already in flight.
    const ball = this.duel.ball;
    const side = ((ball.pos.x - victim.pos.x) * dir.z - (ball.pos.z - victim.pos.z) * dir.x) < 0 ? -1 : 1;
    ball.launch(.32 * dir.x + side * dir.z, .32 * dir.z - side * dir.x, 2.7 + force, 1.7 + .6 * force);
  }

  castStep(realDt) {
    const previous = this.castTime;
    this.castTime = Math.min(this.castEnd, previous + realDt);
    // Sample the exact impact pose even on a long frame.
    const hit = previous < STOMP_HIT && this.castTime >= STOMP_HIT;
    const t = hit ? STOMP_HIT : this.castTime;
    this.player.touchCD = Math.max(0, this.player.touchCD - realDt);
    this.vel.multiplyScalar(Math.exp(-realDt * 17));
    this._moveAction(realDt);
    this.player.controlLock = Math.max(0, this.player.controlLock - realDt);
    this._st.speed = this.speedF;
    this._st.action = {
      type: 'stomp', side: -1, phase: Math.min(1, t / STOMP_HIT),
      weight: smoothstep(t, 0, 0.23) * (1 - smoothstep(t, STOMP_HIT + 0.12, this.castEnd)),
    };
    this.character.update(realDt, this._st);
    this.character.getFootContact(-1, this.boot);
    if (hit) {
      this.center.set(this.boot.x, 0, this.boot.z);
      if (!this.quake) this.poolAge = this.castTime - STOMP_HIT;
      this.onImpact?.();
    } else if (t < STOMP_HIT) {
      this.center.set(this.boot.x, 0, this.boot.z);
    }
    if (this.quake && this.castTime >= STOMP_HIT) {
      this.quakeAge = this.castTime - STOMP_HIT;
      if (!this.quakeSpent) this._quakeImpact();
    }
    if (this.castTime >= this.castEnd) {
      this.castTime = -1;
      this.cinematic = this.player.defending = false;
    }
  }
}
