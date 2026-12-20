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
- **Cold mode**: new browser context per iteration; service workers blocked by default; storage state is reused for auth but IndexedDB is stripped by default (`keepStorageIndexedDb=false`) to reduce carryover (Klack does not use IndexedDB).
- **Warm mode**: fresh context per iteration in this MVP; service workers may be allowed (`serviceWorkers=allow`).

## Scenario metrics

### Initial load
- `domContentLoadedMs`, `loadEventMs`, `ttfbMs`: PerformanceNavigationTiming.
- `firstContentfulPaintMs`: paint timing.
- `largestContentfulPaintMs`: LCP observer (buffered). May be null in some SPA cases.
- `timeToLoginIndicatorMs`: navigation start to login indicator + first conversation item visible (SPA readiness proxy).
- `totalRequests`, `failedRequests`, `totalTransferBytes`, `jsTransferBytes`: CDP Network.
- `longTaskCountDuringLoad` / `longTaskTotalMsDuringLoad`: Long Task API.

### Open/switch/return conversation
- `timeToFirstVisibleMessageMs`: click timestamp to first visible element matching configured message selector. **Proxy** for perceived message visibility.
- `timeToLoadingClearedMs`: loading indicator hidden (if present). Not proof of full load.
- `timeToRenderingStableMs`: last observed message-count change before quiet window (quiet window subtracted). **Proxy**; not proof all messages loaded.
- `messagesRendered`: count of elements matching message selector (DOM/rendered window; informational for virtualized lists).
- `historyTotalMessages`: app-reported total history count from `selectors.historyTotal` (preferred correctness/data metric).
- Network/long-task deltas are measured over the action window.

## Klack-specific decisions
- **Primary metric for reply-count KV card:** parse `/api/messages` `Server-Timing` and count `p-*` entries (`messagePlatformCalls`), reply-related `p-*` entries containing `repl` (`messageReplyCountPlatformCalls`), and KV-related `p-*` entries containing `kv`/`store-kv` (`messageKvPlatformCalls`). Also report summed `p-*` dur (`messagePlatformTimeMs`) and raw `dur` sums. Raw entry names are printed once with `--verbose`.
- **Server-Timing capture:** read from CDP `Network.responseReceived` and merge `Network.responseReceivedExtraInfo` (real network headers). Missing Server-Timing => `null` + limitation.
- **Scroll anchor:** Klack may force `scrollTop` to bottom for ~1500ms after first page unless real user input is received. Benchmark waits `scrollSettleMs` (default 1600ms), then sends real `hover` + mouse `wheel` before the measured scroll. Scroll scenarios fail if `scrollMovedPx <= 0` or `scrollTop` unchanged.
- **Scroll history loads:** `large-conversation` records `/messages` requests during the measured scroll window (`scrollMessageRequests`).
- **Network noise:** default ignored URL patterns are `['/api/presence','/api/events/','/api/activity/unread']`. Ignored requests are excluded from quiesce/activity and scenario network summaries but counted as ignored for transparency.
- **Server-state caveat:** iterations share server-side user state. Opening a conversation can mark messages read (`POST /channels/:id/read`), and warmups can prime worker/KV caches. Reports include first measured iteration separately and server-state caveats in metadata/HTML.

## Limitations
- No worker-internal timing (no app instrumentation).
- Network request disappearance is not used as completion.
- DOM stability is not proof of full load.
- rAF-based FPS is approximate. In headless runs without a real compositor rAF may report ~60Hz; prefer `maxFrameMs` and `longFrameCount`.
- `encodedDataLength` is transfer size reported by Chromium; may be missing for some requests.
- Heap metrics are JS heap only.
- Results can vary by backend state, data volume, account state, machine load, and network conditions.
- Cold browser mode reduces local carryover, but does **not** guarantee cold server-side KV/cache/worker state.
- Chromium is launched with `--disable-background-timer-throttling` (and related flags) for measurement stability; this is not representative of a real backgrounded user tab. Both environments use the same flag.

## Statistical reporting
- min/max/mean/median/p75/p90/p95/stddev.
- Percent change is `(optimized-baseline)/baseline*100` (negative means decrease).
- "Improvement" depends on metric direction (lower is better for latency/bytes; higher is better for FPS/cacheBenefit). Some metrics are informational/equal-only.
- Bootstrap 95% CI for median difference when sample size is sufficient. CI crossing zero => inconclusive.
- No significance claim from median difference alone.
