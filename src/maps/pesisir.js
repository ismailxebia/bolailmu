import * as THREE from 'three';
import { RNG } from '../core/random.js';
import { createGrass } from '../world/grass.js';
import { createFoliageMaterials } from '../world/foliage.js';
import { createCanopyShadows } from '../world/canopyShadows.js';
import { createGlows } from '../world/night.js';
import { goalColliders } from '../game/colliders.js';
import { createBall } from '../world/pitch.js';
import * as KT from '../world/kampung/textures.js';
import { createNetMesh } from '../world/kampung/river.js';
import { createPlanarReflection } from '../world/kampung/water.js';
import { Builder, PlantFactory, clumpGeometry, createClumpMaterial, createClumps, createSwayMaterial, swayMesh } from '../world/kampung/plants.js';
import { WearParts, createWearMaterial, WEAR } from '../world/makam/materials.js';
import { createMist } from '../world/makam/mist.js';
import { COAST, groundHeight, tideLevel, bay } from '../world/pesisir/coast.js';
import { createSea } from '../world/pesisir/sea.js';
import { createCoastGround } from '../world/pesisir/ground.js';
import { PALETTES, buildJukung, createFloatingBoats } from '../world/pesisir/boats.js';
import {
  WALL_PASTELS,
  TRIMS,
  buildStiltHouse,
  buildFishRack,
  buildNetLine,
  buildJetty,
  buildWarung,
  buildLighthouse,
  buildBagan,
  buildBeachGoals,
  buildLogs,
  buildHammock,
} from '../world/pesisir/village.js';
import { CoastPlants, liftSince } from '../world/pesisir/plants.js';
import { createIslands } from '../world/pesisir/islands.js';

// Pesisir: the village pitch on the edge of a fishing village, at low tide.
// Sand and grass mixed on the pitch; beyond the far touchline a low dune with
// creepers and coconut palms leaning out to sea, jukung drawn up on the beach,
// and the sea itself (coast.js / sea.js), whose waves break in time with the
// swash running up the sand. Stilt houses at the left end and behind the near
// side, a warung and the jetty at the right, a lighthouse on the rocks, the
// lift-net platforms lit up at sea at night. The tide comes in slowly during
// play (the swash, the wet sand and the boats all follow it).

export const PFIELD = {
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
  netDepthTop: 0, // a fishing net tied straight to the crossbar
  goalDepthBottom: 1.1,
  barR: 0.055,
  netRebound: 0.04,
};

// salt-tough coastal grass, a little sandy
const PPALETTE = {
  grassDeep: '#4b7434',
  grassMid: '#7c9a48',
  grassLight: '#b9b56e',
  grassDry: '#d0bd82',
  grassCool: '#5c8458',
  dirt: '#c9b38c',
  line: '#f3f0e4',
};

const FOOTPATH = { z0: 15.3, z1: 16.5 };
const LOG_Z = -14.25;
const MAP_RECT = { x0: -110, z0: -80, x1: 110, z1: 60 };
const JETTY = { x: 30, z0: -19.5, z1: -74 };
const LOG_GAPS = [-17.1, -5.6, 4.2, 14.4];

// ---- layout ------------------------------------------------------------------------------------

function buildLayout() {
  const rng = new RNG(808);
  const L = {
    houses: [],
    racks: [],
    nets: [],
    beached: [],
    afloat: [],
    palms: [],
    pandan: [],
    ketapang: [],
    mangroves: [],
    casuarinas: [],
    creepers: [],
    tufts: [],
    logs: [],
    lamps: [],
    glows: [],
    strings: [],
    warung: { x: 34.5, z: -5, rot: -Math.PI / 2, seed: 7 },
    lighthouse: { x: -44, z: -80, seed: 9 },
    bagans: [
      { x: -30, z: -140, seed: 3 },
      { x: 42, z: -175, seed: 4 },
      { x: -105, z: -205, seed: 5 },
    ],
  };
  const house = (x, z, rot, o = {}) =>
    L.houses.push({
      x,
      z,
      rot,
      w: o.w ?? rng.range(5.2, 6.2),
      d: o.d ?? rng.range(4.0, 4.6),
      stilt: o.stilt ?? rng.range(1.0, 1.5),
      y: o.y ?? 0,
      color: o.color ?? rng.pick(WALL_PASTELS),
      trim: o.trim ?? rng.pick(TRIMS),
      seed: rng.int(1, 1e6),
    });
  // left end, facing the pitch
  house(-36.5, -6.2, Math.PI / 2 + 0.03, { color: '#7cc7c0', trim: '#f4f1e8' });
  house(-37.5, 4.6, Math.PI / 2 - 0.05, { color: '#f1d77a', trim: '#2f6f9e' });
  house(-36.2, 15.2, Math.PI / 2 + 0.08, { color: '#e9a6a1', trim: '#f4f1e8' });
  house(-46.5, -12.5, Math.PI / 2 + 0.22, { stilt: 1.6 });
  house(-48, 0.5, Math.PI / 2 - 0.1);
  house(-47, 12, Math.PI / 2 + 0.05);
  // behind the near touchline, facing it
  house(-25.5, 23.5, Math.PI + 0.04, { color: '#a9c5e8', trim: '#f4f1e8' });
  house(-11, 25, Math.PI - 0.06, { color: '#9fcf9a' });
  house(4.5, 24.6, Math.PI + 0.02, { color: '#f2efe4', trim: '#2f6f9e' });
  house(23.5, 24, Math.PI - 0.05, { color: '#e6b98a' });
  // right end, behind the warung
  house(45.5, -4.5, -Math.PI / 2 + 0.06, { color: '#c8b3dd', trim: '#f4f1e8' });
  house(46.5, 8.5, -Math.PI / 2 - 0.04, { color: '#7cc7c0' });
  // over the water at the far left (kampung atas air)
  for (const [x, z, rot] of [[-66, -39, 0.12], [-76, -41.5, -0.05], [-58.5, -43, 0.2]]) {
    const y = groundHeight(x, z);
    house(x, z, rot, { y, stilt: 2.1 - y * 0.2 });
  }

  // drying racks, nets, logs
  L.racks.push({ x: -29.8, z: -17.4, rot: 0.08, len: 3.4, seed: 31 }, { x: -34.6, z: -16.8, rot: -0.05, len: 3.0, seed: 32 }, { x: -39.6, z: -18.2, rot: 0.14, len: 3.6, seed: 33 }, { x: 25.5, z: 19.8, rot: 0.28, len: 2.8, seed: 34 });
  L.nets.push({ x0: -31.5, z0: -22.4, x1: -40.5, z1: -23.6, poles: 4, seed: 41 }, { x0: 36.5, z0: -20.5, x1: 41, z1: -24.5, poles: 3, seed: 42 });
  {
    let x = -27.5;
    for (const g of [...LOG_GAPS, 27.5]) {
      L.logs.push({ x0: x, z0: LOG_Z + rng.range(-0.08, 0.08), x1: g - 0.4, z1: LOG_Z + rng.range(-0.08, 0.08), r: rng.range(0.14, 0.18), y: 0.1 });
      x = g + 0.4;
    }
  }

  // boats drawn up on the beach where each crew left them: a pair side by
  // side, one swung round on the slope, one hauled high on log rollers, one
  // down at the water's edge ready to go out, one lying along the beach
  for (const [x, z, rot, len, mast, p, o = {}] of [
    [-22.4, -25.6, Math.PI / 2 + 0.3, 6.6, true, 0],
    [-16.4, -26.4, Math.PI / 2 + 0.12, 6.0, false, 1],
    [-9.4, -25.9, Math.PI / 2 - 0.55, 7.0, true, 2],
    [10.2, -23.9, Math.PI / 2 + 0.05, 5.2, false, 3, { rollers: true, age: 0.95, gear: false }],
    [15.8, -28.4, Math.PI / 2 - 0.2, 6.8, true, 4],
    [23.6, -25.0, 0.32, 6.2, false, 0],
  ]) {
    L.beached.push({
      x,
      z: z + bay(x),
      rot: rot + rng.range(-0.03, 0.03),
      len: len * rng.range(0.97, 1.03),
      beam: rng.range(0.66, 0.78),
      seed: rng.int(1, 1e6),
      palette: PALETTES[p],
      mast,
      gear: o.gear ?? true,
      rollers: o.rollers ?? false,
      age: o.age ?? rng.range(0.4, 0.9),
    });
  }
  for (const [x, z, rot, mast] of [[-24, -60, Math.PI / 2 + 0.4, true], [-6, -68, Math.PI / 2 - 0.2, false], [14, -62, 1.9, true], [27.4, -70.5, Math.PI / 2, false], [-50, -57, 1.2, false], [52, -64, 1.4, true]]) {
    L.afloat.push({ x, z, rot, len: rng.range(6, 7.4), beam: rng.range(0.68, 0.8), seed: rng.int(1, 1e6), palette: rng.pick(PALETTES), mast, gear: true, age: rng.range(0.4, 0.8) });
  }

  // ---- trees ------------------------------------------------------------------------------
  // coconut palms on the dune, never in a row: twos and threes with gaps,
  // tall old ones, arched ones reaching out over the sand, a few young ones
  // coming up; the onshore wind has combed the crowns landward
  const seaward = -Math.PI / 2;
  const landward = Math.PI / 2;
  const palm = (x, z, h, lean, yaw, o = {}) =>
    L.palms.push({
      x,
      z,
      h,
      seed: rng.int(1, 1e6),
      lean,
      yaw,
      crown: o.crown ?? rng.range(0.84, 1.08),
      young: o.young ?? 0,
      sweep: o.young ? 0 : (o.sweep ?? rng.range(0.12, 0.32)),
      sweepYaw: landward,
    });
  for (const [x, z, h, lean, yo, o] of [
    [-47.5, -20.6, 13.4, 0.2, -0.3],
    [-42.6, -22.8, 8.6, 0.46, 0.35],
    [-26.0, -20.0, 12.8, 0.18, 0.55],
    [-24.6, -19.2, 9.4, 0.36, -0.6],
    [-20.6, -21.2, 3.0, 0.05, 0, { young: 1, crown: 0.6 }],
    [-12.4, -20.8, 9.2, 0.55, 0.25],
    [-8.6, -18.9, 14.6, 0.07, -0.2],
    [-2.0, -21.4, 2.4, 0.04, 0, { young: 1, crown: 0.5 }],
    [-0.4, -20.0, 4.2, 0.1, 0.8, { young: 0.7, crown: 0.75 }],
    [5.8, -21.0, 11.2, 0.3, -0.65],
    [17.2, -21.8, 3.2, 0.06, 0, { young: 1, crown: 0.6 }],
    [18.6, -20.2, 13.2, 0.15, 0.3],
    [20.4, -21.3, 9.0, 0.48, 0.75],
    [25.6, -19.8, 7.4, 0.26, -0.2],
    [36, -17.5, 11, 0.13, 0.1],
    [43.5, -22.6, 12.2, 0.34, -0.45],
  ]) {
    palm(x, z, h, lean, seaward + yo + rng.range(-0.1, 0.1), o);
  }
  // round the village: mostly upright, all ages
  for (const [x, z, h, o] of [
    [-41.5, -3, 12.6],
    [-43.5, 8.5, 8.2],
    [-44.8, 10.2, 3.4, { young: 1, crown: 0.6 }],
    [-31.5, 19.8, 11.4],
    [-18, 21.2, 7.6],
    [12.5, 21, 13.2],
    [14.2, 22.4, 4.0, { young: 0.8, crown: 0.7 }],
    [31.5, 20.5, 9.4],
    [-52, -6.5, 12],
    [40, 15.5, 8.8],
    [52, 2, 13.6],
  ]) {
    palm(x, z, h, o?.young ? 0.04 : rng.range(0.04, 0.24), rng.range(-Math.PI, Math.PI), { sweep: rng.range(0, 0.15), ...o });
  }
  // the hammock pair behind the warung
  L.hammock = [
    { x: 38.6, z: 1.2, h: 9.2, seed: 611, lean: 0.08, yaw: 0.4 },
    { x: 39.3, z: 5.4, h: 8.6, seed: 612, lean: 0.07, yaw: -0.3 },
  ];
  L.palms.push(...L.hammock);
  for (const [x, z, h] of [[-27, -16.8, 3.0], [-28.8, -21.4, 3.6], [22.2, -17.2, 3.2], [33.5, -14.8, 3.6], [-44, -19.6, 3.8], [-52, -15, 3.4], [43, -16.5, 3.4], [-33.5, 11, 2.8], [33, 12.5, 3.1]]) {
    L.pandan.push({ x, z, h, seed: rng.int(1, 1e6) });
  }
  // two shade the log seats on the beach side (not between the camera and the pitch)
  L.ketapang.push({ x: -20.8, z: -16.8, h: 7.6, seed: 701, red: 0.16 }, { x: 9.8, z: -16.4, h: 8.2, seed: 702, red: 0.1 }, { x: 37.2, z: 13.8, h: 8.8, seed: 703, red: 0.2 }, { x: -40.5, z: 22.5, h: 7.8, seed: 704, red: 0.12 });
  for (let k = 0; k < 9; k++) {
    const x = 58 + k * 3.6 + rng.range(-1, 1);
    const z = bay(x) - 33 - rng.range(0, 7);
    L.mangroves.push({ x, z, h: rng.range(4.2, 6), seed: rng.int(1, 1e6) });
  }
  for (let k = 0; k < 12; k++) L.casuarinas.push({ x: rng.range(-95, -60), z: rng.range(-24, 40), h: rng.range(11, 15), seed: rng.int(1, 1e6) });
  for (let k = 0; k < 8; k++) L.casuarinas.push({ x: rng.range(58, 95), z: rng.range(-12, 38), h: rng.range(11, 15), seed: rng.int(1, 1e6) });
  for (let k = 0; k < 10; k++) L.casuarinas.push({ x: rng.range(-60, 60), z: rng.range(36, 52), h: rng.range(10, 14), seed: rng.int(1, 1e6) });

  // katang-katang runners over the dune and the back beach, grass tufts
  const onPath = (x) => LOG_GAPS.some((g) => Math.abs(x - g) < 0.9) || Math.abs(x - JETTY.x) < 1.4;
  for (let i = 0; i < 26; i++) {
    const cx = rng.range(-46, 46);
    const cz = rng.range(-22, -15.2) + bay(cx);
    if (onPath(cx)) continue;
    const n = rng.int(4, 8);
    const a0 = rng.range(0, Math.PI * 2);
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
      L.creepers.push({ x: cx + Math.cos(a) * 0.2, z: cz + Math.sin(a) * 0.2, dir: a, len: rng.range(1.6, 4.2), seed: rng.int(1, 1e6) });
    }
  }
  for (let i = 0; i < 420; i++) {
    const x = rng.range(-60, 60);
    const z = rng.range(-23, -14.6) + bay(x);
    if (onPath(x)) continue;
    L.tufts.push({ x, y: groundHeight(x, z) - 0.02, z, rot: rng.range(0, 6.3), scale: rng.range(0.7, 1.35) });
  }
  // village edges: a few tufts round the houses
  for (const h of L.houses) {
    if (h.y < 0) continue;
    for (let k = 0; k < 6; k++) L.tufts.push({ x: h.x + rng.range(-4, 4), z: h.z + rng.range(-4, 4), rot: rng.range(0, 6.3), scale: rng.range(0.6, 1.1) });
  }

  // ---- lights: porch bulbs, the warung, strings of bulbs, the jetty --------------------------
  // bamboo poles with a bulb at the pitch corners
  L.poles = [[-23.5, 14.6], [23.5, 14.6], [-23.8, -14.9], [23.8, -14.9]].map(([x, z]) => ({ x, z }));
  // the lamp map is baked before the meshes exist: work out where the bulbs go
  const toW = (o, lx, lz) => ({ x: o.x + lx * Math.cos(o.rot) + lz * Math.sin(o.rot), z: o.z - lx * Math.sin(o.rot) + lz * Math.cos(o.rot) });
  for (const h of L.houses) if (h.y >= 0) L.lamps.push({ ...toW(h, 0, h.d / 2 + 1.2), s: 0.35 });
  L.lamps.push({ ...toW(L.warung, 0, 1.2), s: 0.6 }, { x: 36.5, z: -1, s: 0.5 });
  for (let z = JETTY.z0 - 6; z > Math.max(JETTY.z1 + 2, -48); z -= 15) L.lamps.push({ x: JETTY.x - 0.9, z, s: 0.55 });
  for (const p of L.poles) {
    L.lamps.push({ x: p.x, z: p.z, s: 1.0 });
    L.glows.push({ x: p.x + (p.x > 0 ? -0.45 : 0.45), y: 4.55, z: p.z, color: '#ffe6b0', size: 1.6 });
  }
  return L;
}

// ---- baked maps -----------------------------------------------------------------------------------
// park map (R AO, G wear, B wild grass, A grass grows) and the coast map
// (R sand, G footpath, B village debris, A damp shade), same rect

function bakeMaps(L) {
  const rect = MAP_RECT;
  const W = rect.x1 - rect.x0;
  const H = rect.z1 - rect.z0;
  const cw = 1536;
  const ch = Math.round((cw * H) / W);
  const sx = cw / W;
  const sz = ch / H;
  const px = (x) => (x - rect.x0) * sx;
  const pz = (z) => (z - rect.z0) * sz;
  const rng = new RNG(2025);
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
  const rotRect = (ctx, x, z, rot, hw, hd, style, blur = 0) => {
    ctx.save();
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.translate(px(x), pz(z));
    ctx.rotate(-rot);
    ctx.fillStyle = style;
    ctx.fillRect(-hw * sx, -hd * sz, 2 * hw * sx, 2 * hd * sz);
    ctx.restore();
  };
  const path = (ctx, pts, width, style, blur = 0) => {
    ctx.save();
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.strokeStyle = style;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = width * sx;
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
    ctx.stroke();
    ctx.restore();
  };
  // the land ends in a ragged line along the dune foot (z ~ -14.6 + bay)
  const landEdge = (ctx, style, inset = 0) => {
    ctx.save();
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.moveTo(px(rect.x0), pz(rect.z0));
    for (let x = rect.x0; x <= rect.x1; x += 0.5) {
      const z = COAST.duneZ1 + bay(x) + inset + 0.35 * Math.sin(x * 0.9) + 0.25 * Math.sin(x * 2.3 + 1) + 0.15 * Math.sin(x * 5.1);
      ctx.lineTo(px(x), pz(z));
    }
    ctx.lineTo(px(rect.x1), pz(rect.z0));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  const hl = PFIELD.halfLength;
  const hw = PFIELD.halfWidth;
  // house footprints in world space (incl. veranda and steps)
  const houseRect = (h, grow = 0) => {
    const cz = h.d / 2 + 1.1;
    const lx = 0;
    const lz = (cz - h.d / 2) / 2 + 0.2;
    const c = Math.cos(h.rot);
    const s = Math.sin(h.rot);
    return { x: h.x + lx * c + lz * s, z: h.z - lx * s + lz * c, rot: h.rot, hw: h.w / 2 + 0.4 + grow, hd: (h.d + 2.8) / 2 + grow };
  };
  // paths: to the beach through the log gaps, along the back beach, to the
  // jetty, round the village
  const paths = [
    ...LOG_GAPS.map((g, i) => [[g + (i % 2 ? 0.4 : -0.3), LOG_Z + 1.4], [g, LOG_Z], [g + 0.5, -18.5], [g - 0.4, -22.5 + bay(g)], [g + 0.3, -26 + bay(g)]]),
    [[-46, -21.5], [-34, -20.4], [-24, -22.6], [-10, -23.2], [2, -22.6], [14, -23.4], [24, -22.6], [JETTY.x - 1.2, -20.4]],
    [[JETTY.x, -19.8], [JETTY.x - 1.5, -15.5], [31, -9], [31.2, -5]],
    [[-26.5, 13.5], [-31, 10], [-31.5, 0], [-30.5, -10], [-28.5, -16.5]],
    [[-31.5, 0], [-42, -0.5], [-51, 5]],
    [[-31.5, 10], [-42, 9.5]],
    [[-31.5, -6], [-42, -9]],
    [[31.5, -5], [40, -4.5], [42, 2.6], [40, 9]],
    ...[-25.5, -11, 4.5, 23.5].map((x) => [[x, FOOTPATH.z1], [x + 0.4, 19.8]]),
  ];

  // ---- park map ------------------------------------------------------------------------------
  const ao = layer('#fff');
  for (const h of L.houses) {
    const r = houseRect(h);
    rotRect(ao, r.x, r.z, r.rot, r.hw, r.hd, 'rgba(0,0,0,0.42)', 6);
  }
  for (const p of L.palms) blob(ao, p.x, p.z, 1.4, 1.4, 0.25);
  for (const k of L.ketapang) blob(ao, k.x, k.z, k.h * 0.55, k.h * 0.55, 0.32);
  for (const p of L.pandan) blob(ao, p.x, p.z, 1.8, 1.8, 0.35);
  for (const r of L.racks) rotRect(ao, r.x, r.z, r.rot, 0.75, r.len / 2 + 0.2, 'rgba(0,0,0,0.25)', 4);
  for (const b of L.beached) rotRect(ao, b.x, b.z, b.rot, b.len / 2, 0.45, 'rgba(0,0,0,0.35)', 3);
  const w = L.warung;
  rotRect(ao, w.x - 0.6, w.z, w.rot, 2.4, 2.2, 'rgba(0,0,0,0.38)', 5);
  for (const l of L.logs) path(ao, [[l.x0, l.z0], [l.x1, l.z1]], 0.7, 'rgba(0,0,0,0.25)', 2);
  for (const s of [-1, 1]) blob(ao, s * (hl + 0.6), 0, 1.1, PFIELD.goalHalfWidth + 0.5, 0.25);

  const wear = layer('#000');
  blob(wear, 0, 0, 5, 3.6, 0.6, '255,255,255');
  for (const s of [-1, 1]) {
    blob(wear, s * (hl - 2.5), 0, 4, 4.5, 0.75, '255,255,255');
    blob(wear, s * (hl - 8), rng.range(-3, 3), 4, 3, 0.4, '255,255,255');
  }
  for (let k = 0; k < 20; k++) blob(wear, rng.range(-hl, hl), rng.range(-hw, hw), rng.range(1.5, 4.5), rng.range(1.2, 3), rng.range(0.2, 0.5), '255,255,255', rng.range(0, 3));

  const wild = layer('rgba(170,170,170,1)');
  rectFill(wild, -hl - 1.5, -hw - 1.2, hl + 1.5, hw + 1.2, '#2a2a2a');
  blob(wild, 0, 0, hl * 0.9, hw * 0.8, 0.6, '0,0,0');

  // grass grows: on the land, thinning into the sand, with sandy bald patches
  const ga = layer('#fff');
  landEdge(ga, '#000');
  // the last metres before the dune foot: patchy
  for (let x = -80; x < 80; x += rng.range(0.6, 1.6)) blob(ga, x, COAST.duneZ1 + bay(x) + rng.range(0.4, 2.6), rng.range(0.6, 1.6), rng.range(0.5, 1.4), rng.range(0.5, 0.95), '0,0,0', rng.range(0, 3));
  // the pitch: sandy goal mouths, centre, and patches where the sea wind dried it
  for (const s of [-1, 1]) {
    blob(ga, s * (hl - 1.6), 0, 3.8, 3.4, 1);
    blob(ga, s * (hl - 0.4), 0, 1.6, 2.8, 1);
    blob(ga, s * (hl - PFIELD.penaltySpot), 0, 1.5, 1.3, 0.9);
  }
  blob(ga, 0, 0, 4.4, 3.0, 0.85);
  for (let k = 0; k < 26; k++) blob(ga, rng.range(-hl + 1, hl - 1), rng.range(-hw + 1, hw - 1), rng.range(0.8, 2.8), rng.range(0.6, 2.2), rng.range(0.3, 0.75), '0,0,0', rng.range(0, 3));
  // more sand towards the beach side of the pitch
  for (let k = 0; k < 30; k++) blob(ga, rng.range(-hl - 4, hl + 4), rng.range(-hw - 2, -hw + 5), rng.range(0.8, 2.6), rng.range(0.6, 1.8), rng.range(0.35, 0.8), '0,0,0', rng.range(0, 3));
  // the village: sand swept bare round the houses, grass in odd corners
  for (const h of L.houses) {
    const r = houseRect(h, 1.6);
    rotRect(ga, r.x, r.z, r.rot, r.hw, r.hd, '#000', 8);
  }
  rotRect(ga, w.x - 0.8, w.z, w.rot, 3.4, 3.4, '#000', 8);
  for (let k = 0; k < 90; k++) blob(ga, rng.range(-75, 75), rng.range(-12, 50), rng.range(1, 3.6), rng.range(0.8, 3), rng.range(0.4, 0.9), '0,0,0', rng.range(0, 3));
  for (const p of paths) path(ga, p, 1.5, 'rgba(0,0,0,0.95)', 2);
  rectFill(ga, rect.x0, FOOTPATH.z0, rect.x1, FOOTPATH.z1, 'rgba(0,0,0,0.95)');
  for (const p of L.palms) blob(ga, p.x, p.z, 1.2, 1.2, 0.9);
  for (const p of L.pandan) blob(ga, p.x, p.z, 1.6, 1.6, 1);
  for (const k of L.ketapang) blob(ga, k.x, k.z, 2.4, 2.4, 0.7);

  // ---- coast map -------------------------------------------------------------------------------
  // R sand: wherever the grass gives out, plus a sandy scatter over thin grass
  const sand = layer('#000');
  landEdge(sand, '#fff', 0.6);
  for (let k = 0; k < 40; k++) blob(sand, rng.range(-hl - 4, hl + 4), rng.range(-hw - 2, -hw + 6), rng.range(1, 3), rng.range(0.8, 2.2), rng.range(0.2, 0.5), '255,255,255', rng.range(0, 3));

  const foot = layer('#000');
  for (const p of paths) path(foot, p, 1.1, 'rgba(255,255,255,0.9)', 2);
  rectFill(foot, rect.x0, FOOTPATH.z0 + 0.1, rect.x1, FOOTPATH.z1 - 0.1, 'rgba(255,255,255,0.9)');
  // trampled round the beached boats, the racks, the warung
  for (const b of L.beached) blob(foot, b.x, b.z, b.len * 0.6, 2.6, 0.7, '255,255,255', 0);
  for (const r of L.racks) blob(foot, r.x, r.z, 1.6, r.len * 0.7, 0.6, '255,255,255', r.rot);
  blob(foot, w.x - 2.6, w.z, 2.6, 3, 0.8, '255,255,255');
  for (const s of [-1, 1]) blob(foot, s * (hl + 2.5), 0, 2.4, 3.5, 0.45, '255,255,255');

  const debris = layer('#000');
  for (const h of L.houses) {
    const r = houseRect(h, 0.8);
    rotRect(debris, r.x, r.z, r.rot, r.hw, r.hd, 'rgba(255,255,255,0.55)', 10);
  }
  for (const p of L.palms) blob(debris, p.x, p.z, 2.4, 2.4, 0.55, '255,255,255');
  for (const k of L.ketapang) blob(debris, k.x, k.z, k.h * 0.55, k.h * 0.55, 0.7, '255,255,255');
  for (const r of L.racks) blob(debris, r.x, r.z, 1.4, r.len * 0.65, 0.6, '255,255,255', r.rot);
  blob(debris, w.x, w.z, 4, 4, 0.6, '255,255,255');

  const damp = layer('#000');
  for (const h of L.houses) {
    const r = houseRect(h);
    rotRect(damp, r.x, r.z, r.rot, r.hw * 0.9, r.hd * 0.8, 'rgba(255,255,255,0.8)', 8);
  }
  for (const k of L.ketapang) blob(damp, k.x, k.z, k.h * 0.45, k.h * 0.45, 0.6, '255,255,255');
  for (const p of L.pandan) blob(damp, p.x, p.z, 1.8, 1.8, 0.7, '255,255,255');
  blob(damp, w.x, w.z, 2.6, 2.6, 0.6, '255,255,255');

  const pack = (a, b, c, d, invertA = null) => {
    const A = a.getImageData(0, 0, cw, ch).data;
    const B = b.getImageData(0, 0, cw, ch).data;
    const C = c.getImageData(0, 0, cw, ch).data;
    const D = d.getImageData(0, 0, cw, ch).data;
    const I = invertA ? invertA.getImageData(0, 0, cw, ch).data : null;
    const out = new Uint8Array(cw * ch * 4);
    for (let i = 0; i < cw * ch; i++) {
      out[i * 4] = I ? Math.max(A[i * 4], 255 - I[i * 4]) : A[i * 4];
      out[i * 4 + 1] = B[i * 4];
      out[i * 4 + 2] = C[i * 4];
      out[i * 4 + 3] = D[i * 4];
    }
    const tex = new THREE.DataTexture(out, cw, ch, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };
  const r4 = new THREE.Vector4(rect.x0, rect.z0, 1 / W, 1 / H);
  return {
    park: { texture: pack(ao, wear, wild, ga), rect: r4 },
    // sand = max(sand layer, no grass)
    coast: { texture: pack(sand, foot, debris, damp, ga), rect: r4 },
  };
}

// a beached jukung, its keel along the beach slope and settled across it;
// one hauled right up rests on log rollers
function placeBeached(W, b) {
  const y = groundHeight(b.x, b.z);
  const ahead = groundHeight(b.x + Math.cos(b.rot), b.z - Math.sin(b.rot));
  const beside = groundHeight(b.x + Math.sin(b.rot), b.z + Math.cos(b.rot));
  const pitch = Math.atan2(ahead - y, 1);
  const roll = Math.atan2(beside - y, 1);
  const lift = b.rollers ? 0.13 : 0;
  const m = new THREE.Matrix4()
    .makeRotationY(b.rot)
    .multiply(new THREE.Matrix4().makeRotationZ(pitch))
    .multiply(new THREE.Matrix4().makeRotationX(-roll))
    .setPosition(b.x, y - 0.04 + lift, b.z);
  W.frame(m, () => {
    buildJukung(W, b);
    if (b.rollers) {
      for (const [u, r] of [[-0.22, 0.09], [0.2, 0.085]]) {
        const lx = u * b.len;
        W.rod('wear', new THREE.Vector3(lx, -0.07, -0.75), new THREE.Vector3(lx + 0.06, -0.07, 0.78), r, '#8a7556', [0.85, 0, WEAR.WOOD, 0.3 + u], 7);
      }
    }
  });
}

// the lighthouse beam: two long soft cones turning above the sea at night
function createBeam(top) {
  const geo = new THREE.ConeGeometry(4.5, 90, 24, 1, true);
  geo.translate(0, -45, 0);
  geo.rotateZ(Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uOn: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vT;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vT = clamp(position.x / 90.0, 0.0, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOn;
      varying float vT;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        // brighter through the middle of the cone (seen edge-on it is thin)
        float core = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.5);
        float a = uOn * (1.0 - core) * pow(clamp(1.0 - vT, 0.0, 1.0), 1.6) * 0.3;
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * a, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const group = new THREE.Group();
  group.name = 'beam';
  const a = new THREE.Mesh(geo, mat);
  const b = new THREE.Mesh(geo, mat);
  b.rotation.y = Math.PI;
  group.add(a, b);
  group.position.copy(top);
  group.rotation.z = -0.04;
  a.renderOrder = b.renderOrder = 3;
  return { group, mat, dispose: () => (geo.dispose(), mat.dispose()) };
}

// string of bulbs sagging between two points
function bulbString(glows, a, b, n, color = '#ffd08a') {
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    p.y -= Math.sin(Math.PI * t) * 0.45;
    glows.push({ x: p.x, y: p.y - 0.06, z: p.z, color, size: 0.42 });
  }
}

const SEA_MOODS = {
  day: { v: [0.0035, 0.3, 0.45, 0.5], color: '#e4eef0' },
  golden: { v: [0.012, 0.28, 0.6, 1.0], color: '#f3cfae' },
  night: { v: [0.012, 0.32, 0.6, 0.6], color: '#263751' },
};

// ---- the map -------------------------------------------------------------------------------------

export const pesisirMap = {
  id: 'pesisir',
  label: 'Pesisir',
  loading: 'Menuju kampung nelayan…',
  field: PFIELD,
  ground: {
    field: PFIELD,
    palette: PPALETTE,
    noGrass: [[-400, FOOTPATH.z0, 400, FOOTPATH.z1]],
    lineStyle: [0.13, 0.8],
  },
  presets: {
    // tropical midday: high sun, bright sand, a deep blue-green sea
    day: {
      sunDir: new THREE.Vector3(0.28, 0.82, -0.5).normalize(),
      sunColor: '#fff1d6',
      sunIntensity: 4.4,
      hemiSky: '#8cc0f2',
      hemiGround: '#8a8064',
      hemiIntensity: 0.7,
      fillColor: '#c4dcff',
      fillIntensity: 0.3,
      fogColor: '#d9e9ee',
      fogNear: 90,
      fogFar: 520,
      zenith: '#4f98dc',
      horizon: '#d6e9f0',
      exposure: 1.0,
      shadowTint: [0.88, 0.96, 1.1],
      highTint: [1.03, 1.01, 0.97],
      lift: [0.004, 0.008, 0.03],
      saturation: 1.04,
      haze: 0.3,
    },
    // the sun going down over the sea
    golden: {
      sunDir: new THREE.Vector3(-0.6, 0.2, -0.78).normalize(),
      sunColor: '#ffb066',
      sunIntensity: 4.6,
      hemiSky: '#9aa2d6',
      hemiGround: '#7a6048',
      hemiIntensity: 1.0,
      fillColor: '#c4b6ee',
      fillIntensity: 0.5,
      fogColor: '#f2cfb0',
      fogNear: 70,
      fogFar: 420,
      zenith: '#6b86c6',
      horizon: '#fbc58e',
      exposure: 1.22,
      shadowTint: [0.82, 0.86, 1.16],
      highTint: [1.14, 1.0, 0.84],
      lift: [0.016, 0.011, 0.034],
      saturation: 1.04,
      haze: 1,
      lampGlow: 1.5,
    },
    night: {
      fogColor: '#132036',
      fogNear: 50,
      fogFar: 320,
      zenith: '#050d24',
      horizon: '#18294a',
      hemiIntensity: 0.52,
      exposure: 1.6,
    },
    anime: {
      day: { sunIntensity: 4.4, hemiGround: '#8a8064', exposure: 1.04, zenith: '#3f8fe0', horizon: '#d2eaf4', saturation: 1.1, highTint: [1.04, 1.02, 0.97] },
      golden: { sunDir: new THREE.Vector3(-0.6, 0.2, -0.78).normalize(), sunColor: '#ffa055', sunIntensity: 4.8, exposure: 1.2, hemiGround: '#7a6048', hemiIntensity: 1.05, fillColor: '#c4b6ee', fillIntensity: 0.52, horizon: '#ffbf86', zenith: '#5a74c0', saturation: 1.1 },
      night: { shadowTint: [0.84, 0.98, 1.26], fillColor: '#90bbfa' },
    },
  },
  grass: { area: { x0: -70, x1: 70, z0: -16, z1: 42 }, blade: [0.13, 0.27] },
  bounds: { x0: -25.4, x1: 25.6, z0: LOG_Z + 0.55, z1: FOOTPATH.z0 - 0.6, bounce: { x0: 0.3, x1: 0.3, z0: 0.35, z1: 0.4 } },
  trailRect: { x0: -32, z0: -18, x1: 32, z1: 20 },
  birdArea: { x0: -24, x1: 24.5, z0: -13.2, z1: 14 },
  start: { x: -1.6, z: 0.35, yaw: Math.PI / 2 },

  prepare(tex) {
    Object.assign(tex, {
      palmTrunk: KT.palmTrunkTexture(),
    });
    const layout = buildLayout();
    const maps = bakeMaps(layout);
    return { layout, parkMap: maps.park, coast: maps.coast, lamps: layout.lamps };
  },

  async build({ scene, shared, quality, tex, data, env, renderer, step }) {
    const L = data.layout;
    const disposables = [data.coast.texture];
    const coast = { value: new THREE.Vector4(0, COAST.level, 0, 0) };

    await step('Menunggu air surut…');
    // rippled water and wet sand blur the reflection anyway: a smaller one,
    // refreshed every other frame, is enough
    const reflection = createPlanarReflection(renderer, scene, { y: COAST.level, scale: quality.tier === 'low' ? 0.28 : quality.tier === 'high' ? 0.4 : 0.34, interval: 2 });
    disposables.push(reflection);
    const ground = createCoastGround({ shared, detailTex: tex.detail, coastMap: data.coast.texture, coast, reflection });
    scene.add(ground.mesh);
    const grass = createGrass(shared, quality, { noGrass: this.ground.noGrass, area: this.grass.area, blade: this.grass.blade });
    scene.add(grass.group);

    // ---- the village ---------------------------------------------------------------------------
    await step('Menjemur ikan asin…');
    const W = new WearParts();
    const clothes = new Builder();
    const fish = new Builder();
    const glowList = [...L.glows];
    for (const h of L.houses) {
      const o = buildStiltHouse(W, clothes, h);
      for (const g of o.glows) glowList.push({ x: g.x, y: g.y, z: g.z, color: '#ffc87a', size: 0.9 });
      if (o.porch) glowList.push({ x: o.porch.x, y: o.porch.y, z: o.porch.z, color: '#ffe2a8', size: 1.1 });
    }
    for (const r of L.racks) buildFishRack(W, fish, r);
    const netPanels = [];
    for (const n of L.nets) netPanels.push(...buildNetLine(W, n));
    const jetty = buildJetty(W, { x: JETTY.x, z0: JETTY.z0, z1: JETTY.z1, deck: 0.55, seed: 4 });
    glowList.push(...jetty.glows);
    const war = buildWarung(W, L.warung);
    glowList.push(...war.glows);
    const light = buildLighthouse(W, L.lighthouse);
    glowList.push({ x: light.lamp.x, y: light.lamp.y, z: light.lamp.z, color: '#fff1c8', size: 4.5 });
    for (const b of L.bagans) glowList.push(...buildBagan(W, b).glows);
    const goalPanels = buildBeachGoals(W, PFIELD);
    buildLogs(W, L.logs);
    for (const b of L.beached) placeBeached(W, b);
    // bamboo lamp poles
    for (const p of L.poles) {
      const side = p.x > 0 ? -1 : 1;
      W.rod('wear', new THREE.Vector3(p.x, -0.2, p.z), new THREE.Vector3(p.x + side * 0.05, 4.8, p.z), 0.05, '#b39a62', [0.8, 1, WEAR.WOOD, 0.3], 6);
      W.rod('wear', new THREE.Vector3(p.x, 4.6, p.z), new THREE.Vector3(p.x + side * 0.5, 4.7, p.z), 0.022, '#b39a62', [0.8, 1, WEAR.WOOD, 0.4], 5);
      W.cyl('wear', 0.09, 0.02, 0.08, 10, p.x + side * 0.45, 4.63, p.z, '#f4f1e8', [0.4, 0, WEAR.PAINT, 0.5]);
    }
    // strings of bulbs: warung to the hammock palms, along the near footpath
    const warFront = new THREE.Vector3(L.warung.x - 1.6, 2.5, L.warung.z);
    bulbString(glowList, warFront.clone().add(new THREE.Vector3(0, 0, -1.6)), new THREE.Vector3(L.hammock[0].x - 0.2, 3.2, L.hammock[0].z), 9);
    bulbString(glowList, warFront.clone().add(new THREE.Vector3(0, 0, 1.6)), new THREE.Vector3(L.palms.find((p) => p.x === 36).x, 3.4, -17.5), 9, '#ffb070');

    const wearMat = createWearMaterial(shared);
    const zincMat = createWearMaterial(shared, { side: THREE.DoubleSide, key: 'zinc' });
    // salt and sun: hardly any moss or lichen on the coast
    wearMat.userData.wear.uMossAmt.value = 0.06;
    zincMat.userData.wear.uMossAmt.value = 0.02;
    const kit = W.build({ wear: wearMat, zinc: zincMat, thatch: wearMat }, { wear: { name: 'village' }, zinc: { name: 'zinc-roofs' } });
    scene.add(kit);
    if (!clothes.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, flutter: 0.08, translucent: true, key: 'washing' });
      scene.add(swayMesh(clothes.build(), m, { name: 'washing' }));
    }
    if (!fish.empty) {
      const fm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08, side: THREE.DoubleSide });
      const fmesh = new THREE.Mesh(fish.build(), fm);
      fmesh.receiveShadow = true;
      fmesh.name = 'ikan-asin';
      scene.add(fmesh);
    }
    const goalNet = createNetMesh(tex.net, goalPanels, '#2f4a52', 0.85);
    scene.add(goalNet);
    if (netPanels.length) {
      const drying = createNetMesh(tex.net, netPanels, '#3d6e7a', 0.8);
      drying.name = 'drying-nets';
      scene.add(drying);
    }
    // the hammock between the two palms behind the warung
    const hammock = new Builder();
    const palmAt = (p, y) => {
      const t = y / p.h;
      const off = p.h * p.lean * (1.7 * t - 0.7 * t * t);
      return new THREE.Vector3(p.x + Math.cos(p.yaw) * off, y, p.z + Math.sin(p.yaw) * off);
    };
    buildHammock(hammock, palmAt(L.hammock[0], 1.45), palmAt(L.hammock[1], 1.45), new RNG(5));
    scene.add(swayMesh(hammock.build(), createSwayMaterial(shared, { side: THREE.DoubleSide, key: 'hammock' }), { name: 'hammock' }));

    // ---- the sea and the boats ---------------------------------------------------------------
    await step('Mendengar ombak…');
    const piles = jetty.piles.filter((p) => p.z < -30).filter((p, i) => i % 3 === 0).slice(0, 12);
    const sea = createSea({ shared, sky: env.skyUniforms, reflection, coast, piles });
    scene.add(sea.mesh);
    const afloat = createFloatingBoats(L.afloat, wearMat);
    scene.add(afloat.group);
    const islands = createIslands(env, shared, COAST.level);
    scene.add(islands.group);
    const beam = createBeam(light.lamp);
    scene.add(beam.group);

    // ---- trees and plants ----------------------------------------------------------------------
    await step('Menanam pohon kelapa…');
    const foliageMats = createFoliageMaterials(shared, tex.leaf, { alphaToCoverage: quality.msaa > 0 });
    const palms = new PlantFactory();
    for (const p of L.palms) {
      const y = groundHeight(p.x, p.z);
      const from = [palms.trunks.v, palms.fronds.v, palms.fruit.v];
      palms.palm(p);
      liftSince(palms.trunks, from[0], y);
      liftSince(palms.fronds, from[1], y);
      liftSince(palms.fruit, from[2], y);
    }
    scene.add(palms.build(shared, tex));
    const P = new CoastPlants(quality.foliageDensity);
    for (const p of L.pandan) P.pandan(p);
    for (const k of L.ketapang) P.ketapang(k);
    for (const m of L.mangroves) P.mangrove(m);
    for (const c of L.casuarinas) P.casuarina(c);
    const nCreep = Math.round(L.creepers.length * Math.min(1, 0.4 + quality.foliageDensity * 0.6));
    for (const c of L.creepers.slice(0, nCreep)) P.creeper(c);
    scene.add(P.build(shared, tex, foliageMats));
    scene.add(createCanopyShadows(P.cookies));
    const tuftGeo = clumpGeometry({ blades: 11, height: 0.5, spread: 0.55, width: 0.02, seed: 17, base: '#5d7a3a', tip: '#c9c27e', curl: 0.4 });
    const nT = Math.round(L.tufts.length * Math.min(1, quality.foliageDensity * 1.1));
    scene.add(createClumps(tuftGeo, createClumpMaterial(shared, 0.12, 'pesisir-tuft'), L.tufts.slice(0, nT), { name: 'tufts' }));

    // ball
    const ballMesh = createBall();
    ballMesh.position.set(0, 0.13, 0);
    scene.add(ballMesh);

    // night lights
    const glows = createGlows(Math.max(1, glowList.length), shared);
    glowList.forEach((g, i) => glows.set(i, g.x, g.y, g.z, g.color, g.size));
    glows.commit(true);
    scene.add(glows.mesh);

    // ---- colliders -------------------------------------------------------------------------------
    const B = this.bounds;
    const near = (x, z, r) => x > B.x0 - r - 1 && x < B.x1 + r + 1 && z > B.z0 - r - 1 && z < B.z1 + r + 1;
    const colliders = [];
    goalColliders(colliders, PFIELD, PFIELD.barR);
    const pt = (x, z, r, h = 99) => near(x, z, r) && colliders.push({ ax: x, az: z, bx: x, bz: z, r, h });
    for (const c of palms.colliders) pt(c.x, c.z, c.r);
    for (const c of P.colliders) pt(c.x, c.z, c.r);
    for (const p of L.poles) pt(p.x, p.z, 0.08);

    const mist = createMist(shared, { x: 0, z: 0, hx: PFIELD.halfLength + 4, hz: PFIELD.halfWidth + 2 }, SEA_MOODS);
    const moonDir = env.skyUniforms.uMoonDir.value;
    let spin = 0;
    return {
      colliders,
      ballMesh,
      goalNet,
      grass,
      glows,
      debug: { sea, ground, mist, islands, coast, reflection },
      prepareScene(root) {
        mist.patchScene(root);
      },
      update(dt, ctx) {
        const s = env.state;
        const t = shared.uTime.value;
        const night = THREE.MathUtils.smoothstep(s.night, 0.3, 0.9);
        coast.value.set(t, tideLevel(t), 0, night);
        reflection.setFrame(ctx.frame);
        sea.update(s, moonDir);
        ground.update(s);
        afloat.update(t, dt);
        islands.setHeat(THREE.MathUtils.smoothstep(s.sunDir.y, 0.55, 0.85) * (1 - night));
        spin += dt * 0.55;
        beam.group.rotation.y = spin;
        beam.mat.uniforms.uOn.value = THREE.MathUtils.smoothstep(s.night, 0.05, 0.6);
        beam.group.visible = beam.mat.uniforms.uOn.value > 0.002;
        mist.update(dt, ctx.preset, s, t, moonDir);
      },
      dispose() {
        for (const d of disposables) d.dispose();
        sea.dispose();
        ground.dispose();
        afloat.dispose();
        islands.dispose();
        beam.dispose();
      },
    };
  },
};
