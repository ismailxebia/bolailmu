import { Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three';

// One small transparent draw on the turf, hidden between charges. Register
// before tagScene so alpha blending preserves the art passes' object tags.
export function createShotGuide(scene) {
  const tint = new Color();
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { tint: { value: tint } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 tint;
      void main() {
        float x = abs(vUv.x - 0.5);
        float t = vUv.y;
        float shaft = max(x - mix(0.13, 0.06, t), (t - 0.72) * 3.5);
        float head = max(abs((t - 0.925) * 3.5 + x * 1.35) - 0.14, x - 0.42);
        float d = min(shaft, head);
        float aa = max(0.01, 0.55 * fwidth(d));
        float edge = smoothstep(-aa, aa, d);
        float alpha = (1.0 - smoothstep(0.06-aa, 0.06+aa, d)) * smoothstep(0.0, 0.27, t);
        gl_FragColor = vec4(mix(tint, vec3(0.02, 0.045, 0.095), edge), alpha * 0.9);
      }
    `,
  });
  const geometry = new PlaneGeometry(0.46, 1.65).rotateX(-Math.PI / 2);
  const mesh = new Mesh(geometry, material);
  mesh.name = 'shot-guide';
  mesh.layers.set(2);
  mesh.visible = false;
  scene.add(mesh);
  return (plan, ball, style) => {
    mesh.visible = !!plan;
    if (!plan) return;
    tint.setHex(style === 'watercolor' ? 0xfff2c2 : style === 'anime' ? 0xffdf6a : 0xd4ffff);
    mesh.position.set(ball.pos.x + plan.x * 1.04, 0.18, ball.pos.z + plan.z * 1.04);
    mesh.rotation.y = Math.atan2(-plan.x, -plan.z);
  };
}
