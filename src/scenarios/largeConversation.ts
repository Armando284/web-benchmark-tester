import { resolveConversationTarget, clickResolvedConversation, waitForConversationChange, waitForFirstVisibleMessage, waitForRenderingStable, countAllMessages, resolveScrollSelector, stableDeltaMs } from '../browser/helpers.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { diffNetworkSummary, summarizeEndpoint } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { measureScrollResponsiveness } from '../collectors/responsiveness.js';
import { metric, baseResult, collectReplyCountAndQuiesce, invalidateMissingRequiredMetrics, type ScenarioContext } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

export async function runLargeConversation(ctx: ScenarioContext, config: BenchmarkConfig) {
  const result = baseResult(ctx);
  const notes: string[] = [];
  try {
    const { conversationIndex, conversationName, scrollSteps } = config.scenarios.largeConversation;
    const target = await resolveConversationTarget(ctx.page, config.selectors, conversationIndex, conversationName);
    const beforeNet = ctx.network.snapshot();
    const beforeLt = await snapshotLongTaskCount(ctx.page);
    const actionStartWallMs = Date.now();
    const t0 = Date.now();
    const clicked = await clickResolvedConversation(target);
    await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, conversationName, config.timeoutMs);
    await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
    const tFirst = Date.now();
    const stable = await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 1500, timeoutMs: Math.min(config.timeoutMs, 30000) });
    const stableMs = stableDeltaMs(t0, stable.lastChangeWallMs, stable.stable);

    // scroll to exercise rendering of large history
    const scrollSelector = await resolveScrollSelector(ctx.page, config.selectors);
    const scrollStartWallMs = Date.now();
    const scroll = await measureScrollResponsiveness(ctx.page, {
      scrollSelector,
      steps: scrollSteps,
      distancePx: config.scenarios.largeConversation.scrollDistancePx ?? 600,
      delayMs: 80,
      direction: 'up',
      settleMs: config.scrollSettleMs ?? 1600,
    });
    const scrollEndWallMs = Date.now();

    const extra = await collectReplyCountAndQuiesce({ page: ctx.page, config, network: ctx.network, actionStartWallMs });
    const netDelta = diffNetworkSummary(ctx.network.snapshot(), beforeNet);
    const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, '');
    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);
    const msgCount = await countAllMessages(ctx.page, config.selectors);

    result.metrics.push(metric('timeToFirstVisibleMessageMs', tFirst - t0, 'ms', 'Date.now delta click->first visible message', 'high'));
    result.metrics.push(metric('timeToRenderingStableMs', stableMs, 'ms', 'Date.now delta click->last observed message-count change (proxy)', stable.stable ? (config.selectors.messageSkeleton ? 'medium' : 'low') : 'low', 'Stability proxy: message count unchanged for 1.5s (200ms poll). Excludes quiet window. Weak for virtualized lists; use timeToFirstVisibleMessageMs as primary signal.'));
    result.metrics.push(metric('messagesRendered', msgCount, 'count', 'message selector count', 'high'));
    result.metrics.push(metric('totalRequests', netDelta.totalRequests, 'count', 'CDP network delta', 'high'));
    result.metrics.push(metric('totalTransferBytes', netDelta.totalTransferBytes, 'bytes', 'CDP transfer bytes delta', 'medium'));
    result.metrics.push(metric('totalRequestDurationMs', netDelta.totalDurationMs, 'ms', 'Sum request durations delta', 'medium'));
    // alias for insights
    const ltCount = ltDelta.find(m => m.name === 'LongTaskCount')?.value ?? null;
    const ltTotal = ltDelta.find(m => m.name === 'LongTaskTotalMs')?.value ?? null;
    result.metrics.push(metric('longTaskCount', typeof ltCount === 'number' ? ltCount : null, 'count', 'Long tasks during scenario window', 'medium'));
    result.metrics.push(metric('longTaskTotalMs', typeof ltTotal === 'number' ? ltTotal : null, 'ms', 'Long task total during scenario window', 'medium'));
    result.metrics.push(...ltDelta);
    result.metrics.push(...memory);
    // scroll metrics (prefixed to avoid confusion)
    for (const m of scroll.metrics) {
      result.metrics.push({ ...m, name: `scroll.${m.name}` });
    }
    // also expose friendly names if present
    const scrollDur = scroll.metrics.find(m => m.name === 'scrollOperationDurationMs');
    if (scrollDur) result.metrics.push(metric('scrollOperationDurationMs', scrollDur.value, 'ms', scrollDur.collectionMethod, scrollDur.reliability));
    const moved = scroll.metrics.find(m=>m.name==='scrollMovedPx')?.value ?? null;
    const scrollTopChanged = scroll.metrics.find(m=>m.name==='scrollTopChanged')?.value ?? null;
    if (moved !== null) result.metrics.push(metric('scrollMovedPx', moved, 'count', 'abs(scrollTop end-start) from scroll measurement', 'high'));
    if (scrollTopChanged !== null) result.metrics.push(metric('scrollTopChanged', scrollTopChanged, 'count', '1 when scrollTop changed during scroll measurement', 'high'));

    // /messages requests during scroll window (history loads)
    const scrollRecords = ctx.network.recordsSince(scrollStartWallMs).filter(r => r.timestampMs <= scrollEndWallMs);
    const scrollMessages = summarizeEndpoint(scrollRecords.filter(r => /\/messages(\?|$)/.test(r.url)));
    result.metrics.push(metric('scrollMessageRequests', scrollMessages.count, 'count', 'CDP /messages requests during scroll window', 'high', 'Counts requests whose request start fell inside the scroll window.'));
    result.metrics.push(metric('scrollMessageFailedRequests', scrollMessages.failed, 'count', 'Failed/status>=400 /messages requests during scroll window', 'high'));

    result.metrics.push(...extra.metrics);
    notes.push(`Large conversation: index=${conversationIndex}${conversationName ? ` name=${conversationName}` : ''}, scroll steps: ${scrollSteps} (upward).`);
    notes.push(`Rendering stability: ${stable.stable ? 'stable' : 'timed out'} (count ${stable.messageCount}, waited ${stable.waitedMs}ms).`);
    if (!config.selectors.messageSkeleton) notes.push('messageSkeleton selector not configured; stability proxy may include skeleton-to-content transitions as stable.');
    notes.push('Scroll metrics are approximate (rAF-based), not compositor-ground-truth FPS.');
    notes.push('For virtualized histories, prefer historyTotalMessages over DOM/message node counts.');
    notes.push(`Scroll window /messages requests: ${scrollMessages.count} (failed ${scrollMessages.failed}).`);
    notes.push(...extra.notes);
    result.network = netDelta;
    result.notes = notes;
    result.success = true;
    const required: Array<{ name: string; predicate?: (v: number | null) => boolean; reason?: string }> = [
      { name: 'scrollMovedPx', predicate: (v: number | null) => (v ?? 0) > 0, reason: 'scrollMovedPx > 0 (scroll did not move; check selector/direction/anchor)' },
      { name: 'scrollTopChanged', predicate: (v: number | null) => (v ?? 0) > 0, reason: 'scrollTopChanged == 1 (scrollTop unchanged)' },
    ];
    // historyTotalMessages is only required when the environment has the historyTotal capability
    if (config.selectors.historyTotal && config.selectors.historyTotal.trim()) {
      required.unshift({ name: 'historyTotalMessages' });
    }
    invalidateMissingRequiredMetrics(result, required);
    if ((moved ?? 0) <= 0 || (scrollTopChanged ?? 0) <= 0) {
      result.error = `Scroll did not move (scrollMovedPx=${moved ?? 'n/a'}, scrollTopChanged=${scrollTopChanged ?? 'n/a'}). Check scrollContainer/direction/opening anchor.`;
    }
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
