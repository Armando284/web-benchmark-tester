import { describe, it, expect } from 'vitest';
import { NetworkCollector } from '../src/collectors/network.js';

function makeCdp() {
  const handlers: Record<string, Function[]> = {};
  return {
    handlers,
    on(event: string, cb: Function) { (handlers[event] ??= []).push(cb); },
    emit(event: string, payload: any) { for (const cb of handlers[event] ?? []) cb(payload); },
    async send() { return {}; },
  };
}

describe('NetworkCollector ignore patterns', () => {
  it('ignores Klack noise endpoints by default patterns', async () => {
    const cdp = makeCdp();
    const net = new NetworkCollector();
    net.setIgnoreUrlPatterns(['/api/presence', '/api/events/', '/api/activity/unread']);
    await net.attach(cdp as any);

    const noise = [
      'https://x.test/api/presence/heartbeat',
      'https://x.test/api/presence',
      'https://x.test/api/events/ticket',
      'https://x.test/api/events/sse',
      'https://x.test/api/activity/unread',
    ];
    noise.forEach((url, i) => {
      cdp.emit('Network.requestWillBeSent', { requestId: String(i), request: { url, method: 'GET' }, type: 'XHR', timestamp: i });
      cdp.emit('Network.loadingFinished', { requestId: String(i), timestamp: i + 0.1, encodedDataLength: 10 });
    });
    // real request
    cdp.emit('Network.requestWillBeSent', { requestId: 'm1', request: { url: 'https://x.test/api/channels/1/messages', method: 'GET' }, type: 'XHR', timestamp: 10 });
    cdp.emit('Network.loadingFinished', { requestId: 'm1', timestamp: 10.2, encodedDataLength: 100 });

    const snap = net.snapshot();
    expect(snap.totalRequests).toBe(1);
    expect(net.ignoredCountSince(0)).toBe(5);
    expect(net.recordsSince(0).length).toBe(1);
  });
});
