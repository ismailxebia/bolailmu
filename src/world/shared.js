import * as THREE from 'three';
import { FIELD, PALETTE, noGrassRects } from '../config.js';

// Uniform objects shared (by reference) between several materials.
// Map-specific values (field size, palette, bare rectangles, river, line style)
// default to the park's.
export function createSharedUniforms({
  noiseTex,
  parkMap,
  lampMap,
  field = FIELD,
  palette = PALETTE,
  noGrass = noGrassRects(),
  river = null,
  lineStyle = [0, 0],
}) {
  const FIELD = field;
  const PALETTE = palette;
  const c = (hex) => ({ value: new THREE.Color(hex) });
  const rects = noGrass;
  const noGrassVec = [];
  for (let i = 0; i < 8; i++) {
    const r = rects[i] || [0, 0, 0, 0];
    noGrassVec.push(new THREE.Vector4(r[0], r[1], r[2], r[3]));
  }
  return {
    uTime: { value: 0 },
    // xy = wind direction, z = strength, w = unused
    uWind: { value: new THREE.Vector4(0.8, -0.6, 1.0, 0) },
    uNoise: { value: noiseTex },
    uParkMap: { value: parkMap.texture },
    uParkRect: { value: parkMap.rect },
    uField: { value: new THREE.Vector4(FIELD.halfLength, FIELD.halfWidth, FIELD.lineHalf, FIELD.centerCircleR) },
    uField2: { value: new THREE.Vector4(FIELD.penaltyDepth, FIELD.penaltyHalfWidth, FIELD.goalAreaDepth, FIELD.goalAreaHalfWidth) },
    uField3: { value: new THREE.Vector4(FIELD.penaltySpot, FIELD.penaltyArcR, FIELD.cornerR, FIELD.centerSpotR) },
    uGrassDeep: c(PALETTE.grassDeep),
    uGrassMid: c(PALETTE.grassMid),
    uGrassLight: c(PALETTE.grassLight),
    uGrassDry: c(PALETTE.grassDry),
    uGrassCool: c(PALETTE.grassCool),
    uDirt: c(PALETTE.dirt),
    uLineColor: c(PALETTE.line),
    uNoGrass: { value: noGrassVec },
    uNoGrassCount: { value: Math.min(rects.length, 8) },
    // trampling field (set up by trail.js) and the player's contact shade
    uChargeBend: { value: 0 }, // signed curvature of the charge lane
    uChargePath: { value: new THREE.Vector4() }, // dash origin xz, direction xz
    uChargeBurn: { value: new THREE.Vector4(0, 0, 0, 0) }, // distance, flame phase, char, heat
    // Vector4() defaults w to 1. The ground shader discards a 4.14 m disc
    // whenever w is positive, even in modes with no replacement quake mesh.
    uQuake: { value: new THREE.Vector4(0, 0, 0, 0) },
    uScorch: { value: new THREE.Vector4() }, // launch xz, charring, live heat
    uFlood: { value: new THREE.Vector4() }, // centre xz, water radius, drainage
    uTrail: { value: null },
    uTrailRect: { value: new THREE.Vector4(0, 0, 0, 0) },
    uActor: { value: new THREE.Vector4(0, 0, 0.5, 0) },
    uRiver: { value: river ? new THREE.Vector4(river.z, river.amp, river.k, river.phase) : new THREE.Vector4() },
    uRiver2: { value: river ? new THREE.Vector4(river.water, river.cut, 1, 0) : new THREE.Vector4() },
    uLineStyle: { value: new THREE.Vector4(lineStyle[0], lineStyle[1], 0, 0) },
    // night: 0 = day .. 1 = full night (stars, fireflies, lit windows);
    // lamps: how strongly the lamps light their surroundings (see night.js)
    uNight: { value: 0 },
    uAnime: { value: 0 },
    uFireGlow: { value: new THREE.Vector4(0, 0, 0, 0) },
    // an ultimate in full daylight: caster xyz, how far the pitch dims around it
    uHush: { value: new THREE.Vector4(0, 0, 0, 0) },
    uWarmBounce: { value: new THREE.Vector4(0, 0, 0, 0) },
    uVenom: { value: 0 },
    uCoolBounce: { value: new THREE.Vector4(0, 0, 0, 0) },
    uContacts: { value: Array.from({ length: 9 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    // watercolour style (0..1): the grass is painted in clumped strokes
    uPaint: { value: 0 },
    uPixel: { value: 0 },
    uLamps: { value: 0 },
    uLampMap: { value: lampMap.texture },
    uLampRect: { value: lampMap.rect },
    uLampColor: { value: new THREE.Color(1.0, 0.7, 0.36).multiplyScalar(2.4) },
  };
}

export function pickUniforms(shared, names) {
  const out = {};
  for (const n of names) out[n] = shared[n];
  return out;
}

export const GROUND_UNIFORM_NAMES = [
  'uNoise',
  'uParkMap',
  'uParkRect',
  'uField',
  'uField2',
  'uField3',
  'uGrassDeep',
  'uGrassMid',
  'uGrassLight',
  'uGrassDry',
  'uGrassCool',
  'uDirt',
  'uLineColor',
  'uTrail',
  'uTrailRect',
  'uActor',
  'uQuake',
  'uScorch',
  'uChargePath',
  'uChargeBend',
  'uChargeBurn',
  'uRiver',
  'uRiver2',
  'uLineStyle',
];
