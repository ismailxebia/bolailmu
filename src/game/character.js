import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressBody, dressHead } from './outfit.js';
import { createRig } from './rig.js';

// glTF with its buffer embedded (one self-contained file). new URL(...,
// import.meta.url): Vite emits the file in the build, and it also works when
// the source is served as is.
const playerUrl = new URL('../assets/player.gltf.json', import.meta.url).href;

// The footballer: a properly skinned body (the CC0 mannequin from Quaternius'
// "Universal Animation Library", models by @Quaternius) dressed in our own kit
// (outfit.js), animated with motion-capture locomotion, foot locking and a keyed
// kick (rig.js). Forward is +z; about 1.66 m tall.

const SCALE = 0.91;

export async function createCharacter(loader = new GLTFLoader()) {
  const gltf = await loader.loadAsync(playerUrl);
  const model = gltf.scene;
  model.name = 'player-model';
  model.scale.setScalar(SCALE);

  const { body, material } = dressBody(model);
  const face = dressHead(body, body.skeleton);

  const root = new THREE.Group();
  root.name = 'player';
  root.add(model);
  root.updateMatrixWorld(true);

  const rig = createRig({ root, model, clips: gltf.animations });

  return {
    root,
    meshes: [body, ...face.meshes],
    material,
    feet: rig.feet,
    // st: { speed, vel, yawRate, accelFwd, accelSide, look }
    update: (dt, st) => rig.update(dt, st),
    kick: rig.kick,
    // a dribble touch with foot i (0 left, 1 right) on point c in `at` seconds
    touch: (i, c, at, onTouch) => rig.touch(i, c, at, onTouch),
    snapFeet: () => rig.snapFeet(),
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
