// All distances are in metres relative to the right boot's ground mark.
// A negative age gathers water before contact. Positive age drives the break.
export const poolVertex = /* glsl */ `
uniform float uRadius;
varying vec3 vWorld;
varying vec2 vP;
void main() {
  vP = (uv - 0.5) * (2.34 * uRadius);
  vec4 w = modelMatrix * vec4(vP.x, 0.062, vP.y, 1.);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const poolFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform float uAge, uRadius, uFade, uNight;
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
uniform vec2 uRunner;
uniform float uTrapped;
varying vec3 vWorld;
varying vec2 vP;

void main() {
  float t = uAge;
  float r = length(vP);
  vec2 axis = vP / max(r, 0.001);
  float spin = 0.88 * t - r * 1.85;
  vec2 turn = vec2(cos(spin), sin(spin));
  vec2 flow = vec2(dot(vP, turn), dot(vP, vec2(-turn.y, turn.x)));
  vec3 eddy = texture2D(uNoise, flow * 0.25 + vec2(0.17, 0.04 * t)).rgb;
  vec3 ripple = texture2D(uNoise, vP * 0.89 + eddy.rg * 0.28 - t * vec2(0.06, 0.15)).rgb;
  vec3 detail = texture2D(uNoise, flow * 0.71 + 0.1 * ripple.gb + t * 0.025).rgb;
  float h = uRadius - r + (eddy.r - 0.5) * 0.28 + (ripple.b - 0.5) * 0.16;
  float aa = max(0.009, fwidth(h));
  float mask = smoothstep(-aa, 0.045 + aa, h);
  float rim = 1. - smoothstep(0.015, 0.17 + aa, h);
  float vortex = 0.5 + 0.5 * sin(atan(flow.y, flow.x + 0.0001) * 4. + 5. * eddy.b);
  float wave = sin(14. * r - 10. * t + eddy.g * 2.5);
  vec2 d = vP - uRunner;
  float sink = uTrapped * (1. - smoothstep(0.15, 1.1, length(d)));
  float wake = sin(length(d) * 29. - t * 14.) * sink;
  vec2 slope = (ripple.rg - 0.5) * 0.39 + (detail.gb - 0.5) * 0.21
    + axis * (0.09 * wave + 0.12 * vortex) + d * wake;
  vec3 N = normalize(vec3(slope.x, 1., slope.y));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, N);
  float fresnel = pow(1. - clamp(dot(V, N), 0., 1.), 4.);
  vec3 reflected = mix(uHorizon, uZenith, smoothstep(-0.06, 0.66, R.y));
  float sun = max(0., dot(R, uSunDir));
  float shallow = smoothstep(0.22, 1.04, r / uRadius + (eddy.b - 0.5) * 0.46);
  vec3 col = mix(vec3(0.003, 0.042, 0.18), vec3(0.01, 0.51, 0.62), shallow);
  col += vec3(0.01, 0.15, 0.29) * (vortex + wave * 0.28);
  col = mix(col, reflected, 0.12 + 0.63 * fresnel);
  col += uSunColor * (0.32 * pow(sun, 30.) + 3.1 * pow(sun, 350.));
  // Narrow intersecting bright filaments break up along the spiral.
  float vein = abs(eddy.g * 0.65 + detail.r * 0.35 - 0.52);
  float caustic = 1. - smoothstep(0.004, 0.024 + 0.3 * fwidth(vein), vein);
  float pulse = 1. - smoothstep(0., 0.76, abs(t));
  float crest = max(0., wave) * pulse;
  float foam = rim * (0.75 + ripple.g * 0.5) + max(wake, 0.) * 0.8
    + caustic * (0.14 + 0.58 * vortex + 0.28 * pulse) * smoothstep(0.3, 0.71, ripple.r);
  foam += smoothstep(0.67, 0.93, detail.g * 0.65 + vortex * 0.23 + ripple.b * 0.27) * (0.46 + crest);
  col += vec3(0.07, 0.45, 0.54) * (caustic * 0.4 + crest + sink * 0.75);
  col = mix(col * (1. - 0.46 * uNight), vec3(0.97, 1.55, 1.7), clamp(foam, 0., 1.));
  gl_FragColor = vec4(col, mask * uFade * (0.76 + 0.19 * min(1., foam)));
}
`;

// Two tapered spirals converge during the lift, then unfold into a
// travelling crown. The crest and the foot of the wave move independently.
export const sheetVertex = /* glsl */ `
uniform float uAge, uRadius, uBoot;
varying vec2 vUv;
varying float vSurge;
void main() {
  float s = uv.x;
  float h = uv.y;
  float t = uAge;
  float side = float(gl_InstanceID);
  float buildup = smoothstep(-0.96, -0.35, t);
  float lift = (1. - smoothstep(-0.17, 0., t)) * buildup;
  float breakTime = clamp(t / 0.73, 0., 1.);
  float arc = 4. * breakTime * (1. - breakTime);
  float a = side * 3.14159 + s * 3.14159 + (s - 1.) * lift * 2.6 - min(t, 0.) * 6.2;
  float peak = sin(a * 9. + t * 3.) * 0.21 + sin(a * 17. - t * 7.) * 0.17 + sin(a * 35.) * 0.09;
  float shape = smoothstep(0., 0.22, s) * (1. - smoothstep(0.71, 1., s));
  float gather = (0.81 - 0.68 * s + peak * 0.14 + 0.055 * sin(6. * a + t * 5.) * h) * lift;
  float r = gather + (1. - lift) * (uRadius * 0.87 + arc * (peak * 0.42 + h * h * 0.31));
  float y = 0.078 + lift * (s * uBoot * 1.18 + shape * (h * (0.14 + 0.14 * peak) + 0.075 * sin(4. * a + t * 6.)));
  y += arc * h * (0.57 + peak) + 0.025 * h;
  vUv = uv;
  vSurge = max(shape * lift, arc);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(cos(a) * r, y, sin(a) * r, 1.);
}
`;

export const sheetFragment = /* glsl */ `
uniform float uAge;
uniform sampler2D uNoise;
varying vec2 vUv;
varying float vSurge;
void main() {
  vec3 n = texture2D(uNoise, vUv * vec2(4., 0.66) + vec2(0.15, -0.9) * uAge).rgb;
  float crest = smoothstep(0.47, 1., vUv.y + 0.38 * (n.g - 0.55));
  float foam = smoothstep(0.64, 1.03, crest + n.b * 0.39);
  float filament = 1. - smoothstep(0.004, 0.05, abs(n.r * 0.65 + n.g * 0.35 - 0.56));
  float holes = smoothstep(0.15, 0.48, n.r + 0.35 * (1. - vUv.y));
  float taper = smoothstep(0., 0.13, min(vUv.x, 1. - vUv.x));
  holes *= mix(taper, 1., smoothstep(-0.12, 0., uAge));
  vec3 col = mix(vec3(0.005, 0.32, 0.72), vec3(0.015, 0.59, 0.88), n.g + 0.24 * crest);
  gl_FragColor = vec4(mix(col, vec3(0.81, 1.06, 1.22), max(foam, 0.54 * filament)), holes * vSurge * (0.48 + 0.47 * foam));
}
`;

export const sprayVertex = /* glsl */ `
uniform float uAge, uPixels, uBoot;
varying float vFade;
void main() {
  float t = uAge;
  float lift = smoothstep(-0.95, -0.41, t) * (1. - smoothstep(-0.16, 0., t));
  float a = position.x * 6.28318 - t * 4. * lift;
  float h = fract(t * 0.92 + position.y);
  float flight = max(0., t - position.z * 0.15);
  float radius = t < 0. ? mix(0.18, 0.86, (1. - h) * position.z) : 0.16 + flight * (2.2 + 3.9 * position.z);
  float y = t < 0. ? h * (0.28 + uBoot * 1.6) : flight * (1.85 + 3.2 * position.y - 5.7 * flight);
  vFade = t < 0. ? lift * sin(h * 3.14159) : smoothstep(0., 0.13, y);
  vec4 eye = modelViewMatrix * vec4(cos(a) * radius, 0.07 + y, sin(a) * radius, 1.);
  gl_Position = projectionMatrix * eye;
  gl_PointSize = clamp(uPixels * projectionMatrix[1][1] * (0.005 + 0.014 * position.y) / max(0.4, -eye.z), 1., 17.);
}
`;

export const sprayFragment = /* glsl */ `
varying float vFade;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.;
  float light = 1. - smoothstep(0.03, 0.43, length(q + vec2(0.22, 0.36)));
  gl_FragColor = vec4(vec3(0.28, 0.81, 1.09) + 0.6 * light, vFade * (1. - smoothstep(0.52, 1., dot(q, q))));
}
`;
