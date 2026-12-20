import * as THREE from 'three';
import { RNG } from '../../core/random.js';
import { WEAR } from './materials.js';

// Houses left to fall apart: brick walls whose plaster has come away, broken
// tops where courses have dropped, empty window and door frames, a shutter
// hanging from one hinge, roofs with whole rows of genteng missing (or a
// whole slope fallen in onto the floor), cracked floors. Local frame of a
// house: front wall along x at z = 0 facing +z, the house reaching back to
// z = -d.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const WALLS = ['#e7e2cf', '#dfe6d4', '#e9dcc4', '#d9e2e2', '#ead7cc', '#e4e1d4'];

export function makeRuin(rng, x, z, rot, opts = {}) {
  const w = opts.w ?? rng.range(6, 8);
  const d = opts.d ?? rng.range(6.5, 8);
  const doorX = (rng.chance(0.5) ? -1 : 1) * rng.range(0.6, w / 2 - 1.4);
  const windows = [];
  for (let wx = -w / 2 + 1.0; wx <= w / 2 - 0.9; wx += 1.6) if (Math.abs(wx - doorX) > 1.25) windows.push(wx);
  return {
    x,
    z,
    rot,
    w,
    d,
    plinth: rng.range(0.25, 0.4),
    wallH: rng.range(3.0, 3.3),
    damage: opts.damage ?? rng.range(0.3, 0.85),
    roof: opts.roof ?? rng.pick(['tile', 'tile', 'collapsed', 'bare']),
    doorX,
    windows,
    color: rng.pick(WALLS),
    terrace: opts.terrace ?? rng.range(1.2, 1.8),
    seed: rng.int(1, 1e6),
  };
}

// h: from makeRuin; W: WearParts (keys 'wear', 'roof'). Returns spots inside
// and around for weeds / rubble, and the footprint corners for the bake.
export function buildRuin(W, h) {
  const rng = new RNG(h.seed);
  const { w, d, plinth, wallH, damage } = h;
  const top = plinth + wallH;
  const age = 0.9 + rng.range(0, 0.1);
  const spots = { rubble: [], weeds: [], inside: [] };
  const local = new THREE.Matrix4().makeRotationY(h.rot).setPosition(h.x, 0, h.z);
  const toW = (lx, lz) => [h.x + lx * Math.cos(h.rot) + lz * Math.sin(h.rot), h.z - lx * Math.sin(h.rot) + lz * Math.cos(h.rot)];

  W.frame(local, () => {
    // floor and porch slab, cracked and mossy
    W.span('wear', -w / 2 - 0.15, w / 2 + 0.15, -0.05, plinth, -d - 0.15, h.terrace, '#bfbab0', [1, 0, WEAR.PLASTER, rng.next()]);
    // porch step
    W.span('wear', -w / 2 + 0.5, w / 2 - 0.5, -0.05, plinth * 0.5, h.terrace, h.terrace + 0.35, '#b8b3a8', [1, 0, WEAR.PLASTER, rng.next()]);

    // collapse profile per wall: where the top has fallen, as (u) -> drop
    const collapse = (len) => {
      const c = [];
      const n = rng.chance(damage) ? rng.int(1, 2) : 0;
      for (let i = 0; i < n; i++) c.push({ u: rng.range(0.15, 0.85) * len, r: rng.range(0.6, 1.8), depth: wallH * rng.range(0.35, 0.9) * damage });
      return (u) => {
        let dr = 0;
        for (const k of c) {
          const t = 1 - Math.abs(u - k.u) / k.r;
          if (t > 0) dr = Math.max(dr, k.depth * Math.min(1, t * 1.6));
        }
        return dr;
      };
    };

    // a wall from A to B (local), openings [{u0, u1, y0, y1}] along it
    const wall = (ax, az, bx, bz, openings, gable = 0) => {
      const len = Math.hypot(bx - ax, bz - az);
      const ang = Math.atan2(-(bz - az), bx - ax);
      const m = new THREE.Matrix4().makeRotationY(ang).setPosition(ax, 0, az);
      const drop = collapse(len);
      const reveal0 = rng.range(0.2, 0.45) + damage * 0.25;
      const s0 = rng.next();
      W.frame(m, () => {
        const t = 0.16;
        const strip = 0.34;
        const n = Math.max(2, Math.round(len / strip));
        const sw = len / n;
        for (let i = 0; i < n; i++) {
          const u0 = i * sw;
          const u1 = u0 + sw + 0.002;
          const uc = u0 + sw / 2;
          // a gable end rises to the ridge
          let wtop = top + (gable ? gable * Math.max(0, 1 - Math.abs(uc - len / 2) / (len / 2)) : 0);
          const dr = drop(uc) + (rng.chance(0.15 * damage) ? rng.range(0.05, 0.25) : 0);
          wtop -= dr * (gable ? 1.4 : 1);
          if (wtop <= plinth + 0.05) {
            spots.rubble.push(toLocalW(m, uc, 0.8));
            continue;
          }
          const reveal = Math.min(1, reveal0 + (dr > 0.05 ? 0.4 : 0));
          const wr = [age, reveal, WEAR.PLASTER, s0];
          const op = openings.find((o) => uc > o.u0 && uc < o.u1);
          if (op) {
            if (op.y0 > plinth) W.span('wear', u0, u1, plinth, Math.min(op.y0, wtop), -t / 2, t / 2, h.color, wr);
            if (wtop > op.y1) W.span('wear', u0, u1, op.y1, wtop, -t / 2, t / 2, h.color, wr);
          } else {
            W.span('wear', u0, u1, plinth, wtop, -t / 2, t / 2, h.color, wr);
          }
          if (dr > 0.3) spots.rubble.push(toLocalW(m, uc, rng.range(-1.2, 1.2)));
        }
        // frames of the openings (some gone), a shutter hanging askew
        for (const o of openings) {
          const wood = [1, 0, WEAR.WOOD, rng.next()];
          const fc = rng.pick(['#5c4a36', '#3f5a4c', '#6b5a44', '#4b5f70']);
          if (rng.chance(0.75)) {
            W.span('wear', o.u0 - 0.06, o.u0, o.y0, o.y1, -0.09, 0.09, fc, wood);
            W.span('wear', o.u1, o.u1 + 0.06, o.y0, o.y1, -0.09, 0.09, fc, wood);
            if (o.y1 < top - drop((o.u0 + o.u1) / 2) - 0.1) W.span('wear', o.u0 - 0.06, o.u1 + 0.06, o.y1, o.y1 + 0.07, -0.09, 0.09, fc, wood);
            if (o.y0 > plinth + 0.1) W.span('wear', o.u0 - 0.08, o.u1 + 0.08, o.y0 - 0.05, o.y0, -0.11, 0.13, fc, wood);
          }
          if (o.door && rng.chance(0.6)) {
            // door leaf fallen against the jamb
            const dw = o.u1 - o.u0;
            W.box('wear', dw * 0.95, o.y1 - o.y0 - 0.05, 0.04, o.u0 + dw * 0.45, o.y0 + (o.y1 - o.y0) / 2 - 0.06, 0.35, rng.range(-0.5, -0.2), fc, [1, 0, WEAR.WOOD, rng.next()], rng.range(-0.25, -0.08), 0);
          } else if (!o.door && rng.chance(0.4)) {
            // one shutter hanging from its top hinge
            const sw2 = (o.u1 - o.u0) / 2;
            W.box('wear', sw2, o.y1 - o.y0 - 0.1, 0.03, o.u0 + sw2 * 0.5, o.y0 + (o.y1 - o.y0) / 2, 0.12, 0, fc, [1, 1, WEAR.WOOD, rng.next()], 0.18, rng.range(0.2, 0.5));
          }
        }
      });
      return drop;
    };

    const door = { u0: w / 2 + h.doorX - 0.45, u1: w / 2 + h.doorX + 0.45, y0: plinth, y1: plinth + 2.05, door: true };
    const front = [door, ...h.windows.map((wx) => ({ u0: w / 2 + wx - 0.47, u1: w / 2 + wx + 0.47, y0: plinth + 0.9, y1: plinth + 2.1 }))];
    wall(-w / 2, 0, w / 2, 0, front);
    const sideWin = (len) => (rng.chance(0.7) ? [{ u0: len * 0.4 - 0.45, u1: len * 0.4 + 0.45, y0: plinth + 0.9, y1: plinth + 2.0 }] : []);
    const gableH = h.roof === 'bare' || h.roof === 'collapsed' ? 0 : 1.6;
    wall(w / 2, 0, w / 2, -d, sideWin(d), gableH);
    wall(w / 2, -d, -w / 2, -d, sideWin(w));
    wall(-w / 2, -d, -w / 2, 0, sideWin(d), gableH);
    // an inner partition, half gone
    W.span('wear', -w / 2, -w / 2 + w * rng.range(0.3, 0.55), plinth, plinth + wallH * rng.range(0.3, 0.8), -d * 0.55 - 0.07, -d * 0.55 + 0.07, h.color, [age, 0.5, WEAR.PLASTER, rng.next()]);

    // roof: gable along x over the side walls
    const ridgeY = top + 1.6;
    const eaveOver = 0.55;
    const rafters = [];
    for (let x = -w / 2 - 0.3; x <= w / 2 + 0.31; x += 0.62) rafters.push(x);
    const woodW = () => [1, 0, WEAR.WOOD, rng.next()];
    if (h.roof !== 'bare') {
      W.span('wear', -w / 2 - 0.4, w / 2 + 0.4, ridgeY - 0.12, ridgeY, -d / 2 - 0.06, -d / 2 + 0.06, '#5f5040', [1, 1, WEAR.WOOD, rng.next()]);
    }
    for (const rx of rafters) {
      for (const s of [-1, 1]) {
        if (h.roof === 'bare' && rng.chance(0.6)) continue;
        const ez = s > 0 ? eaveOver : -d - eaveOver;
        const a = V(rx, top - 0.05 - eaveOver * 0.5, ez);
        const b = V(rx, ridgeY - 0.05, -d / 2);
        // some rafters snapped and hang down
        if (rng.chance(0.18 + damage * 0.3)) {
          const mid = a.clone().lerp(b, rng.range(0.4, 0.7));
          W.rod('wear', a, mid, 0.035, '#5a4b3b', woodW(), 4);
          const fall = mid.clone().add(V(rng.range(-0.2, 0.2), -rng.range(0.8, 1.6), (s > 0 ? -1 : 1) * rng.range(0.2, 0.6)));
          W.rod('wear', mid, fall, 0.032, '#5a4b3b', woodW(), 4);
        } else {
          W.rod('wear', a, b, 0.035, '#5a4b3b', woodW(), 4);
        }
      }
    }
    // battens
    if (h.roof !== 'bare') {
      for (const s of [-1, 1]) {
        for (let k = 1; k < 8; k++) {
          if (rng.chance(0.3)) continue;
          const t = k / 8;
          const zE = s > 0 ? eaveOver : -d - eaveOver;
          const z = THREE.MathUtils.lerp(zE, -d / 2, t);
          const y = THREE.MathUtils.lerp(top - 0.05 - eaveOver * 0.5, ridgeY - 0.05, t) + 0.04;
          const x0 = -w / 2 - 0.35 + (rng.chance(0.3) ? rng.range(0, w * 0.4) : 0);
          W.rod('wear', V(x0, y, z), V(w / 2 + 0.35, y, z), 0.018, '#6a5a46', [1, 1, WEAR.WOOD, rng.next()], 4);
        }
      }
    }
    // the tiled slopes
    const roofCol = (x, y, z, c) => c.set('#c9886a').multiplyScalar(0.9 + 0.1 * Math.sin(x * 2.1 + z * 1.3));
    const slope = (s, holes) => {
      const zE = s > 0 ? eaveOver : -d - eaveOver;
      const yE = top + 0.02 - eaveOver * 0.5;
      const a = V(-w / 2 - 0.5, yE, zE);
      const b = V(w / 2 + 0.5, yE, zE);
      const c = V(w / 2 + 0.5, ridgeY + 0.02, -d / 2);
      const e = V(-w / 2 - 0.5, ridgeY + 0.02, -d / 2);
      const vAxis = new THREE.Vector3().subVectors(e, a).normalize();
      const pts = s > 0 ? [a, b, c, e] : [b, a, e, c];
      W.poly('roof', pts, roofCol, [1, holes, WEAR.PLASTER, rng.next()], V(1, 0, 0), vAxis, 1.6);
    };
    if (h.roof === 'tile') {
      slope(1, 0.12 + damage * 0.35);
      slope(-1, 0.12 + damage * 0.35);
    } else if (h.roof === 'collapsed') {
      // the back slope still up, riddled; the front one fell in, resting on the floor
      slope(-1, 0.45);
      const yE = plinth + 0.25;
      const a = V(-w / 2 + 0.3, yE, -0.6);
      const b = V(w / 2 - 0.4, yE + 0.3, -0.4);
      const c = V(w / 2 - 0.2, top - 0.4, -d / 2 + 0.3);
      const e = V(-w / 2 + 0.2, top - 0.8, -d / 2 + 0.1);
      W.poly('roof', [a, b, c, e], roofCol, [1, 0.5, WEAR.PLASTER, rng.next()], V(1, 0, 0), new THREE.Vector3().subVectors(e, a).normalize(), 1.6);
      for (let k = 0; k < 4; k++) spots.rubble.push(toLocalW(local, rng.range(-w / 2 + 0.5, w / 2 - 0.5), rng.range(-d + 0.5, -0.5), true));
    }
  });
  // weeds hug the walls, inside too
  for (let i = 0; i < 18; i++) {
    const along = rng.range(-w / 2, w / 2);
    const [x, z] = toW(along, rng.chance(0.5) ? rng.range(0.15, 0.6) : -d - rng.range(0.15, 0.6));
    spots.weeds.push({ x, z });
  }
  for (let i = 0; i < 8; i++) {
    const [x, z] = toW(rng.range(-w / 2 + 0.6, w / 2 - 0.6), rng.range(-d + 0.6, -0.6));
    spots.inside.push({ x, z });
  }
  spots.corners = [toW(-w / 2 - 0.2, h.terrace + 0.4), toW(w / 2 + 0.2, h.terrace + 0.4), toW(w / 2 + 0.2, -d - 0.2), toW(-w / 2 - 0.2, -d - 0.2)];
  return spots;

  function toLocalW(m, u, v, already) {
    const p = already ? V(u, 0, v).applyMatrix4(m) : V(u, 0, v).applyMatrix4(m).applyMatrix4(local);
    return { x: p.x, z: p.z, r: 0.7, n: 8 };
  }
}

// an old well: brick ring, plastered, a wooden frame with a pulley and a
// bucket left on the rim; dark water far down
export function buildWell(W, { x, z, seed = 9 }) {
  const rng = new RNG(seed);
  const age = 1;
  const R = 0.62;
  const H = 0.75;
  const ring = new THREE.CylinderGeometry(R + 0.14, R + 0.16, H, 20, 1, true);
  ring.translate(x, H / 2, z);
  W.add('wear', ring, '#d4cfc2', [age, 0.5, WEAR.PLASTER, rng.next()]);
  const inner = new THREE.CylinderGeometry(R, R, H + 1.6, 20, 1, true);
  inner.scale(-1, 1, 1); // faces inward
  inner.translate(x, H / 2 - 0.8, z);
  W.add('wear', inner, '#5a5348', [age, 0.9, WEAR.PLASTER, rng.next()]);
  const lip = new THREE.RingGeometry(R, R + 0.15, 20);
  lip.rotateX(-Math.PI / 2);
  lip.translate(x, H, z);
  W.add('wear', lip, '#c9c4b7', [age, 0, WEAR.PLASTER, rng.next()]);
  const water = new THREE.CircleGeometry(R, 16);
  water.rotateX(-Math.PI / 2);
  water.translate(x, -0.6, z);
  W.add('wear', water, '#101614', [0.2, 0, WEAR.TILE, rng.next()]);
  // frame: two posts, a crossbar with a pulley
  const wood = () => [1, 0, WEAR.WOOD, rng.next()];
  for (const s of [-1, 1]) W.span('wear', x + s * (R + 0.2) - 0.06, x + s * (R + 0.2) + 0.06, 0, 2.1, z - 0.06, z + 0.06, '#5d4e3d', wood());
  W.span('wear', x - R - 0.35, x + R + 0.35, 2.1, 2.2, z - 0.06, z + 0.06, '#5d4e3d', [1, 1, WEAR.WOOD, rng.next()]);
  const pulley = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 12);
  pulley.rotateX(Math.PI / 2);
  pulley.translate(x, 2.02, z);
  W.add('wear', pulley, '#3a3a36', [1, 0, WEAR.RUST, rng.next()]);
  W.rod('wear', V(x, 1.95, z + 0.02), V(x + 0.05, 0.9, z + 0.06), 0.006, '#8a7a5a', [1, 0, WEAR.WOOD, rng.next()], 3);
  // bucket (timba) on the rim, tipped
  const bucket = new THREE.CylinderGeometry(0.13, 0.1, 0.24, 10, 1, true);
  bucket.rotateZ(1.2);
  bucket.translate(x + R + 0.1, H + 0.12, z + 0.25);
  W.add('wear', bucket, '#3f4f5f', [1, 0, WEAR.RUST, rng.next()]);
  return { x, z, r: R + 0.2 };
}
