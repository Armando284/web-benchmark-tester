import { describe, it, expect } from 'vitest';
import { betterDirectionForMetric } from '../src/analysis/comparison.js';

const emittedMetricNames = [
  // navigation/initial-load
  'navigationTimingAvailable','domContentLoadedMs','loadEventMs','ttfbMs','responseEndMs','domInteractiveMs','firstContentfulPaintMs','largestContentfulPaintMs','cumulativeLayoutShift','totalBlockingTimeApproxMs','longTaskCountDuringLoad','longTaskTotalMsDuringLoad',
  'timeToLoginIndicatorMs','totalRequests','failedRequests','totalTransferBytes','jsTransferBytes',
  // open/switch/return
  'timeToFirstVisibleMessageMs','timeToLoadingClearedMs','timeToRenderingStableMs','messagesRendered','totalRequestDurationMs',
  'longTaskCount','longTaskTotalMs','longTaskMaxMs','jsHeapUsedMB','jsHeapTotalMB','jsHeapLimitMB','domNodeCount',
  'cachedTimeToFirstVisibleMessageMs','cachedTimeToRenderingStableMs','cachedTotalRequests','cachedTotalTransferBytes',
  'switchToSecondLongTaskCount','switchToSecondLongTaskTotalMs','switchToSecondLongTaskMaxMs',
  'switchBackToFirstLongTaskCount','switchBackToFirstLongTaskTotalMs','switchBackToFirstLongTaskMaxMs',
  'switchToSecond.networkQuiesceMs','switchToSecond.networkQuiesced','switchToSecond.replyCountRequests','switchToSecond.replyCountFailedRequests','switchToSecond.replyCountTransferBytes','switchToSecond.replyCountDurationMs','switchToSecond.replyCountServerTimingDurMs','switchToSecond.messageRequests','switchToSecond.messageFailedRequests','switchToSecond.messageTransferBytes','switchToSecond.messageDurationMs','switchToSecond.messageServerTimingDurMs','switchToSecond.messagePlatformCalls','switchToSecond.messagePerMessageReplyCalls','switchToSecond.messageCounterKvCalls','switchToSecond.messagePlatformTimeMs','switchToSecond.historyTotalMessages',
  'switchBackToFirst.networkQuiesceMs','switchBackToFirst.networkQuiesced','switchBackToFirst.replyCountRequests','switchBackToFirst.replyCountFailedRequests','switchBackToFirst.replyCountTransferBytes','switchBackToFirst.replyCountDurationMs','switchBackToFirst.replyCountServerTimingDurMs','switchBackToFirst.messageRequests','switchBackToFirst.messageFailedRequests','switchBackToFirst.messageTransferBytes','switchBackToFirst.messageDurationMs','switchBackToFirst.messageServerTimingDurMs','switchBackToFirst.messagePlatformCalls','switchBackToFirst.messagePerMessageReplyCalls','switchBackToFirst.messageCounterKvCalls','switchBackToFirst.messagePlatformTimeMs','switchBackToFirst.historyTotalMessages',
  // reply/messages/common
  'networkQuiesceMs','networkQuiesced','replyCountRequests','replyCountFailedRequests','replyCountTransferBytes','replyCountDurationMs','replyCountServerTimingDurMs',
  'messageRequests','messageFailedRequests','messageTransferBytes','messageDurationMs','messageServerTimingDurMs',
  'messagePlatformCalls','messagePerMessageReplyCalls','messageCounterKvCalls','messagePlatformTimeMs','totalPerMessageReplyCalls','historyTotalMessages',
  'replyCountPlatformCalls','replyCountPerMessageReplyCalls','replyCountCounterKvCalls','replyCountPlatformTimeMs',
  // scroll
  'scrollOperationDurationMs','fpsApprox','avgFrameMs','maxFrameMs','longFrameCount','scrollFrameSampleCount','scrollMovedPx','scrollTopChanged','postScrollMainThreadProbeMs','scrollMessageRequests','scrollMessageFailedRequests',
  // return
  'firstVisitTimeToFirstVisibleMessageMs','returnVisitTimeToFirstVisibleMessageMs','cacheBenefitMs','firstVisitTotalRequests','returnVisitTotalRequests','firstVisitTotalTransferBytes','returnVisitTotalTransferBytes',
];

describe('betterDirectionForMetric', () => {
  it('classifies known emitted metrics explicitly (no accidental fallback surprises)', () => {
    const lower = new Set([
      'domContentLoadedMs','loadEventMs','ttfbMs','responseEndMs','domInteractiveMs','firstContentfulPaintMs','largestContentfulPaintMs','cumulativeLayoutShift','totalBlockingTimeApproxMs','longTaskCountDuringLoad','longTaskTotalMsDuringLoad',
      'timeToLoginIndicatorMs','totalRequests','failedRequests','totalTransferBytes','jsTransferBytes','totalRequestDurationMs',
      'timeToFirstVisibleMessageMs','timeToLoadingClearedMs','timeToRenderingStableMs',
      'longTaskCount','longTaskTotalMs','longTaskMaxMs','jsHeapUsedMB','jsHeapTotalMB','jsHeapLimitMB','domNodeCount',
      'cachedTimeToFirstVisibleMessageMs','cachedTimeToRenderingStableMs','cachedTotalRequests','cachedTotalTransferBytes',
      'switchToSecondLongTaskCount','switchToSecondLongTaskTotalMs','switchToSecondLongTaskMaxMs','switchBackToFirstLongTaskCount','switchBackToFirstLongTaskTotalMs','switchBackToFirstLongTaskMaxMs',
      'switchToSecond.networkQuiesceMs','switchToSecond.replyCountRequests','switchToSecond.replyCountFailedRequests','switchToSecond.replyCountTransferBytes','switchToSecond.replyCountDurationMs','switchToSecond.replyCountServerTimingDurMs','switchToSecond.messageRequests','switchToSecond.messageFailedRequests','switchToSecond.messageTransferBytes','switchToSecond.messageDurationMs','switchToSecond.messageServerTimingDurMs','switchToSecond.messagePlatformCalls','switchToSecond.messagePerMessageReplyCalls','switchToSecond.messageCounterKvCalls','switchToSecond.messagePlatformTimeMs',
      'switchBackToFirst.networkQuiesceMs','switchBackToFirst.replyCountRequests','switchBackToFirst.replyCountFailedRequests','switchBackToFirst.replyCountTransferBytes','switchBackToFirst.replyCountDurationMs','switchBackToFirst.replyCountServerTimingDurMs','switchBackToFirst.messageRequests','switchBackToFirst.messageFailedRequests','switchBackToFirst.messageTransferBytes','switchBackToFirst.messageDurationMs','switchBackToFirst.messageServerTimingDurMs','switchBackToFirst.messagePlatformCalls','switchBackToFirst.messagePerMessageReplyCalls','switchBackToFirst.messageCounterKvCalls','switchBackToFirst.messagePlatformTimeMs',
      'networkQuiesceMs','replyCountRequests','replyCountFailedRequests','replyCountTransferBytes','replyCountDurationMs','replyCountServerTimingDurMs',
      'messageRequests','messageFailedRequests','messageTransferBytes','messageDurationMs','messageServerTimingDurMs','messagePlatformCalls','messagePerMessageReplyCalls','messageCounterKvCalls','messagePlatformTimeMs','totalPerMessageReplyCalls',
      'replyCountPlatformCalls','replyCountPerMessageReplyCalls','replyCountCounterKvCalls','replyCountPlatformTimeMs',
      'scrollOperationDurationMs','avgFrameMs','maxFrameMs','longFrameCount','postScrollMainThreadProbeMs','scrollMessageRequests','scrollMessageFailedRequests',
      'firstVisitTimeToFirstVisibleMessageMs','returnVisitTimeToFirstVisibleMessageMs','firstVisitTotalRequests','returnVisitTotalRequests','firstVisitTotalTransferBytes','returnVisitTotalTransferBytes',
    ]);
    const higher = new Set(['fpsApprox','cacheBenefitMs']);
    const equal = new Set(['historyTotalMessages','switchToSecond.historyTotalMessages','switchBackToFirst.historyTotalMessages']);
    const informational = new Set(['messagesRendered','scrollFrameSampleCount','navigationTimingAvailable','networkQuiesced','scrollMovedPx','scrollTopChanged','switchToSecond.networkQuiesced','switchBackToFirst.networkQuiesced']);

    for (const name of emittedMetricNames) {
      const got = betterDirectionForMetric(name);
      const expected = lower.has(name) ? 'lower' : higher.has(name) ? 'higher' : equal.has(name) ? 'equal' : informational.has(name) ? 'informational' : 'UNCLASSIFIED';
      expect([name, got]).toEqual([name, expected]);
    }
  });
});
