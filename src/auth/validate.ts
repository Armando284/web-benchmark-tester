import { launchContext, closeContext } from '../browser/launch.js';
import { isLoggedIn } from '../browser/helpers.js';
import { authStatePath, hasAuthState } from './storage.js';
import type { BenchmarkConfig, EnvironmentName } from '../types/index.js';

export async function validateAuthState(opts: {
  env: EnvironmentName;
  url: string;
  config: BenchmarkConfig;
}): Promise<{ ok: boolean; message: string; statePath: string }> {
  const statePath = authStatePath(opts.env);
  if (!(await hasAuthState(opts.env))) {
    return {
      ok: false,
      statePath,
      message: `No auth state found for ${opts.env} at ${statePath}. Run: pnpm auth:${opts.env}`,
    };
  }
  const ctx = await launchContext({ storageStatePath: statePath, config: opts.config, headless: true });
  try {
    await ctx.page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: opts.config.timeoutMs });
    const ok = await isLoggedIn(ctx.page, opts.config.selectors);
    if (!ok) {
      return {
        ok: false,
        statePath,
        message: `Auth state for ${opts.env} appears expired or invalid (login indicator not found: ${opts.config.selectors.loginIndicator}). Run: pnpm auth:${opts.env}`,
      };
    }
    return { ok: true, statePath, message: `Auth state for ${opts.env} is valid.` };
  } finally {
    await closeContext(ctx);
  }
}
