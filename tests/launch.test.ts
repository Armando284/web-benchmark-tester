import { describe, it, expect, vi } from 'vitest';
import { closeContext } from '../src/browser/launch.js';

describe('closeContext', () => {
  it('does not close a shared browser', async () => {
    const browserClose = vi.fn(async () => {});
    const contextClose = vi.fn(async () => {});
    await closeContext({
      browser: { close: browserClose } as any,
      context: { close: contextClose } as any,
      page: {} as any,
      cdp: {} as any,
      ownsBrowser: false,
    });
    expect(contextClose).toHaveBeenCalledOnce();
    expect(browserClose).not.toHaveBeenCalled();
  });

  it('closes an owned browser', async () => {
    const browserClose = vi.fn(async () => {});
    const contextClose = vi.fn(async () => {});
    await closeContext({
      browser: { close: browserClose } as any,
      context: { close: contextClose } as any,
      page: {} as any,
      cdp: {} as any,
      ownsBrowser: true,
    });
    expect(contextClose).toHaveBeenCalledOnce();
    expect(browserClose).toHaveBeenCalledOnce();
  });
});
