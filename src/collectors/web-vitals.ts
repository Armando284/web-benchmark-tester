export const PERF_OBSERVER_INIT_SCRIPT = `(() => {
  const g = window;
  g.__bm = g.__bm || {
    lcp: null,
    cls: 0,
    longTasks: [],
    paints: {},
    layoutShifts: 0,
    firstInputDelay: null,
    marks: [],
  };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        // last LCP candidate is the one to report
        g.__bm.lcp = entry.startTime;
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const e = entry;
        if (!e.hadRecentInput) {
          g.__bm.cls += e.value || 0;
          g.__bm.layoutShifts += 1;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        g.__bm.longTasks.push({ startTime: entry.startTime, duration: entry.duration, name: entry.name });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        g.__bm.paints[entry.name] = entry.startTime;
      }
    }).observe({ type: 'paint', buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (g.__bm.firstInputDelay == null) g.__bm.firstInputDelay = entry.processingStart - entry.startTime;
      }
    }).observe({ type: 'first-input', buffered: true });
  } catch {}
})();`;
