import * as THREE from 'three';
import { RNG } from './random.js';

// All textures are painted procedurally on canvases — no external assets.

let maxAnisotropy = 4;
export function setMaxAnisotropy(v) {
  maxAnisotropy = v;
}

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finish(canvas, { srgb = true, repeat = true, aniso = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  if (aniso) tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

const rgb = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;

// Cluster of leaves (grayscale, tinted by vertex color) used by fluffy foliage cards.
export function leafTexture() {
  const s = 256;
  const { canvas, ctx } = makeCanvas(s, s);
  const rng = new RNG(4242);
  const leaves = 30;
  for (let i = 0; i < leaves; i++) {
    const ang = rng.range(0, Math.PI * 2);
    const rad = Math.pow(rng.next(), 0.6) * s * 0.31;
    const x = s / 2 + Math.cos(ang) * rad;
    const y = s / 2 + Math.sin(ang) * rad;
    const len = rng.range(s * 0.15, s * 0.23);
    const wid = len * rng.range(0.42, 0.58);
    const rot = ang + rng.range(-0.8, 0.8);
    const front = i / leaves;
    const base = 192 + front * 55;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.quadraticCurveTo(0, -wid, len / 2, 0);
    ctx.quadraticCurveTo(0, wid, -len / 2, 0);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -wid / 2, 0, wid / 2);
    g.addColorStop(0, rgb(base + 8, base + 8, base + 8));
    g.addColorStop(1, rgb(base - 40, base - 40, base - 40));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-len * 0.38, 0);
    ctx.lineTo(len * 0.38, 0);
    ctx.stroke();
    ctx.restore();
  }
  return finish(canvas, { repeat: false });
}

// Fine painterly grass strokes, tileable; used as a brightness modulator.
export function grassDetailTexture() {
  const s = 512;
  const { canvas, ctx } = makeCanvas(s, s);
  ctx.fillStyle = rgb(128, 128, 128);
  ctx.fillRect(0, 0, s, s);
  const rng = new RNG(99);
  ctx.lineCap = 'round';
  for (let i = 0; i < 5200; i++) {
    const x = rng.range(0, s);
    const y = rng.range(0, s);
    const len = rng.range(5, 15);
    const a = rng.range(-Math.PI, Math.PI);
    const v = rng.range(50, 225);
    ctx.strokeStyle = rgb(v, v, v);
    ctx.globalAlpha = rng.range(0.35, 0.85);
    ctx.lineWidth = rng.range(1.2, 2.6);
    const dx = Math.cos(a) * len;
    const dy = Math.sin(a) * len;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = x + ox * s;
        const py = y + oy * s;
        if (px < -20 || px > s + 20 || py < -20 || py > s + 20) continue;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + dx, py + dy);
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;
  return finish(canvas, { srgb: false, aniso: true });
}

function speckle(ctx, s, rng, count, alpha, light = 255, dark = 0) {
  for (let i = 0; i < count; i++) {
    const v = rng.chance(0.5) ? light : dark;
    ctx.fillStyle = `rgba(${v},${v},${v},${rng.range(0.02, alpha)})`;
    const r = rng.range(0.6, 2.2);
    ctx.fillRect(rng.range(0, s), rng.range(0, s), r, r);
  }
}

// Warm sandstone promenade paving (running bond). Covers 4.8 m.
export function pavingTexture() {
  const s = 1024;
  const { canvas, ctx } = makeCanvas(s, s);
  const rng = new RNG(7);
  ctx.fillStyle = rgb(160, 148, 122);
  ctx.fillRect(0, 0, s, s);
  const rows = 8;
  const t = s / rows;
  const grout = 5;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? t / 2 : 0;
    for (let c = -1; c < rows + 1; c++) {
      const x = c * t + off;
      const y = r * t;
      const k = rng.range(-12, 12);
      const warm = rng.range(-6, 6);
      ctx.fillStyle = rgb(214 + k + warm, 199 + k, 168 + k - warm);
      ctx.fillRect(x + grout / 2, y + grout / 2, t - grout, t - grout);
      // bevel
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(x + grout / 2, y + grout / 2, t - grout, 3);
      ctx.fillStyle = 'rgba(70,55,35,0.10)';
      ctx.fillRect(x + grout / 2, y + t - grout / 2 - 3, t - grout, 3);
      // mottling
      for (let m = 0; m < 6; m++) {
        ctx.fillStyle = `rgba(${rng.chance(0.5) ? '255,250,235' : '120,105,80'},${rng.range(0.03, 0.08)})`;
        ctx.beginPath();
        ctx.ellipse(x + rng.range(10, t - 10), y + rng.range(10, t - 10), rng.range(8, 30), rng.range(6, 20), rng.range(0, 3), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  speckle(ctx, s, rng, 9000, 0.25);
  return finish(canvas, { aniso: true });
}

// Grey-beige sidewalk pavers. Covers 3 m.
export function sidewalkTexture() {
  const s = 512;
  const { canvas, ctx } = makeCanvas(s, s);
  const rng = new RNG(17);
  ctx.fillStyle = rgb(150, 146, 136);
  ctx.fillRect(0, 0, s, s);
  const n = 6;
  const t = s / n;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const k = rng.range(-10, 10);
      ctx.fillStyle = rgb(204 + k, 199 + k, 188 + k);
      ctx.fillRect(c * t + 2, r * t + 2, t - 4, t - 4);
    }
  }
  speckle(ctx, s, rng, 5000, 0.22);
  return finish(canvas, { aniso: true });
}

// Warm grey asphalt. Covers 6 m.
export function asphaltTexture() {
  const s = 512;
  const { canvas, ctx } = makeCanvas(s, s);
  const rng = new RNG(23);
  ctx.fillStyle = rgb(112, 112, 112);
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(${rng.chance(0.5) ? '150,148,142' : '80,80,82'},${rng.range(0.04, 0.1)})`;
    ctx.beginPath();
    ctx.ellipse(rng.range(0, s), rng.range(0, s), rng.range(20, 90), rng.range(10, 50), rng.range(0, 3), 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, s, rng, 22000, 0.35, 200, 40);
  return finish(canvas, { aniso: true });
}

// Goal net mesh (white lines on transparent). Covers 0.8 m.
export function netTexture() {
  const s = 128;
  const { canvas, ctx } = makeCanvas(s, s);
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  ctx.lineWidth = 2.2;
  const n = 8;
  const t = s / n;
  for (let i = 0; i <= n; i++) {
    ctx.beginPath();
    ctx.moveTo(i * t, 0);
    ctx.lineTo(i * t, s);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * t);
    ctx.lineTo(s, i * t);
    ctx.stroke();
  }
  return finish(canvas, {});
}

// One window bay of a facade (3 m x 3.2 m). Wall is white -> tinted per building.
export function facadeTexture() {
  const w = 256;
  const h = 272;
  const { canvas, ctx } = makeCanvas(w, h);
  const rng = new RNG(31);
  ctx.fillStyle = rgb(246, 244, 240);
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, rng, 1500, 0.08, 255, 120);
  const ppm = w / 3; // px per meter
  const ww = 1.2 * ppm;
  const wh = 1.65 * ppm;
  const x = (w - ww) / 2;
  const y = h - (0.85 * ppm + wh);
  // frame
  ctx.fillStyle = rgb(250, 249, 245);
  ctx.fillRect(x - 7, y - 7, ww + 14, wh + 14);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(x - 9, y + wh + 7, ww + 18, 6);
  // glass
  const g = ctx.createLinearGradient(0, y, 0, y + wh);
  g.addColorStop(0, rgb(134, 160, 172));
  g.addColorStop(0.55, rgb(78, 98, 110));
  g.addColorStop(1, rgb(60, 76, 86));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, ww, wh);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(x + ww * 0.15, y);
  ctx.lineTo(x + ww * 0.45, y);
  ctx.lineTo(x + ww * 0.1, y + wh);
  ctx.lineTo(x, y + wh);
  ctx.lineTo(x, y + wh * 0.6);
  ctx.fill();
  // mullions
  ctx.fillStyle = rgb(244, 242, 236);
  ctx.fillRect(x + ww / 2 - 3, y, 6, wh);
  ctx.fillRect(x, y + wh * 0.38, ww, 6);
  // floor band
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fillRect(0, h - 10, w, 10);
  return finish(canvas, {});
}

export function dotTexture() {
  const s = 64;
  const { canvas, ctx } = makeCanvas(s, s);
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return finish(canvas, { repeat: false });
}

export function ginghamTexture() {
  const s = 128;
  const { canvas, ctx } = makeCanvas(s, s);
  ctx.fillStyle = rgb(246, 240, 226);
  ctx.fillRect(0, 0, s, s);
  const n = 8;
  const t = s / n;
  ctx.fillStyle = 'rgba(196,72,64,0.55)';
  for (let i = 0; i < n; i += 2) {
    ctx.fillRect(i * t, 0, t, s);
    ctx.fillRect(0, i * t, s, t);
  }
  return finish(canvas, {});
}

// Striped shop awning (white/grey bands, tinted by vertex colour).
export function awningTexture() {
  const w = 128;
  const h = 16;
  const { canvas, ctx } = makeCanvas(w, h);
  const n = 8;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? rgb(255, 255, 255) : rgb(236, 226, 206);
    ctx.fillRect((i * w) / n, 0, w / n, h);
  }
  return finish(canvas, {});
}

export function barkTexture() {
  const w = 64;
  const h = 256;
  const { canvas, ctx } = makeCanvas(w, h);
  const rng = new RNG(5);
  ctx.fillStyle = rgb(225, 225, 225);
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 140; i++) {
    const v = rng.range(130, 255);
    ctx.strokeStyle = rgb(v, v, v);
    ctx.globalAlpha = rng.range(0.3, 0.8);
    ctx.lineWidth = rng.range(1, 3.5);
    const x = rng.range(0, w);
    const y = rng.range(-20, h);
    const len = rng.range(20, 80);
    for (const ox of [-w, 0, w]) {
      ctx.beginPath();
      ctx.moveTo(x + ox, y);
      ctx.bezierCurveTo(x + ox + rng.range(-4, 4), y + len * 0.3, x + ox + rng.range(-4, 4), y + len * 0.6, x + ox, y + len);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  return finish(canvas, {});
}
