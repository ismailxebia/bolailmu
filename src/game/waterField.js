// Shallow water on the pitch: a small height field that really flows. Waves
// travel and pile up against boots, a sheet runs out over the grass, drains
// into the hollows of the ground and is left there as puddles.
//
// Staggered grid: depth, foam and damp soil at the cell centres, velocity on
// the faces between them. Depth moves by upwind fluxes that can never take
// more than a cell holds, so water is neither created nor lost by the solver.
import { tileableFbm } from '../core/noise.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const CELL = 0.1;
const G = 9.81;
const DRY = 0.0012; // thinner than this is a film on the blades, not a flow
const MAX_STEP = 1 / 50;

let relief; // hollows of the pitch, shared by every field

export class WaterField {
  constructor(nx = 256, nz = 88, behind = 44) {
    this.nx = nx;
    this.nz = nz;
    this.behind = behind; // cells kept behind the anchor
    const n = nx * nz;
    this.h = new Float32Array(n); // depth
    this.g = new Float32Array(n); // ground
    this.drain = new Float32Array(n); // how readily it soaks away there
    this.u = new Float32Array(n); // along, on the face below i
    this.w = new Float32Array(n); // across, on the face below j
    this.foam = new Float32Array(n);
    this.damp = new Float32Array(n);
    this.nu = new Float32Array(n);
    this.nw = new Float32Array(n);
    this.nf = new Float32Array(n);
    this.keep = new Float32Array(n);
    this.x = this.z = 0;
    this.dx = 1;
    this.dz = 0;
    this.soak = 0; // m/s into the ground
    this.volume = 0; // m3
    this.wet = false; // anything left to simulate or draw
    this.box = [nx, -1, nz, -1]; // cells holding water, damp or foam
    this.version = 0;
    this.moment = [0, 0, 0];
  }

  // Lay the grid along a direction on the pitch. Clears what it held.
  anchor(x, z, dirX = 1, dirZ = 0) {
    const l = Math.hypot(dirX, dirZ) || 1;
    this.x = x;
    this.z = z;
    this.dx = dirX / l;
    this.dz = dirZ / l;
    for (const a of [this.h, this.u, this.w, this.foam, this.damp]) a.fill(0);
    this.box = [this.nx, -1, this.nz, -1];
    this.volume = 0;
    this.wet = false;
    this.version++;
    // Hollows belong to the pitch, not to the shot: the same spot collects
    // the same puddle every time.
    const size = 256;
    relief ??= [
      tileableFbm(size, 907, [{ cells: 4, amp: 1 }, { cells: 8, amp: 0.6 }]),
      tileableFbm(size, 311, [{ cells: 16, amp: 1 }, { cells: 32, amp: 0.4 }]),
    ];
    const at = (field, a, b) => {
      const fx = a - Math.floor(a), fy = b - Math.floor(b);
      const i = Math.floor(a) & 255, j = Math.floor(b) & 255;
      const k = (i + 1) & 255, l2 = ((j + 1) & 255) * size;
      const top = field[j * size + i] * (1 - fx) + field[j * size + k] * fx;
      return top * (1 - fy) + (field[l2 + i] * (1 - fx) + field[l2 + k] * fx) * fy;
    };
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const a = (i + 0.5 - this.behind) * CELL, b = (j + 0.5 - this.nz / 2) * CELL;
        const px = x + this.dx * a - this.dz * b, pz = z + this.dz * a + this.dx * b;
        const low = at(relief[0], px * 40, pz * 40), fine = at(relief[1], px * 32, pz * 32);
        const k = j * this.nx + i;
        const g = this.g[k] = 0.075 * low + 0.018 * fine;
        // The hollows are trodden hard and hold it, the rises drink it up.
        const t = clamp((g - 0.028) / 0.028, 0, 1);
        this.drain[k] = 0.13 + 1.75 * t * t * (3 - 2 * t);
      }
    }
  }

  // World to grid cells (fractional, cell centres at whole numbers).
  cell(x, z, out = this.moment) {
    const a = x - this.x, b = z - this.z;
    out[0] = (a * this.dx + b * this.dz) / CELL + this.behind - 0.5;
    out[1] = (b * this.dx - a * this.dz) / CELL + this.nz / 2 - 0.5;
    return out;
  }

  holds(x, z, margin = 3) {
    const [i, j] = this.cell(x, z);
    return i > margin && j > margin && i < this.nx - 1 - margin && j < this.nz - 1 - margin;
  }

  depthAt(x, z) {
    const [a, b] = this.cell(x, z);
    const i = Math.floor(a), j = Math.floor(b);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return 0;
    const k = j * this.nx + i, fx = a - i, fz = b - j, { h, nx } = this;
    return (h[k] * (1 - fx) + h[k + 1] * fx) * (1 - fz) + (h[k + nx] * (1 - fx) + h[k + nx + 1] * fx) * fz;
  }

  // World velocity of the water at a point, for things floating on it.
  flowAt(x, z, out) {
    const [a, b] = this.cell(x, z);
    const i = clamp(Math.round(a), 0, this.nx - 2), j = clamp(Math.round(b), 0, this.nz - 2);
    const k = j * this.nx + i;
    const u = 0.5 * (this.u[k] + this.u[k + 1]), w = 0.5 * (this.w[k] + this.w[k + this.nx]);
    out.x = u * this.dx - w * this.dz;
    out.z = u * this.dz + w * this.dx;
    return out;
  }

  #touch(i, j) {
    const b = this.box;
    if (i < b[0]) b[0] = i;
    if (i > b[1]) b[1] = i;
    if (j < b[2]) b[2] = j;
    if (j > b[3]) b[3] = j;
    this.wet = true;
  }

  // Visit the cells of a soft round brush: fn(index, weight 0..1, i, j, x, z)
  // with x, z the offset from its centre in metres.
  #brush(x, z, radius, fn) {
    const [a, b] = this.cell(x, z);
    const r = radius / CELL;
    const i0 = Math.max(1, Math.ceil(a - r)), i1 = Math.min(this.nx - 2, Math.floor(a + r));
    const j0 = Math.max(1, Math.ceil(b - r)), j1 = Math.min(this.nz - 2, Math.floor(b + r));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = ((i - a) * (i - a) + (j - b) * (j - b)) / (r * r);
        if (d < 1) fn(j * this.nx + i, (1 - d) * (1 - d), i, j, (i - a) * CELL, (j - b) * CELL);
      }
    }
  }

  // Add water. It brings its own momentum: velocity in the world.
  pour(x, z, radius, volume, vx = 0, vz = 0, foam = 0) {
    let sum = 0;
    this.#brush(x, z, radius, (k, s) => { sum += s; });
    if (!sum) return;
    const u = vx * this.dx + vz * this.dz, w = vz * this.dx - vx * this.dz;
    const each = volume / (sum * CELL * CELL);
    this.#brush(x, z, radius, (k, s, i, j) => {
      const add = each * s;
      const share = add / (this.h[k] + add + 1e-6);
      this.h[k] += add;
      this.u[k] += (u - this.u[k]) * share;
      this.w[k] += (w - this.w[k]) * share;
      this.foam[k] = Math.max(this.foam[k], Math.min(1, foam * (0.35 + 0.65 * share)));
      this.#touch(i, j);
    });
    this.volume += volume;
  }

  // One drop falling back in. Called hundreds of times a frame.
  drop(x, z, volume, vx, vz, foam) {
    const [a, b] = this.cell(x, z);
    const i = Math.round(a), j = Math.round(b);
    if (i < 2 || j < 2 || i > this.nx - 3 || j > this.nz - 3) return;
    const k = j * this.nx + i;
    const add = volume / (CELL * CELL);
    const share = add / (this.h[k] + add + 1e-6);
    this.h[k] += add;
    this.u[k] += (vx * this.dx + vz * this.dz - this.u[k]) * share * 0.5;
    this.w[k] += (vz * this.dx - vx * this.dz - this.w[k]) * share * 0.5;
    this.foam[k] = Math.min(1, this.foam[k] + foam);
    this.volume += volume;
    this.#touch(i, j);
  }

  // Move the water that is there: a boot, a ball, a fin going through it.
  // spread throws it outwards, turn stirs it round the centre.
  push(x, z, radius, vx, vz, amount, spread = 0, turn = 0) {
    const u = vx * this.dx + vz * this.dz, w = vz * this.dx - vx * this.dz;
    this.#brush(x, z, radius, (k, s, i, j, ax, az) => {
      const r = Math.hypot(ax, az) + 1e-4;
      const nx = ax / r, nz = az / r;
      const s1 = Math.min(1, amount * s);
      this.u[k] += (u + spread * nx - turn * nz - this.u[k]) * s1;
      this.w[k] += (w + spread * nz + turn * nx - this.w[k]) * s1;
    });
  }

  // A swell held up by whatever runs underneath it. Fills towards a hump
  // lying along the grid and gives back what it added.
  heave(x, z, length, width, height, amount, vx = 0, vz = 0, foam = 0) {
    const [a, b] = this.cell(x, z);
    const rl = length / CELL, rw = width / CELL;
    const i0 = Math.max(1, Math.ceil(a - rl)), i1 = Math.min(this.nx - 2, Math.floor(a + rl));
    const j0 = Math.max(1, Math.ceil(b - rw)), j1 = Math.min(this.nz - 2, Math.floor(b + rw));
    const u = vx * this.dx + vz * this.dz, w = vz * this.dx - vx * this.dz;
    let added = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = ((i - a) / rl) ** 2 + ((j - b) / rw) ** 2;
        if (d >= 1) continue;
        const k = j * this.nx + i;
        const s = (1 - d) * (1 - d);
        const rise = (height * s - this.h[k]) * amount;
        if (rise > 0) {
          this.h[k] += rise;
          added += rise;
        }
        this.u[k] += (u - this.u[k]) * s * amount;
        this.w[k] += (w - this.w[k]) * s * amount;
        if (foam) this.foam[k] = Math.max(this.foam[k], foam * s);
        this.#touch(i, j);
      }
    }
    added *= CELL * CELL;
    this.volume += added;
    return added;
  }

  step(dt) {
    if (!this.wet || dt <= 0) return;
    const n = Math.ceil(dt / MAX_STEP - 1e-6);
    for (let i = 0; i < n; i++) this.#advance(dt / n);
    this.version++;
  }

  #advance(dt) {
    const { nx, nz, h, g, u, w, nu, nw, foam, nf, damp, keep, drain } = this;
    const pad = 3;
    const i0 = Math.max(1, this.box[0] - pad), i1 = Math.min(nx - 2, this.box[1] + pad);
    const j0 = Math.max(1, this.box[2] - pad), j1 = Math.min(nz - 2, this.box[3] + pad);
    if (i1 < i0 || j1 < j0) {
      this.wet = false;
      return;
    }
    const back = dt / CELL;
    const limit = 0.46 / back;
    const pull = G * back;

    // The current carries its own velocity and the foam along.
    const sample = (field, a, b) => {
      a = a < 0 ? 0 : a > nx - 1.001 ? nx - 1.001 : a;
      b = b < 0 ? 0 : b > nz - 1.001 ? nz - 1.001 : b;
      const i = a | 0, j = b | 0, k = j * nx + i, fx = a - i, fz = b - j;
      return (field[k] * (1 - fx) + field[k + 1] * fx) * (1 - fz) + (field[k + nx] * (1 - fx) + field[k + nx + 1] * fx) * fz;
    };
    for (let j = j0; j <= j1; j++) {
      for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) {
        const uu = u[k], ww = w[k];
        if (uu !== 0 || ww !== 0) {
          const across = 0.25 * (ww + w[k - 1] + w[k + nx] + w[k + nx - 1]);
          const along = 0.25 * (uu + u[k + 1] + u[k - nx] + u[k - nx + 1]);
          nu[k] = sample(u, i - uu * back, j - across * back);
          nw[k] = sample(w, i - along * back, j - ww * back);
        } else {
          nu[k] = nw[k] = 0;
        }
        const f = foam[k];
        const cu = 0.5 * (uu + u[k + 1]), cw = 0.5 * (ww + w[k + nx]);
        nf[k] = f > 0.004 || cu !== 0 || cw !== 0 ? sample(foam, i - cu * back, j - cw * back) : f;
      }
    }

    // How much of its water each cell would send out. Never all of it twice.
    for (let j = j0; j <= j1; j++) {
      for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) {
        const depth = h[k];
        if (depth <= 0) {
          keep[k] = 0;
          continue;
        }
        const out = (Math.max(0, -nu[k]) + Math.max(0, nu[k + 1]) + Math.max(0, -nw[k]) + Math.max(0, nw[k + nx])) * back;
        keep[k] = out > 1 ? 1 / out : 1;
      }
    }
    // Fluxes on the lower faces, reusing the velocity arrays that were read.
    for (let j = j0; j <= j1 + 1 && j < nz - 1; j++) {
      for (let i = i0, k = j * nx + i0; i <= i1 + 1 && i < nx - 1; i++, k++) {
        const inside = j <= j1 && i <= i1;
        const uu = inside || j <= j1 ? nu[k] : 0, ww = inside || i <= i1 ? nw[k] : 0;
        u[k] = uu > 0 ? uu * h[k - 1] * keep[k - 1] : uu * h[k] * keep[k];
        w[k] = ww > 0 ? ww * h[k - nx] * keep[k - nx] : ww * h[k] * keep[k];
      }
    }
    const soak = this.soak * dt;
    const fade = Math.exp(-dt * 0.62), dry = dt / 8;
    let bi0 = nx, bi1 = -1, bj0 = nz, bj1 = -1, total = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) {
        // The bounds of the active box are walls for one step. It has moved
        // on by the next, three cells ahead of the water.
        const right = i < i1 ? u[k + 1] : 0, far = j < j1 ? w[k + nx] : 0;
        const left = i > i0 ? u[k] : 0, near = j > j0 ? w[k] : 0;
        let depth = h[k] - (right - left + far - near) * back;
        if (depth > 0) depth = Math.max(0, depth - soak * drain[k]);
        else depth = 0;
        h[k] = depth;
        // Water that folds over itself traps air.
        const squeeze = Math.max(0, -(nu[k + 1] - nu[k] + nw[k + nx] - nw[k]));
        let f = nf[k] * fade + (depth > 0.004 ? Math.min(0.5, squeeze * squeeze * 0.5 * dt * Math.min(1, depth * 30)) : 0);
        f = f < 0.003 || depth <= 0 ? 0 : f > 1 ? 1 : f;
        foam[k] = f;
        const d = damp[k] = Math.max(damp[k] - dry, Math.min(1, depth * 90));
        if (depth > 0 || d > 0) {
          if (i < bi0) bi0 = i;
          if (i > bi1) bi1 = i;
          if (j < bj0) bj0 = j;
          if (j > bj1) bj1 = j;
          total += depth;
        }
      }
    }

    // Gravity levels the surface, blades and soil hold back a thin sheet.
    for (let j = j0; j <= j1; j++) {
      for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) {
        const here = h[k], top = g[k] + here;
        u[k] = i > i0 ? face(nu[k], here, top, h[k - 1], g[k - 1], g[k]) : 0;
        w[k] = j > j0 ? face(nw[k], here, top, h[k - nx], g[k - nx], g[k]) : 0;
      }
      if (i1 + 1 < nx) u[j * nx + i1 + 1] = 0;
    }
    if (j1 + 1 < nz) for (let i = i0; i <= i1 + 1 && i < nx; i++) w[(j1 + 1) * nx + i] = 0;

    function face(v, here, top, there, floor, ground) {
      const other = floor + there;
      if (here <= DRY && there <= DRY) return 0;
      // No climbing out of a hollow onto higher ground.
      if (here <= DRY && ground > other) return 0;
      if (there <= DRY && floor > top) return 0;
      v -= pull * (top - other);
      const depth = Math.max(here, there);
      v /= 1 + dt * (0.35 + 0.016 / (depth + 0.004) + 0.5 * Math.abs(v) * 0.02 / (depth + 0.02));
      return v > limit ? limit : v < -limit ? -limit : v;
    }
    this.box[0] = bi0;
    this.box[1] = bi1;
    this.box[2] = bj0;
    this.box[3] = bj1;
    this.volume = total * CELL * CELL;
    this.wet = bi1 >= 0;
  }

  // Write the field for the shaders. surface: level above the soil (below
  // zero is damp, then dry soil), height of the surface, foam. flow: along, across.
  pack(surface, flow) {
    const { nx, nz, h, g, u, w, foam, damp } = this;
    const [a0, a1, b0, b1] = this.box;
    surface.fill(0);
    flow.fill(0);
    const i0 = Math.max(1, a0 - 2), i1 = Math.min(nx - 2, a1 + 2);
    const j0 = Math.max(1, b0 - 2), j1 = Math.min(nz - 2, b1 + 2);
    for (let k = 0, s = 0; k < h.length; k++, s += 4) {
      surface[s] = -0.03;
      surface[s + 1] = g[k];
    }
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * nx + i, s = k * 4;
        const depth = h[k];
        surface[s] = depth > 0 ? depth : -0.03 + 0.03 * damp[k];
        // Carry the level on under the shore, or the rim of a calm puddle
        // would be shaded as a slope.
        let top = g[k] + depth;
        if (depth <= DRY) {
          let sum = 0, count = 0;
          for (const o of [k - 1, k + 1, k - nx, k + nx]) {
            if (h[o] > DRY) {
              sum += g[o] + h[o];
              count++;
            }
          }
          if (count) top = sum / count;
        }
        surface[s + 1] = top;
        surface[s + 2] = foam[k];
        flow[k * 2] = 0.5 * (u[k] + u[k + 1]);
        flow[k * 2 + 1] = 0.5 * (w[k] + w[k + nx]);
      }
    }
  }
}
