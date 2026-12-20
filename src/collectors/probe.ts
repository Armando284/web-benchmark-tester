/**
 * In-page perceived-performance probe.
 * Installed via addInitScript; communicates through window.__bm.
 */
export const PERCEIVED_PROBE_INIT_SCRIPT = `(() => {
  if (window.__bm) return;
  const state = {
    armed: false,
    t0: null,
    beforeIds: new Set(),
    beforeHeader: '',
    expectedHeader: '',
    feedbackAt: null,
    skeletonAt: null,
    skeletonGoneAt: null,
    firstMessageAt: null,
    atBottomAt: null,
    atBottomStableSince: null,
    scrollJumps: 0,
    lastUserInputAt: -Infinity,
    clsAfterClick: 0,
    clsAfterFirstMessage: 0,
    interactionMaxMs: 0,
    tbtMs: 0,
    longTaskWindowMs: 3000,
    maxFrameGapMs: 0,
    rafStart: null,
    rafLast: null,
    stoppedRaf: false,
  };

  function now() { return performance.now(); }
  function norm(s){ return (s||'').replace(/\\s+/g,' ').trim().toLowerCase(); }

  function isVisible(el){
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }

  function getHeaderText(){
    const sel = (window.__bmSelectors && window.__bmSelectors.conversationHeader) || 'header h1';
    const el = document.querySelector(sel);
    return (el && el.textContent ? el.textContent : '').trim();
  }

  function getMessageIds(){
    const sel = (window.__bmSelectors && window.__bmSelectors.message) || "article[data-message-id]";
    return Array.from(document.querySelectorAll(sel)).map(el => el.getAttribute('data-message-id')).filter(Boolean);
  }

  function findScrollContainer(){
    const sel = (window.__bmSelectors && window.__bmSelectors.messageContainer) || "[data-testid='message-list']";
    const el = document.querySelector(sel);
    let cur = el ? el.parentElement : null;
    while (cur) {
      const style = window.getComputedStyle(cur);
      const overflowY = style.overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && cur.scrollHeight >= cur.clientHeight) return cur;
      cur = cur.parentElement;
    }
    return cur || (el ? el.parentElement : null);
  }

  function isAtBottom(container){
    if (!container) return false;
    return (container.scrollHeight - container.scrollTop - container.clientHeight) <= 40;
  }

  function markFeedback(ts){
    if (state.t0 === null || state.feedbackAt !== null) return;
    state.feedbackAt = ts - state.t0;
  }

  function observeMutations(){
    const skeletonSel = (window.__bmSelectors && window.__bmSelectors.messageSkeleton) || '';
    const messageSel = (window.__bmSelectors && window.__bmSelectors.message) || "article[data-message-id]";
    const check = () => {
      if (state.t0 === null) return;
      const t = now();
      const header = getHeaderText();
      if (header && header !== state.beforeHeader) markFeedback(t);
      if (skeletonSel) {
        const sk = document.querySelector(skeletonSel);
        const skVisible = sk ? isVisible(sk) : false;
        if (skVisible) {
          if (state.skeletonAt === null) state.skeletonAt = t - state.t0;
          markFeedback(t);
        } else if (state.skeletonAt !== null && state.skeletonGoneAt === null) {
          // only mark gone after it was seen
          state.skeletonGoneAt = t - state.t0;
        }
      }
      const msgs = Array.from(document.querySelectorAll(messageSel));
      for (const el of msgs) {
        const id = el.getAttribute('data-message-id');
        if (!id || state.beforeIds.has(id)) continue;
        if (!isVisible(el)) continue;
        if (state.expectedHeader) {
          const h = norm(getHeaderText());
          if (h !== norm(state.expectedHeader)) continue;
        }
        if (state.firstMessageAt === null) {
          state.firstMessageAt = t - state.t0;
          markFeedback(t);
        }
        break;
      }

      // at-bottom tracking
      if (state.firstMessageAt !== null) {
        const container = findScrollContainer();
        const atBottom = isAtBottom(container);
        if (atBottom) {
          if (state.atBottomStableSince === null) state.atBottomStableSince = t;
          if (state.atBottomAt === null && (t - state.atBottomStableSince) >= 500) {
            state.atBottomAt = state.atBottomStableSince - state.t0;
          }
        } else {
          if (state.atBottomAt !== null) {
            // jump after being stably at bottom, only if no recent real user input
            if ((t - state.lastUserInputAt) > 200) state.scrollJumps += 1;
          }
          state.atBottomStableSince = null;
          // If not yet reached stable bottom, keep trying (no jump counted)
        }
      }
    };

    const mo = new MutationObserver(() => { try { check(); } catch {} });
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    state._mo = mo;
    state._check = check;
  }

  function onPointerDown(ev){
    if (state.t0 !== null) return;
    // Only arm timer when armed
    if (!state.armed) return;
    state.t0 = ev.timeStamp;
    state.rafStart = now();
    state.rafLast = state.rafStart;
    // start raf/frame gap loop
    const step = (ts) => {
      if (!state.armed || state.t0 === null) return;
      if (state.rafLast !== null) {
        const gap = ts - state.rafLast;
        if (ts - state.rafStart <= 2000 && gap > state.maxFrameGapMs) state.maxFrameGapMs = gap;
      }
      state.rafLast = ts;
      try { state._check && state._check(); } catch {}
      if (now() - state.rafStart <= 2500) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function onUserInput(){
    state.lastUserInputAt = now();
  }

  document.addEventListener('pointerdown', onPointerDown, true);
  ['wheel','touchstart','pointerdown','keydown'].forEach(evt => document.addEventListener(evt, onUserInput, { capture: true, passive: true }));

  // PerformanceObservers
  try {
    const poLS = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (state.t0 === null) continue;
        if (e.startTime < state.t0) continue;
        if (e.hadRecentInput) continue;
        state.clsAfterClick += e.value || 0;
        if (state.firstMessageAt !== null && e.startTime >= (state.t0 + state.firstMessageAt)) {
          state.clsAfterFirstMessage += e.value || 0;
        }
      }
    });
    poLS.observe({ type: 'layout-shift', buffered: false });
  } catch {}
  try {
    const poEvt = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (state.t0 === null) continue;
        if (e.startTime < state.t0) continue;
        const name = e.name || '';
        if (!/pointerdown|pointerup|click|keydown/.test(name)) continue;
        const dur = e.duration || 0;
        if (dur > state.interactionMaxMs) state.interactionMaxMs = dur;
      }
    });
    poEvt.observe({ type: 'event', buffered: false, durationThreshold: 16 });
  } catch {}
  try {
    const poLT = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (state.t0 === null) continue;
        if (e.startTime < state.t0) continue;
        if ((e.startTime - state.t0) > state.longTaskWindowMs) continue;
        const dur = e.duration || 0;
        state.tbtMs += Math.max(0, dur - 50);
      }
    });
    poLT.observe({ type: 'longtask', buffered: false });
  } catch {}

  observeMutations();

  window.__bm = {
    arm(opts){
      state.armed = true;
      state.t0 = null;
      state.beforeIds = new Set(getMessageIds());
      state.beforeHeader = getHeaderText();
      state.expectedHeader = (opts && opts.expectedHeader) || '';
      state.feedbackAt = null;
      state.skeletonAt = null;
      state.skeletonGoneAt = null;
      state.firstMessageAt = null;
      state.atBottomAt = null;
      state.atBottomStableSince = null;
      state.scrollJumps = 0;
      state.lastUserInputAt = -Infinity;
      state.clsAfterClick = 0;
      state.clsAfterFirstMessage = 0;
      state.interactionMaxMs = 0;
      state.tbtMs = 0;
      state.maxFrameGapMs = 0;
      state.rafStart = null;
      state.rafLast = null;
      try { state._check && state._check(); } catch {}
      return true;
    },
    read(){
      try { state._check && state._check(); } catch {}
      return {
        t0: state.t0,
        feedbackAt: state.feedbackAt,
        skeletonAt: state.skeletonAt,
        skeletonGoneAt: state.skeletonGoneAt,
        skeletonDurationMs: (state.skeletonAt !== null && state.skeletonGoneAt !== null) ? Math.max(0, state.skeletonGoneAt - state.skeletonAt) : null,
        firstMessageAt: state.firstMessageAt,
        atBottomAt: state.atBottomAt,
        scrollJumps: state.scrollJumps,
        clsAfterClick: state.clsAfterClick,
        clsAfterFirstMessage: state.clsAfterFirstMessage,
        interactionMaxMs: state.interactionMaxMs,
        tbtMs: state.tbtMs,
        maxFrameGapMs: state.maxFrameGapMs,
      };
    }
  };
})();`;

export interface PerceivedRead {
  t0: number | null;
  feedbackAt: number | null;
  skeletonAt: number | null;
  skeletonGoneAt: number | null;
  skeletonDurationMs: number | null;
  firstMessageAt: number | null;
  atBottomAt: number | null;
  scrollJumps: number | null;
  clsAfterClick: number | null;
  clsAfterFirstMessage: number | null;
  interactionMaxMs: number | null;
  tbtMs: number | null;
  maxFrameGapMs: number | null;
}

// Pure helpers for tests
export function decideFirstMessage(beforeIds: Set<string>, ids: string[], expectedHeaderNorm: string | null, currentHeaderNorm: string): string | null {
  for (const id of ids) {
    if (!id || beforeIds.has(id)) continue;
    if (expectedHeaderNorm && currentHeaderNorm !== expectedHeaderNorm) continue;
    return id;
  }
  return null;
}
export function isAtBottom(scrollHeight: number, scrollTop: number, clientHeight: number): boolean {
  return (scrollHeight - scrollTop - clientHeight) <= 40;
}
export function tbt(durations: number[], budget = 50): number {
  return durations.reduce((sum, d) => sum + Math.max(0, d - budget), 0);
}
export function clsSum(shifts: Array<{ value: number; hadRecentInput?: boolean }>): number {
  return shifts.reduce((sum, s) => sum + ((s.hadRecentInput ? 0 : s.value) || 0), 0);
}
