import { chromium } from 'playwright';
import { ensureDir } from '../utils/fs.js';
import { authStatePath } from './storage.js';
import { waitForLogin } from '../browser/helpers.js';
import type { EnvironmentName, SelectorConfig } from '../types/index.js';
import path from 'node:path';

export async function runAuthSetup(opts: {
  env: EnvironmentName;
  url: string;
  selectors: SelectorConfig;
  timeoutMs: number;
}): Promise<string> {
  const statePath = authStatePath(opts.env);
  await ensureDir(path.dirname(statePath));

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  console.log(`\nOpening ${opts.env} deployment: ${opts.url}`);
  console.log('Log in manually in the opened browser window (MFA supported).');
  console.log(`Waiting for login indicator: ${opts.selectors.loginIndicator}`);
  console.log('Once logged in, the session will be saved automatically.\n');

  await page.goto(opts.url, { waitUntil: 'domcontentloaded', timeout: opts.timeoutMs });
  await waitForLogin(page, opts.selectors, Math.max(opts.timeoutMs, 5 * 60 * 1000));

  await context.storageState({ path: statePath, indexedDB: true });
  await browser.close();

  console.log(`Saved authenticated storage state to: ${statePath}`);
  console.log('Treat this file as sensitive credentials. It is gitignored by default.');
  return statePath;
}
