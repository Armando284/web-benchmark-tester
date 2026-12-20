import { describe, it, expect } from 'vitest';
import { generateInsights } from '../src/analysis/insights.js';
import type { ScenarioComparison } from '../src/types/index.js';

describe('insights', () => {
  it('flags failed requests as high-confidence evidence', () => {
    const scenarios: ScenarioComparison[] = [{
      scenario: 'open-conversation',
      metrics: [
        { metricName: 'failedRequests', unit: 'count', baseline: { metricName:'failedRequests', unit:'count', count:5, min:0,max:0,mean:0,median:0,p75:0,p90:0,p95:0,stdDev:0,reliability:'high',collectionMethod:'cdp'}, optimized: { metricName:'failedRequests', unit:'count', count:5, min:1,max:2,mean:1,median:1,p75:1,p90:2,p95:2,stdDev:0,reliability:'high',collectionMethod:'cdp'}, absoluteDifference: 1, percentChange: null, betterDirection:'lower', verdict:'regression', confidenceNote:'x' },
      ],
    }];
    const insights = generateInsights(scenarios);
    expect(insights.some(i => i.category === 'network' && i.isHypothesis === false)).toBe(true);
  });

  it('flags faster but different history total as data/state mismatch', () => {
    const scenarios: ScenarioComparison[] = [{
      scenario: 'open-conversation',
      metrics: [
        { metricName: 'timeToFirstVisibleMessageMs', unit: 'ms', baseline: { metricName:'timeToFirstVisibleMessageMs', unit:'ms', count:5,min:100,max:100,mean:100,median:100,p75:100,p90:100,p95:100,stdDev:0,reliability:'high',collectionMethod:'t'}, optimized: { metricName:'timeToFirstVisibleMessageMs', unit:'ms', count:5,min:50,max:50,mean:50,median:50,p75:50,p90:50,p95:50,stdDev:0,reliability:'high',collectionMethod:'t'}, absoluteDifference:-50, percentChange:-50, betterDirection:'lower', verdict:'improvement', confidenceNote:'x' },
        { metricName: 'historyTotalMessages', unit: 'count', baseline: { metricName:'historyTotalMessages', unit:'count', count:5,min:100,max:100,mean:100,median:100,p75:100,p90:100,p95:100,stdDev:0,reliability:'medium',collectionMethod:'t'}, optimized: { metricName:'historyTotalMessages', unit:'count', count:5,min:80,max:80,mean:80,median:80,p75:80,p90:80,p95:80,stdDev:0,reliability:'medium',collectionMethod:'t'}, absoluteDifference:-20, percentChange:-20, betterDirection:'equal', verdict:'inconclusive', confidenceNote:'x' },
        { metricName: 'messagesRendered', unit: 'count', baseline: { metricName:'messagesRendered', unit:'count', count:5,min:20,max:20,mean:20,median:20,p75:20,p90:20,p95:20,stdDev:0,reliability:'high',collectionMethod:'t'}, optimized: { metricName:'messagesRendered', unit:'count', count:5,min:12,max:12,mean:12,median:12,p75:12,p90:12,p95:12,stdDev:0,reliability:'high',collectionMethod:'t'}, absoluteDifference:-8, percentChange:-40, betterDirection:'informational', verdict:'inconclusive', confidenceNote:'x' },
      ],
    }];
    const insights = generateInsights(scenarios);
    expect(insights.some(i => /data\/state mismatch|history total/i.test(i.potentialBottleneck + ' ' + i.evidence.join(' ')))).toBe(true);
  });
});
