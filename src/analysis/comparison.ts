import { bootstrapMedianDiffCI, listMetricNames, percentChange, summarizeMetric } from './statistics.js';
import { round } from '../utils/math.js';
import type { MetricComparison, ScenarioComparison, ScenarioIterationResult, ScenarioName, ScenarioSummaryStats } from '../types/index.js';

const LOWER_IS_BETTER = new Set<string>([
  'domContentLoadedMs','loadEventMs','ttfbMs','firstContentfulPaintMs','largestContentfulPaintMs',
  'cumulativeLayoutShift','longTaskCountDuringLoad','longTaskTotalMsDuringLoad',
  'totalRequests','failedRequests','totalTransferBytes','jsTransferBytes','totalRequestDurationMs',
  'timeToFirstVisibleMessageMs','timeToLoadingClearedMs','timeToRenderingStableMs',
  'longTaskCount','longTaskTotalMs','longTaskMaxMs',
  'switchToSecondLongTaskCount','switchToSecondLongTaskTotalMs','switchToSecondLongTaskMaxMs',
  'switchBackToFirstLongTaskCount','switchBackToFirstLongTaskTotalMs','switchBackToFirstLongTaskMaxMs',
  'loadLongTaskCount','loadLongTaskTotalMs','loadLongTaskMaxMs',
  'jsHeapUsedMB','jsHeapTotalMB','jsHeapDeltaMB','domNodeCount',
  'scrollOperationDurationMs','avgFrameMs','maxFrameMs','longFrameCount','postScrollMainThreadProbeMs',
  'networkQuiesceMs',
  'replyCountRequests','replyCountFailedRequests','replyCountTransferBytes','replyCountDurationMs','replyCountServerTimingDurMs',
  'firstVisitTimeToFirstVisibleMessageMs','returnVisitTimeToFirstVisibleMessageMs','firstVisitTotalRequests','returnVisitTotalRequests','firstVisitTotalTransferBytes','returnVisitTotalTransferBytes',
  'cachedTimeToFirstVisibleMessageMs','cachedTimeToRenderingStableMs','cachedTotalRequests','cachedTotalTransferBytes',
]);
const HIGHER_IS_BETTER = new Set<string>([
  'fpsApprox','cacheBenefitMs','networkQuiesced',
]);
const EQUAL_IS_BETTER = new Set<string>([
  'messagesRendered','historyTotalMessages','scrollFrameSampleCount','navigationTimingAvailable',
]);

export function betterDirectionForMetric(metricName: string): 'lower' | 'higher' | 'equal' {
  if (LOWER_IS_BETTER.has(metricName)) return 'lower';
  if (HIGHER_IS_BETTER.has(metricName)) return 'higher';
  if (EQUAL_IS_BETTER.has(metricName)) return 'equal';
  // Fallback: explicit unknowns are inconclusive-friendly; prefer lower for durations/sizes/counts of bad things.
  if (/duration|time|latency|byte|heap|dom|task|fail|error|request|ttfb|paint|cls|quiesce/i.test(metricName)) return 'lower';
  if (/fps|benefit/i.test(metricName)) return 'higher';
  return 'lower';
}

export function compareMetric(
  metricName: string,
  baselineIterations: ScenarioIterationResult[],
  optimizedIterations: ScenarioIterationResult[],
): MetricComparison {
  const baseline = summarizeMetric(baselineIterations, metricName);
  const optimized = summarizeMetric(optimizedIterations, metricName);
  const betterDirection = betterDirectionForMetric(metricName);
  return compareSummaries(metricName, baseline, optimized, betterDirection, baselineIterations, optimizedIterations);
}

function compareSummaries(
  metricName: string,
  baseline: ScenarioSummaryStats | null,
  optimized: ScenarioSummaryStats | null,
  betterDirection: 'lower' | 'higher' | 'equal',
  baselineIterations: ScenarioIterationResult[],
  optimizedIterations: ScenarioIterationResult[],
): MetricComparison {
  const unit = optimized?.unit ?? baseline?.unit ?? 'ms';
  if (!baseline || !optimized || baseline.median === null || optimized.median === null) {
    return {
      metricName,
      unit,
      baseline,
      optimized,
      absoluteDifference: null,
      percentChange: null,
      betterDirection,
      verdict: 'inconclusive',
      confidenceNote: 'Insufficient data: one or both environments lack successful measurements for this metric.',
    };
  }

  const absoluteDifference = round(optimized.median - baseline.median, 4);
  const pct = percentChange(baseline.median, optimized.median);
  const pctRounded = pct === null ? null : round(pct, 4);

  // confidence via bootstrap on medians where possible
  const bVals = baselineIterations.filter(i=>i.success).flatMap(i=>i.metrics.filter(m=>m.name===metricName && typeof m.value==='number').map(m=>m.value as number));
  const oVals = optimizedIterations.filter(i=>i.success).flatMap(i=>i.metrics.filter(m=>m.name===metricName && typeof m.value==='number').map(m=>m.value as number));
  const ci = bootstrapMedianDiffCI(bVals, oVals, 1500, 0.95, 42);

  const verdict = classifyVerdict(baseline.median, optimized.median, betterDirection, ci);
  const confidenceNote = buildConfidenceNote(baseline, optimized, betterDirection, ci);

  return {
    metricName,
    unit,
    baseline,
    optimized,
    absoluteDifference,
    percentChange: pctRounded,
    betterDirection,
    verdict,
    confidenceNote,
  };
}

function classifyVerdict(
  baselineMedian: number,
  optimizedMedian: number,
  betterDirection: 'lower' | 'higher' | 'equal',
  ci: { low: number; high: number } | null,
): MetricComparison['verdict'] {
  if (baselineMedian === optimizedMedian) return 'no-significant-change';
  if (betterDirection === 'equal') {
    const rel = Math.abs(optimizedMedian - baselineMedian) / Math.max(Math.abs(baselineMedian), 1e-9);
    // For correctness-like metrics, any meaningful difference is suspicious.
    return rel < 0.01 ? 'no-significant-change' : 'regression';
  }
  const improved = betterDirection === 'lower' ? optimizedMedian < baselineMedian : optimizedMedian > baselineMedian;
  // If we have CI for (optimized-baseline), check if it crosses 0
  if (ci) {
    const crossesZero = ci.low <= 0 && ci.high >= 0;
    if (crossesZero) {
      const rel = Math.abs(optimizedMedian - baselineMedian) / Math.max(Math.abs(baselineMedian), 1e-9);
      if (rel < 0.03) return 'no-significant-change';
      return 'inconclusive';
    }
    return improved ? 'improvement' : 'regression';
  }
  const rel = Math.abs(optimizedMedian - baselineMedian) / Math.max(Math.abs(baselineMedian), 1e-9);
  if (rel < 0.05) return 'no-significant-change';
  return improved ? 'improvement' : 'regression';
}

function buildConfidenceNote(
  baseline: ScenarioSummaryStats,
  optimized: ScenarioSummaryStats,
  betterDirection: 'lower' | 'higher' | 'equal',
  ci: { low: number; high: number; samples: number } | null,
): string {
  const parts: string[] = [];
  parts.push(`Compared medians (n=${baseline.count} baseline, n=${optimized.count} optimized).`);
  if (ci) {
    parts.push(`Bootstrap 95% CI for median difference (optimized-baseline): [${round(ci.low, 3)}, ${round(ci.high, 3)}].`);
    if (ci.low <= 0 && ci.high >= 0) parts.push('CI crosses 0; difference is not statistically conclusive.');
    else parts.push('CI does not cross 0; direction is consistent across resamples.');
  } else {
    parts.push('Bootstrap CI not computed (insufficient samples); treat as directional evidence only.');
  }
  if (baseline.reliability !== 'high' || optimized.reliability !== 'high') {
    parts.push(`Measurement reliability: baseline=${baseline.reliability}, optimized=${optimized.reliability}.`);
  }
  if (baseline.limitation) parts.push(`Baseline limitation: ${baseline.limitation}`);
  if (optimized.limitation) parts.push(`Optimized limitation: ${optimized.limitation}`);
  parts.push(`Better direction: ${betterDirection === 'equal' ? 'should be equal (difference may indicate functional/data mismatch)' : betterDirection}.`);
  return parts.join(' ');
}

export function compareScenario(
  scenario: ScenarioName,
  baselineIterations: ScenarioIterationResult[],
  optimizedIterations: ScenarioIterationResult[],
): ScenarioComparison {
  const names = new Set<string>([
    ...listMetricNames(baselineIterations),
    ...listMetricNames(optimizedIterations),
  ]);
  const metrics = [...names].sort().map((name) => compareMetric(name, baselineIterations, optimizedIterations));
  return { scenario, metrics };
}
