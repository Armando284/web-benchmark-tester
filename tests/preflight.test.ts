import { describe, it, expect, vi } from 'vitest';
import { runPreflight } from '../src/browser/preflight.js';

const baseConfig: any = {
  timeoutMs: 5000,
  runMode: 'cold',
  networkThrottling: 'unthrottled',
  scenarioFilter: ['open-conversation','large-conversation'],
  selectors: {
    loginIndicator: '#login',
    conversationList: '#list',
    conversationItem: '.item',
    messageContainer: '#msgs',
    message: '.msg',
    historyTotal: '#total',
    conversationHeader: 'h1',
  },
  scenarios: {
    openConversation: { conversationIndex: 0, conversationName: 'deployments' },
    largeConversation: { conversationIndex: 2, conversationName: 'platform', scrollSteps: 10 },
  },
};

function fakePage(opts: { hasItems?: boolean; hasHistory?: boolean; hasHeader?: boolean; hasScroll?: boolean; apiUrl?: string }) {
  const handlers: Record<string, Function[]> = {};
  const makeLoc = (sel: string): any => ({
    first: () => makeLoc(sel),
    waitFor: async ({ state }: any) => {
      if (sel === '#login' && state === 'visible') return;
      if (sel === '.item' && state === 'visible') { if (opts.hasItems === false) throw new Error('no items'); return; }
      if (sel === '.msg' && state === 'visible') return;
      if (sel === 'h1' && state === 'visible') { if (opts.hasHeader === false) throw new Error('no header'); return; }
      return;
    },
    count: async () => { if (sel === '.item') return opts.hasItems === false ? 0 : 3; if (sel === '.msg') return 5; return 1; },
    nth: (_i: number) => ({
      click: async () => {},
      locator: (_s: string) => ({ first: () => ({ textContent: async () => (_i === 0 ? 'deployments' : _i === 2 ? 'platform' : 'kaia') }) }),
      textContent: async () => (_i === 0 ? 'deployments' : _i === 2 ? 'platform' : 'kaia'),
    }),
    textContent: async () => 'deployments',
    isVisible: async () => true,
    filter: () => ({ waitFor: async () => {} }),
    locator: (_s: string) => makeLoc(_s),
  });
  let msgId = 'm0';
  return {
    on: (ev: string, cb: Function) => { (handlers[ev] ??= []).push(cb); if (ev === 'request' && opts.apiUrl) cb({ url: () => opts.apiUrl }); },
    goto: async () => {},
    locator: (sel: string) => makeLoc(sel),
    getByRole: () => ({ first: () => ({ count: async () => 0, click: async () => {}, textContent: async () => '' }) }),
    waitForTimeout: async () => {},
    evaluate: async (_fn: any, arg: any) => {
      if (arg?.containerSel) return opts.hasScroll === false ? { ok: false, reason: 'no scroll' } : { ok: true };
      if (typeof arg === 'string' && arg === '#total') return opts.hasHistory === false ? null : 123;
      if (arg?.messageSel) { msgId = msgId === 'm0' ? 'm1' : msgId === 'm1' ? 'm2' : 'm3'; const header = msgId === 'm1' ? 'deployments' : msgId === 'm2' ? 'platform' : 'kaia'; return JSON.stringify({ msgId, header }); }
      return null;
    },
    waitForFunction: async () => {},
  };
}

describe('runPreflight', () => {
  it('reports missing historyTotal when selector configured but not found', async () => {
    const page = fakePage({ hasItems: true, hasHistory: false, hasHeader: true, hasScroll: true, apiUrl: 'https://workers-dev.kaiban.io/agi/klack/v/0.29.178/api/channels' });
    const res = await runPreflight(baseConfig, [{ name: 'baseline', url: 'https://x/apps/klack/0.29.177/', label: 'b' } as any], {
      hasAuthState: async () => true,
      launchBrowser: async () => ({ close: async () => {} }) as any,
      createContext: async () => ({ page, close: async () => {} }),
    });
    expect(res.problems.some(p => p.kind === 'historyTotal' && /historyTotal selector not found/.test(p.message))).toBe(true);
  });
});
