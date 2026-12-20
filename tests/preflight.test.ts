import { describe, it, expect } from 'vitest';
import { runPreflight, workerBaseFromUrls, classifyAppUrl, buildFingerprintsEqual } from '../src/browser/preflight.js';
import { loadBenchmarkConfig } from '../src/config/load.js';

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

function fakePage(opts: { hasItems?: boolean; hasHistory?: boolean; hasHeader?: boolean; hasScroll?: boolean; apiUrl?: string; failName?: string }) {
  const handlers: Record<string, Function[]> = {};
  const clicks: string[] = [];
  const names = ['deployments','kaia','platform'];
  const makeLoc = (sel: string): any => {
    const loc: any = {
      first: () => loc,
      waitFor: async ({ state }: any) => {
        if (sel === '#login' && state === 'visible') return;
        if ((sel === '.item' || sel.includes('data-channel-row')) && state === 'visible') { if (opts.hasItems === false) throw new Error('no items'); return; }
        if (sel === '.msg' || sel.includes('data-message-id')) { if (state === 'visible') return; }
        if (sel === 'h1' && state === 'visible') { if (opts.hasHeader === false) throw new Error('no header'); return; }
        return;
      },
      count: async () => {
        if (sel === '.item' || sel.includes('data-channel-row')) return opts.hasItems === false ? 0 : 3;
        if (sel === '.msg' || sel.includes('data-message-id')) return 5;
        return 1;
      },
      nth: (_i: number) => {
        const item: any = {
          click: async () => { const n = names[_i] ?? `idx:${_i}`; clicks.push(n); if (opts.failName && n === opts.failName) throw new Error('click failed'); },
          locator: (_s: string) => ({ first: () => ({ textContent: async () => (names[_i] ?? '') }) }),
          textContent: async () => (names[_i] ?? ''),
        };
        return item;
      },
      textContent: async () => (names[0] ?? ''),
      isVisible: async () => true,
      filter: ({ hasText }: any) => {
        const f: any = {
          first: () => f,
          waitFor: async () => {
            const needle = hasText instanceof RegExp ? names.find(n=>hasText.test(n)) : String(hasText);
            if (opts.failName && needle === opts.failName) throw new Error('not found');
          },
          click: async () => { const needle = hasText instanceof RegExp ? names.find(n=>hasText.test(n)) : String(hasText); if (needle) clicks.push(needle); },
          count: async () => 1,
        };
        return f;
      },
      locator: (_s: string) => makeLoc(_s),
      getByRole: () => ({ first: () => ({ count: async () => 0, click: async () => {}, textContent: async () => '' }) }),
    };
    return loc;
  };
  let msgId = 'm0';
  let lastClicked = '';
  const page: any = {
    clicks,
    on: (ev: string, cb: Function) => { (handlers[ev] ??= []).push(cb); if (ev === 'request' && opts.apiUrl) cb({ url: () => opts.apiUrl }); },
    goto: async () => {},
    locator: (sel: string) => makeLoc(sel),
    getByRole: () => ({ first: () => ({ count: async () => 0, click: async () => {}, textContent: async () => '' }) }),
    waitForTimeout: async () => {},
    evaluate: async (_fn: any, arg: any) => {
      if (arg?.containerSel) return opts.hasScroll === false ? { ok: false, reason: 'no scroll' } : { ok: true };
      if (typeof arg === 'string') return opts.hasHistory === false ? null : 123; // readHistoryTotal selector
      if (arg?.messageSel) {
        // advance header based on last click to satisfy waitForConversationChange
        lastClicked = clicks[clicks.length - 1] ?? lastClicked;
        const header = lastClicked || 'deployments';
        msgId = msgId === 'm0' ? 'm1' : msgId === 'm1' ? 'm2' : msgId === 'm2' ? 'm3' : 'm4';
        return JSON.stringify({ msgId, header });
      }
      return null;
    },
    waitForFunction: async (_fn: any, arg: any) => {
      // succeed immediately for our fake
      return;
    },
  };
  // wrap click to record lastClicked
  const origMakeLoc = makeLoc;
  return page;
}

describe('runPreflight', () => {
  const mockFp = { js: ['assets/index-A.js'], css: ['assets/index-A.css'] };

  it('reports missing historyTotal when selector configured but not found (capability=false, no error)', async () => {
    const page = fakePage({ hasItems: true, hasHistory: false, hasHeader: true, hasScroll: true, apiUrl: 'https://workers-dev.kaiban.io/agi/klack/v/0.29.177/api/channels' });
    const res = await runPreflight(baseConfig, [{ name: 'baseline', url: 'https://x/apps/klack/0.29.177/', label: 'b' } as any], {
      hasAuthState: async () => true,
      launchBrowser: async () => ({ close: async () => {} }) as any,
      createContext: async () => ({ page, close: async () => {} }),
      fetchBuildFingerprint: async () => mockFp,
    });
    // historyTotal missing is a capability flag, not an error
    expect(res.capabilities?.baseline?.historyTotal).toBe(false);
    expect(res.problems.some(p => p.kind === 'historyTotal' && !p.warning)).toBe(false);
  });

  it('validates configured conversations when scenarioFilter is undefined', async () => {
    const { config } = await loadBenchmarkConfig('benchmark.config.json');
    (config as any).scenarioFilter = undefined;
    const page = fakePage({ hasItems: true, hasHistory: true, hasHeader: true, hasScroll: true, apiUrl: 'https://workers-dev.kaiban.io/agi/klack/v/0.29.177/api/channels' });
    const res = await runPreflight(config as any, [{ name: 'baseline', url: 'https://x/apps/klack/0.29.177/', label: 'b' } as any], {
      hasAuthState: async () => true,
      launchBrowser: async () => ({ close: async () => {} }) as any,
      createContext: async () => ({ page, close: async () => {} }),
      fetchBuildFingerprint: async () => mockFp,
    });
    // should attempt the named conversations from config (deployments, kaia, platform)
    const clicks = page.clicks.join(',');
    expect(clicks).toContain('deployments');
    expect(clicks).toContain('kaia');
    expect(clicks).toContain('platform');
    expect(res.problems.length).toBe(0);
  });

  it('names the conversation when opening fails', async () => {
    const { config } = await loadBenchmarkConfig('benchmark.config.json');
    (config as any).scenarioFilter = ['open-conversation'];
    (config as any).scenarios.openConversation.conversationName = 'platform';
    const page = fakePage({ hasItems: true, hasHistory: true, hasHeader: true, hasScroll: true, apiUrl: 'https://workers-dev.kaiban.io/agi/klack/v/0.29.178/api/channels', failName: 'platform' });
    const res = await runPreflight(config as any, [{ name: 'baseline', url: 'https://x/apps/klack/0.29.177/', label: 'b' } as any], {
      hasAuthState: async () => true,
      launchBrowser: async () => ({ close: async () => {} }) as any,
      createContext: async () => ({ page, close: async () => {} }),
    });
    expect(res.problems.some(p => p.kind === 'conversation' && p.message.includes('"platform"'))).toBe(true);
  });
});


describe('workerBaseFromUrls', () => {
  it('extracts worker base and ignores platform /api/v2', () => {
    expect(workerBaseFromUrls(['https://workers-dev.kaiban.io/agi/klack/v/0.29.178/api/me'])).toBe('https://workers-dev.kaiban.io/agi/klack/v/0.29.178');
    expect(workerBaseFromUrls(['https://workers-dev.kaiban.io/agi/klack/api/messages?x=1'])).toBe('https://workers-dev.kaiban.io/agi/klack');
    expect(workerBaseFromUrls(['https://agi-dev.kaiban.io/api/v2/products/klack'])).toBeNull();
  });
  it('prefers most frequent worker base and ignores platform mix', () => {
    const urls = [
      'https://agi-dev.kaiban.io/api/v2/products/klack',
      'https://workers-dev.kaiban.io/agi/klack/v/0.29.178/api/me',
      'https://workers-dev.kaiban.io/agi/klack/v/0.29.178/api/messages',
      'https://workers-dev.kaiban.io/agi/klack/api/channels',
    ];
    expect(workerBaseFromUrls(urls)).toBe('https://workers-dev.kaiban.io/agi/klack/v/0.29.178');
  });
});

describe('classifyAppUrl', () => {
  it('classifies versioned and unversioned klack URLs', () => {
    expect(classifyAppUrl('https://agi-dev.kaiban.io/apps/klack/')).toEqual({ kind: 'unversioned' });
    expect(classifyAppUrl('https://agi-dev.kaiban.io/apps/klack')).toEqual({ kind: 'unversioned' });
    expect(classifyAppUrl('https://agi-dev.kaiban.io/apps/klack/0.29.178/')).toEqual({ kind: 'versioned', version: '0.29.178' });
  });
});

describe('build fingerprint comparison', () => {
  it('detects equal and different fingerprints', () => {
    const a = { js: ['assets/index-A.js'], css: ['assets/index-A.css'] };
    const b = { js: ['assets/index-A.js'], css: ['assets/index-A.css'] };
    const c = { js: ['assets/index-B.js'], css: ['assets/index-A.css'] };
    expect(buildFingerprintsEqual(a,b)).toBe(true);
    expect(buildFingerprintsEqual(a,c)).toBe(false);
  });
});
