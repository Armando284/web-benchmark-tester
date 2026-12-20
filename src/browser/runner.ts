import os from 'node:os';
import { chromium } from 'playwright';
import { launchContext, closeContext } from './launch.js';
import { NetworkCollector } from '../collectors/network.js';
import { runScenario } from '../scenarios/index.js';
import { waitForLogin } from './helpers.js';
import { authStatePath, hasAuthState } from '../auth/storage.js';
import { nowIso, runIdFromDate } from '../utils/time.js';
import { writeJson, ensureDir } from '../utils/fs.js';
import { compareScenario } from '../analysis/comparison.js';
import { generateInsights } from '../analysis/insights.js';
import { buildExecutiveSummary, determineOverallAssessment } from '../reporting/executive-summary.js';
import { renderHtmlReport } from '../reporting/html/render.js';
import { comparisonResultSchema, environmentRunResultSchema, runMetadataSchema } from '../config/schema.js';
import { runPreflight, formatPreflightResult } from './preflight.js';
import type { BenchmarkConfig, ComparisonResult, EnvironmentName, EnvironmentRunResult, RunMetadata, RunTarget, ScenarioIterationResult, ScenarioName } from '../types/index.js';
import path from 'node:path';

export interface BenchmarkRunOptions {
  config: BenchmarkConfig;
  configPath?: string;
  baseline: RunTarget;
  optimized: RunTarget;
  scenarios: ScenarioName[];
}

export async function runBenchmark(options: BenchmarkRunOptions): Promise<{ runId: string; runDir: string; metadata: RunMetadata; comparison: ComparisonResult }> {
  const { config, baseline, optimized, scenarios } = options;
  const runId = runIdFromDate();
  const runDir = path.resolve(process.cwd(), 'results', 'runs', runId);
  await ensureDir(runDir);

  // Preflight auth states
  for (const env of [baseline, optimized]) {
    if (!(await hasAuthState(env.name))) {
      throw new Error(`Missing auth state for ${env.name} (${authStatePath(env.name)}). Run: pnpm auth:${env.name}`);
    }
  }

  const preflight = await runPreflight(config, [baseline, optimized]);
  console.log('Preflight:\n' + formatPreflightResult(preflight));
  if (!preflight.ok) {
    const errors = preflight.problems.filter((p) => !p.warning).map((p) => `- ${p.message}`).join('\n');
    throw new Error(`Preflight failed. Fix issues before running iterations:\n${errors}`);
  }

  const sharedBrowser = await chromium.launch({
    headless: true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
  const browserVersion = sharedBrowser.version();
  const startedAt = nowIso();
  try {

  console.log(`\nRun ${runId}`);
  console.log(`Scenarios: ${scenarios.join(', ')}`);
  console.log(`Mode: ${config.runMode}, warmup=${config.iterations.warmup}, measured=${config.iterations.measured}, alternating=${config.alternating}`);
  console.log(`Baseline: ${baseline.label} (${baseline.url})`);
  console.log(`Optimized: ${optimized.label} (${optimized.url})`);
  console.log('NOTE: iterations share server-side state for the same authenticated user. Use separate users/data per environment when possible.');

  const baselineResult: EnvironmentRunResult = { environment: 'baseline', url: baseline.url, label: baseline.label, ...(baseline.commit ? { commit: baseline.commit } : {}), iterations: [] };
  const optimizedResult: EnvironmentRunResult = { environment: 'optimized', url: optimized.url, label: optimized.label, ...(optimized.commit ? { commit: optimized.commit } : {}), iterations: [] };

  // For each scenario run warmups then measured iterations
  for (const scenario of scenarios) {
    console.log(`\nScenario: ${scenario}`);
    // warmups
    for (let i = 0; i < config.iterations.warmup; i++) {
      const order = iterationOrder(config.alternating, i);
      console.log(`  warmup ${i + 1}/${config.iterations.warmup} (${order.join(' then ')})`);
      for (const envName of order) {
        const target = envName === 'baseline' ? baseline : optimized;
        const it = await runSingleIteration({ scenario, env: target, config, iteration: -(i + 1), warmup: true, browser: sharedBrowser });
        // do not store warmups as measured results, but log failures
        if (!it.success) console.warn(`    WARN warmup ${envName} failed: ${it.error}`);
      }
    }
    // measured
    for (let i = 0; i < config.iterations.measured; i++) {
      const order = iterationOrder(config.alternating, i);
      console.log(`  measured ${i + 1}/${config.iterations.measured} (${order.join(' then ')})`);
      for (const envName of order) {
        const target = envName === 'baseline' ? baseline : optimized;
        const it = await runSingleIteration({ scenario, env: target, config, iteration: i + 1, warmup: false, browser: sharedBrowser });
        if (envName === 'baseline') baselineResult.iterations.push(it);
        else optimizedResult.iterations.push(it);
        const status = it.success ? 'ok' : `FAIL: ${it.error}`;
        console.log(`    ${envName}: ${status}`);
      }
    }
  }

  const finishedAt = nowIso();
  const serverStateCaveats = [
    'Las iteraciones comparten el estado de servidor del mismo usuario (auth/storageState compartido por entorno).',
    'Cold browser context no implica cold server-side caches/KV/worker state; los warmups y la primera corrida pueden calentar estado del worker/KV.',
    'Abrir una conversación puede ejecutar POST /api/channels/:id/read (side effect de estado); no se ejecuta durante preflight, pero sí puede ocurrir en escenarios medidos.',
  ];
  const authUsers = {
    ...(process.env.BASELINE_AUTH_USER ? { baseline: process.env.BASELINE_AUTH_USER } : {}),
    ...(process.env.OPTIMIZED_AUTH_USER ? { optimized: process.env.OPTIMIZED_AUTH_USER } : {}),
  };
  const metadata: RunMetadata = {
    runId,
    startedAt,
    finishedAt,
    browserVersion,
    os: `${os.platform()} ${os.release()} (${os.arch()})`,
    nodeVersion: process.version,
    viewport: config.viewport,
    networkThrottling: config.networkThrottling,
    ...(config.customThrottling ? { customThrottling: config.customThrottling } : {}),
    runMode: config.runMode,
    warmupIterations: config.iterations.warmup,
    measuredIterations: config.iterations.measured,
    alternating: config.alternating,
    baseline: { url: baseline.url, label: baseline.label, ...(baseline.commit ? { commit: baseline.commit } : {}) },
    optimized: { url: optimized.url, label: optimized.label, ...(optimized.commit ? { commit: optimized.commit } : {}) },
    scenarios,
    ...(options.configPath ? { configPath: options.configPath } : {}),
    notes: [
      'Cold browser context does not imply cold server-side caches/KV/worker state.',
      'For virtualized chats, prefer historyTotalMessages over DOM/message node counts.',
      ...serverStateCaveats,
      ...(config.metadataNotes ?? []),
    ],
  };

  // Comparison
  const scenarioComparisons = scenarios.map((scenario) => {
    const b = baselineResult.iterations.filter((i) => i.scenario === scenario);
    const o = optimizedResult.iterations.filter((i) => i.scenario === scenario);
    return compareScenario(scenario, b, o);
  });
  const insights = generateInsights(scenarioComparisons);
  const overallAssessment = determineOverallAssessment(scenarioComparisons, insights);
  const executiveSummary = buildExecutiveSummary(metadata, scenarioComparisons, insights, overallAssessment);

  const comparison: ComparisonResult = {
    runId,
    generatedAt: nowIso(),
    scenarios: scenarioComparisons,
    insights,
    overallAssessment,
    executiveSummary,
  };

  // Validate before writing
  runMetadataSchema.parse(metadata);
  environmentRunResultSchema.parse(baselineResult);
  environmentRunResultSchema.parse(optimizedResult);
  comparisonResultSchema.parse(comparison);

  await writeJson(path.join(runDir, 'metadata.json'), metadata);
  await writeJson(path.join(runDir, 'baseline.json'), baselineResult);
  await writeJson(path.join(runDir, 'optimized.json'), optimizedResult);
  await writeJson(path.join(runDir, 'comparison.json'), comparison);

  const html = renderHtmlReport({ metadata, comparison, baseline: baselineResult, optimized: optimizedResult });
  const reportPath = path.join(process.cwd(), 'results', 'reports', `${runId}.html`);
  const latestPath = path.join(process.cwd(), 'results', 'reports', 'latest.html');
  await ensureDir(path.dirname(reportPath));
  await writeFile(reportPath, html);
  await writeFile(latestPath, html);

  console.log(`\nResults saved to: ${runDir}`);
  console.log(`Report: ${reportPath}`);
  console.log(`Latest report: ${latestPath}`);

  return { runId, runDir, metadata, comparison };
  } finally {
    await sharedBrowser.close().catch(() => {});
  }
}

function iterationOrder(alternating: boolean, iterationIndex: number): EnvironmentName[] {
  if (!alternating) return ['baseline', 'optimized'];
  return iterationIndex % 2 === 0 ? ['baseline', 'optimized'] : ['optimized', 'baseline'];
}

async function runSingleIteration(opts: {
  scenario: ScenarioName;
  env: RunTarget;
  config: BenchmarkConfig;
  iteration: number;
  warmup: boolean;
  browser: import('playwright').Browser;
}): Promise<ScenarioIterationResult> {
  const { scenario, env, config, iteration } = opts;
  const statePath = authStatePath(env.name);
  const ctx = await launchContext({ storageStatePath: statePath, config, headless: true, browser: opts.browser });
  const network = new NetworkCollector();
  network.setIgnoreUrlPatterns(config.networkIgnoreUrlPatterns ?? []);
  try {
    await network.attach(ctx.cdp);
    // For initial-load, let the scenario control navigation so we don't double-navigate.
    if (scenario !== 'initial-load') {
      await ctx.page.goto(env.url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
      await waitForLogin(ctx.page, config.selectors, config.timeoutMs);
    }

    const result = await runScenario(
      scenario,
      {
        page: ctx.page,
        cdp: ctx.cdp,
        network,
        scenario,
        environment: env.name,
        iteration,
        runMode: config.runMode,
      },
      config,
      env.url,
    );
    // mark warmup in notes but caller won't store
    if (opts.warmup) result.notes = [...(result.notes ?? []), 'Warm-up iteration (not included in measured stats).'];
    return result;
  } catch (err) {
    return {
      scenario,
      environment: env.name,
      iteration,
      runMode: config.runMode,
      timestamp: nowIso(),
      success: false,
      error: err instanceof Error ? err.message : String(err),
      metrics: [],
      notes: [opts.warmup ? 'Warm-up iteration failed.' : 'Measured iteration failed.'],
    };
  } finally {
    await closeContext(ctx);
  }
}

async function writeFile(filePath: string, content: string): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await import('node:fs/promises').then(fs => fs.writeFile(filePath, content, 'utf8'));
}
