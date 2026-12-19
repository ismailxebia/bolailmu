import * as THREE from 'three';
import { FIELD, PARK } from '../config.js';

// Bakes a top-down "park map" texture shared by the ground and grass shaders:
//   R = ambient occlusion (1 = open sky), G = worn grass, B = wild/long grass.
export function createParkMap(layout) {
  const rect = PARK.mapRect;
  const W = rect.x1 - rect.x0;
  const H = rect.z1 - rect.z0;
  const cw = 1024;
  const ch = Math.round((cw * H) / W);
  const sx = cw / W;
  const sz = ch / H;
  const px = (x) => (x - rect.x0) * sx;
  const pz = (z) => (z - rect.z0) * sz;

  const layer = (fill) => {
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d');
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, cw, ch);
    return ctx;
  };

  const blob = (ctx, x, z, rx, rz, alpha, color = '0,0,0', rot = 0) => {
    ctx.save();
    ctx.translate(px(x), pz(z));
    ctx.rotate(rot);
    ctx.scale(rx * sx, rz * sz);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(0.55, `rgba(${color},${alpha * 0.55})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // ---- ambient occlusion --------------------------------------------------
  const ao = layer('#fff');
  for (const t of layout.trees) {
    blob(ao, t.x, t.z, t.canopyR * 1.0, t.canopyR * 1.0, 0.14);
    blob(ao, t.x, t.z, 1.1, 1.1, 0.35);
  }
  for (const b of layout.bushes) blob(ao, b.x, b.z, b.r * 1.7, b.r * 1.7, 0.5);
  for (const h of layout.hedges) {
    for (let x = h.x0; x <= h.x1; x += 0.8) blob(ao, x, h.z, 1.2, 1.1, 0.25);
  }
  for (const b of layout.benches) blob(ao, b.x, b.z, 1.3, 0.7, 0.35, '0,0,0', b.rot);
  for (const l of layout.lamps) blob(ao, l.x, l.z, 0.55, 0.55, 0.35);
  for (const b of layout.bins) blob(ao, b.x, b.z, 0.5, 0.5, 0.35);
  // grass along path edges is a bit darker
  const edgeLine = (x0, z0, x1, z1) => {
    ao.strokeStyle = 'rgba(0,0,0,0.16)';
    ao.lineWidth = 0.7 * sx;
    ao.beginPath();
    ao.moveTo(px(x0), pz(z0));
    ao.lineTo(px(x1), pz(z1));
    ao.stroke();
  };
  for (const p of [PARK.farPath, PARK.nearPath, PARK.endPathL, PARK.endPathR]) {
    edgeLine(p.x0, p.z0, p.x1, p.z0);
    edgeLine(p.x0, p.z1, p.x1, p.z1);
    edgeLine(p.x0, p.z0, p.x0, p.z1);
    edgeLine(p.x1, p.z0, p.x1, p.z1);
  }
  // goals: frame bases sit on the grass
  for (const s of [-1, 1]) {
    blob(ao, s * (FIELD.halfLength + 0.9), 0, 1.4, FIELD.goalHalfWidth + 0.6, 0.18);
  }

  // ---- wear -----------------------------------------------------------------
  const wear = layer('#000');
  const hl = FIELD.halfLength;
  blob(wear, 0, 0, 3.4, 2.8, 0.55, '255,255,255');
  blob(wear, 1.5, 1.2, 2.2, 1.6, 0.3, '255,255,255');
  for (const s of [-1, 1]) {
    blob(wear, s * (hl - 2.2), 0, 2.8, 3.0, 0.6, '255,255,255');
    blob(wear, s * (hl - 0.6), 0, 1.0, 2.4, 0.65, '255,255,255');
    blob(wear, s * (hl - FIELD.penaltySpot), 0, 1.3, 1.1, 0.7, '255,255,255');
    blob(wear, s * (hl - 9), 1.5, 3.5, 2.5, 0.3, '255,255,255');
  }
  // patchy run along the near half
  blob(wear, -10, 5, 6, 2.5, 0.22, '255,255,255', 0.2);
  blob(wear, 12, -6, 5, 2.2, 0.2, '255,255,255', -0.3);
  // desire lines from the promenade onto the pitch
  blob(wear, -9.5, -17.6, 3.2, 0.5, 0.25, '255,255,255', 0.1);
  blob(wear, -33.5, 21, 0.9, 5.5, 0.3, '255,255,255', 0.6);

  // ---- wild / long grass -------------------------------------------------
  const wild = layer('#000');
  // whole park outside the pitch is a bit longer
  wild.fillStyle = 'rgba(255,255,255,0.45)';
  wild.fillRect(0, 0, cw, ch);
  wild.fillStyle = '#000';
  wild.fillRect(px(-hl - 2.5), pz(-FIELD.halfWidth - 1.8), (2 * hl + 5) * sx, (2 * FIELD.halfWidth + 3.6) * sz);
  // verge in front of promenade, around trees, behind the goals
  for (const fb of layout.flowerBeds) blob(wild, fb.x, fb.z, fb.rx * 1.6, 2.2, 0.8, '255,255,255');
  for (const t of layout.trees) blob(wild, t.x, t.z, 2.4, 2.4, 0.5, '255,255,255');

  // ---- combine into RGBA -------------------------------------------------
  const a = ao.getImageData(0, 0, cw, ch).data;
  const w = wear.getImageData(0, 0, cw, ch).data;
  const d = wild.getImageData(0, 0, cw, ch).data;
  const out = new Uint8Array(cw * ch * 4);
  for (let i = 0; i < cw * ch; i++) {
    out[i * 4] = a[i * 4];
    out[i * 4 + 1] = w[i * 4];
    out[i * 4 + 2] = d[i * 4];
    out[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(out, cw, ch, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return {
    texture: tex,
    rect: new THREE.Vector4(rect.x0, rect.z0, 1 / W, 1 / H),
  };
}
