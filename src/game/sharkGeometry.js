import * as THREE from 'three';

// Local +X is the shot direction. Only the back, dorsal and top of the
// swishing tail breach the sheet of water. The ball rolls at (0, R, 0).
export function sharkGeometry(low, dorsalOnly = false) {
  const xyz = [], uv = [], indices = [], parts = [];
  // A stack of elliptical cross sections. Each is [height, front, rear, beam].
  const count = low ? 12 : 22;
  function loft(kind, sections) {
    for (let j = 0; j < sections.length; j++) {
      const [y, front, rear, width] = sections[j];
      for (let n = 0; n <= count; n++) {
        const a = n * 2 * Math.PI / count;
        const f = (1 - Math.cos(a)) * 0.5;
        const i = xyz.length / 3;
        xyz.push(THREE.MathUtils.lerp(front, rear, f), y, width * Math.sin(a) * (1.25 - f * 0.65));
        uv.push(f, j / (sections.length - 1));
        parts.push(kind);
        if (j && n) indices.push(i - count - 2, i - 1, i, i - count - 2, i, i - count - 1);
      }
    }
  }
  // A notch in the leading edge cradles the back of the ball.
  loft(0, [
    [-0.06, -0.035, -1.81, 0.24], [0.085, -0.105, -1.72, 0.204],
    [0.15, -0.13, -1.6, 0.168], [0.25, -0.092, -1.48, 0.137],
    [0.34, -0.17, -1.365, 0.12], [0.5, -0.315, -1.255, 0.11],
    [0.7, -0.47, -1.195, 0.093], [0.9, -0.638, -1.18, 0.077],
    [1.085, -0.82, -1.2, 0.061], [1.22, -0.998, -1.234, 0.044],
    [1.31, -1.15, -1.267, 0.028], [1.35, -1.235, -1.291, 0.014],
    [1.362, -1.29, -1.292, 0.001],
  ]);
  if (!dorsalOnly) loft(1, [
    [-0.08, 0.52, -3.38, 0.51], [0.05, 0.37, -3.19, 0.432],
    [0.135, -0.21, -2.8, 0.325], [0.22, -0.41, -2.02, 0.21],
    [0.245, -0.63, -1.38, 0.09], [0.246, -0.91, -1.02, 0.001],
  ]);
  if (!dorsalOnly) loft(2, [
    [-0.05, -2.55, -3.42, 0.105], [0.125, -2.85, -3.32, 0.087],
    [0.28, -3.06, -3.365, 0.067], [0.45, -3.22, -3.426, 0.044],
    [0.635, -3.38, -3.5, 0.029], [0.828, -3.567, -3.574, 0.001],
  ]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('part', new THREE.Float32BufferAttribute(parts, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Parametric surfaces for breaking water on both sides of the dorsal fin.
// Only UVs and side are needed. The shader constructs the animated position.
export function bowWaves(low) {
  const positions = [], uv = [], indices = [];
  const nx = low ? 36 : 64;
  const ny = low ? 7 : 12;
  for (const side of [-1, 1]) {
    for (let j = 0; j <= nx; j++) {
      for (let k = 0; k <= ny; k++) {
        const i = positions.length / 3;
        positions.push(0, 0, side);
        uv.push(j / nx, k / ny);
        if (j && k) indices.push(i - ny - 2, i - 1, i, i - ny - 2, i, i - ny - 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  return g;
}
