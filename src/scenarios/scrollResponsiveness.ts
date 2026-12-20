import { resolveConversationTarget, clickResolvedConversation, waitForConversationChange, waitForFirstVisibleMessage, waitForRenderingStable, resolveScrollSelector } from '../browser/helpers.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { diffNetworkSummary } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { measureScrollResponsiveness } from '../collectors/responsiveness.js';
import { metric, baseResult, invalidateMissingRequiredMetrics, type ScenarioContext } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

export async function runScrollResponsiveness(ctx: ScenarioContext, config: BenchmarkConfig) {
  const result = baseResult(ctx);
  const notes: string[] = [];
  try {
    const { conversationIndex, conversationName, scrollSteps, scrollDistancePx } = config.scenarios.scrollResponsiveness;
    // Navigate to target conversation first (resolve before timer)
    const target = await resolveConversationTarget(ctx.page, config.selectors, conversationIndex, conversationName);
    const clicked = await clickResolvedConversation(target);
    await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, conversationName, config.timeoutMs);
    await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
    await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 1000, timeoutMs: 15000 });

    const beforeNet = ctx.network.snapshot();
    const beforeLt = await snapshotLongTaskCount(ctx.page);
    const t0 = Date.now();
    const scrollSelector = await resolveScrollSelector(ctx.page, config.selectors);
    const scroll = await measureScrollResponsiveness(ctx.page, {
      scrollSelector,
      steps: scrollSteps,
      distancePx: scrollDistancePx,
      delayMs: 60,
      direction: 'up',
      settleMs: config.scrollSettleMs ?? 1600,
    });
    const t1 = Date.now();

    const netDelta = diffNetworkSummary(ctx.network.snapshot(), beforeNet);
    const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, '');
    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);

    // Responsiveness probe: can we execute a simple task after scroll?
    const probeStart = Date.now();
    await ctx.page.evaluate(() => 1 + 1);
    const probeMs = Date.now() - probeStart;

    for (const m of scroll.metrics) result.metrics.push(m);
    result.metrics.push(metric('postScrollMainThreadProbeMs', probeMs, 'ms', 'Date.now around page.evaluate no-op after scroll', 'medium', 'Coarse responsiveness probe; not a full input-latency measurement.'));
    const ltCount = ltDelta.find(m => m.name === 'LongTaskCount')?.value ?? null;
    const ltTotal = ltDelta.find(m => m.name === 'LongTaskTotalMs')?.value ?? null;
    result.metrics.push(metric('longTaskCount', typeof ltCount === 'number' ? ltCount : null, 'count', 'Long tasks during scroll window', 'medium'));
    result.metrics.push(metric('longTaskTotalMs', typeof ltTotal === 'number' ? ltTotal : null, 'ms', 'Long task total during scroll window', 'medium'));
    result.metrics.push(...ltDelta);
    result.metrics.push(metric('totalRequests', netDelta.totalRequests, 'count', 'CDP network delta during scroll', 'high'));
    result.metrics.push(metric('totalTransferBytes', netDelta.totalTransferBytes, 'bytes', 'CDP transfer bytes delta during scroll', 'medium'));
    result.metrics.push(...memory);

    const moved = scroll.metrics.find(m=>m.name==='scrollMovedPx')?.value;
    const topChanged = scroll.metrics.find(m=>m.name==='scrollTopChanged')?.value;
    notes.push(`Scroll scenario on conversation index=${conversationIndex}${conversationName ? ` name=${conversationName}` : ''}: ${scrollSteps} steps x ${scrollDistancePx}px (upward).`);
    notes.push(`Scripted scroll wall time: ${t1 - t0}ms.`);
    notes.push('FPS is approximate (rAF deltas). Main-thread probe is coarse.');
    result.network = netDelta;
    result.notes = notes;
    result.success = true;
    invalidateMissingRequiredMetrics(result, [
      { name: 'scrollMovedPx', predicate: (v) => (v ?? 0) > 0, reason: 'scrollMovedPx > 0 (scroll did not move; check selector/direction/anchor)' },
      { name: 'scrollTopChanged', predicate: (v) => (v ?? 0) > 0, reason: 'scrollTopChanged == 1 (scrollTop unchanged)' },
    ]);
    if (typeof moved === 'number' && moved <= 0) {
      result.error = `Scroll did not move (scrollMovedPx=${moved}, scrollTopChanged=${topChanged ?? 'n/a'}). Check scrollContainer/direction; Klack history scrolls upward.`;
    }
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
