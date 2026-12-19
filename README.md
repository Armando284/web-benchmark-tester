# Performance Benchmarking & Reporting System

Local-first performance benchmarking tool for comparing two deployments of an authenticated web application (baseline vs optimized) using Playwright + Chromium.

It measures real browser behavior, collects navigation/network/long-task/memory metrics, compares environments statistically, and generates a professional HTML + JSON report for engineers and stakeholders.

## What it does
- Runs repeatable browser scenarios against two URLs (baseline/optimized).
- Uses saved authenticated Playwright storage state (manual login, MFA supported).
- Collects metrics via Performance API and Chrome DevTools Protocol.
- Computes median/p75/p90/p95, percent change, and bootstrap confidence intervals (when sample size allows).
- Generates evidence-based insights (not fabricated root causes).
- Produces HTML and raw JSON reports under `results/`.

## Constraints / safety
- Does **not** modify the target application.
- No backend changes, no paid services, no external infrastructure.
- Runs locally.
- Auth state files are stored locally and gitignored (sensitive).

## Prerequisites
- Node.js LTS (>=20)
- pnpm
- Chromium dependencies for Playwright

## Setup
```bash
pnpm install
pnpm exec playwright install chromium
cp .env.example .env
cp benchmark.config.example.json benchmark.config.json
```

Edit `.env` with your deployment URLs and `benchmark.config.json` with selectors for the target app.

## Configure selectors
The tool uses configurable CSS selectors (see `benchmark.config.example.json`). You must point them at the real app DOM:
- `loginIndicator`: element visible only when logged in.
- `conversationList` / `conversationItem`: conversation navigation.
- `messageContainer` / `message`: actual rendered messages (not skeletons).
- `loadingIndicator`: optional loading spinner.
- `scrollContainer`: scrollable message/history container.

## Authentication
Authenticate once per deployment (headed browser opens, you log in manually):

```bash
pnpm auth:baseline
pnpm auth:optimized
```

This saves storage state to `playwright/.auth/baseline.json` and `playwright/.auth/optimized.json`.
**Treat these files as credentials.** They are gitignored.

Validate auth/config:
```bash
pnpm validate
```

## Run benchmarks
Run all configured scenarios:
```bash
pnpm benchmark
```

Useful options:
```bash
pnpm benchmark --scenario open-conversation
pnpm benchmark --scenario large-conversation
pnpm benchmark --iterations 30
pnpm benchmark --warmup 2
pnpm benchmark --mode cold
pnpm benchmark --network fast-3g
pnpm benchmark --config ./benchmark.config.json
```

Available scenarios:
- `initial-load`
- `open-conversation`
- `switch-conversations`
- `large-conversation`
- `scroll-responsiveness`
- `return-to-conversation`

## Reports
Each run is saved to `results/runs/<run-id>/` with:
- `metadata.json`
- `baseline.json`
- `optimized.json`
- `comparison.json`

HTML reports are saved to `results/reports/<run-id>.html` and `results/reports/latest.html`.

Regenerate report from a run:
```bash
pnpm report
pnpm report --run <run-id>
```

Compare two saved runs:
```bash
pnpm compare --baseline <run-id> --optimized <run-id>
```

## Methodology (summary)
- Warm-up iterations + measured iterations (default 5/20).
- Alternating A/B order per iteration.
- Fresh browser context per iteration (isolation). Cold mode blocks service workers.
- Metrics include navigation timing, FCP/LCP (when available), CDP network stats, long tasks, JS heap (Chromium), DOM counts, and scenario interaction timings.
- Statistics: min/max/mean/median/p75/p90/p95/stddev + bootstrap CI for median difference.
- Reports include confidence notes and limitations.

See `docs/methodology.md` and `docs/interpretation.md`.

## Limitations (important)
- **No worker-internal processing time** is measured (would require app instrumentation).
- **Network disappearance is not treated as load completion.**
- **DOM stability is a proxy**, not proof all messages loaded.
- Scroll FPS is **approximate** (rAF delta sampling), not compositor ground truth.
- `totalRequestDurationMs` is a sum of request durations (overlaps possible).
- JS heap is Chromium JS heap only.
- Results can vary by backend/data/load; use multiple iterations and review variance.

## Project scripts
- `pnpm auth:baseline` / `pnpm auth:optimized`
- `pnpm benchmark`
- `pnpm report`
- `pnpm compare -- --baseline <id> --optimized <id>`
- `pnpm validate`
- `pnpm test`
- `pnpm build`

## Development
```bash
pnpm test
pnpm build
```

## Output structure
```text
results/
  runs/<run-id>/
    metadata.json
    baseline.json
    optimized.json
    comparison.json
  reports/
    <run-id>.html
    latest.html
```
