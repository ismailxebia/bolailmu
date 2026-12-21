import * as THREE from 'three';

// Ground mist for the abandoned village. Three's linear fog becomes an
// exponential height fog: the density falls off with height above the ground,
// and its integral along the view ray is evaluated per fragment, so mist pools
// low between the graves while the camera above it still sees through. Two
// scrolling noise octaves at the fragment's ground position break it into
// drifting banks, the mist glows towards the sun or moon (forward scattering),
// and at night it picks up the warm light of the lanterns from the lamp map.
//
// It is added to every fogged material in the scene (like the lamp light in
// night.js), so the players, birds and graves all sink into the same mist.

const VERT_PARS = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vMistPos;
#endif
`;
const VERT = /* glsl */ `
#include <fog_vertex>
#ifdef USE_FOG
  // world position from the view-space one (works for instanced, skinned and
  // custom-displaced vertices alike)
  vMistPos = (mvPosition.xyz - viewMatrix[3].xyz) * mat3(viewMatrix);
#endif
`;
const FRAG_PARS = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vMistPos;
  uniform vec4 uMist;       // density at the ground (1/m), height falloff (1/m), base height, wisp contrast
  uniform vec4 uMist2;      // drift offset xz, wisp scale (1/m), forward-scatter strength
  uniform vec4 uMistClear;  // centre xz and half size of the area kept clearer (the pitch)
  uniform vec3 uMistColor;
  uniform vec3 uMistSun;    // colour of the light behind the mist (sun or moon)
  uniform vec3 uMistSunDir;
  uniform sampler2D uMistNoise;
  uniform sampler2D uMistLamp;
  uniform vec4 uMistLampRect;
  uniform vec3 uMistLampColor;
  uniform float uMistLamps;
#endif
`;
const FRAG = /* glsl */ `
#ifdef USE_FOG
{
  vec3 mrd = vMistPos - cameraPosition;
  float mdist = length(mrd);
  vec3 mdir = mrd / max(mdist, 1e-4);
  float mk = uMist.y;
  // mean density along the ray between the two heights (no overflow: both
  // exponentials are <= ~1.6 since heights are clamped just below the base)
  float hc = max(cameraPosition.y - uMist.z, -0.5);
  float hf = max(vMistPos.y - uMist.z, -0.5);
  float ea = exp(-mk * hc);
  float eb = exp(-mk * hf);
  float dh = hc - hf;
  float mean = abs(dh) > 1e-3 ? (eb - ea) / (mk * dh) : ea;
  // banks of mist drifting over the ground
  vec2 mq = vMistPos.xz * uMist2.z;
  float mn = texture2D(uMistNoise, mq + uMist2.xy).r * 0.62 + texture2D(uMistNoise, mq * 2.63 - uMist2.yx * 1.7 + 0.37).g * 0.38;
  float wisp = mix(1.0, mix(0.3, 1.7, smoothstep(0.25, 0.75, mn)), uMist.w);
  // most of the optical depth sits near the fragment's end of the ray (the
  // camera is above the layer), so thinning it by where the fragment is keeps
  // the pitch readable while the mist still pools between the graves
  vec2 mcd = max(abs(vMistPos.xz - uMistClear.xy) - uMistClear.zw, 0.0);
  wisp *= mix(1.0, 0.38, 1.0 - smoothstep(0.0, 9.0, length(mcd)));
  float od = uMist.x * mean * mdist * wisp;
  float mistF = 1.0 - exp(-od);
  float mu = max(dot(mdir, uMistSunDir), 0.0);
  vec3 mcol = uMistColor + uMistSun * (pow(mu, 5.0) * 0.55 + pow(mu, 40.0) * 0.9) * uMist2.w;
  if (uMistLamps > 0.001) {
    vec2 luv = (vMistPos.xz - uMistLampRect.xy) * uMistLampRect.zw;
    mcol += uMistLampColor * texture2D(uMistLamp, luv).r * 0.9 * uMistLamps;
  }
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mcol, mistF * (1.0 - fogFactor));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
}
#endif
`;

// banks about 20 m across, with a finer octave of ~8 m
const WISP_SCALE = 0.048;

const BASE_KEY = THREE.Material.prototype.customProgramCacheKey;
const BASE_HOOK = THREE.Material.prototype.onBeforeCompile;

// Moods per time of day: [density, falloff, wisp, forward scatter], colour.
const MOODS = {
  day: { v: [0.02, 0.62, 0.65, 0.4], color: '#c3ccc4' },
  golden: { v: [0.028, 0.5, 0.75, 0.85], color: '#cfb2a0' },
  night: { v: [0.03, 0.48, 0.8, 0.6], color: '#2c3a52' },
};

// clear: { x, z, hx, hz } rectangle where the mist thins (the pitch);
// moods: per preset { v: [density, falloff, wisp, scatter], color } (a map's own)
export function createMist(shared, clear = { x: 0, z: 0, hx: 0, hz: 0 }, moods = MOODS) {
  const uniforms = {
    uMist: { value: new THREE.Vector4(...moods.day.v.slice(0, 2), 0, moods.day.v[2]) },
    uMist2: { value: new THREE.Vector4(0, 0, WISP_SCALE, moods.day.v[3]) },
    uMistClear: { value: new THREE.Vector4(clear.x, clear.z, clear.hx, clear.hz) },
    uMistColor: { value: new THREE.Color(moods.day.color) },
    uMistSun: { value: new THREE.Color() },
    uMistSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMistNoise: shared.uNoise,
    uMistLamp: shared.uLampMap,
    uMistLampRect: shared.uLampRect,
    uMistLampColor: shared.uLampColor,
    uMistLamps: shared.uLamps,
  };
  const target = { v: new THREE.Vector4(), color: new THREE.Color() };
  const cur = { v: new THREE.Vector4(...moods.day.v), color: new THREE.Color(moods.day.color), ready: false };
  const tmp = new THREE.Color();

  function patch(material) {
    if (!material || material.userData.mist || material.fog === false) return;
    material.userData.mist = true;
    const prevHook = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey;
    const hasKey = prevKey !== BASE_KEY;
    const baseKey = hasKey ? null : prevHook.toString();
    material.onBeforeCompile = function (shader, renderer) {
      if (prevHook && prevHook !== BASE_HOOK) prevHook.call(this, shader, renderer);
      const vs = shader.vertexShader;
      const fs = shader.fragmentShader;
      // only shaders that use the stock fog chunks
      if (!vs.includes('#include <fog_vertex>') || !fs.includes('#include <fog_fragment>')) return;
      if (!vs.includes('#include <fog_pars_vertex>') || !fs.includes('#include <fog_pars_fragment>')) return;
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = vs
        .replace('#include <fog_pars_vertex>', `#include <fog_pars_vertex>\n${VERT_PARS}`)
        .replace('#include <fog_vertex>', VERT);
      shader.fragmentShader = fs
        .replace('#include <fog_pars_fragment>', `#include <fog_pars_fragment>\n${FRAG_PARS}`)
        .replace('#include <fog_fragment>', FRAG);
    };
    material.customProgramCacheKey = function () {
      return (hasKey ? prevKey.call(this) : baseKey) + '|mist-v2';
    };
    material.needsUpdate = true;
  }

  return {
    uniforms,
    // every mesh in the scene (call once everything is added)
    patchScene(root) {
      root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) patch(m);
      });
    },
    patch,
    // follow the time of day; s = environment state, moonDir = where the moon
    // is drawn in the sky (the mist glows towards it at night)
    update(dt, preset, s, time, moonDir) {
      const m = moods[preset] || moods.day;
      target.v.fromArray(m.v);
      target.color.set(m.color);
      const k = cur.ready ? 1 - Math.exp(-dt * 1.6) : 1;
      cur.ready = true;
      cur.v.lerp(target.v, k);
      cur.color.lerp(target.color, k);
      uniforms.uMist.value.set(cur.v.x, cur.v.y, 0, cur.v.z);
      uniforms.uMist2.value.set(time * 0.0034, time * 0.0021, WISP_SCALE, cur.v.w);
      // the mist takes a little of the sky light: brighter by day, bluish at night
      tmp.copy(s.hemiSky).multiplyScalar(0.18 * s.hemiIntensity);
      uniforms.uMistColor.value.copy(cur.color).add(tmp);
      const night = THREE.MathUtils.smoothstep(s.night, 0.3, 0.9);
      uniforms.uMistSun.value.copy(s.sunColor).multiplyScalar(Math.min(1, s.sunIntensity / 4.5) * (1 + night * 0.6));
      uniforms.uMistSunDir.value.copy(s.sunDir);
      if (moonDir) uniforms.uMistSunDir.value.lerp(moonDir, night).normalize();
    },
  };
}
