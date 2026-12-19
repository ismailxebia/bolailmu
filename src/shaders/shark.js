// Local water volumes. One shared tileable fBm and the existing sky and sun
// drive every surface. No screen copy, reflection camera or full-screen pass.
const common = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime, uLength, uRise, uBurst, uFade, uPressure;
varying vec3 vLocal, vWorld;
varying vec2 vUv;
const float TAU = 6.2831853;
float tail(float d) {
  return sin(2.48 * d - uTime * 9.8) * smoothstep(1.04, 3.82, d) * 0.54;
}
`;

const project = /* glsl */ `
  vUv = uv;
  vLocal = p;
  vec4 world = modelMatrix * vec4(p, 1.);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const water = common + /* glsl */ `
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
uniform float uNight;
#ifdef DORSAL
varying vec3 vNormalW;
#endif

vec3 liquid(vec2 flow, vec3 deep, float white, float froth) {
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  #ifdef DORSAL
    N = normalize(mix(N, normalize(vNormalW) * sign(dot(vNormalW, V)), 0.78 * (1. - uBurst)));
  #endif
  vec3 a = texture2D(uNoise, flow).rgb;
  vec3 b = texture2D(uNoise, flow * vec2(2.35, 1.87) + 0.21 * a.bg + uTime * vec2(0.29, -0.13)).rgb;
  vec3 c = texture2D(uNoise, flow * vec2(4.5, 3.8) + 0.14 * b.br - vec2(0.26, 0.06) * uTime).rgb;
  // Two sliding ripple fields tilt the reflection, independently of mesh LOD.
  vec3 ripple = a.brg * 0.51 + b.rgb * 0.31 + c.gbr * 0.18 - 0.5;
  N = normalize(N + ripple * 0.89);
  vec3 R = reflect(-V, N);
  float fresnel = pow(1. - clamp(abs(dot(N,V)), 0., 1.), 3.);
  vec3 sky = mix(uHorizon, uZenith, smoothstep(-0.06, 0.59, R.y));
  sky *= mix(vec3(0.04,0.23,0.31), vec3(0.85,1.,1.), smoothstep(-0.24, 0.1, R.y));
  float sun = max(dot(uSunDir, R), 0.);
  float light = smoothstep(-0.14, 0.18, ripple.x + 0.42 * ripple.y + 0.045 * N.y);
  vec3 col = mix(deep, vec3(0.003, 0.38, 0.73), light * light);
  col += sky * (0.026 + 0.24 * fresnel);
  col += vec3(0.018, 0.33, 0.64) * (fresnel + white * 0.22);
  col += uSunColor * (pow(sun, 26.) * 0.42 + pow(sun, 180.) * 4.0);
  // Moving caustic filaments and bubbles along broken wave crests.
  float d = abs(0.6 * b.g + 0.4 * a.r - 0.5);
  float caustic = 1. - smoothstep(0.002, 0.012 + fwidth(d) * 0.4, d);
  col += vec3(0.15, 0.75, 1.1) * caustic * (0.07 + 0.43 * c.b);
  float foam = smoothstep(0.655, 0.84, froth * 0.50 + 0.43 * c.r + 0.24 * b.b);
  float sparkle = smoothstep(0.805, 0.936, c.b + 0.31 * ripple.g);
  col = mix(col, vec3(0.54, 1.24, 1.44) * (0.67 + c.g), foam);
  return (col + vec3(1.4, 1.8, 2.) * sparkle) * (1. - 0.33 * uNight);
}
`;

// The origin is the ball. Keep the radius decreasing throughout the
// turn, including when a fin sweeps behind the player's support leg.
const spiral = /* glsl */ `
uniform float uCharge;
float spiralRadius(float t) {
  return (1.36 - 1.04 * clamp(t, 0., 1.)) * (1. - smoothstep(0.83, 1., t));
}
`;

// Each wake and its droplets sample the path slightly behind their fin.
const current = spiral + /* glsl */ `
vec2 school(float id, float t, out vec2 radial, out vec2 tangent) {
  float a = 0.78 + id * 2.95 + 6.2831853 * t * (0.86 + 0.34 * t);
  radial = vec2(cos(a), sin(a));
  float inward = 0.12 + 0.17 * t + 0.69 * smoothstep(0.82, 0.98, t);
  tangent = normalize(mix(vec2(-radial.y, radial.x), -radial, inward));
  return radial * spiralRadius(t);
}
`;
export const orbitVertex = common + current + /* glsl */ `
varying vec3 vNormalW;
void main() {
  vec2 radial, forward;
  vec2 pos = school(float(gl_InstanceID), uCharge, radial, forward);
  vec2 across = vec2(-forward.y, forward.x);
  float breach = smoothstep(0., 0.12, uCharge) * (1. - smoothstep(0.89, 1., uCharge));
  // Dip below the ball's sightline when crossing in front of it.
  vec3 viewOffset = mat3(modelViewMatrix) * vec3(pos.x, 0., pos.y);
  float passing = smoothstep(0.12, 0.51, viewOffset.z) * (1. - smoothstep(0.15, 0.52, abs(viewOffset.x)));
  breach *= 1. - 0.59 * passing;
  float swell = texture2D(uNoise, vec2(uv.x * 0.46, uv.y * 0.61 - uTime)).r - 0.5;
  // Broaden the foot in the water, lean the tip into the turn, then sink.
  vec2 local = vec2(position.x + 0.89, position.z) * vec2(0.386, 0.56);
  local.x *= (0.46 + 0.54 * breach) * (1. - 0.48 * smoothstep(0.89, 1., uCharge));
  local.y += uv.y * (0.079 + 0.053 * swell);
  float scale = 1. - 0.46 * smoothstep(0.38, 1., uCharge);
  local *= scale;
  vec3 p;
  p.xz = pos + local.x * forward + local.y * across;
  p.y = (0.09 + position.y * scale * (0.38 + 0.03 * swell)) * breach - 0.025 * (1. - breach);
  vec2 n = forward * normal.x + across * normal.z * 0.67;
  vNormalW = mat3(modelMatrix) * vec3(n.x, normal.y, n.y);
` + project;
export const orbitFragment = water + /* glsl */ `
void main() {
  float edge = 1. - smoothstep(0.005, 0.115, min(vUv.x, 1. - vUv.x));
  float foam = 1. - smoothstep(0.085, 0.22, vLocal.y);
  vec2 flow = vec2(0.47 * vUv.x + uTime * 0.56, vLocal.y * 1.14 - uTime * 0.51);
  vec3 waterColor = liquid(flow, vec3(0.002, 0.015, 0.115), edge, foam * 0.85 + edge * 0.6);
  waterColor *= 0.58 + 0.48 * foam;
  waterColor += vec3(0.14, 0.84, 1.5) * edge + vec3(0.005, 0.13, 0.26) * foam;
  if (vLocal.y < 0.04) discard;
  gl_FragColor = vec4(waterColor, 0.94);
}
`;

// Curl a sheet of water away from each fin. The youngest part is at the
// bow, while the scalloped outer lip travels on after the fins disappear.
export const wakeVertex = common + current + /* glsl */ `
uniform float uLaunch;
varying float vWave, vPower;
void main() {
  float k = uv.x;
  float w = uv.y * 2. - 1.;
  vec2 radial, forward;
  float t = uCharge - 0.37 * k + 0.036;
  vec2 pos = school(float(gl_InstanceID), t, radial, forward);
  vec3 n = texture2D(uNoise, vec2(k * 1.36 - uTime * 0.76, 0.37 * w + uTime * 0.36)).rgb;
  vPower = smoothstep(0., 0.1, t) * (1. - smoothstep(0.92, 1.055, t))
    * smoothstep(0., 0.085, k) * (1. - smoothstep(0.43, 1., k));
  vWave = exp(-pow(abs(w - 0.34 - n.g * 0.24) * 3.6, 2.));
  float scale = 1. - 0.49 * smoothstep(0.28, 1., t);
  float width = (0.068 + 0.53 * sqrt(k)) * (0.72 + 0.47 * n.r) * scale;
  float lip = vWave * vPower * scale;
  vec3 p;
  p.xz = pos + radial * (width * w + (0.035 + 0.088 * n.g) * lip + k * 0.08);
  p.y = 0.065 + vPower * (0.048 + 0.082 * n.b) + lip * (0.063 + 0.265 * n.r);

  // As the fins meet, pull the two sheets tight around the ball. At
  // contact their leading edges split and stream back along the grass.
  float charge = uLaunch >= 0. ? 1.1 : uCharge;
  float coil = smoothstep(0.9, 1.06, charge);
  if (coil > 0.) {
    float flight = max(0., uLaunch);
    float id = float(gl_InstanceID);
    float a = id * 3.14159 + 8.23 + (charge - 1.) * 12. + flight * 2.1 - 4.1 * k;
    vec2 outward = vec2(cos(a), sin(a));
    float r = 0.178 + 0.29 * k * k + 0.097 * w + 0.056 * (n.g - 0.5);
    vec3 curl = vec3(outward.x * r, 0.072, outward.y * r);
    float farSide = smoothstep(-0.58, 0.48, -(mat3(modelViewMatrix) * vec3(outward.x, 0., outward.y)).z);
    curl.y += (0.18 + 0.23 * n.b + 0.075 * w) * (1. - k) * farSide;
    curl.y += 0.035 * w;
    float flare = flight * (0.3 + 0.7 * k);
    curl.x -= flare * 1.12;
    curl.z += (2. * id - 1.) * (0.72 + 0.33 * w) * flare;
    curl.y += flare * (0.18 + 0.46 * n.g + w * 0.14);
    // Let the thrown water fall back around the emerging fin.
    curl.y = mix(curl.y, 0.064 + 0.14 * n.g, smoothstep(0.29, 0.93, flight));
    p = mix(p, curl, coil);
    vWave = mix(vWave, 0.3 + 0.7 * vWave, coil);
    float strength = smoothstep(0., 0.12, k) * (1. - smoothstep(0.54, 1., k));
    strength *= 1. - 0.55 * smoothstep(0.26, 0.62, flight) * (1. - farSide);
    vPower = mix(vPower, strength, coil) * (1. - smoothstep(0.38, 1., flight));
  }
` + project;
export const wakeFragment = water + /* glsl */ `
varying float vWave, vPower;
void main() {
  vec2 flow = vUv * vec2(1.32, 0.47) - uTime * vec2(0.9, 0.33);
  vec3 n = texture2D(uNoise, flow * vec2(2.3, 1.87)).rgb;
  float lip = 1. - smoothstep(0.42, 0.93, abs(vUv.y - 0.5) * 2. + (n.b - 0.5) * 0.57);
  float power = vPower * lip;
  if (power < 0.012) discard;
  float froth = smoothstep(0.31, 0.88, vWave * 0.72 + n.g * 0.59);
  vec3 c = liquid(flow, vec3(0.001, 0.09, 0.41), vWave, froth);
  c += vec3(0.034, 0.44, 0.91) * (0.09 + vWave * (0.19 + n.r));
  gl_FragColor = vec4(c, power * 0.94);
}
`;

// A low water surface on the grass, with a V-shaped pressure wave and ripples
// that continue expanding after the fin has broken apart.
export const surfaceVertex = common + spiral + /* glsl */ `
uniform float uSheetLength;
uniform vec2 uPivot;
varying float vCrest;
void main() {
  float splash = smoothstep(0., 0.77, uBurst);
  float front = 0.85 + 1.85 * splash;
  float x = mix(front, -max(1., uSheetLength) - splash, uv.x);
  float z = (uv.y - 0.5) * (4.4 + 1.5 * splash);
  float surge = smoothstep(0., 0.16, uCharge) * spiralRadius(uCharge) / 1.36;
  x = mix(x, uPivot.x + (0.5 - uv.x) * 3.55, surge);
  float d = max(0., -x);
  float side = abs(z - tail(d) * 0.5);
  float noise = texture2D(uNoise, vec2(x * 0.29 + uTime, z * 0.83)).b - 0.5;
  float v = side - (0.22 + d * 0.31 + noise * 0.2);
  float ridge = exp(-v * v * 16.) * smoothstep(0.16, 1.1, d) * (1. - smoothstep(2.3, 5.5, d));
  float collar = smoothstep(0., 0.15, uRise) * (1. - smoothstep(0.45, 1., uRise))
    * smoothstep(0.1, 0.3, d) * (1. - smoothstep(uLength, uLength + 0.3, d));
  float lip = side - 0.17 - noise * 0.29;
  ridge += collar * exp(-lip * lip * 42.) * (0.43 + noise * 0.64);
  float r = length(vec2(x, z));
  float waves = sin(18. * r - 23. * uBurst + noise * 1.8) * 0.5 + 0.5;
  vCrest = ridge * (1. - splash) + splash * waves * 0.38;
  float h = 0.112 + noise * 0.071 + vCrest * 0.163 + 0.025 * sin(d * 9.0 - uTime * 11.0);
  h *= 0.135 + 0.865 * smoothstep(0.09, 0.67, r);
  if (uCharge > 0.) {
    float roll = sin(r * 18. + uCharge * 20. + noise * 2.) * 0.5 + 0.5;
    vCrest = roll * surge;
    float pulse = smoothstep(0.8, 0.995, uCharge) * (1. - smoothstep(1., 1.1, uCharge));
    h += (0.064 * vCrest + 0.165 * pulse * exp(-9. * r * r)) * smoothstep(0.09, 0.26, r);
  }
  vec3 p = vec3(x, max(0.015, h) * uFade, z);
` + project;

export const surfaceFragment = water + spiral + /* glsl */ `
uniform float uSheetLength;
uniform int uPhase;
uniform vec2 uPivot;
varying float vCrest;
void main() {
  float d = -vLocal.x;
  float z = vLocal.z;
  vec2 flow = vec2(-d * 0.38 + uTime * 0.86, z * 0.88);
  vec2 n = texture2D(uNoise, flow * 0.65).rg;
  float side = abs(z - tail(d) * 0.48);
  float len = uSheetLength;
  float border = side - min(1.72, 0.39 + d * 0.37) + (n.r - 0.5) * 0.67;
  float cap = max(-d - 0.45 + side * 0.55, d - len + 0.22);
  float mask = 1. - smoothstep(-0.25, 0.13, max(border, cap));
  float r = length(vLocal.xz);
  float radial = r - (0.35 + 2.15 * sqrt(uBurst)) + (n.g - 0.5) * 0.34;
  float ring = (1. - smoothstep(0.005, 0.077, abs(radial))) * smoothstep(0., 0.18, uBurst);
  float pool = 1. - smoothstep(-0.55, 0.03, radial);
  mask = max(mask, pool + ring);
  mask *= 1. - smoothstep(len * 0.67, len + 0.08, d) * (1. - pool);
  float charge = 0.;
  if (uPhase == 0) {
    float rise = smoothstep(0., 0.16, uCharge);
    float dive = smoothstep(0.76, 1.09, uCharge);
    float spread = rise * spiralRadius(uCharge) / 1.36;
    vec2 q = vLocal.xz - uPivot * spread;
    float radius = length(q);
    float phase = atan(q.y, q.x + 0.0001) * 2. + radius * 13. - uTime * 8.;
    float roll = smoothstep(0.67, 1.08, sin(phase) + (n.g - 0.5) * 1.85);
    float rim = radius - mix(0.49, 1.52, spread) + (n.r - 0.5) * 0.42;
    float current = (1. - smoothstep(-0.41, 0.07, rim)) * (0.57 + 0.38 * roll);
    charge = (0.66 * roll + 0.05 + 0.16 * dive) * smoothstep(0.095, 0.23, r) * current;
    charge += smoothstep(0.87, 1., uCharge) * (1. - smoothstep(1., 1.1, uCharge))
      * (1. - smoothstep(0., 0.32, abs(r - 0.27))) * 1.65;
    flow = q * 0.83 + vec2(q.y, -q.x) * (0.26 + 0.14 * sin(phase)) + uTime * 0.39;
    mask = max(mask, current + 0.24 * charge);
  }
  if (mask < 0.012) discard;
  float foam = max(vCrest * 0.6, ring) + 0.46 * smoothstep(-0.34, 0.07, border) * (1. - pool);
  vec3 c = liquid(flow, vec3(0.002, 0.047, 0.105), vCrest, foam);
  if (uPhase == 0) {
    c = mix(c * vec3(0.13, 0.42, 0.82), c, smoothstep(0.24, 0.54, charge));
    c += charge * vec3(0.08, 0.94, 1.81);
  }
  gl_FragColor = vec4(c, min(1., mask) * uFade * (0.75 + 0.23 * vCrest));
}
`;

export const finVertex = common + /* glsl */ `
attribute float part;
varying float vPart;
varying vec3 vNormalW;
void main() {
  vPart = part;
  vNormalW = mat3(modelMatrix) * normal;
  vec3 p = position;
  float d = -p.x;
  float s = smoothstep(0.05, 1.3, p.y);
  vec2 wav = texture2D(uNoise, vec2(d, p.y) * 0.47 - vec2(uTime * 0.48, uTime * 0.29)).rg - 0.5;
  p.z += tail(d) + s * (0.074 * sin(5. * p.y - uTime * 6.) + wav.r * 0.19);
  p.x += wav.g * (0.018 + 0.13 * s);
  p.y += 0.036 * wav.r + sin(d * 4.1 - uTime * 6.4) * 0.032 * s;
  float emerged = 1.;
  if (part < 0.5) {
    // Unfold the complete silhouette from the notch at the back of the ball.
    // Raise the tip through the water before the base reaches full width.
    p.x = mix(-0.13, p.x, uRise);
    p.z *= mix(0.24, 1., uRise);
    p.y *= uRise * (1.5 - 0.5 * uRise);
    p.y += 0.06 * (1. - uRise) - 0.14 * (1. - smoothstep(0., 0.085, uRise));
  } else {
    // Submerge the trailing back and tail until there is room for them.
    emerged = smoothstep(0., 0.65, uLength - d);
    p.y *= uRise;
  }
  // As the gloves resist, the crest bunches up over the nose.
  float load = uPressure * (0.85 + 0.15 * sin(uTime * 38.));
  p.x *= 1. - 0.14 * load;
  p.y *= 1. + 0.13 * load;
  p.z *= 1. + 0.32 * load;
  // The impact runs from nose to tail. Water folds forward, then tears off.
  float breakAt = smoothstep(d * 0.042, 0.36 + d * 0.042, uBurst);
  p.x += breakAt * (0.5 * d + p.y * 0.52 + wav.g * 0.65);
  p.z += breakAt * wav.r * 1.8;
  p.y = emerged * (p.y * (1. - breakAt) + sin(breakAt * 3.14159) * (0.38 + wav.g * 0.6));
` + project;
export const finFragment = water + /* glsl */ `
varying float vPart;
void main() {
  float d = -vLocal.x;
  if (vLocal.y < 0.035) discard;
  vec2 flow = vec2(-d * 0.41 + uTime * 0.52, vLocal.y * 0.62 - uTime * 0.23);
  vec3 n = texture2D(uNoise, flow * 2.9).rgb;
  float edge = 1. - smoothstep(0., 0.095, min(vUv.x, 1. - vUv.x));
  float waterline = 1. - smoothstep(0.09, 0.29, vLocal.y + 0.085 * (n.b - 0.5));
  float tear = smoothstep(0.015, 0.40, uBurst);
  float dissolve = n.r + 0.26 * n.b - tear * 1.13;
  if (dissolve < 0.) discard;
  float foam = 0.69 * waterline + edge * 0.72 + 0.78 * tear;
  vec3 c = liquid(flow, vec3(0.002, 0.024, 0.115), edge, foam);
  // A translucent, deep blue core makes the fin readable through the foam.
  float core = (1. - edge) * (1. - waterline);
  c *= mix(1., 0.62, core);
  c += vec3(0.18, 0.93, 1.24) * edge * (0.35 + n.b);
  // Caustic bands run into the stationary leading edge.
  float surge = smoothstep(0.52, 1., sin(d * 9. + uTime * 24. + n.g * 3. - vLocal.y * 5.));
  c += vec3(0.13, 0.88, 1.6) * uPressure * (surge + edge);
  float opacity = smoothstep(0., 0.14, dissolve) * smoothstep(0.035, 0.114, vLocal.y);
  gl_FragColor = vec4(c, opacity * (0.8 + 0.16 * edge) * (vPart == 1. ? 0.72 : 1.));
}
`;

// Two upturned, perforated whitewater sheets pushed away from the fin.
export const bowVertex = common + /* glsl */ `
void main() {
  float k = uv.x;
  float t = uv.y;
  float side = position.z;
  float d = 0.025 + k * 4.9;
  vec3 n = texture2D(uNoise, vec2(d * 0.48 - uTime * 0.84, side * 0.26 + 0.09 * t)).rgb;
  float h = smoothstep(0., 0.81, d) * (1. - smoothstep(1.15, 4.9, d));
  float crest = t * (0.08 + 0.56 * h) * (0.36 + 1.05 * n.b);
  vec3 p = vec3(-d - t * t * 0.65 * h, 0.026 + crest, 0.);
  p.z = side * (0.13 + d * 0.30 + (0.28 + 0.51 * n.g) * t * t * h);
  p.z += (n.r - 0.5) * 0.23 + tail(d) * 0.41;
  p.z *= mix(0.46, 1., uRise);
  p.y += t * h * 0.082 * sin(43. * d - uTime * 21.);
  p.y *= smoothstep(0.22, 1., uRise) * (1. - smoothstep(0., 0.47, uBurst));
` + project;

export const bowFragment = water + /* glsl */ `
void main() {
  float d = -vLocal.x;
  if (d > uLength || vLocal.y < 0.055) discard;
  vec2 flow = vec2(-d * 0.64 + uTime * 1.13, vLocal.y * 1.37 - uTime * 0.56);
  vec3 n = texture2D(uNoise, flow * 1.76 + vLocal.z * 0.14).rgb;
  float thickness = n.g * 0.74 + n.b * 0.27 - vUv.y * vUv.y * 0.59;
  if (thickness < 0.035) discard;
  float power = smoothstep(0., 0.21, thickness) * smoothstep(0., 0.7, uLength - d);
  vec3 c = liquid(flow, vec3(0.002,0.093,0.37), 0.68, 0.02 + 0.99 * vUv.y);
  gl_FragColor = vec4(c, power * (0.74 + 0.18 * vUv.y) * smoothstep(0.03, 0.3, d));
}
`;

// The impact crown travels outwards. Crests follow ballistic arcs, leaving
// holes as the sheet thins. The splash lives at the collision point.
export const crownVertex = common + /* glsl */ `
void main() {
  float a = TAU * uv.x;
  float v = uv.y;
  vec2 dir = vec2(cos(a), sin(a));
  vec3 n = texture2D(uNoise, dir * 0.64 + vec2(v * 0.11, uBurst * 0.12)).rgb;
  float jets = pow(0.5 + 0.5 * sin(11. * a + 4.0 * n.g), 3.);
  float height = 0.46 + 1.04 * n.b + 1.04 * jets + 0.29 * dir.x;
  float arc = max(0., 4. * uBurst * (1. - 1.15 * uBurst));
  float radius = (0.18 + uBurst * (1.92 + n.b * 0.63)) * (0.82 + 0.43 * v * v);
  radius += (n.r - 0.45) * 0.35 * v;
  vec3 p = vec3(dir.x * radius, 0.036 + v * arc * height, dir.y * radius);
  p.x -= 0.55 * uBurst;
` + project;
export const crownFragment = water + /* glsl */ `
void main() {
  vec2 flow = vec2(vLocal.x + vLocal.z, vLocal.y - uBurst * 2.6);
  vec3 n = texture2D(uNoise, flow * vec2(0.87, 0.5) + vLocal.xz * 0.58).rgb;
  float lacy = 0.65 * n.g + 0.35 * n.r - 0.49 * vUv.y * vUv.y - 0.43 * uBurst;
  if (lacy < 0.03) discard;
  vec3 c = liquid(flow * 0.45, vec3(0., 0.057, 0.34), 0.6, 0.02 + 0.97 * vUv.y + uBurst * 0.08);
  gl_FragColor = vec4(c, smoothstep(0.03, 0.24, lacy) * (0.53 + 0.4 * vUv.y) * uFade);
}
`;

// A single buffer of deterministic seeds drives the coil at the boot, the
// split spray and finally the jets erupting from the collapsing fin.
export const sprayVertex = current + /* glsl */ `
uniform float uTime, uPixels, uBurst, uLength, uRise, uLaunch, uPressure;
uniform int uPhase;
varying float vA, vSeed;
varying vec2 vAxis;
void main() {
  float life = fract(position.x + uTime * (1.25 + position.y));
  float a = position.y * 6.2831853;
  float size = 0.017 + position.z * position.z * 0.082;
  float alpha = 1.;
  vec3 p;
  vec3 velocity;
  if (uPhase == 0) {
    float dive = 1. - spiralRadius(uCharge) / 1.36;
    float t = uCharge - life * 0.23;
    vec2 radial, forward;
    vec2 center = school(step(0.5, position.y), t, radial, forward);
    vec2 launch = radial * (0.24 + position.z * 0.46) + 0.19 * forward;
    float height = 0.14 + 0.48 * fract(position.z * 13.64);
    p.xz = center + (life * launch + 0.075 * radial * cos(a * 9.)) * (1. - dive);
    p.y = 0.1 + 4. * life * (1. - life) * height;
    velocity = vec3(launch.x, height * 3. * (1. - 2. * life), launch.y);
    alpha = smoothstep(0., 0.1, t);
    size *= 0.74;
    // Near contact the spray is pulled into a tight spiral around the ball.
    if (position.x < 0.21 || uCharge == 0.) {
      float r = (0.54 - 0.34 * dive) * (1. - life) + 0.16;
      a += uTime * (6. + 2. * life);
      p.xz = vec2(cos(a), sin(a)) * r;
      p.y *= 0.55 + dive * 0.54;
      velocity = vec3(-p.z, 0.2, p.x);
      alpha = smoothstep(0., 0.32, uTime);
    }
    alpha *= 1. - smoothstep(1.02, 1.1, uCharge);
  } else if (uPhase == 1) {
    float signZ = position.y > 0.5 ? 1. : -1.;
    float d = 0.08 + life * (3.2 + position.z * 2.9);
    float r = 0.14 + life * (0.5 + 2.0 * fract(9. * position.y));
    float lift = 0.21 + pow(fract(position.y * 5.2), 2.) * 1.16;
    p = vec3(-d, 0.045 + lift * 4.0 * life * (1. - life) * uRise, signZ * r);
    velocity = vec3(-3., lift * 4.0 * (1. - 2. * life), signZ * 1.7);
    alpha = smoothstep(0., 0.52, uLength - d) * uRise;
    size *= 0.78;
    if (uPressure > 0. && position.x > 0.56) {
      // Redirect the extra spray up and back off the keeper's palms.
      float jet = 0.33 + position.z * 0.95;
      p.xz = vec2(-0.06 - life * jet, signZ * life * 1.24);
      p.y = 0.12 + life * (1. - life) * (2.2 + 3.1 * fract(position.y * 9.));
      velocity = vec3(-jet, 3.6 * (1. - 2. * life), signZ * 1.24);
      alpha = 0.85 * smoothstep(0., 0.24, uPressure);
      size *= 0.76;
    }
    if (uLaunch >= 0.) {
      // Water thrown from the boot, before the dorsal surfaces.
      float t = clamp((uLaunch - position.x * 0.32) * 1.45, 0., 1.);
      p.x = -t * (0.09 + fract(position.z * 19.7) * 0.95);
      p.z = signZ * (0.1 + t * (0.13 + position.z * 0.65));
      p.y = 0.06 + 4. * t * (1. - t) * (0.08 + 0.49 * fract(position.y * 6.51));
      alpha = 0.84 * (1. - smoothstep(0.55, 1., uLaunch));
      size *= 0.67;
      life = t;
    }
  } else {
    float t = clamp((uBurst - 0.18 * position.x) * (1.08 + 0.33 * position.y), 0., 1.);
    float r = t * (1.1 + 2.75 * position.x);
    float height = 0.57 + 2.12 * fract(13.7 * position.z);
    p = vec3(r * cos(a) - 1.15 * position.x * (1. - t), height * 4.0 * t * (1. - t), r * sin(a));
    velocity = vec3(cos(a), height * 1.6 * (1. - 2. * t), sin(a));
    size *= 1.45;
    life = t;
  }
  vA = alpha * smoothstep(0., 0.08, life) * (1. - smoothstep(0.67, 1., life));
  vSeed = position.z;
  vAxis = normalize((modelViewMatrix * vec4(velocity, 0.)).xy + vec2(0.0001));
  vec4 eye = modelViewMatrix * vec4(p, 1.);
  gl_PointSize = clamp(size * uPixels * projectionMatrix[1][1] / max(0.1, -eye.z), 1.0, 48.0);
  gl_Position = projectionMatrix * eye;
}
`;
export const sprayFragment = /* glsl */ `
varying float vA, vSeed;
varying vec2 vAxis;
void main() {
  vec2 q = vec2(1., -1.) * (gl_PointCoord * 2. - 1.);
  vec2 uv = vec2(dot(q, vAxis), dot(q, vec2(-vAxis.y, vAxis.x)));
  uv.y *= mix(1.35, 2.9, vSeed) - 0.46 * uv.x;
  float r = length(uv);
  float glint = 1. - smoothstep(0.1, 0.54, length(uv - vec2(0.32)));
  vec3 c = mix(vec3(0.004, 0.21, 0.69), vec3(0.97, 1.67, 2.03), fract(vSeed * 7.));
  c += 1.7 * glint + 0.45 * smoothstep(0.3, 0.86, r);
  gl_FragColor = vec4(c, vA * (1. - smoothstep(0.62, 1., r)));
}
`;

// Camera-facing ink strokes at the point of resistance. Depth testing and
// the open centre preserve the silhouette of the ball and both gloves.
export const impactVertex = /* glsl */ `
varying vec2 vStroke;
void main() {
  vStroke = position.xy * 2.;
  vec4 eye = modelViewMatrix * vec4(0., 0., 0., 1.);
  eye.xy += vStroke * 1.28;
  eye.z += 0.16;
  gl_Position = projectionMatrix * eye;
}
`;
export const impactFragment = /* glsl */ `
varying vec2 vStroke;
uniform float uPressure, uRelease;
void main() {
  vec2 q = vStroke;
  float r = length(q);
  if (r < 0.084 || r > 1.) discard;
  float a = atan(q.y, q.x);
  float load = uPressure;
  float burst = uRelease;
  float pulse = sin(14. * load);
  float angle = a + 0.09 * load + 0.16 * burst;
  // Tapered, staggered rays, half cool white and half deep blue.
  float sector = angle * (37. / 6.2831853);
  float seed = fract(sin(mod(floor(sector), 37.) * 37.7) * 179.13);
  float lengthRay = 0.21 + seed * seed * (0.43 + 0.21 * load) + 0.31 * burst;
  float start = 0.11 + 0.09 * seed + 0.24 * burst;
  float t = (r - start) / max(0.01, lengthRay - start);
  float width = (0.05 + 0.19 * seed) * (1. - t);
  float edge = abs(fract(sector + 0.06 * sin(18. * r + a * 4.)) - 0.5);
  float aa = max(fwidth(edge), 0.012);
  float rays = (1. - smoothstep(width - aa, width + aa, edge))
    * smoothstep(0., 0.21, t) * (1. - smoothstep(0.67, 1., t));
  // A broken crest spirals inward, then tears outward on release.
  float radius = 0.12 + (1. - load) * 0.11 + 0.6 * burst + 0.012 * pulse;
  float arc = sin(3. * a - 9. * (load + burst)) + 0.42 * cos(7. * a + 12. * load);
  float d = abs(r - radius - 0.012 * arc - 0.004 * sin(19. * a + 21. * load));
  float ring = (1. - smoothstep(0.003, 0.019 + fwidth(r), d)) * smoothstep(-0.72, 0.35, arc);
  float glow = max(0., 1. - abs(r - radius) * 7.);
  // A few branching, angular streaks of gold separate the pressure
  // front from the white foam in bright daylight.
  float kink = abs(fract(r * 6. + 0.4 * sin(a * 9. + 11. * load)) - 0.5);
  float line = abs(fract(a * (9. / 6.2831853) + 0.54 * kink + 0.18 * load) - 0.5) * r;
  float spark = (1. - smoothstep(0.003, 0.011 + fwidth(line), line))
    * (1. - smoothstep(0.17, 0.52 + 0.15 * sin(5. * a), r))
    * smoothstep(0.05, 0.5, load);
  float alpha = max(max(rays, ring), spark) + 0.35 * glow * glow;
  alpha *= smoothstep(0.084, 0.13, r) * (1. - smoothstep(0.28, 1., burst));
  vec3 ink = mix(vec3(0.003, 0.24, 0.83), vec3(0.06, 1., 1.64), seed);
  vec3 col = mix(ink, vec3(1.33, 1.83, 2.), max(ring, rays * (1. - t)));
  col = mix(col, vec3(2.3, 0.68, 0.025), spark);
  gl_FragColor = vec4(col, min(1., alpha));
}
`;
