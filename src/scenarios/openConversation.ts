import { clickConversation, waitForFirstVisibleMessage, waitForLoadingToClear, waitForRenderingStable, countAllMessages, waitForConversationChange, stableDeltaMs } from '../browser/helpers.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { diffNetworkSummary } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { metric, baseResult, collectReplyCountAndQuiesce, invalidateMissingRequiredMetrics, type ScenarioContext } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

export async function runOpenConversation(ctx: ScenarioContext, config: BenchmarkConfig) {
  const result = baseResult(ctx);
  const notes: string[] = [];
  try {
    const beforeNet = ctx.network.snapshot();
    const beforeLt = await snapshotLongTaskCount(ctx.page);
    const idx = config.scenarios.openConversation.conversationIndex;
    const name = config.scenarios.openConversation.conversationName;

    const actionStartWallMs = Date.now();
    const t0 = Date.now();
    const clicked = await clickConversation(ctx.page, config.selectors, idx, name);
    await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, name, config.timeoutMs);

    await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
    const tFirst = Date.now();

    const loading = await waitForLoadingToClear(ctx.page, config.selectors, config.timeoutMs);
    const tLoadingCleared = Date.now();

    const stable = await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 1000, timeoutMs: Math.min(config.timeoutMs, 15000) });
    const stableMs = stableDeltaMs(t0, stable.lastChangeWallMs, stable.stable);

    const extra = await collectReplyCountAndQuiesce({ page: ctx.page, config, network: ctx.network, actionStartWallMs });
    const afterNet = ctx.network.snapshot();
    const netDelta = diffNetworkSummary(afterNet, beforeNet);
    const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, '');
    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);
    const msgCount = await countAllMessages(ctx.page, config.selectors);

    result.metrics.push(metric('timeToFirstVisibleMessageMs', tFirst - t0, 'ms', 'Date.now delta from click to first visible message selector', 'high', 'Uses configured message selector; skeletons matching selector would be counted as messages.'));
    result.metrics.push(metric('timeToLoadingClearedMs', loading.cleared && !loading.skipped ? (tLoadingCleared - t0) : null, 'ms', 'Date.now delta from click to loading indicator hidden', loading.skipped ? 'low' : (loading.cleared ? 'medium' : 'low'), loading.skipped ? 'No loading indicator selector configured; metric omitted.' : (loading.cleared ? 'Loading indicator selector may not represent full data load.' : 'Loading indicator not observed or did not clear.')));
    result.metrics.push(metric('timeToRenderingStableMs', stableMs, 'ms', 'Date.now delta click->last observed message-count change (proxy)', stable.stable ? (config.selectors.messageSkeleton ? 'medium' : 'low') : 'low', 'Stability proxy: message count unchanged for quiet window (200ms poll). Excludes quiet window. Weak for virtualized lists where mounted count changes little; use timeToFirstVisibleMessageMs as primary signal.'));
    result.metrics.push(metric('messagesRendered', msgCount, 'count', 'document.querySelectorAll(message selector).length', 'high'));
    result.metrics.push(metric('totalRequests', netDelta.totalRequests, 'count', 'CDP Network delta during action', 'high'));
    result.metrics.push(metric('failedRequests', netDelta.failedRequests, 'count', 'CDP Network delta during action', 'high'));
    result.metrics.push(metric('totalTransferBytes', netDelta.totalTransferBytes, 'bytes', 'CDP encodedDataLength delta during action', 'medium', 'Transfer size reported by Chromium; may be incomplete for some responses.'));
    result.metrics.push(metric('totalRequestDurationMs', netDelta.totalDurationMs, 'ms', 'Sum of (loadingFinished-loadingStart) deltas from CDP', 'medium', 'Sum of request durations; overlapping requests make this not equivalent to wall-clock time.'));
    result.metrics.push(...ltDelta);
    result.metrics.push(...memory);

    notes.push(`Conversation index: ${idx}${name ? ` (${name})` : ''}.`);
    notes.push(`Rendering stability: ${stable.stable ? 'stable' : 'timed out waiting for stability'} (last count ${stable.messageCount}, waited ${stable.waitedMs}ms).`);
    if (!config.selectors.messageSkeleton) notes.push('messageSkeleton selector not configured; stability proxy may include skeleton-to-content transitions as stable.');
    notes.push('Completion uses visible message selector + stability proxy; not a direct app signal.');
    result.network = netDelta;
    result.notes = notes;
    result.success = true;
    invalidateMissingRequiredMetrics(result, [
      { name: 'timeToFirstVisibleMessageMs' },
      { name: 'messageRequests' },
    ]);
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
