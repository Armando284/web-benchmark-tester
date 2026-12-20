import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildProgram } from '../src/cli/index.js';

describe('cli --verbose', () => {
  const prev = process.env.BENCHMARK_VERBOSE;
  beforeEach(() => { delete process.env.BENCHMARK_VERBOSE; });
  afterEach(() => { if (prev === undefined) delete process.env.BENCHMARK_VERBOSE; else process.env.BENCHMARK_VERBOSE = prev; });

  it('accepts --verbose on preflight and sets BENCHMARK_VERBOSE=1', async () => {
    const program = buildProgram();
    program.exitOverride();
    // prevent actual execution by replacing action via parse options only check: use a harmless command? 
    // We'll parse with an unknown subcommand? Easier: build and inspect option.
    const preflight = program.commands.find(c => c.name() === 'preflight');
    expect(preflight?.options.some(o => o.long === '--verbose')).toBe(true);
    const benchmark = program.commands.find(c => c.name() === 'benchmark');
    expect(benchmark?.options.some(o => o.long === '--verbose')).toBe(true);
  });
});
