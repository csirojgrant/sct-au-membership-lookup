// Reads the prebuilt static files under ./data/.
import type { IndexEntry, Meta, SetRecord, Shard } from '../../harvester/src/model.ts';
import { shardOf } from '../../harvester/src/shard.ts';

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Could not load ${path} (HTTP ${res.status})`);
  return (await res.json()) as T;
}

let meta: Promise<Meta> | undefined;
let sets: Promise<SetRecord[]> | undefined;

export const loadMeta = (): Promise<Meta> => (meta ??= getJson<Meta>('./data/meta.json'));
export const loadSets = (): Promise<SetRecord[]> => (sets ??= getJson<SetRecord[]>('./data/sets.json'));

export interface LookupResult {
  sctid: string;
  /** Undefined when the concept is in no harvested set. */
  entry?: IndexEntry;
  refsets: SetRecord[];
  valuesets: SetRecord[];
  meta: Meta;
}

export async function lookup(sctid: string): Promise<LookupResult> {
  const [m, allSets, shard] = await Promise.all([
    loadMeta(),
    loadSets(),
    shardOf(sctid).then((s) => getJson<Shard>(`./data/index/${s}.json`)),
  ]);
  const entry = Object.hasOwn(shard, sctid) ? shard[sctid] : undefined;
  const containing = (entry?.s ?? []).map((k) => allSets[k]).filter((s): s is SetRecord => !!s);
  const byTitle = (a: SetRecord, b: SetRecord) => a.title.localeCompare(b.title);
  return {
    sctid,
    entry,
    refsets: containing.filter((s) => s.kind === 'refset').sort(byTitle),
    valuesets: containing.filter((s) => s.kind === 'valueset').sort(byTitle),
    meta: m,
  };
}

export const formatDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
export const formatNumber = (n: number): string => n.toLocaleString('en-AU');
