import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import {
  SHIELD_ACTIVE,
  SHIELD_COLLAPSE,
  SHIELD_CURVE,
  SHIELD_ERUPT,
  SHIELD_HEIGHT,
  SHIELD_SPAN,
} from './waterShield.js';
import * as shaders from '../shaders/waterShield.js';

function createSprayGeometry(crestCount, impactCount) {
  const rng = mulberry32(7331);
  const total = crestCount + impactCount;
  const positions = new Float32Array(total * 3);
  const seeds = new Float32Array(total * 4);
  for (let i = 0; i < total; i++) {
    seeds[i * 4] = rng();
    seeds[i * 4 + 1] = rng();
    seeds[i * 4 + 2] = rng();
    seeds[i * 4 + 3] = i < crestCount ? 0 : 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  return geo;
}

export function createWaterShieldEffect(scene, shared, sky, quality) {
  const low = quality.tier === 'low';
  const group = new THREE.Group();
  group.name = 'perisai-air';
  group.visible = false;
  scene.add(group);

  const u = {
    uNoise: shared.uNoise,
    uNight: shared.uNight,
    uZenith: sky.uZenith,
    uHorizon: sky.uHorizon,
    uSunColor: sky.uSunColor,
    uSunDir: sky.uSunDir,
    uTime: { value: 0 },
    uCastPhase: { value: 0 },
    uEruptAge: { value: -1 },
    uActiveDur: { value: SHIELD_ACTIVE },
    uCollapseDur: { value: SHIELD_COLLAPSE },
    uSpan: { value: SHIELD_SPAN },
    uHeight: { value: SHIELD_HEIGHT },
    uCurve: { value: SHIELD_CURVE },
    uOutDir: { value: 1 },
    uImpactPos: { value: new THREE.Vector3() },
    uImpactAge: { value: 99 },
    uImpactStrength: { value: 0 },
    uPixels: { value: 1 },
  };

  function makePart(name, geo, order, instances = 0) {
    const mat = new THREE.ShaderMaterial({
      name: 'WaterShield-' + name,
      uniforms: u,
      vertexShader: shaders[name + 'Vertex'],
      fragmentShader: shaders[name + 'Fragment'],
      side: THREE.DoubleSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: false,
    });
    const obj = instances > 0
      ? new THREE.InstancedMesh(geo, mat, instances)
      : name === 'spray'
        ? new THREE.Points(geo, mat)
        : new THREE.Mesh(geo, mat);
    obj.name = name;
    obj.layers.set(2);
    obj.frustumCulled = false;
    obj.renderOrder = order;
    group.add(obj);
    return obj;
  }

  const base = makePart('base', new THREE.PlaneGeometry(1, 1, low ? 26 : 44, low ? 26 : 44), 3);
  const ribbons = makePart('ribbon', new THREE.PlaneGeometry(1, 1, low ? 24 : 36, 4), 4, 4);
  const wall = makePart('wall', new THREE.PlaneGeometry(1, 1, low ? 36 : 64, low ? 22 : 40), 5);
  const spray = makePart('spray', createSprayGeometry(low ? 220 : 520, low ? 160 : 380), 6);

  let clock = 0;
  return function update(shield, realDt, pixels) {
    group.visible = shield.visible;
    if (!group.visible) return;
    clock += Math.max(0, realDt);
    group.position.set(shield.center.x, 0, shield.center.z);
    u.uTime.value = clock;
    u.uCastPhase.value = shield.casting ? THREE.MathUtils.clamp(shield.castTime / SHIELD_ERUPT, 0, 1.3) : (shield.active ? 1.3 : 0);
    u.uEruptAge.value = shield.eruptAge;
    u.uOutDir.value = shield.outDir;
    u.uImpactPos.value.copy(shield.impactPos);
    u.uImpactAge.value = shield.impactAge;
    u.uImpactStrength.value = shield.impactStrength;
    u.uPixels.value = pixels;

    base.visible = true;
    ribbons.visible = shield.casting || (shield.eruptAge >= 0 && shield.eruptAge < 0.30);
    wall.visible = shield.active;
    spray.visible = true;
  };
}
