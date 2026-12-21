import { MathUtils, Vector3 } from 'three';
import { CELEB_DURATION, setPlayerSmile } from './celebration.js';
import { distance, face, idle, runTo } from './passing.js';

const { smoothstep, clamp } = MathUtils;

// The scorer keeps the solo timeline. Give the two closest teammates
// separate lanes behind him, so they can join without crossing the camera.
export function startCheers(match) {
  const home = match.ball.goalSide > 0;
  const squad = home ? match.team : match.rivals;
  const keeper = home ? match.allyKeeper : match.keeper;
  const scene = match.skills?.celebration;
  const hero = scene?.active ? scene.player : null;
  const scorer = hero ?? (squad.includes(match.lastKicker) ? match.lastKicker : null);
  const goal = match.ball.pos.clone();
  const focus = scorer?.pos ?? goal;
  const mates = squad.filter(a => a !== hero).sort((a, b) => distance(a.pos, focus) - distance(b.pos, focus));
  const axis = hero && scene.slideDir;
  const lateral = a => (a.pos.x - focus.x) * axis.z - (a.pos.z - focus.z) * axis.x;
  const firstLane = hero && mates.length > 1 && lateral(mates[0]) > lateral(mates[1]) ? 1 : -1;
  const variant = (match.score[0] + match.score[1] - 1) % 3;
  for (const [i, a] of [...mates, keeper].entries()) {
    const delay = .06 + .064 * i + Math.min(.12, distance(a.pos, focus) * .007);
    a.cheer = {
      type: 'teamCheer', time: -delay, weight: 0, variant: (variant + i) % 3,
      side: i % 2 ? 1 : -1, remaining: hero ? CELEB_DURATION : match.retry,
      target: a === scorer ? goal : focus, look: new Vector3(),
      lane: axis && i < 2 && a !== keeper ? firstLane * (1 - 2*i) : 0,
    };
  }
}

export function endCheers(actors) {
  for (const a of actors) {
    if (!a.cheer) continue;
    setPlayerSmile(a, 0);
    a.cheer = null;
  }
}

export function cheerStep(a, match, dt) {
  const c = a.cheer;
  if (!c) return idle;
  c.remaining -= dt;
  // Don't replace a slide, fall, kick or throw while it's still in motion.
  if (a.reaction || a.tackle?.action || a.character.kicking || a.throwFollow > 0) return idle;
  c.time += dt;
  const fade = smoothstep(c.remaining, 0, .36);
  c.weight = smoothstep(c.time, 0, .34) * fade;
  setPlayerSmile(a, smoothstep(c.time, 0, .26) * fade);
  if (!c.weight || a.role === 'GK') return idle;

  c.look.copy(c.target).setY(1.48);
  if (c.lane && c.time > .52 && c.remaining > .7) {
    const axis = match.skills.celebration.slideDir;
    const dest = a.destination.copy(c.target).addScaledVector(axis, -1.65);
    dest.x += c.lane * 1.24 * axis.z;
    dest.z -= c.lane * 1.24 * axis.x;
    const f = match.ball.goal;
    dest.x = clamp(dest.x, .6 - f.halfLength, f.halfLength - .6);
    dest.z = clamp(dest.z, .6 - f.halfWidth, f.halfWidth - .6);
    const gap = distance(a.pos, dest);
    if (gap > .28) {
      // Brake for anyone still in the lane. Never use a live tackle or
      // push an opponent out of the way during a dead ball.
      let pace = 4.8;
      for (const b of match.actors) {
        if (b === a) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        if (dx * (dest.x - a.pos.x) + dz * (dest.z - a.pos.z) <= 0) continue;
        pace = Math.min(pace, Math.sqrt(16 * Math.max(0, Math.hypot(dx, dz) - 1)));
      }
      if (pace > .2) return runTo(a, dest, pace);
    }
  }
  face(a, c.look, dt * .38);
  return idle;
}
