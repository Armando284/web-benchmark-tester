import { clickConversation, resolveConversationTarget, clickResolvedConversation, waitForFirstVisibleMessage, waitForRenderingStable, countAllMessages, waitForConversationChange, stableDeltaMs } from '../browser/helpers.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { diffNetworkSummary } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { metric, baseResult, collectReplyCountAndQuiesce, invalidateMissingRequiredMetrics, type ScenarioContext } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

async function measureSwitch(ctx: ScenarioContext, config: BenchmarkConfig, targetIndex: number, targetName: string | undefined, prefix: string) {
  const target = await resolveConversationTarget(ctx.page, config.selectors, targetIndex, targetName);
  const beforeNet = ctx.network.snapshot();
  const beforeLt = await snapshotLongTaskCount(ctx.page);
  const actionStartWallMs = Date.now();
  const t0 = Date.now();
  const clicked = await clickResolvedConversation(target);
  await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, targetName, config.timeoutMs);
  await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
  const tFirst = Date.now();
  const stable = await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 800, timeoutMs: Math.min(config.timeoutMs, 15000) });
  const stableMs = stableDeltaMs(t0, stable.lastChangeWallMs, stable.stable);
  const extra = await collectReplyCountAndQuiesce({ page: ctx.page, config, network: ctx.network, actionStartWallMs });
  const netDelta = diffNetworkSummary(ctx.network.snapshot(), beforeNet);
  const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, prefix);
  const msgCount = await countAllMessages(ctx.page, config.selectors);
  return { t0, tFirst, stableMs, stable, netDelta, ltDelta, msgCount, extra };
}

export async function runSwitchConversations(ctx: ScenarioContext, config: BenchmarkConfig) {
  const result = baseResult(ctx);
  const notes: string[] = [];
  try {
    const { firstIndex, secondIndex, firstName, secondName } = config.scenarios.switchConversations;
    // ensure we start from first conversation
    const firstClick = await clickConversation(ctx.page, config.selectors, firstIndex, firstName);
    await waitForConversationChange(ctx.page, config.selectors, firstClick.beforeKey, firstName, config.timeoutMs);
    await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
    await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 800, timeoutMs: 10000 });

    // Switch to second (uncached in this context) then back to first (potentially cached)
    const toSecond = await measureSwitch(ctx, config, secondIndex, secondName, 'switchToSecond');
    const toFirst = await measureSwitch(ctx, config, firstIndex, firstName, 'switchBackToFirst');

    const memory = await collectMemoryMetrics(ctx.page, ctx.cdp);

    // Primary metrics (switch to second)
    result.metrics.push(metric('timeToFirstVisibleMessageMs', toSecond.tFirst - toSecond.t0, 'ms', 'Date.now delta click->first visible message (switch to second)', 'high', 'Uses configured message selector.'));
    result.metrics.push(metric('timeToRenderingStableMs', toSecond.stableMs, 'ms', 'Date.now delta click->last observed message-count change (switch to second, proxy)', toSecond.stable.stable ? (config.selectors.messageSkeleton ? 'medium' : 'low') : 'low', 'Stability proxy (200ms poll, quiet-window excluded). Weak for virtualized lists; use timeToFirstVisibleMessageMs as primary.'));
    result.metrics.push(metric('messagesRendered', toSecond.msgCount, 'count', 'message selector count after switch to second', 'high'));
    result.metrics.push(metric('totalRequests', toSecond.netDelta.totalRequests, 'count', 'CDP network delta during switch to second', 'high'));
    result.metrics.push(metric('totalTransferBytes', toSecond.netDelta.totalTransferBytes, 'bytes', 'CDP transfer bytes delta during switch to second', 'medium'));
    result.metrics.push(metric('totalRequestDurationMs', toSecond.netDelta.totalDurationMs, 'ms', 'Sum request durations delta during switch to second', 'medium', 'Overlapping requests make sum != wall-clock.'));

    // Cached/return metrics
    result.metrics.push(metric('cachedTimeToFirstVisibleMessageMs', toFirst.tFirst - toFirst.t0, 'ms', 'Date.now delta click->first visible message (switch back to first)', 'high', 'May benefit from client-side cache/retained state; not guaranteed.'));
    result.metrics.push(metric('cachedTimeToRenderingStableMs', toFirst.stableMs, 'ms', 'Date.now delta click->last observed message-count change (switch back to first, proxy)', toFirst.stable.stable ? (config.selectors.messageSkeleton ? 'medium' : 'low') : 'low', 'Stability proxy (200ms poll, quiet-window excluded). Weak for virtualized lists; use timeToFirstVisibleMessageMs as primary.'));
    result.metrics.push(metric('cachedTotalRequests', toFirst.netDelta.totalRequests, 'count', 'CDP network delta during switch back to first', 'high'));
    result.metrics.push(metric('cachedTotalTransferBytes', toFirst.netDelta.totalTransferBytes, 'bytes', 'CDP transfer bytes delta during switch back to first', 'medium'));

    // Keep delta metrics with explicit prefixes for debugging; also expose normalized names below.
    result.metrics.push(...toSecond.ltDelta.map(m => ({ ...m, name: `switchToSecond${m.name}` })));
    result.metrics.push(...toFirst.ltDelta.map(m => ({ ...m, name: `switchBackToFirst${m.name}` })));
    // normalized names expected by analysis
    const ltSecondCount = toSecond.ltDelta.find(m=>m.name === 'LongTaskCount')?.value ?? null;
    const ltSecondTotal = toSecond.ltDelta.find(m=>m.name === 'LongTaskTotalMs')?.value ?? null;
    result.metrics.push(metric('longTaskCount', typeof ltSecondCount === 'number' ? ltSecondCount : null, 'count', 'Long tasks during switch to second', 'medium'));
    result.metrics.push(metric('longTaskTotalMs', typeof ltSecondTotal === 'number' ? ltSecondTotal : null, 'ms', 'Long task total during switch to second', 'medium'));

    result.metrics.push(...memory);
    // expose reply-count metrics for primary (toSecond) and cached return (toFirst)
    for (const m of toSecond.extra.metrics) result.metrics.push({ ...m, name: `switchToSecond.${m.name}` });
    for (const m of toFirst.extra.metrics) result.metrics.push({ ...m, name: `switchBackToFirst.${m.name}` });
    const replyCount = toSecond.extra.metrics.find(m=>m.name==='replyCountRequests')?.value;
    if (typeof replyCount === 'number') result.metrics.push(metric('replyCountRequests', replyCount, 'count', 'Reply-count requests during switch to second (alias)', 'high'));

    notes.push(`Switched ${firstIndex} -> ${secondIndex} -> ${firstIndex}.`);
    notes.push('First switch is used as primary latency; switch back indicates cached/retained-state behavior when present.');
    notes.push(`Stability (second): ${toSecond.stable.stable}, (back): ${toFirst.stable.stable}.`);
    if (!config.selectors.messageSkeleton) notes.push('messageSkeleton selector not configured; stability proxy may include skeleton-to-content transitions as stable.');
    notes.push(...toSecond.extra.notes.map(n=>`switchToSecond: ${n}`));
    result.network = toSecond.netDelta;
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
