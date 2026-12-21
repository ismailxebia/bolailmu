import * as THREE from 'three';
import { RNG } from '../core/random.js';
import { createGround } from '../world/ground.js';
import { createGrass } from '../world/grass.js';
import { FoliageBuilder, TreeFactory, createFoliageMaterials } from '../world/foliage.js';
import { createCanopyShadows } from '../world/canopyShadows.js';
import { createGlows } from '../world/night.js';
import { goalColliders } from '../game/colliders.js';
import { createBall } from '../world/pitch.js';
import * as KT from '../world/kampung/textures.js';
import { Parts, createKitMaterials, V3 } from '../world/kampung/kit.js';
import { Builder, PlantFactory, addTube, createSwayMaterial, swayMesh, clumpGeometry, createClumpMaterial, createClumps } from '../world/kampung/plants.js';
import { BambooFactory } from '../world/kampung/bamboo.js';
import { RIVER, riverZ, createPlanarReflection, createWaterMaterial, createRiverWater, createPaddyWater } from '../world/kampung/water.js';
import { createRiverBanks, createStones, bankTufts, buildBridge, buildNetFence, createNetMesh } from '../world/kampung/river.js';
import { buildHouse, buildWarung, buildMusholla, buildPosRonda, buildRoad, buildPoles, WALL_COLORS, TRIM_COLORS, DOOR_COLORS } from '../world/kampung/village.js';
import { layoutSawah, plotAt, setPlot, addPad, createDikeMesh, bakeRiceMask, buildSaung, buildScarecrow, createEgrets } from '../world/kampung/sawah.js';
import { createRiceField } from '../world/kampung/rice.js';
import { createBackdrop } from '../world/kampung/backdrop.js';

// Kampung: a small village football field between a kali (river) with
// bamboo on its banks, a concrete lane with houses, a musholla and a warung,
// and rice paddies to the east. Everything is generated from a fixed seed.

export const KFIELD = {
  halfLength: 20,
  halfWidth: 12,
  lineHalf: 0.06,
  centerCircleR: 3.5,
  centerSpotR: 0.14,
  penaltyDepth: 6,
  penaltyHalfWidth: 7.5,
  goalAreaDepth: 2.2,
  goalAreaHalfWidth: 3.6,
  penaltySpot: 5,
  penaltyArcR: 3.2,
  cornerR: 0.8,
  goalHalfWidth: 1.75,
  goalHeight: 1.85,
  goalDepthTop: 0.15,
  netDepthTop: 0, // the fishing net is tied directly to the crossbar
  goalDepthBottom: 1.1,
  barR: 0.065,
  // shallow goal: the old net hangs loose and swallows the ball
  netRebound: 0.03,
};

const KPALETTE = {
  grassDeep: '#467a3a',
  grassMid: '#86aa48',
  grassLight: '#bfd068',
  grassDry: '#c8b96a',
  grassCool: '#5c9060',
  dirt: '#a27a55',
  line: '#e2e4cc',
};

const ROAD = { z1: -23.6, z0: -26.6, gutter: -27.0 };
const NET_Z = -14.05;
const BRIDGE_X = 6;
const FENCE_X = 26.0; // low bamboo fence between the field and the sawah
const MAP_RECT = { x0: -120, z0: -70, x1: 160, z1: 60 };
const FOOTPATH = { z0: 15.3, z1: 16.6 };
const DEG = Math.PI / 180;

const noGrass = () => [
  [-400, -400, 400, ROAD.z1 + 0.2],
  [FENCE_X + 0.3, -400, 400, 400],
  [-400, FOOTPATH.z0, 400, FOOTPATH.z1],
];

// ---- layout ------------------------------------------------------------------------------

function makeHouse(rng, x, z, rot, opts = {}) {
  const w = opts.w ?? rng.range(6.4, 8.8);
  const d = opts.d ?? rng.range(7, 9);
  const plinth = rng.range(0.25, 0.45);
  const wallH = rng.range(3.1, 3.4);
  const T = opts.terrace ?? rng.range(1.6, 2.1);
  const doorX = (rng.chance(0.5) ? -1 : 1) * rng.range(0.6, Math.max(0.7, w / 2 - 1.5));
  const windows = [];
  for (let wx = -w / 2 + 0.95; wx <= w / 2 - 0.9; wx += 1.45) {
    if (Math.abs(wx - doorX) > 1.2) windows.push(wx);
  }
  const roofKey = rng.chance(0.72) ? 'tile' : 'zinc';
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  const toW = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const y1 = plinth + wallH;
  const porchLocal = { x: doorX + (doorX < 0 ? 0.75 : -0.75), y: y1 - 0.72 };
  const [px, pz] = toW(porchLocal.x, 0.14);
  const h = {
    x,
    z,
    rot,
    w,
    d,
    plinth,
    wallH,
    terrace: T,
    doorX,
    windows,
    seed: rng.int(1, 1e6),
    wall: rng.pick(WALL_COLORS),
    trim: rng.pick(TRIM_COLORS),
    door: rng.pick(DOOR_COLORS),
    tileCol: rng.pick(['#d9d4c7', '#c98f6e', '#e7e2d6', '#b9c2c2']),
    roof: rng.chance(0.55) ? 'gable' : 'hip',
    roofKey,
    roofShade: rng.range(0.82, 1.05),
    zincCol: rng.pick(['#c2beb3', '#b3ada1', '#a9a59b', '#c9b9a5']),
    terraceZinc: roofKey === 'tile' && rng.chance(0.35),
    pitch: rng.range(27, 34) * DEG,
    porchLocal,
    porch: { x: px, z: pz, y: porchLocal.y },
    yard: T + (opts.yard ?? 1.1),
    fence: opts.fence ?? rng.pick(['bamboo', 'bamboo', 'wall', 'none']),
    bike: null,
    cage: rng.chance(0.45),
    toren: rng.chance(0.45) ? { x: rng.range(-w / 2 + 0.8, w / 2 - 0.8), color: rng.pick(['#e07b2a', '#2f6fb0', '#e8e8e0', '#3f8a5c']) } : null,
    antenna: rng.chance(0.45) ? rng.range(-w / 2 + 0.6, w / 2 - 0.6) : null,
    dish: rng.chance(0.18) ? rng.range(-w / 2 + 1, w / 2 - 1) : null,
    clothes: opts.clothes === false ? 0 : rng.chance(0.4) ? (rng.chance(0.5) ? -1 : 1) : 0,
    drop: null,
  };
  if (opts.bike !== false && rng.chance(0.4)) {
    h.bike = { x: doorX + (doorX < 0 ? 1.6 : -1.6), z: T + 0.55, rot: rng.range(-0.3, 0.3) + (rng.chance(0.5) ? Math.PI : 0), color: rng.pick(['#c2443a', '#26262a', '#2f6fb0', '#e9e6d8', '#3f8a5c']) };
  }
  const [dx, dz] = toW(doorX * 0.4 + 0.8, 0.5);
  h.drop = { x: dx, z: dz, y: y1 - 0.25 };
  return h;
}

function buildKampungLayout() {
  const rng = new RNG(8128);
  const L = {
    houses: [],
    warung: null,
    musholla: null,
    posRonda: null,
    poles: [],
    bamboo: [],
    bananas: [],
    palms: [],
    trees: [],
    farTrees: [],
    bushes: [],
    lamps: [],
    glows: [],
    sawah: null,
    egrets: [],
    saung: null,
    scarecrow: null,
  };

  // ---- far side: lane, houses, musholla, warung ------------------------------------------
  const FZ = -31.0;
  L.musholla = { x: -27.5, z: -31.0, rot: 0 };
  L.warung = { x: BRIDGE_X + 0.4, z: -29.9, rot: 0 };
  let x = -92;
  while (x < 92) {
    if (x > -37 && x < -20.5) {
      x = -20.5 + rng.range(1.2, 2);
      continue;
    }
    if (x > 2 && x < 10) {
      x = 10.2 + rng.range(0.4, 1.2);
      continue;
    }
    const h = makeHouse(rng, 0, 0, 0);
    const cx = x + h.w / 2 + 0.8;
    if ((cx + h.w / 2 > -37 && cx - h.w / 2 < -20.5) || (cx + h.w / 2 > 2.6 && cx - h.w / 2 < 10)) {
      x += 1.5;
      continue;
    }
    const z = FZ + rng.range(-0.5, 0.3);
    L.houses.push(makeHouse(new RNG(h.seed), cx, z, rng.range(-0.025, 0.025), { yard: 0.9 }));
    x = cx + h.w / 2 + rng.range(1.8, 3.6);
  }
  // second row, staggered, a little rotated, no bikes / fences
  x = -86;
  while (x < 86) {
    const w = rng.range(6, 8.5);
    const cx = x + w / 2;
    const z = -49 + rng.range(-1.2, 1.2);
    L.houses.push(makeHouse(new RNG(rng.int(1, 1e6)), cx, z, rng.range(-0.06, 0.06), { w, fence: 'none', bike: false }));
    x = cx + w / 2 + rng.range(2.5, 6);
  }
  // near side (behind the camera most of the time): houses facing the field
  for (const cx of [-36, -24.5, -12, 4, 17, 29.5]) {
    L.houses.push(makeHouse(new RNG(rng.int(1, 1e6)), cx + rng.range(-1, 1), 27.5 + rng.range(-0.5, 0.8), Math.PI + rng.range(-0.04, 0.04), { fence: rng.pick(['bamboo', 'none']), bike: false, yard: 1.4 }));
  }

  // poles along the verge between the river and the lane
  for (const px of [-66, -42, -18, 12, 36, 60]) {
    L.poles.push({ x: px, z: ROAD.z1 + 0.35, dir: -1, transformer: px === -18 });
  }

  // ---- lamps (night) + glow halos ---------------------------------------------------------
  for (const p of L.poles) {
    L.lamps.push({ x: p.x, z: p.z + p.dir * 1.5, s: 0.85 });
    L.glows.push({ x: p.x, y: 6.27, z: p.z + p.dir * 1.5, color: '#fff2d8', size: 2.3 });
  }
  for (const h of L.houses) {
    L.lamps.push({ x: h.porch.x, z: h.porch.z + Math.cos(h.rot) * 1.2, s: 0.3 });
    L.glows.push({ x: h.porch.x, y: h.porch.y, z: h.porch.z, color: '#ffd9a0', size: 1.1 });
  }
  L.lamps.push({ x: L.warung.x, z: L.warung.z + 1.2, s: 0.45 });
  L.glows.push({ x: L.warung.x, y: 2.15, z: L.warung.z + 0.9, color: '#e8f4ff', size: 1.3 });
  for (const dx of [-1.6, 1.6]) {
    L.lamps.push({ x: L.musholla.x + dx, z: L.musholla.z + 2.6, s: 0.35 });
    L.glows.push({ x: L.musholla.x + dx, y: 3.4, z: L.musholla.z + 2.3, color: '#e9f2ff', size: 1.2 });
  }

  // ---- bamboo ---------------------------------------------------------------------------------
  const clump = (cx, cz, o = {}) =>
    L.bamboo.push({
      x: cx,
      z: cz,
      r: o.r ?? rng.range(1.0, 1.6),
      n: o.n ?? rng.int(22, 34),
      h: o.h ?? rng.range(10, 14.5),
      lean: o.lean ?? [rng.range(-0.25, 0.25), rng.range(-0.25, 0.25)],
      yellow: o.yellow ?? rng.chance(0.08),
      seed: rng.int(1, 1e6),
    });
  // on the far bank, leaning over the water (where the verge is widest)
  for (const bx of [-58, -48, -9, 16, 24, 44, 70]) {
    // centred on the verge between the far bank and the lane
    const edge = riverZ(bx) - RIVER.cut;
    const room = edge - ROAD.z1;
    clump(bx + rng.range(-1, 1), (edge + ROAD.z1) / 2 - 0.1, { lean: [rng.range(-0.2, 0.2), 0.55], r: Math.min(1.0, Math.max(0.55, room * 0.38)) });
  }
  // west grove (dense)
  for (let k = 0; k < 16; k++) {
    clump(-30 - rng.range(0, 34), rng.range(-12, 22), { h: rng.range(11, 15.5), n: rng.int(26, 38) });
  }
  // near side and behind the houses
  for (const [cx, cz] of [[-44, 20], [36, 22], [-8, 40], [12, 38], [-58, -63], [-14, -62], [8, -64], [30, -61], [52, -63], [-40, -64], [72, -62], [-75, -60], [-30, -44.5], [40, -44.8]]) {
    clump(cx + rng.range(-2, 2), cz + rng.range(-2, 2), { h: rng.range(11, 15) });
  }
  // a yellow bamboo by the musholla
  clump(-35.8, -29, { yellow: true, r: 0.7, n: 12, h: 9.5, lean: [-0.2, 0.3] });

  // ---- banana plants, palms, trees, bushes --------------------------------------------------
  const banana = (bx, bz, o = {}) => {
    const n = o.n ?? rng.int(2, 5);
    for (let k = 0; k < n; k++) {
      L.bananas.push({ x: bx + rng.range(-1.2, 1.2), z: bz + rng.range(-1.2, 1.2), h: rng.range(1.9, 3.3), seed: rng.int(1, 1e6), leaves: rng.int(6, 10), bunch: rng.chance(0.3), scale: rng.range(0.8, 1.15) });
    }
  };
  banana(-24.2, 8.5, { n: 3 });
  banana(23.9, 10.5, { n: 2 });
  for (const h of L.houses) {
    if (h.z < -40 || rng.chance(0.45)) continue;
    const side = rng.chance(0.5) ? -1 : 1;
    const bx = h.x + side * (h.w / 2 + 1.3);
    banana(bx, h.z + (Math.abs(h.rot) > 1 ? 1.5 : -1.5), { n: rng.int(1, 3) });
  }
  for (const [bx, bz] of [[-14, 21], [9, 20], [-28, 18], [22, 19], [-52, -24], [-64, 6], [40, -22], [58, -24]]) banana(bx, bz);
  const palm = (px, pz, o = {}) => L.palms.push({ x: px, z: pz, h: o.h ?? rng.range(8.5, 13), seed: rng.int(1, 1e6), lean: o.lean ?? rng.range(0.06, 0.2), yaw: o.yaw ?? rng.range(0, Math.PI * 2) });
  for (const [px, pz] of [[-52, -44.5], [-24, -45], [-6, -44.5], [18, -45], [46, -44.5], [64, -45], [-74, -44.5], [82, -45]]) palm(px + rng.range(-2, 2), pz + rng.range(-0.8, 0.8));
  for (const [px, pz] of [[28.5, -16.5], [46, -16], [68, -16.5], [96, -15.5], [33, 20], [61, 30], [27.8, 4]]) palm(px, pz, { yaw: rng.range(-0.6, 0.6) + Math.PI * 0.5 });
  palm(-22, 16.5, { h: 11, yaw: -0.5 });
  palm(21.5, 17.5, { h: 12, yaw: 0.4 });
  const tree = (tx, tz, scale, species) => {
    const s = scale * rng.range(0.9, 1.1);
    L.trees.push({ x: tx, z: tz, canopyY: 6.2 * s, canopyR: 3.2 * s, trunkR: 0.25 * s, lean: [rng.range(-0.4, 0.4), rng.range(-0.4, 0.4)], species, seed: rng.int(1, 1e6) });
  };
  tree(23.7, -12.6, 1.0, 'dark'); // mango in the corner of the field
  tree(-24.6, 13.2, 0.85, 'fresh');
  tree(-34, -36.5, 1.15, 'dark'); // big shady tree by the musholla
  tree(-2, 24.5, 1.0, 'teal');
  tree(-60, 22, 1.2, 'dark');
  for (const [tx, tz] of [[-80, -45], [-44, -45], [-14, -45], [28, -45], [56, -45], [86, -45], [-24, 40], [20, 42], [-60, -66], [4, -68], [60, -66]]) tree(tx + rng.range(-2, 2), tz + rng.range(-0.8, 0.8), rng.range(0.9, 1.25), rng.pick(['dark', 'teal', 'fresh', 'oak']));
  for (let k = 0; k < 46; k++) {
    const fx = rng.range(-140, 170);
    const fz = rng.range(-95, -60);
    L.farTrees.push({ x: fx, z: fz, h: rng.range(6, 11), r: rng.range(4, 7) });
  }
  for (let k = 0; k < 16; k++) L.farTrees.push({ x: rng.range(-150, -70), z: rng.range(-50, 50), h: rng.range(6, 11), r: rng.range(4, 7) });
  for (let k = 0; k < 14; k++) L.farTrees.push({ x: rng.range(-100, 160), z: rng.range(52, 80), h: rng.range(6, 10), r: rng.range(4, 7) });
  // bougainvillea / hibiscus in front yards
  for (const h of L.houses) {
    if (h.z < -40 || h.rot > 1 || rng.chance(0.5)) continue;
    const bx = h.x + (h.doorX < 0 ? 1 : -1) * rng.range(1.2, h.w / 2);
    L.bushes.push({ x: bx, z: h.z + h.terrace + 0.75, r: rng.range(0.45, 0.7), color: rng.pick(['#3f6e33', '#4a7a36']), flowers: rng.pick(['#e0508a', '#e8533d', '#f4f1ea', '#d84a9a']) });
  }

  // ---- pos ronda, sawah --------------------------------------------------------------------------
  L.posRonda = { x: -22.7, z: -10.6, rot: 90 * DEG };
  const S = (L.sawah = layoutSawah({ x0: FENCE_X + 1.2, x1: 158, z0: -14.4, z1: 48 }));
  // a seedbed right by the field, and a few set pieces so every stage shows
  // up close: golden rice, a freshly planted plot, a flooded one
  const near = S.plots.filter((p) => p.x0 < 62).sort((a, b) => Math.hypot(a.x0 - 30, (a.z0 + a.z1) / 2) - Math.hypot(b.x0 - 30, (b.z0 + b.z1) / 2));
  setPlot(near[0], 'young');
  setPlot(near[1], 'seedbed');
  setPlot(near[2], 'ripe');
  setPlot(near[3], 'seedling');
  setPlot(near[5], 'lush');
  setPlot(near[7], 'flooded');
  setPlot(near[8], 'ripe');
  // saung on a raised grassy pad in a plot corner, ladder down to the dike
  const sp = plotAt(S, 47.5, 2.2);
  const pad = addPad(S, sp);
  L.saung = { x: pad.x, z: pad.z - 1.1, rot: Math.PI };
  const cp = plotAt(S, 38.5, 8.5);
  if (!cp.H) setPlot(cp, 'lush');
  L.scarecrow = { x: (cp.wx0 + cp.wx1) / 2 + 0.6, z: (cp.wz0 + cp.wz1) / 2, rot: 0.3 };
  // egrets wade where the rice is still short
  L.egrets = [];
  const wade = near.filter((p) => ['flooded', 'seedling', 'young'].includes(p.stage) && p !== sp);
  for (let k = 0; k < 4 && wade.length; k++) {
    const p = wade[k % wade.length];
    const off = k >= wade.length ? 1.6 : 0;
    L.egrets.push({ x: (p.wx0 + p.wx1) / 2 + rng.range(-1, 1) + off, z: (p.wz0 + p.wz1) / 2 + rng.range(-1, 1), rot: rng.range(0, Math.PI * 2) });
  }
  // palms in the paddies stand on a dike
  for (const p of L.palms) {
    if (p.x > S.x0 + 1.5 && p.z > S.z0 + 0.5 && p.z < S.z1 - 0.5) {
      p.z = S.zs.reduce((a, z) => (Math.abs(z - p.z) < Math.abs(a - p.z) ? z : a), S.zs[0]);
    }
  }
  return L;
}

// ---- baked ground map (AO, wear, wild grass, where grass grows) ----------------------------------

function bakeKampungMap(L) {
  const rect = MAP_RECT;
  const W = rect.x1 - rect.x0;
  const H = rect.z1 - rect.z0;
  const cw = 1600;
  const ch = Math.round((cw * H) / W);
  const sx = cw / W;
  const sz = ch / H;
  const px = (x) => (x - rect.x0) * sx;
  const pz = (z) => (z - rect.z0) * sz;
  const rng = new RNG(4711);
  const layer = (fill) => {
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d');
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, cw, ch);
    return ctx;
  };
  const blob = (ctx, x, z, rx, rz, alpha, color = '0,0,0', rot = 0) => {
    ctx.save();
    ctx.translate(px(x), pz(z));
    ctx.rotate(rot);
    ctx.scale(rx * sx, rz * sz);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(0.55, `rgba(${color},${alpha * 0.6})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  const rectFill = (ctx, x0, z0, x1, z1, style) => {
    ctx.fillStyle = style;
    ctx.fillRect(px(x0), pz(z0), (x1 - x0) * sx, (z1 - z0) * sz);
  };
  const riverLine = (ctx, off, width, style) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width * sz;
    ctx.beginPath();
    for (let x = rect.x0; x <= rect.x1; x += 2) {
      const z = riverZ(x) + off;
      if (x === rect.x0) ctx.moveTo(px(x), pz(z));
      else ctx.lineTo(px(x), pz(z));
    }
    ctx.stroke();
  };
  const houseRect = (ctx, h, grow, style, zFront = 0) => {
    ctx.save();
    ctx.translate(px(h.x), pz(h.z));
    ctx.rotate(-h.rot);
    ctx.fillStyle = style;
    ctx.fillRect((-h.w / 2 - grow) * sx, (-h.d - grow - 2.2) * sz, (h.w + 2 * grow) * sx, (h.d + grow + 2.2 + h.terrace + zFront) * sz);
    ctx.restore();
  };
  const hl = KFIELD.halfLength;
  const hw = KFIELD.halfWidth;

  // ---- R: ambient occlusion -----------------------------------------------------------
  const ao = layer('#fff');
  for (const b of L.bamboo) {
    blob(ao, b.x, b.z, b.r + 1.4, b.r + 1.4, 0.6);
    blob(ao, b.x, b.z, b.r + 4, b.r + 4, 0.2);
  }
  for (const t of L.trees) {
    blob(ao, t.x, t.z, t.canopyR, t.canopyR, 0.16);
    blob(ao, t.x, t.z, 1.1, 1.1, 0.35);
  }
  for (const b of L.bananas) blob(ao, b.x, b.z, 1.2, 1.2, 0.2);
  for (const p of L.palms) blob(ao, p.x, p.z, 0.8, 0.8, 0.3);
  for (const h of L.houses) {
    ao.filter = 'blur(4px)';
    houseRect(ao, h, 0.5, 'rgba(0,0,0,0.35)');
    ao.filter = 'none';
  }
  for (const s of [-1, 1]) blob(ao, s * (hl + 0.6), 0, 1.1, KFIELD.goalHalfWidth + 0.5, 0.25);
  riverLine(ao, -RIVER.cut - 0.15, 0.5, 'rgba(0,0,0,0.25)');
  riverLine(ao, RIVER.cut + 0.15, 0.5, 'rgba(0,0,0,0.25)');
  blob(ao, L.posRonda.x - 1, L.posRonda.z, 2, 2.2, 0.35);
  // wet mud under the paddy water
  ao.fillStyle = 'rgba(0,0,0,0.38)';
  ao.fillRect(px(L.sawah.x0 + 0.5), pz(L.sawah.z0), (L.sawah.x1 - L.sawah.x0) * sx, (L.sawah.z1 - L.sawah.z0) * sz);
  ao.fillStyle = 'rgba(0,0,0,0.15)';
  ao.fillRect(px(-22.5), pz(NET_Z - 0.15), 45 * sx, 0.3 * sz);

  // ---- G: worn grass -------------------------------------------------------------------
  const wear = layer('#000');
  blob(wear, 0, 0, 5, 3.6, 0.7, '255,255,255');
  for (const s of [-1, 1]) {
    blob(wear, s * (hl - 2.5), 0, 4, 4.5, 0.75, '255,255,255');
    blob(wear, s * (hl - 8), rng.range(-3, 3), 4, 3, 0.4, '255,255,255');
  }
  for (let k = 0; k < 26; k++) {
    blob(wear, rng.range(-hl, hl), rng.range(-hw, hw), rng.range(1.5, 4.5), rng.range(1.2, 3), rng.range(0.25, 0.55), '255,255,255', rng.range(0, 3));
  }
  // touchlines where people stand and watch
  for (let x = -hl; x < hl; x += 2) {
    blob(wear, x + rng.range(-1, 1), -hw - 1.2, 2.2, 0.9, 0.4, '255,255,255');
    blob(wear, x + rng.range(-1, 1), hw + 1.4, 2.2, 1.0, 0.35, '255,255,255');
  }

  // ---- B: wild / long grass -----------------------------------------------------------
  const wild = layer('#000');
  wild.fillStyle = 'rgba(255,255,255,0.55)';
  wild.fillRect(0, 0, cw, ch);
  wild.fillStyle = '#000';
  wild.fillRect(px(-hl - 1.5), pz(-hw - 1.2), (2 * hl + 3) * sx, (2 * hw + 2.4) * sz);
  riverLine(wild, -RIVER.cut - 1.2, 2.2, 'rgba(255,255,255,0.9)');
  riverLine(wild, RIVER.cut + 1.2, 2.2, 'rgba(255,255,255,0.9)');
  for (const b of L.bamboo) blob(wild, b.x, b.z, b.r + 3, b.r + 3, 0.6, '255,255,255');
  for (const b of L.bananas) blob(wild, b.x, b.z, 1.8, 1.8, 0.5, '255,255,255');

  // ---- A: where grass grows at all (0 = bare earth, mud, yards) ----------------------------
  const ga = layer('#fff');
  // the lane, the gutter, house plots (swept yards)
  rectFill(ga, rect.x0, ROAD.z0 - 1.2, rect.x1, ROAD.z1 + 0.25, '#000');
  ga.filter = 'blur(3px)';
  for (const h of L.houses) houseRect(ga, h, 0.9, '#000', h.yard - h.terrace + 0.4);
  ga.filter = 'none';
  for (const b of [L.warung, L.musholla]) blob(ga, b.x, b.z, 6, 5, 1);
  // bank lips
  riverLine(ga, -RIVER.cut - 0.2, 0.55, '#000');
  riverLine(ga, RIVER.cut + 0.2, 0.55, '#000');
  // under bamboo: litter of dry leaves
  for (const b of L.bamboo) {
    blob(ga, b.x, b.z, b.r + 1.2, b.r + 1.0, 1, '0,0,0', rng.range(0, 3));
    for (let k = 0; k < 4; k++) {
      const a = rng.range(0, Math.PI * 2);
      const d = b.r + rng.range(0.6, 2.2);
      blob(ga, b.x + Math.cos(a) * d, b.z + Math.sin(a) * d, rng.range(0.9, 2.0), rng.range(0.6, 1.4), rng.range(0.5, 0.9), '0,0,0', a);
    }
  }
  for (const t of L.trees) blob(ga, t.x, t.z, 1.6, 1.6, 0.7);
  for (const b of L.bananas) blob(ga, b.x, b.z, 0.9, 0.9, 0.6);
  // bare patches on the pitch: goal mouths, centre, worn lanes
  for (const s of [-1, 1]) {
    blob(ga, s * (hl - 1.6), 0, 3.4, 3.2, 1);
    blob(ga, s * (hl - 0.4), 0, 1.4, 2.6, 1);
    blob(ga, s * (hl - KFIELD.penaltySpot), 0, 1.4, 1.2, 0.9);
  }
  blob(ga, 0, 0, 4.2, 2.8, 0.9);
  blob(ga, 1.2, 0.8, 2.2, 1.6, 0.6);
  for (let k = 0; k < 18; k++) blob(ga, rng.range(-hl + 2, hl - 2), rng.range(-hw + 1, hw - 1), rng.range(0.8, 2.6), rng.range(0.6, 2), rng.range(0.35, 0.8), '0,0,0', rng.range(0, 3));
  // paths: bridge -> pitch, near footpath, around the pos ronda
  ga.strokeStyle = 'rgba(0,0,0,0.9)';
  ga.lineCap = 'round';
  ga.lineWidth = 1.1 * sx;
  ga.beginPath();
  ga.moveTo(px(BRIDGE_X), pz(-14.6));
  ga.quadraticCurveTo(px(BRIDGE_X - 0.5), pz(-12.4), px(BRIDGE_X - 2.5), pz(-10.5));
  ga.stroke();
  rectFill(ga, rect.x0, FOOTPATH.z0, rect.x1, FOOTPATH.z1, '#000');
  ga.lineWidth = 1.0 * sx;
  ga.beginPath();
  ga.moveTo(px(-hl - 2), pz(hw + 1));
  ga.quadraticCurveTo(px(-hl - 4), pz(hw + 3), px(-hl - 6), pz(FOOTPATH.z0 + 0.5));
  ga.stroke();
  blob(ga, L.posRonda.x - 1, L.posRonda.z, 2.6, 2.6, 0.9);
  // the sawah: mud under the water, dikes are meshes
  const S = L.sawah;
  rectFill(ga, S.x0 - 0.9, S.z0 - 0.4, rect.x1 + 1, S.z1 + 0.4, '#000');
  rectFill(ga, FENCE_X - 0.3, -16, FENCE_X + 0.6, FOOTPATH.z1, '#000');

  // ---- combine -----------------------------------------------------------------------------
  const a = ao.getImageData(0, 0, cw, ch).data;
  const w = wear.getImageData(0, 0, cw, ch).data;
  const d = wild.getImageData(0, 0, cw, ch).data;
  const g = ga.getImageData(0, 0, cw, ch).data;
  const out = new Uint8Array(cw * ch * 4);
  for (let i = 0; i < cw * ch; i++) {
    out[i * 4] = a[i * 4];
    out[i * 4 + 1] = w[i * 4];
    out[i * 4 + 2] = d[i * 4];
    out[i * 4 + 3] = g[i * 4];
  }
  const tex = new THREE.DataTexture(out, cw, ch, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return { texture: tex, rect: new THREE.Vector4(rect.x0, rect.z0, 1 / W, 1 / H) };
}

// ---- bamboo goals ------------------------------------------------------------------------------

function buildGoals(BB, P, F) {
  const panels = [];
  const gw = F.goalHalfWidth;
  const gh = F.goalHeight;
  const db = F.goalDepthBottom;
  const col = (k) => (t, c) => c.set('#c2ad6e').multiplyScalar(0.9 + (k % 3) * 0.05);
  for (const s of [-1, 1]) {
    const x0 = s * F.halfLength;
    const xb = s * (F.halfLength + db);
    let k = 0;
    for (const z of [-gw, gw]) {
      addTube(BB, [V3(x0, -0.15, z), V3(x0 + s * 0.01, gh + 0.12, z)], { radius: () => 0.06, color: col(k++), seg: 7, vRepeat: 0.42, vOffset: z });
      addTube(BB, [V3(x0, gh - 0.02, z), V3(xb, -0.1, z)], { radius: () => 0.035, color: col(k++), seg: 5, vRepeat: 0.42 });
      // rope lashing at the top corner
      P.cyl('plain', 0.075, 0.075, 0.08, 8, x0, gh, z, '#6b5a3e');
    }
    // crossbar (slightly bowed), back ground bar
    const bar = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      bar.push(V3(x0, gh + 0.01 - Math.sin(Math.PI * t) * 0.03, -gw - 0.18 + (2 * gw + 0.36) * t));
    }
    addTube(BB, bar, { radius: () => 0.055, color: col(5), seg: 7, vRepeat: 0.42 });
    addTube(BB, [V3(xb, 0.04, -gw), V3(xb, 0.04, gw)], { radius: () => 0.035, color: col(6), seg: 5, vRepeat: 0.42 });
    // net: back (sloping) and both sides
    const A = [x0, gh, -gw];
    const B = [x0, gh, gw];
    const C = [xb, 0, gw];
    const D = [xb, 0, -gw];
    const slope = Math.hypot(db, gh);
    panels.push([D, C, B, A, (2 * gw) / 0.12 / 8, slope / 0.12 / 8]);
    for (const z of [-gw, gw]) panels.push([[x0, 0, z], [xb, 0, z], [x0, gh, z], [x0, gh, z], db / 0.12 / 8, gh / 0.12 / 8]);
  }
  return panels;
}

// ---- the map -------------------------------------------------------------------------------------

export const kampungMap = {
  id: 'kampung',
  label: 'Kampung',
  loading: 'Menuju kampung…',
  field: KFIELD,
  ground: {
    field: KFIELD,
    palette: KPALETTE,
    noGrass: noGrass(),
    river: { z: RIVER.z, amp: RIVER.amp, k: RIVER.k, phase: RIVER.phase, water: RIVER.water, cut: RIVER.cut },
    lineStyle: [0.13, 0.75],
  },
  presets: {
    anime: {
      day: { highTint: [1.07, 1.03, 0.94], saturation: 1.14 },
      golden: { highTint: [1.18, 1.025, 0.84], fogColor: '#ffd6b5' },
      night: { shadowTint: [0.84, 0.98, 1.26], fillColor: '#90bbfa' },
    },
    day: {
      sunColor: '#ffe9c6',
      hemiSky: '#86b6ee',
      hemiGround: '#4f5b36',
      fogColor: '#d6e2d3',
      fogNear: 48,
      fogFar: 260,
      zenith: '#68a6dc',
      horizon: '#e2ece0',
    },
    golden: {
      sunColor: '#ffbf78',
      fogColor: '#efd5b6',
      horizon: '#f6d0a4',
      lampGlow: 1.2,
    },
    night: {
      fogColor: '#141e33',
      horizon: '#1a2847',
      zenith: '#060f25',
      hemiIntensity: 0.5,
      exposure: 1.6,
    },
  },
  grass: { area: { x0: -64, x1: 28, z0: -24, z1: 36 }, blade: [0.13, 0.3] },
  // the far side is the net fence (soaks up the ball), the ends are bamboo /
  // a low fence, the near side a footpath
  bounds: { x0: -25.4, x1: FENCE_X - 0.4, z0: NET_Z + 0.3, z1: FOOTPATH.z0 - 0.6, bounce: { x0: 0.35, x1: 0.3, z0: 0.12, z1: 0.4 } },
  trailRect: { x0: -32, z0: -18, x1: 32, z1: 20 },
  birdArea: { x0: -24, x1: 24.5, z0: -13.2, z1: 14 },
  start: { x: -1.6, z: 0.35, yaw: Math.PI / 2 },

  prepare(tex) {
    Object.assign(tex, {
      culm: KT.bambooCulmTexture(),
      bambooLeaf: KT.bambooLeafTexture(),
      bananaLeaf: KT.bananaLeafTexture(),
      bananaStem: KT.bananaStemTexture(),
      genteng: KT.gentengTexture(),
      seng: KT.sengTexture(),
      plaster: KT.plasterTexture(),
      concrete: KT.concreteTexture(),
      fence: KT.fenceTexture(),
      thatch: KT.thatchTexture(),
      sign: KT.signTexture('WARUNG'),
      palmTrunk: KT.palmTrunkTexture(),
      mud: KT.mudTexture(),
    });
    const layout = buildKampungLayout();
    return { layout, parkMap: bakeKampungMap(layout), lamps: layout.lamps };
  },

  async build({ scene, shared, quality, tex, data, env, renderer, step }) {
    const L = data.layout;
    const disposables = [];

    await step('Menggali kali…');
    scene.add(createGround(shared, tex.detail));
    const grass = createGrass(shared, quality, { noGrass: this.ground.noGrass, area: this.grass.area, blade: this.grass.blade });
    scene.add(grass.group);
    const reflection = createPlanarReflection(renderer, scene, {
      y: RIVER.level,
      scale: quality.tier === 'low' ? 0.32 : quality.tier === 'high' ? 0.5 : 0.4,
      interval: quality.tier === 'low' ? 2 : 1,
    });
    disposables.push(reflection);
    const riverMat = createWaterMaterial({ shared, reflection, sky: env.skyUniforms, kind: 'river' });
    const river = createRiverWater(riverMat);
    scene.add(river);
    scene.add(createRiverBanks(tex.mud));
    scene.add(createStones());

    // shared kit: static pieces, swaying bits, static bamboo, small foliage
    const P = new Parts();
    const S = new Builder();
    const BB = new Builder();
    const F = new FoliageBuilder(21);

    const bridge = buildBridge(BB, P, BRIDGE_X);
    const fence = buildNetFence(BB, { z: NET_Z, x0: -22.5, x1: 22.5, gap: [BRIDGE_X - 1.1, BRIDGE_X + 1.1] });
    const netPanels = fence.quads.map(([a, b]) => [[a, 0, NET_Z], [b, 0, NET_Z], [b, fence.h, NET_Z], [a, fence.h, NET_Z], (b - a) / 0.9, fence.h / 0.9]);
    netPanels.push(...buildGoals(BB, P, KFIELD));
    // low bamboo fence along the sawah side
    for (let z = NET_Z; z < FOOTPATH.z0; z += 2.2) {
      addTube(BB, [V3(FENCE_X, -0.1, z), V3(FENCE_X, 0.95, z)], { radius: () => 0.04, color: (t, c) => c.set('#a89a62'), seg: 5, vRepeat: 0.42, vOffset: z });
    }
    for (const y of [0.45, 0.85]) {
      addTube(BB, [V3(FENCE_X + 0.03, y, NET_Z), V3(FENCE_X + 0.03, y, FOOTPATH.z0)], { radius: () => 0.032, color: (t, c) => c.set('#b5a46b'), seg: 5, vRepeat: 0.42, vOffset: y });
    }

    await step('Menanam rumpun bambu…');
    const bamboo = new BambooFactory(77, quality.foliageDensity);
    for (const b of L.bamboo) bamboo.clump(b);
    scene.add(bamboo.build(shared, tex, quality));

    const plants = new PlantFactory();
    for (const b of L.bananas) plants.banana(b);
    for (const p of L.palms) plants.palm(p);
    scene.add(plants.build(shared, tex));

    const foliageMats = createFoliageMaterials(shared, tex.leaf, { alphaToCoverage: quality.msaa > 0 });
    const crownB = new FoliageBuilder(11);
    const trees = new TreeFactory(crownB, quality.foliageDensity);
    for (const t of L.trees) trees.addTree(t);
    const crowns = crownB.build(foliageMats.material, foliageMats.depthMaterial);
    crowns.castShadow = false;
    crowns.receiveShadow = false;
    crowns.name = 'foliage';
    scene.add(crowns);
    scene.add(trees.buildTrunks(tex.bark));
    scene.add(createCanopyShadows(L.trees));
    const far = new FoliageBuilder(12);
    const farF = new TreeFactory(far, 1);
    for (const f of L.farTrees) farF.addFarTree(f);
    const farMesh = far.build(foliageMats.material, foliageMats.depthMaterial);
    farMesh.receiveShadow = false;
    farMesh.name = 'far-trees';
    scene.add(farMesh);

    await step('Membangun rumah-rumah…');
    buildRoad(P, { z0: ROAD.z0, z1: ROAD.z1, gutterZ: ROAD.gutter });
    for (const h of L.houses) buildHouse(P, S, F, BB, h);
    buildWarung(P, S, BB, L.warung);
    buildMusholla(P, L.musholla);
    buildPosRonda(P, BB, L.posRonda);
    buildPoles(P, L.poles, L.houses);
    const shrubs = new TreeFactory(F, quality.foliageDensity);
    for (const b of L.bushes) shrubs.addBush(b);

    await step('Mengairi sawah…');
    const Sw = L.sawah;
    scene.add(createDikeMesh(Sw, tex.mud));
    // keep the rice off the scarecrow's feet
    const sc = L.scarecrow;
    const riceMask = bakeRiceMask(Sw, { keepOut: [[sc.x - 0.3, sc.z - 0.3, sc.x + 0.3, sc.z + 0.3]] });
    disposables.push(riceMask.texture);
    const rice = createRiceField(shared, quality, riceMask);
    disposables.push(rice);
    scene.add(rice.group);
    buildSaung(P, BB, L.saung);
    buildScarecrow(P, BB, S, L.scarecrow);
    const paddyMat = createWaterMaterial({
      shared,
      reflection,
      sky: env.skyUniforms,
      kind: 'paddy',
      rice: { texture: riceMask.texture, rect: riceMask.rect, fade: [rice.far * 0.45, rice.far + 10] },
    });
    const paddy = createPaddyWater(paddyMat, Sw.plots.map((p) => [p.wx0, p.wz0, p.wx1, p.wz1]), 0.06);
    scene.add(paddy);
    reflection.attach(river);
    reflection.attach(paddy);
    const egrets = createEgrets(L.egrets);
    scene.add(egrets.group);

    // reeds and grass tufts on the banks and dikes
    const tufts = bankTufts(RIVER, -95, 95, 8, [[BRIDGE_X - 1.2, BRIDGE_X + 1.2]]);
    const reedGeo = clumpGeometry({ blades: 9, height: 1.15, spread: 0.3, width: 0.02, seed: 4, base: '#4d6b2e', tip: '#b5bd6a', curl: 0.4 });
    scene.add(createClumps(reedGeo, createClumpMaterial(shared, 0.12, 'reed'), tufts.reeds, { name: 'reeds' }));
    const tuftGeo = clumpGeometry({ blades: 8, height: 0.45, spread: 0.5, width: 0.024, seed: 9, base: '#4f6f32', tip: '#a9b866', curl: 0.5 });
    scene.add(createClumps(tuftGeo, createClumpMaterial(shared, 0.07, 'tuft'), tufts.tufts, { name: 'tufts' }));

    // ---- assemble the kit -------------------------------------------------------------------------------
    const mats = createKitMaterials(tex);
    const kit = P.build(mats, {
      glassLit: { cast: false },
      glassDark: { cast: false },
      fence: { cast: true },
    });
    scene.add(kit);
    const culmMats = createSwayMaterial(shared, { map: tex.culm, key: 'culm-static' });
    scene.add(swayMesh(BB.build(), culmMats, { name: 'bamboo-structures' }));
    const swayMats = createSwayMaterial(shared, { side: THREE.DoubleSide, key: 'cloth' });
    if (!S.empty) scene.add(swayMesh(S.build(), swayMats, { name: 'swaying-bits' }));
    const smallF = F.build(foliageMats.material, foliageMats.depthMaterial);
    smallF.castShadow = true;
    smallF.receiveShadow = true;
    smallF.name = 'garden-plants';
    scene.add(smallF);
    const goalNet = createNetMesh(tex.net, netPanels);
    scene.add(goalNet);
    scene.add(createBackdrop(env, shared));

    // ball
    const ballMesh = createBall();
    ballMesh.position.set(0, 0.13, 0);
    scene.add(ballMesh);

    // night: bulbs and street lamps
    const glows = createGlows(L.glows.length, shared);
    L.glows.forEach((g, i) => glows.set(i, g.x, g.y, g.z, g.color, g.size));
    glows.commit(true);
    scene.add(glows.mesh);

    // ---- colliders (only what the player / ball can reach) ------------------------------------------------
    const B = this.bounds;
    const near = (x, z, r) => x > B.x0 - r - 1 && x < B.x1 + r + 1 && z > B.z0 - r - 1 && z < B.z1 + r + 1;
    const colliders = [];
    goalColliders(colliders, KFIELD, 0.065);
    const pt = (x, z, r, h = 99) => near(x, z, r) && colliders.push({ ax: x, az: z, bx: x, bz: z, r, h });
    for (const b of L.bamboo) pt(b.x, b.z, b.r * 0.9);
    for (const p of plants.colliders) pt(p.x, p.z, p.r);
    for (const t of L.trees) pt(t.x, t.z, t.trunkR * 1.6);
    {
      // pos ronda footprint (rotated rectangle) as four capsules
      const pr = L.posRonda;
      const cs = Math.cos(pr.rot);
      const sn = Math.sin(pr.rot);
      const c = [[-1.35, 0.05], [1.35, 0.05], [1.35, -2.05], [-1.35, -2.05]].map(([lx, lz]) => [pr.x + lx * cs + lz * sn, pr.z - lx * sn + lz * cs]);
      for (let i = 0; i < 4; i++) {
        const [ax, az] = c[i];
        const [bx, bz] = c[(i + 1) % 4];
        colliders.push({ ax, az, bx, bz, r: 0.08, h: 99 });
      }
    }

    const glassLit = mats.glassLit;
    return {
      colliders,
      ballMesh,
      goalNet,
      grass,
      glows,
      onEnv(s) {
        glassLit.emissiveIntensity = THREE.MathUtils.smoothstep(s.night, 0.15, 0.9) * 1.0 + s.lamps * 0.05;
      },
      update(dt, ctx) {
        reflection.setFrame(ctx.frame);
        rice.update(ctx.camera);
        egrets.update(dt, shared.uTime.value);
      },
      dispose() {
        for (const d of disposables) d.dispose();
      },
    };
  },
};
