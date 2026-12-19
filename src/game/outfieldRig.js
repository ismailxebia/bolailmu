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

  root.updateMatrixWorld(true);
  const _restHip = new THREE.Vector3();
  hips.getWorldPosition(_restHip);
  const pivotY = _restHip.y;

  const _a = new THREE.Vector3();
  const _b = new THREE.Vector3();
  const _d = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _pivot = new THREE.Vector3();
  const _targetDir = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _l = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _q2 = new THREE.Quaternion();
  const _parentQ = new THREE.Quaternion();
  const _rotQ = new THREE.Quaternion();
  const _rootQ = new THREE.Quaternion();
  const _rootQi = new THREE.Quaternion();

  // Rotate the entire model around its hip height (in root local space, where
  // +Z = forward, +X = left, +Y = up) so we never double-apply root.rotation.y.
  // Positive pitch tilts the torso forward (+Z); positive roll tilts toward right (-X).
  function applyBodyPivot(pitch, roll, targetHipY, weight = 1) {
    hips.getWorldPosition(_pivot);
    root.worldToLocal(_pivot);
    const baseHipY = _pivot.y;
    // The hip is already in the leaned running pose. Unrotate it before
    // applying the blended angle, so weight zero is exactly the base pose.
    _d.copy(_pivot).sub(model.position).applyQuaternion(_q.copy(model.quaternion).invert());
    const basePitch = model.rotation.x;
    const baseRoll = model.rotation.z;
    model.rotation.x = lerp(basePitch, pitch, weight);
    model.rotation.z = lerp(baseRoll, roll, weight);
    _d.applyEuler(model.rotation);
    const hipY = lerp(baseHipY, targetHipY, weight);
    model.position.set(_pivot.x - _d.x, hipY - _d.y, _pivot.z - _d.z);
    root.updateMatrixWorld(true);
  }

  function swingTo(b, child, dir, weight) {
    if (weight <= 1e-4) return;
    _targetDir.copy(dir).normalize();
    b.getWorldPosition(_a);
    child.getWorldPosition(_b).sub(_a);
    if (_b.lengthSq() < 1e-8) return;
    _b.normalize();
    _q.setFromUnitVectors(_b, _targetDir);
    b.getWorldQuaternion(_q2).premultiply(_q);
    b.parent.getWorldQuaternion(_parentQ).invert();
    _q2.premultiply(_parentQ);
    b.quaternion.slerp(_q2, weight);
    b.updateMatrixWorld(true);
  }

  // Rotate a bone around root's local axis (e.g. X to pitch neck/head toward the ball).
  function rotRootAxis(b, axis, angle) {
    if (Math.abs(angle) <= 1e-4) return;
    root.getWorldQuaternion(_rootQ);
    _rootQi.copy(_rootQ).invert();
    _rotQ.setFromAxisAngle(axis, angle).premultiply(_rootQ).multiply(_rootQi);
    b.getWorldQuaternion(_q2).premultiply(_rotQ);
    b.parent.getWorldQuaternion(_parentQ).invert();
    _q2.premultiply(_parentQ);
    b.quaternion.copy(_q2);
    b.updateMatrixWorld(true);
  }

  const floorPoints = [hips, spine, neck, head, ...arms.map((A) => A.hand), ...legs.flatMap((L) => [L.shin, L.foot, L.toe])];

  function actionPose(a) {
    const type = a.type;
    const w = clamp(a.weight ?? 1, 0, 1);
    const phase = clamp(a.phase ?? 0, 0, 1);
    const side = a.side || -1;

    _f.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
    _l.set(_f.z, 0, -_f.x); // character's LEFT (+X in root local space)
    const lead = legs.find((L) => L.side === side) || legs[1];
    const trail = lead === legs[0] ? legs[1] : legs[0];

    if (type === 'stomp') {
      // Gather over a planted left boot, raise the right knee, then
      // drive the sole down and absorb the impact through both knees.
      const rise = smooth(phase, 0.09, 0.58);
      const lift = rise * (1 - smooth(phase, 0.77, 1));
      const drive = smooth(phase, 0.73, 1);
      const load = Math.sin(Math.PI * smooth(phase, 0, 0.4));
      applyBodyPivot(0.14 + 0.15 * load - 0.20 * lift + 0.32 * drive,
        -0.1 * lift + 0.07 * drive, pivotY - 0.075 - 0.10 * load - 0.18 * drive, w);
      baseRig.poseFoot(0, -0.08, 0.16, 0, 0, w);
      baseRig.poseFoot(1, 0.04 + 0.24 * rise + 0.08 * drive, -0.18, 0.58 * lift, 0.32 * lift, w);
      rotRootAxis(spine, Y, (0.32 * lift - 0.23 * drive) * w);
      rotRootAxis(neck, X, (0.25 * lift - 0.18 * drive) * w);
      for (const arm of arms) {
        const counter = arm.side * (lift - 0.86 * drive);
        _dir.copy(_f).multiplyScalar(0.48 * counter).addScaledVector(_l, arm.side * (0.38 + 0.36 * drive))
          .addScaledVector(Y, -0.62 + 0.35 * lift);
        swingTo(arm.upper, arm.fore, _dir, w);
        _dir.copy(_f).multiplyScalar(0.66 + 0.27 * counter).addScaledVector(_l, 0.105 * arm.side)
          .addScaledVector(Y, 0.54 * lift + 0.28 * counter - 0.28);
        swingTo(arm.fore, arm.hand, _dir, w);
      }
    } else if (type === 'slide') {
      // Classic low football slide tackle: drop onto the trailing/lead-side hip,
      // chest reclined back but facing straight down the slide line, lead leg
      // extending horizontally along the turf, trail leg tucked bent underneath,
      // low-side arm bracing against the grass and opposite arm out for balance.
      const kickOut = smooth(phase, 0, 0.24);
      const settle = smooth(phase, 0.72, 1);
      const pitch = lerp(-0.96, -1.04, kickOut) + 0.08 * settle;
      const roll = -side * (0.28 + 0.06 * Math.sin(phase * Math.PI));
      const targetHipY = 0.24;
      applyBodyPivot(pitch, roll, targetHipY, w);

      // Lead leg: extend straight forward along the grass at ball height.
      const ext = lerp(0.55, 1, kickOut);
      _dir.copy(_f).multiplyScalar(0.95 * ext).addScaledVector(_l, side * 0.07).addScaledVector(Y, lerp(-0.42, -0.10, ext));
      swingTo(lead.thigh, lead.shin, _dir, w);
      _dir.copy(_f).multiplyScalar(0.97).addScaledVector(_l, side * 0.04).addScaledVector(Y, -0.16);
      swingTo(lead.shin, lead.foot, _dir, w);
      _dir.copy(_f).multiplyScalar(0.68).addScaledVector(_l, side * 0.14).addScaledVector(Y, 0.72);
      swingTo(lead.foot, lead.toe, _dir, 0.85 * w);

      // Trail leg: bent comfortably under/beside the body parallel to the turf.
      _dir.copy(_f).multiplyScalar(0.58).addScaledVector(_l, -side * 0.62).addScaledVector(Y, -0.22);
      swingTo(trail.thigh, trail.shin, _dir, w);
      _dir.copy(_f).multiplyScalar(-0.78).addScaledVector(_l, -side * 0.52).addScaledVector(Y, -0.06);
      swingTo(trail.shin, trail.foot, _dir, w);
      _dir.copy(_f).multiplyScalar(-0.45).addScaledVector(_l, -side * 0.65).addScaledVector(Y, 0.35);
      swingTo(trail.foot, trail.toe, _dir, 0.65 * w);

      // Arms: low-side arm (same side as lowered hip) braces turf behind;
      // free arm sweeps forward/outward for athletic balance.
      for (const A of arms) {
        const brace = A.side === side;
        if (brace) {
          _dir.copy(_f).multiplyScalar(-0.42).addScaledVector(_l, A.side * 0.68).addScaledVector(Y, -0.52);
          swingTo(A.upper, A.fore, _dir, 0.90 * w);
          _dir.copy(_f).multiplyScalar(-0.34).addScaledVector(_l, A.side * 0.56).addScaledVector(Y, -0.56);
          swingTo(A.fore, A.hand, _dir, 0.85 * w);
        } else {
          _dir.copy(_f).multiplyScalar(0.45).addScaledVector(_l, A.side * 0.82).addScaledVector(Y, -0.14);
          swingTo(A.upper, A.fore, _dir, 0.85 * w);
          _dir.copy(_f).multiplyScalar(0.75).addScaledVector(_l, A.side * 0.42).addScaledVector(Y, 0.16);
          swingTo(A.fore, A.hand, _dir, 0.78 * w);
        }
      }

      // Lift chin so eyes track the ball instead of staring at the sky.
      rotRootAxis(neck, X, 0.28 * w);
      rotRootAxis(head, X, 0.44 * w);
    } else if (type === 'standing_tackle') {
      const strike = Math.sin(phase * Math.PI);
      const pitch = 0.20 * strike;
      const roll = -side * 0.10 * strike;
      const targetHipY = lerp(pivotY, 0.76, strike);
      applyBodyPivot(pitch, roll, targetHipY, w);

      // Lead tackling leg pokes forward low toward the ball with soft knee bend.
      _dir.copy(_f).multiplyScalar(0.74 * strike + 0.14 * (1 - strike)).addScaledVector(_l, side * 0.08).addScaledVector(Y, -0.66);
      swingTo(lead.thigh, lead.shin, _dir, Math.max(0.25, strike) * w);
      _dir.copy(_f).multiplyScalar(0.56 * strike).addScaledVector(_l, side * 0.06).addScaledVector(Y, -0.82);
      swingTo(lead.shin, lead.foot, _dir, strike * w);
      _dir.copy(_f).multiplyScalar(0.62).addScaledVector(_l, -side * 0.62).addScaledVector(Y, 0.10);
      swingTo(lead.foot, lead.toe, _dir, 0.70 * strike * w);

      // Plant leg bends slightly forward at the hip and back at the knee to absorb weight.
      _dir.copy(_f).multiplyScalar(0.24 * strike).addScaledVector(_l, -side * 0.18).addScaledVector(Y, -0.95);
      swingTo(trail.thigh, trail.shin, _dir, 0.78 * strike * w);
      _dir.copy(_f).multiplyScalar(-0.34 * strike).addScaledVector(Y, -0.94);
      swingTo(trail.shin, trail.foot, _dir, 0.75 * strike * w);

      // Arms flare slightly out for balance.
      for (const A of arms) {
        _dir.copy(_f).multiplyScalar(A.side === side ? -0.35 : 0.42).addScaledVector(_l, A.side * 0.74).addScaledVector(Y, -0.45);
        swingTo(A.upper, A.fore, _dir, 0.78 * strike * w);
        _dir.copy(_f).multiplyScalar(A.side === side ? -0.15 : 0.55).addScaledVector(_l, A.side * 0.38).addScaledVector(Y, -0.58);
        swingTo(A.fore, A.hand, _dir, 0.65 * strike * w);
      }
    } else if (type === 'stumble') {
      const amp = clamp(a.strength ?? 1, 0.35, 1);
      const sway = Math.sin(phase * Math.PI);
      const bob = Math.sin(phase * Math.PI * 2);
      const pitch = (a.pitch ?? 0.22) * bob + 0.14 * amp * sway;
      const roll = (a.roll ?? -side * 0.22) * sway + 0.08 * amp * bob * side;
      const targetHipY = pivotY - 0.07 * amp * sway;
      applyBodyPivot(pitch, roll, targetHipY, w);

      // Quick asymmetric off-balance arm flare + chin level looking forward.
      for (const A of arms) {
        const swing = Math.sin(phase * Math.PI * 2 + A.side * 1.1) * 0.55 * amp;
        _dir.copy(_f).multiplyScalar(swing + 0.12).addScaledVector(_l, A.side * lerp(0.45, 0.78, amp)).addScaledVector(Y, lerp(-0.62, -0.34, amp));
        swingTo(A.upper, A.fore, _dir, 0.72 * w);
        _dir.copy(_f).multiplyScalar(swing * 0.5 + 0.30).addScaledVector(_l, A.side * 0.32).addScaledVector(Y, -0.52);
        swingTo(A.fore, A.hand, _dir, 0.56 * w);
      }
      rotRootAxis(neck, X, -pitch * 0.28 * w);
      rotRootAxis(head, X, -pitch * 0.42 * w);
    } else if (type === 'fall') {
      const rawPitch = a.pitch ?? 0;
      const rawRoll = a.roll ?? 0;
      const mode = a.mode || (rawPitch < -0.2 ? 'back' : rawPitch > 0.2 ? 'front' : 'side');
      const ground = smooth(phase, 0.18, 0.68);
      const settle = Math.sin(smooth(phase, 0.62, 0.94) * Math.PI) * 0.035;
      const impact = Math.sin(smooth(phase, 0.08, 0.52) * Math.PI);
      const rSign = rawRoll !== 0 ? Math.sign(rawRoll) : -side;

      let pitch;
      let roll;
      let targetHipY;
      if (mode === 'back') {
        // Stumble backward onto hips -> roll back slightly to one shoulder with chin tucked.
        pitch = lerp(-0.35, -1.24, ground) + settle * 1.8;
        roll = lerp(rawRoll * 0.35, -side * 0.18 + rawRoll * 0.35, ground);
        targetHipY = lerp(pivotY, 0.21, smooth(phase, 0.08, 0.54)) + settle * 0.4;
      } else if (mode === 'front') {
        // Drop onto knees/palms with chest catching slightly off grass (no faceplant).
        pitch = lerp(0.45, 1.12, ground) - settle * 1.4;
        roll = lerp(rawRoll * 0.4, rawRoll * 0.55, ground);
        targetHipY = lerp(pivotY, 0.28, smooth(phase, 0.10, 0.58)) + settle * 0.3;
      } else {
        // Side knock: collapse onto lower hip & outer thigh first.
        pitch = lerp(-0.08, -0.22, ground);
        roll = lerp(rawRoll * 0.45, rSign * 1.18, ground);
        targetHipY = lerp(pivotY, 0.24, smooth(phase, 0.08, 0.56)) + settle * 0.3;
      }
      applyBodyPivot(pitch, roll, targetHipY, w);

      if (mode === 'back') {
        // Asymmetric bent legs: lead leg kicks higher & bends, trail leg settles bent on turf.
        const leadKick = (0.48 * impact) + 0.14 * (1 - ground);
        _dir.copy(_f).multiplyScalar(0.84).addScaledVector(_l, side * 0.16).addScaledVector(Y, leadKick - 0.10 * ground);
        swingTo(lead.thigh, lead.shin, _dir, 0.90 * w);
        _dir.copy(_f).multiplyScalar(0.58).addScaledVector(_l, side * 0.12).addScaledVector(Y, lerp(-0.78, -0.34, ground * 0.7));
        swingTo(lead.shin, lead.foot, _dir, 0.86 * w);

        _dir.copy(_f).multiplyScalar(0.88).addScaledVector(_l, -side * 0.24).addScaledVector(Y, 0.22 * impact - 0.06 * ground);
        swingTo(trail.thigh, trail.shin, _dir, 0.88 * w);
        _dir.copy(_f).multiplyScalar(0.68).addScaledVector(_l, -side * 0.22).addScaledVector(Y, lerp(-0.52, -0.26, ground));
        swingTo(trail.shin, trail.foot, _dir, 0.84 * w);

        // Arms reach out-back to slap/break the fall with soft elbow bend.
        for (const A of arms) {
          const flail = Math.sin(phase * Math.PI * 1.6 + A.side * 0.9) * (1 - ground);
          _dir.copy(_f).multiplyScalar(-0.36 + 0.32 * flail).addScaledVector(_l, A.side * 0.76).addScaledVector(Y, lerp(0.10, -0.52, ground));
          swingTo(A.upper, A.fore, _dir, 0.90 * w);
          _dir.copy(_f).multiplyScalar(-0.22 + 0.22 * flail).addScaledVector(_l, A.side * 0.44).addScaledVector(Y, lerp(0.28, -0.62, ground));
          swingTo(A.fore, A.hand, _dir, 0.82 * w);
        }
        // Tuck chin toward chest so head stays clear of turf.
        rotRootAxis(neck, X, 0.30 * ground * w);
        rotRootAxis(head, X, 0.44 * ground * w);
      } else if (mode === 'front') {
        // One leg tucked bent under hip, the other extended softly bent behind.
        _dir.copy(_f).multiplyScalar(lerp(-0.40, -0.58, ground)).addScaledVector(_l, lead.side * 0.18).addScaledVector(Y, lerp(-0.56, -0.44, ground) + 0.18 * impact);
        swingTo(lead.thigh, lead.shin, _dir, 0.90 * w);
        _dir.copy(_f).multiplyScalar(-0.92).addScaledVector(_l, lead.side * 0.12).addScaledVector(Y, lerp(-0.22, 0.10, ground));
        swingTo(lead.shin, lead.foot, _dir, 0.86 * w);

        _dir.copy(_f).multiplyScalar(-0.88).addScaledVector(_l, trail.side * 0.22).addScaledVector(Y, 0.18 * impact - 0.18 * ground);
        swingTo(trail.thigh, trail.shin, _dir, 0.88 * w);
        _dir.copy(_f).multiplyScalar(-0.94).addScaledVector(_l, trail.side * 0.18).addScaledVector(Y, -0.04 + 0.14 * impact);
        swingTo(trail.shin, trail.foot, _dir, 0.84 * w);

        // Both palms reach down under shoulders to break the forward fall (bent elbows!).
        for (const A of arms) {
          _dir.copy(_f).multiplyScalar(lerp(0.62, 0.36, ground)).addScaledVector(_l, A.side * lerp(0.58, 0.48, ground)).addScaledVector(Y, lerp(-0.22, -0.78, ground));
          swingTo(A.upper, A.fore, _dir, 0.92 * w);
          _dir.copy(_f).multiplyScalar(lerp(0.70, 0.24, ground)).addScaledVector(_l, A.side * 0.22).addScaledVector(Y, lerp(-0.18, -0.88, ground));
          swingTo(A.fore, A.hand, _dir, 0.86 * w);
        }
        // Keep head lifted slightly above turf looking ahead.
        rotRootAxis(neck, X, -0.22 * ground * w);
        rotRootAxis(head, X, -0.34 * ground * w);
      } else {
        // Lateral fall: lower hip/thigh hits first with both knees bent & arms shielding.
        const sideDir = -rSign; // +1 if falling onto left (+X), -1 if falling onto right (-X)
        for (const L of legs) {
          const upper = Math.sign(L.side) !== sideDir;
          _dir.copy(_f).multiplyScalar(upper ? 0.82 : 0.70).addScaledVector(_l, sideDir * (upper ? 0.42 : 0.56)).addScaledVector(Y, upper ? 0.10 * impact - 0.12 : -0.10);
          swingTo(L.thigh, L.shin, _dir, 0.90 * w);
          _dir.copy(_f).multiplyScalar(upper ? -0.36 : -0.58).addScaledVector(_l, sideDir * 0.70).addScaledVector(Y, -0.06);
          swingTo(L.shin, L.foot, _dir, 0.86 * w);
        }
        for (const A of arms) {
          const lowArm = Math.sign(A.side) === sideDir;
          _dir.copy(_f).multiplyScalar(lowArm ? 0.34 : 0.52).addScaledVector(_l, lowArm ? sideDir * 0.76 : -sideDir * 0.22).addScaledVector(Y, lowArm ? -0.56 : -0.36);
          swingTo(A.upper, A.fore, _dir, 0.90 * w);
          _dir.copy(_f).multiplyScalar(lowArm ? 0.42 : 0.28).addScaledVector(_l, lowArm ? sideDir * 0.48 : sideDir * 0.42).addScaledVector(Y, lowArm ? -0.68 : -0.56);
          swingTo(A.fore, A.hand, _dir, 0.84 * w);
        }
        rotRootAxis(neck, Z, -rSign * 0.20 * ground * w);
        rotRootAxis(head, Z, -rSign * 0.28 * ground * w);
      }
    } else if (type === 'getup') {
      // Natural mode-matched 4-beat rise from grass back to athletic standing.
      const rawPitch = a.pitch ?? -0.96;
      const rawRoll = a.roll ?? -side * 0.28;
      const mode = a.mode || (rawPitch > 0.2 ? 'front' : Math.abs(rawRoll) > 0.6 ? 'side' : 'back');
      const isSlide = mode === 'slide';
      const rSign = rawRoll !== 0 ? Math.sign(rawRoll) : -side;
      // Match the exact resting orientation at the end of fall/slide so there is zero seam pop.
      const startPitch = isSlide ? rawPitch : mode === 'back' ? -1.24 : mode === 'front' ? 1.12 : -0.22;
      const startRoll = isSlide ? rawRoll : mode === 'back' ? -side * 0.18 + rawRoll * 0.35 : mode === 'front' ? rawRoll * 0.55 : rSign * 1.18;

      const tuck = smooth(phase, 0, 0.28);
      const kneel = smooth(phase, 0.24, 0.56);
      const stand = smooth(phase, 0.54, 0.94);
      const poseW = (1 - stand) * w;

      let pitch;
      let roll;
      let targetHipY;
      if (mode === 'front') {
        // Push-up chest off grass -> tuck lead knee (sprinter crouch) -> stand.
        pitch = lerp(lerp(startPitch, 0.72, tuck), 0.48, kneel);
        pitch = lerp(pitch, 0.04, stand);
        roll = lerp(startRoll, 0, smooth(phase, 0.10, 0.45));
        targetHipY = 0.28 + 0.10 * tuck + 0.14 * kneel + (pivotY - 0.56) * stand;
      } else if (mode === 'side') {
        // Roll from side onto knees/hands -> half-kneel -> drive upward.
        pitch = lerp(lerp(startPitch, 0.54, tuck), 0.46, kneel);
        pitch = lerp(pitch, 0.04, stand);
        roll = lerp(startRoll, 0, smooth(phase, 0.06, 0.42));
        targetHipY = 0.24 + 0.10 * tuck + 0.16 * kneel + (pivotY - 0.54) * stand;
      } else {
        // Reclined back / slide: sit-up crunch & draw knees in -> rock forward over lead foot -> drive up.
        pitch = lerp(lerp(startPitch, -0.18, tuck), 0.52, kneel);
        pitch = lerp(pitch, 0.04, stand);
        roll = lerp(startRoll, 0, smooth(phase, 0.10, 0.52));
        targetHipY = (isSlide ? 0.24 : 0.21) + 0.06 * tuck + 0.21 * kneel + (pivotY - (isSlide ? 0.55 : 0.52)) * stand;
      }
      applyBodyPivot(pitch, roll, targetHipY, w);

      // Subtle pelvis twist so the rise feels driven from one hip, not robotic symmetry.
      const twist = Math.sin(phase * Math.PI) * 0.22 * side * w;
      hips.quaternion.multiply(_rotQ.setFromAxisAngle(Y, twist));
      hips.updateMatrixWorld(true);

      if (mode === 'front') {
        // Lead knee draws right under chest to plant flat; trail foot pushes off toes.
        _dir.copy(_f).multiplyScalar(lerp(-0.58, 0.68, kneel)).addScaledVector(_l, lead.side * 0.16).addScaledVector(Y, lerp(-0.44, -0.44, kneel));
        swingTo(lead.thigh, lead.shin, _dir, poseW);
        _dir.copy(_f).multiplyScalar(lerp(-0.92, 0.06, kneel)).addScaledVector(_l, lead.side * 0.08).addScaledVector(Y, lerp(0.10, -0.96, kneel));
        swingTo(lead.shin, lead.foot, _dir, poseW);

        _dir.copy(_f).multiplyScalar(lerp(-0.88, -0.28, kneel)).addScaledVector(_l, trail.side * 0.20).addScaledVector(Y, lerp(-0.18, -0.78, kneel));
        swingTo(trail.thigh, trail.shin, _dir, poseW * 0.94);
        _dir.copy(_f).multiplyScalar(lerp(-0.94, -0.62, kneel)).addScaledVector(_l, trail.side * 0.14).addScaledVector(Y, lerp(-0.04, -0.68, kneel));
        swingTo(trail.shin, trail.foot, _dir, poseW * 0.92);

        // Palms stay planted beneath shoulders through push-up, then release cleanly to rise.
        const release = smooth(phase, 0.44, 0.72);
        for (const A of arms) {
          _dir.copy(_f).multiplyScalar(lerp(0.36, 0.28, release)).addScaledVector(_l, A.side * lerp(0.46, 0.56, release)).addScaledVector(Y, lerp(-0.78, -0.52, release));
          swingTo(A.upper, A.fore, _dir, 0.90 * poseW);
          _dir.copy(_f).multiplyScalar(lerp(0.24, 0.46, release)).addScaledVector(_l, A.side * 0.24).addScaledVector(Y, lerp(-0.88, -0.35, release));
          swingTo(A.fore, A.hand, _dir, 0.84 * poseW);
        }
      } else if (mode === 'side') {
        // Start from the exact side-fall limb pose, roll smoothly into half-kneel, then rise.
        const sideDir = -rSign;
        const rollIn = smooth(phase, 0, 0.36);
        const liftOff = smooth(phase, 0.50, 0.78);
        for (const L of legs) {
          const upper = Math.sign(L.side) !== sideDir;
          const isLead = L === lead;
          const fx = lerp(upper ? 0.82 : 0.70, isLead ? 0.70 : -0.18, rollIn);
          const lx = lerp(sideDir * (upper ? 0.42 : 0.56), L.side * (isLead ? 0.14 : 0.42), rollIn);
          const yx = lerp(upper ? -0.12 : -0.10, isLead ? -0.36 : -0.82, rollIn);
          _dir.copy(_f).multiplyScalar(fx).addScaledVector(_l, lx).addScaledVector(Y, yx);
          swingTo(L.thigh, L.shin, _dir, poseW * 0.92);
          const sfx = lerp(upper ? -0.36 : -0.58, isLead ? 0.08 : -0.84, rollIn);
          const slx = lerp(sideDir * 0.70, L.side * (isLead ? 0.04 : 0.26), rollIn);
          const syx = lerp(-0.06, isLead ? -0.96 : -0.22, rollIn);
          _dir.copy(_f).multiplyScalar(sfx).addScaledVector(_l, slx).addScaledVector(Y, syx);
          swingTo(L.shin, L.foot, _dir, poseW * 0.90);
        }
        for (const A of arms) {
          const lowArm = Math.sign(A.side) === sideDir;
          const fx = lerp(lowArm ? 0.34 : 0.52, lerp(0.42, 0.30, liftOff), rollIn);
          const lx = lerp(lowArm ? sideDir * 0.76 : -sideDir * 0.22, A.side * lerp(0.44, 0.56, liftOff), rollIn);
          const yx = lerp(lowArm ? -0.56 : -0.36, lerp(-0.72, -0.46, liftOff), rollIn);
          _dir.copy(_f).multiplyScalar(fx).addScaledVector(_l, lx).addScaledVector(Y, yx);
          swingTo(A.upper, A.fore, _dir, 0.90 * poseW);
          const ffx = lerp(lowArm ? 0.42 : 0.28, lerp(0.28, 0.44, liftOff), rollIn);
          const flx = lerp(lowArm ? sideDir * 0.48 : sideDir * 0.42, A.side * 0.26, rollIn);
          const fyx = lerp(lowArm ? -0.68 : -0.56, lerp(-0.82, -0.34, liftOff), rollIn);
          _dir.copy(_f).multiplyScalar(ffx).addScaledVector(_l, flx).addScaledVector(Y, fyx);
          swingTo(A.fore, A.hand, _dir, 0.84 * poseW);
        }
      } else {
        // Back / slide / side: pull lead foot flat under knee, trail knee tucks beneath, push off grass/thigh.
        const lThighF = lerp(isSlide ? 0.95 : 0.84, 0.72, kneel);
        const lThighY = lerp(isSlide ? -0.10 : 0.08, -0.34, kneel);
        _dir.copy(_f).multiplyScalar(lThighF).addScaledVector(_l, side * lerp(0.07, 0.14, kneel)).addScaledVector(Y, lThighY);
        swingTo(lead.thigh, lead.shin, _dir, poseW);
        _dir.copy(_f).multiplyScalar(lerp(isSlide ? 0.97 : 0.58, 0.08, kneel)).addScaledVector(_l, side * 0.04 * (1 - kneel)).addScaledVector(Y, lerp(isSlide ? -0.16 : -0.38, -0.96, kneel));
        swingTo(lead.shin, lead.foot, _dir, poseW);
        if (isSlide && kneel < 0.35) {
          _dir.copy(_f).multiplyScalar(0.68).addScaledVector(_l, side * 0.14).addScaledVector(Y, 0.72);
          swingTo(lead.foot, lead.toe, _dir, (1 - kneel / 0.35) * 0.85 * poseW);
        }

        _dir.copy(_f).multiplyScalar(lerp(isSlide ? 0.58 : 0.82, -0.18, kneel)).addScaledVector(_l, -side * lerp(isSlide ? 0.62 : 0.28, 0.44, kneel)).addScaledVector(Y, lerp(-0.20, -0.82, kneel));
        swingTo(trail.thigh, trail.shin, _dir, poseW * 0.92);
        _dir.copy(_f).multiplyScalar(lerp(isSlide ? -0.78 : 0.35, -0.84, kneel)).addScaledVector(_l, -side * lerp(isSlide ? 0.52 : 0.26, 0.26, kneel)).addScaledVector(Y, lerp(-0.10, -0.22, kneel));
        swingTo(trail.shin, trail.foot, _dir, poseW * 0.92);
        if (isSlide && kneel < 0.4) {
          _dir.copy(_f).multiplyScalar(-0.45).addScaledVector(_l, -side * 0.65).addScaledVector(Y, 0.35);
          swingTo(trail.foot, trail.toe, _dir, (1 - kneel / 0.4) * 0.65 * poseW);
        }

        const push = smooth(phase, 0, isSlide ? 0.28 : 0.34);
        const liftOff = smooth(phase, 0.52, 0.78);
        for (const A of arms) {
          const brace = A.side === side;
          const fx = brace
            ? lerp(isSlide ? -0.42 : -0.36, lerp(0.42, 0.28, liftOff), push)
            : lerp(isSlide ? 0.45 : -0.30, lerp(0.48, 0.34, liftOff), push);
          const lx = A.side * lerp(isSlide ? (brace ? 0.68 : 0.82) : 0.74, lerp(0.42, 0.56, liftOff), push);
          const yx = brace
            ? lerp(-0.52, lerp(-0.72, -0.48, liftOff), push)
            : lerp(isSlide ? -0.14 : -0.50, lerp(-0.62, -0.44, liftOff), push);
          _dir.copy(_f).multiplyScalar(fx).addScaledVector(_l, lx).addScaledVector(Y, yx);
          swingTo(A.upper, A.fore, _dir, 0.88 * poseW);
          const ffx = brace
            ? lerp(isSlide ? -0.34 : -0.22, lerp(0.26, 0.42, liftOff), push)
            : lerp(isSlide ? 0.75 : -0.20, lerp(0.32, 0.48, liftOff), push);
          const flx = A.side * lerp(isSlide ? (brace ? 0.56 : 0.42) : 0.44, 0.26, push);
          const fyx = brace
            ? lerp(isSlide ? -0.56 : -0.62, lerp(-0.84, -0.36, liftOff), push)
            : lerp(isSlide ? 0.16 : -0.58, lerp(-0.76, -0.34, liftOff), push);
          _dir.copy(_f).multiplyScalar(ffx).addScaledVector(_l, flx).addScaledVector(Y, fyx);
          swingTo(A.fore, A.hand, _dir, 0.82 * poseW);
        }
      }

      if (pitch < -0.12) {
        const lift = clamp(-pitch * 0.55, 0, 0.55) * poseW;
        rotRootAxis(neck, X, lift * 0.35);
        rotRootAxis(head, X, lift * 0.65);
      } else if (pitch > 0.35) {
        const look = clamp((pitch - 0.3) * 0.45, 0, 0.42) * poseW;
        rotRootAxis(neck, X, -look * 0.35);
        rotRootAxis(head, X, -look * 0.65);
      }
    }

    root.updateMatrixWorld(true);
    let floor = Infinity;
    for (const b of floorPoints) {
      _d.setFromMatrixPosition(b.matrixWorld);
      const margin = b === head ? 0.12 : b === hips || b === spine ? 0.08 : 0.035;
      floor = Math.min(floor, _d.y - margin);
    }
    if (floor < 0.02) {
      model.position.y += (0.02 - floor) * w;
      root.updateMatrixWorld(true);
    }
  }

  function update(dt, st = {}) {
    model.position.set(0, 0, 0);
    baseRig.update(dt, st);
    if (st.action && (st.action.weight ?? 1) > 0) actionPose(st.action);
  }

  function getFootContact(side, out = new THREE.Vector3()) {
    const L = legs.find((leg) => leg.side === side) || legs[1];
    L.foot.getWorldPosition(_a);
    L.toe.getWorldPosition(_b);
    return out.copy(_a).lerp(_b, 0.65);
  }

  function getCapsules(out = []) {
    root.updateWorldMatrix(true, true);
    let i = 0;
    const push = (a, b, r, zone, side = 0) => {
      _a.setFromMatrixPosition(a.matrixWorld);
      _b.setFromMatrixPosition(b.matrixWorld);
      const c = out[i] ??= {};
      i++;
      c.ax = _a.x; c.ay = _a.y; c.az = _a.z;
      c.bx = _b.x; c.by = _b.y; c.bz = _b.z;
      c.r = r; c.zone = zone; c.side = side;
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
    out.length = i;
    return out;
  }

  return {
    update,
    kick: baseRig.kick,
    touch: baseRig.touch,
    snapFeet() {
      model.position.set(0, 0, 0);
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
