import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import { POOL_TIME, STOMP_HIT, poolRadiusAt } from './defense.js';
import * as shaders from '../shaders/whirlpool.js';

// Bake the departure time and wave radius once. A bead continues its own
// flight even as the crest that launched it breaks apart or passes it.
function createDrops(count, fans) {
  const rng = mulberry32(128);
  const particles = new THREE.BufferGeometry();
  const seeds = Float32Array.from({ length: count * 3 }, rng);
  const launch = new Float32Array(count * 4);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const boot = rng() < 0.27;
    const delay = boot ? rng() * 0.065 : 0.035 + rng() ** 1.55 * 0.41;
    launch[4 * i] = boot ? -1 : Math.floor(rng() * fans);
    launch[4 * i + 1] = delay;
    launch[4 * i + 2] = poolRadiusAt(delay);
    launch[4 * i + 3] = rng();
    const frontSpeed = (poolRadiusAt(delay + 0.01) - poolRadiusAt(delay)) / 0.01;
    speeds[i] = boot ? 1.5 + 9 * rng() : (0.54 + 0.88 * rng()) * (4.4 + 1.22 * frontSpeed);
  }
  particles.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  particles.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  particles.setAttribute('aLaunch', new THREE.BufferAttribute(launch, 4));
  return particles;
}

export function createWhirlpool(scene, shared, sky, quality) {
  const low = quality.tier === 'low';
  const fans = low ? 12 : 17;
  const drops = low ? 640 : 1680;
  const grid = low ? 32 : 56;
  const group = new THREE.Group();
  group.name = 'pusaran';
  group.visible = false;
  scene.add(group);
  const u = {
    uNoise: shared.uNoise, uNight: shared.uNight, uFlood: shared.uFlood, uActor: shared.uActor,
    uHorizon: sky.uHorizon, uZenith: sky.uZenith, uSunDir: sky.uSunDir, uSunColor: sky.uSunColor,
    uAge: { value: 0 }, uFans: { value: fans }, uFade: { value: 0 }, uBoot: { value: 0 },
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
    const obj = name === 'sheet' ? new THREE.InstancedMesh(geometry, material, fans)
      : name === 'spray' ? new THREE.Points(geometry, material) : new THREE.Mesh(geometry, material);
    obj.name = name;
    obj.layers.set(2);
    obj.frustumCulled = false;
    obj.renderOrder = order;
    group.add(obj);
    return obj;
  }
  part('pool', new THREE.PlaneGeometry(1, 1, grid, grid), 3);
  const sheet = part('sheet', new THREE.PlaneGeometry(1, 1, low ? 24 : 40, low ? 6 : 10), 4);
  const particles = createDrops(drops, fans);
  const spray = part('spray', particles, 5);
  const smooth = THREE.MathUtils.smoothstep;
  return (defense, pixels) => {
    group.visible = defense.casting || defense.poolAge >= 0;
    if (!group.visible) {
      u.uFlood.value.z = 0;
      return;
    }
    const t = defense.poolAge >= 0 ? defense.poolAge : defense.castTime - STOMP_HIT;
    const center = defense.center;
    const runner = defense.duel.opponent.pos;
    group.position.copy(center);
    u.uRunner.value.set(runner.x - center.x, runner.z - center.z);
    u.uTrapped.value = (1 - defense.pace) / 0.55;
    u.uBoot.value = defense.boot.y;
    u.uAge.value = t;
    u.uPixels.value = pixels;
    u.uFade.value = smooth(t, -STOMP_HIT, -0.46) * (1 - smooth(t, POOL_TIME - 0.18, POOL_TIME));
    const gather = 0.54 + 0.32 * Math.sin(Math.PI * defense.castTime / STOMP_HIT);
    const radius = t < 0 ? gather * u.uFade.value : defense.radius;
    u.uFlood.value.set(center.x, center.z, radius, smooth(t, POOL_TIME - 1.45, POOL_TIME));
    sheet.count = t < 0 ? 2 : fans;
    sheet.visible = t < 0.86;
    particles.setDrawRange(0, t < 0 ? (low ? 100 : 280) : drops);
    spray.visible = t < 1.38;
  };
}
