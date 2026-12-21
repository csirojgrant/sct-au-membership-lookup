// Builds the static lookup index (data/meta.json, data/sets.json, data/index/<xx>.json) from a harvest.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SCT_SYSTEM, type HarvestManifest, type IndexEntry, type Member, type Meta, type Shard, type Trigger } from './model.ts';
import { allShards } from './shard.ts';

/** Same result as shardOf() in shard.ts, but synchronous for bulk use in Node. */
export const shardOfSync = (sctid: string): string => createHash('sha1').update(sctid).digest('hex').slice(0, 2);

export interface BuildIndexOptions {
  workDir: string;
  outDir: string;
  trigger: Trigger;
}

export async function buildIndex({ workDir, outDir, trigger }: BuildIndexOptions): Promise<Meta & { bytes: number }> {
  const manifest = JSON.parse(await readFile(join(workDir, 'harvest.json'), 'utf8')) as HarvestManifest;
  const index = new Map<string, IndexEntry>();
  /** Index key to code; the key carries the code system when it is not SNOMED CT. */
  const codes = new Map<string, string>();
  const systems = new Set<string>();
  let memberships = 0;

  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, 'index'), { recursive: true });
  await mkdir(join(outDir, 'sets'), { recursive: true });

  // Refsets come first in the manifest, so the PT shown is the SCT-AU edition's display where one exists.
  for (const set of manifest.sets) {
    const raw = await readFile(join(workDir, 'members', `${set.k}.json`), 'utf8');
    // The member list of each set, as harvested, for the Subset lookup page.
    await writeFile(join(outDir, 'sets', `${set.k}.json`), raw);
    const members = JSON.parse(raw) as Member[];
    for (const [code, display, inactive, system] of members) {
      const key = system === undefined ? code : `${system}|${code}`;
      let entry = index.get(key);
      if (!entry) {
        index.set(key, (entry = system === undefined ? { pt: display, a: 1, s: [] } : { pt: display, a: 1, s: [], y: system }));
        codes.set(key, code);
        if (system !== undefined) systems.add(system);
      }
      if (!entry.pt) entry.pt = display;
      if (inactive) entry.a = 0;
      entry.s.push(set.k);
      memberships++;
    }
  }

  const shards = new Map<string, Shard>(allShards().map((s) => [s, {}]));
  for (const [key, entry] of index) {
    const code = codes.get(key)!;
    const shard = shards.get(shardOfSync(code))!;
    const seen = Object.hasOwn(shard, code) ? shard[code] : undefined;
    shard[code] = seen === undefined ? entry : Array.isArray(seen) ? [...seen, entry] : [seen, entry];
  }

  for (const [name, shard] of shards) await writeFile(join(outDir, 'index', `${name}.json`), JSON.stringify(shard));
  await writeFile(join(outDir, 'sets.json'), JSON.stringify(manifest.sets));

  const meta: Meta = {
    harvestedAt: manifest.harvestedAt,
    trigger,
    endpoint: manifest.endpoint,
    sctVersion: manifest.sctVersion,
    counts: {
      refsets: manifest.sets.filter((s) => s.kind === 'refset').length,
      valuesets: manifest.sets.filter((s) => s.kind === 'valueset').length,
      concepts: index.size,
      memberships,
    },
    failures: manifest.failures,
    systems: [SCT_SYSTEM, ...[...systems].sort()],
  };
  await writeFile(join(outDir, 'meta.json'), JSON.stringify(meta, null, 1));
  return { ...meta, bytes: await dirSize(outDir) };
}

/** Total size in bytes of all files under `dir`. */
export async function dirSize(dir: string): Promise<number> {
  let bytes = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    bytes += entry.isDirectory() ? await dirSize(path) : (await stat(path)).size;
  }
  return bytes;
}

/** U7: throws when the built site is over the limit. */
export async function checkSize(dir: string, maxBytes: number): Promise<number> {
  const bytes = await dirSize(dir);
  if (bytes > maxBytes) {
    throw new Error(`Built site is ${formatBytes(bytes)}, over the ${formatBytes(maxBytes)} limit. Not deploying.`);
  }
  return bytes;
}

export function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}
