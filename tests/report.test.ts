import { describe, it, expect } from 'vitest';
import { buildExecutiveSummary, determineOverallAssessment } from '../src/reporting/executive-summary.js';
import { renderHtmlReport } from '../src/reporting/html/render.js';
import type { ComparisonResult, RunMetadata, ScenarioComparison } from '../src/types/index.js';

const metadata: RunMetadata = {
  runId: 'run-1',
  startedAt: '2026-01-01T00:00:00Z',
  finishedAt: '2026-01-01T00:10:00Z',
  browserVersion: '123',
  os: 'linux',
  nodeVersion: 'v22.0.0',
  viewport: { width: 1366, height: 768 },
  networkThrottling: 'unthrottled',
  runMode: 'cold',
  warmupIterations: 1,
  measuredIterations: 3,
  alternating: true,
  baseline: { url: 'https://base.example', label: 'baseline' },
  optimized: { url: 'https://opt.example', label: 'optimized' },
  scenarios: ['open-conversation'],
  serverStateCaveats: [
    'Las iteraciones comparten el estado de servidor del mismo usuario (auth/storageState compartido por entorno).',
    'Cold browser context no implica cold server-side caches/KV/worker state; los warmups y la primera corrida pueden calentar estado del worker/KV.',
    'Abrir una conversación y quedarse al final envía POST /api/channels/:id/read: el estado de lectura del usuario cambia en el servidor. El preflight también abre las conversaciones configuradas, por lo que ese estado ya se alteró antes de la primera iteración.',
  ],
};

function mkScenario(): ScenarioComparison {
  return {
    scenario: 'open-conversation',
    metrics: [
      {
        metricName: 'timeToFirstVisibleMessageMs',
        unit: 'ms',
        baseline: { metricName:'timeToFirstVisibleMessageMs', unit:'ms', count:3,min:100,max:120,mean:110,median:110,p75:115,p90:118,p95:119,stdDev:10,reliability:'high',collectionMethod:'t' },
        optimized:{ metricName:'timeToFirstVisibleMessageMs', unit:'ms', count:3,min:70,max:80,mean:75,median:75,p75:78,p90:79,p95:79.5,stdDev:5,reliability:'high',collectionMethod:'t' },
        absoluteDifference: -35,
        percentChange: -31.8182,
        betterDirection: 'lower',
        verdict: 'improvement',
        confidenceNote: 'ok',
      }
    ],
  };
}

describe('reporting', () => {
  it('builds executive summary and assessment', () => {
    const scenarios = [mkScenario()];
    const assessment = determineOverallAssessment(scenarios, []);
    expect(assessment).toBe('meaningful-improvement');
    const summary = buildExecutiveSummary(metadata, scenarios, [], assessment);
    expect(summary.headline).toMatch(/improved/i);
    expect(summary.improvements.length).toBeGreaterThan(0);
  });

  it('renders HTML report with key sections', () => {
    const scenarios = [mkScenario()];
    const comparison: ComparisonResult = {
      runId: metadata.runId,
      generatedAt: metadata.finishedAt,
      scenarios,
      insights: [],
      overallAssessment: 'meaningful-improvement',
      executiveSummary: buildExecutiveSummary(metadata, scenarios, [], 'meaningful-improvement'),
    };
    const html = renderHtmlReport({ metadata, comparison, baseline: { environment:'baseline', url: metadata.baseline.url, label: metadata.baseline.label, iterations: [] }, optimized: { environment:'optimized', url: metadata.optimized.url, label: metadata.optimized.label, iterations: [] } });
    expect(html).toContain('Executive summary');
    expect(html).toContain('Engineering analysis');
    expect(html).toContain('timeToFirstVisibleMessageMs');
    expect(html).toContain('Limitaciones del estado de servidor');
    expect(html).toContain('Primera iteración medida');
    expect(html).toContain('Llamadas por mensaje para contar respuestas');
    expect(html).toContain('POST /api/channels/:id/read');
    expect(html).not.toContain('No server-state caveats recorded.');
    expect(html).toContain('Measurement limitations');
  });
});
