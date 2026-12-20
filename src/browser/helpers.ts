import type { Page } from 'playwright';
import type { SelectorConfig } from '../types/index.js';

export async function waitForLogin(page: Page, selectors: SelectorConfig, timeoutMs: number): Promise<void> {
  await page.locator(selectors.loginIndicator).first().waitFor({ state: 'visible', timeout: timeoutMs });
  // Also wait for at least one conversation item when the list selector is present; sidebar shell can mount before data loads.
  if (selectors.conversationItem) {
    try {
      await page.locator(selectors.conversationItem).first().waitFor({ state: 'visible', timeout: Math.min(timeoutMs, 15000) });
    } catch {
      throw new Error(`Login indicator visible but no conversation items found after ${Math.min(timeoutMs, 15000)}ms (selector: ${selectors.conversationItem}). Check auth/session or selectors.conversationItem.`);
    }
  }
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

function escapeRegExp(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export async function getCurrentConversationKey(page: Page, selectors: SelectorConfig): Promise<string | null> {
  return page.evaluate(({ messageSel, headerSel }) => {
    const first = document.querySelector(messageSel);
    const msgId = first?.getAttribute('data-message-id') || null;
    const header = headerSel ? (document.querySelector(headerSel)?.textContent || '').trim() : '';
    return JSON.stringify({ msgId, header });
  }, { messageSel: selectors.message, headerSel: selectors.conversationHeader || '' });
}

export interface ResolvedConversationTarget {
  locator: any;
  clickedLabel: string | null;
  beforeKey: string | null;
}

export async function resolveConversationTarget(page: Page, selectors: SelectorConfig, index: number, name?: string): Promise<ResolvedConversationTarget> {
  const items = await getConversationItems(page, selectors);
  const count = await items.count();
  if (count === 0) throw new Error(`No conversation items found using selector '${selectors.conversationItem}'.`);
  const beforeKey = await getCurrentConversationKey(page, selectors);

  if (name) {
    const exact = new RegExp(`^\\s*${escapeRegExp(name)}\\s*$`, 'i');
    const matches: Array<{ i: number; label: string; locator: any }> = [];
    const n = await items.count();
    for (let i = 0; i < n; i++) {
      const item = items.nth(i);
      const span = item.locator('span.truncate').first();
      const spanText = ((await span.textContent().catch(() => '')) || '').trim();
      const fullText = ((await item.textContent().catch(() => '')) || '').trim();
      const label = spanText || fullText;
      if (exact.test(spanText) || (!spanText && exact.test(fullText))) {
        matches.push({ i, label, locator: item });
      }
    }
    if (matches.length > 1) {
      throw new Error(`Ambiguous conversation name '${name}': ${matches.length} exact matches found.`);
    }
    if (matches.length === 1) {
      const m = matches[0]!;
      return { locator: m.locator, clickedLabel: m.label, beforeKey };
    }
    // Fallback: role button exact-ish inside the conversation list only.
    const list = page.locator(selectors.conversationList).first();
    const byRole = list.getByRole('button', { name: exact }).first();
    const roleCount = await byRole.count().catch(() => 0);
    if (roleCount > 0) {
      const text = ((await byRole.textContent().catch(() => '')) || '').trim();
      return { locator: byRole, clickedLabel: text, beforeKey };
    }
    throw new Error(`Conversation named '${name}' not found (exact match) using selector '${selectors.conversationItem}'.`);
  }
  if (index >= count) throw new Error(`Conversation index ${index} out of range (found ${count} items).`);
  const item = items.nth(index);
  const label = ((await item.textContent().catch(() => '')) || '').trim() || null;
  return { locator: item, clickedLabel: label, beforeKey };
}

export async function clickResolvedConversation(target: ResolvedConversationTarget): Promise<{ clickedLabel: string | null; beforeKey: string | null }> {
  await target.locator.click();
  return { clickedLabel: target.clickedLabel, beforeKey: target.beforeKey };
}

export async function clickConversation(page: Page, selectors: SelectorConfig, index: number, name?: string): Promise<{ clickedLabel: string | null; beforeKey: string | null }> {
  const target = await resolveConversationTarget(page, selectors, index, name);
  return clickResolvedConversation(target);
}

export async function waitForConversationChange(page: Page, selectors: SelectorConfig, beforeKey: string | null, expectedName: string | undefined, timeoutMs: number): Promise<void> {
  // Prefer header change when configured.
  if (selectors.conversationHeader && selectors.conversationHeader.trim()) {
    const headerSel = selectors.conversationHeader as string;
    const header = page.locator(headerSel).first();
    if (expectedName) {
      const exact = new RegExp(`^\\s*${escapeRegExp(expectedName)}\\s*$`, 'i');
      await header.filter({ hasText: exact }).waitFor({ state: 'visible', timeout: timeoutMs }).catch(async () => {
        // fallback: any header text change
        await page.waitForFunction(({ sel, before }) => {
          const h = (document.querySelector(sel)?.textContent || '').trim();
          try { const b = before ? JSON.parse(before) : null; return h.length > 0 && h !== (b?.header || ''); } catch { return h.length > 0; }
        }, { sel: headerSel, before: beforeKey }, { timeout: timeoutMs });
      });
      return;
    }
    await page.waitForFunction(({ sel, before }) => {
      const h = (document.querySelector(sel)?.textContent || '').trim();
      try { const b = before ? JSON.parse(before) : null; return h.length > 0 && h !== (b?.header || ''); } catch { return h.length > 0; }
    }, { sel: headerSel, before: beforeKey }, { timeout: timeoutMs });
    return;
  }

  // Fallback: wait for first message id to differ from before.
  await page.waitForFunction(({ messageSel, before }) => {
    const first = document.querySelector(messageSel);
    const msgId = first?.getAttribute('data-message-id') || null;
    if (!msgId) return false;
    try {
      const b = before ? JSON.parse(before) : null;
      return msgId !== (b?.msgId || null);
    } catch {
      return true;
    }
  }, { messageSel: selectors.message, before: beforeKey }, { timeout: timeoutMs });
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

export function stableDeltaMs(t0: number, lastChangeWallMs: number | null, stable: boolean): number | null {
  if (!stable || lastChangeWallMs === null) return null;
  return Math.max(0, Math.round(lastChangeWallMs - t0));
}

/**
 * Waits for message rendering to "stabilize" as a proxy: message count unchanged for a quiet window.
 * This is explicitly a proxy, not proof of full load.
 * Returns lastChangeWallMs (Date.now() from Node process when last count change was observed).
 * Sampling resolution is ~200ms; do not treat as proof of full virtualized history load.
 */
export async function waitForRenderingStable(page: Page, selectors: SelectorConfig, opts?: { quietMs?: number; timeoutMs?: number }): Promise<{ stable: boolean; messageCount: number; waitedMs: number; lastChangeWallMs: number | null }> {
  const quietMs = opts?.quietMs ?? 1000;
  const timeoutMs = opts?.timeoutMs ?? 15000;
  const start = Date.now();
  let lastCount = -1;
  let lastChange = Date.now();
  let lastChangeWallMs: number | null = null;
  while (Date.now() - start < timeoutMs) {
    const count = await countAllMessages(page, selectors).catch(() => -1);
    if (count !== lastCount) {
      lastCount = count;
      lastChange = Date.now();
      lastChangeWallMs = Date.now();
    }
    if (Date.now() - lastChange >= quietMs) {
      return { stable: true, messageCount: Math.max(0, lastCount), waitedMs: Date.now() - start, lastChangeWallMs };
    }
    await page.waitForTimeout(200);
  }
  return { stable: false, messageCount: Math.max(0, lastCount), waitedMs: Date.now() - start, lastChangeWallMs };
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

/**
 * Arms the in-page perceived-performance probe just before a click.
 * Call armPerceivedProbe() then clickResolvedConversation(), then readPerceivedProbe()
 * after the stability wait and at least 3s from the click.
 */
export async function armPerceivedProbe(page: Page, expectedHeader?: string): Promise<void> {
  await page.evaluate((eh: string | undefined) => {
    const bm = (window as any).__bm;
    if (bm && typeof bm.arm === 'function') bm.arm({ expectedHeader: eh });
  }, expectedHeader);
}

export async function readPerceivedProbe(page: Page): Promise<any> {
  return page.evaluate(() => {
    const bm = (window as any).__bm;
    if (bm && typeof bm.read === 'function') return bm.read();
    return null;
  });
}
