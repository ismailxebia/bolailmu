import { MathUtils, Vector3 } from 'three';
import { pitchInput } from './input.js';
import { resolvePlayerBodies } from './duel.js';
import { approach, distance, face, firstContact, idle, passPace, pitchAxes, planPass, runTo } from './passing.js';
import { inReach, planKick } from './shooting.js';

export const DRILLS = ['Diam', 'Lari', 'Dijaga'];
const { smoothstep } = MathUtils;
const stick = new Vector3();

// A repeatable two-on-one exercise. All three actors use Player locomotion.
// Only a boot contact transfers the cursor. A flight never owns the ball.
export class PassingLab {
  constructor(first, partner, defender, ball, drill = 0) {
    this.team = [first, partner];
    this.defender = defender;
    this.actors = [...this.team, defender];
    this.ball = ball;
    this.follow = { pos: new Vector3(), vel: new Vector3() };
    this.before = new Vector3();
    this.run = new Vector3();
    for (const actor of this.actors) {
      actor.canStrike = () => this.active === actor && !this.retry && !this.flight;
    }
    this.reset(drill);
  }

  get mate() { return this.active === this.team[0] ? this.team[1] : this.team[0]; }
  get owner() { return this.actors.find(a => a.hasBall) ?? null; }

  reset(drill = this.drill) {
    this.drill = drill;
    this.active = this.team[0];
    // Avoid the worn centre circle. Leave space for a return or a finish.
    const x = this.ball.goal.halfLength * .42;
    this.active.place(x - 4.5, 2, Math.PI / 2);
    this.mate.place(x + 3.5, -1.4, Math.atan2(-7.5, 3.4));
    this.defender.place(x + .7, drill === 2 ? -.38 : 3.9, -Math.PI / 2);
    this.ball.reset();
    this.ball.pos.set(x - 4, this.ball.R, 2);
    this.active.hasBall = true;
    this.pending = this.flight = this.buffer = this.cushion = null;
    this.runTime = this.retry = this.completed = 0;
    this.message = ['Oper ke 07', 'Oper ke pelari', 'Cari celah di sisi bek'][drill];
    this.follow.pos.lerpVectors(this.active.pos, this.mate.pos, .5);
    this.follow.vel.set(0, 0, 0);
    this.follow.width = 11.8;
  }

  preview(camera, kind, aim, power) {
    if (this.retry || this.flight || !inReach(this.active, this.ball)) return null;
    if (kind === 'shot') return planKick(this.active, this.ball, this.defender, camera, aim, Math.max(.2, power));
    return planPass(this.active, this.mate, this.defender, this.ball, camera, aim, power, kind === 'through', this.drill === 1);
  }

  request(camera, kind, aim, power) {
    if (this.retry || this.pending || this.buffer) return false;
    if (this.flight) {
      if (this.flight.remaining > .22 || this.flight.receiver !== this.active) return false;
      this.buffer = { kind, aim: { ...aim }, power };
      return true;
    }
    const plan = this.preview(camera, kind, aim, power);
    if (!plan) return false;
    const actor = this.active;
    const queued = actor.requestKick({
      power: kind === 'shot' ? power : .13 + power * .35,
      target: plan.target,
      onMiss: () => {
        this.pending = null;
        this.message = 'Bola lepas';
      },
      onContact: () => {
        this.pending = null;
        const b = this.ball;
        if (kind === 'shot') {
          if (plan.target) b.kick(plan.target.x - b.pos.x, plan.target.z - b.pos.z, plan.speed, plan.lift);
          else b.kick(plan.x, plan.z, plan.speed, plan.lift);
          this.message = 'Tembakan';
          return;
        }
        const { time, speed } = passPace(distance(b.pos, plan.target), power, plan.through);
        b.kick(plan.target.x - b.pos.x, plan.target.z - b.pos.z, speed, 0);
        this.flight = { ...plan, remaining: time, aim: { ...aim } };
        this.runTime = 0;
        if (plan.receiver) {
          this.active = plan.receiver;
          if (this.drill === 1) this.offerRun(actor);
        }
        this.message = !plan.receiver ? 'Operan bebas' : plan.through ? 'Terobosan' : 'Operan datar';
      },
    });
    if (queued) this.pending = plan;
    return queued;
  }

  offerRun(actor) {
    this.run.copy(actor.pos);
    this.run.x = Math.min(this.ball.goal.halfLength - 1, this.run.x + 4.4);
    this.runTime = 1.5;
  }

  updateActors(dt, input, camera) {
    const { active, mate, defender, ball, pending, flight } = this;
    const receiver = flight?.receiver ?? pending?.receiver;
    for (const a of this.actors) a.controlAllowed = a === active && !flight && !this.retry;
    let move = input, axes = camera;
    if (this.retry) move = idle;
    else if (flight?.receiver === active) {
      // A new direction opens the first touch. With time to spare the
      // user can leave the assisted run entirely and miss the pass.
      const changed = Math.hypot(input.x - flight.aim.x, input.y - flight.aim.y) > .3;
      if (changed && Math.hypot(input.x, input.y) > .1 && flight.remaining > .28 && !input.charging) {
        flight.manual = true;
      }
      if (!flight.manual) {
        move = approach(active, flight, ball, dt);
        axes = pitchAxes;
      }
    }
    let support = idle;
    if (receiver === mate) support = approach(mate, pending, ball, dt);
    else if (!this.retry && !mate.character.kicking) {
      if (this.runTime > 0) support = runTo(mate, this.run, 3.8);
      else face(mate, ball.pos, dt);
    }
    face(defender, ball.pos, dt);
    active.update(dt, move, axes, ball, input.charging || !!pending);
    mate.update(dt, support, pitchAxes, ball);
    defender.update(dt, idle, pitchAxes, ball);
    resolvePlayerBodies(this.actors);
    if (this.cushion) {
      const c = this.cushion;
      c.age += dt;
      if (c.age > .14 || c.actor.character.kicking) this.cushion = null;
      else c.actor.character.receive(c.side, c.lateral, 1 - smoothstep(c.age, .025, .14), c.age / .14);
    }
  }

  contact(input, camera) {
    const { ball, before, flight, defender, active } = this;
    const receiver = flight && (flight.receiver ?? this.mate);
    const hit = firstContact(this.actors, before, ball, actor => actor === defender || actor === receiver);
    if (!hit) return;
    const { actor } = hit;
    this.flight = null;
    if (actor === defender) {
      this.buffer = this.pending = null;
      active.hasBall = false;
      active.touchPlan = active.kickQueue = null;
      this.message = 'Dipotong lawan';
      this.retry = 1.35;
      ball.vel.multiplyScalar(-.12);
      return;
    }
    if (hit.body || hit.rel > 11.5) {
      ball.vel.multiplyScalar(-.28);
      this.buffer = null;
      this.message = 'Bola memantul';
      return;
    }
    this.active = actor;
    actor.hasBall = true;
    actor.touchCD = .08;
    actor.touchedT = .24;
    this.completed++;
    this.cushion = { ...hit, age: 0 };
    pitchInput(input, camera, stick);
    const directed = !this.buffer && !input.charging && stick.lengthSq() > .01;
    if (directed) {
      stick.normalize();
      ball.launch(stick.x, stick.z, input.sprint ? 4.3 : 2.15, 0);
      actor.lastKind = 'push';
    } else {
      ball.vel.set(0, 0, 0);
      actor.lastKind = 'trap';
    }
    this.message = directed ? 'Kontrol arah' : 'Diterima';
  }

  step(dt, input, camera) {
    const { ball, active } = this;
    if (this.retry > 0) {
      this.retry -= dt;
      if (this.retry <= 0) return this.reset();
    }
    if (this.buffer && !this.flight) {
      const { kind, aim, power } = this.buffer;
      this.buffer = null;
      if (active.hasBall) this.request(camera, kind, aim, power);
    }
    if (this.drill === 1 && !this.runTime && !this.flight && !this.pending && !this.retry &&
        (input.charging || Math.hypot(input.x, input.y) > .1)) this.offerRun(this.mate);
    this.runTime = Math.max(0, this.runTime - dt);
    this.before.copy(ball.pos);
    this.updateActors(dt, input, camera);
    if (!active.struck) {
      ball.update(dt, true, this.before);
      if (!this.retry && ball.onGround && !ball.goalSide) this.contact(input, camera);
      for (const actor of this.team) {
        if (!actor.ballRadius || actor === this.flight?.receiver || actor === this.cushion?.actor) continue;
        ball.pushFrom(actor.pos.x, actor.pos.z, actor.vel.x, actor.vel.z, actor.ballRadius);
      }
      if (this.flight) {
        this.flight.remaining -= dt;
        if (this.flight.remaining < -.45 || ball.impact || ball.speed < .2) {
          this.flight = this.buffer = null;
          this.message = 'Bola lepas';
        }
      }
    }
    if (!this.retry && (ball.goalSide || Math.abs(ball.pos.x) > ball.goalLine || Math.abs(ball.pos.z) > ball.goal.halfWidth)) {
      this.message = ball.goalSide ? 'Gol!' : 'Bola keluar';
      this.retry = 1.6;
      this.flight = this.pending = this.buffer = null;
      for (const actor of this.team) {
        actor.hasBall = false;
        actor.touchPlan = actor.kickQueue = null;
      }
    }
    // Bias the broadcast view toward the receiving lane without snapping
    // the camera across the pitch when the cursor switches.
    const center = this.follow.pos;
    const lane = this.flight ?? this.pending;
    const targetX = lane?.receiver ? lane.target.x : this.active.pos.x;
    const left = Math.min(this.active.pos.x, this.mate.pos.x, ball.pos.x, targetX);
    const right = Math.max(this.active.pos.x, this.mate.pos.x, ball.pos.x, targetX);
    this.follow.width = right - left + 3.8;
    center.lerpVectors(this.active.pos, this.mate.pos, .5);
    center.x = (left + right) * .5;
    this.follow.vel.copy(this.active.vel).multiplyScalar(.35);
  }
}
