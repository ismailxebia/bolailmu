// Realistic multi-layer liquid Water Shield shaders:
//  1. Curved 3D hydro-wall with Gerstner swells, Schlick Fresnel, Beer-Lambert depth
//     absorption, subsurface turquoise sun scattering, dual-layer animated caustics,
//     aerated crest/base foam, and live 3D impact shockwave ripples.
//  2. Churning ground basin & frothy surge collar where the wall erupts from turf.
//  3. Instanced gathering liquid ribbons spiraling into the keeper's gloves during cast.
//  4. Velocity-stretched refractive water droplets & radial impact splash bursts.

const commonUniforms = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
uniform float uNight, uTime, uCastPhase, uEruptAge, uActiveDur, uCollapseDur;
uniform float uSpan, uHeight, uCurve, uOutDir;
uniform vec3 uImpactPos;
uniform float uImpactAge, uImpactStrength;
const float PI = 3.14159265;
const float HALF_PI = 1.57079633;
`;

export const wallVertex = commonUniforms + /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld, vNormalW;
varying float vImpactWave, vRise, vCollapse, vArch;

void main() {
  vUv = uv;
  float u = uv.x * 2.0 - 1.0; // -1..+1 across curved goal span
  float h = uv.y;             // 0 (turf) .. 1 (crest)
  float t = uTime;

  float rise = smoothstep(0.0, 0.34, uEruptAge);
  float collapse = smoothstep(uActiveDur, uActiveDur + uCollapseDur, uEruptAge);
  vRise = rise;
  vCollapse = collapse;

  // Arched dome profile facing outDir (+X for ally keeper).
  float arch = cos(u * HALF_PI);
  vArch = arch;
  float crownProfile = 0.76 + 0.24 * pow(max(0.0, arch), 0.55);

  // Turbulent surging fingers along the rising crest & slumping top edge.
  vec3 nSurf = texture2D(uNoise, vec2(uv.x * 1.4, h * 0.9 - t * 0.55)).rgb;
  vec3 nFine = texture2D(uNoise, vec2(uv.x * 3.2 + t * 0.18, h * 2.4 - t * 0.92)).rgb;
  float surgeDelay = (1.0 - arch) * 0.10;
  float localRise = smoothstep(surgeDelay, surgeDelay + 0.28, uEruptAge);
  float crestJitter = (nSurf.r - 0.5) * 0.16 * h + (nFine.g - 0.5) * 0.08 * h;
  float collapseDrop = collapse * (0.25 + 0.85 * pow(h, 1.35) + 0.35 * (1.0 - arch) + 0.22 * nSurf.g);

  float z = u * (uSpan * 0.5);
  float y = max(0.015, h * uHeight * crownProfile * localRise + crestJitter * localRise - collapseDrop * uHeight * 0.72);

  // Curved shell base X + smooth analytical outward normal.
  float x = uOutDir * uCurve * arch;
  // Subtle dome curvature inward near the crest so it cups the goal like a liquid aegis.
  float domeCup = -uOutDir * 0.24 * pow(h, 2.0) * arch;
  x += domeCup;

  // 4-layer Gerstner-style traveling liquid swells along the wall.
  float swell1 = sin(h * 11.5 - t * 6.4 + u * 2.8) * 0.042;
  float swell2 = sin(u * 13.0 + t * 4.7 - h * 5.2) * 0.024;
  float swell3 = (nSurf.b - 0.5) * 0.095 + (nFine.r - 0.5) * 0.042;
  float disp = (swell1 + swell2 + swell3) * (0.28 + 0.72 * h) * (1.0 - 0.5 * collapse);

  // Analytical curved shell normal (pre-impact).
  vec3 tangZ = normalize(vec3(-uOutDir * uCurve * (PI / uSpan) * sin(u * HALF_PI), 0.0, 1.0));
  vec3 tangY = normalize(vec3(-uOutDir * 0.48 * h * arch, uHeight * crownProfile * max(0.2, localRise), 0.0));
  vec3 shellN = normalize(cross(tangY, tangZ));
  if (shellN.x * uOutDir < 0.0) shellN = -shellN;

  // World position before impact shockwave.
  vec3 localPos = vec3(x, y, z) + shellN * disp;
  vec4 worldPre = modelMatrix * vec4(localPos, 1.0);

  // Live 3D shockwave ring expanding across the liquid wall from the exact ball hit point!
  float impactDist = length(worldPre.xyz - uImpactPos);
  float waveFront = impactDist - uImpactAge * 7.8;
  float ringEnv = exp(-waveFront * waveFront * 10.5) * exp(-uImpactAge * 3.1) * exp(-impactDist * 0.55);
  float splashPulse = sin(impactDist * 24.0 - uImpactAge * 34.0) * ringEnv * uImpactStrength;
  float dent = -exp(-impactDist * impactDist * 4.5) * exp(-uImpactAge * 6.5) * 0.22 * uImpactStrength;
  vImpactWave = clamp(ringEnv * uImpactStrength * (0.65 + 0.5 * abs(sin(impactDist * 20.0 - uImpactAge * 28.0))), 0.0, 1.6);

  localPos += shellN * (splashPulse * 0.14 + dent);
  vec4 world = modelMatrix * vec4(localPos, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * shellN);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const wallFragment = commonUniforms + /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld, vNormalW;
varying float vImpactWave, vRise, vCollapse, vArch;

void main() {
  if (uEruptAge <= 0.001) discard;
  float u = vUv.x * 2.0 - 1.0;
  float h = vUv.y;
  float t = uTime;

  // Multi-octave upward-surging + cross-capillary liquid texture flow.
  vec2 flow = vec2(vUv.x * 2.8, h * 2.1);
  vec3 n1 = texture2D(uNoise, flow * 0.95 + vec2(0.0, -t * 0.58)).rgb;
  vec3 n2 = texture2D(uNoise, flow * vec2(2.15, 1.85) + 0.19 * n1.bg + vec2(t * 0.21, -t * 0.44)).rgb;
  vec3 n3 = texture2D(uNoise, flow * vec2(4.4, 3.9) + 0.13 * n2.br + vec2(-t * 0.27, -t * 0.86)).rgb;
  vec3 n4 = texture2D(uNoise, flow * vec2(8.2, 7.6) - 0.09 * n3.rg + vec2(t * 0.34, -t * 1.25)).rgb;

  // Organic scalloped liquid silhouette (no straight geometric border!).
  float topEdgeNoise = (n1.r - 0.5) * 0.14 + (n2.g - 0.5) * 0.07;
  float sideEdgeNoise = (n1.g - 0.5) * 0.09 + (n2.b - 0.5) * 0.04;
  float topCut = 1.0 - smoothstep(0.84 + topEdgeNoise - vCollapse * 0.45, 0.99 + topEdgeNoise - vCollapse * 0.40, h);
  float sideCut = 1.0 - smoothstep(0.84 + sideEdgeNoise, 0.995 + sideEdgeNoise, abs(u));
  float bottomMask = smoothstep(0.0, 0.035, h);
  // Break into lacy tearing sheets during collapse.
  float tear = 1.0 - smoothstep(0.28, 0.72, vCollapse * 1.25 - (n1.b * 0.55 + n2.r * 0.45) * 0.55);
  float shape = topCut * sideCut * bottomMask * tear * vRise;
  if (shape < 0.015) discard;

  // Perturbed realistic liquid surface normal (world-space tangent perturbation).
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 geomN = normalize(vNormalW);
  if (dot(geomN, V) < 0.0) geomN = -geomN;
  vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), geomN));
  vec3 B = normalize(cross(geomN, T));
  vec3 ripple = n1.brg * 0.46 + n2.rgb * 0.30 + n3.gbr * 0.16 + n4.rbg * 0.08 - 0.5;

  // Add radial impact shockwave normal tilt around the exact hit point!
  vec3 toHit = vWorld - uImpactPos;
  float hitD = length(toHit);
  vec3 hitDir = toHit / max(hitD, 0.001);
  float ringSlope = cos(hitD * 24.0 - uImpactAge * 34.0) * vImpactWave * 0.52;

  vec3 N = normalize(geomN + T * (ripple.x * 0.68) + B * (ripple.y * 0.62) + hitDir * ringSlope);
  float NdotV = clamp(abs(dot(N, V)), 0.0, 1.0);
  // Physical Schlick Fresnel for pure water (IOR 1.333 -> F0 ~ 0.02).
  float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);

  // Environment reflection: live sky above horizon + lush park turf bounce below.
  vec3 R = reflect(-V, N);
  vec3 skyRefl = mix(uHorizon, uZenith, smoothstep(-0.04, 0.64, R.y));
  vec3 turfBounce = mix(vec3(0.05, 0.17, 0.12), uHorizon * 0.62, smoothstep(-0.45, 0.05, R.y));
  vec3 envRefl = mix(turfBounce, skyRefl, smoothstep(-0.08, 0.14, R.y));
  // Subtle sunlit sheen near the horizon line.
  envRefl += uSunColor * 0.14 * pow(max(0.0, dot(normalize(vec3(R.x, 0.05, R.z)), normalize(vec3(uSunDir.x, 0.05, uSunDir.z)))), 8.0);

  // Beer-Lambert optical water absorption (thicker near base & grazing edges, crystal clear in middle).
  float thickness = (0.45 + 0.95 * (1.0 - NdotV) + 0.45 * (1.0 - h)) * (0.8 + 0.4 * n1.b);
  vec3 transmittance = exp(-thickness * vec3(2.15, 0.56, 0.24));
  vec3 deepOcean = vec3(0.004, 0.075, 0.19);
  vec3 shallowAqua = vec3(0.035, 0.46, 0.64);
  vec3 bodyCol = mix(deepOcean, shallowAqua, transmittance.g * 0.85 + 0.15 * h);

  // Subsurface sun scattering (backlit emerald-cyan liquid translucency through thin wave crests).
  float backLight = pow(max(0.0, dot(-V, normalize(uSunDir + N * 0.42))), 3.5);
  float thinness = (0.35 + 0.65 * h) * (0.4 + 0.6 * (1.0 - vArch * 0.35));
  vec3 sss = vec3(0.04, 0.54, 0.66) * (0.28 + 1.15 * backLight) * thinness;

  // Dual-layer animated Voronoi-like interference caustics streaming upward.
  float v1 = abs(n1.g * 0.58 + n2.r * 0.42 - 0.50);
  float v2 = abs(n2.b * 0.54 + n3.g * 0.46 - 0.49);
  float c1 = 1.0 - smoothstep(0.004, 0.028 + fwidth(v1) * 0.6, v1);
  float c2 = 1.0 - smoothstep(0.003, 0.022 + fwidth(v2) * 0.5, v2);
  float caustic = clamp(c1 * 0.72 + c2 * 0.65, 0.0, 1.35) * (0.45 + 0.55 * n3.b);
  vec3 causticCol = vec3(0.20, 0.88, 1.18) * caustic * (0.52 + 0.55 * vImpactWave);

  // Dual-lobe sun specular + prismatic micro-diamond glints on capillary crests.
  float sunDot = max(0.0, dot(R, uSunDir));
  vec3 specBroad = uSunColor * pow(sunDot, 34.0) * 0.46;
  vec3 specSharp = uSunColor * pow(sunDot, 380.0) * 4.4;
  float glint = smoothstep(0.84, 0.965, n3.b * 0.62 + n4.r * 0.38 + 0.18 * fresnel);
  vec3 chromaticGlint = vec3(0.95, 1.18, 1.32) * glint * (0.45 + 0.85 * fresnel);

  // Aerated lacy whitewater foam at base surge collar, curling crest, edges, and impact shockwave!
  float baseCollar = (1.0 - smoothstep(0.0, 0.24, h)) * smoothstep(0.28, 0.72, n2.r * 0.6 + n3.g * 0.4 + 0.22);
  float crestFoam = smoothstep(0.72, 0.94, h + (n2.g - 0.5) * 0.18) * smoothstep(0.32, 0.78, n2.b * 0.55 + n3.r * 0.45 + 0.18);
  float rimFoam = smoothstep(0.74, 0.96, abs(u) + (n1.r - 0.5) * 0.12) * 0.55;
  float impactFoam = smoothstep(0.18, 0.85, vImpactWave) * (0.55 + 0.45 * n3.r);
  float eruptFlash = (1.0 - smoothstep(0.0, 0.42, uEruptAge)) * (0.42 * n2.r + 0.32 * h);
  float foam = clamp(baseCollar * 0.92 + crestFoam * 0.88 + rimFoam + impactFoam * 1.1 + eruptFlash + caustic * 0.16, 0.0, 1.0);
  foam *= smoothstep(0.24, 0.68, n2.g * 0.5 + n3.b * 0.5 + 0.35 * impactFoam + 0.3 * crestFoam);

  vec3 col = bodyCol + sss + causticCol;
  col = mix(col, envRefl, clamp(0.12 + 0.76 * fresnel, 0.0, 0.92));
  col += specBroad + specSharp + chromaticGlint;
  // Subtle crisp Fresnel aqua-silver rim edge so silhouette reads cleanly in every art style.
  col += vec3(0.24, 0.82, 1.08) * pow(1.0 - NdotV, 2.8) * 0.42;
  vec3 foamCol = mix(vec3(0.84, 0.98, 1.06), vec3(1.18, 1.32, 1.38), clamp(0.4 + 0.6 * sunDot + 0.4 * vImpactWave, 0.0, 1.0));
  col = mix(col, foamCol, foam * 0.86);
  col *= 1.0 - 0.42 * uNight;

  // Physically transparent center with rich reflective/foamy rim & crest.
  float alpha = clamp(0.44 + 0.44 * fresnel + 0.38 * foam + 0.16 * (1.0 - h) + 0.25 * vImpactWave, 0.0, 0.96);
  gl_FragColor = vec4(col, alpha * shape);
}
`;

// Layer 2: Churning circular base water basin & frothy collar under the curved wall.
export const baseVertex = commonUniforms + /* glsl */ `
varying vec2 vP;
varying vec3 vWorld;
void main() {
  float radius = uSpan * 0.66;
  vP = (uv - 0.5) * 2.0 * radius;
  float r = length(vP);
  float wave = sin(r * 11.0 - uTime * 8.5) * 0.014 * (1.0 - smoothstep(0.6, radius, r));
  vec4 w = modelMatrix * vec4(vP.x, 0.026 + wave, vP.y, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const baseFragment = commonUniforms + /* glsl */ `
varying vec2 vP;
varying vec3 vWorld;

void main() {
  float castW = smoothstep(0.0, 0.45, uCastPhase);
  float activeW = uEruptAge >= 0.0
    ? (1.0 - smoothstep(uActiveDur + 0.15, uActiveDur + uCollapseDur, uEruptAge))
    : castW;
  if (activeW < 0.01) discard;

  float t = uTime;
  float maxR = uEruptAge >= 0.0 ? (uSpan * 0.58 * (0.45 + 0.55 * smoothstep(0.0, 0.32, uEruptAge))) : (1.35 + 1.15 * castW);
  float r = length(vP);
  vec2 nUv = vP * 0.38;
  vec3 eddy = texture2D(uNoise, nUv + vec2(t * 0.08, -t * 0.11)).rgb;
  vec3 rip = texture2D(uNoise, vP * 0.95 + eddy.rg * 0.24 - t * vec2(0.14, 0.09)).rgb;

  float edge = maxR - r + (eddy.r - 0.5) * 0.72 + (rip.g - 0.5) * 0.24;
  float aa = max(0.02, fwidth(edge));
  float cover = smoothstep(-0.08 - aa, 0.18 + aa, edge);
  if (cover < 0.01) discard;

  // Frothy collar directly beneath the curved Water Shield footprint!
  float uWall = clamp(vP.y / (uSpan * 0.5), -1.0, 1.0);
  float wallFootX = uOutDir * uCurve * cos(uWall * HALF_PI);
  float distToArc = abs(vP.x - wallFootX) + max(0.0, abs(vP.y) - uSpan * 0.5);
  float wallActive = uEruptAge >= 0.0 ? smoothstep(0.0, 0.16, uEruptAge) * (1.0 - smoothstep(uActiveDur, uActiveDur + uCollapseDur * 0.75, uEruptAge)) : 0.0;
  float arcCollar = (1.0 - smoothstep(0.06, 0.52, distToArc)) * wallActive;

  vec2 slope = (rip.rg - 0.5) * 0.42 + normalize(vP + 1e-4) * sin(r * 13.0 - t * 9.2) * 0.14;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, N);
  float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  vec3 sky = mix(uHorizon, uZenith, smoothstep(-0.04, 0.62, R.y));
  float sun = max(0.0, dot(R, uSunDir));

  float depth = smoothstep(0.0, 0.65, edge);
  vec3 col = mix(vec3(0.004, 0.06, 0.16), vec3(0.012, 0.34, 0.44), 0.35 + 0.65 * (1.0 - depth));
  col = mix(col, sky, 0.12 + 0.76 * fresnel);
  col += uSunColor * (pow(sun, 36.0) * 0.35 + pow(sun, 360.0) * 3.4);

  float rim = 1.0 - smoothstep(0.02, 0.28 + aa, edge);
  float foam = clamp(arcCollar * (0.72 + 0.45 * rip.b) + rim * smoothstep(0.35, 0.75, rip.g), 0.0, 1.0);
  col = mix(col * (1.0 - 0.44 * uNight), vec3(0.90, 1.18, 1.28), foam * 0.9);
  float alpha = clamp((0.30 + 0.48 * depth + 0.35 * foam) * cover * activeW, 0.0, 0.92);
  gl_FragColor = vec4(col, alpha);
}
`;

// Layer 3: Instanced gathering liquid ribbons spiraling around the keeper during cast!
export const ribbonVertex = commonUniforms + /* glsl */ `
varying vec2 vUv;
varying float vFade;
void main() {
  vUv = uv;
  float id = float(gl_InstanceID);
  float s = uv.x; // 0..1 along ribbon length
  float w = uv.y - 0.5;
  float gather = smoothstep(0.0, 0.85, uCastPhase);
  float fling = smoothstep(0.72, 1.0, uCastPhase);

  float a = id * 1.5707963 + s * 4.4 - uTime * 6.8;
  float taper = smoothstep(0.0, 0.16, s) * (1.0 - smoothstep(0.76, 1.0, s));
  float r = mix(1.85 - 1.25 * s, 0.42 + 1.55 * fling + 0.45 * s, gather);
  float y = 0.08 + s * (1.42 * gather + 0.45 * fling) + sin(a * 2.0 + uTime * 5.0) * 0.09 * taper;
  float width = (0.14 + 0.18 * taper) * (1.0 - 0.35 * fling);

  vec3 p = vec3(cos(a) * r + uOutDir * (0.35 * fling - 0.25 * (1.0 - fling)), y + w * width, sin(a) * r);
  vFade = taper * smoothstep(0.0, 0.18, uCastPhase) * (1.0 - smoothstep(0.0, 0.28, max(0.0, uEruptAge)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

export const ribbonFragment = commonUniforms + /* glsl */ `
varying vec2 vUv;
varying float vFade;
void main() {
  if (vFade < 0.01) discard;
  vec2 st = vec2(vUv.x * 3.2 - uTime * 1.4, vUv.y * 1.2);
  vec3 n = texture2D(uNoise, st).rgb;
  float core = 1.0 - smoothstep(0.18, 0.5, abs(vUv.y - 0.5));
  float foam = smoothstep(0.45, 0.82, n.r * 0.65 + n.g * 0.35);
  vec3 col = mix(vec3(0.02, 0.46, 0.72), vec3(0.88, 1.28, 1.42), foam * 0.75 + core * 0.25);
  col *= 1.0 - 0.4 * uNight;
  gl_FragColor = vec4(col, vFade * core * (0.45 + 0.45 * n.b));
}
`;

// Layer 4: GPU refractive water droplets — rising crest spray + live radial impact bursts!
export const sprayVertex = commonUniforms + /* glsl */ `
uniform float uPixels;
attribute vec4 aSeed; // x: span/angle, y: height/speed, z: phase/delay, w: kind (0=crest, 1=impact)
varying float vFade, vSize, vStretch;
varying vec2 vAxis;

void main() {
  float isImpact = aSeed.w;
  vec3 p = vec3(0.0, -10.0, 0.0);
  vec3 vel = vec3(0.0, 1.0, 0.0);
  vFade = 0.0;
  vSize = 0.4 + 0.6 * fract(aSeed.x * 13.7 + aSeed.y * 7.3);

  if (isImpact > 0.5) {
    // Explosive water bead shower radiating from uImpactPos!
    float age = uImpactAge - aSeed.z * 0.08;
    float life = 0.55 + 0.38 * aSeed.y;
    if (age > 0.0 && age < life && uImpactStrength > 0.05) {
      float theta = aSeed.x * 6.2831853;
      float phi = 0.18 + aSeed.y * 1.15;
      float spd = (2.8 + 5.8 * fract(aSeed.z * 9.1)) * (0.7 + 0.55 * uImpactStrength);
      vec3 dir = normalize(vec3(
        uOutDir * (0.45 + 0.55 * cos(phi)),
        sin(theta) * sin(phi) + 0.35,
        cos(theta) * sin(phi)
      ));
      vel = dir * spd;
      vec3 worldP = uImpactPos + vel * age + vec3(0.0, -5.2 * age * age, 0.0);
      vel.y -= 10.4 * age;
      if (worldP.y > 0.03) {
        p = worldP - modelMatrix[3].xyz;
        vFade = smoothstep(0.0, 0.04, age) * (1.0 - smoothstep(life * 0.55, life, age));
      }
    }
  } else if (uEruptAge >= 0.0) {
    // Continuous fountain spray & falling mist beads off the Water Shield crest.
    float activeMask = 1.0 - smoothstep(uActiveDur, uActiveDur + uCollapseDur * 0.9, uEruptAge);
    float cycle = fract(uTime * (0.75 + 0.55 * aSeed.y) + aSeed.z);
    float u = aSeed.x * 2.0 - 1.0;
    float arch = cos(u * HALF_PI);
    float burst = 1.0 - smoothstep(0.0, 0.65, uEruptAge);
    float crownH = uHeight * (0.76 + 0.24 * pow(max(0.0, arch), 0.55));
    vec3 start = vec3(
      uOutDir * uCurve * arch + uOutDir * (-0.18 * arch),
      crownH * (0.45 + 0.55 * aSeed.y) * smoothstep(0.0, 0.34, uEruptAge),
      u * uSpan * 0.48
    );
    float upSpd = 1.2 + 2.6 * aSeed.y + 2.4 * burst;
    float outSpd = (0.65 + 1.45 * fract(aSeed.x * 5.3) + 1.6 * burst) * uOutDir;
    float sideSpd = (fract(aSeed.z * 11.3) - 0.5) * 1.4;
    float t = cycle * 0.82;
    p = start + vec3(outSpd * t, upSpd * t - 4.8 * t * t, sideSpd * t);
    vel = vec3(outSpd, upSpd - 9.6 * t, sideSpd);
    if (p.y > 0.04) {
      vFade = activeMask * smoothstep(0.0, 0.12, cycle) * (1.0 - smoothstep(0.65, 1.0, cycle)) * (0.55 + 0.45 * burst);
    }
  } else if (uCastPhase > 0.02) {
    // Rising water mist beads spiraling upward during gather!
    float cycle = fract(uTime * 1.3 + aSeed.z);
    float a = aSeed.x * 6.2831853 - uTime * 5.2;
    float r = mix(1.65, 0.35, cycle) * (0.6 + 0.4 * aSeed.y);
    p = vec3(cos(a) * r, 0.08 + cycle * 1.65, sin(a) * r);
    vel = vec3(-sin(a) * 1.8, 1.9, cos(a) * 1.8);
    vFade = smoothstep(0.0, 0.2, uCastPhase) * sin(cycle * PI) * 0.85;
  }

  if (vFade < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }
  vec4 eye = modelViewMatrix * vec4(p, 1.0);
  vec3 motion = mat3(modelViewMatrix) * vel;
  vec2 along = motion.xy + eye.xy * motion.z / max(0.4, -eye.z);
  float spd = length(along);
  vAxis = spd > 0.001 ? along * vec2(1.0, -1.0) / spd : vec2(0.0, 1.0);
  vStretch = 1.0 + min(2.2, spd * 0.26);
  gl_Position = projectionMatrix * eye;
  float sz = uPixels * projectionMatrix[1][1] * (0.006 + 0.016 * vSize) / max(0.4, -eye.z);
  gl_PointSize = clamp(sz * vStretch, 1.5, 40.0);
}
`;

export const sprayFragment = commonUniforms + /* glsl */ `
varying float vFade, vSize, vStretch;
varying vec2 vAxis;

void main() {
  vec2 q = gl_PointCoord - 0.5;
  vec2 perp = vec2(-vAxis.y, vAxis.x);
  vec2 d = vec2(dot(q, vAxis), dot(q, perp) * vStretch);
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float bead = smoothstep(1.0, 0.25, r);
  float spec = smoothstep(0.42, 0.06, length(d - vec2(-0.12, -0.14)) * 2.0);
  vec3 col = mix(vec3(0.18, 0.68, 0.88), vec3(0.95, 1.24, 1.34), 0.45 + 0.55 * spec);
  col += uSunColor * spec * 0.65;
  col *= 1.0 - 0.4 * uNight;
  gl_FragColor = vec4(col, bead * vFade * 0.92);
}
`;
