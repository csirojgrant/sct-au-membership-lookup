// Relates ValueSets that are generations of one another. NCTS puts the generation at the end of the
// canonical URL (australian-vaccine-1, australian-vaccine-2), so sets sharing a URL stem form a family.
// Pure; derived from sets.json alone, with no extra calls to the terminology server.
import type { SetRecord } from './model.ts';

export type VersionNote = 'Current version' | 'Later version exists';

export interface VersionInfo {
  note: VersionNote;
  /** Every harvested generation of this set, oldest first. Includes the set itself. */
  family: SetRecord[];
}

export function stemOf(url: string): { stem: string; generation: number } {
  const m = /^(.*)-(\d+)$/.exec(url);
  return m ? { stem: m[1]!, generation: Number(m[2]) } : { stem: url, generation: 0 };
}

/** Version information for every ValueSet, keyed by set key. Refsets have no versions and are left out. */
export function versionInfo(sets: SetRecord[]): Map<number, VersionInfo> {
  const families = new Map<string, { set: SetRecord; generation: number }[]>();
  for (const set of sets) {
    if (set.kind !== 'valueset' || !set.url) continue;
    const { stem, generation } = stemOf(set.url);
    const family = families.get(stem) ?? [];
    family.push({ set, generation });
    families.set(stem, family);
  }
  const info = new Map<number, VersionInfo>();
  for (const members of families.values()) {
    members.sort((a, b) => a.generation - b.generation);
    const family = members.map((m) => m.set);
    const latest = members.at(-1)!.generation;
    for (const m of members) {
      info.set(m.set.k, { note: m.generation === latest ? 'Current version' : 'Later version exists', family });
    }
  }
  return info;
}
