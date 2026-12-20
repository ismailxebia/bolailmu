import * as THREE from 'three';

// Sun, sky light, fog and sky dome, with three moods that blend smoothly:
//   day    — fresh, cool greens with a warm sun from behind the camera
//   golden — late afternoon, long shadows and warm light
//   night  — blue moonlight, stars, warm pools of light under the lamps
export const PRESETS = {
  day: {
    sunDir: new THREE.Vector3(-0.5, 0.62, 0.78).normalize(),
    sunColor: '#ffe7c0',
    sunIntensity: 4.8,
    hemiSky: '#7fb0f0',
    hemiGround: '#425c3a',
    hemiIntensity: 0.68,
    fillColor: '#bcd3ff',
    fillIntensity: 0.32,
    fogColor: '#d3e2d9',
    fogNear: 55,
    fogFar: 290,
    zenith: '#6fa9da',
    horizon: '#e3eee7',
    exposure: 1.2,
    lampGlow: 0.05,
    shadowTint: [0.84, 0.96, 1.18],
    highTint: [1.04, 1.02, 0.96],
    lift: [0.003, 0.007, 0.032],
    saturation: 1,
    night: 0,
    lamps: 0,
    haze: 0.34,
  },
  golden: {
    sunDir: new THREE.Vector3(-0.82, 0.38, 0.6).normalize(),
    sunColor: '#ffc47e',
    sunIntensity: 4.6,
    hemiSky: '#93a8de',
    hemiGround: '#4f4a34',
    hemiIntensity: 0.78,
    fillColor: '#aebcff',
    fillIntensity: 0.34,
    fogColor: '#f0d8bd',
    fogNear: 45,
    fogFar: 250,
    zenith: '#7d9dd0',
    horizon: '#f9d6ad',
    exposure: 1.26,
    lampGlow: 1.4,
    shadowTint: [0.86, 0.93, 1.14],
    highTint: [1.1, 1.0, 0.86],
    lift: [0.014, 0.011, 0.036],
    saturation: 1,
    night: 0.1,
    lamps: 0.22,
    haze: 1,
  },
  night: {
    // the "sun" is the moon: high behind the camera so the scene stays readable
    sunDir: new THREE.Vector3(-0.4, 0.74, 0.55).normalize(),
    sunColor: '#a9bfff',
    sunIntensity: 1.35,
    hemiSky: '#3d5c99',
    hemiGround: '#1d2a22',
    hemiIntensity: 0.55,
    fillColor: '#6d82c4',
    fillIntensity: 0.14,
    fogColor: '#18233a',
    fogNear: 40,
    fogFar: 210,
    zenith: '#07112a',
    horizon: '#1d2d4e',
    exposure: 1.55,
    lampGlow: 4.5,
    shadowTint: [0.78, 0.92, 1.3],
    highTint: [1.12, 1.02, 0.88],
    lift: [0.008, 0.014, 0.04],
    saturation: 0.92,
    night: 1,
    lamps: 1,
    haze: 0.3,
  },
};
export const PRESET_ORDER = ['day', 'golden', 'night'];

// "Anime" art style: the same three moods, pushed towards a painted look —
// deeper skies, saturated colour, cool blue shadows, warm light, crisper
// shadow edges. The late-afternoon sun drops lower and more to the side for
// long shadows across the pitch.
export const ANIME_PRESETS = {
  day: {
    sunColor: '#fff1d9',
    sunIntensity: 4.85,
    hemiSky: '#8bcffa',
    hemiIntensity: 0.87,
    fillColor: '#b5d6ff',
    fillIntensity: 0.39,
    zenith: '#3b82d6',
    horizon: '#d8ecef',
    exposure: 1.2,
    shadowTint: [0.76, 0.98, 1.24],
    highTint: [1.045, 1.03, 0.98],
    lift: [0.006, 0.016, 0.036],
    saturation: 1.105,
  },
  golden: {
    sunDir: new THREE.Vector3(-0.86, 0.33, 0.4).normalize(),
    sunColor: '#ffb86e',
    sunIntensity: 5.4,
    hemiSky: '#8eaef0',
    hemiGround: '#55492e',
    hemiIntensity: 0.95,
    fillColor: '#a3b4ff',
    fillIntensity: 0.45,
    zenith: '#4f7fd0',
    horizon: '#ffd2a0',
    exposure: 1.28,
    shadowTint: [0.81, 0.92, 1.22],
    highTint: [1.14, 1.01, 0.86],
    lift: [0.014, 0.018, 0.044],
    saturation: 1.14,
  },
  night: {
    zenith: '#081a3e',
    horizon: '#24406f',
    fillColor: '#86c0f5',
    fillIntensity: 0.24,
    shadowTint: [0.8, 0.99, 1.28],
    saturation: 1.06,
  },
};

// "Cat air" (watercolour) style: lighter, airier washes. Shadows are cool
// violet glazes instead of dark grey, darks are lifted (paint over paper never
// reaches black) and the shadow edges are soft, as if painted wet.
export const WATERCOLOR_PRESETS = {
  day: {
    exposure: 1.42,
    shadowTint: [0.86, 0.88, 1.16],
    highTint: [1.05, 1.03, 0.96],
    lift: [0.016, 0.018, 0.03],
    saturation: 1.08,
  },
  golden: {
    exposure: 1.42,
    shadowTint: [0.88, 0.84, 1.14],
    highTint: [1.12, 1.03, 0.88],
    lift: [0.018, 0.016, 0.03],
    saturation: 1.1,
  },
  night: {
    shadowTint: [0.8, 0.88, 1.3],
    lift: [0.02, 0.026, 0.06],
    saturation: 0.98,
  },
};

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uNight;
uniform vec3 uMoonDir;
uniform float uAnime;
varying vec3 vDir;

float cloudN(vec2 p) {
  return texture2D(uNoise, p).r * 0.55 + texture2D(uNoise, p * 2.13 + 0.37).g * 0.3 + texture2D(uNoise, p * 4.71 + 0.71).b * 0.15;
}

// painted cumulus: towers along the horizon plus crisp puffs higher up, two
// flat tones (sunlit / shade) with a bright rim on the sun side
vec4 animeClouds(vec3 d, float sd) {
  float y = d.y;
  if (y < -0.02) return vec4(0.0);
  float az = atan(d.z, d.x) * 0.15915494;
  float drift = uTime * 0.0006;
  // tower heights (seamless: integer repeats around the horizon)
  float hn = texture2D(uNoise, vec2(az * 3.0 + drift, 0.13)).r * 0.6 + texture2D(uNoise, vec2(az * 7.0 + drift, 0.61)).g * 0.4;
  float H = 0.06 + smoothstep(0.3, 0.74, hn) * 0.6;
  vec2 cp = vec2(az * 5.0 + drift * 2.0, y * 1.5);
  float puff = cloudN(cp);
  float dens = (1.0 - y / H) * 0.85 + (puff - 0.5) * 1.1;
  // sun side: the puff field shifted towards the sun (azimuth and up)
  float sAz = atan(uSunDir.z, uSunDir.x) * 0.15915494;
  float da = fract(sAz - az + 0.5) - 0.5;
  vec2 toSun = normalize(vec2(da * 5.0, 0.9)) * 0.035;
  float densS = (1.0 - (y + toSun.y / 1.5) / H) * 0.85 + (cloudN(cp + toSun) - 0.5) * 1.1;
  float band = smoothstep(0.3, 0.335, dens) * smoothstep(-0.02, 0.015, y);
  float lit = smoothstep(-0.01, 0.07, dens - densS);

  // higher scattered cumulus
  vec2 cuv = d.xz / (y + 0.15) * 0.04 + vec2(uTime * 0.001, 0.0);
  float n = cloudN(cuv);
  vec2 sOff = normalize(uSunDir.xz + 1e-4) * 0.014;
  float n2 = cloudN(cuv + sOff);
  float hi = smoothstep(0.57, 0.595, n) * smoothstep(0.16, 0.34, y);
  float lit2 = smoothstep(-0.005, 0.04, n - n2);
  float a = max(band, hi);
  lit = band >= hi ? lit : lit2;
  float rim = (band >= hi ? 1.0 - smoothstep(0.335, 0.42, dens) : 1.0 - smoothstep(0.595, 0.65, n)) * pow(sd, 1.5);

  vec3 litCol = mix(vec3(1.0, 0.985, 0.955), uSunColor, 0.32 + 0.35 * sd);
  vec3 shadeCol = mix(uZenith, vec3(0.78, 0.74, 0.88), 0.55);
  shadeCol = mix(shadeCol, uHorizon * 0.95, (1.0 - smoothstep(0.0, 0.5, y / max(H, 0.05))) * 0.3 * band);
  vec3 c = mix(shadeCol, litCol, lit);
  c += uSunColor * rim * 0.45;
  c = mix(c, vec3(0.13, 0.17, 0.29) + vec3(0.2, 0.22, 0.3) * pow(max(dot(d, uMoonDir), 0.0), 12.0), uNight);
  return vec4(c, a);
}

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(smoothstep(0.0, mix(0.65, 0.55, uAnime), h), mix(0.75, 0.6, uAnime)));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 6.0) * 0.22 + pow(sd, 600.0) * 2.0 + pow(sd, 2.5) * 0.2 * uAnime) * (1.0 - uNight);
  if (uNight > 0.01) {
    // stars: one in a few hundred sky cells, twinkling
    vec3 sp = d * 170.0;
    vec3 cell = floor(sp);
    float hs = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float star = step(0.986, hs) * smoothstep(0.32, 0.0, length(fract(sp) - 0.5));
    float tw = 0.55 + 0.45 * sin(uTime * (1.3 + hs * 3.0) + hs * 50.0);
    col += vec3(0.85, 0.9, 1.0) * star * tw * smoothstep(0.03, 0.3, d.y) * uNight * 1.6;
    // moon (placed where the cameras can see it) and its halo
    float md = dot(d, uMoonDir);
    float disc = smoothstep(0.99935, 0.99958, md);
    float spots = texture2D(uNoise, d.xy * 9.0).r;
    col += vec3(1.0, 0.96, 0.86) * disc * (1.7 + spots * 0.5) * uNight;
    col += vec3(0.45, 0.55, 0.85) * pow(max(md, 0.0), 90.0) * 0.35 * uNight;
  }
  vec2 cuv = d.xz / (d.y + 0.15) * 0.07 + vec2(uTime * 0.0015, 0.0);
  float n = texture2D(uNoise, cuv).r * 0.65 + texture2D(uNoise, cuv * 2.7 + 0.3).g * 0.35;
  float cl = smoothstep(0.56, 0.8, n) * smoothstep(0.03, 0.25, d.y);
  vec3 cloudCol = mix(uHorizon * 1.08, vec3(1.0), 0.55) + uSunColor * pow(sd, 4.0) * 0.25;
  cloudCol = mix(cloudCol, vec3(0.16, 0.2, 0.3) + vec3(0.2, 0.22, 0.28) * pow(max(dot(d, uMoonDir), 0.0), 12.0), uNight);
  col = mix(col, cloudCol, cl * mix(0.8, 0.6, uNight) * (1.0 - uAnime));
  if (uAnime > 0.001) {
    vec4 ac = animeClouds(d, sd);
    col = mix(col, ac.rgb, ac.a * uAnime * mix(1.0, 0.7, uNight));
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// overrides: { day: {...}, golden: {...}, night: {...} } merged over PRESETS
// (a map's own mood); optional overrides.anime / overrides.watercolor hold a
// map's own pushes for those styles, applied after the shared ones
export function createEnvironment(scene, quality, shared, overrides = null) {
  const presets = {};
  for (const k of Object.keys(PRESETS)) presets[k] = { ...PRESETS[k], ...(overrides?.[k] || {}) };
  // anime style: the map's moods with the anime pushes on top
  const animePresets = {};
  for (const k of Object.keys(presets)) animePresets[k] = { ...presets[k], ...(ANIME_PRESETS[k] || {}), ...(overrides?.anime?.[k] || {}) };
  const waterPresets = {};
  for (const k of Object.keys(presets)) waterPresets[k] = { ...presets[k], ...(WATERCOLOR_PRESETS[k] || {}), ...(overrides?.watercolor?.[k] || {}) };
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
  const ext = quality.shadowExtent;
  const sc = sun.shadow.camera;
  sc.left = -ext;
  sc.right = ext;
  sc.top = ext;
  sc.bottom = -ext;
  sc.near = 30;
  sc.far = 190;
  sun.shadow.bias = quality.shadowType === 'vsm' ? -0.0003 : -0.0006;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = quality.shadowRadius;
  sun.shadow.blurSamples = 12;
  // explicit layers so objects on layer 2 (grass, flowers) never enter the shadow map
  sc.layers.mask = 0b11;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1);
  scene.add(hemi);
  const fill = new THREE.DirectionalLight(0xffffff, 0.3);
  scene.add(fill);

  scene.fog = new THREE.Fog(0xffffff, 50, 280);

  const skyUniforms = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3() },
    uNoise: shared.uNoise,
    uTime: shared.uTime,
    uNight: shared.uNight,
    uMoonDir: { value: new THREE.Vector3(0.42, 0.3, -0.86).normalize() },
    uAnime: { value: 0 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(800, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // live state (lerped towards the target preset)
  const state = {
    sunDir: new THREE.Vector3(),
    sunColor: new THREE.Color(),
    sunIntensity: 0,
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: 0,
    fillColor: new THREE.Color(),
    fillIntensity: 0,
    fogColor: new THREE.Color(),
    fogNear: 0,
    fogFar: 0,
    zenith: new THREE.Color(),
    horizon: new THREE.Color(),
    exposure: 1,
    lampGlow: 0,
    shadowTint: new THREE.Vector3(),
    highTint: new THREE.Vector3(),
    lift: new THREE.Vector3(),
    saturation: 1,
    night: 0,
    lamps: 0,
    haze: 0,
  };
  let target = null;
  let targetName = 'day';
  let style = 'normal';
  let useAnimeLight = false;
  const _sh = new THREE.Vector3();
  const _hi = new THREE.Vector3();
  const _li = new THREE.Vector3();
  const tmpC = new THREE.Color();

  function applyPreset(p, k) {
    state.sunDir.lerp(p.sunDir, k).normalize();
    for (const key of ['sunColor', 'hemiSky', 'hemiGround', 'fillColor', 'fogColor', 'zenith', 'horizon']) {
      state[key].lerp(tmpC.set(p[key]), k);
    }
    for (const key of ['sunIntensity', 'hemiIntensity', 'fillIntensity', 'fogNear', 'fogFar', 'exposure', 'lampGlow', 'saturation', 'night', 'lamps', 'haze']) {
      state[key] += (p[key] - state[key]) * k;
    }
    state.shadowTint.lerp(_sh.fromArray(p.shadowTint), k);
    state.highTint.lerp(_hi.fromArray(p.highTint), k);
    state.lift.lerp(_li.fromArray(p.lift), k);
  }

  function setPreset(name, instant = false) {
    targetName = name;
    target = (useAnimeLight ? animePresets : style === 'watercolor' ? waterPresets : presets)[name];
    if (instant) applyPreset(target, 1);
  }

  // Pixel Art shares Anime lighting and painted skies, without its post passes.
  function setStyle(name) {
    style = name;
    useAnimeLight = style === 'anime' || style === 'pixel';
    shared.uAnime.value = style === 'anime' ? 1 : 0;
    shared.uPixel.value = style === 'pixel' ? 1 : 0;
    shared.uPaint.value = style === 'watercolor' ? 1 : 0;
    skyUniforms.uAnime.value = useAnimeLight ? 1 : 0;
    sun.shadow.radius = useAnimeLight ? Math.max(1, quality.shadowRadius * 0.5)
      : style === 'watercolor' ? quality.shadowRadius * 1.3 : quality.shadowRadius;
    setPreset(targetName, true);
  }
  setPreset('day', true);

  // stable (texel-snapped) shadow frustum that follows the camera focus
  const xAxis = new THREE.Vector3();
  const yAxis = new THREE.Vector3();
  const snapped = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const texel = (2 * ext) / quality.shadowMapSize;

  const hooks = { onApply: null };

  function update(dt, focus, camera) {
    if (target) applyPreset(target, 1 - Math.exp(-dt * 2.2));
    const d = state.sunDir;
    xAxis.crossVectors(worldUp, d).normalize();
    yAxis.crossVectors(d, xAxis).normalize();
    const fx = Math.round(focus.dot(xAxis) / texel) * texel;
    const fy = Math.round(focus.dot(yAxis) / texel) * texel;
    const fz = focus.dot(d);
    snapped.copy(xAxis).multiplyScalar(fx).addScaledVector(yAxis, fy).addScaledVector(d, fz);
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(d, 100);
    sun.target.updateMatrixWorld();

    sun.color.copy(state.sunColor);
    sun.intensity = state.sunIntensity;
    hemi.color.copy(state.hemiSky);
    hemi.groundColor.copy(state.hemiGround);
    hemi.intensity = state.hemiIntensity;
    fill.color.copy(state.fillColor);
    fill.intensity = state.fillIntensity;
    fill.position.set(-d.x * 50 + focus.x, 30, -d.z * 50 + focus.z);
    fill.target.position.copy(focus);
    fill.target.updateMatrixWorld();
    scene.fog.color.copy(state.fogColor);
    scene.fog.near = state.fogNear;
    scene.fog.far = state.fogFar;
    skyUniforms.uZenith.value.copy(state.zenith);
    skyUniforms.uHorizon.value.copy(state.horizon);
    skyUniforms.uSunColor.value.copy(state.sunColor);
    skyUniforms.uSunDir.value.copy(d);
    sky.position.copy(camera.position);
    shared.uNight.value = state.night;
    shared.uLamps.value = state.lamps;
    if (hooks.onApply) hooks.onApply(state);
  }

  return {
    sun,
    hemi,
    state,
    presets,
    skyUniforms,
    update,
    setPreset,
    setStyle,
    hooks,
    get preset() {
      return targetName;
    },
    get style() {
      return style;
    },
  };
}
