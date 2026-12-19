// Drawn directly over the finished sRGB frame. Work in display colours
// and premultiplied alpha, keeping the field visible around the rip.
export const cutVertex = /* glsl */ `
varying vec2 vScreen;
void main() {
  // Shade just the top half of the canvas, above the kick and water.
  vScreen = vec2(uv.x, (1. - uv.y) * 0.5);
  gl_Position = vec4(position.x, uv.y, 0., 1.);
}
`;

export const cutFragment = /* glsl */ `
uniform sampler2D uPortrait, uTitle, uNoise;
uniform float uProgress, uAspect, uLeft;
uniform bool uWide;
varying vec2 vScreen;

const vec3 ice = vec3(0.19, 0.91, 1.);
const vec3 ink = vec3(0.003, 0.035, 0.108);

void main() {
  float t = uProgress;
  float open = smoothstep(0., 0.115, t);
  float close = smoothstep(0.89, 1., t);
  float slam = smoothstep(0.05, 0.17, t);
  float pop = 1. - smoothstep(0., 0.095, abs(t - 0.17));

  // A tapered slash skims the upper corner, widening towards the goal.
  // Only the eyes and the ribbon flip with the direction of the shot.
  vec2 p = vScreen;
  p.x = mix(p.x, 1. - p.x, uLeft);
  float retreat = smoothstep(0.79, 1., t);
  float height = uWide ? 0.217 : 0.203;
  vec2 eye = uWide ? vec2(0.755, 0.196) : vec2(0.55, 0.186);
  float center = eye.y - (p.x - eye.x) * (uWide ? 0.126 : 0.072);
  float tip = (uWide ? 0.43 : -0.38) + retreat * 1.43;
  float spread = smoothstep(tip, tip + 0.245, p.x);
  float span = mix(0.67, 1., open) * mix(0.43, 0.94, spread);
  float x = (p.x - eye.x) * uAspect / height;
  float y = abs(p.y - center) / height - 0.49 * span;
  float inkFade = smoothstep(tip, tip + 0.1, p.x);
  y += (1. - spread) * 0.19;
  // Shear the fine grain along the tear, pulling loose cyan splinters
  // from the broad silhouette without drawing a veil over the pitch.
  float path = x + (p.y > center ? 1.84 : -1.71) * y;
  vec3 coarse = texture2D(uNoise, vec2(path * 0.72, 0.73)).rgb - 0.5;
  vec3 fine = texture2D(uNoise, vec2(path * 2.9 - t * 0.1, 0.73) + coarse.gb * 0.32).rgb - 0.5;
  float cut = y + coarse.r * 0.118 + fine.b * 0.065 + fine.g * 0.023;
  float aa = max(fwidth(y), 0.0008);
  float inside = 1. - smoothstep(-aa, aa, cut);

  // Fragments and slanting trails race along the exposed edge.
  vec3 streak = texture2D(uNoise, vec2(x * 0.37 + t * 1.65, y * 17. + 0.035 * x)).rgb;
  float halo = 1. - smoothstep(0., 0.17, abs(cut));
  float sparks = smoothstep(0.66, 0.88, streak.b + 0.21 * fine.b) * halo;
  sparks *= smoothstep(-0.13, -0.025, cut);
  float paper = abs(cut + fine.g * 0.023);
  float border = 1. - smoothstep(0.014, 0.033 + aa, paper);
  float fibers = 1. - smoothstep(0.001, 0.004 + aa, abs(cut - 0.029 + 0.047 * coarse.g + 0.021 * fine.r));
  float spark = 1. - smoothstep(0., 0.19, abs(x - (t * 2.15 - 1.) * uAspect / height));
  float burn = 1. - open + close + 0.55 * pop + spark;
  float rim = 1. - smoothstep(0.004, 0.014 + aa, abs(cut));
  vec3 spray = mix(vec3(0.016, 0.3, 0.95), ice, streak.r);
  vec3 energy = spray * (border + 0.24 * halo * (0.6 + burn) + fibers * 0.9);
  energy += ice * sparks * (1.4 + burn) + vec3(0.96, 1., 1.) * rim * (1. + burn);
  float shade = min(1., 0.54 * halo + border + sparks);
  vec4 layer = vec4(ink * shade, shade);

  // Keep the brow and eyes visible even on tall screens. The tiny push
  // into the illustration follows the physical camera's dolly.
  float scale = (uWide ? min(0.424 * uAspect, 0.86) : min(0.7, 0.73 * uAspect)) * (1. + 0.042 * t);
  vec2 photo = vec2(0.62, 0.455) + (p - eye) * vec2(uAspect / 3., 1.) / scale;
  vec3 face = texture2D(uPortrait, vec2(photo.x, 1. - photo.y)).rgb;
  layer = mix(layer, vec4(face, 1.), inside);
  layer.rgb += energy;
  layer *= inkFade;

  // The die-cut wordmark lands below the eyes. A highlight follows its
  // bevel, with a quick overshoot when the lettering comes to rest.
  float opacity = smoothstep(0.045, 0.125, t) * (1. - smoothstep(0.81, 0.93, t));
  float width = uWide ? min(0.315, 0.56 / uAspect) : min(0.79, 0.411 / uAspect);
  width *= 0.68 + 0.32 * slam + 0.045 * pop + t * 0.008;
  vec2 size = vec2(width, width * uAspect / 3.);
  vec2 origin = uWide ? vec2(mix(0.8, 0.2, uLeft), 0.338) : vec2(0.5, 0.318);
  origin.y += 0.022 * (1. - slam);
  vec2 logo = (vScreen - origin) / size + 0.5;
  // Explicit gradients keep the mip level stable across the panel boundary.
  vec2 uv = vec2(logo.x, 1. - logo.y);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  if (opacity > 0. && all(greaterThan(logo, vec2(0.))) && all(lessThan(logo, vec2(1.)))) {
    vec4 type = textureGrad(uTitle, uv, dx, dy);
    vec2 margin = min(uv, 1. - uv);
    type *= smoothstep(0.008, 0.032, min(margin.x * 3., margin.y));
    float ray = abs(logo.x + (logo.y - 0.5) * 0.135 - (t - 0.24) * 2.6);
    float polish = 1. - smoothstep(0., 0.088, ray);
    type.rgb += vec3(0.87, 0.98, 1.) * polish * smoothstep(0.18, 0.78, type.g) * 0.6;
    layer = layer * (1. - type.a * opacity) + type * opacity;
  }
  gl_FragColor = layer * (1. - smoothstep(0.954, 1., t));
}
`;
