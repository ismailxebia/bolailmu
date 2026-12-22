import * as THREE from 'three';
import { RNG } from '../core/random.js';
import { createGrass } from '../world/grass.js';
import { createFoliageMaterials } from '../world/foliage.js';
import { createCanopyShadows } from '../world/canopyShadows.js';
import { createGlows } from '../world/night.js';
import { goalColliders } from '../game/colliders.js';
import { createBall } from '../world/pitch.js';
import { createNetMesh } from '../world/kampung/river.js';
import { Builder, createSwayMaterial, swayMesh } from '../world/kampung/plants.js';
import { WearParts, createWearMaterial, WEAR } from '../world/makam/materials.js';
import { buildBeachGoals, buildStiltHouse } from '../world/pesisir/village.js';
import { PLATEAU, HILL, PADS, addPad, naturalHeight, heightAt, rowField, hillS, bakeHeightTexture } from '../world/teh/terrain.js';
import { createTehGround } from '../world/teh/ground.js';
import { createHedges, traceLevel, pathDist } from '../world/teh/tea.js';
import { createTehFog } from '../world/teh/fog.js';
import { HighlandPlants, createFarTrees } from '../world/teh/plants.js';
import { createMountains } from '../world/teh/mountains.js';
import { buildSaung, buildWeighing, buildLampPost, buildBench, buildFactory, createPickers } from '../world/teh/props.js';

// Kebun Teh: a village pitch on a flat hilltop in a tea estate high in the
// mountains. Clipped tea hedges wrap round the hill along the contours, down
// to a valley where the morning cloud lies; across it a steep hillside of
// tea in blocks of different green, with shade trees and an estate road, then
// forest, ridges and two volcanoes. Pickers work the rows in caping hats,
// their saung and weighing post at one corner, the workers' houses down one
// side, the old factory with its louvred lofts down the other.
//
// The air is the point: a volumetric fog (world/teh/fog.js) fills the valley,
// rolls and breathes, lies in wisps on the slopes, glows where the sun shines
// through it, takes the shadows of trees and players as shafts of light, and
// now and then a bank of cloud comes up over the pitch and the far goal fades
// away. Dew sparkles on the tea and the grass in the morning sun.

export const TFIELD = {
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
  netRebound: 0.04,
};

// cool, lush highland grass
const TPALETTE = {
  grassDeep: '#2c5a2a',
  grassMid: '#4a7c36',
  grassLight: '#86ad57',
  grassDry: '#a7a76b',
  grassCool: '#3f7658',
  dirt: '#7b5440',
  line: '#f2f0e6',
};

const MAP_RECT = { x0: -120, z0: -110, x1: 120, z1: 70 };
const FENCE = { z0: -15.8, z1: 15.5, x: 26.4 };
const round1 = (v) => Math.round(v * 10) / 10;

// ---- layout ------------------------------------------------------------------------------------

function nearestOn(loop, x, z) {
  let best = loop[0];
  let bd = Infinity;
  for (const p of loop) {
    const d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

function buildLayout() {
  PADS.length = 0;
  const rng = new RNG(4141);
  const L = {
    houses: [],
    lamps: [],
    glows: [],
    posts: [],
    benches: [],
    shade: [],
    eucalyptus: [],
    cemara: [],
    treeFerns: [],
    ferns: [],
    far: [],
    paths: [],
    keepOut: [],
  };

  // the factory on a terrace cut into the far right slope, its front to us
  const fx = 54;
  const fz = -38;
  L.factory = { x: fx, z: fz, rot: 0, y: round1(naturalHeight(fx, fz)) };
  addPad({ x: fx - 3.5, z: fz + 1.5, hx: 21.5, hz: 11.5, y: L.factory.y, soft: 5 });

  // workers' houses on little terraces down the far left corner
  const HOUSE_COL = [
    ['#f2efe4', '#2f6f4e'],
    ['#e9e4d2', '#2f5f8e'],
    ['#dfe8e0', '#3f7c5a'],
    ['#f0e6cf', '#8a3b32'],
    ['#e6ecef', '#2f6f4e'],
  ];
  [[-43.5, -29.5, 0.08], [-50.5, -25.2, 0.28], [-56, -18.8, 0.52], [-59.5, -11, 0.8], [-36, -38.5, -0.05]].forEach(([x, z, rot], i) => {
    const y = round1(naturalHeight(x, z));
    const w = rng.range(5.4, 6.2);
    const d = rng.range(4.1, 4.6);
    L.houses.push({ x, z, rot, w, d, stilt: 0.6, y, color: HOUSE_COL[i][0], trim: HOUSE_COL[i][1], seed: 900 + i });
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    addPad({ x: x + 1.0 * s, z: z + 1.0 * c, hx: w / 2 + 1.6, hz: d / 2 + 2.9, rot, y, soft: 2.8 });
  });

  // ---- paths (red earth) -------------------------------------------------------------------------
  const ring = traceLevel(0.55, 1.4);
  L.paths.push({ pts: [...ring, ring[0]], w: 1.3, ruts: false });
  L.paths.push({ pts: [[7, -20.6], [8.6, -28], [6.4, -36], [9.2, -44], [7.4, -52], [10.5, -60], [9, -66]], w: 1.2 });
  L.paths.push({ pts: [[29, -18], [35, -23.5], [41, -28], [46, -30.5], [52, -30.2], [64, -29.6]], w: 2.8, ruts: true });
  L.paths.push({ pts: [[-27, -19.5], [-33, -22], [-39, -25.5], [-45, -25.2], [-51, -21], [-56.5, -14.5], [-60, -6]], w: 1.5 });
  L.paths.push({ pts: [[-41, -27], [-38, -33], [-36, -35]], w: 1.1 });
  L.paths.push({ pts: [[-110, 27.5], [-60, 26.2], [-20, 27], [20, 26.6], [60, 27.8], [110, 26]], w: 3.4, ruts: true });
  L.paths.push({ pts: [[33.5, 4], [40, 5.2], [46, 3.4], [53, 6], [62, 4]], w: 1.1 });
  L.paths.push({ pts: [[-33.5, -1], [-41, -2.5], [-48, 0.2], [-55, -1.5]], w: 1.1 });
  L.paths.push({ pts: [[-29.5, -10.3], [-27, -7.6], [-23.4, -5.6]], w: 1.0, plateau: true });

  // ---- the pickers' corner: saung, weighing post, a bench --------------------------------------------
  L.saung = { x: -29.6, z: -12.4, rot: Math.PI / 2, seed: 3 };
  L.weighing = { x: -29.2, z: -17.4, rot: 0.3, seed: 4 };
  L.benches.push({ x: -26.6, z: -16.4, rot: Math.PI / 2 + 0.1, seed: 61 }, { x: -9, z: 18.6, rot: 0, seed: 62 }, { x: 8.5, z: 18.8, rot: 0.04, seed: 63 });

  // ---- trees ----------------------------------------------------------------------------------------
  // shade trees standing in the tea, the dappled light they throw
  for (const [x, z, h] of [[-26.5, -22.8, 12], [13.5, -29, 14], [-12, -37.5, 13], [31.5, -25.8, 12.5], [-38.5, -19.5, 13], [41.5, 8, 12], [-44.5, 9.5, 12.5], [26, -45, 14], [-24, -49, 13.5], [2, -56, 13], [45.5, -12, 12]]) {
    L.shade.push({ x, z, h, seed: rng.int(1, 1e6), spread: rng.range(0.9, 1.1) });
    L.keepOut.push({ x, z, r: 1.1 });
  }
  // eucalyptus along the road behind us and along the stream in the valley
  for (let x = -78; x <= 78; x += rng.range(11, 17)) {
    if (Math.abs(x) < 6) continue;
    L.eucalyptus.push({ x, z: 31 + rng.range(-1.5, 2.5), h: rng.range(19, 25), seed: rng.int(1, 1e6) });
  }
  for (let x = -120; x <= 130; x += rng.range(13, 22)) {
    let z = -66;
    for (let k = 0; k < 6; k++) z += (HILL.s0 - 5 - hillS(x, z)) * 0.9;
    L.eucalyptus.push({ x, z: z + rng.range(-2, 2), h: rng.range(20, 27), seed: rng.int(1, 1e6) });
  }
  // mountain casuarinas round the houses and the factory
  for (const [x, z, h] of [[-62, -24, 14], [-48, -35, 12], [-65, -4, 15], [79, -48, 13], [32, -51, 12], [-31, -42, 11]]) {
    L.cemara.push({ x, z, h, seed: rng.int(1, 1e6) });
    L.keepOut.push({ x, z, r: 0.9 });
  }
  // tree ferns by the saung and the paths
  for (const [x, z, h] of [[-31.9, -16.4, 2.4], [-25.2, -20.8, 1.9], [9.7, -23.4, 2.8], [5, -24.6, 2.1], [33.6, -19.8, 2.5], [-34.6, -8.6, 2.0], [11.3, -36.5, 3.1], [-47.6, -28.6, 2.6]]) {
    L.treeFerns.push({ x, z, h, seed: rng.int(1, 1e6) });
    L.keepOut.push({ x, z, r: 0.9 });
  }
  // ground ferns in the strip between the edge path and the first row
  for (let i = 0; i < 140 && L.ferns.length < 46; i++) {
    const a = rng.range(0, Math.PI * 2);
    const p = [PLATEAU.cx + Math.cos(a) * 60, PLATEAU.cz + Math.sin(a) * 40];
    // walk to F ~ 1.6
    let [x, z] = p;
    for (let k = 0; k < 30; k++) {
      const f = rowField(x, z) - rng.range(1.4, 1.9);
      const dx = x - PLATEAU.cx;
      const dz = z - PLATEAU.cz;
      const l = Math.hypot(dx, dz);
      x -= (dx / l) * f * 0.8;
      z -= (dz / l) * f * 0.8;
    }
    if (z > 15 && Math.abs(x) < 40) continue;
    if (pathDist(L.paths, x, z) < 0.6) continue;
    L.ferns.push({ x, z, s: rng.range(0.8, 1.25), seed: rng.int(1, 1e6) });
  }

  // far trees: shade trees dotted across the tea on the far hillside, the
  // forest above it, woods on the side hills
  const hs = (x, s) => {
    // z on the far hillside for contour coordinate s at x
    let z = -s;
    for (let k = 0; k < 6; k++) z += hillS(x, z) - s;
    return z;
  };
  for (let s = HILL.s0 + 14; s < HILL.s0 + HILL.span + 8; s += rng.range(24, 34)) {
    for (let x = -300; x < 300; x += rng.range(26, 44)) {
      const xx = x + rng.range(-8, 8);
      const zz = hs(xx, s + rng.range(-6, 6));
      L.far.push({ x: xx, z: zz, h: rng.range(12, 17), w: rng.range(13, 18), kind: 'shade', tint: rng.pick(['#54793a', '#4c7136', '#5f8442']) });
    }
  }
  for (let s = HILL.s0 + HILL.span + 26; s < HILL.s0 + HILL.span + 150; s += rng.range(15, 21)) {
    for (let x = -430; x < 430; x += rng.range(15, 21)) {
      const xx = x + rng.range(-5, 5);
      const zz = hs(xx, s + rng.range(-5, 5));
      const spire = rng.chance(0.3);
      L.far.push({ x: xx, z: zz, h: spire ? rng.range(14, 19) : rng.range(20, 30), w: spire ? rng.range(9, 12) : rng.range(14, 20), kind: spire ? 'spire' : 'tall', tint: rng.pick(['#36552f', '#3d5d33', '#2f4b2c', '#46663a']) });
    }
  }
  for (const side of [-1, 1]) {
    for (let x = 175; x < 430; x += rng.range(22, 30)) {
      for (let z = -150; z < 140; z += rng.range(22, 30)) {
        if (hillS(side * x, z) > HILL.s0 + HILL.span + 20) continue;
        L.far.push({ x: side * x + rng.range(-6, 6), z: z + rng.range(-6, 6), h: rng.range(16, 26), w: rng.range(13, 19), kind: rng.chance(0.25) ? 'spire' : 'tall', tint: rng.pick(['#36552f', '#3d5d33', '#46663a']) });
      }
    }
  }
  // the near hill behind the road
  for (let x = -260; x < 260; x += rng.range(20, 28)) {
    for (let z = 70; z < 200; z += rng.range(20, 28)) L.far.push({ x: x + rng.range(-6, 6), z, h: rng.range(16, 24), w: rng.range(13, 18), kind: rng.chance(0.3) ? 'spire' : 'tall', tint: rng.pick(['#36552f', '#46663a']) });
  }

  // ---- lamps ------------------------------------------------------------------------------------------
  const edge = traceLevel(-0.45, 1);
  for (const [x, z] of [[-12, -20], [13, -20], [-34, 5], [34, -5], [-21, 23], [21, 23]]) {
    const [px, pz] = nearestOn(edge, x, z);
    const rot = Math.atan2(PLATEAU.cx - px, PLATEAU.cz - pz);
    L.posts.push({ x: px, z: pz, rot, seed: rng.int(1, 1e6) });
  }
  // the lamp map is baked before the meshes exist: work out where the light falls
  for (const p of L.posts) L.lamps.push({ x: p.x + Math.sin(p.rot) * 0.7, z: p.z + Math.cos(p.rot) * 0.7, s: 0.85 });
  L.lamps.push({ x: L.saung.x + 0.8, z: L.saung.z, s: 0.45 });
  for (const h of L.houses) L.lamps.push({ x: h.x + Math.sin(h.rot) * (h.d / 2 + 1.2), z: h.z + Math.cos(h.rot) * (h.d / 2 + 1.2), s: 0.4 });
  L.lamps.push({ x: fx - 11, z: fz + 9.5, s: 1.0 }, { x: fx + 11, z: fz + 9.5, s: 1.0 }, { x: fx, z: fz + 7.5, s: 0.7 });
  return L;
}

// ---- baked maps -----------------------------------------------------------------------------------
// park map (R AO, G wear, B wild, A grass grows) and the estate map (R red
// earth, G ruts / puddles, B packed yards, A lawn off the plateau), same rect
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
  const rng = new RNG(2026);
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
  const rotRect = (ctx, x, z, rot, hw, hd, style, blur = 0) => {
    ctx.save();
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.translate(px(x), pz(z));
    ctx.rotate(-rot);
    ctx.fillStyle = style;
    ctx.fillRect(-hw * sx, -hd * sz, 2 * hw * sx, 2 * hd * sz);
    ctx.restore();
  };
  const stroke = (ctx, pts, width, style, blur = 0) => {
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
  const fillLoop = (ctx, loop, style, blur = 0) => {
    ctx.save();
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = style;
    ctx.beginPath();
    loop.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  // offset a polyline sideways (for wheel ruts)
  const offset = (pts, d) =>
    pts.map(([x, z], i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const tx = b[0] - a[0];
      const tz = b[1] - a[1];
      const l = Math.hypot(tx, tz) || 1;
      return [x - (tz / l) * d, z + (tx / l) * d];
    });
  const hl = TFIELD.halfLength;
  const hw = TFIELD.halfWidth;
  const houseRect = (h, grow = 0) => ({ x: h.x + Math.sin(h.rot) * 0.9, z: h.z + Math.cos(h.rot) * 0.9, rot: h.rot, hw: h.w / 2 + 0.4 + grow, hd: (h.d + 2.8) / 2 + grow });
  const plateau = traceLevel(-0.3, 0.8);

  // ---- park map ------------------------------------------------------------------------------
  const ao = layer('#fff');
  for (const t of L.shade) blob(ao, t.x, t.z, 1.8, 1.8, 0.35);
  for (const h of L.houses) {
    const r = houseRect(h);
    rotRect(ao, r.x, r.z, r.rot, r.hw, r.hd, 'rgba(0,0,0,0.4)', 6);
  }
  rotRect(ao, L.saung.x, L.saung.z, L.saung.rot, 2.0, 1.7, 'rgba(0,0,0,0.45)', 5);
  for (const s of [-1, 1]) blob(ao, s * (hl + 0.6), 0, 1.1, TFIELD.goalHalfWidth + 0.5, 0.25);
  const f = L.factory;
  rotRect(ao, f.x, f.z, 0, 16, 7, 'rgba(0,0,0,0.4)', 8);

  const wear = layer('#000');
  blob(wear, 0, 0, 5, 3.6, 0.6, '255,255,255');
  for (const s of [-1, 1]) {
    blob(wear, s * (hl - 2.5), 0, 4, 4.5, 0.7, '255,255,255');
    blob(wear, s * (hl - 8), rng.range(-3, 3), 4, 3, 0.35, '255,255,255');
  }
  for (let k = 0; k < 16; k++) blob(wear, rng.range(-hl, hl), rng.range(-hw, hw), rng.range(1.5, 4), rng.range(1.2, 3), rng.range(0.15, 0.4), '255,255,255', rng.range(0, 3));

  const wild = layer('rgba(170,170,170,1)');
  wild.fillStyle = '#2a2a2a';
  wild.fillRect(px(-hl - 1.5), pz(-hw - 1.2), (2 * hl + 3) * sx, (2 * hw + 2.4) * sz);
  blob(wild, 0, 0, hl * 0.9, hw * 0.8, 0.6, '0,0,0');

  // blades grow on the plateau only, not on the paths and round the saung
  const ga = layer('#000');
  fillLoop(ga, plateau, '#fff', 2);
  for (const s of [-1, 1]) {
    blob(ga, s * (hl - 1.3), 0, 3.0, 2.8, 0.85);
    blob(ga, s * (hl - 0.4), 0, 1.4, 2.4, 1);
  }
  blob(ga, 0, 0, 2.8, 2.0, 0.55);
  for (let k = 0; k < 14; k++) blob(ga, rng.range(-hl + 1, hl - 1), rng.range(-hw + 1, hw - 1), rng.range(0.8, 2.2), rng.range(0.6, 1.8), rng.range(0.25, 0.6), '0,0,0', rng.range(0, 3));
  for (const p of L.paths) stroke(ga, p.pts, p.w + 0.2, 'rgba(0,0,0,0.95)', 2);
  rotRect(ga, L.saung.x, L.saung.z, L.saung.rot, 2.4, 2.1, '#000', 6);
  blob(ga, L.weighing.x, L.weighing.z, 2.2, 2.2, 1);
  for (const p of L.posts) blob(ga, p.x, p.z, 0.7, 0.7, 1);
  for (const t of L.treeFerns) blob(ga, t.x, t.z, 1.0, 1.0, 0.9);

  // ---- estate map ------------------------------------------------------------------------------
  const red = layer('#000');
  for (const p of L.paths) {
    stroke(red, p.pts, p.w * (p.plateau ? 0.8 : 1), p.plateau ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.95)', 2);
    stroke(red, p.pts, p.w * 1.5, 'rgba(255,255,255,0.3)', 5);
  }
  rotRect(red, L.saung.x, L.saung.z, L.saung.rot, 2.3, 2.0, 'rgba(255,255,255,0.5)', 6);
  blob(red, L.weighing.x, L.weighing.z, 2.4, 2.4, 0.8, '255,255,255');

  const wet = layer('#000');
  for (const p of L.paths) {
    if (p.ruts) {
      for (const d of [-0.62, 0.62]) stroke(wet, offset(p.pts, d), 0.32, 'rgba(255,255,255,0.75)', 1);
    }
    // puddles where the path dips
    for (let i = 0; i < p.pts.length - 1; i++) {
      if (!rng.chance(p.ruts ? 0.7 : 0.35)) continue;
      const t = rng.range(0.2, 0.8);
      const x = p.pts[i][0] + (p.pts[i + 1][0] - p.pts[i][0]) * t;
      const z = p.pts[i][1] + (p.pts[i + 1][1] - p.pts[i][1]) * t;
      blob(wet, x, z, rng.range(0.5, 1.2) * (p.ruts ? 1.3 : 0.7), rng.range(0.35, 0.8), 0.95, '255,255,255', rng.range(0, 3));
    }
  }
  blob(wet, f.x - 2, f.z + 9, 3, 1.6, 0.8, '255,255,255', 0.2);

  const yard = layer('#000');
  for (const h of L.houses) {
    const r = houseRect(h, 1.2);
    rotRect(yard, r.x, r.z, r.rot, r.hw, r.hd, 'rgba(255,255,255,0.85)', 8);
  }
  rotRect(yard, f.x - 3.5, f.z + 1.5, 0, 20, 10.5, 'rgba(255,255,255,0.9)', 10);

  const lawn = layer('#000');
  rotRect(lawn, 0, 30, 0, 44, 16, 'rgba(255,255,255,1)', 14);
  for (const p of L.paths) stroke(lawn, p.pts, p.w + 0.3, 'rgba(0,0,0,1)', 2);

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
    teh: { texture: pack(red, wet, yard, lawn), rect: r4 },
  };
}

// low bamboo rail fences round the pitch: two rails on posts
function buildFences(W, rng) {
  const post = (x, z) => {
    W.rod('wear', new THREE.Vector3(x, -0.15, z), new THREE.Vector3(x + rng.range(-0.02, 0.02), 1.0, z), 0.05, '#9d8a5c', [0.75, 0, WEAR.WOOD, rng.next()], 6);
  };
  const run = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(L / 2.6));
    for (let i = 0; i <= n; i++) post(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n);
    for (const y of [0.48, 0.9]) {
      W.rod('wear', new THREE.Vector3(x0, y + rng.range(-0.02, 0.02), z0), new THREE.Vector3(x1, y + rng.range(-0.02, 0.02), z1), 0.04, '#b9a066', [0.6, 1, WEAR.WOOD, rng.next()], 6);
    }
  };
  // far side, with gaps for the path down and the pickers' corner
  run(-FENCE.x, FENCE.z0, 5.6, FENCE.z0);
  run(8.4, FENCE.z0, FENCE.x, FENCE.z0);
  // near side, gap in the middle
  run(-FENCE.x, FENCE.z1, -1.4, FENCE.z1);
  run(1.4, FENCE.z1, FENCE.x, FENCE.z1);
  // ends, behind the goals
  for (const s of [-1, 1]) {
    run(s * FENCE.x, FENCE.z0, s * FENCE.x, -4.5);
    run(s * FENCE.x, -2.2, s * FENCE.x, FENCE.z1);
  }
}

const DEW = { day: 1, golden: 0.4, night: 0.55 };

// ---- the map -------------------------------------------------------------------------------------

export const tehMap = {
  id: 'teh',
  label: 'Kebun Teh',
  loading: 'Mendaki kebun teh…',
  field: TFIELD,
  ground: {
    field: TFIELD,
    palette: TPALETTE,
    noGrass: [[-400, 24.6, 400, 400]],
    lineStyle: [0.1, 0.7],
  },
  presets: {
    // a cool, misty morning: the sun low ahead and to the right, shining into
    // the valley cloud; soft sky light everywhere
    day: {
      sunDir: new THREE.Vector3(0.38, 0.42, -0.82).normalize(),
      sunColor: '#ffe3bd',
      sunIntensity: 3.7,
      hemiSky: '#a8c6e6',
      hemiGround: '#46583a',
      hemiIntensity: 0.92,
      fillColor: '#c6d6f4',
      fillIntensity: 0.34,
      fogColor: '#cfdade',
      fogNear: 420,
      fogFar: 2600,
      zenith: '#7ea7cf',
      horizon: '#e3eaea',
      exposure: 1.1,
      shadowTint: [0.86, 0.96, 1.14],
      highTint: [1.04, 1.02, 0.97],
      lift: [0.01, 0.014, 0.026],
      saturation: 1.0,
      haze: 0.45,
    },
    // late afternoon: the sun low over the left ridge, everything gold and long
    golden: {
      sunDir: new THREE.Vector3(-0.68, 0.22, -0.7).normalize(),
      sunColor: '#ffb066',
      sunIntensity: 4.4,
      hemiSky: '#9aa4d8',
      hemiGround: '#5a4a34',
      hemiIntensity: 0.95,
      fillColor: '#b8b4ee',
      fillIntensity: 0.42,
      fogColor: '#e9c9ab',
      fogNear: 380,
      fogFar: 2200,
      zenith: '#6a82c0',
      horizon: '#f6c79b',
      exposure: 1.2,
      shadowTint: [0.82, 0.88, 1.16],
      highTint: [1.12, 1.0, 0.86],
      lift: [0.016, 0.012, 0.03],
      saturation: 1.02,
      haze: 1,
      lampGlow: 1.6,
    },
    // night: the moon ahead behind thin cloud, the fog silver-blue, the lamps
    // warm halos in it
    night: {
      sunDir: new THREE.Vector3(0.38, 0.45, -0.81).normalize(),
      sunColor: '#a3bcff',
      sunIntensity: 1.25,
      hemiSky: '#38558e',
      hemiGround: '#1a2620',
      hemiIntensity: 0.55,
      fogColor: '#17233a',
      fogNear: 260,
      fogFar: 1500,
      zenith: '#071331',
      horizon: '#22355a',
      exposure: 1.6,
    },
    anime: {
      day: { sunColor: '#ffe7c4', sunIntensity: 4.1, hemiSky: '#a6cdef', hemiIntensity: 0.98, zenith: '#5f97d2', horizon: '#e0ecec', exposure: 1.12, saturation: 1.06, shadowTint: [0.8, 0.97, 1.2], highTint: [1.04, 1.02, 0.97] },
      golden: { sunDir: new THREE.Vector3(-0.68, 0.22, -0.7).normalize(), sunColor: '#ffa45c', sunIntensity: 4.9, hemiGround: '#5a4a34', hemiIntensity: 1.0, fillColor: '#b8b4ee', fillIntensity: 0.48, zenith: '#5874bc', horizon: '#ffc292', exposure: 1.2, saturation: 1.1 },
      night: { shadowTint: [0.84, 0.98, 1.26], fillColor: '#8fb8f5' },
    },
  },
  grass: { area: { x0: -34, x1: 34, z0: -20, z1: 24 }, blade: [0.15, 0.27] },
  bounds: { x0: -25.6, x1: 25.6, z0: FENCE.z0 + 0.55, z1: FENCE.z1 - 0.55, bounce: { x0: 0.35, x1: 0.35, z0: 0.35, z1: 0.35 } },
  trailRect: { x0: -32, z0: -18, x1: 32, z1: 20 },
  birdArea: { x0: -24, x1: 24.5, z0: -13.2, z1: 14 },
  start: { x: -1.6, z: 0.35, yaw: Math.PI / 2 },

  prepare() {
    const layout = buildLayout();
    const maps = bakeMaps(layout);
    return { layout, parkMap: maps.park, teh: maps.teh, lamps: layout.lamps };
  },

  async build({ scene, shared, quality, tex, data, env, step }) {
    const L = data.layout;
    const disposables = [data.teh.texture];

    await step('Menyusuri jalan setapak…');
    const ground = createTehGround({ shared, detailTex: tex.detail, tehMap: data.teh, sky: env.skyUniforms });
    scene.add(ground.mesh);
    const grass = createGrass(shared, quality, { noGrass: this.ground.noGrass, area: this.grass.area, blade: this.grass.blade });
    scene.add(grass.group);

    await step('Merapikan barisan teh…');
    const hedges = createHedges(shared, { paths: L.paths, keepOut: [...L.keepOut, ...L.houses.map((h) => ({ x: h.x, z: h.z, r: 5 }))], density: quality.foliageDensity });
    scene.add(hedges.group);

    // ---- buildings ---------------------------------------------------------------------------
    await step('Menimbang pucuk teh…');
    const W = new WearParts();
    const clothes = new Builder();
    const glowList = [];
    const rng = new RNG(77);
    for (const h of L.houses) {
      const o = buildStiltHouse(W, clothes, h);
      for (const g of o.glows) glowList.push({ x: g.x, y: g.y, z: g.z, color: '#ffc87a', size: 0.9 });
      if (o.porch) glowList.push({ x: o.porch.x, y: o.porch.y, z: o.porch.z, color: '#ffe2a8', size: 1.1 });
    }
    const fac = buildFactory(W, L.factory);
    for (const g of fac.glows) glowList.push({ x: g.x, y: g.y, z: g.z, color: '#ffd08a', size: 1.3 });
    const sau = buildSaung(W, L.saung);
    for (const g of sau.glows) glowList.push({ x: g.x, y: g.y, z: g.z, color: '#ffcf86', size: 1.2 });
    buildWeighing(W, L.weighing);
    for (const p of L.posts) {
      const o = buildLampPost(W, p);
      glowList.push({ x: o.glow.x, y: o.glow.y, z: o.glow.z, color: '#ffe0a8', size: 1.6 });
    }
    for (const b of L.benches) buildBench(W, b);
    buildFences(W, rng);
    const goalPanels = buildBeachGoals(W, TFIELD);
    const wearMat = createWearMaterial(shared);
    const zincMat = createWearMaterial(shared, { side: THREE.DoubleSide, key: 'zinc' });
    // damp mountain air: moss and lichen everywhere
    wearMat.userData.wear.uMossAmt.value = 0.55;
    zincMat.userData.wear.uMossAmt.value = 0.25;
    scene.add(W.build({ wear: wearMat, zinc: zincMat }, { wear: { name: 'estate' }, zinc: { name: 'zinc-roofs' } }));
    if (!clothes.empty) {
      const m = createSwayMaterial(shared, { side: THREE.DoubleSide, flutter: 0.08, translucent: true, key: 'washing' });
      scene.add(swayMesh(clothes.build(), m, { name: 'washing' }));
    }
    const goalNet = createNetMesh(tex.net, goalPanels, '#2f4a3a', 0.85);
    scene.add(goalNet);

    // ---- pickers among the rows -------------------------------------------------------------
    const pickList = [];
    const spots = hedges.spots.filter((s) => s.row < 9 && (s.z < -21 || Math.abs(s.x) > 37) && s.z < 14 && pathDist(L.paths, s.x, s.z) > 2.5);
    const prng = new RNG(31);
    for (let i = spots.length - 1; i > 0; i--) {
      const j = prng.int(0, i);
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    const nrm = (x, z) => {
      const e = 0.25;
      const gx = rowField(x + e, z) - rowField(x - e, z);
      const gz = rowField(x, z + e) - rowField(x, z - e);
      const l = Math.hypot(gx, gz) || 1;
      return [gx / l, gz / l];
    };
    for (const s of spots) {
      if (pickList.length >= 13) break;
      if (pickList.some((p) => (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < 49)) continue;
      if (L.keepOut.some((k) => (k.x - s.x) ** 2 + (k.z - s.z) ** 2 < 9)) continue;
      const [nx, nz] = nrm(s.x, s.z);
      // stand in the gap below the row, facing up the slope into the hedge
      const x = s.x + nx * 0.86;
      const z = s.z + nz * 0.86;
      pickList.push({ x, z, y: heightAt(x, z) - 0.04, yaw: Math.atan2(-nx, -nz) + prng.range(-0.35, 0.35), table: heightAt(s.x, s.z) + 0.86, lean: prng.range(0.2, 0.42) });
    }
    const pickers = createPickers(pickList, shared);
    scene.add(pickers.mesh);

    // ---- trees and ferns ------------------------------------------------------------------------
    await step('Menanam pohon pelindung…');
    const foliageMats = createFoliageMaterials(shared, tex.leaf, { alphaToCoverage: quality.msaa > 0 });
    const P = new HighlandPlants(quality.foliageDensity);
    for (const t of L.shade) P.shade(t);
    for (const t of L.eucalyptus) P.eucalyptus(t);
    for (const t of L.cemara) P.cemara(t);
    for (const t of L.treeFerns) P.treeFern(t);
    const nF = Math.round(L.ferns.length * Math.min(1, 0.4 + quality.foliageDensity * 0.6));
    for (const t of L.ferns.slice(0, nF)) P.fern(t);
    scene.add(P.build(shared, tex, foliageMats));
    scene.add(createCanopyShadows(P.cookies));
    const far = createFarTrees(L.far, shared);
    scene.add(far.group);
    const mountains = createMountains(env, shared);
    scene.add(mountains.group);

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
    goalColliders(colliders, TFIELD, TFIELD.barR);
    const pt = (x, z, r, h = 99) => near(x, z, r) && colliders.push({ ax: x, az: z, bx: x, bz: z, r, h });
    for (const c of P.colliders) pt(c.x, c.z, c.r);
    for (const p of L.posts) pt(p.x, p.z, 0.12);

    // ---- the air ----------------------------------------------------------------------------------
    await step('Kabut turun dari lembah…');
    const height = bakeHeightTexture();
    const params = new URLSearchParams(location.search);
    const fog = createTehFog({ shared, env, quality, height, params });

    const dew = { v: DEW.day };
    return {
      colliders,
      ballMesh,
      goalNet,
      grass,
      glows,
      // ?fog=none leaves the volume out entirely (to compare)
      atmosphere: params.get('fog') === 'none' ? null : fog,
      debug: { ground, hedges, fog, pickers, layout: L },
      update(dt, ctx) {
        const s = env.state;
        const t = shared.uTime.value;
        fog.update(dt, ctx.preset, s, t);
        dew.v += ((DEW[ctx.preset] ?? 1) - dew.v) * (1 - Math.exp(-dt * 1.5));
        const night = THREE.MathUtils.smoothstep(s.night, 0.3, 0.9);
        hedges.uniforms.uDew.value = dew.v;
        hedges.uniforms.uTeaNight.value = night;
        ground.uniforms.uDew.value = dew.v;
      },
      dispose() {
        for (const d of disposables) d.dispose();
        ground.dispose();
        hedges.dispose();
        pickers.dispose();
        far.dispose();
        mountains.dispose();
        fog.dispose();
      },
    };
  },
};
