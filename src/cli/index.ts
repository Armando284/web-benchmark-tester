#!/usr/bin/env node
import { Command } from 'commander';
import path from 'node:path';
import { loadBenchmarkConfig, loadEnv, loadEnvOptional, resolveScenarios } from '../config/load.js';
import { runAuthSetup } from '../auth/setup.js';
import { validateAuthState } from '../auth/validate.js';
import { runBenchmark } from '../browser/runner.js';
import { loadRun, writeComparison } from '../reporting/json.js';
import { renderHtmlReport } from '../reporting/html/render.js';
import { compareScenario } from '../analysis/comparison.js';
import { generateInsights } from '../analysis/insights.js';
import { buildExecutiveSummary, determineOverallAssessment } from '../reporting/executive-summary.js';
import { runMetadataSchema, environmentRunResultSchema, comparisonResultSchema } from '../config/schema.js';
import { runPreflight, formatPreflightResult } from '../browser/preflight.js';
import { ensureDir, readJson } from '../utils/fs.js';
import { nowIso } from '../utils/time.js';
import type { ScenarioName, ComparisonResult } from '../types/index.js';

export function buildProgram(): Command {
  const program = new Command();
program
  .name('perf-benchmark')
  .description('Local-first performance benchmarking and reporting for web app deployments')
  .version('0.1.0');

program
  .command('auth')
  .description('Interactive authentication setup (headed browser). Saves storageState for reuse.')
  .requiredOption('--env <env>', 'baseline or optimized')
  .option('--config <path>', 'Config file path (json/ts/js)')
  .action(async (opts) => {
    const envName = parseEnvName(opts.env);
    const env = loadEnv();
    const { config } = await loadBenchmarkConfig(opts.config ?? env.configPath);
    const url = envName === 'baseline' ? env.baselineUrl : env.optimizedUrl;
    await runAuthSetup({ env: envName, url, selectors: config.selectors, timeoutMs: config.timeoutMs });
  });

program
  .command('validate')
  .description('Validate config, environment, and auth state files')
  .option('--config <path>', 'Config file path (json/ts/js)')
  .option('--env <env>', 'baseline or optimized (optional; validates both if omitted)')
  .action(async (opts) => {
    const envOpt = loadEnvOptional();
    const { config, path: configPath } = await loadBenchmarkConfig(opts.config ?? envOpt.configPath);
    console.log('Config OK' + (configPath ? `: ${configPath}` : ' (defaults)'));
    console.log(`Viewport: ${config.viewport.width}x${config.viewport.height}`);
    console.log(`Iterations: warmup=${config.iterations.warmup}, measured=${config.iterations.measured}`);
    console.log(`Mode: ${config.runMode}, network=${config.networkThrottling}, alternating=${config.alternating}`);

    const envs = opts.env ? [parseEnvName(opts.env)] : (['baseline', 'optimized'] as const);
    const missingUrls: string[] = [];
    for (const e of envs) {
      const url = e === 'baseline' ? envOpt.baselineUrl : envOpt.optimizedUrl;
      if (!url) { missingUrls.push(`${e.toUpperCase()}_URL`); continue; }
      const res = await validateAuthState({ env: e, url, config });
      console.log(res.message);
      if (!res.ok) process.exitCode = 1;
    }
    if (missingUrls.length) {
      console.log(`Missing URL env vars: ${missingUrls.join(', ')}. Set them in .env to run validation/benchmarks.`);
      if (!opts.env) process.exitCode = 1;
    }
  });

program
  .command('benchmark')
  .description('Run benchmark scenarios against baseline and optimized deployments')
  .option('--config <path>', 'Config file path (json/ts/js)')
  .option('--scenario <name>', 'Run a single scenario (e.g. open-conversation)')
  .option('--iterations <n>', 'Measured iterations (overrides config)', parseIntArg)
  .option('--warmup <n>', 'Warm-up iterations (overrides config)', parseIntArg)
  .option('--mode <mode>', 'cold or warm')
  .option('--network <profile>', 'unthrottled, fast-3g, or custom')
  .option('--worker-cache-gap <ms>', 'Wait at least this gap between iterations of the same env+scenario (ms)', parseIntArg)
  .option('--verbose', 'Print raw Server-Timing headers and preflight details')
  .option('--no-alternating', 'Disable alternating A/B order')
  .action(async (opts) => {
    if (opts.verbose) process.env.BENCHMARK_VERBOSE = '1';
    const env = loadEnv();
    const { config, path: configPath } = await loadBenchmarkConfig(opts.config ?? env.configPath);
    if (opts.scenario) config.scenarioFilter = [normalizeScenarioName(opts.scenario)];
    if (opts.iterations !== undefined) config.iterations.measured = opts.iterations;
    if (opts.warmup !== undefined) config.iterations.warmup = opts.warmup;
    if (opts.workerCacheGap !== undefined) config.workerCacheGapMs = opts.workerCacheGap;
    if (opts.mode) {
      if (opts.mode !== 'cold' && opts.mode !== 'warm') throw new Error('--mode must be cold or warm');
      config.runMode = opts.mode;
    }
    if (opts.network) {
      if (!['unthrottled', 'fast-3g', 'custom'].includes(opts.network)) throw new Error('--network must be unthrottled, fast-3g, or custom');
      config.networkThrottling = opts.network;
    }
    if (opts.alternating === false) config.alternating = false;

    const scenarios = resolveScenarios(config);

    // Validate auth before running
    for (const envName of ['baseline', 'optimized'] as const) {
      const url = envName === 'baseline' ? env.baselineUrl : env.optimizedUrl;
      const res = await validateAuthState({ env: envName, url, config });
      if (!res.ok) throw new Error(res.message);
      console.log(res.message);
    }

    const result = await runBenchmark({
      config,
      ...(configPath ? { configPath } : {}),
      baseline: { name: 'baseline', url: env.baselineUrl, label: env.baselineLabel, ...(env.baselineCommit ? { commit: env.baselineCommit } : {}) },
      optimized: { name: 'optimized', url: env.optimizedUrl, label: env.optimizedLabel, ...(env.optimizedCommit ? { commit: env.optimizedCommit } : {}) },
      scenarios,
    });

    console.log(`\nOverall assessment: ${result.comparison.overallAssessment}`);
  });

program
  .command('report')
  .description('Regenerate HTML report from a saved run')
  .option('--run <runId>', 'Run ID or absolute path to run directory (defaults to latest)')
  .action(async (opts) => {
    const runId = opts.run ?? await findLatestRunId();
    if (!runId) throw new Error('No runs found in results/runs. Run a benchmark first.');
    const run = await loadRun(runId);
    const html = renderHtmlReport({ metadata: run.metadata, comparison: run.comparison, baseline: run.baseline, optimized: run.optimized });
    const outDir = path.resolve(process.cwd(), 'results', 'reports');
    await ensureDir(outDir);
    const outPath = path.join(outDir, `${run.metadata.runId}.html`);
    await import('node:fs/promises').then(fs => fs.writeFile(outPath, html, 'utf8'));
    await import('node:fs/promises').then(fs => fs.writeFile(path.join(outDir, 'latest.html'), html, 'utf8'));
    console.log(`Report generated: ${outPath}`);
  });

program
  .command('preflight')
  .description('Run preflight checks (selectors/auth/conversations/worker base) without measured iterations')
  .option('--config <path>', 'Config file path (json/ts/js)')
  .option('--verbose', 'Print raw Server-Timing headers and preflight details')
  .action(async (opts) => {
    if (opts.verbose) process.env.BENCHMARK_VERBOSE = '1';
    const env = loadEnv();
    const { config } = await loadBenchmarkConfig(opts.config ?? env.configPath);
    const targets = [
      { name: 'baseline' as const, url: env.baselineUrl, label: env.baselineLabel, ...(env.baselineCommit ? { commit: env.baselineCommit } : {}) },
      { name: 'optimized' as const, url: env.optimizedUrl, label: env.optimizedLabel, ...(env.optimizedCommit ? { commit: env.optimizedCommit } : {}) },
    ];
    const result = await runPreflight(config, targets);
    console.log(formatPreflightResult(result));
    if (!result.ok) process.exitCode = 1;
  });

program
  .command('compare')
  .description('Compare two saved runs (baseline run vs optimized run) and generate a comparison report')
  .requiredOption('--baseline <runId>', 'Run ID/path to use as baseline')
  .requiredOption('--optimized <runId>', 'Run ID/path to use as optimized')
  .option('--config <path>', 'Config file path (used for metadata context only)')
  .action(async (opts) => {
    const base = await loadRun(opts.baseline);
    const opt = await loadRun(opts.optimized);
    // Build comparison using baseline's baseline? No - compare baseline run's selected env to optimized run's selected env.
    // We compare baselineRun.baseline vs optimizedRun.optimized by default.
    const baselineIterations = base.baseline.iterations;
    const optimizedIterations = opt.optimized.iterations;
    const scenarioNames = [...new Set([...baselineIterations.map(i=>i.scenario), ...optimizedIterations.map(i=>i.scenario)])] as ScenarioName[];
    const scenarios = scenarioNames.map((s) => compareScenario(
      s,
      baselineIterations.filter(i=>i.scenario===s),
      optimizedIterations.filter(i=>i.scenario===s),
    ));
    const insights = generateInsights(scenarios);
    const overallAssessment = determineOverallAssessment(scenarios, insights);

    const metadata = {
      ...opt.metadata,
      runId: `compare-${base.metadata.runId}-vs-${opt.metadata.runId}`,
      startedAt: base.metadata.startedAt,
      finishedAt: opt.metadata.finishedAt,
      baseline: base.metadata.baseline,
      optimized: opt.metadata.optimized,
      scenarios: scenarioNames,
    };
    const executiveSummary = buildExecutiveSummary(metadata as any, scenarios, insights, overallAssessment);
    const comparison: ComparisonResult = { runId: metadata.runId, generatedAt: nowIso(), scenarios, insights, overallAssessment, executiveSummary };
    comparisonResultSchema.parse(comparison);

    const outDir = path.resolve(process.cwd(), 'results', 'runs', metadata.runId);
    await ensureDir(outDir);
    await writeComparison(outDir, comparison);
    // also store metadata/baseline/optimized for traceability
    await import('node:fs/promises').then(fs => fs.writeFile(path.join(outDir, 'metadata.json'), JSON.stringify(metadata, null, 2), 'utf8'));
    await import('node:fs/promises').then(fs => fs.writeFile(path.join(outDir, 'baseline.json'), JSON.stringify(base.baseline, null, 2), 'utf8'));
    await import('node:fs/promises').then(fs => fs.writeFile(path.join(outDir, 'optimized.json'), JSON.stringify(opt.optimized, null, 2), 'utf8'));

    const html = renderHtmlReport({ metadata: metadata as any, comparison, baseline: base.baseline, optimized: opt.optimized });
    const reportDir = path.resolve(process.cwd(), 'results', 'reports');
    await ensureDir(reportDir);
    const outPath = path.join(reportDir, `${metadata.runId}.html`);
    await import('node:fs/promises').then(fs => fs.writeFile(outPath, html, 'utf8'));
    console.log(`Comparison report generated: ${outPath}`);
  });

function parseEnvName(value: string): 'baseline' | 'optimized' {
  if (value !== 'baseline' && value !== 'optimized') {
    throw new Error(`Invalid --env value '${value}'. Use 'baseline' or 'optimized'.`);
  }
  return value;
}

function parseIntArg(value: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid integer: ${value}`);
  return n;
}

function normalizeScenarioName(value: string): ScenarioName {
  const v = value.trim();
  const map: Record<string, ScenarioName> = {
    'initial-load': 'initial-load',
    'initialLoad': 'initial-load',
    'open-conversation': 'open-conversation',
    'openConversation': 'open-conversation',
    'switch-conversations': 'switch-conversations',
    'switchConversations': 'switch-conversations',
    'large-conversation': 'large-conversation',
    'largeConversation': 'large-conversation',
    'scroll-responsiveness': 'scroll-responsiveness',
    'scrollResponsiveness': 'scroll-responsiveness',
    'return-to-conversation': 'return-to-conversation',
    'returnToConversation': 'return-to-conversation',
  };
  const mapped = map[v];
  if (!mapped) throw new Error(`Unknown scenario '${value}'. Valid: ${Object.keys(map).filter(k=>k.includes('-')).join(', ')}`);
  return mapped;
}

async function findLatestRunId(): Promise<string | null> {
  const fs = await import('node:fs/promises');
  const runsDir = path.resolve(process.cwd(), 'results', 'runs');
  try {
    const entries = await fs.readdir(runsDir, { withFileTypes: true });
    const dirs = entries.filter(e => e.isDirectory()).map(e => e.name).sort();
    return dirs.length ? dirs[dirs.length - 1] as string : null;
  } catch {
    return null;
  }
}

  return program;
}

if (process.argv[1] && (process.argv[1].endsWith('cli/index.ts') || process.argv[1].endsWith('perf-benchmark'))) {
  buildProgram().parseAsync(process.argv).catch((err) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
