export type EnvironmentName = 'baseline' | 'optimized';
export type RunMode = 'cold' | 'warm';
export type NetworkThrottling = 'unthrottled' | 'fast-3g' | 'custom';
export type ScenarioName =
  | 'initial-load'
  | 'open-conversation'
  | 'switch-conversations'
  | 'large-conversation'
  | 'scroll-responsiveness'
  | 'return-to-conversation'
  | 'warm-reload';

export interface Viewport { width: number; height: number; }
export interface IterationsConfig { warmup: number; measured: number; }

export interface SelectorConfig {
  loginIndicator: string;
  conversationList: string;
  conversationItem: string;
  conversationItemCandidates?: string[];
  messageContainer: string;
  message: string;
  loadingIndicator: string;
  scrollContainer: string;
  composer: string;
  sendButton: string;
  messageSkeleton?: string;
  historyTotal?: string;
  conversationHeader?: string;
}

export interface ScenarioConfig {
  openConversation: { conversationIndex: number; conversationName?: string };
  switchConversations: { firstIndex: number; secondIndex: number; firstName?: string; secondName?: string };
  largeConversation: { conversationIndex: number; conversationName?: string; scrollSteps: number; scrollDistancePx?: number };
  scrollResponsiveness: { conversationIndex: number; conversationName?: string; scrollSteps: number; scrollDistancePx: number };
  returnToConversation: { firstIndex: number; secondIndex: number; firstName?: string; secondName?: string; returnDelayMs?: number };
}

export interface BenchmarkConfig {
  viewport: Viewport;
  iterations: IterationsConfig;
  runMode: RunMode;
  networkThrottling: NetworkThrottling;
  customThrottling?: { downloadKbps: number; uploadKbps: number; latencyMs: number };
  alternating: boolean;
  workerCacheGapMs: number;
  cpuThrottlingRate: number;
  profile?: string;
  timeoutMs: number;
  selectors: SelectorConfig;
  scenarios: ScenarioConfig;
  scenarioFilter?: ScenarioName[];
  serviceWorkers?: 'block' | 'allow';
  networkQuiesceMs?: number;
  metadataNotes?: string[];
  networkIgnoreUrlPatterns?: string[];
  keepStorageIndexedDb?: boolean;
  scrollSettleMs?: number;
}

export type MetricUnit = 'ms' | 'bytes' | 'count' | 'fps' | 'MB' | 'score' | 'percent';

export interface MetricValue {
  name: string;
  value: number | null;
  unit: MetricUnit;
  collectionMethod: string;
  reliability: 'high' | 'medium' | 'low' | 'estimated';
  limitation?: string;
}

export interface NetworkSummary {
  totalRequests: number;
  failedRequests: number;
  totalTransferBytes: number;
  jsTransferBytes: number;
  totalDurationMs: number;
  requestsByType: Record<string, number>;
  ignoredRequests?: number;
}

export interface ScenarioIterationResult {
  scenario: ScenarioName;
  environment: EnvironmentName;
  iteration: number;
  runMode: RunMode;
  timestamp: string;
  success: boolean;
  error?: string;
  metrics: MetricValue[];
  network?: NetworkSummary;
  notes?: string[];
}

export interface ScenarioSummaryStats {
  metricName: string;
  unit: MetricUnit;
  count: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  p75: number | null;
  p90: number | null;
  p95: number | null;
  stdDev: number | null;
  reliability: MetricValue['reliability'];
  collectionMethod: string;
  limitation?: string;
}

export interface MetricComparison {
  metricName: string;
  unit: MetricUnit;
  baseline: ScenarioSummaryStats | null;
  optimized: ScenarioSummaryStats | null;
  absoluteDifference: number | null; // optimized - baseline (median)
  percentChange: number | null; // negative means decrease
  betterDirection: 'lower' | 'higher' | 'equal' | 'informational';
  verdict: 'improvement' | 'regression' | 'no-significant-change' | 'inconclusive';
  confidenceNote: string;
}

export interface ScenarioRunQuality {
  baseline: { total: number; successful: number; failed: number; failureRate: number };
  optimized: { total: number; successful: number; failed: number; failureRate: number };
  failureRateGapPctPoints: number | null;
}

export interface ScenarioComparison {
  scenario: ScenarioName;
  metrics: MetricComparison[];
  quality?: ScenarioRunQuality;
  firstMeasuredIteration?: {
    baseline?: ScenarioIterationResult;
    optimized?: ScenarioIterationResult;
  };
}

export interface Insight {
  id: string;
  scenario: ScenarioName | 'overall';
  evidence: string[];
  potentialBottleneck: string;
  recommendation: string;
  confidence: 'high' | 'medium' | 'low';
  category: 'network' | 'javascript' | 'rendering' | 'memory' | 'caching' | 'inconclusive';
  priority: 'high' | 'medium' | 'low';
  isHypothesis: boolean;
}

export interface PreflightProblem {
  environment: EnvironmentName;
  kind: 'auth' | 'login' | 'conversation' | 'historyTotal' | 'conversationHeader' | 'scrollContainer' | 'workerBase' | 'conversationItem' | 'url' | 'fingerprint' | 'dataFingerprint';
  message: string;
  warning?: boolean;
}

export interface PreflightResult {
  ok: boolean;
  problems: PreflightProblem[];
  observedWorkerBase: { baseline?: string; optimized?: string };
  buildFingerprint?: { baseline?: { start?: { js: string[]; css: string[] } }; optimized?: { start?: { js: string[]; css: string[] } } };
  capabilities?: { baseline?: { historyTotal?: boolean; channelRowAttr?: boolean }; optimized?: { historyTotal?: boolean; channelRowAttr?: boolean } };
  resolvedSelectors?: { baseline?: { conversationItem?: string }; optimized?: { conversationItem?: string } };
  dataFingerprint?: { baseline?: Record<string, string | null>; optimized?: Record<string, string | null> };
}

export interface RunTarget {
  name: EnvironmentName;
  url: string;
  label: string;
  commit?: string;
}

export interface RunMetadata {
  runId: string;
  startedAt: string;
  finishedAt: string;
  browserVersion: string;
  os: string;
  nodeVersion: string;
  viewport: Viewport;
  networkThrottling: NetworkThrottling;
  customThrottling?: BenchmarkConfig['customThrottling'];
  runMode: RunMode;
  warmupIterations: number;
  measuredIterations: number;
  alternating: boolean;
  workerCacheGapMs?: number;
  cpuThrottlingRate?: number;
  profile?: string;
  baseline: { url: string; label: string; commit?: string };
  optimized: { url: string; label: string; commit?: string };
  scenarios: ScenarioName[];
  configPath?: string;
  notes?: string[];
  serverStateCaveats?: string[];
  authUsers?: { baseline?: string; optimized?: string };
  observedWorkerBase?: { baseline?: string; optimized?: string };
  buildFingerprint?: { baseline?: { start?: { js: string[]; css: string[] }; end?: { js: string[]; css: string[] } }; optimized?: { start?: { js: string[]; css: string[] }; end?: { js: string[]; css: string[] } } };
  valid?: boolean;
  capabilities?: { baseline?: { historyTotal?: boolean; channelRowAttr?: boolean }; optimized?: { historyTotal?: boolean; channelRowAttr?: boolean } };
  resolvedSelectors?: { baseline?: { conversationItem?: string }; optimized?: { conversationItem?: string } };
  dataFingerprint?: { baseline?: Record<string, string | null>; optimized?: Record<string, string | null> };
}

export interface EnvironmentRunResult {
  environment: EnvironmentName;
  url: string;
  label: string;
  commit?: string;
  iterations: ScenarioIterationResult[];
}

export interface ComparisonResult {
  runId: string;
  generatedAt: string;
  scenarios: ScenarioComparison[];
  insights: Insight[];
  overallAssessment: 'meaningful-improvement' | 'mixed-results' | 'no-measurable-improvement' | 'performance-regression' | 'insufficient-evidence';
  executiveSummary: ExecutiveSummary;
}

export interface ExecutiveSummary {
  headline: string;
  mainFindings: string[];
  improvements: string[];
  regressions: string[];
  remainingProblems: string[];
  recommendedNextSteps: string[];
  overallImpact: string;
}
