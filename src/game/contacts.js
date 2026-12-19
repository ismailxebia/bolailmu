export function closestSegments(p0x, p0y, p0z, p1x, p1y, p1z, q0x, q0y, q0z, q1x, q1y, q1z) {
  const d1x = p1x - p0x, d1y = p1y - p0y, d1z = p1z - p0z;
  const d2x = q1x - q0x, d2y = q1y - q0y, d2z = q1z - q0z;
  const rx = p0x - q0x, ry = p0y - q0y, rz = p0z - q0z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s = 0, t = 0;
  if (a <= 1e-8 && e <= 1e-8) {
    s = 0;
    t = 0;
  } else if (a <= 1e-8) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-8) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > 1e-8 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  const ax = p0x + d1x * s, ay = p0y + d1y * s, az = p0z + d1z * s;
  const bx = q0x + d2x * t, by = q0y + d2y * t, bz = q0z + d2z * t;
  const dx = ax - bx, dy = ay - by, dz = az - bz;
  return { s, t, distSq: dx * dx + dy * dy + dz * dz, ax, ay, az, bx, by, bz };
}

export function copyCapsules(src, out = []) {
  out.length = src.length;
  for (let i = 0; i < src.length; i++) Object.assign(out[i] ??= {}, src[i]);
  return out;
}

export function interpolateCapsules(a, b, t, out = []) {
  out.length = b.length;
  const u = 1 - t;
  for (let i = 0; i < b.length; i++) {
    const A = a[i] || b[i], B = b[i];
    const c = out[i] ??= {};
    c.ax = A.ax * u + B.ax * t; c.ay = A.ay * u + B.ay * t; c.az = A.az * u + B.az * t;
    c.bx = A.bx * u + B.bx * t; c.by = A.by * u + B.by * t; c.bz = A.bz * u + B.bz * t;
    c.r = B.r; c.zone = B.zone; c.side = B.side;
  }
  return out;
}

export function sweepCapsules(a0, a1, b0, b1) {
  const aa = [], bb = [];
  const at = (t) => {
    interpolateCapsules(a0, a1, t, aa);
    interpolateCapsules(b0, b1, t, bb);
    const A = aa[0], B = bb[0];
    const hit = closestSegments(A.ax, A.ay, A.az, A.bx, A.by, A.bz, B.ax, B.ay, B.az, B.bx, B.by, B.bz);
    const radius = A.r + B.r;
    return hit.distSq <= radius * radius ? hit : null;
  };
  const initial = at(0);
  if (initial) return { ...initial, s: 0 };
  let previous = 0;
  for (let i = 1; i <= 6; i++) {
    const t = i / 6;
    if (!at(t)) {
      previous = t;
      continue;
    }
    let lo = previous, hi = t;
    for (let k = 0; k < 5; k++) {
      const mid = (lo + hi) * 0.5;
      if (at(mid)) hi = mid;
      else lo = mid;
    }
    return { ...at(hi), s: hi };
  }
  return null;
}
