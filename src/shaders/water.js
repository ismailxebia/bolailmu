// Everything the water is drawn with. The surfaces are shaded after the scene,
// with its colour and depth at hand: what lies under the water is really seen
// through it, bent and tinted by how much water is in the way, and the goal
// and the players are mirrored in it.
export const MAX_RINGS = 10;

const view = /* glsl */ `
uniform mat4 uProj;
uniform vec2 uSize; // of the target being drawn, in pixels
uniform sampler2D tDepth;
float toDistance(float depth) {
  return uProj[3][2] / (depth * 2. - 1. + uProj[2][2]);
}
float toDepth(float d) {
  return 0.5 * (uProj[3][2] - uProj[2][2] * d) / d + 0.5;
}
float sceneDistance(vec2 uv) {
  return toDistance(texture2D(tDepth, uv).x);
}
vec3 fromScreen(vec2 uv, float d) {
  vec2 n = uv * 2. - 1. + vec2(uProj[2][0], uProj[2][1]);
  return vec3(n * d / vec2(uProj[0][0], uProj[1][1]), -d);
}
vec2 toScreen(vec3 p) {
  return (vec2(uProj[0][0], uProj[1][1]) * p.xy / -p.z - vec2(uProj[2][0], uProj[2][1])) * 0.5 + 0.5;
}
`;

const liquid = view + /* glsl */ `
uniform sampler2D tBehind, uNoise;
uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
uniform float uNight, uTime;

vec3 skyIn(vec3 R) {
  vec3 sky = mix(uHorizon, uZenith, smoothstep(-0.04, 0.62, R.y));
  // a few soft clouds, or a calm puddle mirrors nothing at all
  float cloud = smoothstep(0.48, 0.76, texture2D(uNoise, R.xz / (R.y + 0.42) * 0.21).r) * smoothstep(0.02, 0.3, R.y);
  sky = mix(sky, vec3(dot(sky, vec3(0.34))) + 0.34 * uSunColor, 0.5 * cloud * (1. - 0.8 * uNight));
  // the rows of trees round the pitch
  return sky * mix(vec3(0.2, 0.31, 0.27), vec3(1.), smoothstep(-0.02, 0.17, R.y));
}

#if MIRROR > 0
// Walk the reflected ray over the picture until it goes behind something.
vec4 mirrored(vec3 P, vec3 R) {
  if (R.z > 0.55) return vec4(0.);
  float t = 0.09, last = 0.;
  for (int i = 0; i < MIRROR; i++) {
    vec3 p = P + R * t;
    if (p.z > -0.15) return vec4(0.);
    vec2 uv = toScreen(p);
    if (uv.x < 0. || uv.x > 1. || uv.y > 1. || uv.y < 0.) return vec4(0.);
    float gap = -p.z - sceneDistance(uv);
    if (gap > 0.) {
      if (gap > 0.3 + 0.42 * (t - last)) return vec4(0.);
      float a = last, b = t;
      for (int k = 0; k < 4; k++) {
        float m = 0.5 * (a + b);
        vec3 q = P + R * m;
        if (-q.z > sceneDistance(toScreen(q))) b = m;
        else a = m;
      }
      uv = toScreen(P + R * b);
      vec2 rim = smoothstep(vec2(0.), vec2(0.09), uv) * smoothstep(vec2(0.), vec2(0.09), 1. - uv);
      return vec4(texture2D(tBehind, uv).rgb, rim.x * rim.y * smoothstep(0.55, 0.2, R.z));
    }
    last = t;
    t *= 1.36;
  }
  return vec4(0.);
}
#endif

// P: world position, N: facing the lens, d: distance along the view axis,
// thick: metres of water behind the surface, foam: 0..1 with its texture in it.
vec3 shade(vec3 P, vec3 N, float d, float thick, float foam, float mirror) {
  vec3 V = normalize(cameraPosition - P);
  float nv = clamp(dot(N, V), 0.02, 1.);
  // Calm water is given more of a mirror than it has, to read from the stands.
  float fresnel = mix(0.02, 0.16, mirror) + 0.9 * pow(1. - nv, 5.);
  vec3 seen = mat3(viewMatrix) * N;

  // Light bends towards the normal on its way in. The three colours part a
  // little where the water is thick.
  vec2 uv = gl_FragCoord.xy / uSize;
  vec2 bend = -seen.xy * (0.012 + 0.5 * min(thick, 0.42)) * vec2(uProj[0][0], uProj[1][1]) * 0.5 / d;
  vec4 back = texture2D(tBehind, uv + bend);
  // never drag something in front of the water into it
  if (back.a < d - 0.06) {
    back = texture2D(tBehind, uv);
    bend = vec2(0.);
  }
  back.r = mix(back.r, texture2D(tBehind, uv + bend * 0.86).r, 0.8);
  back.b = mix(back.b, texture2D(tBehind, uv + bend * 1.14).b, 0.8);

  // How bright it is here: the shade of a tree falls on the water as well.
  float around = dot(texture2D(tBehind, uv).rgb, vec3(0.3, 0.55, 0.15));
  float lit = mix(clamp(0.42 + 1.9 * around, 0.42, 1.), 1., smoothstep(0.25, 1.1, P.y));

  float sunward = clamp(dot(N, uSunDir) * 0.5 + 0.5, 0., 1.);
  float through = pow(clamp(dot(V, -uSunDir) * 0.5 + 0.5, 0., 1.), 4.);
  vec3 ambient = mix(uHorizon, uZenith, 0.45);
  vec3 pass = exp(-vec3(7.6, 1.45, 0.72) * thick * 1.9);
  // Water lights up from inside where the sun gets through it.
  vec3 glow = vec3(0.012, 0.215, 0.315) * (0.75 * ambient + uSunColor * (0.2 + 0.36 * sunward * sunward + 0.62 * through)) * lit;
  vec3 col = back.rgb * pass + glow * (1. - pass);

  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 sky = skyIn(R);
#if MIRROR > 0
  if (mirror > 0.) {
    vec4 hit = mirrored((viewMatrix * vec4(P, 1.)).xyz, mat3(viewMatrix) * R);
    sky = mix(sky, hit.rgb, hit.a * mirror);
  }
#endif
  col = mix(col, sky, fresnel);

  // Foam is matt and white. It takes its light from the whole sky.
  vec3 white = vec3(0.84, 0.94, 0.98) * (0.62 * ambient + uSunColor * (0.13 + 0.3 * sunward)) * lit * (1. - 0.35 * uNight);
  // At night the stirred water glows, as the sea does off these coasts.
  white = mix(white, vec3(0.10, 0.60, 0.82) * (0.55 + 0.55 * foam) + 0.35 * white, 0.72 * uNight);
  col = mix(col, white, foam);

  // Two lobes of the sun: the glint and the sheen around it. The glint is
  // widened by the slope inside one pixel, so it does not turn into glitter.
  float rough = clamp(length(fwidth(N)) * 1.6, 0., 1.);
  float h = max(dot(normalize(V + uSunDir), N), 0.);
  float glint = pow(h, mix(900., 90., rough)) * mix(4.2, 0.4, rough) + pow(h, 70.) * 0.1;
  // Bounded: one facet facing the sun must not flood the picture with bloom.
  vec3 sun = mix(uSunColor, vec3(dot(uSunColor, vec3(0.33))), 0.65) * glint * (1. - 0.86 * foam) * lit * lit;
  col += sun / (1. + 0.55 * max(sun.r, max(sun.g, sun.b)));
  return max(col, 0.);
}

// Foam as it breaks up: whole where it was churned, then a net of lace.
float froth(vec3 a, vec3 b, float amount) {
  float grain = 0.52 * a.r + 0.48 * b.b;
  float solid = smoothstep(0.7, 0.9, amount * 0.66 + grain * 0.48);
  float cell = abs(0.6 * a.g + 0.4 * b.r - 0.5);
  float lace = (1. - smoothstep(0.01, 0.045 + fwidth(cell), cell)) * smoothstep(0.1, 0.5, amount);
  return clamp(max(solid, lace * (0.12 + 0.62 * amount)), 0., 0.96);
}
`;

// ---- the shallow water on the pitch ---------------------------------------------
export const poolVertex = /* glsl */ `
uniform sampler2D tSurface;
uniform vec2 uGrid;
varying vec2 vCell;
varying vec3 vWorld;
void main() {
  vCell = uv * uGrid;
  // Smooth the mesh over the cells the way the fragments do.
  ivec2 c = ivec2(clamp(vCell - 0.5, vec2(1.), uGrid - 2.));
  vec4 s = texelFetch(tSurface, c, 0) * 0.5;
  s += 0.125 * (texelFetch(tSurface, c + ivec2(1, 0), 0) + texelFetch(tSurface, c - ivec2(1, 0), 0)
    + texelFetch(tSurface, c + ivec2(0, 1), 0) + texelFetch(tSurface, c - ivec2(0, 1), 0));
  vec4 world = modelMatrix * vec4(position.x, 0.014 + max(0., s.r), position.z, 1.);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const poolFragment = liquid + /* glsl */ `
uniform sampler2D tSurface, tFlow, tScene;
uniform vec2 uGrid;
uniform mat4 modelMatrix;
uniform float uCell, uClock;
uniform vec4 uRing[${MAX_RINGS}]; // x, z, start, strength
varying vec2 vCell;
varying vec3 vWorld;

void weights(float t, out vec4 w, out vec4 g) {
  float s = 1. - t, t2 = t * t, s2 = s * s;
  w = vec4(s2 * s, 3. * t2 * t - 6. * t2 + 4., 3. * s2 * s - 6. * s2 + 4., t2 * t) / 6.;
  g = vec4(-s2, 3. * t2 - 4. * t, -3. * s2 + 4. * s, t2) * 0.5;
}

void main() {
  // A cubic surface through the cells, and its exact slope.
  vec2 at = vCell - 0.5;
  ivec2 base = ivec2(floor(at)) - 1;
  vec2 f = fract(at);
  vec4 wx, gx, wy, gy;
  weights(f.x, wx, gx);
  weights(f.y, wy, gy);
  vec3 s = vec3(0.);
  vec2 slope = vec2(0.);
  ivec2 top = ivec2(uGrid) - 1;
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      vec3 c = texelFetch(tSurface, clamp(base + ivec2(i, j), ivec2(0), top), 0).rgb;
      s += c * wx[i] * wy[j];
      slope += c.g * vec2(gx[i] * wy[j], wx[i] * gy[j]);
    }
  }
  if (s.r < -0.0292) discard;
  slope /= uCell;
  vec2 p = vWorld.xz;
  // The shore is ragged at the scale of the blades, finer than any cell.
  vec3 soil = texture2D(uNoise, p * 0.83).rgb;
  float depth = s.r + (soil.r - 0.5) * 0.009 + (texture2D(uNoise, p * 2.7).g - 0.5) * 0.006;
  vec2 uv = gl_FragCoord.xy / uSize;
  vec4 scene = texture2D(tScene, uv);
  float d = -(viewMatrix * vec4(vWorld, 1.)).z;
  float wet = smoothstep(-0.026, -0.006, s.r + 0.006 * (soil.g - 0.5));
  float shore = smoothstep(0.0005, 0.0065, depth);
  if (shore < 0.004) {
    // soaked soil: darker, with a dull shine
    vec3 V = normalize(cameraPosition - vWorld);
    float sheen = pow(1. - max(V.y, 0.), 4.) * 0.12 * smoothstep(0.4, 0.62, soil.b);
    gl_FragColor = vec4(mix(scene.rgb, scene.rgb * vec3(0.68, 0.74, 0.72) + uHorizon * sheen, 0.8 * wet), 1.);
    if (wet < 0.01) discard;
    return;
  }

  // Ripples and foam ride the current. Two copies fade in and out in turn,
  // so neither is ever stretched far.
  vec2 v = vec2(0.);
  for (int j = 1; j < 3; j++) for (int i = 1; i < 3; i++) {
    v += texelFetch(tFlow, clamp(base + ivec2(i, j), ivec2(0), top), 0).rg
      * (i == 1 ? 1. - f.x : f.x) * (j == 1 ? 1. - f.y : f.y);
  }
  v = mat2(modelMatrix[0].xz, modelMatrix[2].xz) * v;
  float speed = length(v);
  float t0 = fract(uTime * 0.9), t1 = fract(uTime * 0.9 + 0.5);
  float blend = abs(1. - 2. * t0);
  vec2 q0 = p - v * (t0 - 0.5) * 1.1, q1 = p - v * (t1 - 0.5) * 1.1 + 0.37;
  vec3 a = mix(texture2D(uNoise, q0 * 0.74).rgb, texture2D(uNoise, q1 * 0.74).rgb, blend);
  vec3 b = mix(texture2D(uNoise, q0 * 1.9 + 0.3).rgb, texture2D(uNoise, q1 * 1.9 + 0.3).rgb, blend);
  vec3 c = mix(texture2D(uNoise, q0 * 4.7 - uTime * 0.06).rgb, texture2D(uNoise, q1 * 4.7 - uTime * 0.06).rgb, blend);
  float stir = smoothstep(0.02, 1.4, speed);
  vec2 ripple = (a.rg - 0.5) * 0.5 + (b.gb - 0.5) * 0.55 + (c.br - 0.5) * 0.42 * stir;
  vec2 tilt = -(mat2(modelMatrix[0].xz, modelMatrix[2].xz) * slope) * 1.25 - ripple * mix(0.035, 0.42, stir);

  float crest = 0.;
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    vec4 r = uRing[i];
    float age = uClock - r.z;
    if (r.w <= 0. || age <= 0. || age > 1.7) continue;
    vec2 o = p - r.xy;
    float l = length(o);
    float x = l - (0.03 + age * 0.5);
    float wave = sin(x * 58.) * exp(-x * x * 260.) * r.w * exp(-age * 2.4) * smoothstep(0., 0.012, depth);
    tilt += o / max(l, 1e-3) * wave * 0.5;
    crest += max(0., wave);
  }
  vec3 N = normalize(vec3(tilt.x, 1., tilt.y));
  vec3 V = normalize(cameraPosition - vWorld);
  if (dot(N, V) < 0.05) N = normalize(N + V * (0.05 - dot(N, V)) * 1.05);

  float foam = froth(b, c, clamp(s.b * 1.12 + 0.22 * stir * (b.r - 0.45)
    + 0.75 * smoothstep(0.35, 1.3, length(slope)) * (0.35 + 0.65 * stir), 0., 1.));
  // Refraction flattens the ray: less water in the way than the angle suggests.
  float along = max(depth, 0.) / sqrt(1. - (1. - V.y * V.y) / 1.77);
  // Something standing in the water is closer than the soil below.
  float stuck = max(0., sceneDistance(uv) - d) + 0.012;
  float thick = min(along, stuck * 1.2);
  // A puddle is clear. Only a swell is deep enough to turn blue.
  thick *= mix(0.3, 1., smoothstep(0.025, 0.1, depth + 0.05 * stir));

  vec3 col = shade(vWorld, N, d, thick, foam, 0.9 * (1. - 0.5 * stir));
  // The waves gather the sun in bright bands on whatever is below.
  float web = abs(0.62 * a.b + 0.38 * b.r + 0.35 * (tilt.x + tilt.y) - 0.5);
  float net = 1. - smoothstep(0.006, 0.05 + fwidth(web), web);
  col += uSunColor * vec3(0.10, 0.17, 0.15) * net * scene.g * 1.7 * smoothstep(0.006, 0.05, depth) * exp(-7. * depth)
    * (1. - foam) * smoothstep(0.1, 0.6, uSunDir.y);
  // The curved rim holds a thread of light.
  float rim = smoothstep(0.0005, 0.004, depth) * (1. - smoothstep(0.004, 0.014, depth));
  col += (0.09 * rim + 0.4 * crest) * mix(uHorizon, uZenith, 0.4);
  gl_FragColor = vec4(mix(scene.rgb * mix(vec3(1.), vec3(0.68, 0.74, 0.72), 0.8 * wet), col, shore), 1.);
}
`;

// ---- drops joined into one liquid -------------------------------------------------
// The drops are first drawn as small spheres into a depth of their own. Its
// steps are then smoothed away, and the normals of what is left belong to one
// skin of water.
const dropPosition = /* glsl */ `
attribute vec4 place; // xyz, radius
attribute vec4 drift; // velocity, foam
uniform vec2 uSize;
uniform float uSwell, uShutter;
varying float vD, vR, vFoam;
varying vec3 vAxis;
void main() {
  vec4 eye = viewMatrix * vec4(place.xyz, 1.);
  vec3 v = mat3(viewMatrix) * drift.xyz;
  float l = length(v.xy);
  // A falling drop is drawn out along its path.
  float stretch = 1. + min(2.6, l * uShutter);
  vAxis = vec3(l > 1e-3 ? v.xy / l : vec2(1., 0.), stretch);
  vR = place.w * uSwell;
  vD = -eye.z;
  vR *= smoothstep(0.7, 3.4, vD);
  vFoam = drift.w;
  gl_Position = projectionMatrix * eye;
  float size = vR * stretch * projectionMatrix[1][1] * uSize.y / max(0.1, vD);
  gl_PointSize = vD < 0.35 ? 0. : clamp(size, 1.5, 300.);
}
`;
const dropShape = /* glsl */ `
varying float vD, vR, vFoam;
varying vec3 vAxis;
float inside() {
  vec2 q = vec2(1., -1.) * (gl_PointCoord * 2. - 1.) * vAxis.z;
  vec2 p = vec2(dot(q, vAxis.xy) / vAxis.z, dot(q, vec2(-vAxis.y, vAxis.x)) * sqrt(vAxis.z));
  return 1. - dot(p, p);
}
`;
export const blobVertex = dropPosition;
export const blobFragment = view + dropShape + /* glsl */ `
void main() {
  float h = inside();
  if (h <= 0.) discard;
  float d = vD - sqrt(h) * vR;
  if (d > sceneDistance(gl_FragCoord.xy / uSize) + 0.03) discard;
  gl_FragColor = vec4(d, 0., 0., 1.);
  gl_FragDepth = toDepth(d);
}
`;
export const thickFragment = view + dropShape + /* glsl */ `
void main() {
  float h = inside();
  if (h <= 0.) discard;
  if (vD > sceneDistance(gl_FragCoord.xy / uSize) + 0.05) discard;
  float t = h * vR;
  gl_FragColor = vec4(t, t * vFoam, 0., 1.);
}
`;

export const screenVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0., 1.);
}
`;

// Smooth along one axis. Samples far behind are pulled up to just past this
// one and samples far in front are left out, so a near drop never bleeds
// into the sheet behind it.
export const smoothFragment = view + /* glsl */ `
uniform sampler2D tFluid;
uniform vec2 uAxis;
uniform float uReach;
varying vec2 vUv;
void main() {
  float d = texture2D(tFluid, vUv).r;
  if (d <= 0.) {
    gl_FragColor = vec4(0.);
    return;
  }
  float px = clamp(uReach * uProj[1][1] * 0.5 * uSize.y / d, 1.5, 26.);
  float sum = d, total = 1.;
  for (int i = 1; i <= TAPS; i++) {
    float k = float(i) / float(TAPS);
    float w = exp(-4.2 * k * k);
    vec2 o = uAxis * (k * px) / uSize;
    for (int s = 0; s < 2; s++) {
      float e = texture2D(tFluid, vUv + (s == 0 ? o : -o)).r;
      if (e <= 0. || e < d - 0.11) continue;
      e = min(e, d + 0.035);
      sum += e * w;
      total += w;
    }
  }
  gl_FragColor = vec4(sum / total, 0., 0., 1.);
}
`;

export const skinFragment = view + /* glsl */ `
uniform sampler2D tFluid;
varying vec2 vUv;
void main() {
  float d = texture2D(tFluid, vUv).r;
  if (d <= 0.) {
    gl_FragColor = vec4(0.);
    return;
  }
  vec2 e = 1. / uSize;
  vec3 p = fromScreen(vUv, d);
  float l = texture2D(tFluid, vUv - vec2(e.x, 0.)).r, r = texture2D(tFluid, vUv + vec2(e.x, 0.)).r;
  float b = texture2D(tFluid, vUv - vec2(0., e.y)).r, t = texture2D(tFluid, vUv + vec2(0., e.y)).r;
  // At a border only one side has water. Past it the skin turns away.
  vec3 dx = l > 0. && (r <= 0. || abs(l - d) < abs(r - d)) ? p - fromScreen(vUv - vec2(e.x, 0.), l)
    : r > 0. ? fromScreen(vUv + vec2(e.x, 0.), r) - p : vec3(p.x - fromScreen(vUv - vec2(e.x, 0.), d).x, 0., 0.);
  vec3 dy = b > 0. && (t <= 0. || abs(b - d) < abs(t - d)) ? p - fromScreen(vUv - vec2(0., e.y), b)
    : t > 0. ? fromScreen(vUv + vec2(0., e.y), t) - p : vec3(0., p.y - fromScreen(vUv - vec2(0., e.y), d).y, 0.);
  vec3 n = normalize(cross(dx, dy));
  if (n.z < 0.) n = -n;
  gl_FragColor = vec4(n.xy, d, 1.);
}
`;

export const fluidFragment = liquid + /* glsl */ `
uniform sampler2D tSkin, tThick;
uniform mat4 uCamera;
varying vec2 vUv;
void main() {
  vec4 s = texture2D(tSkin, vUv);
  if (s.a < 0.3) discard;
  s.xyz /= s.a;
  float d = s.z;
  if (d > sceneDistance(vUv) + 0.03) discard;
  vec2 t = texture2D(tThick, vUv).rg;
  float cover = smoothstep(0.3, 0.72, s.a) * smoothstep(0.0005, 0.012, t.r);
#ifdef MASK
  if (cover < 0.45) discard;
  gl_FragColor = vec4(0.);
  gl_FragDepth = toDepth(d);
  return;
#endif
  if (cover < 0.02) discard;
  float foam = t.g / max(t.r, 1e-4);
  vec3 P = (uCamera * vec4(fromScreen(vUv, d), 1.)).xyz;
  vec3 a = texture2D(uNoise, vec2(P.x + 0.4 * P.y, P.z - 0.6 * P.y) * 1.7 + vec2(0., uTime * 0.6)).rgb;
  vec3 b = texture2D(uNoise, vec2(P.x - 0.5 * P.y, P.z + 0.7 * P.y) * 4.3 + vec2(0., uTime * 1.1)).rgb;
  vec3 n = vec3(s.xy, sqrt(max(0.02, 1. - dot(s.xy, s.xy))));
  // A single drop is too small to mirror the sky all along its border.
  float body = smoothstep(0.012, 0.07, t.r);
  n.xy = n.xy * mix(0.42, 0.9, body) + (a.rg - 0.5) * 0.34 + (b.gb - 0.5) * 0.26;
  vec3 N = normalize(mat3(uCamera) * normalize(n));
  // Air inside makes it milky, in streaks where it was torn.
  float grain = 0.5 * a.b + 0.5 * b.r;
  float lace = clamp(smoothstep(0.34, 0.8, foam * 0.72 + 0.55 * (grain - 0.28)) * (0.3 + 0.7 * body) + 0.1 * (1. - body), 0., 0.92);
  vec3 col = shade(P, N, d, min(0.5, t.r * 1.15), lace, 0.);
  // What is seen through a drop has no fin or wave in it. A small one takes
  // the light of the sky instead, or it would look like a hole in them.
  col = mix(col, mix(uHorizon, uZenith, 0.4) * vec3(0.72, 0.92, 1.) * (0.85 - 0.3 * uNight), 0.62 * (1. - body));
  gl_FragColor = vec4(col, cover * mix(0.5, 1., max(lace, body)));
  gl_FragDepth = toDepth(d);
}
`;

// ---- sheets thrown into the air ------------------------------------------------------
export const sheetVertex = /* glsl */ `
uniform sampler2D tRows, uNoise;
uniform float uTime;
invariant gl_Position;
varying vec3 vWorld, vN;
varying vec4 vAt; // metres along, across 0..1, age, share of its life
varying float vHeight;

// Where the point q of a cross section is by now. The lip curls over.
vec3 flight(int row, float q) {
  vec4 a = texelFetch(tRows, ivec2(row, 0), 0);
  vec4 b = texelFetch(tRows, ivec2(row, 1), 0);
  vec3 up = texelFetch(tRows, ivec2(row, 2), 0).xyz;
  vec4 d = texelFetch(tRows, ivec2(row, 3), 0);
  float t = max(0., uTime - a.w);
  // some of it is thrown further: the fingers along the lip
  vec2 n = textureLod(uNoise, vec2(d.w * 0.34, a.w * 0.13), 0.).rg;
  float n2 = textureLod(uNoise, vec2(d.w * 1.45, 0.4), 0.).b;
  float reach = 1. + (0.62 * (n.r - 0.5) + 0.6 * (n2 - 0.5) * q * q) * (0.35 + q);
  float drag = 0.45 + 0.85 * q;
  float flown = (1. - exp(-drag * t)) / drag;
  vec3 v = b.xyz * (0.26 + 0.74 * pow(q, 1.7)) + up * sin(q * 1.98) + d.xyz * (0.5 + 0.5 * q);
  v += (n.g - 0.5) * 0.5 * b.xyz * q;
  vec3 p = a.xyz + v * reach * flown;
  p.y -= 4.9 * t * t * (0.55 + 0.45 * smoothstep(0., 0.25, q));
  return p;
}
void main() {
  int first = gl_InstanceID;
  int second = int(texelFetch(tRows, ivec2(first, 4), 0).x);
  if (second < 0) {
    gl_Position = vec4(0., 0., 2., 1.);
    return;
  }
  int row = position.x < 0.5 ? first : second;
  vec4 a = texelFetch(tRows, ivec2(row, 0), 0), b = texelFetch(tRows, ivec2(row, 1), 0);
  float strip = texelFetch(tRows, ivec2(first, 2), 0).w;
  float t = uTime - a.w;
  bool gone = strip != texelFetch(tRows, ivec2(second, 2), 0).w || strip < 0.5
    || uTime - texelFetch(tRows, ivec2(first, 0), 0).w > b.w || t > b.w;
  if (gone) {
    gl_Position = vec4(0., 0., 2., 1.);
    return;
  }
  float q = position.y;
  vec3 p = flight(row, q);
  ivec2 link = ivec2(texelFetch(tRows, ivec2(row, 4), 0).xy);
  int before = link.y < 0 || texelFetch(tRows, ivec2(link.y, 2), 0).w != strip ? row : link.y;
  int after = link.x < 0 || texelFetch(tRows, ivec2(link.x, 2), 0).w != strip ? row : link.x;
  vec3 along = flight(after, q) - flight(before, q);
  vec3 across = flight(row, min(1., q + 0.07)) - flight(row, max(0., q - 0.07));
  vN = cross(along, across);
  vN = dot(vN, vN) > 1e-12 ? normalize(vN) : vec3(0., 1., 0.);
  vHeight = p.y;
  p.y = max(p.y, 0.02 + 0.02 * q);
  vAt = vec4(texelFetch(tRows, ivec2(row, 3), 0).w, q, t, t / b.w);
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
`;
export const sheetFragment = liquid + /* glsl */ `
varying vec3 vWorld, vN;
varying vec4 vAt;
varying float vHeight;
void main() {
  float s = vAt.x, q = vAt.y, t = vAt.z, life = vAt.w;
  if (vHeight < -0.02) discard;
  // The threads run up the sheet, the way it was drawn out.
  vec3 a = texture2D(uNoise, vec2(s * 0.72, q * 0.34 + s * 0.05)).rgb;
  vec3 b = texture2D(uNoise, vec2(s * 1.9 + 0.12 * a.g, q * 0.58 - 0.2 * t)).rgb;
  vec3 c = texture2D(uNoise, vec2(s * 4.6 + 0.2 * b.r, q * 1.5 - 0.5 * t)).rgb;
  // First in wide sheets, then in threads, at last only drops are left.
  float torn = smoothstep(0.12, 0.62, life);
  vec3 e = texture2D(uNoise, vec2(s * 9.5 + 0.3 * c.g, q * 3.6 - 0.9 * t)).rgb;
  float grain = 0.5 + mix(0.46, 0.2, torn) * (a.r - 0.5) + mix(0.36, 0.34, torn) * (b.g - 0.5)
    + mix(0.2, 0.52, torn) * (c.b - 0.5) + mix(0.06, 0.4, torn) * (e.r - 0.5);
  // It opens from the lip down and from its thin spots outwards.
  float open = grain - 0.26 - 0.36 * smoothstep(0.08, 1., life) * (0.5 + 0.6 * q)
    - 0.26 * smoothstep(0.7, 1., q) - 0.14 * smoothstep(0.05, 0.4, t);
  float aa = max(fwidth(open), 0.004);
  float cover = smoothstep(-aa, aa, open) * smoothstep(-0.02, 0.05, vHeight) * (1. - smoothstep(0.82, 1., life))
    * smoothstep(1., 2.6, distance(vWorld, cameraPosition)); // never across the lens
#ifdef MASK
  if (cover < 0.45) discard;
  gl_FragColor = vec4(0.);
  return;
#endif
  if (cover < 0.01) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.) N = -N;
  vec3 T = normalize(cross(vec3(0.01, 1., 0.02), N)), B = cross(N, T);
  vec2 r = (a.rg - 0.5) * 0.9 + (b.gb - 0.5) * 0.8 + (c.br - 0.5) * 0.45;
  // surface tension rolls every torn edge into a bead
  float bead = 1. - smoothstep(0., 0.09, open);
  N = normalize(N + T * (r.x * 0.9) + B * (r.y * 0.6) + V * 0.25 * bead);
  float nv = max(dot(N, V), 0.1);
  float thick = (0.05 + 0.11 * bead + 0.1 * a.b) / (1. + 2.4 * t) * (0.6 + 0.6 / nv);
  float white = clamp(0.06 + 0.62 * smoothstep(0.3, 1., q) * (0.4 + 0.6 * smoothstep(0.02, 0.3, t)) + 0.5 * bead * b.b + 0.55 * life + 0.35 * (1. - smoothstep(0., 0.16, vWorld.y))
    + 0.5 * (c.g - 0.5), 0., 1.);
  float lace = froth(b, c, white);
  float d = -(viewMatrix * vec4(vWorld, 1.)).z;
  vec3 col = shade(vWorld, N, d, thick, lace, 0.);
  col += mix(uHorizon, uZenith, 0.3) * 0.22 * bead * (1. - lace);
  gl_FragColor = vec4(col, cover * mix(0.82, 1., max(lace, bead)));
}
`;

// ---- fine spray and mist -------------------------------------------------------------
export const sprayVertex = /* glsl */ `
attribute vec4 place, drift;
uniform vec2 uSize;
uniform float uShutter;
varying float vA, vSeed;
varying vec2 vAxis;
void main() {
  vec4 eye = viewMatrix * vec4(place.xyz, 1.);
  vec3 v = mat3(viewMatrix) * drift.xyz;
  float d = max(0.1, -eye.z);
  float l = length(v.xy);
  float px = place.w * projectionMatrix[1][1] * uSize.y / d;
  float drawn = 1. + min(3., l * uShutter * 0.02 / place.w);
  vAxis = (l > 1e-3 ? v.xy / l : vec2(1., 0.)) * drawn;
  // below two pixels a drop fades instead of flickering
  float full = max(px, 1.6);
  vA = min(1., px / 1.6) * smoothstep(1.1, 2.6, d);
  vSeed = fract(place.w * 7919.);
  gl_PointSize = min(full * drawn, 90.);
  gl_Position = projectionMatrix * eye;
}
`;
export const sprayFragment = /* glsl */ `
uniform vec3 uZenith, uHorizon, uSunColor;
uniform float uNight;
varying float vA, vSeed;
varying vec2 vAxis;
void main() {
  float drawn = length(vAxis);
  vec2 axis = vAxis / drawn;
  vec2 q = vec2(1., -1.) * (gl_PointCoord * 2. - 1.);
  vec2 p = vec2(dot(q, axis), dot(q, vec2(-axis.y, axis.x)) * drawn);
  float r = dot(p, p);
  if (r > 1.) discard;
  float core = 1. - smoothstep(0., 0.5, length(p - vec2(0.16, 0.2)));
  vec3 c = mix(vec3(0.42, 0.68, 0.8), vec3(1.), 0.35 + 0.65 * core) * (0.6 * mix(uHorizon, uZenith, 0.35) + 0.34 * uSunColor);
  c += uSunColor * core * core * step(0.72, vSeed) * 0.9;
  gl_FragColor = vec4(c * (1. - 0.35 * uNight), vA * (1. - r) * 0.92);
}
`;

export const mistVertex = /* glsl */ `
attribute vec4 place, drift; // xyz size, age 0..1, strength, seed
uniform vec2 uSize;
varying vec2 vLife;
varying float vSeed;
void main() {
  vec4 eye = viewMatrix * vec4(place.xyz, 1.);
  float d = max(0.1, -eye.z);
  float life = drift.x;
  vLife = vec2(life, drift.y * smoothstep(0., 0.12, life) * (1. - smoothstep(0.3, 1., life)) * smoothstep(0.9, 2.4, d));
  vSeed = drift.z;
  gl_PointSize = vLife.y < 0.002 ? 0. : min(place.w * projectionMatrix[1][1] * uSize.y / d, 420.);
  gl_Position = projectionMatrix * eye;
}
`;
export const mistFragment = view + /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uHorizon, uSunColor;
uniform float uNight;
varying vec2 vLife;
varying float vSeed;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.;
  float r = dot(q, q);
  if (r > 1.) discard;
  float s = texture2D(uNoise, gl_PointCoord * 0.42 + vSeed * 7. + vLife.x * 0.12).r;
  float puff = (1. - r) * (1. - r) * smoothstep(0.26, 0.74, s + 0.24 * (1. - r));
  // no hard line where it meets the grass
  float soft = clamp((sceneDistance(gl_FragCoord.xy / uSize) - toDistance(gl_FragCoord.z)) * 2.2, 0., 1.);
  vec3 c = (0.72 * uHorizon + 0.3 * uSunColor) * vec3(0.88, 0.97, 1.) * (1. - 0.4 * uNight);
  gl_FragColor = vec4(c, puff * vLife.y * soft);
}
`;

// ---- the scene underneath ------------------------------------------------------------
export const behindFragment = view + /* glsl */ `
uniform sampler2D tScene;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(min(texture2D(tScene, vUv).rgb, vec3(12.)), sceneDistance(vUv));
}
`;
export const copyFragment = /* glsl */ `
uniform sampler2D tScene, tDepth;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(tScene, vUv);
  gl_FragDepth = texture2D(tDepth, vUv).x;
}
`;

// ---- the skin of water round the ball ------------------------------------------------------
export const coatVertex = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uBall, uTrail, uAxis;
uniform float uTime, uRadius, uCoat, uFling, uTurn;
varying vec3 vWorld, vN, vSkin;
varying float vDeep;
vec3 turned(vec3 p, float a) {
  float c = cos(a);
  return p * c + cross(uAxis, p) * sin(a) + uAxis * dot(uAxis, p) * (1. - c);
}
// Depth of the water out from the leather in the direction n. The lumps go
// round with the ball, the tail hangs back from where it is going.
float deep(vec3 n) {
  vec3 p = turned(n, -uTurn);
  vec3 w = textureLod(uNoise, p.xy * 0.23 + p.z * 0.31 + uTime * 0.11, 0.).rgb;
  vec3 v = textureLod(uNoise, p.zy * 0.47 - p.x * 0.4 - uTime * 0.17, 0.).rgb;
  float back = max(0., -dot(n, uTrail));
  float belt = 1. - pow(dot(n, uAxis), 2.);
  return uCoat * (0.012 + 0.05 * w.r + 0.03 * v.g + 0.3 * back * back * back * (0.7 + 0.6 * v.b) + 0.05 * uFling * belt * belt * v.r);
}
void main() {
  vec3 n = normalize(position);
  vec3 t = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), b = cross(t, n);
  vDeep = deep(n);
  vec3 p = n * (uRadius + vDeep);
  vec3 m = normalize(n + t * 0.09), k = normalize(n + b * 0.09);
  vN = normalize(cross(k * (uRadius + deep(k)) - p, m * (uRadius + deep(m)) - p));
  if (dot(vN, n) < 0.) vN = -vN;
  vSkin = turned(n, -uTurn);
  vWorld = uBall + p;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
}
`;
export const coatFragment = liquid + /* glsl */ `
uniform vec3 uAxis;
uniform float uCoat, uFling;
varying vec3 vWorld, vN, vSkin;
varying float vDeep;
void main() {
  if (vWorld.y < 0.) discard;
  vec3 p = normalize(vSkin);
  float lat = dot(p, uAxis);
  vec3 side = normalize(cross(uAxis, vec3(0.13, 1., 0.07))), up = cross(side, uAxis);
  // whole turns of a texture that repeats: no seam round the back
  float turn = atan(dot(p, up), dot(p, side)) / 6.2832;
  vec3 a = textureLod(uNoise, vec2(turn - 0.2 * uTime, lat * 0.62), 1.).rgb;
  vec3 b = textureLod(uNoise, vec2(turn * 2. + 0.3 * lat - 0.5 * uTime, lat * 1.5 + 0.1 * a.r), 1.).rgb;
  vec3 c = textureLod(uNoise, vec2(turn * 3. + 0.5 * lat - 0.8 * uTime, lat * 3.7 + 0.1 * b.g), 0.).rgb;
  // Where it gets thin the leather comes through.
  float open = 0.5 * a.r + 0.5 * b.g - 0.62 + 0.5 * smoothstep(0., 0.6, uCoat) + 2.2 * vDeep;
  if (open < 0.) discard;
  vec3 V = normalize(cameraPosition - vWorld), N = normalize(vN);
  if (dot(N, V) < 0.) N = -N;
  vec3 T = normalize(cross(uAxis, N) + 1e-4), B = cross(N, T);
  vec2 r = (a.rg - 0.5) * 0.7 + (b.gb - 0.5) * 0.7 + (c.br - 0.5) * 0.35;
  N = normalize(N + (T * r.x * 0.6 + B * r.y) * 0.8);
  float nv = max(dot(N, V), 0.1);
  float thick = min(0.4, vDeep * (0.7 + 0.7 / nv));
  float edge = 1. - smoothstep(0.05, 0.62, nv);
  float bead = 1. - smoothstep(0., 0.07, open);
  float streak = smoothstep(0.5, 0.7, 0.55 * b.r + 0.45 * c.g + 0.1 * uFling);
  float lace = clamp(froth(b, c, clamp(0.25 * edge + 3.4 * max(0., vDeep - 0.07) + 0.3 * bead, 0., 1.)) + streak * (0.12 + 0.2 * uFling), 0., 0.86);
  float d = -(viewMatrix * vec4(vWorld, 1.)).z;
  vec3 col = shade(vWorld, N, d, thick, lace, 0.);
  col += mix(uHorizon, uZenith, 0.35) * vec3(0.5, 0.85, 1.) * (0.34 * edge + 0.12 * bead) * (1. - lace);
  gl_FragColor = vec4(col, smoothstep(0., 0.05, open));
}
`;

// ---- the fin -----------------------------------------------------------------------------
export const finVertex = /* glsl */ `
attribute float beam;
uniform sampler2D uNoise;
uniform float uTime, uRise, uSwell, uLoad, uBurst, uBeat;
varying vec3 vWorld, vN;
varying vec2 vUv;
varying float vBeam;
#ifdef SCHOOL
uniform vec4 uSchool[2]; // x, z, heading, how far it is out of the water
#endif
void main() {
  vUv = uv;
  vBeam = beam;
  vec3 p = position, n = normal;
  float s = smoothstep(0.05, 1.3, p.y);
  float d = -p.x;
  // Bulges of water travel back over it and up the edge.
  vec3 w = texture2D(uNoise, vec2(d * 0.5 - uTime * 0.62, p.y * 0.36 + uTime * 0.17)).rgb - 0.5;
  p += n * (w.r * 0.075 + w.g * 0.03) * smoothstep(0., 0.2, beam);
  // The beat of the tail bends it. The tip follows half a beat later.
  float bend = sin(uBeat - 1.4 * p.y - 0.9 * d);
  p.z += (0.03 + 0.10 * s) * bend + s * w.b * 0.07;
  n.y -= n.z * s * 0.16 * bend;
  p.x += s * w.b * 0.05;
#ifdef SCHOOL
  vec4 c = uSchool[gl_InstanceID];
  p = (p + vec3(0.92, 0., 0.)) * vec3(0.46, 0.5, 0.62);
  p.y = p.y * c.w - 0.12 * (1. - c.w);
  float cs = cos(c.z), sn = sin(c.z);
  p.xz = c.xy + mat2(cs, sn, -sn, cs) * p.xz;
  n.xz = mat2(cs, sn, -sn, cs) * n.xz;
#else
  p.x = mix(-0.12, p.x, uRise);
  p.z *= mix(0.3, 1., uRise);
  p.y *= uRise * (1.45 - 0.45 * uRise) * (1. + 0.14 * uSwell);
  // Pressed against the gloves it bunches up and shudders.
  float load = uLoad * (0.86 + 0.14 * sin(uTime * 46.));
  p.x *= 1. - 0.15 * load;
  p.y *= 1. + 0.1 * load;
  p.z *= 1. + 0.55 * load;
  // It comes down as the loose water it is made of.
  p.y *= 1. - 0.75 * uBurst * uBurst;
  p.z *= 1. + 1.6 * uBurst;
#endif
  vN = mat3(modelMatrix) * n;
  vec4 world = modelMatrix * vec4(p, 1.);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
export const finFragment = liquid + /* glsl */ `
uniform float uBurst, uLoad;
varying vec3 vWorld, vN;
varying vec2 vUv;
varying float vBeam;
void main() {
  float y = vWorld.y;
  if (y < 0.) discard;
  // Water climbs the leading edge, is dragged back and runs off behind.
  vec2 run = vec2(vUv.x * 0.62 - uTime * 0.95, y * 0.42 + vUv.x * 0.16 + uTime * 0.2);
  vec3 a = texture2D(uNoise, run).rgb;
  vec3 b = texture2D(uNoise, run * vec2(2.2, 3.4) + 0.09 * a.gb - vec2(uTime * 0.5, 0.)).rgb;
  vec3 c = texture2D(uNoise, run * vec2(3.9, 8.2) + 0.12 * b.rg - vec2(uTime * 0.8, 0.)).rgb;
  // The trailing edge is where it comes apart.
  float back = smoothstep(0.62, 1., vUv.x);
  float open = a.r * 0.62 + b.g * 0.5 - 0.44 * back * back - 1.35 * uBurst + 0.12;
  if (open < 0.) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.) N = -N;
  vec3 T = normalize(cross(vec3(0., 1., 0.), N) + 1e-4), B = cross(N, T);
  vec2 r = (a.rg - 0.5) * 0.85 + (b.gb - 0.5) * 0.75 + (c.br - 0.5) * 0.4;
  N = normalize(N + (T * r.x + B * r.y) * 0.95);
  float nv = max(dot(N, V), 0.08);
  float d = -(viewMatrix * vec4(vWorld, 1.)).z;
  float thick = (0.09 + min(0.6, 3.1 * vBeam / (0.35 + 0.65 * nv))) * (0.66 + 0.68 * a.b);
  float edge = 1. - smoothstep(0.02, 0.24, min(vUv.x * 1.6, 1. - vUv.x));
  float foot = 1. - smoothstep(0.05, 0.44, y + 0.3 * (b.b - 0.5));
  // Threads of foam are drawn out along the flow, dense at the bow.
  vec2 lane = vec2(vUv.x * 0.5 - uTime * 1.25, y * 2.3 - vUv.x * 0.55);
  vec3 e = texture2D(uNoise, lane * vec2(0.55, 1.) + 0.05 * a.rg).rgb;
  vec3 f = texture2D(uNoise, lane * vec2(1.3, 2.6) + 0.05 * b.rg).rgb;
  float streak = smoothstep(0.52, 0.74, e.g * 0.55 + f.b * 0.45 + 0.13 * edge);
  float white = clamp(0.95 * foot + streak * (0.42 + 0.5 * edge) + 0.5 * back * b.r
    + 0.9 * uBurst + 0.4 * uLoad * a.g, 0., 1.);
  float lace = max(froth(b, c, white), 0.8 * streak * (0.35 + 0.65 * edge) * smoothstep(0.35, 0.7, c.r + 0.3 * edge));
  vec3 col = shade(vWorld, N, d, thick, lace, 0.);
  // a wet line of sky along its edges, so the shape reads at any distance
  float line = pow(1. - max(dot(normalize(vN), V), 0.) * 0.98, 5.);
  col += mix(uHorizon, uZenith, 0.35) * vec3(0.5, 0.85, 1.) * (0.34 * edge + 0.2 * line) * (1. - lace);
  gl_FragColor = vec4(col, smoothstep(0., 0.09, open) * smoothstep(0., 0.05, y));
}
`;
