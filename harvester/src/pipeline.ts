// The whole update run as one function: poll -> harvest -> build index -> build site -> size guard
// -> deploy -> marker. The GitHub workflow runs the same functions as separate steps through the CLI;
// this composition exists so the run's ordering guarantees (AT-4, AT-5, AT-6) can be tested with fixtures.
import { join } from 'node:path';
import { buildIndex, checkSize } from './buildIndex.ts';
import type { Config } from './config.ts';
import { harvest } from './harvest.ts';
import type { Client } from './http.ts';
import type { Meta } from './model.ts';
import { poll, writeMarker, type PollResult } from './poll.ts';

export interface PipelineOptions {
  client: Client;
  cfg: Config;
  markerPath: string;
  workDir: string;
  /** Directory that is deployed; the index is written to `<siteDir>/data`. */
  siteDir: string;
  force?: boolean;
  /** Builds the web app into siteDir (after the data is in place). */
  buildSite?: (siteDir: string) => Promise<void>;
  deploy: (siteDir: string) => Promise<void>;
  log?: (msg: string) => void;
}

export interface PipelineResult {
  poll: PollResult;
  built: boolean;
  meta?: Meta;
  siteBytes?: number;
}

export async function runPipeline(opts: PipelineOptions): Promise<PipelineResult> {
  const polled = await poll({ client: opts.client, cfg: opts.cfg, markerPath: opts.markerPath, force: opts.force });
  opts.log?.(polled.reason);
  if (!polled.build || !polled.trigger) return { poll: polled, built: false };

  await harvest({ client: opts.client, cfg: opts.cfg, workDir: opts.workDir, log: opts.log });
  const meta = await buildIndex({ workDir: opts.workDir, outDir: join(opts.siteDir, 'data'), trigger: polled.trigger });
  await opts.buildSite?.(opts.siteDir);
  const siteBytes = await checkSize(opts.siteDir, opts.cfg.maxSiteBytes);
  await opts.deploy(opts.siteDir);
  // Only after a successful deploy, so that a failed build is retried on the next poll.
  await writeMarker(opts.markerPath, polled.trigger.entryId);
  return { poll: polled, built: true, meta, siteBytes };
}
