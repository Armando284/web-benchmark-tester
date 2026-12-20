import type { Page } from 'playwright';
import type { MetricValue } from '../types/index.js';

export async function collectLongTasks(page: Page, label: string): Promise<MetricValue[]> {
  const data = await page.evaluate(() => {
    const bm = (window as any).__bm;
    const tasks = Array.isArray(bm?.longTasks) ? bm.longTasks : [];
    return {
      count: tasks.length,
      totalMs: tasks.reduce((a: number, t: any) => a + (Number(t.duration) || 0), 0),
      maxMs: tasks.reduce((m: number, t: any) => Math.max(m, Number(t.duration) || 0), 0),
    };
  });
  const method = 'PerformanceObserver(longtask) buffered since page init';
  const lim = 'Long Task API reports main-thread tasks >=50ms in Chromium; it does not attribute work to specific app functions or workers.';
  return [
    { name: `${label}LongTaskCount`, value: data.count, unit: 'count', collectionMethod: method, reliability: 'medium', limitation: lim },
    { name: `${label}LongTaskTotalMs`, value: data.totalMs, unit: 'ms', collectionMethod: method, reliability: 'medium', limitation: lim },
    { name: `${label}LongTaskMaxMs`, value: data.maxMs, unit: 'ms', collectionMethod: method, reliability: 'medium', limitation: lim },
  ];
}

export async function snapshotLongTaskCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bm = (window as any).__bm;
    return Array.isArray(bm?.longTasks) ? bm.longTasks.length : 0;
  });
}

export async function collectLongTaskDelta(page: Page, startCount: number, namePrefix: string): Promise<MetricValue[]> {
  const data = await page.evaluate((start) => {
    const bm = (window as any).__bm;
    const tasks = Array.isArray(bm?.longTasks) ? bm.longTasks.slice(start) : [];
    return {
      count: tasks.length,
      totalMs: tasks.reduce((a: number, t: any) => a + (Number(t.duration) || 0), 0),
      maxMs: tasks.reduce((m: number, t: any) => Math.max(m, Number(t.duration) || 0), 0),
    };
  }, startCount);
  const method = 'PerformanceObserver(longtask) delta over scenario window';
  const lim = 'Long Task API is Chromium-specific and measures main-thread blocking tasks only.';
  const countName = namePrefix ? `${namePrefix}LongTaskCount` : 'longTaskCount';
  const totalName = namePrefix ? `${namePrefix}LongTaskTotalMs` : 'longTaskTotalMs';
  const maxName = namePrefix ? `${namePrefix}LongTaskMaxMs` : 'longTaskMaxMs';
  return [
    { name: countName, value: data.count, unit: 'count', collectionMethod: method, reliability: 'medium', limitation: lim },
    { name: totalName, value: data.totalMs, unit: 'ms', collectionMethod: method, reliability: 'medium', limitation: lim },
    { name: maxName, value: data.maxMs, unit: 'ms', collectionMethod: method, reliability: 'medium', limitation: lim },
  ];
}
