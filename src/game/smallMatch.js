import { MathUtils, Vector3 } from 'three';
import { pitchInput } from './input.js';
import { inReach, planKick } from './shooting.js';
import { TackleController } from './tackle.js';
import { inKeeperZone, resolvePlayerBodies } from './duel.js';
import { approach, distance, face, firstContact, idle, passPace, pitchAxes, runTo } from './passing.js';
import { arrival, chooseAttack, coordinate, keeperOutlet } from './pairTactics.js';

import { Restart, crossing } from './restart.js';
import { startCheers, endCheers, cheerStep } from './teamCheer.js';
import { launchThrow } from './keeper.js';
import { aimThrow, available, nearest, pickPass, positions, quickOutlet, teams } from './squads.js';

const { smoothstep } = MathUtils;
const stick = new Vector3(), point = new Vector3();

// One decision for a slowly rolling ball. Only this actor may start close
// control in Player.update. Faster passes use the posed boot sweep instead.
export function closeClaim(actors, ball, dt) {
  if (ball.pos.y > ball.R + .12) return null;
  let best = Infinity, winner = null;
  for (const a of actors) {
    if (!available(a) || a.touchCD > dt) continue;
    const dx = ball.pos.x - a.pos.x, dz = ball.pos.z - a.pos.z, f = a.facing;
    const d = Math.hypot(dx, dz), rel = Math.hypot(ball.vel.x - a.vel.x, ball.vel.z - a.vel.z);
    if (d >= .9 || rel >= 7 || dx*f.x + dz*f.z <= .05 || Math.abs(dx*f.z - dz*f.x) >= .6) continue;
    const score = d + .018 * rel;
    if (score < best || (score === best && a.matchId < winner.matchId)) {
      winner = a;
      best = score;
    }
  }
  return winner;
}

// Two or four outfielders per side. Positive X belongs to the human
// attack. Ball ownership, input selection and the destination are independent.
export class SmallMatch {
  constructor(team, rivals, keepers, ball, home = 'yellow', away = home === 'red' ? 'yellow' : 'red') {
    this.full = team.length === 4;
    this.home = home;
    this.away = away;
    this.kits = [teams[home], teams[away]];
    this.team = team;
    this.rivals = rivals;
    this.keepers = keepers;
    this.ball = ball;
    ball.trackEdges = this.full;
    this.players = [...team, ...rivals];
    this.actors = [...this.players, ...keepers];
    this.before = new Vector3();
    this.follow = { pos: new Vector3(), vel: new Vector3(), width: 15 };
    for (const [i, pair] of [team, rivals].entries()) {
      const opponents = i ? team : rivals;
      const keeper = keepers[i];
      keeper.humanDistribution = i === 0;
      keeper.role = 'GK';
      keeper.number = 1;
      keeper.outletPlanner = () => keeperOutlet(keeper, pair, opponents);
      keeper.onThrow = () => this.distribute(keeper);
      keeper.onClear = () => {
        this.lastTouch = -keeper.side;
        this.clearPlay();
      };
      for (const [index, a] of pair.entries()) {
        a.matchId = i * team.length + index;
        a.slot = index;
        a.number = this.kits[i].numbers[index];
        a.role = positions[index].code;
        a.mates = pair.filter(m => m !== a);
        a.attack = i ? -1 : 1;
        a.mate = this.full ? null : a.mates[0];
        a.tackle = new TackleController(a);
        a.destination = new Vector3();
        a.canStrike = () => this.playState === 'live' && (this.pending?.actor === a || a.ultimate?.stage === 'windup') && !a.reaction;
      }
    }
    this.reset();
  }

  // The original keeper and effect controllers read these views of play.
  get keeper() { return this.keepers[1]; }
  get allyKeeper() { return this.keepers[0]; }
  get opponent() {
    const carrier = this.rivals.find(a => a.hasBall);
    return (carrier ?? nearest(this.rivals, this.ball.pos)).tackle;
  }
  inKeeperZone() { return inKeeperZone(this.ball, this.keeper); }
  get mate() { return this.active.mate ?? this.nextDefender(); }
  get directing() {
    const k = this.keepers[0];
    if (this.restart) return this.restart.ready;
    return !this.retry && k.state === 'hold' && !k.orderedThrow;
  }
  get cursor() { return this.holder === this.keepers[0] ? this.holder : this.active; }
  get holder() { return this.keepers.find(k => k.holdingBall) ?? null; }
  get owner() { return this.holder ?? this.players.find(a => a.hasBall) ?? null; }
  get playState() { return this.retry || this.restart ? 'restart' : this.holder ? 'keeper' : 'live'; }
  get defending() {
    return !this.retry && !this.restart && !this.holder && !this.active.hasBall && this.flight?.receiver !== this.active;
  }

  reset() {
    this.score = [0, 0];
    this.kickoff(1);
  }

  kickoff(sign) {
    endCheers(this.actors);
    this.lastKicker = null;
    this.restart = null;
    this.skills?.reset();
    this.delivery = null;
    this.active = this.team[0];
    this.lastTouch = sign;
    this.started = sign < 0;
    this.retry = this.manualTime = this.switchDelay = this.decision = this.possessionTime = 0;
    this.sincePass = 10;
    this.completed = 0;
    this.previousOwner = null;
    this.clearPlay();
    for (const k of this.keepers) k.reset();
    for (const a of this.players) {
      const taking = a.attack === sign;
      const wide = a.slot === 1;
      if (this.full) {
        const slot = positions[a.slot];
        const x = slot.x + (taking ? 0 : a.slot === 0 ? 4.6 : 2.6);
        a.place(-a.attack * x, a.attack * slot.z * this.ball.goal.halfWidth, a.attack * Math.PI / 2);
      } else a.place(-a.attack * (taking ? wide ? 1.7 : .5 : wide ? 7.8 : 5.4),
        wide ? -a.attack * 5 : taking ? 0 : -a.attack * 1.5, a.attack * Math.PI / 2);
      a.job = '';
      a.defending = a.struck = a.settingShot = false;
      a.tackle.action = null;
      a.tackle.slideCD = a.tackle.tackleCD = 0;
      a.tackle.contact = false;
    }
    this.ball.reset();
    this.ball.pos.set(0, this.ball.R, 0);
    (sign > 0 ? this.team : this.rivals)[0].hasBall = true;
    this.message = sign > 0 ? 'Gerak atau oper untuk mulai' : 'Bola ' + this.kits[1].name;
    this.framePlay();
  }

  clearPlay() {
    this.pending = this.flight = this.buffer = this.cushion = null;
    this.decision = 0;
    for (const a of this.players) {
      a.hasBall = false;
      a.touchPlan = a.kickQueue = null;
    }
  }

  // TackleController calls this only after a real boot or body contact.
  releaseBall(victim, tackler, lock) {
    if (victim) {
      victim.controlLock = Math.max(victim.controlLock, lock);
      if (victim.hasBall || victim === this.pending?.actor || !this.owner) this.clearPlay();
    } else this.clearPlay();
    if (tackler.tackle.contact) this.lastTouch = tackler.attack;
    tackler.controlLock = Math.max(tackler.controlLock, .08);
    this.message = 'Perebutan bola';
  }

  distribute(keeper) {
    this.clearPlay();
    this.lastTouch = -keeper.side;
    let receiver = keeper.outlet;
    if (keeper.orderedThrow && !receiver && keeper.humanDistribution) {
      // Only after release can an available player run to the chosen point.
      // Never redirect the ball or promise possession.
      const target = keeper.throwTarget;
      receiver = this.team.filter(available).reduce((best, a) =>
        !best || arrival(a, target) < arrival(best, target) ? a : best, null);
      if (receiver && arrival(receiver, target) > keeper.flightTime + .35) receiver = null;
    }
    if (!receiver) {
      this.message = 'Lemparan jauh';
      return;
    }
    this.flight = { actor: keeper, receiver, target: keeper.throwTarget.clone(), aim: keeper.orderedThrow?.aim ?? idle,
      remaining: keeper.flightTime, through: false };
    if (receiver.attack > 0) this.active = receiver;
    this.message = 'Operan kiper';
  }

  aimKeeper(camera, aim, power, quick = false) {
    if (!this.directing) return null;
    const k = this.keepers[0];
    if (this.restart) return this.delivery = this.restart.plan(this, camera, aim, power, quick);
    const plan = quick ? quickOutlet(k, this.team, this.rivals, camera, aim) : aimThrow(k, camera, aim, power);
    plan.aim = { x: aim.x, y: aim.y };
    k.throwTarget.copy(plan.target);
    k.aiming = true;
    this.delivery = plan;
    return plan;
  }

  preview(camera, kind, aim, power) {
    const a = this.active;
    if (this.retry || !a.hasBall || !inReach(a, this.ball)) return null;
    const plan = kind === 'shot'
      ? planKick(a, this.ball, nearest(this.rivals, a.pos), camera, aim, Math.max(.2, power))
      : pickPass(a, this.rivals, this.ball, camera, aim, power, kind === 'through');
    return plan && { ...plan, kind, power };
  }

  request(camera, kind, aim, power) {
    if (this.retry || this.pending || this.buffer) return false;
    if (kind === 'throw' || kind === 'outlet') {
      const plan = this.aimKeeper(camera, aim, power, kind === 'outlet');
      if (!plan) return false;
      if (this.restart) this.restart.order(this, plan);
      else this.keepers[0].orderedThrow = plan;
      return true;
    }
    if (this.restart) return false;
    if (this.flight?.receiver === this.active && this.flight.remaining <= .22) {
      this.buffer = { actor: this.active, kind, aim: { ...aim }, power };
      return true;
    }
    const plan = this.preview(camera, kind, aim, power);
    if (!plan) return false;
    return this.queue(this.active, plan, aim);
  }

  queue(actor, plan, aim = idle) {
    if (!actor.hasBall || this.pending || !available(actor)) return false;
    const shot = plan.kind === 'shot';
    const accepted = actor.requestKick({
      power: shot ? plan.power : .13 + plan.power * .35,
      target: plan.target,
      onMiss: () => {
        if (this.pending?.actor !== actor) return;
        this.clearPlay();
        this.message = 'Bola lepas';
      },
      onContact: () => {
        this.clearPlay();
        this.lastKicker = actor;
        this.lastTouch = actor.attack;
        const b = this.ball;
        const x = plan.target ? plan.target.x - b.pos.x : plan.x;
        const z = plan.target ? plan.target.z - b.pos.z : plan.z;
        if (shot) {
          b.kick(x, z, plan.speed, plan.lift);
          this.message = 'Tembakan';
          return;
        }
        if (plan.loft) {
          launchThrow(b, plan.target);
          b.onKick?.(b.speed);
          return;
        }
        const { time, speed } = passPace(Math.hypot(x, z), plan.power, plan.through);
        b.kick(x, z, speed, 0);
        if (actor.attack < 0) this.sincePass = 0;
        if (plan.receiver) {
          this.flight = { ...plan, actor, remaining: time, aim: { ...aim } };
          if (actor.attack > 0) this.active = plan.receiver;
        }
        this.message = !plan.receiver ? 'Operan bebas' : plan.through ? 'Terobosan' : 'Operan datar';
      },
    });
    if (accepted) {
      this.started = true;
      this.pending = { ...plan, actor };
      this.decision = 0;
    }
    return accepted;
  }

  nextDefender(input = idle, camera = pitchAxes) {
    const dir = pitchInput(input, camera, stick).normalize();
    const aim = this.ball.predict(.25, point);
    let best = Infinity, candidate = null;
    for (const a of this.active.mates) {
      if (!available(a)) continue;
      const dx = a.pos.x - this.active.pos.x, dz = a.pos.z - this.active.pos.z;
      const score = arrival(a, aim, true) - 2.4 * (dx * dir.x + dz * dir.z) / Math.max(.1, Math.hypot(dx, dz));
      if (score < best) { best = score; candidate = a; }
    }
    return candidate;
  }

  switchPlayer(input, camera) {
    if (!this.defending) return false;
    const next = this.nextDefender(input, camera);
    if (!next) return false;
    this.active = next;
    this.manualTime = .75;
    this.decision = 0;
    return true;
  }

  challenge(a, slide = false) {
    if (!available(a) || this.playState !== 'live' || a.hasBall || a.mates.some(m => m.hasBall)) return false;
    const t = a.tackle;
    if (t.tackleCD > 0 || t.slideCD > 0) return false;
    const others = a.attack > 0 ? this.rivals : this.team;
    const victim = others.find(o => o.hasBall) ?? nearest(others, this.ball.pos);
    if (a.mates.some(m => m.defending) || victim.defending) return false;
    t.victim = victim;
    t._savePoses(victim);
    this.ball.predict(slide ? .18 : .11, point);
    t._startAction(slide ? 'slide' : 'standing_tackle', point);
    a.defending = true;
    return true;
  }

  decide() {
    const owner = this.owner;
    coordinate(this.team, this.rivals, this.keepers[0], this);
    coordinate(this.rivals, this.team, this.keepers[1], this);
    if (this.defending) {
      const aim = this.ball.predict(.25, point);
      const next = this.nextDefender();
      const better = next && arrival(next, aim, true) + (this.flight ? .45 : .24) < arrival(this.active, aim, true);
      if (!this.skills?.defense.casting && next && (this.active.reaction ||
          (!this.manualTime && !this.switchDelay && better && !this.active.defending))) {
        this.active = next;
        this.switchDelay = .65;
      }
    }
    if (this.rivals.includes(owner) && !this.pending && this.possessionTime > .35 && available(owner)) {
      const plan = chooseAttack(owner, this.team, this.keepers[0], this);
      if (plan) this.queue(owner, plan);
    }
    for (const a of this.players) {
      if (a === this.active || a.job !== 'press' || !available(a)) continue;
      const d = distance(a.pos, this.ball.pos);
      if (d > 1.06 || !owner || this.possessionTime < .18) continue;
      const f = a.facing, p = this.ball.pos;
      if ((p.x - a.pos.x)*f.x + (p.z - a.pos.z)*f.z > .38*d) this.challenge(a);
    }
    this.decision = .12;
  }

  movement(a, dt, input, camera) {
    const human = a === this.active && !this.holder;
    const plan = this.flight ?? this.pending;
    let move = idle, axes = pitchAxes;
    if (plan?.receiver === a) {
      if (human && plan === this.flight && !input.charging && plan.remaining > .28 &&
          Math.hypot(input.x, input.y) > .1 && Math.hypot(input.x - plan.aim.x, input.y - plan.aim.y) > .3) {
        plan.manual = true;
      }
      if (plan.manual) { move = input; axes = camera; }
      else move = approach(a, plan, this.ball, dt);
    } else if (human && input.contain && this.defending) {
      this.ball.predict(.13, point);
      point.x -= .62;
      pitchInput(input, camera, stick);
      point.addScaledVector(stick, .85);
      move = runTo(a, point, 6.1);
      if (move === idle) face(a, this.ball.pos, dt);
    } else if (human) {
      move = input;
      axes = camera;
    } else {
      move = runTo(a, a.destination, a.pace);
      if (move === idle) face(a, this.ball.pos, dt);
    }
    a.update(dt, move, axes, this.ball, (human && input.charging) || this.pending?.actor === a,
      a.attack < 0 && a.hasBall ? this.skills?.defense.pace ?? 1 : 1);
  }

  updatePlayers(dt, input, camera) {
    const { ball, owner } = this;
    const claim = !owner && !this.flight && !this.pending && closeClaim(this.players, ball, dt);
    for (const a of this.players) {
      const t = a.tackle;
      t.tackleCD = Math.max(0, t.tackleCD - dt);
      t.slideCD = Math.max(0, t.slideCD - dt);
      a.controlAllowed = a === claim;
      a.struck = false;
      if (a === this.skills?.defense.player && this.skills.defense.casting) continue;
      if (!t.action) this.movement(a, dt, input, camera);
    }
    for (const a of this.players) {
      const t = a.tackle;
      if (!t.action) continue;
      t.contact = false;
      t._runActionFrame(dt, t.victim, ball, this, this.before);
      a.defending = !!t.action;
    }
    resolvePlayerBodies(this.actors, ...this.keepers, dt);
    const c = this.cushion;
    if (c) {
      c.age += dt;
      if (c.age > .14 || !c.actor.hasBall || c.actor.character.kicking) this.cushion = null;
      else c.actor.character.receive(c.side, c.lateral, 1 - smoothstep(c.age, .025, .14), c.age / .14);
    }
  }

  receive(hit, input, camera) {
    const { ball, flight, buffer } = this;
    const { actor } = hit;
    ball.edge = null;
    this.lastTouch = actor.attack;
    const expected = flight?.receiver === actor;
    this.clearPlay();
    if (hit.body || hit.rel > 11.5) {
      ball.vel.multiplyScalar(-.28);
      actor.touchCD = .09;
      this.message = 'Bola memantul';
      return;
    }
    actor.hasBall = true;
    actor.touchCD = .08;
    actor.touchedT = .24;
    this.cushion = { ...hit, age: 0 };
    if (expected && actor.attack > 0) {
      this.buffer = buffer;
      this.completed++;
    }
    pitchInput(input, camera, stick);
    if (actor === this.active && !this.buffer && !input.charging && stick.lengthSq() > .01) {
      stick.normalize();
      ball.launch(stick.x, stick.z, input.sprint ? 4.3 : 2.15, 0);
      actor.lastKind = 'push';
    } else {
      ball.vel.set(0, 0, 0);
      actor.lastKind = 'trap';
    }
    this.message = expected ? 'Operan sukses' : 'Bola direbut';
  }

  integrate(dt, input, camera) {
    const { ball, before } = this;
    const held = this.holder;
    const struck = this.players.some(a => a.struck);
    let hit = null;
    if (!held && !struck) {
      const owner = this.owner;
      if (owner?.ballRadius && owner !== this.cushion?.actor) {
        ball.pushFrom(owner.pos.x, owner.pos.z, owner.vel.x, owner.vel.z, owner.ballRadius);
      }
      ball.update(dt, true, before);
      if (this.skills?.shield.collideBall(ball, before, this.rivals.find(a => a.hasBall) ?? this.rivals[0])) {
        this.lastTouch = 1;
        this.clearPlay();
      }
      // A planted ball between two sets of boots stays under close control
      // until a challenge. Re-testing stationary overlaps causes a flicker
      // between two owners without either player actually moving the ball.
      const landing = (this.flight?.loft || this.flight?.actor?.throwStyle === 'overarm') && ball.pos.y < ball.R + .12;
      if ((!ball.edge || Math.abs(ball.pos.z) >= ball.touchLine || Math.abs(ball.pos.x) >= ball.goalLine)
          && (ball.onGround || landing) && !ball.goalSide && !this.pending && ball.speed > (owner ? 1.4 : .2)) {
        hit = firstContact(this.players, before, ball, a =>
          a.attack !== owner?.attack && available(a) && a.touchCD <= 0 &&
          (a.pos.x - before.x) * ball.vel.x + (a.pos.z - before.z) * ball.vel.z > 0);
      }
    }
    // A pending outfield hit truncates the sweep. A glove reaching the
    // ball earlier can still take it. Never simulate a held ball twice.
    for (const [i, k] of this.keepers.entries()) {
      const pair = i ? this.rivals : this.team;
      const other = i ? this.team : this.rivals;
      k.teammate = pair.find(a => a.hasBall) ?? nearest(pair, ball.pos);
      const threat = other.find(a => a.hasBall) ?? nearest(other, ball.pos);
      const saves = k.stats.saves, clears = k.stats.clearances;
      if (i === 0 && this.skills?.shield.casting) continue;
      k.update(dt, ball, threat, null, before);
      if (k.holdingBall || k.stats.saves !== saves || k.stats.clearances !== clears) {
        this.lastTouch = -k.side;
        hit = null;
        if (k !== held) this.clearPlay();
        this.message = k.holdingBall ? 'Bola di kiper' : 'Ditepis';
      }
    }
    if (hit) this.receive(hit, input, camera);
    if (this.flight && !held && !struck) {
      this.flight.remaining -= dt;
      if (this.flight.remaining < -.45 || ball.impact || ball.speed < .2) {
        this.flight = this.buffer = null;
        this.decision = 0;
      }
    }
  }

  // Let a strike, dive or slide settle during the short restart interval.
  // No new challenges, input or claims are permitted after a crossing.
  settle(dt, scorer = null) {
    this.before.copy(this.ball.pos);
    if (!this.ball.goalEntry?.held) this.ball.update(dt);
    for (const a of this.players) {
      if (a === scorer) continue;
      a.controlAllowed = false;
      const move = cheerStep(a, this, dt);
      if (a.tackle.action) {
        a.tackle._runActionFrame(dt, a.tackle.victim, this.ball, this, this.before);
        a.defending = !!a.tackle.action;
      } else a.update(dt, move, pitchAxes, this.ball);
    }
    if (this.ball.goalSide) {
      for (const k of this.keepers) {
        cheerStep(k, this, dt);
        k.update(dt, this.ball, null, null, this.before, null, true);
      }
    }
  }

  step(dt, input, camera) {
    const { ball } = this;
    if (this.restart) {
      if (!input.charging) this.delivery = null;
      this.restart.step(this, dt);
      return;
    }
    // A low frame rate can otherwise skip the boots between descent and rebound.
    if (dt > 1/60 + 1e-8 && (this.flight?.loft || this.flight?.actor?.throwStyle === 'overarm') && ball.pos.y < .9) {
      const steps = Math.ceil(dt * 60);
      for (let i = 0; i < steps; i++) this.step(dt / steps, input, camera);
      return;
    }
    if (this.directing) {
      const k = this.keepers[0];
      k.aiming = !!input.charging;
      if (!k.aiming) this.delivery = null;
    } else if (!this.holder) this.delivery = null;
    if (this.retry) {
      this.retry -= dt;
      if (this.retry <= 0) this.kickoff(this.nextSide);
      else this.settle(dt);
      return;
    }
    if (!this.started) {
      if (Math.hypot(input.x, input.y) < .05) {
        for (const k of this.keepers) k.watch(dt, ball);
        for (const a of this.players) {
          a.controlAllowed = false;
          a.update(dt, idle, pitchAxes, ball);
        }
        return;
      }
      this.started = true;
      this.message = 'Bola ' + this.kits[0].name;
    }
    this.manualTime = Math.max(0, this.manualTime - dt);
    this.switchDelay = Math.max(0, this.switchDelay - dt);
    this.sincePass += dt;
    if (this.buffer && !this.flight) {
      const { actor, kind, aim, power } = this.buffer;
      this.buffer = null;
      if (this.active === actor && actor.hasBall) this.request(camera, kind, aim, power);
    }
    const owner = this.owner;
    if (owner !== this.previousOwner) {
      this.possessionTime = this.decision = 0;
      this.previousOwner = owner;
    }
    this.possessionTime += dt;
    this.decision -= dt;
    if (this.decision <= 0) this.decide();
    this.before.copy(ball.pos);
    this.updatePlayers(dt, input, camera);
    this.integrate(dt, input, camera);
    const now = this.owner;
    if (now) this.lastKicker = null;
    if (now?.attack) this.lastTouch = now.attack;
    if (this.team.includes(now)) this.active = now;
    if (this.pending && this.pending.actor !== now) this.clearPlay();
    this.finishFrame();
  }

  finishFrame() {
    const { ball } = this;
    const exit = !this.holder && crossing(ball, this.before, this.lastTouch);
    if (exit && this.full) {
      this.lastKicker = null;
      this.skills?.stopForRestart();
      this.restart = new Restart(this, exit);
    } else if (ball.goalSide || exit) {
      if (ball.goalSide) this.score[ball.goalSide > 0 ? 0 : 1]++;
      this.nextSide = -ball.goalSide || -this.lastTouch;
      this.message = ball.goalSide ? 'Gol ' + this.kits[ball.goalSide > 0 ? 0 : 1].name + '!' : 'Bola keluar';
      this.clearPlay();
      this.retry = 1.6;
      if (ball.goalSide) startCheers(this);
    }
    this.framePlay();
  }

  framePlay() {
    const { follow, ball, active } = this;
    const x = ball.pos.x, z = ball.pos.z;
    follow.restart = follow.save = false;
    follow.aiming = !!this.holder && this.delivery?.style === 'overarm';
    if (this.holder) {
      const k = this.holder;
      const target = this.delivery?.target ?? k.throwTarget;
      const reach = this.delivery ? Math.abs(k.pos.x - target.x) : 13;
      const centerX = this.delivery ? (k.pos.x + target.x) * .5 : k.pos.x - k.side * reach * .48;
      follow.pos.set(centerX, 0, (k.pos.z + target.z) * .5);
      follow.width = Math.max(18, reach + 8 + Math.abs(k.pos.z - target.z) * .22);
      follow.vel.set(0, 0, 0);
      return;
    }
    const mate = this.full ? nearest(active.mates, ball.pos) : active.mate;
    const option = this.defending ? x : mate.pos.x;
    const look = MathUtils.clamp(ball.vel.x * .42, -5, 5);
    // Include nearby defenders in the opening shot even on portrait phones.
    // Keep the ball central when a defender drops all the way to goal.
    if (this.full) {
      let left = Math.min(x + look, x, active.pos.x), right = Math.max(x + look, x, active.pos.x);
      for (const a of this.players) {
        left = Math.min(left, Math.max(x - 10, a.pos.x));
        right = Math.max(right, Math.min(x + 10, a.pos.x));
      }
      follow.pos.set((left + right) * .5, 0, .68 * z + .32 * active.pos.z);
      follow.width = Math.max(20, right - left + 6);
      follow.vel.copy(active.vel).multiplyScalar(.25);
      return;
    }
    const [one, two] = this.rivals;
    const left = Math.min(x + look, x, active.pos.x, option,
      Math.max(x - 8, Math.min(one.pos.x, two.pos.x)));
    const right = Math.max(x + look, x, active.pos.x, option,
      Math.min(x + 8, Math.max(one.pos.x, two.pos.x)));
    follow.pos.set((left + right) * .5, 0, (z * 2 + active.pos.z + mate.pos.z) / 4);
    follow.width = Math.max(12, right - left + 6);
    follow.vel.copy(active.vel).multiplyScalar(.25);
  }
}
