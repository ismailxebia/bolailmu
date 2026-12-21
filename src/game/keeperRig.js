import * as THREE from 'three';
import { BALL_R } from '../world/pitch.js';
import { createRig } from './rig.js';

// Procedural goalkeeper kinematics layered on top of the shared 53-bone rig.
// Leaves src/game/rig.js untouched so outfield player locomotion and kicks
// stay bit-identical, while adding:
//  - athletic ready / brace crouch (keeps feet planted via 2-bone leg IK);
//  - clavicle protraction + 2-bone arm IK for diving saves, catches, pickup,
//    cradling, overarm throws and underarm rolls;
//  - palm-relative finger curl/splay across all finger chains;
//  - pivot-around-hips airborne dive tilt, landing compression & ground slide;
//  - directional hit recoil / Sharky Shot knockback & tumble;
//  - goal-conceded slump reaction;
//  - live world-space bone hitbox capsules for swept CCD ball collisions.

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (a, b, rate, dt) => (dt > 0 ? a + (b - a) * (1 - Math.exp(-rate * dt)) : b);

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

const FINGER_NAMES = ['f_index', 'f_middle', 'f_ring', 'f_pinky', 'thumb'];

// Cubic Hermite with time-scaled tangents. The wrist must accelerate through
// release instead of coming to a stop at each waypoint.
function evalVecKeys(keys, p, out) {
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < p) i++;
  const a = keys[i - 1], b = keys[i];
  const prev = keys[i - 2] ?? a, next = keys[i + 1] ?? b;
  const span = b[0] - a[0];
  const t = clamp((p - a[0]) / span, 0, 1);
  const u = t * t * (3 - 2 * t);
  const m0 = t * (1 - t) ** 2 * span / (b[0] - prev[0]);
  const m1 = t * t * (t - 1) * span / (next[0] - a[0]);
  for (let j = 1; j <= 3; j++) {
    out.setComponent(j - 1, lerp(a[j], b[j], u) + m0 * (b[j] - prev[j]) + m1 * (next[j] - a[j]));
  }
  return out;
}

// Wrist offsets from the chest in the untwisted keeper frame [phase, left,
// up, forward]. Open the chest and point with the free arm before driving
// the right elbow over the shoulder and across the body.
const THROW_R = [
  [0, -0.15, -0.15, 0.19],
  [0.18, -0.39, -0.18, 0.11],
  [0.38, -0.46, -0.10, -0.23],
  [0.50, -0.44, 0.07, -0.42],
  [0.60, -0.39, 0.41, -0.20],
  [0.68, -0.29, 0.545, 0.26],
  [0.77, -0.10, 0.15, 0.47],
  [0.88, 0.03, -0.22, 0.32],
  [1, -0.20, -0.38, 0.16],
];
const THROW_L = [
  [0, 0.15, -0.15, 0.19],
  [0.23, 0.30, 0.01, 0.44],
  [0.43, 0.23, 0.23, 0.63],
  [0.55, 0.26, 0.17, 0.57],
  [0.70, 0.32, -0.12, 0.19],
  [0.84, 0.38, -0.23, 0.06],
  [1, 0.24, -0.36, 0.16],
];
const THROW_POLE_R = [
  [0, -0.44, -1, -0.6],
  [0.38, -0.25, -0.75, -0.85],
  [0.55, -1, 0.06, -0.24],
  [0.68, -0.85, 0.22, 0.35],
  [0.82, -0.94, -0.35, -0.08],
  [1, -0.45, -0.65, -0.8],
];

// Low pendulum outside the right knee. The left glove balances above the
// lead thigh while the right wrist sweeps forward close to the turf.
const ROLL_R = [
  [0, -0.15, -0.15, 0.19],
  [0.21, -0.38, -0.23, 0.05],
  [0.40, -0.48, -0.27, -0.39],
  [0.52, -0.42, -0.41, -0.37],
  [0.61, -0.37, -0.48, -0.15],
  [0.68, -0.32, -0.49, 0.14],
  [0.78, -0.28, -0.34, 0.51],
  [0.90, -0.24, -0.22, 0.44],
  [1, -0.22, -0.37, 0.18],
];
const ROLL_L = [
  [0, 0.15, -0.15, 0.19],
  [0.28, 0.32, -0.10, 0.39],
  [0.52, 0.33, -0.19, 0.28],
  [0.69, 0.32, -0.24, 0.13],
  [0.84, 0.38, -0.24, 0.07],
  [1, 0.24, -0.36, 0.16],
];

export function createKeeperRig({ root, model, clips }) {
  const baseRig = createRig({ root, model, clips });

  const bone = (n) => {
    const b = model.getObjectByName(n);
    if (!b) throw new Error('missing bone ' + n);
    return b;
  };

  const hips = bone('DEF-hips');
  const spine = [bone('DEF-spine001'), bone('DEF-spine002'), bone('DEF-spine003')];
  const neck = bone('DEF-neck');
  const head = bone('DEF-head');

  root.updateMatrixWorld(true);
  const _m0 = new THREE.Quaternion();
  model.getWorldQuaternion(_m0);
  const invModel0 = _m0.clone().invert();
  const restQ = (b) => b.getWorldQuaternion(new THREE.Quaternion()).premultiply(invModel0);
  const headBindInverse = restQ(head).invert();
  const restP = (b) => b.getWorldPosition(new THREE.Vector3());
  const pivotY = restP(hips).y;

  const arms = [1, -1].map((side) => {
    const s = side > 0 ? 'L' : 'R';
    const clavicle = bone(`DEF-shoulder${s}`);
    const upper = bone(`DEF-upper_arm${s}`);
    const fore = bone(`DEF-forearm${s}`);
    const hand = bone(`DEF-hand${s}`);
    const index01 = bone(`DEF-f_index01${s}`);
    const middle01 = bone(`DEF-f_middle01${s}`);
    const pinky01 = bone(`DEF-f_pinky01${s}`);
    const fingers = [];
    for (const f of FINGER_NAMES) {
      for (const seg of ['01', '02', '03']) {
        const b = model.getObjectByName(`DEF-${f}${seg}${s}`);
        if (b) fingers.push({ b, isThumb: f === 'thumb', seg, restQ: b.quaternion.clone() });
      }
    }
    const pU = restP(upper);
    const pF = restP(fore);
    const pH = restP(hand);
    const pM = restP(middle01);
    return {
      side,
      clavicle,
      upper,
      fore,
      hand,
      bindHandQ: restQ(hand),
      index01,
      middle01,
      pinky01,
      fingers,
      la: pU.distanceTo(pF),
      lb: pF.distanceTo(pH),
      handLen: pH.distanceTo(pM) * 1.45,
      restHandQ: hand.quaternion.clone(),
    };
  });

  const legs = [1, -1].map((side) => {
    const s = side > 0 ? 'L' : 'R';
    const thigh = bone(`DEF-thigh${s}`);
    const shin = bone(`DEF-shin${s}`);
    const foot = bone(`DEF-foot${s}`);
    const toe = bone(`DEF-toe${s}`);
    const pT = restP(thigh);
    const pS = restP(shin);
    const pF = restP(foot);
    const qT0 = restQ(thigh);
    const qS0 = restQ(shin);
    const qF0 = restQ(foot);
    return {
      side,
      thigh,
      shin,
      foot,
      toe,
      la: pT.distanceTo(pS),
      lb: pS.distanceTo(pF),
      ankleRest: pF.y,
      home: new THREE.Vector3(),
      plant: new THREE.Vector3(),
      anchored: false,
      qT0,
      qS0,
      qF0,
    };
  });

  // Extra bones baseRig doesn't save/restore between mixer ticks.
  const extraSaved = [];
  for (const A of arms) {
    extraSaved.push({ b: A.clavicle, q: A.clavicle.quaternion.clone() });
    extraSaved.push({ b: A.hand, q: A.restHandQ });
    for (const fg of A.fingers) extraSaved.push({ b: fg.b, q: fg.restQ });
  }
  const restoreExtra = () => {
    for (const s of extraSaved) s.b.quaternion.copy(s.q);
  };

  // Scratch objects (zero allocations per frame).
  const _qs1 = new THREE.Quaternion();
  const _qs2 = new THREE.Quaternion();
  const _qa = new THREE.Quaternion();
  const _qb = new THREE.Quaternion();
  const _qm = new THREE.Quaternion();
  const _qmi = new THREE.Quaternion();
  const _va = new THREE.Vector3();
  const _vb = new THREE.Vector3();
  const _vc = new THREE.Vector3();
  const _vd = new THREE.Vector3();
  const _ve = new THREE.Vector3();
  const _vt = new THREE.Vector3();
  const _n = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _lt = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _pivot = new THREE.Vector3();
  const _targetL = new THREE.Vector3();
  const _targetR = new THREE.Vector3();
  const _chest = new THREE.Vector3();
  const _hip = new THREE.Vector3();
  const _pole = new THREE.Vector3();
  const _gf = new THREE.Vector3();
  const _gl = new THREE.Vector3();
  const _footPos = [new THREE.Vector3(), new THREE.Vector3()];
  const _footQ = [new THREE.Quaternion(), new THREE.Quaternion()];
  const _palmFwd = new THREE.Vector3();
  const _palmLat = new THREE.Vector3();
  const _palmNorm = new THREE.Vector3();
  const _curlAxis = new THREE.Vector3();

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
  function rotBody(b, axis, angle) {
    if (Math.abs(angle) < 1e-5) return;
    _qb.setFromAxisAngle(axis, angle).premultiply(_qm).multiply(_qmi);
    rotWorld(b, _qb);
  }
  function swingBoneTo(b, child, dir, w) {
    if (w <= 1e-4) return;
    b.getWorldPosition(_va);
    child.getWorldPosition(_vb).sub(_va);
    if (_vb.lengthSq() < 1e-10) return;
    _vb.normalize();
    _qa.setFromUnitVectors(_vb, dir);
    _qb.identity().slerp(_qa, clamp(w, 0, 1));
    rotWorld(b, _qb);
  }

  // Two-bone IK for legs (keeps planted feet glued after crouch/bend drop).
  function solveLeg(L, target, footQ) {
    const A = L.thigh.getWorldPosition(_va);
    const B = L.shin.getWorldPosition(_vb);
    const C = L.foot.getWorldPosition(_vc);
    const la = L.la;
    const lb = L.lb;
    _vt.subVectors(target, A);
    const d = clamp(_vt.length(), Math.abs(la - lb) + 0.02, (la + lb) * 0.999);
    const BA = _vd.subVectors(A, B);
    const BC = _n.subVectors(C, B);
    const cur = BA.angleTo(BC);
    const want = Math.acos(clamp((la * la + lb * lb - d * d) / (2 * la * lb), -1, 1));
    const axis = BA.cross(BC);
    _f.set(0, 0, 1).applyQuaternion(_qm);
    _lt.crossVectors(_f, UP).multiplyScalar(1.2e-3 * la * lb);
    axis.add(_lt);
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
    setWorldQ(L.foot, footQ);
  }

  // Clavicle reach + two-bone IK for arms, bending the elbow toward `poleDir`.
  function solveArm(A, target, poleDir, w = 1, reachClav = true) {
    if (w <= 1e-3) return;
    if (reachClav) {
      // Subtle shoulder protraction/elevation when stretching toward the target.
      A.clavicle.getWorldPosition(_va);
      A.upper.getWorldPosition(_vb);
      _vc.subVectors(target, _vb);
      const dist = _vc.length();
      const maxArm = A.la + A.lb;
      if (dist > maxArm * 0.84) {
        const stretch = smooth(maxArm * 0.84, maxArm * 1.12, dist) * w;
        _vd.subVectors(_vb, _va).normalize();
        _vc.normalize();
        _qa.setFromUnitVectors(_vd, _vc);
        _qb.identity().slerp(_qa, stretch * 0.24);
        rotWorld(A.clavicle, _qb);
      }
    }

    const S = A.upper.getWorldPosition(_va);
    const E = A.fore.getWorldPosition(_vb);
    const H = A.hand.getWorldPosition(_vc);
    const la = A.la;
    const lb = A.lb;
    _vt.subVectors(target, S);
    const dRaw = _vt.length();
    if (dRaw < 1e-4) return;
    const d = clamp(dRaw, Math.abs(la - lb) + 0.03, (la + lb) * 0.996);
    const dir = _vt.divideScalar(dRaw);

    // Desired elbow position via law of cosines + pole hint.
    const proj = (la * la - lb * lb + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, la * la - proj * proj));
    _n.copy(poleDir).addScaledVector(dir, -poleDir.dot(dir));
    if (_n.lengthSq() < 1e-6) _n.set(0, -1, 0).addScaledVector(dir, dir.y);
    if (_n.lengthSq() < 1e-6) _n.set(0, 0, -1);
    _n.normalize();
    _ve.copy(S).addScaledVector(dir, proj).addScaledVector(_n, h);

    // Upper arm toward desired elbow.
    _vd.subVectors(E, S).normalize();
    _n.subVectors(_ve, S).normalize();
    _qa.setFromUnitVectors(_vd, _n);
    _qb.identity().slerp(_qa, w);
    rotWorld(A.upper, _qb);

    // Forearm toward target (re-read live elbow/hand after upper-arm turn).
    A.fore.getWorldPosition(_vb);
    A.hand.getWorldPosition(_vc);
    _vd.subVectors(_vc, _vb).normalize();
    _n.subVectors(target, _vb).normalize();
    _qa.setFromUnitVectors(_vd, _n);
    _qb.identity().slerp(_qa, w);
    rotWorld(A.fore, _qb);
  }

  // The bind pose points the fingers along ±X, with the palm facing -Y.
  // Construct this frame at the surface of the ball instead of inheriting
  // the last twist of the forearm from the running animation.
  const handBasis = new THREE.Matrix4();
  const dorsal = new THREE.Vector3();
  const fingersDir = new THREE.Vector3();
  function cupBall(A, center, low, grip, w) {
    const tilt = lerp(0.34, 0.04, low);
    const angle = lerp(0.37, -0.86, low);
    dorsal.copy(_lt).multiplyScalar(A.side * Math.cos(tilt)).addScaledVector(_up, -Math.sin(tilt));
    fingersDir.copy(_f).multiplyScalar(Math.cos(angle))
      .addScaledVector(_up, Math.cos(tilt) * Math.sin(angle))
      .addScaledVector(_lt, A.side * Math.sin(tilt) * Math.sin(angle));
    // Bring the palms around the front quarters as the elbows fold in.
    // Rotate both axes together so the fingers stay tangent to the ball.
    const wrap = -A.side * 0.39 * (1 - low) * grip;
    dorsal.applyAxisAngle(_up, wrap);
    fingersDir.applyAxisAngle(_up, wrap);
    const wrist = A.side > 0 ? _targetL : _targetR;
    wrist.copy(center).addScaledVector(dorsal, BALL_R + 0.034 + 0.008 * (1 - grip))
      .addScaledVector(fingersDir, -0.085);
    _pole.copy(_lt).multiplyScalar(A.side * lerp(0.37, 0.82, low)).addScaledVector(_f, -0.45)
      .addScaledVector(_up, lerp(-1, 0.15, low));
    solveArm(A, wrist, _pole, w, low > 0.1);
    orientGlove(A, w);
  }

  function orientGlove(A, w) {
    fingersDir.multiplyScalar(A.side);
    handBasis.makeBasis(fingersDir, dorsal, _vc.crossVectors(fingersDir, dorsal));
    _qb.setFromRotationMatrix(handBasis).multiply(A.bindHandQ);
    A.hand.getWorldQuaternion(_qa).slerp(_qb, w);
    setWorldQ(A.hand, _qa);
  }

  // Curl fingers inward toward the anatomical palm normal (works identically on L & R).
  function applyFingerCurl(A, curlAmount) {
    if (Math.abs(curlAmount) < 1e-3) return;
    A.hand.getWorldPosition(_va);
    A.middle01.getWorldPosition(_palmFwd).sub(_va).normalize();
    A.index01.getWorldPosition(_vb).sub(_va);
    A.pinky01.getWorldPosition(_vc).sub(_va);
    _palmLat.subVectors(_vb, _vc).normalize();
    // cross(fwd, lat) * side gives outward dorsal/palmar normal consistently.
    _palmNorm.crossVectors(_palmFwd, _palmLat).multiplyScalar(A.side).normalize();
    _curlAxis.crossVectors(_palmFwd, _palmNorm).normalize();
    // Tuck the thumb across the knuckles as the fist closes.
    const tuck = smooth(0.34, 0.9, curlAmount);
    for (const fg of A.fingers) {
      if (fg.isThumb && fg.seg === '01') {
        _qa.setFromAxisAngle(_palmNorm, -A.side * 0.35 * tuck);
        rotWorld(fg.b, _qa);
      }
      const mul = fg.isThumb ? lerp(0.55, fg.seg === '01' ? -0.08 : 0.24, tuck)
        : fg.seg === '01' ? 0.85 : fg.seg === '02' ? 1.0 : 0.72;
      _qa.setFromAxisAngle(_curlAxis, curlAmount * mul);
      rotWorld(fg.b, _qa);
    }
  }

  // Blend one leg cleanly toward anatomical FK angles (hh=hip flexion +, kk=knee bend +,
  // aa=ankle point +, abd=abduction outward +) in the current body frame `_qm`.
  const _fkG = new THREE.Quaternion();
  const _fkQ = new THREE.Quaternion();
  function poseLegFK(L, hh, kk, aa, abd, w) {
    if (w <= 1e-3) return;
    _fkG.copy(_qm)
      .multiply(_qa.setFromAxisAngle(Z, L.side * abd))
      .multiply(_qb.setFromAxisAngle(X, -hh));
    // Thigh
    _fkQ.copy(_fkG).multiply(L.qT0);
    L.thigh.getWorldQuaternion(_qa).slerp(_fkQ, w);
    setWorldQ(L.thigh, _qa);
    // Shin
    _fkQ.copy(_fkG).multiply(_qb.setFromAxisAngle(X, kk)).multiply(L.qS0);
    L.shin.getWorldQuaternion(_qa).slerp(_fkQ, w);
    setWorldQ(L.shin, _qa);
    // Foot
    _fkQ.copy(_fkG).multiply(_qb.setFromAxisAngle(X, kk + aa)).multiply(L.qF0);
    L.foot.getWorldQuaternion(_qa).slerp(_fkQ, w);
    setWorldQ(L.foot, _qa);
  }

  // Smoothed rig layer weights & angles so transitions never pop.
  let relaxedW = 0;
  let alertW = 0;
  let braceW = 0;
  let kneeW = 0;
  let kneelTime = 0;
  let diveW = 0;
  let recoilW = 0;
  let slumpW = 0;
  let holdW = 0;
  let pickupW = 0;
  let throwW = 0;
  let shieldW = 0;
  let dropCur = 0;
  let leanCur = 0;
  let bankCur = 0;
  let pitchCur = 0;
  let rollCur = 0;
  let liftCur = 0;
  let fingerCurl = 0.26;
  let torsoYaw = 0;
  let torsoPitch = 0;
  let torsoRoll = 0;
  let standUpBend = 0;
  let lookYaw = 0;
  let lookPitch = 0;
  // Each planted boot has a world-space anchor. Small changes in the ball
  // angle move the weight above those anchors, without starting a walk cycle.
  let stanceW = 0;
  let movingFoot = -1;
  let lastFoot = -1;
  let stepTime = 0;
  let stepDuration = 0;
  let stepHeight = 0;
  let approachW = 0;
  let finishingStride = false;

  function setFeet(dt, st, guarding) {
    const yaw = root.rotation.y;
    _gf.set(Math.sin(yaw), 0, Math.cos(yaw));
    _gl.set(_gf.z, 0, -_gf.x);
    const speed = st.speed ?? 0;
    // Keep the cradle stance through the wind-up so the back foot stays put.
    const base = st.mode === 'throw' ? 1 - smooth(0.78, 1, st.throwPhase) : holdW;
    const half = 0.115 + 0.052 * alertW + 0.117 * braceW + 0.10 * kneeW + 0.052 * base + 0.135 * shieldW;
    const stride = smooth(0.06, 1.65, speed);
    const phase = st.throwPhase ?? -1;
    const roll = st.throwStyle === 'roll';
    const step = smooth(0.14, 0.46, phase) * (1 - smooth(0.78, 1, phase));
    const push = smooth(0.42, 0.68, phase) * (1 - smooth(0.75, 0.96, phase));
    approachW = damp(approachW, st.backstep ? stride : 0, 11, dt);
    for (const L of legs) {
      const support = L.side === st.kneeSide ? 0 : kneeW;
      L.home.copy(root.position).addScaledVector(_gl, L.side * (half + support * 0.075))
        .addScaledVector(_gf, L.side * (0.018 + 0.065 * base) + support * 0.105);
      L.home.y = L.ankleRest;
      if (!L.anchored || L.plant.distanceToSquared(L.home) > 1) {
        L.plant.copy(L.home);
        L.anchored = true;
      }
    }

    if (movingFoot < 0 && guarding) {
      const left = legs[0].plant.distanceTo(legs[0].home);
      const right = legs[1].plant.distanceTo(legs[1].home);
      if (Math.max(left, right) > 0.072 - stride * 0.045) {
        const sideSpeed = st.vel ? st.vel.dot(_gl) : 0;
        // Open with the leading foot, then let the trailing foot close.
        if (lastFoot >= 0 && Math.min(left, right) > 0.025) movingFoot = 1 - lastFoot;
        else if (Math.abs(left - right) < 0.02 && Math.abs(sideSpeed) > 0.12) movingFoot = sideSpeed > 0 ? 0 : 1;
        else movingFoot = left > right ? 0 : 1;
        stepTime = 0;
        stepDuration = lerp(0.26, 0.14, stride);
        stepHeight = lerp(0.022, 0.064, stride);
      }
    }
    if (movingFoot >= 0) {
      const L = legs[movingFoot];
      const prev = smooth(0, stepDuration, stepTime);
      stepTime += dt;
      const u = Math.min(1, stepTime / stepDuration);
      const progress = smooth(0, 1, u);
      // Interpolate the remaining arc from the current position so a change
      // of direction or a braking step cannot pull the boot backwards.
      L.plant.lerp(L.home, (progress - prev) / Math.max(1 - prev, 1e-6));
      L.plant.y = L.ankleRest + stepHeight * Math.sin(Math.PI * progress);
      if (u >= 1) {
        lastFoot = movingFoot;
        movingFoot = -1;
      }
    } else if (speed < 0.04) {
      lastFoot = -1;
    }

    for (let i = 0; i < legs.length; i++) {
      const L = legs[i];
      // Keep a safe base even on a sudden reversal. Limit the distance the
      // hips can travel past a support leg before the other foot comes down.
      _vd.subVectors(L.plant, L.home);
      const lat = _vd.dot(_gl);
      const fwd = _vd.dot(_gf);
      const limit = 0.048 + 0.045 * stride;
      const reach = 0.052 + 0.14 * approachW;
      L.plant.addScaledVector(_gl, clamp(lat, -limit, limit) - lat)
        .addScaledVector(_gf, clamp(fwd, -reach, reach) - fwd);
      if (speed < 0.04 && movingFoot !== i) L.plant.lerp(L.home, 1 - Math.exp(-dt * 10));
      _footPos[i].lerp(L.plant, stanceW);
      _qa.setFromAxisAngle(UP, yaw + L.side * 0.17).multiply(L.qF0);
      // Plant the left boot before the swing. Keep the rear toes grounded
      // as the heel rises, then let the lead foot step back into guard.
      if (step > 0 && i === 0) {
        _footPos[i].addScaledVector(_gf, step * (roll ? 0.34 : 0.26));
        _footPos[i].y += 0.075 * Math.sin(Math.PI * step);
      } else if (push > 0 && i === 1) {
        const pitch = push * (roll ? 0.53 : 0.38);
        _footPos[i].y += 0.14 * Math.sin(pitch);
        _footPos[i].addScaledVector(_gf, 0.14 * (1 - Math.cos(pitch)));
        _qa.premultiply(_qb.setFromAxisAngle(_gl, pitch));
      }
      _footQ[i].slerp(_qa, stanceW);
      // Give the IK solver a stable bend plane, independent of any residual
      // foot locking in the shared locomotion rig.
      poseLegFK(L, 0.38, 0.72, -0.72, 0.10, stanceW);
      solveLeg(L, _footPos[i], _footQ[i]);
    }
  }

  // Preserve the final receiving pose while the arms open for a throw or
  // brace a fall. The mixer underneath would otherwise show its idle hands
  // for one frame when the IK target disappears.
  const releasePose = arms.flatMap(A => [A.clavicle, A.upper, A.fore, A.hand,
    ...A.fingers.map(fg => fg.b)]).map(b => ({ b, q: b.quaternion.clone() }));
  let lastMode = '';
  let releaseTime = 1;
  function snapFeet() {
    lastMode = '';
    releaseTime = 1;
    relaxedW = alertW = braceW = kneeW = diveW = recoilW = slumpW = holdW = pickupW = throwW = shieldW = 0;
    dropCur = leanCur = bankCur = pitchCur = rollCur = liftCur = 0;
    torsoYaw = torsoPitch = torsoRoll = standUpBend = 0;
    lookYaw = lookPitch = 0;
    stanceW = approachW = 0;
    finishingStride = false;
    kneelTime = 0;
    movingFoot = lastFoot = -1;
    for (const L of legs) L.anchored = false;
    fingerCurl = 0.26;
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    restoreExtra();
    baseRig.snapFeet();
  }

  // Apply model tilt/roll while pivoting smoothly around hips AND dropping the resting
  // floor height from standing (pivotY ~0.87m) to side-lying on grass (~0.24m) so a low
  // collapse/slide lies ON the grass instead of levitating at 0.87m!
  function applyBodyPivot(pitch, roll, liftY, getUp) {
    model.rotation.x += pitch;
    model.rotation.z += roll;
    const horiz = clamp(Math.max(Math.abs(Math.sin(roll)), Math.abs(Math.sin(pitch))), 0, 1);
    // Keep the pelvis low while sitting up. The supporting hand and
    // feet take the weight before the legs straighten.
    const floorHipY = getUp > 0
      ? 0.24 + 0.23 * smooth(0.32, 0.64, getUp) + (pivotY - 0.47) * smooth(0.62, 0.98, getUp)
      : lerp(pivotY, 0.24, horiz);
    _pivot.set(0, pivotY, 0);
    _vd.copy(_pivot).applyEuler(model.rotation);
    model.position.set(-_vd.x, floorHipY + liftY - _vd.y, -_vd.z);
    root.updateMatrixWorld(true);
    model.getWorldQuaternion(_qm);
    _qmi.copy(_qm).invert();
  }

  function update(dt, st = {}) {
    const mode = st.mode || 'relaxed';
    if (mode !== lastMode && (mode === 'knockback' || mode === 'throw')) {
      for (const { b, q } of releasePose) q.copy(b.quaternion);
      releaseTime = 0;
    }
    releaseTime += dt;
    lastMode = mode;
    // Reset extra layers before baseRig runs mixer.update().
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    restoreExtra();

    const rawSpeed = st.speed ?? 0;
    const isGuardMode = mode === 'alert' || mode === 'brace' || mode === 'guard';
    const rise = mode === 'rise' ? st.rise : 0;
    const secure = st.secure ?? 0;
    const lateral = rise > 0 && st.diveStyle !== 'two_high';
    const kneeling = mode === 'knee_scoop' || mode === 'pickup';
    const fall = st.fall ?? 0;
    const getUp = st.getUp ?? 0;
    const onBack = fall > 0 || getUp > 0;
    const throwing = mode === 'throw';
    const rolling = throwing && st.throwStyle === 'roll';
    const throwPhase = throwing ? st.throwPhase : 0;
    const wind = smooth(0, 0.40, throwPhase) * (1 - smooth(0.45, 0.70, throwPhase));
    const drive = smooth(0.37, 0.69, throwPhase) * (1 - smooth(0.76, 1, throwPhase));
    const bend = rolling ? smooth(0.08, 0.62, throwPhase) * (1 - smooth(0.70, 1, throwPhase)) : 0;
    const setMode = rise > 0 || throwing || st.backstep || (mode === 'hold' && rawSpeed < 0.08)
      || onBack || isGuardMode || mode === 'relaxed' || kneeling || mode === 'gather' || mode === 'water_shield';
    // The keeper handles all set-position footwork, including small forward
    // and diagonal corrections. Only a genuine run uses the locomotion clips.
    // Keep the last walking step alive under the kneel. Switching to
    // idle on the first frame would snap a raised boot to the ground.
    if (!kneeling) finishingStride = mode === 'run';
    const baseSpeed = setMode && !finishingStride && !baseRig.kicking ? 0 : rawSpeed;
    baseRig.update(dt, {
      speed: baseSpeed,
      vel: st.vel ?? null,
      yawRate: setMode ? 0 : (st.yawRate ?? 0),
      accelFwd: setMode ? 0 : (st.accelFwd ?? 0),
      accelSide: setMode ? 0 : (st.accelSide ?? 0),
      look: null,
      carrying: false,
      touching: false,
    });

    // The source gait clips key different finger chains on each side.
    // Start both gloves from the same neutral pose *after* the mixer,
    // preserving the swinging forearms and a straight, relaxed wrist.
    for (const A of arms) {
      A.hand.quaternion.copy(A.restHandQ);
      for (const fg of A.fingers) fg.b.quaternion.copy(fg.restQ);
    }

    // Protect the ENTIRE 0..0.64s kick cycle (including follow-through after KICK_LAND)
    // so ready/guard overlays never blend awkwardly on top of the player kick animation.
    const kicking = baseRig.kickTime >= 0;
    const isMoving = clamp(st.moveFactor ?? 0, 0, 1);

    stanceW = damp(stanceW, !kicking && setMode ? 1 : 0, 14, dt);
    if (!setMode || kicking) {
      movingFoot = lastFoot = -1;
      for (const L of legs) L.anchored = false;
    }

    // Three natural goalkeeper alertness tiers + one-knee K-barrier scoop (Photo 4) + dives.
    relaxedW = damp(relaxedW, !kicking && mode === 'relaxed' ? 1 : 0, 6.5, dt);
    alertW = damp(alertW, !kicking && (mode === 'alert' || mode === 'guard') ? 1 : 0, 8.5, dt);
    braceW = damp(braceW, !kicking && mode === 'brace' ? 1 : 0, 11, dt);
    // Ease into the drop from zero velocity. An exponential alone produces
    // its biggest angular change on the very first frame of the kneel.
    if (!kicking && kneeling) {
      kneelTime += dt;
      kneeW = Math.min(smooth(0, 0.21, kneelTime), damp(kneeW, st.scoop ?? 1, 24, dt));
    } else {
      kneelTime = 0;
      kneeW = damp(kneeW, 0, 12, dt);
    }
    // Blend arm toward IK target smoothly: ramp diveW briskly so arms open cleanly without mid-blend folding.
    const extension = mode === 'dive' ? 1 : rise ? 1 - smooth(.08, .68, rise) : 0;
    diveW = damp(diveW, extension, 26, dt);
    recoilW = damp(recoilW, mode === 'knockback' || mode === 'recover' ? (st.recoilAmount ?? 1) : 0, 16, dt);
    slumpW = damp(slumpW, mode === 'slump' ? 1 : 0, 9, dt);
    holdW = damp(holdW, mode === 'hold' || mode === 'gather' || secure ? 1 : 0, 14, dt);
    pickupW = damp(pickupW, mode === 'pickup' ? 1 : 0, 14, dt);
    throwW = damp(throwW, mode === 'throw' ? 1 : 0, 16, dt);
    shieldW = damp(shieldW, mode === 'water_shield' ? 1 : 0, 14, dt);
    const shieldPhase = clamp(st.shieldPhase ?? 0, 0, 1);
    const shieldPush = smooth(0.48, 0.68, shieldPhase);

    // Subtle athletic spring-bounce on the balls of the feet only when tense (brace & planted).
    const time = st.time ?? 0;
    // Weight moves between planted cleats. Breathing, scanning and
    // anticipation overlap at different periods for the two keepers.
    const planted = 1 - smooth(.08, 1.1, rawSpeed);
    const inhale = Math.sin(2.18 * time + .21 * Math.sin(.9 * time));
    const shift = planted * (relaxedW * .009 * Math.sin(1.32 * time)
      + alertW * .014 * Math.sin(2.18 * time) + braceW * .011 * Math.sin(3.67 * time));
    const pulse = .5 + .5 * Math.sin(time * 6.1 + .47 * Math.sin(time * 1.3));
    const braceBounce = planted * (braceW * pulse * .014 + (relaxedW + alertW) * (.006 + .005 * inhale));
    const cushion = st.cushion ?? 0;
    const lowReach = (st.gloveReach ?? 0) * (1 - smooth(.53, 1.1, st.handTarget?.y ?? 1.1));
    const shufW = isGuardMode ? smooth(0.15, 2.6, rawSpeed) : 0;
    const targetDrop = kicking
      ? 0
      : kneeW * 0.415
        + alertW * 0.045 * (1 - shufW * 0.3)
        + braceW * 0.135 * (1 - shufW * 0.25)
        + braceBounce + .095 * lowReach + .046 * cushion
        + slumpW * 0.04
        + shieldW * lerp(0.19, 0.12, shieldPush);
    dropCur = damp(dropCur, Math.max(0, targetDrop), kneeling ? 23 : 12, dt);

    const targetLean = kicking
      ? 0
      : kneeW * 0.86
        + alertW * 0.04
        + braceW * 0.115 + .17 * lowReach + .09 * cushion
        + relaxedW * (.024 + .012 * inhale) + alertW * (.028 + .013 * inhale)
        + slumpW * 0.18
        + shieldW * lerp(-0.08, 0.15 * (1 - smooth(0.72, 1, shieldPhase)) + 0.05, shieldPush);
    leanCur = damp(leanCur, targetLean, kneeling ? 23 : 10, dt);

    const targetBank = st.bank ?? 0;
    bankCur = damp(bankCur, targetBank, 12, dt);

    // Body pitch/roll/lift for physics-driven dives, knockbacks, and get-up.
    const tPitch = st.bodyPitch ?? 0;
    const tRoll = st.bodyRoll ?? 0;
    // Keep the hip loaded over the near knee as the torso rotates back
    // upright. The last part of the rise transfers support to both boots.
    const load = smooth(.23, .65, rise) * (1 - smooth(.62, .98, rise));
    const tLift = (st.bodyLift ?? 0) - load * (lateral ? .32 : .105);
    pitchCur = damp(pitchCur, tPitch, st.bodyRate ?? 14, dt);
    rollCur = damp(rollCur, tRoll, st.bodyRate ?? 14, dt);
    liftCur = damp(liftCur, tLift, st.bodyRate ?? 18, dt);

    torsoYaw = damp(torsoYaw, st.torsoYaw ?? 0, 14, dt);
    torsoPitch = damp(torsoPitch, st.torsoPitch ?? 0, 14, dt);
    torsoRoll = damp(torsoRoll, st.torsoRoll ?? 0, 14, dt);
    standUpBend = damp(standUpBend, st.standUp ?? 0, 10, dt);

    // The rear leg loads first. Transfer the pelvis over the left boot,
    // with a deeper hip hinge for the ground pass. Phase drives this layer
    // directly so the release height is independent of frame rate.
    const twist = (rolling ? -0.43 : -0.86) * wind + (rolling ? 0.16 : 0.35) * drive;
    const hinge = 0.51 * bend + 0.12 * drive;
    const forward = 0.17 * drive - 0.053 * wind;
    const drop = dropCur + 0.062 * wind + 0.045 * drive + 0.26 * bend;
    const yaw = torsoYaw + twist;
    const pitch = torsoPitch + 0.36 * bend + 0.14 * drive - (rolling ? 0 : 0.11 * wind);
    const roll = torsoRoll + shift * .85 + 0.24 * bend + (rolling ? 0 : 0.10 * wind - 0.12 * drive);

    // Snapshot foot world transforms before lowering hips so planted cleats stay on turf.
    const grounded = !kicking && diveW < 0.15 && Math.abs(pitchCur) < 0.45 && Math.abs(rollCur) < 0.45 && liftCur < 0.08;
    if (grounded) {
      for (let i = 0; i < 2; i++) {
        legs[i].foot.getWorldPosition(_footPos[i]);
        legs[i].foot.getWorldQuaternion(_footQ[i]);
      }
    }

    // Whole-body pivot tilt/roll & lift.
    applyBodyPivot(pitchCur, rollCur + bankCur, liftCur, getUp);

    // Spine lean, slump, recoil whip, and throw twist.
    if (throwing || Math.abs(leanCur + torsoPitch + standUpBend) > 1e-4 || Math.abs(torsoYaw) > 1e-4 || Math.abs(torsoRoll) > 1e-4) {
      rotBody(hips, Y, yaw * 0.42);
      // Hinge at the hips so both gloves can meet the turf in front of
      // the support knee without stretching the elbows or hunching the neck.
      rotBody(hips, X, kneeW * 0.48 + hinge);
      const totalPitch = leanCur - kneeW * 0.38 + pitch + standUpBend * 0.5;
      for (const s of spine) {
        rotBody(s, X, totalPitch / 3);
        rotBody(s, Y, (yaw * 0.58) / 3);
        rotBody(s, Z, roll / 3);
      }
    }

    // Head droop on conceded goal.
    if (slumpW > 1e-3) {
      for (const A of arms) {
        rotBody(A.clavicle, Z, -A.side * 0.16 * slumpW);
      }
    }

    // Horizon-referenced natural neck & head gaze (counter-cancels spine lean, enforces viewing cone).
    if (!kicking) {
      const biasPitch = st.headPitchBias ?? (slumpW > 0.3 ? 0.26 * slumpW : kneeling ? 0.42 * kneeW : 0);
      let wantYaw = 0;
      let wantPitch = biasPitch;
      if (st.look && mode !== 'knockback' && mode !== 'recover' && slumpW < 0.5) {
        // Horizontal forward direction of the torso/body (world plane).
        _f.set(0, 0, 1).applyQuaternion(_qm).setY(0);
        if (_f.lengthSq() < 1e-6) _f.set(0, 0, 1);
        _f.normalize();
        head.getWorldPosition(_va);
        _vb.subVectors(st.look, _va);
        const dist = Math.hypot(_vb.x, _vb.z);
        const fwdDot = _vb.x * _f.x + _vb.z * _f.z;
        const leftDot = _vb.x * _f.z - _vb.z * _f.x;
        const yawAng = Math.atan2(leftDot, fwdDot);
        // Full tracking inside ±68°, fading smoothly to 0 by ±98° so the head never twists behind the back.
        const coneW = 1 - smooth(1.18, 1.72, Math.abs(yawAng));
        const distW = st.lookDistW ?? (1 - smooth(12, 22, dist));
        const gW = coneW * distW * (st.lookWeight ?? 1);
        wantYaw = clamp(yawAng, -0.85, 0.85) * gW;
        const pitchTo = Math.atan2(-_vb.y, Math.max(dist, 0.35));
        const maxDown = kneeling ? 0.54 : mode === 'run' ? 0.34 : mode === 'dive' ? 0.28 : 0.16;
        wantPitch = lerp(biasPitch, clamp(pitchTo * 0.58, -0.26, maxDown), gW);
      }
      lookYaw = damp(lookYaw, wantYaw, 6.8, dt);
      lookPitch = damp(lookPitch, wantPitch, 8.5, dt);

      // Lift head slightly off the grass during horizontal dives (matches Photos 1, 2, 3).
      if (diveW > 0.05 && Math.abs(rollCur) > 0.35) {
        const liftRoll = -rollCur * 0.42 * diveW;
        rotBody(neck, Z, liftRoll * 0.42);
        rotBody(head, Z, liftRoll * 0.58);
      }
      // Compute current head forward pitch in world space so spine lean never hunches the head down.
      head.getWorldQuaternion(_qa).multiply(headBindInverse);
      _vd.copy(Z).applyQuaternion(_qa);
      const curPitch = Math.asin(clamp(-_vd.y, -1, 1));
      const pitchFix = clamp(lookPitch - curPitch, -0.75 - 0.22 * bend, 0.75);
      _lt.set(0, 0, 1).applyQuaternion(_qm).setY(0);
      if (_lt.lengthSq() < 1e-6) _lt.set(0, 0, 1);
      _lt.normalize();
      _lt.crossVectors(UP, _lt).normalize(); // world horizontal left axis
      for (const [b, share] of [[neck, 0.35], [head, 0.65]]) {
        _qa.setFromAxisAngle(UP, (lookYaw - twist * 0.84) * share);
        _qb.setFromAxisAngle(_lt, pitchFix * share);
        rotWorld(b, _qa.multiply(_qb));
      }
    }

    // Lower hips for crouch/brace/knee-scoop, then solve legs cleanly.
    const solveGuardFeet = grounded && stanceW > 0.005;
    if ((grounded || onBack) && (drop > 1e-4 || solveGuardFeet)) {
      if (drop > 1e-4) {
        hips.getWorldPosition(_va);
        _va.add(_vb.set(shift + 0.044 * drive - 0.05 * wind, -drop, forward).applyQuaternion(root.quaternion));
        hips.parent.worldToLocal(_va);
        hips.position.copy(_va);
        hips.updateMatrixWorld(true);
      }
      if (solveGuardFeet) {
        setFeet(dt, st, st.backstep || isGuardMode);
        if (kneeW > 0.001) {
          const kneelingLeg = legs[st.kneeSide === 1 ? 0 : 1];
          poseLegFK(kneelingLeg, 0.14, 1.66, 0.76, 0.20, kneeW);
          // Ground the knee before solving the palms in world space. A
          // late floor correction used to lift both gloves above rollers.
          const lift = 0.085 - kneelingLeg.shin.getWorldPosition(_va).y;
          if (lift > 0) {
            model.position.y += lift;
            model.updateMatrixWorld(true);
            const support = st.kneeSide === 1 ? 1 : 0;
            solveLeg(legs[support], _footPos[support], _footQ[support]);
          }
        }
      } else {
        for (let i = 0; i < 2; i++) {
          const L = legs[i];
          // Never forcibly glue a mid-swing foot down during forward/backward running; only pin planted feet.
          if (grounded && baseRig.feet[i].planted) {
            _footPos[i].y = Math.max(_footPos[i].y, L.ankleRest);
            solveLeg(L, _footPos[i], _footQ[i]);
          }
        }
      }
    }

    // Grass stamps must use the actual support foot rather than the shared
    // idle clip's foot contacts underneath the keeper layer.
    if (solveGuardFeet && setMode) {
      for (let i = 0; i < legs.length; i++) {
        const foot = baseRig.feet[i];
        const L = legs[i];
        L.foot.getWorldPosition(foot.pos);
        foot.planted = foot.pos.y < L.ankleRest + 0.012 && !(L.side === st.kneeSide && kneeW > 0.4);
        foot.pos.y = 0;
        foot.yaw = root.rotation.y + L.side * 0.17;
      }
    }

    // Explicit biomechanical dive leg poses matching real goalkeeper reference photos!
    if (diveW > 0.05) {
      const diveDir = st.diveSide ?? 1; // +1 = diving left, -1 = diving right
      const style = st.diveStyle || 'full_parry';
      for (const L of legs) {
        const isBottom = L.side === diveDir;
        if (style === 'mid_catch') {
          // Photo 1: mid-air two-hand catch — BOTH knees bent back compactly (~95-105°).
          poseLegFK(L, isBottom ? 0.18 : 0.38, isBottom ? 1.62 : 1.75, 0.42, 0.14, diveW);
        } else if (style === 'low_collapse') {
          // Photo 3: low ground collapse — bottom knee bent forward on grass, top leg stretched back!
          if (isBottom) poseLegFK(L, 0.72, 1.65, 0.35, 0.12, diveW);
          else poseLegFK(L, -0.16, 0.32, 0.48, 0.16, diveW);
        } else if (style === 'two_high') {
          // Compact vertical hop for two-hand overhead parry.
          poseLegFK(L, 0.24, 0.56, 0.32, 0.10, diveW);
        } else {
          // Photo 2 ('full_parry'): flying full stretch — BOTH legs extended long & scissored behind!
          if (isBottom) poseLegFK(L, 0.08, 0.34, 0.52, 0.04, diveW);
          else poseLegFK(L, -0.18, 0.18, 0.55, 0.20, diveW);
        }
      }
    }

    if (lateral) {
      const tuck = smooth(.12, .52, rise) * (1 - smooth(.62, .97, rise));
      for (const L of legs) {
        const down = L.side === st.diveSide;
        poseLegFK(L, down ? .43 : 1.28, down ? 1.96 : 1.56, down ? .68 : .25, .18, tuck);
      }
    }

    // Fold the hips on impact, tuck a foot under the body as it rolls
    // upright, then transfer weight into the planted-leg IK.
    if (onBack) {
      const tuck = smooth(0.08, 0.53, getUp);
      const swing = Math.sin(Math.PI * fall);
      const w = recoilW * (1 - smooth(0.50, 0.72, getUp));
      for (const L of legs) {
        const near = L.side === st.recoilSide;
        const hip = lerp(near ? 0.61 : 0.36, near ? 1.6 : 1.92, tuck);
        const knee = lerp(near ? 1.13 : 0.76, near ? 2.36 : 1.98, tuck);
        poseLegFK(L, hip + 0.32 * swing, knee, -0.24, 0.18 + 0.16 * tuck, w);
      }
    } else if (recoilW > 0.05 && st.recoilLegs) {
      const k = recoilW * st.recoilLegs;
      rotBody(legs[0].thigh, X, -0.45 * k);
      rotBody(legs[0].shin, X, 0.55 * k);
      rotBody(legs[1].thigh, X, 0.2 * k);
      rotBody(legs[1].shin, X, 0.35 * k);
    }

    // Build body basis vectors for local-space hand IK targets.
    _f.set(0, 0, 1).applyQuaternion(_qm).normalize();
    _up.set(0, 1, 0).applyQuaternion(_qm).normalize();
    _lt.crossVectors(_up, _f).normalize(); // keeper's left (+x in bind pose)
    hips.getWorldPosition(_hip);
    spine[2].getWorldPosition(_chest);

    const ballTarget = st.handTarget || null;
    if (secure && ballTarget) {
      // Follow the posed chest through the roll, then meet the standing
      // cradle exactly. Both palm solves and the live ball share one point.
      _va.copy(_chest).addScaledVector(_f, .335).addScaledVector(_up, -.04);
      _vb.set(0, 1.18, .235).applyQuaternion(root.quaternion).add(root.position);
      _va.lerp(_vb, smooth(.68, 1, rise));
      _va.y = Math.max(.225, _va.y);
      ballTarget.lerp(_va, secure);
    }
    const leadSide = st.diveSide ?? 1;

    // Arm IK weights & targets per state.
    if (!kicking) {
      let desiredCurl = 0.26;
      const chestC = _chest;

      // 1. Alert / Brace guard arms: relaxed Idle_Loop handles far idle naturally with zero arm popping.
      const readyBlend = clamp(alertW + braceW, 0, 1);
      if (readyBlend > 0.005 && diveW < 0.5 && holdW < 0.5 && pickupW < 0.5 && throwW < 0.5 && recoilW < 0.4 && slumpW < 0.6 && shieldW < 0.5) {
        const tense = clamp(braceW / Math.max(readyBlend, 1e-4), 0, 1);
        const w = readyBlend * (1 - clamp(diveW * 1.4 + holdW + pickupW + throwW + recoilW * 1.2 + slumpW + shieldW, 0, 1));
        const spread = lerp(.285, .36, tense) + inhale * .012;
        const fwd = lerp(.22, .32, tense) + .016 * pulse;
        const height = lerp(-0.29, -0.17, tense);
        const breath = lerp(Math.sin(time * 2.6) * 0.008, Math.sin(time * 5.8) * 0.015, tense);
        for (const A of arms) {
          const t = A.side > 0 ? _targetL : _targetR;
          t.copy(chestC)
            .addScaledVector(_lt, A.side * spread)
            .addScaledVector(_f, fwd - A.side * shift)
            .addScaledVector(_up, height + breath * .7 + shift * A.side);
          if (st.gloveReach && ballTarget) {
            const lane = clamp((ballTarget.z - root.position.z) * _lt.z, -0.33, 0.33);
            _pole.copy(chestC).addScaledVector(_lt, lane + A.side * 0.135)
              .addScaledVector(_f, 0.46);
            _pole.y = ballTarget.y + (ballTarget.y < 1.04 ? .043 : -.062);
            t.lerp(_pole, st.gloveReach);
          }
          _pole.copy(_lt).multiplyScalar(A.side * 0.9).addScaledVector(_f, -0.25).addScaledVector(_up, -0.58);
          solveArm(A, t, _pole, w * lerp(0.68, 1.0, tense), false);
          if (st.gloveReach) {
            dorsal.copy(_f).negate();
            fingersDir.copy(_up).multiplyScalar(ballTarget.y < 1.04 ? -1 : 1).addScaledVector(_lt, A.side * .22).normalize();
            orientGlove(A, w * st.gloveReach);
          }
        }
        desiredCurl = lerp(desiredCurl, lerp(0.24, 0.08, tense), w);
      }
      if (relaxedW > .01 && mode === 'relaxed') {
        // Keep the palms just clear of the shorts with elbows unlocked.
        for (const A of arms) {
          const t = A.side > 0 ? _targetL : _targetR;
          t.copy(_hip).addScaledVector(_lt, .265 * A.side)
            .addScaledVector(_f, .052 + .018 * inhale - shift * A.side)
            .addScaledVector(_up, -.012 + .009 * inhale);
          _pole.copy(_lt).multiplyScalar(A.side * .45).addScaledVector(_f, -.88);
          solveArm(A, t, _pole, relaxedW * .8, false);
        }
        desiredCurl = .18;
        if (st.cheer?.weight && st.cheer.time < 2.05) {
          // Celebrate from the goalmouth with a quick two-glove salute.
          const time = st.cheer.time;
          const w = st.cheer.weight * (1 - smooth(1.15, 2.05, time));
          for (const A of arms) {
            const t = A.side > 0 ? _targetL : _targetR;
            const lift = smooth(.05, .54, time - A.side * .06);
            t.copy(chestC).addScaledVector(_lt, A.side * (.32 + .15 * lift))
              .addScaledVector(_f, .32 - .14 * lift)
              .addScaledVector(_up, -.06 + .58 * lift + .045 * Math.sin(10 * time + A.side));
            _pole.copy(_lt).multiplyScalar(A.side).addScaledVector(_up, -.65);
            solveArm(A, t, _pole, w);
            dorsal.copy(_f).addScaledVector(_lt, A.side * .25).normalize();
            fingersDir.copy(_up);
            orientGlove(A, w * lift);
          }
          desiredCurl = lerp(.18, .94, w);
        }
      }

      // 2. Goal-conceded slump: hands droop slightly near hips/thighs.
      if (slumpW > 0.05 && holdW < 0.3 && pickupW < 0.3) {
        for (const A of arms) {
          const t = A.side > 0 ? _targetL : _targetR;
          t.copy(_hip)
            .addScaledVector(_lt, A.side * 0.25)
            .addScaledVector(_f, 0.14)
            .addScaledVector(_up, -0.18);
          _pole.copy(_lt).multiplyScalar(A.side * 0.8).addScaledVector(_f, -0.4).addScaledVector(_up, -0.3);
          solveArm(A, t, _pole, slumpW * 0.65, false);
        }
        desiredCurl = 0.25;
      }

      // Use the same two hand frames from first contact through the lift.
      const gripW = clamp(Math.max(kneeW, pickupW, mode === 'gather' ? st.gloveReach ?? 0 : 0) + holdW, 0, 1) * (1 - throwW);
      if (!secure && ballTarget && gripW > 0.001 && diveW < 0.5) {
        for (const A of arms) cupBall(A, ballTarget, kneeW, st.grip, gripW);
        desiredCurl = lerp(0.08, 0.32, st.grip);
      }

      // 5. Drive both gloves from the same phase as the weight transfer.
      if (throwing) {
        const w = 1 - smooth(0.82, 1, throwPhase);
        evalVecKeys(rolling ? ROLL_L : THROW_L, throwPhase, _ve);
        _targetL.copy(chestC).addScaledVector(_lt, _ve.x)
          .addScaledVector(_up, _ve.y).addScaledVector(_f, _ve.z);
        _pole.copy(_lt).multiplyScalar(0.82).addScaledVector(_up, rolling ? 0.12 : -0.55)
          .addScaledVector(_f, rolling ? -0.95 : -0.35);
        solveArm(arms[0], _targetL, _pole, w, false);

        evalVecKeys(rolling ? ROLL_R : THROW_R, throwPhase, _ve);
        _targetR.copy(chestC).addScaledVector(_lt, _ve.x)
          .addScaledVector(_up, _ve.y).addScaledVector(_f, _ve.z);
        if (rolling) {
          // The animation clip adds a little hip bob. Aim the wrist in
          // world height so the ball clears the turf by only a few cm.
          const low = smooth(0.58, 0.68, throwPhase) * (1 - smooth(0.68, 0.77, throwPhase));
          _targetR.y = lerp(_targetR.y, BALL_R + 0.137, low);
          _pole.copy(_lt).multiplyScalar(-0.60).addScaledVector(_f, -0.92).addScaledVector(_up, -0.35);
        } else {
          evalVecKeys(THROW_POLE_R, throwPhase, _vd);
          _pole.copy(_lt).multiplyScalar(_vd.x).addScaledVector(_up, _vd.y).addScaledVector(_f, _vd.z);
        }
        solveArm(arms[1], _targetR, _pole, w, rolling);

        // Uncup the right hand from the cradle. On a roll, the fingers turn
        // down and the palm pushes forward. Overarm, the fingers lead up.
        const open = smooth(0, 0.30, throwPhase);
        const turn = smooth(0.34, 0.68, throwPhase);
        if (rolling) {
          dorsal.copy(_lt).multiplyScalar(-1 + open).addScaledVector(_up, -0.36 + 0.62 * turn)
            .addScaledVector(_f, 0.32 - 1.32 * open).normalize();
          fingersDir.copy(_f).multiplyScalar(1 - open).addScaledVector(_up, 0.35 - 1.35 * open)
            .addScaledVector(_lt, -Math.sin(open * Math.PI) * 0.65);
        } else {
          dorsal.copy(_lt).multiplyScalar(-1 + open * 0.86)
            .addScaledVector(_up, -0.36 - 0.64 * open + 0.94 * turn)
            .addScaledVector(_f, 0.32 * (1 - open) - turn).normalize();
          fingersDir.copy(_f).multiplyScalar(1 - open).addScaledVector(_lt, -open * (1 - turn))
            .addScaledVector(_up, 0.35 * (1 - open) + turn);
        }
        fingersDir.projectOnPlane(dorsal).normalize();
        orientGlove(arms[1], w * (1 - smooth(0.68, 0.85, throwPhase)));
        desiredCurl = lerp(0.32, 0.04, smooth(0.60, 0.72, throwPhase));
      }

      // 6. Four distinct airborne / ground dive styles matching the real goalkeeper reference photos:
      //  - 'mid_catch'    (Photo 1): both arms reaching together to cup the ball mid-air;
      //  - 'full_parry'   (Photo 2): lead arm full stretch past head onto ball, top arm bracing down toward grass;
      //  - 'low_collapse' (Photo 3): flat on grass, bottom arm along turf behind ball, top arm over ball;
      //  - 'two_high'              : two-handed symmetric W-parry overhead.
      if (diveW > 0.02) {
        const w = diveW;
        const style = st.diveStyle || 'full_parry';
        const parryPush = st.parryPush ?? 0;
        const parryDir = st.parryDir || null;
        for (const A of arms) {
          const isLead = A.side === leadSide;
          const t = A.side > 0 ? _targetL : _targetR;
          if (style === 'two_high') {
            t.copy(chestC)
              .addScaledVector(_lt, A.side * 0.16)
              .addScaledVector(_f, 0.36 + parryPush * 0.14)
              .addScaledVector(_up, 0.34 + parryPush * 0.08);
            if (ballTarget) t.lerp(ballTarget, 0.28);
            _pole.copy(_lt).multiplyScalar(A.side * 0.85).addScaledVector(_f, -0.25).addScaledVector(_up, -0.4);
            solveArm(A, t, _pole, w, true);
          } else if (style === 'mid_catch') {
            // Photo 1: both arms reach cleanly forward-outward together cupping the ball (bottom under, top over).
            t.copy(chestC)
              .addScaledVector(_up, 0.46)
              .addScaledVector(_f, 0.40)
              .addScaledVector(_lt, isLead ? A.side * 0.14 : -leadSide * 0.14);
            if (ballTarget) {
              _ve.copy(ballTarget).addScaledVector(_lt, isLead ? A.side * 0.11 : -leadSide * 0.11);
              t.lerp(_ve, 0.35);
            }
            // Keep both hands proud in front of shoulder so elbows stay ~105-135° like Photo 1.
            A.upper.getWorldPosition(_va);
            _vd.subVectors(t, _va);
            const minReach = (A.la + A.lb) * 0.72;
            if (_vd.length() < minReach && _vd.lengthSq() > 1e-6) {
              t.copy(_va).addScaledVector(_vd.normalize(), minReach);
            }
            _pole.copy(_f).multiplyScalar(-0.35).addScaledVector(_lt, A.side * 0.72).addScaledVector(_up, -0.25);
            solveArm(A, t, _pole, w, isLead);
          } else if (style === 'low_collapse') {
            // Photo 3: lying flat ON the grass (hips.y ~0.24) — bottom arm along turf behind ball,
            // top arm reaching forward over top of ball to smother/tip.
            if (isLead) {
              t.copy(chestC)
                .addScaledVector(_up, 0.48)
                .addScaledVector(_f, 0.34 + parryPush * 0.12)
                .addScaledVector(_lt, A.side * 0.14);
              if (ballTarget) {
                t.lerp(_ve.copy(ballTarget), 0.5);
                t.y = clamp(t.y, 0.14, 0.34);
              }
            } else {
              t.copy(chestC)
                .addScaledVector(_up, 0.42)
                .addScaledVector(_f, 0.36 + parryPush * 0.08)
                .addScaledVector(_lt, -leadSide * 0.14);
              if (ballTarget) {
                t.lerp(_ve.copy(ballTarget).addScaledVector(UP, 0.14), 0.42);
                t.y = clamp(t.y, 0.24, 0.48);
              }
            }
            if (parryDir && parryPush > 0.01) t.addScaledVector(parryDir, parryPush * 0.12);
            _pole.copy(_f).multiplyScalar(-0.35).addScaledVector(UP, isLead ? 0.1 : 0.55).addScaledVector(_lt, A.side * 0.5);
            solveArm(A, t, _pole, w, isLead);
          } else {
            // Photo 2 ('full_parry'): flying horizontal full stretch!
            // Diving-side arm stretches full out past head into the ball;
            // top/trailing arm extends down-forward toward the grass ready to break the fall!
            if (isLead) {
              A.upper.getWorldPosition(_va);
              if (ballTarget) {
                _ve.subVectors(ballTarget, _va);
                if (_ve.lengthSq() < 1e-4) _ve.copy(_up);
                _ve.normalize();
                _vd.copy(_up).multiplyScalar(0.88).addScaledVector(_lt, A.side * 0.18).addScaledVector(_f, 0.22).normalize();
                _ve.lerp(_vd, 0.48).normalize();
                t.copy(_va).addScaledVector(_ve, (A.la + A.lb) * 0.94);
              } else {
                t.copy(chestC)
                  .addScaledVector(_lt, A.side * 0.16)
                  .addScaledVector(_f, 0.22 + parryPush * 0.14)
                  .addScaledVector(_up, 0.66 + parryPush * 0.08);
              }
              if (parryDir && parryPush > 0.01) t.addScaledVector(parryDir, parryPush * 0.15);
              _pole.copy(_f).multiplyScalar(-0.4).addScaledVector(_lt, A.side * 0.65).addScaledVector(_up, -0.2);
              solveArm(A, t, _pole, w, true);
            } else {
              // Photo 2 landing arm: angled down-forward toward the turf with open palm!
              t.copy(chestC)
                .addScaledVector(_f, 0.28)
                .addScaledVector(UP, -0.34)
                .addScaledVector(_up, 0.12);
              t.y = Math.max(t.y, 0.14);
              _pole.copy(_f).multiplyScalar(-0.45).addScaledVector(UP, 0.45).addScaledVector(_lt, A.side * 0.55);
              solveArm(A, t, _pole, w, false);
            }
          }
        }
        desiredCurl = style === 'mid_catch' ? 0.35 : parryPush > 0.1 ? -0.35 : -0.24;
      }

      if (st.resistGrip && ballTarget) {
        // Meet the drive without taking possession or pulling a diving
        // keeper upright. Fingers close as pressure builds.
        for (const A of arms) cupBall(A, ballTarget, 0, st.grip, st.resistGrip);
        desiredCurl = .22 * st.grip;
      }
      if (secure && ballTarget) {
        for (const A of arms) cupBall(A, ballTarget, 0, st.grip, smooth(0, .34, secure));
        desiredCurl = .32;
      }

      // Reach out to break the fall. Keep one hand on the turf while
      // the opposite arm reaches over the knees to balance the rise.
      if (onBack) {
        const sit = smooth(0.04, 0.55, getUp);
        const push = smooth(0.45, 0.78, getUp);
        _gf.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
        _gl.set(_gf.z, 0, -_gf.x);
        for (const A of arms) {
          const support = A.side === st.recoilSide;
          const t = A.side > 0 ? _targetL : _targetR;
          const lift = support ? push : sit;
          t.copy(_hip)
            .addScaledVector(_gl, A.side * lerp(0.56, 0.27, lift))
            .addScaledVector(_gf, lerp(-0.36, 0.38, lift));
          const plant = fall * (1 - lift);
          if (support) {
            t.addScaledVector(_gf, 0.44 * sit * plant).addScaledVector(_gl, -A.side * 0.19 * sit * plant);
          }
          t.y = lerp(chestC.y + 0.10, 0.06, plant);
          _pole.copy(_gl).multiplyScalar(0.74 * A.side).addScaledVector(_gf, -0.6).addScaledVector(UP, -0.25);
          solveArm(A, t, _pole, recoilW, true);
          // Open the glove flat for support instead of landing on a fist.
          dorsal.copy(UP);
          fingersDir.copy(_gl).multiplyScalar(A.side).addScaledVector(_gf, -0.48).normalize();
          orientGlove(A, plant);
        }
        desiredCurl = 0.05;
      } else if (recoilW > 0.02) {
        const sideBias = st.recoilSide ?? 0; // +1 hit left, -1 hit right
        for (const A of arms) {
          const t = A.side > 0 ? _targetL : _targetR;
          const hitThis = Math.max(0, sideBias * A.side);
          t.copy(chestC)
            .addScaledVector(_lt, A.side * lerp(0.55, 0.72, hitThis))
            .addScaledVector(_f, lerp(0.18, -0.22, hitThis))
            .addScaledVector(_up, lerp(0.24, 0.38, hitThis));
          _pole.copy(_f).multiplyScalar(-0.6).addScaledVector(_up, -0.35);
          solveArm(A, t, _pole, recoilW * 0.85, false);
        }
        desiredCurl = -0.22;
      }

      // 7. Water Shield cast: gather with crossed gloved forearms over the chest,
      // then thrust both open palms forward/wide to erect the curved water wall!
      if (shieldW > 0.01 && diveW < 0.4 && recoilW < 0.4) {
        const w = shieldW;
        const gather = smooth(0, 0.44, shieldPhase);
        const burst = smooth(0.48, 0.70, shieldPhase);
        const settle = smooth(0.72, 1.0, shieldPhase);
        for (const A of arms) {
          const t = A.side > 0 ? _targetL : _targetR;
          // Crossed X-guard during gather -> commanding wide double-palm thrust at burst!
          const lat = lerp(A.side * 0.24, lerp(-A.side * 0.045, A.side * lerp(0.46, 0.40, settle), burst), gather);
          const fwd = lerp(0.24, lerp(0.25 + A.side * 0.035, lerp(0.54, 0.44, settle), burst), gather);
          const upOff = lerp(-0.18, lerp(0.02 + A.side * 0.03, lerp(0.09, 0.03, settle), burst), gather);
          t.copy(chestC)
            .addScaledVector(_lt, lat)
            .addScaledVector(_f, fwd)
            .addScaledVector(_up, upOff);
          _pole.copy(_lt).multiplyScalar(A.side * lerp(0.85, 0.96, burst))
            .addScaledVector(_f, lerp(-0.35, -0.42, burst))
            .addScaledVector(_up, lerp(-0.62, -0.34, burst));
          solveArm(A, t, _pole, w, burst > 0.2);
          // Turn open palms directly forward (+_f) on burst like bending a wall of water!
          dorsal.copy(_f).multiplyScalar(-1).addScaledVector(_lt, A.side * 0.14).normalize();
          fingersDir.copy(_up).addScaledVector(_lt, A.side * 0.22).normalize();
          orientGlove(A, w * burst);
        }
        desiredCurl = lerp(0.42, -0.28, burst);
      }

      if (mode === 'run') desiredCurl = 1.04;
      fingerCurl = damp(fingerCurl, desiredCurl, 18, dt);
      for (const A of arms) applyFingerCurl(A, fingerCurl);
    }

    if (releaseTime < 0.17) {
      const weight = 1 - smooth(0, mode === 'throw' ? 0.12 : 0.17, releaseTime);
      for (const { b, q } of releasePose) b.quaternion.slerp(q, weight);
    }

    // Clamp model floor so dives, knee scoops and knockback tumbles never sink through the pitch.
    root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const b of [hips, spine[2], head, arms[0].hand, arms[1].hand, legs[0].shin, legs[1].shin, legs[0].foot, legs[1].foot]) {
      const y = b.getWorldPosition(_va).y;
      if (y < minY) minY = y;
    }
    if (minY < 0.085) {
      model.position.y += 0.085 - minY;
      if (secure) ballTarget.y += (0.085 - minY) * secure;
      root.updateMatrixWorld(true);
    }
  }

  function getHandPos(side, out = new THREE.Vector3()) {
    const A = side > 0 ? arms[0] : arms[1];
    A.hand.getWorldPosition(_va);
    A.middle01.getWorldPosition(_vb);
    return out.copy(_va).lerp(_vb, 0.65);
  }

  function getThrowBallPos(out) {
    const hand = arms[1];
    hand.hand.getWorldQuaternion(_qa).multiply(_qb.copy(hand.bindHandQ).invert());
    dorsal.copy(Y).applyQuaternion(_qa);
    return getHandPos(-1, out).addScaledVector(dorsal, -BALL_R - 0.03);
  }

  // Live world-space body & glove capsules matching the actual posed skeleton.
  const _cTemp = new THREE.Vector3();
  function getCapsules(out = []) {
    out.length = 0;
    root.updateMatrixWorld(true);
    const push = (ax, ay, az, bx, by, bz, r, zone, side = 0) => {
      out.push({ ax, ay, az, bx, by, bz, r, zone, side });
    };
    const seg = (b0, b1, r, zone, side = 0) => {
      b0.getWorldPosition(_va);
      b1.getWorldPosition(_vb);
      push(_va.x, _va.y, _va.z, _vb.x, _vb.y, _vb.z, r, zone, side);
    };

    // Torso (slightly generous width for chest/shoulder blocking surface).
    seg(hips, spine[2], 0.22, 'torso', 0);
    // Shoulders span.
    arms[0].upper.getWorldPosition(_va);
    arms[1].upper.getWorldPosition(_vb);
    push(_va.x, _va.y, _va.z, _vb.x, _vb.y, _vb.z, 0.16, 'torso', 0);
    // Head.
    neck.getWorldPosition(_va);
    head.getWorldPosition(_vb);
    _cTemp.subVectors(_vb, _va).normalize();
    _vb.addScaledVector(_cTemp, 0.11);
    push(_va.x, _va.y, _va.z, _vb.x, _vb.y, _vb.z, 0.15, 'head', 0);
    // Arms & padded gloves.
    for (const A of arms) {
      seg(A.upper, A.fore, 0.095, 'arm', A.side);
      seg(A.fore, A.hand, 0.11, 'arm', A.side);
      A.hand.getWorldPosition(_va);
      A.middle01.getWorldPosition(_vb);
      _cTemp.subVectors(_vb, _va).normalize();
      _vb.copy(_va).addScaledVector(_cTemp, A.handLen);
      push(_va.x, _va.y, _va.z, _vb.x, _vb.y, _vb.z, 0.165, 'glove', A.side);
    }
    // Legs.
    for (const L of legs) {
      seg(L.thigh, L.shin, 0.115, 'leg', L.side);
      seg(L.shin, L.foot, 0.10, 'leg', L.side);
    }
    return out;
  }

  return {
    update,
    kick: baseRig.kick,
    snapFeet,
    getHandPos,
    getThrowBallPos,
    getCapsules,
    feet: baseRig.feet,
    api: baseRig.api,
    KICK_HIT: baseRig.KICK_HIT,
    get kicking() {
      return baseRig.kicking;
    },
    get kickTime() {
      return baseRig.kickTime;
    },
    get kickFired() {
      return baseRig.kickFired;
    },
    get gait() {
      return baseRig.gait;
    },
  };
}
