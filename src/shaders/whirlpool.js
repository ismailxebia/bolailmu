// The water surface and turf simulation sample the same fixed hollows.
// uFlood.xy is the boot mark, z the gameplay radius, w the retreat phase.
export const waterLevel = /* glsl */ `
uniform sampler2D uNoise;
uniform vec4 uFlood;
float waterLevel(vec2 world, float r) {
  vec3 bed = textureLod(uNoise, world * 0.23, 0.).rgb - 0.5;
  float scale = min(1., uFlood.z * 0.65);
  float shore = uFlood.z - r + scale * (bed.r * 1.27 + bed.g * 0.54);
  float basin = 0.79 + bed.b * 1.05 + bed.g * 0.45 + 0.26 * (1. - r / max(0.1, uFlood.z));
  float drain = uFlood.w;
  return min(shore - 0.25 * drain, basin) - drain * (0.13 + 1.02 * drain * drain);
}
`;

export const poolVertex = /* glsl */ `
${waterLevel}
uniform float uAge;
varying vec3 vWorld;
varying vec2 vP;
void main() {
  vP = (uv - 0.5) * (2. + min(1.4, 1.62 / max(0.1, uFlood.z))) * uFlood.z;
  float r = length(vP);
  float depth = smoothstep(-0.12, 0.51, waterLevel(uFlood.xy + vP, r));
  float front = uFlood.z - r - 0.18;
  float swell = max(0., 1. - 5. * front * front) * (1. - smoothstep(0.32, 0.85, abs(uAge)));
  float wave = sin(10. * r - 9. * uAge) + 0.58 * sin(7. * vP.x + 4. * vP.y + 6. * uAge);
  float y = 0.022 + depth * (0.033 + wave * 0.012 + 0.086 * swell) * (1. - 0.72 * uFlood.w);
  vec4 w = modelMatrix * vec4(vP.x, y, vP.y, 1.);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const poolFragment = /* glsl */ `
${waterLevel}
uniform float uAge, uFade, uNight;
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
uniform vec4 uActor;
uniform vec2 uRunner;
uniform float uTrapped;
varying vec3 vWorld;
varying vec2 vP;

// Short expanding ringlets as the spray falls back into the pool.
float ringlets(vec2 p, float t) {
  vec2 cell = p * 2.25;
  vec3 seed = textureLod(uNoise, floor(cell) * 0.173, 0.).rgb;
  float phase = clamp((t - 0.34 - seed.z * 0.91) * 3.2, 0., 1.);
  float r = length(fract(cell) - 0.5 + (seed.xy - 0.5) * 0.32);
  return (1. - smoothstep(0.008, 0.056, abs(r - 0.36 * phase))) * 4. * phase * (1. - phase);
}

void main() {
  float t = uAge;
  float r = length(vP);
  float drain = uFlood.w;
  float level = waterLevel(vWorld.xz, r);
  vec2 axis = vP / max(r, 0.001);
  float spin = 0.93 * t - r * 1.28 + drain * (0.7 * r - 1.2);
  vec2 turn = vec2(cos(spin), sin(spin));
  vec2 flow = vec2(dot(vP, turn), dot(vP, vec2(-turn.y, turn.x)));
  vec3 eddy = texture2D(uNoise, flow * 0.25 + vec2(0.17, 0.04 * t)).rgb;
  vec3 ripple = texture2D(uNoise, vP * 0.89 + eddy.rg * 0.28 - t * vec2(0.06, 0.15)).rgb;
  vec3 detail = texture2D(uNoise, flow * 0.71 + 0.1 * ripple.gb + t * 0.025).rgb;
  float h = level + (ripple.b - 0.5) * 0.27 + (eddy.r - 0.5) * 0.22;
  float aa = max(0.012, fwidth(h));
  float cover = smoothstep(-aa - 0.065, 0.17 + aa, h);
  float depth = smoothstep(0., 0.74, h);
  float rim = 1. - smoothstep(0.025, 0.26 + aa, h);
  float vortex = 0.5 + 0.5 * sin(atan(flow.y, flow.x + 0.0001) * 4. + 5. * eddy.b);
  float wave = sin(14. * r - 10. * t + eddy.g * 2.5 + 13. * drain);
  vec2 d = vP - uRunner;
  float sink = uTrapped * (1. - smoothstep(0.15, 1.1, length(d)));
  float wake = sin(length(d) * 29. - t * 14. + ripple.b * 3.) * sink;
  vec2 slope = (ripple.rg - 0.5) * 0.48 + (detail.gb - 0.5) * 0.24
    + axis * (0.09 * wave + 0.12 * vortex) + d * wake;
  vec3 geom = normalize(cross(dFdy(vWorld), dFdx(vWorld)));
  vec3 N = normalize(geom * sign(geom.y) + vec3(slope.x, 0., slope.y));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, N);
  float fresnel = pow(1. - clamp(dot(V, N), 0., 1.), 4.);
  vec3 reflected = mix(uHorizon, uZenith, smoothstep(-0.06, 0.66, R.y));
  float sun = max(0., dot(R, uSunDir));
  float shallow = smoothstep(0.18, 1., r / max(uFlood.z, 0.01) + (eddy.b - 0.5) * 0.46);
  vec3 col = mix(vec3(0.003, 0.037, 0.14), vec3(0.008, 0.29, 0.3), shallow);
  col += vec3(0.01, 0.135, 0.23) * (vortex + wave * 0.28) * (1. - drain);
  col = mix(col, reflected, 0.095 + 0.64 * fresnel);
  col += uSunColor * (0.32 * pow(sun, 30.) + 3.1 * pow(sun, 350.));
  float vein = abs(eddy.g * 0.65 + detail.r * 0.35 - 0.52);
  float caustic = 1. - smoothstep(0.004, 0.024 + 0.3 * fwidth(vein), vein);
  float pulse = 1. - smoothstep(0., 0.76, abs(t));
  float crest = max(0., wave) * pulse;
  float foam = rim * smoothstep(0.33, 0.74, 0.7 * ripple.g + 0.3 * detail.b)
    + max(wake, 0.) * 0.8 + caustic * (0.14 + 0.58 * vortex + 0.28 * pulse) * smoothstep(0.3, 0.71, ripple.r);
  foam += smoothstep(0.67, 0.93, detail.g * 0.65 + vortex * 0.23 + ripple.b * 0.27) * (0.35 + crest);
  if (t > 0.34 && t < 1.57) foam += 0.78 * ringlets(vP, t);
  foam *= mix(0.32, 1., smoothstep(0.3, 0.67, ripple.b + 0.21 * pulse));
  foam = clamp(foam * (1. - drain * 0.87), 0., 1.);
  col += vec3(0.07, 0.38, 0.52) * (caustic * 0.4 + crest + sink * 0.75);
  col = mix(col * (1. - 0.46 * uNight), vec3(0.93, 1.48, 1.65), foam);
  vec2 toFoot = vWorld.xz - uActor.xy;
  col *= 1. - 0.37 * exp(-5. * dot(toFoot, toFoot)) - 0.28 * exp(-5. * dot(d, d));
  // Let the field and its shadows show through shallow moving patches.
  float opacity = min(1., 0.24 + 0.38 * depth + 0.31 * foam + 0.13 * pulse + 0.09 * wave) * (1. - 0.28 * drain);
  gl_FragColor = vec4(col, cover * uFade * opacity);
}
`;

// Shared trajectory: detached spray samples a point on the same breaking
// sheet at its launch time. Each fan has its own width, tilt and crest time.
const breaker = /* glsl */ `
uniform float uFans;
vec3 fanPoint(float id, float s, float h, float t, float radius, out float life) {
  vec4 seed = fract((id + 1.73) * vec4(0.61803, 0.42857, 0.75488, 0.32911));
  float phase = clamp((t - 0.075 * seed.w) / (0.42 + 0.35 * seed.z), 0., 1.);
  float arc = 4. * phase * (1. - phase);
  life = smoothstep(0., 0.14, phase) * (1. - smoothstep(0.49, 1., phase));
  float edge = max(0., sin(s * 3.14159));
  float curl = sin(h * (1.85 + 1.1 * phase + 0.41 * seed.z));
  float roll = (0.29 + 0.78 * seed.x) * arc;
  float angle = (id + 0.52 * seed.z + (s - 0.5) * (0.54 + 0.88 * seed.x)) * (6.28318 / uFans);
  angle += 0.14 * phase + roll * (0.37 * seed.z - 0.14) * h * h;
  float fingers = 0.14 * sin(11. * s + 9. * seed.x) + 0.056 * sin(25. * s + 8. * seed.y + 3. * phase);
  float peak = pow(edge, 0.54 + 0.98 * seed.w) * (0.88 + fingers + (s - 0.5) * (seed.x - 0.5));
  float r = radius * (0.72 + 0.19 * seed.w) + 0.07 * sin(10. * s + id);
  r += roll * (0.23 * h + (0.39 + phase) * h * h + h * fingers) * (0.6 + 0.4 * edge);
  float y = 0.031 + (0.37 + 0.89 * seed.y) * arc * peak * (0.25 * h + 0.81 * curl);
  return vec3(cos(angle) * r, y, sin(angle) * r);
}
`;

export const sheetVertex = /* glsl */ `
${breaker}
uniform float uAge, uBoot;
uniform vec4 uFlood;
varying vec2 vUv;
varying float vSurge, vSeed;
void main() {
  float s = uv.x;
  float h = uv.y;
  float t = uAge;
  float id = float(gl_InstanceID);
  vec3 p;
  if (t < 0.) {
    // The two gathering ribbons narrow into the instep before impact.
    float lift = smoothstep(-0.96, -0.35, t) * (1. - smoothstep(-0.17, 0., t));
    float a = id * 3.14159 + s * 3.14159 + (s - 1.) * lift * 2.6 - t * 6.2;
    float taper = smoothstep(0., 0.22, s) * (1. - smoothstep(0.71, 1., s));
    float r = mix(uFlood.z * 0.87, 0.81 - 0.68 * s + 0.055 * sin(6. * a + t * 5.) * h, lift);
    float y = 0.078 + lift * (s * uBoot * 1.18 + taper * (h * 0.16 + 0.075 * sin(4. * a + t * 6.)));
    p = vec3(cos(a) * r, y, sin(a) * r);
    vSurge = taper * lift;
  } else {
    p = fanPoint(id, s, h, t, uFlood.z, vSurge);
  }
  vUv = uv;
  vSeed = fract(id * 0.61803);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}
`;

export const sheetFragment = /* glsl */ `
uniform float uAge, uNight;
uniform sampler2D uNoise;
varying vec2 vUv;
varying float vSurge, vSeed;
void main() {
  vec2 st = vUv * vec2(uAge < 0. ? 3.8 : 1.3, 0.61) + vec2(vSeed, -uAge * 0.93);
  vec3 n = texture2D(uNoise, st).rgb;
  vec3 lace = texture2D(uNoise, st * 2.45 + n.gb * 0.23 + uAge * 0.15).rgb;
  float edge = smoothstep(0., 0.21, min(vUv.x, 1. - vUv.x));
  float lip = vUv.y + (n.g - 0.5) * 0.67 + (lace.g - 0.5) * 0.44;
  float gap = n.r * 0.64 + lace.b * 0.36 + (1. - vUv.y) * 0.22;
  gap -= (1. - vSurge) * 0.27 + (1. - edge) * 0.29;
  float coverage = smoothstep(0.34, 0.45, gap) * (1. - smoothstep(0.96, 1.04, lip));
  float vein = abs(n.b * 0.63 + lace.g * 0.37 - 0.55);
  float foam = smoothstep(0.76, 0.99, lip) + 0.38 * (1. - smoothstep(0., 0.031, vein));
  foam += 0.61 * (1. - smoothstep(0.36, 0.45, gap)) + smoothstep(0.62, 0.8, lace.r);
  foam = clamp(foam, 0., 1.);
  vec3 col = mix(vec3(0.003, 0.094, 0.34), vec3(0.013, 0.64, 0.82), n.g + vUv.y * 0.17);
  col = mix(col * (1. - 0.48 * uNight), vec3(0.87, 1.36, 1.54), foam);
  float alpha = coverage * vSurge * edge * (0.34 + 0.54 * foam) * smoothstep(0., 0.18, vUv.y);
  gl_FragColor = vec4(col, alpha);
}
`;

export const sprayVertex = /* glsl */ `
${breaker}
uniform float uAge, uPixels, uBoot;
attribute vec4 aLaunch;
attribute float aSpeed;
varying vec2 vAxis;
varying float vStretch, vFade, vSize;
void main() {
  float t = uAge;
  vec3 p;
  vec3 velocity = vec3(0., 0.2, 0.);
  vSize = aLaunch.w * aLaunch.w;
  if (t < 0.) {
    float lift = smoothstep(-0.95, -0.41, t) * (1. - smoothstep(-0.16, 0., t));
    float a = position.x * 6.28318 - t * 4. * lift;
    float h = fract(t * 0.92 + position.y);
    float radius = mix(0.18, 0.86, (1. - h) * position.z);
    p = vec3(cos(a) * radius, 0.07 + h * (0.28 + uBoot * 1.6), sin(a) * radius);
    vFade = lift * sin(h * 3.14159);
  } else {
    float flight = t - aLaunch.y;
    if (flight < 0.) {
      gl_Position = vec4(2., 2., 2., 1.);
      gl_PointSize = 1.;
      return;
    }
    bool boot = aLaunch.x < 0.;
    float a = position.x * 6.28318;
    if (boot) {
      p = vec3(cos(a), 0.52, sin(a)) * 0.14;
    } else {
      float life;
      p = fanPoint(aLaunch.x, position.x, 0.72 + 0.28 * position.z, aLaunch.y, aLaunch.z, life);
    }
    vec2 dir = normalize(p.xz);
    // The expanding wave lends its speed to the spray at lift-off.
    // Horizontal drag limits long flights. Gravity bends the streaks down.
    vec2 lateral = dir * aSpeed + vec2(-dir.y, dir.x) * (position.z - 0.5) * 2.7;
    float up = (boot ? 1.3 : 0.94) + 4.88 * position.y * position.y;
    float drag = 1. / (1. + 2.85 * flight);
    velocity = vec3(lateral.x, up - 14. * flight, lateral.y);
    velocity.xz *= drag * drag;
    p.xz += lateral * flight * drag;
    p.y += flight * (up - 7. * flight);
    if (p.y < 0.03) {
      gl_Position = vec4(2., 2., 2., 1.);
      gl_PointSize = 1.;
      return;
    }
    vFade = smoothstep(0., 0.02, flight) * smoothstep(0.03, 0.14, p.y)
      * (1. - smoothstep(1.13, 1.38, t));
  }
  vec4 eye = modelViewMatrix * vec4(p, 1.);
  vec3 motion = mat3(modelViewMatrix) * velocity;
  vec2 along = motion.xy + eye.xy * motion.z / max(0.4, -eye.z);
  float speed = length(along);
  vAxis = speed > 0.001 ? along * vec2(1., -1.) / speed : vec2(0., 1.);
  vStretch = 1. + min(2.1, speed * 0.29);
  gl_Position = projectionMatrix * eye;
  float size = uPixels * projectionMatrix[1][1] * (0.004 + 0.015 * vSize) / max(0.4, -eye.z);
  gl_PointSize = clamp(size * vStretch, 1.25, 42.);
}
`;

export const sprayFragment = /* glsl */ `
varying vec2 vAxis;
varying float vStretch, vFade, vSize;
void main() {
  vec2 uv = gl_PointCoord * 2. - 1.;
  vec2 q = vec2(dot(uv, vec2(-vAxis.y, vAxis.x)), dot(uv, vAxis));
  q.x *= vStretch * (1. - 0.34 * q.y);
  float light = 1. - smoothstep(0.03, 0.53, length(q + vec2(0.21, -0.34)));
  float edge = dot(q, q);
  vec3 col = mix(vec3(0.13, 0.68, 0.89), vec3(0.91, 1.39, 1.56), 0.24 + 0.59 * edge + light);
  float alpha = vFade * (1. - smoothstep(0.46, 1., edge)) * (0.74 + 0.26 * vSize);
  gl_FragColor = vec4(col, alpha);
}
`;
