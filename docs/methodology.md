# Measurement methodology

## Principles
- Measure the real browser experience using Playwright + Chromium.
- Do not modify the target application.
- Treat missing metrics as missing, not zero.
- Prefer explicit, documented proxies over fabricated precision.

## Baseline choice (Klack)
- **Do not use the unversioned promoted URL (`/apps/klack/`) as the baseline** when measuring a specific fix/card. The promoted URL serves the currently promoted version and can lag far behind (verified: promoted was 0.29.108 on 2026-12-14, while the optimization under test was based on 0.29.177/0.29.178).
- Comparing against promoted 0.29.108 mixes ~70 versions of unrelated changes and breaks selector assumptions (`[data-channel-row]`, `[data-testid='conversation-total']` do not exist in 0.29.108; `sidebar-scroll`, `message-list`, `article[data-message-id]`, `header h1`, `.klack-composer`, and `/api/messages` Server-Timing do exist).
- For the reply-count KV card, use:
  - baseline: `https://agi-dev.kaiban.io/apps/klack/0.29.177/` (published, same base as 0.29.178)
  - optimized: `https://agi-dev.kaiban.io/apps/klack/0.29.178/`
- A published version is served at `/apps/klack/<version>/` and talks to worker `/agi/klack/v/<version>/`. The unversioned app uses the promoted worker.
- Re-run `pnpm auth:baseline` / `pnpm auth:optimized` after changing URLs so saved storage state matches each deployment origin/path.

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
- `timeToRenderingStableMs`: last observed message-count change before the quiet window (quiet window subtracted, 200ms poll resolution). **Proxy/weak** for virtualized lists because mounted message count may barely change; **do not use as primary verdict**. Primary signal is `timeToFirstVisibleMessageMs`. Reliability is low when `messageSkeleton` is not configured.
- `messagesRendered`: count of elements matching message selector (DOM/rendered window; informational for virtualized lists).
- `historyTotalMessages`: app-reported total history count from `selectors.historyTotal` (preferred correctness/data metric).
- Network/long-task deltas are measured over the action window.

## Klack-specific decisions
- **Primary metric for reply-count KV card (headline):** `totalPerMessageReplyCalls` = per-message reply platform calls from `/messages` + `/reply-counts` Server-Timing (`p-comments-id-replies(-\d+)?` only). Lower is better.
  - Per-message reply calls: `messagePerMessageReplyCalls`, `replyCountPerMessageReplyCalls` (anchored `p-comments-id-replies*`).
  - Counter-KV calls (separate, NOT per-message replies): `messageCounterKvCalls` / `replyCountCounterKvCalls` (`p-store-kv-klack-3Areplies-3A*`).
  - Total platform calls/time: `messagePlatformCalls` / `replyCountPlatformCalls` and `messagePlatformTimeMs` / `replyCountPlatformTimeMs`.
  - Raw `/messages` and `/reply-counts` Server-Timing headers/names are printed for the first 3 observed responses per endpoint with `--verbose`.
  - If Server-Timing is missing, platform-call attribution metrics are `null` and the run is marked inconclusive for that card (no heuristic fallback).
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
