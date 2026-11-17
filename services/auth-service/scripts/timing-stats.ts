/**
 * Statistics shared by the in-process harness (tests/security/login-timing.test.ts)
 * and the deployed measurement script, so the two tables can be read side by
 * side (#24). One implementation, because two copies drift: a nearest-rank
 * percentile and an interpolated one disagree by a millisecond or two and the
 * comparison the issue asks for quietly stops meaning anything.
 */

/** Interpolated median: the mean of the two middle values for even counts. */
export function median(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/**
 * Nearest-rank percentile, `floor((p / 100) * n)` clamped to the last index.
 * Deliberately the same formula the harness has always used — changing it here
 * would silently change every number in that harness's report.
 */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

export const minimum = (values: number[]): number =>
  values.length === 0 ? Number.NaN : Math.min(...values);

export const maximum = (values: number[]): number =>
  values.length === 0 ? Number.NaN : Math.max(...values);
