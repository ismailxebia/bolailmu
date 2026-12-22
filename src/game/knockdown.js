import * as THREE from 'three';
import { curve } from '../core/curve.js';

// A knock to the ground and the way back up, as one move on one clock:
// 0..1 is the fall, 1..2 the rise. The body is keyed by what holds it up, not
// by joint angles. The boots keep the grass they stood on until the weight has
// gone over them, then hip, flank and hand take it in turn. On the way up a
// hand and a knee carry it until the front boot can.
//
// Positions and directions are in the frame of the fall: x towards the side he
// goes down on (near), y up, z the way he faced. The far foot is on the other
// side. Everything mirrors, and turns with the direction of the blow.

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

// Where the front boot stands when he comes up on it.
const POST = [-0.15, 0.094, 0.115];

// From half-kneel on, every fall ends in the same rise.
const RISE = {
  // hip x y z, then the direction of the spine, then the direction the belly faces
  body: [
    [1.50, [0.09, 0.430, -0.14, 0.20, 0.84, 0.50, 0.04, -0.50, 0.86]],
    [1.64, [0.03, 0.54, -0.10, 0.06, 0.86, 0.51, 0, -0.51, 0.86]],
    [1.80, [0, 0.715, -0.06, 0.00, 0.96, 0.27, 0, -0.27, 0.96]],
    [1.93, [0, 0.785, -0.07, 0, 1, 0.04, 0, -0.04, 1]],
    [2, [0, 0.792, -0.075, 0, 1, 0, 0, 0, 1]],
  ],
  // spine: curl forward, bend away from the ground side, twist to the near side.
  // head: nod down, tilt away, turn to the near side.
  spine: [
    [1.50, [0.20, -0.06, -0.10, -0.20, 0.05, 0]],
    [1.64, [0.24, 0, -0.04, -0.26, 0, 0]],
    [1.80, [0.12, 0, 0, -0.14, 0, 0]],
    [2, [0, 0, 0, 0, 0, 0]],
  ],
  // ankle x y z, then the way the knee points
  nearLeg: [
    [1.47, [0.12, 0.10, -0.50, 0.10, -0.30, 1]],
    [1.62, [0.13, 0.13, -0.49, 0.10, -0.20, 1]],
    [1.74, [0.13, 0.215, -0.26, 0.10, 0.1, 1]],
    [1.88, [0.15, 0.094, 0, 0.12, 0.1, 1]],
  ],
  farLeg: [
    [1.40, [...POST, -0.14, 0.35, 1]],
    [1.70, [...POST, -0.10, 0.2, 1]],
  ],
  // wrist x y z, then the way the elbow points
  nearArm: [
    [1.52, [0.50, 0.40, 0.18, 0.5, 0.1, -0.8]],
    [1.68, [0.36, 0.56, 0.26, 0.6, -0.1, -0.8]],
    [1.84, [0.32, 0.74, 0.12, 0.5, -0.1, -0.9]],
    [2, [0.30, 0.80, 0.02, 0.4, 0, -1]],
  ],
  // the far hand pushes down on its own knee
  farArm: [
    [1.50, [-0.17, 0.545, 0.215, -0.9, 0.1, -0.5]],
    [1.64, [-0.18, 0.56, 0.20, -0.9, 0.1, -0.5]],
    [1.80, [-0.27, 0.74, 0.12, -0.7, 0, -0.8]],
    [2, [-0.29, 0.81, 0.0, -0.4, 0, -1]],
  ],
};

const FALLS = {
  // Thrown sideways: the near leg folds under the weight, the hip lands first,
  // then the flank and the shoulder, with the near arm reaching out ahead.
  side: {
    body: [
      [0, [0, 0.79, -0.07, 0, 1, 0, 0, 0, 1]],
      [0.10, [0.012, 0.785, -0.07, 0.12, 0.99, 0.02, 0, 0, 1]],
      [0.28, [0.085, 0.715, -0.065, 0.42, 0.90, 0.05, 0.10, -0.06, 1]],
      [0.47, [0.21, 0.46, -0.05, 0.76, 0.64, 0.07, 0.16, -0.10, 1]],
      [0.64, [0.30, 0.165, -0.03, 0.90, 0.42, 0.06, 0.12, -0.02, 1]],
      [0.79, [0.34, 0.150, -0.02, 0.985, 0.13, 0.03, 0.02, -0.12, 1]],
      [0.89, [0.35, 0.158, -0.02, 0.985, 0.16, 0.02, 0, -0.20, 1]],
      [1, [0.355, 0.150, -0.02, 0.985, 0.14, 0.03, 0, -0.24, 1]],
      [1.16, [0.33, 0.158, -0.05, 0.86, 0.48, 0.16, -0.05, -0.26, 1]],
      [1.33, [0.235, 0.25, -0.11, 0.62, 0.72, 0.30, 0, -0.38, 0.92]],
    ],
    spine: [
      [0, [0, 0, 0, 0, 0, 0]],
      [0.11, [-0.05, -0.20, 0.16, 0.06, 0.30, -0.16]],
      [0.30, [0.10, 0.04, 0.10, 0.10, 0.34, 0.10]],
      [0.50, [0.26, 0.26, -0.12, 0.10, 0.36, 0.24]],
      [0.66, [0.30, 0.34, -0.20, 0.14, 0.42, 0.14]],
      [0.80, [0.24, 0.16, -0.10, 0.16, 0.24, 0.02]],
      [0.89, [0.22, 0.25, -0.06, 0.12, 0.38, 0.02]],
      [1, [0.24, 0.22, -0.06, 0.12, 0.30, 0.04]],
      [1.16, [0.28, 0.20, -0.10, 0.02, 0.26, 0.10]],
      [1.33, [0.24, 0.04, -0.16, -0.10, 0.16, 0.06]],
    ],
    nearLeg: [
      [0.20, [0.05, 0.10, 0.06, 0.25, 0.2, 1]],
      [0.50, [-0.08, 0.085, 0.02, 0.25, 0.3, 1]],
      [0.66, [-0.15, 0.080, 0, 0.25, 0.2, 1]],
      [0.82, [-0.16, 0.076, -0.01, 0.25, 0.06, 1]],
      [1, [-0.17, 0.075, -0.02, 0.25, 0.04, 1]],
      [1.18, [-0.10, 0.080, -0.12, 0.15, 0.1, 1]],
      [1.33, [0.02, 0.085, -0.34, 0.1, 0.1, 1]],
    ],
    farLeg: [
      [0.10, [-0.22, 0.10, 0.02, -0.1, 0.2, 1]],
      [0.32, [-0.40, 0.27, -0.10, -0.1, 0.25, 1]],
      [0.52, [-0.36, 0.42, 0.02, -0.05, 0.4, 1]],
      [0.66, [-0.33, 0.37, 0.13, 0, 0.5, 1]],
      [0.84, [-0.30, 0.15, 0.27, 0.1, 0.5, 1]],
      [0.93, [-0.28, 0.105, 0.27, 0.1, 0.45, 1]],
      [1, [-0.27, 0.10, 0.26, 0.1, 0.45, 1]],
      [1.12, [-0.23, 0.13, 0.20, 0, 0.8, 1]],
      [1.24, [...POST, -0.10, 0.9, 0.9]],
    ],
    nearArm: [
      [0, [0.30, 0.80, 0.02, 0.4, 0, -1]],
      [0.12, [0.36, 0.86, 0.10, 0.4, -0.2, -1]],
      [0.30, [0.62, 0.78, 0.24, 0.1, -0.5, -0.8]],
      [0.48, [0.92, 0.42, 0.26, -0.3, -0.5, -0.8]],
      [0.63, [0.98, 0.062, 0.27, -0.7, -0.2, -0.5]],
      [0.80, [0.95, 0.050, 0.33, -0.9, -0.1, -0.2]],
      [1, [0.93, 0.050, 0.33, -0.9, -0.1, -0.2]],
      [1.16, [0.88, 0.050, 0.28, -0.7, 0, -0.6]],
      [1.33, [0.80, 0.055, 0.20, -0.2, 0.2, -0.9]],
      [1.41, [0.74, 0.085, 0.18, 0.1, 0.2, -0.9]],
    ],
    farArm: [
      [0, [-0.29, 0.81, 0.0, -0.4, 0, -1]],
      [0.13, [-0.44, 0.90, 0.06, -0.5, -0.4, -0.8]],
      [0.32, [-0.50, 1.18, 0.20, -0.5, -0.7, -0.4]],
      [0.50, [-0.08, 1.12, 0.36, -0.5, 0.2, -0.6]],
      [0.66, [0.42, 0.60, 0.46, -0.4, 0.7, 0.1]],
      [0.80, [0.66, 0.085, 0.38, -0.5, 0.6, 0.5]],
      [0.90, [0.67, 0.050, 0.36, -0.5, 0.6, 0.5]],
      [1.18, [0.60, 0.050, 0.38, -0.7, 0.5, 0.2]],
      [1.32, [0.34, 0.26, 0.34, -0.8, 0.3, -0.1]],
    ],
    // how much of a flat boot or palm the limb end keeps
    nearSole: [[0, 1], [0.34, 1], [0.56, 0], [2, 0]],
    farSole: [[0, 1], [0.10, 1], [0.26, 0], [1.10, 0], [1.24, 1], [2, 1]],
    nearPalm: [[0, 0], [0.38, 0], [0.62, 1], [1.38, 1], [1.50, 0], [2, 0]],
    farPalm: [[0, 0], [0.60, 0], [0.80, 1], [1.20, 1], [1.32, 0.2], [1.50, 0.8], [1.66, 0.8], [1.80, 0], [2, 0]],
    nearHold: [0.34, 0.66],
    farHold: [0.10, 0.36],
  },

  // Shoved in the back: hips first, chest and head late, knees, then the hands
  // and forearms take the weight and he slides a little on his front.
  front: {
    body: [
      [0, [0, 0.79, -0.07, 0, 1, 0, 0, 0, 1]],
      [0.10, [0, 0.785, -0.03, 0, 1, -0.05, 0, 0.05, 1]],
      [0.28, [0.01, 0.71, 0.03, 0.03, 0.93, 0.34, 0, -0.34, 0.93]],
      [0.46, [0.02, 0.50, 0.08, 0.05, 0.78, 0.62, 0, -0.62, 0.78]],
      [0.60, [0.02, 0.36, 0.13, 0.05, 0.52, 0.85, 0, -0.85, 0.52]],
      [0.74, [0.02, 0.185, 0.19, 0.04, 0.22, 0.97, 0, -0.97, 0.22]],
      [0.86, [0.02, 0.128, 0.21, 0.03, 0.12, 0.99, 0, -0.99, 0.12]],
      [1, [0.02, 0.125, 0.21, 0.03, 0.16, 0.985, 0, -0.985, 0.16]],
      [1.18, [0.02, 0.20, 0.15, 0.03, 0.42, 0.90, 0, -0.90, 0.42]],
      [1.34, [0.05, 0.39, -0.05, 0.08, 0.50, 0.86, 0, -0.86, 0.50]],
    ],
    spine: [
      [0, [0, 0, 0, 0, 0, 0]],
      [0.11, [-0.22, 0.02, 0.04, -0.34, 0, 0]],
      [0.28, [-0.06, 0.02, 0.10, 0.10, 0, 0]],
      [0.50, [0.12, 0.02, 0.12, -0.16, 0, 0.06]],
      [0.70, [0.04, 0, 0.06, -0.50, 0, 0.10]],
      [0.82, [-0.16, 0, 0.02, -0.34, 0.04, 0.16]],
      [1, [-0.22, 0.02, 0, -0.46, 0.06, 0.18]],
      [1.18, [0, 0, -0.04, -0.44, 0.04, 0.10]],
      [1.34, [0.18, -0.02, -0.08, -0.40, 0, 0]],
    ],
    nearLeg: [
      [0.24, [0.10, 0.12, -0.10, 0.1, -0.1, 1]],
      [0.50, [0.11, 0.15, -0.32, 0.1, -0.4, 1]],
      [0.66, [0.11, 0.17, -0.42, 0.15, -0.8, 0.6]],
      [0.82, [0.11, 0.105, -0.50, 0.3, -0.9, 0.2]],
      [1, [0.11, 0.095, -0.50, 0.3, -0.9, 0.2]],
      [1.18, [0.13, 0.10, -0.50, 0.4, -0.7, 0.6]],
      [1.34, [0.13, 0.10, -0.52, 0.2, -0.2, 1]],
    ],
    farLeg: [
      [0.14, [-0.11, 0.12, -0.12, -0.1, 0, 1]],
      [0.40, [-0.12, 0.26, -0.40, -0.1, -0.4, 1]],
      [0.62, [-0.13, 0.36, -0.48, -0.15, -0.9, 0.5]],
      [0.80, [-0.14, 0.14, -0.50, -0.3, -0.9, 0.2]],
      [0.90, [-0.14, 0.10, -0.51, -0.3, -0.9, 0.2]],
      [1, [-0.14, 0.095, -0.51, -0.3, -0.9, 0.2]],
      [1.16, [-0.17, 0.12, -0.40, -0.7, -0.3, 0.7]],
      [1.30, [-0.19, 0.16, -0.10, -0.5, 0.3, 1]],
    ],
    nearArm: [
      [0, [0.30, 0.80, 0.02, 0.4, 0, -1]],
      [0.12, [0.38, 0.88, -0.10, 0.5, 0, -0.8]],
      [0.30, [0.32, 0.98, 0.42, 0.7, -0.5, -0.4]],
      [0.50, [0.28, 0.50, 0.70, 0.8, -0.2, -0.4]],
      [0.66, [0.29, 0.060, 0.78, 0.8, 0.1, -0.4]],
      [0.84, [0.30, 0.050, 0.80, 0.8, -0.1, -0.5]],
      [1, [0.30, 0.050, 0.80, 0.8, -0.1, -0.5]],
      [1.18, [0.27, 0.050, 0.70, 0.8, 0, -0.5]],
      [1.36, [0.26, 0.055, 0.56, 0.7, 0, -0.6]],
    ],
    farArm: [
      [0, [-0.29, 0.81, 0.0, -0.4, 0, -1]],
      [0.12, [-0.38, 0.88, -0.14, -0.5, 0, -0.8]],
      [0.32, [-0.36, 1.02, 0.36, -0.7, -0.5, -0.4]],
      [0.53, [-0.28, 0.50, 0.70, -0.8, -0.2, -0.4]],
      [0.70, [-0.27, 0.060, 0.80, -0.8, 0.1, -0.4]],
      [0.84, [-0.25, 0.050, 0.86, -0.8, -0.1, -0.5]],
      [1, [-0.25, 0.050, 0.86, -0.8, -0.1, -0.5]],
      [1.18, [-0.26, 0.050, 0.72, -0.8, 0, -0.5]],
      [1.32, [-0.27, 0.10, 0.52, -0.8, 0.1, -0.5]],
    ],
    nearSole: [[0, 1], [0.26, 1], [0.50, 0], [2, 0]],
    farSole: [[0, 1], [0.12, 1], [0.32, 0], [1.24, 0], [1.38, 1], [2, 1]],
    nearPalm: [[0, 0], [0.42, 0], [0.66, 1], [1.38, 1], [1.50, 0], [2, 0]],
    farPalm: [[0, 0], [0.46, 0], [0.70, 1], [1.24, 1], [1.36, 0.2], [1.50, 0.8], [1.66, 0.8], [1.80, 0], [2, 0]],
    nearHold: [0.24, 0.56],
    farHold: [0.14, 0.44],
  },

  // Knocked onto his back: the head snaps forward, he sits down hard, the legs
  // come up as the back rolls down onto the elbows.
  back: {
    body: [
      [0, [0, 0.79, -0.07, 0, 1, 0, 0, 0, 1]],
      [0.10, [0, 0.785, -0.10, 0, 1, -0.10, 0, 0.10, 1]],
      [0.28, [0.01, 0.70, -0.18, 0.03, 0.93, -0.36, 0, 0.36, 0.93]],
      [0.46, [0.02, 0.45, -0.29, 0.04, 0.88, -0.47, 0, 0.47, 0.88]],
      [0.63, [0.02, 0.145, -0.39, 0.05, 0.80, -0.60, 0, 0.60, 0.80]],
      [0.77, [0.02, 0.140, -0.41, 0.06, 0.42, -0.90, 0, 0.90, 0.42]],
      [0.89, [0.02, 0.132, -0.42, 0.07, 0.24, -0.97, 0, 0.97, 0.24]],
      [1, [0.02, 0.132, -0.42, 0.07, 0.32, -0.95, 0, 0.95, 0.32]],
      [1.17, [0.03, 0.145, -0.39, 0.22, 0.78, -0.58, 0.02, 0.58, 0.80]],
      [1.33, [0.09, 0.25, -0.28, 0.46, 0.88, 0.04, 0.05, -0.05, 1]],
    ],
    spine: [
      [0, [0, 0, 0, 0, 0, 0]],
      [0.11, [0.22, 0.02, 0.05, 0.34, 0, 0]],
      [0.30, [0.20, 0.02, 0.08, 0.20, 0, 0]],
      [0.55, [0.34, 0.02, 0.06, 0.26, 0, 0]],
      [0.70, [0.44, 0.04, 0.02, 0.40, 0, 0]],
      [0.86, [0.30, 0.04, 0, 0.50, 0, 0]],
      [1, [0.36, 0.05, -0.04, 0.40, 0, 0]],
      [1.17, [0.40, 0.03, -0.12, 0.16, 0, 0]],
      [1.33, [0.28, 0.06, -0.16, -0.06, 0.10, 0]],
    ],
    nearLeg: [
      [0.30, [0.14, 0.094, 0.20, 0.2, 0.3, 1]],
      [0.60, [0.15, 0.094, 0.16, 0.2, 0.5, 1]],
      [0.76, [0.15, 0.23, 0.17, 0.2, 0.6, 1]],
      [0.92, [0.15, 0.098, 0.13, 0.2, 0.6, 1]],
      [1, [0.15, 0.094, 0.12, 0.2, 0.6, 1]],
      [1.15, [0.10, 0.085, 0.02, 0.7, 0.6, 1]],
      [1.29, [0.02, 0.080, -0.24, 0.5, 0.2, 1]],
      [1.38, [0.08, 0.090, -0.40, 0.2, 0, 1]],
    ],
    farLeg: [
      [0.20, [-0.16, 0.10, 0.24, -0.15, 0.3, 1]],
      [0.46, [-0.17, 0.20, 0.26, -0.15, 0.5, 1]],
      [0.70, [-0.16, 0.52, 0.22, -0.1, 0.8, 1]],
      [0.80, [-0.16, 0.48, 0.22, -0.1, 0.8, 1]],
      [0.97, [-0.15, 0.098, 0.13, -0.15, 0.6, 1]],
      [1.10, [...POST, -0.14, 0.7, 1]],
    ],
    nearArm: [
      [0, [0.30, 0.80, 0.02, 0.4, 0, -1]],
      [0.12, [0.33, 0.96, 0.24, 0.5, -0.6, -0.4]],
      [0.28, [0.46, 1.08, 0.14, 0.4, -0.7, -0.6]],
      [0.46, [0.54, 0.52, -0.52, 0.5, -0.2, -0.8]],
      [0.62, [0.42, 0.062, -0.76, 0.5, 0, -0.8]],
      [0.80, [0.40, 0.050, -0.70, 0.5, -0.4, -0.8]],
      [1, [0.40, 0.050, -0.70, 0.5, -0.4, -0.8]],
      [1.17, [0.50, 0.050, -0.66, 0.6, -0.1, -0.7]],
      [1.34, [0.62, 0.055, -0.36, 0.5, 0, -0.8]],
      [1.41, [0.60, 0.10, -0.26, 0.5, 0, -0.8]],
    ],
    farArm: [
      [0, [-0.29, 0.81, 0.0, -0.4, 0, -1]],
      [0.12, [-0.31, 0.98, 0.28, -0.5, -0.6, -0.4]],
      [0.31, [-0.50, 1.14, 0.18, -0.4, -0.7, -0.6]],
      [0.50, [-0.54, 0.50, -0.50, -0.5, -0.2, -0.8]],
      [0.66, [-0.40, 0.062, -0.76, -0.5, 0, -0.8]],
      [0.82, [-0.38, 0.050, -0.72, -0.5, -0.4, -0.8]],
      [1, [-0.38, 0.050, -0.72, -0.5, -0.4, -0.8]],
      [1.12, [-0.36, 0.055, -0.62, -0.7, 0, -0.7]],
      [1.30, [-0.30, 0.42, 0.02, -0.9, 0, -0.4]],
    ],
    nearSole: [[0, 1], [0.60, 1], [0.76, 0.6], [0.92, 1], [1.08, 1], [1.22, 0], [2, 0]],
    farSole: [[0, 1], [0.16, 1], [0.34, 0.3], [0.80, 0.4], [0.97, 1], [2, 1]],
    nearPalm: [[0, 0], [0.38, 0], [0.62, 1], [1.38, 1], [1.50, 0], [2, 0]],
    farPalm: [[0, 0], [0.42, 0], [0.66, 1], [1.10, 1], [1.24, 0], [1.38, 0.2], [1.50, 0.8], [1.66, 0.8], [1.80, 0], [2, 0]],
    nearHold: [0.52, 0.70],
    farHold: [0.18, 0.44],
  },
};

const TRACKS = {};
for (const [mode, fall] of Object.entries(FALLS)) {
  const t = TRACKS[mode] = {};
  for (const key of ['body', 'spine', 'nearLeg', 'farLeg', 'nearArm', 'farArm']) t[key] = curve([...fall[key], ...RISE[key]]);
  for (const key of ['nearSole', 'farSole', 'nearPalm', 'farPalm']) t[key] = curve(fall[key]);
  t.nearHold = fall.nearHold;
  t.farHold = fall.farHold;
  t.steps = mode === 'side';
}

// The body keeps this much between its joints and the grass.
const CLEAR = { knee: 0.058, elbow: 0.048, wrist: 0.042, toe: 0.018, hips: 0.120, chest: 0.115, shoulder: 0.066, head: 0.125 };

export function createKnockdown({ root, model, hips, spines, neck, head, arms, legs, relaxHand }) {
  root.updateMatrixWorld(true);
  const invModel = model.getWorldQuaternion(new THREE.Quaternion()).invert();
  const rest = (b) => b.getWorldQuaternion(new THREE.Quaternion()).premultiply(invModel);
  const at = (b) => b.getWorldPosition(new THREE.Vector3());
  const trunk = [hips, ...spines, neck, head].map((b) => ({ b, bind: b.quaternion.clone() }));
  const [lumbar, chest, spine] = spines;

  const basis = new THREE.Matrix4();
  const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
  // A turn from the axes (hinge, against the bone, forward) to the world.
  function limbQ(out, hinge, along) {
    _y.copy(along).negate().normalize();
    _x.copy(hinge).addScaledVector(_y, -hinge.dot(_y)).normalize();
    return out.setFromRotationMatrix(basis.makeBasis(_x, _y, _z.crossVectors(_x, _y)));
  }

  const legKit = legs.map((L) => {
    const hip = at(L.thigh), knee = at(L.shin), ankle = at(L.foot), toe = at(L.toe);
    const q = new THREE.Quaternion();
    return {
      ...L,
      upper: hip.distanceTo(knee),
      lower: knee.distanceTo(ankle),
      sole: ankle.y,
      thighQ: limbQ(new THREE.Quaternion(), X, knee.clone().sub(hip)).invert().multiply(rest(L.thigh)),
      shinQ: limbQ(q, X, ankle.clone().sub(knee)).clone().invert().multiply(rest(L.shin)),
      footQ: rest(L.foot),
      // the boot as it hangs from the shin
      hangQ: limbQ(q, X, ankle.clone().sub(knee)).clone().invert().multiply(rest(L.foot)),
      length: ankle.distanceTo(toe),
      out: new THREE.Vector3(),
      boot: new THREE.Quaternion(),
      u: Infinity,
    };
  });
  const armKit = arms.map((A) => {
    const wrist = at(A.hand);
    const fingers = (A.knuckle ? at(A.knuckle) : at(A.hand).setX(wrist.x + A.side)).sub(wrist).normalize();
    // Arms hang out to the sides with the palms down in the bind pose.
    return {
      ...A,
      upperLength: at(A.upper).distanceTo(at(A.fore)),
      lower: at(A.fore).distanceTo(wrist),
      palmQ: limbQ(new THREE.Quaternion(), Y, fingers).invert().multiply(rest(A.hand)),
      out: new THREE.Vector3(),
      u: Infinity,
    };
  });

  const body = new Float64Array(9);
  const flex = new Float64Array(6);
  const limb = new Float64Array(6);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
  const _up = new THREE.Vector3(), _front = new THREE.Vector3(), _left = new THREE.Vector3();
  const _pole = new THREE.Vector3(), _hinge = new THREE.Vector3(), _reach = new THREE.Vector3(), _end = new THREE.Vector3();
  const _mid = new THREE.Vector3(), _axis = new THREE.Vector3(), _side = new THREE.Vector3(), _toe = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _pelvis = new THREE.Quaternion();
  const homes = [new THREE.Vector3(), new THREE.Vector3()];
  const homeQ = [new THREE.Quaternion(), new THREE.Quaternion()];

  function setWorldQ(b, q, w) {
    b.parent.getWorldQuaternion(_q3).invert().multiply(q);
    b.quaternion.slerp(_q3, w);
    b.updateMatrixWorld(true);
  }
  function turnBone(b, axis, angle) {
    if (Math.abs(angle) < 1e-5) return;
    _axis.copy(axis).applyQuaternion(_pelvis);
    _q.setFromAxisAngle(_axis, angle).multiply(b.getWorldQuaternion(_q2));
    setWorldQ(b, _q, 1);
  }

  let mirror = 1, cosTurn = 1, sinTurn = 0, shiftX = 0, shiftZ = 0;
  // From the frame of the fall to the frame of the root.
  function place(out, x, y, z, point = false) {
    x *= mirror;
    out.set(x * cosTurn + z * sinTurn, y, z * cosTurn - x * sinTurn);
    if (point) out.x += shiftX, out.z += shiftZ;
    return out;
  }
  const toWorld = (v) => v.applyQuaternion(root.quaternion);

  // How far a joint follows its new direction this frame. A limb that has to
  // change sides swings there instead of flipping. One without a past is set.
  const follow = (kit, u) => (kit.u <= u && u - kit.u < 0.1 ? 1 - Math.exp((kit.u - u) * 30) : 1);

  // Two bones from `from` to `_end`, the joint between them towards `_pole` but
  // never under the grass: a knee pressed to the ground slides along it, and
  // stays on the side it is on. Leaves the joint in _mid, the hinge in _hinge.
  function bend(kit, u, from, upper, lower, floor) {
    _reach.subVectors(_end, from);
    const d = clamp(_reach.length(), Math.abs(upper - lower) + 0.03, (upper + lower) * 0.997);
    _reach.normalize();
    _end.copy(from).addScaledVector(_reach, d);
    const amount = follow(kit, u);
    if (amount < 1) toWorld(_side.copy(kit.out));
    else _side.copy(_pole).setY(0);
    _pole.addScaledVector(_reach, -_pole.dot(_reach)).normalize();
    const along = (upper * upper - lower * lower + d * d) / (2 * d);
    const height = Math.sqrt(Math.max(0, upper * upper - along * along));
    _hinge.crossVectors(_pole, _reach);
    const turnTo = (angle) => {
      _pole.multiplyScalar(Math.cos(angle)).addScaledVector(_hinge, Math.sin(angle)).normalize();
      _hinge.crossVectors(_pole, _reach);
    };
    const base = from.y + _reach.y * along;
    const rest = (side, level) => {
      const spread = Math.hypot(_pole.y, _hinge.y) * height;
      if (base + _pole.y * height >= level || spread < 1e-5) return;
      const phi = Math.atan2(_hinge.y, _pole.y);
      const open = Math.acos(clamp((level - base) / spread, -1, 1));
      const outward = (angle) => _pole.dot(side) * Math.cos(angle) + _hinge.dot(side) * Math.sin(angle);
      turnTo(outward(phi - open) > outward(phi + open) ? phi - open : phi + open);
    };
    rest(_side, floor);
    if (amount < 1) {
      turnTo(Math.atan2(_hinge.dot(_side), _pole.dot(_side)) * (1 - amount));
      rest(_side.copy(_pole), floor - 0.02);
    }
    kit.out.copy(_pole).applyQuaternion(_q.copy(root.quaternion).invert());
    _mid.copy(from).addScaledVector(_reach, along).addScaledVector(_pole, height);
  }

  function poseTrunk(u, tracks, w) {
    tracks.body(u, body);
    tracks.spine(u, flex);
    for (const { b, bind } of trunk) b.quaternion.slerp(bind, w);
    // Pelvis: where it is and which way it lies.
    place(_up, body[3], body[4], body[5]).normalize();
    place(_front, body[6], body[7], body[8]);
    _front.addScaledVector(_up, -_front.dot(_up)).normalize();
    _left.crossVectors(_up, _front);
    _q.setFromRotationMatrix(basis.makeBasis(_left, _up, _front));
    root.updateMatrixWorld(true);
    root.worldToLocal(hips.getWorldPosition(_a));
    _b.copy(_a).sub(model.position).applyQuaternion(_q2.copy(model.quaternion).invert());
    model.quaternion.slerp(_q, w);
    place(_c, body[0], body[1], body[2], true);
    _c.lerpVectors(_a, _c, w);
    model.position.copy(_c).sub(_b.applyQuaternion(model.quaternion));
    root.updateMatrixWorld(true);
    model.getWorldQuaternion(_pelvis);
    const s = mirror;
    [lumbar, chest, spine].forEach((b, i) => {
      const part = (i === 1 ? 0.3 : 0.35) * w;
      turnBone(b, X, flex[0] * part);
      turnBone(b, Z, s * flex[1] * part);
      turnBone(b, Y, s * flex[2] * part);
    });
    for (const [b, part] of [[neck, 0.45 * w], [head, 0.55 * w]]) {
      turnBone(b, X, flex[3] * part);
      turnBone(b, Z, s * flex[4] * part);
      turnBone(b, Y, s * flex[5] * part);
    }
    // Rest on the grass, not in it.
    let sink = 0;
    const press = (b, radius) => { sink = Math.max(sink, radius - _d.setFromMatrixPosition(b.matrixWorld).y); };
    press(hips, CLEAR.hips);
    press(spine, CLEAR.chest);
    press(head, CLEAR.head);
    for (const A of arms) press(A.upper, CLEAR.shoulder);
    if (sink > 0) {
      model.position.y += sink * w;
      root.updateMatrixWorld(true);
    }
  }

  function poseLeg(index, u, tracks, marks, w) {
    const L = legKit[index];
    const near = L.side === mirror;
    const track = near ? tracks.nearLeg : tracks.farLeg;
    const hold = near ? tracks.nearHold : tracks.farHold;
    const home = homes[index];
    track(u, limb);
    place(_end, limb[0], limb[1], limb[2], true);
    let flat = clamp((near ? tracks.nearSole : tracks.farSole)(u), 0, 1);
    // The boot he stood on stays on its own patch of grass at first.
    let held = 1 - smooth(u, hold[0], hold[1]);
    if (held > 0) {
      const mark = marks?.[index];
      if (mark) root.worldToLocal(_a.set(mark.x, 0, mark.z)).setY(L.sole);
      else _a.copy(home).setY(L.sole);
      // He steps after it when the body has already left that patch behind.
      if (tracks.steps) held *= 1 - smooth(Math.hypot(_a.x - _end.x, _a.z - _end.z), 0.22, 0.62) * smooth(u, 0.12, 0.34);
      _end.lerp(_a, held);
    }
    // At the end the boots find the stance he is going to stand in.
    const arrive = near ? smooth(u, 1.66, 1.88) : smooth(u, 1.86, 1.97);
    if (arrive > 0) {
      // The kneeling leg is already in the air. The front boot takes a
      // short step if the stance needs one.
      const y = near ? _end.y : home.y + 0.4 * Math.sin(Math.PI * arrive) * Math.min(0.2, Math.hypot(home.x - _end.x, home.z - _end.z));
      _end.lerp(home, arrive);
      _end.y = near ? Math.max(home.y, y) : y;
      flat = Math.max(flat, arrive);
    }
    root.localToWorld(_end);
    _end.y = Math.max(_end.y, 0.05);
    toWorld(place(_pole, limb[3], limb[4], limb[5]));
    L.thigh.getWorldPosition(_a);
    // A knee points up over a boot that is ahead, and down before one behind.
    _b.subVectors(_end, _a).normalize();
    _pole.y += (_b.x * _pole.x + _b.z * _pole.z) / Math.max(0.2, Math.hypot(_pole.x, _pole.z));
    const far = _a.distanceTo(_end) / (L.upper + L.lower);
    flat *= 1 - smooth(far, 0.98, 1.12);
    bend(L, u, _a, L.upper, L.lower, CLEAR.knee);
    _b.subVectors(_mid, _a);
    setWorldQ(L.thigh, limbQ(_q, _hinge, _b).multiply(L.thighQ), w);
    _b.subVectors(_end, _mid);
    limbQ(_q, _hinge, _b);
    setWorldQ(L.shin, _q2.copy(_q).multiply(L.shinQ), w);
    // A loose boot points away from the shin. A loaded one lies flat, or
    // rolls up onto its toes when the ankle rises over it.
    _b.copy(_hinge).normalize();
    _q2.setFromAxisAngle(_b, 0.55).multiply(_q).multiply(L.hangQ);
    if (flat > 0) {
      const heel = Math.asin(clamp((_end.y - L.sole) / L.length, 0, 0.9));
      _q.copy(root.quaternion).multiply(_q3.setFromAxisAngle(Y, L.side * 0.16)).multiply(_q3.setFromAxisAngle(X, heel)).multiply(L.footQ);
      if (arrive > 0) _q.slerp(homeQ[index], arrive);
      _q2.slerp(_q, flat);
    }
    // Keep the toes out of the ground whatever the shin does: lay them along
    // it, trailing from the knee if they hang.
    _toe.copy(L.toe.position).multiply(L.foot.getWorldScale(_c));
    layToes(L, CLEAR.toe, 0.05);
    _q.copy(root.quaternion).invert().multiply(_q2);
    L.boot.slerp(_q, follow(L, u));
    L.u = u;
    _q2.copy(root.quaternion).multiply(L.boot);
    layToes(L, 0.012, 0.01);
    L.boot.copy(root.quaternion).invert().multiply(_q2);
    setWorldQ(L.foot, _q2, w);
  }

  // Turns the boot in _q2 until its toes clear the grass.
  function layToes(L, level, trail) {
    _b.copy(_toe).applyQuaternion(_q2);
    if (_end.y + _b.y >= level) return;
    const dy = level - _end.y;
    _d.subVectors(_end, _mid).setY(0).normalize();
    _c.set(_b.x, 0, _b.z).addScaledVector(_d, trail);
    _c.setLength(Math.sqrt(Math.max(1e-6, L.length * L.length - dy * dy))).y = dy;
    _q2.premultiply(_q.setFromUnitVectors(_b.normalize(), _c.normalize()));
  }

  function poseArm(index, u, tracks, w) {
    const A = armKit[index];
    const near = A.side === mirror;
    (near ? tracks.nearArm : tracks.farArm)(u, limb);
    const palm = clamp((near ? tracks.nearPalm : tracks.farPalm)(u), 0, 1);
    root.localToWorld(place(_end, limb[0], limb[1], limb[2], true));
    _end.y = Math.max(_end.y, CLEAR.wrist);
    toWorld(place(_pole, limb[3], limb[4], limb[5]));
    A.upper.getWorldPosition(_a);
    bend(A, u, _a, A.upperLength, A.lower, CLEAR.elbow);
    A.u = u;
    swing(A.upper, A.fore, _b.subVectors(_mid, _a), w);
    swing(A.fore, A.hand, _b.subVectors(_end, A.fore.getWorldPosition(_a)), w);
    relaxHand(A, Math.max(0.35, palm) * w);
    if (palm > 0) {
      // Fingers on along the forearm, palm to the ground.
      A.hand.getWorldPosition(_c);
      _b.subVectors(_c, _a);
      _b.y = 0;
      if (_b.lengthSq() < 1e-4) toWorld(_b.set(A.side * 0.4, 0, 1));
      _b.normalize();
      _b.y = -0.10;
      setWorldQ(A.hand, limbQ(_q, Y, _b).multiply(A.palmQ), palm * w);
    }
  }

  function swing(b, child, dir, w) {
    b.getWorldPosition(_c);
    child.getWorldPosition(_d).sub(_c).normalize();
    _q.setFromUnitVectors(_d, dir.normalize()).multiply(b.getWorldQuaternion(_q2));
    setWorldQ(b, _q, w);
  }

  // Where the locomotion rig has the boots, before any pose goes on top: the
  // stance he is going to get up into.
  function stance() {
    legs.forEach((L, i) => {
      root.worldToLocal(L.foot.getWorldPosition(homes[i]));
      L.foot.getWorldQuaternion(homeQ[i]);
    });
  }

  function pose(a, w) {
    const tracks = TRACKS[a.mode] || TRACKS.back;
    const phase = clamp(a.phase ?? 0, 0, 1);
    const u = a.type === 'getup' ? 1 + phase : phase;
    mirror = a.side < 0 ? -1 : 1;
    const turn = (a.turn ?? 0) * smooth(u, 0.04, 0.55) * (1 - smooth(u, 1.12, 1.48));
    cosTurn = Math.cos(turn);
    sinTurn = Math.sin(turn);
    const stand = homes[mirror > 0 ? 1 : 0];
    const settle = smooth(u, 1.02, 1.36);
    shiftX = clamp(stand.x - mirror * POST[0], -0.12, 0.12) * settle;
    shiftZ = clamp((stand.z - POST[2]) * 0.55, -0.22, 0.22) * settle;
    poseTrunk(u, tracks, w);
    poseLeg(0, u, tracks, a.marks, w);
    poseLeg(1, u, tracks, a.marks, w);
    poseArm(0, u, tracks, w);
    poseArm(1, u, tracks, w);
  }

  return { stance, pose };
}
