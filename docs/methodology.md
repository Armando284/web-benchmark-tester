# Measurement methodology

## Principles
- Measure the real browser experience using Playwright + Chromium.
- Do not modify the target application.
- Treat missing metrics as missing, not zero.
- Prefer explicit, documented proxies over fabricated precision.

## Run model
- **Warm-up iterations**: executed before measured iterations to stabilize caches/JIT where appropriate. Warm-up results are not included in statistics.
- **Measured iterations**: default 20.
- **Alternating order**: baseline/optimized order alternates per iteration (A/B, B/A) to reduce drift from time-dependent effects.
- **Cold mode**: new browser context per iteration; service workers blocked; no reused storage state beyond auth state.
- **Warm mode**: same context reused within an iteration scope? (MVP uses fresh context per iteration but allows SW/cache reuse via mode flag; document limitations). For strict cache retention tests, use `return-to-conversation` scenario.

> Note: The MVP launches a fresh context per iteration for isolation and applies throttling/SW policy per mode. If you need same-context warm-cache flows, extend the runner to reuse a context within a scenario.

## Scenario metrics

### Initial load
- `domContentLoadedMs`, `loadEventMs`, `ttfbMs`: PerformanceNavigationTiming.
- `firstContentfulPaintMs`: paint timing.
- `largestContentfulPaintMs`: LCP observer (buffered). May be null in some SPA cases.
- `totalRequests`, `failedRequests`, `totalTransferBytes`, `jsTransferBytes`: CDP Network.
- `longTaskCountDuringLoad` / `longTaskTotalMsDuringLoad`: Long Task API.

### Open/switch/return conversation
- `timeToFirstVisibleMessageMs`: click timestamp to first visible element matching configured message selector. **Proxy** for perceived message visibility.
- `timeToLoadingClearedMs`: loading indicator hidden (if present). Not proof of full load.
- `timeToRenderingStableMs`: message count unchanged for quiet window. **Proxy**; not proof all messages loaded.
- `messagesRendered`: count of elements matching message selector.
- Network/long-task deltas are measured over the action window.

## Limitations
- No worker-internal timing (no app instrumentation).
- Network request disappearance is not used as completion.
- DOM stability is not proof of full load.
- rAF-based FPS is approximate.
- `encodedDataLength` is transfer size reported by Chromium; may be missing for some requests.
- Heap metrics are JS heap only.

## Statistical reporting
- min/max/mean/median/p75/p90/p95/stddev.
- Percent change is `(optimized-baseline)/baseline*100` (negative means decrease).
- "Improvement" depends on metric direction (lower is better for latency/bytes; higher is better for FPS/messages).
- Bootstrap 95% CI for median difference when sample size is sufficient. CI crossing zero => inconclusive.
- No significance claim from median difference alone.
