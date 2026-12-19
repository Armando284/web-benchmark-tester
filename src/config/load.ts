import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { benchmarkConfigSchema, type BenchmarkConfigParsed } from './schema.js';
import type { BenchmarkConfig, ScenarioName } from '../types/index.js';

dotenv.config();

export interface EnvConfig {
  baselineUrl: string;
  optimizedUrl: string;
  baselineLabel: string;
  optimizedLabel: string;
  baselineCommit?: string;
  optimizedCommit?: string;
  configPath?: string;
}

export function loadEnv(): EnvConfig {
  const baselineUrl = process.env.BASELINE_URL?.trim();
  const optimizedUrl = process.env.OPTIMIZED_URL?.trim();
  const configPath = process.env.BENCHMARK_CONFIG?.trim();
  if (!baselineUrl) throw new Error('BASELINE_URL is required. Set it in .env or the environment.');
  if (!optimizedUrl) throw new Error('OPTIMIZED_URL is required. Set it in .env or the environment.');
  return {
    baselineUrl,
    optimizedUrl,
    baselineLabel: process.env.BASELINE_LABEL?.trim() || 'baseline',
    optimizedLabel: process.env.OPTIMIZED_LABEL?.trim() || 'optimized',
    ...(process.env.BASELINE_COMMIT?.trim() ? { baselineCommit: process.env.BASELINE_COMMIT.trim() } : {}),
    ...(process.env.OPTIMIZED_COMMIT?.trim() ? { optimizedCommit: process.env.OPTIMIZED_COMMIT.trim() } : {}),
    ...(configPath ? { configPath } : {}),
  };
}

export function loadEnvOptional(): Partial<EnvConfig> {
  const baselineUrl = process.env.BASELINE_URL?.trim();
  const optimizedUrl = process.env.OPTIMIZED_URL?.trim();
  const baselineCommit = process.env.BASELINE_COMMIT?.trim();
  const optimizedCommit = process.env.OPTIMIZED_COMMIT?.trim();
  const configPath = process.env.BENCHMARK_CONFIG?.trim();
  return {
    ...(baselineUrl ? { baselineUrl } : {}),
    ...(optimizedUrl ? { optimizedUrl } : {}),
    baselineLabel: process.env.BASELINE_LABEL?.trim() || 'baseline',
    optimizedLabel: process.env.OPTIMIZED_LABEL?.trim() || 'optimized',
    ...(baselineCommit ? { baselineCommit } : {}),
    ...(optimizedCommit ? { optimizedCommit } : {}),
    ...(configPath ? { configPath } : {}),
  };
}

export async function loadBenchmarkConfig(configPath?: string): Promise<{ config: BenchmarkConfig; path?: string }> {
  const resolvedPath = configPath ? path.resolve(configPath) : undefined;
  let raw: unknown = {};
  if (resolvedPath) {
    const exists = await fs.stat(resolvedPath).then(() => true).catch(() => false);
    if (!exists) throw new Error(`Config file not found: ${resolvedPath}`);
    const ext = path.extname(resolvedPath).toLowerCase();
    if (ext === '.json') {
      raw = JSON.parse(await fs.readFile(resolvedPath, 'utf8'));
    } else if (ext === '.ts' || ext === '.js' || ext === '.mjs') {
      const mod = await import(pathToFileURL(resolvedPath).href);
      raw = mod.default ?? mod.config ?? mod;
    } else {
      throw new Error(`Unsupported config format: ${ext}. Use .json, .ts, .js, or .mjs`);
    }
  }
  const parsed = benchmarkConfigSchema.parse(raw) as BenchmarkConfigParsed;
  return { config: parsed as BenchmarkConfig, ...(resolvedPath ? { path: resolvedPath } : {}) };
}

export function resolveScenarios(config: BenchmarkConfig): ScenarioName[] {
  const all: ScenarioName[] = [
    'initial-load',
    'open-conversation',
    'switch-conversations',
    'large-conversation',
    'scroll-responsiveness',
    'return-to-conversation',
  ];
  if (!config.scenarioFilter || config.scenarioFilter.length === 0) return all;
  const set = new Set(config.scenarioFilter);
  return all.filter((s) => set.has(s));
}
