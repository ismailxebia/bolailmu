// Puddles left on the grass after the water shark breaks. Every puddle is
// one flat quad, but its rim, depth and drying come from the shared fBm in
// world space, so no two look alike and none shows a straight edge.
export const MAX_RINGS = 8;

export const puddleVertex = /* glsl */ `
attribute vec4 aShape; // noise offset xy, quad half-size in rim units, seep
attribute vec4 aTime;  // forms, settled, starts drying, gone (puddle clock)
varying vec2 vQ;
varying vec3 vWorld;
varying vec4 vShape, vTime;
uniform float uClock;
void main() {
  vShape = aShape;
  vTime = aTime;
  // position.xz spans -0.5..0.5; the nominal rim is at |vQ| = 1
  vQ = position.xz * 2. * aShape.z;
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  if (uClock < aTime.x || uClock > aTime.w) gl_Position = vec4(2., 2., 2., 1.);
}
`;

export const puddleFragment = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
uniform float uNight, uClock;
uniform vec4 uRing[${MAX_RINGS}]; // x, z, start (puddle clock), strength
varying vec2 vQ;
varying vec3 vWorld;
varying vec4 vShape, vTime;

void main() {
  vec2 w = vWorld.xz;
  float t = uClock;
  // Water level against the ground's shape: the splash sheet drains into the
  // low spots, rests, then soaks away from the shallow rims inward, breaking
  // into smaller pools as it goes.
  float form = smoothstep(vTime.x, vTime.y, t);
  float dry = clamp((t - vTime.z) / (vTime.w - vTime.z), 0., 1.);
  float level = mix(-0.22, 0., form) + vShape.w * smoothstep(vTime.y, vTime.z, t) + 1.08 * pow(dry, 1.25);
  vec2 s = vShape.xy;
  float n1 = texture2D(uNoise, w * 0.21 + s).r;
  float n2 = texture2D(uNoise, w * 0.57 + s.yx).g;
  float n3 = texture2D(uNoise, w * 1.43 - s).b;
  float ground = 1. - length(vQ) + (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.34 + (n3 - 0.5) * 0.09;
  float h = ground - level;
  float aa = fwidth(ground) * 1.2;
  // A round fade inside the quad, in case the noise reaches its edge.
  float inside = 1. - smoothstep(vShape.z - 0.4, vShape.z - 0.02, length(vQ));
  float water = smoothstep(0., 0.035 + aa, h) * form * inside;
  float damp = smoothstep(-0.22, 0., h) * (1. - water) * form * (1. - dry * dry) * inside;
  if (water + damp < 0.004) discard;
  float depth = smoothstep(0., 0.42, h);

  // Slow wind ripples plus rings from drops and footsteps.
  vec3 a = texture2D(uNoise, w * 0.9 + t * vec2(0.05, 0.03)).rgb;
  vec3 b = texture2D(uNoise, w * 2.2 - t * vec2(0.035, -0.06) + 0.2 * a.br).rgb;
  vec3 ripple = a * 0.7 + b * 0.3 - 0.5;
  vec2 slope = ripple.xy * 0.22;
  float crest = 0.;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    vec4 r = uRing[i];
    float age = t - r.z;
    if (r.w <= 0. || age <= 0. || age > 1.5) continue;
    vec2 d = w - r.xy;
    float dist = length(d);
    float x = dist - (0.04 + age * 0.55);
    float wave = sin(x * 62.) * exp(-x * x * 420.) * r.w * exp(-age * 2.6);
    slope += d / max(dist, 1e-3) * wave * 0.55;
    crest += max(0., wave);
  }
  vec3 N = normalize(vec3(-slope.x, 1., -slope.y));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, N);
  float fresnel = 0.03 + 0.97 * pow(1. - clamp(dot(N, V), 0., 1.), 5.);
  vec3 sky = mix(uHorizon, uZenith, smoothstep(-0.02, 0.6, R.y));
  // Low reflections pick up the tree line and the goal, not open sky.
  sky *= mix(vec3(0.2, 0.3, 0.26), vec3(1.), smoothstep(0.1, 0.34, R.y + 0.12 * (b.g - 0.5)));
  float sun = max(dot(uSunDir, R), 0.);
  // The shark's water, settled: a deep blue core, cyan where it shallows
  // over the pressed grass, light bands where the ripples face the sky.
  float light = smoothstep(-0.08, 0.2, ripple.x + 0.5 * ripple.z);
  vec3 col = mix(vec3(0.004, 0.05, 0.14), vec3(0.01, 0.24, 0.46), mix(0.75, 0.2, depth) * (0.45 + 0.55 * light));
  col = mix(col, sky, 0.1 + 0.8 * fresnel);
  col += uSunColor * (pow(sun, 40.) * 0.25 + pow(sun, 420.) * 3.5);
  float sparkle = smoothstep(0.86, 0.97, b.b + 0.25 * a.g) * (0.4 + 0.6 * fresnel);
  col += vec3(0.9, 1.2, 1.3) * sparkle * 0.6;
  // The meniscus catches the light, and churned foam from the splash breaks up.
  float rim = 1. - smoothstep(0.0, 0.06 + aa, h);
  float froth = 1. - smoothstep(vTime.y - 0.3, vTime.y + 0.6, t);
  col += vec3(0.25, 0.7, 0.95) * (rim * (0.25 + 0.35 * fresnel) + crest * 0.7);
  // A few lacy streaks of the shark's foam, drifting apart as it settles.
  float lace = abs(0.7 * a.g + 0.3 * b.r - 0.5);
  float streak = (1. - smoothstep(0.003, 0.012 + fwidth(lace), lace)) * smoothstep(0.45, 0.7, n2 + 0.3 * froth);
  float foam = max(smoothstep(0.6, 0.95, rim + 0.3 * b.r), streak) * froth;
  col = mix(col, vec3(0.8, 1.05, 1.15), foam * 0.85);
  col *= 1. - 0.5 * uNight;
  // The damp rim darkens the soil between the blades.
  float alpha = water * mix(0.5, 0.9, depth) * mix(1., 0.8, rim * (1. - foam));
  vec3 wet = vec3(0.012, 0.03, 0.01);
  float wetA = damp * 0.32;
  float outA = alpha + wetA * (1. - alpha);
  gl_FragColor = vec4((col * alpha + wet * wetA * (1. - alpha)) / max(outA, 1e-4), outA);
}
`;
