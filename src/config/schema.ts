import { z } from 'zod';

export const scenarioNameSchema = z.enum([
  'initial-load',
  'open-conversation',
  'switch-conversations',
  'large-conversation',
  'scroll-responsiveness',
  'return-to-conversation',
  'warm-reload',
]);

export const selectorConfigSchema = z.object({
  loginIndicator: z.string().min(1),
  conversationList: z.string().min(1),
  conversationItem: z.string().min(1),
  conversationItemCandidates: z.array(z.string().min(1)).optional(),
  messageContainer: z.string().min(1),
  message: z.string().min(1),
  // Optional: some apps have no reliable loading indicator on conversation open.
  loadingIndicator: z.string().default(''),
  // Optional: when empty, the runner resolves the scrollable ancestor of messageContainer.
  scrollContainer: z.string().default(''),
  composer: z.string().min(1),
  sendButton: z.string().min(1),
  // Optional selector for skeleton/placeholder rows; used to detect "real messages only".
  messageSkeleton: z.string().default(''),
  // Optional selector/text source for total history count (e.g. data-testid='conversation-total').
  historyTotal: z.string().default(''),
  // Optional selector for conversation header/title; used to confirm switch completed.
  conversationHeader: z.string().default(''),
});

export const benchmarkConfigSchema = z.object({
  viewport: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).default({ width: 1366, height: 768 }),
  iterations: z.object({
    warmup: z.number().int().min(0).max(50).default(5),
    measured: z.number().int().min(1).max(200).default(20),
  }).default({ warmup: 5, measured: 20 }),
  runMode: z.enum(['cold', 'warm']).default('cold'),
  networkThrottling: z.enum(['unthrottled', 'fast-3g', 'custom']).default('unthrottled'),
  customThrottling: z.object({
    downloadKbps: z.number().positive(),
    uploadKbps: z.number().positive(),
    latencyMs: z.number().min(0),
  }).optional(),
  alternating: z.boolean().default(true),
  workerCacheGapMs: z.number().int().min(0).default(0),
  cpuThrottlingRate: z.number().min(1).default(1),
  profile: z.string().optional(),
  timeoutMs: z.number().int().positive().default(60000),
  selectors: selectorConfigSchema.default({
    loginIndicator: "[data-testid='app-shell']",
    conversationList: "[data-testid='conversation-list']",
    conversationItem: "[data-testid='conversation-item']",
    messageContainer: "[data-testid='message-list']",
    message: "[data-testid='message-item']",
    loadingIndicator: "[data-testid='loading']",
    scrollContainer: "[data-testid='message-list']",
    composer: "[data-testid='composer-input']",
    sendButton: "[data-testid='send-button']",
    messageSkeleton: '',
    historyTotal: '',
    conversationHeader: '',
  }),
  scenarios: z.object({
    openConversation: z.object({ conversationIndex: z.number().int().min(0).default(0), conversationName: z.string().optional() }).default({ conversationIndex: 0 }),
    switchConversations: z.object({ firstIndex: z.number().int().min(0).default(0), secondIndex: z.number().int().min(0).default(1), firstName: z.string().optional(), secondName: z.string().optional() }).default({ firstIndex: 0, secondIndex: 1 }),
    largeConversation: z.object({ conversationIndex: z.number().int().min(0).default(2), conversationName: z.string().optional(), scrollSteps: z.number().int().min(0).default(10), scrollDistancePx: z.number().int().positive().default(600) }).default({ conversationIndex: 2, scrollSteps: 10, scrollDistancePx: 600 }),
    scrollResponsiveness: z.object({ conversationIndex: z.number().int().min(0).default(2), conversationName: z.string().optional(), scrollSteps: z.number().int().min(1).default(20), scrollDistancePx: z.number().int().positive().default(800) }).default({ conversationIndex: 2, scrollSteps: 20, scrollDistancePx: 800 }),
    returnToConversation: z.object({ firstIndex: z.number().int().min(0).default(0), secondIndex: z.number().int().min(0).default(1), firstName: z.string().optional(), secondName: z.string().optional(), returnDelayMs: z.number().int().min(0).default(0) }).default({ firstIndex: 0, secondIndex: 1, returnDelayMs: 0 }),
  }).default({
    openConversation: { conversationIndex: 0 },
    switchConversations: { firstIndex: 0, secondIndex: 1 },
    largeConversation: { conversationIndex: 2, scrollSteps: 10 },
    scrollResponsiveness: { conversationIndex: 2, scrollSteps: 20, scrollDistancePx: 800 },
    returnToConversation: { firstIndex: 0, secondIndex: 1 },
  }),
  scenarioFilter: z.array(scenarioNameSchema).optional(),
  serviceWorkers: z.enum(['block','allow']).optional(),
  networkQuiesceMs: z.number().int().min(0).max(30000).default(1500),
  metadataNotes: z.array(z.string()).optional(),
  networkIgnoreUrlPatterns: z.array(z.string()).default(['/api/presence', '/api/events/', '/api/activity/unread']),
  keepStorageIndexedDb: z.boolean().default(false),
  scrollSettleMs: z.number().int().min(0).default(1600),
});

export type BenchmarkConfigInput = z.input<typeof benchmarkConfigSchema>;
export type BenchmarkConfigParsed = z.output<typeof benchmarkConfigSchema>;

export const metricValueSchema = z.object({
  name: z.string(),
  value: z.number().nullable(),
  unit: z.enum(['ms', 'bytes', 'count', 'fps', 'MB', 'score', 'percent']),
  collectionMethod: z.string(),
  reliability: z.enum(['high', 'medium', 'low', 'estimated']),
  limitation: z.string().optional(),
});

export const networkSummarySchema = z.object({
  totalRequests: z.number().int().min(0),
  failedRequests: z.number().int().min(0),
  totalTransferBytes: z.number().min(0),
  jsTransferBytes: z.number().min(0),
  totalDurationMs: z.number().min(0),
  requestsByType: z.record(z.number().int().min(0)),
  ignoredRequests: z.number().int().min(0).optional(),
});

export const scenarioIterationResultSchema = z.object({
  scenario: scenarioNameSchema,
  environment: z.enum(['baseline', 'optimized']),
  iteration: z.number().int().min(0),
  runMode: z.enum(['cold', 'warm']),
  timestamp: z.string(),
  success: z.boolean(),
  error: z.string().optional(),
  metrics: z.array(metricValueSchema),
  network: networkSummarySchema.optional(),
  notes: z.array(z.string()).optional(),
  serverStateCaveats: z.array(z.string()).optional(),
  authUsers: z.object({ baseline: z.string().optional(), optimized: z.string().optional() }).optional(),
});

export const runMetadataSchema = z.object({
  runId: z.string(),
  startedAt: z.string(),
  finishedAt: z.string(),
  browserVersion: z.string(),
  os: z.string(),
  nodeVersion: z.string(),
  viewport: z.object({ width: z.number(), height: z.number() }),
  networkThrottling: z.enum(['unthrottled', 'fast-3g', 'custom']),
  customThrottling: z.object({ downloadKbps: z.number(), uploadKbps: z.number(), latencyMs: z.number() }).optional(),
  runMode: z.enum(['cold', 'warm']),
  warmupIterations: z.number().int().min(0),
  measuredIterations: z.number().int().min(1),
  alternating: z.boolean(),
  workerCacheGapMs: z.number().int().min(0).optional(),
  cpuThrottlingRate: z.number().min(1).optional(),
  profile: z.string().optional(),
  baseline: z.object({ url: z.string(), label: z.string(), commit: z.string().optional() }),
  optimized: z.object({ url: z.string(), label: z.string(), commit: z.string().optional() }),
  scenarios: z.array(scenarioNameSchema),
  configPath: z.string().optional(),
  notes: z.array(z.string()).optional(),
  serverStateCaveats: z.array(z.string()).optional(),
  authUsers: z.object({ baseline: z.string().optional(), optimized: z.string().optional() }).optional(),
  observedWorkerBase: z.object({ baseline: z.string().optional(), optimized: z.string().optional() }).optional(),
  buildFingerprint: z.object({ baseline: z.object({ start: z.object({ js: z.array(z.string()), css: z.array(z.string()) }).optional(), end: z.object({ js: z.array(z.string()), css: z.array(z.string()) }).optional() }).optional(), optimized: z.object({ start: z.object({ js: z.array(z.string()), css: z.array(z.string()) }).optional(), end: z.object({ js: z.array(z.string()), css: z.array(z.string()) }).optional() }).optional() }).optional(),
  valid: z.boolean().optional(),
  capabilities: z.object({ baseline: z.object({ historyTotal: z.boolean().optional(), channelRowAttr: z.boolean().optional() }).optional(), optimized: z.object({ historyTotal: z.boolean().optional(), channelRowAttr: z.boolean().optional() }).optional() }).optional(),
  resolvedSelectors: z.object({ baseline: z.object({ conversationItem: z.string().optional() }).optional(), optimized: z.object({ conversationItem: z.string().optional() }).optional() }).optional(),
  dataFingerprint: z.object({ baseline: z.record(z.string().nullable()).optional(), optimized: z.record(z.string().nullable()).optional() }).optional(),
});

export const environmentRunResultSchema = z.object({
  environment: z.enum(['baseline', 'optimized']),
  url: z.string(),
  label: z.string(),
  commit: z.string().optional(),
  iterations: z.array(scenarioIterationResultSchema),
});

export const comparisonResultSchema = z.object({
  runId: z.string(),
  generatedAt: z.string(),
  scenarios: z.array(z.any()), // kept loose at schema boundary; typed in TS
  insights: z.array(z.any()),
  overallAssessment: z.enum(['meaningful-improvement', 'mixed-results', 'no-measurable-improvement', 'performance-regression', 'insufficient-evidence']),
  executiveSummary: z.object({
    headline: z.string(),
    mainFindings: z.array(z.string()),
    improvements: z.array(z.string()),
    regressions: z.array(z.string()),
    remainingProblems: z.array(z.string()),
    recommendedNextSteps: z.array(z.string()),
    overallImpact: z.string(),
  }),
});
