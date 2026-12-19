import { describe, it, expect } from 'vitest';
import { mean, median, percentile, stdDev } from '../src/utils/math.js';
import { bootstrapMedianDiffCI, percentChange, percentImprovementLowerIsBetter, summarizeMetric } from '../src/analysis/statistics.js';
import type { ScenarioIterationResult } from '../src/types/index.js';

describe('math/stats', () => {
  it('calculates mean/median/percentiles/stddev', () => {
    const v = [1, 2, 3, 4, 5];
    expect(mean(v)).toBe(3);
    expect(median(v)).toBe(3);
    expect(percentile(v, 50)).toBe(3);
    expect(percentile(v, 90)).toBe(4.6);
    expect(percentile(v, 95)).toBe(4.8);
    expect(stdDev(v)).toBeCloseTo(1.5811, 3);
  });

  it('handles even median and empty', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(mean([])).toBeNull();
    expect(percentile([], 50)).toBeNull();
  });
});

describe('percent change', () => {
  it('calculates percent change and improvement', () => {
    expect(percentChange(100, 80)).toBe(-20);
    expect(percentImprovementLowerIsBetter(100, 80)).toBe(20);
    expect(percentChange(0, 10)).toBeNull();
  });
});

describe('bootstrapMedianDiffCI', () => {
  it('returns CI that excludes zero for clearly different samples', () => {
    const b = [100, 102, 98, 101, 99, 100, 103, 97];
    const o = [80, 82, 78, 81, 79, 80, 83, 77];
    const ci = bootstrapMedianDiffCI(b, o, 1000, 0.95, 1);
    expect(ci).not.toBeNull();
    expect(ci!.high).toBeLessThan(0);
  });

  it('returns null for insufficient data', () => {
    expect(bootstrapMedianDiffCI([1, 2], [1, 2])).toBeNull();
  });
});

describe('summarizeMetric', () => {
  it('summarizes metric values and ignores failed iterations', () => {
    const iterations: ScenarioIterationResult[] = [
      { scenario: 'open-conversation', environment: 'baseline', iteration: 1, runMode: 'cold', timestamp: 't', success: true, metrics: [{ name: 'timeToFirstVisibleMessageMs', value: 100, unit: 'ms', collectionMethod: 'x', reliability: 'high' }] },
      { scenario: 'open-conversation', environment: 'baseline', iteration: 2, runMode: 'cold', timestamp: 't', success: true, metrics: [{ name: 'timeToFirstVisibleMessageMs', value: 120, unit: 'ms', collectionMethod: 'x', reliability: 'high' }] },
      { scenario: 'open-conversation', environment: 'baseline', iteration: 3, runMode: 'cold', timestamp: 't', success: false, error: 'boom', metrics: [{ name: 'timeToFirstVisibleMessageMs', value: 999, unit: 'ms', collectionMethod: 'x', reliability: 'high' }] },
    ];
    const s = summarizeMetric(iterations, 'timeToFirstVisibleMessageMs');
    expect(s).not.toBeNull();
    expect(s!.count).toBe(2);
    expect(s!.median).toBe(110);
    expect(s!.min).toBe(100);
    expect(s!.max).toBe(120);
  });
});
