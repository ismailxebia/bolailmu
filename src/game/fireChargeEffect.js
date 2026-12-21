import * as THREE from 'three';
import { CHARGE_LOAD, CHARGE_RANGE, TRACK_FLAME_TIME, TRACK_CHAR_TIME } from './fireCharge.js';
import { createEmberGeometry, createFireMaterials } from './fireTornadoEffect.js';
import { chargeVertex, kitHeat, trackVertex } from '../shaders/fireCharge.js';

const { smoothstep } = THREE.MathUtils;

function anchors(actor) {
  const root = actor.character.root;
  return ['upper_armL', 'upper_armR', 'hips', 'forearmL', 'forearmR', 'footL', 'footR']
    .map(name => root.getObjectByName('DEF-' + name));
}

// Extend the existing skinned kit, preserving the number, shadows,
// Fire Tornado light and material ID. No duplicate character mesh.
function heatKit(actor, noise, clock) {
  const heat = { value: 0 };
  const mat = actor.character.material;
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + '|tubrukan';
  mat.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    if (!shader.fragmentShader.includes('varying vec3 vKit;')) return;
    shader.uniforms.uKitHeat = heat;
    shader.uniforms.uKitTime = clock;
    shader.uniforms.uChargeNoise = noise;
    shader.fragmentShader = kitHeat + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
      if (uKitHeat > 0.0) {
        float rim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += chargeGlow(vKit, rim, isOpponent);
      }`);
  };
  return heat;
}

export function createFireChargeEffect(scene, shared, sky, quality, npc, player) {
  const group = new THREE.Group();
  group.name = 'tubrukan-api';
  group.visible = false;
  scene.add(group);
  const low = quality.tier === 'low';
  const { u, makeMat } = createFireMaterials(shared, sky);
  const lead = anchors(npc);
  const victims = [player, ...(player.mates ?? [])].map(actor => ({ actor, bones: anchors(actor),
    heat: heatKit(actor, shared.uNoise, u.uTime) }));
  const attackerHeat = heatKit(npc, shared.uNoise, u.uTime);
  // The lane and shirt never overwrite the pitch's Fire Tornado scorch.
  u.uScorch = { value: new THREE.Vector4() };
  const joints = ['uLeft', 'uRight', 'uHips', 'uElbowL', 'uElbowR', 'uFootL', 'uFootR'];
  for (const key of joints) u[key] = { value: new THREE.Vector3() };
  u.uDrive = { value: 0 };
  u.uBurn = { value: 0 };

  const tongues = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, 1, 6), makeMat('ring', chargeVertex), low ? 16 : 28);
  tongues.material.defines.SHIRT_FLAME = 1;
  const spacing = low ? 0.082 : 0.059;
  u.uChargePath = shared.uChargePath;
  u.uChargeBend = shared.uChargeBend;
  u.uChargeBurn = shared.uChargeBurn;
  const lineMat = makeMat('ring', trackVertex);
  lineMat.defines.TRACK_FLAME = 1;
  lineMat.uniforms = {
    ...u, uTrail: shared.uTrail, uTrailRect: shared.uTrailRect,
    uSpacing: { value: spacing }, uScorch: { value: new THREE.Vector4(0, 0, 0, 1) },
  };
  const track = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, 1, 5), lineMat, Math.ceil(CHARGE_RANGE / spacing));
  const sparks = new THREE.Points(createEmberGeometry(low ? 68 : 144, low ? 42 : 96, true), makeMat('ember'));
  sparks.material.defines.CHARGE_TRAIL = CHARGE_RANGE.toFixed(2);
  for (const mesh of [tongues, track, sparks]) {
    mesh.layers.set(2);
    mesh.frustumCulled = false;
    mesh.renderOrder = mesh === sparks ? 8 : 5;
    group.add(mesh);
  }

  return function draw(dt, pixels, reduced, realDt = dt) {
    const a = npc.charge;
    const trail = npc.chargeTrail;
    const victim = victims.find(v => v.actor.reaction?.fireOrigin);
    const r = victim?.actor.reaction;
    const age = r?.fireOrigin ? r.t + (r.phase === 'getup' ? r.duration : 0) : Infinity;
    const burn = 1 - smoothstep(age, 0.34, 0.88);
    const build = a ? 0.42 * smoothstep(a.t, 0, 0.38) + 0.58 * smoothstep(a.t, 0.38, CHARGE_LOAD) : 0;
    const attack = a ? build * (1 - smoothstep(a.brake, 0, 0.94)) : 0;
    const intensity = reduced ? 0.62 : 1;
    attackerHeat.value = attack * intensity;
    for (const v of victims) v.heat.value = v === victim ? burn * intensity * .68 : 0;

    track.visible = !!trail && trail.age < TRACK_FLAME_TIME;
    const lane = shared.uChargeBurn.value;
    if (trail) {
      const { origin, dir, age, length } = trail;
      shared.uChargeBend.value = trail.bend;
      shared.uChargePath.value.set(origin.x, origin.z, dir.x, dir.z);
      const phase = Math.min(1, age / TRACK_FLAME_TIME);
      const ash = (age - TRACK_FLAME_TIME) / TRACK_CHAR_TIME;
      lane.set(length, phase, 1 - smoothstep(ash, 0, 1), 1 - smoothstep(phase, 0.16, 1));
      track.count = Math.ceil(length / spacing);
    } else if (lane.x > 0) lane.set(0, 0, 0, 0);

    tongues.visible = attack > 0 || burn > 0;
    sparks.visible = !reduced && (attack > 0 || track.visible || (burn > 0 && age < 0.48));
    group.visible = tongues.visible || track.visible;
    if (!group.visible) return;
    u.uTime.value += a && !a.travel && !a.brake ? realDt * (0.52 + 0.48 * build) : dt;
    u.uPixels.value = pixels;
    u.uFlightW.value = attack;
    u.uBurstAge.value = burn ? Math.min(1, (age + 0.02) / 0.48) : 0;
    if (!tongues.visible) return;
    u.uDrive.value = a ? a.drive * (1 - a.brake) : 0;
    u.uBurn.value = burn > 0 ? 1 : 0;
    u.uScorch.value.w = (burn || attack) * intensity;
    const bones = burn ? victim.bones : lead;
    for (let i = 0; i < bones.length; i++) bones[i].getWorldPosition(u[joints[i]].value);
    if (a) {
      u.uFlightDir.value.copy(a.dir);
      u.uBallPos.value.copy(npc.pos).setY(0.96);
      u.uTailLen.value = Math.min(1.8, a.travel) * (1 - a.brake);
    }
    if (burn) {
      u.uBurstPos.value.copy(r.fireOrigin);
      u.uDeflectDir.value.set(r.dirX, 0.22, r.dirZ);
    }
  };
}
