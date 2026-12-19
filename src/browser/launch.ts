import { chromium, type Browser, type BrowserContext, type Page, type CDPSession } from 'playwright';
import { PERF_OBSERVER_INIT_SCRIPT } from '../collectors/web-vitals.js';
import type { BenchmarkConfig } from '../types/index.js';

export interface LaunchedContext {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
}

export async function launchContext(opts: {
  storageStatePath?: string;
  config: BenchmarkConfig;
  headless?: boolean;
  browser?: Browser;
}): Promise<LaunchedContext> {
  const browser = opts.browser ?? await chromium.launch({
    headless: opts.headless ?? true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });

  // For cold runs we intentionally do not restore IndexedDB from storageState to reduce state carryover.
  // storageState JSON still contains cookies/localStorage; IndexedDB rehydration is controlled by Playwright option.
  const sw = opts.config.serviceWorkers ?? (opts.config.runMode === 'cold' ? 'block' : 'allow');
  const context = await browser.newContext({
    viewport: opts.config.viewport,
    ...(opts.storageStatePath ? { storageState: opts.storageStatePath } : {}),
    serviceWorkers: sw,
    ignoreHTTPSErrors: false,
  });

  await context.addInitScript({ content: PERF_OBSERVER_INIT_SCRIPT });

  if (opts.config.networkThrottling !== 'unthrottled') {
    // CDP network throttling is applied per page after creation
  }

  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await applyNetworkThrottling(cdp, opts.config);

  return { browser, context, page, cdp };
}

export async function applyNetworkThrottling(cdp: CDPSession, config: BenchmarkConfig): Promise<void> {
  if (config.networkThrottling === 'unthrottled') return;
  if (config.networkThrottling === 'fast-3g') {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      downloadThroughput: (1.6 * 1024 * 1024) / 8, // 1.6 Mbps
      uploadThroughput: (750 * 1024) / 8,
      latency: 150,
      connectionType: 'cellular3g',
    });
    return;
  }
  if (config.networkThrottling === 'custom' && config.customThrottling) {
    const t = config.customThrottling;
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      downloadThroughput: (t.downloadKbps * 1024) / 8,
      uploadThroughput: (t.uploadKbps * 1024) / 8,
      latency: t.latencyMs,
      connectionType: 'other',
    });
  }
}

export async function closeContext(ctx: LaunchedContext): Promise<void> {
  await ctx.context.close().catch(() => {});
  await ctx.browser.close().catch(() => {});
}
