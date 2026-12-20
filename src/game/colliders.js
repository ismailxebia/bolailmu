import { FIELD } from '../config.js';

// Static obstacles as 2D capsules on the ground plane (segment a-b, radius r)
// with a height h, so a ball in the air can fly over low ones.
export function buildColliders(layout) {
  const list = [];
  const seg = (ax, az, bx, bz, r, h) => list.push({ ax, az, bx, bz, r, h });
  const pt = (x, z, r, h) => seg(x, z, x, z, r, h);

  for (const t of layout.trees) pt(t.x, t.z, t.trunkR * 1.6, 99);
  for (const l of layout.lamps) pt(l.x, l.z, 0.13, 99);
  for (const b of layout.bins) pt(b.x, b.z, 0.26, 0.9);
  for (const b of layout.benches) {
    // bench local x runs along the seat (1.8 m); rotate into the world
    const c = Math.cos(b.rot || 0);
    const s = Math.sin(b.rot || 0);
    const at = (lx, lz) => [b.x + lx * c + lz * s, b.z - lx * s + lz * c];
    const [ax, az] = at(-0.82, -0.04);
    const [bx, bz] = at(0.82, -0.04);
    seg(ax, az, bx, bz, 0.3, 0.95);
  }

  goalColliders(list, FIELD);
  // corner flag poles
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pt(sx * FIELD.halfLength, sz * FIELD.halfWidth, 0.04, 1.6);

  return list;
}

// goals: posts + side and back nets (open at the front)
export function goalColliders(list, F, postR = 0.07) {
  const hl = F.halfLength;
  const gw = F.goalHalfWidth;
  const depth = F.goalDepthBottom;
  for (const side of [-1, 1]) {
    const gx = side * hl;
    const bx = gx + side * depth;
    // nets give way: almost no rebound (e), posts are rigid
    for (const z of [-gw, gw]) {
      list.push({ ax: gx, az: z, bx: gx, bz: z, r: postR, h: F.goalHeight });
      list.push({ ax: gx, az: z, bx, bz: z, r: 0.03, h: F.goalHeight, e: 0.05 });
    }
    // Players use the footprint. The ball resolves the sloping back in 3D.
    list.push({ ax: bx, az: -gw, bx, bz: gw, r: 0.03, h: F.goalHeight, e: 0.05, netBack: true });
  }
  return list;
}

// Push a circle (pos.x, pos.z, radius) out of every collider it overlaps.
// With a velocity it is reflected (restitution e) or slid along (e = 0).
// `height` skips colliders lower than the object (a ball in the air).
export function resolveCollisions(pos, radius, list, vel = null, e = 0, height = 0) {
  let hit = false;
  for (const c of list) {
    if (height > c.h) continue;
    const abx = c.bx - c.ax;
    const abz = c.bz - c.az;
    const len2 = abx * abx + abz * abz;
    let t = len2 > 0 ? ((pos.x - c.ax) * abx + (pos.z - c.az) * abz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = c.ax + abx * t;
    const qz = c.az + abz * t;
    let dx = pos.x - qx;
    let dz = pos.z - qz;
    const min = radius + c.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) continue;
    let d = Math.sqrt(d2);
    if (d < 1e-5) {
      dx = 1;
      dz = 0;
      d = 1;
    }
    const nx = dx / d;
    const nz = dz / d;
    pos.x = qx + nx * min;
    pos.z = qz + nz * min;
    if (vel) {
      const vn = vel.x * nx + vel.z * nz;
      if (vn < 0) {
        const ee = c.e ?? e;
        vel.x -= (1 + ee) * vn * nx;
        vel.z -= (1 + ee) * vn * nz;
      }
    }
    hit = true;
  }
  return hit;
}

// Keep a circle inside an axis-aligned rectangle. e = restitution, either one
// number or per side ({x0, x1, z0, z1}: a net soaks up more than a wall).
export function clampToBounds(pos, radius, b, vel = null, e = 0) {
  let hit = false;
  const per = typeof e === 'object' && e !== null;
  if (pos.x < b.x0 + radius) {
    pos.x = b.x0 + radius;
    if (vel && vel.x < 0) vel.x = -vel.x * (per ? e.x0 : e);
    hit = true;
  } else if (pos.x > b.x1 - radius) {
    pos.x = b.x1 - radius;
    if (vel && vel.x > 0) vel.x = -vel.x * (per ? e.x1 : e);
    hit = true;
  }
  if (pos.z < b.z0 + radius) {
    pos.z = b.z0 + radius;
    if (vel && vel.z < 0) vel.z = -vel.z * (per ? e.z0 : e);
    hit = true;
  } else if (pos.z > b.z1 - radius) {
    pos.z = b.z1 - radius;
    if (vel && vel.z > 0) vel.z = -vel.z * (per ? e.z1 : e);
    hit = true;
  }
  return hit;
}
