import * as THREE from 'three';
import { RNG } from '../core/random.js';

// Pollen / dust motes drifting in the sunlight around the camera focus; at
// night the same points become fireflies (low over the grass, blinking).
export function createParticles(count, dotTex, shared) {
  const rng = new RNG(808);
  const box = new THREE.Vector3(64, 7, 50);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rng.range(-box.x / 2, box.x / 2);
    pos[i * 3 + 1] = rng.range(0, box.y);
    pos[i * 3 + 2] = rng.range(-box.z / 2, box.z / 2);
    seed[i] = rng.next();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const uniforms = {
    uTime: shared.uTime,
    uFocus: { value: new THREE.Vector3() },
    uBox: { value: box },
    uTex: { value: dotTex },
    uPixelRatio: { value: 1 },
    uColor: { value: new THREE.Color('#fff2c8') },
    uOpacity: { value: 0.55 },
    uNight: shared.uNight,
    uAnime: shared.uAnime,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform vec3 uFocus;
      uniform vec3 uBox;
      uniform float uPixelRatio;
      uniform float uNight;
      varying float vAlpha;
      void main() {
        float fly = smoothstep(0.45, 1.0, uNight);
        vec3 p = position;
        p.x += uTime * (0.25 + aSeed * 0.35) * (1.0 - 0.85 * fly) + sin(uTime * (0.6 - 0.3 * fly) + aSeed * 30.0) * (0.8 + fly * 0.7);
        p.y += sin(uTime * 0.8 + aSeed * 50.0) * 0.5 + uTime * 0.04 * (1.0 - fly);
        p.z += cos(uTime * (0.5 - 0.2 * fly) + aSeed * 20.0) * (0.8 + fly * 0.7);
        vec3 rel = p - uFocus;
        rel.xz = mod(rel.xz + uBox.xz * 0.5, uBox.xz) - uBox.xz * 0.5;
        float y = mod(p.y, uBox.y) * mix(1.0, 0.32, fly) + mix(0.25, 0.2, fly);
        vec3 wp = vec3(uFocus.x + rel.x, y, uFocus.z + rel.z);
        vec4 mv = modelViewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = mix(2.5 + aSeed * 3.5, 4.0 + aSeed * 3.0, fly) * uPixelRatio * (22.0 / max(-mv.z, 1.0));
        float edge = 1.0 - smoothstep(0.35, 0.5, max(abs(rel.x) / uBox.x, abs(rel.z) / uBox.z));
        float day = (0.35 + 0.65 * fract(aSeed * 7.13)) * (0.55 + 0.45 * sin(uTime * 1.7 + aSeed * 40.0));
        // fireflies glow in slow pulses; only some of the points are fireflies
        float blink = smoothstep(0.35, 1.0, sin(uTime * (0.8 + aSeed * 0.9) + aSeed * 60.0));
        float firefly = blink * step(aSeed, 0.5);
        vAlpha = mix(day, firefly, fly) * edge;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uAnime;
      uniform float uNight;
      varying float vAlpha;
      void main() {
        float fly = smoothstep(0.45, 1.0, uNight);
        float a = texture2D(uTex, gl_PointCoord).a * vAlpha * mix(uOpacity, 1.0, fly);
        vec3 col = mix(uColor, vec3(0.85, 1.0, 0.42) * 2.2, fly);
        // Additive blending already weights by alpha. Let a few flecks
        // catch the key light in Anime without brightening the fireflies.
        float pollen = uAnime * (1.0 - fly);
        col *= mix(vec3(1.), vec3(1.65, 1.36, 1.12), pollen);
        gl_FragColor = vec4(col * mix(a, 1., pollen * 0.76), a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.name = 'pollen';

  return {
    points,
    update(focus, pixelRatio) {
      uniforms.uFocus.value.copy(focus);
      uniforms.uPixelRatio.value = pixelRatio;
    },
  };
}
