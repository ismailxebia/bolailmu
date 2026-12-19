import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PARK } from '../config.js';
import { RNG } from '../core/random.js';
import { box, merge, worldBox, colorize } from './geom.js';

// The street behind the park: sidewalks, road with markings, parked and
// passing cars, and a row of town houses.
export function createStreet(tex, shared) {
  const group = new THREE.Group();
  group.name = 'street';
  const rng = new RNG(303);
  const S1 = PARK.farSidewalk;
  const R = PARK.road;
  const S2 = PARK.farSidewalk2;
  const curbW = 0.2;
  const walkTop = 0.15;

  // ---- sidewalks + curbs -----------------------------------------------------
  const walks = merge([
    worldBox(S1.x0, S1.x1, -0.1, walkTop, R.z1 + curbW, S1.z1, 3),
    worldBox(S2.x0, S2.x1, -0.1, walkTop, S2.z0, R.z0 - curbW, 3),
  ]);
  const walkMesh = new THREE.Mesh(walks, new THREE.MeshLambertMaterial({ map: tex.sidewalk }));
  walkMesh.receiveShadow = true;
  group.add(walkMesh);
  const curbs = merge([
    box(S1.x1 - S1.x0, walkTop + 0.11, curbW, 0, (walkTop + 0.11) / 2 - 0.1, R.z1 + curbW / 2, '#bdb7ab'),
    box(S2.x1 - S2.x0, walkTop + 0.11, curbW, 0, (walkTop + 0.11) / 2 - 0.1, R.z0 - curbW / 2, '#bdb7ab'),
  ]);
  const curbMesh = new THREE.Mesh(curbs, new THREE.MeshLambertMaterial({ vertexColors: true }));
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  // ---- road ----------------------------------------------------------------
  const road = new THREE.Mesh(
    worldBox(R.x0, R.x1, -0.1, 0.02, R.z0, R.z1, 6),
    new THREE.MeshLambertMaterial({ map: tex.asphalt, color: '#a7a7a5' })
  );
  road.receiveShadow = true;
  group.add(road);

  const laneSplit = -33.5;
  const parkingEdge = -31;
  const markGeos = [];
  const mark = (x0, x1, z0, z1) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, 0.021, (z0 + z1) / 2);
    markGeos.push(g);
  };
  for (let x = R.x0; x < R.x1; x += 6) mark(x, x + 3, laneSplit - 0.06, laneSplit + 0.06);
  for (let x = R.x0; x < R.x1; x += 1.6) mark(x, x + 1.0, parkingEdge - 0.05, parkingEdge + 0.05);
  // zebra crossing in front of the park entrance
  for (let z = R.z0 + 0.4; z < R.z1 - 0.4; z += 1.0) mark(-9.8, -6.2, z, z + 0.5);
  const marks = new THREE.Mesh(
    merge(markGeos),
    new THREE.MeshLambertMaterial({
      color: '#ece8da',
      transparent: true,
      opacity: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  marks.receiveShadow = true;
  group.add(marks);

  // ---- cars -------------------------------------------------------------------
  const carColors = ['#e2612f', '#f0e2c0', '#3f8f8a', '#f2c14e', '#c84b3c', '#7fb3c9', '#9bbf74', '#f3efe6'];
  const cars = createCarShared(shared);
  const parked = [];
  for (const x of [-46, -27, -13.5, 12, 26.5, 41, 58, -62]) {
    const car = makeCar(rng.pick(carColors), cars, cars.material);
    car.position.set(x + rng.range(-1, 1), 0.02, -30.05);
    car.rotation.y = rng.chance(0.15) ? Math.PI : 0;
    group.add(car);
    parked.push(car);
  }
  const moving = [];
  const lanes = [
    { z: -32.25, dir: 1 },
    { z: -34.75, dir: -1 },
  ];
  for (let i = 0; i < 4; i++) {
    const lane = lanes[i % 2];
    const car = makeCar(carColors[(i * 3 + 1) % carColors.length], cars, cars.lit);
    car.position.set(rng.range(-120, 120), 0.02, lane.z);
    car.rotation.y = lane.dir > 0 ? 0 : Math.PI;
    car.userData.speed = rng.range(6.5, 9.5) * lane.dir;
    group.add(car);
    moving.push(car);
  }

  // ---- buildings -----------------------------------------------------------------
  group.add(createBuildings(tex, rng, shared));

  function update(dt) {
    for (const car of moving) {
      car.position.x += car.userData.speed * dt;
      if (car.position.x > 150) car.position.x = -150;
      if (car.position.x < -150) car.position.x = 150;
    }
  }

  return { group, update, moving };
}

// Each car is one merged, vertex-coloured mesh (1 draw call). Geometry is
// cached per body colour. Wheels are plain cylinders, so they don't need to spin.
// Moving cars switch their head and tail lights on at night (a per-vertex
// "glow" tag: 1 = headlight, 2 = tail light).
function createCarShared(shared) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 });
  const lit = material.clone();
  lit.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = shared.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  float nightOn = smoothstep(0.3, 0.9, uNight);
  totalEmissiveRadiance += vec3(1.0, 0.9, 0.7) * 5.0 * step(0.5, vGlow) * step(vGlow, 1.5) * nightOn;
  totalEmissiveRadiance += vec3(1.0, 0.1, 0.06) * 3.0 * step(1.5, vGlow) * nightOn;`
      );
  };
  lit.customProgramCacheKey = () => 'park-car-lights-v1';
  return { material, lit, geos: new Map() };
}

function carGeometry(color) {
  const parts = [];
  const add = (geo, c, x, y, z, glow = 0) => {
    geo.translate(x, y, z);
    const g = colorize(geo, c);
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(glow), 1));
    parts.push(g);
  };
  add(new RoundedBoxGeometry(3.7, 0.72, 1.7, 3, 0.22), color, 0, 0.62, 0);
  add(new RoundedBoxGeometry(2.05, 0.66, 1.52, 3, 0.2), '#3b4f5c', -0.28, 1.2, 0);
  add(new RoundedBoxGeometry(2.1, 0.1, 1.56, 2, 0.05), color, -0.28, 1.53, 0);
  add(new RoundedBoxGeometry(0.16, 0.16, 1.66, 2, 0.06), '#c9cccc', 1.86, 0.38, 0);
  add(new RoundedBoxGeometry(0.16, 0.16, 1.66, 2, 0.06), '#c9cccc', -1.86, 0.38, 0);
  for (const z of [-0.56, 0.56]) {
    add(new THREE.SphereGeometry(0.11, 10, 8), '#fff6da', 1.8, 0.72, z, 1);
    add(new THREE.BoxGeometry(0.05, 0.12, 0.26), '#d8372b', -1.86, 0.74, z, 2);
  }
  for (const x of [-1.2, 1.2]) {
    for (const z of [-0.78, 0.78]) {
      add(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 16).rotateX(Math.PI / 2), '#232323', x, 0.32, z);
      add(new THREE.CylinderGeometry(0.15, 0.15, 0.26, 10).rotateX(Math.PI / 2), '#c9cccc', x, 0.32, z);
    }
  }
  return merge(parts);
}

function makeCar(color, s, material) {
  let geo = s.geos.get(color);
  if (!geo) {
    geo = carGeometry(color);
    s.geos.set(color, geo);
  }
  const car = new THREE.Mesh(geo, material);
  car.castShadow = true;
  car.receiveShadow = true;
  return car;
}

function createBuildings(tex, rng, shared) {
  const walls = ['#efe2c4', '#e8c07a', '#eab79b', '#c6d5d3', '#d98e6b', '#f3efe6', '#e7d3a8', '#bcd0c0'];
  const roofs = ['#b35f45', '#8c4e3c', '#5d6a75', '#a0553e'];
  const wallGeos = [];
  const roofGeos = [];
  const awningGeos = [];
  const awningColors = ['#c9473b', '#3f7f6f', '#e0a43a', '#3e6f9e', '#b4567a'];
  const front = PARK.buildingsZ;
  const depth = 12;
  let x = -132;
  const cw = new THREE.Color();
  while (x < 132) {
    const bays = rng.int(3, 5);
    const w = bays * 3;
    const floors = rng.pick([2, 3, 3, 4, 4, 5]);
    const h = floors * 3.2 + 0.6;
    const setBack = rng.pick([0, 0, 0.6, 1.2]);
    const g = new THREE.BoxGeometry(w, h, depth);
    g.translate(x + w / 2, h / 2, front - setBack - depth / 2);
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const ny = nrm.getY(i);
      if (Math.abs(ny) > 0.5) {
        uv.setXY(i, 0.02, 0.02);
      } else if (Math.abs(nrm.getX(i)) > 0.5) {
        uv.setXY(i, pos.getZ(i) / 3, (pos.getY(i) - 0.6) / 3.2);
      } else {
        uv.setXY(i, (pos.getX(i) - x) / 3, (pos.getY(i) - 0.6) / 3.2);
      }
    }
    const tint = rng.pick(walls);
    cw.set(tint);
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) col.set([cw.r, cw.g, cw.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    wallGeos.push(g.toNonIndexed());
    g.dispose();

    // striped shop awnings over some ground floors
    if (rng.chance(0.6)) {
      const ac = rng.pick(awningColors);
      for (let b = 0; b < bays; b++) {
        if (rng.chance(0.2)) continue;
        const a = new THREE.BoxGeometry(2.3, 0.05, 1.25);
        a.translate(0, 0, 0.62);
        a.rotateX(0.42);
        a.translate(x + b * 3 + 1.5, 2.85, front - setBack);
        awningGeos.push(colorize(a, ac));
      }
    }

    // pitched roof (ridge along x) or flat roof with cornice
    const rc = rng.pick(roofs);
    if (rng.chance(0.75)) {
      roofGeos.push(gableRoof(x - 0.3, x + w + 0.3, front - setBack + 0.4, front - setBack - depth - 0.4, h, rng.range(2.4, 3.6), rc));
    } else {
      roofGeos.push(box(w + 0.4, 0.45, depth + 0.4, x + w / 2, h + 0.2, front - setBack - depth / 2, '#d9d2c3'));
    }
    x += w + (rng.chance(0.3) ? rng.range(0.5, 2) : 0);
  }
  const group = new THREE.Group();
  const wallsMesh = new THREE.Mesh(merge(wallGeos), windowsMaterial(tex, shared));
  wallsMesh.castShadow = true;
  wallsMesh.receiveShadow = true;
  group.add(wallsMesh);
  if (awningGeos.length) {
    const awnings = new THREE.Mesh(merge(awningGeos), new THREE.MeshLambertMaterial({ map: tex.awning, vertexColors: true }));
    awnings.castShadow = true;
    awnings.receiveShadow = true;
    group.add(awnings);
  }
  const roofMesh = new THREE.Mesh(merge(roofGeos), new THREE.MeshLambertMaterial({ vertexColors: true }));
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  group.add(roofMesh);
  return group;
}

function gableRoof(x0, x1, zf, zb, y, rh, color) {
  const zm = (zf + zb) / 2;
  const p = [
    // front slope
    [x0, y, zf], [x1, y, zf], [x1, y + rh, zm],
    [x0, y, zf], [x1, y + rh, zm], [x0, y + rh, zm],
    // back slope
    [x1, y, zb], [x0, y, zb], [x0, y + rh, zm],
    [x1, y, zb], [x0, y + rh, zm], [x1, y + rh, zm],
    // gables
    [x0, y, zb], [x0, y, zf], [x0, y + rh, zm],
    [x1, y, zf], [x1, y, zb], [x1, y + rh, zm],
  ].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  const c = new THREE.Color(color);
  const col = new Float32Array(p.length);
  for (let i = 0; i < p.length / 3; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((p.length / 3) * 2), 2));
  return g;
}

// Facade material: at night some windows light up (warm, a few cooler), more
// on the ground floors. The facade texture tiles one window per 3 m bay and
// 3.2 m storey, so each window is found from the uv; its world position makes
// a stable random id.
function windowsMaterial(tex, shared) {
  const mat = new THREE.MeshLambertMaterial({ map: tex.facade, vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = shared.uNight;
    shader.uniforms.uTime = shared.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallPos;\nvarying vec3 vWallN;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWallPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWallN = normal;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uTime;\nvarying vec3 vWallPos;\nvarying vec3 vWallN;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
  if (uNight > 0.01 && abs(vWallN.y) < 0.5) {
    vec2 f = fract(vMapUv);
    float inWin = step(0.31, f.x) * step(f.x, 0.69) * step(0.27, f.y) * step(f.y, 0.78);
    // world position of this window's centre + its storey: a stable id
    bool front = abs(vWallN.z) > 0.5;
    float along = front ? vWallPos.x : vWallPos.z;
    float centre = along - (f.x - 0.5) * 3.0;
    float storey = floor(vMapUv.y);
    vec3 id = vec3(floor(centre * 2.0 + 0.5), storey, front ? floor(vWallPos.z) : floor(vWallPos.x) + 500.0);
    float h1 = fract(sin(dot(id, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float h2 = fract(h1 * 91.7 + 0.31);
    float lit = step(storey < 0.5 ? 0.35 : 0.58, h1) * step(-0.5, storey);
    vec3 warm = mix(vec3(1.0, 0.72, 0.38), vec3(1.0, 0.86, 0.62), h2);
    warm = mix(warm, vec3(0.75, 0.85, 1.0), step(0.86, h2) * 0.8);
    // curtains / rooms: brighter low in the window, a soft vertical falloff
    float room = 0.75 + 0.35 * smoothstep(0.78, 0.35, f.y);
    totalEmissiveRadiance += warm * lit * inWin * room * 1.6 * smoothstep(0.35, 0.95, uNight);
  }`
      );
  };
  mat.customProgramCacheKey = () => 'park-windows-v1';
  return mat;
}
