import { describe, it, expect } from 'vitest';
import { parseServerTimingEntries, parseServerTimingDurations, summarizeServerTimingEntries } from '../src/collectors/network.js';

describe('Server-Timing parsing', () => {
  it('parses p-* entries and counts replies/KV', () => {
    const header = 'p-comments-id-replies;dur=12, p-comments-id-replies-2;dur=11, p-store-kv-x;dur=9, counts;dur=40';
    const entries = parseServerTimingEntries(header);
    expect(entries.map(e => e.name)).toEqual(['p-comments-id-replies', 'p-comments-id-replies-2', 'p-store-kv-x', 'counts']);
    expect(parseServerTimingDurations(header)).toEqual([12, 11, 9, 40]);
    const summary = summarizeServerTimingEntries([header]);
    expect(summary.platformCallCount).toBe(3);
    expect(summary.platformReplyCallCount).toBe(2);
    expect(summary.platformKvCallCount).toBe(1);
    expect(summary.platformDurMs).toBe(32);
  });

  it('handles missing dur and empty header gracefully', () => {
    expect(parseServerTimingEntries('')).toEqual([]);
    const summary = summarizeServerTimingEntries(['p-foo, p-bar;dur=1.5']);
    expect(summary.platformCallCount).toBe(2);
    expect(summary.platformDurMs).toBe(1.5);
  });
});
