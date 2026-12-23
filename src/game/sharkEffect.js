// Directs the water of the Sharky Shot. A spring wells up round the ball, two
// fins circle in it and draw it together, and the boot sends one great fin
// off behind the ball. Past the gloves it turns after the ball and runs on
// into the net, where it breaks. From the boot on the ball wears a skin of
// water, which its spin in the cords throws off again. All of this only hands
// out water, where and how fast it leaves. The rest is up to water.js.
import * as THREE from 'three';
import { finGeometry, finPoint, FIN_LENGTH } from './sharkGeometry.js';

const { clamp, smoothstep, lerp } = THREE.MathUtils;
const TAU = Math.PI * 2;
const SPRING = 0.34; // m3 that well up during the wind-up

// Smooth noise over a distance: neighbouring drops leave at like speeds, so
// they stay together as one sheet with fingers along its lip.
function ragged(s, seed) {
  const i = Math.floor(s), f = s - i;
  const h = (n) => {
    const v = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  return lerp(h(i), h(i + 1), f * f * (3 - 2 * f));
}

export function createSharkEffect(water) {
  const { drops, spray, sheets, uniforms } = water;
  const own = {
    uRise: { value: 0 }, uSwell: { value: 0 }, uLoad: { value: 0 }, uBurst: { value: 0 }, uBeat: { value: 0 },
    uSchool: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  };
  const geometry = finGeometry();
  const make = (count) => {
    const material = water.material('fin', 'fin', {
      ...water.over(), side: THREE.FrontSide, depthWrite: true,
      defines: { MIRROR: 0, ...(count ? { SCHOOL: 1 } : {}) },
    });
    material.uniforms = { ...uniforms, ...own };
    const mesh = count ? new THREE.InstancedMesh(geometry, material, count) : new THREE.Mesh(geometry, material);
    water.add(water.scenes.surface, mesh, 3);
    water.shapes.push(mesh);
    mesh.visible = false;
    return mesh;
  };
  const fin = make(0), school = make(2);
  fin.name = 'fin';
  school.name = 'kawanan';

  // The skin of water round the ball.
  const skin = {
    uBall: { value: new THREE.Vector3() }, uRadius: { value: 0.13 }, uCoat: { value: 0 }, uFling: { value: 0 },
    uTrail: { value: new THREE.Vector3() }, uAxis: { value: new THREE.Vector3(0, 0, -1) }, uTurn: { value: 0 },
  };
  const coat = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), water.material('coat', 'coat', {
    ...water.over(), depthWrite: true, defines: { MIRROR: 0 },
  }));
  coat.material.uniforms = { ...uniforms, ...skin };
  coat.name = 'selubung';
  water.add(water.scenes.surface, coat, 3.2);
  water.shapes.push(coat);
  coat.visible = false;

  // The shot's own frame: a along it, b to its right, y up.
  let X = 0, Z = 0, dx = 1, dz = 0;
  const wx = (a, b) => X + dx * a - dz * b;
  const wz = (a, b) => Z + dz * a + dx * b;
  // late: how long before the end of this frame it left. The drops still
  // have the whole frame ahead of them when they are handed over.
  function toss(pool, a, y, b, va, vy, vb, radius, foam, life, late = frame) {
    const age = late - frame;
    const vx = dx * va - dz * vb, vz = dz * va + dx * vb;
    pool.emit(wx(a, b) + vx * age, y + vy * age, wz(a, b) + vz * age, vx, vy, vz, radius, foam, life);
  }
  // One cross section of a sheet: thrown out by (oa, oy, ob), up by (ua, uy, ub).
  function wall(strip, s, late, life, a, y, b, oa, oy, ob, ua, uy, ub, carry) {
    sheets.add(strip, s, uniforms.uTime.value + frame - late, life, wx(a, b), y, wz(a, b),
      dx * oa - dz * ob, oy, dz * oa + dx * ob, dx * ua - dz * ub, uy, dz * ua + dx * ub, dx * carry, 0, dz * carry);
  }
  const R = () => drops.random();
  const S = () => 2 * drops.random() - 1;
  const debt = {};
  // How many to send out now, the fraction kept for the next frame.
  function due(name, amount) {
    const n = (debt[name] ?? 0) + amount;
    debt[name] = n % 1;
    return Math.floor(n);
  }

  let stage = 'idle', pool = null, poured = 0, travel = 0, beat = 0, puffed = 0, frame = 0;
  const strips = [0, 0, 0]; // left, right and behind the fin
  let laid = 0, fanned = 0;
  let burst = -1; // seconds since the fin let go, on the water's clock
  let clashed = false;
  const point = new THREE.Vector3(), glove = new THREE.Vector3();
  const heading = new THREE.Vector3(1, 0, 0); // of the fin: it turns after the ball
  let net = null; // the goal it ran into, while the cords hold the ball
  let loose = false; // past the gloves
  let armed = 0; // turns of the ball that already threw their water
  const arms = [0, 0, 0, 0];

  function begin(shot) {
    const { x, z } = shot.ball.pos;
    pool = water.poolAt(x, z, shot.dir.x, shot.dir.z, true);
    pool.held = true;
    water.level = pool;
    poured = travel = beat = puffed = laid = fanned = 0;
    burst = -1;
    clashed = loose = false;
    armed = 0;
    skin.uCoat.value = skin.uFling.value = 0;
    skin.uTrail.value.set(0, 0, 0);
    heading.copy(shot.dir);
    for (const k in debt) debt[k] = 0;
  }
  function release() {
    if (pool) pool.held = false;
    pool = null;
    net = null;
    water.busy = fin.visible = school.visible = coat.visible = false;
    water.rate = 1;
    stage = 'idle';
  }

  // Radius closing in on the ball, one and a bit turns.
  function path(id, t, out) {
    const a = 0.78 + id * 2.95 + TAU * t * (0.86 + 0.34 * t);
    const r = (1.42 - 0.98 * clamp(t, 0, 1)) * (1 - smoothstep(t, 0.83, 1));
    const inward = 0.12 + 0.17 * t + 0.69 * smoothstep(t, 0.82, 0.98);
    const c = Math.cos(a), s = Math.sin(a);
    out.set(c * r, s * r, Math.atan2(lerp(c, -s, inward), lerp(-s, -c, inward)), 0);
    return out;
  }

  function windUp(dt, shot) {
    const { field } = pool;
    const t = shot.charge;
    // It comes up through the grass, quietly, under the runner and the ball.
    const want = SPRING * smoothstep(shot.age, 0.02, shot.cinematic ? 1.15 : 0.5);
    const mid = -0.28;
    if (want > poured) {
      const r = lerp(0.65, 1.5, want / SPRING);
      field.pour(wx(mid, 0), wz(mid, 0), r, want - poured, 0, 0, 0.5);
      poured = want;
    }
    if (!t) return;
    const pull = smoothstep(t, 0.74, 1.05);
    field.push(wx(mid * (1 - pull), 0), wz(mid * (1 - pull), 0), 1.75, 0, 0, Math.min(1, dt * 9), lerp(-0.25, -2.5, pull), lerp(1.7, 0.8, pull) * smoothstep(t, 0, 0.3));
    for (let id = 0; id < 2; id++) {
      const c = path(id, t, own.uSchool.value[id]);
      const up = c.w = smoothstep(t, 0, 0.14) * (1 - smoothstep(t, 0.87, 1));
      if (up < 0.05) continue;
      const ca = Math.cos(c.z), sb = Math.sin(c.z); // where it swims
      const speed = lerp(3.6, 5.4, t);
      const vx = (dx * ca - dz * sb) * speed, vz = (dz * ca + dx * sb) * speed;
      field.push(wx(c.x, c.y), wz(c.x, c.y), 0.34, vx * 0.5, vz * 0.5, Math.min(1, dt * 24), 1.1 * up);
      field.heave(wx(c.x + ca * 0.12, c.y + sb * 0.12), wz(c.x + ca * 0.12, c.y + sb * 0.12), 0.36, 0.36, 0.13 * up, Math.min(1, dt * 14), 0, 0, 0.75);
      // A thin sheet peels off on both sides, the outer one higher.
      const out = Math.hypot(c.x, c.y) + 1e-3;
      for (let i = due('school' + id, 330 * dt * up); i > 0; i--) {
        const side = R() < 0.68 ? 1 : -1, q = R();
        const n = ragged(shot.age * 9 + side, id + 3);
        const ox = c.x / out * side, oy = c.y / out * side;
        const back = -0.3 * R();
        toss(q > 0.72 ? spray : drops, c.x + ca * back + ox * 0.05, 0.05 + 0.05 * q, c.y + sb * back + oy * 0.05,
          ca * speed * 0.26 + ox * lerp(1.2, 0.7, q), lerp(0.5, 1.75, q) * (0.6 + 0.8 * n) * up, sb * speed * 0.26 + oy * lerp(1.2, 0.7, q),
          q > 0.72 ? 0.005 + 0.006 * R() : lerp(0.018, 0.009, q), 0.4 + 0.5 * q, 0.9, dt * R());
      }
    }
  }

  // The boot goes through the mound: a crown, leaning after the ball.
  function strike() {
    const { field } = pool;
    field.push(X, Z, 1.25, dx * 1.4, dz * 1.4, 0.95, 2.7);
    water.crown(wx(-0.1, 0), 0.03, wz(-0.1, 0), 0.2, 2.5, 3.1, dx * 1.6, dz * 1.6, 0.8);
    water.crown(wx(-0.05, 0), 0.03, wz(-0.05, 0), 0.14, 1.3, 4.4, dx * 2.2, dz * 2.2, 0.85, 0.03);
    for (let k = 0; k < 3; k++) strips[k] = sheets.begin();
    const n = 260;
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU * 5, q = R();
      const finger = 0.55 + 0.8 * ragged(a / TAU * 13, 5 + (i * 5 / n | 0));
      const c = Math.cos(a), s = Math.sin(a), r = 0.2 + 0.12 * R();
      const out = lerp(2.5, 1.5, q), up = lerp(1.1, 4.1, q) * finger;
      toss(drops, c * r - 0.12, 0.05, s * r, c * out + 1.7, up, s * out, lerp(0.026, 0.01, q), 0.2 + 0.5 * q, 1.3);
      if (i % 3 === 0) toss(spray, c * r, 0.08, s * r, c * out * 1.3 + 1.7, up * 1.25, s * out * 1.3, 0.005 + 0.008 * R(), 1, 0.9);
    }
    for (let i = 0; i < 6; i++) puff(-0.2, 0.3, S() * 0.4, 1.2, 0.9, S() * 1.6, 0.75, 0.09);
  }
  function puff(a, y, b, va, vy, vb, size, amount, life = 1.1) {
    water.puff(wx(a, b), y, wz(a, b), dx * va - dz * vb, vy, dz * va + dx * vb, size, amount, life);
  }

  // Everything leaves per metre travelled, spread over the frame, so the
  // sheets are as even at 30 frames a second as at 120.
  function run(dt, shot, rise) {
    const { field } = pool;
    const ds = Math.max(0, shot.travel - travel);
    travel = shot.travel;
    if (!ds) return;
    const pace = Math.min(34, ds / dt);
    const swell = shot.swell;
    const power = (0.35 + 0.65 * rise) * (1 + 0.42 * swell);
    const some = smoothstep(pace, 1, 9);
    field.heave(wx(-0.75, 0), wz(-0.75, 0), 1.3, 0.52, (0.14 + 0.13 * swell) * rise, 1 - Math.exp(-dt * 24), dx * pace * 0.16, dz * pace * 0.16, 0.8);
    field.push(wx(-0.95, 0), wz(-0.95, 0), 0.95, dx * pace * 0.1, dz * pace * 0.1, 1 - Math.exp(-dt * 20), 2.6 * power);

    // The bow lays a wall of water on either side, the tail one behind it.
    // Cross sections stand a hand apart, however long the frame was.
    for (; laid < travel; laid += 0.13) {
      const back = travel - laid, late = dt * back / ds;
      const lift = 0.4 + 0.6 * some, n = ragged(laid * 0.9, 41);
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1;
        // The camera is on the near touchline. Keep that wall low towards the
        // goal, so the fin and the gloves stay in view behind it.
        const low = side * dx > 0 ? 1 - 0.58 * swell : 1;
        wall(strips[k], laid + k * 37, late, 0.95, -back - 0.17, 0.02, side * 0.07,
          0, 0, side * (2.5 + 0.9 * n) * lift, 0, (3.0 + 1.5 * ragged(laid * 1.15, side + 2)) * power * lift * low, 0, pace * 0.075);
      }
      if (rise > 0.55) wall(strips[2], laid + 71, late, 0.8, -back - FIN_LENGTH * rise + 0.12, 0.03, 0,
        pace * 0.05, 0, 0.5 * Math.sin(laid * 2.3), -0.6, 3.9 * power * (0.7 + 0.5 * n), 0.4 * Math.sin(laid * 2.3 + 1), pace * 0.13);
    }
    for (let i = due('sheet', 90 * ds * some); i > 0; i--) {
      const late = R(), s = travel - ds * late, side = R() < 0.5 ? -1 : 1;
      const q = R() ** 0.85; // 0 rolls away at the foot, 1 is the lip
      const n = ragged(s * 1.15, side + 2), finger = ragged(s * 5.3, side + 9);
      const from = lerp(0.12, 0.62, R()) * (0.4 + 0.6 * rise);
      toss(drops, -ds * late - from, 0.04 + 0.1 * q, side * (0.07 + 0.09 * from),
        pace * lerp(0.06, 0.13, q), lerp(0.7, 4.5, q) * (0.62 + 0.5 * n + 0.34 * finger * q) * power,
        side * lerp(3.5, 1.9, q) * (0.8 + 0.4 * n) * (0.6 + 0.4 * power),
        lerp(0.017, 0.006, q) * (0.7 + 0.5 * R()), 0.2 + 0.6 * q * q, 1.2, dt * late);
    }
    // the lip of the sheets blown to spray
    for (let i = due('lip', 130 * ds * some); i > 0; i--) {
      const late = R(), s = travel - ds * late, side = R() < 0.5 ? -1 : 1;
      const n = ragged(s * 1.15, side + 2), finger = ragged(s * 5.3, side + 9);
      toss(spray, -ds * late - 0.5 * R(), 0.12, side * 0.14, pace * 0.12 + S(), (4.4 * (0.62 + 0.5 * n + 0.34 * finger) + S()) * power,
        side * (2 + 0.7 * R()) + 0.6 * S(), 0.004 + 0.009 * R() ** 2, 1, 1.1, dt * late);
    }
    // the two sides meet behind the fin and are thrown up
    for (let i = due('tail', 46 * ds * some * rise); i > 0; i--) {
      const late = R(), q = R();
      const n = ragged((travel - ds * late) * 2.1, 17);
      toss(drops, -ds * late - FIN_LENGTH - 0.1 * R(), 0.06, 0.05 * S(), pace * 0.12, lerp(1.2, 4.4, q) * (0.6 + 0.7 * n) * power,
        S() * lerp(0.9, 0.35, q), lerp(0.019, 0.009, q), 0.35 + 0.5 * q, 1.2, dt * late);
    }
    // what climbed the leading edge runs off the trailing one
    for (let i = due('off', 62 * ds * some * rise); i > 0; i--) {
      const late = R(), t = 0.12 + 0.86 * R();
      finPoint(t, 0.97, S(), point);
      const fine = R() < 0.6;
      toss(fine ? spray : drops, point.x * rise - ds * late, point.y * rise, point.z, pace * 0.3 + S(), 0.9 * R() + 0.3, 0.7 * S(),
        fine ? 0.005 + 0.007 * R() : 0.009 + 0.008 * R(), 0.7, 0.8, dt * late);
    }
    // a little breaks in front of the ball
    for (let i = due('bow', 26 * ds * some); i > 0; i--) {
      const late = R(), side = S();
      toss(spray, 0.14 - ds * late, 0.05, side * 0.13, pace * 0.34 + 1.5 * R(), 0.6 + 1.5 * R(), side * 2.1, 0.004 + 0.007 * R(), 1, 0.6, dt * late);
    }
    puffed += ds;
    while (puffed > 0.55) {
      puffed -= 0.55;
      const side = R() < 0.5 ? -1 : 1;
      puff(-1.3 - R(), 0.35 + 0.4 * R(), side * (0.3 + 0.3 * R()), pace * 0.07, 0.7, side * 1.1, 0.62, 0.055 + 0.03 * swell);
    }
  }

  // Held by the gloves the whole fin leans on the ball. The water behind it
  // has nowhere to go but out along them and up.
  function press(dt, shot) {
    const { field } = pool;
    const load = 0.5 + 0.5 * shot.pressure;
    glove.copy(shot.position);
    const y = Math.max(0.12, glove.y);
    // Sheets burst off the gloves in rings, one after the other.
    fanned -= dt;
    if (fanned <= 0) {
      fanned = 0.075;
      const strip = sheets.begin(), n = 34, from = R() * 9;
      const wide = lerp(3.2, 5.6, R()) * load, back = lerp(0.5, 2.6, R());
      for (let i = 0; i <= n; i++) {
        const a = i / n * TAU, c = Math.cos(a), s = Math.sin(a) < 0 && y < 0.45 ? 0.25 * -Math.sin(a) : Math.sin(a);
        wall(strip, from + Math.abs(i / n - 0.5) * 3.2, 0, 0.55, -0.02, y + s * 0.13, c * 0.13, 0, s * wide + 0.5, c * wide, -back, 0.3, 0, -0.2);
      }
    }
    for (let i = due('jet', 2300 * dt * load); i > 0; i--) {
      // Fans, not a fuzzy ball: a few directions at a time, turning slowly.
      const fan = Math.floor(R() * 7);
      const a = fan / 7 * TAU + 0.55 * Math.sin(beat * 0.9 + fan * 2.4) + 0.24 * S();
      const q = R(), c = Math.cos(a), s = Math.sin(a) * (y < 0.4 && Math.sin(a) < 0 ? -0.6 : 1);
      const v = lerp(2.6, 6.1, q) * (0.7 + 0.5 * load);
      const fine = R() < 0.5;
      toss(fine ? spray : drops, -0.05, y + s * 0.12, c * 0.13, -lerp(0.3, 2.3, R()), s * v + 0.6, c * v,
        fine ? 0.004 + 0.006 * R() : lerp(0.013, 0.005, q), 0.3 + 0.6 * q, 1, dt * R());
    }
    // the bulk of it still comes on and wraps the keeper
    for (let i = due('rush', 1000 * dt); i > 0; i--) {
      const t = R() ** 1.4;
      finPoint(t, 0.1 + 0.5 * R(), S() * 1.5, point);
      toss(drops, point.x, 0.05 + point.y, point.z * 1.4, lerp(6.5, 4, t), 1.2 + 2.4 * R(), 1.4 * S(), lerp(0.016, 0.006, t), 0.25 + 0.4 * R(), 1, dt * R());
    }
    field.heave(wx(-0.3, 0), wz(-0.3, 0), 0.9, 0.75, 0.3, 1 - Math.exp(-dt * 12), dx * 2.4, dz * 2.4, 0.85);
    if (due('haze', 26 * dt)) puff(-0.1, y + 0.3 * R(), 0.3 * S(), -0.6, 1 + R(), 2.4 * S(), 0.8, 0.14);
  }

  // The gloves give way. What was dammed up behind them bursts out round the
  // keeper, and the fin goes on after the ball.
  function breakOut(shot) {
    const y = Math.max(0.16, shot.position.y);
    water.crown(wx(-0.5, 0), 0.03, wz(-0.5, 0), 0.42, 3.0, 3.1, dx * 1.6, dz * 1.6, 0.95);
    water.crown(wx(-0.25, 0), y, wz(-0.25, 0), 0.2, 3.6, 1.9, dx * 1.2, dz * 1.2, 0.7);
    const n = 900;
    for (let i = 0; i < n; i++) {
      // in tongues, not in a ball
      const a = i / n * TAU * 4, q = R(), c = Math.cos(a), s = Math.sin(a);
      const finger = 0.4 + 0.95 * ragged(a / TAU * 11, 53 + (i * 4 / n | 0));
      const up = Math.abs(s) * (s < 0 && y < 0.4 ? 0.5 : 1);
      toss(i % 3 ? drops : spray, -0.12 - 0.3 * q, y + 0.14 * up, c * 0.18, lerp(3.4, -1.6, R()), (1 + 4.2 * up) * finger, c * lerp(2.4, 5.4, q) * finger,
        i % 3 ? lerp(0.017, 0.007, q) : 0.004 + 0.007 * R(), 0.3 + 0.6 * q, 1.2);
    }
    pool.field.push(wx(-0.3, 0), wz(-0.3, 0), 1.3, dx * 3, dz * 3, 0.8, 2.6);
    for (let i = 0; i < 7; i++) puff(-0.3 + 0.4 * S(), 0.3 + 0.6 * R(), S() * 0.4, 1 + 2 * R(), 1.2 + R(), S() * 2.6, 0.75, 0.08, 0.9);
  }

  // The gloves threw it back: it stands up against the keeper and falls.
  function shatter() {
    const { field } = pool;
    burst = 0;
    const rise = own.uRise.value;
    water.crown(wx(-0.45, 0), 0.03, wz(-0.45, 0), 0.45, 3.4, 3.3, 0, 0, 1);
    water.crown(wx(-0.55, 0), 0.05, wz(-0.55, 0), 0.35, 1.9, 5.0, -dx * 0.4, -dz * 0.4, 1.15, 0.04);
    water.crown(wx(-0.6, 0), 0.1, wz(-0.6, 0), 0.22, 0.8, 6.1, -dx * 0.5, -dz * 0.5, 1.25, 0.09);
    const n = Math.round(3200 * (0.3 + 0.7 * rise));
    for (let i = 0; i < n; i++) {
      const t = R() ** 1.25, side = S();
      finPoint(t, 0.04 + 0.92 * R(), side, point);
      const m = ragged(point.x * 3.1 + point.y * 2.3, 23);
      const r = lerp(0.021, 0.01, t) * (0.6 + 0.7 * R());
      const up = 1.6 + 4.2 * m * (0.35 + R());
      toss(drops, point.x * rise, 0.05 + point.y * rise, point.z * 2.2, lerp(5.6, -0.9, R()), up, side * (0.8 + 3 * R()), r, 0.25 + 0.4 * t, 1.6);
    }
    const crown = 520;
    for (let i = 0; i < crown; i++) {
      const a = i / crown * TAU * 5, q = R();
      const c = Math.cos(a), s = Math.sin(a), r = 0.35 + 0.2 * R();
      const finger = 0.5 + 0.85 * ragged(a / TAU * 15, 31 + (i * 5 / crown | 0));
      const out = lerp(3.7, 2.2, q), up = lerp(0.9, 4.9, q) * finger;
      toss(drops, c * r - 0.4, 0.05, s * r, c * out + 0.2, up, s * out, lerp(0.02, 0.009, q), 0.25 + 0.55 * q, 1.5);
      if (i % 2) toss(spray, c * r - 0.4, 0.1, s * r, c * out * 1.35, up * 1.3, s * out * 1.35, 0.005 + 0.009 * R(), 1, 1.2);
    }
    // the swell it ran on arrives as well
    field.pour(wx(-0.5, 0), wz(-0.5, 0), 1.05, 0.2, dx * 2.4, dz * 2.4, 0.95);
    field.push(wx(-0.35, 0), wz(-0.35, 0), 1.5, dx * 0.6, dz * 0.6, 0.85, 3.3);
    for (let i = 0; i < 13; i++) {
      const s = S();
      puff(-0.4 + 0.6 * S(), 0.3 + 0.9 * R(), s * 0.4, 0.8 * S(), 1.2 + 1.4 * R(), s * 2.4, 0.8 + 0.4 * R(), 0.07, 1.1);
    }
  }

  // The net where it is hit: n points out of the goal, l along the net and
  // level, u up it. World space from here on.
  const n = new THREE.Vector3(), l = new THREE.Vector3(), u = new THREE.Vector3(), spot = new THREE.Vector3();
  function throwAt(pool, x, y, z, vn, vl, vu, radius, foam, life) {
    pool.emit(x, y, z, n.x * vn + l.x * vl + u.x * vu, n.y * vn + u.y * vu, n.z * vn + l.z * vl + u.z * vu, radius, foam, life);
  }
  function sheetAt(strip, s, later, life, al, au, an, ol, ou, on, up, carry = 0) {
    sheets.add(strip, s, uniforms.uTime.value + frame + later, life,
      spot.x + l.x * al + u.x * au + n.x * an, Math.max(0.03, spot.y + u.y * au + n.y * an), spot.z + l.z * al + u.z * au + n.z * an,
      l.x * ol + u.x * ou + n.x * on, u.y * ou + n.y * on, l.z * ol + u.z * ou + n.z * on,
      u.x * up, u.y * up, u.z * up, n.x * carry, 0, n.z * carry);
  }

  // A wave running into a net: it spreads over the mesh, climbs it on both
  // sides of the ball, and part of it goes straight on through the holes.
  function crash(shot) {
    burst = 0;
    const { ball } = shot;
    const rise = own.uRise.value;
    spot.copy(net ? net.center : shot.position);
    if (net && Math.abs(net.normal.y) < 0.9) n.copy(net.normal);
    else n.copy(heading);
    const flat = Math.hypot(n.x, n.z);
    l.set(-n.z / flat, 0, n.x / flat);
    u.set(-n.x / flat * n.y, flat, -n.z / flat * n.y);

    // Rings along the mesh. The turf turns their lower half upwards.
    for (const [wide, back, later, life, from] of [[4.5, 0.8, 0, 0.66, 0.12], [2.9, 2.1, 0.03, 0.78, 0.16], [6.1, 0.2, 0.05, 0.46, 0.2]]) {
      const strip = sheets.begin(), start = R() * 9, turn = R() * TAU;
      for (let i = 0; i <= 44; i++) {
        const a = turn + i / 44 * TAU, c = Math.cos(a), s = Math.sin(a), low = s < 0 ? -0.42 : 1;
        sheetAt(strip, start + Math.abs(i / 44 - 0.5) * 4.4, later, life, c * from, s * from, -0.06, c * wide, s * low * wide, -back, 0.7);
      }
    }
    // The wave itself slaps up against it, parted by the ball.
    for (const [high, wide, later, life] of [[5.2, 1.45, 0, 0.92], [6.7, 1.0, 0.06, 1]]) {
      for (const side of [-1, 1]) {
        const strip = sheets.begin(), start = R() * 9;
        for (let i = 0; i <= 13; i++) {
          const q = i / 13, a = side * lerp(0.34, wide, q);
          const up = high * smoothstep(q, -0.12, 0.3) * (1 - 0.66 * q * q);
          sheetAt(strip, start + q * wide, later + 0.05 * q, life, a, -spot.y + 0.03, -0.3 + 0.1 * q, side * (0.5 + 1.5 * q), 0, -1.1 - 0.5 * q, up);
        }
      }
    }
    const count = Math.round(2900 * (0.3 + 0.7 * rise));
    for (let i = 0; i < count; i++) {
      const t = R() ** 1.2, side = S(), q = R();
      finPoint(t, 0.04 + 0.92 * R(), side, point);
      const m = ragged(point.x * 3.1 + point.y * 2.3, 23);
      const r = lerp(0.019, 0.009, t) * (0.6 + 0.7 * R());
      const a = point.x * rise, y = 0.05 + point.y * rise, b = point.z * 1.6;
      if (q < 0.46) toss(drops, a, y, b, lerp(5, 11, R()), 0.5 + 3 * m * (0.4 + t), side * (0.6 + 1.6 * R()), r, 0.25 + 0.45 * t, 1.5);
      else if (q < 0.82) toss(drops, a * 0.6, y, b, lerp(2, 4.6, R()), 2.4 + 4.6 * m * (0.3 + R()), side * (0.8 + 2.6 * R()), r, 0.3 + 0.4 * t, 1.6);
      else toss(drops, a * 0.4, y, b, lerp(-3.4, 0.4, R()), 1.2 + 3 * m, side * (1 + 2.4 * R()), r, 0.4, 1.5);
    }
    // fingers racing outwards over the cords
    for (let i = 0; i < 620; i++) {
      const a = i / 620 * TAU * 5, q = R(), c = Math.cos(a), s = Math.sin(a) * (Math.sin(a) < 0 ? -0.5 : 1);
      const v = lerp(1.8, 6.6, q) * (0.45 + 0.9 * ragged(a / TAU * 17, 61 + (i * 5 / 620 | 0)));
      throwAt(i % 4 ? drops : spray, spot.x + l.x * c * 0.16 - n.x * 0.09, Math.max(0.06, spot.y + s * 0.16), spot.z + l.z * c * 0.16 - n.z * 0.09,
        -lerp(0.3, 2.4, R()), c * v, s * v + 0.6, i % 4 ? lerp(0.015, 0.006, q) : 0.005 + 0.006 * R(), 0.35 + 0.5 * q, 1.3);
    }
    // jets through the mesh, each its own way
    for (let k = 0; k < 22; k++) {
      const a = k * 2.39996, wide = 0.9 * Math.sqrt((k + 0.5) / 22), v = lerp(8.5, 3.6, wide) * (0.7 + 0.5 * R());
      const al = Math.cos(a) * wide * 0.55, au = Math.max(0.06 - spot.y, Math.sin(a) * wide * 0.6);
      for (let i = 0; i < 26; i++) {
        const f = 1 - 0.62 * R();
        throwAt(spray, spot.x + l.x * al + u.x * au + n.x * 0.14, spot.y + u.y * au, spot.z + l.z * al + u.z * au + n.z * 0.14,
          v * f, Math.cos(a) * wide * 2.6 * f + 0.25 * S(), (Math.sin(a) * wide * 2 + 1.5) * f + 0.25 * S(), 0.004 + 0.007 * R() ** 2, 1, 1.1);
      }
    }
    for (let i = 0; i < 16; i++) {
      const side = S(), through = i < 6 ? 1 : -0.35;
      water.puff(spot.x + l.x * side * 0.7 + n.x * 0.2 * through, 0.3 + 0.9 * R(), spot.z + l.z * side * 0.7 + n.z * 0.2 * through,
        n.x * 2.4 * through + l.x * side * 2, 1.1 + 1.5 * R(), n.z * 2.4 * through + l.z * side * 2, 0.75 + 0.4 * R(), 0.075, 1.2);
    }
    // The swell under it fills the goal and runs back out of it.
    const bx = spot.x - n.x * 0.35, bz = spot.z - n.z * 0.35;
    if (!pool.field.holds(bx, bz, 8)) {
      pool.held = false;
      pool = water.poolAt(bx, bz, heading.x, heading.z, true);
      pool.held = true;
      water.level = pool;
    }
    for (let k = -3; k <= 3; k++) {
      const a = 0.42 * k + 0.12 * S(), back = 0.5 * R();
      pool.field.pour(bx + l.x * a - n.x * back, bz + l.z * a - n.z * back, 0.45 + 0.35 * R(), 0.036, l.x * a * 1.5, l.z * a * 1.5, 0.3 + 0.55 * R());
    }
    pool.field.push(bx, bz, 1.4, -n.x * 0.8, -n.z * 0.8, 0.9, 1.7);
    armed = net ? net.spin : 0;
    for (let k = 0; k < 4; k++) arms[k] = sheets.begin();
    for (const k in debt) debt[k] = 0;
    skin.uRadius.value = ball.R;
  }

  // The ball goes on spinning in the cords and wrings its water out, like a
  // wheel in the wet.
  const e = new THREE.Vector3(), along = new THREE.Vector3(), over = new THREE.Vector3(), tangent = new THREE.Vector3();
  function wring(dt) {
    const { ball, axis } = net;
    const force = net.speed / 24 * Math.exp(-1.2 * net.age) * smoothstep(net.age, 0, 0.05) * (1 - smoothstep(net.age, 0.95, 1.2));
    skin.uFling.value = force;
    if (force < 0.02) {
      armed = net.spin;
      return force;
    }
    along.set(axis.z, 0, -axis.x).normalize();
    over.crossVectors(along, axis).normalize();
    if (over.y < 0) over.negate();
    const { x, y, z } = ball.pos;
    // round by a, in the sense the ball turns
    const round = (a) => {
      e.copy(along).applyAxisAngle(axis, a);
      tangent.crossVectors(axis, e);
    };
    // Two hollow cones, one off either side of it, so the ball stays in view
    // between them from the front and inside them from the side.
    const v = 1.2 + 3.2 * force;
    const total = Math.max(1e-4, net.spin - armed);
    for (const from = armed; armed < net.spin; armed += 0.19) {
      const late = dt * (1 - (armed - from) / total);
      for (let k = 0; k < 4; k++) {
        round(armed + (k >> 1) * Math.PI);
        const side = k & 1 ? 1 : -1, lean = side * v * 0.62, off = side * 0.085;
        sheets.add(arms[k], armed * 0.24 + k * 31, uniforms.uTime.value + frame - late, 0.16 + 0.24 * force,
          x + e.x * ball.R + axis.x * off, Math.max(0.05, y + e.y * ball.R + axis.y * off), z + e.z * ball.R + axis.z * off,
          tangent.x * v + e.x * v * 0.5 + axis.x * lean, tangent.y * v + e.y * v * 0.5 + axis.y * lean, tangent.z * v + e.z * v * 0.5 + axis.z * lean,
          0, 0, 0, 0, 0, 0);
      }
    }
    for (let i = due('wheel', 2100 * dt * force); i > 0; i--) {
      // off the ridges of the skin, so it leaves in curls
      const arm = Math.floor(R() * 5), q = R(), fine = R() < 0.42;
      round(net.spin + arm * TAU / 5 + 0.3 * S());
      const w = v * lerp(0.7, 1.5, q), off = 0.11 * (R() < 0.5 ? -1 : 1) * (0.4 + 0.6 * R());
      const px = x + e.x * ball.R * 1.1 + axis.x * off, py = y + e.y * ball.R * 1.1 + axis.y * off, pz = z + e.z * ball.R * 1.1 + axis.z * off;
      (fine ? spray : drops).emit(px, Math.max(0.05, py), pz, tangent.x * w + e.x * w * 0.4 + axis.x * off * 9, tangent.y * w + e.y * w * 0.4 + axis.y * off * 9,
        tangent.z * w + e.z * w * 0.4 + axis.z * off * 9, fine ? 0.004 + 0.005 * R() : lerp(0.012, 0.006, q), 0.3 + 0.5 * q, 0.9);
    }
    return force;
  }

  // The cords stay wet for a while. It gathers on them and runs down.
  function drip(dt, ball) {
    const { goal: f, goalSide: side } = ball;
    if (!side) return;
    // and gathers again where the net meets the turf
    const run = 0.11 * dt * smoothstep(burst, 0.25, 0.6) * (1 - smoothstep(burst, 1.1, 1.9));
    if (run > 0) pool.field.pour(ball.pos.x - n.x * 0.15, ball.pos.z - n.z * 0.15, 0.8, run, 0, 0, 0.12);
    const slope = (f.goalDepthBottom - (f.netDepthTop ?? f.goalDepthTop)) / f.goalHeight;
    for (let i = due('drip', 210 * dt * (1 - smoothstep(burst, 0.5, 2.6))); i > 0; i--) {
      const y = 0.12 + (f.goalHeight - 0.35) * R() ** 1.3;
      const z = clamp(spot.z + 1.25 * S() * (0.4 + 0.6 * R()), -f.goalHalfWidth, f.goalHalfWidth);
      drops.hang(side * (f.halfLength + f.goalDepthBottom - slope * y - 0.02), y, z, 0.005 + 0.006 * R(), 0.25, 0.6 + 0.5 * R());
    }
  }

  // Seconds behind for the skin: it grows, thins out and is gone smoothly.
  function dress(dt, shot, force) {
    const { ball } = shot;
    const held = net ? !!ball.goalEntry?.held : false;
    let want = 0, stretch = 0;
    if (net) {
      if (held) want = burst < 0 ? 1 : 0.42 + 0.58 * Math.min(1, force * 1.3);
      stretch = burst < 0 ? 1 : 0;
    } else if (shot.stage === 'flight') {
      want = shot.resisting ? 0.55 : shot.clash && !shot.clash.through ? 0 : loose ? 1 : 0.72;
      stretch = shot.resisting ? 0.1 : 1;
    }
    const k = 1 - Math.exp(-dt * (want < skin.uCoat.value ? 9 : 16));
    skin.uCoat.value += (want - skin.uCoat.value) * k;
    skin.uTrail.value.lerp(point.copy(heading).multiplyScalar(stretch), 1 - Math.exp(-dt * 20));
    skin.uBall.value.copy(ball.pos);
    skin.uRadius.value = ball.R;
    if (net) skin.uAxis.value.copy(net.axis);
    else skin.uAxis.value.set(heading.z, 0, -heading.x);
    skin.uTurn.value = net ? net.spin : (shot.travel / ball.R) % TAU;
    if (!net || burst < 0) skin.uFling.value = 0;
    coat.visible = skin.uCoat.value > 0.04;
  }

  // Step the water as well: the shot sets its clock. goal: the cords holding
  // the ball (NetImpact), which outlast the shot.
  return function update(shot, realDt, goal = null) {
    if (goal !== net) net = goal && stage !== 'idle' ? goal : null;
    if (!net && (shot.stage === 'idle' || (shot.stage === 'outro' && !shot.flightTime))) {
      if (stage !== 'idle') release();
      return;
    }
    const wind = shot.stage === 'windup';
    if (!net && (stage === 'idle' || (wind && stage !== 'windup'))) begin(shot);
    ({ x: X, z: Z } = net ? shot.ball.pos : shot.position);
    // Heavy water is slow water: it lags behind the picture at the blow and
    // catches up while it falls.
    const heavy = net || burst < 0 ? (clashed && !loose ? 0.62 : 1) : lerp(0.52, 1, smoothstep(burst, 0.25, 1));
    water.rate = wind ? 1 : lerp(0.42, 1, net ? net.rate : shot.rate) * heavy;
    const dt = realDt * water.rate;
    water.centre.x = X;
    water.centre.z = Z;
    frame = dt;
    if (dt <= 0) return;
    beat += dt * 11;
    own.uBeat.value = beat;
    // Free of the gloves the ball takes a new line. The fin swings round
    // after it like a boat, it does not jump onto it.
    const free = net || (shot.clash?.through && !shot.resisting);
    if (free) heading.lerp(point.copy(shot.ball.goalEntry?.vel ?? shot.ball.vel).setY(0).normalize(), 1 - Math.exp(-dt * 24)).normalize();
    else heading.copy(shot.dir);
    ({ x: dx, z: dz } = heading);
    let force = 0;

    if (wind) {
      windUp(dt, shot);
    } else {
      if (stage === 'windup') strike();
      // Fit the whole fin between the ball and the swinging boot.
      const runner = shot.player.pos;
      const gap = (X - runner.x) * dx + (Z - runner.z) * dz;
      const length = clamp(Math.min(shot.travel, gap - 0.6), 0, 6);
      const rise = clamp((length - 0.1) / (FIN_LENGTH - 0.1), 0, 1);
      if (burst < 0) own.uRise.value = Math.max(own.uRise.value * (stage === 'windup' ? 0 : 1), rise);
      if (shot.resisting) {
        clashed = true;
        press(dt, shot);
      } else if (burst < 0) {
        if (free && !loose) {
          loose = true;
          if (shot.clash) breakOut(shot);
        }
        run(dt, shot, own.uRise.value);
        const { goalEntry, impact } = shot.ball;
        if (net ? impact : goalEntry && shot.stage === 'outro') crash(shot);
        else if (!net && (shot.stage === 'outro' || (shot.clash && !shot.clash.through))) shatter();
      }
      if (net && burst >= 0) force = wring(dt);
      if (loose && burst >= 0) drip(dt, shot.ball);
    }
    if (burst >= 0) burst += dt;
    dress(dt, shot, force);
    stage = net ? 'net' : shot.stage;
    own.uSwell.value = shot.swell;
    own.uLoad.value = shot.pressure;
    own.uBurst.value = burst < 0 ? 0 : clamp(burst / 0.26, 0, 1);
    school.visible = wind && shot.charge > 0 && shot.charge < 1;
    fin.visible = !wind && own.uRise.value > 0.02 && own.uBurst.value < 1;
    // It falls forward over the ball as it breaks.
    const lunge = loose ? 0.55 * own.uBurst.value : 0;
    for (const mesh of [fin, school]) {
      mesh.position.set(X + dx * lunge, 0, Z + dz * lunge);
      mesh.rotation.y = -Math.atan2(dz, dx);
    }
    water.busy = fin.visible || school.visible || coat.visible || wind;
  };
}
