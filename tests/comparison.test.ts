import { describe, it, expect } from 'vitest';
import { compareMetric, compareScenario } from '../src/analysis/comparison.js';
import type { ScenarioIterationResult } from '../src/types/index.js';

function iters(env: 'baseline' | 'optimized', values: number[], metric = 'timeToFirstVisibleMessageMs'): ScenarioIterationResult[] {
  return values.map((v, i) => ({
    scenario: 'open-conversation',
    environment: env,
    iteration: i + 1,
    runMode: 'cold',
    timestamp: '2026-01-01T00:00:00Z',
    success: true,
    metrics: [{ name: metric, value: v, unit: 'ms', collectionMethod: 'test', reliability: 'high' }],
  }));
}

describe('comparison', () => {
  it('marks lower latency as improvement', () => {
    const c = compareMetric('timeToFirstVisibleMessageMs', iters('baseline', [100, 110, 105, 95, 100]), iters('optimized', [70, 75, 72, 68, 74]));
    expect(c.verdict).toBe('improvement');
    expect(c.betterDirection).toBe('lower');
    expect(c.absoluteDifference).toBeLessThan(0);
  });

  it('marks higher latency as regression', () => {
    const c = compareMetric('timeToFirstVisibleMessageMs', iters('baseline', [100, 100, 100, 100, 100]), iters('optimized', [150, 150, 150, 150, 150]));
    expect(c.verdict).toBe('regression');
  });

  it('handles missing metrics as inconclusive', () => {
    const c = compareMetric('nonexistent', iters('baseline', [1,2,3]), iters('optimized', [1,2,3]));
    expect(c.verdict).toBe('inconclusive');
  });

  it('compareScenario includes all metric names', () => {
    const b = iters('baseline', [100, 100, 100]);
    b.forEach(i => i.metrics.push({ name: 'totalRequests', value: 10, unit: 'count', collectionMethod: 't', reliability: 'high' }));
    const o = iters('optimized', [90, 90, 90]);
    o.forEach(i => i.metrics.push({ name: 'totalRequests', value: 8, unit: 'count', collectionMethod: 't', reliability: 'high' }));
    const sc = compareScenario('open-conversation', b, o);
    expect(sc.metrics.find(m => m.metricName === 'timeToFirstVisibleMessageMs')).toBeTruthy();
    expect(sc.metrics.find(m => m.metricName === 'totalRequests')).toBeTruthy();
  });
});
