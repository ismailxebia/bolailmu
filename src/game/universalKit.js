import * as THREE from 'three';
import { KIT } from './outfit.js';

// The three primitives use the same skeleton. UVs belong to the Quaternius
// textures. The team colours and graphics follow the undeformed shirt, so
// they stay continuous across UV seams as the shoulders and hips turn.
const kitShader = /* glsl */ `
varying vec3 vKit;
uniform vec3 jersey, navy, shorts, whiteKit, cleats, sole, gloveMain, gloveAccent;
uniform float isKeeper, isOpponent, isUjang, isPartner, uSmile, shirtNo;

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
  if (shirtNo == 2. || shirtNo == 5.) {
    vec2 q = p - vec2(0., 1.27);
    q.x += .04 * q.y;
    float bars = octagon(vec2(q.x, abs(q.y) - .075), vec2(.056, .014), .005);
    float center = octagon(q, vec2(.056, .014), .003);
    float side = (q.y > 0.) == (shirtNo == 2.) ? .042 : -.042;
    float stem = octagon(vec2(q.x - side, abs(q.y) - .038), vec2(.014, .043), .003);
    return min(min(bars, center), stem);
  }
  if (isKeeper > .5) {
    // Bold goalkeeper #1 centered on the back.
    p.x += .04 * (p.y - 1.27);
    vec2 q = p - vec2(.006, 1.27);
    float stem = octagon(q, vec2(.017, .092), .002);
    float flag = max(abs(q.x + .026) - .015, abs(q.y - .064 - .54 * q.x) - .019);
    float base = octagon(q - vec2(0., -.082), vec2(.042, .014), .002);
    return min(min(stem, flag), base);
  }
  if (isOpponent > .5 && isPartner < .5) {
    p.x += .04 * (p.y - 1.27);
    vec2 q = p - vec2(.004, 1.27);
    float stem = octagon(q - vec2(.035, 0.), vec2(.014, .089), .002);
    float bar = octagon(q - vec2(-.005, -.005), vec2(.052, .014), .002);
    float diagonal = max(abs(q.x + .027 + .53 * (q.y - .01)) - .014, abs(q.y - .04) - .079);
    return min(min(stem, bar), diagonal);
  }
  if (shirtNo != 10. && (isUjang > .5 || isPartner > .5)) {
    vec2 q = p - vec2(0., 1.27);
    float bar = octagon(q - vec2(0., .074), vec2(.061,.015),.002);
    return min(bar, max(abs(q.x - .55 * q.y) - .016, abs(q.y + .008) - .081));
  }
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
  float sleeveEnd = isKeeper > .5 ? .672 : .355;
  if (y > 1.56 || (y > 1.52 && z > .061 && x < .075)) {
    if (uSmile > 0.001 && isKeeper < .5 && z > 0.092 && abs(p.x) < 0.048 && y > 1.584 && y < 1.635) {
      // Subtle happy cheek flush during goal celebrations (linear color space).
      float cheek = 1.0 - smoothstep(0.0, 0.022, length(vec2(abs(p.x) - 0.032, (y - 1.617) * 1.4)));
      vec3 c = mix(skin, vec3(0.66, 0.16, 0.13), cheek * 0.24 * uSmile);
      // Erase the neutral flat mouth line with sampled linear lower-face skin tone.
      float u = p.x / 0.0245;
      float patchMask = (1.0 - smoothstep(0.85, 1.32, abs(u))) * smoothstep(1.586, 1.592, y) * (1.0 - smoothstep(1.608, 1.613, y));
      vec3 baseCheek = diffuse * vec3(0.34, 0.165, 0.082);
      c = mix(c, mix(skin, baseCheek, 0.72), patchMask * 0.90 * uSmile);
      // Draw a joyful open D-shaped smile curving upward at the corners.
      float yTop = 1.6058 + 0.0040 * u * u;
      float yBot = 1.5930 + 0.0168 * u * u;
      float inX = 1.0 - smoothstep(0.88, 1.04, abs(u));
      float inOpen = inX * smoothstep(yBot - 0.0008, yBot + 0.0012, y) * (1.0 - smoothstep(yTop - 0.0010, yTop + 0.0008, y));
      float inLip = inX * smoothstep(yBot - 0.0028, yBot - 0.0002, y) * (1.0 - smoothstep(yTop + 0.0002, yTop + 0.0024, y));
      vec3 lipCol = vec3(0.36, 0.095, 0.082);
      vec3 mouthCol = vec3(0.08, 0.014, 0.018);
      float tongue = (1.0 - smoothstep(yBot + 0.0010, yBot + 0.0048, y)) * (1.0 - smoothstep(0.0, 0.65, abs(u)));
      mouthCol = mix(mouthCol, vec3(0.50, 0.095, 0.105), tongue * 0.88);
      float teeth = smoothstep(yTop - 0.0044, yTop - 0.0022, y) * (1.0 - smoothstep(0.72, 0.90, abs(u)));
      mouthCol = mix(mouthCol, vec3(0.92, 0.90, 0.86), teeth * 0.96);
      c = mix(c, lipCol, inLip * 0.72 * uSmile);
      c = mix(c, mouthCol, inOpen * uSmile);
      return c;
    }
    return skin;
  }
  if (isKeeper > .5 && x > sleeveEnd && y > 1.25 && y < 1.54) {
    // Goalkeeper gloves: wrist strap + bright backhand/palm grip.
    vec3 glove = mix(gloveMain, gloveAccent, edgeAt(p.y, 1.41) * (1. - edgeAt(z, -.02)));
    glove = mix(navy, glove, edgeAt(x, .712));
    glove = mix(glove, whiteKit, stripe(x, .685, .697));
    float palm = edgeAt(z, -.045) * edgeAt(x, .735);
    return mix(glove, whiteKit, palm * .35);
  }
  if (x > sleeveEnd + .025 && isKeeper < .5) return skin;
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
  if (isUjang > .5) {
    vec2 uv = vec2(x * 25., (y - z * .14) * 34.);
    float arc = abs(fract(uv.x + floor(uv.y) * .5) - .5);
    float seamY = fract(uv.y) - .35 - arc * arc * 1.9;
    float weave = (1. - edgeAt(abs(seamY), .075)) * (1. - smoothstep(.27, .78, fwidth(uv.y)));
    top *= .73 + .25 * smoothstep(1.,1.43,y) + .26 * weave;
    top = mix(top, navy, stripe(y - x * .43, 1.342, 1.359));
  }
  if (x > .21 && y > 1.29) {
    float cuff = stripe(x, sleeveEnd - .03, sleeveEnd);
    top = mix(top, navy, cuff);
    top = mix(top, whiteKit, stripe(x, sleeveEnd - .024, sleeveEnd - .019));
    if (isKeeper > .5) {
      // Keeper shoulder/forearm stripe along long sleeves.
      float armBand = stripe(z, -.072, -.054) * (1. - edgeAt(x, .63));
      top = mix(top, navy, armBand * .75);
      return mix(top, gloveMain, edgeAt(x, sleeveEnd));
    }
    return mix(top, skin, edgeAt(x, sleeveEnd));
  }
  float front = edgeAt(z, .02);
  float hoop = y - .23 * x;
  top = mix(top, navy, front * stripe(hoop, 1.216, 1.245));
  top = mix(top, whiteKit, front * stripe(hoop, 1.253, 1.259));
  // Shield and inset gold/emerald chevron on the left breast.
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

export const KEEPER_KIT = {
  shirt: '#20b47f',
  trim: '#142a30',
  shorts: '#1c2833',
  sock: '#e9f6ef',
  boot: '#1e242b',
  sole: '#eef4f0',
  gloveMain: '#f4f8f5',
  gloveAccent: '#22c98d',
  hair: 0x2a221d,
  skin: 0xdfb898,
};

export const ALLY_KEEPER_KIT = {
  shirt: '#1484cf',
  trim: '#0d2642',
  shorts: '#102540',
  sock: '#edf8ff',
  boot: '#152538',
  sole: '#eaf7ff',
  gloveMain: '#f2fbff',
  gloveAccent: '#2cd4f5',
  hair: 0x3b2c22,
  skin: 0xe4bfa0,
};

export const UJANG_KIT = {
  shirt: '#078759', trim: '#ffcb38', shorts: '#092f32', sock: '#e7f6d4',
  boot: '#f2b52a', sole: '#174e3e', hair: 0x211f24, skin: 0xf4ceb2, eyes: 0xffd270,
};

export const OPPONENT_KIT = {
  shirt: '#a93442',
  trim: '#202c46',
  shorts: '#202c46',
  sock: '#e7e0d5',
  boot: '#24212a',
  sole: '#ece7dd',
  hair: 0x211a18,
  skin: 0xbf8967,
  eyes: 0xa9c2ad,
};

function applyKitShader(material, role = 'player', number = 0) {
  const green = role === 'ujang' || role === 'greenPartner';
  const isAllyKeeper = role === 'ally_keeper';
  const isKeeper = role === 'keeper' || isAllyKeeper;
  const isOpponent = role === 'opponent' || role === 'rivalPartner';
  const src = isAllyKeeper ? ALLY_KEEPER_KIT : isKeeper ? KEEPER_KIT : isOpponent ? OPPONENT_KIT : green ? UJANG_KIT : KIT;
  const palette = {
    jersey: src.shirt,
    navy: src.trim,
    shorts: src.shorts,
    whiteKit: src.sock,
    cleats: role === 'partner' ? '#215bab' : role === 'rivalPartner' ? '#f4eacb' : src.boot,
    sole: src.sole,
    gloveMain: src.gloveMain ?? '#ffffff',
    gloveAccent: src.gloveAccent ?? src.shirt,
  };
  material.userData.uSmile = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.defines = { ...shader.defines, MATCH_KIT: 1 };
    for (const [key, color] of Object.entries(palette)) shader.uniforms[key] = { value: new THREE.Color(color) };
    shader.uniforms.isKeeper = { value: isKeeper ? 1 : 0 };
    shader.uniforms.shirtNo = { value: number };
    shader.uniforms.isOpponent = { value: isOpponent ? 1 : 0 };
    shader.uniforms.isUjang = { value: green ? 1 : 0 };
    shader.uniforms.isPartner = { value: role === 'partner' || role === 'rivalPartner' ? 1 : 0 };
    shader.uniforms.uSmile = material.userData.uSmile;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vKit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKit = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + kitShader)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        // Avoid white grazing highlights along the nostrils and upper lip.
        float faceMask = (1. - smoothstep(.028, .055, abs(vKit.x))) * smoothstep(.068,.102,vKit.z)
          * (1. - smoothstep(.033,.052,abs(vKit.y - 1.626)));
        material.specularColor *= 1. - .88 * faceMask;
        material.specularF90 *= 1. - .94 * faceMask;`)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = footballKit(vKit, diffuseColor.rgb);');
  };
  material.customProgramCacheKey = () => (isAllyKeeper ? 'universal-kit-ally-keeper-v1' : isKeeper ? 'universal-kit-keeper-v2' : isOpponent ? 'universal-kit-opponent-v1' : green ? 'universal-kit-ujang-v1' : 'universal-kit-v4');
}

// The shared mesh ends its short sleeves with a flared hem at |x|=.35.
// Refit the keeper and spectator long sleeves to a continuous taper in bind space.
// Retain all UV seams, bone indices and weights. Smooth the lighting across
// the old hem too, where the original normals point down the arm.
export function fitLongSleeves(geometry) {
  const { position, normal } = geometry.attributes;
  const { smoothstep, lerp } = THREE.MathUtils;
  const n = new THREE.Vector3();
  const original = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const u = Math.abs(x);
    if (u <= 0.255 || u >= 0.69 || position.getY(i) < 1.29) continue;
    const weight = smoothstep(u, 0.255, 0.32) * (1 - smoothstep(u, 0.635, 0.69));
    const cy = 1.429 + 0.009 * smoothstep(u, 0.5, 0.68);
    const cz = -0.066 - 0.009 * smoothstep(u, 0.34, 0.46);
    const dy = position.getY(i) - cy;
    const dz = position.getZ(i) - cz;
    const r = Math.hypot(dy, dz);
    if (r < 1e-6) continue;
    const width = 0.083 - 0.019 * smoothstep(u, 0.26, 0.46) - 0.021 * smoothstep(u, 0.53, 0.68);
    const scale = lerp(1, width / r, weight);
    position.setY(i, cy + dy * scale);
    position.setZ(i, cz + dz * scale);
    n.set(Math.sign(x) * 0.12, dy / r, dz / r).normalize();
    n.lerp(original.fromBufferAttribute(normal, i), 1 - weight).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
}

export async function dressUniversal(model, { role = 'player', number } = {}) {
  const isAllyKeeper = role === 'ally_keeper';
  const isKeeper = role === 'keeper' || isAllyKeeper;
  const isOpponent = role === 'opponent' || role === 'rivalPartner';
  const keeperKit = isAllyKeeper ? ALLY_KEEPER_KIT : KEEPER_KIT;
  const meshes = [];
  model.traverse((o) => {
    if (o.isSkinnedMesh) meshes.push(o);
  });
  const textures = typeof document === 'undefined' ? null : new THREE.TextureLoader();
  const custom = isOpponent ? OPPONENT_KIT : (role === 'ujang' || role === 'greenPartner') ? UJANG_KIT : null;
  const parts = {
    'player-kit': [new URL('../assets/universal/skin.jpg', import.meta.url), isKeeper ? keeperKit.skin : custom?.skin ?? 0xffffff, .72],
    'player-hair': [new URL('../assets/universal/hair.jpg', import.meta.url), isKeeper ? keeperKit.hair : custom?.hair ?? 0x594238, .78],
    'player-eyes': [new URL('../assets/universal/eyes.png', import.meta.url), custom?.eyes ?? 0xffffff, .34],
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
  if (isKeeper) fitLongSleeves(body.geometry);
  applyKitShader(body.material, role, number);
  // Preserve the same bind-space head reference as the classic player.
  const { bones, boneInverses } = body.skeleton;
  const i = bones.findIndex((bone) => bone.name === 'DEF-head');
  const frame = new THREE.Group();
  frame.name = 'head-frame';
  boneInverses[i].decompose(frame.position, frame.quaternion, frame.scale);
  bones[i].add(frame);
  return { meshes, material: body.material };
}
