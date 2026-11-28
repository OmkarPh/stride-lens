/** Centered moving average (zero-phase) with shrinking window at the edges. */
export function movingAverage(src: ArrayLike<number>, window: number): Float64Array {
  const n = src.length, half = Math.max(0, Math.floor(window / 2));
  const out = new Float64Array(n);
  if (half === 0) { for (let i = 0; i < n; i++) out[i] = src[i]; return out; }
  // prefix sums for O(n)
  const ps = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) ps[i + 1] = ps[i] + src[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n - 1, i + half);
    out[i] = (ps[b + 1] - ps[a]) / (b - a + 1);
  }
  return out;
}

export function median(src: ArrayLike<number>, window: number): Float64Array {
  const n = src.length, half = Math.floor(window / 2);
  const out = new Float64Array(n);
  const buf: number[] = [];
  for (let i = 0; i < n; i++) {
    buf.length = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) buf.push(src[j]);
    buf.sort((a, b) => a - b);
    out[i] = buf[buf.length >> 1];
  }
  return out;
}

/** Forward then backward exponential filter: smooth without lag (future is known). */
export function zeroPhaseExp(src: ArrayLike<number>, alpha: number): Float64Array {
  const n = src.length, out = new Float64Array(n);
  if (!n) return out;
  out[0] = src[0];
  for (let i = 1; i < n; i++) out[i] = out[i - 1] + alpha * (src[i] - out[i - 1]);
  for (let i = n - 2; i >= 0; i--) out[i] = out[i + 1] + alpha * (out[i] - out[i + 1]);
  return out;
}

/** Remove 2π jumps so the angle series is continuous. Radians. */
export function unwrap(angles: ArrayLike<number>): Float64Array {
  const out = new Float64Array(angles.length);
  let offset = 0;
  for (let i = 0; i < angles.length; i++) {
    if (i > 0) {
      const d = angles[i] + offset - out[i - 1];
      if (d > Math.PI) offset -= 2 * Math.PI;
      else if (d < -Math.PI) offset += 2 * Math.PI;
    }
    out[i] = angles[i] + offset;
  }
  return out;
}

/** Running max over [i-half, i+half]. */
export function runningMax(src: ArrayLike<number>, half: number): Float64Array {
  const n = src.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = -Infinity;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) if (src[j] > m) m = src[j];
    out[i] = m;
  }
  return out;
}
