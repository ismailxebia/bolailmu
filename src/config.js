// World layout (meters). Field long axis = X. Camera sits on the +Z side,
// so the "far side" of the park (promenade, road, buildings) is at -Z.

export const FIELD = {
  halfLength: 25,
  halfWidth: 16,
  lineHalf: 0.07,
  centerCircleR: 5,
  centerSpotR: 0.16,
  penaltyDepth: 9,
  penaltyHalfWidth: 10,
  goalAreaDepth: 3.5,
  goalAreaHalfWidth: 5.2,
  penaltySpot: 7,
  penaltyArcR: 5,
  cornerR: 1,
  goalHalfWidth: 2.6,
  goalHeight: 2.1,
  goalDepthTop: 0.9,
  goalDepthBottom: 1.8,
};

export const PARK = {
  // promenade along the far touchline
  farPath: { x0: -95, x1: 95, z0: -23, z1: -19.5 },
  // planted strip (trees, hedge) between promenade and street: z -26.5..-23
  farSidewalk: { x0: -260, x1: 260, z0: -29, z1: -26.5 },
  road: { x0: -260, x1: 260, z0: -36, z1: -29 },
  farSidewalk2: { x0: -260, x1: 260, z0: -43, z1: -36 },
  buildingsZ: -43,
  // loop of paths around the field
  nearPath: { x0: -35, x1: 35, z0: 25, z1: 28 },
  endPathL: { x0: -35, x1: -32, z0: -19.5, z1: 25 },
  endPathR: { x0: 32, x1: 35, z0: -19.5, z1: 25 },
  blanket: { x: -9.5, z: -18.1, w: 2.1, d: 1.6, rot: 0.12 },
  // area covered by the baked "park map" (AO / wear / wild grass)
  mapRect: { x0: -100, z0: -60, x1: 100, z1: 70 },
};

// Rectangles where no grass blades may grow: [x0, z0, x1, z1]
export function noGrassRects() {
  const m = 0.12;
  const r = (o) => [o.x0 - m, o.z0 - m, o.x1 + m, o.z1 + m];
  const b = PARK.blanket;
  return [
    r(PARK.farPath),
    [-400, -400, 400, PARK.farSidewalk.z1 + m],
    r(PARK.nearPath),
    r(PARK.endPathL),
    r(PARK.endPathR),
    [b.x - b.w * 0.55, b.z - b.d * 0.6, b.x + b.w * 0.55, b.z + b.d * 0.6],
  ];
}

export const PALETTE = {
  grassDeep: '#457545',
  grassMid: '#84a84c',
  grassLight: '#bcd170',
  grassDry: '#cac67a',
  grassCool: '#5a8e66',
  dirt: '#94754f',
  line: '#f3f5ea',
};
