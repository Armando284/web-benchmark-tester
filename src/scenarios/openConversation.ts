import { clickConversation, resolveConversationTarget, clickResolvedConversation, armPerceivedProbe, readPerceivedProbe, waitForFirstVisibleMessage, waitForLoadingToClear, waitForRenderingStable, countAllMessages, waitForConversationChange, stableDeltaMs } from '../browser/helpers.js';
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
    await armPerceivedProbe(ctx.page, name);
    const clicked = await clickConversation(ctx.page, config.selectors, idx, name);
    await waitForConversationChange(ctx.page, config.selectors, clicked.beforeKey, name, config.timeoutMs);

    await waitForFirstVisibleMessage(ctx.page, config.selectors, config.timeoutMs);
    const tFirst = Date.now();

    const loading = await waitForLoadingToClear(ctx.page, config.selectors, config.timeoutMs);
    const tLoadingCleared = Date.now();

    const stable = await waitForRenderingStable(ctx.page, config.selectors, { quietMs: 1000, timeoutMs: Math.min(config.timeoutMs, 15000) });
    const stableMs = stableDeltaMs(t0, stable.lastChangeWallMs, stable.stable);

    // Ensure at least 3s from click before reading perceived probe (gives background work time to settle)
    const elapsedSinceClick = Date.now() - t0;
    if (elapsedSinceClick < 3000) await ctx.page.waitForTimeout(3000 - elapsedSinceClick);
    const perceived = await readPerceivedProbe(ctx.page);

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

    // Perceived metrics (browser clock, lower is better)
    result.metrics.push(metric('perceivedFeedbackMs', perceived?.feedbackAt ?? null, 'ms', 'In-page probe: first header/skeleton/message change after click (performance.now)', perceived?.feedbackAt !== null ? 'high' : 'low', perceived?.feedbackAt === null ? 'No feedback change observed within probe window.' : undefined));
    result.metrics.push(metric('perceivedSkeletonMs', perceived?.skeletonAt ?? null, 'ms', 'In-page probe: first messageSkeleton appearance after click', perceived?.skeletonAt !== null ? 'high' : 'low'));
    result.metrics.push(metric('perceivedSkeletonDurationMs', perceived?.skeletonDurationMs ?? null, 'ms', 'In-page probe: skeletonGoneAt - skeletonAt', perceived?.skeletonDurationMs !== null ? 'high' : 'low'));
    result.metrics.push(metric('perceivedFirstMessageMs', perceived?.firstMessageAt ?? null, 'ms', 'In-page probe: first visible article[data-message-id] not seen before click, matching expectedHeader if given', perceived?.firstMessageAt !== null ? 'high' : 'low', 'Required signal: if null the iteration is invalid (previous-conversation message not distinguished).'));
    result.metrics.push(metric('perceivedAtBottomMs', perceived?.atBottomAt ?? null, 'ms', 'In-page probe: scroll container at bottom and stable 500ms after first message', perceived?.atBottomAt !== null ? 'high' : 'low', 'Signal that the conversation is ready to read (Klack opens at the last message).'));
    result.metrics.push(metric('perceivedScrollJumps', perceived?.scrollJumps ?? null, 'count', 'In-page probe: scroll container left bottom without real user input', 'high'));
    result.metrics.push(metric('perceivedClsAfterClick', perceived?.clsAfterClick ?? null, 'score', 'In-page probe: CLS sum after click (excludes recent input)', 'high'));
    result.metrics.push(metric('perceivedClsAfterFirstMessage', perceived?.clsAfterFirstMessage ?? null, 'score', 'In-page probe: CLS sum after first visible message', 'high'));
    result.metrics.push(metric('perceivedInteractionMaxMs', perceived?.interactionMaxMs ?? null, 'ms', 'In-page probe: max pointerdown/pointerup/click/keydown duration after click', 'high'));
    result.metrics.push(metric('perceivedTbtMs', perceived?.tbtMs ?? null, 'ms', 'In-page probe: TBT (sum(max(0,dur-50)) for long tasks in first 3000ms after click)', 'high'));
    result.metrics.push(metric('perceivedMaxFrameGapMs', perceived?.maxFrameGapMs ?? null, 'ms', 'In-page probe: max rAF gap in first 2000ms after click', 'high'));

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
      { name: 'perceivedFirstMessageMs', reason: 'perceivedFirstMessageMs is required to confirm the correct conversation loaded' },
    ]);
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
    result.notes = notes;
    return result;
  }
}
