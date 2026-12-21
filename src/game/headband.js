import * as THREE from 'three';

// Radii in mm sampled around the Universal head in bind space, starting
// at the forehead. The swept fringe is fuller over the right temple.
const bottom = [103, 100, 98, 90, 85, 82, 80, 82, 87, 92, 97, 100,
  102, 101, 98, 92, 87, 82, 80, 81, 84, 89, 98, 100];
const top = [96, 97, 100, 103, 99, 94, 91, 87, 89, 94, 100, 103,
  103, 106, 103, 100, 98, 91, 86, 85, 87, 91, 97, 97];

function wrap() {
  // A single cloth surface with rolled hems and an inset woven stripe.
  const rows = [[-1,-.004],[-1,0],[-.87,.001],[-.66,0],[-.20,.0007],[-.13,.001],
    [.13,.001],[.20,.0007],[.62,0],[.89,.001],[1,0],[1,-.004]];
  const xyz = [], colors = [], indices = [];
  const green = new THREE.Color(0x008353), gold = new THREE.Color(0xffcd29);
  const n = bottom.length * 3;
  for (let i = 0; i < n; i++) {
    const a = i * 2 * Math.PI / n, s = Math.sin(a), c = Math.cos(a);
    const k = Math.floor(i / 3);
    const sample = row => THREE.MathUtils.lerp(row[k], row[(k + 1) % row.length], i % 3 / 3);
    for (const [j, [v, dr]] of rows.entries()) {
      const radius = .001 * THREE.MathUtils.lerp(sample(bottom), sample(top), .5 + v * .5) + dr;
      const y = .017 * v + .09 * radius * c + .008 * Math.max(c, 0) ** 3 * (v + 1) * .5 + .0015 * Math.sin(3*a + v);
      xyz.push(radius * s, y, radius * c);
      colors.push(...(Math.abs(v) < .2 ? gold : green).toArray());
      if (!j) continue;
      const p = i * rows.length + j, q = ((i + 1) % n) * rows.length + j;
      indices.push(p-1, q-1, p, p, q-1, q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function fitHeadband(model, meshes) {
  const band = new THREE.Group();
  band.name = 'ujang-headband';
  band.position.set(0, 1.712, .014);
  model.getObjectByName('head-frame').add(band);
  // Tuck only the hair under the cloth. Keep the hairline above it,
  // the original skin weights and the other players' meshes intact.
  const hair = model.getObjectByName('player-hair').geometry;
  const p = hair.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i) - band.position.z;
    const height = p.getY(i) - band.position.y - .09 * z;
    const tuck = THREE.MathUtils.smoothstep(height, -.019, -.002)
      * (1 - THREE.MathUtils.smoothstep(height, .02, .045));
    const scale = 1 - .035 * tuck;
    p.setXYZ(i, x * scale, p.getY(i), z * scale + band.position.z);
  }
  const cloth = new THREE.MeshStandardMaterial({ color: 0x007951, roughness: .88 });
  function add(geo, mat = cloth) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    meshes.push(mesh);
    band.add(mesh);
    return mesh;
  }
  add(wrap(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .87, side: THREE.DoubleSide }));
  const knot = add(new THREE.SphereGeometry(1, 12, 8));
  knot.position.set(.034, -.009, -.098);
  knot.scale.set(.020, .018, .012);
  knot.rotation.z = -.36;

  const ties = [0, 1].map(i => {
    const g = new THREE.BoxGeometry(.023, .003, .125 - i * .027, 1, 1, 6);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const t = .5 - p.getZ(j) / g.parameters.depth;
      p.setXYZ(j, p.getX(j) * (.65 + .35 * t), p.getY(j) - .008 * Math.sin(t * 5),
        -g.parameters.depth * t + p.getX(j) * t * .5);
    }
    g.computeVertexNormals();
    const tie = add(g);
    tie.position.copy(knot.position);
    return tie;
  });
  let flutter = 0, lift = 0;
  return (dt, st) => {
    const wind = Math.min(1, (st.speed || 0) * .14 + (st.action?.type === 'anaconda' ? .85 : 0));
    lift = THREE.MathUtils.damp(lift, wind, 7, dt);
    flutter += dt * (4 + 13 * lift);
    for (const [i, tie] of ties.entries()) {
      tie.rotation.x = -.88 + i * .42 + lift * .62 + (.07 + .16 * lift) * Math.sin(flutter + 1.65 * i);
      tie.rotation.y = .10 - i * .62 + lift * .20 * Math.sin(flutter * .77 + i);
    }
  };
}
