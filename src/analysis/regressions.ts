import type { ComparisonResult, MetricComparison } from '../types/index.js';

export interface RegressionSummary {
  regressions: Array<{ scenario: string; metric: string; detail: string }>;
  improvements: Array<{ scenario: string; metric: string; detail: string }>;
  inconclusive: Array<{ scenario: string; metric: string; detail: string }>;
}

export function collectRegressionSummary(comparison: ComparisonResult): RegressionSummary {
  const out: RegressionSummary = { regressions: [], improvements: [], inconclusive: [] };
  for (const sc of comparison.scenarios) {
    for (const m of sc.metrics) {
      const detail = formatMetricDetail(m);
      const item = { scenario: sc.scenario, metric: m.metricName, detail };
      if (m.verdict === 'regression') out.regressions.push(item);
      else if (m.verdict === 'improvement') out.improvements.push(item);
      else if (m.verdict === 'inconclusive') out.inconclusive.push(item);
    }
  }
  return out;
}

export function formatMetricDetail(m: MetricComparison): string {
  const b = m.baseline?.median;
  const o = m.optimized?.median;
  const unit = m.unit;
  const pct = m.percentChange;
  const abs = m.absoluteDifference;
  const fmt = (v: number | null | undefined) => (v === null || v === undefined ? 'n/a' : String(v));
  const pctStr = pct === null ? 'n/a' : `${pct > 0 ? '+' : ''}${pct}%`;
  const absStr = abs === null ? 'n/a' : `${abs > 0 ? '+' : ''}${abs} ${unit}`;
  return `${fmt(b)} ${unit} -> ${fmt(o)} ${unit} (${absStr}, ${pctStr})`;
}
