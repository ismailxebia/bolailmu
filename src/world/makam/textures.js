import * as THREE from 'three';
import { RNG } from '../../core/random.js';

// Canvas textures for the abandoned village (no image assets).

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') };
}

function finish(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const rgba = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

// Leaf atlas: 8 slots side by side, each a leaf drawn from its base (top of
// the canvas) to its tip (bottom), midrib down the centre of the slot. Used
// with addLeaf(..., { vFlip: true, u0, u1 }).
export const LEAF = { KAMBOJA: 0, CROTON_A: 1, CROTON_B: 2, CROTON_C: 3, CORDYLINE: 4, FERN: 5, DRY: 6, KAMBOJA_OLD: 7 };
export const LEAF_SLOTS = 8;

export function leafAtlasTexture() {
  const SW = 128;
  const H = 512;
  const { c, g } = canvas(SW * LEAF_SLOTS, H);
  const rng = new RNG(5150);

  // outline path of a leaf in slot k: half width profile w(t) (0..1 of the
  // half slot), t = 0 at the base, 1 at the tip
  const outline = (k, prof, y0 = 6, y1 = H - 4) => {
    const cx = k * SW + SW / 2;
    const hw = SW / 2 - 3;
    g.beginPath();
    const N = 60;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = y0 + (y1 - y0) * t;
      const x = cx - prof(t) * hw;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    for (let i = N; i >= 0; i--) {
      const t = i / N;
      g.lineTo(cx + prof(t) * hw, y0 + (y1 - y0) * t);
    }
    g.closePath();
    return { cx, hw, y0, y1 };
  };
  const clipSlot = (k, prof, paint, y0, y1) => {
    g.save();
    const o = outline(k, prof, y0, y1);
    g.clip();
    paint(o);
    g.restore();
  };
  const veins = (o, { col, mid, n, angle = 0.9, width = 1.2, curve = 0.25, reach = 0.95, prof }) => {
    // midrib
    g.strokeStyle = mid;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(o.cx, o.y0);
    g.lineTo(o.cx, o.y1);
    g.stroke();
    g.strokeStyle = col;
    g.lineWidth = width;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const y = o.y0 + (o.y1 - o.y0) * t;
      const w = (prof ? prof(t) : 1) * o.hw * reach;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(o.cx, y);
        g.quadraticCurveTo(o.cx + s * w * 0.5, y + w * Math.cos(angle) * 0.5, o.cx + s * w, y + w * Math.cos(angle) * (1 + curve));
        g.stroke();
      }
    }
  };

  // ---- 0: kamboja (frangipani) leaf: obovate, acuminate tip, the lateral
  // veins run almost straight out and join a vein along the margin
  const kambojaProf = (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.85) * (t > 0.9 ? 1 - (t - 0.9) * 4 : 1);
  const kamboja = (k, base, tip, vein) =>
    clipSlot(k, kambojaProf, (o) => {
      const grd = g.createLinearGradient(o.cx - o.hw, 0, o.cx + o.hw, 0);
      grd.addColorStop(0, base);
      grd.addColorStop(0.5, tip);
      grd.addColorStop(1, base);
      g.fillStyle = grd;
      g.fillRect(k * SW, 0, SW, H);
      veins(o, { col: vein, mid: vein, n: 26, angle: 1.35, width: 1.3, curve: 0.1, prof: kambojaProf, reach: 0.93 });
      // marginal vein
      g.strokeStyle = vein;
      g.lineWidth = 1;
      for (const s of [-1, 1]) {
        g.beginPath();
        for (let i = 0; i <= 40; i++) {
          const t = i / 40;
          const x = o.cx + s * kambojaProf(t) * o.hw * 0.9;
          const y = o.y0 + (o.y1 - o.y0) * t;
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
      // glossy sheen and a few blemishes
      for (let i = 0; i < 18; i++) {
        g.fillStyle = `rgba(60,40,20,${rng.range(0.05, 0.18)})`;
        g.beginPath();
        g.arc(o.cx + rng.range(-o.hw, o.hw) * 0.7, rng.range(o.y0 + 40, o.y1 - 20), rng.range(1.5, 5), 0, Math.PI * 2);
        g.fill();
      }
    });
  kamboja(LEAF.KAMBOJA, rgba(46, 86, 38), rgba(78, 122, 54), rgba(150, 178, 106, 0.85));
  kamboja(LEAF.KAMBOJA_OLD, rgba(150, 140, 50), rgba(196, 180, 72), rgba(214, 200, 120, 0.85));

  // ---- 1..3: puring (croton): narrow lanceolate leaves, variegated
  const crotonProf = (t) => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.85)), 0.9) * 0.82;
  clipSlot(LEAF.CROTON_A, crotonProf, (o) => {
    g.fillStyle = rgba(38, 78, 34);
    g.fillRect(o.cx - SW, 0, SW * 2, H);
    veins(o, { col: rgba(232, 200, 52, 0.95), mid: rgba(240, 210, 60), n: 14, angle: 0.75, width: 3, prof: crotonProf });
    for (let i = 0; i < 70; i++) {
      g.fillStyle = rgba(238, 206, 60, rng.range(0.6, 1));
      g.beginPath();
      g.arc(o.cx + rng.range(-o.hw, o.hw) * 0.8, rng.range(o.y0, o.y1), rng.range(1.5, 5), 0, Math.PI * 2);
      g.fill();
    }
  });
  clipSlot(LEAF.CROTON_B, crotonProf, (o) => {
    const grd = g.createLinearGradient(0, o.y0, 0, o.y1);
    grd.addColorStop(0, rgba(150, 30, 26));
    grd.addColorStop(0.45, rgba(214, 96, 34));
    grd.addColorStop(1, rgba(232, 168, 52));
    g.fillStyle = grd;
    g.fillRect(o.cx - SW, 0, SW * 2, H);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rgba(rng.range(60, 110), rng.range(70, 100), 30, rng.range(0.3, 0.7));
      g.beginPath();
      g.ellipse(o.cx + rng.range(-o.hw, o.hw), rng.range(o.y0, o.y1), rng.range(4, 14), rng.range(6, 20), 0, 0, Math.PI * 2);
      g.fill();
    }
    veins(o, { col: rgba(120, 20, 24, 0.9), mid: rgba(110, 16, 20), n: 14, angle: 0.75, width: 2.4, prof: crotonProf });
  });
  clipSlot(LEAF.CROTON_C, crotonProf, (o) => {
    const grd = g.createLinearGradient(o.cx - o.hw, 0, o.cx + o.hw, 0);
    grd.addColorStop(0, rgba(52, 96, 36));
    grd.addColorStop(0.3, rgba(226, 196, 58));
    grd.addColorStop(0.5, rgba(240, 214, 82));
    grd.addColorStop(0.7, rgba(226, 196, 58));
    grd.addColorStop(1, rgba(52, 96, 36));
    g.fillStyle = grd;
    g.fillRect(o.cx - SW, 0, SW * 2, H);
    veins(o, { col: rgba(200, 70, 40, 0.75), mid: rgba(196, 52, 34), n: 14, angle: 0.75, width: 2, prof: crotonProf });
  });

  // ---- 4: hanjuang (Cordyline): long strap leaf, wine red with pink edges
  const cordProf = (t) => (t < 0.08 ? 0.35 + t * 6 : 0.83) * (t > 0.8 ? Math.max(0.02, 1 - (t - 0.8) * 5) : 1);
  clipSlot(LEAF.CORDYLINE, cordProf, (o) => {
    const grd = g.createLinearGradient(o.cx - o.hw, 0, o.cx + o.hw, 0);
    grd.addColorStop(0, rgba(214, 60, 92));
    grd.addColorStop(0.16, rgba(120, 22, 46));
    grd.addColorStop(0.5, rgba(84, 18, 38));
    grd.addColorStop(0.84, rgba(120, 22, 46));
    grd.addColorStop(1, rgba(214, 60, 92));
    g.fillStyle = grd;
    g.fillRect(o.cx - SW, 0, SW * 2, H);
    g.strokeStyle = 'rgba(40,0,14,0.35)';
    g.lineWidth = 1;
    for (let x = -o.hw; x <= o.hw; x += 5) {
      g.beginPath();
      g.moveTo(o.cx + x, o.y0);
      g.lineTo(o.cx + x * 0.2, o.y1);
      g.stroke();
    }
    g.strokeStyle = rgba(170, 70, 90);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(o.cx, o.y0);
    g.lineTo(o.cx, o.y1);
    g.stroke();
  });

  // ---- 5: fern frond (pakis): rachis + pinnae, shortening to the tip
  {
    const k = LEAF.FERN;
    const cx = k * SW + SW / 2;
    const hw = SW / 2 - 2;
    g.strokeStyle = rgba(96, 110, 52);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx, 4);
    g.lineTo(cx, H - 4);
    g.stroke();
    const n = 30;
    for (let i = 2; i < n; i++) {
      const t = i / n;
      const y = 4 + (H - 8) * t;
      const L = hw * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.7) * (0.92 + rng.range(-0.06, 0.06));
      for (const s of [-1, 1]) {
        const shade = rng.range(0.85, 1.1);
        g.fillStyle = rgba(74 * shade, 124 * shade, 44 * shade);
        g.beginPath();
        g.moveTo(cx, y);
        g.quadraticCurveTo(cx + s * L * 0.5, y - 9, cx + s * L, y + 6);
        g.quadraticCurveTo(cx + s * L * 0.55, y + 8, cx, y + 7);
        g.fill();
        // pinnule notches
        g.strokeStyle = 'rgba(30,60,20,0.5)';
        g.lineWidth = 1;
        for (let q = 1; q < 5; q++) {
          const xx = cx + (s * L * q) / 5;
          g.beginPath();
          g.moveTo(xx, y - 4 + q);
          g.lineTo(xx + s * 2, y + 6);
          g.stroke();
        }
      }
    }
  }

  // ---- 6: dry, torn leaf (litter caught on stems and roofs)
  clipSlot(LEAF.DRY, kambojaProf, (o) => {
    const grd = g.createLinearGradient(0, o.y0, 0, o.y1);
    grd.addColorStop(0, rgba(128, 88, 46));
    grd.addColorStop(1, rgba(166, 120, 64));
    g.fillStyle = grd;
    g.fillRect(o.cx - SW, 0, SW * 2, H);
    veins(o, { col: rgba(92, 60, 30, 0.8), mid: rgba(84, 54, 28), n: 20, angle: 1.3, width: 1.2, prof: kambojaProf });
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.arc(o.cx + rng.range(-1, 1) * o.hw, rng.range(o.y0 + 30, o.y1), rng.range(5, 16), 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  });

  const t = finish(c);
  t.premultiplyAlpha = false;
  return t;
}

// Weathered sign board for the cemetery gate ("MAKAM"), flaking paint.
export function signBoardTexture(text = 'MAKAM') {
  const W = 512;
  const H = 128;
  const { c, g } = canvas(W, H);
  const rng = new RNG(808);
  g.fillStyle = rgba(36, 70, 58);
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rgba(rng.range(80, 140), rng.range(70, 110), rng.range(50, 80), rng.range(0.1, 0.5));
    g.fillRect(rng.range(0, W), rng.range(0, H), rng.range(1, 6), rng.range(1, 3));
  }
  g.fillStyle = rgba(226, 222, 204, 0.92);
  g.font = 'bold 86px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, W / 2, H / 2 + 4);
  // flaked paint and rust bleeding from the bolts
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 160; i++) {
    g.fillStyle = rgba(140, 96, 50, rng.range(0.22, 0.55));
    g.beginPath();
    g.ellipse(rng.range(0, W), rng.range(0, H), rng.range(2, 12), rng.range(1, 5), rng.range(0, 3), 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  for (const x of [22, W - 22]) {
    const grd = g.createLinearGradient(0, H / 2, 0, H);
    grd.addColorStop(0, 'rgba(132,80,34,0.6)');
    grd.addColorStop(1, 'rgba(132,80,34,0)');
    g.fillStyle = grd;
    g.fillRect(x - 3, H / 2, 6, H / 2);
    g.fillStyle = rgba(60, 40, 30);
    g.beginPath();
    g.arc(x, H / 2, 5, 0, Math.PI * 2);
    g.fill();
  }
  return finish(c);
}

// Kamboja bark: smooth pale grey, wrinkled in rings where the branch bends,
// lichen blotches. One repeat = one tube circumference x ~0.6 m.
export function kambojaBarkTexture() {
  const W = 128;
  const H = 256;
  const { c, g } = canvas(W, H);
  const rng = new RNG(272);
  g.fillStyle = rgba(150, 148, 138);
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    const k = rng.range(0.85, 1.12);
    g.fillStyle = rgba(150 * k, 148 * k, 138 * k, 0.35);
    g.beginPath();
    g.ellipse(rng.range(0, W), rng.range(0, H), rng.range(3, 14), rng.range(2, 8), 0, 0, Math.PI * 2);
    g.fill();
  }
  // ring wrinkles
  for (let i = 0; i < 26; i++) {
    const y = rng.range(0, H);
    g.strokeStyle = rgba(90, 88, 80, rng.range(0.15, 0.4));
    g.lineWidth = rng.range(0.8, 2);
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, y + Math.sin(x * 0.15 + i) * 1.5);
    g.stroke();
  }
  // leaf scars and lichen
  for (let i = 0; i < 40; i++) {
    const x = rng.range(0, W);
    const y = rng.range(0, H);
    g.fillStyle = rng.chance(0.6) ? rgba(196, 200, 172, rng.range(0.3, 0.7)) : rgba(100, 112, 70, rng.range(0.3, 0.6));
    g.beginPath();
    g.ellipse(x, y, rng.range(2, 9), rng.range(2, 7), rng.range(0, 3), 0, Math.PI * 2);
    g.fill();
  }
  return finish(c, { repeat: true });
}

// Kelambu: thin white cotton left for years over a tomb. Yellowed, the weave
// just visible, brown tide marks where rain soaked through, clusters of black
// mildew, and rips that run up from the hem (alpha). One metre of cloth per
// repeat across (u), the full drop down (v = 0 at the top, flipY off).
export function kelambuTexture() {
  const W = 256;
  const H = 512;
  const { c, g } = canvas(W, H);
  const rng = new RNG(8123);
  g.fillStyle = rgba(236, 229, 212);
  g.fillRect(0, 0, W, H);
  // weave
  for (let x = 0; x < W; x += 2) {
    g.fillStyle = rgba(120, 110, 90, rng.range(0.02, 0.07));
    g.fillRect(x, 0, 1, H);
  }
  for (let y = 0; y < H; y += 2) {
    g.fillStyle = rgba(120, 110, 90, rng.range(0.015, 0.05));
    g.fillRect(0, y, W, 1);
  }
  // long vertical folds that hold dust
  for (let i = 0; i < 9; i++) {
    const x = rng.range(0, W);
    const gr = g.createLinearGradient(x - 14, 0, x + 14, 0);
    gr.addColorStop(0, rgba(150, 135, 105, 0));
    gr.addColorStop(0.5, rgba(150, 135, 105, rng.range(0.08, 0.18)));
    gr.addColorStop(1, rgba(150, 135, 105, 0));
    g.fillStyle = gr;
    for (const dx of [0, -W, W]) g.fillRect(x - 14 + dx, 0, 28, H);
  }
  // tide marks: soaked patches with a darker dried edge
  for (let i = 0; i < 14; i++) {
    const x = rng.range(0, W);
    const y = rng.range(H * 0.15, H);
    const r = rng.range(14, 48);
    for (const dx of [0, -W, W]) {
      g.fillStyle = rgba(175, 145, 95, rng.range(0.1, 0.2));
      g.beginPath();
      for (let k = 0; k <= 18; k++) {
        const a = (k / 18) * Math.PI * 2;
        const rr = r * (0.75 + 0.35 * Math.sin(a * 3 + i) * rng.range(0.6, 1));
        g.lineTo(x + dx + Math.cos(a) * rr, y + Math.sin(a) * rr * 1.4);
      }
      g.fill();
      g.strokeStyle = rgba(120, 88, 50, 0.28);
      g.lineWidth = 1.6;
      g.stroke();
    }
  }
  // mildew: clusters of black-green specks
  for (let i = 0; i < 10; i++) {
    const cx = rng.range(0, W);
    const cy = rng.range(H * 0.3, H);
    const n = rng.int(30, 90);
    for (let k = 0; k < n; k++) {
      const a = rng.range(0, Math.PI * 2);
      const d = Math.abs(rng.signed()) * rng.range(4, 26);
      g.fillStyle = rgba(40, 46, 32, rng.range(0.25, 0.6));
      const px = (cx + Math.cos(a) * d + W) % W;
      g.fillRect(px, cy + Math.sin(a) * d * 1.3, rng.range(1, 3), rng.range(1, 3));
    }
  }
  // dirt rising from the hem
  const hem = g.createLinearGradient(0, H * 0.55, 0, H);
  hem.addColorStop(0, rgba(110, 92, 64, 0));
  hem.addColorStop(1, rgba(110, 92, 64, 0.55));
  g.fillStyle = hem;
  g.fillRect(0, H * 0.55, W, H * 0.45);
  // rips up from the hem and a few holes (cut out of the alpha)
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  for (let i = 0; i < 2; i++) {
    const x = (i + rng.range(0.2, 0.8)) * (W / 2);
    const top = rng.range(H * 0.62, H * 0.86);
    const w0 = rng.range(3, 8);
    g.beginPath();
    g.moveTo(x - w0, H + 2);
    let px = x - w0;
    for (let y = H; y > top; y -= 10) {
      px += rng.range(-3, 3);
      g.lineTo(px + (w0 * (y - top)) / (H - top) * 0.2, y);
    }
    g.lineTo(x + rng.range(-3, 3), top - rng.range(4, 20));
    px = x + w0;
    for (let y = top; y <= H; y += 10) {
      px += rng.range(-3, 3);
      g.lineTo(px, y);
    }
    g.lineTo(x + w0, H + 2);
    g.fill();
  }
  for (let i = 0; i < 3; i++) {
    const x = rng.range(0, W);
    const y = rng.range(H * 0.35, H * 0.9);
    const r = rng.range(3, 8);
    g.beginPath();
    for (let k = 0; k <= 9; k++) {
      const a = (k / 9) * Math.PI * 2;
      g.lineTo(x + Math.cos(a) * r * rng.range(0.5, 1.3), y + Math.sin(a) * r * rng.range(0.6, 1.6));
    }
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  const t = finish(c);
  t.wrapS = THREE.RepeatWrapping;
  t.flipY = false;
  return t;
}
