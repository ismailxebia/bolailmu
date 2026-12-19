import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { colorize } from '../geom.js';

// Building kit for the kampung: pieces are collected per material and merged
// into one mesh each (a whole village in a handful of draw calls).

const _m = new THREE.Matrix4();

export class Parts {
  constructor() {
    this.lists = {};
    this.matrix = null; // optional transform applied to every added piece
  }
  add(key, geo) {
    if (this.matrix) geo.applyMatrix4(this.matrix);
    (this.lists[key] ||= []).push(geo);
    return geo;
  }
  // box from min/max corners (axis aligned in the current frame)
  box(key, x0, x1, y0, y1, z0, z1, color, uvScale = 0) {
    const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    if (uvScale) worldUv(g, uvScale);
    return this.add(key, colorize(g, color));
  }
  // box rotated about Y at (x, z)
  boxAt(key, w, h, d, x, y, z, rotY, color) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateY(rotY);
    g.translate(x, y, z);
    return this.add(key, colorize(g, color));
  }
  cyl(key, rTop, rBot, h, seg, x, y, z, color, open = false) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
    g.translate(x, y, z);
    return this.add(key, colorize(g, color));
  }
  // thin rod between two points (wires, braces)
  rod(key, a, b, r, color, seg = 4) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) return null;
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    g.translate(a.x, a.y, a.z);
    return this.add(key, colorize(g, color));
  }
  // sagging cable between two points
  wire(key, a, b, sag, r, color, n = 10) {
    let prev = a.clone();
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.y -= sag * 4 * t * (1 - t);
      this.rod(key, prev, p, r, color, 3);
      prev = p;
    }
  }
  // planar polygon (convex, ccw seen from the side the normal points to);
  // uv from (u axis, v axis) world projections / scale
  poly(key, pts, color, uAxis, vAxis, scale = 1, uv0 = [0, 0]) {
    const pos = [];
    const uv = [];
    const o = pts[0];
    const su = Array.isArray(scale) ? scale[0] : scale;
    const sv = Array.isArray(scale) ? scale[1] : scale;
    for (let i = 1; i < pts.length - 1; i++) {
      for (const p of [pts[0], pts[i], pts[i + 1]]) {
        pos.push(p.x, p.y, p.z);
        const d = new THREE.Vector3().subVectors(p, o);
        uv.push(d.dot(uAxis) / su + uv0[0], d.dot(vAxis) / sv + uv0[1]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return this.add(key, colorize(g, color));
  }
  build(materials, opts = {}) {
    const group = new THREE.Group();
    for (const [key, list] of Object.entries(this.lists)) {
      const mat = materials[key];
      if (!mat || !list.length) continue;
      const prepared = list.map((g) => {
        const out = g.index ? g.toNonIndexed() : g;
        if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
        for (const name of Object.keys(out.attributes)) {
          if (!['position', 'normal', 'uv', 'color'].includes(name)) out.deleteAttribute(name);
        }
        return out;
      });
      const merged = mergeGeometries(prepared);
      for (const g of prepared) g.dispose();
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      const o = opts[key] || {};
      mesh.castShadow = o.cast ?? true;
      mesh.receiveShadow = o.receive ?? true;
      if (o.renderOrder) mesh.renderOrder = o.renderOrder;
      mesh.name = `kampung-${key}`;
      group.add(mesh);
    }
    return group;
  }
}

// world-space box uvs (planar per face) / scale
export function worldUv(g, scale) {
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

// Window glass: dark by day; at night the lit ones glow with their curtain
// colour (vertex colour) through `emissiveIntensity`.
export function glassMaterial(lit) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: lit ? '#ffffff' : '#000000', emissiveIntensity: 0 });
  if (lit) {
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb * vec3(1.0, 0.8, 0.55) * 3.0;'
      );
    };
    mat.customProgramCacheKey = () => 'kampung-glass-lit-v1';
  }
  return mat;
}

export function createKitMaterials(tex) {
  const lam = (o) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o });
  return {
    plain: lam({}),
    wall: lam({ map: tex.plaster }),
    tile: lam({ map: tex.genteng, side: THREE.DoubleSide }),
    zinc: lam({ map: tex.seng, side: THREE.DoubleSide }),
    thatch: lam({ map: tex.thatch, side: THREE.DoubleSide }),
    concrete: lam({ map: tex.concrete }),
    fence: lam({ map: tex.fence, alphaTest: 0.5, side: THREE.DoubleSide }),
    sign: lam({ map: tex.sign }),
    glassLit: glassMaterial(true),
    glassDark: glassMaterial(false),
  };
}

export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const X = new THREE.Vector3(1, 0, 0);
export const Y = new THREE.Vector3(0, 1, 0);
export const Z = new THREE.Vector3(0, 0, 1);
export function setFrame(parts, x, z, rot) {
  parts.matrix = rot || x || z ? _m.clone().makeRotationY(rot).setPosition(x, 0, z) : null;
  return parts.matrix;
}
// run fn with a local frame (matrix relative to the current one)
export function inFrame(parts, local, fn) {
  const prev = parts.matrix;
  parts.matrix = prev ? prev.clone().multiply(local) : local.clone();
  fn();
  parts.matrix = prev;
}
