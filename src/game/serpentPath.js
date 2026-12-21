import { CatmullRomCurve3, MathUtils, Vector3 } from 'three';

const { smoothstep } = MathUtils;
const STEP = 0.07;
const CAPACITY = 128;

export const BODY_LENGTH = 7.26; // metres from the nape to the end of the tail
export const HEAD_SCALE = 1.24;
export const NAPE = .306;

// The hand seal leads into the earth clock. Time zero on that clock is
// the first fracture. The rig, camera and animal share its cues.
export const CAST = {
  seal: .95, lift: 2.28, ready: 3.66, hold: 4.31, start: .59, lap: 2.86, portrait: 2.64, inspect: 3.81,
  gape: 4.28, load: 4.51, strike: 4.91,
};

// Advance the nape around the player. All rings exit through the same
// point on this closed arc, at their original distance behind the head.
const loop = new CatmullRomCurve3([
  [-.89,-2.07],[-.58,-2.37],[.21,-2.37],[1.02,-1.88],[1.25,-1.08],
  [1.09,-.12],[.54,.48],[-.21,.55],[-.99,.25],[-1.30,-.38],[-1.33,-1.41],
].map(([x,z]) => new Vector3(x,0,z)), true);
export const LAP = loop.getLength();
const lip = loop.getPointAt(0);
const down = loop.getTangentAt(0);
export function castCoil(u, out, travelled = LAP) {
  const back = u * BODY_LENGTH - travelled;
  if (back >= 0) return out.copy(lip).addScaledVector(down,back);
  return loop.getPointAt((2+back/LAP)%1,out);
}

export function orbitDistance(clock) {
  // A gentle start, a quick pass behind the player, then brake to rear.
  const t = MathUtils.clamp((clock-CAST.start)/(CAST.lap-CAST.start),0,1);
  return LAP * t*t*(3-2*t);
}

const ahead = new Vector3(), nape = new Vector3();
export function castHead(clock, out, rotation) {
  const distance = orbitDistance(clock);
  const surface = smoothstep(clock,.22,.74);
  const lift = smoothstep(clock,2.26,3.05);
  const recoil = smoothstep(clock,CAST.inspect,CAST.gape);
  const load = smoothstep(clock,CAST.load,CAST.strike);
  const aim = smoothstep(clock,3.58,CAST.strike);
  castCoil(0,nape,distance);
  castCoil(-.62/BODY_LENGTH,ahead,distance);
  const turn = Math.atan2(ahead.x-nape.x,ahead.z-nape.z);
  const rest = -.50+.12*Math.sin(4.2*clock);
  // Interpolate angles through the shorter arc at the back of the lap.
  const yaw = turn + Math.atan2(Math.sin(rest-turn),Math.cos(rest-turn))*lift;
  const facing = MathUtils.lerp(yaw,.095,aim);
  const pitch = -.43*(1-surface) + (.065*Math.sin(distance*1.5)-.045)*(1-lift)
    - .075*lift - .21*recoil + .26*load;
  const roll = -.075*Math.sin(Math.PI*distance/LAP)+.036*Math.sin(clock*4)*lift;
  rotation?.set(pitch,facing,roll,'YXZ');
  const length = NAPE * HEAD_SCALE;
  const y = -.59 + surface*(.993+.065*Math.sin(distance*1.86)) +
    lift*(.712+.046*Math.sin(clock*4.1)) + .094*recoil - .54*load;
  return out.set(nape.x + length*Math.sin(facing) + lift*(.05+.05*Math.sin(clock*3.6)),
    y,nape.z + length*Math.cos(facing) - .08*recoil + .06*lift + .095*load);
}

// A short, distance-sampled history in pitch coordinates. Every section
// follows the actual ball's previous turns, even under slow motion. When
// the keeper stops the ball the history stops advancing too.
export class SerpentPath {
  constructor() {
    this.points = Array.from({ length: CAPACITY }, () => new Vector3());
    this.last = new Vector3();
    this.start = new Vector3();
    this.current = new Vector3();
    this.axis = new Vector3();
    this.reset(new Vector3(), new Vector3(0, 0, 1));
  }

  reset(origin, dir) {
    this.index = 0;
    this.count = 1;
    this.distance = this.gap = 0;
    this.axis.copy(dir);
    this.start.copy(origin).setY(0);
    this.points[0].copy(this.start);
    this.current.copy(this.start);
  }

  advance(position) {
    this.last.copy(this.current);
    this.current.copy(position).setY(0);
    const d = this.last.distanceTo(this.current);
    if (d < 1e-7) return;
    this.distance += d;
    for (let mark = STEP - this.gap; mark <= d; mark += STEP) {
      this.index = (this.index + 1) % CAPACITY;
      this.points[this.index].lerpVectors(this.last, this.current, mark / d);
      this.count = Math.min(CAPACITY, this.count + 1);
    }
    this.gap = (this.gap + d) % STEP;
  }

  // Return a point behind the ball in local coordinates (+Z = shot axis).
  sample(back, out) {
    if (back >= this.distance) {
      out.copy(this.start).addScaledVector(this.axis, this.distance - back);
    } else if (back < this.gap) {
      out.lerpVectors(this.current, this.points[this.index], back / this.gap);
    } else {
      const f = Math.min(this.count - 1, (back - this.gap) / STEP);
      const n = Math.floor(f);
      const i = (this.index - n + CAPACITY) % CAPACITY;
      out.lerpVectors(this.points[i], this.points[(i + CAPACITY - 1) % CAPACITY], f - n);
    }
    const dx = out.x - this.current.x, dz = out.z - this.current.z;
    return out.set(dx * this.axis.z - dz * this.axis.x, 0, dx * this.axis.x + dz * this.axis.z);
  }
}
