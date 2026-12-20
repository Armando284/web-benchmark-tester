import type { CDPSession } from 'playwright';
import type { NetworkSummary } from '../types/index.js';

interface ReqInfo {
  url: string;
  method: string;
  resourceType?: string;
  startTime?: number;
  endTime?: number;
  encodedDataLength?: number;
  failed?: boolean;
  status?: number;
  serverTiming?: string;
  serverTimingFromResponse?: string;
  serverTimingFromExtraInfo?: string;
  mimeType?: string;
  wallTimeMs: number;
  ignored?: boolean;
}

export interface RequestRecord {
  url: string;
  method: string;
  resourceType?: string;
  status?: number;
  durationMs?: number;
  transferBytes?: number;
  failed?: boolean;
  serverTiming?: string;
  timestampMs: number;
}

export class NetworkCollector {
  private requests = new Map<string, ReqInfo>();
  private started = false;
  private lastActivityTs = 0;
  private ignorePatterns: RegExp[] = [];

  setIgnoreUrlPatterns(patterns: string[]): void {
    this.ignorePatterns = patterns.map((p) => new RegExp(p));
  }

  private shouldIgnore(url: string): boolean {
    return this.ignorePatterns.some((re) => re.test(url));
  }

  private markActivity(url: string): void {
    if (!this.shouldIgnore(url)) this.lastActivityTs = Date.now();
  }

  async attach(cdp: CDPSession): Promise<void> {
    if (this.started) return;
    this.started = true;
    await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', (e: any) => {
      const url = e.request?.url ?? '';
      this.requests.set(e.requestId, {
        url,
        method: e.request?.method ?? 'GET',
        resourceType: e.type,
        startTime: e.timestamp,
        wallTimeMs: Date.now(),
        ignored: this.shouldIgnore(url),
      });
      this.markActivity(url);
    });
    cdp.on('Network.responseReceived', (e: any) => {
      const r = this.requests.get(e.requestId);
      if (r) {
        r.resourceType = r.resourceType ?? e.type;
        r.status = e.response?.status;
        r.mimeType = e.response?.mimeType;
        const headers = e.response?.headers ?? {};
        // CDP lowercases header names in some cases; normalize lookup
        const st = headers['server-timing'] ?? headers['Server-Timing'] ?? headers['serverTiming'];
        if (typeof st === 'string') r.serverTimingFromResponse = st;
        const chosen = r.serverTimingFromExtraInfo ?? r.serverTimingFromResponse;
        if (chosen !== undefined) r.serverTiming = chosen;
      }
      this.markActivity(e.response?.url ?? this.requests.get(e.requestId)?.url ?? '');
    });
    cdp.on('Network.responseReceivedExtraInfo', (e: any) => {
      const r = this.requests.get(e.requestId);
      const headers = e.headers ?? {};
      const st = headers['server-timing'] ?? headers['Server-Timing'] ?? headers['serverTiming'];
      if (r && typeof st === 'string') {
        // ExtraInfo carries actual network headers; prefer it (do not concatenate duplicates).
        r.serverTimingFromExtraInfo = st;
        r.serverTiming = st;
      }
    });
    cdp.on('Network.loadingFinished', (e: any) => {
      const r = this.requests.get(e.requestId);
      if (r) {
        r.endTime = e.timestamp;
        r.encodedDataLength = e.encodedDataLength;
      }
      this.markActivity(this.requests.get(e.requestId)?.url ?? '');
    });
    cdp.on('Network.loadingFailed', (e: any) => {
      const r = this.requests.get(e.requestId);
      if (r) {
        r.failed = true;
        r.endTime = e.timestamp;
      } else {
        this.requests.set(e.requestId, { url: '', method: 'GET', failed: true, endTime: e.timestamp, wallTimeMs: Date.now() });
      }
      this.markActivity(this.requests.get(e.requestId)?.url ?? '');
    });
  }

  reset(): void {
    this.requests.clear();
  }

  snapshot(): NetworkSummary {
    const requests = [...this.requests.values()].filter(r => !r.ignored);
    const byType: Record<string, number> = {};
    let totalTransferBytes = 0;
    let jsTransferBytes = 0;
    let failedRequests = 0;
    let totalDurationMs = 0;
    for (const r of requests) {
      const type = (r.resourceType || 'Other').toString();
      byType[type] = (byType[type] ?? 0) + 1;
      if (r.failed) failedRequests++;
      const size = typeof r.encodedDataLength === 'number' ? Math.max(0, r.encodedDataLength) : 0;
      totalTransferBytes += size;
      if (type === 'Script') jsTransferBytes += size;
      if (r.startTime !== undefined && r.endTime !== undefined) {
        totalDurationMs += Math.max(0, (r.endTime - r.startTime) * 1000);
      }
    }
    return {
      totalRequests: requests.length,
      failedRequests,
      totalTransferBytes,
      jsTransferBytes,
      totalDurationMs: Math.round(totalDurationMs * 100) / 100,
      requestsByType: byType,
    };
  }

  records(): RequestRecord[] {
    return [...this.requests.values()].map((r) => this.toRecord(r));
  }

  recordsSince(sinceWallMs: number): RequestRecord[] {
    return [...this.requests.values()].filter((r) => r.wallTimeMs >= sinceWallMs && !r.ignored).map((r) => this.toRecord(r));
  }

  ignoredCountSince(sinceWallMs: number): number {
    return [...this.requests.values()].filter((r) => r.wallTimeMs >= sinceWallMs && r.ignored).length;
  }

  private toRecord(r: ReqInfo): RequestRecord {
    return {
      url: r.url,
      method: r.method,
      timestampMs: r.wallTimeMs,
      ...(r.resourceType ? { resourceType: r.resourceType } : {}),
      ...(r.status !== undefined ? { status: r.status } : {}),
      ...(r.startTime !== undefined && r.endTime !== undefined ? { durationMs: Math.max(0, (r.endTime - r.startTime) * 1000) } : {}),
      ...(typeof r.encodedDataLength === 'number' ? { transferBytes: Math.max(0, r.encodedDataLength) } : {}),
      ...(r.failed ? { failed: true } : {}),
      ...(r.serverTiming ? { serverTiming: r.serverTiming } : {}),
    };
  }

  lastActivityAt(): number {
    return this.lastActivityTs;
  }
}

export function diffNetworkSummary(after: NetworkSummary, before: NetworkSummary): NetworkSummary {
  const byType: Record<string, number> = { ...after.requestsByType };
  for (const [k, v] of Object.entries(before.requestsByType)) {
    byType[k] = (byType[k] ?? 0) - v;
    if (byType[k] === 0) delete byType[k];
  }
  return {
    totalRequests: Math.max(0, after.totalRequests - before.totalRequests),
    failedRequests: Math.max(0, after.failedRequests - before.failedRequests),
    totalTransferBytes: Math.max(0, after.totalTransferBytes - before.totalTransferBytes),
    jsTransferBytes: Math.max(0, after.jsTransferBytes - before.jsTransferBytes),
    totalDurationMs: Math.max(0, Math.round((after.totalDurationMs - before.totalDurationMs) * 100) / 100),
    requestsByType: byType,
  };
}


export interface EndpointMetrics {
  count: number;
  failed: number;
  transferBytes: number;
  durationMs: number;
  serverTimingDurationsMs: number[];
}

export function filterRecordsByUrl(records: RequestRecord[], pattern: string | RegExp): RequestRecord[] {
  const re = typeof pattern === 'string' ? new RegExp(pattern) : pattern;
  return records.filter((r) => re.test(r.url));
}

export function summarizeEndpoint(records: RequestRecord[]): EndpointMetrics {
  let count = 0, failed = 0, transferBytes = 0, durationMs = 0;
  const serverTimingDurationsMs: number[] = [];
  for (const r of records) {
    count++;
    if (r.failed || (r.status !== undefined && r.status >= 400)) failed++;
    transferBytes += r.transferBytes ?? 0;
    durationMs += r.durationMs ?? 0;
    if (r.serverTiming) serverTimingDurationsMs.push(...parseServerTimingDurations(r.serverTiming));
  }
  return { count, failed, transferBytes, durationMs, serverTimingDurationsMs };
}

export interface ServerTimingEntry { name: string; dur: number | null; }

export function parseServerTimingEntries(header: string): ServerTimingEntry[] {
  // Parses entries like: p-abc;dur=12.3, db;desc="x";dur=4
  const out: ServerTimingEntry[] = [];
  for (const raw of header.split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const nameMatch = part.match(/^([^;=\s]+)/);
    const name = nameMatch?.[1] ?? '';
    const durMatch = part.match(/(?:^|;)\s*dur\s*=\s*([0-9]+(?:\.[0-9]+)?)/i);
    const dur = durMatch?.[1] != null ? Number(durMatch[1]) : null;
    out.push({ name, dur: Number.isFinite(dur as number) ? (dur as number) : null });
  }
  return out;
}

export function parseServerTimingDurations(header: string): number[] {
  return parseServerTimingEntries(header)
    .map((e) => e.dur)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

export interface ServerTimingSummary {
  entryNames: string[];
  platformCallCount: number;
  perMessageReplyCalls: number;
  counterKvCalls: number;
  otherKvCalls: number;
  commentListCalls: number;
  otherCalls: number;
  platformDurMs: number;
}

export function summarizeServerTimingEntries(headers: string[]): ServerTimingSummary {
  const names: string[] = [];
  let platformCallCount = 0;
  let perMessageReplyCalls = 0;
  let counterKvCalls = 0;
  let otherKvCalls = 0;
  let commentListCalls = 0;
  let otherCalls = 0;
  let platformDurMs = 0;
  for (const h of headers) {
    for (const e of parseServerTimingEntries(h)) {
      if (!e.name) continue;
      names.push(e.name);
      if (!e.name.startsWith('p-')) continue;
      platformCallCount++;
      if (e.dur !== null) platformDurMs += e.dur;
      if (/^p-comments-id-replies(-\d+)?$/.test(e.name)) { perMessageReplyCalls++; continue; }
      if (/^p-store-kv-klack-3Areplies-3A/.test(e.name)) { counterKvCalls++; continue; }
      if (/^p-comments(-\d+)?$/.test(e.name)) { commentListCalls++; continue; }
      if (/^p-store-kv(-|$)/.test(e.name)) { otherKvCalls++; continue; }
      otherCalls++;
    }
  }
  return { entryNames: names, platformCallCount, perMessageReplyCalls, counterKvCalls, otherKvCalls, commentListCalls, otherCalls, platformDurMs };
}

export function sum(nums: number[]): number { return nums.reduce((a,b)=>a+b,0); }
