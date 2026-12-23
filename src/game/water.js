// All the loose water of a match: shallow water that flows over the pitch and
// settles into puddles, and the drops thrown up from it. The skills only say
// where water comes from and how fast it is; from there it runs by itself.
import * as THREE from 'three';
import * as shader from '../shaders/water.js';
import { CELL, WaterField } from './waterField.js';
import { WaterDrops } from './waterDrops.js';
import { WaterSheets, sheetGeometry } from './waterSheets.js';

const { clamp } = THREE.MathUtils;
const LEVEL = 0.014; // the soil under the water, just over the ground mesh
const PUFFS = 72;

// Blend the colour, keep the object tags of what is behind (post/tags.js):
// a drop in front of a shirt must not get an ink line round it.
const over = () => ({
  transparent: true, blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
});

export function createWater(shared, sky, { goal } = {}) {
  // Phones get the same water as the desktop. Only the pass that joins the
  // drops works on a smaller picture there.
  const drops = new WaterDrops(5600);
  const spray = new WaterDrops(3600);
  const sheets = new WaterSheets(640);
  const u = {
    uNoise: shared.uNoise, uNight: shared.uNight,
    uZenith: sky.uZenith, uHorizon: sky.uHorizon, uSunColor: sky.uSunColor, uSunDir: sky.uSunDir,
    uTime: { value: 0 }, uClock: { value: 0 },
    uProj: { value: new THREE.Matrix4() }, uCamera: { value: new THREE.Matrix4() }, uSize: { value: new THREE.Vector2(1, 1) },
    tScene: { value: null }, tDepth: { value: null }, tBehind: { value: null }, tSkin: { value: null }, tThick: { value: null },
    uSwell: { value: 1.75 }, uShutter: { value: 0.17 }, uCell: { value: CELL },
    uRing: { value: Array.from({ length: shader.MAX_RINGS }, () => new THREE.Vector4()) },
  };
  const defines = { MIRROR: 15 };
  const scenes = { blobs: new THREE.Scene(), thick: new THREE.Scene(), surface: new THREE.Scene() };
  for (const s of Object.values(scenes)) s.name = 'air';

  const add = (parent, object, order) => {
    object.frustumCulled = false;
    object.renderOrder = order;
    parent.add(object);
    return object;
  };
  const material = (name, vertex, extra) => new THREE.ShaderMaterial({
    name: 'Air-' + name, uniforms: u, vertexShader: shader[vertex + 'Vertex'], fragmentShader: shader[name + 'Fragment'], ...extra,
  });

  const screen = new THREE.BufferGeometry();
  screen.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
  screen.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
  const copy = add(scenes.surface, new THREE.Mesh(screen, material('copy', 'screen', {
    depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending,
  })), -10);
  // Dense water covers the tags as well, and hides what is behind it. Drawn
  // ahead of its colour, so only the nearest water is blended in.
  const mask = {
    depthWrite: true, transparent: true, blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor,
  };
  const fluidMask = add(scenes.surface, new THREE.Mesh(screen, material('fluid', 'screen', { ...mask, defines: { MIRROR: 0, MASK: 1 } })), 5);
  const fluid = add(scenes.surface, new THREE.Mesh(screen, material('fluid', 'screen', { ...over(), depthWrite: false, defines: { MIRROR: 0 } })), 5.1);

  function cloud(name, pool, parent, extra, order) {
    const g = new THREE.BufferGeometry();
    const place = new THREE.BufferAttribute(pool.place, 4).setUsage(THREE.DynamicDrawUsage);
    const drift = new THREE.BufferAttribute(pool.drift, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', place);
    g.setAttribute('place', place);
    g.setAttribute('drift', drift);
    g.setDrawRange(0, 0);
    const points = add(parent, new THREE.Points(g, material(name, name === 'thick' ? 'blob' : name, extra)), order);
    points.name = name;
    return points;
  }
  const blobs = cloud('blob', drops, scenes.blobs, { blending: THREE.NoBlending }, 0);
  const thick = add(scenes.thick, new THREE.Points(blobs.geometry, material('thick', 'blob', {
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  })), 0);
  thick.name = 'thick';
  const fine = cloud('spray', spray, scenes.surface, { ...over(), depthWrite: false }, 6);
  const puffs = { place: new Float32Array(PUFFS * 4), drift: new Float32Array(PUFFS * 4), v: new Float32Array(PUFFS * 4), at: 0 };
  const mist = cloud('mist', puffs, scenes.surface, { ...over(), depthWrite: false }, 7);

  const cells = sheetGeometry(sheets.max, 13);
  const [wallMask, walls] = [mask, { ...over(), depthWrite: false }].map((blend, i) => {
    const m = material('sheet', 'sheet', { ...blend, side: THREE.DoubleSide, forceSinglePass: true, defines: { MIRROR: 0, ...(i ? {} : { MASK: 1 }) } });
    m.uniforms = { ...u, tRows: { value: sheets.texture } };
    return add(scenes.surface, new THREE.Mesh(cells, m), 4 + i * 0.1);
  });
  walls.name = 'lembaran';

  // Two pools, so a save at one end leaves the puddles at the other alone.
  const pools = [0, 1].map(() => {
    const field = new WaterField(272, 88, 34);
    const { nx, nz } = field;
    const data = (channels, format) => {
      const t = new THREE.DataTexture(new Float32Array(nx * nz * channels), nx, nz, format, THREE.FloatType);
      t.minFilter = t.magFilter = THREE.NearestFilter;
      return t;
    };
    const surface = data(4, THREE.RGBAFormat), flow = data(2, THREE.RGFormat);
    const g = new THREE.PlaneGeometry(nx * CELL, nz * CELL, nx, nz).rotateX(-Math.PI / 2);
    g.translate((nx / 2 - field.behind) * CELL, 0, 0);
    // rows of the texture run along +Z
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const mat = material('pool', 'pool', { ...over(), defines });
    mat.uniforms = { ...u, tSurface: { value: surface }, tFlow: { value: flow }, uGrid: { value: new THREE.Vector2(nx, nz) } };
    const mesh = add(scenes.surface, new THREE.Mesh(g, mat), 1);
    mesh.name = 'genangan';
    field.anchor(0, 0);
    field.pack(surface.image.data, flow.image.data);
    surface.needsUpdate = flow.needsUpdate = true;
    return { field, surface, flow, mesh, shown: field.version, used: 0, held: false };
  });

  let ring = 0, clock = 0, use = 0;
  let level = null;
  function ripple(x, z, amount) {
    u.uRing.value[ring].set(x, z, clock, amount);
    ring = (ring + 1) % shader.MAX_RINGS;
  }

  // The sheet that covers a point, or the one that can best be spared.
  function poolAt(x, z, dirX = 1, dirZ = 0, fresh = false) {
    let s = fresh ? null : pools.find(s => s.field.wet && s.field.holds(x, z, 8));
    if (!s) {
      s = pools.filter(s => !s.held).sort((a, b) => a.field.volume - b.field.volume || a.used - b.used)[0] ?? pools[0];
      s.field.anchor(x, z, dirX, dirZ);
    }
    s.used = ++use;
    return s;
  }
  function depthAt(x, z) {
    let best = 0;
    for (const { field } of pools) if (field.wet) best = Math.max(best, field.depthAt(x, z));
    return best;
  }

  const bodies = [], capsules = new WeakMap(), last = new WeakMap(), feet = new WeakMap();
  const net = goal && {
    // metres past the mesh, below zero inside the goal, -9 anywhere else
    beyond(x, y, z) {
      const side = x < 0 ? -1 : 1;
      const deep = side * x - goal.halfLength;
      if (deep < 0) return -9;
      const slope = (goal.goalDepthBottom - (goal.netDepthTop ?? goal.goalDepthTop)) / goal.goalHeight;
      const back = deep - (goal.goalDepthBottom - slope * y);
      if (y > goal.goalHeight || Math.abs(z) > goal.goalHalfWidth + 0.35) return -9;
      return Math.max(back, Math.abs(z) - goal.goalHalfWidth);
    },
  };
  const world = {
    ball: { x: 0, y: 0, z: 0, r: 0.13 }, bodies, net, spray,
    level(x, z) {
      for (const { field } of pools) {
        if (field.wet) {
          const d = field.depthAt(x, z);
          if (d > 0) return LEVEL + d;
        }
      }
      return LEVEL;
    },
    land(x, z, volume, vx, vz, vy, size) {
      const s = level?.field.holds(x, z) ? level : pools.find(s => s.field.wet && s.field.holds(x, z));
      if (!s) return;
      s.field.drop(x, z, volume * 0.8, vx, vz, Math.min(0.5, size * -vy * 1.3));
      if (size > 0.017 && spray.random() < 0.34) {
        const up = Math.min(1.9, -vy * 0.34);
        const a = spray.random() * 6.283;
        const out = 0.35 + 0.8 * spray.random();
        spray.emit(x, LEVEL + 0.03, z, vx * 0.22 + Math.cos(a) * out, up * (0.5 + 0.8 * spray.random()), vz * 0.22 + Math.sin(a) * out,
          0.004 + 0.006 * spray.random(), 1, 0.7);
      }
    },
  };
  const fineWorld = { level: world.level, land() {}, ball: null, bodies: null, net: null, spray: null };

  function puff(x, y, z, vx, vy, vz, size, amount, life = 1) {
    const i = puffs.at;
    puffs.at = (i + 1) % PUFFS;
    puffs.place.set([x, y, z, size], i * 4);
    puffs.drift.set([0.0001, amount, spray.random(), life], i * 4);
    puffs.v.set([vx, vy, vz, size], i * 4);
  }

  // Boots and shins standing in the water, and the ball rolling through it.
  function disturb(dt, people, ball) {
    for (const p of people) {
      const pos = p.pos;
      const was = last.get(p) ?? { x: pos.x, z: pos.z };
      const vx = clamp((pos.x - was.x) / Math.max(dt, 1e-3), -7, 7), vz = clamp((pos.z - was.z) / Math.max(dt, 1e-3), -7, 7);
      last.set(p, { x: pos.x, z: pos.z, vx, vz });
      const character = p.character;
      for (const foot of character?.feet ?? []) {
        const planted = feet.get(foot);
        feet.set(foot, foot.planted);
        const depth = depthAt(foot.pos.x, foot.pos.z);
        if (depth < 0.006) continue;
        for (const { field } of pools) {
          if (field.wet) field.push(foot.pos.x, foot.pos.z, 0.2, foot.planted ? 0 : vx, foot.planted ? 0 : vz, Math.min(1, dt * 26), 0.12);
        }
        if (foot.planted && planted === false) {
          const force = Math.min(1, 0.3 + Math.hypot(vx, vz) * 0.16);
          ripple(foot.pos.x, foot.pos.z, force);
          const n = Math.round((12) * force * Math.min(1, depth * 40));
          for (let i = 0; i < n; i++) {
            const a = spray.random() * 6.283, out = (0.4 + 1.5 * spray.random()) * force;
            spray.emit(foot.pos.x + Math.cos(a) * 0.07, 0.03, foot.pos.z + Math.sin(a) * 0.07,
              vx * 0.35 + Math.cos(a) * out, (0.7 + 1.5 * spray.random()) * force, vz * 0.35 + Math.sin(a) * out,
              0.004 + 0.008 * spray.random() ** 2, 1, 0.8);
          }
        }
      }
    }
    if (!ball) return;
    if (ball.pos.y > ball.R + 0.12) {
      fell = Math.max(fell, ball.pos.y - ball.R);
      return;
    }
    const speed = Math.hypot(ball.vel.x, ball.vel.z);
    const depth = depthAt(ball.pos.x, ball.pos.z);
    if (fell && ball.pos.y < ball.R + 0.05) {
      if (depth > 0.006) plop(ball.pos, Math.min(1, 0.3 + fell * 0.9) * Math.min(1, depth * 45));
      fell = 0;
    }
    if (depth < 0.005 || speed < 0.15) return;
    for (const { field } of pools) {
      if (field.wet) field.push(ball.pos.x, ball.pos.z, 0.26, ball.vel.x * 0.5, ball.vel.z * 0.5, Math.min(1, dt * 20), 0.3 + 0.08 * speed);
    }
    rolled += speed * dt;
    if (rolled < 0.24) return;
    rolled = 0;
    ripple(ball.pos.x, ball.pos.z, Math.min(0.9, 0.25 + speed * 0.09));
    for (let i = 0; i < Math.min(7, speed); i++) {
      const side = spray.random() < 0.5 ? -1 : 1, s = 0.2 + 0.18 * spray.random();
      spray.emit(ball.pos.x, 0.04, ball.pos.z, ball.vel.x * s - side * ball.vel.z * s, 0.3 + 0.16 * speed * spray.random(),
        ball.vel.z * s + side * ball.vel.x * s, 0.004 + 0.006 * spray.random(), 1, 0.7);
    }
  }
  let rolled = 0, trickle = 0;
  let fell = 0; // how high the ball was since it last touched the ground

  // It lands in a puddle: a low crown, and rings running outwards.
  function plop({ x, z }, force) {
    crown(x, 0.03, z, 0.13, 1.5 * force, 2.3 * force, 0, 0, 0.55);
    for (const { field } of pools) if (field.wet) field.push(x, z, 0.5, 0, 0, 0.8, 1.6 * force);
    ripple(x, z, 0.9 * force);
    for (let i = 0; i < 90 * force; i++) {
      const a = spray.random() * 6.283, c = Math.cos(a), s = Math.sin(a), q = 0.5 + 0.7 * spray.random();
      (i % 2 ? spray : drops).emit(x + c * 0.13, 0.04, z + s * 0.13, c * 1.3 * q * force, 2.2 * q * force, s * 1.3 * q * force, 0.005 + 0.006 * spray.random(), 0.7, 0.8);
    }
  }

  // dt: seconds of the water's own clock.
  function update(dt, { people = [], ball = null, soak = 0.012 } = {}) {
    clock += dt;
    u.uClock.value = clock;
    if (!water.active) return;
    u.uTime.value += dt;
    disturb(dt, people, ball);
    bodies.length = 0;
    if (drops.count) {
      if (ball) Object.assign(world.ball, { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z, r: ball.R });
      for (const p of people) {
        if (!p.character?.getCapsules || !near(p.pos)) continue;
        const list = capsules.get(p) ?? [];
        capsules.set(p, list);
        p.character.getCapsules(list);
        const v = last.get(p);
        bodies.push({ x: p.pos.x, z: p.pos.z, reach: 1.5, top: 2.5, count: list.length, capsules: list, vx: (v?.vx ?? 0) * 0.5, vz: (v?.vz ?? 0) * 0.5 });
      }
      drops.step(dt, world);
    }
    if (spray.count) spray.step(dt, fineWorld);
    for (const s of pools) {
      const { field } = s;
      if (!field.wet) continue;
      field.soak = s.held ? 0 : soak;
      // Whoever stands in the current holds it up.
      for (const b of bodies) if (field.holds(b.x, b.z)) field.push(b.x, b.z, 0.3, 0, 0, Math.min(1, dt * 30), 0.25);
      field.step(dt);
    }
    // Water keeps dripping from the net and the blades into the pools.
    trickle -= dt;
    if (trickle < 0) {
      trickle = 0.09 + 0.2 * spray.random();
      const s = pools[spray.random() < 0.5 ? 0 : 1], { field } = s, [a, b, c, d] = field.box;
      if (field.wet && !s.held && field.volume > 0.01) {
        const i = Math.round(a + (b - a) * spray.random()), j = Math.round(c + (d - c) * spray.random());
        if (field.h[j * field.nx + i] > 0.012) {
          const lx = (i + 0.5 - field.behind) * CELL, lz = (j + 0.5 - field.nz / 2) * CELL;
          ripple(field.x + field.dx * lx - field.dz * lz, field.z + field.dz * lx + field.dx * lz, 0.25 + 0.35 * spray.random());
        }
      }
    }
    let misty = false;
    for (let i = 0; i < PUFFS; i++) {
      const k = i * 4, { place, drift, v } = puffs;
      if (drift[k] <= 0 || drift[k] >= 1) continue;
      drift[k] += dt / drift[k + 3];
      if (drift[k] >= 1) {
        drift[k + 1] = 0;
        continue;
      }
      misty = true;
      const drag = Math.exp(-dt * 2.6);
      for (let c = 0; c < 3; c++) {
        v[k + c] *= drag;
        place[k + c] += v[k + c] * dt;
      }
      place[k + 1] = Math.max(place[k + 1] - dt * 0.12, 0.12);
      place[k + 3] = v[k + 3] * (1 + 1.5 * Math.sqrt(drift[k]));
    }
    mist.geometry.setDrawRange(0, misty ? PUFFS : 0);
    for (const points of [blobs, fine, mist]) {
      const count = points === blobs ? drops.count : points === fine ? spray.count : misty ? PUFFS : 0;
      points.geometry.setDrawRange(0, count);
      if (!count) continue;
      for (const name of ['place', 'drift']) {
        const a = points.geometry.attributes[name];
        a.clearUpdateRanges();
        a.addUpdateRange(0, count * 4);
        a.needsUpdate = true;
      }
    }
  }
  const centre = { x: 0, z: 0, r: 3.2 };
  function near(p) {
    return Math.hypot(p.x - centre.x, p.z - centre.z) < centre.r;
  }

  // What the pass is about to draw. first: everything, to build the shaders.
  function show(joined, first) {
    fluid.visible = fluidMask.visible = joined;
    for (const o of water.shapes) if (first) o.visible = true;
    fine.visible = first || spray.count > 0;
    walls.visible = wallMask.visible = first || u.uTime.value < sheets.until;
    mist.visible = first || mist.geometry.drawRange.count > 0;
    for (const s of pools) {
      s.mesh.visible = first || s.field.wet;
      if (s.field.version === s.shown || !s.mesh.visible) continue;
      s.shown = s.field.version;
      s.field.pack(s.surface.image.data, s.flow.image.data);
      s.surface.needsUpdate = s.flow.needsUpdate = true;
      const { x, z, dx, dz } = s.field;
      s.mesh.position.set(x, 0, z);
      s.mesh.rotation.y = -Math.atan2(dz, dx);
    }
  }

  // A ring of water thrown out and up round a point, as one torn sheet.
  // lean: metres per second it is carried along, wide and high in m/s.
  function crown(x, y, z, radius, wide, high, leanX = 0, leanZ = 0, life = 0.9, later = 0) {
    const strip = sheets.begin(), n = 40;
    const round = 6.283 * Math.max(radius, 0.45);
    const turn = spray.random() * 6.283, from = spray.random() * 9;
    for (let i = 0; i <= n; i++) {
      const a = turn + i / n * 6.2832, c = Math.cos(a), s = Math.sin(a);
      // back to where it began, so the ring closes
      const along = from + Math.abs(i / n - 0.5) * round;
      sheets.add(strip, along, u.uTime.value + later, life, x + c * radius, y, z + s * radius,
        c * wide, 0, s * wide, 0, high, 0, leanX, 0, leanZ);
    }
  }

  // A splash at a point: a pool thrown out by its own weight, with a crown.
  function spawnAt(x, z, dirX = 1, dirZ = 0, size = 2.6) {
    const s = poolAt(x, z, dirX, dirZ);
    s.field.pour(x, z, 0.75 + size * 0.12, 0.035 * size, dirX * 0.5, dirZ * 0.5, 0.8);
    s.field.push(x, z, 1.1, dirX * 0.4, dirZ * 0.4, 0.9, 1.1);
    centre.x = x;
    centre.z = z;
    crown(x, 0.03, z, 0.3, 2.1, 2.9, dirX * 0.7, dirZ * 0.7);
    const n = 170;
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.283 * 3, r = 0.2 + 0.35 * drops.random();
      const finger = 0.65 + 0.7 * drops.random();
      drops.emit(x + Math.cos(a) * r, 0.06, z + Math.sin(a) * r, Math.cos(a) * 1.5 * finger + dirX * 0.7, 2.3 * finger, Math.sin(a) * 1.5 * finger + dirZ * 0.7,
        0.01 + 0.014 * drops.random(), 0.35, 1);
    }
    for (let i = 0; i < 4; i++) puff(x + dirX * 0.3 * i, 0.3, z, dirX * 0.4, 0.5, (drops.random() - 0.5) * 1.4, 0.7, 0.13, 1.1);
  }

  const water = {
    uniforms: u, scenes, drops, spray, sheets, pools, copy, centre, defines,
    show, update, poolAt, crown, depthAt, ripple, puff, spawnAt, over, material, add,
    get active() {
      return drops.count > 0 || u.uTime.value < sheets.until || spray.count > 0 || water.busy || pools.some(s => s.field.wet) || mist.geometry.drawRange.count > 0;
    },
    busy: false, // a skill is showing shapes of its own in the surface scene
    shapes: [],
    rate: 1, // of the water's clock against the match
    // Deposits go here first while a skill is running.
    set level(s) { level = s; },
    clear() {
      drops.clear();
      sheets.clear();
      spray.clear();
      puffs.drift.fill(0);
      mist.geometry.setDrawRange(0, 0);
      for (const s of pools) {
        s.held = false;
        if (s.field.wet) s.field.anchor(s.field.x, s.field.z, s.field.dx, s.field.dz);
      }
    },
    dispose() {
      for (const s of pools) {
        s.surface.dispose();
        s.flow.dispose();
        s.mesh.geometry.dispose();
        s.mesh.material.dispose();
      }
      for (const o of [copy, fluid, fluidMask, walls, wallMask, blobs, thick, fine, mist]) {
        o.geometry.dispose();
        o.material.dispose();
      }
    },
  };
  shared.water = water;
  return water;
}
