import path from 'node:path';
import { readJson, writeJson } from '../utils/fs.js';
import { comparisonResultSchema, environmentRunResultSchema, runMetadataSchema } from '../config/schema.js';
import type { ComparisonResult, EnvironmentRunResult, RunMetadata } from '../types/index.js';

export interface LoadedRun {
  runDir: string;
  metadata: RunMetadata;
  baseline: EnvironmentRunResult;
  optimized: EnvironmentRunResult;
  comparison: ComparisonResult;
}

export async function loadRun(runIdOrPath: string): Promise<LoadedRun> {
  const runDir = path.isAbsolute(runIdOrPath)
    ? runIdOrPath
    : path.resolve(process.cwd(), 'results', 'runs', runIdOrPath);
  const metadata = runMetadataSchema.parse(await readJson(path.join(runDir, 'metadata.json'))) as RunMetadata;
  const baseline = environmentRunResultSchema.parse(await readJson(path.join(runDir, 'baseline.json'))) as EnvironmentRunResult;
  const optimized = environmentRunResultSchema.parse(await readJson(path.join(runDir, 'optimized.json'))) as EnvironmentRunResult;
  const comparison = comparisonResultSchema.parse(await readJson(path.join(runDir, 'comparison.json'))) as ComparisonResult;
  return { runDir, metadata, baseline, optimized, comparison };
}

export async function writeComparison(runDir: string, comparison: ComparisonResult): Promise<void> {
  comparisonResultSchema.parse(comparison);
  await writeJson(path.join(runDir, 'comparison.json'), comparison);
}
