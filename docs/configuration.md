# Configuration

## Environment (.env)
Copy `.env.example` to `.env` and set:

- `BASELINE_URL` - URL of the baseline deployment
- `OPTIMIZED_URL` - URL of the optimized deployment
- `BASELINE_LABEL` / `OPTIMIZED_LABEL` - labels shown in reports
- `BASELINE_COMMIT` / `OPTIMIZED_COMMIT` - optional commit IDs
- `BENCHMARK_CONFIG` - optional path to config file

## Benchmark config (JSON/TS/JS)
Copy `benchmark.config.example.json` to `benchmark.config.json` and adjust selectors.

Key fields:
- `viewport`: browser viewport.
- `iterations.warmup` / `iterations.measured`.
- `runMode`: `cold` or `warm`.
- `networkThrottling`: `unthrottled`, `fast-3g`, or `custom`.
- `alternating`: alternate baseline/optimized order per iteration.
- `selectors`: CSS selectors used to detect app readiness and messages.
- `scenarios`: per-scenario indices/options.

## Selector strategy
The tool does not assume a DOM. You must configure selectors for the target app.
If selectors are wrong, scenarios will fail with explicit errors.

Recommended approach:
1. Open the app in DevTools.
2. Identify stable selectors (`data-testid` preferred).
3. Set `message` to the selector matching actual rendered message items (not skeletons).
4. Set `loadingIndicator` to the loading/spinner element if present.

## Auth state
Auth state files are stored in `playwright/.auth/<env>.json` and are gitignored.
They may contain sensitive session cookies/tokens - treat as credentials.
