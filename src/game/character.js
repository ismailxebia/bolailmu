import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressBody, dressHead } from './outfit.js';
import { dressUniversal, KEEPER_KIT, ALLY_KEEPER_KIT, OPPONENT_KIT } from './universalKit.js';
import { createOutfieldRig } from './outfieldRig.js';
import { createKeeperRig } from './keeperRig.js';

// glTF with its buffer embedded (one self-contained file). new URL(...,
// import.meta.url): Vite emits the file in the build, and it also works when
// the source is served as is.
const classicUrl = new URL('../assets/player.gltf.json', import.meta.url).href;
const universalUrl = new URL('../assets/universal/player.gltf.json', import.meta.url).href;
const keeperHairUrl = new URL('../assets/universal/keeper-hair.gltf.json', import.meta.url).href;
const opponentHeadUrl = new URL('../assets/universal/opponent-head.gltf.json', import.meta.url).href;
const opponentHairUrl = new URL('../assets/universal/opponent-hair.png', import.meta.url).href;
const opponentHairNormalUrl = new URL('../assets/universal/opponent-hair-normal.png', import.meta.url).href;

// Both meshes use the original 53 joints and motion clips. Forward is +z.
function dressClassic(model) {
  const { body, material } = dressBody(model);
  const face = dressHead(body, body.skeleton);
  return { meshes: [body, ...face.meshes], material };
}

const SCALE = 0.91;
const KEEPER_SCALE = 0.95;

// Subtle padded cuff + palm shells locked in bind space to DEF-handL / DEF-handR
// so the goalkeeper's hands read clearly from the broadcast camera without
// altering the shared Quaternius glTF geometry.
function attachKeeperGloves(body, kit = KEEPER_KIT) {
  const { bones, boneInverses } = body.skeleton;
  const gloveMat = new THREE.MeshStandardMaterial({
    color: kit.gloveMain,
    roughness: 0.56,
    metalness: 0.04,
  });
  gloveMat.name = 'keeper-glove';
  const cuffMat = new THREE.MeshStandardMaterial({
    color: kit.trim,
    roughness: 0.65,
    metalness: 0,
  });
  cuffMat.name = 'keeper-glove-cuff';
  const accentMat = new THREE.MeshStandardMaterial({
    color: kit.gloveAccent,
    roughness: 0.5,
    metalness: 0.05,
  });
  accentMat.name = 'keeper-glove-accent';
  // Padding follows the metacarpals only. Leave the five finger chains
  // exposed so the glove can wrap around the ball.
  const padGeo = new THREE.SphereGeometry(1, 14, 8).scale(0.061, 0.029, 0.055);
  const backGeo = new THREE.SphereGeometry(1, 14, 8).scale(0.048, 0.015, 0.047);
  const cuffGeo = new THREE.CylinderGeometry(0.04, 0.037, 0.064, 12);
  cuffGeo.rotateZ(Math.PI / 2);
  const gloveMeshes = [];
  for (const side of [1, -1]) {
    const suffix = side > 0 ? 'L' : 'R';
    const i = bones.findIndex((b) => b.name === `DEF-hand${suffix}`);
    if (i < 0) continue;
    const frame = new THREE.Group();
    frame.name = `keeper-glove-frame-${suffix}`;
    boneInverses[i].decompose(frame.position, frame.quaternion, frame.scale);
    const pad = new THREE.Mesh(padGeo, gloveMat);
    pad.position.set(side * 0.798, 1.434, -0.056);
    pad.castShadow = true;
    pad.receiveShadow = true;
    const back = new THREE.Mesh(backGeo, accentMat);
    back.position.set(side * 0.798, 1.454, -0.061);
    back.castShadow = true;
    back.receiveShadow = true;
    const cuff = new THREE.Mesh(cuffGeo, cuffMat);
    cuff.position.set(side * 0.708, 1.437, -0.065);
    cuff.castShadow = true;
    cuff.receiveShadow = true;
    frame.add(pad, back);
    const forearm = bones.indexOf(bones[i].parent);
    const strap = new THREE.Group();
    boneInverses[forearm].decompose(strap.position, strap.quaternion, strap.scale);
    strap.add(cuff);
    bones[forearm].add(strap);
    bones[i].add(frame);
    gloveMeshes.push(pad, back, cuff);
  }
  return gloveMeshes;
}

export async function createCharacter(
  loader = new GLTFLoader(),
  variant = new URLSearchParams(globalThis.location?.search).get('player'),
) {
  const classic = variant === 'classic';
  const opponent = variant === 'opponent';
  const ujang = variant === 'ujang';
  const [gltf, opponentHead] = await Promise.all([
    loader.loadAsync(classic ? classicUrl : universalUrl),
    opponent ? loader.loadAsync(opponentHeadUrl) : Promise.resolve(null),
  ]);
  const model = gltf.scene;
  model.name = opponent ? 'opponent-model' : 'player-model';
  model.scale.setScalar(SCALE);

  const { meshes, material } = classic ? dressClassic(model) : await dressUniversal(model, { role: opponent ? 'opponent' : ujang ? 'ujang' : 'player' });
  const activeMeshes = [...meshes];
  let updateBand;
  if (ujang) {
    // Head accessories inherit the same inverse-bind frame as the hair.
    const band = new THREE.Group();
    band.name = 'ujang-headband';
    band.position.set(0, 1.719, -0.004);
    band.rotation.x = -0.095;
    model.getObjectByName('head-frame').add(band);
    const green = new THREE.MeshStandardMaterial({ color: 0x008353, roughness: 0.8 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffcd29, roughness: 0.6 });
    for (const [cloth, r, h] of [[green, 1, 0.042], [gold, 1.012, 0.007]]) {
      const strip = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 36, 1, true), cloth);
      strip.scale.set(0.106, 1, 0.125);
      strip.receiveShadow = true;
      band.add(strip);
      activeMeshes.push(strip);
    }
    // Pivot at the knot so the ribbons never separate from the band.
    const ribbon = new THREE.BoxGeometry(0.026, 0.006, 0.14).translate(0, 0, -0.07);
    const ties = [-1, 1].map(sign => {
      const tie = new THREE.Mesh(ribbon, green);
      tie.position.set(0.048 + 0.009 * sign, -0.008, -0.104);
      band.add(tie);
      activeMeshes.push(tie);
      return tie;
    });
    let flutter = 0, lift = 0;
    updateBand = (dt, st) => {
      const wind = Math.min(1, (st.speed || 0) * 0.14 + (st.action?.type === 'anaconda' ? 0.85 : 0));
      lift = THREE.MathUtils.damp(lift, wind, 7, dt);
      flutter += dt * (4 + 13 * lift);
      for (let i = 0; i < ties.length; i++) {
        ties[i].rotation.x = -0.76 + i * 0.29 + lift * 0.62 + (0.07 + 0.16 * lift) * Math.sin(flutter + 1.65 * i);
        ties[i].rotation.y = 0.17 - i * 0.54 + lift * 0.20 * Math.sin(flutter * 0.77 + i);
      }
    };
  }
  if (opponent) {
    const defaultHair = model.getObjectByName('player-hair');
    if (defaultHair) {
      defaultHair.visible = false;
      activeMeshes.splice(activeMeshes.indexOf(defaultHair), 1);
    }
    const frame = model.getObjectByName('head-frame');
    const parts = [];
    opponentHead.scene.traverse((o) => {
      if (o.isMesh) parts.push(o);
    });
    let hairMap = null;
    let hairNormal = null;
    if (typeof document !== 'undefined') {
      const textures = new THREE.TextureLoader();
      [hairMap, hairNormal] = await Promise.all([
        textures.loadAsync(opponentHairUrl),
        textures.loadAsync(opponentHairNormalUrl),
      ]);
      hairMap.colorSpace = THREE.SRGBColorSpace;
      hairMap.flipY = hairNormal.flipY = false;
      hairMap.wrapS = hairMap.wrapT = hairNormal.wrapS = hairNormal.wrapT = THREE.RepeatWrapping;
    }
    for (const part of parts) {
      const role = part.material.name;
      const hair = role === 'opponent-hair';
      part.material = new THREE.MeshStandardMaterial({
        color: role === 'opponent-beard' ? 0x2c211c : role === 'opponent-brows' ? 0x241a16 : hair ? 0x453832 : OPPONENT_KIT.hair,
        roughness: hair ? 0.72 : 0.8,
        side: THREE.DoubleSide,
        map: hair ? hairMap : null,
        normalMap: hair ? hairNormal : null,
      });
      part.material.name = role;
      part.castShadow = true;
      part.receiveShadow = true;
      frame?.add(part);
      activeMeshes.push(part);
    }
  }

  const root = new THREE.Group();
  root.name = opponent ? 'opponent' : ujang ? 'ujang' : 'player';
  root.add(model);
  root.updateMatrixWorld(true);

  const rig = createOutfieldRig({ root, model, clips: gltf.animations });

  return {
    root,
    meshes: activeMeshes,
    material,
    feet: rig.feet,
    // st: { speed, vel, yawRate, accelFwd, accelSide, look }
    update(dt, st) {
      rig.update(dt, st);
      updateBand?.(dt, st);
    },
    kick: rig.kick,
    // a dribble touch with foot i (0 left, 1 right) on point c in `at` seconds
    touch: (i, c, at, onTouch) => rig.touch(i, c, at, onTouch),
    snapFeet: () => rig.snapFeet(),
    getCapsules: (out) => rig.getCapsules(out),
    getFootContact: (side, out) => rig.getFootContact(side, out),
    getThighCenter: (side, out) => rig.getThighCenter(side, out),
    KICK_HIT: rig.KICK_HIT,
    set onFootDown(fn) {
      rig.api.onFootDown = fn;
    },
    get kicking() {
      return rig.kicking;
    },
    get kickTime() {
      return rig.kickTime;
    },
    get kickFired() {
      return rig.kickFired;
    },
    get gait() {
      return rig.gait;
    },
  };
}

export async function createOpponentCharacter(loader = new GLTFLoader()) {
  return createCharacter(loader, 'opponent');
}

export async function createGoalkeeperCharacter(loader = new GLTFLoader(), variant = 'enemy') {
  const ally = variant === 'ally';
  const kit = ally ? ALLY_KEEPER_KIT : KEEPER_KIT;
  const [gltf, hairGltf] = await Promise.all([
    loader.loadAsync(universalUrl),
    loader.loadAsync(keeperHairUrl),
  ]);
  const model = gltf.scene;
  model.name = ally ? 'ally-keeper-model' : 'keeper-model';
  model.scale.setScalar(KEEPER_SCALE);

  const { meshes, material } = await dressUniversal(model, { role: ally ? 'ally_keeper' : 'keeper' });
  const body = model.getObjectByName('player-body');
  const defaultHair = model.getObjectByName('player-hair');
  const headFrame = model.getObjectByName('head-frame');

  // Enemy keeper wears the sculpted buzz-cut + beard; ally keeper wears the clean
  // athletic swept hairstyle in deep chestnut so the two keepers read instantly apart.
  let activeMeshes = [...meshes];
  if (!ally) {
    let keeperHair = null;
    hairGltf.scene.traverse((o) => {
      if (o.isMesh && !keeperHair) keeperHair = o;
    });
    activeMeshes = meshes.filter((m) => m !== defaultHair);
    if (defaultHair) defaultHair.visible = false;
    if (keeperHair && headFrame) {
      keeperHair.name = 'keeper-hair';
      const hairMat = new THREE.MeshStandardMaterial({
        color: kit.hair,
        roughness: 0.8,
        metalness: 0,
        side: THREE.DoubleSide,
      });
      if (defaultHair?.material?.map) hairMat.map = defaultHair.material.map;
      hairMat.name = 'keeper-hair-mat';
      keeperHair.material = hairMat;
      keeperHair.castShadow = true;
      keeperHair.receiveShadow = true;
      headFrame.add(keeperHair);
      activeMeshes.push(keeperHair);
    }
  }
  const gloveMeshes = attachKeeperGloves(body, kit);

  const root = new THREE.Group();
  root.name = ally ? 'ally-keeper' : 'keeper';
  root.add(model);
  root.updateMatrixWorld(true);

  const rig = createKeeperRig({ root, model, clips: gltf.animations });

  return {
    root,
    meshes: [...activeMeshes, ...gloveMeshes],
    material,
    feet: rig.feet,
    rig,
    update: (dt, st) => rig.update(dt, st),
    kick: rig.kick,
    snapFeet: () => rig.snapFeet(),
    getCapsules: (out) => rig.getCapsules(out),
    getHandPos: (side, out) => rig.getHandPos(side, out),
    KICK_HIT: rig.KICK_HIT,
    set onFootDown(fn) {
      rig.api.onFootDown = fn;
    },
    get kicking() {
      return rig.kicking;
    },
    get kickTime() {
      return rig.kickTime;
    },
    get kickFired() {
      return rig.kickFired;
    },
    get gait() {
      return rig.gait;
    },
  };
}
