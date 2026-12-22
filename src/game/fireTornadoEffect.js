import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import { FIRE_CHAR, FIRE_COIL, FIRE_HIT, FIRE_LEAP, FIRE_OUTRO, FIRE_RESIDUAL, FIRE_SETTLE } from './fireTornado.js';
import * as shaders from '../shaders/fireTornado.js';

const { clamp, smoothstep, lerp } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const PATH_STEP = 0.024; // s between two points of the flame behind the ball
const HISTORY = 96;
const LEAP_BLAST = 0.46;
const STRIKE_BLAST = 0.44;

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
    uRise: { value: 1 },
    uTwist: { value: 0 },
    uIgnite: { value: 1 },
    uImpact: { value: 0 },
    uPath: { value: Array.from({ length: shaders.PATH_POINTS }, () => new THREE.Vector3()) },
    uPathW: { value: 0 },
    uShock: { value: new THREE.Vector2() },
    uShockPos: { value: new THREE.Vector3() },
    uShockDir: { value: new THREE.Vector3(0, 1, 0) },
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
  const vortex = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, low ? 34 : 56, 5), makeMat('vortex'), low ? 5 : 7);
  vortex.layers.set(2);
  vortex.renderOrder = 5;
  vortex.frustumCulled = false;
  launchGroup.add(vortex);

  // The flame hanging on the path of the ball, and one wave of pressure for
  // the leap and the strike. They sit in world space.
  const helix = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, low ? 36 : 64, 5), makeMat('helix'), 2);
  helix.layers.set(2);
  helix.renderOrder = 5;
  helix.frustumCulled = false;
  group.add(helix);
  const shock = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), makeMat('shock'));
  shock.layers.set(2);
  shock.renderOrder = 4;
  shock.frustumCulled = false;
  group.add(shock);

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
  let yaw = 0;
  // Where the ball has been. Sampled by time, so the flame has the same
  // length and shape at every frame rate.
  const trail = new Float64Array(HISTORY * 4);
  let head = 0, filled = 0, now = 0;
  function record(ball, dt, restart) {
    if (restart) filled = 0;
    now += dt;
    head = (head + 1) % HISTORY;
    filled = Math.min(HISTORY, filled + 1);
    trail.set([ball.x, ball.y, ball.z, now], head * 4);
    let i = 0;
    for (let k = 0; k < u.uPath.value.length; k++) {
      const at = now - k * PATH_STEP;
      while (i < filled - 1 && trail[((head - i + HISTORY) % HISTORY) * 4 + 3] > at) i++;
      const b = ((head - i + HISTORY) % HISTORY) * 4;
      const a = ((head - Math.max(0, i - 1) + HISTORY) % HISTORY) * 4;
      const span = trail[a + 3] - trail[b + 3];
      const f = span > 0 ? clamp((at - trail[b + 3]) / span, 0, 1) : 0;
      u.uPath.value[k].set(lerp(trail[b], trail[a], f), lerp(trail[b + 1], trail[a + 1], f), lerp(trail[b + 2], trail[a + 2], f));
    }
  }

  return function update(fire, realDt, pixels) {
    const age = fire.burnAge;
    const after = Math.max(0, age - FIRE_HIT);
    const residual = 1 - smoothstep(after, FIRE_RESIDUAL - 0.75, FIRE_RESIDUAL);
    // A few tongues while he breathes, then the crouch feeds them.
    const heat = (0.34 * smoothstep(age, 0.10, 0.55) + 0.66 * smoothstep(age, 0.70, FIRE_LEAP)) * residual * (1 - 0.64 * smoothstep(after, 0, 0.58));
    const char = smoothstep(age, 0.45, 1.25)
      * (1 - smoothstep(after, FIRE_RESIDUAL + FIRE_CHAR * 0.64, FIRE_RESIDUAL + FIRE_CHAR));
    u.uAfter.value = after;
    u.uSpin.value = fire.spin;
    u.uScorch.value.set(fire.launchPos.x, fire.launchPos.z, char, heat);
    group.visible = fire.visible || heat > 0.01;
    if (!group.visible) {
      glow.w = 0;
      if (shared.uHush) shared.uHush.value.w = 0;
      return;
    }
    // Let the flame roll in slow motion without freezing its detail.
    const speed = fire.stage === 'flight' && !fire.resisting && !fire.choosing ? 0.22 + 0.78 * fire.rate : 1;
    clock += Math.max(0, realDt) * speed;
    u.uTime.value = clock;
    u.uPixels.value = pixels;

    const animT = fire.animTime;
    const windup = fire.stage === 'windup';
    const vortexW = windup ? smoothstep(animT, 0.72, 1.0)
      : animT >= 0 ? 1 - smoothstep(animT, FIRE_HIT, FIRE_HIT + 0.26) : 0;
    const focus = windup ? smoothstep(animT, FIRE_SETTLE - 0.26, FIRE_HIT) : 1;
    // The column stands on his turn, with a slow roll of its own.
    const turned = fire.actor.yaw - yaw;
    yaw = fire.actor.yaw;
    if (windup && Math.abs(turned) < 1.2) u.uTwist.value += Math.max(0, turned) * 1.15;
    u.uTwist.value += realDt * 2.7;
    u.uRise.value = windup ? smoothstep(animT, FIRE_COIL, FIRE_LEAP + 0.36) : 1;
    u.uIgnite.value = windup ? smoothstep(animT, 0.10, 0.82) : 1;
    const exit = fire.stage === 'outro';
    const isParryOutro = exit && (fire.impactKind === 'parry' || fire.impactKind === 'graze');
    const deflectFade = isParryOutro ? clamp(fire.age / 0.62, 0, 1) : 0;
    const flightW = !fire.active ? 0 : windup
      ? smoothstep(animT, FIRE_LEAP - 0.02, FIRE_SETTLE - 0.2) * (0.68 + 0.32 * smoothstep(animT, FIRE_HIT - 0.12, FIRE_HIT))
      : !exit ? 1 : 1 - smoothstep(fire.age, 0, isParryOutro ? 0.62 : 0.16);
    // The impact is one continuous envelope from contact through release.
    const burstAge = exit
      ? THREE.MathUtils.lerp(fire.impactKind === 'steam' ? 0.32 : 0, 1, clamp(fire.age / FIRE_OUTRO, 0, 1))
      : 0.32 * fire.clashPressure;
    // Two blasts of their own: off the grass, and off the boot.
    const leapt = windup ? (animT - FIRE_LEAP) / LEAP_BLAST : -1;
    const struck = fire.stage === 'flight' && !fire.clash ? fire.flightTime / STRIKE_BLAST : -1;
    const leaping = leapt > 0 && leapt < 1;
    const blast = leaping ? leapt : struck >= 0 && struck < 1 ? Math.max(0.002, struck) : 0;
    shock.visible = blast > 0;
    u.uShock.value.set(blast, leaping ? 2.7 : 1.35);
    u.uShockPos.value.copy(leaping ? fire.launchPos : fire.origin);
    if (leaping) u.uShockPos.value.y = 0.09;
    u.uShockDir.value.copy(leaping ? UP : fire.dir);
    u.uImpact.value = struck >= 0 ? Math.exp(-13 * fire.flightTime) : 0;
    record(fire.position, realDt, windup && animT < 0.1);
    u.uPathW.value = windup ? smoothstep(animT, FIRE_LEAP - 0.02, FIRE_LEAP + 0.16) : struck >= 0 ? 1 - smoothstep(struck, 0.1, 0.8) : 0;
    helix.visible = u.uPathW.value > 0.01;
    // The daylight falls back from him while he draws it all in.
    if (shared.uHush) {
      const hush = !fire.cinematic ? 0 : windup ? smoothstep(animT, 0.12, FIRE_COIL) : exit ? 0 : 1 - smoothstep(fire.flightTime, 0.10, 0.62);
      shared.uHush.value.set(fire.launchPos.x, 1.2, fire.launchPos.z, hush);
    }

    const pressure = exit && fire.impactKind === 'steam' ? 1 : fire.clashPressure;
    const flicker = 1 + 0.05 * Math.sin(clock * 21) + 0.035 * Math.sin(clock * 35);
    const intensity = windup ? 0.42 * heat * (1 - 0.6 * flightW) + flightW * vortexW : flightW * (1 - pressure);
    // Lit from the grass below him first, from the ball once it burns.
    const lit = windup ? smoothstep(animT, FIRE_LEAP - 0.05, FIRE_LEAP + 0.24) : 1;
    glow.set(lerp(fire.launchPos.x + 0.45 * fire.dir.x, fire.position.x, lit), lerp(0.34, fire.position.y + 0.12, lit),
      lerp(fire.launchPos.z + 0.45 * fire.dir.z, fire.position.z, lit), intensity * flicker);
    u.uVortexW.value = vortexW * (1 - 0.71 * focus);
    u.uOrigin.value.copy(windup ? fire.position : fire.origin);
    u.uFocus.value = focus;
    u.uFlightW.value = flightW;
    // A directional trail reads as motion. Keep a rotating halo until
    // the ball actually leaves the boot, then grow the wake by distance.
    const tail = isParryOutro ? Math.min(1.8, fire.age * 9) : Math.min(4.4, fire.travel);
    u.uTailLen.value = tail * (1 - 0.80 * pressure);
    u.uBurstAge.value = burstAge || blast;
    u.uSteam.value = fire.steamAmount;
    u.uClashPressure.value = pressure;
    u.uDeflectFade.value = deflectFade;

    u.uLaunchPos.value.copy(fire.launchPos);
    u.uBallPos.value.copy(fire.position);
    const activeDir = isParryOutro ? fire.deflectDir : fire.dir;
    if (windup) pitch = 0;
    else if (fire.ball.speed > 0.1 && (!exit || isParryOutro)) pitch = Math.atan2(fire.ball.vel.y, fire.ball.speed);
    u.uFlightDir.value.copy(activeDir).multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));
    u.uBurstPos.value.copy(!burstAge && leaping ? fire.launchPos : fire.burstPos);
    u.uDeflectDir.value.copy(!burstAge && leaping ? UP : fire.deflectDir);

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
