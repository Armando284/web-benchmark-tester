import type { ComparisonResult, ExecutiveSummary, Insight, MetricComparison, RunMetadata, ScenarioComparison } from '../types/index.js';

export function determineOverallAssessment(scenarios: ScenarioComparison[], insights: Insight[]): ComparisonResult['overallAssessment'] {
  const all = scenarios.flatMap((s) => s.metrics);
  const considered = all.filter((m) => !isNoiseMetric(m.metricName));
  const improvements = considered.filter((m) => m.verdict === 'improvement');
  const regressions = considered.filter((m) => m.verdict === 'regression');
  const inconclusive = considered.filter((m) => m.verdict === 'inconclusive');
  const withData = considered.filter((m) => m.baseline?.median !== null && m.optimized?.median !== null);

  if (withData.length === 0) return 'insufficient-evidence';
  if (regressions.length > 0 && improvements.length === 0) return 'performance-regression';
  if (regressions.length > 0 && improvements.length > 0) return 'mixed-results';
  if (improvements.length > 0 && regressions.length === 0) return 'meaningful-improvement';
  if (inconclusive.length === withData.length) return 'insufficient-evidence';
  return 'no-measurable-improvement';
}

function isNoiseMetric(name: string): boolean {
  return /domNodeCount|jsHeapTotalMB|scrollFrameSampleCount/i.test(name);
}

export function buildExecutiveSummary(
  metadata: RunMetadata,
  scenarios: ScenarioComparison[],
  insights: Insight[],
  overallAssessment: ComparisonResult['overallAssessment'],
): ExecutiveSummary {
  const keyMetrics = pickKeyMetrics(scenarios);
  const improvements: string[] = [];
  const regressions: string[] = [];

  for (const { scenario, metric } of keyMetrics) {
    if (metric.verdict === 'improvement') improvements.push(formatFinding(scenario, metric));
    if (metric.verdict === 'regression') regressions.push(formatFinding(scenario, metric));
  }

  const mainFindings = buildMainFindings(keyMetrics, overallAssessment);
  const remainingProblems = insights
    .filter((i) => i.priority === 'high' || i.priority === 'medium')
    .slice(0, 5)
    .map((i) => `[${i.scenario}] ${i.potentialBottleneck}${i.isHypothesis ? ' (hypothesis)' : ''}`);

  const recommendedNextSteps = buildRecommendations(insights, overallAssessment);

  const headline = headlineFor(overallAssessment);
  const overallImpact = overallImpactText(overallAssessment, improvements.length, regressions.length, keyMetrics.length);

  return {
    headline,
    mainFindings,
    improvements: improvements.slice(0, 8),
    regressions: regressions.slice(0, 8),
    remainingProblems,
    recommendedNextSteps,
    overallImpact,
  };
}

function pickKeyMetrics(scenarios: ScenarioComparison[]): Array<{ scenario: string; metric: MetricComparison }> {
  const priorityNames = [
    'totalPerMessageReplyCalls',
    'messagePerMessageReplyCalls',
    'replyCountPerMessageReplyCalls',
    'timeToFirstVisibleMessageMs',
    'timeToRenderingStableMs',
    'largestContentfulPaintMs',
    'firstContentfulPaintMs',
    'domContentLoadedMs',
    'loadEventMs',
    'totalRequests',
    'totalTransferBytes',
    'jsTransferBytes',
    'longTaskTotalMs',
    'longTaskCount',
    'fpsApprox',
    'cacheBenefitMs',
  ];
  const out: Array<{ scenario: string; metric: MetricComparison }> = [];
  for (const sc of scenarios) {
    for (const name of priorityNames) {
      const m = sc.metrics.find((x) => x.metricName === name);
      if (m && m.baseline?.median !== null && m.optimized?.median !== null) out.push({ scenario: sc.scenario, metric: m });
    }
  }
  return out;
}

function formatFinding(scenario: string, m: MetricComparison): string {
  const b = m.baseline?.median;
  const o = m.optimized?.median;
  if (b === null || b === undefined || o === null || o === undefined) return `${scenario}: ${m.metricName} insufficient data.`;
  const pct = m.percentChange;
  const pctText = pct === null ? 'n/a' : `${Math.abs(pct).toFixed(2)}%`;
  const direction = m.verdict === 'improvement' ? 'improved' : m.verdict === 'regression' ? 'regressed' : 'changed';
  const better = m.betterDirection === 'lower' ? 'lower is better' : 'higher is better';
  return `${humanScenario(scenario)}: ${humanMetric(m.metricName)} ${direction} from ${fmtNum(b)} ${m.unit} to ${fmtNum(o)} ${m.unit} (${pctText}, ${better}).`;
}

function buildMainFindings(keyMetrics: Array<{ scenario: string; metric: MetricComparison }>, overall: ComparisonResult['overallAssessment']): string[] {
  const findings: string[] = [];
  if (overall === 'insufficient-evidence') {
    findings.push('Insufficient evidence to make a confident overall performance claim. Some metrics were missing or inconclusive.');
  }
  const top = keyMetrics
    .filter((k) => k.metric.verdict === 'improvement' || k.metric.verdict === 'regression')
    .sort((a, b) => Math.abs(b.metric.percentChange ?? 0) - Math.abs(a.metric.percentChange ?? 0))
    .slice(0, 5);
  for (const t of top) findings.push(formatFinding(t.scenario, t.metric));
  if (findings.length === 0) {
    findings.push('No strong performance improvement or regression was detected in the key metrics. Differences may be within noise or measurement limits.');
  }
  return findings;
}

function buildRecommendations(insights: Insight[], overall: ComparisonResult['overallAssessment']): string[] {
  const recs: string[] = [];
  for (const i of insights.slice(0, 5)) {
    recs.push(`${i.recommendation} (${i.scenario}, ${i.confidence} confidence).`);
  }
  if (overall === 'insufficient-evidence') {
    recs.push('Re-run the benchmark after confirming authentication, selectors, and stable test environments; increase measured iterations if variance is high.');
  }
  if (recs.length === 0) {
    recs.push('Validate results against real user monitoring and repeat the benchmark on representative network/device conditions.');
  }
  return [...new Set(recs)].slice(0, 6);
}

function headlineFor(overall: ComparisonResult['overallAssessment']): string {
  switch (overall) {
    case 'meaningful-improvement': return 'Measured performance improved in the optimized deployment.';
    case 'mixed-results': return 'Performance results are mixed: some metrics improved while others regressed.';
    case 'no-measurable-improvement': return 'No measurable performance improvement was detected.';
    case 'performance-regression': return 'The optimized deployment shows performance regressions in measured metrics.';
    case 'insufficient-evidence': return 'Insufficient evidence to confirm a performance improvement.';
  }
}

function overallImpactText(overall: ComparisonResult['overallAssessment'], improvements: number, regressions: number, considered: number): string {
  return `Overall assessment: ${overall.replace(/-/g, ' ')}. Key-metric improvements: ${improvements}, regressions: ${regressions}, key metrics considered: ${considered}. This summary is based on measured browser scenarios and does not claim application-internal root causes without evidence.`;
}

function humanScenario(name: string): string {
  return name.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
function humanMetric(name: string): string {
  return name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Ms$/,' (ms)').replace(/^./, c => c.toUpperCase());
}
function fmtNum(n: number): string {
  if (Math.abs(n) >= 100) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
  return n.toFixed(3).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}
