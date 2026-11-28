export const R_EARTH = 6371008.8;
const RAD = Math.PI / 180;

export function haversine(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Equirectangular projection around a reference point. Accurate enough for a single activity. */
export function localProjection(lon0: number, lat0: number) {
  const kx = Math.cos(lat0 * RAD) * R_EARTH * RAD;
  const ky = R_EARTH * RAD;
  return {
    toXY: (lon: number, lat: number): [number, number] => [(lon - lon0) * kx, (lat - lat0) * ky],
    toLonLat: (x: number, y: number): [number, number] => [lon0 + x / kx, lat0 + y / ky],
  };
}

/** Index of the last element <= v in a non-decreasing array, as a fractional index. */
export function fractionalIndex(arr: ArrayLike<number>, v: number): number {
  const n = arr.length;
  if (v <= arr[0]) return 0;
  if (v >= arr[n - 1]) return n - 1;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= v) lo = mid; else hi = mid;
  }
  const span = arr[hi] - arr[lo];
  return lo + (span > 0 ? (v - arr[lo]) / span : 0);
}

/** Linear interpolation of an array at a fractional index. */
export function at(arr: ArrayLike<number>, fi: number): number {
  const i = Math.floor(fi), f = fi - i;
  if (i >= arr.length - 1) return arr[arr.length - 1];
  return arr[i] + (arr[i + 1] - arr[i]) * f;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
