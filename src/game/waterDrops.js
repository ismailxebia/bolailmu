// Water in the air. Every drop flies on its own arc, runs into bodies, the
// ball and the net, and falls back into the shallow water or onto the grass.
// Drops that leave together with neighbouring speeds read as one sheet, which
// stretches, tears into threads and then into spray. The renderer joins them.
const G = 9.81;
const SPHERE = 4 / 3 * Math.PI;

export class WaterDrops {
  constructor(max) {
    this.max = max;
    this.count = 0;
    this.place = new Float32Array(max * 4); // xyz, radius
    this.drift = new Float32Array(max * 4); // velocity, foam
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.size = new Float32Array(max);
    this.caught = new Uint8Array(max); // hanging in the net
    this.next = 0;
    this.seed = 1;
    this.landed = 0; // m3 that reached the ground
  }

  random() {
    // cheap and repeatable: tests and replays see the same splash
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  clear() {
    this.count = 0;
  }

  // When full, the oldest slots give way in turn.
  emit(x, y, z, vx, vy, vz, radius, foam = 0, life = 1.2) {
    let i = this.count;
    if (i < this.max) this.count++;
    else {
      i = this.next;
      this.next = (this.next + 1) % this.max;
    }
    const k = i * 4;
    const { place, drift } = this;
    place[k] = x;
    place[k + 1] = y;
    place[k + 2] = z;
    place[k + 3] = radius;
    drift[k] = vx;
    drift[k + 1] = vy;
    drift[k + 2] = vz;
    drift[k + 3] = foam;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = radius;
    this.caught[i] = 0;
  }

  // A drop that sits on the cords of the net and slowly runs down them.
  hang(x, y, z, radius, foam, life) {
    const i = this.count < this.max ? this.count : this.next;
    this.emit(x, y, z, 0, 0, 0, radius, foam, life);
    this.caught[i] = 1;
  }

  #remove(i) {
    const last = --this.count;
    if (i === last) return;
    const { place, drift } = this;
    for (let c = 0; c < 4; c++) {
      place[i * 4 + c] = place[last * 4 + c];
      drift[i * 4 + c] = drift[last * 4 + c];
    }
    this.age[i] = this.age[last];
    this.life[i] = this.life[last];
    this.size[i] = this.size[last];
    this.caught[i] = this.caught[last];
  }

  // world: { level(x, z), land(x, z, volume, vx, vz, foam), ball, bodies, net, spray }
  step(dt, world) {
    if (dt <= 0) return;
    const { place, drift, age, life, size, caught } = this;
    const { ball, bodies, net, spray } = world;
    const br = ball ? ball.r + 0.012 : 0;
    for (let i = this.count - 1; i >= 0; i--) {
      const k = i * 4;
      const t = age[i] += dt;
      const span = life[i];
      if (t >= span) {
        // The last thread of a sheet breaks into a few fine drops.
        if (spray && size[i] > 0.016 && this.random() < 0.55) this.#shatter(i, spray, 1, 0.5);
        this.#remove(i);
        continue;
      }
      // A drop on its own soon breaks up into finer ones.
      const r = place[k + 3] = size[i] * (1 - 0.66 * Math.min(1, t / (0.55 * span)));
      // Small drops are stopped by the air, large ones hardly notice it.
      const drag = Math.exp(-dt * Math.min(6, 0.014 / r));
      drift[k] *= drag;
      drift[k + 1] = drift[k + 1] * drag - (caught[i] ? 0.22 : 1) * G * dt;
      drift[k + 2] *= drag;
      let x = place[k] + drift[k] * dt;
      let y = place[k + 1] + drift[k + 1] * dt;
      let z = place[k + 2] + drift[k + 2] * dt;

      if (ball) {
        const dx = x - ball.x, dy = y - ball.y, dz = z - ball.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < br * br && d2 > 1e-8) {
          const d = Math.sqrt(d2), s = br / d;
          x = ball.x + dx * s;
          y = ball.y + dy * s;
          z = ball.z + dz * s;
          this.#deflect(k, dx / d, dy / d, dz / d, 0, 0, 0, 0.1);
        }
      }
      if (bodies) {
        for (const b of bodies) {
          const bx = x - b.x, bz = z - b.z;
          if (bx * bx + bz * bz > b.reach * b.reach || y > b.top) continue;
          for (let c = 0; c < b.count; c++) {
            const s = b.capsules[c];
            const ex = s.bx - s.ax, ey = s.by - s.ay, ez = s.bz - s.az;
            const len = ex * ex + ey * ey + ez * ez;
            let a = len > 1e-9 ? ((x - s.ax) * ex + (y - s.ay) * ey + (z - s.az) * ez) / len : 0;
            a = a < 0 ? 0 : a > 1 ? 1 : a;
            const dx = x - s.ax - ex * a, dy = y - s.ay - ey * a, dz = z - s.az - ez * a;
            const d2 = dx * dx + dy * dy + dz * dz;
            const rr = s.r + r * 0.3;
            if (d2 >= rr * rr || d2 < 1e-9) continue;
            const d = Math.sqrt(d2), p = rr / d;
            const hit = this.#deflect(k, dx / d, dy / d, dz / d, b.vx, 0, b.vz, 0.06);
            x = s.ax + ex * a + dx * p;
            y = s.ay + ey * a + dy * p;
            z = s.az + ez * a + dz * p;
            if (hit > 3 && spray && this.random() < 0.5) this.#shatter(i, spray, 2, 0.32 * hit);
            break;
          }
        }
      }
      if (net && !caught[i]) {
        // The mesh lets part of the water through as spray. The rest loses
        // its speed there and runs down the cords.
        const beyond = net.beyond(x, y, z);
        const was = beyond > 0 ? net.beyond(place[k], place[k + 1], place[k + 2]) : 1;
        if (was <= 0 && was > -9) {
          if (spray) this.#shatter(i, spray, 2, 1.1, 0.42);
          if (this.random() < 0.7) {
            caught[i] = 1;
            const keep = 0.04 + 0.07 * this.random();
            drift[k] *= keep;
            drift[k + 1] *= keep;
            drift[k + 2] *= keep;
            drift[k + 3] = Math.min(1, drift[k + 3] + 0.3);
            size[i] *= 0.45;
            life[i] = t + 0.45 + 0.8 * this.random();
            x = place[k];
            y = place[k + 1];
            z = place[k + 2];
          } else {
            for (let c = 0; c < 3; c++) drift[k + c] *= 0.38;
            size[i] *= 0.6;
          }
        }
      }

      const floor = world.level(x, z);
      if (y - r * 0.4 <= floor && drift[k + 1] <= 0) {
        const volume = SPHERE * size[i] * size[i] * size[i];
        this.landed += volume;
        world.land(x, z, volume, drift[k], drift[k + 2], drift[k + 1], size[i]);
        this.#remove(i);
        continue;
      }
      place[k] = x;
      place[k + 1] = y;
      place[k + 2] = z;
    }
  }

  // Take the speed into a surface away and let the rest run along it.
  #deflect(k, nx, ny, nz, sx, sy, sz, bounce) {
    const { drift } = this;
    const rx = drift[k] - sx, ry = drift[k + 1] - sy, rz = drift[k + 2] - sz;
    const into = rx * nx + ry * ny + rz * nz;
    if (into >= 0) return 0;
    const s = (1 + bounce) * into;
    // A sheet spreads where it hits: what it loses going in, it partly
    // gains going sideways.
    const tx = rx - into * nx, ty = ry - into * ny, tz = rz - into * nz;
    const tl = Math.hypot(tx, ty, tz) + 0.2;
    const gain = 1 + Math.min(1.1, 0.34 * -into / tl);
    drift[k] = sx + (rx - s * nx - tx) + tx * gain;
    drift[k + 1] = sy + (ry - s * ny - ty) + ty * gain;
    drift[k + 2] = sz + (rz - s * nz - tz) + tz * gain;
    drift[k + 3] = Math.min(1, drift[k + 3] + 0.05 * -into);
    return -into;
  }

  #shatter(i, spray, n, wild, keep = 0.8) {
    const k = i * 4;
    const { place, drift } = this;
    for (let c = 0; c < n; c++) {
      const a = () => (this.random() - 0.5) * 2 * wild;
      spray.emit(place[k], place[k + 1], place[k + 2],
        drift[k] * keep + a(), drift[k + 1] * keep + Math.abs(a()), drift[k + 2] * keep + a(),
        0.004 + 0.007 * this.random() ** 2, 1, 0.5 + 0.5 * this.random());
    }
  }
}
