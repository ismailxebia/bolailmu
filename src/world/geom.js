import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Small helpers for building merged, vertex-coloured prop geometry.

const _c = new THREE.Color();

export function colorize(geo, color, shadeByY = null) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  _c.set(color);
  for (let i = 0; i < n; i++) {
    const k = shadeByY ? shadeByY(g.attributes.position.getY(i)) : 1;
    col[i * 3] = _c.r * k;
    col[i * 3 + 1] = _c.g * k;
    col[i * 3 + 2] = _c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

export function box(w, h, d, x = 0, y = 0, z = 0, color = '#ffffff') {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return colorize(g, color);
}

export function cyl(rTop, rBottom, h, seg, x, y, z, color, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open);
  g.translate(x, y, z);
  return colorize(g, color);
}

const _up = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
export function tube(a, b, r, color, seg = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(_up, dir.normalize());
  g.applyQuaternion(_q);
  g.translate(a.x, a.y, a.z);
  return colorize(g, color);
}

export function merge(list) {
  const prepared = list.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    return out;
  });
  const m = mergeGeometries(prepared);
  for (const g of prepared) g.dispose();
  return m;
}

// Box whose UVs are planar world coordinates / scale (seamless tiling across pieces).
export function worldBox(x0, x1, y0, y1, z0, z1, scale) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const pos = g.attributes.position;
  const nrm = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    let u;
    let v;
    if (ny > 0.5) {
      u = pos.getX(i);
      v = pos.getZ(i);
    } else if (nx > 0.5) {
      u = pos.getZ(i);
      v = pos.getY(i);
    } else {
      u = pos.getX(i);
      v = pos.getY(i);
    }
    uv.setXY(i, u / scale, v / scale);
  }
  return g;
}

export function placeInstances(mesh, items, yOffset = 0) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  const e = new THREE.Euler();
  items.forEach((it, i) => {
    e.set(it.tilt || 0, it.rot || 0, it.roll || 0);
    q.setFromEuler(e);
    p.set(it.x, (it.y || 0) + yOffset, it.z);
    s.setScalar(it.scale || 1);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}
