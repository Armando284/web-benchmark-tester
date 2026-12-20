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

export function classifyAppUrl(url: string): { kind: 'versioned' | 'unversioned'; version?: string } {
  const m = url.match(/\/apps\/klack\/(?:v\/)?([^/]+)\/?$/);
  if (!m?.[1]) return { kind: 'unversioned' };
  return { kind: 'versioned', version: m[1] };
}

function versionHintFromUrl(url: string): string | null {
  const c = classifyAppUrl(url);
  return c.version ?? null;
}

export interface BuildFingerprint { js: string[]; css: string[] }

export async function fetchBuildFingerprint(url: string, fetchFn: typeof fetch = fetch): Promise<BuildFingerprint> {
  const res = await fetchFn(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Failed to fetch build fingerprint (${res.status}) for ${url}`);
  const html = await res.text();
  const js = Array.from(new Set(Array.from(html.matchAll(/assets\/index-[A-Za-z0-9_-]+\.js/g), m => m[0]))).sort();
  const css = Array.from(new Set(Array.from(html.matchAll(/assets\/index-[A-Za-z0-9_-]+\.css/g), m => m[0]))).sort();
  return { js, css };
}

export function workerBaseFromUrls(urls: string[]): string | null {
  const counts = new Map<string, number>();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      if (u.pathname.startsWith('/api/v2/')) continue;
      const m = u.pathname.match(/^(.*)\/api\/(?:me|messages|channels|events\/|presence|unread-counts|activity\/)(?:.*)?$/);
      if (!m?.[1]) continue;
      const base = `${u.origin}${m[1]}`;
      counts.set(base, (counts.get(base) ?? 0) + 1);
    } catch { /* ignore */ }
  }
  let best: string | null = null;
  let bestN = -1;
  for (const [base, n] of counts.entries()) {
    if (n > bestN) { best = base; bestN = n; }
  }
  return best;
}

export function buildFingerprintsEqual(a: BuildFingerprint | undefined, b: BuildFingerprint | undefined): boolean {
  if (!a || !b) return false;
  return JSON.stringify(a.js) === JSON.stringify(b.js) && JSON.stringify(a.css) === JSON.stringify(b.css);
}

export interface PreflightDeps {
  launchBrowser?: () => Promise<{ close(): Promise<void> }>;
  createContext?: (browser: any, target: RunTarget) => Promise<{ page: any; close(): Promise<void> }>;
  hasAuthState?: (env: RunTarget['name']) => Promise<boolean> | boolean;
  fetchBuildFingerprint?: (url: string) => Promise<BuildFingerprint>;
}

export async function runPreflight(config: BenchmarkConfig, targets: RunTarget[], deps: PreflightDeps = {}): Promise<PreflightResult> {
  const problems: PreflightProblem[] = [];
  const observedWorkerBase: { baseline?: string; optimized?: string } = {};
  const buildFingerprint: { baseline?: { start?: BuildFingerprint }; optimized?: { start?: BuildFingerprint } } = {};
  const capabilities: { baseline?: { historyTotal?: boolean; channelRowAttr?: boolean }; optimized?: { historyTotal?: boolean; channelRowAttr?: boolean } } = {};
  const resolvedSelectors: { baseline?: { conversationItem?: string }; optimized?: { conversationItem?: string } } = {};
  const dataFingerprint: { baseline?: Record<string, string | null>; optimized?: Record<string, string | null> } = {};
  const conversationRefs = collectConversationRefs(config);
  const verbose = process.env.BENCHMARK_VERBOSE === '1';
  const fpFetcher = deps.fetchBuildFingerprint ?? ((url: string) => fetchBuildFingerprint(url));

  for (const target of targets) {
    const app = classifyAppUrl(target.url);
    if (app.kind === 'unversioned') {
      problems.push({ environment: target.name, kind: 'url' as any, warning: true, message: `PREFLIGHT ${target.name}: URL has no version (promoted release). It may change if someone promotes another version; build fingerprint will be recorded.` });
    }
    try {
      const fp = await fpFetcher(target.url);
      (buildFingerprint as any)[target.name] = { start: fp };
      if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} build fingerprint: js=${fp.js.join(',') || '(none)'} css=${fp.css.join(',') || '(none)'}`);
    } catch (err) {
      problems.push({ environment: target.name, kind: 'fingerprint' as any, warning: true, message: `PREFLIGHT ${target.name}: could not read build fingerprint (${err instanceof Error ? err.message : String(err)}).` });
    }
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

      // Resolve conversation item selector per environment (candidates)
      const candidates = (config.selectors.conversationItemCandidates && config.selectors.conversationItemCandidates.length > 0)
        ? config.selectors.conversationItemCandidates
        : [config.selectors.conversationItem];
      let resolvedConversationItem: string | null = null;
      try {
        await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs });
        await waitForLogin(page, { ...config.selectors, conversationItem: candidates[0]! }, config.timeoutMs).catch(() => {});
        // Try candidates explicitly
        for (const cand of candidates) {
          try {
            await page.locator(cand).first().waitFor({ state: 'visible', timeout: Math.min(config.timeoutMs, 15000) });
            const count = await page.locator(cand).count().catch(() => 0);
            if (count > 0) { resolvedConversationItem = cand; break; }
          } catch { /* try next */ }
        }
      } catch (err) {
        problems.push({ environment: target.name, kind: 'login', message: `PREFLIGHT ${target.name}: cannot reach logged-in app at ${target.url} (${err instanceof Error ? err.message : String(err)}). Check auth state or selectors.loginIndicator/conversationItem.` });
        continue;
      }
      if (!resolvedConversationItem) {
        // verbose diagnostic
        let testIds: string[] = [];
        try {
          testIds = await page.evaluate(() => Array.from(document.querySelectorAll("[data-testid='sidebar-scroll'] [data-testid]")).map(e=>e.getAttribute('data-testid')||'').filter(Boolean).slice(0,20));
        } catch {}
        const extra = verbose && testIds.length ? ` Visible sidebar testids: ${testIds.join(', ')}` : '';
        problems.push({ environment: target.name, kind: 'conversationItem', message: `PREFLIGHT ${target.name}: no conversationItem candidate matched. Tried: ${candidates.join(' | ')}.${extra}` });
        continue;
      }
      (resolvedSelectors as any)[target.name] = { conversationItem: resolvedConversationItem };
      if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} resolved conversationItem: ${resolvedConversationItem}`);

      // Per-env selectors for the rest of preflight
      const envSelectors = { ...config.selectors, conversationItem: resolvedConversationItem };

      // Ensure login indicator still valid with resolved selector
      try {
        await waitForLogin(page, envSelectors, Math.min(config.timeoutMs, 15000));
      } catch (err) {
        problems.push({ environment: target.name, kind: 'login', message: `PREFLIGHT ${target.name}: cannot reach logged-in app at ${target.url} (${err instanceof Error ? err.message : String(err)}). Check auth state or selectors.loginIndicator/conversationItem.` });
        continue;
      }

      // Verify worker base from observed /api/ requests (ignore platform /api/v2/).
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        if (workerBaseFromUrls(apiUrls)) break;
        await page.waitForTimeout(200).catch(() => {});
      }
      const base = workerBaseFromUrls(apiUrls);
      if (base) {
        observedWorkerBase[target.name] = base;
        if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} observed worker base: ${base}`);
      } else {
        problems.push({ environment: target.name, kind: 'workerBase' as any, warning: true, message: `PREFLIGHT ${target.name}: no worker /api/ requests observed (platform /api/v2/ ignored).` });
      }

      if (conversationRefs.length === 0) {
        problems.push({ environment: target.name, kind: 'conversation', message: `PREFLIGHT ${target.name}: no conversations to validate (scenarioFilter excluded all?)` });
      }

      // Open each configured conversation once and reuse visits for header/scroll/history checks.
      const opened = new Map<string, { ref: ConversationRef; tMs: number }>();
      const envData: Record<string, string | null> = {};
      for (const ref of conversationRefs) {
        const key = ref.name ? `name:${ref.name.toLowerCase()}` : `idx:${ref.index}`;
        if (opened.has(key)) continue;
        const label = ref.name ? `"${ref.name}"` : `index ${ref.index}`;
        try {
          const t0 = Date.now();
          const click = await clickConversation(page, envSelectors, ref.index, ref.name);
          await waitForConversationChange(page, envSelectors, click.beforeKey, ref.name, Math.min(config.timeoutMs, 15000));
          await waitForFirstVisibleMessage(page, envSelectors, Math.min(config.timeoutMs, 15000));
          const tMs = Date.now() - t0;
          opened.set(key, { ref, tMs });
          // data fingerprint: last (bottom) message id
          try {
            const lastId = await page.evaluate((msgSel: string) => {
              const msgs = Array.from(document.querySelectorAll(msgSel));
              if (msgs.length === 0) return null;
              // last in DOM is usually bottom in virtualized list
              const last = msgs[msgs.length - 1] as HTMLElement;
              return last?.getAttribute('data-message-id') || null;
            }, envSelectors.message);
            envData[ref.name ?? `idx:${ref.index}`] = lastId ?? null;
          } catch { envData[ref.name ?? `idx:${ref.index}`] = null; }
          if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} opened ${label} (${ref.source}) in ${tMs}ms`);
        } catch (err) {
          problems.push({ environment: target.name, kind: 'conversation', message: `PREFLIGHT ${target.name}: conversation ${label} (${ref.source}) could not be opened (${err instanceof Error ? err.message : String(err)}).` });
        }
      }

      (dataFingerprint as any)[target.name] = envData;
      // Capabilities
      const cap = { historyTotal: false, channelRowAttr: false };
      try { cap.channelRowAttr = await page.locator('[data-channel-row]').count().then((c:number)=>c>0).catch(()=>false); } catch {}
      // Check historyTotal in the large conversation if configured
      if (config.selectors.historyTotal && conversationRefs.some(r => r.source === 'largeConversation')) {
        const large = conversationRefs.find(r => r.source === 'largeConversation')!;
        const key = large.name ? `name:${large.name.toLowerCase()}` : `idx:${large.index}`;
        if (!opened.has(key)) {
          problems.push({ environment: target.name, kind: 'historyTotal', message: `PREFLIGHT ${target.name}: could not verify historyTotal because large conversation was not opened.` });
        } else {
          try {
            const total = await readHistoryTotal(page, envSelectors);
            cap.historyTotal = total !== null;
            if (total === null) {
              if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} historyTotal not available (${config.selectors.historyTotal}) - capability=false`);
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

      (capabilities as any)[target.name] = cap;
      if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} capabilities: ${JSON.stringify(cap)}`);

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
              await waitForFirstVisibleMessage(page, envSelectors, Math.min(config.timeoutMs, 15000));
              opened.set(key, { ref: large, tMs: 0 });
              if (verbose) console.log(`[verbose] PREFLIGHT ${target.name} opened ${label} for scroll validation`);
            }
            await resolveScrollSelector(page, envSelectors);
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

  // Data fingerprint mismatch warnings
  const bData = dataFingerprint.baseline ?? {};
  const oData = dataFingerprint.optimized ?? {};
  for (const name of Object.keys(bData)) {
    if (name in oData && bData[name] && oData[name] && bData[name] !== oData[name]) {
      problems.push({ environment: 'baseline', kind: 'dataFingerprint' as any, warning: true, message: `PREFLIGHT: conversation "${name}" newest message differs between environments (baseline=${bData[name]} optimized=${oData[name]}). New message arrived or different data.` });
    }
  }

  // Warn if same observed worker base/version between baseline and optimized
  if (observedWorkerBase.baseline && observedWorkerBase.optimized && observedWorkerBase.baseline === observedWorkerBase.optimized) {
    problems.push({ environment: 'baseline', kind: 'workerBase', message: `PREFLIGHT warning: baseline and optimized appear to use the same worker base (${observedWorkerBase.baseline}). Expected different versions.` , warning: true });
  }

  // version/base mismatch warnings
  for (const target of targets) {
    const app = classifyAppUrl(target.url);
    const base = observedWorkerBase[target.name];
    if (app.kind === 'versioned' && base) {
      if (!/\/v\//.test(base)) {
        problems.push({ environment: target.name, kind: 'workerBase', warning: true, message: `PREFLIGHT ${target.name}: URL is versioned (${app.version}) but observed worker base has no /v/ segment (${base}).` });
      } else {
        const m = base.match(/\/v\/([^/]+)/);
        if (m?.[1] && app.version && m[1] !== app.version) {
          problems.push({ environment: target.name, kind: 'workerBase', warning: true, message: `PREFLIGHT ${target.name}: URL version (${app.version}) differs from observed worker base version (${m[1]}).` });
        }
      }
    }
  }

  const bV = versionHintFromUrl(targets.find(t => t.name === 'baseline')?.url ?? '');
  const oV = versionHintFromUrl(targets.find(t => t.name === 'optimized')?.url ?? '');
  if (bV && oV && bV === oV) {
    problems.push({ environment: 'baseline', kind: 'workerBase', message: `PREFLIGHT warning: baseline and optimized URLs point to the same version (${bV}).`, warning: true });
  }

  return { ok: !problems.some((p) => !p.warning), problems, observedWorkerBase, buildFingerprint, capabilities, resolvedSelectors, dataFingerprint };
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
