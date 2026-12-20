import { mean, median, percentile, round, stdDev } from '../utils/math.js';
import type { MetricUnit, MetricValue, ScenarioIterationResult, ScenarioSummaryStats } from '../types/index.js';

export interface MetricSeries {
  name: string;
  unit: MetricUnit;
  values: number[];
  reliability: MetricValue['reliability'];
  reliabilities: MetricValue['reliability'][];
  collectionMethod: string;
  limitation?: string;
}

export function extractMetricSeries(iterations: ScenarioIterationResult[], metricName: string): MetricSeries | null {
  const matching: MetricValue[] = [];
  for (const it of iterations) {
    if (!it.success) continue;
    for (const m of it.metrics) {
      if (m.name === metricName) matching.push(m);
    }
  }
  if (matching.length === 0) return null;
  const first = matching[0] as MetricValue;
  const values = matching.map((m) => m.value).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  // if units/method differ, keep first but note limitation
  const unitMismatch = matching.some((m) => m.unit !== first.unit);
  const methodMismatch = matching.some((m) => m.collectionMethod !== first.collectionMethod);
  const limitationParts = [first.limitation].filter(Boolean) as string[];
  if (unitMismatch) limitationParts.push('Mixed units detected across iterations; comparison may be invalid.');
  if (methodMismatch) limitationParts.push('Mixed collection methods detected across iterations.');
  const reliabilities = matching.map((m) => m.reliability);
  return {
    name: metricName,
    unit: first.unit,
    values,
    reliability: first.reliability,
    reliabilities,
    collectionMethod: first.collectionMethod,
    ...(limitationParts.length ? { limitation: limitationParts.join(' ') } : {}),
  };
}

export function summarizeSeries(series: MetricSeries): ScenarioSummaryStats {
  const values = series.values;
  return {
    metricName: series.name,
    unit: series.unit,
    count: values.length,
    min: values.length ? round(Math.min(...values), 4) : null,
    max: values.length ? round(Math.max(...values), 4) : null,
    mean: values.length ? round(mean(values) as number, 4) : null,
    median: values.length ? round(median(values) as number, 4) : null,
    p75: values.length ? round(percentile(values, 75) as number, 4) : null,
    p90: values.length ? round(percentile(values, 90) as number, 4) : null,
    p95: values.length ? round(percentile(values, 95) as number, 4) : null,
    stdDev: values.length ? round(stdDev(values) as number, 4) : null,
    reliability: series.reliability,
    collectionMethod: series.collectionMethod,
    ...(series.limitation ? { limitation: series.limitation } : {}),
  };
}

function reliabilityRank(r: string): number {
  return r === 'high' ? 3 : r === 'medium' ? 2 : r === 'estimated' ? 1 : 0;
}
function worstReliability(values: string[]): MetricValue['reliability'] {
  if (values.length === 0) return 'low';
  return values.reduce((w, r) => reliabilityRank(r) < reliabilityRank(w) ? r : w, values[0]!) as MetricValue['reliability'];
}

export function summarizeMetric(iterations: ScenarioIterationResult[], metricName: string): ScenarioSummaryStats | null {
  const series = extractMetricSeries(iterations, metricName);
  if (!series) return null;
  const summary = summarizeSeries(series);
  // Use lowest reliability seen across iterations for this metric.
  summary.reliability = worstReliability(series.reliabilities);
  return summary;
}

export function listMetricNames(iterations: ScenarioIterationResult[]): string[] {
  const names = new Set<string>();
  for (const it of iterations) {
    if (!it.success) continue;
    for (const m of it.metrics) names.add(m.name);
  }
  return [...names].sort();
}

export function percentChange(baseline: number, optimized: number): number | null {
  if (baseline === 0) return null;
  return ((optimized - baseline) / Math.abs(baseline)) * 100;
}

export function percentImprovementLowerIsBetter(baseline: number, optimized: number): number | null {
  if (baseline === 0) return null;
  return ((baseline - optimized) / Math.abs(baseline)) * 100;
}

// Bootstrap confidence interval for difference in medians (optimized - baseline).
// Returns [low, high] or null when insufficient data.
export function bootstrapMedianDiffCI(
  baseline: number[],
  optimized: number[],
  iterations = 2000,
  confidence = 0.95,
  seed = 42,
): { low: number; high: number; samples: number } | null {
  if (baseline.length < 3 || optimized.length < 3) return null;
  const rng = mulberry32(seed);
  const diffs: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const b = resample(baseline, rng);
    const o = resample(optimized, rng);
    const mb = median(b);
    const mo = median(o);
    if (mb === null || mo === null) continue;
    diffs.push(mo - mb);
  }
  if (diffs.length < 100) return null;
  diffs.sort((a, b) => a - b);
  const alpha = (1 - confidence) / 2;
  const lowIdx = Math.floor(alpha * (diffs.length - 1));
  const highIdx = Math.ceil((1 - alpha) * (diffs.length - 1));
  return { low: diffs[lowIdx] as number, high: diffs[highIdx] as number, samples: diffs.length };
}

function resample(values: number[], rng: () => number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    out.push(values[Math.floor(rng() * values.length)] as number);
  }
  return out;
}

function mulberry32(a: number): () => number {
  let t = a >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
