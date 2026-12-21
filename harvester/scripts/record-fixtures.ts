// Records harvester/fixtures/endpoint.json from the live endpoint, trimmed to a small size.
// Run by hand (`pnpm fixtures:record` with the variables from .env.example set); never run in CI.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadConfig, userAgent } from '../src/config.ts';
import type { EndpointFixture, FixtureExpansion } from '../src/fixtureEndpoint.ts';
import { expandAll, expandUrl, refsetListUrl, refsetUrl, SCT } from '../src/harvest.ts';
import { createClient, HttpError } from '../src/http.ts';

const KEEP = 120;
const MUST_KEEP = new Set(['933477721000036102']); // AT-1
const REFSETS = ['1050951000168102', '929360031000036100']; // Schedule 8; Trade product unit of use
const VALUESETS: [string, string[]][] = [
  ['australian-medication-1', []],
  ['adverse-reaction-type-1', []],
  ['australian-vaccine-1', []], // two generations of one ValueSet, for the Version Note
  ['australian-vaccine-2', []],
  ['australian-dhs-modified-pbs-item-1', []], // cannot be expanded on the endpoint (spike S2)
];

const cfg = loadConfig();
const client = createClient({ userAgent: userAgent(cfg), log: console.log });

type C = NonNullable<FixtureExpansion['contains']>[number];
const trim = (members: C[]): C[] => {
  const picked = new Map<string, C>();
  const add = (m: C) => picked.set(`${m.system}|${m.code}`, { system: m.system, code: m.code, display: m.display, ...(m.inactive ? { inactive: true } : {}) });
  members.slice(0, KEEP).forEach(add);
  members.filter((m) => MUST_KEEP.has(m.code)).forEach(add);
  members.filter((m) => m.inactive).slice(0, 3).forEach(add);
  members.filter((m) => m.system !== SCT).slice(0, 3).forEach(add);
  return [...picked.values()];
};

const refsetList = await expandAll(client, cfg, refsetListUrl(cfg));

// Find one small refset with an inactive member, for the "inactive" banner (L5).
let inactiveRefset: string | undefined;
for (const r of refsetList.members) {
  const ecl = `^ ${r.code} {{ C active = false }}`;
  const url = expandUrl(cfg.txBaseUrl, `${SCT}/${cfg.sctAuModule}?fhir_vs=ecl/${encodeURIComponent(ecl)}`, { activeOnly: false, count: 1 });
  const res = await client.getJson<{ expansion?: { total?: number } }>(url).catch(() => undefined);
  if (res?.expansion?.total) {
    inactiveRefset = r.code!;
    console.log(`Refset with inactive members: ${r.code} ${r.display} (${res.expansion.total})`);
    break;
  }
}

const expansions: EndpointFixture['expansions'] = {};
const refsetIds = [...REFSETS, ...(inactiveRefset ? [inactiveRefset] : [])];
expansions[refsetListUrl(cfg)] = {
  contains: refsetList.members.filter((m) => refsetIds.includes(m.code!)).map((m) => ({ system: SCT, code: m.code!, display: m.display })),
};
for (const id of refsetIds) {
  const exp = await expandAll(client, cfg, refsetUrl(cfg, id), { activeOnly: false });
  expansions[refsetUrl(cfg, id)] = { contains: trim(exp.members as C[]) };
  console.log(`refset ${id}: ${exp.total} -> ${expansions[refsetUrl(cfg, id)]!.contains!.length}`);
}

const bundle = await client.getJson<{ entry?: { resource?: { url?: string; version?: string } }[] }>(
  `${cfg.txBaseUrl}/ValueSet?url:below=${encodeURIComponent(cfg.vsUrlPrefix)}&_elements=url,version,title,name,status&_count=1000`,
);
const wanted = new Set(VALUESETS.map(([slug]) => cfg.vsUrlPrefix + slug));
const entries = (bundle.entry ?? [])
  .filter((e) => wanted.has(e.resource?.url ?? ''))
  .map((e) => ({ resource: { resourceType: 'ValueSet', ...e.resource, meta: undefined, id: undefined } }));
for (const e of entries) {
  const { url, version } = e.resource as { url: string; version: string };
  const key = `${url}|${version}`;
  try {
    const exp = await expandAll(client, cfg, url, { valueSetVersion: version });
    expansions[key] = { contains: trim(exp.members as C[]) };
    console.log(`valueset ${key}: ${exp.total} -> ${expansions[key]!.contains!.length}`);
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    expansions[key] = { status: err.status, body: JSON.parse(err.body) };
    console.log(`valueset ${key}: HTTP ${err.status}`);
  }
}

const fixture: EndpointFixture = {
  sctVersion: refsetList.sctVersion ?? '',
  expansions,
  valueSetBundle: { resourceType: 'Bundle', type: 'searchset', total: entries.length, entry: entries },
};
const out = fileURLToPath(new URL('../fixtures/endpoint.json', import.meta.url));
await writeFile(out, `${JSON.stringify(fixture, null, 1)}\n`);
console.log(`Wrote ${out}`);
