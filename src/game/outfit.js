import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

// Dresses the mannequin (CC0, Quaternius "Universal Animation Library") as our
// own footballer. The kit is painted in the shader from the bind-pose position
// (the T-pose), so hems, cuffs, collar and stripes are crisp lines whatever the
// mesh's triangles; hair is a shell grown from the scalp, and the face is a
// few small shapes on the head bone.
//
// Bind space: metres, y up, +z forward, +x = the character's left.

export const KIT = {
  skin: '#c98e66',
  hair: '#2b1f19',
  shirt: '#f0b33a',
  trim: '#22345c',
  shorts: '#22345c',
  sock: '#f3efe6',
  boot: '#e0573b',
  sole: '#f4efe4',
  eye: '#1a1413',
  brow: '#2b1f19',
  lip: '#a5634b',
};

const smooth = (a, b, x) => {
  if (a > b) return 1 - smooth(b, a, x);
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// height of the hairline at a point of the head: high over the forehead, round
// the ears at the sides, low at the nape
export function hairline(x, z) {
  const front = smooth(0.015, 0.08, z);
  const back = smooth(-0.015, -0.1, z);
  const temple = smooth(0.06, 0.085, Math.abs(x)) * smooth(-0.04, 0.03, z) * (1 - front);
  return 1.712 + 0.052 * front - 0.1 * back - 0.012 * temple;
}

const KIT_GLSL = /* glsl */ `
uniform vec3 kSkin;
uniform vec3 kHair;
uniform vec3 kShirt;
uniform vec3 kTrim;
uniform vec3 kShorts;
uniform vec3 kSock;
uniform vec3 kBoot;
uniform vec3 kSole;
varying vec3 vBind;
// 0 below the edge, 1 above it, antialiased over a pixel
float kE(float v, float e) {
  float w = max(fwidth(v), 1e-4) * 0.75;
  return smoothstep(e - w, e + w, v);
}
float kBand(float v, float a, float b) { return kE(v, a) * (1.0 - kE(v, b)); }
float kSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
float kHairline(vec3 p) {
  float front = smoothstep(0.015, 0.08, p.z);
  float back = 1.0 - smoothstep(-0.1, -0.015, p.z);
  float temple = smoothstep(0.06, 0.085, abs(p.x)) * smoothstep(-0.04, 0.03, p.z) * (1.0 - front);
  return 1.712 + 0.052 * front - 0.1 * back - 0.012 * temple;
}
// rgb + roughness of the kit at a bind-pose point
vec4 kit(vec3 p) {
  float ax = abs(p.x);
  vec4 skin = vec4(kSkin, 0.52);
  vec4 shirt = vec4(kShirt, 0.8);
  vec4 trim = vec4(kTrim, 0.78);
  vec4 shorts = vec4(kShorts, 0.72);
  vec4 sock = vec4(kSock, 0.86);
  vec4 boot = vec4(kBoot, 0.42);
  vec4 sole = vec4(kSole, 0.7);
  vec4 hair = vec4(kHair, 0.66);

  // ---- legs, from the ground up -------------------------------------------
  vec4 c = sole;
  c = mix(c, boot, kE(p.y, 0.021));
  // laces: a darker strip on top of the boot
  float lace = kBand(p.y, 0.07, 0.13) * kBand(p.z, 0.0, 0.09) * (1.0 - kE(abs(ax - 0.089), 0.018));
  c = mix(c, vec4(kBoot * 0.55, 0.6), lace * (1.0 - kE(p.y, 0.118)));
  c = mix(c, sock, kE(p.y, 0.118));
  c = mix(c, trim, kBand(p.y, 0.392, 0.404) + kBand(p.y, 0.423, 0.447));
  c = mix(c, skin, kE(p.y, 0.447));
  // ---- shorts (hem mid-thigh, a stripe down the outside) ---------------------
  float side = kE(ax, 0.105) * (1.0 - kE(abs(p.z + 0.004), 0.014));
  vec4 sh = mix(shorts, vec4(kSock, 0.8), side);
  sh = mix(sh, trim * vec4(0.8, 0.8, 0.8, 1.0), kBand(p.y, 0.69, 0.705));
  c = mix(c, sh, kE(p.y, 0.69));
  // ---- shirt (over the shorts) ------------------------------------------------
  vec4 sht = shirt;
  // a hoop across the chest and a crest on the left breast
  sht = mix(sht, trim, kBand(p.y, 1.235, 1.262));
  sht = mix(sht, trim, (1.0 - kE(length(vec2(p.x - 0.068, p.y - 1.36)), 0.017)) * kE(p.z, 0.04));
  // number 10 on the back (seen from behind: the 1 on the left)
  vec2 q = vec2(-p.x, p.y);
  float one = min(kSeg(q, vec2(-0.034, 1.17), vec2(-0.034, 1.33)), kSeg(q, vec2(-0.034, 1.33), vec2(-0.056, 1.305)));
  float zero = abs(length((q - vec2(0.03, 1.25)) / vec2(0.032, 0.078)) - 1.0) * 0.032;
  float num = (1.0 - kE(min(one, zero), 0.0115)) * (1.0 - kE(p.z, -0.04));
  sht = mix(sht, vec4(kSock, 0.8), num);
  // collar: a ring where the shirt meets the neck
  float r = length(vec2(p.x, (p.z + 0.012) * 1.12));
  float neck = kE(p.y, 1.47) * (1.0 - kE(r, 0.078));
  float collar = kE(p.y, 1.44) * (1.0 - kE(r, 0.097)) * (1.0 - neck);
  sht = mix(sht, trim, collar);
  sht = mix(sht, skin, neck);
  sht = mix(sht, skin, kE(p.y, 1.53));
  c = mix(c, sht, kE(p.y, 0.975));
  // ---- arms (along x in the T-pose): sleeve, cuff, skin ------------------------
  vec4 arm = mix(shirt, trim, kE(ax, 0.338));
  arm = mix(arm, skin, kE(ax, 0.356));
  c = mix(c, arm, kE(ax, 0.178) * kE(p.y, 1.33));
  // ---- head: hair above the hairline ------------------------------------------
  float head = kE(p.y, 1.56) * (1.0 - kE(ax, 0.13));
  c = mix(c, hair, head * kE(p.y, kHairline(p) - 0.004));
  return c;
}
`;

// Clothes stand off the body a little (shorts loose and flared at the hem,
// sleeves flared), and the head is rounder: a fuller crown, a shorter chin.
function shapeBody(geo, skeleton, mainVerts) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const headI = skeleton.bones.findIndex((b) => b.name === 'DEF-head');
  const neckI = skeleton.bones.findIndex((b) => b.name === 'DEF-neck');
  const weightOf = (i, bi) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
    return w;
  };
  // one normal per position (the mesh is split along its hard creases)
  const key = (i) => `${Math.round(pos.getX(i) * 2e4)},${Math.round(pos.getY(i) * 2e4)},${Math.round(pos.getZ(i) * 2e4)}`;
  const acc = new Map();
  for (let i = 0; i < mainVerts; i++) {
    const k = key(i);
    const a = acc.get(k) || [0, 0, 0];
    a[0] += nrm.getX(i);
    a[1] += nrm.getY(i);
    a[2] += nrm.getZ(i);
    acc.set(k, a);
  }
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const ax = Math.abs(p.x);
    const arm = ax > 0.178 && p.y > 1.33;
    let g = 0;
    if (i < mainVerts) {
      if (arm) {
        // sleeve, flaring toward the cuff
        g = (0.004 + 0.007 * smooth(0.24, 0.345, ax)) * (1 - smooth(0.345, 0.358, ax));
      } else if (p.y > 0.66 && p.y < 1.52) {
        const shorts = smooth(0.66, 0.7, p.y) * (1 - smooth(0.97, 0.985, p.y));
        const shirt = smooth(0.96, 0.975, p.y) * (1 - smooth(1.44, 1.5, p.y));
        g = shorts * (0.006 + 0.012 * smooth(0.95, 0.7, p.y)) + shirt * (0.0055 + 0.004 * smooth(1.06, 0.975, p.y));
      }
      if (g > 0) {
        const a = acc.get(key(i));
        n.set(a[0], a[1], a[2]).normalize();
        // shorts flare out, not toward the other leg
        if (p.y < 0.93 && !arm) n.x += Math.sign(p.x) * 0.25;
        n.normalize();
        p.addScaledVector(n, g);
      }
    }
    const wh = weightOf(i, headI) + 0.5 * weightOf(i, neckI) * smooth(1.53, 1.58, p.y);
    if (wh > 0) {
      const x = p.x * (1 + 0.075 * smooth(1.6, 1.74, p.y));
      const z = p.z * (1 + 0.03 * smooth(1.6, 1.74, p.y));
      const y = p.y < 1.665 ? 1.665 + (p.y - 1.665) * 0.88 : p.y;
      p.set(lerp(p.x, x, wh), lerp(p.y, y, wh), lerp(p.z, z, wh));
    }
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  pos.needsUpdate = true;
}

const lerp = (a, b, t) => a + (b - a) * t;

// The mannequin's two meshes (body and joint rings) share one skeleton: merge
// them into one skinned mesh with the kit material.
export function dressBody(gltfScene) {
  const parts = [];
  gltfScene.traverse((o) => {
    if (o.isSkinnedMesh) parts.push(o);
  });
  const skeleton = parts[0].skeleton;
  // plain (de-interleaved, same-typed) copies of the attributes so they merge
  const plain = (attr, Type) => {
    const n = attr.itemSize;
    const a = new Type(attr.count * n);
    for (let i = 0; i < attr.count; i++) for (let k = 0; k < n; k++) a[i * n + k] = attr.getComponent(i, k);
    return new THREE.BufferAttribute(a, n);
  };
  const geos = parts.map((m) => {
    const src = m.geometry;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', plain(src.attributes.position, Float32Array));
    g.setAttribute('normal', plain(src.attributes.normal, Float32Array));
    g.setAttribute('skinIndex', plain(src.attributes.skinIndex, Uint16Array));
    // weights: normalised integers read back as 0..1 floats by getComponent
    g.setAttribute('skinWeight', plain(src.attributes.skinWeight, Float32Array));
    g.setIndex(Array.from(src.index.array));
    return g;
  });
  const mainCount = geos[0].index.count;
  const mainVerts = geos[0].attributes.position.count;
  const geo = mergeGeometries(geos);
  geos.forEach((g) => g.dispose());
  shapeBody(geo, skeleton, mainVerts);

  const uniforms = {};
  const kitUniforms = {
    kSkin: KIT.skin,
    kHair: KIT.hair,
    kShirt: KIT.shirt,
    kTrim: KIT.trim,
    kShorts: KIT.shorts,
    kSock: KIT.sock,
    kBoot: KIT.boot,
    kSole: KIT.sole,
  };
  for (const [k, v] of Object.entries(kitUniforms)) uniforms[k] = { value: new THREE.Color(v) };

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0 });
  mat.name = 'player-kit';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${KIT_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec4 kitC = kit(vBind);\ndiffuseColor.rgb = kitC.rgb;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = kitC.a;');
  };
  mat.customProgramCacheKey = () => 'player-kit-v1';

  const body = new THREE.SkinnedMesh(geo, mat);
  body.name = 'player-body';
  body.bind(skeleton, new THREE.Matrix4());
  body.castShadow = true;
  body.receiveShadow = true;
  body.frustumCulled = false;
  body.userData.mainIndexCount = mainCount;
  const holder = parts[0].parent;
  for (const p of parts) {
    p.removeFromParent();
    p.geometry.dispose();
    for (const m of Array.isArray(p.material) ? p.material : [p.material]) m.dispose();
  }
  holder.add(body);
  return { body, material: mat, skeleton, uniforms };
}

// ---- head: hair shell and face ---------------------------------------------------

// midpoint subdivision of an indexed geometry (positions only)
function subdivide(geo) {
  const pos = geo.attributes.position;
  const idx = geo.index.array;
  const verts = [];
  for (let i = 0; i < pos.count; i++) verts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
  const mid = new Map();
  const midOf = (a, b) => {
    const k = a < b ? a * 100000 + b : b * 100000 + a;
    let m = mid.get(k);
    if (m === undefined) {
      m = verts.length / 3;
      verts.push((verts[a * 3] + verts[b * 3]) / 2, (verts[a * 3 + 1] + verts[b * 3 + 1]) / 2, (verts[a * 3 + 2] + verts[b * 3 + 2]) / 2);
      mid.set(k, m);
    }
    return m;
  };
  const out = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t];
    const b = idx[t + 1];
    const c = idx[t + 2];
    const ab = midOf(a, b);
    const bc = midOf(b, c);
    const ca = midOf(c, a);
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(out);
  return g;
}

// Triangles of the body skinned (almost) only to the head bone, in bind space.
function headGeometry(body, headIndex) {
  const g = body.geometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const headW = (i) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === headIndex) w += sw.getComponent(i, k);
    return w;
  };
  const idx = g.index.array;
  const p = [];
  // only the first (body) part: the joint rings sit inside the head
  const end = body.userData.mainIndexCount || idx.length;
  for (let t = 0; t < end; t += 3) {
    const a = idx[t];
    const b = idx[t + 1];
    const c = idx[t + 2];
    if (headW(a) > 0.5 && headW(b) > 0.5 && headW(c) > 0.5 && pos.getY(a) > 1.585 && pos.getY(b) > 1.585 && pos.getY(c) > 1.585) {
      for (const v of [a, b, c]) p.push(pos.getX(v), pos.getY(v), pos.getZ(v));
    }
  }
  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const merged = mergeVertices(raw, 1e-4);
  raw.dispose();
  return merged;
}

function hairShell(headGeo) {
  let g = subdivide(headGeo);
  g = subdivide(g);
  g.computeVertexNormals();
  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const idx = g.index.array;
  // keep the triangles above the hairline
  const keep = [];
  const above = (i) => pos.getY(i) > hairline(pos.getX(i), pos.getZ(i)) - 0.006;
  for (let t = 0; t < idx.length; t += 3) {
    if (above(idx[t]) && above(idx[t + 1]) && above(idx[t + 2])) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  // grow outward: thin at the hairline, fuller on top and at the back, with clumps
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nrm, i);
    const hl = hairline(v.x, v.z);
    const k = smooth(hl - 0.004, hl + 0.05, v.y);
    const ang = Math.atan2(v.x, v.z);
    const clump = Math.sin(ang * 9 + v.y * 55) * 0.5 + Math.sin(ang * 17 - v.y * 31 + 1.3) * 0.3;
    const top = smooth(1.74, 1.83, v.y);
    let off = 0.0025 + k * (0.011 + 0.008 * top + 0.0035 * clump);
    // a fringe that falls a little over the forehead
    const fr = smooth(0.04, 0.1, v.z) * smooth(hl + 0.05, hl, v.y);
    off += fr * 0.004;
    v.addScaledVector(n, off);
    v.y -= fr * 0.006;
    v.toArray(out, i * 3);
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.BufferAttribute(out, 3));
  shell.setIndex(keep);
  const compact = mergeVertices(shell.toNonIndexed(), 1e-5);
  shell.dispose();
  g.dispose();
  compact.computeVertexNormals();
  return compact;
}

// Hair, ears, eyes, brows, nose and mouth in bind space, under the head bone.
export function dressHead(body, skeleton) {
  const headIndex = skeleton.bones.findIndex((b) => b.name === 'DEF-head');
  const headBone = skeleton.bones[headIndex];
  const head = headGeometry(body, headIndex);

  // a frame on the head bone that maps bind space onto the bone
  const frame = new THREE.Group();
  frame.name = 'head-frame';
  skeleton.boneInverses[headIndex].decompose(frame.position, frame.quaternion, frame.scale);
  headBone.add(frame);

  const mats = {
    hair: new THREE.MeshStandardMaterial({ color: KIT.hair, roughness: 0.66, metalness: 0 }),
    skin: new THREE.MeshStandardMaterial({ color: KIT.skin, roughness: 0.52, metalness: 0 }),
    eye: new THREE.MeshStandardMaterial({ color: KIT.eye, roughness: 0.25, metalness: 0 }),
    brow: new THREE.MeshStandardMaterial({ color: KIT.brow, roughness: 0.8, metalness: 0 }),
    lip: new THREE.MeshStandardMaterial({ color: KIT.lip, roughness: 0.6, metalness: 0 }),
  };
  for (const [k, m] of Object.entries(mats)) m.name = 'player-' + k;

  const hair = new THREE.Mesh(hairShell(head), mats.hair);
  hair.name = 'player-hair';
  hair.castShadow = true;
  hair.receiveShadow = true;
  frame.add(hair);

  // features sit on the head's surface: find it by casting rays at the head
  const probe = new THREE.Mesh(head, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  probe.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const surface = (x, y, z, dx, dy, dz) => {
    ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz).normalize());
    const hit = ray.intersectObject(probe)[0];
    return hit ? { p: hit.point, n: hit.face.normal.clone() } : { p: new THREE.Vector3(x, y, z), n: new THREE.Vector3(-dx, -dy, -dz) };
  };
  const front = (x, y) => surface(x, y, 0.4, 0, 0, -1);

  const parts = { skin: [], eye: [], brow: [], lip: [] };
  const blob = (list, r, s, at, n, sink, rotZ = 0) => {
    const g = new THREE.SphereGeometry(r, 14, 10);
    g.scale(s[0], s[1], s[2]);
    if (rotZ) g.rotateZ(rotZ);
    // face along the surface normal
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.clone().normalize());
    g.applyQuaternion(q);
    g.translate(at.x - n.x * sink, at.y - n.y * sink, at.z - n.z * sink);
    list.push(g);
  };
  for (const s of [1, -1]) {
    const e = front(0.031 * s, 1.692);
    blob(parts.eye, 1, [0.0088, 0.0115, 0.0055], e.p, e.n, 0.0015);
    const b = front(0.034 * s, 1.722);
    blob(parts.brow, 1, [0.017, 0.0042, 0.0045], b.p, b.n, 0.001, -0.12 * s);
    // ears: on the side of the head, a little behind the middle
    const ear = surface(0.3 * s, 1.678, -0.012, -s, 0, 0);
    const eg = new THREE.SphereGeometry(1, 14, 10);
    eg.scale(0.009, 0.028, 0.019);
    eg.rotateX(-0.12);
    eg.rotateY(s * 0.25);
    eg.translate(ear.p.x + s * 0.002, ear.p.y, ear.p.z);
    parts.skin.push(eg);
  }
  const nose = front(0, 1.664);
  blob(parts.skin, 1, [0.0095, 0.017, 0.011], nose.p, nose.n, 0.0045);
  const mouth = front(0, 1.626);
  blob(parts.lip, 1, [0.017, 0.0035, 0.004], mouth.p, mouth.n, 0.0012);
  probe.material.dispose();

  const meshes = [hair];
  for (const [k, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const g = mergeGeometries(list);
    list.forEach((x) => x.dispose());
    const m = new THREE.Mesh(g, mats[k]);
    m.name = 'player-' + k;
    // Ears and nose stick out of the head: they must take its shadow too.
    m.castShadow = k === 'skin';
    m.receiveShadow = true;
    frame.add(m);
    meshes.push(m);
  }
  head.dispose();
  return { frame, meshes, materials: Object.values(mats) };
}
