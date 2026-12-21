import { FIELD, PALETTE, noGrassRects } from '../config.js';
import { buildLayout } from '../world/layout.js';
import { createParkMap } from '../world/parkMap.js';
import { createGround } from '../world/ground.js';
import { createGrass } from '../world/grass.js';
import { FoliageBuilder, TreeFactory, createFoliageMaterials } from '../world/foliage.js';
import { createFlowers } from '../world/flowers.js';
import { createCanopyShadows } from '../world/canopyShadows.js';
import { createPitchProps } from '../world/pitch.js';
import { createParkProps } from '../world/props.js';
import { createStreet } from '../world/street.js';
import { createGlows } from '../world/night.js';
import { buildColliders } from '../game/colliders.js';

// The city park: a full-size pitch, promenade with lamps, a street with cars
// and town houses on the far side.
export const parkMap = {
  id: 'park',
  label: 'Taman',
  loading: 'Menyiapkan taman…',
  field: FIELD,
  ground: { field: FIELD, palette: PALETTE, noGrass: noGrassRects() },
  presets: null,
  grass: { area: { x0: -64, x1: 64, z0: -28, z1: 36 }, blade: [0.145, 0.25] },
  bounds: { x0: -35, x1: 35, z0: -19.3, z1: 22.5 },
  trailRect: { x0: -40, z0: -24, x1: 40, z1: 28 },
  birdArea: { x0: -30, x1: 30, z0: -17.2, z1: 21.5 },
  start: { x: -1.6, z: 0.35, yaw: Math.PI / 2 },

  prepare() {
    const layout = buildLayout();
    return { layout, parkMap: createParkMap(layout), lamps: layout.lamps };
  },

  async build({ scene, shared, quality, tex, data, step }) {
    const { layout } = data;
    await step('Menanam rumput…');
    scene.add(createGround(shared, tex.detail));
    const grass = createGrass(shared, quality, { noGrass: this.ground.noGrass, area: this.grass.area, blade: this.grass.blade });
    scene.add(grass.group);
    scene.add(createFlowers(layout, shared, quality.flowerDensity));

    await step('Menumbuhkan pohon…');
    const foliageMats = createFoliageMaterials(shared, tex.leaf, { alphaToCoverage: quality.msaa > 0 });
    // tree crowns: no shadow-map casting/receiving (VSM would also draw receivers
    // into the map); their shadows come from the painted canopy cookies below
    const crownB = new FoliageBuilder(11);
    const trees = new TreeFactory(crownB, quality.foliageDensity);
    for (const t of layout.trees) trees.addTree(t);
    const crowns = crownB.build(foliageMats.material, foliageMats.depthMaterial);
    crowns.castShadow = false;
    crowns.receiveShadow = false;
    crowns.name = 'foliage';
    scene.add(crowns);
    scene.add(trees.buildTrunks(tex.bark));
    scene.add(createCanopyShadows(layout.trees));
    // bushes and hedges keep real leafy shadows (small, close to the ground)
    const lowB = new FoliageBuilder(13);
    const shrubs = new TreeFactory(lowB, quality.foliageDensity);
    for (const b of layout.bushes) shrubs.addBush(b);
    for (const h of layout.hedges) {
      lowB.hedge({ x0: h.x0, x1: h.x1, z: h.z, h: h.h, d: h.d, leaf: '#335f2e', tip: '#6f9a45', density: quality.foliageDensity });
    }
    const bushes = lowB.build(foliageMats.material, foliageMats.depthMaterial);
    bushes.castShadow = true;
    bushes.receiveShadow = true;
    bushes.name = 'bushes';
    scene.add(bushes);

    const far = new FoliageBuilder(12);
    const farFactory = new TreeFactory(far, 1);
    for (const f of layout.farTrees) farFactory.addFarTree(f);
    const farMesh = far.build(foliageMats.material, foliageMats.depthMaterial);
    farMesh.receiveShadow = false;
    farMesh.name = 'far-trees';
    scene.add(farMesh);

    await step('Menata taman…');
    const pitch = createPitchProps(tex.net);
    scene.add(pitch.group);
    const props = createParkProps(layout, tex);
    scene.add(props.group);
    const street = createStreet(tex, shared);
    scene.add(street.group);
    const colliders = buildColliders(layout);

    // night: glowing lanterns and car lights
    const lampSpots = layout.lamps.map((l) => ({ x: l.x, y: (l.z < -35 ? 0.15 : 0.05) + 3.84, z: l.z }));
    const glows = createGlows(lampSpots.length + street.moving.length * 4, shared);
    lampSpots.forEach((l, i) => glows.set(i, l.x, l.y, l.z, '#ffc77a', 2.6));
    const CAR_LIGHTS = [
      [1.9, 0.72, 0.56, '#fff0cf', 1.5],
      [1.9, 0.72, -0.56, '#fff0cf', 1.5],
      [-1.92, 0.74, 0.56, '#ff3b26', 0.6],
      [-1.92, 0.74, -0.56, '#ff3b26', 0.6],
    ];
    street.moving.forEach((car, c) => {
      CAR_LIGHTS.forEach(([, , , color, size], k) => glows.set(lampSpots.length + c * 4 + k, 0, -100, 0, color, size));
    });
    glows.commit(true);
    scene.add(glows.mesh);

    return {
      colliders,
      ballMesh: pitch.ball,
      goalNet: pitch.net,
      grass,
      glows,
      onEnv(s) {
        props.lampGlass.emissiveIntensity = s.lampGlow;
      },
      update(dt) {
        street.update(dt);
        pitch.update(shared.uTime.value, shared.uWind.value);
        if (shared.uLamps.value < 0.01) return;
        street.moving.forEach((car, c) => {
          const cs = Math.cos(car.rotation.y);
          const sn = Math.sin(car.rotation.y);
          CAR_LIGHTS.forEach(([lx, ly, lz], k) => {
            glows.move(lampSpots.length + c * 4 + k, car.position.x + lx * cs + lz * sn, car.position.y + ly, car.position.z - lx * sn + lz * cs);
          });
        });
        glows.commit();
      },
    };
  },
};
