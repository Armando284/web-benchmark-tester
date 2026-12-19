import { clickConversation, waitForConversationChange, waitForFirstVisibleMessage, waitForRenderingStable, countAllMessages, resolveScrollSelector } from '../browser/helpers.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { diffNetworkSummary } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { measureScrollResponsiveness } from '../collectors/responsiveness.js';
import { metric, baseResult, collectReplyCountAndQuiesce, type ScenarioContext } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

export async function runLargeConversation(ctx: ScenarioContext, config: BenchmarkConfig) {
  const result = baseResult(ctx);
  const notes: string[] = [];
  try {
    const { conversationIndex, conversationName, scrollSteps } = config.scenarios.largeConversation;
    const beforeNet = ctx.network.snapshot();
    const beforeLt = await snapshotLongTaskCount(ctx.page);
    const actionStartWallMs = Date.now();
    const t0 = Date.now();
    const clicked = await clickConversation(ctx.page, config.selectors, conversationIndex, conversationName);
    await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, conversationName, config.timeoutMs);
    await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
    const tFirst = Date.now();
    const stable = await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 1500, timeoutMs: Math.min(config.timeoutMs, 30000) });
    const tStable = Date.now();

    // scroll to exercise rendering of large history
    const scrollSelector = await resolveScrollSelector(ctx.page, config.selectors);
    const scroll = await measureScrollResponsiveness(ctx.page, {
      scrollSelector,
      steps: scrollSteps,
      distancePx: 600,
      delayMs: 80,
      direction: 'up',
    });

    const extra = await collectReplyCountAndQuiesce({ page: ctx.page, config, network: ctx.network, actionStartWallMs });
    const netDelta = diffNetworkSummary(ctx.network.snapshot(), beforeNet);
    const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, '');
    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);
    const msgCount = await countAllMessages(ctx.page, config.selectors);

    result.metrics.push(metric('timeToFirstVisibleMessageMs', tFirst - t0, 'ms', 'Date.now delta click->first visible message', 'high'));
    result.metrics.push(metric('timeToRenderingStableMs', tStable - t0, 'ms', 'Date.now delta click->stable proxy', stable.stable ? 'medium' : 'low', 'Stability proxy (message count unchanged for 1.5s). Not proof of full history load.'));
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
    // also expose fpsApprox/dom node count friendly names if present
    const fps = scroll.metrics.find(m => m.name === 'fpsApprox');
    if (fps) result.metrics.push(metric('fpsApprox', fps.value, 'fps', fps.collectionMethod, 'estimated', fps.limitation));
    const scrollDur = scroll.metrics.find(m => m.name === 'scrollOperationDurationMs');
    if (scrollDur) result.metrics.push(metric('scrollOperationDurationMs', scrollDur.value, 'ms', scrollDur.collectionMethod, scrollDur.reliability));

    result.metrics.push(...extra.metrics);
    const moved = scroll.metrics.find(m=>m.name==='scrollMovedPx')?.value;
    if (typeof moved === 'number' && moved <= 0) {
      notes.push(`WARNING: scroll did not move (scrollMovedPx=${moved}). Scroll metrics may be invalid for this app/config.`);
    }
    notes.push(`Large conversation: index=${conversationIndex}${conversationName ? ` name=${conversationName}` : ''}, scroll steps: ${scrollSteps} (upward).`);
    notes.push(`Rendering stability: ${stable.stable ? 'stable' : 'timed out'} (count ${stable.messageCount}, waited ${stable.waitedMs}ms).`);
    notes.push('Scroll metrics are approximate (rAF-based), not compositor-ground-truth FPS.');
    notes.push('For virtualized histories, prefer historyTotalMessages over DOM/message node counts.');
    notes.push(...extra.notes);
    result.network = netDelta;
    result.notes = notes;
    result.success = true;
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
