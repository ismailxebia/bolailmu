import * as THREE from 'three';
import { KIT } from './outfit.js';

// The three primitives use the same skeleton. UVs belong to the Quaternius
// textures. The team colours and graphics follow the undeformed shirt, so
// they stay continuous across UV seams as the shoulders and hips turn.
const kitShader = /* glsl */ `
varying vec3 vKit;
uniform vec3 jersey, navy, shorts, whiteKit, cleats, sole;

float edgeAt(float x, float at) {
  float aa = max(fwidth(x) * .65, .0001);
  return smoothstep(at - aa, at + aa, x);
}
float stripe(float x, float lo, float hi) {
  return edgeAt(x, lo) - edgeAt(x, hi);
}
float octagon(vec2 p, vec2 size, float cut) {
  vec2 d = abs(p) - size;
  return max(max(d.x, d.y), (d.x + d.y + cut) * .7071);
}
float squadNumber(vec2 p) {
  // Block 10, seen from behind.
  p.x += .055 * (p.y - 1.27);
  vec2 q = p - vec2(-.052, 1.27);
  float stem = octagon(q, vec2(.014, .089), .002);
  float flag = max(abs(q.x + .022) - .011, abs(q.y - .063 - .54 * q.x) - .017);
  vec2 o = p - vec2(.029, 1.27);
  float zero = max(octagon(o, vec2(.049,.089), .018), -octagon(o, vec2(.022,.062), .009));
  return min(min(stem, flag), zero);
}

vec3 footballKit(vec3 p, vec3 skin) {
  float x = abs(p.x), y = p.y, z = p.z;
  if (y > 1.56 || x > .38) return skin;
  if (y < .18) {
    float laces = stripe(z, .018, .125) * stripe(y, .068, .126) * (1. - edgeAt(abs(x - .094), .018));
    vec3 boot = mix(cleats, cleats * .48, laces);
    boot = mix(boot, whiteKit, laces * edgeAt(cos(z * 311.), .42));
    float slash = stripe(z - y * .82, -.064, -.044) * stripe(y, .022, .092) * edgeAt(abs(x - .09), .035);
    boot = mix(boot, whiteKit, slash);
    boot = mix(sole, boot, edgeAt(y - .006 * smoothstep(.14,.205,z), .021));
    boot = mix(boot, navy, stripe(y, .124, .139));
    return mix(boot, whiteKit, edgeAt(y, .139));
  }
  if (y < .575) {
    vec3 sock = mix(whiteKit, navy, stripe(y, .395, .406) + stripe(y, .422, .45));
    return mix(sock, skin, edgeAt(y, .45));
  }
  float seam = abs(z + .008 + .12 * (y - .81));
  vec3 leg = mix(shorts, whiteKit, edgeAt(x, .13) * (1. - edgeAt(seam, .013)));
  leg = mix(leg, jersey, stripe(y, .698, .705));
  leg = mix(skin, leg, edgeAt(y, .688));
  if (y < .9) return leg;
  vec3 top = jersey;
  if (x > .21 && y > 1.29) {
    float cuff = stripe(x, .325, .355);
    top = mix(top, navy, cuff);
    top = mix(top, whiteKit, stripe(x, .331, .336));
    return mix(top, skin, edgeAt(x, .355));
  }
  float front = edgeAt(z, .02);
  float hoop = y - .23 * x;
  top = mix(top, navy, front * stripe(hoop, 1.216, 1.245));
  top = mix(top, whiteKit, front * stripe(hoop, 1.253, 1.259));
  // Shield and inset gold chevron on the left breast.
  vec2 crest = p.xy - vec2(.082, 1.358);
  float shield = max(abs(crest.x) - .023, max(crest.y - .024, abs(crest.x)*.54 - crest.y - .029));
  top = mix(top, navy, front * (1. - edgeAt(shield, 0.)));
  top = mix(top, jersey, front * stripe(crest.y - .48 * abs(crest.x), -.013, -.004) * (1. - edgeAt(shield, -.006)));
  float back = 1. - edgeAt(z, -.05);
  float number = squadNumber(vec2(-p.x, y));
  top = mix(top, whiteKit, back * (1. - edgeAt(number, .004)));
  top = mix(top, navy, back * (1. - edgeAt(number, 0.)));
  float neck = length(vec2(x, (z + .049) * .80)) - .55 * (y - 1.50);
  top = mix(top, navy, 1. - edgeAt(neck, .093));
  top = mix(top, skin, 1. - edgeAt(neck, .073));
  return mix(leg, top, edgeAt(y, .977));
}
`;

function applyKitShader(material) {
  const palette = { jersey: KIT.shirt, navy: KIT.trim, shorts: KIT.shorts, whiteKit: KIT.sock, cleats: KIT.boot, sole: KIT.sole };
  material.onBeforeCompile = (shader) => {
    for (const [key, color] of Object.entries(palette)) shader.uniforms[key] = { value: new THREE.Color(color) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKit = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + kitShader)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = footballKit(vKit, diffuseColor.rgb);');
  };
  material.customProgramCacheKey = () => 'universal-kit-v1';
}

export async function dressUniversal(model) {
  const meshes = [];
  model.traverse((o) => {
    if (o.isSkinnedMesh) meshes.push(o);
  });
  const textures = typeof document === 'undefined' ? null : new THREE.TextureLoader();
  const parts = {
    'player-kit': [new URL('../assets/universal/skin.jpg', import.meta.url), 0xffffff, .72],
    'player-hair': [new URL('../assets/universal/hair.jpg', import.meta.url), 0x594238, .78],
    'player-eyes': [new URL('../assets/universal/eyes.png', import.meta.url), 0xffffff, .34],
  };
  await Promise.all(meshes.map(async (mesh) => {
    const mat = mesh.material;
    const [url, color, roughness] = parts[mat.name];
    mesh.name = mat.name === 'player-kit' ? 'player-body' : mat.name;
    mesh.castShadow = mat.name !== 'player-eyes';
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mat.color.setHex(color);
    mat.roughness = roughness;
    if (mat.name === 'player-hair') mat.side = THREE.DoubleSide;
    // The physics tests load the complete skeleton in Node without a DOM.
    if (textures) {
      mat.map = await textures.loadAsync(url.href);
      mat.map.colorSpace = THREE.SRGBColorSpace;
      mat.map.flipY = false;
      mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping;
    }
  }));

  const body = model.getObjectByName('player-body');
  applyKitShader(body.material);
  // Preserve the same bind-space head reference as the classic player.
  const { bones, boneInverses } = body.skeleton;
  const i = bones.findIndex((bone) => bone.name === 'DEF-head');
  const frame = new THREE.Group();
  frame.name = 'head-frame';
  boneInverses[i].decompose(frame.position, frame.quaternion, frame.scale);
  bones[i].add(frame);
  return { meshes, material: body.material };
}
