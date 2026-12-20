import { collectNavigationMetrics } from '../collectors/navigation.js';
import { collectLongTasks } from '../collectors/long-tasks.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { waitForLogin } from '../browser/helpers.js';
import { metric, type ScenarioContext, baseResult } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

export async function runInitialLoad(ctx: ScenarioContext, config: BenchmarkConfig, url: string) {
  const result = baseResult(ctx);
  const notes: string[] = [];
  try {
    ctx.network.reset();
    const tNavStart = Date.now();
    await ctx.page.goto(url, { waitUntil: 'load', timeout: config.timeoutMs });
    // ensure app is actually visible (login state should already be present)
    await waitForLogin(ctx.page, config.selectors, config.timeoutMs);
    const tLoginVisible = Date.now();

    const navMetrics = await collectNavigationMetrics(ctx.page);
    const longTasks = await collectLongTasks(ctx.page, 'load');
    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);
    const net = ctx.network.snapshot();

    result.metrics.push(...navMetrics);
    result.metrics.push(metric('timeToLoginIndicatorMs', tLoginVisible - tNavStart, 'ms', 'Date.now delta from navigation start to login indicator + first conversation item visible', 'high', 'SPA readiness proxy: login indicator and first conversation item visible.'));
    // Add network-derived metrics for convenience
    result.metrics.push(metric('totalRequests', net.totalRequests, 'count', 'CDP Network events during initial load', 'high'));
    result.metrics.push(metric('failedRequests', net.failedRequests, 'count', 'CDP Network.loadingFailed during initial load', 'high'));
    result.metrics.push(metric('totalTransferBytes', net.totalTransferBytes, 'bytes', 'CDP Network.loadingFinished.encodedDataLength sum', 'medium', 'encodedDataLength is transfer size as reported by Chromium; may be unavailable for some requests.'));
    result.metrics.push(metric('jsTransferBytes', net.jsTransferBytes, 'bytes', 'CDP Network encodedDataLength for Script resources', 'medium', 'Based on CDP resourceType=Script.'));
    // long task metrics from load snapshot (already named with prefix)
    result.metrics.push(...longTasks.filter(m => m.name.startsWith('load')));
    result.metrics.push(...memory);

    result.network = net;
    notes.push('Initial load measured with waitUntil="load" then login indicator + conversation item visibility.');
    notes.push('LCP is captured from PerformanceObserver buffered entries; it may be null for some SPA navigations.');
    result.notes = notes;
    result.success = true;
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
