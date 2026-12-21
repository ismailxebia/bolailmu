import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import { FIRE_CHAR, FIRE_HIT, FIRE_OUTRO, FIRE_RESIDUAL } from './fireTornado.js';
import * as shaders from '../shaders/fireTornado.js';

const { clamp, smoothstep } = THREE.MathUtils;

export function createEmberGeometry(trailCount, blastCount, charge = false) {
  const rng = mulberry32(9191);
  const total = trailCount + blastCount;
  const emitters = charge ? [0, 2] : [0, 2, 3];
  const positions = new Float32Array(total * 3);
  const seeds = new Float32Array(total * 4);
  for (let i = 0; i < total; i++) {
    seeds[i * 4] = rng();
    seeds[i * 4 + 1] = rng();
    seeds[i * 4 + 2] = rng();
    // Rising vortex, impact, ground fire and the ball share one draw.
    seeds[i * 4 + 3] = i >= trailCount ? 1 : emitters[i % emitters.length];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  return geo;
}

// Illuminate only the two characters and the real ball. Preserve kit
// shading and leave the scene light count unchanged through the cast.
function addFireLight(meshes, glow = { value: new THREE.Vector4(0, 0, 0, 0) }) {
  const ball = meshes.find(mesh => mesh.name === 'ball');
  for (const mat of new Set(meshes.map(mesh => mesh.material))) {
    if (!mat.isMeshStandardMaterial) continue;
    const compile = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    const isBall = mat === ball?.material;
    mat.customProgramCacheKey = () => key + (isBall ? '|fireball' : '|firelight');
    mat.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.uFireLight = glow;
      // Keep the albedo and real panel rotation. Light the rim of the
      // sphere in view space instead of drawing a second ball over it.
      if (isBall) shader.defines = { ...shader.defines, FIREBALL_RIM: 1 };
      shader.fragmentShader = 'uniform vec4 uFireLight;\n' + shader.fragmentShader.replace(
        '#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        if (uFireLight.w > 0.0) {
          #ifdef FIREBALL_RIM
          float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float rim = smoothstep(0.12, 0.95, edge);
          float panel = smoothstep(0.1, 0.7, diffuseColor.r);
          totalEmissiveRadiance += uFireLight.w * (vec3(0.088,0.017,0.002)
            + panel * vec3(0.87,0.32,0.026) + rim * vec3(1.86,0.82,0.09));
          #else
          vec3 delta = (viewMatrix * vec4(uFireLight.xyz, 1.)).xyz + vViewPosition;
          float d2 = dot(delta, delta);
          float facing = dot(normal, delta) * inversesqrt(d2 + 0.001);
          float light = (0.46 + max(0.0, facing)) * uFireLight.w / (0.85 + d2);
          totalEmissiveRadiance += (diffuseColor.rgb + 0.06) * vec3(1.12,0.48,0.17) * light;
          #endif
        }`);
    };
  }
  return glow.value;
}

export function createFireMaterials(shared, sky) {
  const u = {
    uNoise: shared.uNoise,
    uNight: shared.uNight,
    uSunDir: sky.uSunDir,
    uHorizon: sky.uHorizon,
    uTime: { value: 0 },
    uVortexW: { value: 0 },
    uFocus: { value: 0 },
    uScorch: shared.uScorch,
    uWind: shared.uWind,
    uAfter: { value: 0 },
    uSpin: { value: 0 },
    uOrigin: { value: new THREE.Vector3() },
    uFlightW: { value: 0 },
    uTailLen: { value: 4.5 },
    uBurstAge: { value: 0 },
    uSteam: { value: 0 },
    uClashPressure: { value: 0 },
    uDeflectFade: { value: 0 },
    uLaunchPos: { value: new THREE.Vector3() },
    uBallPos: { value: new THREE.Vector3() },
    uFlightDir: { value: new THREE.Vector3(-1, 0, 0) },
    uBurstPos: { value: new THREE.Vector3() },
    uDeflectDir: { value: new THREE.Vector3(1, 0, 0) },
    uPixels: { value: 1 },
  };

  function makeMat(name, vertexShader = shaders[name + 'Vertex']) {
    return new THREE.ShaderMaterial({
      name: 'FireTornado-' + name,
      uniforms: u,
      vertexShader,
      fragmentShader: shaders[name + 'Fragment'],
      side: THREE.DoubleSide,
      forceSinglePass: true,
      transparent: true,
      depthWrite: false,
    });
  }

  return { u, makeMat };
}

export function createFireTornadoEffect(scene, shared, sky, quality, litMeshes = []) {
  const glow = addFireLight(litMeshes, shared.uFireGlow);
  const low = quality.tier === 'low';
  const group = new THREE.Group();
  group.name = 'fire-tornado';
  group.visible = false;
  scene.add(group);

  const { u, makeMat } = createFireMaterials(shared, sky);

  // Group 1: Grounded tornado vortex & scorch ring at launchPos.
  const launchGroup = new THREE.Group();
  group.add(launchGroup);
  const ring = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, 2, 6), makeMat('ring'), low ? 56 : 104);
  ring.layers.set(2);
  ring.renderOrder = 3;
  ring.frustumCulled = false;
  launchGroup.add(ring);

  // One draw for all rising tongues, with less overdraw on mobile.
  const vortex = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, low ? 30 : 52, 8), makeMat('vortex'), low ? 4 : 5);
  vortex.layers.set(2);
  vortex.renderOrder = 5;
  vortex.frustumCulled = false;
  launchGroup.add(vortex);

  // Group 2: Glowing ball rim and tapering flame filaments.
  const flightGroup = new THREE.Group();
  group.add(flightGroup);
  const meteor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), makeMat('meteor'));
  meteor.material.blending = THREE.AdditiveBlending;
  meteor.layers.set(2);
  meteor.renderOrder = 6;
  meteor.frustumCulled = false;
  flightGroup.add(meteor);

  const ribbons = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, low ? 34 : 56, 8), makeMat('ribbon'), low ? 5 : 8);
  ribbons.layers.set(2);
  ribbons.renderOrder = 5;
  ribbons.frustumCulled = false;
  flightGroup.add(ribbons);

  // Group 3: 3D Impact Fireball Detonation / Superheated Water-Shield Steam Plume at burstPos.
  const burst = new THREE.Mesh(new THREE.SphereGeometry(1, low ? 20 : 32, low ? 14 : 22), makeMat('burst'));
  burst.layers.set(2);
  burst.renderOrder = 7;
  burst.frustumCulled = false;
  group.add(burst);

  // Opaque hot centres stay visible over grass even in midday light.
  const embers = new THREE.Points(createEmberGeometry(low ? 288 : 624, low ? 150 : 370), makeMat('ember'));
  embers.layers.set(2);
  embers.renderOrder = 8;
  embers.frustumCulled = false;
  group.add(embers);

  // No point light here. Enabling a new light type during the first
  // kick recompiles the lit scene materials. The ring supplies the glow.
  let clock = 0;
  let pitch = 0;

  return function update(fire, realDt, pixels) {
    const age = fire.burnAge;
    const after = Math.max(0, age - FIRE_HIT);
    const residual = 1 - smoothstep(after, FIRE_RESIDUAL - 0.75, FIRE_RESIDUAL);
    const heat = smoothstep(age, 0.04, 0.49) * residual * (1 - 0.64 * smoothstep(after, 0, 0.58));
    const char = smoothstep(age, 0.04, 0.73)
      * (1 - smoothstep(after, FIRE_RESIDUAL + FIRE_CHAR * 0.64, FIRE_RESIDUAL + FIRE_CHAR));
    u.uAfter.value = after;
    u.uSpin.value = fire.spin;
    u.uScorch.value.set(fire.launchPos.x, fire.launchPos.z, char, heat);
    group.visible = fire.visible || heat > 0.01;
    if (!group.visible) {
      glow.w = 0;
      return;
    }
    // Let the flame roll in slow motion without freezing its detail.
    const speed = fire.stage === 'flight' && !fire.resisting && !fire.choosing ? 0.22 + 0.78 * fire.rate : 1;
    clock += Math.max(0, realDt) * speed;
    u.uTime.value = clock;
    u.uPixels.value = pixels;

    const animT = fire.animTime;
    const windup = fire.stage === 'windup';
    const vortexW = windup ? smoothstep(animT, 0.05, 0.41)
      : animT >= 0 ? 1 - smoothstep(animT, FIRE_HIT, FIRE_HIT + 0.22) : 0;
    const focus = windup ? smoothstep(animT, 1.24, FIRE_HIT) : 1;
    const exit = fire.stage === 'outro';
    const isParryOutro = exit && (fire.impactKind === 'parry' || fire.impactKind === 'graze');
    const deflectFade = isParryOutro ? clamp(fire.age / 0.62, 0, 1) : 0;
    const flightW = !fire.active ? 0 : windup
      ? smoothstep(animT, 0.56, 1.52) * (0.68 + 0.32 * smoothstep(animT, FIRE_HIT - 0.09, FIRE_HIT))
      : !exit ? 1 : 1 - smoothstep(fire.age, 0, isParryOutro ? 0.62 : 0.16);
    // The impact is one continuous envelope from contact through release.
    const burstAge = exit
      ? THREE.MathUtils.lerp(fire.impactKind === 'steam' ? 0.32 : 0, 1, clamp(fire.age / FIRE_OUTRO, 0, 1))
      : 0.32 * fire.clashPressure;

    const pressure = exit && fire.impactKind === 'steam' ? 1 : fire.clashPressure;
    const flicker = 1 + 0.05 * Math.sin(clock * 21) + 0.035 * Math.sin(clock * 35);
    const intensity = windup ? (0.20 + flightW) * vortexW : flightW * (1 - pressure);
    glow.set(fire.position.x, fire.position.y + 0.12, fire.position.z, intensity * flicker);
    u.uVortexW.value = vortexW * (1 - 0.71 * focus);
    u.uOrigin.value.copy(windup ? fire.position : fire.origin);
    u.uFocus.value = focus;
    u.uFlightW.value = flightW;
    // A directional trail reads as motion. Keep a rotating halo until
    // the ball actually leaves the boot, then grow the wake by distance.
    const tail = isParryOutro ? Math.min(1.8, fire.age * 9) : Math.min(4.4, fire.travel);
    u.uTailLen.value = tail * (1 - 0.80 * pressure);
    u.uBurstAge.value = burstAge;
    u.uSteam.value = fire.steamAmount;
    u.uClashPressure.value = pressure;
    u.uDeflectFade.value = deflectFade;

    u.uLaunchPos.value.copy(fire.launchPos);
    u.uBallPos.value.copy(fire.position);
    const activeDir = isParryOutro ? fire.deflectDir : fire.dir;
    if (windup) pitch = 0;
    else if (fire.ball.speed > 0.1 && (!exit || isParryOutro)) pitch = Math.atan2(fire.ball.vel.y, fire.ball.speed);
    u.uFlightDir.value.copy(activeDir).multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));
    u.uBurstPos.value.copy(fire.burstPos);
    u.uDeflectDir.value.copy(fire.deflectDir);

    launchGroup.visible = heat > 0.01 || vortexW > 0.01;
    vortex.visible = vortexW > 0.01;
    ring.visible = heat > 0.01;
    launchGroup.position.set(fire.launchPos.x, 0, fire.launchPos.z);

    flightGroup.visible = flightW > 0.01;
    flightGroup.position.copy(fire.position);
    flightGroup.rotation.set(0, -Math.atan2(activeDir.z, activeDir.x), pitch, 'YXZ');
    ribbons.visible = flightW > 0.08 && tail > 0.025;

    // Sparks and the spinning core stay active under pressure. The
    // expanding fireball would hide both gloves before the parry.
    burst.visible = fire.clash?.kind !== 'glove' && burstAge > 0.005 && burstAge < 0.995;
    burst.position.copy(fire.burstPos);
  };
}
