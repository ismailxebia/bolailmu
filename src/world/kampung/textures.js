import * as THREE from 'three';
import { RNG } from '../../core/random.js';

// Procedural canvas textures for the kampung (no image assets).

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') };
}

function finish(c, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const rgba = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

// Bamboo culm: one internode per tile (v), node ring at the top of the tile,
// white waxy band under the node, fine lengthwise streaks. Light, neutral
// greens so per-culm vertex colours set the age (fresh green .. olive-yellow).
export function bambooCulmTexture() {
  const W = 64;
  const H = 256;
  const { c, g } = canvas(W, H);
  const rng = new RNG(31);
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, rgba(150, 168, 110));
  grd.addColorStop(0.35, rgba(205, 220, 160));
  grd.addColorStop(0.55, rgba(225, 235, 185));
  grd.addColorStop(1, rgba(140, 160, 100));
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) {
    const x = rng.range(0, W);
    g.fillStyle = rgba(120, 140, 80, rng.range(0.05, 0.16));
    g.fillRect(x, 0, rng.range(0.6, 1.8), H);
  }
  // waxy band just below the node, darker ring above it
  const band = g.createLinearGradient(0, 0, 0, 40);
  band.addColorStop(0, rgba(240, 240, 225, 0.0));
  band.addColorStop(0.5, rgba(240, 242, 228, 0.55));
  band.addColorStop(1, rgba(240, 240, 225, 0.0));
  g.fillStyle = band;
  g.fillRect(0, 10, W, 40);
  g.fillStyle = rgba(95, 105, 60, 0.85);
  g.fillRect(0, 4, W, 4);
  g.fillStyle = rgba(235, 238, 205, 0.9);
  g.fillRect(0, 8, W, 2);
  g.fillStyle = rgba(110, 120, 70, 0.4);
  g.fillRect(0, 0, W, 4);
  return finish(c);
}

// Spray of narrow, drooping bamboo leaves hanging from a twig (alpha; tinted
// by vertex colour).
export function bambooLeafTexture() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const rng = new RNG(77);
  const leaf = (x, y, ang, len, wid, shade) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    const grd = g.createLinearGradient(0, -wid, 0, wid);
    grd.addColorStop(0, rgba(185 * shade, 215 * shade, 150 * shade));
    grd.addColorStop(0.5, rgba(235 * shade, 250 * shade, 200 * shade));
    grd.addColorStop(1, rgba(165 * shade, 195 * shade, 130 * shade));
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.35, -wid, len, 0);
    g.quadraticCurveTo(len * 0.35, wid, 0, 0);
    g.fill();
    g.strokeStyle = rgba(150 * shade, 175 * shade, 110 * shade, 0.6);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(2, 0);
    g.lineTo(len * 0.95, 0);
    g.stroke();
    g.restore();
  };
  // several sprays: twig then leaves fanning down and out
  for (let s = 0; s < 5; s++) {
    const x0 = rng.range(0.3, 0.7) * S;
    const y0 = rng.range(0.12, 0.45) * S;
    const n = rng.int(5, 8);
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 0.5 + rng.range(-1.25, 1.25);
      leaf(x0 + rng.range(-8, 8), y0 + rng.range(-6, 6), a, rng.range(0.28, 0.44) * S, rng.range(0.025, 0.04) * S, rng.range(0.78, 1.0));
    }
  }
  return finish(c, { repeat: false });
}

// Banana leaves: an atlas of four blades side by side (u: slot k covers
// [k/4, (k+1)/4]): 0 fresh, 1 wind-torn, 2 shredded into strips, 3 dead and
// dry. Each has a pale midrib, fine parallel side veins running out toward
// the margin, a soft sheen and tears that follow the veins.
// v: the stalk is at the top of the canvas, the tip at the bottom.
export const BANANA_SLOTS = 4;
export function bananaLeafTexture() {
  const SW = 128;
  const W = SW * BANANA_SLOTS;
  const H = 1024;
  const { c, g } = canvas(W, H);
  const rng = new RNG(5);
  const SLOPE = 0.42; // veins run out and toward the tip
  for (let k = 0; k < BANANA_SLOTS; k++) {
    const ox = k * SW;
    const cx = ox + SW / 2;
    const dead = k === 3;
    const asym = [1, 0.96, 0.93, 0.9][k];
    // half width along the blade: narrow rounded base, long even body, blunt tip
    const half = (y, s) => {
      const t = y / H;
      let f = 1;
      if (t < 0.07) f = 0.25 + 0.75 * Math.sin((t / 0.07) * Math.PI * 0.5);
      if (t > 0.86) f = Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.86) / 0.14, 2)));
      const wave = 1 + 0.025 * Math.sin(t * 23 + k) + 0.015 * Math.sin(t * 61 + k * 2);
      return SW * 0.46 * f * wave * (s < 0 ? asym : 1);
    };
    g.save();
    g.beginPath();
    g.rect(ox, 0, SW, H);
    g.clip();
    g.beginPath();
    g.moveTo(cx, 0);
    for (let y = 0; y <= H; y += 4) g.lineTo(cx + half(y, 1), y);
    for (let y = H; y >= 0; y -= 4) g.lineTo(cx - half(y, -1), y);
    g.closePath();
    const across = g.createLinearGradient(ox, 0, ox + SW, 0);
    if (dead) {
      across.addColorStop(0, rgba(150, 118, 76));
      across.addColorStop(0.5, rgba(196, 164, 112));
      across.addColorStop(1, rgba(142, 110, 70));
    } else {
      across.addColorStop(0, rgba(108, 160, 54));
      across.addColorStop(0.3, rgba(136, 186, 68));
      across.addColorStop(0.5, rgba(158, 200, 84));
      across.addColorStop(0.7, rgba(136, 186, 68));
      across.addColorStop(1, rgba(104, 156, 52));
    }
    g.fillStyle = across;
    g.fill();
    g.globalCompositeOperation = 'source-atop';
    // broad mottling
    for (let i = 0; i < 26; i++) {
      const y = rng.range(0, H);
      const l = rng.chance(0.5);
      g.fillStyle = dead ? rgba(l ? 185 : 85, l ? 150 : 62, l ? 100 : 40, rng.range(0.1, 0.25)) : rgba(l ? 175 : 70, l ? 210 : 115, l ? 95 : 35, rng.range(0.05, 0.12));
      g.beginPath();
      g.ellipse(cx + rng.range(-SW * 0.4, SW * 0.4), y, rng.range(8, 30), rng.range(20, 70), 0, 0, Math.PI * 2);
      g.fill();
    }
    // side veins: alternating light / dark hairlines
    for (let y = -40; y < H; y += 2.6) {
      const light = Math.round(y / 2.6) % 2 === 0;
      g.strokeStyle = dead
        ? rgba(light ? 190 : 80, light ? 155 : 60, light ? 105 : 38, light ? 0.22 : 0.3)
        : rgba(light ? 190 : 62, light ? 222 : 104, light ? 112 : 30, light ? 0.12 : 0.16);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx - 3, y);
      g.lineTo(ox, y + SW * 0.5 * SLOPE);
      g.moveTo(cx + 3, y);
      g.lineTo(ox + SW, y + SW * 0.5 * SLOPE);
      g.stroke();
    }
    // sheen: a soft light band on each half
    if (!dead) {
      for (const s of [-1, 1]) {
        const sh = g.createLinearGradient(cx + s * SW * 0.05, 0, cx + s * SW * 0.4, 0);
        sh.addColorStop(0, rgba(255, 255, 230, 0));
        sh.addColorStop(0.45, rgba(255, 255, 230, 0.1));
        sh.addColorStop(1, rgba(255, 255, 230, 0));
        g.fillStyle = sh;
        g.fillRect(ox, 0, SW, H);
      }
    }
    // dry margin, wider on the older blades
    const rim = [1.2, 2.2, 3, 4][k];
    g.lineWidth = rim * 2;
    g.strokeStyle = dead ? rgba(120, 92, 58, 0.35) : rgba(170, 150, 80, [0.35, 0.6, 0.7, 0][k]);
    g.beginPath();
    for (let y = 0; y <= H; y += 4) g.lineTo(cx + half(y, 1), y);
    g.stroke();
    g.beginPath();
    for (let y = 0; y <= H; y += 4) g.lineTo(cx - half(y, -1), y);
    g.stroke();
    // brown spots and scorched patches near the tip on the older blades
    for (let i = 0; i < [3, 10, 18, 25][k]; i++) {
      const y = rng.range(0.3, 1) * H;
      g.fillStyle = dead ? rgba(80, 58, 36, rng.range(0.3, 0.6)) : rgba(150, 125, 62, rng.range(0.25, 0.55));
      g.beginPath();
      g.ellipse(cx + rng.range(-1, 1) * SW * 0.4, y, rng.range(2, 6), rng.range(3, 12), 0, 0, Math.PI * 2);
      g.fill();
    }
    // midrib: pale stripe with darker edges
    g.fillStyle = dead ? rgba(150, 118, 78) : rgba(112, 148, 62);
    g.fillRect(cx - 4, 0, 8, H);
    g.fillStyle = dead ? rgba(185, 152, 105) : rgba(188, 208, 118);
    g.fillRect(cx - 3, 0, 6, H);
    g.fillStyle = dead ? rgba(205, 175, 125) : rgba(215, 228, 150);
    g.fillRect(cx - 1, 0, 2, H);
    // tears along the veins: thin wedges from the margin toward the midrib
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = 'rgba(0,0,0,1)';
    const tears = [5, 16, 34, 30][k];
    const deep = [[0.12, 0.35], [0.3, 0.95], [0.55, 1.0], [0.5, 1.0]][k];
    for (let i = 0; i < tears; i++) {
      const s = rng.chance(0.5) ? 1 : -1;
      const yi = rng.range(0.1, 0.97) * H;
      const hw = half(yi, s);
      const d = rng.range(deep[0], deep[1]);
      const rIn = Math.max(4.5, hw * (1 - d));
      const gap = rng.range(1.4, k === 0 ? 2.5 : 5.5);
      const yIn = yi + (rIn - 4) * SLOPE;
      const yOut = yi + (hw + 6) * SLOPE;
      g.beginPath();
      g.moveTo(cx + s * rIn, yIn);
      g.lineTo(cx + s * (hw + 6), yOut - gap * 0.5);
      g.lineTo(cx + s * (hw + 6), yOut + gap * 1.5);
      g.closePath();
      g.fill();
    }
    // the tips tear first: extra shallow slits over the last fifth
    for (let i = 0; i < [2, 8, 14, 14][k]; i++) {
      const s = rng.chance(0.5) ? 1 : -1;
      const yi = rng.range(0.8, 0.98) * H;
      const hw = half(yi, s);
      const rIn = Math.max(4.5, hw * rng.range(0.15, 0.7));
      const gap = rng.range(1.2, 3.5);
      const yIn = yi + (rIn - 4) * SLOPE;
      const yOut = yi + (hw + 6) * SLOPE;
      g.beginPath();
      g.moveTo(cx + s * rIn, yIn);
      g.lineTo(cx + s * (hw + 6), yOut - gap * 0.5);
      g.lineTo(cx + s * (hw + 6), yOut + gap * 1.5);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.restore();
  }
  return finish(c, { repeat: false });
}

// Banana pseudostem: pale green sheaths with darker lengthwise streaks,
// brown-purple blotches and dry brown sheath remains near the base.
// v: 0 at the base (canvas bottom) .. 1 at the top.
export function bananaStemTexture() {
  const W = 128;
  const H = 512;
  const { c, g } = canvas(W, H);
  const rng = new RNG(14);
  g.fillStyle = rgba(160, 182, 98);
  g.fillRect(0, 0, W, H);
  // sheath edges: soft vertical bands
  for (let i = 0; i < 7; i++) {
    const x = rng.range(0, W);
    const grd = g.createLinearGradient(x - 10, 0, x + 10, 0);
    grd.addColorStop(0, rgba(120, 150, 70, 0));
    grd.addColorStop(0.5, rgba(120, 150, 70, 0.45));
    grd.addColorStop(1, rgba(120, 150, 70, 0));
    g.fillStyle = grd;
    g.fillRect(x - 10, 0, 20, H);
  }
  for (let i = 0; i < 120; i++) {
    const x = rng.range(0, W);
    const light = rng.chance(0.45);
    g.fillStyle = light ? rgba(205, 215, 150, rng.range(0.1, 0.3)) : rgba(92, 125, 56, rng.range(0.1, 0.3));
    g.fillRect(x, rng.range(-H * 0.2, H), rng.range(0.6, 2.2), rng.range(H * 0.3, H * 1.2));
  }
  // dark blotches, mostly on the lower stem
  for (let i = 0; i < 46; i++) {
    const y = H * (1 - Math.pow(rng.next(), 0.7));
    g.fillStyle = rgba(rng.range(70, 100), rng.range(50, 66), rng.range(42, 55), rng.range(0.2, 0.55));
    g.beginPath();
    g.ellipse(rng.range(0, W), y, rng.range(1.5, 5), rng.range(5, 18), 0, 0, Math.PI * 2);
    g.fill();
  }
  // dry brown sheaths over the bottom fifth, frayed upward
  const dry = g.createLinearGradient(0, H, 0, H * 0.72);
  dry.addColorStop(0, rgba(128, 100, 66, 0.95));
  dry.addColorStop(0.55, rgba(140, 112, 72, 0.6));
  dry.addColorStop(1, rgba(140, 112, 72, 0));
  g.fillStyle = dry;
  g.fillRect(0, H * 0.72, W, H * 0.28);
  for (let i = 0; i < 50; i++) {
    const x = rng.range(0, W);
    const l = rng.range(H * 0.05, H * 0.22);
    g.fillStyle = rng.chance(0.5) ? rgba(110, 84, 54, rng.range(0.3, 0.6)) : rgba(175, 145, 98, rng.range(0.25, 0.5));
    g.fillRect(x, H - l, rng.range(1, 4), l);
  }
  return finish(c);
}

// Clay roof tiles (genteng): overlapping rows of curved terracotta tiles.
export function gentengTexture() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const rng = new RNG(12);
  g.fillStyle = rgba(150, 70, 40);
  g.fillRect(0, 0, S, S);
  const rows = 8;
  const cols = 6;
  const rh = S / rows;
  const cw = S / cols;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const x = k * cw + (r % 2 ? cw / 2 : 0);
      const y = r * rh;
      const base = rng.range(0.82, 1.12);
      const moss = rng.chance(0.18) ? rng.range(0.2, 0.45) : 0;
      for (const dx of [0, -S]) {
        const grd = g.createLinearGradient(x + dx, 0, x + dx + cw, 0);
        const col = (k2) => rgba((196 * k2 - moss * 60) * base, (96 * k2 + moss * 20) * base, (58 * k2) * base);
        grd.addColorStop(0, col(0.62));
        grd.addColorStop(0.3, col(1.0));
        grd.addColorStop(0.65, col(0.9));
        grd.addColorStop(1, col(0.55));
        g.fillStyle = grd;
        g.fillRect(x + dx + 1, y + 1, cw - 2, rh - 1);
      }
      // shadow under the next row's lip
      g.fillStyle = 'rgba(40,15,8,0.45)';
      g.fillRect(x, y + rh - 4, cw, 4);
      g.fillRect(x - S, y + rh - 4, cw, 4);
    }
  }
  // grime streaks
  for (let i = 0; i < 30; i++) {
    g.fillStyle = `rgba(40,30,20,${rng.range(0.04, 0.12)})`;
    g.fillRect(rng.range(0, S), rng.range(0, S), rng.range(2, 6), rng.range(20, 80));
  }
  return finish(c);
}

// Corrugated zinc sheet (seng), a bit rusty.
export function sengTexture() {
  const W = 128;
  const H = 128;
  const { c, g } = canvas(W, H);
  const rng = new RNG(21);
  for (let x = 0; x < W; x++) {
    const k = 0.72 + 0.28 * Math.sin((x / W) * Math.PI * 2 * 8);
    g.fillStyle = rgba(175 * k, 178 * k, 180 * k);
    g.fillRect(x, 0, 1, H);
  }
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(${rng.int(120, 160)},${rng.int(60, 80)},${rng.int(30, 45)},${rng.range(0.12, 0.35)})`;
    g.beginPath();
    g.ellipse(rng.range(0, W), rng.range(0, H), rng.range(3, 14), rng.range(6, 30), 0, 0, Math.PI * 2);
    g.fill();
  }
  return finish(c);
}

// Painted plaster: soft blotches, damp stains near the bottom (tinted per house).
export function plasterTexture() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const rng = new RNG(44);
  g.fillStyle = rgba(236, 236, 232);
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 220; i++) {
    const k = rng.range(0.9, 1.04);
    g.fillStyle = `rgba(${230 * k},${230 * k},${226 * k},0.25)`;
    g.beginPath();
    g.arc(rng.range(0, S), rng.range(0, S), rng.range(4, 26), 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 8; i++) {
    g.fillStyle = `rgba(110,105,90,${rng.range(0.05, 0.12)})`;
    g.fillRect(rng.range(0, S), rng.range(0, S), rng.range(1, 3), rng.range(30, 90));
  }
  return finish(c);
}

// Cast concrete lane (jalan cor): aggregate, joints and cracks.
export function concreteTexture() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const rng = new RNG(66);
  g.fillStyle = rgba(178, 176, 168);
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const k = rng.range(0.7, 1.2);
    g.fillStyle = rgba(170 * k, 168 * k, 160 * k, 0.5);
    g.fillRect(rng.range(0, S), rng.range(0, S), rng.range(1, 2.5), rng.range(1, 2.5));
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(90,88,80,${rng.range(0.04, 0.1)})`;
    g.beginPath();
    g.ellipse(rng.range(0, S), rng.range(0, S), rng.range(10, 50), rng.range(8, 30), rng.range(0, 3), 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(70,68,62,0.7)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 1);
  g.lineTo(S, 1);
  g.stroke();
  g.strokeStyle = 'rgba(60,58,52,0.45)';
  g.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    let x = rng.range(0, S);
    let y = rng.range(0, S);
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += rng.range(-14, 14);
      y += rng.range(4, 14);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return finish(c);
}

// Bamboo fence (pagar): vertical split-bamboo slats on two rails, with gaps (alpha).
export function fenceTexture() {
  const W = 256;
  const H = 128;
  const { c, g } = canvas(W, H);
  const rng = new RNG(88);
  let x = 0;
  while (x < W) {
    const w = rng.range(7, 11);
    const top = rng.range(0, 10);
    const k = rng.range(0.8, 1.08);
    const grd = g.createLinearGradient(x, 0, x + w, 0);
    grd.addColorStop(0, rgba(160 * k, 135 * k, 80 * k));
    grd.addColorStop(0.5, rgba(215 * k, 190 * k, 120 * k));
    grd.addColorStop(1, rgba(150 * k, 125 * k, 72 * k));
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(x, H);
    g.lineTo(x, top + 6);
    g.lineTo(x + w / 2, top);
    g.lineTo(x + w, top + 6);
    g.lineTo(x + w, H);
    g.fill();
    x += w + rng.range(2, 5);
  }
  for (const y of [34, 96]) {
    g.fillStyle = rgba(120, 100, 60);
    g.fillRect(0, y, W, 8);
    g.fillStyle = rgba(190, 165, 105);
    g.fillRect(0, y + 1, W, 3);
  }
  return finish(c);
}

// Thatch (alang-alang): layered straw strokes.
export function thatchTexture() {
  const S = 128;
  const { c, g } = canvas(S, S);
  const rng = new RNG(19);
  g.fillStyle = rgba(150, 125, 80);
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const x = rng.range(0, S);
    const y = rng.range(-10, S);
    const k = rng.range(0.7, 1.2);
    g.strokeStyle = rgba(190 * k, 160 * k, 100 * k, 0.7);
    g.lineWidth = rng.range(0.6, 1.4);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + rng.range(-3, 3), y + rng.range(12, 26));
    g.stroke();
  }
  for (let y = 0; y < S; y += 16) {
    g.fillStyle = 'rgba(60,45,25,0.35)';
    g.fillRect(0, y + 13, S, 3);
  }
  return finish(c);
}

// Shop sign for the warung.
export function signTexture(text = 'WARUNG') {
  const W = 256;
  const H = 64;
  const { c, g } = canvas(W, H);
  g.fillStyle = rgba(245, 240, 225);
  g.fillRect(0, 0, W, H);
  g.strokeStyle = rgba(40, 110, 70);
  g.lineWidth = 6;
  g.strokeRect(3, 3, W - 6, H - 6);
  g.fillStyle = rgba(200, 50, 40);
  g.font = 'bold 40px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, W / 2, H / 2 + 2);
  return finish(c, { repeat: false });
}

// Coconut trunk: weathered grey bark with faint, uneven leaf-scar rings,
// fine vertical cracks and pale lichen. Nearly neutral so the per-vertex
// colour sets the hue (darker at the foot, warmer under the crown).
export function palmTrunkTexture() {
  const W = 128;
  const H = 256;
  const { c, g } = canvas(W, H);
  const rng = new RNG(3);
  g.fillStyle = rgba(178, 170, 156);
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    const l = rng.chance(0.5);
    g.fillStyle = l ? rgba(205, 200, 188, rng.range(0.15, 0.35)) : rgba(130, 122, 110, rng.range(0.1, 0.25));
    g.beginPath();
    g.ellipse(rng.range(0, W), rng.range(0, H), rng.range(6, 22), rng.range(4, 14), 0, 0, Math.PI * 2);
    g.fill();
  }
  // leaf-scar rings: wavy, uneven spacing, a dark groove with a pale lip
  // above it (wrapping in x so the tube has no seam)
  let y = 4;
  while (y < H - 4) {
    const amp = rng.range(1, 3.5);
    const ph = rng.range(0, 6.28);
    const k = rng.int(1, 3);
    const dark = rng.range(0.25, 0.5);
    const ring = (dy, style, w) => {
      g.strokeStyle = style;
      g.lineWidth = w;
      g.beginPath();
      for (let x = 0; x <= W; x += 4) {
        const yy = y + dy + Math.sin((x / W) * Math.PI * 2 * k + ph) * amp;
        if (x === 0) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    };
    ring(0, rgba(105, 96, 84, dark), rng.range(1.2, 2.4));
    ring(-2, rgba(215, 210, 198, dark * 0.7), 1.2);
    y += rng.range(14, 26);
  }
  // vertical cracks
  for (let i = 0; i < 70; i++) {
    const x = rng.range(0, W);
    const y0 = rng.range(0, H);
    g.strokeStyle = rgba(95, 88, 78, rng.range(0.15, 0.4));
    g.lineWidth = rng.range(0.6, 1.4);
    g.beginPath();
    g.moveTo(x, y0);
    g.lineTo(x + rng.range(-1.5, 1.5), y0 + rng.range(6, 26));
    g.stroke();
  }
  // lichen
  for (let i = 0; i < 30; i++) {
    g.fillStyle = rgba(205, 210, 185, rng.range(0.2, 0.45));
    g.beginPath();
    g.ellipse(rng.range(0, W), rng.range(0, H), rng.range(1.5, 5), rng.range(1.5, 4), 0, 0, Math.PI * 2);
    g.fill();
  }
  return finish(c);
}

// Rows of shadow-casting bamboo leaves for the shadow cookies.
export function bambooCookieTexture(seed, size = 256) {
  const { c, g } = canvas(size, size);
  const rng = new RNG(seed);
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#fff';
  const C = size / 2;
  // sprays of narrow leaves inside a soft, lumpy ellipse
  for (let s = 0; s < 90; s++) {
    const a = rng.range(0, Math.PI * 2);
    const rr = Math.sqrt(rng.next()) * 0.42 * size;
    const x0 = C + Math.cos(a) * rr;
    const y0 = C + Math.sin(a) * rr * 0.9;
    const n = rng.int(4, 8);
    const base = rng.range(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const ang = base + rng.range(-1.1, 1.1);
      const len = rng.range(0.05, 0.09) * size;
      g.save();
      g.translate(x0, y0);
      g.rotate(ang);
      g.beginPath();
      g.ellipse(len / 2, 0, len / 2, rng.range(0.006, 0.011) * size, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

// Wet earth / mud for the river banks and bed: speckles, pebbles, roots.
export function mudTexture() {
  const S = 256;
  const { c, g } = canvas(S, S);
  const rng = new RNG(52);
  g.fillStyle = rgba(200, 200, 200);
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 60; i++) {
    const k = rng.range(0.75, 1.15);
    g.fillStyle = rgba(200 * k, 200 * k, 200 * k, 0.35);
    g.beginPath();
    g.ellipse(rng.range(0, S), rng.range(0, S), rng.range(8, 40), rng.range(6, 26), rng.range(0, 3), 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 1600; i++) {
    const k = rng.range(0.55, 1.3);
    g.fillStyle = rgba(200 * k, 200 * k, 200 * k, 0.6);
    g.fillRect(rng.range(0, S), rng.range(0, S), rng.range(1, 2.5), rng.range(1, 2.5));
  }
  for (let i = 0; i < 70; i++) {
    const x = rng.range(0, S);
    const y = rng.range(0, S);
    const r = rng.range(1.5, 4.5);
    g.fillStyle = rgba(120, 120, 120, 0.7);
    g.beginPath();
    g.arc(x + 0.8, y + 0.8, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = rgba(235, 235, 235, 0.9);
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(90,90,90,0.35)';
  for (let i = 0; i < 10; i++) {
    let x = rng.range(0, S);
    let y = rng.range(0, S);
    g.lineWidth = rng.range(0.8, 2);
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += rng.range(-12, 12);
      y += rng.range(-12, 12);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return finish(c);
}
