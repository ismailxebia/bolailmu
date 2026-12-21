import { MathUtils, Vector3 } from 'three';
import { distance, entryTime, idle, pitchAxes, planPass } from './passing.js';

import { available, nearest, pickPass, shape, space } from './squads.js';

const { clamp } = MathUtils;
const point = new Vector3();
// Estimate time to arrive, allowing for turning, current momentum and recovery.
// The cursor uses a small preference for being on the goal side of the carrier.
export function arrival(a, pos, defending = false) {
  const dx = pos.x - a.pos.x, dz = pos.z - a.pos.z;
  const d = Math.hypot(dx, dz), f = a.facing;
  const facing = (dx * f.x + dz * f.z) / Math.max(.01, d);
  return d / a.sprintSpeed + (1 - facing) * .12 + Math.max(0, a.controlLock)
    + (a.defending || a.reaction || a.character.kicking ? .7 : 0)
    + (defending && dx * a.attack < 0 ? .22 : 0);
}

// Approach the exposed side of a shielded ball. Running straight through
// the carrier can otherwise push two bodies along together for seconds.
function roundBlocker(a, opponents) {
  const p = a.pos, target = a.destination;
  const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz);
  if (d < .65) return;
  for (const other of opponents) {
    const x = other.pos.x - p.x, z = other.pos.z - p.z;
    const along = (x * dx + z * dz) / d;
    const cross = (z * dx - x * dz) / d;
    if (along < .05 || along > Math.min(1.6, d) || Math.abs(cross) > .62) continue;
    const side = Math.abs(cross) < .06 ? a.attack : -Math.sign(cross);
    target.x = other.pos.x - side * .87 * dz / d;
    target.z = other.pos.z + side * .87 * dx / d;
    a.pace = 3.2;
    break;
  }
}

// Prefer an open roll. A covered pair gets an overarm clearance to the
// less crowded flank. Only the actual release event transfers the cursor.
export function keeperOutlet(keeper, pair, opponents) {
  const f = keeper.field, s = keeper.side;
  let best = -Infinity, outlet = null;
  for (const a of pair) {
    if (!available(a)) continue;
    const target = a.pos.clone();
    target.x -= .4 * s;
    const d = distance(target, keeper.pos);
    const gap = space(keeper.pos, target, opponents);
    if (d < 3.5 || d > f.halfLength * .84 || (keeper.pos.x - target.x) * s < 1.5 ||
        gap < 1.55 || distance(nearest(opponents, target).pos, target) < 2.35 ||
        Math.abs(target.z) > f.halfWidth - 1) continue;
    const score = Math.min(5, gap) - .22 * Math.abs(d - 8) + (keeper.outlet === a ? .45 : 0);
    if (score > best) {
      best = score;
      outlet = { receiver: a, target, style: d <= 14.5 ? 'roll' : 'overarm' };
    }
  }
  if (outlet) return outlet;
  const far = new Vector3(0, 0, -f.halfWidth * .44);
  const near = new Vector3(0, 0, -far.z);
  return { receiver: null, style: 'overarm',
    target: space(keeper.pos, far, opponents) > space(keeper.pos, near, opponents) ? far : near };
}

// Sample a diagonal ahead, a square option and a cutback on either side.
// A change of lane must buy enough room to justify reversing a run.
function support(a, carrier, opponents, field) {
  const scale = field.halfWidth / 12;
  const p = carrier.pos;
  // Score every candidate against the previous run, even if an earlier
  // candidate has already taken the lead in this decision.
  const previousX = a.destination.x, previousZ = a.destination.z;
  let best = -Infinity;
  for (const side of [-1, 1]) {
    for (const lead of [4.6, .7, -3.8]) {
      const x = p.x + a.attack * lead * scale;
      const z = p.z + side * (lead > 3 ? 4.3 : 5.6) * scale;
      point.set(clamp(x, -field.halfLength + 2, field.halfLength - 2), 0,
        clamp(z, -field.halfWidth + 1.3, field.halfWidth - 1.3));
      if (distance(point, p) < 3.4) continue;
      const gap = space(p, point, opponents);
      const score = Math.min(gap, 2.5) + .42 * Math.min(5, distance(nearest(opponents, point).pos, point))
        + .21 * lead - .19 * distance(a.pos, point) - .11 * Math.abs(point.z)
        + (a.job === 'support' && Math.hypot(previousX - point.x, previousZ - point.z) < 1.7 ? .85 : 0);
      if (score > best) {
        best = score;
        a.destination.copy(point);
      }
    }
  }
  a.job = 'support';
  a.pace = distance(a.pos, a.destination) > 7 ? 5.8 : 4;
}

// Re-evaluate jobs together, without looking at the opponent's input.
export function coordinate(pair, opponents, keeper, match) {
  const { ball, owner, flight } = match;
  const f = ball.goal, s = pair[0].attack;
  const holding = match.holder;
  const carrier = pair.includes(owner) ? owner : null;
  const runner = pair.includes(flight?.receiver) ? flight.receiver : null;
  const opponent = opponents.includes(owner) ? owner : null;
  const aim = ball.predict(opponent ? .14 : .24, point);
  const eligible = pair.filter(available);
  let first = eligible.reduce((best, a) => !best || arrival(a, aim, !!opponent) < arrival(best, aim, !!opponent) ? a : best, null) ?? pair[0];
  const last = pair.find(a => a.job === 'press' || a.job === 'chase');
  if (last && available(last) && arrival(last, aim) <= arrival(first, aim) + .2) first = last;
  const collecting = (keeper.state === 'rush' || keeper.state === 'knee_scoop') && !owner &&
    distance(keeper.pos, aim) < distance(first.pos, aim) + .6;

  for (const a of pair) {
    const target = a.destination;
    a.pace = 5.8;
    const full = pair.length > 2;
    if (full && (holding || collecting)) {
      shape(a, ball, carrier, opponents, f, holding, collecting);
    } else if (holding === keeper || collecting) {
      a.job = 'outlet';
      const side = pair[0].pos.z <= pair[1].pos.z ? -1 : 1;
      target.set(s * (-f.halfLength + (a === pair[0] ? 9 : 12)), 0,
        (a === pair[0] ? side : -side) * f.halfWidth * .44);
    } else if (holding) {
      a.job = 'drop';
      target.set(-s * (a === pair[0] ? 1 : 5), 0, (a === pair[0] ? 1 : -1) * f.halfWidth * .34);
    } else if (a === carrier) {
      a.job = 'carry';
      // Drift away from the first defender, then cut inside before shooting.
      const marker = nearest(opponents, a.pos);
      const avoid = distance(marker.pos, a.pos) < 4 && (marker.pos.x - a.pos.x) * s > 0;
      const shift = avoid ? (marker.pos.z > a.pos.z ? -1 : 1) * 3.6 : 0;
      target.set(s * Math.min(f.halfLength - 1, a.pos.x * s + 5), 0, clamp(a.pos.z * .43 + shift, -7, 7));
      a.pace = avoid ? 3.7 : 5.1;
    } else if (a === runner || a === match.pending?.receiver) {
      a.job = 'receive';
    } else if (carrier || runner) {
      if (full) shape(a, ball, carrier || runner, opponents, f);
      else support(a, carrier || runner, opponents, f);
    } else if (a === first) {
      a.job = opponent ? 'press' : 'chase';
      a.pace = 6.2;
      ball.predict(opponent ? .12 : clamp(distance(a.pos, ball.pos) * .085, .08, .58), target);
      if (opponent && (a.pos.x - ball.pos.x) * s < 0) target.x -= s * .36;
      roundBlocker(a, opponents);
    } else if (full) {
      shape(a, ball, null, opponents, f);
    } else {
      a.job = 'cover';
      const mark = opponent?.mate ?? nearest(opponents, ball.pos);
      target.x = s * clamp(ball.pos.x * s - 4.6, -f.halfLength + 2.2, f.halfLength * .3);
      target.z = clamp(.38 * ball.pos.z + .38 * mark.pos.z, -f.halfWidth * .7, f.halfWidth * .7);
    }
  }
}

// The CPU decides on a kick, then has to plant and reach it with the same
// rig as the human. It cannot pass back and forth without advancing.
export function chooseAttack(a, opponents, keeper, match) {
  const { ball } = match;
  const s = a.attack, dx = ball.goal.halfLength - s * ball.pos.x;
  const pressure = distance(nearest(opponents, ball.pos).pos, ball.pos);
  if (dx < 10.5 && Math.abs(ball.pos.z) < dx * .82 + 1.1) {
    const room = clamp((pressure - 1) / 3, 0, 1);
    const z = (keeper.pos.z > .05 || (Math.abs(keeper.pos.z) <= .05 && a.pos.z < 0) ? -1 : 1)
      * ball.goal.goalHalfWidth * (.68 + room * .12);
    const target = { x: s * ball.goal.halfLength, z };
    if (dx < 5 || !opponents.some(b => Number.isFinite(entryTime(ball.pos, target, b.pos, .46)))) {
      const power = clamp(.49 + .022 * dx + .11 * room, .5, .82);
      return { kind: 'shot', target, power, speed: 9 + 12 * power, lift: 1.6 + 3.8 * power * power };
    }
  }
  if (match.sincePass < 1.3) return null;
  const assisted = a.mates.length > 1 && pickPass(a, opponents, ball, pitchAxes, idle, .35, dx > 12);
  const mate = assisted?.receiver ?? a.mate;
  if (!mate || !available(mate)) return null;
  const progress = s * (mate.pos.x - a.pos.x);
  if (distance(a.pos, mate.pos) < 3.2 ||
      (progress < 2 && pressure > 3.7 && dx > 5)) return null;
  const through = progress > 3 && dx > 12 && pressure > 2;
  const plan = planPass(a, mate, opponents, ball, pitchAxes, idle, .29, through, false, s);
  if (!plan.receiver || space(ball.pos, plan.target, opponents) < .86 ||
      distance(nearest(opponents, plan.target).pos, plan.target) < 1.4) return null;
  return { ...plan, kind: through ? 'through' : 'pass' };
}
