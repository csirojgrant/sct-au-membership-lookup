import { describe, expect, it } from 'vitest';
import { createClient, HttpError, retryAfterMs, type FetchLike, type FetchResponse } from '../src/http.ts';

const res = (status: number, body = '{}', headers: Record<string, string> = {}): FetchResponse => ({
  status,
  headers: { get: (n) => headers[n.toLowerCase()] ?? null },
  text: async () => body,
});

function scripted(responses: (FetchResponse | Error)[]) {
  const sleeps: number[] = [];
  const seen: { url: string; headers?: Record<string, string> }[] = [];
  const fetch: FetchLike = async (url, init) => {
    seen.push({ url, headers: init?.headers });
    const next = responses.shift();
    if (!next) throw new Error('no more scripted responses');
    if (next instanceof Error) throw next;
    return next;
  };
  const client = createClient({ fetch, userAgent: 'test-agent (someone@example.org)', sleep: async (ms) => void sleeps.push(ms), baseDelayMs: 100 });
  return { client, sleeps, seen };
}

describe('http client (U5)', () => {
  it('sends the User-Agent', async () => {
    const { client, seen } = scripted([res(200, '{"ok":true}')]);
    expect(await client.getJson('https://x.test/a')).toEqual({ ok: true });
    expect(seen[0]!.headers!['User-Agent']).toBe('test-agent (someone@example.org)');
  });

  it('retries 429 and 5xx with exponential backoff', async () => {
    const { client, sleeps } = scripted([res(429), res(503), new Error('socket hang up'), res(200, '"done"')]);
    expect(await client.getJson('https://x.test/a')).toBe('done');
    expect(sleeps).toEqual([100, 200, 400]);
  });

  it('honours Retry-After when it is longer than the backoff', async () => {
    const { client, sleeps } = scripted([res(429, '', { 'retry-after': '7' }), res(200, '1')]);
    await client.getJson('https://x.test/a');
    expect(sleeps).toEqual([7000]);
    expect(retryAfterMs('Wed, 21 Oct 2026 07:28:10 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'))).toBe(10_000);
  });

  it('does not retry other 4xx responses', async () => {
    const { client, sleeps } = scripted([res(404, 'nope')]);
    await expect(client.getText('https://x.test/a')).rejects.toMatchObject({ status: 404, body: 'nope' });
    expect(sleeps).toEqual([]);
  });

  it('gives up after the configured retries', async () => {
    const { client, sleeps } = scripted(Array.from({ length: 6 }, () => res(500)));
    await expect(client.getText('https://x.test/a')).rejects.toBeInstanceOf(HttpError);
    expect(sleeps).toHaveLength(5);
  });

  it('keeps at most 2 requests in flight', async () => {
    let inFlight = 0;
    let peak = 0;
    const fetch: FetchLike = async () => {
      peak = Math.max(peak, ++inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return res(200, '1');
    };
    const client = createClient({ fetch, userAgent: 't' });
    await Promise.all(Array.from({ length: 10 }, (_, i) => client.getText(`https://x.test/${i}`)));
    expect(peak).toBe(2);
    expect(client.requestCount).toBe(10);
  });
});
