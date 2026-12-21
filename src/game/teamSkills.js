import { Vector3 } from 'three';
import { FIRE_REACTION_TIME } from './fireTornado.js';
import { SHIELD_ERUPT, SHIELD_RISE, SHIELD_OFFSET, SHIELD_CURVE } from './waterShield.js';
import { tryFireCharge } from './fireCharge.js';
import { markUltimateGoal } from './netImpact.js';
import { idle, pitchAxes, distance } from './passing.js';
import { available } from './squads.js';

// Team AI owns movement and passing. The duel controllers take over only the
// rigs involved in a cast. They use the same ball, contacts and match clock.
export class TeamSkills {
  constructor(match, opponent, shot, fire, defense, shield, celebration, goalNet) {
    this.match = match;
    this.spinAxis = new Vector3();
    this.choice = { choosing: false, remaining: 0 };
    this.declined = false;
    this.opponent = opponent;
    this.shot = shot;
    this.fire = fire;
    this.defense = defense;
    this.shield = shield;
    this.celebration = celebration;
    this.goalNet = goalNet;
    this.red = fire.side > 0;
    this.home = this.red ? fire : shot;
    this.away = this.red ? shot : fire;
    match.skills = this;
    opponent.player.tackle = opponent;
  }

  reset() {
    const { opponent, shot, fire, defense, shield } = this;
    this.choice.choosing = this.declined = this.raising = false;
    if (opponent.charge) opponent.onChargeCancel?.();
    opponent.chargeTrail = null;
    opponent.chargeCD = 0;
    this.celebration?.reset();
    shot.cancel();
    fire.reset(fire.energy);
    defense.reset();
    shield.reset();
  }

  stopForRestart() {
    const { opponent, shot, fire } = this;
    this.choice.choosing = this.declined = this.raising = false;
    if (opponent.charge) opponent.onChargeCancel?.();
    if (opponent.charge) opponent.action = null;
    shot.cancel();
    if (fire.active) fire.reset(fire.energy);
  }

  get striking() {
    const { shot, fire } = this;
    // A sprint approach is queued before the windup animation begins.
    return shot.player.kickQueue?.target === shot.target || shot.stage === 'windup'
      || shot.stage === 'flight' || fire.attacking || fire.animating;
  }

  get locked() { return this.choice.choosing || this.raising || this.striking || this.defense.casting || this.shield.casting; }
  get captain() { return this.match.cursor === this.match.team[0]; }
  get canCast() {
    const m = this.match;
    return m.playState === 'live' && !this.locked && !m.pending && !m.buffer
      && this.shot.stage === 'idle' && !this.fire.active;
  }
  get canShoot() { return this.canCast && this.captain && this.match.team[0].hasBall; }
  get canDefend() {
    return this.canCast && this.captain && this.match.defending && !this.match.team[0].defending;
  }

  // A shot can only offer one choice. A pass, shield cooldown or a
  // keeper already in flight never interrupts play to ask for a save.
  readShot(elapsed, activate, decline) {
    const { match: m, choice, shield, shot, fire } = this;
    const { ball, allyKeeper: k } = m;
    if (this.raising) {
      this.raising = shield.casting && shield.castTime < SHIELD_ERUPT + SHIELD_RISE;
      return;
    }
    if (choice.choosing) {
      choice.remaining = Math.max(0, choice.remaining - elapsed);
      if (!shield.available || decline || choice.remaining < 1e-8 || activate) {
        choice.choosing = false;
        this.declined = true;
        this.raising = !decline && activate && choice.remaining > 1e-8 && shield.request(false);
      }
      return;
    }
    if (m.owner || ball.vel.x >= 0 || m.lastTouch !== -1) this.declined = false;
    const shark = this.red && shot.stage === 'flight' && !shot.clash;
    if (!m.full || this.declined || fire.active || (!shark && this.striking) || m.owner || m.flight
        || m.lastTouch !== -1 || !shield.available || ball.vel.x > -8.5 || this.defense.casting
        || (k.state !== 'guard' && k.state !== 'brace' && k.state !== 'knee_scoop')) return;
    const gap = ball.pos.x + ball.goal.halfLength;
    if (gap > 7.6 || gap < SHIELD_OFFSET + SHIELD_CURVE + ball.R + .2) return;
    const pred = k._predictGoalCross(ball, shark, shot);
    if (!pred || Math.abs(pred.z) > k.field.goalHalfWidth || pred.y > k.field.goalHeight) return;
    choice.choosing = true;
    choice.remaining = FIRE_REACTION_TIME;
  }

  // Evaluate before the next CPU pass decision. A player switching to a
  // different shirt never transfers a queued strike or its energy.
  begin(realDt, frameDt, input, cinema) {
    const { match: m, opponent: npc, fire, defense, shield } = this;
    defense.tick(realDt);
    shield.tick(realDt);
    const q = input.consume('ultimate'), e = input.consume('trap');
    const z = input.consume('shield'), ordinary = input.consume('ordinary');
    if (this.celebration?.active && q && this.celebration.age > .85) {
      m.kickoff(m.nextSide);
      return;
    }
    if (m.retry || m.restart) {
      if (!m.directing) input.cancelCharge();
      return;
    }
    const wasChoosing = this.choice.choosing || this.raising;
    this.readShot(frameDt, z, ordinary);
    if (wasChoosing || this.choice.choosing) {
      input.cancelCharge();
      return;
    }
    if (q && this.canShoot && this.home.request(cinema)) {
      m.started = true;
      m.cushion = null;
    }
    if (e && this.canDefend) defense.requestTrap(cinema);
    if (!this.red && fire.active) fire.stepDefense(frameDt, shield, z, ordinary);
    if (this.canCast && m.started) {
      const carrier = m.owner;
      if (z) shield.request(cinema);
      else if (carrier === npc.player && carrier === m.previousOwner && m.possessionTime > .25 && available(carrier)) {
        this.away.request(cinema);
      } else if (!carrier && !m.full) shield.maybeAutoTrigger(m.ball, cinema);
    }
    // Fire Charge is the red CPU captain's signature challenge. Keep its
    // original target through the windup, even if a pass changes selection.
    if (this.canCast && !this.red && m.started && available(npc.player) && m.owner === m.active
        && !m.rivals.some(a => a.defending)
        && tryFireCharge(npc, m.active, m.ball, m, distance(npc.pos, m.active.pos))) {
      npc.victim = m.active;
      npc._savePoses(m.active);
      npc.player.defending = true;
    }
    if (this.locked) input.cancelCharge();
  }

  advance(realDt, frameDt, input, camera) {
    const { match: m, shot, fire, defense, shield, opponent: npc } = this;
    // Keep the goal marked for the full net impact and scorer timeline.
    // The normal restart timer must never cut the cinematic short.
    if (this.celebration?.active) {
      const c = this.celebration;
      const landing = fire.animating && fire.actor === c.player;
      if (landing) fire.castStep(realDt);
      m.settle(realDt, c.player);
      if (c.update(realDt, m.ball, landing) === 'kickoff') m.kickoff(m.nextSide);
      shot.update(realDt, realDt);
      fire.update(realDt, realDt, frameDt);
      return realDt;
    }
    if (fire.choosing || this.choice.choosing || this.raising) {
      // No player can travel, tackle, or sweep through the stationary ball.
      // Advance only the visible idle poses, particles and spin.
      const b = m.ball;
      const focus = m.follow;
      focus.aiming = focus.save = true;
      focus.pos.lerpVectors(m.allyKeeper.pos, b.pos, .45).setY(0);
      focus.vel.set(0, 0, 0);
      focus.width = Math.max(9.5, distance(m.allyKeeper.pos, b.pos) + 4.5);
      for (const a of m.players) {
        if (!a.reaction && !a.defending && !(a === fire.actor && fire.animating)) {
          a.character.update(realDt, { speed: 0, look: b.pos });
        }
      }
      if (fire.animating) fire.castStep(realDt);
      m.keeper.watch(realDt, b);
      if (this.raising) shield.castStep(realDt, b);
      else m.allyKeeper.watch(realDt, b, 'brace');
      if (!fire.choosing) {
        this.spinAxis.set(b.vel.z, 0, -b.vel.x).normalize();
        b.mesh.rotateOnWorldAxis(this.spinAxis, realDt * 19);
      }
      fire.update(realDt, 0, frameDt);
      shot.update(realDt, 0);
      return realDt;
    }
    const rate = defense.rate * shield.rate * (this.striking ? 1 : npc.chargeRate);
    const dt = shot.stepTime(realDt) * rate * fire.rate;
    const worldDt = realDt * shot.worldRate * rate * fire.worldRate;
    npc.tickCharge(worldDt);
    if (npc.charge && !npc.charge.brake) npc.charge.t += realDt;
    if (m.retry || !this.striking) {
      const casting = defense.casting;
      if (casting) defense.castStep(realDt);
      if (dt > 0) m.step(dt, casting || shield.casting ? idle : input, camera);
      if (shield.casting) shield.castStep(realDt, m.ball);
    } else {
      this.advanceStrike(realDt, dt, worldDt);
    }
    shot.update(realDt, dt);
    fire.update(realDt, dt, frameDt);
    return worldDt;
  }

  advanceStrike(realDt, dt, worldDt) {
    const { match: m, shot, fire, shield, red } = this;
    const { ball, before, keepers: [ally, rival] } = m;
    const fireHolds = fire.stage === 'windup' || fire.resisting;
    const caster = fire.attacking || fire.animating ? fire.actor : shot.player;
    m.lastTouch = caster.attack;
    const guarding = caster.attack > 0 ? rival : ally;
    const saves = guarding.stats.saves, blocks = shield.blocks;
    before.copy(ball.pos);
    for (const a of m.players) {
      a.controlAllowed = false;
      a.struck = false;
      if (a === fire.actor && fire.animating) continue;
      const elapsed = a === caster ? dt : worldDt;
      if (elapsed <= 0) continue;
      if (a.tackle.action) {
        a.tackle._runActionFrame(elapsed, a.tackle.victim, ball, m, before);
        a.defending = !!a.tackle.action;
      } else a.update(elapsed, idle, pitchAxes, ball);
    }
    if (fire.animating) fire.castStep(realDt);
    if (dt > 0 && !caster.struck && !m.holder && !fireHolds) {
      shot.steer?.(dt);
      ball.update(dt, fire.stage !== 'flight', before);
      if (!red && fire.stage === 'flight') fire.collideWaterShield(shield, before);
      else shield.collideBall(ball, before, m.rivals[0]);
    }
    const otherDt = shot.casting ? worldDt : dt;
    const keeperDt = shot.kind === 'anaconda' && shot.cinematic && rival.drivenBack
      && rival.state === 'knockback' ? realDt : otherDt;
    if (keeperDt > 0) rival.update(keeperDt, ball, m.team[0], red ? null : shot, before, red ? fire : null);
    if (shield.casting) shield.castStep(realDt, ball);
    else if (otherDt > 0) ally.update(otherDt, ball, m.rivals[0], red ? shot : null, before, red ? null : fire);
    if (dt > 0 && !fireHolds && fire.stage === 'flight') fire.collideKeeper(red ? rival : ally, before);
    if (guarding.stats.saves !== saves || shield.blocks !== blocks) m.lastTouch = -caster.attack;
    if (ball.goalSide) {
      markUltimateGoal(ball, shot, fire);
      if (ball.goalEntry?.ultimate) {
        this.celebration?.trigger(ball.pos, (caster === fire.actor ? fire : shot).cinematic, {
          side: ball.goalSide, scorer: caster, defender: caster === m.team[0] ? m.rivals[0] : m.team[0],
          ball, goalNet: this.goalNet,
        });
      }
    }
    if (m.holder) {
      m.clearPlay();
      if (shot.stage === 'windup') shot.cancel();
    }
    m.decision = 0;
    m.finishFrame();
  }
}
