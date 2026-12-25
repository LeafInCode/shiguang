export type GrowthMetric = 'weight' | 'height' | 'head';
export type BabySex = 'boy' | 'girl';

export interface PercentilePoint {
  month: number;
  p3: number;
  p15: number;
  p50: number;
  p85: number;
  p97: number;
}

export const METRIC_META: Record<
  GrowthMetric,
  { label: string; unit: string; min: number; max: number; step: number; placeholder: string }
> = {
  weight: { label: '体重', unit: 'kg', min: 1.5, max: 16, step: 0.1, placeholder: '如 6.4' },
  height: { label: '身高', unit: 'cm', min: 40, max: 90, step: 0.5, placeholder: '如 61.5' },
  head: { label: '头围', unit: 'cm', min: 30, max: 52, step: 0.1, placeholder: '如 40.5' },
};

// WHO Child Growth Standards (0–12 months simplified reference points)
export const WHO_STANDARDS: Record<BabySex, Record<GrowthMetric, PercentilePoint[]>> = {
  boy: {
    weight: [
      { month: 0, p3: 2.5, p15: 2.9, p50: 3.3, p85: 3.9, p97: 4.3 },
      { month: 1, p3: 3.4, p15: 3.9, p50: 4.5, p85: 5.1, p97: 5.7 },
      { month: 2, p3: 4.4, p15: 4.9, p50: 5.6, p85: 6.3, p97: 7.0 },
      { month: 3, p3: 5.1, p15: 5.7, p50: 6.4, p85: 7.2, p97: 7.9 },
      { month: 4, p3: 5.6, p15: 6.2, p50: 7.0, p85: 7.8, p97: 8.6 },
      { month: 5, p3: 6.1, p15: 6.7, p50: 7.5, p85: 8.4, p97: 9.2 },
      { month: 6, p3: 6.4, p15: 7.1, p50: 7.9, p85: 8.8, p97: 9.7 },
      { month: 8, p3: 7.0, p15: 7.7, p50: 8.6, p85: 9.6, p97: 10.5 },
      { month: 10, p3: 7.5, p15: 8.2, p50: 9.2, p85: 10.2, p97: 11.2 },
      { month: 12, p3: 7.8, p15: 8.6, p50: 9.6, p85: 10.8, p97: 11.8 },
    ],
    height: [
      { month: 0, p3: 46.3, p15: 47.9, p50: 49.9, p85: 51.8, p97: 53.4 },
      { month: 1, p3: 51.1, p15: 52.7, p50: 54.7, p85: 56.7, p97: 58.4 },
      { month: 2, p3: 54.7, p15: 56.4, p50: 58.4, p85: 60.5, p97: 62.2 },
      { month: 3, p3: 57.6, p15: 59.3, p50: 61.4, p85: 63.5, p97: 65.3 },
      { month: 4, p3: 60.0, p15: 61.7, p50: 63.9, p85: 66.0, p97: 67.8 },
      { month: 5, p3: 61.9, p15: 63.7, p50: 65.9, p85: 68.1, p97: 69.9 },
      { month: 6, p3: 63.6, p15: 65.4, p50: 67.6, p85: 69.8, p97: 71.6 },
      { month: 8, p3: 66.5, p15: 68.3, p50: 70.6, p85: 72.9, p97: 74.7 },
      { month: 10, p3: 69.0, p15: 70.9, p50: 73.3, p85: 75.6, p97: 77.6 },
      { month: 12, p3: 71.3, p15: 73.3, p50: 75.7, p85: 78.2, p97: 80.2 },
    ],
    head: [
      { month: 0, p3: 32.1, p15: 33.1, p50: 34.5, p85: 35.8, p97: 36.9 },
      { month: 1, p3: 35.1, p15: 36.1, p50: 37.3, p85: 38.5, p97: 39.5 },
      { month: 2, p3: 36.9, p15: 37.9, p50: 39.1, p85: 40.3, p97: 41.3 },
      { month: 3, p3: 38.3, p15: 39.3, p50: 40.5, p85: 41.7, p97: 42.7 },
      { month: 4, p3: 39.4, p15: 40.4, p50: 41.6, p85: 42.8, p97: 43.9 },
      { month: 5, p3: 40.3, p15: 41.3, p50: 42.6, p85: 43.8, p97: 44.8 },
      { month: 6, p3: 41.0, p15: 42.1, p50: 43.3, p85: 44.6, p97: 45.6 },
      { month: 8, p3: 42.2, p15: 43.3, p50: 44.5, p85: 45.8, p97: 46.9 },
      { month: 10, p3: 43.0, p15: 44.1, p50: 45.4, p85: 46.7, p97: 47.8 },
      { month: 12, p3: 43.6, p15: 44.8, p50: 46.1, p85: 47.4, p97: 48.5 },
    ],
  },
  girl: {
    weight: [
      { month: 0, p3: 2.4, p15: 2.8, p50: 3.2, p85: 3.7, p97: 4.2 },
      { month: 1, p3: 3.2, p15: 3.6, p50: 4.2, p85: 4.8, p97: 5.4 },
      { month: 2, p3: 4.0, p15: 4.5, p50: 5.1, p85: 5.8, p97: 6.5 },
      { month: 3, p3: 4.6, p15: 5.1, p50: 5.8, p85: 6.6, p97: 7.4 },
      { month: 4, p3: 5.1, p15: 5.6, p50: 6.4, p85: 7.3, p97: 8.1 },
      { month: 5, p3: 5.5, p15: 6.1, p50: 6.9, p85: 7.8, p97: 8.7 },
      { month: 6, p3: 5.8, p15: 6.4, p50: 7.3, p85: 8.2, p97: 9.2 },
      { month: 8, p3: 6.3, p15: 7.0, p50: 7.9, p85: 9.0, p97: 10.0 },
      { month: 10, p3: 6.8, p15: 7.5, p50: 8.5, p85: 9.6, p97: 10.7 },
      { month: 12, p3: 7.1, p15: 7.9, p50: 8.9, p85: 10.1, p97: 11.3 },
    ],
    height: [
      { month: 0, p3: 45.6, p15: 47.2, p50: 49.1, p85: 51.1, p97: 52.7 },
      { month: 1, p3: 50.0, p15: 51.7, p50: 53.7, p85: 55.7, p97: 57.4 },
      { month: 2, p3: 53.2, p15: 55.0, p50: 57.1, p85: 59.2, p97: 60.9 },
      { month: 3, p3: 55.8, p15: 57.7, p50: 59.8, p85: 62.0, p97: 63.8 },
      { month: 4, p3: 58.0, p15: 59.9, p50: 62.1, p85: 64.3, p97: 66.2 },
      { month: 5, p3: 59.9, p15: 61.8, p50: 64.0, p85: 66.3, p97: 68.2 },
      { month: 6, p3: 61.5, p15: 63.5, p50: 65.7, p85: 68.0, p97: 70.0 },
      { month: 8, p3: 64.3, p15: 66.3, p50: 68.7, p85: 71.1, p97: 73.2 },
      { month: 10, p3: 66.8, p15: 69.0, p50: 71.5, p85: 73.9, p97: 76.1 },
      { month: 12, p3: 69.2, p15: 71.4, p50: 74.0, p85: 76.6, p97: 78.9 },
    ],
    head: [
      { month: 0, p3: 31.7, p15: 32.7, p50: 33.9, p85: 35.1, p97: 36.1 },
      { month: 1, p3: 34.3, p15: 35.3, p50: 36.5, p85: 37.8, p97: 38.8 },
      { month: 2, p3: 36.0, p15: 37.0, p50: 38.3, p85: 39.5, p97: 40.5 },
      { month: 3, p3: 37.2, p15: 38.2, p50: 39.5, p85: 40.8, p97: 41.9 },
      { month: 4, p3: 38.2, p15: 39.3, p50: 40.6, p85: 41.9, p97: 43.0 },
      { month: 5, p3: 39.0, p15: 40.1, p50: 41.5, p85: 42.8, p97: 43.9 },
      { month: 6, p3: 39.7, p15: 40.8, p50: 42.2, p85: 43.5, p97: 44.6 },
      { month: 8, p3: 40.8, p15: 42.0, p50: 43.4, p85: 44.7, p97: 45.9 },
      { month: 10, p3: 41.6, p15: 42.8, p50: 44.2, p85: 45.6, p97: 46.8 },
      { month: 12, p3: 42.2, p15: 43.5, p50: 44.9, p85: 46.3, p97: 47.5 },
    ],
  },
};

export function interpolatePercentile(
  points: PercentilePoint[],
  month: number,
  key: keyof Omit<PercentilePoint, 'month'>
): number {
  if (month <= points[0].month) return points[0][key];
  if (month >= points[points.length - 1].month) return points[points.length - 1][key];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (month >= a.month && month <= b.month) {
      const t = (month - a.month) / (b.month - a.month);
      return a[key] + t * (b[key] - a[key]);
    }
  }
  return points[0][key];
}

export function describeGrowthBand(points: PercentilePoint[], month: number, value: number): string {
  const p3 = interpolatePercentile(points, month, 'p3');
  const p15 = interpolatePercentile(points, month, 'p15');
  const p50 = interpolatePercentile(points, month, 'p50');
  const p85 = interpolatePercentile(points, month, 'p85');
  const p97 = interpolatePercentile(points, month, 'p97');

  if (value < p3) return '低于 P3（建议随访儿保医生确认趋势）';
  if (value < p15) return '位于 P3–P15 偏低区间（关注连续增长曲线）';
  if (value <= p85) return value <= p50 ? '位于 P15–P50 理想区间' : '位于 P50–P85 理想区间';
  if (value <= p97) return '位于 P85–P97 偏高区间（留意喂养节奏）';
  return '高于 P97（结合家族遗传与儿保评估）';
}

/**
 * Standard normal cumulative distribution function approximation (Abramowitz & Stegun).
 */
function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const prob =
    d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - prob : prob;
}

/**
 * Estimates WHO Z-score and percentile from P3/P50/P97 LMS reference spread.
 */
export function estimateZScoreAndPercentile(
  points: PercentilePoint[],
  month: number,
  value: number
): { zScore: number; percentile: number } {
  const p3 = interpolatePercentile(points, month, 'p3');
  const p50 = interpolatePercentile(points, month, 'p50');
  const p97 = interpolatePercentile(points, month, 'p97');
  // P97 - P50 ~= 1.881 SD, P50 - P3 ~= 1.881 SD (asymmetric skew handling)
  const sd =
    value >= p50
      ? Math.max(0.01, (p97 - p50) / 1.881)
      : Math.max(0.01, (p50 - p3) / 1.881);
  const rawZ = (value - p50) / sd;
  const zScore = Math.max(-4, Math.min(4, Number(rawZ.toFixed(2))));
  const percentile = Math.min(99, Math.max(1, Math.round(normalCdf(zScore) * 100)));
  return { zScore, percentile };
}

