import * as THREE from 'three';

// Animation for the skinned footballer.
//
// Locomotion is motion capture (CC0 Quaternius clips): idle, walk, jog and
// sprint play together, blended by speed and locked to one gait phase, so the
// legs of every clip are in step and the cadence follows the speed like a real
// runner's. On top of that:
//  - feet lock to the ground while the clip has them down (two-bone IK), so
//    they don't skate; standing and turning, a foot that has been twisted too
//    far takes a small step;
//  - the body leans into acceleration and banks into turns;
//  - the head turns to the ball;
//  - the kick is keyed on the real skeleton: the hip, knee and ankle angles of
//    an instep drive (back-swing with the heel up, the thigh leading, the knee
//    whipping straight into the ball, follow-through), the hips and shoulders
//    counter-rotating, arms out for balance, the support foot planted. A
//    little IK steers the foot onto the ball.

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const fract = (x) => x - Math.floor(x);
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const wrap = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
function interp(x, xs, ys) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  }
  return ys[ys.length - 1];
}
// Catmull-Rom through [time, value] keys (clamped at the ends)
function curve(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 1;
  while (keys[i][0] < t) i++;
  const k0 = keys[Math.max(i - 2, 0)];
  const k1 = keys[i - 1];
  const k2 = keys[i];
  const k3 = keys[Math.min(i + 1, n - 1)];
  const h = k2[0] - k1[0];
  const s = (t - k1[0]) / h;
  // tangents scaled to this segment (non-uniform key spacing)
  const m1 = k2[0] - k0[0] > 0 ? ((k2[1] - k0[1]) / (k2[0] - k0[0])) * h : 0;
  const m2 = k3[0] - k1[0] > 0 ? ((k3[1] - k1[1]) / (k3[0] - k1[0])) * h : 0;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * k1[1] + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * k2[1] + (s3 - s2) * m2;
}

// ---- gait ----------------------------------------------------------------------
// steps per second for a speed (m/s)
const CAD_V = [0, 0.6, 1.0, 1.4, 2.0, 3.0, 4.0, 5.2, 6.4, 8.0];
const CAD_F = [1.5, 1.6, 1.8, 2.0, 2.2, 2.5, 2.75, 3.1, 3.5, 3.9];
// the walk clip's stance foot sweeps back at 0.64 m/s at its own 1.5 steps/s
const WALK_SWEEP = 0.64;
const WALK_CAD = 1.5;
// where the left foot strikes in each clip (fraction of the clip)
const STRIKE = { walk: 0.083, jog: 0.05, sprint: 0.067 };
const CLIPS = { idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop' };

// ---- kick (seconds) ------------------------------------------------------------
const KICK_END = 0.64;
const KICK_HIT = 0.26; // foot meets the ball
const KICK_LAND = 0.56; // kicking foot back on the ground
const TOE_OFF = 0.34; // weight leaves the support leg
// joint angles, radians. hip: + thigh forward; knee: + bent; ankle: + toe
// pointed; abd: + leg out to the side; rot: + toe turned out
const K = {
  // benchmarked on instep kicks: ~30 deg of hip extension at the top of the
  // backswing, the thigh 10-20 deg forward and the knee still ~40 deg bent
  // (and straightening fast) at impact, the support foot beside the ball
  hip: [[0, 0], [0.08, -0.28], [0.17, -0.68], [0.26, 0.52], [0.4, 1.34], [0.56, 0.38], [0.78, 0.1]],
  knee: [[0, 0.3], [0.08, 0.85], [0.17, 1.34], [0.215, 1.32], [0.26, 0.56], [0.31, 0.18], [0.4, 0.2], [0.56, 0.24], [0.78, 0.15]],
  ankle: [[0, 0.1], [0.12, 0.5], [0.26, 0.36], [0.4, 0.27], [0.56, 0.05], [0.78, 0]],
  abd: [[0, 0], [0.18, 0.12], [0.26, -0.02], [0.4, -0.2], [0.56, -0.03], [0.78, 0]],
  rot: [[0, 0], [0.18, 0.05], [0.26, 0.28], [0.4, 0.12], [0.78, 0]],
  pelvis: [[0, 0], [0.18, -0.38], [0.26, 0.12], [0.4, 0.42], [0.56, 0.15], [0.78, 0]],
  chest: [[0, 0], [0.18, 0.3], [0.26, -0.05], [0.4, -0.3], [0.56, -0.12], [0.78, 0]],
  lean: [[0, 0], [0.17, 0.325], [0.26, 0.24], [0.4, 0.09], [0.56, 0.05], [0.78, 0]],
  bank: [[0, 0], [0.18, -0.07], [0.26, -0.13], [0.4, -0.09], [0.56, -0.03], [0.78, 0]],
  drop: [[0, 0], [0.14, 0.078], [0.18, 0.082], [0.26, 0.045], [0.4, 0.02], [0.56, 0.015], [0.78, 0]],
};
// Arm directions in the turned chest frame (left, up, forward), keyed for
// a right-footed drive. Mirror both shoulders for the other leg. Spread
// across the stride, then fold the leading forearm as the hips uncoil.
const ARM = {
  opp: {
    up: [
      [0, 0.28, -0.95, 0.12], [0.105, 0.65, -0.15, 0.7], [0.18, 0.61, 0.11, 0.79],
      [0.26, 0.78, -0.25, 0.54], [0.36, 0.59, -0.64, 0.49], [0.44, 0.46, -0.74, 0.47],
      [0.56, 0.29, -0.92, 0.27], [0.64, 0.18, -0.98, 0.08],
    ],
    fore: [
      [0, 0.1, -0.65, 0.75], [0.105, 0.08, 0.19, 1], [0.18, 0.18, 0.5, 0.89],
      [0.26, 0.07, 0.13, 0.99], [0.36, -0.68, 0.22, 0.7], [0.44, -0.74, 0.29, 0.61],
      [0.56, -0.24, -0.24, 0.93], [0.64, 0.1, -0.87, 0.48],
    ],
  },
  same: {
    up: [
      [0, -0.22, -0.97, -0.06], [0.105, -0.49, -0.66, -0.6], [0.18, -0.45, -0.59, -0.71],
      [0.26, -0.46, -0.43, -0.79], [0.36, -0.36, -0.15, -0.92], [0.44, -0.39, -0.24, -0.89],
      [0.56, -0.4, -0.8, -0.44], [0.64, -0.19, -0.97, -0.11],
    ],
    fore: [
      [0, -0.14, -0.88, 0.45], [0.105, -0.3, -0.84, -0.45], [0.18, -0.23, -0.79, -0.56],
      [0.26, -0.22, -0.67, -0.71], [0.36, -0.15, -0.45, -0.88], [0.44, -0.17, -0.56, -0.81],
      [0.56, -0.24, -0.97, 0.03], [0.64, -0.08, -0.86, 0.49],
    ],
  },
};
// per-component key lists, for curve()
for (const arm of Object.values(ARM)) for (const k of ['up', 'fore']) arm[k] = [1, 2, 3].map((i) => arm[k].map((e) => [e[0], e[i]]));

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export function createRig({ root, model, clips }) {
  const bone = (n) => {
    const b = model.getObjectByName(n);
    if (!b) throw new Error('missing bone ' + n);
    return b;
  };
  const hips = bone('DEF-hips');
  const spine = [bone('DEF-spine001'), bone('DEF-spine002'), bone('DEF-spine003')];
  const neck = bone('DEF-neck');
  const head = bone('DEF-head');
  const arms = [1, -1].map((side) => {
    const s = side > 0 ? 'L' : 'R';
    return { side, upper: bone(`DEF-upper_arm${s}`), fore: bone(`DEF-forearm${s}`), hand: bone(`DEF-hand${s}`) };
  });

  // ---- rest measurements (the model is still in its bind pose here) ------------
  root.updateMatrixWorld(true);
  const _m = new THREE.Quaternion();
  model.getWorldQuaternion(_m);
  const invModel0 = _m.clone().invert();
  const restQ = (b) => b.getWorldQuaternion(new THREE.Quaternion()).premultiply(invModel0);
  const headBindInverse = restQ(head).invert();
  const restP = (b) => b.getWorldPosition(new THREE.Vector3());
  const legs = [1, -1].map((side) => {
    const s = side > 0 ? 'L' : 'R';
    const L = { side, thigh: bone(`DEF-thigh${s}`), shin: bone(`DEF-shin${s}`), foot: bone(`DEF-foot${s}`), toe: bone(`DEF-toe${s}`) };
    const pT = restP(L.thigh);
    const pS = restP(L.shin);
    const pF = restP(L.foot);
    const pToe = restP(L.toe);
    L.la = pT.distanceTo(pS);
    L.lb = pS.distanceTo(pF);
    L.vT = pS.clone().sub(pT); // thigh vector at rest (model frame)
    L.vS = pF.clone().sub(pS);
    L.ankleRest = pF.y;
    L.toeRest = pToe.y;
    L.qT0 = restQ(L.thigh);
    L.qS0 = restQ(L.shin);
    L.qF0 = restQ(L.foot);
    L.qF0i = L.qF0.clone().invert();
    // foot state
    L.contact = false;
    L.corr = new THREE.Vector3(); // world xz offset that keeps a locked foot in place
    L.a = new THREE.Vector3(); // ankle and toe where the clip puts them
    L.t = new THREE.Vector3();
    L.pa = new THREE.Vector3(); // ... last frame
    L.pt = new THREE.Vector3();
    L.hasRef = false;
    L.yawLock = 0; // body yaw when the foot was locked
    L.yawCorr = 0;
    L.step = -1; // >= 0: a small re-step in progress (0..1)
    L.stepFrom = new THREE.Vector3();
    L.stepYaw = 0;
    L.since = 0; // time since the foot left the ground
    L.target = new THREE.Vector3();
    L.footQ = new THREE.Quaternion();
    L.api = { pos: new THREE.Vector3(), yaw: 0, planted: true, t: 0, side };
    L.touch = null; // a dribble touch in progress
    return L;
  });
  const [legL, legR] = legs;

  // ---- clips: rotations (+ the hips' height and sway) only ----------------------
  const mixer = new THREE.AnimationMixer(model);
  const act = {};
  for (const [key, name] of Object.entries(CLIPS)) {
    const src = clips.find((c) => c.name === name);
    if (!src) throw new Error('missing clip ' + name);
    const clip = src.clone();
    clip.tracks = clip.tracks.filter((t) => {
      if (t.name.startsWith('root.')) return false;
      if (t.name.endsWith('.scale')) return false;
      if (t.name.endsWith('.position')) return t.name === 'DEF-hips.position';
      return true;
    });
    const a = mixer.clipAction(clip);
    a.play();
    a.setEffectiveWeight(key === 'idle' ? 1 : 0);
    if (key !== 'idle') a.timeScale = 0; // driven by the gait phase
    act[key] = a;
  }

  // The mixer only writes a bone whose value changed since the last frame, so
  // the bones edited below are put back to their clip pose before it runs.
  const edited = [hips, ...spine, neck, head, ...arms.flatMap((A) => [A.upper, A.fore]), ...legs.flatMap((L) => [L.thigh, L.shin, L.foot])];
  const clean = edited.map((b) => ({ b, q: b.quaternion.clone(), p: b.position.clone() }));
  const restoreClean = () => {
    for (const c of clean) {
      c.b.quaternion.copy(c.q);
      c.b.position.copy(c.p);
    }
  };
  const saveClean = () => {
    for (const c of clean) {
      c.q.copy(c.b.quaternion);
      c.p.copy(c.b.position);
    }
  };

  // mean hip height of each clip (world, model scale)
  const HIP_MEAN = {};
  for (const [key, a] of Object.entries(act)) {
    const tr = a.getClip().tracks.find((t) => t.name === 'DEF-hips.position');
    const ip = tr.createInterpolant();
    const D = a.getClip().duration;
    let sum = 0;
    for (let i = 0; i < 64; i++) sum += ip.evaluate((i / 64) * D)[2];
    // the root bone turns the hips' local z up
    HIP_MEAN[key] = (sum / 64) * model.scale.y;
  }

  // ---- helpers -----------------------------------------------------------------
  const _qa = new THREE.Quaternion();
  const _qb = new THREE.Quaternion();
  const _qm = new THREE.Quaternion(); // body (model) frame this frame
  const _qP = new THREE.Quaternion(); // pelvis frame during a kick
  const _qF = new THREE.Quaternion();
  const newPose = () => ({ G: new THREE.Quaternion(), T: new THREE.Quaternion(), S: new THREE.Quaternion(), F: new THREE.Quaternion() });
  const poseNow = newPose();
  const poseHit = newPose();
  const _qmi = new THREE.Quaternion();
  const _va = new THREE.Vector3();
  const _vb = new THREE.Vector3();
  const _vc = new THREE.Vector3();
  const _vd = new THREE.Vector3();
  const _vt = new THREE.Vector3();
  const _n = new THREE.Vector3();
  const F = new THREE.Vector3();
  const Lt = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  // (own scratch: callers pass the shared ones in)
  const _qs1 = new THREE.Quaternion();
  const _qs2 = new THREE.Quaternion();
  function setWorldQ(b, q) {
    b.parent.getWorldQuaternion(_qs1);
    b.quaternion.copy(_qs1.invert().multiply(q));
    b.updateMatrixWorld(true);
  }
  function rotWorld(b, q) {
    b.getWorldQuaternion(_qs2);
    _qs2.premultiply(q);
    setWorldQ(b, _qs2);
  }
  // a rotation about a body-frame axis, as a world rotation
  function bodyRot(axis, angle, out) {
    out.setFromAxisAngle(axis, angle);
    return out.premultiply(_qm).multiply(_qmi);
  }
  function rotBody(b, axis, angle) {
    if (Math.abs(angle) < 1e-5) return;
    rotWorld(b, bodyRot(axis, angle, _qb));
  }

  // swing a bone so the vector from it to its child points along dir (world),
  // by weight w
  const _qc = new THREE.Quaternion();
  const _qc0 = new THREE.Quaternion();
  const _qw = new THREE.Quaternion();
  const _ad = new THREE.Vector3();
  const _ae = new THREE.Vector3();
  function swingTo(b, child, dir, w) {
    b.getWorldPosition(_ad);
    child.getWorldPosition(_ae).sub(_ad).normalize();
    _qw.setFromUnitVectors(_ae, dir);
    _qa.identity().slerp(_qw, w);
    rotWorld(b, _qa);
  }
  function keyDir(keys, t, out) {
    out.set(curve(keys[0], t), curve(keys[1], t), curve(keys[2], t));
    return out.normalize();
  }
  function armTo(A, keys, t, w, frame) {
    keyDir(keys.up, t, _vt).x *= kick.mirror;
    swingTo(A.upper, A.fore, _vt.applyQuaternion(frame), w);
    keyDir(keys.fore, t, _vt).x *= kick.mirror;
    swingTo(A.fore, A.hand, _vt.applyQuaternion(frame), w);
  }

  // two-bone IK in world space: bend the knee to the right length, swing the
  // thigh so the ankle lands on the target; the knee keeps its plane
  function solveLeg(L, target) {
    const A = L.thigh.getWorldPosition(_va);
    const B = L.shin.getWorldPosition(_vb);
    const C = L.foot.getWorldPosition(_vc);
    const la = L.la;
    const lb = L.lb;
    _vt.subVectors(target, A);
    let d = _vt.length();
    d = clamp(d, Math.abs(la - lb) + 0.02, (la + lb) * 0.9995);
    const BA = _vd.subVectors(A, B);
    const BC = _n.subVectors(C, B);
    const cur = BA.angleTo(BC);
    const want = Math.acos(clamp((la * la + lb * lb - d * d) / (2 * la * lb), -1, 1));
    const axis = BA.cross(BC);
    // nearly straight: bend the way a knee bends (forward of the body)
    F.set(0, 0, 1).applyQuaternion(_qm);
    Lt.crossVectors(F, UP).multiplyScalar(1e-3 * la * lb);
    axis.add(Lt);
    if (axis.lengthSq() > 1e-12 && Math.abs(want - cur) > 1e-5) {
      axis.normalize();
      _qa.setFromAxisAngle(axis, want - cur);
      rotWorld(L.shin, _qa);
    }
    L.foot.getWorldPosition(_vc);
    _vd.subVectors(_vc, A).normalize();
    _n.subVectors(target, A).normalize();
    _qb.setFromUnitVectors(_vd, _n);
    rotWorld(L.thigh, _qb);
  }

  // ---- state -------------------------------------------------------------------
  let phase = 0;
  let moveW = 0;
  let startPending = true;
  let leanF = 0;
  let bank = 0;
  let lookYaw = 0;
  let lookPitch = 0;
  let lookW = 0;
  let carry = 0;
  let glance = 0;
  let drop = 0;
  let kick = null;
  let kickBase = 0; // the base pose holds still around a kick
  const gaitInfo = { phase: 0, cad: 1.5 };
  const api = { onFootDown: null };

  function resetFeet() {
    for (const L of legs) {
      L.contact = false;
      L.corr.set(0, 0, 0);
      L.hasRef = false;
      L.step = -1;
      L.yawCorr = 0;
      L.since = 0;
      L.touch = null;
    }
  }

  function snapFeet() {
    resetFeet();
    kick = null;
    kickBase = 0;
    startPending = true;
    moveW = 0;
    leanF = 0;
    bank = 0;
    lookW = lookPitch = lookYaw = carry = glance = 0;
    drop = 0;
    update(0, { speed: 0, vel: null, yawRate: 0, accelFwd: 0, accelSide: 0, look: null });
  }

  // ball: { pos, predict(t, out) } (or null)
  function startKick(onContact, ball, { left = false, speed = 0, power = 1 } = {}) {
    if (kick && kick.t < KICK_LAND) return false;
    const support = left ? legR : legL;
    kick = {
      t: 0, onContact, fired: false, ball, power, mirror: support.side,
      leg: left ? legL : legR, support, plantTime: lerp(0.105, 0.179, smooth(0, 6, speed)),
      aim: new THREE.Vector3(), aimSet: false, plant: new THREE.Vector3(),
      plantFrom: support.target.clone(), plantStep: null, planted: false,
    };
    for (const L of legs) {
      L.touch = null;
      L.step = -1;
    }
    return true;
  }

  // where the support foot goes: beside the ball where it will be at the
  // strike, a little behind it (or a small step on the spot without a ball)
  const _bp = new THREE.Vector3();
  function plantSpot(out, ku) {
    F.set(0, 0, 1).applyQuaternion(_qm);
    F.y = 0;
    F.normalize();
    Lt.set(F.z, 0, -F.x).multiplyScalar(kick.mirror);
    if (kick.ball) {
      kick.ball.predict(Math.max(0, KICK_HIT - ku), _bp);
      const dx = _bp.x - root.position.x;
      const dz = _bp.z - root.position.z;
      const al = dx * F.x + dz * F.z;
      const sd = dx * Lt.x + dz * Lt.z;
      if (al > 0 && al < 2.4 && Math.abs(sd) < 0.9) {
        // The support foot cannot stretch a metre beyond the body.
        const step = Math.min(al - 0.13, 0.44);
        const side = clamp(sd + 0.24, 0.075, 0.32);
        return out.set(root.position.x + F.x * step + Lt.x * side, 0, root.position.z + F.z * step + Lt.z * side);
      }
    }
    return out.set(root.position.x + F.x * 0.1 + Lt.x * 0.1, 0, root.position.z + F.z * 0.1 + Lt.z * 0.1);
  }

  // a dribble touch: the swinging foot reaches the point c (live, world; the
  // caller keeps it on the ball) in `at` seconds, then onTouch fires
  function touch(i, c, at, onTouch) {
    const L = legs[i];
    if (kick || L.contact) return false;
    L.touch = { t: 0, at, c, cb: onTouch, fired: false };
    return true;
  }

  // ---- per frame -----------------------------------------------------------------
  function update(dt, st) {
    const v = st.speed;
    const yaw = root.rotation.y;

    // ---- 1. base pose: clips blended by speed, in one gait phase ----------------
    // Always sample the actual strike pose, even on a long frame.
    if (kick) kick.t = kick.fired
      ? kick.t + dt * (st.action?.recoveryRate ?? 1)
      : Math.min(KICK_HIT, kick.t + dt);
    const ku = kick ? kick.t : 0;
    kickBase = smooth(0, 0.18, ku) * (1 - smooth(0.32, KICK_LAND, ku));
    const still = Math.max(1 - smooth(0.06, 0.65, v), kickBase);
    moveW = 1 - still;
    if (moveW < 0.02) startPending = true;
    else if (startPending) {
      // the trailing foot takes the first step
      F.set(Math.sin(yaw), 0, Math.cos(yaw));
      const ahead = (L) => (L.api.pos.x - root.position.x) * F.x + (L.api.pos.z - root.position.z) * F.z;
      phase = ahead(legL) >= ahead(legR) ? 0.02 : 0.52;
      startPending = false;
    }
    const cad = interp(v, CAD_V, CAD_F);
    // Rejoin the running cycle on the foot that just followed through.
    if (kick && ku >= 0.28 && ku <= KICK_LAND) {
      phase = fract((kick.leg === legL ? 0 : 0.5) - (KICK_LAND - ku) * cad / 2);
    } else phase = fract(phase + (dt * cad) / 2);
    gaitInfo.phase = phase;
    gaitInfo.cad = cad;
    const run = smooth(1.5, 2.4, v);
    const spr = smooth(4.4, 6.0, v);
    const w = {
      idle: still,
      walk: moveW * (1 - run),
      jog: moveW * run * (1 - spr),
      sprint: moveW * run * spr,
    };
    for (const k of ['walk', 'jog', 'sprint']) {
      const a = act[k];
      a.setEffectiveWeight(w[k]);
      a.time = fract(phase + STRIKE[k]) * a.getClip().duration;
    }
    act.idle.setEffectiveWeight(w.idle);
    restoreClean();
    mixer.update(dt);
    saveClean();

    // ---- 2. whole body: lean into acceleration, bank into turns ----------------
    // Let a scripted preparation delay the visible backswing. Planting,
    // ball prediction and the contact callback still use the kick clock.
    const swing = kick && ku < KICK_HIT ? st.action?.backswing ?? 1 : 1;
    const kw = smooth(0, 0.14, ku) * (1 - smooth(0.38, KICK_END, ku)) * swing;
    leanF = damp(leanF, clamp((st.accelFwd ?? 0) * 0.018, -0.1, 0.12) * (1 - kickBase), 6, dt);
    bank = damp(bank, clamp(Math.atan((st.accelSide ?? 0) / 9.8) * 0.6, -0.32, 0.32), 6, dt);
    model.rotation.set(leanF, 0, bank + (kick ? curve(K.bank, ku) * kw * kick.mirror : 0));
    root.updateMatrixWorld(true);
    model.getWorldQuaternion(_qm);
    _qmi.copy(_qm).invert();

    // The running clips already pitch the torso forward (especially sprint).
    // Lift the chest from the lower spine, leaving the hips and stride alone.
    carry = damp(carry, st.carrying ? 1 : 0, 8, dt);
    glance = damp(glance, st.touching ? 1 : 0, 13, dt);
    const upright = (0.065 + 0.16 * carry) * w.jog + (0.16 + 0.27 * carry) * w.sprint;
    rotBody(spine[0], X, -upright * 0.75);
    rotBody(spine[1], X, -upright * 0.25);

    // ---- 3. kick: hips, chest, arms, the kicking leg -----------------------------
    if (kick) {
      spine[2].getWorldQuaternion(_qc0);
      const twist = kw * kick.mirror * lerp(0.64, 1, kick.power);
      rotBody(hips, Y, curve(K.pelvis, ku) * twist);
      const chest = curve(K.chest, ku) * twist;
      const lean = curve(K.lean, ku) * kw;
      for (const s of spine) {
        rotBody(s, Y, chest / 3);
        rotBody(s, X, lean / 3);
      }
      // the arms balance the swing: keyed directions in the turned chest frame,
      // swung to from the clip pose so the clip's twist is kept
      const aw = kw * lerp(0.62, 1, kick.power);
      if (aw > 1e-3) {
        spine[2].getWorldQuaternion(_qa);
        const chestQ = _qc.copy(_qa).multiply(_qc0.invert()).multiply(_qm);
        const opp = kick.support === legL ? 0 : 1;
        armTo(arms[opp], ARM.opp, ku, aw, chestQ);
        armTo(arms[1 - opp], ARM.same, ku, aw, chestQ);
      }
    }

    // ---- 4. head turns to the ball ------------------------------------------------
    let ly = 0;
    let lp = 0;
    let lw = 0;
    if (st.look) {
      head.getWorldPosition(_va);
      _vb.subVectors(st.look, _va).applyQuaternion(_qmi);
      const dist = Math.hypot(_vb.x, _vb.z);
      const a = Math.atan2(_vb.x, _vb.z);
      if (dist < 10 && Math.abs(a) < 1.7) {
        // Scan ahead between touches. A quick glance down before a touch or
        // strike replaces continuously tracking a ball directly under the chin.
        ly = clamp(a, -0.85, 0.85) * lerp(0.32, 1, smooth(0.3, 2.2, dist));
        const down = lerp(0.42, 0.22, carry) + 0.14 * glance;
        const strike = kick ? smooth(0, 0.14, ku) * (1 - smooth(0.25, 0.4, ku)) : 0;
        lp = clamp(Math.atan2(-_vb.y, Math.max(dist, 0.25)) * 0.58, -0.24, lerp(down, 0.47, strike));
        lw = (1 - smooth(6, 10, dist)) * (1 - smooth(1.2, 1.7, Math.abs(a)));
      }
    }
    lookYaw = damp(lookYaw, ly, 7, dt);
    lookPitch = damp(lookPitch, lp, 12, dt);
    lookW = damp(lookW, lw, 6, dt);
    if (lookW > 1e-3) {
      // Aim for an absolute pitch. Adding it to the capture used to double
      // the downward tilt of the neck when accelerating over the ball.
      head.getWorldQuaternion(_qa).multiply(headBindInverse);
      _vd.copy(Z).applyQuaternion(_qa);
      const pitchCorrection = lookPitch - Math.asin(clamp(-_vd.y, -1, 1));
      for (const [b, share] of [[neck, 0.35], [head, 0.65]]) {
        _qa.setFromAxisAngle(Y, lookYaw * share * lookW);
        _qb.setFromAxisAngle(X, pitchCorrection * share * lookW);
        _qa.multiply(_qb).premultiply(_qm).multiply(_qmi);
        rotWorld(b, _qa);
      }
    }

    // ---- 5. kicking leg: shorten both swings for a pass, keep the hit pose ----
    if (kick) {
      const L = kick.leg;
      // Keep the backswing in the hip's own lane while the pelvis turns.
      const swingYaw = curve(K.pelvis, ku) * smooth(0.16, KICK_HIT, ku);
      const P = _qP.copy(_qm).multiply(_qa.setFromAxisAngle(Y, swingYaw * kick.mirror));
      const arc = lerp(0.62, 1, kick.power);
      const h = lerp(0.52, curve(K.hip, ku), arc);
      const kn = lerp(0.56, curve(K.knee, ku), arc);
      const an = curve(K.ankle, ku);
      const ab = curve(K.abd, ku);
      const ro = curve(K.rot, ku);
      const fk = (hh, kk, aa, abd, rot, out) => {
        // thigh, shin and foot world rotations of the keyed leg
        out.G.copy(P).multiply(_qb.setFromAxisAngle(Z, L.side * abd)).multiply(_qa.setFromAxisAngle(X, -hh)).multiply(_qa.setFromAxisAngle(Y, L.side * rot));
        out.T.copy(out.G).multiply(L.qT0);
        out.S.copy(out.G).multiply(_qa.setFromAxisAngle(X, kk)).multiply(L.qS0);
        out.F.copy(out.G).multiply(_qa.setFromAxisAngle(X, kk + aa)).multiply(L.qF0);
        return out;
      };
      const pose = fk(h, kn, an, ab, ro, poseNow);
      // blend from the base pose
      const swingW = smooth(0, 0.145, ku) * (1 - smooth(0.37, KICK_LAND, ku)) * swing;
      for (const [b, q] of [[L.thigh, pose.T], [L.shin, pose.S], [L.foot, pose.F]]) {
        b.getWorldQuaternion(_qa);
        _qa.slerp(q, swingW);
        setWorldQ(b, _qa);
      }

      // steer the foot onto the ball: where the keyed leg would put the ankle at
      // the strike, against where it should be to meet the ball
      if (kick.ball && !kick.fired) {
        const hit = fk(curve(K.hip, KICK_HIT), curve(K.knee, KICK_HIT), 0, curve(K.abd, KICK_HIT), curve(K.rot, KICK_HIT), poseHit);
        L.thigh.getWorldPosition(_va);
        _vb.copy(L.vT).applyQuaternion(hit.G);
        _vc.copy(L.vS).applyQuaternion(_qa.copy(hit.G).multiply(_qb.setFromAxisAngle(X, curve(K.knee, KICK_HIT))));
        _va.add(_vb).add(_vc); // predicted ankle at the strike
        // the instep meets the back of the ball: ankle a little behind and above
        // its centre
        F.set(0, 0, 1).applyQuaternion(_qm);
        F.y = 0;
        F.normalize();
        const bp = kick.ball.pos;
        _vd.set(bp.x - F.x * 0.185, bp.y + 0.035, bp.z - F.z * 0.185);
        kick.aim.subVectors(_vd, _va);
        // drift with the body until the strike, then hold
        const len = kick.aim.length();
        if (len > 0.38) kick.aim.multiplyScalar(0.38 / len);
        kick.aimSet = true;
      }
      // Let the heel finish its backswing before aiming the instep. Pulling
      // toward a moving ball too early folds the shin across the other leg.
      const aimW = kick.aimSet ? smooth(0.16, KICK_HIT, ku) * (1 - smooth(0.3, 0.48, ku)) * kw : 0;
      L.foot.getWorldPosition(_vt);
      L.target.copy(_vt).addScaledVector(kick.aim, aimW);
      L.toe.getWorldPosition(_va);
      // keep the toe off the ground
      L.target.y = Math.max(L.target.y, _vt.y + 0.012 - _va.y);
      L.foot.getWorldQuaternion(L.footQ);
    }

    // ---- 6. feet --------------------------------------------------------------------
    // where the clips put them; the walk clip takes short steps, so its strides
    // are stretched to the speed (the legs reach them with IK)
    const vWalk = WALK_SWEEP * (cad / WALK_CAD);
    const warp = 1 + (clamp(v / Math.max(vWalk, 0.05), 1, 1.6) - 1) * w.walk;
    F.set(Math.sin(yaw), 0, Math.cos(yaw));
    for (const L of legs) {
      L.foot.getWorldPosition(L.a);
      L.toe.getWorldPosition(L.t);
      if (warp > 1.0001 && !(kick && L === kick.leg)) {
        // stretch about the pivot (heel or toes) and move the foot with it
        const kp = smooth(-0.008, 0.008, L.a.y - L.ankleRest - (L.t.y - L.toeRest));
        const px = lerp(L.a.x, L.t.x, kp);
        const pz = lerp(L.a.z, L.t.z, kp);
        const zr = (px - root.position.x) * F.x + (pz - root.position.z) * F.z;
        // only near the ground: the swing follows the clip
        const low = Math.min(L.a.y - L.ankleRest, L.t.y - L.toeRest);
        const dz = zr * (warp - 1) * (1 - smooth(0.02, 0.1, low));
        L.a.addScaledVector(F, dz);
        L.t.addScaledVector(F, dz);
      }
    }
    // the jog bounces its hips a lot: carry them steadier (the legs still reach
    // the same feet)
    hips.getWorldPosition(_vd);
    let meanY = 0;
    for (const k of ['idle', 'walk', 'jog', 'sprint']) meanY += w[k] * HIP_MEAN[k];
    const lift = (meanY - _vd.y) * (0.5 * w.jog + 0.3 * w.sprint);

    let needDrop = kick ? curve(K.drop, ku) * kw : 0;
    const stillish = moveW < 0.35;
    for (const L of legs) {
      const kicking = kick && L === kick.leg && ku < KICK_LAND;
      const ankle = L.a;
      const toe = L.t;
      const hA = ankle.y - L.ankleRest;
      const hT = toe.y - L.toeRest;
      // pivot: the heel, or the toes once the heel lifts; it moved by this much
      const k = smooth(-0.008, 0.008, hA - hT);
      const mx = L.hasRef ? lerp(ankle.x - L.pa.x, toe.x - L.pt.x, k) : 0;
      const mz = L.hasRef ? lerp(ankle.z - L.pa.z, toe.z - L.pt.z, k) : 0;
      if (kicking) {
        L.contact = false;
        L.since += dt;
        L.corr.set(0, 0, 0);
      } else {
        const low = Math.min(hA, hT);
        const support = kick && L === kick.support && ku < TOE_OFF;
        const pushingOff = kick && L === kick.support && ku >= TOE_OFF && ku < 0.5 && v > 0.5;
        if (support && kick.plantStep === null) {
          // a step to plant beside the ball, unless the foot is there already
          plantSpot(kick.plant, ku);
          kick.plantStep = Math.hypot(kick.plant.x - kick.plantFrom.x, kick.plant.z - kick.plantFrom.z) > 0.08;
          if (!kick.plantStep) {
            kick.plant.copy(kick.plantFrom);
            kick.planted = true;
          }
        }
        const stepping = support && kick.plantStep && !kick.planted;
        const wasDown = L.contact;
        let down = (support && !stepping) || (L.contact ? low < 0.04 : low < 0.022);
        if (L.step >= 0 || stepping || pushingOff) down = false;
        // the dribble touch: the foot lands where it played the ball
        let landed = false;
        if (L.touch && down && !wasDown) {
          landed = true;
          L.corr.set(L.target.x - ankle.x, 0, L.target.z - ankle.z);
          if (!L.touch.fired && L.touch.cb) L.touch.cb();
          L.touch = null;
        }
        if (stepping && ku >= kick.plantTime) {
          plantSpot(kick.plant, ku);
          down = true;
          landed = true;
          kick.planted = true;
          L.corr.set(kick.plant.x - ankle.x, 0, kick.plant.z - ankle.z);
        }
        if (down) {
          if (!wasDown) {
            if (!landed) L.corr.set(0, 0, 0);
            L.yawLock = yaw;
            L.since = 0;
            if (api.onFootDown) api.onFootDown(L.api);
          } else if (mx * mx + mz * mz > 0.25) {
            L.corr.set(0, 0, 0); // teleported
          } else {
            L.corr.x -= mx;
            L.corr.z -= mz;
            // pushing off the toes: let it give a little rather than over-stretch
            if (!support) L.corr.multiplyScalar(Math.exp(-dt * 9 * smooth(0.02, 0.07, hA)));
          }
          L.contact = true;
          L.yawCorr = wrap(L.yawLock - yaw);
          // twisted or stretched too far
          const far = Math.hypot(L.corr.x, L.corr.z);
          const lim = kick ? 0.45 : 0.24;
          if (far > lim) L.corr.multiplyScalar(lim / far);
          if (stillish && !kick && L.step < 0 && (far > 0.17 || Math.abs(L.yawCorr) > 0.55) && !legs.some((o) => o.step >= 0)) {
            L.step = 0;
            L.stepFrom.copy(L.corr);
            L.stepYaw = L.yawCorr;
            L.contact = false;
          }
        } else {
          if (wasDown) L.since = 0;
          L.contact = false;
          L.since += dt;
          if (L.step >= 0) {
            L.step = Math.min(1, L.step + dt / 0.26);
            const e = smooth(0, 1, L.step);
            L.corr.copy(L.stepFrom).multiplyScalar(1 - e);
            L.yawCorr = L.stepYaw * (1 - e);
            if (L.step >= 1) {
              L.step = -1;
              L.corr.set(0, 0, 0);
              L.yawCorr = 0;
            }
          } else {
            L.corr.multiplyScalar(Math.exp(-dt * 9));
            L.yawCorr *= Math.exp(-dt * 9);
          }
        }
        L.target.set(ankle.x + L.corr.x, ankle.y, ankle.z + L.corr.z);
        if (L.step >= 0) L.target.y += 0.06 * Math.sin(Math.PI * L.step);
        if (support && kick.plantStep && !kick.planted) {
          // the plant step: across to beside the ball, in a low arc
          plantSpot(kick.plant, ku);
          const e = smooth(0, 1, ku / kick.plantTime);
          L.target.lerpVectors(kick.plantFrom, kick.plant, e);
          L.target.y = lerp(kick.plantFrom.y, L.ankleRest, e) + 0.07 * Math.sin(Math.PI * ku / kick.plantTime);
          L.corr.set(L.target.x - ankle.x, 0, L.target.z - ankle.z);
        }
        if (L.touch) {
          // reach the ball: the swing bends onto it, then lets go
          const T = L.touch;
          T.t += dt;
          const w = T.t < T.at ? smooth(0, 1, T.t / Math.max(T.at, 1e-3)) : 1 - smooth(T.at, T.at + 0.08, T.t);
          if (!L.contact) L.target.lerp(T.c, w);
          if (!T.fired && T.t >= T.at) {
            T.fired = true;
            if (T.cb) T.cb();
          }
          if (T.t >= T.at + 0.08 || L.contact) L.touch = null;
        }
        // Lock the support ankle in world space through impact. Roll it off
        // the ground into the recovery stride instead of dragging it along.
        if (support && kick.planted) {
          L.target.set(kick.plant.x, L.ankleRest, kick.plant.z);
          L.corr.set(L.target.x - ankle.x, 0, L.target.z - ankle.z);
        } else if (pushingOff) {
          const e = smooth(TOE_OFF, 0.5, ku);
          L.target.lerpVectors(kick.plant, ankle, e);
          L.target.y = lerp(L.ankleRest, ankle.y, e) + 0.08 * Math.sin(Math.PI * (ku - TOE_OFF) / (0.5 - TOE_OFF));
          L.corr.set(0, 0, 0);
        }
        L.foot.getWorldQuaternion(L.footQ);
        if (Math.abs(L.yawCorr) > 1e-4) L.footQ.premultiply(_qa.setFromAxisAngle(UP, L.yawCorr));
        if (support || pushingOff) {
          _qb.setFromAxisAngle(UP, yaw + 0.12 * kick.mirror).multiply(L.qF0);
          L.footQ.slerp(_qb, kw * (1 - smooth(TOE_OFF, 0.48, ku)));
        }
        // hips low enough for a planted foot to be reached
        if (L.contact) {
          L.thigh.getWorldPosition(_vd);
          const reach = (L.la + L.lb) * 0.985;
          const hx = _vd.x - L.target.x;
          const hz = _vd.z - L.target.z;
          const maxY = L.target.y + Math.sqrt(Math.max(reach * reach - hx * hx - hz * hz, 0.0025));
          needDrop = Math.max(needDrop, _vd.y + lift - maxY);
        }
      }
      L.pa.copy(ankle);
      L.pt.copy(toe);
      L.hasRef = !kicking;
      // what the game sees
      const ap = L.api;
      ap.pos.set(L.target.x, 0, L.target.z);
      _vd.set(0, 0, 1).applyQuaternion(_qF.copy(L.footQ).multiply(L.qF0i));
      ap.yaw = Math.atan2(_vd.x, _vd.z);
      ap.planted = L.contact;
      ap.t = L.contact ? 0 : clamp(L.since / Math.max(0.16, 0.75 / cad), 0, 1);
    }

    // ---- 7. hips: steadier, and low enough for the legs; then the legs reach --------
    drop = dt > 0 ? damp(drop, clamp(needDrop, 0, 0.12), needDrop > drop ? 30 : 8, dt) : clamp(needDrop, 0, 0.12);
    const hipMove = lift - drop;
    if (Math.abs(hipMove) > 1e-4) {
      hips.getWorldPosition(_va);
      _va.y += hipMove;
      hips.parent.worldToLocal(_va);
      hips.position.copy(_va);
      hips.updateMatrixWorld(true);
    }
    for (const L of legs) {
      const kicking = kick && L === kick.leg && ku < KICK_LAND;
      const free = !kicking && !(kick && L === kick.support) && !L.touch && L.step < 0 && Math.abs(L.yawCorr) < 1e-4 && warp <= 1.0001;
      if (free && L.corr.lengthSq() < 1e-8 && Math.abs(hipMove) < 1e-4) continue;
      solveLeg(L, L.target);
      setWorldQ(L.foot, L.footQ);
    }

    if (kick && !kick.fired && ku >= KICK_HIT) {
      kick.fired = true;
      // Check the actual boot after IK, not an arbitrary radius at the hips.
      const foot = kick.leg.foot.getWorldPosition(_va);
      const toe = kick.leg.toe.getWorldPosition(_vb);
      const instep = foot.lerp(toe, 0.65);
      const contact = kick.ball && instep.distanceTo(kick.ball.pos) < kick.ball.R + 0.115;
      kick.onContact?.(!!contact);
    }
    if (kick && ku >= KICK_END) kick = null;
  }

  // Use the same bind axes as the grounded kick. A direction from ankle
  // to toe alone leaves the boot free to roll about that line.
  function poseAirLeg(index, yaw, spread, thigh, bend, solePitch, weight) {
    const L = legs[index];
    const pose = poseNow;
    pose.G.setFromAxisAngle(Y, root.rotation.y + yaw);
    pose.F.copy(pose.G).multiply(_qa.setFromAxisAngle(X, -solePitch)).multiply(L.qF0);
    pose.G.multiply(_qa.setFromAxisAngle(Z, L.side * spread));
    pose.T.copy(pose.G).multiply(_qa.setFromAxisAngle(X, -thigh)).multiply(L.qT0);
    pose.S.copy(pose.G).multiply(_qa.setFromAxisAngle(X, bend - thigh)).multiply(L.qS0);
    setWorldQ(L.thigh, L.thigh.getWorldQuaternion(_qa).slerp(pose.T, weight));
    setWorldQ(L.shin, L.shin.getWorldQuaternion(_qa).slerp(pose.S, weight));
    setWorldQ(L.foot, L.foot.getWorldQuaternion(_qa).slerp(pose.F, weight));
  }

  // Overlay an authored ankle mark on the current stride. Reuse the
  // calibrated limb lengths and boot orientation of the locomotion rig.
  function poseFoot(index, forward, left, lift, pitch, weight) {
    const L = legs[index];
    _va.set(left, L.ankleRest + lift, forward);
    root.localToWorld(_va);
    L.foot.getWorldPosition(L.target).lerp(_va, weight);
    L.foot.getWorldQuaternion(L.footQ);
    _qa.setFromAxisAngle(UP, root.rotation.y)
      .multiply(_qb.setFromAxisAngle(_vb.set(1, 0, 0), pitch)).multiply(L.qF0);
    L.footQ.slerp(_qa, weight);
    // The loaded boot rises almost to hip height. At this flexion the
    // idle clip's knee plane can fold backwards. Use a forward pole.
    const hip = L.thigh.getWorldPosition(_va);
    _vt.subVectors(L.target, hip);
    const d = clamp(_vt.length(), Math.abs(L.la - L.lb) + 0.02, (L.la + L.lb) * 0.9995);
    _vt.normalize();
    _n.set(0.09 * L.side, 0, 1).applyQuaternion(root.quaternion);
    _n.addScaledVector(_vt, -_n.dot(_vt)).normalize();
    const along = (L.la * L.la - L.lb * L.lb + d * d) / (2 * d);
    const height = Math.sqrt(Math.max(0, L.la * L.la - along * along));
    _vb.copy(_vt).multiplyScalar(along).addScaledVector(_n, height).normalize();
    swingTo(L.thigh, L.shin, _vb, weight);
    _vb.subVectors(L.target, L.shin.getWorldPosition(_vc)).normalize();
    swingTo(L.shin, L.foot, _vb, weight);
    setWorldQ(L.foot, L.footQ);
  }

  return {
    update,
    poseFoot,
    poseAirLeg,
    kick: startKick,
    touch,
    snapFeet,
    feet: legs.map((L) => L.api),
    api,
    KICK_HIT,
    get kicking() {
      return !!kick && kick.t < KICK_LAND;
    },
    // seconds into the kick (-1: none), and whether the foot met the ball yet
    get kickTime() {
      return kick ? kick.t : -1;
    },
    get kickFired() {
      return !!kick && kick.fired;
    },
    // gait phase (0: left foot strikes, 0.5: right) and steps per second
    get gait() {
      return gaitInfo;
    },
  };
}
