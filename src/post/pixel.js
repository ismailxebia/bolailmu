import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { WaterPass } from './water.js';

// David Holland, https://www.davidhol.land/articles/3d-pixel-art-rendering/
// Keep perspective for the match and cutscenes. Stabilize the plane through
// the camera's subject, and cover both sides with a one-texel guard band.
export function pixelGrid(width, height) {
  const scale = Math.max(1, Math.round(Math.max(width, height) / 720));
  return { scale, width: Math.ceil(width / scale) + 2, height: Math.ceil(height / scale) + 2 };
}

export function snapView(camera, focus, grid, output, offset) {
  camera.updateMatrixWorld();
  const view = camera.matrixWorldInverse.elements;
  const z = Math.max(camera.near, -(view[2] * focus.x + view[6] * focus.y + view[10] * focus.z + view[14]));
  const projection = camera.projectionMatrix.elements;
  const pitch = 2 * z * grid.scale / (projection[5] * output.y);
  const x = -view[12] / pitch, y = -view[13] / pitch;
  const dx = x - Math.round(x), dy = y - Math.round(y);
  offset.set(dx, dy);
  const basis = camera.matrixWorld.elements;
  for (let i = 0; i < 3; i++) {
    camera.position.setComponent(i, camera.position.getComponent(i) - pitch * (basis[i] * dx + basis[4 + i] * dy));
  }
  projection[0] *= output.x / (grid.width * grid.scale);
  projection[5] *= output.y / (grid.height * grid.scale);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
}

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
const VIEW = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform mat4 uInvProj;
  uniform vec2 uStep;
  vec3 viewPoint(vec2 uv) {
    vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).r * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
`;

// Derive a normals texture from the nearer of each pair of depth differences.
// No second draw of skinned meshes, blades, shadows or planar reflections.
const NORMALS = VIEW + /* glsl */ `
  vec3 slope(vec3 p, vec2 d) {
    vec3 a = viewPoint(vUv + d) - p, b = p - viewPoint(vUv - d);
    return abs(a.z) < abs(b.z) ? a : b;
  }
  void main() {
    vec3 p = viewPoint(vUv);
    vec3 n = cross(slope(p, vec2(uStep.x, 0.0)), slope(p, vec2(0.0, uStep.y)));
    n *= inversesqrt(max(dot(n,n), 1e-16));
    gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
  }
`;

const PAINT = VIEW + /* glsl */ `
  #include <tonemapping_pars_fragment>
  uniform sampler2D tScene, tNormals, tNoise;
  uniform mat4 uWorld;
  uniform vec3 uSunView, uSunColor, uShadowTint, uHighTint, uLift;
  uniform float uTime, uNight, uSaturation;
  #ifdef LIGHT_SHAFTS
    uniform sampler2D tShadow;
    uniform mat4 uShadowMatrix;
    uniform vec3 uSliceAxis;
  #endif
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  vec3 normalAt(vec2 uv) { return texture2D(tNormals, uv).rgb * 2.0 - 1.0; }
  bool solid(float tag) { return tag > 0.511 && tag < 0.997; }

  // Use the background side for the dark silhouette, preserving the shape
  // of thin objects such as boots and the ball. Keep only the sun-facing
  // half of a convex crease. Terrain, grass and sky cannot draw interior ink.
  void edge(vec2 dir, vec3 p, vec3 n, float tag, inout vec2 lines) {
    vec2 uv = vUv + dir * uStep;
    float other = texture2D(tScene, uv).a;
    if (!solid(other)) return;
    vec3 q = viewPoint(uv);
    float gap = q.z - p.z;
    float tol = max(0.024, -q.z * uStep.y * uInvProj[1][1] * 4.5);
    if (gap > tol || (!solid(tag) && gap > -0.01)) {
      lines.x = max(lines.x, 1.0 - smoothstep(44.0, 100.0, -q.z));
    } else if (solid(tag) && gap > -tol) {
      if (other > tag + 0.004) lines.x = max(lines.x, 0.38);
      vec3 m = normalAt(uv);
      vec3 turn = cross(n, m);
      float convex = dot(turn, vec3(-dir.y, dir.x, 0.0));
      float lit = dot(n, uSunView);
      if (convex > 0.23 && lit > max(0.08, dot(m, uSunView)) && dot(n,m) > -0.1)
        lines.y = max(lines.y, smoothstep(0.23, 0.65, convex) * lit);
    }
  }

  // Parallel light-aligned slices, sampled directly from the existing VSM.
  // Fade intersections against a single softened depth per output texel.
  float shafts(vec3 ray, float depth) {
    #ifdef LIGHT_SHAFTS
      float viewRate = max(dot(ray, uSliceAxis), 0.15);
      float slice = dot(uWorld[3].xyz, uSliceAxis) / 5.0;
      vec3 origin = (uShadowMatrix * uWorld[3]).xyz;
      vec3 delta = mat3(uShadowMatrix) * ray;
      float sum = 0.0;
      for (int i = 0; i < 8; i++) {
        float d = (1.0 + float(i) - fract(slice)) * 5.0 / viewRate;
        vec3 coord = origin + delta * d;
        float fade = smoothstep(0.0, 5.0, depth - d) * smoothstep(0.0, 5.0, d);
        float lit = smoothstep(-0.006, 0.006, texture2D(tShadow, coord.xy).r - coord.z);
        sum += lit * fade;
      }
      return sum * 0.125;
    #else
      return 0.0;
    #endif
  }

  void main() {
    vec4 src = texture2D(tScene, vUv);
    vec3 p = viewPoint(vUv);
    vec3 n = normalAt(vUv);
    vec2 lines = vec2(0.0);
    edge(vec2(1,0), p, n, src.a, lines);
    edge(vec2(-1,0), p, n, src.a, lines);
    edge(vec2(0,1), p, n, src.a, lines);
    edge(vec2(0,-1), p, n, src.a, lines);

    vec3 world = (uWorld * vec4(p, 1.0)).xyz;
    vec3 ray = mat3(uWorld) * (p / -p.z);
    vec3 c = max(src.rgb, 0.0);
    float lum = dot(c, LUMA);
    float sun = 1.0 - uNight;
    // A slowly drifting canopy of cloud shadow fixed to world coordinates.
    float cloud = texture2D(tNoise, world.xz * 0.009 + vec2(0.0018, 0.0004) * uTime).r;
    float shade = smoothstep(0.58, 0.69, cloud) * sun * (1.0 - smoothstep(45.0, 90.0, -p.z));
    c *= mix(uShadowTint, uHighTint, smoothstep(0.02, 0.62, lum));
    c *= mix(vec3(1.0), vec3(0.72, 0.81, 0.95), shade);
    c += uLift * (1.0 - smoothstep(0.0, 0.30, lum));
    c = max(mix(vec3(dot(c,LUMA)), c, uSaturation), 0.0);
    if (solid(src.a)) {
      float light = dot(n, uSunView);
      c *= 0.88 + 0.09 * smoothstep(-0.14, -0.03, light) + 0.10 * smoothstep(0.48, 0.56, light);
    }
    #ifdef LIGHT_SHAFTS
      if (sun > 0.01) {
        float z = -p.z;
        vec2 d = uStep * 2.0;
        float blur = -0.25 * (viewPoint(vUv + d).z + viewPoint(vUv - d).z +
                                viewPoint(vUv + vec2(d.x, -d.y)).z + viewPoint(vUv + vec2(-d.x, d.y)).z);
        float light = shafts(ray, z + clamp(blur - z, -1.0, 1.0) * 0.5);
        c += uSunColor * light * sun * (0.018 + 0.034 * (1.0 - abs(uSunView.y)));
      }
    #endif

    // Output is display-encoded here. Presentation is a nearest copy only.
    c = sRGBTransferOETF(vec4(TONEMAP(c), 1.0)).rgb;
    vec2 v = vUv - 0.5;
    c *= 1.0 - (0.12 + 0.2 * uNight) * dot(v,v);
    float l = dot(LUMA, c);
    float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5;
    // Distinct value ramps, with a smaller step for dark areas at night.
    float levels = mix(13.0, 19.0, uNight);
    float ramp = floor(l * levels + 0.5 + grain * (0.10 + uNight * 0.38)) / levels;
    c += (ramp - l) * 0.82;
    c += vec3(1.0, 0.91, 0.60) * lines.y * 0.24;
    vec3 ink = vec3(0.048, 0.062, 0.142) + c * vec3(0.18, 0.20, 0.29);
    c = mix(c, ink, lines.x * 0.86);
    gl_FragColor = vec4(floor(clamp(c, 0.0, 1.0) * 31.0 + 0.5) / 31.0, 1.0);
  }
`;

const PRESENT = /* glsl */ `
  uniform sampler2D tPixels;
  uniform vec2 uOutput, uOffset;
  uniform float uScale;
  void main() {
    vec2 size = vec2(textureSize(tPixels, 0));
    vec2 texel = (gl_FragCoord.xy - 0.5 * uOutput) / uScale + 0.5 * size + uOffset;
    gl_FragColor = texelFetch(tPixels, ivec2(floor(texel)), 0);
  }
`;

export function createPixelRenderer(renderer, scene, camera, quality, env, shared, type) {
  const output = renderer.getDrawingBufferSize(new THREE.Vector2());
  const opts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
  const target = new THREE.WebGLRenderTarget(1, 1, {
    ...opts, type, depthBuffer: true, depthTexture: new THREE.DepthTexture(1, 1),
  });
  const flooded = target.clone(); // the same picture with the water in it
  const water = new WaterPass(camera, quality, shared, type);
  const normals = new THREE.WebGLRenderTarget(1, 1, opts);
  const pixels = new THREE.WebGLRenderTarget(1, 1, opts);
  const s = env.state;
  const u = {
    tScene: { value: target.texture }, tDepth: { value: target.depthTexture },
    tNormals: { value: normals.texture }, tPixels: { value: pixels.texture },
    tNoise: shared.uNoise, uTime: shared.uTime,
    uWorld: { value: camera.matrixWorld }, uInvProj: { value: camera.projectionMatrixInverse },
    uStep: { value: new THREE.Vector2() }, uOutput: { value: output },
    uScale: { value: 1 }, uOffset: { value: new THREE.Vector2() },
    uSunView: { value: new THREE.Vector3() }, uSunColor: { value: s.sunColor },
    uShadowTint: { value: s.shadowTint }, uHighTint: { value: s.highTint }, uLift: { value: s.lift },
    uNight: { value: 0 }, uSaturation: { value: 1 }, toneMappingExposure: { value: 1 },
    tShadow: { value: null }, uShadowMatrix: { value: env.sun.shadow.matrix },
    uSliceAxis: { value: new THREE.Vector3() },
  };
  const make = (fragmentShader, defines = {}) => new THREE.ShaderMaterial({
    uniforms: u, vertexShader: VERT, fragmentShader, defines,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const shafts = quality.tier !== 'low' && quality.shadowType === 'vsm';
  const tone = renderer.toneMapping === THREE.AgXToneMapping ? 'AgXToneMapping'
    : renderer.toneMapping === THREE.NeutralToneMapping ? 'NeutralToneMapping' : 'ACESFilmicToneMapping';
  const normalMat = make(NORMALS);
  const paint = make(PAINT, { TONEMAP: tone, ...(shafts ? { LIGHT_SHAFTS: 1 } : {}) });
  const present = make(PRESENT);
  const quad = new FullScreenQuad(normalMat);
  const position = new THREE.Vector3();
  const projection = new THREE.Matrix4();
  let grid;
  function setSize() {
    renderer.getDrawingBufferSize(output);
    grid = pixelGrid(output.x, output.y);
    for (const buffer of [target, flooded, normals, pixels]) buffer.setSize(grid.width, grid.height);
    u.uStep.value.set(1 / grid.width, 1 / grid.height);
    u.uScale.value = grid.scale;
  }
  setSize();
  function draw(mat, buffer) {
    renderer.setRenderTarget(buffer);
    quad.material = mat;
    quad.render(renderer);
  }
  return {
    style: 'pixel', target, setSize,
    get scale() { return grid.scale; },
    render(dt, focus) {
      position.copy(camera.position);
      projection.copy(camera.projectionMatrix);
      try {
        snapView(camera, focus, grid, output, u.uOffset.value);
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        const wet = water.active;
        if (wet) water.render(renderer, flooded, target);
        u.tScene.value = (wet ? flooded : target).texture;
        u.tDepth.value = (wet ? flooded : target).depthTexture;
        u.uSunView.value.copy(s.sunDir).transformDirection(camera.matrixWorldInverse);
        u.uNight.value = s.night;
        u.uSaturation.value = s.saturation;
        u.toneMappingExposure.value = renderer.toneMappingExposure;
        if (shafts) {
          u.tShadow.value = env.sun.shadow.map?.texture;
          const axis = camera.getWorldDirection(u.uSliceAxis.value);
          axis.addScaledVector(s.sunDir, -axis.dot(s.sunDir)).normalize();
        }
        draw(normalMat, normals);
        draw(paint, pixels);
        draw(present, null);
      } finally {
        camera.position.copy(position);
        camera.projectionMatrix.copy(projection);
        camera.projectionMatrixInverse.copy(projection).invert();
        camera.updateMatrixWorld();
        renderer.setRenderTarget(null);
      }
    },
    dispose() {
      for (const resource of [target, flooded, water, normals, pixels, normalMat, paint, present, quad]) resource.dispose();
    },
  };
}
