import * as THREE from 'three';
import { colorize, merge } from '../world/geom.js';

// A few birds that land on the lawn (1-3 at a time, at a random spot), peck,
// look around, walk (pigeons) or hop (sparrows), and fly off when the player
// comes close or the ball rolls at them. When they are all gone a new group
// flies in somewhere else after a while.
//
// Each bird: a body mesh, a head on a neck pivot (pecking, looking) and two
// wings on shoulder pivots (folded on the ground, flapping in the air).

const SPECIES = {
  pigeon: {
    scale: 1,
    body: '#8e96a5',
    belly: '#b0b6c1',
    wing: '#8b93a2',
    bar: '#3d424b',
    tip: '#4b505b',
    neck: '#5d8b78',
    head: '#7d8594',
    beak: '#3b3b3f',
    cere: '#ecebe4',
    leg: '#cf6f76',
    eye: '#e48a2b',
    walker: true,
    flapHz: 7,
    groundPitch: -0.28,
  },
  // the little brown "burung gereja" (tree sparrow): chestnut cap, black bib
  sparrow: {
    scale: 0.7,
    body: '#9a7550',
    belly: '#dccdb2',
    wing: '#8f6a44',
    bar: '#efe6d4',
    tip: '#5c4029',
    neck: '#e7decd',
    head: '#7a4a2a',
    beak: '#3a332c',
    cere: '#2a2420',
    leg: '#b48c6c',
    eye: '#161616',
    walker: false,
    flapHz: 11,
    groundPitch: -0.42,
  },
};

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const wrap = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
const rand = (a, b) => a + Math.random() * (b - a);

// Folded wing pose (left wing; the right one is its mirror image): the span
// (+x of the wing) points back and a little down along the flank, the leading
// edge (+z) up toward the spine, so the wing hangs from the shoulder over the side.
const FOLD_L = (() => {
  const span = new THREE.Vector3(-0.07, -0.12, -1).normalize();
  const lead = new THREE.Vector3(-0.3, 1, 0);
  lead.addScaledVector(span, -lead.dot(span)).normalize();
  const normal = new THREE.Vector3().crossVectors(lead, span);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(span, normal, lead));
})();
// mirror across the bird's centre plane: (x, -y, -z, w)
const FOLD_R = new THREE.Quaternion(FOLD_L.x, -FOLD_L.y, -FOLD_L.z, FOLD_L.w);
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();

function sphere(r, x, y, z, color, sx = 1, sy = 1, sz = 1, seg = 10) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 3));
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return colorize(g, color);
}

// paint a geometry with a colour that depends on position
function paint(geo, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.set(fn(p.getX(i), p.getY(i), p.getZ(i)));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}

function buildGeometry(sp) {
  // body: tilted ellipsoid, lighter underneath; tail; legs
  const bodyG = new THREE.SphereGeometry(1, 14, 10);
  bodyG.scale(0.072, 0.074, 0.14);
  bodyG.rotateX(-0.12);
  bodyG.translate(0, 0.15, -0.01);
  const body = paint(bodyG, (x, y, z) => (y < 0.135 + z * 0.15 ? sp.belly : z > 0.06 ? sp.neck : sp.body));
  const tail = new THREE.BoxGeometry(0.075, 0.016, 0.13);
  tail.rotateX(0.18);
  tail.translate(0, 0.12, -0.17);
  const tailP = paint(tail, (x, y, z) => (z < -0.2 ? sp.tip : sp.wing));
  const parts = [body, tailP];
  for (const s of [-1, 1]) {
    parts.push(colorize(new THREE.CylinderGeometry(0.007, 0.007, 0.08, 5).translate(s * 0.026, 0.045, 0.0), sp.leg));
    parts.push(colorize(new THREE.BoxGeometry(0.02, 0.008, 0.045).translate(s * 0.026, 0.004, 0.012), sp.leg));
  }
  // head (pivot at the base of the neck)
  const head = [
    sphere(0.046, 0, 0.018, 0.0, sp.neck, 1, 1.15, 1),
    sphere(0.043, 0, 0.068, 0.018, sp.head),
    colorize(new THREE.ConeGeometry(0.009, 0.034, 6).rotateX(Math.PI / 2).translate(0, 0.062, 0.072), sp.beak),
    sphere(0.011, 0, 0.071, 0.057, sp.cere),
    sphere(0.0085, 0.031, 0.077, 0.042, sp.eye),
    sphere(0.0085, -0.031, 0.077, 0.042, sp.eye),
  ];
  if (sp === SPECIES.sparrow) {
    // white cheeks with a dark spot, black bib
    head.push(sphere(0.022, 0.03, 0.058, 0.02, '#f1ece2', 0.6, 1, 1));
    head.push(sphere(0.022, -0.03, 0.058, 0.02, '#f1ece2', 0.6, 1, 1));
    head.push(sphere(0.018, 0, 0.03, 0.042, '#2a2522', 1, 1.1, 0.6));
  }
  // wing (left; the right one is mirrored): flat shape, span along +x
  const s = new THREE.Shape();
  s.moveTo(0, 0.035);
  s.quadraticCurveTo(0.16, 0.05, 0.31, -0.05);
  s.lineTo(0.27, -0.085);
  s.quadraticCurveTo(0.16, -0.13, 0.05, -0.13);
  s.lineTo(0, -0.1);
  s.lineTo(0, 0.035);
  const wg = new THREE.ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: false, curveSegments: 6 });
  wg.rotateX(Math.PI / 2); // shape y -> z: chord along z (leading edge forward), thin along y
  wg.translate(0, 0.004, 0);
  const wing = paint(wg, (x, y, z) => {
    if (x > 0.22) return sp.tip;
    if (sp.walker && z < -0.05 && ((x > 0.05 && x < 0.075) || (x > 0.1 && x < 0.125))) return sp.bar;
    if (!sp.walker && z < -0.06 && x > 0.04 && x < 0.07) return sp.bar;
    return sp.wing;
  });
  const g = {
    body: merge(parts),
    head: merge(head),
    wing,
  };
  const k = sp.scale;
  for (const geo of Object.values(g)) geo.scale(k, k, k);
  return g;
}

function makeBird(sp, geos, material) {
  const k = sp.scale;
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);
  const mesh = (geo, parent) => {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  mesh(geos.body, bodyPivot);
  const neck = new THREE.Group();
  neck.position.set(0, 0.19 * k, 0.085 * k);
  bodyPivot.add(neck);
  mesh(geos.head, neck);
  const wings = [];
  for (const side of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.058 * k, 0.178 * k, 0.045 * k);
    const w = mesh(geos.wing, pivot);
    w.scale.x = side;
    bodyPivot.add(pivot);
    wings.push({ pivot, side, mesh: w });
  }
  root.visible = false;
  return {
    sp,
    root,
    bodyPivot,
    neck,
    wings,
    state: 'gone',
    pos: root.position,
    vel: new THREE.Vector3(),
    heading: 0,
    // ground behaviour
    action: 'idle',
    actionT: 0,
    actionDur: 1,
    actionN: 0,
    next: 1,
    alert: 0,
    look: 0,
    lookGoal: 0,
    peck: 0,
    hop: 0,
    fleeIn: -1,
    // flight
    flapT: Math.random() * 10,
    wingOpen: 0,
    flapAmp: 0,
    flapBias: 0,
    pitch: sp.groundPitch,
    roll: 0,
    flightT: 0,
    escapeYaw: 0,
    path: null,
  };
}

// area: where groups may land (x0, x1, z0, z1)
export function createBirds({ colliders, bounds, ambience, area: landArea = null }) {
  const group = new THREE.Group();
  group.name = 'birds';
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const flock = {};
  for (const [name, sp] of Object.entries(SPECIES)) {
    const geos = buildGeometry(sp);
    flock[name] = [0, 1, 2].map(() => {
      const b = makeBird(sp, geos, material);
      group.add(b.root);
      return b;
    });
  }
  let active = [];
  let respawnIn = 0;
  let started = false;
  const area = landArea || { x0: -30, x1: 30, z0: -17.2, z1: 21.5 };
  const _v = new THREE.Vector3();
  const _ndc = new THREE.Vector3();

  function spotOk(x, z, avoid, minDist) {
    if (x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1) return false;
    if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < minDist) return false;
    for (const c of colliders) {
      // distance to the collider segment
      const abx = c.bx - c.ax;
      const abz = c.bz - c.az;
      const l2 = abx * abx + abz * abz;
      let t = l2 > 0 ? ((x - c.ax) * abx + (z - c.az) * abz) / l2 : 0;
      t = clamp(t, 0, 1);
      if (Math.hypot(x - (c.ax + abx * t), z - (c.az + abz * t)) < c.r + 1.6) return false;
    }
    return true;
  }

  // somewhere on the lawn, away from the player, preferably in view
  function pickSpot(player, camera) {
    let fallback = null;
    camera?.updateMatrixWorld();
    for (let i = 0; i < 40; i++) {
      const x = rand(area.x0 + 1, area.x1 - 1);
      const z = rand(area.z0 + 1, area.z1 - 2);
      if (!spotOk(x, z, player, 9)) continue;
      if (!fallback) fallback = { x, z };
      if (camera) {
        _ndc.set(x, 0.1, z).project(camera);
        if (Math.abs(_ndc.x) > 0.8 || Math.abs(_ndc.y) > 0.8 || _ndc.z > 1) continue;
      }
      return { x, z };
    }
    return fallback || { x: 10, z: -8 };
  }

  function spawn(player, camera, instant) {
    const names = Object.keys(SPECIES);
    const name = Math.random() < 0.55 ? 'pigeon' : names[1];
    const count = 1 + Math.floor(Math.random() * 3);
    const c = pickSpot(player, camera);
    active = [];
    const placed = [];
    const fromYaw = rand(-Math.PI, Math.PI);
    for (let i = 0; i < count; i++) {
      const b = flock[name][i];
      let x = c.x;
      let z = c.z;
      for (let tries = 0; tries < 12; tries++) {
        x = c.x + rand(-1.4, 1.4);
        z = c.z + rand(-1.1, 1.1);
        if (placed.every((p) => Math.hypot(p.x - x, p.z - z) > 0.45)) break;
      }
      placed.push({ x, z });
      b.root.visible = true;
      b.heading = rand(-Math.PI, Math.PI);
      b.alert = 0;
      b.fleeIn = -1;
      b.peck = 0;
      b.hop = 0;
      b.look = b.lookGoal = 0;
      b.action = 'idle';
      b.next = rand(0.3, 1.5);
      if (instant) {
        b.state = 'ground';
        b.pos.set(x, 0, z);
        b.wingOpen = 0;
        b.pitch = b.sp.groundPitch;
      } else {
        // fly in from far away and high up, in a loose line
        const a = fromYaw + rand(-0.25, 0.25);
        const dist = rand(26, 34);
        const start = new THREE.Vector3(x + Math.sin(a) * dist, rand(10, 15), z + Math.cos(a) * dist);
        const end = new THREE.Vector3(x, 0, z);
        const dir = new THREE.Vector3().subVectors(end, start).setY(0).normalize();
        b.path = {
          start,
          c1: start.clone().addScaledVector(dir, dist * 0.4).setY(start.y - 1.5),
          c2: end.clone().addScaledVector(dir, -2.2).setY(1.6),
          end,
          u: -i * 0.06 - rand(0, 0.05),
          len: dist * 1.15,
        };
        b.state = 'arrive';
        b.pos.copy(start);
        b.heading = Math.atan2(dir.x, dir.z);
        b.wingOpen = 1;
        b.flightT = 0;
      }
      active.push(b);
    }
  }

  function startFlee(b, threat) {
    if (b.state !== 'ground') return;
    b.state = 'flee';
    b.flightT = 0;
    const away = Math.atan2(b.pos.x - threat.x, b.pos.z - threat.z);
    b.escapeYaw = away + rand(-0.6, 0.6);
    b.heading = away + rand(-0.3, 0.3);
    const k = b.sp.walker ? 1 : 1.15;
    b.vel.set(Math.sin(b.heading) * 2.2 * k, 3.4, Math.cos(b.heading) * 2.2 * k);
  }

  const bez = (a, b, c, d, t, out) => {
    const u = 1 - t;
    return out
      .copy(a)
      .multiplyScalar(u * u * u)
      .addScaledVector(b, 3 * u * u * t)
      .addScaledVector(c, 3 * u * t * t)
      .addScaledVector(d, t * t * t);
  };
  const _p = new THREE.Vector3();
  const _p2 = new THREE.Vector3();

  function updateGround(b, dt, ctx) {
    const sp = b.sp;
    const k = sp.scale;
    // threats: the player walking up, or the ball rolling in
    const pl = ctx.player;
    const dp = Math.hypot(pl.pos.x - b.pos.x, pl.pos.z - b.pos.z);
    const toBirdX = (b.pos.x - pl.pos.x) / (dp || 1);
    const toBirdZ = (b.pos.z - pl.pos.z) / (dp || 1);
    const approach = pl.vel.x * toBirdX + pl.vel.z * toBirdZ;
    const bl = ctx.ball;
    const db = Math.hypot(bl.pos.x - b.pos.x, bl.pos.z - b.pos.z);
    const ballSpeed = Math.hypot(bl.vel.x, bl.vel.z, bl.vel.y);
    const scared = dp < 2.8 || (dp < 5.5 && approach > 2.4) || (db < 1.8 && ballSpeed > 1.5) || db < 0.7;
    if (scared && b.fleeIn < 0) {
      b.fleeIn = 0;
      for (const o of active) if (o !== b && o.state === 'ground' && o.fleeIn < 0) o.fleeIn = rand(0.06, 0.32);
      ctx.onScare?.(dp < 2.8 || approach > 2.4 ? pl.pos : bl.pos);
    }
    if (b.fleeIn >= 0) {
      b.fleeIn -= dt;
      if (b.fleeIn <= 0) {
        startFlee(b, dp < 6 ? pl.pos : bl.pos);
        return;
      }
    }
    b.alert = damp(b.alert, dp < 7.5 ? 1 : 0, 5, dt);

    // pick something to do
    b.next -= dt;
    if (b.next <= 0 && b.action === 'idle') {
      const r = Math.random();
      if (b.alert > 0.5) {
        b.action = 'look';
        b.actionDur = rand(0.4, 0.9);
      } else if (r < 0.38) {
        b.action = 'peck';
        b.actionN = 1 + Math.floor(Math.random() * 3);
        b.actionDur = b.actionN * 0.32;
      } else if (r < 0.58) {
        b.action = 'look';
        b.lookGoal = rand(-0.9, 0.9);
        b.actionDur = rand(0.5, 1.2);
      } else if (r < 0.85) {
        b.action = sp.walker ? 'walk' : 'hop';
        b.actionN = sp.walker ? 0 : 1 + Math.floor(Math.random() * 3);
        b.actionDur = sp.walker ? rand(0.8, 2.2) : b.actionN * 0.24;
        b.heading += rand(-0.8, 0.8);
      } else {
        b.action = 'turn';
        b.actionDur = 0.35;
        b.turnTo = b.heading + rand(-1.6, 1.6);
      }
      b.actionT = 0;
    }
    let peckGoal = 0;
    let bob = 0;
    if (b.action !== 'idle') {
      b.actionT += dt;
      const t = b.actionT;
      if (b.action === 'peck') {
        const u = (t % 0.32) / 0.32;
        peckGoal = u < 0.45 ? 1 : 0;
      } else if (b.action === 'walk' || b.action === 'hop') {
        const fx = Math.sin(b.heading);
        const fz = Math.cos(b.heading);
        let step = 0;
        if (b.action === 'walk') {
          step = 0.42 * k * dt;
          bob = Math.sin(t * Math.PI * 2 * 2.6);
        } else {
          const u = (t % 0.24) / 0.24;
          b.hop = u < 0.75 ? Math.sin((u / 0.75) * Math.PI) * 0.05 : 0;
          step = u < 0.75 ? (0.16 * k * dt) / (0.24 * 0.75) : 0;
        }
        const nx = b.pos.x + fx * step;
        const nz = b.pos.z + fz * step;
        if (spotOk(nx, nz, null, 0)) {
          b.pos.x = nx;
          b.pos.z = nz;
        } else {
          b.heading += Math.PI * 0.7;
        }
      } else if (b.action === 'turn') {
        b.heading = damp(b.heading, b.turnTo, 9, dt);
        if (!sp.walker) b.hop = Math.sin(Math.min(t / 0.2, 1) * Math.PI) * 0.03;
      }
      if (t >= b.actionDur) {
        b.action = 'idle';
        b.hop = 0;
        b.next = rand(0.4, 2.2);
        if (Math.random() < 0.5) b.lookGoal = 0;
      }
    }
    // alert: head up, turned toward the player
    if (b.alert > 0.3) {
      const a = Math.atan2(pl.pos.x - b.pos.x, pl.pos.z - b.pos.z);
      b.lookGoal = clamp(wrap(a - b.heading), -1.2, 1.2) * b.alert;
      peckGoal = 0;
    }
    b.peck = damp(b.peck, peckGoal, 22, dt);
    b.look = damp(b.look, b.lookGoal, 8, dt);
    b.wingOpen = damp(b.wingOpen, 0, 8, dt);
    b.pitch = damp(b.pitch, sp.groundPitch + b.peck * 0.25 - b.alert * 0.08, 10, dt);
    b.roll = damp(b.roll, bob * 0.05, 10, dt);
    b.pos.y = damp(b.pos.y, b.hop, 30, dt);
    b.flapAmp = damp(b.flapAmp, 0, 8, dt);
    b.flapBias = 0;
    b.root.rotation.set(0, b.heading, 0);
    b.neck.rotation.set(b.peck * 1.15 - b.alert * 0.25, b.look, 0);
    b.neck.position.z = 0.085 * k + bob * 0.012 * k;
  }

  function updateFlight(b, dt, ctx) {
    const sp = b.sp;
    b.flightT += dt;
    if (b.state === 'arrive') {
      const p = b.path;
      const u0 = p.u;
      // slow down for the landing: from cruise speed to a flare
      const speed = lerp(8.5, 1.6, THREE.MathUtils.smoothstep(Math.max(u0, 0), 0.72, 1));
      p.u = Math.min(1, u0 + (speed * dt) / p.len);
      if (p.u < 0) {
        b.root.visible = false;
        return;
      }
      b.root.visible = true;
      bez(p.start, p.c1, p.c2, p.end, p.u, _p);
      b.vel.subVectors(_p, b.pos).divideScalar(Math.max(dt, 1e-4));
      b.pos.copy(_p);
      const u = p.u;
      // flap, glide, then flare with big quick beats
      b.flapAmp = damp(b.flapAmp, u < 0.55 ? 0.8 : u < 0.82 ? 0.12 : 1.0, 6, dt);
      b.flapBias = u > 0.82 ? 0.35 : u > 0.55 ? 0.12 : 0;
      b.flapRate = u > 0.82 ? 1.5 : 1;
      if (u >= 1) {
        b.state = 'ground';
        b.pos.y = 0;
        b.vel.set(0, 0, 0);
        b.next = rand(0.3, 1.0);
        b.action = 'idle';
      }
    } else {
      // flee: up and away, accelerating, curving to an escape heading
      const v = b.vel;
      const hs = Math.hypot(v.x, v.z);
      const cruise = sp.walker ? 9 : 8;
      const yawNow = Math.atan2(v.x, v.z);
      const yaw = yawNow + clamp(wrap(b.escapeYaw - yawNow), -1.2 * dt, 1.2 * dt);
      const hsNew = Math.min(cruise, hs + 6 * dt);
      v.x = Math.sin(yaw) * hsNew;
      v.z = Math.cos(yaw) * hsNew;
      const climb = b.pos.y < 14 ? lerp(4, 1.2, clamp(b.flightT / 2.5, 0, 1)) : 0.3;
      v.y = damp(v.y, climb, 3, dt);
      b.pos.addScaledVector(v, dt);
      const early = b.flightT < 0.9;
      b.flapAmp = damp(b.flapAmp, early ? 1.0 : (Math.sin(b.flightT * 1.7) > 0.6 ? 0.12 : 0.78), 8, dt);
      b.flapBias = early ? 0.12 : 0.05;
      b.flapRate = early ? 1.35 : 1;
      const far = Math.hypot(b.pos.x - ctx.focus.x, b.pos.z - ctx.focus.z) > 55;
      if (far || b.pos.y > 32 || b.flightT > 9) {
        b.state = 'gone';
        b.root.visible = false;
        return;
      }
    }
    const v = b.vel;
    const hs = Math.hypot(v.x, v.z);
    if (hs > 0.3) {
      const yaw = Math.atan2(v.x, v.z);
      const turn = wrap(yaw - b.heading);
      b.heading = yaw;
      b.roll = damp(b.roll, clamp(-turn / Math.max(dt, 1e-3) * 0.08, -0.6, 0.6), 6, dt);
    }
    b.pitch = damp(b.pitch, clamp(-Math.atan2(v.y, Math.max(hs, 0.5)) * 0.8, -0.9, 0.5), 8, dt);
    b.wingOpen = damp(b.wingOpen, 1, 12, dt);
    b.peck = damp(b.peck, 0, 10, dt);
    b.look = damp(b.look, 0, 8, dt);
    b.root.rotation.set(0, b.heading, 0, 'YXZ');
    b.neck.rotation.set(-0.25, 0, 0);
  }

  function pose(b, dt) {
    const k = b.sp.scale;
    b.flapT += dt * b.sp.flapHz * (b.flapRate || 1) * Math.PI * 2;
    const flap = Math.sin(b.flapT) * b.flapAmp + b.flapBias;
    b.bodyPivot.rotation.set(b.pitch, 0, b.roll, 'YXZ');
    b.bodyPivot.position.y = 0;
    const o = b.wingOpen;
    for (const w of b.wings) {
      // open: out to the side, beating (sweeping back a little on the upstroke)
      const sweep = 0.12 - Math.cos(b.flapT) * 0.12 * b.flapAmp;
      _e.set(0, w.side * sweep, w.side * flap, 'YZX');
      _q.setFromEuler(_e);
      // folded: laid back along the flank (blend through the shortest turn)
      w.pivot.quaternion.slerpQuaternions(w.side > 0 ? FOLD_L : FOLD_R, _q, o);
      w.pivot.position.set(w.side * lerp(0.05, 0.058, o) * k, lerp(0.2, 0.178, o) * k, lerp(0.05, 0.045, o) * k);
      // folded wings are narrower and shorter (feathers overlap)
      w.mesh.scale.set(w.side * lerp(0.82, 1, o), 1, lerp(0.55, 1, o));
    }
  }

  return {
    group,
    material,
    get active() {
      return active.filter((b) => b.state !== 'gone');
    },
    // ctx: { player: {pos, vel}, ball: {pos, vel}, camera, focus, onScare }
    update(dt, ctx) {
      if (!active.length || active.every((b) => b.state === 'gone')) {
        if (respawnIn <= 0) respawnIn = active.length ? rand(6, 14) : 0.01;
        respawnIn -= dt;
        if (respawnIn <= 0) {
          spawn(ctx.player.pos, ctx.camera, !started);
          started = true;
        }
        return;
      }
      let fled = 0;
      for (const b of active) {
        if (b.state === 'gone') continue;
        const was = b.state;
        if (b.state === 'ground') updateGround(b, dt, ctx);
        if (b.state === 'arrive' || b.state === 'flee') updateFlight(b, dt, ctx);
        if (was === 'ground' && b.state === 'flee') fled++;
        if (b.root.visible) pose(b, dt);
      }
      if (fled && ambience) ambience.flutter(fled);
    },
    // grass under the birds on the ground gets pressed a little
    stamps(out) {
      for (const b of active) {
        if (b.state !== 'ground') continue;
        out.push({ x: b.pos.x, z: b.pos.z, radius: 0.14 * b.sp.scale + 0.04, strength: 0.5, dx: 0, dz: 0, outward: 1 });
      }
      return out;
    },
    // force the next group now (tests / debugging)
    spawnNow(player, camera, instant = true) {
      for (const b of active) {
        b.state = 'gone';
        b.root.visible = false;
      }
      spawn(player, camera, instant);
    },
  };
}
