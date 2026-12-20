import * as THREE from 'three';
import { fitLongSleeves } from './universalKit.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// Use the Universal bind pose already loaded for the opponent, including its
// hidden original hair. The controlled player can still use the classic rig.
// A small skin palette per spectator lets a family share one draw and shadow.
const JOINTS = ['root', 'DEF-spine001', 'DEF-head'];
for (const side of ['L', 'R']) {
  for (const name of ['upper_arm', 'forearm', 'hand', 'thigh', 'shin', 'foot']) {
    JOINTS.push('DEF-' + name + side);
  }
}

// Retain two shared finger hinges and an independent thumb on each hand.
// The other three digits follow the middle finger using their original weights.
for (const side of ['L', 'R']) {
  JOINTS.push('DEF-f_middle01' + side, 'DEF-f_middle02' + side, 'DEF-thumb01' + side);
}

function restPose(skeleton) {
  const { bones, boneInverses } = skeleton;
  const nearest = (bone) => {
    const digit = bone.name.match(/^DEF-f_(?:index|ring|pinky)0([123])([LR])$/);
    if (digit) return JOINTS.indexOf('DEF-f_middle0' + Math.min(2, Number(digit[1])) + digit[2]);
    while (bone && !JOINTS.includes(bone.name)) bone = bone.parent;
    return bone ? JOINTS.indexOf(bone.name) : -1;
  };
  const joints = JOINTS.map((name) => {
    const i = bones.findIndex((b) => b.name === name);
    const pivot = new THREE.Vector3().setFromMatrixPosition(boneInverses[i].clone().invert());
    return { pivot, parent: nearest(bones[i].parent) };
  });
  return { joints, remap: bones.map(nearest) };
}

// Compact only the indices used by the LOD. Preserve UV seams, skin weights
// and normals. The three original geometries and their skeleton stay intact.
function reduce(geometry, triangles, part) {
  const { position, normal } = geometry.attributes;
  const source = geometry.index.array;
  const indices = MeshoptSimplifier.supported && source.length > triangles * 3
    ? MeshoptSimplifier.simplifyWithAttributes(
      source, position.array, 3, normal.array, 3, [.018, .018, .018], null, triangles * 3, .05,
    )[0]
    : source;
  const vertices = Array.from(new Set(indices));
  const lookup = new Uint16Array(position.count);
  vertices.forEach((id, i) => { lookup[id] = i; });
  return { attributes: geometry.attributes, vertices, indices: indices.map((i) => lookup[i]), part };
}

function clothes(skin, eyes) {
  const mat = new THREE.MeshLambertMaterial({ map: skin });
  mat.name = 'spectator-clothes';
  mat.userData.cheer = { value: 0 };
  mat.customProgramCacheKey = () => 'spectator-clothes-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.spectatorEyes = { value: eyes };
    shader.uniforms.crowdCheer = mat.userData.cheer;
    const varyings = 'varying vec3 vRest, vShirt, vLook;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 shirt, look;\n' + varyings)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vShirt = shirt; vLook = look;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D spectatorEyes; uniform float crowdCheer;\n' + varyings)
      .replace('#include <map_fragment>', /* glsl */ `
        #include <map_fragment>
        float x = abs(vRest.x), y = vRest.y;
        float kit = vLook.y;
        vec3 ink = vec3(.023, .037, .066), cream = vec3(.88, .82, .69);
        if (vLook.x > 2.5) {
          diffuseColor.rgb = vLook.x > 3.5 ? ink : mix(vShirt, ink, .25);
        } else if (vLook.x > 1.5) {
          diffuseColor.rgb = texture2D(spectatorEyes, vMapUv).rgb;
        } else if (vLook.x > .5) {
          diffuseColor.rgb = mix(vec3(.021, .012, .018), vec3(.083, .037, .021), kit / 3.);
        } else {
          // Open a small smile across the original neutral mouth.
          if (crowdCheer > .001 && vRest.z > .092 && y > 1.58 && y < 1.62 && x < .034) {
            float u = x / .024;
            float smileMask = 1. - smoothstep(.70, 1.22, length(vec2(u, (y - 1.602) * 80.)));
            float lip = smoothstep(1.590, 1.594, y - .017 * u*u) * (1. - smoothstep(1.604, 1.607, y - .004 * u*u));
            vec3 smile = mix(vec3(.35,.16,.083), vec3(.083,.015,.012), lip);
            diffuseColor.rgb = mix(diffuseColor.rgb, smile, crowdCheer * smileMask);
          }
          diffuseColor.rgb *= vLook.z;
          float sleeve = kit > 2.5 ? .69 : .353;
          float neck = length(vec2(x, (vRest.z + .049) * .8)) - .55 * (y - 1.50);
          if (y < .135) {
            diffuseColor.rgb = (y < .027 || kit < 1.5) ? cream : ink;
          } else if (y < .987) {
            if (kit > 1.5 || y > .64)
              diffuseColor.rgb = kit > 2.5 ? vec3(.115,.16,.20) : ink;
          } else if (y < 1.55 && neck > .074 && x < sleeve) {
            vec3 fabric = vShirt;
            if (kit > .5 && kit < 1.5 && abs(y - 1.32) < .046) fabric = cream;
            if (kit > 1.5 && kit < 2.5 && abs(y - 1.33) < .095)
              fabric = mix(fabric, cream, .7 * smoothstep(.2, .6, sin(y * 90.)));
            if (neck < .093 || x > sleeve - .024 || y < 1.008) fabric *= .50;
            diffuseColor.rgb = fabric;
          }
        }
      `);
  };
  return mat;
}

export async function spectatorModel(source, low) {
  const body = source.getObjectByName('player-body');
  const eyes = source.getObjectByName('player-eyes');
  const hair = source.getObjectByName('player-hair');
  const longHair = source.getObjectByName('Hair_Long');
  const { joints, remap } = restPose(body.skeleton);
  await MeshoptSimplifier.ready;
  const bodyBudget = low ? 1340 : 2460;
  const longSleeves = body.geometry.clone();
  fitLongSleeves(longSleeves);
  const tee = reduce(body.geometry, bodyBudget, 0);
  const pullover = reduce(longSleeves, bodyBudget, 0);
  const eyePiece = reduce(eyes.geometry, low ? 96 : 180, 2);
  const short = reduce(hair.geometry, low ? 180 : 320, 1);
  const long = reduce(longHair.geometry, low ? 230 : 420, 1);
  const browShape = source.getObjectByName('Eyebrows_Regular').geometry.clone().translate(0, -.018, .014);
  const brows = reduce(browShape, low ? 68 : 110, 1);
  const normal = new THREE.Vector3(), face = new THREE.Vector3();
  const crown = new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI * .51)
    .scale(.106, .109, .124).translate(0, 1.705, .01);
  const brim = new THREE.SphereGeometry(1, 12, 4).scale(.105, .012, .091).translate(0, 1.705, .10);
  const hat = [reduce(crown, 120, 3), reduce(brim, 96, 4)];
  const material = clothes(body.material.map, eyes.material.map);

  return function buildGroup(fans) {
    const bones = [], inverses = [], pos = [], normals = [], uv = [], shirt = [], look = [];
    const skinIndex = [], skinWeight = [], index = [];
    const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material);
    mesh.name = 'spectators';
    mesh.castShadow = mesh.receiveShadow = true;
    const bounds = new THREE.Box3();
    for (const fan of fans) {
      const base = bones.length;
      for (const { pivot, parent } of joints) {
        const bone = new THREE.Bone();
        bone.position.copy(pivot);
        if (parent >= 0) bone.position.sub(joints[parent].pivot);
        (parent < 0 ? mesh : bones[base + parent]).add(bone);
        bones.push(bone);
        inverses.push(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
      }
      fan.bones = bones.slice(base);
      fan.arms = [1, -1].map((side, i) => {
        const [upper, elbow, hand] = fan.bones.slice(3 + i * 6);
        const [knuckles, fingers, thumb] = fan.bones.slice(15 + i * 3);
        hand.scale.setScalar(.86);
        return { side, upper, elbow, hand, knuckles, fingers, thumb };
      });
      const root = fan.bones[0];
      root.position.set(fan.x, 0, fan.z);
      root.rotation.y = fan.yaw;
      root.scale.set(fan.width * fan.scale, fan.scale, fan.scale);
      if (fan.child) fan.bones[2].scale.set(1.34, 1.16, 1.19);
      bounds.expandByPoint(root.position);
      const color = new THREE.Color(fan.color);
      const pieces = [fan.kit === 3 ? pullover : tee, eyePiece, fan.longHair ? long : short];
      if (fan.longHair) pieces.push(brows);
      if (fan.cap) pieces.push(...hat);
      for (const piece of pieces) {
        const offset = pos.length / 3;
        const a = piece.attributes;
        for (const i of piece.vertices) {
          const x = a.position.getX(i), y = a.position.getY(i);
          const z = a.position.getZ(i);
          normal.fromBufferAttribute(a.normal, i);
          // Small triangles at the lip and cheek fold collapse in the LOD.
          // Blend their normals into the jaw to keep the chin softly lit.
          if (!piece.part && y > 1.54 && y < 1.7 && z > .048) {
            face.set(x * 1.5, (y - 1.643) * .72, z).normalize();
            normal.lerp(face, y < 1.615 ? .92 : .45).normalize();
          }
          pos.push(x, y, z);
          normals.push(normal.x, normal.y, normal.z);
          uv.push(a.uv.getX(i), a.uv.getY(i));
          shirt.push(color.r, color.g, color.b);
          look.push(piece.part, fan.kit, fan.tint);
          if (piece.part > 0) {
            skinIndex.push(base + 2, 0, 0, 0);
            skinWeight.push(1, 0, 0, 0);
          } else {
            for (let k = 0; k < 4; k++) {
              skinIndex.push(base + remap[a.skinIndex.getComponent(i, k)]);
              skinWeight.push(a.skinWeight.getComponent(i, k));
            }
          }
        }
        for (const i of piece.indices) index.push(i + offset);
      }
    }
    const g = mesh.geometry;
    g.setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('shirt', new THREE.Float32BufferAttribute(shirt, 3));
    g.setAttribute('look', new THREE.Float32BufferAttribute(look, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    mesh.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4());
    // Positions are local to each skin. Include lifted hands and jumps when
    // culling without scanning the animated vertices on each camera change.
    bounds.min.y = 0;
    bounds.max.y = 2.65;
    mesh.boundingSphere = bounds.expandByScalar(.65).getBoundingSphere(new THREE.Sphere());
    return mesh;
  };
}
