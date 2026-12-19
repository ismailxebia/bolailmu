import * as THREE from 'three';

// Distant blue mountains behind the kampung: a volcano and a ridge of low
// hills, drawn as hazy silhouettes that take the sky's horizon colour at the
// base (aerial perspective) and follow the time of day. Seen from the low and
// free cameras, above the roofs and the bamboo.

const VERT = /* glsl */ `
uniform vec3 uSunDir;
varying float vH;
varying float vShade;
varying float vDist;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vH = position.y;
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vShade = clamp(dot(n, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
  vDist = length(wp.xz - cameraPosition.xz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const FRAG = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunColor;
uniform vec3 uBase;
uniform float uTop;
uniform float uNight;
uniform float uHaze;
varying float vH;
varying float vShade;
varying float vDist;
void main() {
  float h = clamp(vH / uTop, 0.0, 1.0);
  vec3 lit = uBase * mix(0.62, 1.12, vShade) + uSunColor * 0.05 * vShade;
  lit = mix(lit, lit * vec3(0.32, 0.38, 0.55), uNight);
  // haze: thick at the foot, thinner up the slopes, more for far ranges
  float haze = clamp(uHaze * (0.95 - 0.55 * pow(h, 0.7)), 0.0, 0.97);
  vec3 col = mix(lit, uHorizon * mix(1.0, 0.96, h), haze);
  gl_FragColor = vec4(col, 1.0);
}
`;

function volcano(R, H, seed) {
  const rings = 26;
  const segs = 72;
  const pos = [];
  const idx = [];
  const n = (a, k) => Math.sin(a * k + seed) * 0.5 + Math.sin(a * k * 2.3 + seed * 1.7) * 0.3 + Math.sin(a * k * 5.1 + seed * 0.3) * 0.2;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings; // 0 = summit, 1 = foot
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      // concave profile, a small crater at the top, gullies down the flanks
      const r = R * (0.03 + 0.97 * t);
      let h = H * Math.pow(1 - t, 1.75);
      h *= 1 + 0.08 * n(a, 3) * t + 0.05 * Math.sin(a * 23 + seed) * t * (1 - t) * 4;
      if (t < 0.04) h -= H * 0.025 * (1 - t / 0.04);
      pos.push(Math.cos(a) * r, Math.max(0, h) - 4, Math.sin(a) * r * 0.75);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j;
      const b = i * segs + ((j + 1) % segs);
      const c = (i + 1) * segs + j;
      const d = (i + 1) * segs + ((j + 1) % segs);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ridge(x0, x1, z, H, seed) {
  const pos = [];
  const idx = [];
  const N = 120;
  for (let i = 0; i <= N; i++) {
    const x = x0 + ((x1 - x0) * i) / N;
    const u = x * 0.004;
    const h = H * (0.55 + 0.25 * Math.sin(u * 3.1 + seed) + 0.15 * Math.sin(u * 7.3 + seed * 2) + 0.08 * Math.sin(u * 17 + seed * 3));
    pos.push(x, -4, z + 30, x, h * 0.6, z + 8, x, h, z);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 3;
    const b = (i + 1) * 3;
    idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createBackdrop(env, shared) {
  const group = new THREE.Group();
  group.name = 'mountains';
  const mk = (geo, base, top, haze) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uHorizon: env.skyUniforms.uHorizon,
        uZenith: env.skyUniforms.uZenith,
        uSunColor: env.skyUniforms.uSunColor,
        uSunDir: env.skyUniforms.uSunDir,
        uNight: shared.uNight,
        uBase: { value: new THREE.Color(base) },
        uTop: { value: top },
        uHaze: { value: haze },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = -5;
    m.frustumCulled = false;
    return m;
  };
  const v = mk(volcano(420, 150, 1.3), '#5f7590', 150, 0.78);
  v.position.set(-90, 0, -720);
  group.add(v);
  const v2 = mk(volcano(300, 95, 4.1), '#61788e', 95, 0.84);
  v2.position.set(260, 0, -680);
  group.add(v2);
  group.add(mk(ridge(-900, 900, -470, 46, 2.2), '#557064', 46, 0.62));
  group.add(mk(ridge(-900, 900, -560, 70, 5.7), '#5a6f80', 70, 0.72));
  return group;
}
