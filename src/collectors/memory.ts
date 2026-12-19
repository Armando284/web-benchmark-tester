import type { CDPSession, Page } from 'playwright';
import type { MetricValue } from '../types/index.js';

export async function collectMemoryMetrics(page: Page, cdp: CDPSession | null): Promise<MetricValue[]> {
  const metrics: MetricValue[] = [];
  // JS heap from performance.memory (Chromium) or CDP
  const perfMem = await page.evaluate(() => {
    const m = (performance as any).memory;
    if (!m) return null;
    return {
      usedJSHeapSize: m.usedJSHeapSize,
      totalJSHeapSize: m.totalJSHeapSize,
      jsHeapSizeLimit: m.jsHeapSizeLimit,
    };
  }).catch(() => null);

  if (perfMem && typeof perfMem.usedJSHeapSize === 'number') {
    metrics.push({
      name: 'jsHeapUsedMB',
      value: perfMem.usedJSHeapSize / (1024 * 1024),
      unit: 'MB',
      collectionMethod: 'performance.memory.usedJSHeapSize (Chromium)',
      reliability: 'medium',
      limitation: 'Chromium-only non-standard metric; represents JS heap, not total process memory.',
    });
    metrics.push({
      name: 'jsHeapTotalMB',
      value: perfMem.totalJSHeapSize / (1024 * 1024),
      unit: 'MB',
      collectionMethod: 'performance.memory.totalJSHeapSize (Chromium)',
      reliability: 'medium',
      limitation: 'Chromium-only non-standard metric.',
    });
  } else if (cdp) {
    try {
      const { usedSize, totalSize } = await cdp.send('Runtime.getHeapUsage') as any;
      metrics.push({
        name: 'jsHeapUsedMB',
        value: usedSize / (1024 * 1024),
        unit: 'MB',
        collectionMethod: 'CDP Runtime.getHeapUsage.usedSize',
        reliability: 'medium',
        limitation: 'JS heap only; excludes DOM/native memory outside V8 heap.',
      });
      metrics.push({
        name: 'jsHeapTotalMB',
        value: totalSize / (1024 * 1024),
        unit: 'MB',
        collectionMethod: 'CDP Runtime.getHeapUsage.totalSize',
        reliability: 'medium',
        limitation: 'JS heap only.',
      });
    } catch {
      metrics.push({
        name: 'jsHeapUsedMB',
        value: null,
        unit: 'MB',
        collectionMethod: 'CDP Runtime.getHeapUsage',
        reliability: 'low',
        limitation: 'Heap usage unavailable in this environment.',
      });
    }
  } else {
    metrics.push({
      name: 'jsHeapUsedMB',
      value: null,
      unit: 'MB',
      collectionMethod: 'performance.memory / CDP Runtime.getHeapUsage',
      reliability: 'low',
      limitation: 'Heap usage unavailable (no performance.memory and no CDP session).',
    });
  }

  // DOM node count
  try {
    const nodeCount = await page.evaluate(() => document.getElementsByTagName('*').length);
    metrics.push({
      name: 'domNodeCount',
      value: nodeCount,
      unit: 'count',
      collectionMethod: 'document.getElementsByTagName("*").length',
      reliability: 'high',
    });
  } catch {
    metrics.push({
      name: 'domNodeCount',
      value: null,
      unit: 'count',
      collectionMethod: 'document.getElementsByTagName("*").length',
      reliability: 'low',
      limitation: 'Could not read DOM node count.',
    });
  }

  return metrics;
}
