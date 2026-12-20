import { describe, it, expect } from 'vitest';
import { invalidateMissingRequiredMetrics, metric } from '../src/scenarios/common.js';
import type { ScenarioIterationResult } from '../src/types/index.js';

function baseResult(): ScenarioIterationResult {
  return {
    scenario: 'open-conversation',
    environment: 'baseline',
    iteration: 1,
    runMode: 'cold',
    timestamp: new Date().toISOString(),
    success: true,
    metrics: [],
    notes: [],
  };
}

describe('invalidateMissingRequiredMetrics', () => {
  it('marks iteration failed when required metric is missing', () => {
    const r = baseResult();
    r.metrics.push(metric('timeToFirstVisibleMessageMs', 123, 'ms', 't', 'high'));
    invalidateMissingRequiredMetrics(r, [{ name: 'timeToFirstVisibleMessageMs' }, { name: 'messageRequests' }]);
    expect(r.success).toBe(false);
    expect(r.error).toContain('messageRequests');
  });

  it('marks iteration failed when predicate fails (scrollMovedPx > 0)', () => {
    const r = baseResult();
    r.metrics.push(metric('scrollMovedPx', 0, 'count', 't', 'high'));
    invalidateMissingRequiredMetrics(r, [{ name: 'scrollMovedPx', predicate: (v) => (v ?? 0) > 0 }]);
    expect(r.success).toBe(false);
  });

  it('keeps success when required metrics are valid', () => {
    const r = baseResult();
    r.metrics.push(metric('timeToFirstVisibleMessageMs', 123, 'ms', 't', 'high'));
    r.metrics.push(metric('messageRequests', 2, 'count', 't', 'high'));
    invalidateMissingRequiredMetrics(r, [{ name: 'timeToFirstVisibleMessageMs' }, { name: 'messageRequests' }]);
    expect(r.success).toBe(true);
    expect(r.error).toBeUndefined();
  });
});
