import type { Page } from 'playwright';
import { NetworkCollector, diffNetworkSummary, summarizeEndpoint, sum, summarizeServerTimingEntries } from '../collectors/network.js';
import { collectLongTaskDelta, snapshotLongTaskCount } from '../collectors/long-tasks.js';
import { collectMemoryMetrics } from '../collectors/memory.js';
import { waitForNetworkQuiesce, readHistoryTotal } from '../browser/helpers.js';
import type { CDPSession } from 'playwright';
import type { MetricValue, NetworkSummary, ScenarioIterationResult, ScenarioName, EnvironmentName, RunMode, BenchmarkConfig } from '../types/index.js';
import { nowIso } from '../utils/time.js';

function parseServerTimingHeaderNames(header: string): string[] {
  return header.split(',').map(p => p.trim().split(';')[0]?.trim() ?? '').filter(Boolean);
}

export interface ScenarioContext {
  page: Page;
  cdp: CDPSession;
  network: NetworkCollector;
  scenario: ScenarioName;
  environment: EnvironmentName;
  iteration: number;
  runMode: RunMode;
}

export function baseResult(ctx: ScenarioContext): ScenarioIterationResult {
  return {
    scenario: ctx.scenario,
    environment: ctx.environment,
    iteration: ctx.iteration,
    runMode: ctx.runMode,
    timestamp: nowIso(),
    success: false,
    metrics: [],
    notes: [],
  };
}

export async function captureActionMetrics(opts: {
  page: Page;
  cdp: CDPSession;
  network: NetworkCollector;
  action: () => Promise<void>;
  extra?: () => Promise<MetricValue[]>;
}): Promise<{ metrics: MetricValue[]; network: NetworkSummary; notes: string[] }> {
  const notes: string[] = [];
  const beforeNet = opts.network.snapshot();
  const beforeLongTasks = await snapshotLongTaskCount(opts.page);
  const startMem = await collectMemoryMetrics(opts.page, opts.cdp);

  await opts.action();

  const afterMem = await collectMemoryMetrics(opts.page, opts.cdp);
  const afterNet = opts.network.snapshot();
  const netDelta = diffNetworkSummary(afterNet, beforeNet);
  const longTaskDelta = await collectLongTaskDelta(opts.page, beforeLongTasks, '');
  const extra = opts.extra ? await opts.extra() : [];

  // include heap delta as informational metric when available
  const startHeap = startMem.find((m) => m.name === 'jsHeapUsedMB')?.value;
  const endHeap = afterMem.find((m) => m.name === 'jsHeapUsedMB')?.value;
  const heapDelta: MetricValue[] = [];
  if (typeof startHeap === 'number' && typeof endHeap === 'number') {
    heapDelta.push({
      name: 'jsHeapDeltaMB',
      value: endHeap - startHeap,
      unit: 'MB',
      collectionMethod: 'delta of performance.memory.usedJSHeapSize',
      reliability: 'medium',
      limitation: 'Heap delta can be noisy due to GC timing.',
    });
  }

  return {
    metrics: [...longTaskDelta, ...afterMem, ...heapDelta, ...extra],
    network: netDelta,
    notes,
  };
}

export function metric(name: string, value: number | null, unit: MetricValue['unit'], collectionMethod: string, reliability: MetricValue['reliability'], limitation?: string): MetricValue {
  const m: MetricValue = { name, value, unit, collectionMethod, reliability };
  if (limitation) m.limitation = limitation;
  return m;
}

export function invalidateMissingRequiredMetrics(result: ScenarioIterationResult, required: Array<{ name: string; predicate?: (v: number | null) => boolean; reason?: string }>): void {
  const missing: string[] = [];
  for (const req of required) {
    const m = result.metrics.find((x) => x.name === req.name);
    const v = (m?.value ?? null) as number | null;
    const ok = typeof v === 'number' && Number.isFinite(v) && (req.predicate ? req.predicate(v) : true);
    if (!ok) missing.push(req.reason ?? req.name);
  }
  if (missing.length > 0) {
    result.success = false;
    result.error = `Missing or invalid required metrics: ${missing.join(', ')}`;
    result.notes = [...(result.notes ?? []), result.error];
  }
}

export async function collectReplyCountAndQuiesce(opts: {
  page: Page;
  config: BenchmarkConfig;
  network: NetworkCollector;
  actionStartWallMs: number;
}): Promise<{ metrics: MetricValue[]; notes: string[] }> {
  const notes: string[] = [];
  const metrics: MetricValue[] = [];
  const quietMs = opts.config.networkQuiesceMs ?? 1500;
  const q = await waitForNetworkQuiesce(opts.page, () => opts.network.lastActivityAt(), quietMs, Math.min(opts.config.timeoutMs, 15000));
  const quiesceSinceActionMs = Math.max(0, q.waitedMs - quietMs);
  metrics.push(metric('networkQuiesceMs', quiesceSinceActionMs, 'ms', `Time from action end to network quiet window start (waited ${q.waitedMs}ms minus quiet window ${quietMs}ms)`, q.quiesced ? 'medium' : 'low', q.quiesced ? 'Network quiesce is a proxy for deferred background requests settling; not proof of app-level completion. Ignores configured URL patterns (presence/heartbeat/sse by default).' : `Did not quiesce within timeout (waited ${q.waitedMs}ms).`));
  metrics.push(metric('networkQuiesced', q.quiesced ? 1 : 0, 'count', 'Boolean-as-count for network quiesce', 'medium'));

  const records = opts.network.recordsSince(opts.actionStartWallMs);
  const ignored = opts.network.ignoredCountSince(opts.actionStartWallMs);
  if (ignored > 0) notes.push(`Ignored network requests during action window (presence/events/unread by config): ${ignored}.`);
  const replyRecords = records.filter(r => /\/reply-counts(\?|$)/.test(r.url));
  const reply = summarizeEndpoint(replyRecords);
  metrics.push(metric('replyCountRequests', reply.count, 'count', 'CDP requests matching /reply-counts during action window', 'high'));
  metrics.push(metric('replyCountFailedRequests', reply.failed, 'count', 'CDP failed/status>=400 requests matching /reply-counts', 'high'));
  metrics.push(metric('replyCountTransferBytes', reply.transferBytes, 'bytes', 'CDP encodedDataLength sum for /reply-counts', 'medium'));
  metrics.push(metric('replyCountDurationMs', reply.durationMs, 'ms', 'Sum of /reply-counts request durations (overlapping possible)', 'medium'));
  const stSum = sum(reply.serverTimingDurationsMs);
  metrics.push(metric('replyCountServerTimingDurMs', reply.serverTimingDurationsMs.length > 0 ? stSum : null, 'ms', 'Sum of parsed Server-Timing dur= values from /reply-counts responses', reply.serverTimingDurationsMs.length > 0 ? 'high' : 'low', reply.serverTimingDurationsMs.length > 0 ? 'Parsed from Server-Timing header (e.g. p-*;dur=...).' : 'No Server-Timing dur values observed on /reply-counts responses.'));
  const replyServerTimingHeaders = replyRecords.map(r => r.serverTiming).filter((v): v is string => typeof v === 'string' && v.length > 0);
  const rst = summarizeServerTimingEntries(replyServerTimingHeaders);
  metrics.push(metric('replyCountPlatformCalls', replyServerTimingHeaders.length > 0 ? rst.platformCallCount : null, 'count', 'Count of Server-Timing p-* entries on /reply-counts responses', replyServerTimingHeaders.length > 0 ? 'high' : 'low', replyServerTimingHeaders.length > 0 ? 'Counts platform calls from Server-Timing p-* entries.' : 'No Server-Timing header observed on /reply-counts responses.'));
  metrics.push(metric('replyCountPerMessageReplyCalls', replyServerTimingHeaders.length > 0 ? rst.perMessageReplyCalls : null, 'count', 'Count of per-message reply platform calls on /reply-counts (p-comments-id-replies*)', replyServerTimingHeaders.length > 0 ? 'high' : 'low', 'Primary card metric component. Counts only per-message reply fetch entries, not counter KV reads.'));
  metrics.push(metric('replyCountCounterKvCalls', replyServerTimingHeaders.length > 0 ? rst.counterKvCalls : null, 'count', 'Count of counter-KV platform calls on /reply-counts (p-store-kv-klack-3Areplies-3A*)', replyServerTimingHeaders.length > 0 ? 'high' : 'low', 'Counts reply-counter KV reads separately from per-message reply calls.'));
  metrics.push(metric('replyCountPlatformTimeMs', replyServerTimingHeaders.length > 0 ? rst.platformDurMs : null, 'ms', 'Sum of dur for Server-Timing p-* entries on /reply-counts responses', replyServerTimingHeaders.length > 0 ? 'high' : 'low'));

  const messagesRecords = records.filter(r => /\/messages(\?|$)/.test(r.url));
  const messagesReq = summarizeEndpoint(messagesRecords);
  metrics.push(metric('messageRequests', messagesReq.count, 'count', 'CDP requests matching /messages during action window', 'high'));
  metrics.push(metric('messageFailedRequests', messagesReq.failed, 'count', 'Failed/status>=400 /messages requests during action window', 'high'));
  metrics.push(metric('messageTransferBytes', messagesReq.transferBytes, 'bytes', 'Transfer bytes for /messages requests during action window', 'medium'));
  metrics.push(metric('messageDurationMs', messagesReq.durationMs, 'ms', 'Sum of /messages request durations during action window', 'medium'));
  const msgStSum = sum(messagesReq.serverTimingDurationsMs);
  metrics.push(metric('messageServerTimingDurMs', messagesReq.serverTimingDurationsMs.length > 0 ? msgStSum : null, 'ms', 'Sum of parsed Server-Timing dur= values from /messages responses', messagesReq.serverTimingDurationsMs.length > 0 ? 'high' : 'low', messagesReq.serverTimingDurationsMs.length > 0 ? 'Parsed from Server-Timing header (e.g. p-*;dur=...).' : 'No Server-Timing dur values observed on /messages responses.'));
  const msgServerTimingHeaders = messagesRecords.map(r => r.serverTiming).filter((v): v is string => typeof v === 'string' && v.length > 0);
  const st = summarizeServerTimingEntries(msgServerTimingHeaders);
  metrics.push(metric('messagePlatformCalls', msgServerTimingHeaders.length > 0 ? st.platformCallCount : null, 'count', 'Count of Server-Timing p-* entries on /messages responses (platform calls)', msgServerTimingHeaders.length > 0 ? 'high' : 'low', msgServerTimingHeaders.length > 0 ? 'Counts platform calls from Server-Timing p-* entries.' : 'No Server-Timing header observed on /messages responses.'));
  metrics.push(metric('messagePerMessageReplyCalls', msgServerTimingHeaders.length > 0 ? st.perMessageReplyCalls : null, 'count', 'Count of per-message reply platform calls on /messages (p-comments-id-replies*)', msgServerTimingHeaders.length > 0 ? 'high' : 'low', 'Primary card metric component. Counts only per-message reply fetch entries, not counter KV reads.'));
  metrics.push(metric('messageCounterKvCalls', msgServerTimingHeaders.length > 0 ? st.counterKvCalls : null, 'count', 'Count of counter-KV platform calls on /messages (p-store-kv-klack-3Areplies-3A*)', msgServerTimingHeaders.length > 0 ? 'high' : 'low', 'Counts reply-counter KV reads separately from per-message reply calls.'));
  metrics.push(metric('messagePlatformTimeMs', msgServerTimingHeaders.length > 0 ? st.platformDurMs : null, 'ms', 'Sum of dur for Server-Timing p-* entries on /messages responses', msgServerTimingHeaders.length > 0 ? 'high' : 'low', msgServerTimingHeaders.length > 0 ? 'Sums dur of p-* platform call entries only.' : 'No Server-Timing header observed on /messages responses.'));

  const totalPerMessageReplyCalls = (msgServerTimingHeaders.length > 0 || replyServerTimingHeaders.length > 0)
    ? (msgServerTimingHeaders.length > 0 ? st.perMessageReplyCalls : 0) + (replyServerTimingHeaders.length > 0 ? rst.perMessageReplyCalls : 0)
    : null;
  metrics.push(metric('totalPerMessageReplyCalls', totalPerMessageReplyCalls, 'count', 'Per-message reply platform calls across /messages + /reply-counts', totalPerMessageReplyCalls !== null ? 'high' : 'low', 'Primary card metric. Lower is better. Missing when no Server-Timing headers observed.'));

  if (msgServerTimingHeaders.length > 0 || replyServerTimingHeaders.length > 0) {
    notes.push(`Message Server-Timing entries: ${st.entryNames.join(', ') || '(none parsed)'}.`);
    notes.push(`Reply-count Server-Timing entries: ${rst.entryNames.join(', ') || '(none parsed)'}.`);
    const g = globalThis as any;
    g.__benchServerTimingLogs = g.__benchServerTimingLogs ?? { messages: 0, replyCounts: 0 };
    const verbose = process.env.BENCHMARK_VERBOSE === '1' || process.argv.includes('--verbose');
    if (verbose) {
      if (g.__benchServerTimingLogs.messages < 3 && msgServerTimingHeaders.length > 0) {
        for (const h of msgServerTimingHeaders.slice(0, 3 - g.__benchServerTimingLogs.messages)) {
          console.log('[verbose] /api/messages Server-Timing raw header:', h);
          console.log('[verbose] /api/messages Server-Timing parsed names:', parseServerTimingHeaderNames(h));
          g.__benchServerTimingLogs.messages++;
        }
      }
      if (g.__benchServerTimingLogs.replyCounts < 3 && replyServerTimingHeaders.length > 0) {
        for (const h of replyServerTimingHeaders.slice(0, 3 - g.__benchServerTimingLogs.replyCounts)) {
          console.log('[verbose] /reply-counts Server-Timing raw header:', h);
          console.log('[verbose] /reply-counts Server-Timing parsed names:', parseServerTimingHeaderNames(h));
          g.__benchServerTimingLogs.replyCounts++;
        }
      }
    }
  } else {
    notes.push('No Server-Timing headers observed on /messages or /reply-counts; platform-call attribution is unavailable for this iteration.');
  }

  const historyTotal = await readHistoryTotal(opts.page, opts.config.selectors);
  metrics.push(metric('historyTotalMessages', historyTotal, 'count', 'Text/attribute-derived count from selectors.historyTotal (if configured)', historyTotal === null ? 'low' : 'medium', historyTotal === null ? 'selectors.historyTotal not configured or not found.' : 'App-reported total; preferred over DOM node/message count in virtualized lists.'));

  notes.push(`Network quiesce: ${q.quiesced ? 'yes' : 'no'} (${quiesceSinceActionMs}ms to quiet, quiet window=${quietMs}ms).`);
  if (reply.count > 0) notes.push(`Reply-count requests: ${reply.count}, failed=${reply.failed}, server-timing dur sum=${reply.serverTimingDurationsMs.length ? stSum : 'n/a'}ms.`);
  if (messagesReq.count > 0) notes.push(`Message requests: ${messagesReq.count}, failed=${messagesReq.failed}, server-timing dur sum=${messagesReq.serverTimingDurationsMs.length ? msgStSum : 'n/a'}ms.`);
  return { metrics, notes };
}
