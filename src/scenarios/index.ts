import type { ScenarioName, BenchmarkConfig, ScenarioIterationResult } from '../types/index.js';
import type { ScenarioContext } from './common.js';
import { runInitialLoad } from './initialLoad.js';
import { runOpenConversation } from './openConversation.js';
import { runSwitchConversations } from './switchConversations.js';
import { runLargeConversation } from './largeConversation.js';
import { runScrollResponsiveness } from './scrollResponsiveness.js';
import { runReturnToConversation } from './returnToConversation.js';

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
      // For interaction scenarios we assume page is already on app; ensure we are at base URL.
      if (!ctx.page.url().startsWith(url)) await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
      return runOpenConversation(ctx, config);
    case 'switch-conversations':
      if (!ctx.page.url().startsWith(url)) await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
      return runSwitchConversations(ctx, config);
    case 'large-conversation':
      if (!ctx.page.url().startsWith(url)) await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
      return runLargeConversation(ctx, config);
    case 'scroll-responsiveness':
      if (!ctx.page.url().startsWith(url)) await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
      return runScrollResponsiveness(ctx, config);
    case 'return-to-conversation':
      if (!ctx.page.url().startsWith(url)) await ctx.page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
      return runReturnToConversation(ctx, config);
    default: {
      const _exhaustive: never = scenario;
      throw new Error(`Unknown scenario: ${_exhaustive}`);
    }
  }
}
