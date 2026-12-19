import { RNG } from '../core/random.js';
import { FIELD, PARK } from '../config.js';

// Deterministic placement of everything in the park. Pure data — meshes are
// built elsewhere, and the baked park map (AO / wear) is painted from it too.

export const SPECIES = {
  oak: { leaf: '#4b7a2d', tip: '#8db24a', size: 1.0 },
  linden: { leaf: '#5d8f35', tip: '#a3c25a', size: 1.0 },
  dark: { leaf: '#2f5b33', tip: '#5f8f45', size: 1.05 },
  fresh: { leaf: '#77a33d', tip: '#bcd36a', size: 0.95 },
  teal: { leaf: '#3a6c4a', tip: '#76a35a', size: 1.0 },
};
const SPECIES_KEYS = Object.keys(SPECIES);

export function buildLayout() {
  const rng = new RNG(20251);
  const L = {
    trees: [],
    bushes: [],
    hedges: [],
    benches: [],
    lamps: [],
    bins: [],
    bikes: [],
    flowerBeds: [],
    farTrees: [],
  };

  const tree = (x, z, scale = 1, species = null, low = 1) => {
    const s = scale * rng.range(0.85, 1.15);
    L.trees.push({
      x,
      z,
      canopyY: 6.4 * s * low,
      canopyR: 3.4 * s * (low < 1 ? 1.12 : 1),
      trunkR: 0.24 * s,
      lean: [rng.range(-0.35, 0.35), rng.range(-0.35, 0.35)],
      species: species || rng.pick(SPECIES_KEYS),
      seed: rng.int(1, 1e6),
    });
  };

  // ---- far side: promenade with lamps, benches, bins ----------------------
  const fp = PARK.farPath;
  const lampXs = [-74, -60, -46, -33, -20, -6, 9, 23, 37, 51, 65, 79];
  for (const x of lampXs) L.lamps.push({ x, z: fp.z0 + 0.35 });
  const benchXs = [-67, -53, -39.5, -26.5, -13, 1.5, 16, 30, 44, 58, 72];
  for (const x of benchXs) {
    L.benches.push({ x, z: fp.z0 + 0.75, rot: 0 });
    if (rng.chance(0.55)) L.bins.push({ x: x + 1.45, z: fp.z0 + 0.55 });
  }
  L.bikes.push({ x: 18.2, z: fp.z0 + 1.1, rot: 0.25, lean: 0.24, color: '#3f8f8a' });
  L.bikes.push({ x: -31.6, z: fp.z0 + 0.9, rot: -0.15, lean: -0.22, color: '#d9823b' });

  // trees in the planted strip between promenade and street (gap in the middle
  // so the street stays visible behind the centre circle)
  const stripZ = (PARK.farPath.z0 + PARK.farSidewalk.z1) / 2;
  for (const x of [-78, -66, -54, -43, -31, -21, 22, 31.5, 43, 54, 66, 78]) {
    tree(x + rng.range(-1.2, 1.2), stripZ + rng.range(-0.5, 0.4), rng.range(1.0, 1.2));
  }
  tree(-13.5, stripZ - 0.3, 0.85);
  tree(13.5, stripZ + 0.2, 0.8);
  // a smaller ornamental tree inside the gap
  tree(-4.5, stripZ, 0.62, 'fresh');

  // clipped hedge along the back of the strip
  L.hedges.push({ x0: -82, x1: -12, z: PARK.farSidewalk.z1 + 0.55, h: 0.95, d: 0.9 });
  L.hedges.push({ x0: 13, x1: 82, z: PARK.farSidewalk.z1 + 0.55, h: 0.95, d: 0.9 });
  // flowering shrubs in the gap
  for (let x = -11; x <= 12; x += rng.range(1.6, 2.4)) {
    L.bushes.push({
      x,
      z: stripZ + rng.range(-0.8, 0.9),
      r: rng.range(0.7, 1.15),
      color: rng.pick(['#4e7d34', '#3f6f36', '#5b8a3a']),
      flowers: rng.pick(['#f2a7b8', '#f7f1e3', '#c9a3e6', '#f7d26a', null]),
    });
  }
  // wildflower beds along the field side of the promenade
  for (const x of [-58, -41, -24.5, -7, 11, 27.5, 45, 61]) {
    L.flowerBeds.push({ x: x + rng.range(-2, 2), z: fp.z1 + 0.75, rx: rng.range(3, 5.5), rz: 0.75, density: 1 });
  }

  // street trees + lamps on the far sidewalk (fill the top of the frame)
  for (let x = -96; x <= 96; x += rng.range(9.5, 12.5)) {
    tree(x, PARK.farSidewalk2.z1 - 2.2 + rng.range(-0.3, 0.3), rng.range(1.0, 1.15), rng.pick(['linden', 'oak', 'fresh', 'teal']), 0.74);
  }
  for (const x of [-77, -49, -21, 7, 35, 63]) L.lamps.push({ x, z: PARK.farSidewalk2.z1 - 0.5 });

  // ---- near side (mostly behind the camera, casts shadows on the pitch) ---
  const np = PARK.nearPath;
  // big shade trees along the near touchline: their dappled shade falls on
  // the near third of the pitch (bottom of the broadcast view)
  for (const x of [-52, -39, -27.5, -15, -2.5, 9.5, 21.5, 33, 46]) {
    tree(x + rng.range(-1.5, 1.5), FIELD.halfWidth + rng.range(2.6, 5.2), rng.range(1.12, 1.35));
  }
  for (const x of [-46, -20, 6, 30, 52]) tree(x + rng.range(-2, 2), np.z1 + rng.range(3, 7), rng.range(0.9, 1.2));
  for (const x of [-28, -10, 8, 26]) L.lamps.push({ x, z: np.z0 + 0.3 });
  for (const x of [-19, -1, 17]) L.benches.push({ x, z: np.z1 - 0.7, rot: Math.PI });
  for (let x = -33; x <= 33; x += rng.range(2.5, 4.5)) {
    L.bushes.push({ x, z: np.z1 + rng.range(0.9, 1.6), r: rng.range(0.6, 1.1), color: rng.pick(['#3f6f36', '#4e7d34']), flowers: rng.chance(0.3) ? '#f7f1e3' : null });
  }

  // ---- ends of the pitch --------------------------------------------------
  for (const side of [-1, 1]) {
    // a couple of trees just behind each goal line -> shade into the box
    tree(side * (FIELD.halfLength + 4.2), rng.range(-13, -8), rng.range(0.9, 1.05));
    tree(side * (FIELD.halfLength + 4.6), rng.range(7, 12), rng.range(0.9, 1.05));
    for (let i = 0; i < 7; i++) {
      tree(side * rng.range(39, 62), rng.range(-17, 22), rng.range(0.9, 1.25));
    }
    const ex = side * (side < 0 ? -PARK.endPathL.x0 : PARK.endPathR.x1);
    L.lamps.push({ x: ex - side * 0.3, z: -8 });
    L.lamps.push({ x: ex - side * 0.3, z: 10 });
    L.benches.push({ x: ex - side * 0.7, z: 1, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2 });
    for (let i = 0; i < 6; i++) {
      L.bushes.push({
        x: side * rng.range(36.5, 38.5),
        z: rng.range(-18, 22),
        r: rng.range(0.7, 1.2),
        color: rng.pick(['#3f6f36', '#4e7d34', '#5b8a3a']),
        flowers: rng.chance(0.4) ? rng.pick(['#f2a7b8', '#f7f1e3', '#c9a3e6']) : null,
      });
    }
  }

  // ---- distant tree line closing the horizon ------------------------------
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2 + rng.range(-0.03, 0.03);
    let x = Math.cos(a) * rng.range(92, 110);
    let z = Math.sin(a) * rng.range(64, 78) + 8;
    if (z < -40) z = rng.range(-78, -66); // behind the buildings
    L.farTrees.push({ x, z, r: rng.range(6, 9.5), h: rng.range(7, 11) });
  }

  return L;
}
