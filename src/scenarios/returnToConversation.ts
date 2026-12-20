import { resolveConversationTarget, clickResolvedConversation, waitForFirstVisibleMessage, waitForRenderingStable, countAllMessages, waitForConversationChange, stableDeltaMs } from '../browser/helpers.js';
import { diffNetworkSummary } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { metric, baseResult, invalidateMissingRequiredMetrics, type ScenarioContext } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

async function visit(ctx: ScenarioContext, config: BenchmarkConfig, index: number, name?: string) {
  const target = await resolveConversationTarget(ctx.page, config.selectors, index, name);
  const beforeNet = ctx.network.snapshot();
  const beforeLt = await snapshotLongTaskCount(ctx.page);
  const t0 = Date.now();
  const clicked = await clickResolvedConversation(target);
  await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, name, config.timeoutMs);
  await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
  const tFirst = Date.now();
  const stable = await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 800, timeoutMs: Math.min(config.timeoutMs, 15000) });
  const stableMs = stableDeltaMs(t0, stable.lastChangeWallMs, stable.stable);
  const netDelta = diffNetworkSummary(ctx.network.snapshot(), beforeNet);
  const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, '');
  const msgs = await countAllMessages(ctx.page, config.selectors);
  return { tFirst: tFirst - t0, tStableMs: stableMs, stable, netDelta, ltDelta, msgs };
}

export async function runReturnToConversation(ctx: ScenarioContext, config: BenchmarkConfig) {
  const result = baseResult(ctx);
  const notes: string[] = [];
  try {
    const { firstIndex, secondIndex, firstName, secondName, returnDelayMs } = config.scenarios.returnToConversation;
    // First visit to target
    const first = await visit(ctx, config, firstIndex, firstName);
    // Visit another conversation
    await visit(ctx, config, secondIndex, secondName);
    if (returnDelayMs && returnDelayMs > 0) {
      notes.push(`Waiting ${returnDelayMs}ms before return visit.`);
      await ctx.page.waitForTimeout(returnDelayMs);
    }
    // Return to target
    const second = await visit(ctx, config, firstIndex, firstName);

    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);
    result.metrics.push(metric('firstVisitTimeToFirstVisibleMessageMs', first.tFirst, 'ms', 'Date.now delta click->first visible message (first visit)', 'high'));
    result.metrics.push(metric('returnVisitTimeToFirstVisibleMessageMs', second.tFirst, 'ms', 'Date.now delta click->first visible message (return visit)', 'high'));
    result.metrics.push(metric('cacheBenefitMs', first.tFirst - second.tFirst, 'ms', 'firstVisitTimeToFirstVisibleMessageMs - returnVisitTimeToFirstVisibleMessageMs', 'medium', 'Positive means return visit was faster. Can be influenced by noise; not proof of caching mechanism.'));
    result.metrics.push(metric('firstVisitTotalRequests', first.netDelta.totalRequests, 'count', 'CDP network delta (first visit)', 'high'));
    result.metrics.push(metric('returnVisitTotalRequests', second.netDelta.totalRequests, 'count', 'CDP network delta (return visit)', 'high'));
    result.metrics.push(metric('firstVisitTotalTransferBytes', first.netDelta.totalTransferBytes, 'bytes', 'CDP transfer bytes delta (first visit)', 'medium'));
    result.metrics.push(metric('returnVisitTotalTransferBytes', second.netDelta.totalTransferBytes, 'bytes', 'CDP transfer bytes delta (return visit)', 'medium'));
    result.metrics.push(metric('timeToFirstVisibleMessageMs', second.tFirst, 'ms', 'Return-visit primary latency (alias)', 'high', 'Alias for comparison convenience; primary cache metric is cacheBenefitMs.'));
    result.metrics.push(metric('messagesRendered', second.msgs, 'count', 'Message count on return visit', 'high'));
    result.metrics.push(metric('totalRequests', second.netDelta.totalRequests, 'count', 'Return-visit requests (alias)', 'high'));
    const ltCount = second.ltDelta.find(m => m.name === 'LongTaskCount')?.value ?? null;
    const ltTotal = second.ltDelta.find(m => m.name === 'LongTaskTotalMs')?.value ?? null;
    result.metrics.push(metric('longTaskCount', typeof ltCount === 'number' ? ltCount : null, 'count', 'Long tasks during return visit', 'medium'));
    result.metrics.push(metric('longTaskTotalMs', typeof ltTotal === 'number' ? ltTotal : null, 'ms', 'Long task total during return visit', 'medium'));
    result.metrics.push(...memory);

    notes.push(`Visited ${firstIndex} (first), then ${secondIndex}, then returned to ${firstIndex}.`);
    notes.push(`First stable=${first.stable.stable}, return stable=${second.stable.stable}.`);
    if (!config.selectors.messageSkeleton) notes.push('messageSkeleton selector not configured; stability proxy may include skeleton-to-content transitions as stable.');
    notes.push('Cache benefit is inferred from timing/request deltas; no app instrumentation was used.');
    result.network = second.netDelta;
    result.notes = notes;
    result.success = true;
    invalidateMissingRequiredMetrics(result, [{ name: 'timeToFirstVisibleMessageMs' }]);
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
