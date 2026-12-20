import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import { puddleVertex, puddleFragment, MAX_RINGS } from '../shaders/puddle.js';

// Puddles on the grass where the water shark broke. They form as the splash
// sheet drains (the shark's surface fades from 0.43 s), rest until the
// ultimate ends, then soak away within about three seconds.
const SLOTS = 12;
const MARGIN = 1.75; // quad half-size in rim units: room for the noisy rim
const Y = 0.028; // just over fully pressed blades (tips ~0.02 m)
const FORM = 0.4; // s after the splash
const SETTLE = 0.5;
const END = 1.02; // SharkShot's outro length
const REST = 0.5;
const DRY = [2.3, 3.1]; // after the ultimate ends: small puddles first

export function createPuddles(scene, shared, sky, quality, bounds) {
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shape = new THREE.InstancedBufferAttribute(new Float32Array(SLOTS * 4), 4);
  const time = new THREE.InstancedBufferAttribute(new Float32Array(SLOTS * 4).fill(-1), 4);
  geometry.setAttribute('aShape', shape);
  geometry.setAttribute('aTime', time);
  const rings = Array.from({ length: MAX_RINGS }, () => new THREE.Vector4());
  const material = new THREE.ShaderMaterial({
    name: 'Genangan',
    vertexShader: puddleVertex,
    fragmentShader: puddleFragment,
    uniforms: {
      uNoise: shared.uNoise,
      uNight: shared.uNight,
      uZenith: sky.uZenith,
      uHorizon: sky.uHorizon,
      uSunColor: sky.uSunColor,
      uSunDir: sky.uSunDir,
      uClock: { value: 0 },
      uRing: { value: rings },
    },
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, SLOTS);
  mesh.name = 'genangan';
  mesh.layers.set(2); // omitted from the kampung reflection
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  // Visible on the first frame so the shader compiles with the scene, not
  // in the middle of an ultimate.
  scene.add(mesh);

  // CPU copy of each slot for the water test, stamps and the next spawn.
  const slots = Array.from({ length: SLOTS }, () => ({
    x: 0, z: 0, rx: 1, rz: 1, cos: 1, sin: 0, seep: 0, t: [-1, -1, -1, -1],
  }));
  const drops = []; // scheduled drips: { at, x, z, amp }
  const feet = new WeakMap();
  const count = quality.tier === 'low' ? 6 : 8;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  let clock = 0;
  let until = -1; // last puddle gone
  let ring = 0;
  let stampAt = 0;
  let ballDrip = 0;
  let seed = 1;

  function ripple(x, z, amp, at = clock) {
    rings[ring].set(x, z, at, amp);
    ring = (ring + 1) % MAX_RINGS;
  }

  // Water level against the nominal rim (no fBm), for touches and stamps.
  function levelOf(p) {
    const [form, settle, dry, gone] = p.t;
    if (clock < form || clock > gone) return Infinity;
    const f = THREE.MathUtils.smoothstep(clock, form, settle);
    const d = THREE.MathUtils.clamp((clock - dry) / (gone - dry), 0, 1);
    return THREE.MathUtils.lerp(-0.22, 0, f) + p.seep * THREE.MathUtils.smoothstep(clock, settle, dry) + 1.08 * d ** 1.25;
  }
  function depthAt(x, z) {
    let best = -Infinity;
    for (const p of slots) {
      const dx = x - p.x;
      const dz = z - p.z;
      const u = (dx * p.cos - dz * p.sin) / p.rx;
      const w = (dx * p.sin + dz * p.cos) / p.rz;
      best = Math.max(best, 1 - Math.hypot(u, w) - levelOf(p));
    }
    return best;
  }

  function place(i, p) {
    const k = i * 4;
    shape.array.set([p.sx, p.sz, MARGIN, p.seep], k);
    time.array.set(p.t, k);
    const r = Math.max(p.rx, p.rz);
    q.setFromAxisAngle(up, p.yaw);
    // the quad stays square in rim units: scale each axis by its radius
    m.compose(v.set(p.x, Y, p.z), q, sc.set(p.rx * 2 * MARGIN, 1, p.rz * 2 * MARGIN));
    mesh.setMatrixAt(i, m);
    Object.assign(slots[i], { x: p.x, z: p.z, rx: p.rx, rz: p.rz, r, cos: Math.cos(p.yaw), sin: Math.sin(p.yaw), seep: p.seep, t: p.t });
  }

  // shot.position is the splash, shot.dir the line the shark swam along.
  function spawn(shot) {
    const rand = mulberry32(0x5eed + 977 * seed++);
    const range = (a, b) => a + (b - a) * rand();
    const { x: cx, z: cz } = shot.position;
    const dx = shot.dir.x;
    const dz = shot.dir.z;
    const wake = Math.max(1.4, Math.min(6.4, shot.travel - 0.85));
    const want = [];
    // The crown falls back a little behind the impact: one large pool there.
    want.push({ along: -range(0.25, 0.6), side: range(-0.3, 0.3), r: range(1.1, 1.4) });
    // The sheet ran out radially, up to ~2.5 m.
    const ringCount = count - 3;
    const turn = rand() * Math.PI * 2;
    for (let j = 0; j < ringCount; j++) {
      const a = turn + (j + range(-0.3, 0.3)) * (Math.PI * 2 / ringCount);
      const d = range(1.7, 2.6);
      want.push({ along: Math.cos(a) * d, side: Math.sin(a) * d, r: range(0.45, 0.8) });
    }
    // Along the wake the shark left behind.
    for (let j = 0; j < 2; j++) {
      want.push({ along: -range(2.6, Math.max(2.8, wake)) * (j ? 1 : 0.8), side: range(-0.7, 0.7), r: range(0.35, 0.6) });
    }
    // Oldest slots first, so a second ultimate replaces the first one's puddles.
    const order = slots.map((p, i) => i).sort((a, b) => slots[a].t[3] - slots[b].t[3]);
    const placed = [];
    const sorted = want.slice().sort((a, b) => a.r - b.r);
    for (const p of want) {
      for (let tries = 0; tries < 8; tries++) {
        let x = cx + dx * p.along - dz * p.side;
        let z = cz + dz * p.along + dx * p.side;
        x = THREE.MathUtils.clamp(x, bounds.x0 + p.r, bounds.x1 - p.r);
        z = THREE.MathUtils.clamp(z, bounds.z0 + p.r, bounds.z1 - p.r);
        // Overlapping quads would blend twice: keep the rims apart.
        if (placed.some((o) => Math.hypot(o.x - x, o.z - z) < (o.r + p.r) * 1.3)) {
          p.r *= 0.88;
          p.side += range(-0.5, 0.5);
          p.along += range(-0.4, 0.4);
          continue;
        }
        const rank = sorted.indexOf(p) / Math.max(1, sorted.length - 1);
        const form = clock + FORM + range(0, 0.12);
        const dry = clock + END + REST + range(0, 0.3);
        const ratio = range(0.62, 1);
        placed.push({
          x, z, r: p.r,
          rx: p.r, rz: p.r * ratio, yaw: rand() * Math.PI,
          sx: rand() * 7, sz: rand() * 7, seep: range(0.03, 0.09),
          t: [form, form + SETTLE, dry, clock + END + THREE.MathUtils.lerp(DRY[0], DRY[1], rank) + range(-0.1, 0.1)],
        });
        break;
      }
    }
    placed.forEach((p, j) => place(order[j], p));
    mesh.instanceMatrix.needsUpdate = true;
    shape.needsUpdate = time.needsUpdate = true;
    until = Math.max(until, ...placed.map((p) => p.t[3]));
    // Water from the crown rains back into the pools.
    drops.length = 0;
    for (let j = 0; j < 9; j++) {
      const p = placed[Math.floor(rand() * placed.length)];
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * 0.75 * p.r;
      drops.push({ at: clock + range(0.55, 1.6), x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d, amp: range(0.5, 1) });
    }
  }

  function update(dt, player, ball) {
    clock += dt;
    material.uniforms.uClock.value = clock;
    mesh.visible = clock < until + 0.05 || until < 0;
    if (until < 0) {
      until = 0; // the first frame compiled the shader; idle from now on
      return;
    }
    if (!mesh.visible) return;
    for (let j = drops.length - 1; j >= 0; j--) {
      if (drops[j].at > clock) continue;
      const d = drops[j];
      ripple(d.x, d.z, d.amp, d.at);
      drops.splice(j, 1);
    }
    // A boot landing in the water, and the ball rolling through it.
    for (const ft of player.character.feet) {
      const was = feet.get(ft);
      feet.set(ft, ft.planted);
      if (ft.planted && was === false && depthAt(ft.pos.x, ft.pos.z) > 0.1) ripple(ft.pos.x, ft.pos.z, 1);
    }
    ballDrip -= dt;
    if (ball.onGround && ball.speed > 0.5 && ballDrip <= 0 && depthAt(ball.pos.x, ball.pos.z) > 0.05) {
      ripple(ball.pos.x, ball.pos.z, Math.min(1, 0.35 + ball.speed * 0.1));
      ballDrip = 0.14;
    }
  }

  // Keep the blades pressed under the water until it soaks away. Two
  // puddles per frame: the trail field has eight stamps in all.
  function stamps(out) {
    if (!mesh.visible) return out;
    let added = 0;
    for (let n = 0; n < SLOTS && added < 2; n++) {
      const p = slots[stampAt];
      stampAt = (stampAt + 1) % SLOTS;
      const level = levelOf(p);
      if (level > 0.98) continue;
      // Pressed while any water is left; the blades rise as it soaks away.
      const left = 1 - THREE.MathUtils.smoothstep(level, 0.6, 1);
      out.push({ x: p.x, z: p.z, radius: p.r * 1.8 * Math.max(0.4, 1 - level * 0.6), strength: 0.92 * left, outward: 1 });
      added++;
    }
    return out;
  }

  // Spawn wet puddles around an arbitrary world point (used by Water Shield).
  function spawnAt(x, z, dirX = 1, dirZ = 0, travel = 2.6) {
    spawn({ position: { x, z }, dir: { x: dirX, z: dirZ }, travel });
  }

  return {
    mesh,
    spawn,
    spawnAt,
    update,
    stamps,
    depthAt,
    get active() {
      return mesh.visible && until > 0;
    },
  };
}
