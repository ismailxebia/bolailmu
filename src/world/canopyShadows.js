import * as THREE from 'three';
import { RNG } from '../core/random.js';

// Dappled tree shadows.
//
// Leaf cards rendered into the shadow map blur into smooth blobs, so tree
// canopies don't cast shadows themselves. Each tree instead gets an invisible
// horizontal "cookie" disc at canopy height, on layer 1 (seen only by the
// shadow camera). The cookie is a painted canopy silhouette: lumpy edge, a few
// detached leaf clusters around it, and holes that become bright sun flecks on
// the grass. A horizontal disc projects onto the flat ground without
// distortion, so the pattern keeps its shape whatever the sun angle.

const VARIANTS = 4;
export const SHADOW_ONLY_LAYER = 1;

function cookieTexture(seed, size = 256) {
  const rng = new RNG(seed);
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  const c = size / 2;
  const ellipse = (x, y, rx, ry, rot) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    g.fill();
  };
  // lumpy crown outline
  const R0 = 0.38 * size;
  const ph = [rng.range(0, 6.3), rng.range(0, 6.3), rng.range(0, 6.3)];
  const edge = (a) => R0 * (1 + 0.13 * Math.sin(3 * a + ph[0]) + 0.07 * Math.sin(5 * a + ph[1]) + 0.04 * Math.sin(9 * a + ph[2]));

  // hundreds of small leaf clusters: dense in the middle, lacy at the rim,
  // a few strays just outside it
  g.fillStyle = '#fff';
  for (let i = 0; i < 700; i++) {
    const a = rng.range(0, Math.PI * 2);
    const rr = Math.sqrt(rng.next()) * 1.12;
    if (rr > 0.72 && rng.next() < (rr - 0.72) * 2.0) continue;
    const d = rr * edge(a);
    const r = rng.range(0.016, 0.036) * size * (1.2 - 0.45 * Math.min(rr, 1));
    ellipse(c + Math.cos(a) * d, c + Math.sin(a) * d, r * rng.range(0.8, 1.3), r * rng.range(0.6, 0.95), rng.range(0, Math.PI));
  }
  // sun flecks inside the shade: irregular gaps made of 2-4 small ovals
  g.fillStyle = '#000';
  const holes = rng.int(10, 16);
  for (let i = 0; i < holes; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(0.12, 0.78) * edge(a);
    const x = c + Math.cos(a) * d;
    const y = c + Math.sin(a) * d;
    const r = rng.range(0.018, 0.036) * size;
    const parts = rng.int(2, 4);
    for (let k = 0; k < parts; k++) {
      ellipse(x + rng.range(-0.9, 0.9) * r, y + rng.range(-0.9, 0.9) * r, r * rng.range(0.55, 0.95), r * rng.range(0.4, 0.75), rng.range(0, Math.PI));
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCanopyShadows(trees) {
  const group = new THREE.Group();
  group.name = 'canopy-shadows';
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);

  const rng = new RNG(4242);
  const buckets = Array.from({ length: VARIANTS }, () => []);
  for (const t of trees) buckets[rng.int(0, VARIANTS - 1)].push(t);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  buckets.forEach((list, vi) => {
    if (!list.length) return;
    const mat = new THREE.MeshBasicMaterial({
      alphaMap: cookieTexture(101 + vi * 37),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((t, i) => {
      // match the crown built by TreeFactory.addTree (clumps reach ~1.2 R)
      const d = t.canopyR * 2.55;
      p.set(t.x + t.lean[0], t.canopyY, t.z + t.lean[1]);
      q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
      s.set(d * rng.range(0.92, 1.08), 1, d * rng.range(0.92, 1.08));
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.layers.set(SHADOW_ONLY_LAYER);
    group.add(mesh);
  });
  return group;
}
