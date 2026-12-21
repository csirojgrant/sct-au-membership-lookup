// Reads the prebuilt static files under ./data/.
import { SCT_SYSTEM, type IndexEntry, type Member, type Meta, type SetRecord, type Shard } from '../../harvester/src/model.ts';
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
/** The members of one set: [code, display, inactive, code system]; no code system means SNOMED CT. */
export const loadMembers = (k: number): Promise<Member[]> => getJson<Member[]>(`./data/sets/${k}.json`);

/** What identifies a set across rebuilds: a refset's SCTID or a ValueSet's canonical URL. */
export const setRef = (s: SetRecord): string => s.id ?? s.url ?? '';
export const findSet = (all: SetRecord[], ref: string): SetRecord | undefined => all.find((s) => setRef(s) === ref);
/** Link to the Subset lookup page with this set pinned. */
export const subsetHref = (s: SetRecord): string => `./subset.html?set=${encodeURIComponent(setRef(s))}`;

export const isSct = (system: string): boolean => system === SCT_SYSTEM;

/** One code in one code system, and the sets that contain it. */
export interface Match {
  code: string;
  system: string;
  entry: IndexEntry;
  refsets: SetRecord[];
  valuesets: SetRecord[];
}

export interface LookupResult {
  code: string;
  /** One per code system that has this code, SNOMED CT first; empty when the code is in no harvested set. */
  matches: Match[];
  /** Version Note data for ValueSets, keyed by set key. */
  versions: Map<number, VersionInfo>;
  meta: Meta;
}

export async function lookup(code: string): Promise<LookupResult> {
  const [m, allSets, shard] = await Promise.all([
    loadMeta(),
    loadSets(),
    shardOf(code).then((s) => getJson<Shard>(`./data/index/${s}.json`)),
  ]);
  const found = Object.hasOwn(shard, code) ? shard[code]! : [];
  const byTitle = (a: SetRecord, b: SetRecord) => a.title.localeCompare(b.title) || setRef(a).localeCompare(setRef(b));
  const matches = (Array.isArray(found) ? found : [found])
    .map((entry): Match => {
      const containing = entry.s.map((k) => allSets[k]).filter((s): s is SetRecord => !!s);
      return {
        code,
        system: entry.y ?? SCT_SYSTEM,
        entry,
        refsets: containing.filter((s) => s.kind === 'refset').sort(byTitle),
        valuesets: containing.filter((s) => s.kind === 'valueset').sort(byTitle),
      };
    })
    .sort((a, b) => Number(isSct(b.system)) - Number(isSct(a.system)) || a.system.localeCompare(b.system));
  return { code, matches, versions: versionInfo(allSets), meta: m };
}

export const formatDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
export const formatNumber = (n: number): string => n.toLocaleString('en-AU');
