// The same tileable noise as the pitch drives the fire. Each plume has
// its own phase, but the hot spine, edges and holes travel together.
const common = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uSunDir, uHorizon;
uniform float uNight, uTime, uVortexW, uFocus, uFlightW, uTailLen;
uniform float uBurstAge, uSteam, uClashPressure, uDeflectFade;
uniform vec3 uBurstPos, uDeflectDir, uLaunchPos, uBallPos, uOrigin;
uniform vec4 uScorch, uWind;
uniform float uSpin, uAfter, uRise, uTwist, uIgnite, uImpact;
const float PI = 3.14159265;
const float TAU = 6.2831853;

vec3 firePalette(float heat) {
  vec3 c = mix(vec3(0.22,0.006,0.012), vec3(0.99,0.016,0.003), smoothstep(0.01,0.27,heat));
  c = mix(c, vec3(1.55,0.17,0.004), smoothstep(0.27,0.46,heat));
  c = mix(c, vec3(1.95,0.66,0.024), smoothstep(0.50,0.70,heat));
  return mix(c, vec3(2.3,1.76,0.53), smoothstep(0.75,0.98,heat));
}

vec3 flow(vec2 coord, float speed) {
  vec2 p = coord - vec2(uTime * speed, 0.0);
  vec3 eddy = texture2D(uNoise, p).rgb - 0.5;
  vec3 flame = texture2D(uNoise, p * vec2(1.8,2.65) + eddy.xy * 0.36 + vec2(-uTime * 0.25, 0.0)).rgb - 0.5;
  vec3 wisps = texture2D(uNoise, p * vec2(3.2,5.0) + flame.yz * 0.27).rgb - 0.5;
  return eddy * 0.68 + flame * 0.39 + wisps * 0.21;
}

// A small sightline through the flame shell keeps the spinning ball
// visible from the broadcast camera as well as the close side view.
float revealBall(vec3 world) {
  vec3 ray = normalize(uBallPos - cameraPosition);
  return smoothstep(0.095, 0.17, length(cross(world - uBallPos, ray)));
}
`;

export const vortexVertex = common + /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed, vFront;
void main() {
  float id = float(gl_InstanceID);
  float h = uv.x;
  float w = uv.y * 2.0 - 1.0;
  float seed = fract(id * 0.618 + 0.21);
  vUv = uv;
  vSeed = seed;
  float gather = uFocus * smoothstep(0.02, 0.90, h);
  // The fire turns with him. It lies low and is drawn in towards the boots
  // while he crouches, then the leap pulls it up into a column.
  float curl = 6.1 + 1.7 * seed;
  float a = id * 2.40 + uTwist * (0.86 + 0.24 * seed) - curl * h * mix(0.62, 1.0, uRise) + 0.20 * sin(h * 11.0 - uTime * 4.0 + id);
  float radius = mix(1.22 - 0.42 * h, 0.58 + 0.46 * h, uRise) + 0.30 * seed + 0.09 * sin(8.0*h - id + uTime*3.0);
  vec3 radial = vec3(sin(a),0.0,cos(a));
  vec3 p = radial * (radius + 0.12 * w);
  p.y = 0.05 + h * (2.15 + seed * 1.15) * mix(0.16, 1.0, uRise) + w * (0.17 + 0.25 * h) * mix(0.55, 1.0, uRise);
  // Wind the vortex into the ball just before contact. Keep its base
  // attached to the field as the last tongues burn out.
  p = mix(p, (uOrigin - uLaunchPos) + 0.19 * radial, gather);
  vWorld = p + uLaunchPos;
  vFront = dot(radial, normalize(cameraPosition - uLaunchPos));
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const vortexFragment = common + /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed, vFront;
void main() {
  float h = vUv.x;
  float w = vUv.y * 2.0 - 1.0;
  vec3 f = flow(vec2(h * 1.48 + vSeed, w * 0.28 + vSeed), 0.94);
  float spine = w + 0.56 * f.y + 0.09 * sin(h * 15.0 - 8.0 * uTime);
  float body = 0.60 - abs(spine) - 0.36 * h + f.x * 1.46 + f.z * 0.51;
  float front = smoothstep(0.12, 0.80, vFront) * smoothstep(0.28, 0.87, vWorld.y);
  float edge = 1.0 - smoothstep(0.58, 1.0, abs(w));
  float tip = 1.0 - smoothstep(0.62, 1.0, h + 0.3 * f.x);
  float alpha = edge * tip * smoothstep(0.0, 0.09, h) * smoothstep(-0.09, 0.055, body);
  alpha *= (1.0 - front * 0.94) * uVortexW * revealBall(vWorld);
  if (alpha < 0.015 || vWorld.y < 0.0) discard;
  float core = smoothstep(0.12, 0.56, body) * (1.0 - h * 0.55);
  float heat = 0.12 + core * 0.70 + 0.35 * f.z;
  gl_FragColor = vec4(firePalette(heat), alpha * 0.94);
}
`;

// The flame the ball draws through the air. It hangs on the path the ball
// really took round him and lifts off it as it cools.
export const PATH_POINTS = 24;
export const helixVertex = common + /* glsl */ `
uniform vec3 uPath[${PATH_POINTS}];
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  float id = float(gl_InstanceID);
  float k = uv.x;
  float w = uv.y * 2.0 - 1.0;
  float f = k * ${(PATH_POINTS - 1).toFixed(1)};
  int i = int(min(f, ${(PATH_POINTS - 2).toFixed(1)}));
  vec3 p0 = uPath[i], p1 = uPath[i + 1];
  vec3 p = mix(p0, p1, f - float(i));
  vec3 along = p0 - p1 + vec3(0.0, 0.0001, 0.0);
  vec3 axis = normalize(mix(normalize(cross(normalize(along), normalize(cameraPosition - p)) + vec3(0.0,0.0001,0.0)), vec3(0.0,1.0,0.0), 0.35));
  float width = (0.13 + 0.17 * sin(PI * min(1.0, k * 1.25))) * (1.0 - 0.35 * id);
  float flick = sin(k * 13.0 - uTime * 11.0 + id * 2.6);
  p += axis * (w * width + flick * 0.075 * k + (id - 0.5) * 0.10 * k);
  p.y += (0.34 + 0.22 * id) * k * k;
  vUv = uv;
  vSeed = 0.31 + 0.43 * id;
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
export const helixFragment = common + /* glsl */ `
uniform float uPathW;
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  float k = vUv.x;
  float w = vUv.y * 2.0 - 1.0;
  vec3 f = flow(vec2(k * 2.1 + vSeed, w * 0.33 + vSeed), 1.5);
  float body = 0.86 - abs(w + f.z * (0.7 + k)) + f.x * (1.1 + 1.2 * k) - k * 0.94;
  float alpha = smoothstep(-0.12, 0.14, body) * (1.0 - smoothstep(0.62, 1.0, abs(w))) * (1.0 - smoothstep(0.66, 1.0, k + 0.4 * f.y));
  alpha *= revealBall(vWorld) * uPathW;
  if (alpha < 0.015) discard;
  float heat = 0.20 + body * 0.62 + f.y * 0.8 - k * 0.20;
  gl_FragColor = vec4(firePalette(heat), alpha * 0.92);
}
`;

// One wave of pressure: flat over the grass as he leaves it, upright
// across the line of the shot as the boot goes through the ball.
export const shockVertex = common + /* glsl */ `
uniform vec3 uShockPos, uShockDir;
uniform vec2 uShock; // progress, final radius
varying vec2 vDisk;
void main() {
  vDisk = position.xy * 2.0;
  vec3 n = normalize(uShockDir);
  vec3 u = normalize(cross(n, abs(n.y) > 0.8 ? vec3(1.0,0.0,0.0) : vec3(0.0,1.0,0.0)));
  vec3 v = cross(n, u);
  float r = uShock.y * (0.12 + 0.88 * (1.0 - pow(1.0 - uShock.x, 2.6)));
  vec3 p = uShockPos + (u * vDisk.x + v * vDisk.y) * r;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;
export const shockFragment = common + /* glsl */ `
uniform vec2 uShock;
varying vec2 vDisk;
void main() {
  float r = length(vDisk);
  if (r > 1.0) discard;
  float t = uShock.x;
  vec2 around = vDisk / max(r, 0.001);
  vec3 n = texture2D(uNoise, around * 0.62 + vec2(0.0, t * 0.22)).rgb;
  vec3 fine = texture2D(uNoise, vDisk * 1.1 - around * t * 0.4).rgb;
  float front = 0.84 + (n.r - 0.5) * 0.26;
  float d = r - front;
  float wide = mix(0.05, 0.17, t);
  float rim = exp(-pow(d / wide, 2.0) * (d > 0.0 ? 3.0 : 1.0));
  float torn = smoothstep(0.30 + 0.34 * t, 0.62 + 0.2 * t, fine.g + 0.25 * rim);
  float life = (1.0 - t) * (1.0 - t);
  float alpha = rim * torn * life * (1.0 - smoothstep(0.94, 1.0, r));
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(firePalette(0.34 + 0.56 * rim * (1.0 - t)), alpha * 0.85);
}
`;

// Camera-facing falloff only. The real, rotating mesh occludes its
// centre. There is no solid geometry spanning the ball and the wake.
export const meteorVertex = common + /* glsl */ `
varying vec2 vDisk;
void main() {
  vDisk = position.xy * 2.0;
  vec4 center = modelViewMatrix * vec4(0.0,0.0,0.0,1.0);
  center.xy += vDisk * 0.55 * (1.0 + 0.85 * uImpact);
  gl_Position = projectionMatrix * center;
}
`;

export const meteorFragment = common + /* glsl */ `
varying vec2 vDisk;
void main() {
  float r = length(vDisk);
  vec3 n = flow(vDisk * 0.41, 0.85);
  float a = atan(vDisk.y, vDisk.x) + 0.52 * uSpin;
  float curl = sin(7.0*a + r*11.0 + 3.0*n.y) * 0.045;
  float wisps = (1.0 - smoothstep(0.20,0.48,r - curl + 0.48*n.x));
  float glow = exp(-5.9 * max(0.0,r - 0.21)) * (1.0 - smoothstep(0.64,0.97,r));
  float hot = 1.0 - smoothstep(0.22,0.30,r);
  vec3 col = vec3(1.5,0.21,0.008)*glow + vec3(1.15,0.40,0.012)*wisps + vec3(1.2,1.10,0.40)*hot;
  // The blow: the boot drives a few hard spokes of light out of the ball.
  float spoke = pow(abs(cos(a * 4.0 + 0.7)), 26.0) + 0.6 * pow(abs(cos(a * 5.0 - 1.1)), 40.0);
  // They start clear of the ball, so the boot on it stays readable.
  col *= 1.0 - 0.62 * uImpact;
  col += vec3(1.5,0.70,0.16) * uImpact * spoke * smoothstep(0.14,0.30,r) * (1.0 - smoothstep(0.26,0.98,r)) * 0.72;
  gl_FragColor = vec4(col, uFlightW * (1.0 - uSteam * 0.94) * (1.0 - uDeflectFade));
}
`;

// Independent strands unwind from the rotating surface. Short inner
// tongues shed heat quickly while the long filaments curl into the wake.
export const ribbonVertex = common + /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  float id = float(gl_InstanceID);
  float seed = fract(id * 0.618 + 0.23);
  float k = uv.x;
  float w = uv.y * 2.0 - 1.0;
  float back = k * uTailLen * (0.33 + seed * 0.79);
  float curl = back * (1.32 + 0.78*seed) - 0.54 * uSpin;
  float a = id * 2.4 + curl + 0.36 * sin(curl * 1.74 + id);
  float surge = smoothstep(0.01, 1.72, back);
  float flick = sin(id*4.2 + back*5.4 - uTime*9.0);
  float r = 0.115 + (0.055 + 0.39 * seed) * surge + 0.063 * flick * k;
  float width = (0.061 + 0.21 * sin(k*PI) + 0.039*flick) * (1.30 - 0.55*seed);
  vec2 radial = vec2(sin(a),cos(a));
  vec2 axis = vec2(sin(a+0.92),cos(a+0.92));
  vec3 p = vec3(0.03 - back, radial*r + axis * w * width);
  p.yz *= 1.0 - 0.44 * uDeflectFade;
  // The wake breaks away and rises under its own buoyancy.
  p.y += (0.09 + 0.39*seed) * k*k + k * 0.12 * sin(back*8.0 - uTime*12.0 + id);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vUv = uv;
  vSeed = seed;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const ribbonFragment = common + /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  float k = vUv.x;
  float w = vUv.y * 2.0 - 1.0;
  float fray = smoothstep(0.035,0.66,k);
  vec3 f = flow(vec2(k * 2.35 + vSeed, w * 0.37 + vSeed), 1.84);
  // Let turbulence eat holes through the tips without severing the roots.
  float body = 0.79 - abs(w + f.z*(0.98 + fray)) + f.x*(1.48 + 1.32*fray) - k*0.91;
  float tip = 1.0 - smoothstep(0.54, 1.0, k + 0.56*f.g);
  float alpha = smoothstep(-0.17,0.12,body) * tip * (1.0 - smoothstep(0.64,1.0,abs(w)));
  alpha *= revealBall(vWorld) * uFlightW * (1.0 - 0.76 * uDeflectFade);
  if (alpha < 0.018) discard;
  float heat = 0.15 + body * 0.56 + f.y * 0.91 + 0.19 * (1.0 - k) - fray*0.09 - uDeflectFade*0.41;
  vec3 col = mix(firePalette(heat), vec3(0.94,1.19,1.35), uSteam * uClashPressure * (1.0 - k));
  gl_FragColor = vec4(col, alpha * 0.90);
}
`;

// Short flame clusters rooted in the grass. A fixed seed per clump
// prevents the bases from sliding when the camera pans or time slows.
export const ringVertex = common + /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  float id = float(gl_InstanceID);
  float seed = fract(id * 0.754877 + 0.19);
  float a = id * 2.39996;
  float radius = 0.56 + 1.03 * seed + 0.12 * sin(4.0 * a);
  vec2 radial = vec2(cos(a), sin(a));
  vec2 tangent = vec2(-radial.y, radial.x);
  vec2 right = normalize(vec2(viewMatrix[0].x, viewMatrix[2].x));
  float h = uv.y;
  float size = 0.20 + 0.21 * sin(id * 13.1) + 0.11 * sin(4.0*a);
  float after = smoothstep(0.0,0.66,uAfter);
  float fuel = fract(id*0.437 + sin(a*4.0));
  float alive = 1.0 - smoothstep(0.30 + 4.35*fuel, 0.66 + 4.35*fuel, uAfter);
  float height = (0.29 + size + 0.078 * sin(uTime*15.0 + id)) * uScorch.w;
  // It catches from the ball and runs round him both ways.
  float along = abs(fract(a / TAU + 0.5) * 2.0 - 1.0);
  alive *= smoothstep(along * 0.82, along * 0.82 + 0.18, uIgnite);
  height *= alive * (1.0 + after * 0.58);
  float sway = 0.073 * sin(id + 9.0 * uTime + h * 5.2);
  vec2 p = radial * radius + tangent * (0.19 * h * h + h * sway) * (1.0 - 0.84*after);
  p += uWind.xy * uWind.z * height * h*h * (0.24 + 0.25*sin(a + 4.0*uTime));
  p += right * (uv.x - 0.5) * (0.29 + 0.24 * size) * alive * (1.0 - 0.41*after);
  vSeed = seed;
  vUv = uv;
  vWorld = (modelMatrix * vec4(p.x, 0.018 + h * height, p.y, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const ringFragment = common + /* glsl */ `
#ifdef TRACK_FLAME
varying float vFuel;
#elif !defined(SHIRT_FLAME)
varying vec3 vWorld;
#endif
varying vec2 vUv;
varying float vSeed;
void main() {
  float h = vUv.y;
  float w = vUv.x * 2.0 - 1.0;
  vec3 f = flow(vec2(h*0.42 + vSeed, w*0.26 + vSeed*1.38), 0.74);
  float tongue = 0.78 - 0.93*h - abs(w + f.g*0.91) + 1.29*f.r;
  float alpha = smoothstep(-0.12,0.09,tongue) * (1.0 - smoothstep(0.70,1.0,h));
  #ifdef TRACK_FLAME
    alpha *= vFuel;
  #elif defined(SHIRT_FLAME)
    alpha *= smoothstep(0.0, 0.20, h);
  #else
    // The foot of the flame is lost between the blades, not cut off.
    alpha *= smoothstep(0.0, 0.17, h - 0.12 * w * w - 0.22 * abs(f.r)) * (0.2 + 0.8 * revealBall(vWorld));
  #endif
  alpha *= min(1.0, uScorch.w * (1.0 + smoothstep(0.0,0.57,uAfter))) * (1.0 - smoothstep(0.70,1.0,abs(w)));
  if (alpha < 0.01) discard;
  float heat = 0.09 + max(0.0,tongue) * 0.72 + 0.14*(1.0-h) + f.b*0.44;
  gl_FragColor = vec4(firePalette(heat), alpha * 0.93);
}
`;

// 4. Expanding 3D Impact Fireball Detonation / Superheated Water-Shield Steam Plume!
export const burstVertex = common + /* glsl */ `
varying vec3 vWorld, vNormalW;
varying vec2 vUv;
varying float vAge;

void main() {
  vUv = uv;
  float age = clamp(uBurstAge, 0.0, 1.0);
  vAge = age;
  float t = uTime;
  vec3 n = texture2D(uNoise, vec2(uv.x * 2.4 + t * 0.45, uv.y * 2.4 - t * 0.8)).rgb;
  float maxR = mix(0.98, 1.08, uSteam);
  float radius = (0.38 + maxR * smoothstep(0.0, 0.66, age)) * (0.78 + 0.44 * n.r);
  vec3 p = position * radius;
  p.y += age * mix(0.68, 1.38, uSteam) * (0.35 + 0.65 * max(0.0, position.y));
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const burstFragment = common + /* glsl */ `
varying vec3 vWorld, vNormalW;
varying vec2 vUv;
varying float vAge;

void main() {
  if (uBurstAge <= 0.001 || uBurstAge >= 0.999) discard;
  float age = vAge;
  float t = uTime;
  vec3 f = flow(vec2(vUv.x * 2.0, vUv.y * 1.4), 0.36) + 0.5;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormalW);
  float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);

  float dissolve = smoothstep(0.16 + age * 0.72, 0.60 + age * 0.54, f.x * 0.70 + f.y * 0.30 + (1.0 - age) * 0.38);
  float life = (1.0 - smoothstep(0.46, 1.0, age)) * smoothstep(0.0, 0.08, age);
  if (dissolve * life < 0.02) discard;

  float temp = clamp((1.0 - age * 0.92) * 0.68 + (f.y - 0.5) * 0.88 + ndv * 0.10, 0.0, 1.0);
  vec3 fireCol = firePalette(temp);
  fireCol = mix(vec3(0.09, 0.04, 0.035), fireCol, smoothstep(0.16, 0.44, temp));

  float sunLit = 0.55 + 0.45 * max(0.0, dot(N, uSunDir));
  vec3 steamBase = mix(uHorizon * 0.82, vec3(1.18, 1.28, 1.35), sunLit);
  vec3 steamCore = vec3(2.2, 1.15, 0.30) * pow(1.0 - age, 2.2) * ndv * 0.85;
  vec3 steamCol = (steamBase + steamCore) * (1.0 - 0.38 * uNight);

  vec3 col = mix(fireCol, steamCol, uSteam);
  // Dissolve the centre so contact stays readable through the steam.
  float breakup = smoothstep(0.32 + age * 0.35, 0.66 + age * 0.25, f.b + 0.22 * (1.0 - ndv));
  float alpha = dissolve * life * breakup * (0.11 + 0.48 * (1.0 - ndv));
  alpha *= 0.25 + 0.75 * revealBall(vWorld);
  gl_FragColor = vec4(col, alpha);
}
`;

// Velocity-stretched sparks and cooling embers.
export const emberVertex = common + /* glsl */ `
uniform float uPixels;
#ifdef CHARGE_TRAIL
uniform vec4 uChargePath, uChargeBurn;
uniform float uChargeBend;
#endif
uniform vec3 uFlightDir;
attribute vec4 aSeed; // azimuth, speed, lifetime offset, emitter
varying float vFade, vTemp, vStretch;
varying vec2 vAxis;

void main() {
  float emitter = aSeed.w;
  vec3 worldP = vec3(0.0, -20.0, 0.0);
  vec3 vel = vec3(0.0, 1.0, 0.0);
  vFade = 0.0;
  vTemp = 0.82;

  if (emitter > 2.5) {
    // Small incandescent fragments peel off the ball before and after release.
    float cycle = fract(aSeed.z + uTime * (1.55 + 1.8 * aSeed.y));
    float a = aSeed.x * TAU + 3.4 * cycle;
    vec3 side = normalize(vec3(-uFlightDir.z, 0.0, uFlightDir.x));
    float moving = smoothstep(0.0, 0.72, uTailLen);
    float spread = 0.138 + cycle * mix(0.22, 0.35 + 0.84 * aSeed.y, moving);
    float back = cycle * uTailLen * (0.65 + aSeed.y * 0.64);
    vec3 radial = side * cos(a) + vec3(0.0,sin(a),0.0);
    back += cycle * (aSeed.y - 0.38) * mix(0.28, 1.44, moving);
    worldP = uBallPos - uFlightDir * back + radial * spread;
    worldP.y += cycle * (0.42 - 0.31 * cycle);
    vel = radial * 1.72 - uFlightDir * (moving + uTailLen);
    vFade = uFlightW * (1.0 - smoothstep(0.40, 1.0, cycle)) * revealBall(worldP);
    vTemp = 0.99 - 0.68 * cycle;
  } else if (emitter > 1.5) {
    float cycle = fract(aSeed.z + uTime * (0.85 + aSeed.y));
    #ifdef CHARGE_TRAIL
    float alongTrack = aSeed.x * CHARGE_TRAIL;
    float phase = uChargeBurn.y;
    vec2 dir = uChargePath.zw;
    vec2 root = uChargePath.xy + dir*alongTrack + vec2(-dir.y,dir.x)*((aSeed.y-0.5)*0.60 - uChargeBend*alongTrack*alongTrack);
    worldP = vec3(root.x, 0.06 + cycle*(0.40 + 0.78*aSeed.y), root.y);
    worldP.xz += (uWind.xy * uWind.z * cycle - dir * (1.0-phase)) * cycle * 0.39;
    vel = vec3(uWind.x*cycle, 1.4, uWind.y*cycle);
    float alive = smoothstep(-0.01, 0.09, uChargeBurn.x-alongTrack) * uChargeBurn.w;
    vFade = alive * (1.0 - smoothstep(0.39, 0.99, cycle));
    #else
    float a = aSeed.x * TAU + cycle * 1.12;
    float r = 0.62 + 0.95 * aSeed.y + 0.32 * cycle;
    worldP = uLaunchPos + vec3(cos(a) * r, 0.10 + cycle * (0.58 + 1.18 * aSeed.y)*uScorch.w, sin(a) * r);
    worldP.xz += uWind.xy * uWind.z * cycle*cycle * 0.56;
    vel = vec3(-sin(a), 1.55 + aSeed.y, cos(a));
    vFade = uScorch.w * (1.0 - smoothstep(0.45, 1.0, cycle));
    #endif
    vTemp = 0.98 - 0.66 * cycle;
  } else if (emitter > 0.5) {
    if (uBurstAge > 0.001 && uBurstAge < 0.999) {
      float age = max(0.0, uBurstAge - aSeed.z * 0.14);
      float life = 0.44 + 0.56 * aSeed.y;
      if (age > 0.0 && age < life) {
        float th = aSeed.x * TAU;
        float ph = -0.35 + aSeed.y * 1.65;
        vec3 randDir = vec3(cos(th) * cos(ph), sin(ph) + 0.35, sin(th) * cos(ph));
        vec3 dir = normalize(mix(randDir, uDeflectDir + randDir * 0.55, 0.45));
        float spd = (4.2 + 9.2 * fract(aSeed.z * 7.3)) * (1.0 - 0.25 * uSteam);
        float drag = 1.0 / (1.0 + 1.8 * age);
        worldP = uBurstPos + dir * spd * age * drag + vec3(0.0, -4.6 * age * age, 0.0);
        vel = dir * spd * drag * drag + vec3(0.0, -9.2 * age, 0.0);
        if (worldP.y > 0.03) {
          float k = age / life;
          vFade = smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.55, 1.0, k));
          vTemp = clamp(0.95 - k * 0.78, 0.18, 0.96);
        }
      }
    }
  } else if (uVortexW > 0.05) {
    float cycle = fract(uTime * (0.65 + 0.50 * aSeed.y) + aSeed.z);
    float a = aSeed.x * TAU + cycle * 5.8 - uTime * 6.2;
    float r = mix(0.55, 2.02, pow(cycle, 1.12)) * (0.72 + 0.48 * aSeed.y);
    float y = 0.08 + cycle * 3.85 * mix(0.2, 1.0, uRise);
    worldP = mix(uLaunchPos + vec3(cos(a) * r, y, sin(a) * r), uOrigin, uFocus * cycle);
    vel = vec3(-sin(a) * 4.5, 3.4, cos(a) * 4.5);
    vFade = uVortexW * sin(cycle * PI);
    vTemp = clamp(0.92 - cycle * 0.62, 0.26, 0.95);
  } else if (uFlightW > 0.05) {
    float cycle = fract(uTime * (1.35 + 0.95 * aSeed.y) + aSeed.z);
    vec3 side = normalize(vec3(-uFlightDir.z, 0.0, uFlightDir.x) + 1e-4);
    float a = aSeed.x * TAU + uTime * 6.0;
    float back = cycle * max(1.4, uTailLen * 1.15);
    float rad = (0.20 + 0.78 * cycle) * (0.65 + 0.55 * aSeed.y);
    worldP = uBallPos - uFlightDir * back + side * (cos(a) * rad) + vec3(0.0, sin(a) * rad + cycle * 0.45 - 0.6 * cycle * cycle, 0.0);
    vel = -uFlightDir * 6.0 + vec3(0.0, 1.1 - 2.2 * cycle, 0.0);
    if (worldP.y > 0.03) {
      vFade = uFlightW * smoothstep(0.0, 0.12, cycle) * (1.0 - smoothstep(0.62, 1.0, cycle)) * (1.0 - 0.5 * uDeflectFade);
      vTemp = clamp(0.92 - cycle * 0.70 - uDeflectFade * 0.35, 0.18, 0.95);
    }
  }

  if (vFade < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 1.0;
    return;
  }
  vec4 eye = viewMatrix * vec4(worldP, 1.0);
  vec3 motion = mat3(viewMatrix) * vel;
  vec2 along = motion.xy + eye.xy * motion.z / max(0.4, -eye.z);
  float spd = length(along);
  vAxis = spd > 0.001 ? along * vec2(1.0, -1.0) / spd : vec2(0.0, 1.0);
  vStretch = 1.0 + min(2.8, spd * 0.32);
  gl_Position = projectionMatrix * eye;
  float sz = uPixels * projectionMatrix[1][1] * (0.008 + 0.015 * aSeed.y) / max(0.4, -eye.z);
  gl_PointSize = clamp(sz * vStretch, 1.8, 36.0);
}
`;

export const emberFragment = common + /* glsl */ `
varying float vFade, vTemp, vStretch;
varying vec2 vAxis;

void main() {
  vec2 q = gl_PointCoord - 0.5;
  vec2 perp = vec2(-vAxis.y, vAxis.x);
  vec2 d = vec2(dot(q, vAxis), dot(q, perp) * vStretch);
  float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float glow = 1.0 - smoothstep(0.10, 0.98, r);
  vec3 col = firePalette(vTemp);
  if (uSteam > 0.5) col = mix(col, vec3(1.4, 1.55, 1.7), 0.38);
  gl_FragColor = vec4(mix(vec3(1.0,0.065,0.004), col * 1.25, glow), glow * vFade);
}
`;
