import * as THREE from 'three';
import { FIELD } from '../config.js';
import { tube, merge, cyl } from './geom.js';

// Goals with nets, corner flags and a ball on the centre spot.
// (a real ball is ~0.11 m; a touch bigger reads better from the side camera)
export const BALL_R = 0.13;
export function createPitchProps(netTex) {
  const group = new THREE.Group();
  group.name = 'pitch-props';
  const hl = FIELD.halfLength;
  const gw = FIELD.goalHalfWidth;
  const gh = FIELD.goalHeight;
  const dt = FIELD.goalDepthTop;
  const db = FIELD.goalDepthBottom;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const frameParts = [];
  const netPos = [];
  const netUv = [];
  const quad = (a, b, c, d, uScale, vScale) => {
    // a-b bottom edge, d-c top edge
    netPos.push(...a, ...b, ...c, ...a, ...c, ...d);
    const ua = [0, 0];
    const ub = [uScale, 0];
    const uc = [uScale, vScale];
    const ud = [0, vScale];
    netUv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud);
  };

  for (const s of [-1, 1]) {
    const x0 = s * hl;
    const xt = s * (hl + dt);
    const xb = s * (hl + db);
    const white = '#f4f4ef';
    const r = 0.065;
    // posts + crossbar
    frameParts.push(tube(V(x0, 0, -gw), V(x0, gh + r, -gw), r, white, 10));
    frameParts.push(tube(V(x0, 0, gw), V(x0, gh + r, gw), r, white, 10));
    frameParts.push(tube(V(x0, gh, -gw - r), V(x0, gh, gw + r), r, white, 10));
    // support frame
    const rr = 0.032;
    const grey = '#dcdcd6';
    for (const z of [-gw, gw]) {
      frameParts.push(tube(V(x0, gh, z), V(xt, gh, z), rr, grey));
      frameParts.push(tube(V(xt, gh, z), V(xb, 0.02, z), rr, grey));
      frameParts.push(tube(V(x0, 0.02, z), V(xb, 0.02, z), rr, grey));
    }
    frameParts.push(tube(V(xt, gh, -gw), V(xt, gh, gw), rr, grey));
    frameParts.push(tube(V(xb, 0.02, -gw), V(xb, 0.02, gw), rr, grey));

    // net panels (UVs in texture repeats; texture covers 0.8 m)
    const k = 1 / 0.8;
    const slope = Math.hypot(db - dt, gh);
    quad([x0, gh, -gw], [x0, gh, gw], [xt, gh, gw], [xt, gh, -gw], 2 * gw * k, dt * k);
    quad([xb, 0, -gw], [xb, 0, gw], [xt, gh, gw], [xt, gh, -gw], 2 * gw * k, slope * k);
    for (const z of [-gw, gw]) {
      // side: quad (x0,0) (xb,0) (xt,gh) (x0,gh)
      netPos.push(x0, 0, z, xb, 0, z, xt, gh, z, x0, 0, z, xt, gh, z, x0, gh, z);
      netUv.push(0, 0, db * k, 0, dt * k, gh * k, 0, 0, dt * k, gh * k, 0, gh * k);
    }
  }

  const frame = new THREE.Mesh(merge(frameParts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  frame.castShadow = true;
  frame.receiveShadow = true;
  group.add(frame);

  const netGeo = new THREE.BufferGeometry();
  netGeo.setAttribute('position', new THREE.Float32BufferAttribute(netPos, 3));
  netGeo.setAttribute('uv', new THREE.Float32BufferAttribute(netUv, 2));
  netGeo.computeVertexNormals();
  const netMat = new THREE.MeshLambertMaterial({
    map: netTex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const net = new THREE.Mesh(netGeo, netMat);
  net.renderOrder = 2;
  group.add(net);

  // ---- corner flags --------------------------------------------------------
  const flags = [];
  const poleParts = [];
  const flagGeo = new THREE.PlaneGeometry(0.42, 0.28, 4, 1);
  flagGeo.translate(0.21, 0, 0);
  const flagMat = new THREE.MeshLambertMaterial({ color: '#f2a93b', side: THREE.DoubleSide });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * hl;
      const z = sz * FIELD.halfWidth;
      for (let i = 0; i < 5; i++) {
        poleParts.push(cyl(0.022, 0.022, 0.3, 6, x, 0.15 + i * 0.3, z, i % 2 ? '#e9573f' : '#f5f3ea'));
      }
      const f = new THREE.Mesh(flagGeo, flagMat);
      f.position.set(x, 1.36, z);
      f.castShadow = true;
      f.userData.phase = sx * 1.3 + sz * 2.1;
      group.add(f);
      flags.push(f);
    }
  }
  const poles = new THREE.Mesh(merge(poleParts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  poles.castShadow = true;
  group.add(poles);

  // ---- ball on the centre spot ------------------------------------------
  const ball = createBall();
  ball.position.set(0, BALL_R, 0.0);
  ball.rotation.set(0.4, 0.8, 0.1);
  group.add(ball);

  function update(t, wind) {
    for (const f of flags) {
      const p = f.userData.phase;
      f.rotation.y = Math.atan2(wind.y, wind.x) * -1 + Math.sin(t * 2.3 + p) * 0.35;
      f.rotation.x = Math.sin(t * 3.1 + p) * 0.08;
    }
  }

  return { group, update, ball, net };
}

export function createBall() {
  const ico = new THREE.IcosahedronGeometry(1, 0);
  const verts = [];
  const p = ico.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    if (!verts.some((u) => u.distanceTo(v) < 1e-3)) verts.push(v);
  }
  ico.dispose();
  const geo = new THREE.IcosahedronGeometry(BALL_R, 3);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    const centre = a.add(b).add(c).normalize();
    // only the first ring of 5 triangles around each icosahedron vertex: a crisp pentagon
    const dark = verts.some((v) => v.angleTo(centre) < 0.22);
    const k = dark ? [0.05, 0.05, 0.06] : [0.92, 0.92, 0.9];
    for (let j = 0; j < 3; j++) col.set(k, (i + j) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // smooth normals for a round look
  const n = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    a.fromBufferAttribute(pos, i).normalize();
    n.setXYZ(i, a.x, a.y, a.z);
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'ball';
  return mesh;
}
