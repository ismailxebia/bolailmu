import * as THREE from 'three';
import { PARK } from '../config.js';
import { box, cyl, tube, merge, worldBox, placeInstances, colorize } from './geom.js';

// Park furniture: paths, benches, lamp posts, bins, bicycles, picnic blanket.
export function createParkProps(layout, tex) {
  const group = new THREE.Group();
  group.name = 'park-props';
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---- paths ---------------------------------------------------------------
  const pathGeos = [];
  const edgeParts = [];
  const pathTop = 0.05;
  const addPath = (p, edges) => {
    pathGeos.push(worldBox(p.x0, p.x1, -0.1, pathTop, p.z0, p.z1, 4.8));
    const e = 0.12;
    const stone = '#c9bfab';
    if (edges.includes('z0')) edgeParts.push(box(p.x1 - p.x0, 0.07, e, (p.x0 + p.x1) / 2, 0.035 + 0.01, p.z0 + e / 2, stone));
    if (edges.includes('z1')) edgeParts.push(box(p.x1 - p.x0, 0.07, e, (p.x0 + p.x1) / 2, 0.035 + 0.01, p.z1 - e / 2, stone));
    if (edges.includes('x0')) edgeParts.push(box(e, 0.07, p.z1 - p.z0, p.x0 + e / 2, 0.045, (p.z0 + p.z1) / 2, stone));
    if (edges.includes('x1')) edgeParts.push(box(e, 0.07, p.z1 - p.z0, p.x1 - e / 2, 0.045, (p.z0 + p.z1) / 2, stone));
  };
  addPath(PARK.farPath, ['z0', 'z1']);
  addPath(PARK.nearPath, ['z0', 'z1']);
  addPath(PARK.endPathL, ['x0', 'x1']);
  addPath(PARK.endPathR, ['x0', 'x1']);
  const paths = new THREE.Mesh(merge(pathGeos), new THREE.MeshLambertMaterial({ map: tex.paving }));
  paths.receiveShadow = true;
  group.add(paths);
  const edges = new THREE.Mesh(merge(edgeParts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  edges.receiveShadow = true;
  group.add(edges);

  // ---- benches ---------------------------------------------------------------
  const benchGeo = benchGeometry();
  const benches = new THREE.InstancedMesh(benchGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), layout.benches.length);
  placeInstances(benches, layout.benches.map((b) => ({ ...b, y: b.z < PARK.farPath.z1 + 0.1 || Math.abs(b.x) > 31 || b.z > 24 ? pathTop : 0 })));
  benches.castShadow = true;
  benches.receiveShadow = true;
  group.add(benches);

  // ---- lamp posts ------------------------------------------------------------
  const lampItems = layout.lamps.map((l) => ({ ...l, y: l.z < -35 ? 0.15 : pathTop }));
  const lamps = new THREE.InstancedMesh(lampGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), lampItems.length);
  placeInstances(lamps, lampItems);
  lamps.castShadow = true;
  lamps.receiveShadow = true;
  group.add(lamps);
  const glassGeo = new THREE.CylinderGeometry(0.21, 0.15, 0.42, 6);
  glassGeo.translate(0, 3.84, 0);
  const glassMat = new THREE.MeshLambertMaterial({ color: '#fff6e2', emissive: '#ffcf87', emissiveIntensity: 0.05 });
  const glass = new THREE.InstancedMesh(glassGeo, glassMat, lampItems.length);
  placeInstances(glass, lampItems);
  group.add(glass);

  // ---- bins --------------------------------------------------------------------
  const binParts = [
    cyl(0.24, 0.21, 0.72, 12, 0, 0.36, 0, '#2e4a3f'),
    cyl(0.255, 0.255, 0.06, 12, 0, 0.75, 0, '#26392f'),
    cyl(0.245, 0.245, 0.05, 12, 0, 0.5, 0, '#c9a25a'),
  ];
  const bins = new THREE.InstancedMesh(merge(binParts), new THREE.MeshLambertMaterial({ vertexColors: true }), layout.bins.length);
  placeInstances(bins, layout.bins.map((b) => ({ ...b, y: pathTop })));
  bins.castShadow = true;
  bins.receiveShadow = true;
  group.add(bins);

  // ---- bicycles -------------------------------------------------------------
  for (const b of layout.bikes) {
    const bike = new THREE.Mesh(bicycleGeometry(b.color), new THREE.MeshLambertMaterial({ vertexColors: true }));
    bike.position.set(b.x, pathTop, b.z);
    bike.rotation.set(b.lean, b.rot, 0, 'YXZ');
    bike.castShadow = true;
    bike.receiveShadow = true;
    group.add(bike);
  }

  // ---- picnic blanket + basket ----------------------------------------------
  const bl = PARK.blanket;
  const blanketGeo = new THREE.BoxGeometry(bl.w, 0.02, bl.d);
  const blanket = new THREE.Mesh(blanketGeo, new THREE.MeshLambertMaterial({ map: tex.gingham }));
  blanket.position.set(bl.x, 0.012, bl.z);
  blanket.rotation.y = bl.rot;
  blanket.receiveShadow = true;
  group.add(blanket);
  const basketParts = [
    box(0.46, 0.24, 0.32, 0, 0.12, 0, '#b0824e'),
    box(0.48, 0.03, 0.34, 0, 0.255, 0, '#9a6d3e'),
    tube(V(-0.16, 0.26, 0), V(-0.12, 0.42, 0), 0.015, '#8c6238'),
    tube(V(-0.12, 0.42, 0), V(0.12, 0.42, 0), 0.015, '#8c6238'),
    tube(V(0.12, 0.42, 0), V(0.16, 0.26, 0), 0.015, '#8c6238'),
    box(0.5, 0.02, 0.36, 0, 0.27, 0, '#e8dcc4'),
  ];
  const basket = new THREE.Mesh(merge(basketParts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  basket.position.set(bl.x + 0.55, 0.02, bl.z - 0.2);
  basket.rotation.y = 0.5;
  basket.castShadow = true;
  group.add(basket);
  // a couple of apples and a book on the blanket
  const extras = [
    colorize(new THREE.SphereGeometry(0.045, 10, 8).translate(-0.35, 0.065, 0.25), '#c9423a'),
    colorize(new THREE.SphereGeometry(0.045, 10, 8).translate(-0.25, 0.065, 0.32), '#d8b13c'),
    box(0.26, 0.04, 0.19, -0.55, 0.04, -0.2, '#3f7f8f'),
  ];
  const extra = new THREE.Mesh(merge(extras), new THREE.MeshLambertMaterial({ vertexColors: true }));
  extra.position.set(bl.x, 0, bl.z);
  extra.rotation.y = bl.rot;
  extra.castShadow = true;
  group.add(extra);

  return { group, lampGlass: glassMat };
}

function benchGeometry() {
  const wood = '#b9743f';
  const wood2 = '#a9662f';
  const iron = '#2c3d35';
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push(box(1.8, 0.04, 0.095, 0, 0.46, 0.17 - i * 0.115, i % 2 ? wood : wood2));
  for (let i = 0; i < 3; i++) {
    const g = new THREE.BoxGeometry(1.8, 0.1, 0.035);
    g.rotateX(-0.2);
    g.translate(0, 0.62 + i * 0.13, -0.24 - i * 0.026);
    parts.push(colorize(g, i % 2 ? wood2 : wood));
  }
  for (const sx of [-0.82, 0.82]) {
    parts.push(box(0.05, 0.46, 0.05, sx, 0.23, 0.17, iron));
    const back = new THREE.BoxGeometry(0.05, 0.98, 0.05);
    back.rotateX(-0.2);
    back.translate(sx, 0.48, -0.25);
    parts.push(colorize(back, iron));
    parts.push(box(0.05, 0.05, 0.5, sx, 0.43, -0.03, iron));
    parts.push(box(0.06, 0.04, 0.48, sx, 0.69, -0.02, iron));
    parts.push(box(0.04, 0.24, 0.04, sx, 0.57, 0.17, iron));
  }
  return merge(parts);
}

function lampGeometry() {
  const iron = '#29423a';
  const ironDark = '#1f3029';
  const parts = [
    cyl(0.13, 0.18, 0.5, 10, 0, 0.25, 0, ironDark),
    cyl(0.15, 0.15, 0.06, 10, 0, 0.53, 0, iron),
    cyl(0.048, 0.066, 3.0, 8, 0, 2.05, 0, iron),
    cyl(0.085, 0.085, 0.09, 8, 0, 3.47, 0, iron),
    cyl(0.16, 0.07, 0.12, 6, 0, 3.58, 0, iron),
    cyl(0.3, 0.3, 0.035, 6, 0, 4.07, 0, iron),
    cyl(0.02, 0.29, 0.26, 6, 0, 4.21, 0, iron),
    colorize(new THREE.SphereGeometry(0.05, 8, 6).translate(0, 4.37, 0), iron),
  ];
  // lantern ribs
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    parts.push(
      tube(
        new THREE.Vector3(Math.cos(a) * 0.155, 3.63, Math.sin(a) * 0.155),
        new THREE.Vector3(Math.cos(a) * 0.215, 4.06, Math.sin(a) * 0.215),
        0.012,
        iron,
        4
      )
    );
  }
  return merge(parts);
}

function bicycleGeometry(color) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const tire = '#262626';
  const metal = '#b9bcbc';
  const parts = [];
  for (const wx of [-0.52, 0.52]) {
    const t = new THREE.TorusGeometry(0.33, 0.024, 6, 22);
    t.translate(wx, 0.35, 0);
    parts.push(colorize(t, tire));
    const rim = new THREE.TorusGeometry(0.29, 0.008, 4, 22);
    rim.translate(wx, 0.35, 0);
    parts.push(colorize(rim, metal));
    parts.push(colorize(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 8).rotateX(Math.PI / 2).translate(wx, 0.35, 0), metal));
  }
  const rear = V(-0.52, 0.35, 0);
  const front = V(0.52, 0.35, 0);
  const bb = V(-0.02, 0.3, 0);
  const seat = V(-0.15, 0.86, 0);
  const head = V(0.36, 0.86, 0);
  const r = 0.021;
  parts.push(tube(rear, bb, r, color));
  parts.push(tube(bb, seat, r, color));
  parts.push(tube(seat, head, r, color));
  parts.push(tube(head, bb, r * 1.1, color));
  parts.push(tube(head, front, r, color));
  parts.push(tube(seat, rear, r * 0.85, color));
  parts.push(tube(head, V(0.34, 1.0, 0), r, metal));
  parts.push(tube(V(0.34, 1.0, -0.26), V(0.34, 1.0, 0.26), 0.016, metal));
  parts.push(box(0.22, 0.05, 0.1, -0.17, 0.9, 0, '#3a2c22'));
  parts.push(box(0.3, 0.2, 0.3, 0.6, 0.95, 0, '#c49a62'));
  return merge(parts);
}
