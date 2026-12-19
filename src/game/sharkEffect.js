import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import * as shader from '../shaders/shark.js';
import { sharkGeometry, bowWaves } from './sharkGeometry.js';

const { clamp, smoothstep } = THREE.MathUtils;
const RELEASE_DISTANCE = 1.38;
const DORSAL_LENGTH = 1.84; // rear of the loft including the ripple displacement

export function createSharkEffect(scene, shared, sky, quality) {
  const low = quality.tier === 'low';
  const group = new THREE.Group();
  group.name = 'hiu-air';
  group.visible = false;
  scene.add(group);
  const u = {
    uNoise: shared.uNoise, uNight: shared.uNight,
    uZenith: sky.uZenith, uHorizon: sky.uHorizon,
    uSunColor: sky.uSunColor, uSunDir: sky.uSunDir,
    uCharge: { value: 0 }, uLaunch: { value: 0 }, uPivot: { value: new THREE.Vector2() },
    uTime: { value: 0 }, uLength: { value: 0 }, uSheetLength: { value: 0 }, uRise: { value: 0 },
    uPressure: { value: 0 }, uRelease: { value: 0 }, uBurst: { value: 0 }, uFade: { value: 1 }, uPhase: { value: 0 }, uPixels: { value: 1 },
  };
  function part(name, geometry, order, paired = false) {
    const dorsal = name === 'fin' || name === 'orbit';
    const material = new THREE.ShaderMaterial({
      name: 'HiuAir-' + name,
      vertexShader: shader[name + 'Vertex'],
      fragmentShader: shader[name + 'Fragment'],
      uniforms: u,
      defines: dorsal ? { DORSAL: 1 } : {},
      // The fin is a closed loft. Blending its far side leaves dark seams
      // between cross sections as the camera passes.
      side: dorsal ? THREE.FrontSide : THREE.DoubleSide,
      transparent: true,
      depthWrite: dorsal,
      forceSinglePass: true,
    });
    // The two fins and their wakes each share a draw. Their paths are
    // evaluated in the vertex shaders, so neither needs a CPU transform.
    const obj = paired ? new THREE.InstancedMesh(geometry, material, 2)
      : name === 'spray' ? new THREE.Points(geometry, material) : new THREE.Mesh(geometry, material);
    obj.name = name;
    obj.renderOrder = order;
    obj.layers.set(2); // omitted from the kampung reflection
    obj.frustumCulled = false;
    group.add(obj);
    return obj;
  }
  const grid = (x, y) => new THREE.PlaneGeometry(1, 1, low ? x / 2 : x, low ? y / 2 : y);
  const surface = part('surface', grid(84, 52), 3);
  const orbit = part('orbit', sharkGeometry(low, true), 4, true);
  const wake = part('wake', grid(84, 18), 5, true);
  const fin = part('fin', sharkGeometry(low), 4);
  const bow = part('bow', bowWaves(low), 5);
  const crown = part('crown', grid(144, 14), 6);
  const rand = mulberry32(431);
  const sprayGeo = new THREE.BufferGeometry();
  const seeds = Float32Array.from({ length: (low ? 340 : 920) * 3 }, rand);
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const spray = part('spray', sprayGeo, 7);
  const impact = part('impact', new THREE.PlaneGeometry(1, 1), 8);
  impact.material.side = THREE.FrontSide;
  const glovePoint = new THREE.Vector3();

  // All geometry and uniforms live for one map. Idle costs zero draw calls.
  return function update(shot, pixels) {
    const wind = shot.stage === 'windup';
    const end = shot.stage === 'outro';
    group.visible = shot.stage !== 'idle' && (!end || shot.flightTime > 0);
    if (!group.visible) return;
    group.position.set(shot.position.x, 0, shot.position.z);
    group.rotation.y = -Math.atan2(shot.dir.z, shot.dir.x);
    const burst = end ? Math.min(1, shot.age / 0.89) : 0;
    u.uTime.value = wind ? shot.age : shot.windTime + shot.flightTime + (end ? shot.age : 0);
    // A single small billboard stays at the gloves when the fin breaks free.
    const clash = shot.clash;
    const release = shot.releaseAge / 0.21;
    impact.visible = !!clash && clash.releasedAt !== 0 && release < 1;
    u.uPressure.value = shot.pressure;
    u.uRelease.value = release;
    if (impact.visible) {
      if (shot.resisting) glovePoint.copy(shot.position);
      const dx = glovePoint.x - shot.position.x;
      const dz = glovePoint.z - shot.position.z;
      impact.position.set(dx * shot.dir.x + dz * shot.dir.z, glovePoint.y, dz * shot.dir.x - dx * shot.dir.z);
    }
    // Fit the whole dorsal between the ball and the swinging boot. A sprint
    // leaves less room than a standing shot at the same travel distance.
    const runner = shot.player.pos;
    const gap = (shot.position.x - runner.x) * shot.dir.x + (shot.position.z - runner.z) * shot.dir.z;
    const length = Math.max(0, Math.min(6.4, shot.travel, gap - 0.65));
    const radius = shot.ball.R;
    u.uLength.value = length;
    u.uRise.value = clamp((length - radius) / (DORSAL_LENGTH - radius), 0, 1);
    // Only the low foam washes past the base while the fin unfolds.
    const wash = smoothstep(length, 0.07, 0.36) * (1 - smoothstep(length, 1.55, 2.75));
    u.uSheetLength.value = Math.max(0.6, length + 0.46 * wash);
    const charge = shot.charge;
    // The crests peel apart while the tip is already surfacing between them.
    const launching = shot.stage === 'flight' && shot.holdTime > 0 && shot.travel < RELEASE_DISTANCE;
    u.uCharge.value = charge;
    u.uLaunch.value = launching ? shot.travel / RELEASE_DISTANCE : -1;
    if (wind) {
      const lateral = (runner.z - shot.position.z) * shot.dir.x - (runner.x - shot.position.x) * shot.dir.z;
      u.uPivot.value.set(-0.5 * gap, 0.5 * lateral);
    }
    u.uFade.value = (wind ? (0.62 + 0.38 * smoothstep(charge, 0, 0.15)) * smoothstep(shot.age, 0, 0.38) : 1) * (1 - smoothstep(burst, 0.48, 1));
    u.uPhase.value = wind ? 0 : end ? 2 : 1;
    u.uPixels.value = pixels * 0.5;
    u.uBurst.value = burst;
    surface.visible = burst < 1;
    orbit.visible = charge > 0 && charge < 1;
    wake.visible = charge > 0 || launching;
    fin.visible = u.uRise.value > 0 && burst < 0.4;
    bow.visible = fin.visible && !launching;
    crown.visible = burst > 0 && burst < 0.88;
    spray.visible = burst < 1;
    sprayGeo.setDrawRange(0, Math.floor(seeds.length / 3 * (wind ? (charge > 0 ? 0.46 : 0.16) : end || shot.resisting ? 1 : 0.56)));
  };
}
