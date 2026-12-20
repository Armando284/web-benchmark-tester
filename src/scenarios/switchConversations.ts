import { clickConversation, resolveConversationTarget, clickResolvedConversation, armPerceivedProbe, readPerceivedProbe, waitForFirstVisibleMessage, waitForRenderingStable, countAllMessages, waitForConversationChange, stableDeltaMs } from '../browser/helpers.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { diffNetworkSummary } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { metric, baseResult, collectReplyCountAndQuiesce, invalidateMissingRequiredMetrics, type ScenarioContext } from './common.js';
import type { BenchmarkConfig } from '../types/index.js';

interface SwitchResult {
  t0: number;
  tFirst: number;
  stableMs: number | null;
  stable: { stable: boolean; messageCount: number; waitedMs: number; lastChangeWallMs: number | null };
  netDelta: any;
  ltDelta: any[];
  msgCount: number;
  extra: any;
  perceived: any;
  elapsedSinceClick: number;
}

async function measureSwitch(ctx: ScenarioContext, config: BenchmarkConfig, targetIndex: number, targetName: string | undefined, prefix: string): Promise<SwitchResult> {
  const target = await resolveConversationTarget(ctx.page, config.selectors, targetIndex, targetName);
  const beforeNet = ctx.network.snapshot();
  const beforeLt = await snapshotLongTaskCount(ctx.page);
  const actionStartWallMs = Date.now();
  const t0 = Date.now();
  await armPerceivedProbe(ctx.page, targetName);
  const clicked = await clickResolvedConversation(target);
  await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, targetName, config.timeoutMs);
  await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
  const tFirst = Date.now();
  const stable = await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 800, timeoutMs: Math.min(config.timeoutMs, 15000) });
  const stableMs = stableDeltaMs(t0, stable.lastChangeWallMs, stable.stable);

  // Ensure at least 3s from click before reading perceived probe
  const elapsedSinceClick = Date.now() - t0;
  if (elapsedSinceClick < 3000) await ctx.page.waitForTimeout(3000 - elapsedSinceClick);
  const perceived = await readPerceivedProbe(ctx.page);

  const extra = await collectReplyCountAndQuiesce({ page: ctx.page, config, network: ctx.network, actionStartWallMs });
  const netDelta = diffNetworkSummary(ctx.network.snapshot(), beforeNet);
  const ltDelta = await collectLongTaskDelta(ctx.page, beforeLt, prefix);
  const msgCount = await countAllMessages(ctx.page, config.selectors);
  return { t0, tFirst, stableMs, stable, netDelta, ltDelta, msgCount, extra, perceived, elapsedSinceClick };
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

    // Perceived metrics (browser clock, lower is better) - primary switch (to second)
    const pfx = (p: any, name: string) => (v: any) => metric(`${name}.${p}`, v, 'ms', `In-page probe: ${p} (switch to second)`, v !== null ? 'high' : 'low');
    result.metrics.push(metric('switchToSecond.perceivedFeedbackMs', toSecond.perceived?.feedbackAt ?? null, 'ms', 'In-page probe: feedback after click (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedFirstMessageMs', toSecond.perceived?.firstMessageAt ?? null, 'ms', 'In-page probe: first visible message (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedAtBottomMs', toSecond.perceived?.atBottomAt ?? null, 'ms', 'In-page probe: at bottom stable (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedSkeletonMs', toSecond.perceived?.skeletonAt ?? null, 'ms', 'In-page probe: skeleton appearance (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedSkeletonDurationMs', toSecond.perceived?.skeletonDurationMs ?? null, 'ms', 'In-page probe: skeleton duration (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedScrollJumps', toSecond.perceived?.scrollJumps ?? null, 'count', 'In-page probe: scroll jumps (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedClsAfterClick', toSecond.perceived?.clsAfterClick ?? null, 'score', 'In-page probe: CLS after click (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedClsAfterFirstMessage', toSecond.perceived?.clsAfterFirstMessage ?? null, 'score', 'In-page probe: CLS after first message (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedInteractionMaxMs', toSecond.perceived?.interactionMaxMs ?? null, 'ms', 'In-page probe: max interaction duration (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedTbtMs', toSecond.perceived?.tbtMs ?? null, 'ms', 'In-page probe: TBT (switch to second)', 'high'));
    result.metrics.push(metric('switchToSecond.perceivedMaxFrameGapMs', toSecond.perceived?.maxFrameGapMs ?? null, 'ms', 'In-page probe: max frame gap (switch to second)', 'high'));

    // Perceived metrics - cached return (to first)
    result.metrics.push(metric('switchBackToFirst.perceivedFeedbackMs', toFirst.perceived?.feedbackAt ?? null, 'ms', 'In-page probe: feedback after click (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedFirstMessageMs', toFirst.perceived?.firstMessageAt ?? null, 'ms', 'In-page probe: first visible message (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedAtBottomMs', toFirst.perceived?.atBottomAt ?? null, 'ms', 'In-page probe: at bottom stable (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedSkeletonMs', toFirst.perceived?.skeletonAt ?? null, 'ms', 'In-page probe: skeleton appearance (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedSkeletonDurationMs', toFirst.perceived?.skeletonDurationMs ?? null, 'ms', 'In-page probe: skeleton duration (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedScrollJumps', toFirst.perceived?.scrollJumps ?? null, 'count', 'In-page probe: scroll jumps (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedClsAfterClick', toFirst.perceived?.clsAfterClick ?? null, 'score', 'In-page probe: CLS after click (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedClsAfterFirstMessage', toFirst.perceived?.clsAfterFirstMessage ?? null, 'score', 'In-page probe: CLS after first message (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedInteractionMaxMs', toFirst.perceived?.interactionMaxMs ?? null, 'ms', 'In-page probe: max interaction duration (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedTbtMs', toFirst.perceived?.tbtMs ?? null, 'ms', 'In-page probe: TBT (switch back to first)', 'high'));
    result.metrics.push(metric('switchBackToFirst.perceivedMaxFrameGapMs', toFirst.perceived?.maxFrameGapMs ?? null, 'ms', 'In-page probe: max frame gap (switch back to first)', 'high'));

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
    invalidateMissingRequiredMetrics(result, [{ name: 'timeToFirstVisibleMessageMs' }, { name: 'switchToSecond.perceivedFirstMessageMs', reason: 'perceivedFirstMessageMs required on primary switch' }]);
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
