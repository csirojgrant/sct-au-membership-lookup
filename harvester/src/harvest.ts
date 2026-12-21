// Harvests every in-scope refset and ValueSet from the FHIR terminology endpoint (U3, U4, U5).
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from './config.ts';
import { HttpError, type Client } from './http.ts';
import type { Failure, HarvestManifest, Member, SetRecord } from './model.ts';

export const SCT = 'http://snomed.info/sct';

interface Contains {
  system?: string;
  code?: string;
  display?: string;
  inactive?: boolean;
  contains?: Contains[];
}
interface ExpandResponse {
  expansion?: {
    total?: number;
    parameter?: { name: string; valueUri?: string }[];
    contains?: Contains[];
  };
}
interface ValueSetSummary {
  url?: string;
  version?: string;
  title?: string;
  name?: string;
  status?: string;
}
interface Bundle {
  entry?: { resource?: ValueSetSummary }[];
  link?: { relation: string; url: string }[];
}

type HarvestConfig = Pick<Config, 'txBaseUrl' | 'refsetEcl' | 'vsUrlPrefix' | 'sctAuModule' | 'pageSize'>;

export function expandUrl(base: string, vsUrl: string, params: Record<string, string | number | boolean>): string {
  const qs = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return `${base}/ValueSet/$expand?url=${encodeURIComponent(vsUrl)}${qs.length ? `&${qs.join('&')}` : ''}`;
}

export const refsetListUrl = (cfg: HarvestConfig) =>
  `${SCT}/${cfg.sctAuModule}?fhir_vs=ecl/${encodeURIComponent(cfg.refsetEcl)}`;
export const refsetUrl = (cfg: HarvestConfig, id: string) => `${SCT}/${cfg.sctAuModule}?fhir_vs=refset/${id}`;

function flatten(contains: Contains[] | undefined, out: Contains[]): void {
  for (const c of contains ?? []) {
    if (c.code) out.push(c);
    if (c.contains) flatten(c.contains, out);
  }
}

export interface Expansion {
  members: Contains[];
  total: number;
  sctVersion?: string;
}

/** Pages through an $expand until `total` is reached and checks the codes received match it (U3). */
export async function expandAll(
  client: Client,
  cfg: HarvestConfig,
  vsUrl: string,
  extra: Record<string, string | number | boolean> = {},
): Promise<Expansion> {
  const members: Contains[] = [];
  let total: number | undefined;
  let sctVersion: string | undefined;
  for (let offset = 0; ; offset += cfg.pageSize) {
    const res = await client.getJson<ExpandResponse>(
      expandUrl(cfg.txBaseUrl, vsUrl, { ...extra, count: cfg.pageSize, offset }),
    );
    const exp = res.expansion;
    if (!exp) throw new Error(`No expansion in response for ${vsUrl}`);
    const page: Contains[] = [];
    flatten(exp.contains, page);
    members.push(...page);
    total ??= exp.total;
    sctVersion ??= exp.parameter?.find((p) => p.name === 'version' && p.valueUri?.startsWith(`${SCT}|`))?.valueUri?.slice(SCT.length + 1);
    if (total === undefined) {
      // No total reported: a short page is the only signal that the expansion is complete.
      if (page.length < cfg.pageSize) {
        total = members.length;
        break;
      }
    } else if (members.length >= total || page.length === 0) {
      break;
    }
  }
  const unique = new Set(members.map((m) => `${m.system}|${m.code}`)).size;
  if (members.length !== total || unique !== total) {
    throw new Error(
      `Expansion of ${vsUrl} is inconsistent: total ${total}, received ${members.length} codes (${unique} unique)`,
    );
  }
  return { members, total, sctVersion };
}

/** Numeric, segment-wise version comparison ("1.10.0" > "1.9.2"). */
export function compareVersions(a = '', b = ''): number {
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0';
    const y = pb[i] ?? '0';
    const nx = Number(x);
    const ny = Number(y);
    const d = Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : x.localeCompare(y);
    if (d !== 0) return d;
  }
  return 0;
}

/** Every ValueSet under the URL prefix, reduced to the latest version of each canonical URL. */
export async function listValueSets(client: Client, cfg: HarvestConfig): Promise<(ValueSetSummary & { url: string })[]> {
  const latest = new Map<string, ValueSetSummary & { url: string }>();
  let next: string | undefined =
    `${cfg.txBaseUrl}/ValueSet?url:below=${encodeURIComponent(cfg.vsUrlPrefix)}&_elements=url,version,title,name,status&_count=200`;
  while (next) {
    const bundle: Bundle = await client.getJson<Bundle>(next);
    for (const e of bundle.entry ?? []) {
      const r = e.resource;
      if (!r?.url || !r.url.startsWith(cfg.vsUrlPrefix)) continue;
      const seen = latest.get(r.url);
      if (!seen || compareVersions(r.version, seen.version) > 0) latest.set(r.url, { ...r, url: r.url });
    }
    next = bundle.link?.find((l) => l.relation === 'next')?.url;
  }
  return [...latest.values()].sort((a, b) => a.url.localeCompare(b.url));
}

async function pool<T>(items: T[], size: number, worker: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  let failed: unknown;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length && failed === undefined) {
        const item = items[i++]!;
        try {
          await worker(item);
        } catch (err) {
          failed ??= err;
        }
      }
    }),
  );
  if (failed !== undefined) throw failed;
}

const toMembers = (contains: Contains[]): Member[] =>
  contains.map((c) => {
    const member: Member = [c.code!, c.display ?? '', c.inactive ? 1 : 0];
    if (c.system !== SCT) member.push(c.system ?? '');
    return member;
  });

const sctCount = (members: Member[]): number => members.filter((m) => m[3] === undefined).length;

function describe(err: unknown): string {
  if (err instanceof HttpError) {
    try {
      const outcome = JSON.parse(err.body) as { issue?: { diagnostics?: string; details?: { text?: string } }[] };
      const issue = outcome.issue?.[0];
      const detail = (issue?.details?.text ?? issue?.diagnostics ?? '').replace(/^\[[0-9a-f-]{36}\]:\s*/, '');
      if (detail) return `HTTP ${err.status}: ${detail}`;
    } catch {
      /* body was not an OperationOutcome */
    }
    return `HTTP ${err.status}`;
  }
  return err instanceof Error ? err.message : String(err);
}

export interface HarvestOptions {
  client: Client;
  cfg: HarvestConfig;
  workDir: string;
  /** List the sets and their sizes without downloading members or writing files. */
  dryRun?: boolean;
  log?: (msg: string) => void;
  now?: () => Date;
}

/**
 * Harvests all sets into `workDir` (harvest.json + members/<k>.json).
 *
 * Failure rule, decided in the spike (S2): a ValueSet the endpoint refuses to expand at all
 * (a 4xx other than 429 on its first page) is recorded in `failures` and listed on the About page.
 * Anything else that still fails after retries - any refset, a 5xx, a network error, a total that
 * does not match - fails the whole run (U5).
 */
export async function harvest(opts: HarvestOptions): Promise<HarvestManifest> {
  const { client, cfg, workDir, dryRun = false } = opts;
  const log = opts.log ?? (() => {});
  const membersDir = join(workDir, 'members');
  if (!dryRun) {
    // Clear only what this step writes: the poll step's trigger.json lives in the same directory.
    await rm(membersDir, { recursive: true, force: true });
    await rm(join(workDir, 'harvest.json'), { force: true });
    await mkdir(membersDir, { recursive: true });
  }

  const refsetList = await expandAll(client, cfg, refsetListUrl(cfg));
  const valueSets = await listValueSets(client, cfg);
  log(`Found ${refsetList.total} refsets and ${valueSets.length} ValueSets`);

  type Job = { kind: 'refset'; id: string; title: string } | { kind: 'valueset'; vs: (typeof valueSets)[number] };
  const jobs: Job[] = [
    ...refsetList.members
      .map((m) => ({ kind: 'refset' as const, id: m.code!, title: m.display ?? m.code! }))
      .sort((a, b) => a.title.localeCompare(b.title)),
    ...valueSets.map((vs) => ({ kind: 'valueset' as const, vs })),
  ];

  const results = new Array<SetRecord | undefined>(jobs.length);
  const failures: Failure[] = [];
  let sctVersion = refsetList.sctVersion;

  await pool(
    jobs.map((job, k) => ({ job, k })),
    2,
    async ({ job, k }) => {
      const url = job.kind === 'refset' ? refsetUrl(cfg, job.id) : job.vs.url;
      const extra: Record<string, string | boolean> =
        job.kind === 'refset' ? { activeOnly: false } : job.vs.version ? { valueSetVersion: job.vs.version } : {};
      const title = job.kind === 'refset' ? job.title : (job.vs.title ?? job.vs.name ?? job.vs.url);
      let total: number;
      let members: Member[] = [];
      try {
        if (dryRun) {
          const res = await client.getJson<ExpandResponse>(expandUrl(cfg.txBaseUrl, url, { ...extra, count: 1 }));
          total = res.expansion?.total ?? 0;
        } else {
          const exp = await expandAll(client, cfg, url, extra);
          total = exp.total;
          members = toMembers(exp.members);
          sctVersion ??= exp.sctVersion;
        }
      } catch (err) {
        if (job.kind === 'valueset' && err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 429) {
          failures.push({ kind: 'valueset', ref: job.vs.url, version: job.vs.version, title, reason: describe(err) });
          log(`  cannot expand ${job.vs.url}: ${describe(err)}`);
          return;
        }
        throw new Error(`Failed to harvest ${job.kind} ${job.kind === 'refset' ? job.id : job.vs.url}: ${describe(err)}`, { cause: err });
      }
      results[k] =
        job.kind === 'refset'
          ? { k, kind: 'refset', id: job.id, title, total, sct: sctCount(members) }
          : { k, kind: 'valueset', url: job.vs.url, version: job.vs.version, title, status: job.vs.status, total, sct: sctCount(members) };
      if (!dryRun) await writeFile(join(membersDir, `${k}.json`), JSON.stringify(members));
      log(`  ${job.kind} ${job.kind === 'refset' ? job.id : job.vs.url}: ${total}`);
    },
  );

  // Re-key so that keys are dense even when some ValueSets could not be expanded.
  const sets: SetRecord[] = [];
  const renames: [number, number][] = [];
  for (const r of results) {
    if (!r) continue;
    renames.push([r.k, sets.length]);
    sets.push({ ...r, k: sets.length });
  }
  const manifest: HarvestManifest = {
    harvestedAt: (opts.now?.() ?? new Date()).toISOString(),
    endpoint: cfg.txBaseUrl,
    sctVersion,
    sets,
    failures: failures.sort((a, b) => a.ref.localeCompare(b.ref)),
    requests: client.requestCount,
  };
  if (!dryRun) {
    for (const [from, to] of renames) {
      if (from !== to) await rename(join(membersDir, `${from}.json`), join(membersDir, `${to}.json`));
    }
    await writeFile(join(workDir, 'harvest.json'), JSON.stringify(manifest, null, 1));
  }
  return manifest;
}
