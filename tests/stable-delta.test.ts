import { describe, it, expect } from 'vitest';
import { stableDeltaMs } from '../src/browser/helpers.js';

describe('stableDeltaMs', () => {
  it('returns delta for stable observation', () => {
    expect(stableDeltaMs(1000, 1300, true)).toBe(300);
  });
  it('returns null when not stable', () => {
    expect(stableDeltaMs(1000, 1300, false)).toBeNull();
  });
  it('returns null when no change observed', () => {
    expect(stableDeltaMs(1000, null, true)).toBeNull();
  });
});
