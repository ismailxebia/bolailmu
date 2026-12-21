import * as THREE from 'three';

const _n = new THREE.Vector3();

export class DuelSystem {
  constructor(player, opponent, ball, keeper = null, allyKeeper = null) {
    this.player = player;
    this.opponent = opponent;
    this.ball = ball;
    this.keeper = keeper;
    this.allyKeeper = allyKeeper;
    if (keeper) keeper.teammate = opponent;
    if (allyKeeper) allyKeeper.teammate = player;
    this.actors = [player, opponent.player];
    // Check again at boot contact. A low scoop can finish mid-swing.
    for (const actor of this.actors) actor.canStrike = () => this.canPlayBall(actor);
    this.owner = null;
    this.candidate = null;
  }

  ballInGoal(side) {
    return this.ball.goalSide === side;
  }

  inKeeperZone(pos = this.ball.pos) {
    return inKeeperZone(this.ball, this.keeper, pos);
  }

  get playState() {
    if (this.keeper?.holdingBall) return 'keeper_ball';
    if (this.allyKeeper?.holdingBall) return 'ally_keeper_ball';
    if (this.ballInGoal(-1)) return 'goal_left';
    if (this.ballInGoal(1)) return 'goal_right';
    const f = this.ball.goal;
    const p = this.ball.pos;
    if (Math.abs(p.z) > f.halfWidth + 0.5 || Math.abs(p.x) >= this.ball.goalLine) return 'out_of_play';
    return 'live';
  }

  canPlayBall(actor) {
    if (actor.defending) return false;
    const play = this.playState;
    if (play !== 'live' && play !== 'out_of_play') return false;
    return !this.owner || this.owner === actor;
  }

  beginFrame(dt = 0) {
    this.candidate = null;
    const play = this.playState;
    // Both nets stay scored until the celebration finishes or is skipped.
    if (play !== 'live') {
      this.owner = play === 'keeper_ball' || play === 'ally_keeper_ball' ? 'keeper' : null;
      for (const a of this.actors) {
        a.controlAllowed = false;
        a.hasBall = false;
        a.touchPlan = null;
        a.kickQueue = null;
      }
      return play;
    }
    if (this.owner === 'keeper') this.owner = null;
    if (this.owner && !this.owner.hasBall) this.owner = null;
    for (const a of this.actors) a.controlAllowed = false;
    if (this.owner) {
      this.owner.controlAllowed = !this.owner.reaction;
      return play;
    }
    let best = Infinity;
    for (const a of this.actors) {
      if (a.defending || a.reaction || a.controlLock > 0 || a.touchCD > dt || a.character.kicking) continue;
      if (a === this.opponent.player && this.opponent.action) continue;
      // A low scoop is still a live contest for the attacker. Keep the
      // keeper's teammate from taking the same ball mid-gather.
      const ownKeeper = a === this.player ? this.allyKeeper : this.keeper;
      if (ownKeeper?.state === 'knee_scoop' && ownKeeper.pos.distanceToSquared(this.ball.pos) < 2.25) continue;
      const dx = this.ball.pos.x - a.pos.x;
      const dz = this.ball.pos.z - a.pos.z;
      const r = Math.hypot(dx, dz);
      const f = a.facing;
      const along = dx * f.x + dz * f.z;
      const side = dx * f.z - dz * f.x;
      const rel = Math.hypot(this.ball.vel.x - a.vel.x, this.ball.vel.z - a.vel.z);
      if (r >= 0.9 || along <= 0.05 || Math.abs(side) >= 0.6 || rel >= 7 || this.ball.pos.y >= this.ball.R + 0.12) continue;
      const score = r + rel * 0.018 + (a.hasBall ? -0.2 : 0);
      if (score < best) {
        best = score;
        this.candidate = a;
      }
    }
    if (this.candidate) this.candidate.controlAllowed = true;
    return play;
  }

  endFrame() {
    if (this.keeper?.holdingBall || this.allyKeeper?.holdingBall) {
      for (const actor of this.actors) {
        if (actor.hasBall || actor.kickQueue) this.releaseBall(actor);
      }
      this.owner = 'keeper';
      return this.owner;
    }
    if (this.owner && !this.owner.hasBall) this.owner = null;
    if (!this.owner) {
      const held = this.actors.filter((a) => a.hasBall);
      if (held.length) {
        this.owner = held.includes(this.candidate) ? this.candidate : held[0];
        for (const a of held) if (a !== this.owner) a.hasBall = false;
      }
    }
    return this.owner;
  }

  releaseBall(victim, tackler = null, lock = 0.35) {
    if (victim) {
      victim.hasBall = false;
      victim.touchPlan = null;
      victim.kickQueue = null;
      victim.controlLock = Math.max(victim.controlLock, lock);
      victim.onBallLost?.();
    }
    if (tackler) {
      tackler.hasBall = false;
      tackler.touchPlan = null;
      tackler.controlLock = Math.max(tackler.controlLock, 0.08);
    }
    this.owner = null;
  }

  resolveBodies(dt = 1 / 60) {
    const actors = [this.player, this.opponent];
    if (this.keeper) actors.push(this.keeper);
    if (this.allyKeeper) actors.push(this.allyKeeper);
    resolvePlayerBodies(actors, this.keeper, this.allyKeeper, dt);
  }
}

// Preserve lateral momentum across the running controller's next velocity
// solve. At a square face-off a small sidestep lets each player escape along
// the tangent. A stationary pair has no input energy and stays at rest.
function shoulderContact(a, b, n, closing, dt) {
  if (!a.bump || !b.bump || a.reaction || b.reaction || a.defending || b.defending) return;
  const forwardA = a.wish.x * n.x + a.wish.y * n.z;
  const forwardB = -b.wish.x * n.x - b.wish.y * n.z;
  const tangent = (a.vel.z - b.vel.z) * n.x - (a.vel.x - b.vel.x) * n.z;
  const slide = (a.bump.z - b.bump.z) * n.x - (a.bump.x - b.bump.x) * n.z;
  const turn = Math.abs(slide) > .08 ? Math.sign(slide) : Math.abs(tangent) > .05 ? Math.sign(tangent) : 1;
  const drive = Math.max(forwardA, forwardB, 0);
  const side = drive * turn * Math.min(1.05, 9 * dt + closing * .072);
  const recoil = Math.min(.83, Math.max(0, closing - .6) * .105);
  if (closing > .05) {
    a.bump.x -= n.x * recoil + n.z * side;
    a.bump.z += n.x * side - n.z * recoil;
    b.bump.x += n.x * recoil + n.z * side;
    b.bump.z -= n.x * side - n.z * recoil;
    a.bump.clampLength(0, 1.35);
    b.bump.clampLength(0, 1.35);
    if (closing > 1.1) {
      a.braceAgainst(n, -1, closing);
      b.braceAgainst(n, 1, closing);
    }
  }
}

export function resolvePlayerBodies(actors, keeper = null, allyKeeper = null, dt = 1 / 60) {
  for (let i = 0; i < actors.length; i++) {
    for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i].player ?? actors[i], b = actors[j].player ?? actors[j];
      if (((a === keeper || a === allyKeeper) && a.diveLift >= 0.35)
        || ((b === keeper || b === allyKeeper) && b.diveLift >= 0.35)) continue;
      _n.set(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z);
      const minD = a.radius + b.radius;
      const d2 = _n.lengthSq();
      if (d2 >= minD * minD) continue;
      let d = Math.sqrt(d2);
      if (d < 1e-5) {
        _n.set(1, 0, 0);
        d = 1e-5;
      } else _n.multiplyScalar(1 / d);
      const invA = a.reaction?.phase === 'getup' ? 0.45 : 1;
      const invB = b.reaction?.phase === 'getup' ? 0.45 : 1;
      const total = invA + invB;
      const correction = (minD - d) * 0.72;
      a.pos.addScaledVector(_n, -correction * invA / total);
      b.pos.addScaledVector(_n, correction * invB / total);
      const rel = (a.vel.x - b.vel.x) * _n.x + (a.vel.z - b.vel.z) * _n.z;
      shoulderContact(a, b, _n, rel, dt);
      if (rel > 0) {
        const impulse = -(1.05 * rel) / total;
        a.vel.addScaledVector(_n, impulse * invA);
        b.vel.addScaledVector(_n, -impulse * invB);
      }
      if (a.speedF !== undefined) a.speedF = Math.max(0, a.vel.x * a.facing.x + a.vel.z * a.facing.z);
      if (b.speedF !== undefined) b.speedF = Math.max(0, b.vel.x * b.facing.x + b.vel.z * b.facing.z);
    }
  }
}

export function inKeeperZone(ball, k, pos = ball.pos) {
  const f = ball.goal;
  const kState = k?.state;
  const keeperClaiming = !!k && (
    k.holdingBall
    || kState === 'rush'
    || kState === 'pickup'
    || kState === 'gather'
    || kState === 'knee_scoop'
    || kState === 'retrieve_goal'
    || kState === 'dive'
    || kState === 'kick_clear'
  );
  const inPenaltyBox = pos.x >= f.halfLength - f.penaltyDepth
    && pos.x <= f.halfLength + f.goalDepthBottom
    && Math.abs(pos.z) <= f.penaltyHalfWidth;
  if (keeperClaiming && inPenaltyBox) return true;
  if (kState === 'rush' && pos === ball.pos && ball.onGround) {
    const next = ball.predict(0.32, _n);
    if (next.x >= f.halfLength - f.penaltyDepth && next.x <= f.halfLength
      && Math.abs(next.z) <= f.penaltyHalfWidth) return true;
  }
  return pos.x >= f.halfLength - f.goalAreaDepth - 0.5
    && pos.x <= f.halfLength + f.goalDepthBottom
    && Math.abs(pos.z) <= f.goalAreaHalfWidth + 0.5;
}
