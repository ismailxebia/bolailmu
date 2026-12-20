// The heat lives in the same rest coordinates used to paint the shirt.
// Bright broken seams continue through the roots of the external flames.
export const kitHeat = /* glsl */ `
uniform sampler2D uChargeNoise;
uniform float uKitHeat, uKitTime;
vec3 chargeGlow(vec3 p, float rim, float attacker) {
  float side = abs(p.x);
  float sleeve = smoothstep(0.09, 0.23, side) * (1.0 - smoothstep(0.34, 0.38, side));
  float shirt = smoothstep(0.94, 1.12, p.y) * (1.0 - smoothstep(1.46, 1.53, p.y));
  float collar = smoothstep(1.28, 1.46, p.y) * smoothstep(0.05, 0.18, side)
    * (1.0 - smoothstep(0.20, 0.33, side));
  float cloth = shirt * (0.12 + max(sleeve, collar)) + attacker * (1.0 - smoothstep(0.08, 0.22, p.y));
  vec2 q = vec2(p.x + p.z*0.85, p.y + p.z*0.32);
  vec3 n = texture2D(uChargeNoise, q*1.87 - vec2(0.0,uKitTime*0.88)).rgb;
  float heat = smoothstep(0.38, 0.78, n.x + 0.48*rim + 0.3*(n.z-0.5));
  return uKitHeat * cloth * (vec3(0.56,0.056,0.001) + vec3(2.25,0.68,0.055)*heat*heat);
}
`;

// These strips have separate roots on the moving skeleton. Heat streams
// back along the sprint and curls upward once it reaches the other shirt.
export const chargeVertex = /* glsl */ `
uniform vec3 uLeft, uRight, uHips, uElbowL, uElbowR, uFootL, uFootR, uFlightDir;
uniform float uTime, uDrive, uBurn;
varying vec2 vUv;
varying float vSeed;
void main() {
  float id = float(gl_InstanceID);
  float seed = fract(0.21 + id * 0.618034);
  float side = mod(id, 2.0);
  float level = fract(id * 0.371 + 0.03);
  vec3 shoulder = mix(uLeft, uRight, side);
  vec3 across = normalize(uRight - uLeft);
  vec3 normal = normalize(cross(across, uHips - shoulder));
  vec3 anchor = mix(shoulder, uHips, level * 0.88);
  anchor += across * (side - 0.5) * (0.09 + level * 0.16);
  anchor += normal * sin(2.4*id) * 0.11;
  bool boot = uBurn < 0.5 && mod(id, 8.0) >= 6.0;
  if (boot) {
    anchor = mix(uFootL, uFootR, side);
    anchor.y += 0.02 + 0.12 * level;
  } else if (mod(id, 6.0) < 2.0) {
    anchor = mix(shoulder, mix(uElbowL, uElbowR, side), 0.12 + 0.7*seed);
    anchor += across * (side - 0.5) * 0.11;
  }
  float h = uv.y;
  float wave = sin(id*1.6 + uTime*16.0 + h*3.3);
  float size = (0.26 + seed*0.21 + 0.04*wave) * mix(1.0, 0.61, uBurn);
  float drive = uDrive * (1.0-uBurn);
  float streak = drive * (0.35 + 0.74*seed + 0.14*wave);
  vec3 axis = vec3(0.0, size * (1.0 - drive * (0.41 + 0.5*level)), 0.0)
    - uFlightDir * (0.06 + streak) * (1.0-uBurn);
  vec3 eye = normalize(cameraPosition - anchor);
  vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
  vec3 width = cross(axis, eye);
  width = length(width) > 0.05 ? normalize(width) : right;
  vec3 p = anchor + axis*(h-0.105) + width * ((uv.x - 0.5)*size*0.78 + 0.037*wave*h);
  p.y += h*h * (0.07 + 0.06*wave);
  vUv = uv;
  vSeed = seed;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

// Cluster seeds are in metres from the starting boot, never normalised
// along the growing segment. The oldest tufts run out of fuel first.
export const trackVertex = /* glsl */ `
uniform vec4 uChargePath, uChargeBurn, uWind, uTrailRect;
uniform float uTime, uSpacing, uChargeBend;
uniform sampler2D uTrail;
varying vec2 vUv;
varying float vSeed, vFuel;
void main() {
  float id = float(gl_InstanceID);
  float seed = fract(id * 0.618034 + 0.11);
  float salt = fract(sin(id*13.61 + 2.15)*384.72);
  float along = (id + salt) * uSpacing;
  vec2 dir = uChargePath.zw;
  vec2 side = vec2(-dir.y, dir.x);
  vec2 root = uChargePath.xy + dir*along + side * ((seed-0.5)*0.63 + 0.048*sin(along*8.7) - uChargeBend*along*along);
  float wet = textureLod(uTrail, (root-uTrailRect.xy)*uTrailRect.zw, 0.).a;
  float phase = uChargeBurn.y;
  float fuel = 0.39 * along / max(uChargeBurn.x, 0.1) + 0.61 * salt;
  float age = smoothstep(0.06 + 0.64*fuel, 0.35 + 0.65*fuel, phase);
  float flicker = sin(id + uTime*(12.0+seed*8.0));
  float alive = (1.0 - age) * (1.0 - wet*0.96) * smoothstep(-0.05, 0.12, uChargeBurn.x-along);
  float tuft = 0.5 + 0.24*sin(8.8*along + phase*4.0) + 0.26*sin(17.0*along - 3.0*phase);
  float size = (0.14 + 0.26*tuft + 0.23*salt + 0.07*flicker) * alive;
  float h = uv.y;
  vec2 right = normalize(vec2(viewMatrix[0].x, viewMatrix[2].x) + 0.0001);
  vec2 p = root + right * ((uv.x-0.5)*(0.105 + size*0.49) + 0.05*h*flicker);
  vec2 flutter = uWind.xy * uWind.z * 0.32 + side * 0.19 * sin(id+h*6.0+uTime*7.1);
  float gust = (1.0 - smoothstep(0.0, 0.16, phase)) * (0.34 + 0.54*salt);
  p += size * h * (h*flutter - dir*(0.03 + gust + 0.25*flicker));
  vSeed = seed;
  vFuel = alive;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.008 + h*size, p.y, 1.0);
}
`;
