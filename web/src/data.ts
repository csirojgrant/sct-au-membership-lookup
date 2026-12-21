// Reads the prebuilt static files under ./data/.
import type { IndexEntry, Member, Meta, SetRecord, Shard } from '../../harvester/src/model.ts';
import { versionInfo, type VersionInfo } from '../../harvester/src/versions.ts';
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
/** The SNOMED CT members of one set: [code, display, inactive]. */
export const loadMembers = (k: number): Promise<Member[]> => getJson<Member[]>(`./data/sets/${k}.json`);

/** What identifies a set across rebuilds: a refset's SCTID or a ValueSet's canonical URL. */
export const setRef = (s: SetRecord): string => s.id ?? s.url ?? '';
export const findSet = (all: SetRecord[], ref: string): SetRecord | undefined => all.find((s) => setRef(s) === ref);
/** Link to the Subset lookup page with this set pinned. */
export const subsetHref = (s: SetRecord): string => `./subset.html?set=${encodeURIComponent(setRef(s))}`;

export interface LookupResult {
  sctid: string;
  /** Undefined when the concept is in no harvested set. */
  entry?: IndexEntry;
  refsets: SetRecord[];
  valuesets: SetRecord[];
  /** Version Note data for ValueSets, keyed by set key. */
  versions: Map<number, VersionInfo>;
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
  const byTitle = (a: SetRecord, b: SetRecord) => a.title.localeCompare(b.title) || setRef(a).localeCompare(setRef(b));
  return {
    sctid,
    entry,
    refsets: containing.filter((s) => s.kind === 'refset').sort(byTitle),
    valuesets: containing.filter((s) => s.kind === 'valueset').sort(byTitle),
    versions: versionInfo(allSets),
    meta: m,
  };
}

export const formatDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
export const formatNumber = (n: number): string => n.toLocaleString('en-AU');
