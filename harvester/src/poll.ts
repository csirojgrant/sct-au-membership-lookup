// Decides whether a run should rebuild (U1, U2). The only state is the marker file holding the
// id of the feed entry behind the last successful deploy.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Config } from './config.ts';
import { displayTitle, newestQualifyingEntry, parseFeed, type FeedEntry } from './feed.ts';
import type { Client } from './http.ts';
import type { Trigger } from './model.ts';

export interface PollResult {
  build: boolean;
  reason: string;
  /** Newest qualifying entry seen in the feed, shown in the job summary (risk R2). */
  entry?: FeedEntry;
  trigger?: Trigger;
}

export async function readMarker(markerPath: string): Promise<string> {
  try {
    return (await readFile(markerPath, 'utf8')).trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw err;
  }
}

export async function writeMarker(markerPath: string, entryId: string): Promise<void> {
  await mkdir(dirname(markerPath), { recursive: true });
  await writeFile(markerPath, `${entryId}\n`);
}

export async function poll(opts: {
  client: Client;
  cfg: Pick<Config, 'feedUrl' | 'sctAuModule'>;
  markerPath: string;
  force?: boolean;
}): Promise<PollResult> {
  const xml = await opts.client.getText(opts.cfg.feedUrl, 'application/atom+xml, application/xml');
  const entry = newestQualifyingEntry(parseFeed(xml), opts.cfg.sctAuModule);
  if (!entry) {
    return { build: false, reason: 'The feed has no qualifying SCT_RF2_SNAPSHOT entry for this module.' };
  }
  const trigger: Trigger = { entryId: entry.id, title: displayTitle(entry) };
  const last = await readMarker(opts.markerPath);
  if (last === entry.id && !opts.force) {
    return { build: false, reason: `Already built for "${trigger.title}".`, entry, trigger };
  }
  const reason = last === entry.id ? `Forced rebuild for "${trigger.title}".` : `New feed entry "${trigger.title}".`;
  return { build: true, reason, entry, trigger };
}
