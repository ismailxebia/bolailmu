import * as THREE from 'three';
import { SHIELD_HEIGHT, SHIELD_ERUPT } from '../game/waterShield.js';

const { smoothstep } = THREE.MathUtils;

// Added after the kit and lamp hooks. Light the actual skinned normals so
// the edge moves with a turned shoulder, a flying boot or a rolling ball.
const PARS = /* glsl */ `
uniform float uAnimeLight, uMatchNight, uKeyWeight;
uniform vec3 uKeyDir, uKeyColor;
uniform vec4 uWarmBounce, uCoolBounce;
uniform float uVenom;

vec3 reflectedSkill(vec4 source, vec3 tint, vec3 n, vec3 albedo, float edge) {
  if (source.w <= 0.001) return vec3(0.);
  vec3 toLight = (viewMatrix * vec4(source.xyz, 1.)).xyz + vViewPosition;
  float d2 = dot(toLight, toLight);
  float facing = max(0., dot(n, toLight) * inversesqrt(d2 + 0.001));
  float wrap = (0.16 + facing + edge * 0.4) / (0.65 + d2);
  return tint * (albedo + 0.17) * source.w * wrap * (1. - smoothstep(4., 13., d2));
}
`;

const LIGHT = /* glsl */ `
if (uAnimeLight > 0.5) {
  vec3 V = normalize(vViewPosition);
  vec3 L = mat3(viewMatrix) * uKeyDir;
  float facing = dot(normal, L);
  float side = dot(normal, V);
  float sky = dot(normal, viewMatrix[1].xyz);
  float edge = 1. - smoothstep(0.06, 0.51, abs(side));
  #ifdef MATCH_KIT
    // Interior nose and lip contours are not backlit silhouettes.
    edge *= 1. - faceMask;
  #endif
  // Match the terminator to the shadowed material, keeping number,
  // stitches and existing fire emission intact.
  vec3 base = diffuseColor.rgb;
  float light = dot(reflectedLight.directDiffuse, vec3(0.3, 0.57, 0.13));
  float paint = dot(base, vec3(0.3, 0.57, 0.13));
  float band = smoothstep(0.26, 0.40, light / (paint + 0.01));
  float up = smoothstep(-0.55, 0.6, sky);
  vec3 bounce = mix(vec3(0.116, 0.083, 0.065), vec3(0.125, 0.158, 0.237), up);
  bounce *= 1. - 0.54 * uMatchNight;
  outgoingLight += uKeyWeight * base * (bounce * (1. - 0.79 * band) + 0.085 * band * uKeyColor);
  // A narrow key-side stroke and a dimmer cool edge from the open sky.
  float key = smoothstep(0.03, 0.55, facing);
  vec3 rim = mix(vec3(0.095, 0.185, 0.34) * up, uKeyColor * 0.88, key);
  outgoingLight += uKeyWeight * rim * edge * (0.66 + 0.34 * up) * (1. - 0.48 * uMatchNight);
  #ifdef MATCH_HAIR
    float shine = dot(normal, normalize(L + V + 0.28 * viewMatrix[1].xyz));
    float streak = smoothstep(0.83, 0.88, shine) * (1. - smoothstep(0.91, 0.97, shine));
    outgoingLight += uKeyColor * streak * up * (0.075 - 0.048 * uMatchNight);
  #endif
  vec3 skill = reflectedSkill(uCoolBounce, mix(vec3(0.07, 0.89, 1.62), vec3(1.02, 0.55, 0.09), uVenom), normal, base, edge);
  // On the leather, catch the amber light along the grazing angle.
  // Preserve the dark panels even when the keeper cups the ball.
  if (uVenom > .5 && uKeyWeight < .5) {
    float sheen = pow(1. - clamp(abs(side), 0., 1.), 2.);
    skill = skill * .14 + vec3(1., .58, .12) * sheen * uCoolBounce.w * 2.7;
  }
  // Roll off very bright cloth and leather before the bloom pass.
  if (uVenom > .5) {
    vec3 delta = (viewMatrix * vec4(uCoolBounce.xyz, 1.)).xyz + vViewPosition;
    float local = (1. - smoothstep(.04, .62, dot(delta, delta))) * smoothstep(.0, .08, uCoolBounce.w);
    vec3 high = max(vec3(0.), outgoingLight - .40);
    outgoingLight -= local * high * high / (.48 + high);
  }
  outgoingLight += skill;
  outgoingLight += reflectedSkill(uWarmBounce, vec3(1.72, 0.39, 0.055), normal, base, edge);
}
#include <opaque_fragment>
`;

function lightMaterial(mat, hair, uniforms) {
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey() + (hair ? '|anime-hair' : '|anime-actor');
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (hair) shader.defines = { ...shader.defines, MATCH_HAIR: 1 };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <opaque_fragment>', LIGHT);
  };
  mat.needsUpdate = true;
}

// The anime pass receives one contact per boot and one for the ball. Sample
// the final posed bones, including dives and volleys that override gait IK.
export function createAnimeLighting(shared, sky, actors, ball) {
  const uniforms = {
    uAnimeLight: shared.uAnime, uMatchNight: shared.uNight,
    uKeyDir: sky.uSunDir, uKeyColor: sky.uSunColor,
    uVenom: shared.uVenom,
    uCoolBounce: shared.uCoolBounce, uWarmBounce: shared.uWarmBounce,
  };
  const seen = new Set();
  for (const mesh of [...actors.flatMap(actor => actor.meshes), ball.mesh]) {
    const mat = mesh.material;
    if (!mat?.isMeshStandardMaterial || seen.has(mat)) continue;
    seen.add(mat);
    lightMaterial(mat, mesh.name.includes('hair'), {
      ...uniforms, uKeyWeight: { value: mesh === ball.mesh ? 0.18 : 1 },
    });
  }
  const boots = actors.flatMap(actor => ['L', 'R'].map(side => ({
    heel: actor.root.getObjectByName('DEF-foot' + side),
    toe: actor.root.getObjectByName('DEF-toe' + side),
  })));
  const anchor = new THREE.Vector3(), tip = new THREE.Vector3();
  // Set the shader array size before post-processing compiles for this mode.
  const contacts = shared.uContacts.value;
  while (contacts.length <= boots.length) contacts.push(new THREE.Vector4());
  contacts.length = boots.length + 1;
  const water = shared.uCoolBounce.value, heat = shared.uWarmBounce.value;
  return function update(shot, shield, opponent) {
    for (let i = 0; i < boots.length; i++) {
      const { heel, toe } = boots[i];
      heel.getWorldPosition(anchor);
      toe.getWorldPosition(tip);
      anchor.lerp(tip, 0.57);
      const lift = smoothstep(anchor.y, 0.09, 0.46);
      contacts[i].set(anchor.x, anchor.z, 1 / (0.23 + lift * 0.19), 0.52 * (1 - lift));
    }
    const height = Math.max(0, ball.pos.y - ball.R);
    contacts[boots.length].set(ball.pos.x, ball.pos.z, 1 / (ball.R * 1.46 + 0.32 * height),
      0.64 * (1 - smoothstep(height, 0, 1.45)));
    if (!shot) return; // Passing practice only needs the boot and ball contacts.

    const flood = shared.uFlood.value;
    shared.uVenom.value = shot.kind === 'anaconda' && shot.stage !== 'idle' ? 1 : 0;
    if (shot.stage !== 'idle' && (shot.stage !== 'outro' || shot.flightTime > 0)) {
      const power = shot.stage === 'windup' ? smoothstep(shot.age, 0, 0.5)
        : shot.stage === 'outro' ? 1 - smoothstep(shot.age, 0.08, 0.86) : 1;
      // Let the incoming filaments light the boot during the close-up.
      // The wide shot's full bounce washes out the leather at this scale.
      let bounce = power;
      if (shot.kind !== 'anaconda') {
        // Clear water throws a tint on the grass and the boots, not a
        // floodlight: the blades pressed flat under it turned white.
        bounce *= 0.3 + 0.16 * shot.pressure;
      } else {
        if (shot.stage === 'windup') {
          const t = shot.compression;
          bounce *= .37 - .27 * smoothstep(t, 0, .39) + .17 * smoothstep(t, .55, 1);
        } else if (shot.clash) {
          bounce *= .24 + .15 * shot.pressure;
        } else {
          bounce *= .27 + .39 * smoothstep(shot.travel, 0, 3.8);
        }
      }
      water.set(shot.position.x, shot.kind === 'anaconda' ? shot.position.y + .06 : .36, shot.position.z, bounce);
    } else if (shield.visible) {
      const gather = shield.casting ? smoothstep(shield.castTime, 0, SHIELD_ERUPT) : 0;
      water.set(shield.center.x, 0.35 + 0.3 * shield.currentHeight, shield.center.z,
        Math.max(0.48 * gather, shield.currentHeight / SHIELD_HEIGHT));
    } else {
      water.set(flood.x, 0.21, flood.y, smoothstep(flood.z, 0, 0.54) * (1 - flood.w) * 0.86);
    }
    const charge = opponent.charge;
    if (charge) {
      heat.set(opponent.pos.x, 0.96, opponent.pos.z, charge.load * (1 - charge.brake));
    } else {
      // Fire Tornado already lights its caster and the keeper directly.
      heat.copy(shared.uFireGlow.value);
      heat.w *= 0.42;
    }
  };
}
