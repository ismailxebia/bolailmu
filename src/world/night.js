import * as THREE from 'three';

// Night lighting for every lit material in the scene.
//
// Lamp light is not done with real point lights (26 lamps would be far too
// expensive on the grass). Instead the light each lamp throws on the ground
// is added up once into a small texture over the park and street; every lit
// material samples it at its own position, so paths, grass, benches, the
// player and the tree trunks all pick up warm pools of light under the lamps.
// `shared.uLamps` (0..1) fades it in with the time of day.

const RECT = { x0: -100, z0: -50, x1: 100, z1: 40 };
const RES = 0.4; // metres per texel
const ENCODE = 160; // texel value for "fully lit right under a lamp"

export function createLampLightMap(layout) {
  const W = Math.round((RECT.x1 - RECT.x0) / RES);
  const H = Math.round((RECT.z1 - RECT.z0) / RES);
  const acc = new Float32Array(W * H);
  const h = 3.7; // lantern height above the ground it lights
  const reach = 13;
  for (const l of layout.lamps) {
    const i0 = Math.max(0, Math.floor((l.x - reach - RECT.x0) / RES));
    const i1 = Math.min(W - 1, Math.ceil((l.x + reach - RECT.x0) / RES));
    const j0 = Math.max(0, Math.floor((l.z - reach - RECT.z0) / RES));
    const j1 = Math.min(H - 1, Math.ceil((l.z + reach - RECT.z0) / RES));
    for (let j = j0; j <= j1; j++) {
      const z = RECT.z0 + (j + 0.5) * RES - l.z;
      for (let i = i0; i <= i1; i++) {
        const x = RECT.x0 + (i + 0.5) * RES - l.x;
        const r2 = x * x + z * z;
        if (r2 > reach * reach) continue;
        // illuminance of a point light on the ground (cosine law), with a soft cut-off
        const e = (h * h * h) / Math.pow(r2 + h * h, 1.5);
        const r = Math.sqrt(r2);
        const cut = r < 9 ? 1 : 1 - (r - 9) / (reach - 9);
        acc[j * W + i] += e * cut * cut * (l.s ?? 1);
      }
    }
  }
  const data = new Uint8Array(W * H);
  for (let k = 0; k < acc.length; k++) data[k] = Math.min(255, Math.round(acc[k] * ENCODE));
  const tex = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return {
    texture: tex,
    rect: new THREE.Vector4(RECT.x0, RECT.z0, 1 / (RECT.x1 - RECT.x0), 1 / (RECT.z1 - RECT.z0)),
  };
}

const NIGHT_VERT_PARS = /* glsl */ `
varying vec3 vNightPos;
`;
const NIGHT_VERT = /* glsl */ `
#include <worldpos_vertex>
{
  vec4 nwp = vec4( transformed, 1.0 );
  #ifdef USE_BATCHING
    nwp = batchingMatrix * nwp;
  #endif
  #ifdef USE_INSTANCING
    nwp = instanceMatrix * nwp;
  #endif
  vNightPos = ( modelMatrix * nwp ).xyz;
}
`;
const NIGHT_FRAG_PARS = /* glsl */ `
varying vec3 vNightPos;
uniform sampler2D uLampMap;
uniform vec4 uLampRect;
uniform vec3 uLampColor;
uniform float uLamps;
`;
const NIGHT_FRAG = /* glsl */ `
#include <lights_fragment_end>
if ( uLamps > 0.001 ) {
  vec2 luv = ( vNightPos.xz - uLampRect.xy ) * uLampRect.zw;
  float lm = texture2D( uLampMap, luv ).r * ${(255 / ENCODE).toFixed(4)};
  vec3 nW = inverseTransformDirection( normal, viewMatrix );
  // up-facing surfaces get the full pool, walls and legs a bit less; nothing
  // much above the lanterns
  float facing = 0.55 + 0.45 * max( nW.y, 0.0 );
  float hf = 1.0 - smoothstep( 4.5, 9.0, vNightPos.y );
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uLampColor * ( lm * facing * hf * uLamps );
}
`;

const BASE_KEY = THREE.Material.prototype.customProgramCacheKey;
const BASE_HOOK = THREE.Material.prototype.onBeforeCompile;

// Adds the lamp light to a Lambert / Standard material (keeps its own hooks).
export function addLampLight(material, shared) {
  if (material.userData.lampLit) return;
  if (!(material.isMeshLambertMaterial || material.isMeshStandardMaterial)) return;
  material.userData.lampLit = true;
  const prevHook = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey;
  const hasKey = prevKey !== BASE_KEY;
  material.onBeforeCompile = function (shader, renderer) {
    if (prevHook && prevHook !== BASE_HOOK) prevHook.call(this, shader, renderer);
    shader.uniforms.uLampMap = shared.uLampMap;
    shader.uniforms.uLampRect = shared.uLampRect;
    shader.uniforms.uLampColor = shared.uLampColor;
    shader.uniforms.uLamps = shared.uLamps;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${NIGHT_VERT_PARS}`)
      .replace('#include <worldpos_vertex>', NIGHT_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NIGHT_FRAG_PARS}`)
      .replace('#include <lights_fragment_end>', NIGHT_FRAG);
  };
  material.customProgramCacheKey = function () {
    return (hasKey ? prevKey.call(this) : '') + '|lamp-v1';
  };
  material.needsUpdate = true;
}

export function addLampLightToScene(root, shared) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) addLampLight(m, shared);
  });
}

// ---- glowing halos: lamp lanterns and car lights ---------------------------------

const GLOW_VERT = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
uniform float uNight;
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vUv = uv;
  vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  // pull the glow a little toward the camera so it is not cut by its own lamp
  centre.xyz += normalize(-centre.xyz) * 0.35;
  centre.xy += position.xy * aSize;
  vColor = aColor * uNight;
  gl_Position = projectionMatrix * centre;
}
`;
const GLOW_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vColor;
void main() {
  vec2 c = vUv * 2.0 - 1.0;
  float r2 = dot(c, c);
  float g = exp(-r2 * 5.5) + exp(-r2 * 30.0) * 0.9;
  g *= 1.0 - smoothstep(0.7, 1.0, r2);
  gl_FragColor = vec4(vColor * g, 1.0);
}
`;

export function createGlows(count, shared) {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uNight: shared.uLamps },
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.name = 'glows';
  mesh.count = 0;
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  return {
    mesh,
    set(i, x, y, z, color, size) {
      m.makeTranslation(x, y, z);
      mesh.setMatrixAt(i, m);
      c.set(color);
      geo.attributes.aColor.setXYZ(i, c.r, c.g, c.b);
      geo.attributes.aSize.setX(i, size);
      mesh.count = Math.max(mesh.count, i + 1);
    },
    move(i, x, y, z) {
      m.makeTranslation(x, y, z);
      mesh.setMatrixAt(i, m);
    },
    commit(colors = false) {
      mesh.instanceMatrix.needsUpdate = true;
      if (colors) {
        geo.attributes.aColor.needsUpdate = true;
        geo.attributes.aSize.needsUpdate = true;
      }
    },
  };
}
