import { describe, it, expect } from 'vitest';
import { benchmarkConfigSchema } from '../src/config/schema.js';

describe('config schema', () => {
  it('applies defaults', () => {
    const cfg = benchmarkConfigSchema.parse({});
    expect(cfg.iterations.warmup).toBe(5);
    expect(cfg.iterations.measured).toBe(20);
    expect(cfg.runMode).toBe('cold');
    expect(cfg.selectors.message).toContain('message-item');
  });

  it('rejects invalid iterations', () => {
    expect(() => benchmarkConfigSchema.parse({ iterations: { warmup: -1, measured: 0 } })).toThrow();
  });
});
