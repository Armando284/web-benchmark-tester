import type { ScenarioName, BenchmarkConfig, ScenarioIterationResult } from '../types/index.js';
import type { ScenarioContext } from './common.js';
import { runInitialLoad } from './initialLoad.js';
import { runWarmReload } from './initialLoad.js';
import { runOpenConversation } from './openConversation.js';
import { runSwitchConversations } from './switchConversations.js';
import { runLargeConversation } from './largeConversation.js';
import { runScrollResponsiveness } from './scrollResponsiveness.js';
import { runReturnToConversation } from './returnToConversation.js';

function normalizeUrl(u: string): string {
  try {
    const x = new URL(u);
    const p = x.pathname.replace(/\/+$/, '') || '/';
    return `${x.origin}${p}`;
  } catch {
    return u.replace(/\/+$/, '');
  }
}

async function ensureAtUrl(ctx: ScenarioContext, config: BenchmarkConfig, url: string): Promise<void> {
  if (normalizeUrl(ctx.page.url()) !== normalizeUrl(url)) {
    await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
  }
}

export async function runScenario(
  scenario: ScenarioName,
  ctx: ScenarioContext,
  config: BenchmarkConfig,
  url: string,
): Promise<ScenarioIterationResult> {
  switch (scenario) {
    case 'initial-load':
      return runInitialLoad(ctx, config, url);
    case 'open-conversation':
      await ensureAtUrl(ctx, config, url);
      return runOpenConversation(ctx, config);
    case 'switch-conversations':
      await ensureAtUrl(ctx, config, url);
      return runSwitchConversations(ctx, config);
    case 'large-conversation':
      await ensureAtUrl(ctx, config, url);
      return runLargeConversation(ctx, config);
    case 'scroll-responsiveness':
      await ensureAtUrl(ctx, config, url);
      return runScrollResponsiveness(ctx, config);
    case 'return-to-conversation':
      await ensureAtUrl(ctx, config, url);
      return runReturnToConversation(ctx, config);
    case 'warm-reload':
      return runWarmReload(ctx, config, url);
    default: {
      const _exhaustive: never = scenario;
      throw new Error(`Unknown scenario: ${_exhaustive}`);
    }
  }
}
