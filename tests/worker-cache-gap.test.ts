import { describe, it, expect } from 'vitest';
import { gapToWait } from '../src/browser/runner.js';
import { generateInsights } from '../src/analysis/insights.js';
import type { ScenarioComparison } from '../src/types/index.js';

describe('gapToWait', () => {
  it('returns 0 when there is no previous end', () => {
    expect(gapToWait(1000, undefined, 600000)).toBe(0);
  });
  it('returns 0 when gap is 0', () => {
    expect(gapToWait(1000, 0, 0)).toBe(0);
  });
  it('returns 0 when elapsed exceeds gap', () => {
    expect(gapToWait(700000, 0, 600000)).toBe(0);
  });
  it('returns exact remaining gap', () => {
    expect(gapToWait(1000, 0, 610000)).toBe(609000);
  });
});

describe('warm worker cache insight', () => {
  it('emits high-priority insight when baseline per-message replies are zero and gap is small', () => {
    const sc: ScenarioComparison = {
      scenario: 'open-conversation',
      metrics: [
        { metricName: 'totalPerMessageReplyCalls', unit: 'count',
          baseline: { metricName:'totalPerMessageReplyCalls',unit:'count',count:3,min:0,max:0,mean:0,median:0,p75:0,p90:0,p95:0,stdDev:0,reliability:'high',collectionMethod:'t' },
          optimized:{ metricName:'totalPerMessageReplyCalls',unit:'count',count:3,min:0,max:0,mean:0,median:0,p75:0,p90:0,p95:0,stdDev:0,reliability:'high',collectionMethod:'t' },
          absoluteDiff:0, percentChange:0, direction:'equal', reliability:'high' } as any,
        { metricName: 'messageRequests', unit: 'count',
          baseline: { metricName:'messageRequests',unit:'count',count:3,min:1,max:1,mean:1,median:1,p75:1,p90:1,p95:1,stdDev:0,reliability:'high',collectionMethod:'t' },
          optimized:{ metricName:'messageRequests',unit:'count',count:3,min:1,max:1,mean:1,median:1,p75:1,p90:1,p95:1,stdDev:0,reliability:'high',collectionMethod:'t' },
          absoluteDiff:0, percentChange:0, direction:'equal', reliability:'high' } as any,
      ],
    } as any;

    const insights = generateInsights([sc], { workerCacheGapMs: 0 });
    expect(insights.some(i => i.potentialBottleneck.includes('caché del worker estaba caliente'))).toBe(true);
  });
});
