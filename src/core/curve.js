// A keyed curve through [time, value] pairs. Monotone cubic tangents: it
// eases into every extreme and never swings past a key, so a pose reads as
// it was written. Values may be numbers or arrays (then pass an output).
export function curve(keys) {
  const n = keys.length;
  const size = Array.isArray(keys[0][1]) ? keys[0][1].length : 0;
  const width = size || 1;
  const times = Float64Array.from(keys, (k) => k[0]);
  const v = new Float64Array(n * width);
  const m = new Float64Array(n * width);
  keys.forEach(([, value], i) => {
    for (let c = 0; c < width; c++) v[i * width + c] = size ? value[c] : value;
  });
  const slope = (i, c) => (v[(i + 1) * width + c] - v[i * width + c]) / (times[i + 1] - times[i]);
  for (let c = 0; c < width; c++) {
    for (let i = 1; i < n - 1; i++) {
      const a = slope(i - 1, c), b = slope(i, c);
      if (a * b <= 0) continue;
      const h0 = times[i] - times[i - 1], h1 = times[i + 1] - times[i];
      const w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
      m[i * width + c] = (w0 + w1) / (w0 / a + w1 / b);
    }
  }
  function sample(i, u, h, c) {
    const a = i * width + c, b = a + width;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v[a] + (u3 - 2 * u2 + u) * h * m[a]
      + (3 * u2 - 2 * u3) * v[b] + (u3 - u2) * h * m[b];
  }
  return function at(t, out) {
    let i = 0;
    while (i < n - 2 && t >= times[i + 1]) i++;
    const h = times[i + 1] - times[i];
    const u = Math.min(1, Math.max(0, (t - times[i]) / h));
    if (!size) return sample(i, u, h, 0);
    for (let c = 0; c < size; c++) out[c] = sample(i, u, h, c);
    return out;
  };
}
