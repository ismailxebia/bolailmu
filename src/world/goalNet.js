import { BufferGeometry, DoubleSide, Float32BufferAttribute, MathUtils, Mesh, MeshBasicMaterial, Vector3 } from 'three';

const { smoothstep } = MathUtils;

// All three builders batch the panels as ABC, ACD pairs. Keep their original
// textures, including torn patches, and subdivide only the scoring end.
// The village fence and the other goal stay in the same draw call.
export function stretchNet(mesh, ball, center, normal) {
  const original = mesh.geometry;
  const { position, uv } = original.attributes;
  const { goal: f, goalSide: side, R } = ball;
  const anchor = center.clone().addScaledVector(normal, R);
  const slope = (f.goalDepthBottom - (f.netDepthTop ?? f.goalDepthTop)) / f.goalHeight;
  const vertices = [], coords = [], indices = [], weights = [];
  const p = new Vector3();
  const corners = [0, 1, 2, 5].map(() => new Vector3());
  for (let i = 0; i < position.count; i += 6) {
    const [a, b, c, d] = corners;
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    d.fromBufferAttribute(position, i + 5);
    const panel = side * a.x >= f.halfLength - .001 && Math.abs(a.z) <= f.goalHalfWidth + .001;
    const cols = panel ? Math.ceil(a.distanceTo(b) / .05) : 1;
    const rows = panel ? Math.ceil(a.distanceTo(d) / .05) : 1;
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const index = vertices.length / 3;
        const u = col / cols, v = row / rows;
        // Interpolate within each original triangle. C and D coincide
        // on the two triangular fishing net sides.
        const ab = Math.max(u - v, 0), ad = Math.max(v - u, 0);
        const ac = Math.min(u, v), aa = 1 - Math.max(u, v);
        p.copy(a).multiplyScalar(aa).addScaledVector(b, ab).addScaledVector(c, ac).addScaledVector(d, ad);
        vertices.push(p.x, p.y, p.z);
        for (let k = 0; k < 2; k++) {
          coords.push(aa * uv.getComponent(i, k) + ab * uv.getComponent(i + 1, k)
            + ac * uv.getComponent(i + 2, k) + ad * uv.getComponent(i + 5, k));
        }
        if (col < cols && row < rows) {
          const next = index + cols + 1;
          indices.push(index, index + 1, next + 1, index, next + 1, next);
        }
        if (!panel) continue;
        const distance = p.distanceTo(anchor);
        if (distance > 1.4) continue;
        const depth = side * p.x - f.halfLength;
        const rail = f.goalDepthBottom - slope * p.y;
        const edge = Math.max(0, f.goalHalfWidth - Math.abs(p.z));
        const pin = smoothstep(p.y, 0, .12) * smoothstep(depth, 0, .14)
          * smoothstep(edge + Math.abs(depth - rail), 0, .13);
        const weight = pin * Math.exp(-4.8 * Math.max(0, distance - .075) ** 2);
        weights.push(index * 3, weight, distance);
      }
    }
  }
  const geo = new BufferGeometry();
  const pos = new Float32BufferAttribute(vertices, 3);
  geo.setAttribute('position', pos);
  geo.setAttribute('uv', new Float32BufferAttribute(coords, 2));
  geo.setIndex(indices);
  mesh.geometry = geo;
  return {
    update(t, tension, offset) {
      const pulse = .095 * Math.exp(-2.7 * t);
      for (let i = 0; i < weights.length; i += 3) {
        const k = weights[i], w = weights[i + 1], d = weights[i + 2];
        const ripple = pulse * Math.sin(22 * d - 30 * t) * smoothstep(d, .14, .45);
        const stretch = tension * w * (1 + ripple);
        p.fromArray(vertices, k).addScaledVector(offset, stretch);
        // Wrap grazing cords over the sphere, including upper corners
        // where the shallow net can meet the ball as it clears the line.
        if (w > 0 && d < .38) {
          p.sub(ball.pos);
          const along = p.dot(normal);
          const crossSq = p.lengthSq() - along * along;
          const skin = R + .007;
          if (crossSq < skin * skin) {
            p.addScaledVector(normal, Math.max(0, Math.sqrt(skin * skin - crossSq) - along));
          }
          p.add(ball.pos);
        }
        p.toArray(pos.array, k);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    },
    dispose() {
      mesh.geometry = original;
      geo.dispose();
    },
  };
}

// Short, tapered brush strokes around the rotating panels. Child space
// keeps the highlights on the ball's real spin axis even on angled shots.
export function spinStreaks(ball, axis) {
  const vertices = [], indices = [];
  for (let i = 0; i < 7; i++) {
    const lat = (i - 3) * .26;
    for (let j = 0; j <= 18; j++) {
      const u = j / 18;
      const phi = i * 2.4 + u * (i % 2 ? 1.32 : 1.98);
      const radius = ball.R * (1.04 + .09 * (i % 3) + .1 * (1 - u));
      const index = vertices.length / 3;
      for (const s of [-1, 1]) {
        const angle = lat + .08 * u + s * .036 * Math.sin(Math.PI * u);
        vertices.push(radius * Math.cos(phi) * Math.cos(angle), radius * Math.sin(angle), -radius * Math.sin(phi) * Math.cos(angle));
      }
      if (j) indices.push(index - 2, index - 1, index, index, index - 1, index + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  const strokes = new Mesh(geo, new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide }));
  strokes.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), axis).premultiply(ball.mesh.quaternion.clone().invert());
  ball.mesh.add(strokes);
  return strokes;
}
