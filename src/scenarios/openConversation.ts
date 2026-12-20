import { clickConversation, waitForFirstVisibleMessage, waitForLoadingToClear, waitForRenderingStable, countAllMessages, waitForConversationChange } from '../browser/helpers.js';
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

    const extra = await collectReplyCountAndQuiesce({ page: ctx.page, config, network: ctx.network, actionStartWallMs });
    const afterNet = ctx.network.snapshot();
    const netDelta = diffNetworkSummary(afterNet, beforeNet);
    const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, '');
    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);
    const msgCount = await countAllMessages(ctx.page, config.selectors);

    result.metrics.push(metric('timeToFirstVisibleMessageMs', tFirst - t0, 'ms', 'Date.now delta from click to first visible message selector', 'high', 'Uses configured message selector; skeletons matching selector would be counted as messages.'));
    result.metrics.push(metric('timeToLoadingClearedMs', loading.cleared && !loading.skipped ? (tLoadingCleared - t0) : null, 'ms', 'Date.now delta from click to loading indicator hidden', loading.skipped ? 'low' : (loading.cleared ? 'medium' : 'low'), loading.skipped ? 'No loading indicator selector configured; metric omitted.' : (loading.cleared ? 'Loading indicator selector may not represent full data load.' : 'Loading indicator not observed or did not clear.')));
    // lastChangeAtMs is a performance.now() timestamp; compute relative to click using Date.now baseline.
    const stableDeltaMs = stable.stable ? Math.max(0, (Date.now() - t0) - 1000 /* quietMs */) : null;
    result.metrics.push(metric('timeToRenderingStableMs', stableDeltaMs, 'ms', 'Date.now delta click->last message-count change before quiet window (proxy)', stable.stable ? 'medium' : 'low', 'Stability proxy (message count unchanged for quiet window). Reported as last change time (quiet window subtracted), not proof of full load.'));
    result.metrics.push(metric('messagesRendered', msgCount, 'count', 'document.querySelectorAll(message selector).length', 'high'));
    result.metrics.push(metric('totalRequests', netDelta.totalRequests, 'count', 'CDP Network delta during action', 'high'));
    result.metrics.push(metric('failedRequests', netDelta.failedRequests, 'count', 'CDP Network delta during action', 'high'));
    result.metrics.push(metric('totalTransferBytes', netDelta.totalTransferBytes, 'bytes', 'CDP encodedDataLength delta during action', 'medium', 'Transfer size reported by Chromium; may be incomplete for some responses.'));
    result.metrics.push(metric('totalRequestDurationMs', netDelta.totalDurationMs, 'ms', 'Sum of (loadingFinished-loadingStart) deltas from CDP', 'medium', 'Sum of request durations; overlapping requests make this not equivalent to wall-clock time.'));
    result.metrics.push(...ltDelta);
    result.metrics.push(...memory);

    notes.push(`Conversation index: ${idx}${name ? ` (${name})` : ''}.`);
    notes.push(`Rendering stability: ${stable.stable ? 'stable' : 'timed out waiting for stability'} (last count ${stable.messageCount}, waited ${stable.waitedMs}ms).`);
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
