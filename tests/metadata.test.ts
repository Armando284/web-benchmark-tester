import { describe, it, expect } from 'vitest';
import { buildRunMetadata } from '../src/browser/runner.js';
import { runMetadataSchema } from '../src/config/schema.js';

describe('buildRunMetadata', () => {
  it('includes serverStateCaveats/authUsers/observedWorkerBase and validates schema', () => {
    const prevB = process.env.BASELINE_AUTH_USER;
    const prevO = process.env.OPTIMIZED_AUTH_USER;
    process.env.BASELINE_AUTH_USER = 'qa-baseline';
    process.env.OPTIMIZED_AUTH_USER = 'qa-optimized';
    try {
      const metadata = buildRunMetadata({
        runId: 'run-1',
        startedAt: '2026-01-01T00:00:00Z',
        finishedAt: '2026-01-01T00:01:00Z',
        browserVersion: '123',
        os: 'linux',
        nodeVersion: 'v22',
        config: { viewport:{width:1,height:2}, networkThrottling:'unthrottled', runMode:'cold', iterations:{warmup:0, measured:1}, alternating:true, workerCacheGapMs:0, metadataNotes: [] } as any,
        baseline: { name:'baseline', url:'https://x/0.29.177/', label:'b' },
        optimized:{ name:'optimized', url:'https://x/0.29.178/', label:'o' },
        scenarios: ['open-conversation'] as any,
        preflight: { observedWorkerBase: { baseline: 'https://w/v/0.29.177', optimized: 'https://w/v/0.29.178' } },
      });

      expect(metadata.serverStateCaveats?.some(c => c.includes('POST /api/channels/:id/read'))).toBe(true);
      expect(metadata.serverStateCaveats?.some(c => c.includes('El preflight también abre las conversaciones configuradas'))).toBe(true);
      expect(metadata.authUsers).toEqual({ baseline: 'qa-baseline', optimized: 'qa-optimized' });
      expect(metadata.observedWorkerBase).toEqual({ baseline: 'https://w/v/0.29.177', optimized: 'https://w/v/0.29.178' });
      expect(() => runMetadataSchema.parse(metadata)).not.toThrow();
    } finally {
      if (prevB === undefined) delete process.env.BASELINE_AUTH_USER; else process.env.BASELINE_AUTH_USER = prevB;
      if (prevO === undefined) delete process.env.OPTIMIZED_AUTH_USER; else process.env.OPTIMIZED_AUTH_USER = prevO;
    }
  });
});
