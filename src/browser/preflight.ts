import { chromium } from 'playwright';
import { launchContext, closeContext } from './launch.js';
import { authStatePath, hasAuthState } from '../auth/storage.js';
import {
  clickConversation,
  readHistoryTotal,
  resolveScrollSelector,
  waitForConversationChange,
  waitForFirstVisibleMessage,
  waitForLogin,
} from './helpers.js';
import { resolveScenarios } from '../config/load.js';
import type { BenchmarkConfig, PreflightProblem, PreflightResult, RunTarget } from '../types/index.js';

interface ConversationRef { name?: string | undefined; index: number; source: string }

function collectConversationRefs(config: BenchmarkConfig): ConversationRef[] {
  const refs: ConversationRef[] = [];
  const sc = config.scenarios ?? {};
  const selected = new Set(resolveScenarios(config));
  if (selected.has('open-conversation')) refs.push({ index: sc.openConversation?.conversationIndex ?? 0, name: sc.openConversation?.conversationName ?? undefined, source: 'openConversation' });
  if (selected.has('switch-conversations')) {
    refs.push({ index: sc.switchConversations?.firstIndex ?? 0, name: sc.switchConversations?.firstName ?? undefined, source: 'switchConversations.first' });
    refs.push({ index: sc.switchConversations?.secondIndex ?? 1, name: sc.switchConversations?.secondName ?? undefined, source: 'switchConversations.second' });
  }
  if (selected.has('large-conversation')) refs.push({ index: sc.largeConversation?.conversationIndex ?? 2, name: sc.largeConversation?.conversationName ?? undefined, source: 'largeConversation' });
  if (selected.has('scroll-responsiveness')) refs.push({ index: sc.scrollResponsiveness?.conversationIndex ?? 0, name: sc.scrollResponsiveness?.conversationName ?? undefined, source: 'scrollResponsiveness' });
  if (selected.has('return-to-conversation')) {
    refs.push({ index: sc.returnToConversation?.firstIndex ?? 0, name: sc.returnToConversation?.firstName ?? undefined, source: 'returnToConversation.first' });
    refs.push({ index: sc.returnToConversation?.secondIndex ?? 1, name: sc.returnToConversation?.secondName ?? undefined, source: 'returnToConversation.second' });
  }
  // dedupe by name or index
  const seen = new Set<string>();
  return refs.filter((r) => {
    const k = r.name ? `name:${r.name.toLowerCase()}` : `idx:${r.index}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function versionHintFromUrl(url: string): string | null {
  const m = url.match(/\/apps\/klack\/(?:v\/)?([^/]+)\/?$/);
  return m?.[1] ?? null;
}

export interface PreflightDeps {
  launchBrowser?: () => Promise<{ close(): Promise<void> }>;
  createContext?: (browser: any, target: RunTarget) => Promise<{ page: any; close(): Promise<void> }>;
  hasAuthState?: (env: RunTarget['name']) => Promise<boolean> | boolean;
}

export async function runPreflight(config: BenchmarkConfig, targets: RunTarget[], deps: PreflightDeps = {}): Promise<PreflightResult> {
  const problems: PreflightProblem[] = [];
  const observedWorkerBase: { baseline?: string; optimized?: string } = {};
  const conversationRefs = collectConversationRefs(config);
  const verbose = process.env.BENCHMARK_VERBOSE === '1';

  for (const target of targets) {
    const okAuth = deps.hasAuthState ? await deps.hasAuthState(target.name) : await hasAuthState(target.name);
    if (!okAuth) {
      problems.push({ environment: target.name, kind: 'auth', message: `PREFLIGHT ${target.name}: missing auth state at ${authStatePath(target.name)}. Run pnpm auth:${target.name}.` });
      continue;
    }
    const browser = deps.launchBrowser ? await deps.launchBrowser() : await chromium.launch({
      headless: true,
      args: ['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding'],
    });
    let context: { page: any; close: () => Promise<void> } | null = null;
    try {
      context = deps.createContext ? await deps.createContext(browser, target) : await (async () => {
        const ctx = await launchContext({ browser: browser as any, config, headless: true, storageStatePath: authStatePath(target.name) });
        return { page: ctx.page, close: () => closeContext(ctx) };
      })();
      const { page } = context as any;
      const apiUrls: string[] = [];
      page.on('request', (req: any) => { const u = req.url(); if (u.includes('/api/')) apiUrls.push(u); });

      try {
        await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
        await waitForLogin(page, config.selectors, config.timeoutMs);
      } catch (err) {
        problems.push({ environment: target.name, kind: 'login', message: `PREFLIGHT ${target.name}: cannot reach logged-in app at ${target.url} (${err instanceof Error ? err.message : String(err)}). Check auth state or selectors.loginIndicator/conversationItem.` });
        continue;
      }

      // Verify worker base from observed /api/ requests.
      await page.waitForTimeout(1000).catch(() => {});
      const firstApi = apiUrls.find((u) => /\/api\//.test(u));
      if (firstApi) {
        const u = new URL(firstApi);
        const m = u.pathname.match(/^(.*\/v\/[^/]+)\//) || u.pathname.match(/^(.*\/klack)\//);
        const base = `${u.origin}${m?.[1] ?? ''}`;
        observedWorkerBase[target.name] = base;
        if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} observed worker base: ${base}`);
      }

      if (conversationRefs.length === 0) {
        problems.push({ environment: target.name, kind: 'conversation', message: `PREFLIGHT ${target.name}: no conversations to validate (scenarioFilter excluded all?)` });
      }

      // Open each configured conversation once and reuse visits for header/scroll/history checks.
      const opened = new Map<string, { ref: ConversationRef; tMs: number }>();
      for (const ref of conversationRefs) {
        const key = ref.name ? `name:${ref.name.toLowerCase()}` : `idx:${ref.index}`;
        if (opened.has(key)) continue;
        const label = ref.name ? `"${ref.name}"` : `index ${ref.index}`;
        try {
          const t0 = Date.now();
          const click = await clickConversation(page, config.selectors, ref.index, ref.name);
          await waitForConversationChange(page, config.selectors, click.beforeKey, ref.name, Math.min(config.timeoutMs, 15000));
          await waitForFirstVisibleMessage(page, config.selectors, Math.min(config.timeoutMs, 15000));
          const tMs = Date.now() - t0;
          opened.set(key, { ref, tMs });
          if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} opened ${label} (${ref.source}) in ${tMs}ms`);
        } catch (err) {
          problems.push({ environment: target.name, kind: 'conversation', message: `PREFLIGHT ${target.name}: conversation ${label} (${ref.source}) could not be opened (${err instanceof Error ? err.message : String(err)}).` });
        }
      }

      // Check historyTotal in the large conversation if configured
      if (config.selectors.historyTotal && conversationRefs.some(r => r.source === 'largeConversation')) {
        const large = conversationRefs.find(r => r.source === 'largeConversation')!;
        const key = large.name ? `name:${large.name.toLowerCase()}` : `idx:${large.index}`;
        if (!opened.has(key)) {
          problems.push({ environment: target.name, kind: 'historyTotal', message: `PREFLIGHT ${target.name}: could not verify historyTotal because large conversation was not opened.` });
        } else {
          try {
            const total = await readHistoryTotal(page, config.selectors);
            if (total === null) {
              problems.push({ environment: target.name, kind: 'historyTotal', message: `PREFLIGHT ${target.name}: historyTotal selector not found (selector ${config.selectors.historyTotal}). Is this version older than 0.29.17x?` });
            }
          } catch (err) {
            problems.push({ environment: target.name, kind: 'historyTotal', message: `PREFLIGHT ${target.name}: could not verify historyTotal (${err instanceof Error ? err.message : String(err)}).` });
          }
        }
      }

      // Check conversationHeader if configured (reuse first opened conversation)
      if (config.selectors.conversationHeader) {
        if (opened.size === 0) {
          problems.push({ environment: target.name, kind: 'conversationHeader', message: `PREFLIGHT ${target.name}: conversationHeader cannot be validated because no conversation was opened.` });
        } else {
          try {
            const header = page.locator(config.selectors.conversationHeader).first();
            await header.waitFor({ state: 'visible', timeout: 5000 });
          } catch (err) {
            problems.push({ environment: target.name, kind: 'conversationHeader', message: `PREFLIGHT ${target.name}: conversationHeader selector not found/visible (${config.selectors.conversationHeader}): ${err instanceof Error ? err.message : String(err)}.` });
          }
        }
      }

      // Check scroll container on large/scroll conversation (reuse opened visit when possible)
      if (config.selectors.scrollContainer || conversationRefs.length > 0) {
        try {
          const large = conversationRefs.find(r => r.source === 'largeConversation' || r.source === 'scrollResponsiveness') ?? conversationRefs[0];
          if (!large) {
            problems.push({ environment: target.name, kind: 'scrollContainer', message: `PREFLIGHT ${target.name}: scroll container cannot be validated because no conversation was opened.` });
          } else {
            const key = large.name ? `name:${large.name.toLowerCase()}` : `idx:${large.index}`;
            if (!opened.has(key)) {
              const label = large.name ? `"${large.name}"` : `index ${large.index}`;
              const click = await clickConversation(page, config.selectors, large.index, large.name);
              await waitForConversationChange(page, config.selectors, click.beforeKey, large.name, Math.min(config.timeoutMs, 15000));
              await waitForFirstVisibleMessage(page, config.selectors, Math.min(config.timeoutMs, 15000));
              opened.set(key, { ref: large, tMs: 0 });
              if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} opened ${label} for scroll validation`);
            }
            await resolveScrollSelector(page, config.selectors);
          }
        } catch (err) {
          problems.push({ environment: target.name, kind: 'scrollContainer', message: `PREFLIGHT ${target.name}: scroll container could not be resolved (${err instanceof Error ? err.message : String(err)}).` });
        }
      }


    } finally {
      if (context) await context.close().catch(() => {});
      if (!deps.launchBrowser) await (browser as any).close().catch(() => {});
    }
  }

  // Warn if same observed worker base/version between baseline and optimized
  if (observedWorkerBase.baseline && observedWorkerBase.optimized && observedWorkerBase.baseline === observedWorkerBase.optimized) {
    problems.push({ environment: 'baseline', kind: 'workerBase', message: `PREFLIGHT warning: baseline and optimized appear to use the same worker base (${observedWorkerBase.baseline}). Expected different versions.` , warning: true });
  }

  // also warn when URLs look same version
  const bV = versionHintFromUrl(targets.find(t => t.name === 'baseline')?.url ?? '');
  const oV = versionHintFromUrl(targets.find(t => t.name === 'optimized')?.url ?? '');
  if (bV && oV && bV === oV) {
    problems.push({ environment: 'baseline', kind: 'workerBase', message: `PREFLIGHT warning: baseline and optimized URLs point to the same version (${bV}).`, warning: true });
  }

  return { ok: !problems.some((p) => !p.warning), problems, observedWorkerBase };
}

export function formatPreflightResult(result: PreflightResult): string {
  const lines: string[] = [];
  for (const [env, base] of Object.entries(result.observedWorkerBase)) {
    lines.push(`- ${env} observed worker base: ${base}`);
  }
  for (const p of result.problems) {
    lines.push(`${p.warning ? 'WARN' : 'ERROR'} [${p.environment}] ${p.message}`);
  }
  if (lines.length === 0) lines.push('Preflight OK.');
  return lines.join('\n');
}
