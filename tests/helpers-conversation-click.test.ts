import { describe, it, expect, vi } from 'vitest';
import { resolveConversationTarget, clickResolvedConversation } from '../src/browser/helpers.js';

describe('resolveConversationTarget / clickResolvedConversation', () => {
  it('resolve does lookup reads and clickResolvedConversation only clicks', async () => {
    const click = vi.fn(async () => {});
    const page: any = {
      locator: (sel: string) => {
        const loc: any = {
          first: () => loc,
          waitFor: async () => {},
          count: async () => (sel === '.item' ? 2 : 1),
          nth: (_i: number) => ({
            click,
            locator: () => ({ first: () => ({ textContent: async () => (_i === 0 ? 'deployments' : 'kaia') }) }),
            textContent: async () => (_i === 0 ? 'deployments' : 'kaia'),
          }),
          getByRole: () => ({ first: () => ({ count: async () => 0 }) }),
        };
        return loc;
      },
      evaluate: async () => JSON.stringify({ msgId: 'm1', header: 'deployments' }),
    };

    const target = await resolveConversationTarget(page, { conversationList: '#list', conversationItem: '.item', message: '.msg', conversationHeader: 'h1' } as any, 0, 'deployments');
    expect(click).not.toHaveBeenCalled();
    expect(target.clickedLabel).toBe('deployments');

    await clickResolvedConversation(target);
    expect(click).toHaveBeenCalledTimes(1);
  });
});
