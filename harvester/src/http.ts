// HTTP client with the politeness rules from the spec (U5): at most 2 requests in flight,
// retries of 429/5xx with exponential backoff that honours Retry-After, and a descriptive User-Agent.

export interface FetchResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}
export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<FetchResponse>;

export class HttpError extends Error {
  readonly url: string;
  readonly status: number;
  readonly body: string;
  constructor(url: string, status: number, body: string) {
    super(`HTTP ${status} for ${url}`);
    this.url = url;
    this.status = status;
    this.body = body;
  }
}

export interface ClientOptions {
  fetch?: FetchLike;
  userAgent: string;
  maxInFlight?: number;
  /** Retries after the first attempt. */
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export interface Client {
  getText(url: string, accept?: string): Promise<string>;
  getJson<T>(url: string): Promise<T>;
  readonly requestCount: number;
}

const retryable = (status: number) => status === 429 || status >= 500;

export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export function createClient(opts: ClientOptions): Client {
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
  const maxInFlight = opts.maxInFlight ?? 2;
  const retries = opts.retries ?? 5;
  const baseDelayMs = opts.baseDelayMs ?? 1000;
  const maxDelayMs = opts.maxDelayMs ?? 5 * 60_000;
  const sleep = opts.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = opts.log ?? (() => {});

  let inFlight = 0;
  let requestCount = 0;
  const waiting: (() => void)[] = [];
  const acquire = async () => {
    if (inFlight >= maxInFlight) await new Promise<void>((r) => waiting.push(r));
    inFlight++;
  };
  const release = () => {
    inFlight--;
    waiting.shift()?.();
  };

  async function getText(url: string, accept = '*/*'): Promise<string> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      let wait: number | undefined;
      await acquire();
      try {
        requestCount++;
        const res = await doFetch(url, { headers: { 'User-Agent': opts.userAgent, Accept: accept } });
        const body = await res.text();
        if (res.status >= 200 && res.status < 300) return body;
        lastError = new HttpError(url, res.status, body);
        if (!retryable(res.status)) throw lastError;
        wait = retryAfterMs(res.headers.get('retry-after'));
      } catch (err) {
        if (err instanceof HttpError && !retryable(err.status)) throw err;
        lastError = err;
      } finally {
        release();
      }
      if (attempt < retries) {
        const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        const delay = Math.min(maxDelayMs, Math.max(backoff, wait ?? 0));
        log(`retry ${attempt + 1}/${retries} in ${delay} ms: ${String(lastError instanceof Error ? lastError.message : lastError)}`);
        await sleep(delay);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  return {
    getText,
    async getJson<T>(url: string): Promise<T> {
      return JSON.parse(await getText(url, 'application/fhir+json')) as T;
    },
    get requestCount() {
      return requestCount;
    },
  };
}
