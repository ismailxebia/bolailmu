// GLSL shared by the ground plane and the grass blades so both agree on
// colour, field markings and wear. GSAMPLE is defined per stage (vertex
// shaders must sample mip 0 explicitly).

export const GROUND_PARS = /* glsl */ `
uniform sampler2D uNoise;
#ifndef QUAKE_PROFILE
uniform vec4 uQuake;
#endif
uniform sampler2D uParkMap;
uniform vec4 uParkRect;
uniform vec4 uField;   // halfLength, halfWidth, lineHalf, centerCircleR
uniform vec4 uField2;  // penaltyDepth, penaltyHalfW, goalAreaDepth, goalAreaHalfW
uniform vec4 uField3;  // penaltySpot, arcR, cornerR, spotR
uniform vec3 uGrassDeep;
uniform vec3 uGrassMid;
uniform vec3 uGrassLight;
uniform vec3 uGrassDry;
uniform vec3 uGrassCool;
uniform vec3 uDirt;
uniform vec3 uLineColor;
uniform sampler2D uTrail;
uniform vec4 uTrailRect;  // x0, z0, 1/width, 1/depth of the trampling field
uniform vec4 uChargePath, uChargeBurn;
uniform float uChargeBend;
uniform vec4 uScorch;    // Fire Tornado xz, char, heat
uniform vec4 uActor;      // player x, z, radius, strength (soft contact shade)
uniform vec4 uRiver;      // river centre line: z, meander amplitude, wave number, phase
uniform vec4 uRiver2;     // water half width, cut half width (no ground / grass), enabled, -
uniform vec4 uLineStyle;  // hand-drawn lines: wobble (m), patchiness 0..1, -, -

float g_sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// A river (optional, see uRiver2.z) meanders along x. Signed distance to the
// edge of the cut it makes in the ground (negative = over the water / banks).
float riverCenterZ(float x) {
  return uRiver.x + uRiver.y * sin(x * uRiver.z + uRiver.w);
}
float riverDist(vec2 p) {
  if (uRiver2.z < 0.5) return 1e3;
  float slope = uRiver.y * uRiver.z * cos(p.x * uRiver.z + uRiver.w);
  return abs(p.y - riverCenterZ(p.x)) * inversesqrt(1.0 + slope * slope) - uRiver2.y;
}

// Signed distance to the painted field markings (negative = on paint).
float fieldLineDist(vec2 p) {
  // hand-limed lines (kampung) wander a little
  p += (GSAMPLE(uNoise, p * 0.045).rg - 0.5) * uLineStyle.x;
  float hl = uField.x;
  float hw = uField.y;
  vec2 a = abs(p);
  float d = abs(g_sdBox(p, vec2(hl, hw)));
  d = min(d, length(vec2(p.x, max(a.y - hw, 0.0))));
  d = min(d, abs(length(p) - uField.w));
  d = min(d, abs(g_sdBox(vec2(a.x - (hl - uField2.x * 0.5), p.y), vec2(uField2.x * 0.5, uField2.y))));
  d = min(d, abs(g_sdBox(vec2(a.x - (hl - uField2.z * 0.5), p.y), vec2(uField2.z * 0.5, uField2.w))));
  vec2 ps = vec2(a.x - (hl - uField3.x), p.y);
  float arc = abs(length(ps) - uField3.y);
  if (a.x > hl - uField2.x) arc = 1e3;
  d = min(d, arc);
  float corner = abs(length(a - vec2(hl, hw)) - uField3.z);
  if (a.x > hl || a.y > hw) corner = 1e3;
  d = min(d, corner);
  d -= uField.z;
  d = min(d, length(p) - uField3.w);
  d = min(d, length(ps) - uField3.w * 0.8);
  return d;
}

// worn-away stretches of a hand-limed line
float lineFade(vec2 p) {
  return mix(1.0, smoothstep(0.32, 0.62, GSAMPLE(uNoise, p * 0.09 + vec2(0.31, 0.77)).b), uLineStyle.y);
}

vec4 parkSample(vec2 p) {
  return GSAMPLE(uParkMap, (p - uParkRect.xy) * uParkRect.zw);
}

// The same broken burn edge runs through the turf and the blade roots.
// Sample only in the small active footprint, after line paint and wetness.
vec3 scorchTurf(vec3 base, vec2 p, float tip, float wetness, out float burn) {
  burn = 0.0;
  if (uScorch.z <= 0.0 && uChargeBurn.z <= 0.0) return base;
  vec2 d = p - uScorch.xy;
  float r2 = dot(d,d);
  vec2 q = p - uChargePath.xy;
  float along = clamp(dot(q, uChargePath.zw), 0.0, uChargeBurn.x);
  vec2 delta = q - uChargePath.zw * along
    - vec2(uChargePath.w, -uChargePath.z) * (uChargeBend * along * along);
  float lane2 = dot(delta,delta);
  bool volley = uScorch.z > 0.0 && r2 < 5.29;
  bool dash = uChargeBurn.z > 0.0 && lane2 < 0.64;
  if (!volley && !dash) return base;

  vec3 ash = GSAMPLE(uNoise, p * 0.79).rgb;
  float hot = 0.0;
  if (volley) {
    float r = sqrt(r2) + 0.66 * (ash.r - 0.5) + 0.24 * (ash.g - 0.5);
    burn = (1.0 - smoothstep(1.07, 1.87, r)) * uScorch.z;
    hot = smoothstep(0.34,0.94,r) * (1.0 - smoothstep(1.12,1.79,r)) * uScorch.w;
  }
  if (dash) {
    float edge = sqrt(lane2) + 0.39 * (ash.r - 0.5) + 0.18 * (ash.g - 0.5);
    float lane = 1.0 - smoothstep(0.19, 0.51, edge);
    float fuel = 0.43 * along / max(0.1, uChargeBurn.x) + 0.57 * ash.b;
    float dying = smoothstep(0.32, 0.92, uChargeBurn.y);
    float glow = 1.0 - smoothstep(0.10 + 0.5*fuel, 0.55 + 0.50*fuel, dying);
    burn = max(burn, lane * uChargeBurn.z * (1.0 - 0.62 * wetness));
    hot = max(hot, lane * glow * uChargeBurn.w * 1.62);
  }
  hot *= 1.0 - wetness * 0.83;
  vec3 charred = mix(vec3(0.022,0.011,0.009), vec3(0.14,0.055,0.014), ash.g);
  vec3 c = mix(base, charred, burn * 0.95);
  float ember = smoothstep(0.51,0.82,ash.b + tip * 0.20) * hot;
  return c + vec3(0.35,0.050,0.002) * hot + vec3(1.18,0.20,0.009) * ember;
}

vec3 scorchTurf(vec3 base, vec2 p, float tip, float wetness) {
  float burn;
  return scorchTurf(base, p, tip, wetness, burn);
}

// Painterly grass albedo: noise patches + worn dirt + baked AO. Sunlit grass
// stays fairly even (light/yellow variation only) so that the dark areas on
// the pitch read as real tree shadows, not as colour blotches.
vec3 grassAlbedo(vec2 p, out float wear, out vec4 pm) {
  #ifndef QUAKE_PROFILE
    vec2 offset = p - uQuake.xy;
    if (uQuake.w > 0. && dot(offset,offset) < 4.14*4.14) discard;
  #endif
  vec4 n1 = GSAMPLE(uNoise, p * 0.0141);
  vec4 n2 = GSAMPLE(uNoise, p * 0.0437 + vec2(0.37, 0.11));
  vec4 n3 = GSAMPLE(uNoise, p * 0.149 + vec2(0.71, 0.53));
  pm = parkSample(p);
  float t1 = smoothstep(0.28, 0.72, n1.r * 0.6 + n2.g * 0.4);
  vec3 c = mix(mix(uGrassDeep, uGrassMid, 0.75 - 0.45 * pm.b), uGrassMid, t1);
  float t2 = smoothstep(0.46, 0.8, n2.r * 0.55 + n3.b * 0.45);
  c = mix(c, uGrassLight, t2 * 0.75);
  c = mix(c, uGrassDry, smoothstep(0.58, 0.85, n1.a) * (0.3 + 0.5 * pm.b));
  c = mix(c, uGrassCool, smoothstep(0.55, 0.85, n1.b) * 0.3);
  c *= 0.93 + 0.14 * n3.g;
  float w = pm.g * (0.55 + 0.9 * n3.r) * (0.75 + 0.5 * n2.a);
  w = smoothstep(0.3, 0.8, w);
  wear = w;
  c = mix(c, uDirt * (0.8 + 0.4 * n2.b), w * 0.7);
  // alpha of the map = where grass grows at all; elsewhere packed bare earth
  float bare = 1.0 - pm.a;
  c = mix(c, uDirt * (0.74 + 0.4 * n2.b) * mix(vec3(1.0), vec3(1.06, 0.97, 0.9), n3.g), bare);
  wear = max(wear, bare);
  c *= mix(0.55, 1.0, pm.r);
  return c;
}

// Trampling written by the player and the ball: rg = push direction * amount,
// b = amount (decays as grass springs back), a = wetness.
vec4 trailSample(vec2 p) {
  vec2 uv = (p - uTrailRect.xy) * uTrailRect.zw;
  if (uTrailRect.z <= 0.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return GSAMPLE(uTrail, uv);
}

// soft darkening around the player's feet (blades and ground agree)
float actorShade(vec2 p) {
  vec2 d = (p - uActor.xy) / max(uActor.z, 1e-3);
  return 1.0 - uActor.w * exp(-dot(d, d));
}
`;

export const GRASS_MASK_PARS = /* glsl */ `
#define MAX_NOGRASS 8
uniform vec4 uNoGrass[MAX_NOGRASS];
uniform int uNoGrassCount;
float grassMask(vec2 p) {
  float m = 1.0;
  for (int i = 0; i < MAX_NOGRASS; i++) {
    if (i >= uNoGrassCount) break;
    vec4 r = uNoGrass[i];
    if (p.x > r.x && p.x < r.z && p.y > r.y && p.y < r.w) m = 0.0;
  }
  return m;
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;
