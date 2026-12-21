import { MathUtils, Vector3 } from 'three';
import { pitchInput } from './input.js';
import { distance, idle, pitchAxes, runTo } from './passing.js';
import { available, nearest, pickPass } from './squads.js';
import { launchThrow } from './keeper.js';
import { THROW_IN_RELEASE, THROW_IN_END, throwInPhase } from './throwIn.js';

const { clamp, smoothstep } = MathUtils;
const names = { touch: 'Lemparan ke dalam', corner: 'Sepak pojok', goalKick: 'Tendangan gawang' };

// Use the first edge cleared by the trailing side of the ball. A diagonal
// crossing at the corner can clear both axes within a single physics step.
export function crossing(ball, from, lastTouch) {
  const f = ball.goal, p = ball.edge ?? ball.pos;
  const fraction = (a, b, edge) => Math.abs(b) < edge ? Infinity
    : a === b ? 0 : clamp((Math.sign(b) * edge - a) / (b - a), 0, 1);
  const tx = fraction(from.x, p.x, ball.goalLine);
  const tz = fraction(from.z, p.z, ball.touchLine);
  if (Math.min(tx, tz) === Infinity || ball.goalSide) return null;
  const spot = from.clone().lerp(p, Math.min(tx, tz)).setY(ball.R);
  let kind = 'touch';
  const side = -lastTouch;
  if (tz < tx) {
    spot.z = Math.sign(spot.z) * f.halfWidth;
    spot.x = clamp(spot.x, -f.halfLength + .45, f.halfLength - .45);
  } else if (Math.sign(spot.x) === side) {
    kind = 'corner';
    spot.set(side * (f.halfLength - .38), ball.R, Math.sign(spot.z || 1) * (f.halfWidth - .38));
  } else {
    kind = 'goalKick';
    spot.set(-side * (f.halfLength - f.goalAreaDepth), ball.R, Math.sign(spot.z || 1) * f.goalAreaHalfWidth * .56);
  }
  return { side, spot, kind };
}

export class Restart {
  constructor(m, exit) {
    const { side, kind, spot } = exit;
    Object.assign(this, exit);
    this.elapsed = this.fade = this.wait = this.motion = 0;
    this.phase = 'fetch';
    this.throwing = kind === 'touch';
    this.squad = side > 0 ? m.team : m.rivals;
    this.other = side > 0 ? m.rivals : m.team;
    const ready = this.squad.filter(available);
    this.taker = nearest(ready.length ? ready : this.squad, m.ball.pos);
    this.inward = new Vector3(kind === 'goalKick' ? side : kind === 'corner' ? -side * .73 : 0,
      0, kind === 'goalKick' ? 0 : -Math.sign(spot.z)).normalize();
    this.target = new Vector3();
    m.clearPlay();
    m.delivery = null;
    m.started = true;
    m.message = 'Bola keluar';
    for (const a of m.players) {
      a.tackle.action = null;
      a.defending = false;
    }
  }

  get ready() { return this.phase === 'ready' && this.side > 0; }

  // Keep the closest short option visible. Preserve the rest of the
  // formation and leave enough space for both feet outside the touchline.
  set(m) {
    const { spot, side, inward, taker: a } = this;
    const f = m.ball.goal;
    const short = nearest(a.mates, spot);
    const width = Math.sign(spot.z || 1);
    const outside = this.throwing ? .18 : .48;
    const start = spot.clone().addScaledVector(inward, -outside);
    for (const k of m.keepers) k.reset();
    for (const b of m.players) {
      const p = b.pos.clone();
      if (b === a) p.copy(start);
      else {
        if (b === short) {
          p.copy(spot).addScaledVector(inward, 4.5);
          if (this.throwing) p.x += spot.x * side > f.halfLength - 4 ? -3 * side : 3 * side;
          else p.z -= width * 2;
        }
        if (distance(p, spot) < 3) p.addScaledVector(inward, 3.5);
        p.x = clamp(p.x, -f.halfLength + 1, f.halfLength - 1);
        p.z = clamp(p.z, -f.halfWidth + 1, f.halfWidth - 1);
      }
      b.place(p.x, p.z, b === a ? Math.atan2(inward.x, inward.z) : Math.atan2(spot.x - p.x, spot.z - p.z));
    }
    m.active = side > 0 ? a : nearest(m.team, spot);
    m.switchDelay = m.manualTime = m.decision = m.possessionTime = 0;
    m.previousOwner = null;
    m.ball.reset();
    m.ball.pos.copy(spot);
    m.message = names[this.kind] + ' · ' + m.kits[side > 0 ? 0 : 1].name;
    this.phase = 'reveal';
  }

  plan(m, camera, aim, power, quick) {
    const { taker: a, spot, inward } = this;
    if (quick) {
      const plan = pickPass(a, this.other, m.ball, camera, aim, power, false);
      if (plan?.receiver) {
        const target = plan.receiver.pos.clone();
        target.lerp(spot, .38 / Math.max(1, distance(target, spot)));
        return { target, receiver: plan.receiver, aim: { ...aim }, power };
      }
    }
    const dir = pitchInput(aim, camera, new Vector3()).normalize();
    if (!dir.lengthSq()) dir.copy(inward);
    // Always cross back onto the pitch, even when aiming along the line.
    dir.addScaledVector(inward, Math.max(0, .24 - dir.dot(inward))).normalize();
    const f = m.ball.goal;
    const target = spot.clone().addScaledVector(dir, 3.2 + power * (this.throwing ? 12 : 19));
    target.x = clamp(target.x, -f.halfLength + .7, f.halfLength - .7);
    target.z = clamp(target.z, -f.halfWidth + .7, f.halfWidth - .7);
    return { target, receiver: null, aim: { ...aim }, power };
  }

  order(m, plan) {
    this.delivery = plan;
    this.phase = 'release';
    this.motion = 0;
    if (!this.throwing) {
      m.restart = null;
      m.lastTouch = this.side;
      this.taker.hasBall = true;
      this.taker.controlAllowed = true;
      m.queue(this.taker, { ...plan, kind: 'pass', through: false, loft: !plan.receiver });
    }
  }

  step(m, dt) {
    const { ball, follow } = m;
    const a = this.taker;
    this.elapsed += dt;
    follow.vel.set(0, 0, 0);
    follow.restart = true;
    if (this.phase === 'fetch') {
      ball.update(dt);
      ball.clearGoal(); // A rebound from outside can never count as a goal.
      for (const b of m.players) {
        b.controlAllowed = false;
        b.update(dt, b === a ? runTo(b, ball.pos, 5.3) : idle, pitchAxes, ball);
      }
      for (const k of m.keepers) k.watch(dt, ball);
      follow.pos.lerpVectors(a.pos, ball.pos, .55);
      follow.width = Math.max(10, distance(a.pos, ball.pos) + 5);
      follow.aiming = true;
      this.fade = smoothstep(this.elapsed, 1.04, 1.42);
      if (this.elapsed >= 1.42) this.set(m);
      return;
    }

    this.wait += dt;
    this.fade = 1 - smoothstep(this.wait, .13, .53);
    if (this.phase === 'reveal' && this.wait >= .53) this.phase = 'ready';
    if (this.phase === 'ready' && this.side < 0 && this.wait >= 1.25) {
      this.order(m, this.plan(m, pitchAxes, idle, .28, true));
      if (!m.restart) return;
    }
    const plan = this.delivery ?? m.delivery;
    const target = plan?.target ?? this.target.copy(this.spot).addScaledVector(this.inward, 6);
    follow.aiming = true;
    follow.pos.lerpVectors(a.pos, target, .46);
    follow.width = Math.max(15, distance(a.pos, target) + 7);
    const yaw = Math.atan2(target.x - a.pos.x, target.z - a.pos.z);
    const delta = yaw - a.yaw;
    a.yaw += clamp(Math.atan2(Math.sin(delta), Math.cos(delta)), -7 * dt, 7 * dt);
    const aligned = Math.cos(yaw - a.yaw) > .996;
    if (this.delivery && aligned) this.motion += dt;
    for (const b of m.players) {
      b.controlAllowed = false;
      if (b === a && this.throwing) {
        a.character.root.rotation.y = a.yaw;
        a.character.update(dt, { speed: 0, look: target, action: {
          type: 'throwIn', phase: throwInPhase(Math.min(THROW_IN_RELEASE, this.motion)), ball: ball.pos,
        } });
      } else b.update(dt, idle, pitchAxes, ball);
    }
    for (const k of m.keepers) k.watch(dt, ball);
    if (this.motion >= THROW_IN_RELEASE) {
      // Release from the same grip at every frame rate, then use the
      // fraction of this frame after contact for actual ball flight.
      const extra = this.motion - THROW_IN_RELEASE;
      const remaining = launchThrow(ball, target) - extra;
      if (extra > 0) ball.update(extra);
      a.throwFollow = THROW_IN_END - this.motion;
      a.touchCD = .45;
      const { receiver, aim } = this.delivery;
      if (receiver) {
        m.flight = { actor: a, receiver, target, remaining, aim, loft: true };
        if (this.side > 0) m.active = receiver;
      }
      m.lastTouch = this.side;
      m.restart = m.delivery = null;
      m.message = names.touch;
    }
  }
}
