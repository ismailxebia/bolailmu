import * as THREE from 'three';
import { curve } from '../core/curve.js';

// The dorsal fin of the shark, which is all of it that ever breaks the
// surface. Local +X is the shot direction and the ball rolls at (0, R, 0),
// cradled by the foot of the leading edge.
export const FIN_HEIGHT = 1.42;
export const FIN_LENGTH = 1.88;

// Along the height, 0 at the waterline: a leading edge that bends back ever
// further, a hollow trailing edge and a loose tip low down behind.
const front = (t) => -0.13 - 0.05 * Math.sin(Math.min(1, t * 6) * Math.PI) - 1.21 * Math.max(0, t) ** 1.62;
const rear = curve([[-0.05, -1.74], [0.05, -1.83], [0.11, -FIN_LENGTH], [0.18, -1.6], [0.34, -1.27], [0.56, -1.14], [0.8, -1.17], [0.94, -1.27], [1, -1.345]]);
const beam = curve([[-0.05, 0.15], [0.1, 0.122], [0.35, 0.088], [0.7, 0.056], [0.93, 0.026], [1, 0.004]]);

// Half of an aerofoil, 1 at its thickest.
const section = (f) => 2 * (1.4845 * Math.sqrt(f) - 0.63 * f - 1.758 * f ** 2 + 1.4215 * f ** 3 - 0.518 * f ** 4);

// A point inside the fin, for the water it falls apart into. side: -1..1
export function finPoint(t, f, side, out) {
  const a = front(t);
  out.x = a + (rear(t) - a) * f;
  out.y = t * FIN_HEIGHT;
  out.z = beam(t) * section(f) * side;
  return out;
}

export function finGeometry(around = 34, up = 30) {
  const xyz = [], uv = [], beams = [], indices = [];
  for (let j = 0; j <= up; j++) {
    const t = -0.05 + 1.05 * Math.sin(j / up * Math.PI / 2) ** 0.86; // closer together at the tip
    for (let n = 0; n <= around; n++) {
      const a = n * 2 * Math.PI / around;
      const f = (1 - Math.cos(a)) * 0.5;
      const i = xyz.length / 3;
      const half = beam(t) * section(f);
      xyz.push(front(t) + (rear(t) - front(t)) * f, t * FIN_HEIGHT, half * Math.sign(Math.sin(a)));
      uv.push(f, Math.max(0, t));
      beams.push(half);
      if (j && n) indices.push(i - around - 2, i - 1, i, i - around - 2, i, i - around - 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('beam', new THREE.Float32BufferAttribute(beams, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
