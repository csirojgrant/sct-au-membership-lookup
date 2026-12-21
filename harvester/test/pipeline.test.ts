// Harvest, index and whole-run tests against the bundled fixtures. No live calls.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shardOfSync } from '../src/buildIndex.ts';
import { createFixtureFetch, FIXTURE_CONFIG, loadEndpointFixture, loadFixtureFeed, type FixtureFetch } from '../src/fixtureEndpoint.ts';
import { compareVersions, expandAll, harvest, refsetUrl } from '../src/harvest.ts';
import { createClient, type FetchLike } from '../src/http.ts';
import type { IndexEntry, Member, Meta, SetRecord, Shard } from '../src/model.ts';
import { runPipeline } from '../src/pipeline.ts';
import { readMarker } from '../src/poll.ts';

const cfg = FIXTURE_CONFIG;
const VS = cfg.vsUrlPrefix;
const OXYCODONE = '933477721000036102';
const OTHER = 'http://example.org/other-codes';
const NEW_ENTRY = 'urn:uuid:00000000-0000-4000-8000-000020261130';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sctau-test-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const clientFor = (fetch: FetchLike) => createClient({ fetch, userAgent: 'test', sleep: async () => {}, retries: 2 });
const readJson = async <T>(...path: string[]) => JSON.parse(await readFile(join(dir, ...path), 'utf8')) as T;

function run(fetch: FetchLike, overrides: Partial<Parameters<typeof runPipeline>[0]> = {}) {
  const deployed: string[] = [];
  const promise = runPipeline({
    client: clientFor(fetch),
    cfg,
    markerPath: join(dir, '.harvest', 'last-entry-id'),
    workDir: join(dir, 'work'),
    siteDir: join(dir, 'site'),
    deploy: async (site) => void deployed.push(site),
    ...overrides,
  });
  return { promise, deployed };
}
const marker = () => readMarker(join(dir, '.harvest', 'last-entry-id'));

describe('harvest (U3, U5)', () => {
  it('pages through an expansion until total is reached', async () => {
    const fetch = createFixtureFetch();
    const exp = await expandAll(clientFor(fetch), cfg, refsetUrl(cfg, '1050951000168102'), { activeOnly: false });
    expect(exp.total).toBe(121);
    expect(exp.members).toHaveLength(121);
    const pages = fetch.calls.map((u) => new URL(u).searchParams.get('offset'));
    expect(pages).toEqual(['0', '50', '100']);
    expect(fetch.calls.every((u) => u.includes('activeOnly=false') && u.includes('count=50'))).toBe(true);
  });

  it('fails when the codes received do not match total', async () => {
    const inner = createFixtureFetch();
    const short: FetchLike = async (url, init) => {
      const r = await inner(url, init);
      if (!url.includes('offset=100')) return r;
      const body = JSON.parse(await r.text());
      body.expansion.contains.pop();
      return { ...r, text: async () => JSON.stringify(body) };
    };
    await expect(expandAll(clientFor(short), cfg, refsetUrl(cfg, '1050951000168102'))).rejects.toThrow(/inconsistent: total 121, received 120/);
  });

  it('harvests the latest version of each ValueSet and records the ones that cannot be expanded', async () => {
    const fetch = createFixtureFetch();
    const manifest = await harvest({ client: clientFor(fetch), cfg, workDir: join(dir, 'work') });
    expect(manifest.sets.filter((s) => s.kind === 'refset')).toHaveLength(3);
    const valuesets = manifest.sets.filter((s) => s.kind === 'valueset');
    expect(valuesets.map((s) => [s.url, s.version])).toEqual([
      [`${VS}adverse-reaction-type-1`, '1.0.2'],
      [`${VS}australian-medication-1`, '1.0.2'],
      [`${VS}australian-vaccine-1`, '1.0.2'],
      [`${VS}australian-vaccine-2`, '2.0.1'],
    ]);
    expect(manifest.failures).toHaveLength(1);
    expect(manifest.failures[0]).toMatchObject({ ref: `${VS}australian-dhs-modified-pbs-item-1`, version: '1.0.2' });
    expect(manifest.failures[0]!.reason).toMatch(/^HTTP 404: .*could not be resolved/);
    expect(manifest.sets.map((s) => s.k)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(manifest.sctVersion).toBe('http://snomed.info/sct/32506021000036107/version/20261130');
  });

  it('keeps codes from other code systems, each with its code system', async () => {
    const endpoint = loadEndpointFixture();
    const key = `${VS}australian-medication-1|1.0.2`;
    endpoint.expansions[key]!.contains!.push({ system: OTHER, code: '12345', display: 'A code from elsewhere' });
    const manifest = await harvest({ client: clientFor(createFixtureFetch({ endpoint })), cfg, workDir: join(dir, 'work') });
    const med = manifest.sets.find((s) => s.url === `${VS}australian-medication-1`)!;
    expect(med.total).toBe(med.sct + 1);
    const members = await readJson<Member[]>('work', 'members', `${med.k}.json`);
    expect(members).toHaveLength(med.total);
    expect(members).toContainEqual(['12345', 'A code from elsewhere', 0, OTHER]);
    // SNOMED CT is the default and is not written out.
    expect(members).toContainEqual([OXYCODONE, 'Oxycodone (WGR) 5 mg tablet', 0]);
  });

  it('dry run lists the sets without writing anything', async () => {
    const manifest = await harvest({ client: clientFor(createFixtureFetch()), cfg, workDir: join(dir, 'work'), dryRun: true });
    expect(manifest.sets).toHaveLength(7);
    expect(manifest.sets[0]!.total).toBeGreaterThan(0);
    await expect(readFile(join(dir, 'work', 'harvest.json'))).rejects.toThrow();
  });

  it('keeps the poll step\'s trigger.json in the work directory', async () => {
    const { mkdir, writeFile } = await import('node:fs/promises');
    await mkdir(join(dir, 'work'), { recursive: true });
    await writeFile(join(dir, 'work', 'trigger.json'), '{"entryId":"x","title":"y"}');
    await harvest({ client: clientFor(createFixtureFetch()), cfg, workDir: join(dir, 'work') });
    expect(await readJson('work', 'trigger.json')).toEqual({ entryId: 'x', title: 'y' });
  });

  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.2')).toBeGreaterThan(0);
    expect(compareVersions('2.0.0', '2.0')).toBe(0);
    expect(compareVersions(undefined, '1.0.0')).toBeLessThan(0);
  });
});

describe('index (AT-1, AT-1b)', () => {
  it('builds meta, sets and a shard holding the Oxycodone (WGR) memberships', async () => {
    const { promise } = run(createFixtureFetch());
    const result = await promise;
    expect(result.built).toBe(true);

    const meta = await readJson<Meta>('site', 'data', 'meta.json');
    expect(meta.trigger).toEqual({ entryId: NEW_ENTRY, title: 'SNOMED CT-AU 30 November 2026' });
    expect(meta.counts).toMatchObject({ refsets: 3, valuesets: 4 });
    expect(meta.failures).toHaveLength(1);

    const sets = await readJson<SetRecord[]>('site', 'data', 'sets.json');
    const shard = await readJson<Shard>('site', 'data', 'index', `${shardOfSync(OXYCODONE)}.json`);
    const entry = shard[OXYCODONE] as IndexEntry;
    expect(entry.y).toBeUndefined(); // SNOMED CT
    expect(entry.pt).toBe('Oxycodone (WGR) 5 mg tablet');
    expect(entry.a).toBe(1);
    const containing = entry.s.map((k) => sets[k]!);
    expect(containing.map((s) => s.id ?? s.url)).toEqual(
      expect.arrayContaining(['1050951000168102', '929360031000036100', `${VS}australian-medication-1`]),
    );
    expect(sets.find((s) => s.id === '1050951000168102')!.title).toBe('Schedule 8 medications reference set');

    // Each set's member list ships too, for the Subset lookup page.
    const schedule8 = sets.find((s) => s.id === '1050951000168102')!;
    const members = await readJson<Member[]>('site', 'data', 'sets', `${schedule8.k}.json`);
    expect(members).toHaveLength(schedule8.total);
    expect(members).toContainEqual([OXYCODONE, 'Oxycodone (WGR) 5 mg tablet', 0]);
  });

  it('indexes codes from every code system, and keeps apart the same code in two systems', async () => {
    const AIR = 'https://www.humanservices.gov.au/organisations/health-professionals/enablers/air-vaccine-code-formats';
    const endpoint = loadEndpointFixture();
    // The same code as Oxycodone (WGR), in another code system.
    endpoint.expansions[`${VS}adverse-reaction-type-1|1.0.2`]!.contains!.push({ system: OTHER, code: OXYCODONE, display: 'Same code, other system' });
    await run(createFixtureFetch({ endpoint })).promise;

    const meta = await readJson<Meta>('site', 'data', 'meta.json');
    expect(meta.systems).toEqual(['http://snomed.info/sct', OTHER, AIR]);

    const sets = await readJson<SetRecord[]>('site', 'data', 'sets.json');
    const urls = (e: IndexEntry) => e.s.map((k) => sets[k]!.url ?? sets[k]!.id);

    // A vaccine code from the Australian Immunisation Register.
    const air = (await readJson<Shard>('site', 'data', 'index', `${shardOfSync('ABRSV')}.json`))['ABRSV'] as IndexEntry;
    expect(air).toMatchObject({ pt: 'ABRYSVO', a: 1, y: AIR });
    expect(urls(air)).toEqual([`${VS}australian-vaccine-1`, `${VS}australian-vaccine-2`]);

    const both = (await readJson<Shard>('site', 'data', 'index', `${shardOfSync(OXYCODONE)}.json`))[OXYCODONE] as IndexEntry[];
    expect(both).toHaveLength(2);
    expect(both[0]!.y).toBeUndefined();
    expect(both[0]!.pt).toBe('Oxycodone (WGR) 5 mg tablet');
    expect(both[1]).toMatchObject({ pt: 'Same code, other system', y: OTHER });
    expect(urls(both[1]!)).toEqual([`${VS}adverse-reaction-type-1`]);
    expect(urls(both[0]!)).not.toContain(`${VS}adverse-reaction-type-1`);
  });

  it('flags inactive concepts', async () => {
    await run(createFixtureFetch()).promise;
    const inactive = loadEndpointFixture().expansions[refsetUrl(cfg, '933600531000036100')]!.contains!.find((c) => c.inactive)!;
    const shard = await readJson<Shard>('site', 'data', 'index', `${shardOfSync(inactive.code)}.json`);
    expect((shard[inactive.code] as IndexEntry).a).toBe(0);
  });
});

describe('update run', () => {
  it('AT-4: a new SNAPSHOT entry builds, deploys and updates the marker; the same feed again does nothing', async () => {
    const first = run(createFixtureFetch());
    expect((await first.promise).built).toBe(true);
    expect(first.deployed).toHaveLength(1);
    expect(await marker()).toBe(NEW_ENTRY);

    const fetch: FixtureFetch = createFixtureFetch();
    const second = run(fetch);
    const result = await second.promise;
    expect(result.built).toBe(false);
    expect(result.poll.reason).toMatch(/Already built/);
    expect(second.deployed).toHaveLength(0);
    expect(fetch.calls).toEqual([cfg.feedUrl]); // only the feed was read
  });

  it('U1: a later release in the feed triggers a new build', async () => {
    await run(createFixtureFetch()).promise;
    const feedXml = loadFixtureFeed().replace(
      '</feed>',
      `<entry><title>SNOMED CT-AU 31 December 2026 (RF2 SNAPSHOT)</title><category term="SCT_RF2_SNAPSHOT"/>
       <id>urn:uuid:dec</id><updated>2026-12-30T12:00:00Z</updated>
       <ncts:contentItemVersion>http://snomed.info/sct/32506021000036107/version/20261231</ncts:contentItemVersion></entry></feed>`,
    );
    const next = run(createFixtureFetch({ feedXml }));
    expect((await next.promise).built).toBe(true);
    expect(await marker()).toBe('urn:uuid:dec');
  });

  it('U2: force rebuilds an entry that was already built', async () => {
    await run(createFixtureFetch()).promise;
    const forced = run(createFixtureFetch(), { force: true });
    expect((await forced.promise).built).toBe(true);
    expect(forced.deployed).toHaveLength(1);
  });

  it('AT-5: a set that still fails after retries fails the run: no deploy, marker unchanged, next poll retries', async () => {
    const inner = createFixtureFetch();
    let attempts = 0;
    const failing: FetchLike = async (url, init) => {
      if (url.includes(encodeURIComponent('refset/929360031000036100'))) {
        attempts++;
        return { status: 503, headers: { get: () => null }, text: async () => 'unavailable' };
      }
      return inner(url, init);
    };
    const failed = run(failing);
    await expect(failed.promise).rejects.toThrow(/Failed to harvest refset 929360031000036100: HTTP 503/);
    expect(attempts).toBe(3); // first attempt + 2 retries
    expect(failed.deployed).toHaveLength(0);
    expect(await marker()).toBe('');

    const retry = run(createFixtureFetch());
    expect((await retry.promise).built).toBe(true);
    expect(await marker()).toBe(NEW_ENTRY);
  });

  it('AT-6: a built site over the size limit fails before deploy', async () => {
    const tooBig = run(createFixtureFetch(), { cfg: { ...cfg, maxSiteBytes: 10_000 } });
    await expect(tooBig.promise).rejects.toThrow(/over the .* limit\. Not deploying/);
    expect(tooBig.deployed).toHaveLength(0);
    expect(await marker()).toBe('');
  });
});
