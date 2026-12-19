import * as THREE from 'three';
import { createRig } from './rig.js';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;

export function createOutfieldRig({ root, model, clips }) {
  const baseRig = createRig({ root, model, clips });
  const bone = (name) => {
    const b = model.getObjectByName(name);
    if (!b) throw new Error('missing bone ' + name);
    return b;
  };
  const hips = bone('DEF-hips');
  const spine = bone('DEF-spine003');
  const neck = bone('DEF-neck');
  const head = bone('DEF-head');
  const arms = [1, -1].map((side) => {
    const s = side > 0 ? 'L' : 'R';
    return { side, upper: bone(`DEF-upper_arm${s}`), fore: bone(`DEF-forearm${s}`), hand: bone(`DEF-hand${s}`) };
  });
  const legs = [1, -1].map((side) => {
    const s = side > 0 ? 'L' : 'R';
    return {
      side,
      thigh: bone(`DEF-thigh${s}`),
      shin: bone(`DEF-shin${s}`),
      foot: bone(`DEF-foot${s}`),
      toe: bone(`DEF-toe${s}`),
    };
  });

  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _c = new THREE.Vector3();
  const _d = new THREE.Vector3();
  const _targetDir = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _r = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _q2 = new THREE.Quaternion();
  const _parentQ = new THREE.Quaternion();
  const _actionQ = new THREE.Quaternion();
  const _yawQ = new THREE.Quaternion();
  const _euler = new THREE.Euler();

  function swingTo(b, child, dir, weight) {
    _targetDir.copy(dir).normalize();
    b.getWorldPosition(_a);
    child.getWorldPosition(_b).sub(_a).normalize();
    _q.setFromUnitVectors(_b, _targetDir);
    b.getWorldQuaternion(_q2).premultiply(_q);
    b.parent.getWorldQuaternion(_parentQ).invert();
    _q2.premultiply(_parentQ);
    b.quaternion.slerp(_q2, weight);
    b.updateMatrixWorld(true);
  }

  function poseBody(pitch, roll, weight, targetY) {
    const baseY = hips.getWorldPosition(_d).y;
    root.getWorldQuaternion(_yawQ);
    _actionQ.setFromEuler(_euler.set(pitch, 0, roll)).premultiply(_yawQ);
    hips.getWorldQuaternion(_q2).premultiply(_actionQ);
    hips.parent.getWorldQuaternion(_parentQ).invert();
    _q2.premultiply(_parentQ);
    hips.quaternion.slerp(_q2, weight);
    hips.updateMatrixWorld(true);
    hips.getWorldPosition(_a);
    _a.y = lerp(baseY, targetY, weight);
    hips.parent.worldToLocal(_a);
    hips.position.copy(_a);
    hips.updateMatrixWorld(true);
  }

  function actionPose(a) {
    const type = a.type;
    const w = clamp(a.weight ?? 1, 0, 1);
    const phase = clamp(a.phase ?? 0, 0, 1);
    const side = a.side || -1;
    const strike = type === 'standing_tackle' ? Math.sin(phase * Math.PI) : 1;
    let pitch = a.pitch ?? 0;
    let roll = a.roll ?? 0;
    let lift = 0;
    if (type === 'slide') {
      pitch = -0.38;
      roll = side * (0.68 + 0.12 * Math.sin(phase * Math.PI));
      lift = -0.22;
    } else if (type === 'standing_tackle') {
      pitch = 0.18 * strike;
      roll = side * 0.08 * strike;
    } else if (type === 'stumble') {
      pitch = 0.22 * Math.sin(phase * Math.PI * 2);
      roll = side * 0.30 * Math.sin(phase * Math.PI);
    } else if (type === 'fall') {
      const ground = smooth(phase, 0.42, 0.88);
      pitch *= 0.58 + 0.42 * ground;
      pitch += 0.10 * Math.sin(phase * Math.PI * 2) * (1 - ground);
      roll += side * 0.22 * smooth(phase, 0.22, 0.78);
      lift = -0.06 - 0.10 * ground;
    } else if (type === 'getup') {
      const turn = smooth(phase, 0, 0.28);
      const rise = smooth(phase, 0.55, 0.95);
      pitch = lerp(pitch, 0.42, turn);
      pitch = lerp(pitch, 0.08, rise);
      roll = lerp(roll, side * 0.52, turn) * (1 - rise);
      lift = -0.12 * (1 - rise);
    }
    if (type === 'slide' || type === 'fall' || type === 'getup') {
      const targetY = type === 'slide' ? 0.34 : type === 'fall' ? lerp(0.78, 0.32, smooth(phase, 0.18, 0.72)) : lerp(0.36, 0.80, smooth(phase, 0.38, 0.96));
      poseBody(pitch, roll, w, targetY);
    } else {
      model.rotation.x += pitch * w;
      model.rotation.z += roll * w;
      model.position.y += lift * w;
    }
    root.updateMatrixWorld(true);

    _f.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
    _r.set(_f.z, 0, -_f.x);
    const lead = legs.find((L) => L.side === side) || legs[1];
    const trail = lead === legs[0] ? legs[1] : legs[0];

    if (type === 'standing_tackle' || type === 'slide') {
      const slide = type === 'slide';
      const extension = slide ? 1 : strike;
      _a.copy(_f).multiplyScalar((slide ? 0.55 : 0.48) * extension).addScaledVector(_r, slide ? side * 0.18 : 0).addScaledVector(Y, slide ? -0.78 : -0.86);
      swingTo(lead.thigh, lead.shin, _a, w);
      _a.copy(_f).multiplyScalar((slide ? 0.82 : 0.62) * extension).addScaledVector(Y, slide ? -0.58 : -0.72);
      swingTo(lead.shin, lead.foot, _a, w);
      if (slide) {
        _a.copy(_f).multiplyScalar(0.38).addScaledVector(_r, side * 0.20).addScaledVector(Y, -0.86);
        swingTo(trail.thigh, trail.shin, _a, w);
        _a.copy(_f).multiplyScalar(0.10).addScaledVector(_r, -side * 0.10).addScaledVector(Y, -0.30);
        swingTo(trail.shin, trail.foot, _a, w);
      }
      for (const A of arms) {
        const brace = slide && A.side === side;
        _a.copy(_f).multiplyScalar(brace ? -0.25 : A.side === side ? -0.45 : 0.55).addScaledVector(_r, A.side * (brace ? 0.40 : 0.72)).addScaledVector(Y, brace ? -0.88 : -0.48);
        swingTo(A.upper, A.fore, _a, 0.82 * w);
        _a.copy(_f).multiplyScalar(brace ? 0.05 : -0.25).addScaledVector(Y, -0.78);
        swingTo(A.fore, A.hand, _a, 0.65 * w);
      }
    } else if (type === 'stumble') {
      for (const A of arms) {
        const swing = Math.sin(phase * Math.PI * 2 + A.side) * 0.65;
        _a.copy(_f).multiplyScalar(swing).addScaledVector(_r, A.side * 0.58).addScaledVector(Y, -0.55);
        swingTo(A.upper, A.fore, _a, 0.75 * w);
      }
    } else if (type === 'fall') {
      const brace = smooth(phase, 0.52, 0.88);
      for (const L of legs) {
        const cycle = Math.sin(phase * Math.PI + L.side * 0.8);
        _a.copy(_f).multiplyScalar(0.28 * cycle).addScaledVector(_r, L.side * 0.30).addScaledVector(Y, -0.82);
        swingTo(L.thigh, L.shin, _a, 0.78 * w);
        _a.copy(_f).multiplyScalar(-0.58 + 0.16 * cycle).addScaledVector(Y, -0.46);
        swingTo(L.shin, L.foot, _a, 0.72 * w);
      }
      for (const A of arms) {
        const flail = Math.sin(phase * Math.PI * 2 + A.side) * (1 - brace);
        _a.copy(_f).multiplyScalar(-0.25 + 0.55 * flail).addScaledVector(_r, A.side * 0.72).addScaledVector(Y, lerp(-0.25, -0.88, brace));
        swingTo(A.upper, A.fore, _a, 0.88 * w);
        _a.copy(_f).multiplyScalar(0.10).addScaledVector(Y, -0.82);
        swingTo(A.fore, A.hand, _a, 0.72 * w);
      }
    } else if (type === 'getup') {
      const rise = smooth(phase, 0.58, 0.96);
      const kneel = smooth(phase, 0.12, 0.36) * (1 - rise);
      _a.copy(_f).multiplyScalar(0.65).addScaledVector(Y, -0.76);
      swingTo(lead.thigh, lead.shin, _a, kneel * w);
      _a.copy(_f).multiplyScalar(-0.72).addScaledVector(Y, -0.38);
      swingTo(lead.shin, lead.foot, _a, kneel * w);
      _a.copy(_f).multiplyScalar(-0.25).addScaledVector(_r, trail.side * 0.22).addScaledVector(Y, -0.82);
      swingTo(trail.thigh, trail.shin, _a, 0.70 * kneel * w);
      _a.copy(_f).multiplyScalar(-0.55).addScaledVector(Y, -0.48);
      swingTo(trail.shin, trail.foot, _a, 0.65 * kneel * w);
      for (const A of arms) {
        _a.copy(_f).multiplyScalar(0.35).addScaledVector(_r, A.side * 0.45).addScaledVector(Y, -0.78);
        swingTo(A.upper, A.fore, _a, 0.85 * (1 - rise) * w);
        _a.copy(_f).multiplyScalar(0.20).addScaledVector(Y, -0.88);
        swingTo(A.fore, A.hand, _a, 0.78 * (1 - rise) * w);
      }
    }

    root.updateMatrixWorld(true);
    let floor = Infinity;
    const points = [hips, spine, neck, head, ...arms.map((A) => A.hand), ...legs.flatMap((L) => [L.shin, L.foot, L.toe])];
    for (const b of points) {
      b.getWorldPosition(_d);
      const margin = b === head ? 0.13 : b === hips || b === spine ? 0.08 : 0.035;
      floor = Math.min(floor, _d.y - margin);
    }
    if (floor < 0.025) {
      model.position.y += 0.025 - floor;
      root.updateMatrixWorld(true);
    }
  }

  function update(dt, st = {}) {
    model.position.y = 0;
    baseRig.update(dt, st);
    if (st.action && (st.action.weight ?? 1) > 0) actionPose(st.action);
    else model.position.y = 0;
  }

  function getFootContact(side, out = new THREE.Vector3()) {
    const L = legs.find((leg) => leg.side === side) || legs[1];
    L.foot.getWorldPosition(_a);
    L.toe.getWorldPosition(_b);
    return out.copy(_a).lerp(_b, 0.65);
  }

  function getCapsules(out = []) {
    out.length = 0;
    root.updateMatrixWorld(true);
    const push = (a, b, r, zone, side = 0) => {
      a.getWorldPosition(_a);
      b.getWorldPosition(_b);
      out.push({ ax: _a.x, ay: _a.y, az: _a.z, bx: _b.x, by: _b.y, bz: _b.z, r, zone, side });
    };
    push(hips, spine, 0.22, 'torso');
    push(arms[0].upper, arms[1].upper, 0.16, 'torso');
    push(neck, head, 0.15, 'head');
    for (const A of arms) {
      push(A.upper, A.fore, 0.095, 'arm', A.side);
      push(A.fore, A.hand, 0.10, 'arm', A.side);
    }
    for (const L of legs) {
      push(L.thigh, L.shin, 0.115, 'leg', L.side);
      push(L.shin, L.foot, 0.10, 'leg', L.side);
      push(L.foot, L.toe, 0.105, 'foot', L.side);
    }
    return out;
  }

  return {
    update,
    kick: baseRig.kick,
    touch: baseRig.touch,
    snapFeet() {
      model.position.y = 0;
      baseRig.snapFeet();
    },
    feet: baseRig.feet,
    api: baseRig.api,
    KICK_HIT: baseRig.KICK_HIT,
    getFootContact,
    getCapsules,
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
