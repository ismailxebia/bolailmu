import test from 'node:test';
import assert from 'node:assert/strict';
import { WaterField, CELL } from '../src/game/waterField.js';
import { WaterDrops } from '../src/game/waterDrops.js';
import { WaterSheets } from '../src/game/waterSheets.js';
import { createWater } from '../src/game/water.js';
import { finGeometry, finPoint, FIN_HEIGHT, FIN_LENGTH } from '../src/game/sharkGeometry.js';
import { parkMap } from '../src/maps/park.js';

const sum = (a) => a.reduce((x, y) => x + y, 0);
const litres = (field) => sum(field.h) * CELL * CELL * 1000;
const deepest = (water, x, z) => {
  let most = 0;
  for (let a = -1.5; a <= 1.5; a += 0.1) for (let b = -1.5; b <= 1.5; b += 0.1) most = Math.max(most, water.depthAt(x + a, z + b));
  return most;
};
const makeWater = () => createWater({}, {}, { goal: parkMap.field });

test('poured water spreads without gaining or losing any, at any frame rate', () => {
  for (const fps of [20, 60, 120]) {
    const field = new WaterField(160, 88, 40);
    field.anchor(3, -2, 0.8, 0.6);
    field.pour(3, -2, 0.8, 0.12, 3, 1);
    field.push(3, -2, 1.2, 0, 0, 0.9, 2.5);
    assert.ok(Math.abs(litres(field) - 120) < 0.01);
    const spread = () => field.h.filter((d) => d > 0.001).length;
    const before = spread();
    for (let i = 0; i < 1.5 * fps; i++) {
      field.step(1 / fps);
      assert.ok(field.h.every((d) => d >= 0 && d < 1));
      assert.ok(field.u.every(Number.isFinite) && field.w.every(Number.isFinite));
    }
    assert.ok(Math.abs(litres(field) - 120) < 0.12, `${litres(field)} l at ${fps} fps`);
    assert.ok(spread() > before * 1.8);
    assert.ok(Math.abs(field.volume * 1000 - litres(field)) < 0.05);
  }
});

test('a flooded pitch drains into its hollows, dries out and stops costing anything', () => {
  const field = new WaterField(120, 88, 40);
  field.anchor(0, 0);
  field.pour(0, 0, 1.6, 0.22);
  field.soak = 0.012;
  const wet = () => Array.from(field.h, (d, k) => [d, field.g[k]]).filter(([d]) => d > 0.003);
  const mean = (cells) => sum(cells.map(([, g]) => g)) / cells.length;
  for (let i = 0; i < 60; i++) field.step(1 / 60);
  const flood = wet();
  for (let i = 0; i < 60 * 4; i++) field.step(1 / 60);
  const puddles = wet();
  assert.ok(puddles.length > 20 && puddles.length < flood.length * 0.85);
  assert.ok(mean(puddles) < mean(flood) - 0.002, 'what is left lies lower');
  let seconds = 5;
  for (; field.wet && seconds < 40; seconds += 1 / 30) field.step(1 / 30);
  assert.ok(seconds > 9 && seconds < 30, `dry after ${seconds} s`);
  const { version } = field;
  field.step(1 / 60);
  assert.equal(field.version, version);
});

test('drops fall in arcs, run off a body and land with all of their water', () => {
  const drops = new WaterDrops(400);
  const spray = new WaterDrops(400);
  const body = { ax: 1, ay: 0, az: 0, bx: 1, by: 1.8, bz: 0, r: 0.2 };
  let landed = 0, thrown = 0;
  for (let i = 0; i < 200; i++) {
    const r = 0.01 + 0.01 * drops.random();
    thrown += 4 / 3 * Math.PI * r ** 3;
    drops.emit(0, 1, 0.1 * (drops.random() - 0.5), 5, 1, 0, r, 0, 9);
  }
  const world = {
    level: () => 0, land: (x, z, volume) => { landed += volume; }, spray: null, ball: null, net: null,
    bodies: [{ x: 1, z: 0, reach: 1.5, top: 2.5, count: 1, capsules: [body], vx: 0, vz: 0 }],
  };
  for (let i = 0; i < 120; i++) {
    drops.step(1 / 60, world);
    for (let k = 0; k < drops.count; k++) {
      const [x, y, z] = drops.place.subarray(k * 4, k * 4 + 3);
      if (y > 0 && y < 1.8) assert.ok(Math.hypot(x - 1, z) > body.r - 0.01, 'inside the leg');
    }
  }
  assert.equal(drops.count, 0);
  assert.ok(Math.abs(landed - thrown) < thrown * 1e-6);
  assert.equal(spray.count, 0);
});

test('the net holds most of the water that flies into it and never the water beside it', () => {
  const water = makeWater();
  const { halfLength, goalDepthBottom } = parkMap.field;
  const { drops } = water;
  for (let i = 0; i < 300; i++) {
    drops.emit(halfLength + 0.3, 0.9, (i / 300 - 0.5) * 2, 14, 1, 0, 0.016, 0, 3);
    drops.emit(halfLength + 0.3, 0.9, parkMap.field.goalHalfWidth + 2, 14, 1, 0, 0.016, 0, 3);
  }
  for (let i = 0; i < 26; i++) water.update(1 / 60, { people: [], ball: null });
  let inside = 0, through = 0, beside = 0;
  for (let i = 0; i < drops.count; i++) {
    const x = drops.place[i * 4], z = drops.place[i * 4 + 2];
    if (z > parkMap.field.goalHalfWidth + 1) beside += x > halfLength + goalDepthBottom + 0.5;
    else if (x > halfLength + goalDepthBottom + 0.1) through++;
    else inside++;
  }
  assert.ok(inside > through * 1.8 && through > 0, `${inside} held, ${through} through`);
  assert.ok(beside > 200);
  water.dispose();
});

test('sheets laid side by side stay joined to their own neighbours after the buffer wraps', () => {
  const sheets = new WaterSheets(64);
  const strips = [sheets.begin(), sheets.begin(), sheets.begin()];
  const row = (r, i, c) => sheets.data[(r * 64 + i) * 4 + c];
  for (let n = 0; n < 50; n++) {
    for (const strip of strips) sheets.add(strip, n * 0.13, n / 60, 0.9, n, 0, strip, 0, 0, 1, 0, 3, 0, 0, 0, 0);
  }
  let joined = 0;
  for (let i = 0; i < 64; i++) {
    const next = row(4, i, 0);
    if (next < 0) continue;
    if (row(3, next, 3) <= row(3, i, 3)) continue; // overwritten since
    assert.equal(row(2, next, 3), row(2, i, 3), 'same sheet');
    assert.ok(Math.abs(row(3, next, 3) - row(3, i, 3) - 0.13) < 1e-5, 'next cross section');
    joined++;
  }
  assert.ok(joined > 50);
  assert.ok(sheets.until > 0);
  sheets.clear();
  assert.equal(sheets.until, -1);
});

test('the fin is a closed dorsal that tapers to its tip and has nothing below the water', () => {
  const g = finGeometry();
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  assert.ok(max.y > FIN_HEIGHT * 0.95 && max.y < FIN_HEIGHT * 1.05);
  assert.ok(min.y > -0.5, 'no body under it');
  assert.ok(max.x - min.x < FIN_LENGTH * 1.35 && max.x < 0.2, 'behind the ball');
  assert.ok(max.z - min.z < 0.5, 'a blade, not a cone');
  const p = { set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } };
  let last = Infinity;
  for (const t of [0.1, 0.4, 0.7, 0.95]) {
    const chord = finPoint(t, 0, 1, p).x - finPoint(t, 1, 1, p).x;
    assert.ok(chord > 0 && chord < last);
    last = chord;
  }
  for (const v of g.attributes.position.array) assert.ok(Number.isFinite(v));
});

test('a splash leaves a puddle that boots and the ball disturb, then the pass can rest', () => {
  const water = makeWater();
  assert.equal(water.active, false);
  water.update(1 / 60, {});
  assert.equal(water.active, false);
  water.spawnAt(5, 1, 1, 0, 2.6);
  assert.equal(water.active, true);
  for (let i = 0; i < 60; i++) water.update(1 / 60, {});
  assert.ok(deepest(water, 5, 1) > 0.015);
  // The same second twice, with and without a ball rolling through it.
  const rolls = [false, true].map((rolling) => {
    const twin = makeWater();
    twin.spawnAt(5, 1, 1, 0, 2.6);
    for (let i = 0; i < 60; i++) twin.update(1 / 60, {});
    const ball = { pos: { x: 4, y: 0.11, z: 1 }, vel: { x: 6, z: 0 }, R: 0.11 };
    for (let i = 0; i < 16; i++) {
      ball.pos.x += ball.vel.x / 60;
      twin.update(1 / 60, { ball: rolling ? ball : null });
    }
    const rings = twin.uniforms.uRing.value.filter((r) => Math.abs(r.y - 1) < 1e-6).length; // on the ball's line
    twin.dispose();
    return { rings, spray: twin.spray.count };
  });
  assert.ok(rolls[1].rings > rolls[0].rings && rolls[1].spray > rolls[0].spray);
  let seconds = 0;
  for (; water.active && seconds < 40; seconds += 1 / 30) water.update(1 / 30, {});
  assert.ok(seconds > 4 && seconds < 32, `wet for ${seconds} s`);
  water.spawnAt(5, 1);
  water.clear();
  assert.equal(water.active, false);
  water.dispose();
});

test('two splashes at either end keep their own water', () => {
  const water = makeWater();
  water.spawnAt(-24, 0, -1, 0);
  water.spawnAt(24, 0, 1, 0);
  for (let i = 0; i < 40; i++) water.update(1 / 60, {});
  assert.ok(deepest(water, -24, 0) > 0.015 && deepest(water, 24, 0) > 0.015);
  assert.equal(deepest(water, 0, 0), 0);
  water.dispose();
});
