import type { Page } from 'playwright';
import type { MetricValue } from '../types/index.js';

export interface ScrollMeasurementOptions {
  scrollSelector: string;
  steps: number;
  distancePx: number;
  delayMs?: number;
  direction?: 'up' | 'down';
  settleMs?: number;
}

export interface ScrollMeasurementResult {
  metrics: MetricValue[];
  details: {
    frameCount: number;
    durationMs: number;
    avgFrameMs: number | null;
    maxFrameMs: number | null;
  };
}

/**
 * Scrolls a container in steps while sampling rAF frames.
 * FPS is approximate because it is based on rAF callbacks during the scripted scroll window.
 */
const APP_OPENING_PIN_MS = 1600;

export async function measureScrollResponsiveness(page: Page, opts: ScrollMeasurementOptions): Promise<ScrollMeasurementResult> {
  const settleMs = opts.settleMs ?? APP_OPENING_PIN_MS;
  if (settleMs > 0) await page.waitForTimeout(settleMs);
  // Cancel app opening anchor by sending a real wheel event (outside measured window).
  try {
    await page.hover(opts.scrollSelector);
    await page.mouse.wheel(0, -1);
    await page.waitForTimeout(50);
  } catch {
    // If hover fails, continue; measurement will still report movedPx.
  }
  const result = await page.evaluate(async ({ scrollSelector, steps, distancePx, delayMs, direction }) => {
    const el = document.querySelector(scrollSelector) as HTMLElement | null;
    if (!el) {
      return { error: `Scroll container not found: ${scrollSelector}` };
    }
    const frameTimes: number[] = [];
    let running = true;
    const raf = (t: number) => {
      frameTimes.push(t);
      if (running) requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);

    const startScrollTop = el.scrollTop;
    const signedDistance = direction === 'down' ? Math.abs(distancePx) : -Math.abs(distancePx);
    const start = performance.now();
    // trigger scroll in increments
    for (let i = 0; i < steps; i++) {
      el.scrollBy({ top: signedDistance, behavior: 'instant' as ScrollBehavior });
      // small wait to let rendering happen; also keeps it repeatable
      await new Promise((r) => setTimeout(r, delayMs));
    }
    // allow a couple of frames to settle
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const end = performance.now();
    running = false;
    // compute frame deltas
    const deltas: number[] = [];
    for (let i = 1; i < frameTimes.length; i++) { const a = frameTimes[i - 1]; const b = frameTimes[i]; if (a !== undefined && b !== undefined) deltas.push(b - a); }
    const avgFrameMs = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : null;
    const maxFrameMs = deltas.length ? Math.max(...deltas) : null;
    const fpsApprox = avgFrameMs ? 1000 / avgFrameMs : null;
    const longFrameCount = deltas.filter((d) => d > 50).length; // >50ms ~= <20fps
    return {
      error: null,
      durationMs: end - start,
      frameCount: deltas.length,
      avgFrameMs,
      maxFrameMs,
      fpsApprox,
      longFrameCount,
      startScrollTop,
      endScrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
  }, { scrollSelector: opts.scrollSelector, steps: opts.steps, distancePx: opts.distancePx, delayMs: opts.delayMs ?? 60, direction: opts.direction ?? 'up' });

  if ((result as any).error) {
    const msg = (result as any).error as string;
    return {
      metrics: [
        { name: 'scrollOperationDurationMs', value: null, unit: 'ms', collectionMethod: 'scripted scroll + performance.now', reliability: 'low', limitation: msg },
        { name: 'fpsApprox', value: null, unit: 'fps', collectionMethod: 'rAF frame deltas during scripted scroll', reliability: 'estimated', limitation: msg },
      ],
      details: { frameCount: 0, durationMs: 0, avgFrameMs: null, maxFrameMs: null },
    };
  }

  const r = result as any;
  const limitation = 'Approximate FPS based on requestAnimationFrame callback deltas during a scripted scroll window; not a compositor-level frame metric. Results depend on system load.';
  const movedPx = Math.abs((r.endScrollTop ?? 0) - (r.startScrollTop ?? 0));
  const scrollTopUnchanged = r.startScrollTop === r.endScrollTop;
  const metrics: MetricValue[] = [
    { name: 'scrollOperationDurationMs', value: r.durationMs, unit: 'ms', collectionMethod: 'performance.now around scripted scroll loop', reliability: 'high' },
    { name: 'fpsApprox', value: r.fpsApprox, unit: 'fps', collectionMethod: '1000/avg(rAF delta) during scroll', reliability: 'low', limitation: limitation + ' In headless/without compositor this can look fixed at ~60Hz. Prefer maxFrameMs/longFrameCount.' },
    { name: 'avgFrameMs', value: r.avgFrameMs, unit: 'ms', collectionMethod: 'average rAF delta during scroll', reliability: 'estimated', limitation },
    { name: 'maxFrameMs', value: r.maxFrameMs, unit: 'ms', collectionMethod: 'max rAF delta during scroll', reliability: 'estimated', limitation },
    { name: 'longFrameCount', value: r.longFrameCount, unit: 'count', collectionMethod: 'count of rAF deltas > 50ms during scroll', reliability: 'estimated', limitation },
    { name: 'scrollFrameSampleCount', value: r.frameCount, unit: 'count', collectionMethod: 'rAF callback count during scroll', reliability: 'medium', limitation },
    { name: 'scrollMovedPx', value: movedPx, unit: 'count', collectionMethod: 'abs(scrollTop end-start)', reliability: 'high', limitation: 'Confirms scroll actually moved; 0 means selector/direction likely wrong or app anchor prevented movement.' },
    { name: 'scrollTopChanged', value: scrollTopUnchanged ? 0 : 1, unit: 'count', collectionMethod: 'startScrollTop !== endScrollTop', reliability: 'high' },
  ];
  return { metrics, details: { frameCount: r.frameCount, durationMs: r.durationMs, avgFrameMs: r.avgFrameMs, maxFrameMs: r.maxFrameMs } };
}
