import { MathUtils, Vector3 } from 'three';
import { pitchInput } from './input.js';
import { distance, planPass } from './passing.js';

const { clamp } = MathUtils;
export const teams = {
  yellow: { name: 'Kuning', captain: 'player', partner: 'partner', numbers: [10, 7, 2, 5, 1] },
  red: { name: 'Merah', captain: 'opponent', partner: 'rivalPartner', numbers: [4, 7, 2, 5, 1] },
  green: { name: 'Hijau', captain: 'ujang', partner: 'greenPartner', numbers: [7, 10, 2, 5, 1] },
};
export const positions = [
  { code: 'ST', name: 'Penyerang', x: .5, z: 0 },
  { code: 'CM', name: 'Gelandang tengah', x: .9, z: -.42 },
  { code: 'FB', name: 'Bek sayap', x: 5.1, z: .52 },
  { code: 'CB', name: 'Bek tengah', x: 9.3, z: -.06 },
  { code: 'GK', name: 'Kiper' },
];

export function nearest(actors, pos) {
  let best = null, gap = Infinity;
  for (const a of actors) {
    const d = distance(a.pos, pos);
    if (d < gap) { gap = d; best = a; }
  }
  return best;
}

export const available = a => !a.defending && !a.reaction && !a.character.kicking && !a.kickQueue && a.controlLock <= 0;

export function space(origin, target, opponents) {
  const dx = target.x - origin.x, dz = target.z - origin.z;
  const lengthSq = Math.max(.01, dx * dx + dz * dz);
  let gap = Infinity;
  for (const a of opponents) {
    const x = a.pos.x - origin.x, z = a.pos.z - origin.z;
    const t = clamp((x * dx + z * dz) / lengthSq, 0, 1);
    gap = Math.min(gap, Math.hypot(x - dx*t, z - dz*t));
  }
  return gap;
}

// Compare all viable teammates from the same release point. A short tap
// favors a close outlet, a held pass can skip that player further upfield.
export function pickPass(actor, opponents, ball, camera, aim, power, through) {
  const dir = pitchInput(aim, camera, new Vector3());
  const directed = dir.lengthSq() > .0025;
  if (directed) dir.normalize();
  else dir.set(actor.facing.x, 0, actor.facing.z);
  const origin = ball.pos;
  const reach = (through ? 8 : 5) + 12 * power;
  let best = -Infinity, mate = null;
  for (const a of actor.mates) {
    if (!available(a)) continue;
    const d = distance(origin, a.pos);
    if (d < .65 || d > 23) continue;
    const dx = a.pos.x - origin.x, dz = a.pos.z - origin.z;
    const alignment = (dir.x * dx + dir.z * dz) / d;
    const clearance = space(origin, a.pos, opponents);
    const pressure = distance(nearest(opponents, a.pos).pos, a.pos);
    const progress = actor.attack * dx;
    const score = (directed ? 5 : .62) * alignment - .23 * Math.abs(d - reach)
      + .47 * Math.min(3, clearance) + .28 * Math.min(4, pressure)
      + (through ? .16 : .055) * progress - (clearance < .62 ? 2.1 : 0)
      + (through && a.role === 'ST' ? .45 : 0);
    if (score > best || (score === best && a.matchId < mate.matchId)) {
      mate = a;
      best = score;
    }
  }
  if (!mate) return null;
  // Ground passes are fully assisted. A clear through-ball aim into an
  // empty channel is allowed to stay a free ball.
  return planPass(actor, mate, opponents, ball, camera, through ? aim : { x: 0, y: 0 },
    power, through, false, actor.attack);
}

// Space aims at turf. No actor enters this calculation. Keep the ray
// camera-relative even near the goal line and clip it to the playable pitch.
export function aimThrow(k, camera, aim, power) {
  const dir = pitchInput(aim, camera, new Vector3());
  if (dir.lengthSq() < .0025) dir.set(-k.side, 0, 0);
  else dir.normalize();
  const { field: f, pos: p } = k;
  const limit = (v, axis, edge) => Math.abs(axis) > .0001
    ? (edge - .45 - Math.sign(axis) * v) / Math.abs(axis) : Infinity;
  const d = Math.min(3 + 22 * clamp(power, 0, 1),
    limit(p.x, dir.x, f.halfLength), limit(p.z, dir.z, f.halfWidth));
  return { target: p.clone().addScaledVector(dir, Math.max(.15, d)), receiver: null, style: 'overarm' };
}

// J is a separate assisted distribution. Check both the lane and the
// receiver's room to turn. With no safe option the keeper clears the press.
export function quickOutlet(k, players, opponents, camera, aim) {
  const dir = pitchInput(aim, camera, new Vector3()).normalize();
  let best = -Infinity, plan = null;
  for (const a of players) {
    if (!available(a)) continue;
    const d = distance(k.pos, a.pos);
    if (d < 3 || d > 15 || (a.pos.x - k.pos.x) * k.side > -1) continue;
    const gap = space(k.pos, a.pos, opponents);
    const room = distance(nearest(opponents, a.pos).pos, a.pos);
    if (gap < 1.2 || room < 1.8) continue;
    const dot = (dir.x * (a.pos.x - k.pos.x) + dir.z * (a.pos.z - k.pos.z)) / d;
    const score = 4 * dot + .32 * Math.min(4, room) + .4 * Math.min(3, gap) - .32 * Math.abs(d - 9);
    if (score > best) {
      best = score;
      plan = { receiver: a, target: a.pos.clone().lerp(k.pos, .4 / d), style: 'roll' };
    }
  }
  return plan ?? k.outletPlanner(k);
}

// Shape in attacking coordinates. The fullback overlaps on one flank,
// the midfielder checks into the opposite half-space and the centre-back
// guards the middle. Sample adjacent lanes to escape a marker.
export function shape(a, ball, carrier, opponents, field, holding, collecting) {
  const s = a.attack, w = field.halfWidth, h = field.halfLength;
  const bx = ball.pos.x * s, bz = ball.pos.z * s;
  const cb = a.role === 'CB', fb = a.role === 'FB', cm = a.role === 'CM';
  const width = cb ? -.09 : fb ? .56 : cm ? -.42 : .09;
  let x, z;
  if (collecting || holding) {
    const own = collecting || holding.side === -s;
    x = own ? -h + (cb ? 6 : fb ? 9 : cm ? 12 : 19) : (cb ? -h * .55 : fb ? -6 : cm ? -2 : 2);
    z = w * (cb ? -.25 : fb ? .59 : cm ? -.6 : .17);
    a.job = own ? 'outlet' : 'drop';
  } else if (carrier) {
    x = cb ? Math.min(bx - 5, bx * .55 - 6) : bx + (fb ? -2.7 : cm ? 1 : 6);
    z = width * w + bz * (cb ? .19 : fb ? .13 : .28);
    a.job = 'support';
  } else {
    x = cb ? Math.min(-3, bx - 5.4) : Math.min(bx + (fb ? -3.5 : cm ? -1.6 : 4), (fb ? -.16 : cm ? .07 : .38) * h);
    z = width * w * .68 + bz * (cb ? .32 : .43);
    a.job = 'cover';
  }
  const target = a.destination;
  let best = -Infinity, tx = 0, tz = 0;
  for (const offset of [0, -2.6, 2.6]) {
    const p = { x: s * clamp(x - Math.abs(offset) * .32, -h + 2.8, h - 2),
      z: s * clamp(z + offset, -w + 1.35, w - 1.35) };
    const room = Math.min(...a.mates.map(m => distance(m.pos, p)));
    const score = Math.min(3.6, room) - .46 * Math.abs(offset) + (distance(target, p) < 1.7 ? .45 : 0)
      + (carrier ? .55 * Math.min(3, space(carrier.pos, p, opponents)) : 0);
    if (score > best) { best = score; tx = p.x; tz = p.z; }
  }
  target.set(tx, 0, tz);
  a.pace = distance(a.pos, target) > 5 ? 5.9 : 3.7;
}
