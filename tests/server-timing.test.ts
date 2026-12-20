import { describe, it, expect } from 'vitest';
import { parseServerTimingEntries, parseServerTimingDurations, summarizeServerTimingEntries } from '../src/collectors/network.js';

describe('Server-Timing parsing', () => {
  it('classifies per-message reply calls and counter KV calls without false positives', () => {
    const header = 'p-comments;dur=40, p-comments-id-replies;dur=12, p-comments-id-replies-2;dur=11, p-store-kv-klack-3Areplies-3Aabc;dur=9, counts;dur=60';
    const entries = parseServerTimingEntries(header);
    expect(entries.map(e => e.name)).toEqual([
      'p-comments',
      'p-comments-id-replies',
      'p-comments-id-replies-2',
      'p-store-kv-klack-3Areplies-3Aabc',
      'counts',
    ]);
    expect(parseServerTimingDurations(header)).toEqual([40, 12, 11, 9, 60]);
    const summary = summarizeServerTimingEntries([header]);
    expect(summary.platformCallCount).toBe(4);
    expect(summary.perMessageReplyCalls).toBe(2);
    expect(summary.counterKvCalls).toBe(1);
    expect(summary.commentListCalls).toBe(1);
    expect(summary.otherKvCalls).toBe(0);
    expect(summary.platformDurMs).toBe(72);
  });

  it('does not count counter KV entry as per-message reply call', () => {
    const summary = summarizeServerTimingEntries(['p-store-kv-klack-3Areplies-3Acard123;dur=2']);
    expect(summary.perMessageReplyCalls).toBe(0);
    expect(summary.counterKvCalls).toBe(1);
    expect(summary.platformCallCount).toBe(1);
  });

  it('handles missing dur and empty header gracefully', () => {
    expect(parseServerTimingEntries('')).toEqual([]);
    const summary = summarizeServerTimingEntries(['p-foo, p-bar;dur=1.5']);
    expect(summary.platformCallCount).toBe(2);
    expect(summary.platformDurMs).toBe(1.5);
  });
});
