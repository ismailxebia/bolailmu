import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';
import * as shader from '../shaders/anaconda.js';

const { smoothstep } = THREE.MathUtils;

// Work in the shot frame, independent of the ball's last rolling rotation.
// The centre folds away from the laces while the shoulders wrap around them.
// Only visual vertices move. Physics retains the original sphere and centre.
function createPress(mesh) {
  const { position, normal } = mesh.geometry.attributes;
  const rest = position.array.slice(), normals = normal.array.slice();
  const inv = new THREE.Quaternion();
  const forward = new THREE.Vector3(), up = new THREE.Vector3(), across = new THREE.Vector3();
  const p = new THREE.Vector3();
  return (ball, dir, amount) => {
    if (amount === 0) {
      position.array.set(rest);
      normal.array.set(normals);
    } else {
      inv.copy(mesh.quaternion).invert();
      forward.copy(dir).applyQuaternion(inv);
      up.set(0, 1, 0).applyQuaternion(inv);
      across.crossVectors(forward, up);
      const length = 1 - .035 * amount, height = 1 + .035 * amount, width = 1 + .044 * amount;
      for (let i = 0; i < position.count; i++) {
        p.fromArray(rest, i * 3).divideScalar(ball.R);
        const x = p.dot(forward), y = p.dot(up), z = p.dot(across);
        // A small pocket under the instep, with the leading panels nearly
        // spherical. Use the surface derivative (also valid inside the dent).
        const pocket = .22 * amount * Math.exp(-10 * (x + 1));
        const axial = x * length + pocket - .039 * amount;
        p.copy(forward).multiplyScalar(axial).addScaledVector(up, height * (y + 1) - 1)
          .addScaledVector(across, width * z).multiplyScalar(ball.R).toArray(position.array, i * 3);
        const slope = length - 10 * pocket;
        p.copy(forward).multiplyScalar(x).addScaledVector(up, y * slope / height)
          .addScaledVector(across, z * slope / width).normalize().toArray(normal.array, i * 3);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  };
}

// One batched set of curved filaments. Strip length, bend, depth and arrival
// times vary independently. The last group converges as the ball rebounds.
export function createAnacondaContact(scene, low, noise) {
  const group = new THREE.Group();
  group.name = 'anaconda-contact';
  group.visible = false;
  scene.add(group);
  const rng = mulberry32(817);
  const count = low ? 56 : 88, segments = 18;
  const params = [], uv = [], index = [];
  for (let i = 0; i < count; i++) {
    // Irregular fans of light are pulled in along a shared curl.
    const angle = Math.floor(i / 8) * 2.4 + (rng() - .5) * .49;
    const seed = rng(), depth = rng() - .5;
    for (let j = 0; j <= segments; j++) {
      const k = params.length / 3;
      params.push(angle, seed, depth, angle, seed, depth);
      uv.push(j / segments, -1, j / segments, 1);
      if (j) index.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(params, 3));
  lines.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  lines.setIndex(index);
  const uniforms = {
    uNoise: noise ?? { value: null }, uDraw: { value: 0 }, uRelease: { value: 0 }, uGlove: { value: 0 },
  };
  function layer(geometry, vertexShader, fragmentShader) {
    const m = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
    }));
    m.renderOrder = 7;
    m.frustumCulled = false;
    group.add(m);
    return m;
  }
  const rays = layer(lines, shader.drawVertex, shader.drawFragment);
  const aura = layer(new THREE.PlaneGeometry(1.9, 1.9), shader.pulseVertex, shader.pulseFragment);
  aura.renderOrder = 6;
  let press, pressed = false;
  return (shot) => {
    const loading = shot.stage === 'windup' && shot.contactTime != null;
    const recoil = shot.stage === 'flight' && shot.cinematic && !shot.clash && shot.flightTime < .2;
    const grip = shot.resisting && shot.cinematic && shot.stage === 'flight';
    const spill = shot.cinematic && shot.clash?.releasedAt > 0 && shot.releaseAge < .19;
    group.visible = loading || recoil || grip || spill;
    const t = shot.compression || 0;
    const pressure = smoothstep(t, 0, .32) * (1 - smoothstep(t, .86, 1));
    if (pressure > 0 && shot.ball.mesh?.geometry) {
      press ??= createPress(shot.ball.mesh);
      press(shot.ball, shot.dir, pressure);
      pressed = true;
    } else if (pressed) {
      press(shot.ball, shot.dir, 0);
      pressed = false;
    }
    if (!group.visible) return;
    group.position.copy(grip ? shot.position : spill ? shot.clash.point : shot.origin);
    group.position.y += .004 * pressure;
    group.rotation.y = Math.atan2(-shot.dir.z, shot.dir.x);
    rays.visible = loading || grip;
    uniforms.uGlove.value = grip || spill ? 1 : 0;
    uniforms.uDraw.value = grip ? shot.pressure : loading ? t : 1;
    uniforms.uRelease.value = recoil ? shot.flightTime / .2 : spill ? shot.releaseAge / .19 : 0;
  };
}
