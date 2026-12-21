import * as THREE from 'three';
import { CAST } from './serpentPath.js';
import { BALL_R } from '../world/pitch.js';
import { createRig } from './rig.js';
import { CELEBRATION_TEMPLATES, sampleTrack } from './celebrationTemplates.js';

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
  const lumbar = bone('DEF-spine001');
  const chest = bone('DEF-spine002');
  const spine = bone('DEF-spine003');
  const neck = bone('DEF-neck');
  const head = bone('DEF-head');
  const headFrame = model.getObjectByName('head-frame');
  const arms = [1, -1].map((side) => {
    const s = side > 0 ? 'L' : 'R';
    const fingers = [];
    for (const finger of ['f_index', 'f_middle', 'f_ring', 'f_pinky', 'thumb']) {
      for (const index of ['01', '02', '03']) {
        const joint = model.getObjectByName(`DEF-${finger}${index}${s}`);
        if (joint) fingers.push({ joint, bind: joint.quaternion.clone(), clip: joint.quaternion.clone() });
      }
    }
    return {
      side, upper: bone(`DEF-upper_arm${s}`), fore: bone(`DEF-forearm${s}`), hand: bone(`DEF-hand${s}`),
      thumb: model.getObjectByName(`DEF-thumb01${s}`), thumbTip: model.getObjectByName(`DEF-thumb03${s}`),
      shoulder: bone(`DEF-shoulder${s}`), shoulderClip: new THREE.Quaternion(),
      bindHand: bone(`DEF-hand${s}`).getWorldQuaternion(new THREE.Quaternion()),
      fingers, knuckle: model.getObjectByName(`DEF-f_middle01${s}`),
      wristClip: new THREE.Quaternion(), edited: false,
    };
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

  // The mixer skips constant tracks. Restore the underlying hand pose
  // before sampling the next clip so opening a fist never accumulates.
  function restoreHands() {
    for (const arm of arms) {
      if (arm.raised) {
        arm.shoulder.quaternion.copy(arm.shoulderClip);
        arm.raised = false;
      }
      if (!arm.edited) continue;
      arm.hand.quaternion.copy(arm.wristClip);
      for (const finger of arm.fingers) finger.joint.quaternion.copy(finger.clip);
      arm.edited = false;
    }
  }

  function relaxHand(arm, amount, align = 0) {
    if (amount <= 0 && align <= 0) return;
    arm.edited = true;
    arm.wristClip.copy(arm.hand.quaternion);
    for (const finger of arm.fingers) {
      finger.clip.copy(finger.joint.quaternion);
      finger.joint.quaternion.slerp(finger.bind, amount);
    }
    if (align > 0 && arm.knuckle) {
      // Keep the knuckles in line with the forearm, with a small amount
      // of wrist flex from the source clip when extending the fingers.
      arm.hand.getWorldPosition(_dir).sub(arm.fore.getWorldPosition(_d));
      swingTo(arm.hand, arm.knuckle, _dir, align);
    }
  }

  let pushFoot = 0;
  const bodyTrack = new Float32Array(6);
  // Align the line between thumb and index tips with vertical, then bring
  // their midpoints together in front of the chest. The offsets are the
  // outer tips on the Universal mesh in bind space (metres from wrist).
  function sealFrame(up, across) {
    up.normalize();
    across.addScaledVector(up,-across.dot(up)).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4()
      .makeBasis(across,up,new THREE.Vector3().crossVectors(across,up)));
  }
  const seal = root.name==='ujang' ? arms.map(A => {
    const s=A.side;
    const index=new THREE.Vector3(.211*s,-.002,.028);
    const thumb=new THREE.Vector3(.117*s,-.074,.082);
    const mid=index.clone().lerp(thumb,.5);
    const basis=sealFrame(index.sub(thumb),mid.clone());
    const turn=sealFrame(Y.clone(),new THREE.Vector3(-s,0,.32)).multiply(basis.invert());
    return {
      arm:A, offset:mid.applyQuaternion(turn),
      hand:turn.multiply(A.hand.getWorldQuaternion(new THREE.Quaternion())),
      upper:A.upper.getWorldPosition(_a).distanceTo(A.fore.getWorldPosition(_b)),
      fore:A.fore.getWorldPosition(_a).distanceTo(A.hand.getWorldPosition(_b)),
    };
  }) : [];
  const wrist=new THREE.Vector3(), shoulder=new THREE.Vector3();
  const reach=new THREE.Vector3(), pole=new THREE.Vector3();
  const throwBasis = new THREE.Matrix4();
  const palmBack = new THREE.Vector3(), fingerAxis = new THREE.Vector3();
  // Aim the wrists around one continuous overhead arc. Both palms face
  // the ball and the thumbs support it from behind until the release.
  function throwIn(action) {
    const t = action.phase;
    const load = smooth(t, 0, .42);
    const drive = smooth(t, .4, 1.12);
    const follow = smooth(t, 1, 1.65);
    const w = 1 - smooth(t, 1.28, 2);
    const z = -.085 - .18 * load + .865 * drive + .078 * follow;
    const y = 1.795 - .091 * load + .151 * Math.sin(drive * Math.PI) - .056 * drive - .43 * follow;
    const pitch = -.05 - .11 * load + .32 * drive + .085 * follow;
    const shift = (.019 + .023 * load) * (1 - drive);
    rotRootAxis(lumbar, X, pitch * w);
    rotRootAxis(chest, Z, -.78 * shift * w);
    // Unwind the idle clip's shoulder turn into the throw. Otherwise
    // the trailing arm runs out of reach several frames before release.
    root.worldToLocal(arms[0].upper.getWorldPosition(_a));
    root.worldToLocal(arms[1].upper.getWorldPosition(_b));
    const square = Math.atan2(_a.z - _b.z, _a.x - _b.x) * smooth(t, .31, .78) * w;
    rotRootAxis(chest, Y, square);
    rotRootAxis(neck, Y, -.65 * square);
    rotRootAxis(neck, X, -.62 * pitch * w);
    _f.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
    _l.set(_f.z, 0, -_f.x);
    const tilt = -.1 - .52 * load + 1.08 * drive + .94 * follow;
    const up = Math.cos(tilt), ahead = Math.sin(tilt);
    if (action.ball) action.ball.set(0, 0, 0);
    for (const A of arms) {
      const s = A.side;
      A.shoulderClip.copy(A.shoulder.quaternion);
      A.raised = true;
      rotRootAxis(A.shoulder, Z, s * (.29 - .12 * drive - .12 * follow) * w);
      rotRootAxis(A.shoulder, Y, s * (.055 * load - .19 * drive) * w);
      A.upper.getWorldPosition(shoulder);
      const upper = shoulder.distanceTo(A.fore.getWorldPosition(_a));
      const fore = _a.distanceTo(A.hand.getWorldPosition(_b));
      fingerAxis.copy(Y).multiplyScalar(up).addScaledVector(_f, ahead);
      const wrap = .68 - .37 * drive;
      palmBack.copy(_l).multiplyScalar(s).addScaledVector(_f, -wrap * up).addScaledVector(Y, wrap * ahead).normalize();
      // Roll the fingers toward each other on the back of the ball.
      _dir.crossVectors(fingerAxis, palmBack).multiplyScalar(s);
      fingerAxis.addScaledVector(_dir, .48 * (1 - drive)).normalize();
      root.localToWorld(wrist.set(shift, y, z));
      wrist.addScaledVector(palmBack, BALL_R + .016 + .055 * follow).addScaledVector(fingerAxis, -.095);
      reach.subVectors(wrist, shoulder);
      const d = clamp(reach.length(), Math.abs(upper - fore) + .001, (upper + fore) * .995);
      reach.normalize();
      wrist.copy(shoulder).addScaledVector(reach, d);
      const along = (upper*upper - fore*fore + d*d) / (2*d);
      // Lead with bent elbows, then open them as the shoulders drive forward.
      pole.copy(_l).multiplyScalar(s).addScaledVector(_f, .48 - .42 * drive).addScaledVector(Y, -.42 - .48 * drive);
      pole.addScaledVector(reach, -pole.dot(reach)).normalize();
      _dir.copy(reach).multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, upper*upper - along*along)));
      swingTo(A.upper, A.fore, _dir, w);
      swingTo(A.fore, A.hand, _dir.subVectors(wrist, A.fore.getWorldPosition(_a)), w);
      relaxHand(A, (.87 + .13 * smooth(t, .8, 1.05)) * w);
      fingerAxis.multiplyScalar(s);
      throwBasis.makeBasis(fingerAxis, palmBack, _dir.crossVectors(fingerAxis, palmBack));
      A.hand.parent.getWorldQuaternion(_parentQ).invert();
      _q.setFromRotationMatrix(throwBasis).multiply(A.bindHand).premultiply(_parentQ);
      A.hand.quaternion.slerp(_q, w);
      A.hand.updateMatrixWorld(true);
      if (A.thumb && A.thumbTip) {
        // Spread the thumbs down the back seam instead of folding them
        // into the ball when the idle clip closes its fists.
        _dir.copy(_l).multiplyScalar(-.61 * s).addScaledVector(_f, -.75 * up + .20 * ahead)
          .addScaledVector(Y, .75 * ahead + .20 * up);
        swingTo(A.thumb, A.thumbTip, _dir, 1 - smooth(t, .8, 1.15));
      }
      if (action.ball) action.ball.addScaledVector(A.knuckle.getWorldPosition(_a), .5);
    }
    // The knuckles sit on the rear quarters. Recover the sphere centre
    // from the chord between them, including any limit on arm extension.
    if (action.ball) {
      const depth = .074 - .045 * drive;
      action.ball.addScaledVector(_f, depth * up).addScaledVector(Y, -depth * ahead);
    }
  }

  function handSeal(t, weight) {
    const part=smooth(t,1.85,2.61);
    const gather=1-smooth(t,-CAST.seal+.07,-.38);
    const breath=.012*Math.sin(4.2*t);
    for (const {arm:A,offset,upper,fore,hand} of seal) {
      const s=A.side;
      wrist.set(s*(.0008+.12*gather+.17*part),1.254+breath-.16*gather-.07*part,
        .355+.033*part-.048*gather).sub(offset);
      root.localToWorld(wrist);
      A.upper.getWorldPosition(shoulder);
      reach.subVectors(wrist,shoulder);
      const d=clamp(reach.length(),.055,(upper+fore)*.997);
      reach.normalize();
      const along=(upper*upper-fore*fore+d*d)/(2*d);
      pole.copy(_l).multiplyScalar(s*.91).addScaledVector(Y,-.74-.22*gather);
      pole.addScaledVector(reach,-pole.dot(reach)).normalize();
      _dir.copy(reach).multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,upper*upper-along*along)));
      swingTo(A.upper,A.fore,_dir,weight);
      _dir.subVectors(wrist,A.fore.getWorldPosition(_a));
      swingTo(A.fore,A.hand,_dir,weight);
      relaxHand(A,weight);
      A.hand.parent.getWorldQuaternion(_parentQ).invert();
      _q.copy(_parentQ).multiply(root.quaternion).multiply(hand);
      A.hand.quaternion.slerp(_q,weight);
      A.hand.updateMatrixWorld(true);
    }
  }

  const armTrack = new Float32Array(7);
  const floorPoints = [hips, spine, neck, head, ...arms.map((A) => A.hand), ...legs.flatMap((L) => [L.shin, L.foot, L.toe])];

  function actionPose(a, speed) {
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
    } else if (type === 'fire_charge') {
      // Brace on the left boot, lead with the left shoulder, then
      // catch the weight on the advancing right foot and straighten.
      const { load, drive, brake } = a;
      const catchStep = smooth(brake, 0, 0.80);
      const brace = Math.sin(brake * Math.PI);
      // Settle over the plant, lift the trailing heel and compress the
      // knees again just before pushing off. Keep looking at the carrier.
      const coil = Math.sin(Math.PI * smooth(load, 0.65, 1));
      const pitch = 0.18 + 0.20 * load + 0.20 * drive - 0.32 * catchStep + 0.09 * coil;
      applyBodyPivot(pitch, -0.18 * load, pivotY - 0.14 * load + 0.04 * drive - 0.09 * brace - 0.06 * coil, w);
      const twist = 0.58 * load + 0.37 * drive - 0.65 * catchStep;
      rotRootAxis(spine, Y, -twist * w);
      rotRootAxis(neck, Z, 0.42 * drive * w);
      rotRootAxis(neck, X, -0.50 * pitch * w);
      rotRootAxis(head, X, -0.32 * pitch * w);
      rotRootAxis(neck, Y, 0.76 * twist * w);
      baseRig.poseFoot(0, 0.22 - 0.74 * drive + 0.36 * catchStep, 0.16,
        0.19 * drive * (1 - catchStep), 0.90 * drive * (1 - catchStep), w);
      baseRig.poseFoot(1, -0.34 + 0.56 * drive + 0.15 * brace, -0.16,
        (0.06 * load + 0.14 * drive) * (1 - smooth(brake, 0, 0.35)), 0.34 * load * (1 - drive), w);
      for (const arm of arms) {
        const tucked = arm.side > 0;
        _dir.copy(_f).multiplyScalar(tucked ? -0.34 : -0.54 - drive * 0.40 + catchStep)
          .addScaledVector(_l, 0.28 * arm.side).addScaledVector(Y, -0.72 + (tucked ? 0 : 0.44 * drive));
        swingTo(arm.upper, arm.fore, _dir, w);
        _dir.copy(_f).multiplyScalar(tucked ? 0.32 : 0.22 + 0.45 * catchStep)
          .addScaledVector(_l, tucked ? -0.35 : -0.10).addScaledVector(Y, tucked ? 0.50 : -0.48 + 0.84 * catchStep);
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
    } else if (type === 'teamCheer') {
      // Keep the running clip below the ribs. An early shout leads into
      // a second, shorter gesture as the scorer finishes his run.
      const t = a.time;
      const wide = a.variant === 0;
      const pump = a.variant === 2;
      const beat = Math.sin(5.7 * t + side);
      const run = smooth(speed, 1, 4);
      const lift = smooth(t, .04, .45) * (1 - smooth(t, 1.1, 1.85))
        + smooth(t, 2.58, 3.24) * (1 - smooth(t, 4.15, 5.5));
      const rise = lift * (1 - .56 * run);
      rotRootAxis(lumbar, X, (-.10 * rise + .025 * beat) * w);
      rotRootAxis(chest, Z, side * (.046 * beat + (wide ? 0 : .06 * rise)) * w);
      rotRootAxis(chest, Y, side * (.12 * rise - .035 * beat) * w);
      rotRootAxis(neck, X, (-.07 * rise + .04 * Math.sin(6.4 * t)) * w);
      for (const A of arms) {
        const leadArm = A.side === side;
        const open = wide || leadArm || pump;
        const u = t - (leadArm ? 0 : .105);
        const pulse = .5 - .5 * Math.cos(9.8 * u);
        const high = open ? rise * (pump ? .22 + .54 * pulse : .90 + .12 * pulse) : 0;
        const out = wide ? .66 : .32;
        const armW = w * (1 - .78 * run * (1 - high));
        _dir.copy(_l).multiplyScalar(A.side * (.24 + out * high))
          .addScaledVector(_f, .07 + .25 * high).addScaledVector(Y, -.94 + 1.62 * high);
        swingTo(A.upper, A.fore, _dir, armW);
        _dir.copy(_l).multiplyScalar(A.side * (-.12 + (wide ? .54 : .08) * high))
          .addScaledVector(_f, .76 - .56 * high).addScaledVector(Y, -.22 + 1.25 * high + .18 * pulse);
        swingTo(A.fore, A.hand, _dir, armW);
        relaxHand(A, (wide ? .32 + .52 * high : .06) * armW, .87 * armW);
      }
    } else if (type.startsWith('celeb_')) {
      const running = type === 'celeb_run';
      const template = CELEBRATION_TEMPLATES.find((entry) =>
        running ? entry.id === a.variant : entry.actionType === type);
      if (!template) return;
      const slide = template.slide;
      const enter = running ? 0 : clamp(a.enter ?? 1, 0, 1);
      const time = a.time ?? (running ? -0.65 : phase * 2.8);
      const [pitch, roll, twist, , , dip] = sampleTrack(template.body, time, bodyTrack);
      // Spot the crowd before turning the shoulders. The chin settles
      // after the chest comes to rest, especially on the slide.
      const gaze = sampleTrack(template.body, time + 0.14, bodyTrack)[4];
      const nod = sampleTrack(template.body, time - 0.055, bodyTrack)[3];
      const breath = Math.sin((time - 0.92) * 4.3) * smooth(time, 0.78, 1.53);
      const land = smooth(enter, 0.18, 0.92);
      const stride = Math.cos(baseRig.gait.phase * Math.PI * 2);

      // Keep the last running stride underneath both landings. The slide
      // folds the lower legs first, the standing pose plants each boot.
      if (slide && time <= -0.22) {
        // Predict which cleat will lead halfway through the final step.
        // Lock the choice through touchdown, even across the gait seam.
        const strike = baseRig.gait.phase + baseRig.gait.cad * 0.06;
        pushFoot = Math.cos(strike * Math.PI * 2) > 0 ? 0 : 1;
      } else if (slide) {
        const tuck = smooth(time, 0.06, 0.32);
        const drop = smooth(enter, 0.035, 0.94);
        const hipY = lerp(pivotY - 0.04, 0.42 + dip + 0.005 * breath, drop);
        applyBodyPivot(pitch, roll, hipY, smooth(enter, 0, 0.22) * w);
        // Place the last push-off under the body even if the gait clip
        // was mid-flight. The cleat rolls over its toe as the hip passes.
        const plant = smooth(time, -0.22, -0.012) * (1 - smooth(time, 0.28, 0.79)) * w;
        if (plant > 0) {
          const push = smooth(time, -0.015, 0.13);
          const lateral = legs[pushFoot].side * 0.15;
          baseRig.poseFoot(pushFoot, clamp(-time * template.entrySpeed, -0.32, 0.35), lateral,
            0.17 * push, 1.08 * push, plant);
          baseRig.poseFoot(1 - pushFoot, -0.48, -lateral, 0.28, 1.4, plant);
        }
        const kneeW = smooth(time, 0.02, 0.35) * w;
        for (const L of legs) {
          _dir.copy(_f).multiplyScalar(lerp(0.16, -0.08 + L.side * 0.055, land))
            .addScaledVector(_l, L.side * lerp(0.16, 0.24, land)).addScaledVector(Y, -0.96);
          swingTo(L.thigh, L.shin, _dir, kneeW);
          _dir.copy(_f).multiplyScalar(lerp(-0.78, -0.98, tuck))
            .addScaledVector(_l, L.side * 0.06).addScaledVector(Y, lerp(-0.42, -0.02, tuck));
          swingTo(L.shin, L.foot, _dir, tuck * w);
          // Point down first. A direct forward-to-back slerp can switch
          // arcs, drive a toe underground and pop the pelvis up for a frame.
          const fold = smooth(time, 0.09, 0.34);
          _dir.copy(_f).multiplyScalar(-Math.sin(fold * 1.82)).addScaledVector(_l, L.side * 0.06)
            .addScaledVector(Y, -Math.cos(fold * 1.82));
          swingTo(L.foot, L.toe, _dir, smooth(time, 0.03, 0.18) * w);
          // Let the boot roll over its toe on the last push-off, instead
          // of lifting the whole body to correct a low toe.
          L.toe.getWorldPosition(_b);
          if (_b.y < 0.055 && enter < 0.5) {
            L.foot.getWorldPosition(_a);
            const length = _b.distanceTo(_a);
            const dy = clamp(0.055 - _a.y, -length, length);
            _dir.subVectors(_b, _a).setY(0);
            if (_dir.lengthSq() < 1e-6) _dir.copy(_f);
            _dir.setLength(Math.sqrt(Math.max(0, length * length - dy * dy))).setY(dy);
            swingTo(L.foot, L.toe, _dir, w);
          }
        }
      } else if (enter > 0) {
        const hipY = pivotY - 0.09 + dip + 0.006 * breath;
        applyBodyPivot(pitch, roll, hipY, smooth(enter, 0, 0.7) * w);
        // Drive off the rear foot, then transfer the load over the
        // leading boot. Move the pelvis before solving both planted feet.
        model.position.x += (0.26 * twist - 0.17 * roll) * land * w;
        model.position.z -= (0.085 * twist + 0.48 * dip) * land * w;
        root.updateMatrixWorld(true);
        baseRig.poseFoot(0, 0.16, 0.27, 0, 0, smooth(enter, 0.04, 0.69) * w);
        baseRig.poseFoot(1, -0.13, -0.24, 0, 0, smooth(enter, 0.16, 0.98) * w);
      }

      // Preserve the gait early in the run. The same continuous tracks
      // cross the last step, the impact and the recovery without a cut.
      const reach = smooth(time, slide ? -1.02 : -0.89, -0.03);
      const sway = stride * (1 - reach);
      rotRootAxis(chest, X, (-0.075 * (1 - enter) - 0.048 * breath) * w);
      rotRootAxis(chest, Z, (roll * (1 - enter) + 0.038 * sway) * w);
      rotRootAxis(chest, Y, (0.54 * twist + 0.043 * sway) * w);
      rotRootAxis(spine, Y, 0.57 * twist * w);
      for (const A of arms) {
        const track = A.side > 0 ? template.left : template.right;
        const [ef, el, ey] = sampleTrack(track, time, armTrack);
        // Motion travels shoulder -> elbow -> wrist. Different delays on
        // each side prevent mirrored, simultaneous stops at full reach.
        const [, , , hf, hl, hy, relax] = sampleTrack(track, time - (A.side > 0 ? 0.084 : 0.058), armTrack);
        const swing = -A.side * sway;
        const armW = w * lerp(!slide && A.side < 0 ? 0.43 : 0.15, 1, reach);
        _dir.copy(_f).multiplyScalar(ef + 0.42 * swing)
          .addScaledVector(_l, A.side * el).addScaledVector(Y, ey + 0.09 * swing + 0.028 * breath);
        swingTo(A.upper, A.fore, _dir, armW);
        _dir.copy(_f).multiplyScalar(hf + 0.12 * swing)
          .addScaledVector(_l, A.side * hl).addScaledVector(Y, hy + 0.32 * swing + 0.045 * breath);
        swingTo(A.fore, A.hand, _dir, armW);
        relaxHand(A, relax * armW, 0.82 * armW);
      }
      const turn = (gaze - 0.48 * twist) * w;
      rotRootAxis(neck, Y, turn * 0.55);
      rotRootAxis(head, Y, turn * 0.45);
      rotRootAxis(neck, X, nod * 0.4 * w);
      rotRootAxis(head, X, (nod * 0.6 + 0.017 * breath) * w);
    } else if (type === 'anaconda') {
      const t = a.time;
      const enter = smooth(t,-CAST.seal,-.48);
      const plant = smooth(t,-CAST.seal,-.64)*(1-a.backswing);
      const bow = enter*(1-smooth(t,1.73,2.67));
      const sign = enter*(1-smooth(t,1.98,2.91));
      const breath = Math.sin(t*4.2);
      if (plant > 0) {
        applyBodyPivot(.045+.044*bow,0,pivotY-.046-.018*bow+.008*breath,plant);
        baseRig.poseFoot(0,.118,.152,0,0,plant);
        baseRig.poseFoot(1,-.136,-.161,0,0,plant);
      }
      // Centre the gaze on the ground below the seal. Correct the actual
      // bind-space facing so a last dribble to either side cannot steer it.
      if (bow > 0) {
        headFrame.getWorldDirection(_dir).applyQuaternion(_rootQi.copy(root.quaternion).invert());
        const turn = -Math.atan2(_dir.x, _dir.z) * bow;
        const nod = (.71 + .019 * breath + Math.asin(clamp(_dir.y, -1, 1))) * bow;
        rotRootAxis(neck, Y, turn * .43);
        rotRootAxis(head, Y, turn * .57);
        rotRootAxis(neck, X, nod * .42);
        rotRootAxis(head, X, nod * .58);
      }
      rotRootAxis(spine,Y,-.19*Math.sin(a.backswing*Math.PI));
      if (sign>0) handSeal(t,sign);

      // Once the hands part the chest leads the wind-up. Keep the left
      // ankle on its existing mark and the eyes pitched towards the ball.
      const beat = baseRig.kickTime - baseRig.KICK_HIT;
      const brace = smooth(t, 2.49, 3.51) * (1 - smooth(beat, -.045, .116));
      const coil = a.backswing * (1 - smooth(beat, -.058, .035));
      rotRootAxis(lumbar, X, .43 * brace);
      rotRootAxis(chest, X, .13 * brace);
      rotRootAxis(chest, Y, -.31 * coil);
      rotRootAxis(neck, X, -.42 * brace);
      rotRootAxis(head, Y, .22 * coil);

      // Lift the heel above the hip. Unwind the thigh first, leaving
      // the shin folded until the normal instep solver takes over.
      const draw = smooth(t, 2.42, CAST.ready) * (1 - smooth(beat, -.051, 0));
      if (draw > 0) {
        const extend = smooth(t, 3.07, CAST.ready);
        const preload = smooth(t, CAST.ready, CAST.load);
        const thigh = -.78 - .41 * extend - .065 * preload + .98 * smooth(beat, -.056, -.004);
        const knee = 1.34 + .11 * extend - .15 * smooth(beat, -.032, 0);
        baseRig.poseAirLeg(1, .23, .18, thigh, knee, thigh - knee - .14, draw);
      }
      // Carry the instep up through the shot, then ease back into the
      // recovery stride. Both leg overlays are zero on the contact frame.
      const finish = smooth(beat, 0, .11) * (1 - smooth(beat, .12, .24));
      if (finish > 0) baseRig.poseAirLeg(1, .14, -.12, 1.56, .19, 1.09, finish);
      // Start the guide elbow just below the shoulder, slightly outside
      // the wrist. Fold forward and in as the chest unwinds.
      if (brace > 0) {
        const pull = smooth(beat, -.060, -.009);
        const fold = smooth(beat, -.057, -.006);
        for (const arm of arms) {
          const left = arm.side > 0;
          _dir.copy(_f).multiplyScalar(left ? .60 + .12 * pull : -.85)
            .addScaledVector(_l, left ? .84 - .30 * pull : -.52).addScaledVector(Y, left ? -.24 - .58 * pull : .47);
          swingTo(arm.upper, arm.fore, _dir, brace);
          _dir.copy(_f).multiplyScalar(left ? .94 - 1.25 * fold : -.78)
            .addScaledVector(_l, left ? -.08 - .92 * fold : -.40).addScaledVector(Y, left ? .12 + .46 * fold : -.04);
          swingTo(arm.fore, arm.hand, _dir, brace);
          relaxHand(arm, .45 * brace, .72 * brace);
        }
      }
    } else if (type === 'fire_tornado') {
      // Right instep volley. Gather on the left leg, draw both knees in
      // during the turn, then lead with the thigh before extending the shin.
      const t = a.time;
      const load = smooth(t, 0, 0.23) * (1 - smooth(t, 0.23, 0.45));
      const drive = smooth(t, 0.22, 0.63) * (1 - smooth(t, 0.63, 1.14));
      const arc = Math.sin(Math.PI * (t - 0.38) / 2.02);
      const air = Math.max(0, arc);
      const tuck = smooth(t, 0.50, 1.05) * (1 - smooth(t, 1.08, 1.66));
      // Time the scissor around ball contact. The left leg reaches out
      // first, then sweeps back as the right knee leads the heel.
      const beat = t - a.hitTime;
      const reachLeft = smooth(beat, -0.82, -0.40);
      const drawRight = smooth(beat, -0.69, -0.30);
      const sweep = smooth(beat, -0.25, 0.052);
      // Quicker final acceleration while preserving the calibrated
      // knee angle on the exact frame of right-foot contact.
      const driveKnee = smooth(beat / 0.89, -0.224, 0.033);
      const follow = 1 - smooth(beat, 0.14, 0.51);
      const cock = drawRight * (1 - sweep);
      const strike = sweep * follow;
      const land = smooth(t, 2.26, 2.49) * (1 - smooth(t, 2.49, 2.65));
      // Carry vertical velocity through toe-off and first ground contact.
      const jump = lerp(-0.15 * smooth(t, 0, 0.23), 1.14 * arc, smooth(t, 0.28, 0.38));
      const lift = lerp(jump, -0.155, smooth(t, 2.40, 2.49));
      const lean = 0.31 * load - 0.18 * drive + 0.13 * tuck - 0.05 * cock + 0.36 * strike + 0.29 * land;
      const bank = 0.09 * load - 0.20 * drive + 0.22 * tuck - 0.16 * cock - 0.25 * strike;
      applyBodyPivot(lean, bank, pivotY + lift, w);
      // Shoulders initiate the rotation and unwind ahead of the hips.
      const twist = -0.26 * load + 0.52 * drive - 0.17 * tuck - 0.49 * cock - 0.29 * strike + 0.20 * land;
      rotRootAxis(spine, Y, twist * w);
      rotRootAxis(spine, X, (0.08 * tuck + 0.14 * strike) * w);

      // Keep soles planted while loading and absorbing the landing.
      const airborne = smooth(t, 0.37, 0.61) * (1 - smooth(t, 2.19, 2.42));
      if (airborne < 1) {
        const pop = smooth(t, 0.13, 0.34) * (1 - smooth(t, 0.34, 0.58));
        baseRig.poseFoot(0, 0.04, 0.16, 0, 0, w);
        const step = smooth(t, 2.14, 2.39) * (1 - smooth(t, 2.39, 2.53));
        baseRig.poseFoot(1, -0.11 + 0.41 * pop + 0.20 * step, -0.17, 0.15 * pop + 0.095 * step, -0.36 * pop, w);
      }
      if (airborne > 0) {
        // The left knee drives take-off first. Trade leads at the apex
        // so the two legs never settle into a parallel seated pose.
        const changeLead = smooth(t, 0.83, 1.20) * (1 - smooth(t, 1.20, 1.59));
        // Keep the knee bent as the thigh accelerates. The shin passes
        // through the strike and only finishes straightening afterwards.
        const whip = smooth(beat / 0.88, -0.036, 0.180);
        const heel = smooth(beat, -0.27, -0.09);
        const amount = w * airborne;

        // Open the left hip ahead of the torso. Carry the knee and the
        // sole through the turn together, then let the leg fold back.
        const openHip = 0.70 * smooth(beat, -0.84, -0.56) * (1 - smooth(beat, -0.53, -0.18));
        const extension = reachLeft * follow;
        const leftThigh = lerp(0.39 + 0.88 * drive + 0.70 * tuck - 0.41 * changeLead,
          lerp(1.35, -0.32, sweep), extension);
        const leftBend = lerp(0.91 + 0.54 * tuck + 0.38 * drive + 0.15 * changeLead,
          lerp(0.37, 1.53, sweep), extension);
        const liftToe = smooth(beat, -0.80, -0.56) * follow;
        // Keep the toe up until the knee starts its return. Limit how far
        // the ankle can flex toward the shin while the leg is tucked.
        const toeReturn = smooth(beat, -0.22, 0.05);
        const solePitch = lerp(-0.64 + 0.19 * tuck, 0.17 - 0.06 * tuck - 2 * toeReturn, liftToe);
        baseRig.poseAirLeg(0, openHip, 0.12 + 0.15 * tuck, leftThigh, leftBend,
          Math.min(solePitch, leftThigh - leftBend + 0.20), amount);

        // Preserve the right instep's calibrated contact path.
        const leg = legs[1];
        const weight = drawRight * follow;
        const thigh = lerp(0.23 + 0.88 * tuck + 0.24 * changeLead - 0.43 * drive,
          lerp(-0.26, 1.91, driveKnee), weight);
        const flex = lerp(0.81 + 0.84 * tuck + 0.38 * drive,
          lerp(1.63 + 0.35 * heel, 0.17, whip), weight);
        const shin = thigh - flex;
        const toe = lerp(lerp(-0.78, -2.19 + 1.14 * driveKnee + 0.98 * whip, weight),
          shin - 0.56, smooth(beat, 0, 0.10) * follow);
        _dir.copy(_f).multiplyScalar(Math.sin(thigh)).addScaledVector(Y, -Math.cos(thigh))
          .addScaledVector(_l, -(0.11 + 0.20 * tuck));
        swingTo(leg.thigh, leg.shin, _dir, amount);
        _dir.copy(_f).multiplyScalar(Math.sin(shin)).addScaledVector(Y, -Math.cos(shin))
          .addScaledVector(_l, -0.07);
        swingTo(leg.shin, leg.foot, _dir, amount);
        _dir.copy(_f).multiplyScalar(Math.cos(toe)).addScaledVector(Y, Math.sin(toe));
        swingTo(leg.foot, leg.toe, _dir, amount);
      }

      // Fold elbows during the spin, then counter the kicking leg with
      // the opposite arm. Keep the chin down even when the torso leans back.
      const open = smooth(t, 1.15, 1.72) * (1 - smooth(t, 2.03, 2.50));
      const elbow = smooth(t, 0.32, 0.80) * (1 - smooth(t, 0.80, 1.37));
      // The guiding arm sweeps across first. The trailing hand follows
      // the shoulder through contact, then drops to balance the landing.
      const cross = smooth(beat, -0.21, 0.085) * (1 - smooth(beat, 0.11, 0.49));
      for (const A of arms) {
        const left = A.side > 0;
        const lag = left ? 0.034 : 0.068;
        const wrist = smooth(beat - lag, -0.21, 0.085) * (1 - smooth(beat - lag, 0.11, 0.49));
        const reach = A.side * (0.42 * tuck - 0.72 * drive + 0.72 * open + 0.25 * cross);
        const spread = 0.30 + 0.48 * air + 0.18 * drive - 0.36 * tuck + 0.34 * open + 0.26 * land;
        const lift = -0.77 + 0.46 * air + (left ? -0.08 : 0.39) * drive
          + (left ? 0.44 : 0.15) * open + (left ? -0.56 : 1.10) * cross;
        _dir.copy(_f).multiplyScalar(reach - 0.64 * load - 0.20 * land)
          .addScaledVector(_l, A.side * spread - (left ? 0.92 * cross : 0)).addScaledVector(Y, lift);
        swingTo(A.upper, A.fore, _dir, w);
        _dir.copy(_f).multiplyScalar(0.48 + reach + 0.17 * elbow - 0.62 * load - 0.35 * open)
          .addScaledVector(_l, A.side * (spread * 0.72 - 0.66 * tuck) - (left ? 1.76 * wrist : 0))
          .addScaledVector(Y, lift + 0.37 + 0.38 * tuck + 0.42 * elbow - 0.41 * open + (left ? -0.4 : 0.89) * (wrist - cross));
        swingTo(A.fore, A.hand, _dir, w);
        const relax = 0.36 * drive + 0.20 * elbow + 0.87 * open;
        relaxHand(A, relax * w);
      }
      rotRootAxis(neck, Y, (-twist * 0.75 + 0.39 * tuck) * w);
      rotRootAxis(neck, X, (0.16 * air + 0.14 * cock) * w);
      rotRootAxis(head, X, (0.20 * air + 0.18 * cock - 0.14 * strike + 0.08 * load) * w);
    }

    root.updateMatrixWorld(true);
    let floor = Infinity;
    for (const b of floorPoints) {
      _d.setFromMatrixPosition(b.matrixWorld);
      const margin = b === head ? 0.12 : b === hips || b === spine ? 0.08 : 0.035;
      floor = Math.min(floor, _d.y - margin);
    }
    // The grounded seal uses calibrated sole heights from poseFoot.
    if (type !== 'anaconda' && floor < 0.02) {
      model.position.y += (0.02 - floor) * w;
      root.updateMatrixWorld(true);
    }
  }

  function update(dt, st = {}) {
    restoreHands();
    model.position.set(0, 0, 0);
    baseRig.update(dt, st);
    if (st.contact) {
      const { pitch, roll, weight } = st.contact;
      rotRootAxis(lumbar, X, pitch * weight);
      rotRootAxis(chest, Z, roll * weight);
      rotRootAxis(neck, X, -.42 * pitch * weight);
      for (const A of arms) rotRootAxis(A.upper, Z, A.side * .16 * weight);
    }
    if (st.action?.type === 'throwIn') throwIn(st.action);
    else if (st.action && (st.action.weight ?? 1) > 0) actionPose(st.action, st.speed ?? 0);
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
      restoreHands();
      model.position.set(0, 0, 0);
      baseRig.snapFeet();
    },
    feet: baseRig.feet,
    api: baseRig.api,
    KICK_HIT: baseRig.KICK_HIT,
    getFootContact,
    // Roll the receiving instep forward and yield as the ball arrives.
    // The other leg keeps its existing plant from the locomotion rig.
    receive(side, lateral, weight, yieldBack) {
      baseRig.poseFoot(side > 0 ? 0 : 1, .19 - .11 * yieldBack,
        side * clamp(lateral, .075, .31), .055, -.13, weight);
    },
    getThighCenter(side, out) {
      const leg = legs[side > 0 ? 0 : 1];
      leg.thigh.getWorldPosition(out);
      return out.lerp(leg.shin.getWorldPosition(_b), 0.5);
    },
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
