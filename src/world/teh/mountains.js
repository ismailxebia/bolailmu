import * as THREE from 'three';

// Ranges around the estate: three rings of ridges, each further, higher and
// bluer, and two volcanoes behind the far hill (one with a broken crater
// rim). Shaded per pixel: forest texture and gullies from noise, the sun side
// lit, the far side in cool shadow, aerial haze thick at the foot (where the
// sea of cloud lies) and thinner up the slopes, the skyline catching the light.

const VERT = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const FRAG = /* glsl */ `
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uNight;
uniform sampler2D uNoise;
uniform vec3 uBase;
uniform float uHaze;
uniform float uSea;
varying vec3 vW;
varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  vec2 q = vW.xz * 0.004 + vW.y * 0.002;
  float f = texture2D(uNoise, q).r * 0.6 + texture2D(uNoise, q * 3.7 + 0.3).g * 0.4;
  float gully = texture2D(uNoise, vec2(atan(vW.x, -vW.z) * 6.0, vW.y * 0.004)).b;
  vec3 base = uBase * (0.8 + 0.4 * f) * mix(0.85, 1.1, gully);
  float sunL = clamp(dot(n, normalize(uSunDir)), 0.0, 1.0);
  vec3 lit = base * (0.42 + 0.9 * sunL) + uSunColor * 0.04 * sunL;
  lit = mix(lit, lit * vec3(0.3, 0.36, 0.52), uNight);
  float dist = length(vW.xz - cameraPosition.xz);
  float h = clamp((vW.y - uSea) / 380.0, 0.0, 1.0);
  float haze = clamp(uHaze * (1.0 - 0.6 * pow(h, 0.6)) * smoothstep(300.0, 1400.0, dist + 300.0), 0.0, 0.96);
  vec3 col = mix(lit, uHorizon * mix(1.0, 0.94, h), haze);
  // the skyline: a thin rim of light on the sun side
  float rim = pow(1.0 - abs(n.y), 6.0) * sunL;
  col += uSunColor * rim * 0.08 * (1.0 - uNight);
  gl_FragColor = vec4(col, 1.0);
}
`;

function ring(R, H, seed, segs = 360) {
  const pos = [];
  const idx = [];
  const rows = 4;
  for (let j = 0; j < segs; j++) {
    const a = (j / segs) * Math.PI * 2;
    const u = a * 3;
    const n = 0.55 + 0.22 * Math.sin(u * 1.0 + seed) + 0.14 * Math.sin(u * 2.7 + seed * 2) + 0.07 * Math.sin(u * 6.1 + seed * 3) + 0.03 * Math.sin(u * 15 + seed);
    const h = H * n;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    // foot (well below the sea of cloud), shoulder, crest, back
    const prof = [[R - 60, -80], [R - 10, h * 0.45], [R + 30, h * 0.86], [R + 60, h]];
    for (let k = 0; k < rows; k++) {
      const [r, y] = prof[k];
      pos.push(dx * r, y, dz * r);
    }
  }
  for (let j = 0; j < segs; j++) {
    const a = j * rows;
    const b = ((j + 1) % segs) * rows;
    for (let k = 0; k < rows - 1; k++) idx.push(a + k, b + k, a + k + 1, b + k, b + k + 1, a + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function volcano(R, H, seed, crater = 0.06, breach = 0) {
  const rings = 34;
  const segs = 96;
  const pos = [];
  const idx = [];
  const n = (a, k) => Math.sin(a * k + seed) * 0.5 + Math.sin(a * k * 2.3 + seed * 1.7) * 0.3 + Math.sin(a * k * 5.1 + seed * 0.3) * 0.2;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const r = R * (crater * 0.5 + (1 - crater * 0.5) * t);
      let h = H * Math.pow(1 - t, 1.6);
      h *= 1 + 0.07 * n(a, 3) * t + 0.06 * Math.sin(a * 21 + seed) * t * (1 - t) * 4;
      if (t < crater) h -= H * 0.05 * (1 - t / crater) * (1 - breach * Math.max(0, Math.cos(a - 1.2)) ** 4);
      pos.push(Math.cos(a) * r, h - 60, Math.sin(a) * r * 0.8);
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

export function createMountains(env, shared) {
  const group = new THREE.Group();
  group.name = 'mountains';
  const mats = [];
  const geos = [];
  const mk = (geo, base, haze, sea = -10) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uHorizon: env.skyUniforms.uHorizon,
        uZenith: env.skyUniforms.uZenith,
        uSunColor: env.skyUniforms.uSunColor,
        uSunDir: env.skyUniforms.uSunDir,
        uNight: shared.uNight,
        uNoise: shared.uNoise,
        uBase: { value: new THREE.Color(base) },
        uHaze: { value: haze },
        uSea: { value: sea },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: false,
    });
    mats.push(mat);
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    return m;
  };
  group.add(mk(ring(780, 150, 1.7), '#33503a', 0.55));
  group.add(mk(ring(1000, 240, 4.2), '#3e5a5a', 0.7));
  group.add(mk(ring(1240, 330, 7.9), '#4d6478', 0.8));
  const v1 = mk(volcano(560, 560, 2.3, 0.07, 1), '#4c6176', 0.72);
  v1.position.set(-250, 0, -1180);
  group.add(v1);
  const v2 = mk(volcano(420, 430, 5.1, 0.05), '#526880', 0.78);
  v2.position.set(260, 0, -1260);
  group.add(v2);
  return {
    group,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
