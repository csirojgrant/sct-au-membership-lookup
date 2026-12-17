// A stand-in for the feed and the FHIR endpoint, answering from harvester/fixtures.
// Used by unit tests, by `pnpm dev` and by the Playwright tests, so none of them make live calls.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.ts';
import type { FetchLike, FetchResponse } from './http.ts';

export interface FixtureExpansion {
  /** HTTP status to answer with; anything but 200 returns `body` as is. */
  status?: number;
  body?: unknown;
  contains?: { system: string; code: string; display?: string; inactive?: boolean }[];
}
export interface EndpointFixture {
  sctVersion: string;
  /** Keyed by implicit or canonical ValueSet URL, with `|version` appended when one is requested. */
  expansions: Record<string, FixtureExpansion>;
  valueSetBundle: unknown;
}

export const FIXTURE_CONFIG: Config = {
  txBaseUrl: 'https://tx.fixture.test/fhir',
  feedUrl: 'https://feed.fixture.test/syndication.xml',
  refsetEcl: '< 446609009',
  vsUrlPrefix: 'https://healthterminologies.gov.au/fhir/ValueSet/',
  sctAuModule: '32506021000036107',
  contactEmail: '',
  repoUrl: '',
  pageSize: 50,
  maxSiteBytes: 800 * 1024 * 1024,
};

const fixturePath = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
export const loadFixtureFeed = (name = 'feed.xml') => readFileSync(fixturePath(name), 'utf8');
export const loadEndpointFixture = () => JSON.parse(readFileSync(fixturePath('endpoint.json'), 'utf8')) as EndpointFixture;

const respond = (status: number, body: string, headers: Record<string, string> = {}): FetchResponse => ({
  status,
  headers: { get: (n) => headers[n.toLowerCase()] ?? null },
  text: async () => body,
});

const notFound = (what: string) =>
  respond(404, JSON.stringify({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found', diagnostics: `${what} not found in fixtures` }] }));

export interface FixtureFetch extends FetchLike {
  /** URLs requested so far. */
  calls: string[];
}

export function createFixtureFetch(
  opts: { feedXml?: string; endpoint?: EndpointFixture; cfg?: Config } = {},
): FixtureFetch {
  const cfg = opts.cfg ?? FIXTURE_CONFIG;
  const feedXml = opts.feedXml ?? loadFixtureFeed();
  const endpoint = opts.endpoint ?? loadEndpointFixture();
  const calls: string[] = [];

  const fetchLike = (async (rawUrl: string) => {
    calls.push(rawUrl);
    if (rawUrl === cfg.feedUrl) return respond(200, feedXml);
    const url = new URL(rawUrl);
    if (!rawUrl.startsWith(`${cfg.txBaseUrl}/`)) return notFound(rawUrl);

    if (url.pathname.endsWith('/ValueSet')) return respond(200, JSON.stringify(endpoint.valueSetBundle));

    if (url.pathname.endsWith('/ValueSet/$expand')) {
      const vsUrl = url.searchParams.get('url') ?? '';
      const version = url.searchParams.get('valueSetVersion');
      const exp = endpoint.expansions[version ? `${vsUrl}|${version}` : vsUrl];
      if (!exp) return notFound(`ValueSet ${vsUrl}`);
      if (exp.status && exp.status !== 200) return respond(exp.status, JSON.stringify(exp.body ?? {}));
      const all = exp.contains ?? [];
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const count = Number(url.searchParams.get('count') ?? all.length);
      return respond(
        200,
        JSON.stringify({
          resourceType: 'ValueSet',
          expansion: {
            total: all.length,
            offset,
            parameter: [{ name: 'version', valueUri: `http://snomed.info/sct|${endpoint.sctVersion}` }],
            contains: all.slice(offset, offset + count),
          },
        }),
      );
    }
    return notFound(rawUrl);
  }) as FixtureFetch;
  fetchLike.calls = calls;
  return fetchLike;
}
