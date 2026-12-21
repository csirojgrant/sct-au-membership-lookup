// The static data model served under /data/ (see the spec, "Data model and storage").

export interface SetRecord {
  /** Small integer key used by the index. */
  k: number;
  kind: 'refset' | 'valueset';
  /** Refset SCTID (refsets only). */
  id?: string;
  /** Canonical URL (ValueSets only). */
  url?: string;
  version?: string;
  title: string;
  status?: string;
  /** Size of the full expansion, all code systems. */
  total: number;
  /** Number of SNOMED CT codes in this set; the rest are from other code systems. */
  sct: number;
}

export interface Failure {
  kind: 'refset' | 'valueset';
  ref: string;
  version?: string;
  title: string;
  reason: string;
}

export interface Trigger {
  entryId: string;
  title: string;
}

export interface Meta {
  harvestedAt: string;
  trigger: Trigger;
  endpoint: string;
  /** SNOMED CT version the endpoint reported during the harvest. Information only. */
  sctVersion?: string;
  counts: { refsets: number; valuesets: number; concepts: number; memberships: number };
  failures: Failure[];
  /** Every code system that has a code in a harvested set, SNOMED CT first. */
  systems: string[];
}

export interface IndexEntry {
  pt: string;
  a: 0 | 1;
  s: number[];
  /** Code system URI. Left out for SNOMED CT, which is nearly every entry. */
  y?: string;
}
/** Keyed by code. A code that exists in more than one code system has one entry per system. */
export type Shard = Record<string, IndexEntry | IndexEntry[]>;

/**
 * One harvested member: [code, display, inactive, code system].
 * The code system is left out when it is SNOMED CT, which keeps the files about a third smaller.
 */
export type Member = [code: string, display: string, inactive: 0 | 1, system?: string];
export const SCT_SYSTEM = 'http://snomed.info/sct';
export const systemOf = (m: Member): string => m[3] ?? SCT_SYSTEM;

/** Intermediate output of `harvest`, input of `build-index`. */
export interface HarvestManifest {
  harvestedAt: string;
  endpoint: string;
  sctVersion?: string;
  sets: SetRecord[];
  failures: Failure[];
  requests: number;
}
