import type { Page } from 'playwright';
import type { MetricValue } from '../types/index.js';

export async function collectNavigationMetrics(page: Page): Promise<MetricValue[]> {
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const paints = performance.getEntriesByType('paint');
    const fcp = paints.find((p) => p.name === 'first-contentful-paint')?.startTime ?? null;
    const bm = (window as any).__bm || {};
    if (!n) return null;
    return {
      domContentLoadedMs: n.domContentLoadedEventEnd,
      loadEventMs: n.loadEventEnd,
      responseEndMs: n.responseEnd,
      ttfbMs: n.responseStart - n.requestStart,
      fcpMs: fcp,
      lcpMs: bm.lcp ?? null,
      cls: bm.cls ?? null,
      longTaskCount: Array.isArray(bm.longTasks) ? bm.longTasks.length : null,
      longTaskTotalMs: Array.isArray(bm.longTasks) ? bm.longTasks.reduce((a: number, t: any) => a + (t.duration || 0), 0) : null,
    };
  });

  if (!nav) {
    return [{
      name: 'navigationTimingAvailable', value: 0, unit: 'count',
      collectionMethod: 'PerformanceNavigationTiming', reliability: 'high',
      limitation: 'Navigation timing entry not available.',
    }];
  }

  const metrics: MetricValue[] = [];
  const push = (name: string, value: number | null, unit: MetricValue['unit'], method: string, reliability: MetricValue['reliability'], limitation?: string) => {
    const m: MetricValue = { name, value: value === null || !Number.isFinite(value) ? null : value, unit, collectionMethod: method, reliability };
    if (limitation) m.limitation = limitation;
    metrics.push(m);
  };
  push('domContentLoadedMs', nav.domContentLoadedMs, 'ms', 'PerformanceNavigationTiming.domContentLoadedEventEnd', 'high');
  push('loadEventMs', nav.loadEventMs, 'ms', 'PerformanceNavigationTiming.loadEventEnd', 'high');
  push('ttfbMs', nav.ttfbMs, 'ms', 'PerformanceNavigationTiming.responseStart-requestStart', 'high');
  push('firstContentfulPaintMs', nav.fcpMs, 'ms', 'PerformancePaintTiming(first-contentful-paint)', nav.fcpMs == null ? 'low' : 'high', nav.fcpMs == null ? 'FCP not observed.' : undefined);
  push('largestContentfulPaintMs', nav.lcpMs, 'ms', 'PerformanceObserver(largest-contentful-paint)', nav.lcpMs == null ? 'low' : 'medium', nav.lcpMs == null ? 'LCP not observed; page may not have produced an LCP entry or observer missed it.' : 'LCP is the last observed candidate; final value may differ in some edge cases.');
  push('cumulativeLayoutShift', nav.cls, 'score', 'PerformanceObserver(layout-shift)', nav.cls == null ? 'low' : 'medium', 'CLS collected during page lifetime; lower is better.');
  push('longTaskCountDuringLoad', nav.longTaskCount, 'count', 'PerformanceObserver(longtask)', nav.longTaskCount == null ? 'low' : 'medium', 'Long tasks API is Chromium-specific and may miss some work.');
  push('longTaskTotalMsDuringLoad', nav.longTaskTotalMs, 'ms', 'PerformanceObserver(longtask)', nav.longTaskTotalMs == null ? 'low' : 'medium', 'Long tasks API is Chromium-specific.');
  return metrics;
}
