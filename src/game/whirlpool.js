import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import { POOL_TIME, STOMP_HIT } from './defense.js';
import * as shaders from '../shaders/whirlpool.js';

export function createWhirlpool(scene, shared, sky, quality) {
  const low = quality.tier === 'low';
  const group = new THREE.Group();
  group.name = 'pusaran';
  group.visible = false;
  scene.add(group);
  const u = {
    uNoise: shared.uNoise, uNight: shared.uNight,
    uHorizon: sky.uHorizon, uZenith: sky.uZenith, uSunDir: sky.uSunDir, uSunColor: sky.uSunColor,
    uAge: { value: 0 }, uRadius: { value: 1 }, uFade: { value: 0 }, uBoot: { value: 0 },
    uPixels: { value: 1 }, uRunner: { value: new THREE.Vector2() }, uTrapped: { value: 0 },
  };
  function part(name, geometry, order) {
    const material = new THREE.ShaderMaterial({
      name: 'Pusaran-' + name,
      uniforms: u,
      vertexShader: shaders[name + 'Vertex'],
      fragmentShader: shaders[name + 'Fragment'],
      side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false,
    });
    const obj = name === 'sheet' ? new THREE.InstancedMesh(geometry, material, 2)
      : name === 'spray' ? new THREE.Points(geometry, material) : new THREE.Mesh(geometry, material);
    obj.name = name;
    obj.layers.set(2);
    obj.frustumCulled = false;
    obj.renderOrder = order;
    group.add(obj);
    return obj;
  }
  part('pool', new THREE.PlaneGeometry(), 3);
  const sheet = part('sheet', new THREE.PlaneGeometry(1, 1, low ? 64 : 128, low ? 4 : 8), 4);
  const particles = new THREE.BufferGeometry();
  const seeds = Float32Array.from({ length: (low ? 100 : 280) * 3 }, mulberry32(128));
  particles.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const spray = part('spray', particles, 5);
  const smooth = THREE.MathUtils.smoothstep;
  return (defense, pixels) => {
    group.visible = defense.casting || defense.poolAge >= 0;
    if (!group.visible) return;
    const t = defense.poolAge >= 0 ? defense.poolAge : defense.castTime - STOMP_HIT;
    const center = defense.center;
    const runner = defense.duel.opponent.pos;
    group.position.copy(center);
    u.uRunner.value.set(runner.x - center.x, runner.z - center.z);
    u.uTrapped.value = (1 - defense.pace) / 0.55;
    u.uBoot.value = defense.boot.y;
    u.uAge.value = t;
    u.uRadius.value = t < 0 ? 0.54 + 0.32 * Math.sin(Math.PI * defense.castTime / STOMP_HIT) : defense.radius;
    u.uPixels.value = pixels;
    u.uFade.value = smooth(t, -STOMP_HIT, -0.46) * (1 - smooth(t, POOL_TIME - 0.45, POOL_TIME));
    sheet.visible = t < 0.73;
    spray.visible = t < 1.05;
  };
}
