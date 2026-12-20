import type { Insight, ScenarioComparison, ScenarioName } from '../types/index.js';

function getMetric(sc: ScenarioComparison, name: string) {
  return sc.metrics.find((m) => m.metricName === name);
}

function num(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function generateInsights(scenarios: ScenarioComparison[]): Insight[] {
  const insights: Insight[] = [];
  let id = 1;
  const push = (i: Omit<Insight, 'id'>) => insights.push({ id: `insight-${id++}`, ...i });

  for (const sc of scenarios) {
    const q = sc.quality;
    if (q && q.failureRateGapPctPoints !== null && q.failureRateGapPctPoints > 10) {
      push({
        scenario: sc.scenario,
        evidence: [
          `Failure rate differs by ${q.failureRateGapPctPoints.toFixed(2)} percentage points (baseline ${q.baseline.failed}/${q.baseline.total}, optimized ${q.optimized.failed}/${q.optimized.total}).`,
        ],
        potentialBottleneck: 'Survivorship bias / instability: one environment had more failed iterations, so medians may exclude harder cases.',
        recommendation: 'Inspect failed iteration errors and rerun until failure rates are comparable. Do not treat median improvements as valid when failure rates diverge materially.',
        confidence: 'high',
        category: 'inconclusive',
        priority: 'high',
        isHypothesis: false,
      });
    }
    const ttfm = getMetric(sc, 'timeToFirstVisibleMessageMs');
    const renderStable = getMetric(sc, 'timeToRenderingStableMs');
    const totalReq = getMetric(sc, 'totalRequests');
    const totalBytes = getMetric(sc, 'totalTransferBytes');
    const jsBytes = getMetric(sc, 'jsTransferBytes');
    const longTasks = getMetric(sc, 'longTaskCount');
    const longTaskTotal = getMetric(sc, 'longTaskTotalMs');
    const heap = getMetric(sc, 'jsHeapUsedMB');
    const domNodes = getMetric(sc, 'domNodeCount');
    const fps = getMetric(sc, 'fpsApprox');
    const scrollDur = getMetric(sc, 'scrollOperationDurationMs');
    const failed = getMetric(sc, 'failedRequests');
    const messagesRendered = getMetric(sc, 'messagesRendered');
    const historyTotal = getMetric(sc, 'historyTotalMessages');
    const cacheBenefit = getMetric(sc, 'cacheBenefitMs');

    // Functional/data mismatch: faster but different history total
    if (ttfm && historyTotal && ttfm.verdict === 'improvement' && (historyTotal.verdict === 'regression' || historyTotal.verdict === 'inconclusive') && num(historyTotal.baseline?.median) && num(historyTotal.optimized?.median) && historyTotal.baseline!.median !== historyTotal.optimized!.median) {
      push({
        scenario: sc.scenario,
        evidence: [
          `First-message latency improved (${fmt(ttfm)}) but history total differs (${fmt(historyTotal)}).`,
          messagesRendered && (num(messagesRendered.baseline?.median) || num(messagesRendered.optimized?.median)) ? `Rendered DOM message nodes (virtualized, informational): ${fmt(messagesRendered)}.` : 'Rendered DOM message nodes not available.',
        ],
        potentialBottleneck: 'Possible data/state mismatch: environments may be showing different conversation history (not an apples-to-apples performance win).',
        recommendation: 'Confirm same conversation and same server-side history on both environments. Treat as inconclusive until history totals match.',
        confidence: 'high',
        category: 'inconclusive',
        priority: 'high',
        isHypothesis: true,
      });
    }

    // Network-heavy / API bottleneck
    if (ttfm && totalReq && num(ttfm.optimized?.median) && num(totalReq.optimized?.median)) {
      const highLatency = (ttfm.optimized?.median ?? 0) > 1000;
      const manyReqs = (totalReq.optimized?.median ?? 0) > 50;
      const bigPayload = num(totalBytes?.optimized?.median) && (totalBytes?.optimized?.median ?? 0) > 2_000_000;
      if (highLatency && (manyReqs || bigPayload)) {
        push({
          scenario: sc.scenario,
          evidence: [
            `Optimized median time to first visible message is ${ttfm.optimized?.median} ms.`,
            `Optimized median total requests: ${totalReq.optimized?.median}.`,
            bigPayload ? `Optimized median transfer size: ${totalBytes?.optimized?.median} bytes.` : 'Transfer size not unusually large or not measured.',
          ],
          potentialBottleneck: 'Network/API overhead is a likely contributor to latency (many requests and/or large payloads).',
          recommendation: 'Inspect network waterfall for chat/message endpoints, check payload sizes, batching, caching headers, and duplicate requests during conversation open.',
          confidence: 'medium',
          category: 'network',
          priority: 'high',
          isHypothesis: true,
        });
      }
    }

    // JS/long-task bottleneck
    if (ttfm && longTasks && num(longTasks.optimized?.median) && (longTasks.optimized?.median ?? 0) >= 3) {
      push({
        scenario: sc.scenario,
        evidence: [
          `Optimized median long task count: ${longTasks.optimized?.median}.`,
          num(longTaskTotal?.optimized?.median) ? `Optimized median long task total: ${longTaskTotal?.optimized?.median} ms.` : 'Long task total not available.',
          num(ttfm.optimized?.median) ? `First visible message median: ${ttfm.optimized?.median} ms.` : 'First visible message not available.',
        ],
        potentialBottleneck: 'Main-thread JavaScript execution / long tasks may be blocking rendering or interaction.',
        recommendation: 'Profile the scenario in Chrome Performance panel; look for long tasks during message render, heavy script evaluation, or expensive React/DOM updates.',
        confidence: 'medium',
        category: 'javascript',
        priority: 'high',
        isHypothesis: true,
      });
    }

    // Rendering/DOM bottleneck for large conversations
    if (sc.scenario === 'large-conversation' || sc.scenario === 'scroll-responsiveness') {
      if (domNodes && num(domNodes.optimized?.median) && (domNodes.optimized?.median ?? 0) > 3000) {
        push({
          scenario: sc.scenario,
          evidence: [`Optimized median DOM node count: ${domNodes.optimized?.median}.`],
          potentialBottleneck: 'Large DOM size may increase layout, style, and paint cost.',
          recommendation: 'Inspect DOM size for the conversation view; consider virtualization/windowing for long message histories if not already present.',
          confidence: 'medium',
          category: 'rendering',
          priority: 'medium',
          isHypothesis: true,
        });
      }
      if (fps && num(fps.optimized?.median) && (fps.optimized?.median ?? 60) < 40) {
        push({
          scenario: sc.scenario,
          evidence: [
            `Optimized median approximate FPS during scroll: ${fps.optimized?.median}.`,
            num(scrollDur?.optimized?.median) ? `Scroll operation duration median: ${scrollDur.optimized?.median} ms.` : 'Scroll duration not available.',
            num(longTasks?.optimized?.median) ? `Long tasks during scenario median: ${longTasks.optimized?.median}.` : 'Long tasks not measured.',
          ],
          potentialBottleneck: 'Scroll responsiveness is limited; rendering or main-thread work may be causing frame drops.',
          recommendation: 'Use Chrome Performance panel while scrolling; check for layout thrashing, expensive paint, large layers, or synchronous JS on scroll.',
          confidence: 'medium',
          category: 'rendering',
          priority: 'high',
          isHypothesis: true,
        });
      }
    }

    // Memory
    if (heap && num(heap.optimized?.median) && (heap.optimized?.median ?? 0) > 200) {
      push({
        scenario: sc.scenario,
        evidence: [`Optimized median JS heap used: ${heap.optimized?.median} MB.`],
        potentialBottleneck: 'High JS heap usage may increase GC pressure and degrade responsiveness on lower-end devices.',
        recommendation: 'Capture heap snapshots during the scenario; look for retained message objects, duplicated state, or detached DOM nodes.',
        confidence: 'low',
        category: 'memory',
        priority: 'medium',
        isHypothesis: true,
      });
    }

    // Cache effectiveness
    if (cacheBenefit && num(cacheBenefit.baseline?.median) && num(cacheBenefit.optimized?.median)) {
      const b = cacheBenefit.baseline!.median as number;
      const o = cacheBenefit.optimized!.median as number;
      if (o <= 0 && b > 0) {
        push({
          scenario: sc.scenario,
          evidence: [`Baseline cache benefit median: ${b} ms; optimized median: ${o} ms.`],
          potentialBottleneck: 'Optimized build may not benefit from client-side caching/retained state as much as baseline (or measurement was inconclusive).',
          recommendation: 'Verify whether conversation data/state is reused on revisit. Inspect network cache behavior and app state retention.',
          confidence: 'low',
          category: 'caching',
          priority: 'medium',
          isHypothesis: true,
        });
      }
    }

    // Failed requests
    if (failed && num(failed.optimized?.median) && (failed.optimized?.median ?? 0) > 0) {
      push({
        scenario: sc.scenario,
        evidence: [`Optimized median failed requests: ${failed.optimized?.median}.`],
        potentialBottleneck: 'Failed requests can distort performance results and may indicate environment or functional issues.',
        recommendation: 'Inspect failed request URLs/status codes. Re-run after confirming environment stability; exclude broken runs from conclusions.',
        confidence: 'high',
        category: 'network',
        priority: 'high',
        isHypothesis: false,
      });
    }

    // Large JS payload
    if (jsBytes && num(jsBytes.optimized?.median) && (jsBytes.optimized?.median ?? 0) > 2_000_000) {
      push({
        scenario: sc.scenario,
        evidence: [`Optimized median JS transfer size: ${jsBytes.optimized?.median} bytes.`],
        potentialBottleneck: 'Large JavaScript payload can increase parse/compile/execution cost, especially on mobile.',
        recommendation: 'Review bundle composition and route-level code splitting; confirm no unnecessary JS is loaded for the conversation view.',
        confidence: 'medium',
        category: 'javascript',
        priority: 'medium',
        isHypothesis: true,
      });
    }
  }


  // Server-timing platform call attribution (primary card metric)
  for (const sc of scenarios) {
    const get = (n:string)=>sc.metrics.find((m: any)=>m.metricName===n);
    const totalReplies = get('totalPerMessageReplyCalls');
    const rcReplies = get('replyCountPerMessageReplyCalls');
    const rcPlatform = get('replyCountPlatformCalls');
    const platform = get('messagePlatformCalls');
    const replies = get('messagePerMessageReplyCalls');
    const kv = get('messageCounterKvCalls');
    const msgReqs = get('messageRequests');
    const rc = get('replyCountRequests');
    const sawMessages = (msgReqs?.baseline?.median ?? 0) > 0 || (msgReqs?.optimized?.median ?? 0) > 0 || (rc?.baseline?.median ?? 0) > 0 || (rc?.optimized?.median ?? 0) > 0;
    const hasAnyServerTiming = [totalReplies, platform, replies, kv, rcReplies, rcPlatform].some(m => (m?.baseline?.median != null) || (m?.optimized?.median != null));
    if (sawMessages && !hasAnyServerTiming) {
      push({ scenario: sc.scenario, evidence: [msgReqs ? `${msgReqs.metricName}: ${msgReqs.baseline?.median ?? 'n/a'} -> ${msgReqs.optimized?.median ?? 'n/a'}` : 'messageRequests n/a', rc ? `${rc.metricName}: ${rc.baseline?.median ?? 'n/a'} -> ${rc.optimized?.median ?? 'n/a'}` : 'replyCountRequests n/a', 'No Server-Timing headers observed on /messages or /reply-counts.'], potentialBottleneck: 'Reply-count card attribution unavailable because Server-Timing headers were not observed.', recommendation: 'Confirm the server emits Server-Timing (p-*;dur=...) on /messages and /reply-counts and that responses are visible to CDP; rerun with --verbose.', confidence: 'high', category: 'network', priority: 'high', isHypothesis: false });
      continue;
    }
    if (sawMessages && !hasAnyServerTiming) {
      push({ scenario: sc.scenario, evidence: [msgReqs ? `${msgReqs.metricName}: ${msgReqs.baseline?.median ?? 'n/a'} -> ${msgReqs.optimized?.median ?? 'n/a'}` : 'messageRequests n/a', rc ? `${rc.metricName}: ${rc.baseline?.median ?? 'n/a'} -> ${rc.optimized?.median ?? 'n/a'}` : 'replyCountRequests n/a', 'No Server-Timing headers observed on /messages or /reply-counts.'], potentialBottleneck: 'Reply-count card attribution unavailable because Server-Timing headers were not observed.', recommendation: 'Confirm the server emits Server-Timing (p-*;dur=...) on /messages and /reply-counts and that responses are visible to CDP; rerun with --verbose.', confidence: 'high', category: 'network', priority: 'high', isHypothesis: false });
      continue;
    }
    if (totalReplies && (totalReplies.baseline?.median != null || totalReplies.optimized?.median != null)) {
      const dir = (totalReplies.betterDirection==='lower' ? (totalReplies.percentChange!=null && totalReplies.percentChange<0 ? 'improved' : totalReplies.percentChange!=null && totalReplies.percentChange>0 ? 'regressed' : 'unchanged') : 'unchanged');
      push({ scenario: sc.scenario, evidence: [`totalPerMessageReplyCalls: ${totalReplies.baseline?.median ?? 'n/a'} -> ${totalReplies.optimized?.median ?? 'n/a'} (${totalReplies.percentChange == null ? 'n/a' : totalReplies.percentChange.toFixed(2)+'%'}).`, replies ? `messagePerMessageReplyCalls: ${replies.baseline?.median ?? 'n/a'} -> ${replies.optimized?.median ?? 'n/a'}.` : 'messagePerMessageReplyCalls n/a.', rcReplies ? `replyCountPerMessageReplyCalls: ${rcReplies.baseline?.median ?? 'n/a'} -> ${rcReplies.optimized?.median ?? 'n/a'}.` : 'replyCountPerMessageReplyCalls n/a.', kv ? `messageCounterKvCalls: ${kv.baseline?.median ?? 'n/a'} -> ${kv.optimized?.median ?? 'n/a'}.` : 'messageCounterKvCalls n/a.'], potentialBottleneck: dir === 'improved' ? 'Per-message reply platform calls decreased (consistent with reply-count card improvement).' : dir === 'regressed' ? 'Per-message reply platform calls increased.' : 'Per-message reply platform calls showed no clear change.', recommendation: 'Confirm Server-Timing p-* names with --verbose. Keep counter KV (p-store-kv-klack-3Areplies-3A*) separate from per-message reply calls.', confidence: ((totalReplies.baseline?.reliability==='high' && totalReplies.optimized?.reliability==='high') ? 'high' : 'medium'), category: 'network', priority: 'high', isHypothesis: false });
    }
  }
  // de-duplicate by scenario+category+bottleneck
  const seen = new Set<string>();
  return insights.filter((i) => {
    const k = `${i.scenario}|${i.category}|${i.potentialBottleneck}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).sort((a, b) => prio(a.priority) - prio(b.priority));
}

function fmt(m: { baseline?: { median: number | null } | null; optimized?: { median: number | null } | null; unit: string }): string {
  const b = m.baseline?.median ?? null;
  const o = m.optimized?.median ?? null;
  return `${b ?? 'n/a'} ${m.unit} -> ${o ?? 'n/a'} ${m.unit}`;
}

function prio(p: Insight['priority']): number {
  return p === 'high' ? 0 : p === 'medium' ? 1 : 2;
}
