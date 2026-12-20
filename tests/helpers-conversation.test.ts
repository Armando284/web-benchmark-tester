import { describe, it, expect } from 'vitest';
import { clickConversation, waitForConversationChange } from '../src/browser/helpers.js';

function makeConversationPage() {
  const names = ['deployments', 'kaia', 'platform'];
  let active = 0;
  const mkItem = (i: number) => ({
    click: async () => { active = i; },
    locator: (_inner: string) => ({ first: () => ({ textContent: async () => names[i] ?? '' }) }),
    textContent: async () => names[i] ?? '',
  });
  const itemsLocator: any = {
    count: async () => names.length,
    nth: (i: number) => mkItem(i),
    first: () => ({ ...mkItem(0), waitFor: async () => {} }),
    filter: ({ hasText }: any) => ({
      first: () => ({
        waitFor: async () => { if (!names.some(n => hasText.test(n))) throw new Error('not found'); },
        click: async () => { const idx = names.findIndex(n => hasText.test(n)); if (idx >= 0) active = idx; },
      }),
    }),
  };
  const page: any = {
    locator: (sel: string) => {
      if (sel === '#list') return { first: () => ({ waitFor: async () => {} }), locator: () => itemsLocator };
      if (sel === '#item') return itemsLocator;
      if (sel === 'h1') return { first: () => ({ textContent: async () => names[active] ?? '', filter: ({ hasText }: any) => ({ waitFor: async () => { if (!hasText.test(names[active] ?? '')) throw new Error('no'); } }) }), filter: ({ hasText }: any) => ({ waitFor: async () => { if (!hasText.test(names[active] ?? '')) throw new Error('no'); } }) };
      return { first: () => ({ waitFor: async () => {}, textContent: async () => '' }) };
    },
    getByRole: () => ({ first: () => ({ count: async () => 0, textContent: async () => '' }) }),
    waitForTimeout: async () => {},
    evaluate: async (_fn: any, arg: any) => JSON.stringify({ msgId: `id-${active}`, header: arg?.headerSel === 'h1' ? (names[active] ?? '') : '' }),
    waitForFunction: async () => undefined,
  };
  return page;
}

describe('conversation helpers', () => {
  it('clickConversation uses conversationName when provided', async () => {
    const page = makeConversationPage();
    const res = await clickConversation(page as any, { conversationList: '#list', conversationItem: '#item', messageContainer: '#msgs', message: '.msg' } as any, 0, 'platform');
    expect(res.clickedLabel).toBe('platform');
  });

  it('waitForConversationChange resolves when header matches expected conversation', async () => {
    const page = makeConversationPage();
    // active is deployments initially; set expected to deployments so header filter passes
    await expect(waitForConversationChange(page as any, { message: '.msg', conversationHeader: 'h1' } as any, '{"msgId":"id-0","header":"deployments"}', 'deployments', 500)).resolves.toBeUndefined();
  });
});
