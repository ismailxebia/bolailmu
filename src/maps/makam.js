import * as THREE from 'three';
import { RNG } from '../core/random.js';
import { createGrass } from '../world/grass.js';
import { FoliageBuilder, TreeFactory, createFoliageMaterials } from '../world/foliage.js';
import { createCanopyShadows } from '../world/canopyShadows.js';
import { createGlows } from '../world/night.js';
import { goalColliders } from '../game/colliders.js';
import { createBall } from '../world/pitch.js';
import * as KT from '../world/kampung/textures.js';
import { Builder, PlantFactory, clumpGeometry, createClumpMaterial, createClumps, createSwayMaterial, swayMesh } from '../world/kampung/plants.js';
import { BambooFactory } from '../world/kampung/bamboo.js';
import { createBackdrop } from '../world/kampung/backdrop.js';
import { WearParts, createWearMaterial, createRoofMaterial, WEAR } from '../world/makam/materials.js';
import { createMakamGround } from '../world/makam/ground.js';
import { createMist } from '../world/makam/mist.js';
import * as MT from '../world/makam/textures.js';
import { buildGrave, createPetals, buildUmbrella, buildCemeteryWall, buildGate, buildRubble, buildCungkup, buildKerandaShed, buildRustyGoals, createTornNet, clearGraveCache } from '../world/makam/graves.js';
import { makeRuin, buildRuin, buildWell } from '../world/makam/ruins.js';
import { MakamTrees } from '../world/makam/trees.js';
import { alangGeometry, createAlangMaterials, createAlang, Shrubs } from '../world/makam/plants.js';
import { createFallingLeaves } from '../world/makam/falling.js';

// Lapangan Desa Penari: the same small village pitch, but the village around it was
// left long ago. North of the pitch (the far side) lies the old cemetery
// behind a broken wall: rows of graves of every age under kamboja trees and
// one enormous beringin; the houses at the ends and behind the near
// touchline are roofless shells. Mist pools low between the graves.

export const MFIELD = {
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
  netDepthTop: 0,
  goalDepthBottom: 1.1,
  barR: 0.055,
  // the rotten old net hardly stops anything
  netRebound: 0.03,
};

// dry, tired grass
const MPALETTE = {
  grassDeep: '#4b6a33',
  grassMid: '#7f914a',
  grassLight: '#b3ae68',
  grassDry: '#c2ad6c',
  grassCool: '#5a7a54',
  dirt: '#8f6e4f',
  line: '#d9d8c4',
};

const WALL_Z = -15.2;
const GATE = [3.9, 6.4];
const FOOTPATH = { z0: 15.3, z1: 16.5 };
const MAP_RECT = { x0: -110, z0: -80, x1: 110, z1: 60 };
const CEM = { x0: -34, x1: 34, z0: -45, z1: -16.4 };

// ---- layout ------------------------------------------------------------------------------------

function buildLayout() {
  const rng = new RNG(1313);
  const L = {
    graves: [],
    kamboja: [],
    beringin: [],
    dead: [],
    stumps: [],
    bamboo: [],
    bananas: [],
    ruins: [],
    wells: [],
    cungkup: null,
    shed: null,
    lamps: [],
    glows: [],
    farTrees: [],
    croton: [],
    cordyline: [],
    ferns: [],
    alang: [],
    tufts: [],
    umbrellas: [],
    candles: [],
  };
  L.beringin.push({ x: -11, z: -34.5, R: 9.5, seed: 77 });
  for (const [x, z, h] of [[-21.5, -19.6, 4.4], [-2.2, -19.2, 4.8], [12.6, -21.2, 4.6], [22.4, -26.5, 5.0], [-27.5, -30.5, 4.6], [3.2, -37.5, 5.2], [26.8, -38.6, 4.4], [17.5, -42.5, 4.8], [-21.5, -42.5, 4.2], [-6.5, 19.6, 4.3], [-33.5, -20.5, 3.8]]) {
    L.kamboja.push({ x, z, h, seed: rng.int(1, 1e6), bloom: rng.range(0.55, 0.85) });
  }
  L.dead.push({ x: 31.5, z: -21, h: 11, seed: 501 }, { x: -31, z: 17.5, h: 8, seed: 502 }, { x: 40, z: -36, h: 10, seed: 503 }, { x: -44, z: -6, h: 9, seed: 504 }, { x: 8, z: -54, h: 12, seed: 505 });
  L.stumps.push({ x: -25.5, z: 22.5, h: 7.5, seed: 601 }, { x: 29, z: -46, h: 9, seed: 602 }, { x: -38.5, z: -44, h: 6.5, seed: 603 }, { x: 37, z: 21, h: 8, seed: 604 });
  for (const [x, z, n, h] of [[-30.5, -14.6, 20, 11], [33, -15.2, 18, 10.5], [-41, -27, 26, 12], [43, 3, 24, 12], [-45, 19, 24, 12], [44, -22, 20, 11], [-16, -55, 22, 12], [22, -56, 22, 12]]) {
    L.bamboo.push({ x, z, r: rng.range(1.0, 1.4), n, h, lean: [rng.range(-0.2, 0.2), rng.range(-0.2, 0.2)], yellow: rng.chance(0.3), seed: rng.int(1, 1e6) });
  }

  // ---- ruins ------------------------------------------------------------------------------
  const ruin = (x, z, rot, o) => L.ruins.push(makeRuin(new RNG(rng.int(1, 1e6)), x, z, rot, o));
  ruin(-35.5, -4.5, -Math.PI / 2 + 0.04, { damage: 0.55, roof: 'tile' });
  ruin(-36.5, 9.5, -Math.PI / 2 - 0.05, { damage: 0.85, roof: 'collapsed', w: 6.4 });
  ruin(36, -3.5, Math.PI / 2 - 0.03, { damage: 0.6, roof: 'collapsed' });
  ruin(37, 10.5, Math.PI / 2 + 0.06, { damage: 0.9, roof: 'bare', w: 6 });
  ruin(-15, 27, Math.PI + 0.03, { damage: 0.5, roof: 'tile' });
  ruin(5, 27.5, Math.PI - 0.04, { damage: 0.8, roof: 'bare' });
  ruin(24, 26.5, Math.PI + 0.02, { damage: 0.65, roof: 'collapsed' });
  for (const [x, z] of [[-31, -54], [-4, -52], [33, -53], [50, -50], [-52, -50]]) ruin(x, z, rng.range(-0.06, 0.06), { damage: rng.range(0.5, 0.9) });
  L.wells.push({ x: -29.5, z: 2.2, seed: 12 });

  // ---- cemetery ---------------------------------------------------------------------------
  L.cungkup = { x: 15, z: -32, rot: 0.05, seed: 17 };
  L.shed = { x: -1.6, z: -18.4, rot: 0.02, seed: 23 };
  const keepOut = [
    { x0: GATE[0] - 0.3, x1: GATE[1] + 0.3, z0: -46, z1: -14 }, // main path from the gate
    { x0: -36, x1: 36, z0: -30.4, z1: -28.8 }, // cross path
    { x0: L.cungkup.x - 2.7, x1: L.cungkup.x + 2.7, z0: L.cungkup.z - 3, z1: L.cungkup.z + 3 },
    { x0: L.shed.x - 2.2, x1: L.shed.x + 2.2, z0: L.shed.z - 1.6, z1: L.shed.z + 1.8 },
  ];
  const trees = [...L.kamboja.map((k) => ({ x: k.x, z: k.z, r: 1.0 })), ...L.beringin.map((b) => ({ x: b.x, z: b.z, r: 3.6 })), ...L.dead.map((d) => ({ x: d.x, z: d.z, r: 1 }))];
  const kinds = [
    ['mound', 0.24],
    ['cement', 0.24],
    ['tile', 0.2],
    ['mound-stone', 0.12],
    ['kuno', 0.08],
    ['fallen', 0.09],
    ['aceh', 0.03],
  ];
  const pickKind = () => {
    let r = rng.next();
    for (const [k, w] of kinds) if ((r -= w) <= 0) return k;
    return 'mound';
  };
  for (let z = -17.6; z > CEM.z0 + 1; z -= rng.range(2.55, 2.95)) {
    for (let x = CEM.x0 + rng.range(0, 0.8); x < CEM.x1; x += rng.range(1.35, 1.75)) {
      if (rng.chance(0.3)) continue;
      const gx = x + rng.range(-0.15, 0.15);
      const gz = z + rng.range(-0.25, 0.25);
      if (keepOut.some((k) => gx > k.x0 - 0.6 && gx < k.x1 + 0.6 && gz > k.z0 - 1.2 && gz < k.z1 + 1.2)) continue;
      if (trees.some((t) => Math.hypot(gx - t.x, gz - t.z) < t.r + 1.1)) continue;
      const kind = pickKind();
      const age = kind === 'tile' ? rng.range(0.35, 0.85) : kind === 'kuno' || kind === 'aceh' ? 1 : rng.range(0.6, 1);
      L.graves.push({ x: gx, z: gz, rot: rng.range(-0.07, 0.07), kind, age, seed: rng.int(1, 1e6), tilt: rng.chance(0.3) ? rng.range(-0.28, 0.22) : rng.range(-0.04, 0.04), broken: rng.chance(0.18), fresh: false });
    }
  }
  // family graves by the houses on the near side
  for (const [x, z, kind] of [[-9.2, 19.6, 'cement'], [-7.8, 21.6, 'mound'], [-4.4, 21.2, 'kuno'], [11.8, 20.4, 'tile'], [13.4, 20.6, 'mound-stone'], [-40, 1.5, 'mound'], [-40, 4.3, 'cement']]) {
    L.graves.push({ x, z, rot: rng.range(-0.06, 0.06), kind, age: rng.range(0.7, 1), seed: rng.int(1, 1e6), tilt: rng.range(-0.15, 0.1), broken: rng.chance(0.3), fresh: false });
  }
  // two graves somebody still visits: fresh petals, a candle, an umbrella
  const nearGate = L.graves.filter((g) => g.z > -24 && Math.abs(g.x - 5) < 9 && (g.kind === 'mound' || g.kind === 'tile'));
  for (const g of nearGate.slice(0, 2)) {
    g.fresh = true;
    g.tilt = 0;
    g.broken = false;
    g.age = Math.min(g.age, 0.55);
  }
  if (nearGate[0]) {
    const g = nearGate[0];
    L.umbrellas.push({ x: g.x + 0.25, z: g.z - 0.7, rot: g.rot + 0.4, seed: 71 });
    L.candles.push({ x: g.x - 0.18, z: g.z - 0.85, y: 0.32 });
  }

  // ---- lamps and glows: no electricity, only an oil lamp in the cungkup and a candle ------------
  L.lamps.push({ x: L.cungkup.x, z: L.cungkup.z, s: 0.55 });
  L.glows.push({ x: L.cungkup.x + 0.05, y: 2.05, z: L.cungkup.z - 0.1, color: '#ffb766', size: 1.0 });
  for (const c of L.candles) {
    L.lamps.push({ x: c.x, z: c.z, s: 0.12 });
    L.glows.push({ x: c.x, y: c.y + 0.1, z: c.z, color: '#ffbe6a', size: 0.45 });
  }

  // ---- grave plants, ferns, alang-alang ------------------------------------------------------
  for (const g of L.graves) {
    if (rng.chance(0.22)) L.croton.push({ x: g.x + rng.range(-0.45, 0.45), z: g.z - 1.25 + rng.range(-0.1, 0.1), h: rng.range(0.6, 1.1), seed: rng.int(1, 1e6) });
    else if (rng.chance(0.12)) L.cordyline.push({ x: g.x + rng.range(-0.35, 0.35), z: g.z - 1.3, h: rng.range(1.0, 1.7), seed: rng.int(1, 1e6) });
    const nT = rng.int(1, 4);
    for (let i = 0; i < nT; i++) {
      const side = rng.chance(0.5) ? -1 : 1;
      L.tufts.push({ x: g.x + side * rng.range(0.5, 0.75), z: g.z + rng.range(-1.1, 1.1), rot: rng.range(0, 6.3), scale: rng.range(0.7, 1.4) });
    }
  }
  const b0 = L.beringin[0];
  for (let i = 0; i < 26; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(2.6, 7);
    L.ferns.push({ x: b0.x + Math.cos(a) * d, z: b0.z + Math.sin(a) * d, s: rng.range(0.7, 1.2), seed: rng.int(1, 1e6) });
  }
  for (let x = -24; x < 30; x += rng.range(1.2, 2.6)) {
    if (x > GATE[0] - 0.5 && x < GATE[1] + 0.5) continue;
    if (rng.chance(0.5)) L.ferns.push({ x, z: WALL_Z - rng.range(0.35, 0.8), s: rng.range(0.6, 1.0), seed: rng.int(1, 1e6) });
    if (rng.chance(0.35)) L.tufts.push({ x: x + rng.range(-0.5, 0.5), z: WALL_Z + rng.range(0.3, 0.6), rot: rng.range(0, 6.3), scale: rng.range(0.8, 1.5) });
  }
  // alang-alang: thick in the open ground around the pitch and between ruins
  const alangOk = (x, z) => {
    if (Math.abs(x) < MFIELD.halfLength + 3.5 && z > WALL_Z + 0.6 && z < FOOTPATH.z0) return false; // pitch and run-off
    if (z > FOOTPATH.z0 - 0.4 && z < FOOTPATH.z1 + 0.4 && Math.abs(x) < 60) return false;
    if (x > GATE[0] - 1 && x < GATE[1] + 1 && z < WALL_Z && z > CEM.z0) return false;
    if (z < WALL_Z + 0.4 && z > CEM.z0 && Math.abs(x) < 34.5) return false; // the cemetery itself
    for (const r of L.ruins) if (Math.hypot(x - r.x, z - r.z) < Math.max(r.w, r.d) * 0.62) return false;
    return true;
  };
  for (let i = 0; i < 2600 && L.alang.length < 900; i++) {
    // clustered: pick a patch centre, scatter around it
    const cx = rng.range(-70, 70);
    const cz = rng.range(-62, 46);
    const n = rng.int(3, 9);
    for (let k = 0; k < n; k++) {
      const x = cx + rng.range(-2.2, 2.2);
      const z = cz + rng.range(-2.2, 2.2);
      if (!alangOk(x, z)) continue;
      L.alang.push({ x, z, rot: rng.range(0, 6.3), scale: rng.range(0.75, 1.25), sy: rng.range(0.8, 1.15), tint: rng.range(0.85, 1.08) });
    }
  }
  // the cemetery edge and around the graves gets the odd clump too
  for (let i = 0; i < 70; i++) {
    const x = rng.range(CEM.x0, CEM.x1);
    const z = rng.range(CEM.z0, WALL_Z - 1);
    if (L.graves.some((g) => Math.abs(g.x - x) < 0.7 && Math.abs(g.z - z) < 1.3)) continue;
    if (x > GATE[0] - 0.5 && x < GATE[1] + 0.5) continue;
    L.alang.push({ x, z, rot: rng.range(0, 6.3), scale: rng.range(0.6, 0.95), sy: 0.85, tint: 0.95 });
  }
  // banana plants by the ruins
  for (const [x, z] of [[-31, -9], [-30.5, 13], [31, 6.5], [-19, 23.5], [16, 23], [30.5, 22.5], [-11, 23.8]]) {
    for (let k = 0; k < rng.int(2, 4); k++) {
      L.bananas.push({ x: x + rng.range(-1.2, 1.2), z: z + rng.range(-1.2, 1.2), h: rng.range(1.8, 3.0), seed: rng.int(1, 1e6), leaves: rng.int(4, 7), bunch: false, scale: rng.range(0.8, 1.05) });
    }
  }
  // tree line far away, sombre
  for (let k = 0; k < 50; k++) L.farTrees.push({ x: rng.range(-150, 170), z: rng.range(-105, -66), h: rng.range(7, 13), r: rng.range(4, 7.5) });
  for (let k = 0; k < 16; k++) L.farTrees.push({ x: rng.range(-150, -62), z: rng.range(-50, 50), h: rng.range(6, 11), r: rng.range(4, 7) });
  for (let k = 0; k < 16; k++) L.farTrees.push({ x: rng.range(62, 160), z: rng.range(-50, 50), h: rng.range(6, 11), r: rng.range(4, 7) });
  for (let k = 0; k < 14; k++) L.farTrees.push({ x: rng.range(-110, 130), z: rng.range(44, 80), h: rng.range(6, 10), r: rng.range(4, 7) });
  return L;
}

// ---- baked maps -----------------------------------------------------------------------------------
// park map (R AO, G wear, B wild grass, A grass grows) and litter map
// (R leaves, G kamboja flowers, B moss/damp, A packed earth), same rect

function bakeMaps(L, footprints) {
  const rect = MAP_RECT;
  const W = rect.x1 - rect.x0;
  const H = rect.z1 - rect.z0;
  const cw = 1536;
  const ch = Math.round((cw * H) / W);
  const sx = cw / W;
  const sz = ch / H;
  const px = (x) => (x - rect.x0) * sx;
  const pz = (z) => (z - rect.z0) * sz;
  const rng = new RNG(2024);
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
  const poly = (ctx, pts, style, blur = 0) => {
    ctx.save();
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = style;
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  const path = (ctx, pts, width, style) => {
    ctx.strokeStyle = style;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = width * sx;
    ctx.beginPath();
    pts.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
    ctx.stroke();
  };
  const hl = MFIELD.halfLength;
  const hw = MFIELD.halfWidth;
  const gatePath = [[(GATE[0] + GATE[1]) / 2, WALL_Z + 2.5], [(GATE[0] + GATE[1]) / 2 + 0.3, -24], [(GATE[0] + GATE[1]) / 2 - 0.2, -36], [(GATE[0] + GATE[1]) / 2 + 0.2, -47]];
  const crossPath = [[-36, -29.4], [-12, -29.9], [5, -29.6], [20, -29.2], [36, -29.8]];

  // ---- park map ------------------------------------------------------------------------------
  const ao = layer('#fff');
  for (const f of footprints.graves) {
    rotRect(ao, f.x, f.z, f.rot, f.w + 0.25, f.l + 0.25, 'rgba(0,0,0,0.3)', 3);
  }
  for (const k of L.kamboja) blob(ao, k.x, k.z, 2.8, 2.8, 0.2);
  for (const b of L.beringin) {
    blob(ao, b.x, b.z, b.R * 1.1, b.R * 1.1, 0.35);
    blob(ao, b.x, b.z, 3.4, 3.4, 0.5);
  }
  for (const b of L.bamboo) blob(ao, b.x, b.z, b.r + 3, b.r + 3, 0.3);
  for (const r of footprints.ruins) poly(ao, r.corners, 'rgba(0,0,0,0.32)', 5);
  rectFill(ao, -30, WALL_Z - 0.45, 32, WALL_Z + 0.45, 'rgba(0,0,0,0.22)');
  for (const s of [-1, 1]) blob(ao, s * (hl + 0.6), 0, 1.1, MFIELD.goalHalfWidth + 0.5, 0.25);

  const wear = layer('#000');
  blob(wear, 0, 0, 5, 3.6, 0.6, '255,255,255');
  for (const s of [-1, 1]) {
    blob(wear, s * (hl - 2.5), 0, 4, 4.5, 0.7, '255,255,255');
    blob(wear, s * (hl - 8), rng.range(-3, 3), 4, 3, 0.4, '255,255,255');
  }
  for (let k = 0; k < 22; k++) blob(wear, rng.range(-hl, hl), rng.range(-hw, hw), rng.range(1.5, 4.5), rng.range(1.2, 3), rng.range(0.2, 0.5), '255,255,255', rng.range(0, 3));

  // wild grass: long everywhere off the pitch, medium in the cemetery
  const wild = layer('rgba(210,210,210,1)');
  rectFill(wild, -hl - 1.5, -hw - 1.2, hl + 1.5, hw + 1.2, '#2a2a2a');
  blob(wild, 0, 0, hl * 0.9, hw * 0.8, 0.6, '0,0,0');
  rectFill(wild, CEM.x0 - 1, CEM.z0 - 1, CEM.x1 + 1, WALL_Z, 'rgba(90,90,90,1)');

  const ga = layer('#fff');
  // dotted bare patches everywhere (nobody waters anything)
  for (let k = 0; k < 220; k++) blob(ga, rng.range(-70, 70), rng.range(-60, 45), rng.range(0.8, 2.6), rng.range(0.6, 2), rng.range(0.25, 0.6), '0,0,0', rng.range(0, 3));
  for (const s of [-1, 1]) {
    blob(ga, s * (hl - 1.6), 0, 3.4, 3.2, 1);
    blob(ga, s * (hl - 0.4), 0, 1.4, 2.6, 1);
    blob(ga, s * (hl - MFIELD.penaltySpot), 0, 1.4, 1.2, 0.9);
  }
  blob(ga, 0, 0, 4.2, 2.8, 0.85);
  for (let k = 0; k < 14; k++) blob(ga, rng.range(-hl + 2, hl - 2), rng.range(-hw + 1, hw - 1), rng.range(0.8, 2.6), rng.range(0.6, 2), rng.range(0.3, 0.7), '0,0,0', rng.range(0, 3));
  for (const f of footprints.graves) rotRect(ga, f.x, f.z, f.rot, f.w, f.l, '#000', 1);
  for (const r of footprints.ruins) poly(ga, r.corners, '#000', 2);
  for (const wl of L.wells) blob(ga, wl.x, wl.z, 1.4, 1.4, 1);
  rectFill(ga, -30, WALL_Z - 0.35, 32, WALL_Z + 0.35, '#000');
  path(ga, gatePath, 1.5, 'rgba(0,0,0,0.95)');
  path(ga, crossPath, 1.2, 'rgba(0,0,0,0.85)');
  rectFill(ga, rect.x0, FOOTPATH.z0, rect.x1, FOOTPATH.z1, 'rgba(0,0,0,0.9)');
  path(ga, [[-hl - 2, hw + 1], [-hl - 5, hw + 3], [-hl - 7, FOOTPATH.z0 + 0.5]], 1.0, 'rgba(0,0,0,0.85)');
  path(ga, [[-hl - 1, 0], [-27, 0.5], [-29.5, 2.2], [-32.5, 0]], 1.0, 'rgba(0,0,0,0.8)');
  for (const b of L.beringin) blob(ga, b.x, b.z, b.R * 0.85, b.R * 0.85, 0.9);
  for (const k of L.kamboja) blob(ga, k.x, k.z, 1.6, 1.6, 0.6);
  for (const b of L.bamboo) blob(ga, b.x, b.z, b.r + 1.6, b.r + 1.4, 1);
  if (L.cungkup) rotRect(ga, L.cungkup.x, L.cungkup.z, L.cungkup.rot, 2.4, 2.7, '#000', 2);
  if (L.shed) rotRect(ga, L.shed.x, L.shed.z, L.shed.rot, 1.9, 1.4, '#000', 2);

  // ---- litter map -------------------------------------------------------------------------------
  const leaves = layer('#000');
  for (const b of L.beringin) {
    blob(leaves, b.x, b.z, b.R * 1.15, b.R * 1.05, 0.95, '255,255,255');
  }
  for (const k of L.kamboja) blob(leaves, k.x, k.z, 3.2, 3.2, 0.7, '255,255,255');
  for (const b of L.bamboo) blob(leaves, b.x, b.z, b.r + 3.5, b.r + 3.5, 0.9, '255,255,255');
  for (const d of L.dead) blob(leaves, d.x, d.z, 2.5, 2.5, 0.4, '255,255,255');
  for (const r of footprints.ruins) poly(leaves, r.corners, 'rgba(255,255,255,0.75)', 6);
  rectFill(leaves, -30, WALL_Z - 1.2, 32, WALL_Z + 0.5, 'rgba(255,255,255,0.35)');
  for (let k = 0; k < 60; k++) blob(leaves, rng.range(CEM.x0, CEM.x1), rng.range(CEM.z0, WALL_Z), rng.range(1, 3), rng.range(1, 3), rng.range(0.2, 0.5), '255,255,255');
  path(leaves, gatePath, 1.8, 'rgba(255,255,255,0.5)');
  path(leaves, crossPath, 1.6, 'rgba(255,255,255,0.45)');
  // the pitch is swept by the wind: a little only along its edges
  rectFill(leaves, -hl + 1, -hw + 1, hl - 1, hw - 1, 'rgba(0,0,0,0.85)');

  const flowers = layer('#000');
  for (const k of L.kamboja) {
    blob(flowers, k.x, k.z, k.h * 0.55, k.h * 0.55, 0.9, '255,255,255');
    // the wind blew some further downwind
    blob(flowers, k.x + 1.5, k.z + 1.2, k.h * 0.5, k.h * 0.4, 0.35, '255,255,255');
  }

  const moss = layer('#000');
  for (const b of L.beringin) blob(moss, b.x, b.z, b.R * 0.9, b.R * 0.9, 0.85, '255,255,255');
  rectFill(moss, -30, WALL_Z - 1.4, 32, WALL_Z - 0.1, 'rgba(255,255,255,0.55)');
  for (const r of footprints.ruins) poly(moss, r.corners, 'rgba(255,255,255,0.5)', 8);
  for (const b of L.bamboo) blob(moss, b.x, b.z, b.r + 2, b.r + 2, 0.5, '255,255,255');
  for (const wl of L.wells) blob(moss, wl.x, wl.z, 2.4, 2.4, 0.8, '255,255,255');

  const packed = layer('#000');
  path(packed, gatePath, 1.3, 'rgba(255,255,255,0.95)');
  path(packed, crossPath, 1.0, 'rgba(255,255,255,0.85)');
  rectFill(packed, rect.x0, FOOTPATH.z0 + 0.1, rect.x1, FOOTPATH.z1 - 0.1, 'rgba(255,255,255,0.95)');
  path(packed, [[-hl - 2, hw + 1], [-hl - 5, hw + 3], [-hl - 7, FOOTPATH.z0 + 0.5]], 0.9, 'rgba(255,255,255,0.9)');
  path(packed, [[-hl - 1, 0], [-27, 0.5], [-29.5, 2.2], [-32.5, 0]], 0.9, 'rgba(255,255,255,0.8)');
  for (const r of footprints.ruins) poly(packed, r.corners, 'rgba(255,255,255,0.55)', 10);
  for (const s of [-1, 1]) {
    blob(packed, s * (hl - 1.6), 0, 3.0, 2.8, 0.9, '255,255,255');
  }
  blob(packed, 0, 0, 3.6, 2.4, 0.7, '255,255,255');
  for (let k = 0; k < 30; k++) blob(packed, rng.range(-60, 60), rng.range(-50, 40), rng.range(1, 3), rng.range(1, 3), rng.range(0.3, 0.7), '255,255,255', rng.range(0, 3));

  const pack = (a, b, c, d) => {
    const A = a.getImageData(0, 0, cw, ch).data;
    const B = b.getImageData(0, 0, cw, ch).data;
    const C = c.getImageData(0, 0, cw, ch).data;
    const D = d.getImageData(0, 0, cw, ch).data;
    const out = new Uint8Array(cw * ch * 4);
    for (let i = 0; i < cw * ch; i++) {
      out[i * 4] = A[i * 4];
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
    litter: { texture: pack(leaves, flowers, moss, packed), rect: r4 },
  };
}

// footprints of graves and ruins, computed once (needed by the bake before
// the meshes are built)
function footprints(L) {
  const graves = L.graves.map((g) => {
    const big = g.kind === 'tile' || g.kind === 'cement' || g.kind === 'kuno' || g.kind === 'aceh';
    return { x: g.x, z: g.z, rot: g.rot, w: big ? 0.6 : 0.48, l: big ? 1.2 : 1.05 };
  });
  if (L.cungkup) graves.push({ x: L.cungkup.x, z: L.cungkup.z, rot: L.cungkup.rot, w: 2.1, l: 2.4 });
  const ruins = L.ruins.map((h) => {
    const cs = Math.cos(h.rot);
    const sn = Math.sin(h.rot);
    const toW = (lx, lz) => [h.x + lx * cs + lz * sn, h.z - lx * sn + lz * cs];
    return { corners: [toW(-h.w / 2 - 0.3, h.terrace + 0.5), toW(h.w / 2 + 0.3, h.terrace + 0.5), toW(h.w / 2 + 0.3, -h.d - 0.3), toW(-h.w / 2 - 0.3, -h.d - 0.3)] };
  });
  return { graves, ruins };
}

// ---- the map -------------------------------------------------------------------------------------

export const makamMap = {
  id: 'makam',
  label: 'Lapangan Desa Penari',
  loading: 'Menyiapkan Lapangan Desa Penari…',
  field: MFIELD,
  ground: {
    field: MFIELD,
    palette: MPALETTE,
    noGrass: [[-400, FOOTPATH.z0, 400, FOOTPATH.z1]],
    // hand-limed long ago: wandering, mostly washed out
    lineStyle: [0.16, 0.9],
  },
  presets: {
    // overcast, still, a little cold: the sun is a pale disc in thin haze
    day: {
      sunDir: new THREE.Vector3(-0.45, 0.66, 0.6).normalize(),
      sunColor: '#efe6d2',
      sunIntensity: 3.4,
      hemiSky: '#a3b3bf',
      hemiGround: '#4a4a38',
      hemiIntensity: 0.82,
      fillColor: '#b9c6d8',
      fillIntensity: 0.28,
      fogColor: '#c3cbc4',
      fogNear: 52,
      fogFar: 240,
      zenith: '#8ea2b3',
      horizon: '#ccd3cc',
      exposure: 1.06,
      shadowTint: [0.86, 0.95, 1.1],
      highTint: [1.02, 1.01, 0.97],
      lift: [0.008, 0.012, 0.024],
      saturation: 0.86,
      haze: 0.3,
    },
    // maghrib: the sun is going down red behind the cemetery's mist
    golden: {
      sunDir: new THREE.Vector3(-0.86, 0.26, 0.44).normalize(),
      sunColor: '#ff9b5c',
      sunIntensity: 4.2,
      hemiSky: '#8c86b0',
      hemiGround: '#4a3a30',
      hemiIntensity: 0.8,
      fillColor: '#a59bd6',
      fillIntensity: 0.36,
      fogColor: '#c99c8a',
      fogNear: 44,
      fogFar: 220,
      zenith: '#4e5a8e',
      horizon: '#eba57a',
      exposure: 1.12,
      shadowTint: [0.82, 0.86, 1.16],
      highTint: [1.14, 0.98, 0.84],
      lift: [0.016, 0.01, 0.034],
      saturation: 0.95,
      haze: 1,
      lampGlow: 1.6,
    },
    night: {
      sunColor: '#9fb6e8',
      sunIntensity: 1.3,
      hemiSky: '#34507e',
      hemiGround: '#151f1c',
      hemiIntensity: 0.5,
      fogColor: '#121a28',
      fogNear: 30,
      fogFar: 170,
      zenith: '#050b1c',
      horizon: '#16233a',
      exposure: 1.6,
      shadowTint: [0.76, 0.92, 1.34],
      saturation: 0.86,
    },
    // the anime and watercolour styles keep the gloom instead of a blue sky
    anime: {
      day: {
        sunColor: '#f6ecd6',
        sunIntensity: 3.8,
        hemiSky: '#a6bccc',
        hemiIntensity: 0.84,
        zenith: '#7d97b0',
        horizon: '#d2d9cf',
        exposure: 1.06,
        shadowTint: [0.78, 0.9, 1.22],
        saturation: 1.0,
      },
      golden: {
        sunDir: new THREE.Vector3(-0.88, 0.24, 0.41).normalize(),
        sunColor: '#ff9450',
        sunIntensity: 4.8,
        hemiSky: '#8f88be',
        zenith: '#3f4c8c',
        horizon: '#f3a06e',
        saturation: 1.08,
      },
      night: { zenith: '#06102a', horizon: '#1c2c4c', saturation: 0.95 },
    },
    watercolor: {
      day: { saturation: 0.95 },
      golden: { saturation: 1.0 },
    },
  },
  grass: { area: { x0: -56, x1: 56, z0: -48, z1: 36 }, blade: [0.15, 0.27] },
  bounds: { x0: -25.4, x1: 25.6, z0: WALL_Z + 0.95, z1: FOOTPATH.z0 - 0.6, bounce: { x0: 0.3, x1: 0.3, z0: 0.35, z1: 0.4 } },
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
      palmTrunk: KT.palmTrunkTexture(),
      leafAtlas: MT.leafAtlasTexture(),
      kambojaBark: MT.kambojaBarkTexture(),
      signBoard: MT.signBoardTexture('MAKAM'),
      kelambu: MT.kelambuTexture(),
    });
    const layout = buildLayout();
    const fp = footprints(layout);
    const maps = bakeMaps(layout, fp);
    return { layout, parkMap: maps.park, litter: maps.litter, lamps: layout.lamps };
  },

  async build({ scene, shared, quality, tex, data, env, step }) {
    const L = data.layout;
    const disposables = [data.litter.texture];

    await step('Menyibak ilalang…');
    scene.add(createMakamGround(shared, tex.detail, data.litter));
    const grass = createGrass(shared, quality, { noGrass: this.ground.noGrass, area: this.grass.area, blade: this.grass.blade });
    scene.add(grass.group);

    // ---- graves and the cemetery ------------------------------------------------------------
    await step('Membersihkan nisan…');
    const W = new WearParts();
    const petals = [];
    for (const g of L.graves) buildGrave(W, g, petals);
    for (const u of L.umbrellas) buildUmbrella(W, u.x, u.z, u.rot, u.seed);
    const rubble = buildCemeteryWall(W, { z: WALL_Z, x0: -29.9, x1: 31.5, gate: GATE, gaps: [[-17.5, -14.8], [19.8, 22.6]], seed: 6 });
    const signGeos = [];
    buildGate(W, GATE[0], GATE[1], WALL_Z, signGeos);
    const cloth = new Builder();
    buildCungkup(W, cloth, L.cungkup);
    buildKerandaShed(W, L.shed);
    const netPanels = buildRustyGoals(W, MFIELD);
    // candles on the visited grave
    for (const c of L.candles) {
      W.cyl('wear', 0.018, 0.02, 0.12, 8, c.x, c.y + 0.06, c.z, '#efe8d8', [0.3, 0, WEAR.PLASTER, 0.4]);
    }

    await step('Menyusuri rumah-rumah kosong…');
    const ruinSpots = [];
    for (const h of L.ruins) ruinSpots.push(buildRuin(W, h));
    for (const wl of L.wells) buildWell(W, wl);
    const rubbleSpots = [...rubble];
    for (const s of ruinSpots) rubbleSpots.push(...s.rubble.slice(0, 10));
    buildRubble(W, rubbleSpots, 77);

    const wearMat = createWearMaterial(shared);
    const roof = createRoofMaterial(shared, tex.genteng);
    const clothMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const kit = W.build({ wear: wearMat, roof, cloth: clothMat }, { wear: { name: 'makam-stone' } });
    scene.add(kit);
    clearGraveCache();
    if (!cloth.empty) {
      const m = createSwayMaterial(shared, { map: tex.kelambu, alphaTest: 0.5, side: THREE.DoubleSide, translucent: true, key: 'kelambu' });
      scene.add(swayMesh(cloth.build(), m, { name: 'kelambu' }));
    }
    if (petals.length) scene.add(createPetals(petals));
    if (signGeos.length) {
      const sign = new THREE.Mesh(signGeos[0], new THREE.MeshLambertMaterial({ map: tex.signBoard }));
      sign.castShadow = true;
      sign.receiveShadow = true;
      sign.name = 'sign';
      scene.add(sign);
    }
    const goalNet = createTornNet(tex.net, netPanels, shared);
    scene.add(goalNet);

    // ---- trees ---------------------------------------------------------------------------------
    await step('Menunggu di bawah beringin…');
    const foliageMats = createFoliageMaterials(shared, tex.leaf, { alphaToCoverage: quality.msaa > 0 });
    const T = new MakamTrees(quality.foliageDensity);
    for (const k of L.kamboja) T.kamboja(k);
    for (const b of L.beringin) T.beringin(b);
    for (const d of L.dead) T.deadTree(d);
    for (const s of L.stumps) T.palmStump(s);
    scene.add(T.build(shared, tex, foliageMats));
    scene.add(createCanopyShadows(T.cookies));
    const bamboo = new BambooFactory(91, quality.foliageDensity);
    for (const b of L.bamboo) bamboo.clump(b);
    scene.add(bamboo.build(shared, tex, quality));
    const plants = new PlantFactory();
    for (const b of L.bananas) plants.banana(b);
    scene.add(plants.build(shared, tex));
    const far = new FoliageBuilder(12);
    const farF = new TreeFactory(far, 1);
    for (const f of L.farTrees) farF.addFarTree(f);
    const farMesh = far.build(foliageMats.material, foliageMats.depthMaterial);
    farMesh.receiveShadow = false;
    farMesh.name = 'far-trees';
    scene.add(farMesh);

    // ---- undergrowth ---------------------------------------------------------------------------
    const shrubs = new Shrubs();
    for (const c of L.croton) shrubs.croton(c);
    for (const c of L.cordyline) shrubs.cordyline(c);
    for (const f of L.ferns) shrubs.fern(f);
    for (const s of ruinSpots) for (const p of s.inside.slice(0, 3)) shrubs.fern({ x: p.x, z: p.z, s: 0.8, seed: Math.round(p.x * 100 + p.z) });
    scene.add(shrubs.build(shared, tex));
    const sun = { view: { value: new THREE.Vector3(0, -1, 0) }, color: { value: new THREE.Color() } };
    const alangMats = createAlangMaterials(shared, sun);
    const nAlang = Math.round(L.alang.length * Math.min(1, quality.foliageDensity * 1.1));
    scene.add(createAlang(alangGeometry({ seed: 5 }), alangMats, L.alang.slice(0, nAlang)));
    const tuftGeo = clumpGeometry({ blades: 9, height: 0.42, spread: 0.5, width: 0.024, seed: 9, base: '#4f6230', tip: '#b2ad6a', curl: 0.5 });
    const weeds = [...L.tufts];
    for (const s of ruinSpots) for (const p of s.weeds) weeds.push({ x: p.x, z: p.z, rot: p.x * 3, scale: 1.2 });
    scene.add(createClumps(tuftGeo, createClumpMaterial(shared, 0.08, 'makam-tuft'), weeds, { name: 'tufts' }));

    scene.add(createBackdrop(env, shared));
    const falling = createFallingLeaves(shared, quality);
    scene.add(falling.mesh);

    // ball
    const ballMesh = createBall();
    ballMesh.position.set(0, 0.13, 0);
    scene.add(ballMesh);

    // night: the oil lamp and the candle
    const glows = createGlows(Math.max(1, L.glows.length), shared);
    L.glows.forEach((g, i) => glows.set(i, g.x, g.y, g.z, g.color, g.size));
    glows.commit(true);
    // these flames burn by day too, faintly
    scene.add(glows.mesh);

    // ---- colliders -------------------------------------------------------------------------------
    const B = this.bounds;
    const near = (x, z, r) => x > B.x0 - r - 1 && x < B.x1 + r + 1 && z > B.z0 - r - 1 && z < B.z1 + r + 1;
    const colliders = [];
    goalColliders(colliders, MFIELD, 0.055);
    const pt = (x, z, r, h = 99) => near(x, z, r) && colliders.push({ ax: x, az: z, bx: x, bz: z, r, h });
    for (const c of T.colliders) pt(c.x, c.z, c.r);
    for (const b of L.bamboo) pt(b.x, b.z, b.r * 0.9);
    for (const p of plants.colliders) pt(p.x, p.z, p.r);
    for (const wl of L.wells) pt(wl.x, wl.z, 0.85);

    const mist = createMist(shared, { x: 0, z: 0, hx: MFIELD.halfLength + 3, hz: MFIELD.halfWidth + 1.5 });
    const moonDir = env.skyUniforms.uMoonDir.value;
    const wearU = wearMat.userData.wear;
    return {
      colliders,
      ballMesh,
      goalNet,
      grass,
      glows,
      prepareScene(root) {
        mist.patchScene(root);
      },
      onEnv(s) {
        // moss looks wetter (darker) as the evening dew comes
        wearU.uMossAmt.value = 1;
        void s;
      },
      update(dt, ctx) {
        const s = env.state;
        mist.update(dt, ctx.preset, s, shared.uTime.value, moonDir);
        sun.view.value.copy(s.sunDir).negate().transformDirection(ctx.camera.matrixWorldInverse);
        sun.color.value.copy(s.sunColor).multiplyScalar(s.sunIntensity * 0.25 * (1 - s.night * 0.7));
        falling.update(dt, ctx.focus || ctx.camera.position, s);
      },
      dispose() {
        for (const d of disposables) d.dispose();
        falling.dispose?.();
      },
    };
  },
};
