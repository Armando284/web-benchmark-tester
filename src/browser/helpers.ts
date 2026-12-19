import type { Page } from 'playwright';
import type { SelectorConfig } from '../types/index.js';

export async function waitForLogin(page: Page, selectors: SelectorConfig, timeoutMs: number): Promise<void> {
  await page.locator(selectors.loginIndicator).first().waitFor({ state: 'visible', timeout: timeoutMs });
}

export async function isLoggedIn(page: Page, selectors: SelectorConfig): Promise<boolean> {
  try {
    await page.locator(selectors.loginIndicator).first().waitFor({ state: 'visible', timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function getConversationItems(page: Page, selectors: SelectorConfig) {
  const list = page.locator(selectors.conversationList).first();
  await list.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const items = page.locator(selectors.conversationItem);
  return items;
}

export async function clickConversation(page: Page, selectors: SelectorConfig, index: number, name?: string): Promise<void> {
  const items = await getConversationItems(page, selectors);
  const count = await items.count();
  if (count === 0) throw new Error(`No conversation items found using selector '${selectors.conversationItem}'.`);
  if (name) {
    // Prefer exact/contains accessible name or text match when a name is provided.
    const byName = page.locator(selectors.conversationItem, { hasText: name }).first();
    if (await byName.count() > 0) {
      await byName.click();
      return;
    }
    // Fallback: try button/link role by name inside conversation list
    const byRole = page.getByRole('button', { name, exact: false }).first();
    if (await byRole.count() > 0) {
      await byRole.click();
      return;
    }
    throw new Error(`Conversation named '${name}' not found using selector '${selectors.conversationItem}'.`);
  }
  if (index >= count) throw new Error(`Conversation index ${index} out of range (found ${count} items).`);
  await items.nth(index).click();
}

export async function waitForFirstVisibleMessage(page: Page, selectors: SelectorConfig, timeoutMs: number): Promise<void> {
  await page.locator(selectors.message).first().waitFor({ state: 'visible', timeout: timeoutMs });
  // If a skeleton selector is configured, wait briefly for skeleton absence as an additional "real content" signal.
  if (selectors.messageSkeleton && selectors.messageSkeleton.trim()) {
    const sk = page.locator(selectors.messageSkeleton).first();
    await sk.waitFor({ state: 'hidden', timeout: Math.min(5000, timeoutMs) }).catch(() => {});
  }
}

export async function resolveScrollSelector(page: Page, selectors: SelectorConfig): Promise<string> {
  if (selectors.scrollContainer && selectors.scrollContainer.trim()) return selectors.scrollContainer;
  // Fallback: find scrollable ancestor of messageContainer and tag it with a temporary attribute.
  const id = `bm-scroll-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const found = await page.evaluate(({ containerSel, attr }) => {
    const el = document.querySelector(containerSel);
    if (!el) return { ok: false, reason: `messageContainer not found: ${containerSel}` };
    let cur: HTMLElement | null = el.parentElement;
    while (cur) {
      const style = window.getComputedStyle(cur);
      const overflowY = style.overflowY;
      const scrollable = (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && cur.scrollHeight >= cur.clientHeight;
      if (scrollable) {
        cur.setAttribute('data-bm-scroll', attr);
        return { ok: true };
      }
      cur = cur.parentElement;
    }
    // fallback to parent element
    const parent = el.parentElement as HTMLElement | null;
    if (parent) {
      parent.setAttribute('data-bm-scroll', attr);
      return { ok: true, fallback: true };
    }
    return { ok: false, reason: 'No parent element found for messageContainer' };
  }, { containerSel: selectors.messageContainer, attr: id });
  if (!found.ok) {
    throw new Error(`Could not resolve scroll container. ${found.reason ?? ''} Set selectors.scrollContainer explicitly.`);
  }
  return `[data-bm-scroll="${id}"]`;
}

export async function countVisibleMessages(page: Page, selectors: SelectorConfig): Promise<number> {
  return page.evaluate((sel) => {
    const els = Array.from(document.querySelectorAll(sel.message));
    return els.filter((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const style = window.getComputedStyle(el as HTMLElement);
      return r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }).length;
  }, selectors);
}

export async function countAllMessages(page: Page, selectors: SelectorConfig): Promise<number> {
  return page.locator(selectors.message).count();
}

export async function waitForLoadingToClear(page: Page, selectors: SelectorConfig, timeoutMs: number): Promise<{ cleared: boolean; observed: boolean; skipped: boolean }> {
  if (!selectors.loadingIndicator || selectors.loadingIndicator.trim() === '') {
    return { cleared: true, observed: false, skipped: true };
  }
  const indicator = page.locator(selectors.loadingIndicator).first();
  try {
    const visible = await indicator.isVisible().catch(() => false);
    if (visible) {
      await indicator.waitFor({ state: 'hidden', timeout: timeoutMs });
      return { cleared: true, observed: true, skipped: false };
    }
    // briefly wait to see if it appears
    let observed = false;
    await indicator.waitFor({ state: 'visible', timeout: 1000 }).then(async () => {
      observed = true;
      await indicator.waitFor({ state: 'hidden', timeout: timeoutMs });
    }).catch(() => {});
    return { cleared: true, observed, skipped: false };
  } catch {
    return { cleared: false, observed: true, skipped: false };
  }
}

/**
 * Waits for message rendering to "stabilize" as a proxy: message count unchanged for a quiet window.
 * This is explicitly a proxy, not proof of full load.
 */
export async function waitForRenderingStable(page: Page, selectors: SelectorConfig, opts?: { quietMs?: number; timeoutMs?: number }): Promise<{ stable: boolean; messageCount: number; waitedMs: number }> {
  const quietMs = opts?.quietMs ?? 1000;
  const timeoutMs = opts?.timeoutMs ?? 15000;
  const start = Date.now();
  let lastCount = -1;
  let lastChange = Date.now();
  while (Date.now() - start < timeoutMs) {
    const count = await countAllMessages(page, selectors).catch(() => -1);
    if (count !== lastCount) {
      lastCount = count;
      lastChange = Date.now();
    }
    if (Date.now() - lastChange >= quietMs) {
      return { stable: true, messageCount: Math.max(0, lastCount), waitedMs: Date.now() - start };
    }
    await page.waitForTimeout(200);
  }
  return { stable: false, messageCount: Math.max(0, lastCount), waitedMs: Date.now() - start };
}

export async function getDomNodeCount(page: Page): Promise<number> {
  return page.evaluate(() => document.getElementsByTagName('*').length);
}

export async function waitForNetworkQuiesce(page: Page, lastActivityAt: () => number, quietMs: number, timeoutMs: number): Promise<{ quiesced: boolean; waitedMs: number }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const last = lastActivityAt();
    const idleFor = Date.now() - (last || start);
    if (idleFor >= quietMs) return { quiesced: true, waitedMs: Date.now() - start };
    await page.waitForTimeout(Math.min(200, Math.max(50, quietMs - idleFor)));
  }
  return { quiesced: false, waitedMs: Date.now() - start };
}

export async function readHistoryTotal(page: Page, selectors: SelectorConfig): Promise<number | null> {
  if (!selectors.historyTotal || !selectors.historyTotal.trim()) return null;
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const text = (el.textContent || '').trim();
    const m = text.replace(/,/g, '').match(/(\d+)/);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
  }, selectors.historyTotal);
}

export function describeSelectorStrategy(selectors: SelectorConfig): string[] {
  return [
    `Login indicator: ${selectors.loginIndicator}`,
    `Conversation list/item: ${selectors.conversationList} / ${selectors.conversationItem}`,
    `Message container/message: ${selectors.messageContainer} / ${selectors.message}`,
    `Loading indicator: ${selectors.loadingIndicator}`,
    `Scroll container: ${selectors.scrollContainer}`,
  ];
}
