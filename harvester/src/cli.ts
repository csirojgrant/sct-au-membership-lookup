#!/usr/bin/env node
// Harvester CLI. Each workflow step is one command; see .github/workflows/update.yml.
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { buildIndex, checkSize, dirSize, formatBytes } from './buildIndex.ts';
import { loadConfig, userAgent } from './config.ts';
import { displayTitle, newestQualifyingEntry, parseFeed } from './feed.ts';
import { createFixtureFetch, FIXTURE_CONFIG, loadFixtureFeed } from './fixtureEndpoint.ts';
import { harvest } from './harvest.ts';
import { createClient } from './http.ts';
import type { Meta, Trigger } from './model.ts';
import { poll, writeMarker } from './poll.ts';

const USAGE = `Usage: harvester <command> [options]

Commands
  poll          Read the feed and decide whether to rebuild   [--force] [--marker <file>] [--work <dir>]
  trigger       Record the trigger entry for later steps      --entry-id <id> --entry-title <title> [--work <dir>]
  harvest       Harvest all refsets and ValueSets             [--work <dir>] [--dry-run]
  build-index   Build the static index from a harvest         [--work <dir>] [--out <dir>]
  check-size    Fail if a directory is over MAX_SITE_BYTES    <dir>
  mark          Record the trigger entry as built             [--marker <file>] [--work <dir>]
  summary       Write the GitHub job summary                  [--data <dir>] [--site <dir>]
  fixture-data  Build an index from the bundled fixtures      [--out <dir>]

--dry-run with harvest lists every set and its size without downloading members.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    force: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    marker: { type: 'string', default: '.harvest/last-entry-id' },
    work: { type: 'string', default: 'work' },
    out: { type: 'string', default: 'web/public/data' },
    data: { type: 'string', default: 'web/dist/data' },
    site: { type: 'string', default: 'web/dist' },
    'entry-id': { type: 'string' },
    'entry-title': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

const log = (msg: string) => console.log(msg);
const triggerPath = () => join(values.work!, 'trigger.json');
const readTrigger = async () => JSON.parse(await readFile(triggerPath(), 'utf8')) as Trigger;

async function output(pairs: Record<string, string>): Promise<void> {
  const file = process.env.GITHUB_OUTPUT;
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${v}`).join('\n');
  if (file) await appendFile(file, `${lines}\n`);
  else log(lines);
}
async function summarise(markdown: string): Promise<void> {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) await appendFile(file, `${markdown}\n`);
  log(markdown);
}

function liveClient() {
  const cfg = loadConfig();
  return { cfg, client: createClient({ userAgent: userAgent(cfg), log }) };
}

const commands: Record<string, () => Promise<void>> = {
  async poll() {
    const { cfg, client } = liveClient();
    const result = await poll({ client, cfg, markerPath: values.marker!, force: values.force });
    await mkdir(values.work!, { recursive: true });
    if (result.trigger) await writeFile(triggerPath(), JSON.stringify(result.trigger));
    await output({ build: String(result.build), entry_id: result.trigger?.entryId ?? '', entry_title: result.trigger?.title ?? '' });
    await summarise(
      [
        `### Feed poll`,
        `- Newest qualifying entry: ${result.entry ? `**${result.entry.title}** (\`${result.entry.id}\`, ${result.entry.contentItemVersion})` : 'none found'}`,
        `- Decision: ${result.build ? 'rebuild' : 'no rebuild'}. ${result.reason}`,
      ].join('\n'),
    );
  },

  async trigger() {
    const trigger: Trigger = { entryId: values['entry-id'] ?? '', title: values['entry-title'] ?? '' };
    if (!trigger.entryId || !trigger.title) throw new Error('trigger needs --entry-id and --entry-title');
    await mkdir(values.work!, { recursive: true });
    await writeFile(triggerPath(), JSON.stringify(trigger));
  },

  async harvest() {
    const { cfg, client } = liveClient();
    const manifest = await harvest({ client, cfg, workDir: values.work!, dryRun: values['dry-run'], log });
    log(
      `${values['dry-run'] ? 'Dry run: found' : 'Harvested'} ${manifest.sets.length} sets ` +
        `(${manifest.failures.length} ValueSets could not be expanded) in ${manifest.requests} requests`,
    );
  },

  async 'build-index'() {
    const meta = await buildIndex({ workDir: values.work!, outDir: values.out!, trigger: await readTrigger() });
    log(`Indexed ${meta.counts.concepts} concepts, ${meta.counts.memberships} memberships, ${formatBytes(meta.bytes)}`);
  },

  async 'check-size'() {
    const dir = positionals[1] ?? values.site!;
    const max = loadConfig().maxSiteBytes;
    log(`Site is ${formatBytes(await checkSize(dir, max))} (limit ${formatBytes(max)})`);
  },

  async mark() {
    const trigger = await readTrigger();
    await writeMarker(values.marker!, trigger.entryId);
    log(`Marker set to ${trigger.entryId}`);
  },

  async summary() {
    const meta = JSON.parse(await readFile(join(values.data!, 'meta.json'), 'utf8')) as Meta;
    const started = Number(process.env.RUN_STARTED);
    const minutes = Number.isFinite(started) && started > 0 ? ((Date.now() / 1000 - started) / 60).toFixed(1) : undefined;
    await summarise(
      [
        `### Build`,
        `- Trigger entry: **${meta.trigger.title}** (\`${meta.trigger.entryId}\`)`,
        `- Endpoint content: ${meta.sctVersion ?? 'not reported'}`,
        `- Sets: ${meta.counts.refsets} refsets, ${meta.counts.valuesets} ValueSets, ${meta.failures.length} ValueSets not expandable`,
        `- Index: ${meta.counts.concepts.toLocaleString('en-AU')} concepts, ${meta.counts.memberships.toLocaleString('en-AU')} memberships, ${formatBytes(await dirSize(values.data!))}`,
        `- Site size: ${formatBytes(await dirSize(values.site!))}`,
        ...(minutes ? [`- Run time: ${minutes} min`] : []),
      ].join('\n'),
    );
  },

  async 'fixture-data'() {
    const work = await mkdtemp(join(tmpdir(), 'sctau-fixture-'));
    try {
      const cfg = FIXTURE_CONFIG;
      const client = createClient({ fetch: createFixtureFetch(), userAgent: userAgent(cfg) });
      const entry = newestQualifyingEntry(parseFeed(loadFixtureFeed()), cfg.sctAuModule)!;
      await harvest({ client, cfg, workDir: work });
      const meta = await buildIndex({ workDir: work, outDir: values.out!, trigger: { entryId: entry.id, title: displayTitle(entry) } });
      log(`Fixture index written to ${values.out}: ${meta.counts.concepts} concepts in ${meta.counts.refsets} refsets and ${meta.counts.valuesets} ValueSets`);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  },
};

const command = positionals[0];
if (values.help || !command || !commands[command]) {
  console.log(USAGE);
  process.exit(command && !values.help ? 2 : 0);
}
commands[command]!().catch((err: unknown) => {
  console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
